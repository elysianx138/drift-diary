import * as THREE from 'three';
import { cyl, lathe, rbox, vary } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { Kit, SHINGLE_SIZE, type ShingleKind } from '../build/kit';
import { windowPart } from '../build/parts';
import { inCell, type Cell, type Grid } from './grid';
import { Acc } from './acc';

// ---------------------------------------------------------------------------
// 任意形状的屋顶：屋面高度 = 檐口高度 + 坡度 × 到最近屋檐边的距离。
// 这样单格是双坡顶，一排是长屋脊，L 形自动出现斜脊和天沟，靠着高墙的一侧变成单坡。
// 瓦片沿屋面的等高线一排排铺，屋脊、斜脊盖脊瓦，山墙一端装带花边的博风板（和原有住宅同一套）。
// ---------------------------------------------------------------------------

/** 每格每条边对屋顶的意义：in = 同一片屋顶延续；eave = 屋檐；gable = 山墙；wall = 顶着更高的墙 */
export type SideTag = 'in' | 'eave' | 'gable' | 'wall';

export const PITCH = THREE.MathUtils.degToRad(50);
export const SLOPE = Math.tan(PITCH);
const COS_P = Math.cos(PITCH);
/** 屋面最多升多高（大块房子中间是一小片平顶） */
export const D_MAX = 1.75;
const OVER: Record<SideTag, number> = { in: 0, eave: 0.4, gable: 0.32, wall: 0 };
const EXT = 0.7;
export const ROOF_TH = 0.1;
const RES = 0.12;
const SLAB = '#8a6248';
const TILE = SHINGLE_SIZE.tileLite;

const BELL_K = 1.45;
const BELL_AMP = 0.24;
const BELL_REF = Math.exp(-OVER.eave * BELL_K);

/**
 * 微凹飞檐弧线（Bell-Cast Swept Roof Profile）：
 * 在墙顶线 d = 0 处严格为 0（与墙身严丝合缝），向出檐端 d = -OVER.eave 自然微翘外撇，
 * 向上往屋脊方向平滑过渡至 50° 饱满斜顶，彻底告别呆板的纯直线三角折板。
 */
export function roofRise(d: number): number {
  const v = d + OVER.eave;
  if (v < 0) return SLOPE * d + BELL_AMP * (1 - BELL_REF - BELL_K * v);
  return SLOPE * d + BELL_AMP * (Math.exp(-v * BELL_K) - BELL_REF);
}

/** 屋面在水平距离 d 处的局部切线坡度 dy/dd */
export function roofSlopeAt(d: number): number {
  const u = Math.max(0, d + OVER.eave);
  return SLOPE - BELL_AMP * BELL_K * Math.exp(-u * BELL_K);
}

const _tmpHsl = { h: 0, s: 0, l: 0 };
/** 按屋顶色相自动匹配瓦型：青蓝/石板灰/松石绿采用童话鱼鳞圆尾瓦，赤陶/珊瑚暖橘采用微拱陶土瓦 */
export function shingleKindForColor(colorHex: string): ShingleKind {
  new THREE.Color(colorHex).getHSL(_tmpHsl);
  return _tmpHsl.h >= 0.36 && _tmpHsl.h <= 0.74 ? 'scaleLite' : 'tileLite';
}

let gableFinialGeo: THREE.BufferGeometry | null = null;
function getGableFinialGeo(): THREE.BufferGeometry {
  if (!gableFinialGeo) {
    gableFinialGeo = lathe(
      [
        [0.0, 0.0],
        [0.085, 0.0],
        [0.09, 0.04],
        [0.06, 0.07],
        [0.072, 0.13],
        [0.045, 0.18],
        [0.068, 0.24],
        [0.052, 0.29],
        [0.022, 0.36],
        [0.004, 0.42],
      ],
      12,
    );
    gableFinialGeo.deleteAttribute('uv');
  }
  return gableFinialGeo;
}

export interface RoofCell {
  v: number;
  cell: Cell;
  /** 格心（网格顶点） */
  x: number;
  z: number;
  tags: SideTag[];
  wall: string;
  /** 这一格的瓦色（同一片屋顶上各格可以不同） */
  roof: string;
}

export interface RoofSpec {
  cells: RoofCell[];
  /** 檐口高度 */
  y: number;
  /** 烟囱之类要挖开的地方 */
  exclude?: (x: number, z: number) => boolean;
}

export interface CapSink {
  mats: number[];
  cols: number[];
}

interface Seg {
  ax: number;
  az: number;
  tx: number;
  tz: number;
  len: number;
  nx: number;
  nz: number;
  e0: number;
  e1: number;
}

interface CellGeo {
  rc: RoofCell;
  /** 加上出檐后的轮廓（扁平 x,z 数组） */
  ext: number[];
  /** 轮廓第 k 条边沿着原来的第几条边走（-1 = 拐角处的斜接边） */
  extSide: number[];
  bb: [number, number, number, number];
  ebb: [number, number, number, number];
  /** 每条边对应的屋檐线段 */
  segOf: number[];
}

function pointInPoly(poly: number[], x: number, z: number): boolean {
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2];
    const zi = poly[i * 2 + 1];
    const xj = poly[j * 2];
    const zj = poly[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function polyDistance(poly: number[], x: number, z: number): number {
  let best = Infinity;
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = poly[i * 2];
    const az = poly[i * 2 + 1];
    const vx = poly[j * 2] - ax;
    const vz = poly[j * 2 + 1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
    best = Math.min(best, Math.hypot(x - ax - vx * t, z - az - vz * t));
  }
  return best;
}

/** 两条直线（点 + 方向）的交点；几乎平行时返回 fallback */
function meet(p1x: number, p1z: number, d1x: number, d1z: number, p2x: number, p2z: number, d2x: number, d2z: number, fx: number, fz: number): [number, number] {
  const den = d1x * d2z - d1z * d2x;
  if (Math.abs(den) < 0.02) return [fx, fz];
  const t = ((p2x - p1x) * d2z - (p2z - p1z) * d2x) / den;
  const x = p1x + d1x * t;
  const z = p1z + d1z * t;
  if (Math.hypot(x - fx, z - fz) > 1.2) return [fx, fz];
  return [x, z];
}

interface Line {
  px: number;
  pz: number;
  dx: number;
  dz: number;
}

export class RoofField {
  readonly geos: CellGeo[] = [];
  readonly segs: Seg[] = [];
  /** 最近一次距离查询命中的屋檐线段 */
  private hit = -1;

  constructor(
    private grid: Grid,
    readonly spec: RoofSpec,
    private tagOf: (v: number, w: number) => SideTag | null,
  ) {
    const inRegion = new Set(spec.cells.map((c) => c.v));
    for (const rc of spec.cells) {
      const { cell, tags } = rc;
      const n = cell.cx.length;
      const segOf: number[] = [];
      for (let i = 0; i < n; i++) {
        if (tags[i] !== 'eave') {
          segOf.push(-1);
          continue;
        }
        const j = (i + 1) % n;
        const ax = cell.cx[i];
        const az = cell.cz[i];
        const len = Math.hypot(cell.cx[j] - ax, cell.cz[j] - az) || 1e-6;
        segOf.push(this.segs.length);
        this.segs.push({
          ax,
          az,
          tx: (cell.cx[j] - ax) / len,
          tz: (cell.cz[j] - az) / len,
          len,
          nx: -cell.nx[i],
          nz: -cell.nz[i],
          e0: tags[(i - 1 + n) % n] !== 'in' ? EXT : 0,
          e1: tags[j] !== 'in' ? EXT : 0,
        });
      }
      const { ext, extSide } = this.outline(rc, inRegion);
      const bb: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < n; i++) {
        bb[0] = Math.min(bb[0], cell.cx[i]);
        bb[1] = Math.min(bb[1], cell.cz[i]);
        bb[2] = Math.max(bb[2], cell.cx[i]);
        bb[3] = Math.max(bb[3], cell.cz[i]);
      }
      const ebb: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < ext.length; i += 2) {
        ebb[0] = Math.min(ebb[0], ext[i]);
        ebb[1] = Math.min(ebb[1], ext[i + 1]);
        ebb[2] = Math.max(ebb[2], ext[i]);
        ebb[3] = Math.max(ebb[3], ext[i + 1]);
      }
      this.geos.push({ rc, ext, extSide, bb, ebb, segOf });
    }
  }

  // ---------------------------------------------------------------------------
  // 出檐轮廓：屋檐、山墙一侧往外推；相邻两格在拐角处共用同一个斜接点，屋面严丝合缝
  // ---------------------------------------------------------------------------
  private outline(rc: RoofCell, inRegion: Set<number>): { ext: number[]; extSide: number[] } {
    const { cell, tags } = rc;
    const n = cell.cx.length;
    const off = (s: number): Line => {
      const k = (s + n) % n;
      const j = (k + 1) % n;
      const o = OVER[tags[k]];
      const l = Math.hypot(cell.cx[j] - cell.cx[k], cell.cz[j] - cell.cz[k]) || 1;
      return { px: cell.cx[k] + cell.nx[k] * o, pz: cell.cz[k] + cell.nz[k] * o, dx: (cell.cx[j] - cell.cx[k]) / l, dz: (cell.cz[j] - cell.cz[k]) / l };
    };
    const ext: number[] = [];
    const extSide: number[] = [];
    for (let j = 0; j < n; j++) {
      const a = tags[(j - 1 + n) % n];
      const b = tags[j];
      const cx = cell.cx[j];
      const cz = cell.cz[j];
      const pts: [number, number][] = [];
      if (a !== 'in' && b !== 'in') {
        const la = off(j - 1);
        const lb = off(j);
        const pa = (j - 1 + n) % n;
        const o = Math.max(OVER[a], OVER[b]);
        pts.push(meet(la.px, la.pz, la.dx, la.dz, lb.px, lb.pz, lb.dx, lb.dz, cx + (cell.nx[pa] + cell.nx[j]) * 0.5 * o, cz + (cell.nz[pa] + cell.nz[j]) * 0.5 * o));
      } else if (a !== 'in') {
        const la = off(j - 1);
        const pa = (j - 1 + n) % n;
        const fx = cx + cell.nx[pa] * OVER[a];
        const fz = cz + cell.nz[pa] * OVER[a];
        const o = this.otherSide(rc, j, 'after', inRegion);
        pts.push(o ? meet(la.px, la.pz, la.dx, la.dz, o.px, o.pz, o.dx, o.dz, fx, fz) : [fx, fz], [cx, cz]);
      } else if (b !== 'in') {
        const lb = off(j);
        const fx = cx + cell.nx[j] * OVER[b];
        const fz = cz + cell.nz[j] * OVER[b];
        const o = this.otherSide(rc, j, 'before', inRegion);
        pts.push([cx, cz], o ? meet(o.px, o.pz, o.dx, o.dz, lb.px, lb.pz, lb.dx, lb.dz, fx, fz) : [fx, fz]);
      } else pts.push([cx, cz]);
      pts.forEach((p, k) => {
        ext.push(p[0], p[1]);
        extSide.push(k === pts.length - 1 ? j : -1);
      });
    }
    return { ext, extSide };
  }

  /** 拐角 j 处，屋顶轮廓在别的格子里继续的那条边（已按它自己的出檐外推） */
  private otherSide(rc: RoofCell, j: number, mode: 'after' | 'before', inRegion: Set<number>): Line | null {
    const g = this.grid;
    const { cell, v } = rc;
    const n = cell.cx.length;
    const q = cell.quad[j];
    const A = cell.nbr[(j - 1 + n) % n];
    const B = cell.nbr[j];
    let x = -1;
    for (const w of g.quadVerts(q)) {
      if (w !== v && w !== A && w !== B) x = w;
    }
    const xin = x >= 0 && inRegion.has(x);
    let ia: number;
    let oa: number;
    if (mode === 'after') [ia, oa] = xin ? [x, A] : [B, x];
    else [ia, oa] = xin ? [x, B] : [A, x];
    if (ia < 0 || oa < 0) return null;
    const q2 = g.quadAcross(q, ia, oa);
    if (q2 === null) return null;
    const [px, pz] = g.quadCenter(q);
    const [qx2, qz2] = g.quadCenter(q2);
    const l = Math.hypot(qx2 - px, qz2 - pz) || 1;
    const dx = (qx2 - px) / l;
    const dz = (qz2 - pz) / l;
    let nx = dz;
    let nz = -dx;
    const pi = g.pos(ia);
    const po = g.pos(oa);
    if (nx * (po[0] - pi[0]) + nz * (po[1] - pi[1]) < 0) {
      nx = -nx;
      nz = -nz;
    }
    const o = OVER[this.tagOf(ia, oa) ?? 'eave'];
    return { px: px + nx * o, pz: pz + nz * o, dx, dz };
  }

  // ---------------------------------------------------------------------------
  // 距离场
  // ---------------------------------------------------------------------------
  /** 到最近屋檐线段（两端按需延长）的距离 */
  private unsigned(x: number, z: number): number {
    let best = Infinity;
    this.hit = -1;
    for (let k = 0; k < this.segs.length; k++) {
      const s = this.segs[k];
      const px = x - s.ax;
      const pz = z - s.az;
      const t = Math.max(-s.e0, Math.min(s.len + s.e1, px * s.tx + pz * s.tz));
      const d = Math.hypot(px - s.tx * t, pz - s.tz * t);
      if (d < best) {
        best = d;
        this.hit = k;
      }
    }
    return Math.min(best, D_MAX);
  }

  /** 屋面相对檐口的「水平距离」；格子外（出檐部分）在屋檐外侧为负 */
  d(k: number, x: number, z: number, inside: boolean): number {
    if (!this.segs.length) return 0.1;
    const D = this.unsigned(x, z);
    if (inside) return D;
    const geo = this.geos[k];
    const { cell, tags } = geo.rc;
    let s = D;
    for (let i = 0; i < tags.length; i++) {
      if (tags[i] !== 'eave') continue;
      const si = -((x - cell.cx[i]) * cell.nx[i] + (z - cell.cz[i]) * cell.nz[i]);
      if (si < s) {
        s = si;
        this.hit = geo.segOf[i];
      }
    }
    return s;
  }

  height(k: number, x: number, z: number, inside: boolean): number {
    return this.spec.y + roofRise(this.d(k, x, z, inside));
  }

  /** 哪一格的屋顶盖着这一点：返回 k*2 + (在格子里 ? 1 : 0)，没有则 -1 */
  owner(x: number, z: number, tol = 0): number {
    for (let k = 0; k < this.geos.length; k++) {
      const b = this.geos[k].bb;
      if (x < b[0] - 1e-3 || x > b[2] + 1e-3 || z < b[1] - 1e-3 || z > b[3] + 1e-3) continue;
      if (inCell(this.geos[k].rc.cell, x, z)) return k * 2 + 1;
    }
    for (let k = 0; k < this.geos.length; k++) {
      const b = this.geos[k].ebb;
      if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
      if (pointInPoly(this.geos[k].ext, x, z)) return k * 2;
    }
    if (tol > 0) {
      for (let k = 0; k < this.geos.length; k++) {
        const b = this.geos[k].ebb;
        if (x < b[0] - tol || x > b[2] + tol || z < b[1] - tol || z > b[3] + tol) continue;
        if (polyDistance(this.geos[k].ext, x, z) < tol) return k * 2;
      }
    }
    return -1;
  }

  /** 任意一点的屋面距离（不在屋顶上返回 NaN） */
  at(x: number, z: number): number {
    const o = this.owner(x, z, 0.13);
    if (o < 0) return NaN;
    return this.d(o >> 1, x, z, (o & 1) === 1);
  }

  /** 上坡方向（水平单位向量）：离开所属屋檐线段的方向 */
  uphill(seg: number, x: number, z: number, inside: boolean): [number, number] {
    const s = this.segs[seg];
    if (!s) return [0, 0];
    if (inside) {
      const px = x - s.ax;
      const pz = z - s.az;
      const t = Math.max(-s.e0, Math.min(s.len + s.e1, px * s.tx + pz * s.tz));
      const vx = px - s.tx * t;
      const vz = pz - s.tz * t;
      const l = Math.hypot(vx, vz);
      if (l > 0.03) return [vx / l, vz / l];
    }
    return [s.nx, s.nz];
  }

  get lastSeg(): number {
    return this.hit;
  }
}

// ---------------------------------------------------------------------------
// 栅格：等高线与屋脊都从这里找
// ---------------------------------------------------------------------------
interface Raster {
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  d: Float32Array;
  seg: Int16Array;
  inside: Uint8Array;
}

function rasterize(f: RoofField): Raster {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const g of f.geos) {
    x0 = Math.min(x0, g.ebb[0]);
    z0 = Math.min(z0, g.ebb[1]);
    x1 = Math.max(x1, g.ebb[2]);
    z1 = Math.max(z1, g.ebb[3]);
  }
  x0 -= 0.16;
  z0 -= 0.16;
  const nx = Math.ceil((x1 + 0.16 - x0) / RES) + 1;
  const nz = Math.ceil((z1 + 0.16 - z0) / RES) + 1;
  const d = new Float32Array(nx * nz).fill(NaN);
  const seg = new Int16Array(nx * nz).fill(-1);
  const inside = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * RES;
      const z = z0 + j * RES;
      const o = f.owner(x, z, 0.13);
      if (o < 0) continue;
      const idx = j * nx + i;
      const ins = (o & 1) === 1;
      d[idx] = f.d(o >> 1, x, z, ins);
      seg[idx] = f.lastSeg;
      inside[idx] = ins ? 1 : 0;
    }
  }
  return { x0, z0, nx, nz, d, seg, inside };
}

function sampleRasterD(r: Raster, x: number, z: number): number {
  const fx = (x - r.x0) / RES;
  const fz = (z - r.z0) / RES;
  const i0 = Math.floor(fx);
  const j0 = Math.floor(fz);
  if (i0 >= 0 && i0 + 1 < r.nx && j0 >= 0 && j0 + 1 < r.nz) {
    const idx = j0 * r.nx + i0;
    const d00 = r.d[idx];
    const d10 = r.d[idx + 1];
    const d01 = r.d[idx + r.nx];
    const d11 = r.d[idx + r.nx + 1];
    if (d00 === d00 && d10 === d10 && d01 === d01 && d11 === d11) {
      const tx = fx - i0;
      const tz = fz - j0;
      return (d00 * (1 - tx) + d10 * tx) * (1 - tz) + (d01 * (1 - tx) + d11 * tx) * tz;
    }
  }
  const i = Math.round(fx);
  const j = Math.round(fz);
  if (i < 0 || i >= r.nx || j < 0 || j >= r.nz) return NaN;
  return r.d[j * r.nx + i];
}

/** 等高线（marching squares），返回若干条折线 */
function isolines(r: Raster, level: number): [number, number][][] {
  const { nx, nz, d, x0, z0 } = r;
  const segs: [number, number, number, number][] = [];
  const pts = new Map<number, [number, number]>();
  const cross = (ia: number, ib: number, id: number): number => {
    if (!pts.has(id)) {
      const a = d[ia];
      const b = d[ib];
      const t = Math.abs(b - a) < 1e-9 ? 0.5 : (level - a) / (b - a);
      const ax = x0 + (ia % nx) * RES;
      const az = z0 + Math.floor(ia / nx) * RES;
      const bx = x0 + (ib % nx) * RES;
      const bz = z0 + Math.floor(ib / nx) * RES;
      pts.set(id, [ax + (bx - ax) * t, az + (bz - az) * t]);
    }
    return id;
  };
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const i00 = j * nx + i;
      const i10 = i00 + 1;
      const i01 = i00 + nx;
      const i11 = i01 + 1;
      const a = d[i00];
      const b = d[i10];
      const c = d[i11];
      const e = d[i01];
      if (a !== a || b !== b || c !== c || e !== e) continue;
      const code = (a >= level ? 1 : 0) | (b >= level ? 2 : 0) | (c >= level ? 4 : 0) | (e >= level ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const E0 = () => cross(i00, i10, i00 * 2);
      const E1 = () => cross(i10, i11, i10 * 2 + 1);
      const E2 = () => cross(i01, i11, i01 * 2);
      const E3 = () => cross(i00, i01, i00 * 2 + 1);
      const add = (p: number, q: number) => segs.push([p, q, 0, 0]);
      switch (code) {
        case 1:
        case 14:
          add(E3(), E0());
          break;
        case 2:
        case 13:
          add(E0(), E1());
          break;
        case 3:
        case 12:
          add(E3(), E1());
          break;
        case 4:
        case 11:
          add(E1(), E2());
          break;
        case 6:
        case 9:
          add(E0(), E2());
          break;
        case 7:
        case 8:
          add(E3(), E2());
          break;
        case 5:
        case 10: {
          const mid = (a + b + c + e) / 4 >= level;
          if ((code === 5) === mid) {
            add(E3(), E2());
            add(E0(), E1());
          } else {
            add(E3(), E0());
            add(E1(), E2());
          }
          break;
        }
      }
    }
  }
  // 把小段连成折线
  const byPt = new Map<number, number[]>();
  segs.forEach((s, k) => {
    for (const p of [s[0], s[1]]) {
      const l = byPt.get(p);
      if (l) l.push(k);
      else byPt.set(p, [k]);
    }
  });
  const used = new Uint8Array(segs.length);
  const out: [number, number][][] = [];
  const walk = (start: number, from: number): number[] => {
    const chain: number[] = [];
    let p = start;
    let prevSeg = from;
    for (;;) {
      const next = byPt.get(p)?.find((k) => k !== prevSeg && !used[k]);
      if (next === undefined) break;
      used[next] = 1;
      const s = segs[next];
      p = s[0] === p ? s[1] : s[0];
      chain.push(p);
      prevSeg = next;
    }
    return chain;
  };
  for (let k = 0; k < segs.length; k++) {
    if (used[k]) continue;
    used[k] = 1;
    const fwd = walk(segs[k][1], k);
    const back = walk(segs[k][0], k);
    const ids = [...back.reverse(), segs[k][0], segs[k][1], ...fwd];
    out.push(ids.map((id) => pts.get(id)!));
  }
  return out;
}

// ---------------------------------------------------------------------------
// 生成
// ---------------------------------------------------------------------------
const _m = new THREE.Matrix4();
const _b = new THREE.Matrix4();
const _kick = new THREE.Matrix4().makeRotationX(-0.13);
const _rz = new THREE.Matrix4();
const _X = new THREE.Vector3();
const _V = new THREE.Vector3();
const _N = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();

export function buildRoof(kit: Kit, rng: Rng, grid: Grid, spec: RoofSpec, tagOf: (v: number, w: number) => SideTag | null, caps: CapSink): RoofField {
  const f = new RoofField(grid, spec, tagOf);
  const Y = spec.y;
  // 每格自己的瓦色：低处几排略深，脊瓦再深一点；屋面板朝上的一面用暗瓦色（偶尔露出来也不突兀）
  const pal = f.geos.map((g) => {
    const base = new THREE.Color(g.rc.roof);
    return {
      base,
      dark: base.clone().multiplyScalar(0.84),
      ridge: base.clone().multiplyScalar(0.76),
      slab: base.clone().multiplyScalar(0.58),
      kind: shingleKindForColor(g.rc.roof),
    };
  });
  const palAt = (x: number, z: number) => {
    const o = f.owner(x, z, 0.13);
    return pal[o < 0 ? 0 : o >> 1];
  };

  // ---------------- 屋面板 ----------------
  // 每栋建筑赋予极微小确定性高度微偏置（±1.5cm），彻底消灭相邻同高建筑屋檐重叠时的 Z-fighting 闪烁！
  const c0 = spec.cells[0];
  const hHash = c0 ? Math.abs(Math.round(c0.x * 73 + c0.z * 151)) % 15 : 0;
  const roofBias = (hHash - 7) * 0.0022;

  const S = 6;
  const down = new THREE.Vector3(0, -1, 0);
  f.geos.forEach((g, k) => {
    const top = new Acc();
    const under = new Acc();
    const { cell } = g.rc;
    const cx = g.rc.x;
    const cz = g.rc.z;
    const m = g.ext.length / 2;
    for (let e = 0; e < m; e++) {
      const ax = g.ext[e * 2];
      const az = g.ext[e * 2 + 1];
      const bx = g.ext[((e + 1) % m) * 2];
      const bz = g.ext[((e + 1) % m) * 2 + 1];
      // 格心 → 轮廓边 的扇形三角细分成 S² 小片；每个采样点只算一次高度
      const pts: THREE.Vector3[][] = [];
      for (let a = 0; a <= S; a++) {
        const row: THREE.Vector3[] = [];
        for (let b = 0; b <= a; b++) {
          const x = cx + ((ax - cx) * a) / S + ((bx - ax) * b) / S;
          const z = cz + ((az - cz) * a) / S + ((bz - az) * b) / S;
          row.push(new THREE.Vector3(x, f.height(k, x, z, inCell(cell, x, z)) + roofBias, z));
        }
        pts.push(row);
      }
      const lo = (p: THREE.Vector3) => new THREE.Vector3(p.x, p.y - ROOF_TH, p.z);
      for (let a = 0; a < S; a++) {
        for (let b = 0; b <= a; b++) {
          const p0 = pts[a][b];
          const p1 = pts[a + 1][b];
          const p2 = pts[a + 1][b + 1];
          top.tri(p0, p1, p2, _up);
          under.tri(lo(p0), lo(p1), lo(p2), down);
          if (b < a) {
            const p3 = pts[a][b + 1];
            top.tri(p0, p2, p3, _up);
            under.tri(lo(p0), lo(p2), lo(p3), down);
          }
        }
      }
      // 屋檐与山墙的板边 + 檐口封檐压条与外露雕花木椽头（Rafter Tails）
      const side = g.extSide[e];
      if (side >= 0 && (g.rc.tags[side] === 'eave' || g.rc.tags[side] === 'gable')) {
        const nrm = new THREE.Vector3(cell.nx[side], 0, cell.nz[side]);
        const edge = pts[S];
        for (let s = 0; s < S; s++) under.quad(edge[s], edge[s + 1], lo(edge[s + 1]), lo(edge[s]), nrm);

        if (g.rc.tags[side] === 'eave') {
          const eStart = edge[0];
          const eEnd = edge[S];
          const eLen = Math.hypot(eEnd.x - eStart.x, eEnd.z - eStart.z);
          if (eLen > 0.25) {
            // 严格右手正交基（_X = _up × _N，det = +1），确保合并网格在 FrontSide 下正面朝外不被背面剔除
            _N.copy(nrm).normalize();
            _X.crossVectors(_up, _N).normalize();
            // 1. 倒角封檐木压条（顺着檐口边缘拉出一道精致捕光亮线）
            const midE = eStart.clone().add(eEnd).multiplyScalar(0.5);
            _b.makeBasis(_X, _up, _N).setPosition(midE.x + nrm.x * 0.018, midE.y - ROOF_TH * 0.52, midE.z + nrm.z * 0.018);
            kit.wood.add(rbox(eLen + 0.02, 0.085, 0.045, 0.016), { m: _b.clone(), color: P.trimWhite });

            // 2. 檐下等距排列的外露斜切雕花木椽头（投出细腻的微缩檐下齿影）
            const rafters = Math.max(2, Math.round(eLen / 0.46));
            const rafterPitch = Math.atan(roofSlopeAt(-OVER.eave * 0.5));
            const rRot = new THREE.Matrix4().makeRotationX(rafterPitch * 0.82);
            for (let rf = 0; rf <= rafters; rf++) {
              const rt = 0.06 + (rf / rafters) * 0.88;
              const rx = eStart.x + (eEnd.x - eStart.x) * rt - nrm.x * (OVER.eave * 0.46);
              const rz = eStart.z + (eEnd.z - eStart.z) * rt - nrm.z * (OVER.eave * 0.46);
              const ry = f.height(k, rx, rz, false) + roofBias - ROOF_TH - 0.028;
              _b.makeBasis(_X, _up, _N).setPosition(rx, ry, rz).multiply(rRot);
              kit.wood.add(rbox(0.065, 0.075, OVER.eave * 0.88, 0.016), { m: _b.clone(), color: '#845d3f' });
            }
          }
        }
      }
    }
    if (top.count) kit.roof.add(top.build(), { color: pal[k].slab });
    if (under.count) kit.roof.add(under.build(), { color: SLAB });
  });

  if (!f.segs.length) return f;
  const r = rasterize(f);

  // ---------------- 瓦片：沿等高线一排排铺 ----------------
  const dS = TILE.step * COS_P;
  const dH = TILE.h * COS_P;
  const rows = Math.ceil((D_MAX + 0.38) / dS);
  for (let row = 0; row < rows; row++) {
    const sb = -0.38 + row * dS;
    for (const line of isolines(r, sb)) {
      let acc = (row % 2) * TILE.w * 0.5 + 0.06;
      let along = 0;
      for (let i = 1; i < line.length; i++) {
        const [ax, az] = line[i - 1];
        const [bx, bz] = line[i];
        const segLen = Math.hypot(bx - ax, bz - az);
        while (acc <= along + segLen) {
          const t = segLen > 1e-6 ? (acc - along) / segLen : 0;
          const px = ax + (bx - ax) * t;
          const pz = az + (bz - az) * t;
          acc += TILE.w;
          if (spec.exclude?.(px, pz)) continue;
          const o = f.owner(px, pz, 0.13);
          if (o < 0) continue;
          const ins = (o & 1) === 1;
          f.d(o >> 1, px, pz, ins);
          const [gx, gz] = f.uphill(f.lastSeg, px, pz, ins);
          if (gx === 0 && gz === 0) continue;
          // 往上坡走，找到屋脊就停：瓦片不翻过屋脊（直接从预计算栅格双线性采样，省去每片瓦 4 次多边形距离查询）
          let top = sb;
          for (let u = 0.06; u <= dH + 1e-6; u += 0.07) {
            const dv = sampleRasterD(r, px + gx * u, pz + gz * u);
            if (!(dv > top - 0.006)) break;
            top = Math.max(top, dv);
          }
          const sTop = Math.min(sb + dH, top + 0.03);
          const tx = px + gx * (sTop - sb);
          const tz = pz + gz * (sTop - sb);
          if (spec.exclude?.(tx, tz)) continue;
          const locSlope = roofSlopeAt(sTop);
          const cosL = 1 / Math.hypot(1, locSlope);
          const sinL = locSlope * cosL;
          _X.set(-gz, 0, gx);
          _V.set(gx * cosL, sinL, gz * cosL);
          _N.crossVectors(_X, _V);
          _b.makeBasis(_X, _V, _N);
          // 瓦片沿局部曲面法向清晰抬离底板 1.6cm，贴合微凹飞檐弧面
          const tileLift = 0.016;
          _m.makeTranslation(
            tx + _N.x * tileLift,
            Y + roofBias + roofRise(sTop) + _N.y * tileLift + row * 0.0012,
            tz + _N.z * tileLift,
          );
          _m.multiply(_b).multiply(_kick).multiply(_rz.makeRotationZ(rng.jitter(0.024)));
          const pc = pal[o >> 1];
          const c = vary(pc.base, rng, 0.042, 0.038, 0.009);
          c.lerp(pc.dark, (1 - row / rows) * 0.22);
          if (rng.chance(0.04)) c.multiplyScalar(rng.chance(0.5) ? 1.08 : 0.91);
          kit.addShingle(pc.kind, _m, c);
        }
        along += segLen;
      }
    }
  }

  // ---------------- 脊瓦：屋脊、斜脊（两侧屋面都朝它往上） ----------------
  const ridgeAt = (i0: number, i1: number) => {
    const s1 = r.seg[i0];
    const s2 = r.seg[i1];
    if (s1 < 0 || s2 < 0 || s1 === s2) return;
    const d1 = r.d[i0];
    const d2 = r.d[i1];
    if (d1 < -0.42 || d2 < -0.42 || d1 >= D_MAX - 1e-3 || d2 >= D_MAX - 1e-3) return;
    const x1 = r.x0 + (i0 % r.nx) * RES;
    const z1 = r.z0 + Math.floor(i0 / r.nx) * RES;
    const x2 = r.x0 + (i1 % r.nx) * RES;
    const z2 = r.z0 + Math.floor(i1 / r.nx) * RES;
    const [g1x, g1z] = f.uphill(s1, x1, z1, r.inside[i0] === 1);
    const [g2x, g2z] = f.uphill(s2, x2, z2, r.inside[i1] === 1);
    if (g1x * g2x + g1z * g2z > 0.94) return;
    if (g1x * (x2 - x1) + g1z * (z2 - z1) <= 0 || g2x * (x1 - x2) + g2z * (z1 - z2) <= 0) return;
    const mx = (x1 + x2) / 2;
    const mz = (z1 + z2) / 2;
    if (spec.exclude?.(mx, mz)) return;
    const dc = Math.max(d1 + g1x * (mx - x1) + g1z * (mz - z1), d2 + g2x * (mx - x2) + g2z * (mz - z2));
    let cx = -(g1z - g2z);
    let cz = g1x - g2x;
    const cl = Math.hypot(cx, cz) || 1;
    cx /= cl;
    cz /= cl;
    const rise = roofSlopeAt(dc) * (g1x * cx + g1z * cz);
    _dir.set(cx, rise, cz).normalize();
    _q.setFromUnitVectors(_up, _dir);
    _m.compose(new THREE.Vector3(mx, Y + roofBias + roofRise(dc) + 0.058, mz), _q, new THREE.Vector3(1, 1, 1));
    for (let k = 0; k < 16; k++) caps.mats.push(_m.elements[k]);
    const c = vary(palAt(mx, mz).ridge, rng, 0.03, 0.03, 0.006);
    caps.cols.push(c.r, c.g, c.b);
  };
  for (let j = 0; j < r.nz; j++) {
    for (let i = 0; i < r.nx; i++) {
      const idx = j * r.nx + i;
      if (r.d[idx] !== r.d[idx]) continue;
      if (i + 1 < r.nx && r.d[idx + 1] === r.d[idx + 1]) ridgeAt(idx, idx + 1);
      if (j + 1 < r.nz && r.d[idx + r.nx] === r.d[idx + r.nx]) ridgeAt(idx, idx + r.nx);
    }
  }

  // ---------------- 山墙：墙面、圆窗、博风板与花边、脊端小圆球 ----------------
  f.geos.forEach((g, k) => {
    const { cell, tags, wall } = g.rc;
    const n = cell.cx.length;
    for (let i = 0; i < n; i++) {
      if (tags[i] !== 'gable') continue;
      const j = (i + 1) % n;
      const nrm = new THREE.Vector3(cell.nx[i], 0, cell.nz[i]);
      const acc = new Acc();
      const SAMP = 10;
      let hMid = Y;
      for (let s = 0; s < SAMP; s++) {
        const t0 = s / SAMP;
        const t1 = (s + 1) / SAMP;
        const x0 = cell.cx[i] + (cell.cx[j] - cell.cx[i]) * t0;
        const z0 = cell.cz[i] + (cell.cz[j] - cell.cz[i]) * t0;
        const x1 = cell.cx[i] + (cell.cx[j] - cell.cx[i]) * t1;
        const z1 = cell.cz[i] + (cell.cz[j] - cell.cz[i]) * t1;
        const h0 = f.height(k, x0, z0, true) + roofBias - ROOF_TH + 0.015;
        const h1 = f.height(k, x1, z1, true) + roofBias - ROOF_TH + 0.015;
        if (s === SAMP / 2) hMid = h0;
        acc.quad(new THREE.Vector3(x0, Y - 0.03, z0), new THREE.Vector3(x1, Y - 0.03, z1), new THREE.Vector3(x1, h1, z1), new THREE.Vector3(x0, h0, z0), nrm);
      }
      kit.plaster.add(acc.build(), { color: wall });
      if (hMid - Y > 1.3) {
        const mx = (cell.cx[i] + cell.cx[j]) / 2;
        const mz = (cell.cz[i] + cell.cz[j]) / 2;
        windowPart(kit, rng, { x: mx, y: Y + 0.18 + (hMid - Y) * 0.36, z: mz, rotY: Math.atan2(nrm.x, nrm.z), w: 0.46, h: 0.46, type: 'round', glow: rng.chance(0.6) ? 0.8 : 0, frame: P.trimWhite });
      }
      // 沿出檐轮廓上对应的那条边装博风板
      const m = g.ext.length / 2;
      const e = g.extSide.indexOf(i);
      if (e < 0) continue;
      const ax = g.ext[e * 2];
      const az = g.ext[e * 2 + 1];
      const bx = g.ext[((e + 1) % m) * 2];
      const bz = g.ext[((e + 1) % m) * 2 + 1];
      const pts: THREE.Vector3[] = [];
      const BS = 12;
      for (let s = 0; s <= BS; s++) {
        const t = s / BS;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        const h = f.height(k, x - nrm.x * 0.03, z - nrm.z * 0.03, false) + roofBias;
        pts.push(new THREE.Vector3(x + nrm.x * 0.035, h - ROOF_TH * 0.5 + 0.02, z + nrm.z * 0.035));
      }
      let peak = pts[0];
      for (let s = 0; s < BS; s++) {
        const a = pts[s];
        const b = pts[s + 1];
        if (b.y > peak.y) peak = b;
        _X.subVectors(b, a);
        const len = _X.length();
        _X.normalize();
        _N.copy(nrm);
        _V.crossVectors(_N, _X);
        if (_V.y < 0) {
          _X.negate();
          _V.crossVectors(_N, _X);
        }
        _b.makeBasis(_X, _V, _N).setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
        // 双层阶梯倒角博风板：12 段加密顺滑贴合飞檐曲线 + 纤巧外挑压顶木线脚
        kit.wood.add(rbox(len + 0.024, 0.23, 0.072, 0.02), { m: _b.clone(), color: P.trimWhite });
        const capPos = a.clone().lerp(b, 0.5).addScaledVector(_V, 0.11).addScaledVector(_N, 0.015);
        _b.setPosition(capPos.x, capPos.y, capPos.z);
        kit.wood.add(rbox(len + 0.028, 0.048, 0.096, 0.014), { m: _b.clone(), color: P.trimWhite });
        // 半嵌入博风板底缘的精致扇贝圆弧花边（右手正交基：_q 将 +Y 对齐 nrm，无反射翻转）
        const laces = Math.max(1, Math.round(len / 0.2));
        for (let l = 0; l < laces; l++) {
          const t = (l + 0.5) / laces;
          const p = a.clone().lerp(b, t).addScaledVector(_V, -0.112);
          _q.setFromUnitVectors(_up, nrm);
          kit.wood.add(cyl(0.052, 0.052, 0.046, 12), { m: new THREE.Matrix4().compose(p, _q, new THREE.Vector3(1, 1, 1)), color: P.trimWhite });
        }
      }
      // 山墙顶点：车削木雕宝顶尖饰 + 悬垂梁托（取代生硬圆球）
      kit.wood.add(rbox(0.12, 0.34, 0.09, 0.02), {
        m: new THREE.Matrix4().makeRotationY(Math.atan2(nrm.x, nrm.z)).setPosition(peak.x, peak.y - 0.12, peak.z),
        color: P.trimWhite,
      });
      kit.wood.add(getGableFinialGeo(), {
        m: new THREE.Matrix4().makeTranslation(peak.x, peak.y + 0.03, peak.z),
        color: P.trimWhite,
      });
    }
  });

  return f;
}
