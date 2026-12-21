import * as THREE from 'three';
import { GeoBuilder, cyl, rbox, sphere, T, vary } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { Kit } from '../build/kit';
import { slabGeometry, alignToGround, PATH_STONES } from '../build/stones';
import { lampPost, rusticLampPost, modernLampPost, bollardLamp, bench, rusticFence, signPost, roadPlanter, busStopSign, crate } from '../build/props';
import { heightAt, normalAt } from './terrain';
import { distToSegment, NO_PATH, paths, type RoadKind } from './layout';
import { GRID, land, tileKey, waterLevelForElev, type Rect } from './land';
import { smoothstep } from '../core/noise';
import { lightPool } from '../game/entities';
import { buildSeasidePierAndBoat } from '../town/magic';
import { tr } from '../core/i18n';

// ---------------------------------------------------------------------------
// 可绘制小路网络：按不规则格子记录每种路，相邻格子自动平滑连成弯路、岔口与路口；
// 按 25 米区块合并绘制，并沿路自动点缀匹配风格的路灯、长椅、木栅栏、花坛与指路牌。
// ---------------------------------------------------------------------------

export interface RoadStyle {
  kind: RoadKind;
  label: string;
  halfW: number;
  /** 工具栏色块主色与辅色 */
  color: string;
  accent: string;
}

export const ROAD_STYLES: RoadStyle[] = [
  { kind: 'dirt', label: tr('乡村小路', 'Dirt Path'), halfW: 0.82, color: '#cfa97c', accent: '#8f643e' },
  { kind: 'stone', label: tr('石板路', 'Cobble'), halfW: 1.0, color: '#dbd1be', accent: '#988f82' },
  { kind: 'brick', label: tr('灯笼街', 'Lantern St'), halfW: 1.06, color: '#efe5d2', accent: '#f08368' },
  { kind: 'garden', label: tr('汀步花径', 'Garden Path'), halfW: 0.86, color: '#8ac274', accent: '#f3a4bc' },
  { kind: 'modern', label: tr('现代道路', 'Avenue'), halfW: 1.18, color: '#535762', accent: '#f5efe4' },
  { kind: 'wood', label: tr('木栈道', 'Boardwalk'), halfW: 0.88, color: '#c99b6c', accent: '#7c5536' },
  { kind: 'rail', label: tr('海边铁轨', 'Sea Rail'), halfW: 0.88, color: '#8a735b', accent: '#788492' },
];

const STYLE_MAP = new Map<RoadKind, RoadStyle>(ROAD_STYLES.map((s) => [s.kind, s]));
export const roadHalfW = (k: RoadKind): number => STYLE_MAP.get(k)!.halfW;

/** 道路表面高度（经过人工湖/运河/温泉时自动优雅拱起成桥面高度，供路网、居民、汽车与小电车共用） */
export function roadSurfaceY(x: number, z: number): number {
  const gh = heightAt(x, z);
  const wl = land.waterLevelAt(x, z);
  if (wl === null) return gh;
  const ww = land.waterWeight(x, z);
  const arch = wl + 0.22 + smoothstep(0.26, 0.72, ww) * 0.44;
  return Math.max(gh, arch);
}

const BK = 8;
const CHUNK = 25;
const OFF = 32768;
const bkey = (i: number, j: number) => (i + OFF) * 65536 + (j + OFF);

function hash1(v: number): number {
  let h = (Math.imul(v & 0xffffffff, 0x9e3779b1) ^ Math.imul(Math.floor(v / 0x100000000), 0x85ebca77)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return h >>> 0;
}

interface CellGeom {
  v: number;
  kind: RoadKind;
  halfW: number;
  /** 2D 折线分支：每条分支是 [x, z] 序列 */
  branches: [number, number][][];
  /** 邻居路格数（0 孤立，1 尽头，2 延续，3+ 路口） */
  deg: number;
}

interface ChunkMesh {
  group: THREE.Group;
}

function disposeGroup(g: THREE.Group): void {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (!m.userData.sharedGeo) m.geometry.dispose();
    if (m.name === 'light-pool') (m.material as THREE.Material).dispose();
  });
}

/** 沿折线等距采样（返回点 + 单位切线） */
function samplePolyline(pts: [number, number][], step: number, startOff = 0): { x: number; z: number; tx: number; tz: number; s: number }[] {
  const out: { x: number; z: number; tx: number; tz: number; s: number }[] = [];
  let acc = 0;
  let next = startOff;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;
    const tx = dx / len;
    const tz = dz / len;
    while (next <= acc + len + 1e-5) {
      const d = Math.max(0, next - acc);
      out.push({ x: ax + tx * d, z: az + tz * d, tx, tz, s: next });
      next += step;
    }
    acc += len;
  }
  return out;
}

/** 折线总长度 */
function polyLength(pts: [number, number][]): number {
  let l = 0;
  for (let i = 0; i < pts.length - 1; i++) l += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  return l;
}

/** 二次贝塞尔曲线采样 */
function quadCurve(a: [number, number], c: [number, number], b: [number, number], segs = 5): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
  }
  return out;
}

/** 构造一条贴地的彩色带状网格（写入 GeoBuilder，法线朝上） */
function addConformalStrip(
  b: GeoBuilder,
  pts: [number, number][],
  profile: { u: number; dy: number; col: THREE.Color }[],
  clipDist?: (x: number, z: number) => boolean,
): void {
  if (pts.length < 2) return;
  const cols = profile.length;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rings: { ok: boolean; base: number }[] = [];

  for (let i = 0; i < pts.length; i++) {
    const [px, pz] = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    // 右法线（R × T = +Y，正面朝上）
    const rx = -tz;
    const rz = tx;
    const ok = !clipDist || !clipDist(px, pz);
    const base = pos.length / 3;
    rings.push({ ok, base });
    for (const p of profile) {
      const wx = px + rx * p.u;
      const wz = pz + rz * p.u;
      const wy = heightAt(wx, wz) + p.dy;
      pos.push(wx, wy, wz);
      col.push(p.col.r, p.col.g, p.col.b);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    if (!rings[i].ok && !rings[i + 1].ok) continue;
    const a = rings[i].base;
    const c = rings[i + 1].base;
    for (let j = 0; j < cols - 1; j++) {
      // (a+j, a+j+1, c+j) 和 (a+j+1, c+j+1, c+j) 法线朝 +Y
      idx.push(a + j, a + j + 1, c + j, a + j + 1, c + j + 1, c + j);
    }
  }
  if (!idx.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  b.add(g, { keep: true });
}

/** 贴地圆盘（现代道路的路口中央 / 尽头封口） */
function addConformalDisk(b: GeoBuilder, cx: number, cz: number, r: number, dyCenter: number, dyEdge: number, color: THREE.Color, segs = 14): void {
  const pos: number[] = [cx, heightAt(cx, cz) + dyCenter, cz];
  const col: number[] = [color.r, color.g, color.b];
  const idx: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const wx = cx + Math.cos(a) * r;
    const wz = cz + Math.sin(a) * r;
    pos.push(wx, heightAt(wx, wz) + dyEdge, wz);
    col.push(color.r, color.g, color.b);
  }
  for (let i = 0; i < segs; i++) {
    const next = (i + 1) % segs;
    // CCW around +Y: center -> next -> i
    idx.push(0, 1 + next, 1 + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  b.add(g, { keep: true });
}

export class RoadNetwork {
  readonly group = new THREE.Group();
  readonly cells = new Map<number, RoadKind>();
  private geoms = new Map<number, CellGeom>();
  private buckets = new Map<number, number[]>();
  private chunks = new Map<number, ChunkMesh>();
  private pendingChunks = new Set<number>();
  /** 外部占位检查（房子、池塘、树）：路边点缀避开它们 */
  blocked: (x: number, z: number, r: number) => boolean = () => false;

  constructor() {
    this.group.name = 'roads';
    paths.distance = (x, z) => this.distance(x, z);
    paths.kindAt = (x, z) => this.kindAt(x, z);
    paths.hasCell = (v) => this.cells.has(v);
  }

  get empty(): boolean {
    return this.cells.size === 0;
  }

  has(v: number): boolean {
    return this.cells.has(v);
  }

  kindOf(v: number): RoadKind | null {
    return this.cells.get(v) ?? null;
  }

  /** 批量更新路格，返回需要刷新地表与周边房子的区域（buildNow=false 时交由随后的 refreshArea 一次性构网，避免重复构网） */
  apply(changes: { v: number; kind: RoadKind | null }[], buildNow = true): Rect | null {
    if (!changes.length) return null;
    const touched = new Set<number>();
    let r: Rect = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    for (const { v, kind } of changes) {
      const prev = this.cells.get(v) ?? null;
      if (prev === kind) continue;
      if (kind) this.cells.set(v, kind);
      else this.cells.delete(v);
      const c = GRID.cell(v);
      r = { x0: Math.min(r.x0, c.x0), z0: Math.min(r.z0, c.z0), x1: Math.max(r.x1, c.x1), z1: Math.max(r.z1, c.z1) };
      touched.add(v);
      for (const w of c.nbr) if (w >= 0) touched.add(w);
    }
    if (!touched.size) return null;
    // 更新受影响格子的中心线与空间索引
    for (const v of touched) {
      this.unindex(v);
      if (this.cells.has(v)) {
        this.geoms.set(v, this.buildCellGeom(v));
        this.index(v);
      } else {
        this.geoms.delete(v);
      }
      const c = GRID.cell(v);
      this.pendingChunks.add(tileKey(Math.floor(c.x / CHUNK), Math.floor(c.z / CHUNK)));
      // 路灯间距看 1 圈邻居，所以邻居所在块也顺带标记
      for (const w of c.nbr) {
        if (w < 0) continue;
        const nc = GRID.cell(w);
        this.pendingChunks.add(tileKey(Math.floor(nc.x / CHUNK), Math.floor(nc.z / CHUNK)));
      }
    }
    if (buildNow) {
      for (const ck of this.pendingChunks) this.rebuildChunk(ck);
      this.pendingChunks.clear();
    }
    // 扩大 5 米：临路 4 米内的房子会重判门朝向与临街咖啡馆
    return { x0: r.x0 - 5, z0: r.z0 - 5, x1: r.x1 + 5, z1: r.z1 + 5 };
  }

  /** 地形高度变了（扩岛、挖池塘）或路格变了：重绘该区域内的路块（单纯盖房且未改动路格时，只处理 pendingChunks，避免每次盖房重建 25 米路块！） */
  refreshArea(r: Rect, includeExisting = true): void {
    if (!this.cells.size && !this.pendingChunks.size) return;
    const toBuild = new Set<number>(this.pendingChunks);
    this.pendingChunks.clear();
    if (includeExisting) {
      const ci0 = Math.floor((r.x0 - 4) / CHUNK);
      const ci1 = Math.floor((r.x1 + 4) / CHUNK);
      const cj0 = Math.floor((r.z0 - 4) / CHUNK);
      const cj1 = Math.floor((r.z1 + 4) / CHUNK);
      for (let cj = cj0; cj <= cj1; cj++) {
        for (let ci = ci0; ci <= ci1; ci++) {
          const ck = tileKey(ci, cj);
          if (this.chunks.has(ck)) toBuild.add(ck);
        }
      }
    }
    for (const ck of toBuild) this.rebuildChunk(ck);
  }

  // ---------------------------------------------------------------------------
  // 查询：到最近小路的有符号距离（路上为负）与路种
  // ---------------------------------------------------------------------------
  private query(x: number, z: number): { dist: number; kind: RoadKind | null } {
    if (!this.cells.size) return { dist: NO_PATH, kind: null };
    const list = this.buckets.get(bkey(Math.floor(x / BK), Math.floor(z / BK)));
    if (!list) return { dist: NO_PATH, kind: null };
    let best = NO_PATH;
    let kind: RoadKind | null = null;
    for (const v of list) {
      const g = this.geoms.get(v);
      if (!g) continue;
      for (const br of g.branches) {
        for (let i = 0; i < br.length - 1; i++) {
          const d = distToSegment(x, z, br[i][0], br[i][1], br[i + 1][0], br[i + 1][1]) - g.halfW;
          if (d < best) {
            best = d;
            kind = g.kind;
          }
        }
      }
    }
    return { dist: best, kind };
  }

  distance(x: number, z: number): number {
    return this.query(x, z).dist;
  }

  kindAt(x: number, z: number): RoadKind | null {
    return this.query(x, z).kind;
  }

  private index(v: number): void {
    const c = GRID.cell(v);
    const pad = 2.8;
    for (let bj = Math.floor((c.z0 - pad) / BK); bj <= Math.floor((c.z1 + pad) / BK); bj++) {
      for (let bi = Math.floor((c.x0 - pad) / BK); bi <= Math.floor((c.x1 + pad) / BK); bi++) {
        const k = bkey(bi, bj);
        let l = this.buckets.get(k);
        if (!l) this.buckets.set(k, (l = []));
        if (!l.includes(v)) l.push(v);
      }
    }
  }

  private unindex(v: number): void {
    const c = GRID.cell(v);
    const pad = 2.8;
    for (let bj = Math.floor((c.z0 - pad) / BK); bj <= Math.floor((c.z1 + pad) / BK); bj++) {
      for (let bi = Math.floor((c.x0 - pad) / BK); bi <= Math.floor((c.x1 + pad) / BK); bi++) {
        const k = bkey(bi, bj);
        const l = this.buckets.get(k);
        if (!l) continue;
        const idx = l.indexOf(v);
        if (idx >= 0) l.splice(idx, 1);
        if (!l.length) this.buckets.delete(k);
      }
    }
  }

  private buildCellGeom(v: number): CellGeom {
    const kind = this.cells.get(v)!;
    const halfW = roadHalfW(kind);
    const c = GRID.cell(v);
    const n = c.cx.length;
    const mids: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const w = c.nbr[i];
      if (w < 0 || !this.cells.has(w)) continue;
      const j = (i + 1) % n;
      mids.push([(c.cx[i] + c.cx[j]) / 2, (c.cz[i] + c.cz[j]) / 2]);
    }
    const center: [number, number] = [c.x, c.z];
    let branches: [number, number][][];
    if (mids.length === 0) {
      const a = (hash1(v) % 360) * (Math.PI / 180);
      branches = [
        [
          [c.x - Math.cos(a) * 0.45, c.z - Math.sin(a) * 0.45],
          [c.x + Math.cos(a) * 0.45, c.z + Math.sin(a) * 0.45],
        ],
      ];
    } else if (mids.length === 1) {
      branches = [quadCurve(center, [(center[0] + mids[0][0]) / 2, (center[1] + mids[0][1]) / 2], mids[0], 3)];
    } else if (mids.length === 2) {
      branches = [quadCurve(mids[0], center, mids[1], 6)];
    } else {
      branches = mids.map((m) => quadCurve(center, [(center[0] + m[0]) / 2, (center[1] + m[1]) / 2], m, 3));
    }
    return { v, kind, halfW, branches, deg: mids.length };
  }

  // ---------------------------------------------------------------------------
  // 按 25 米区块重建三维几何与路边氛围点缀
  // ---------------------------------------------------------------------------
  private rebuildChunk(ck: number): void {
    const old = this.chunks.get(ck);
    if (old) {
      this.group.remove(old.group);
      disposeGroup(old.group);
      this.chunks.delete(ck);
    }
    const ci = Math.floor(ck / 65536) - OFF;
    const cj = (ck % 65536) - OFF;
    const x0 = ci * CHUNK;
    const z0 = cj * CHUNK;
    const x1 = x0 + CHUNK;
    const z1 = z0 + CHUNK;

    const list: CellGeom[] = [];
    for (const g of this.geoms.values()) {
      const c = GRID.cell(g.v);
      if (c.x >= x0 && c.x < x1 && c.z >= z0 && c.z < z1) list.push(g);
    }
    if (!list.length) return;

    const kit = new Kit();
    for (const g of list) this.buildCellVisual(kit, g);

    const group = kit.build(`road-${ci}-${cj}`);
    // 路灯夜里脚下的暖光圈
    if (kit.lights.length) {
      const pools = new THREE.Group();
      pools.name = 'road-light-pools';
      for (const l of kit.lights) {
        const m = lightPool(l.color, l.intensity, l.distance);
        m.position.set(l.pos.x, roadSurfaceY(l.pos.x, l.pos.z) + 0.075, l.pos.z);
        pools.add(m);
      }
      group.add(pools);
    }
    this.group.add(group);
    this.chunks.set(ck, { group });
  }

  private hasLamp(v: number): boolean {
    if (!this.cells.has(v)) return false;
    if (hash1(v) % 3 !== 0) return false;
    const c = GRID.cell(v);
    for (const w of c.nbr) {
      if (w >= 0 && w < v && this.cells.has(w) && hash1(w) % 3 === 0) return false;
    }
    return true;
  }

  private buildCellVisual(kit: Kit, g: CellGeom): void {
    const rng = new Rng(hash1(g.v) ^ 0x4b1d);
    if (land.hasWater(g.v)) {
      this.buildWaterBridge(kit, g, rng);
      return;
    }
    if (g.kind === 'dirt') this.buildDirt(kit, g, rng);
    else if (g.kind === 'stone') this.buildStone(kit, g, rng);
    else if (g.kind === 'brick') this.buildBrick(kit, g, rng);
    else if (g.kind === 'garden') this.buildGarden(kit, g, rng);
    else if (g.kind === 'modern') this.buildModern(kit, g, rng);
    else if (g.kind === 'rail') this.buildRail(kit, g, rng);
    else this.buildWood(kit, g, rng);

    this.buildSlopeStairsAndRailings(kit, g, rng);
    this.buildProps(kit, g, rng);
  }

  /** 🌉 空间魔法·逢水架桥：任何道路跨过自由水系时，自动按风格变身朱红太鼓桥 / 石拱桥 / 铁道栈桥 / 原木拱桥 */
  private buildWaterBridge(kit: Kit, g: CellGeom, rng: Rng): void {
    const c = GRID.cell(g.v);
    const waterY = waterLevelForElev(land.elevOf(g.v));
    const isToriiRed = g.kind === 'brick';
    const isStone = g.kind === 'stone';
    const isModern = g.kind === 'modern';
    const isRail = g.kind === 'rail';

    const deckW = g.halfW * 2.04;
    const deckCol = isStone ? '#e6ded0' : isModern ? '#5a606c' : isToriiRed ? '#7c563b' : '#c99c6b';
    const postCol = isToriiRed ? '#d44c3c' : isStone ? '#dfd7c8' : isModern ? '#f2ece0' : '#8c5e3a';
    const railCol = isToriiRed ? '#e05845' : isStone ? '#e8e0d1' : isModern ? '#f7f3eb' : '#b27f52';
    const capCol = isToriiRed ? '#f4c75c' : isStone ? '#d1c8b8' : isModern ? '#d8d2c6' : '#d6a670';

    // 路口中央桥面衔接板
    if (g.deg !== 2) {
      const cy = roadSurfaceY(c.x, c.z);
      kit.stone.add(cyl(g.halfW * 1.05, g.halfW * 1.05, 0.14, 10), {
        m: T(c.x, cy - 0.02, c.z),
        color: deckCol,
      });
    }

    for (const br of g.branches) {
      const pts = samplePolyline(br, isRail ? 0.4 : 0.34, 0.14);
      if (!pts.length) continue;
      const ys = pts.map((s) => roadSurfaceY(s.x, s.z));

      if (isRail) {
        // 铁轨跨湖：枕木 + 双条钢轨 + 水中桥墩
        const gauge = 0.44;
        for (let i = 0; i < pts.length; i++) {
          const s = pts[i];
          const y = ys[i];
          const rotY = Math.atan2(s.tx, s.tz);
          kit.wood.add(rbox(1.58, 0.09, 0.2, 0.016), {
            m: T(s.x, y, s.z, 0, rotY, 0),
            color: i % 2 === 0 ? '#6e4e36' : '#7f5c41',
          });
          if (i % 3 === 1) {
            const nx = -s.tz;
            const nz = s.tx;
            for (const side of [-0.58, 0.58]) {
              const px = s.x + nx * side;
              const pz = s.z + nz * side;
              const gy = heightAt(px, pz);
              const pileH = Math.max(0.55, y - gy + 0.35);
              kit.wood.add(rbox(0.13, pileH, 0.13, 0.016), {
                m: T(px, y - pileH * 0.5 - 0.02, pz),
                color: P.woodDark,
              });
            }
          }
        }
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          const nxA = -a.tz;
          const nzA = a.tx;
          const nxB = -b.tz;
          const nzB = b.tx;
          for (const side of [-gauge, gauge]) {
            const ax = a.x + nxA * side;
            const az = a.z + nzA * side;
            const ay = ys[i] + 0.075;
            const bx = b.x + nxB * side;
            const bz = b.z + nzB * side;
            const by = ys[i + 1] + 0.075;
            const dx = bx - ax;
            const dy = by - ay;
            const dz = bz - az;
            const horiz = Math.hypot(dx, dz);
            const len = Math.hypot(horiz, dy);
            if (len < 0.05) continue;
            kit.metal.add(rbox(0.07, 0.07, len + 0.05, 0.01), {
              m: T((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5, -Math.atan2(dy, horiz), Math.atan2(dx, dz), 0),
              color: '#828d98',
            });
          }
        }
        continue;
      }

      // 桥面木板 / 石板 + 下部拱梁
      for (let i = 0; i < pts.length; i++) {
        const s = pts[i];
        const y = ys[i];
        const rotY = Math.atan2(s.tx, s.tz);
        const target = isStone ? kit.stone : kit.wood;
        target.add(rbox(deckW, 0.13, 0.36, 0.018), {
          m: T(s.x, y - 0.02, s.z, 0, rotY, 0),
          color: vary(deckCol, rng, 0.03, 0.02, 0),
        });
        // 每 3 段加水中桥墩
        if (i % 3 === 1) {
          const nx = -s.tz;
          const nz = s.tx;
          for (const side of [-1, 1]) {
            const px = s.x + nx * side * (g.halfW * 0.86);
            const pz = s.z + nz * side * (g.halfW * 0.86);
            const gy = heightAt(px, pz);
            const pileH = Math.max(0.45, y - gy + 0.25);
            target.add(isStone ? rbox(0.24, pileH, 0.24, 0.02) : cyl(0.09, 0.1, pileH, 7), {
              m: T(px, y - pileH * 0.5 - 0.04, pz),
              color: isStone ? '#cfc6b6' : P.woodDark,
            });
          }
        }
      }

      // 两侧风格桥栏杆（朱红拟宝珠栏杆 / 欧式矮石墙 / 原木扶手）
      const railOff = g.halfW + 0.05;
      for (let i = 0; i < pts.length; i++) {
        const s = pts[i];
        const y = ys[i];
        const nx = -s.tz;
        const nz = s.tx;
        const rotY = Math.atan2(s.tx, s.tz);
        if (i % 2 === 0 || i === pts.length - 1) {
          for (const side of [-1, 1]) {
            const px = s.x + nx * side * railOff;
            const pz = s.z + nz * side * railOff;
            const postH = isStone ? 0.62 : 0.78;
            const postKit = isStone ? kit.stone : kit.wood;
            postKit.add(rbox(isStone ? 0.14 : 0.095, postH, isStone ? 0.14 : 0.095, 0.018), {
              m: T(px, y + postH * 0.5, pz, 0, rotY, 0),
              color: postCol,
            });
            // 朱红太鼓桥顶部金色拟宝珠 / 石柱顶帽
            if (isToriiRed) {
              kit.metal.add(cyl(0.032, 0.068, 0.14, 8), { m: T(px, y + postH + 0.07, pz), color: capCol });
              kit.metal.add(sphere(0.052, 7, 6), { m: T(px, y + postH + 0.13, pz), color: capCol });
            } else {
              postKit.add(rbox(0.14, 0.06, 0.14, 0.015), { m: T(px, y + postH + 0.03, pz, 0, rotY, 0), color: capCol });
            }
          }
        }
        if (i < pts.length - 1) {
          const b = pts[i + 1];
          const nxB = -b.tz;
          const nzB = b.tx;
          for (const side of [-1, 1]) {
            const ax = s.x + nx * side * railOff;
            const az = s.z + nz * side * railOff;
            const ay = ys[i];
            const bx = b.x + nxB * side * railOff;
            const bz = b.z + nzB * side * railOff;
            const by = ys[i + 1];
            const dx = bx - ax;
            const dy = by - ay;
            const dz = bz - az;
            const horiz = Math.hypot(dx, dz);
            const len = Math.hypot(horiz, dy);
            if (len < 0.05) continue;
            const yaw = Math.atan2(dx, dz);
            const pitch = -Math.atan2(dy, horiz);
            if (isStone) {
              kit.stone.add(rbox(0.11, 0.48, len + 0.06, 0.02), {
                m: T((ax + bx) * 0.5, (ay + by) * 0.5 + 0.28, (az + bz) * 0.5, pitch, yaw, 0),
                color: railCol,
              });
            } else {
              for (const rh of [0.68, 0.36]) {
                kit.wood.add(rbox(0.075, 0.062, len + 0.06, 0.014), {
                  m: T((ax + bx) * 0.5, (ay + by) * 0.5 + rh, (az + bz) * 0.5, pitch, yaw, 0),
                  color: railCol,
                });
              }
            }
          }
        }
      }
    }

    // 灯笼街朱红太鼓桥中央自动挂一盏暖光和风提灯，夜间倒映水面绝美！
    if (isToriiRed && g.branches.length) {
      const cy = roadSurfaceY(c.x, c.z);
      const ref = g.branches[0];
      const tx = ref[ref.length - 1][0] - ref[0][0];
      const tz = ref[ref.length - 1][1] - ref[0][1];
      const tl = Math.hypot(tx, tz) || 1;
      const nx = -tz / tl;
      const nz = tx / tl;
      const poleSpan = g.halfW + 0.08;
      const topY = cy + 2.55;
      for (const side of [-1, 1]) {
        const px = c.x + nx * side * poleSpan;
        const pz = c.z + nz * side * poleSpan;
        kit.wood.add(cyl(0.052, 0.065, 2.6, 7), { m: T(px, cy + 1.3, pz), color: '#b83e32' });
      }
      kit.wood.add(rbox(poleSpan * 2.15, 0.07, 0.07, 0.015), {
        m: T(c.x, topY, c.z, 0, Math.atan2(tx / tl, tz / tl), 0),
        color: '#b83e32',
      });
      for (const off of [-0.62, 0, 0.62]) {
        const lx = c.x + nx * off;
        const lz = c.z + nz * off;
        const ly = topY - 0.28 - (off === 0 ? 0.08 : 0);
        kit.bulb.add(sphere(0.14, 8, 6), { m: T(lx, ly, lz, 0, 0, 0, 0.88, 1.28, 0.88), color: off === 0 ? '#ffd076' : '#ff8e66' });
      }
      kit.lights.push({ pos: new THREE.Vector3(c.x, topY - 0.35, c.z), color: '#ffc278', intensity: 1.5, distance: 6.5 });
    }
    void waterY;
  }

  /** 盘山道路自动魔法：爬坡路段自动生成实体一级级石阶/木梯 + 两侧扶手栏杆；山顶临崖路段自动长出观海木栏杆 */
  private buildSlopeStairsAndRailings(kit: Kit, g: CellGeom, rng: Rng): void {
    const isWood = g.kind === 'wood' || g.kind === 'rail';
    const isBrick = g.kind === 'brick';
    const postCol = isWood ? '#966842' : '#f3ead8';
    const railCol = isWood ? '#b88658' : '#e6d8c0';
    const capCol = isWood ? '#d4a672' : '#d89d6a';
    const stepW = g.halfW * 2.02;

    for (const br of g.branches) {
      if (polyLength(br) < 0.5) continue;

      // 1. 爬坡实体台阶 + 两侧斜向木扶手（海边小铁轨顺坡平滑爬升，不盖台阶）
      const stairPts = g.kind === 'rail' ? [] : samplePolyline(br, 0.42, 0.21);
      const stairMask: boolean[] = [];
      const stairY: number[] = [];
      for (let i = 0; i < stairPts.length; i++) {
        const s = stairPts[i];
        const ds = 0.28;
        const hA = heightAt(s.x - s.tx * ds, s.z - s.tz * ds);
        const hB = heightAt(s.x + s.tx * ds, s.z + s.tz * ds);
        const hC = heightAt(s.x, s.z);
        const grade = Math.abs(hB - hA) / (2 * ds);
        const isClimb = grade > 0.2 && hC > 0.55;
        stairMask.push(isClimb);
        stairY.push(hC);
        if (!isClimb) continue;

        const rotY = Math.atan2(s.tx, s.tz);
        const rise = Math.abs(hB - hA);
        const stepH = Math.min(0.62, Math.max(0.24, rise * 0.95 + 0.16));
        const treadY = Math.max(hC, (hA + hB) * 0.5) + 0.055;
        const stepMat = T(s.x, treadY - stepH * 0.5, s.z, 0, rotY, 0);
        if (isWood) {
          kit.wood.add(rbox(stepW, stepH, 0.46, 0.03), { m: stepMat, color: vary('#c29162', rng, 0.04, 0.04, 0.01) });
        } else if (isBrick) {
          // 灯笼街山城大阶梯：清爽雅致的奶油石阶 + 暖金石沿（京都二年坂 / 千与千寻感！）
          const stA = vary(i % 2 === 0 ? '#f0e7d6' : '#e6dcc9', rng, 0.02, 0.02, 0.008);
          kit.stone.add(rbox(stepW, stepH, 0.48, 0.03), { m: stepMat, color: stA });
          kit.stone.add(rbox(stepW + 0.05, 0.06, 0.45, 0.018), { m: T(s.x, treadY - 0.018, s.z, 0, rotY, 0), color: '#faf4e8' });
        } else {
          const stCol = vary(i % 2 === 0 ? '#dfd4c0' : '#d5c9b3', rng, 0.03, 0.03, 0.01);
          kit.stone.add(rbox(stepW, stepH, 0.48, 0.035), { m: stepMat, color: stCol });
        }

        // 台阶两侧栏杆立柱（每 2 级一根）
        if (i % 2 === 0 || i === stairPts.length - 1) {
          const nx = -s.tz;
          const nz = s.tx;
          const off = g.halfW + 0.08;
          for (const side of [-1, 1]) {
            const px = s.x + nx * side * off;
            const pz = s.z + nz * side * off;
            const py = treadY;
            kit.wood.add(rbox(0.085, 0.78, 0.085, 0.018), { m: T(px, py + 0.36, pz, 0, rotY, 0), color: postCol });
            kit.wood.add(rbox(0.115, 0.055, 0.115, 0.015), { m: T(px, py + 0.76, pz, 0, rotY, 0), color: capCol });
          }
        }
      }

      // 连接相邻台阶的斜向双层扶手横杆
      for (let i = 0; i < stairPts.length - 1; i++) {
        if (!stairMask[i] && !stairMask[i + 1]) continue;
        const a = stairPts[i];
        const b = stairPts[i + 1];
        const nxA = -a.tz;
        const nzA = a.tx;
        const nxB = -b.tz;
        const nzB = b.tx;
        const off = g.halfW + 0.08;
        for (const side of [-1, 1]) {
          const ax = a.x + nxA * side * off;
          const az = a.z + nzA * side * off;
          const ay = stairY[i] + 0.06;
          const bx = b.x + nxB * side * off;
          const bz = b.z + nzB * side * off;
          const by = stairY[i + 1] + 0.06;
          const dx = bx - ax;
          const dy = by - ay;
          const dz = bz - az;
          const horiz = Math.hypot(dx, dz);
          const len = Math.hypot(horiz, dy);
          if (len < 0.08) continue;
          const yaw = Math.atan2(dx, dz);
          const pitch = -Math.atan2(dy, horiz);
          for (const railH of [0.68, 0.36]) {
            kit.wood.add(rbox(0.065, 0.055, len + 0.06, 0.014), {
              m: T((ax + bx) * 0.5, (ay + by) * 0.5 + railH, (az + bz) * 0.5, pitch, yaw, 0),
              color: railCol,
            });
          }
        }
      }

      // 2. 山顶/高台临崖路段自动观海木栏杆（非爬坡段、一侧有明显落差且该侧无相邻道路）
      const railPts = samplePolyline(br, 0.92, 0.25);
      for (const side of [-1, 1]) {
        const edgePts: { x: number; y: number; z: number; rotY: number; cliff: boolean }[] = [];
        for (const s of railPts) {
          const nx = -s.tz;
          const nz = s.tx;
          const off = g.halfW + 0.1;
          const ex = s.x + nx * side * off;
          const ez = s.z + nz * side * off;
          const ey = heightAt(ex, ez);
          const ox = ex + nx * side * 1.35;
          const oz = ez + nz * side * 1.35;
          const outV = GRID.at(ox, oz);
          const hasNbrRoad = outV >= 0 && outV !== g.v && this.cells.has(outV);
          const ds = 0.28;
          const grade = Math.abs(heightAt(s.x + s.tx * ds, s.z + s.tz * ds) - heightAt(s.x - s.tx * ds, s.z - s.tz * ds)) / (2 * ds);
          const isCliff = !hasNbrRoad && grade <= 0.2 && ey > 1.35 && ey - heightAt(ox, oz) > 0.78;
          edgePts.push({ x: ex, y: ey, z: ez, rotY: Math.atan2(s.tx, s.tz), cliff: isCliff });
        }
        for (let i = 0; i < edgePts.length; i++) {
          const p = edgePts[i];
          if (!p.cliff) continue;
          kit.wood.add(rbox(0.08, 0.74, 0.08, 0.016), { m: T(p.x, p.y + 0.35, p.z, 0, p.rotY, 0), color: postCol });
          kit.wood.add(rbox(0.11, 0.05, 0.11, 0.014), { m: T(p.x, p.y + 0.73, p.z, 0, p.rotY, 0), color: capCol });
          const next = edgePts[i + 1];
          if (next && next.cliff) {
            const dx = next.x - p.x;
            const dy = next.y - p.y;
            const dz = next.z - p.z;
            const horiz = Math.hypot(dx, dz);
            const len = Math.hypot(horiz, dy);
            if (len > 0.1 && len < 1.8) {
              const yaw = Math.atan2(dx, dz);
              const pitch = -Math.atan2(dy, horiz);
              for (const rh of [0.64, 0.34]) {
                kit.wood.add(rbox(0.06, 0.05, len + 0.05, 0.012), {
                  m: T((p.x + next.x) * 0.5, (p.y + next.y) * 0.5 + rh, (p.z + next.z) * 0.5, pitch, yaw, 0),
                  color: railCol,
                });
              }
            }
          }
        }
      }
    }
  }

  /** 乡村小路：土路为主，点缀零星暖色踏脚石与小卵石 */
  private buildDirt(kit: Kit, g: CellGeom, rng: Rng): void {
    for (const br of g.branches) {
      for (const s of samplePolyline(br, 1.35, 0.35 + rng.range(0, 0.35))) {
        if (!rng.chance(0.62)) continue;
        const nx = -s.tz;
        const nz = s.tx;
        const off = rng.jitter(0.32);
        const px = s.x + nx * off;
        const pz = s.z + nz * off;
        const sc = rng.range(0.24, 0.38);
        kit.stone.add(slabGeometry(rng), {
          m: alignToGround(px, pz, rng.range(0, Math.PI * 2), sc, -0.025, 0.6),
          color: vary(rng.pick(PATH_STONES), rng, 0.04, 0.03, 0),
        });
      }
    }
  }

  /** 石板路：密铺暖色不规则石板，随坡度自然起伏 */
  private buildStone(kit: Kit, g: CellGeom, rng: Rng): void {
    const c = GRID.cell(g.v);
    if (g.deg !== 2) {
      kit.stone.add(slabGeometry(rng), {
        m: alignToGround(c.x, c.z, rng.range(0, Math.PI * 2), 0.56, -0.015, 0.65),
        color: vary(rng.pick(PATH_STONES), rng, 0.04, 0.03, 0),
      });
    }
    for (const br of g.branches) {
      let row = 0;
      for (const s of samplePolyline(br, 0.66, 0.25)) {
        const nx = -s.tz;
        const nz = s.tx;
        const alt = row++ % 2 === 0 ? 1 : -1;
        // 宽一点的石板双排错缝铺开
        for (const side of [-0.42, 0.42]) {
          const px = s.x + nx * (side + alt * 0.08 + rng.jitter(0.08)) + s.tx * rng.jitter(0.06);
          const pz = s.z + nz * (side + alt * 0.08 + rng.jitter(0.08)) + s.tz * rng.jitter(0.06);
          const sc = rng.range(0.36, 0.48);
          kit.stone.add(slabGeometry(rng), {
            m: alignToGround(px, pz, Math.atan2(s.tx, s.tz) + rng.jitter(0.45), sc, -0.015, 0.72),
            color: vary(rng.pick(PATH_STONES), rng, 0.04, 0.03, 0),
          });
        }
        // 中间补一颗小石块
        if (rng.chance(0.55)) {
          const px = s.x + rng.jitter(0.14);
          const pz = s.z + rng.jitter(0.14);
          kit.stone.add(slabGeometry(rng), {
            m: alignToGround(px, pz, rng.range(0, Math.PI * 2), rng.range(0.22, 0.3), -0.02, 0.65),
            color: vary(rng.pick(PATH_STONES), rng, 0.05, 0.03, 0),
          });
        }
      }
    }
  }

  /** 祭典灯笼街（《千与千寻》/ 日式夏日祭浪漫商业步行街）：
   *   清爽雅致的浅奶油方格广场石砖 + 跨街双侧深木灯杆 + 柔和下垂的暖光日式纸灯笼串（黄昏与月夜亮起璀璨光廊！） */
  private buildBrick(kit: Kit, g: CellGeom, rng: Rng): void {
    const c = GRID.cell(g.v);
    const hw = g.halfW;
    const baseStone = new THREE.Color('#eee5d4');
    const midStone = new THREE.Color('#f5eee0');
    const curb = new THREE.Color('#dfd3bf');
    const curbEdge = new THREE.Color('#c7baa4');
    const profile = [
      { u: -hw - 0.1, dy: -0.05, col: curbEdge },
      { u: -hw + 0.02, dy: 0.078, col: curb },
      { u: -hw + 0.16, dy: 0.078, col: curb },
      { u: -hw + 0.18, dy: 0.048, col: baseStone },
      { u: 0, dy: 0.058, col: midStone },
      { u: hw - 0.18, dy: 0.048, col: baseStone },
      { u: hw - 0.16, dy: 0.078, col: curb },
      { u: hw - 0.02, dy: 0.078, col: curb },
      { u: hw + 0.1, dy: -0.05, col: curbEdge },
    ];
    const plazaOnly = [
      { u: -hw + 0.05, dy: 0.046, col: baseStone },
      { u: 0, dy: 0.06, col: midStone },
      { u: hw - 0.05, dy: 0.046, col: baseStone },
    ];
    if (g.deg !== 2) {
      addConformalDisk(kit.stone, c.x, c.z, hw + 0.03, 0.062, 0.046, midStone, 16);
    }

    const tilePalette = ['#f4ede0', '#ece2cf', '#f7f1e5', '#e7dcc8'];
    for (const br of g.branches) {
      if (g.deg >= 3) {
        addConformalStrip(kit.stone, br, plazaOnly);
        addConformalStrip(kit.stone, br, profile, (x, z) => Math.hypot(x - c.x, z - c.z) < hw * 0.82);
      } else {
        addConformalStrip(kit.stone, br, profile);
      }
      // 柔和的浅奶油广场拼砖纹（绝不抢房子色彩）
      let row = 0;
      for (const s of samplePolyline(br, 0.56, 0.28)) {
        const nx = -s.tz;
        const nz = s.tx;
        const rotY = Math.atan2(s.tx, s.tz);
        const shift = (row++ % 2) * 0.22;
        for (const u of [-0.56 + shift, -0.02 + shift, 0.52 + shift]) {
          if (Math.abs(u) > hw - 0.22) continue;
          const px = s.x + nx * u;
          const pz = s.z + nz * u;
          const py = heightAt(px, pz) + 0.058;
          kit.stone.add(rbox(0.42, 0.026, 0.42, 0.01), {
            m: T(px, py, pz, 0, rotY, 0),
            color: vary(rng.pick(tilePalette), rng, 0.018, 0.018, 0.005),
          });
        }
      }
    }

    // 跨街日式祭典纸灯笼串拱廊（选中心切线，每隔一格稳稳架起一座暖光灯笼廊！）
    const mainBr = g.branches[0];
    if (mainBr && mainBr.length >= 2 && hash1(g.v ^ 0x52a) % 2 === 0) {
      const midI = Math.floor(mainBr.length / 2);
      const p0 = mainBr[Math.max(0, midI - 1)];
      const p1 = mainBr[Math.min(mainBr.length - 1, midI)];
      const mx = (p0[0] + p1[0]) * 0.5;
      const mz = (p0[1] + p1[1]) * 0.5;
      let tx = p1[0] - p0[0];
      let tz = p1[1] - p0[1];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      const nx = -tz;
      const nz = tx;
      const spanHalf = hw + 0.2;
      const lx = mx - nx * spanHalf;
      const lz = mz - nz * spanHalf;
      const rx = mx + nx * spanHalf;
      const rz = mz + nz * spanHalf;
      const ly = heightAt(lx, lz);
      const ry = heightAt(rx, rz);

      if (ly > 0.45 && ry > 0.45 && !this.blocked(lx, lz, 0.28) && !this.blocked(rx, rz, 0.28)) {
        const poleH = 2.48;
        const topY = Math.max(ly, ry) + poleH;
        const rotAlong = Math.atan2(nx, nz);

        // 两侧复古深木细柱 + 石墩底座 + 暖金柱顶球
        for (const [px, pz, py] of [
          [lx, lz, ly],
          [rx, rz, ry],
        ] as [number, number, number][]) {
          const h = topY - py;
          kit.stone.add(cyl(0.11, 0.14, 0.22, 8), { m: T(px, py + 0.1, pz), color: '#cfc4b2' });
          kit.wood.add(cyl(0.052, 0.065, h, 8), { m: T(px, py + h * 0.5, pz), color: '#5c4132' });
          kit.metal.add(sphere(0.085, 8, 6), { m: T(px, topY + 0.05, pz), color: '#e6b85c' });
        }

        // 柔和下垂的跨街灯绳 + 5 盏饱满发光的日式提灯纸灯笼！
        const lanternCols = ['#ff9c6e', '#ffcf74', '#f26e5c', '#ffcf74', '#ff9c6e'];
        const count = lanternCols.length;
        let prevX = lx;
        let prevY = topY - 0.06;
        let prevZ = lz;
        for (let i = 0; i <= count; i++) {
          const u = i / (count + 1);
          const sag = Math.sin(u * Math.PI) * 0.34;
          const x = lx + (rx - lx) * u;
          const z = lz + (rz - lz) * u;
          const y = topY - 0.06 - sag;
          if (i > 0) {
            const dx = x - prevX;
            const dy = y - prevY;
            const dz = z - prevZ;
            const hLen = Math.hypot(dx, dz);
            const len = Math.hypot(hLen, dy);
            kit.metal.add(rbox(0.022, 0.022, len + 0.02, 0.004), {
              m: T((prevX + x) * 0.5, (prevY + y) * 0.5, (prevZ + z) * 0.5, -Math.atan2(dy, hLen), Math.atan2(dx, dz), 0),
              color: '#3f3632',
            });
          }
          prevX = x;
          prevY = y;
          prevZ = z;
          if (i >= 1 && i <= count) {
            const lc = lanternCols[i - 1];
            const cy = y - 0.17;
            // 小吊绳 + 上下黑木提灯盖 + 圆润发光纸灯笼主体
            kit.metal.add(cyl(0.01, 0.01, 0.09, 5), { m: T(x, y - 0.045, z), color: '#3f3632' });
            kit.wood.add(cyl(0.075, 0.075, 0.032, 10), { m: T(x, cy + 0.125, z), color: '#42322b' });
            kit.wood.add(cyl(0.068, 0.068, 0.03, 10), { m: T(x, cy - 0.125, z), color: '#42322b' });
            kit.bulb.add(sphere(0.135, 10, 8), { m: T(x, cy, z, 0, rotAlong, 0, 0.94, 1.06, 0.94), color: lc });
          }
        }
        // 最后一段连到右侧灯杆
        const dx = rx - prevX;
        const dy = topY - 0.06 - prevY;
        const dz = rz - prevZ;
        const hLen = Math.hypot(dx, dz);
        const len = Math.hypot(hLen, dy);
        kit.metal.add(rbox(0.022, 0.022, len + 0.02, 0.004), {
          m: T((prevX + rx) * 0.5, (prevY + topY - 0.06) * 0.5, (prevZ + rz) * 0.5, -Math.atan2(dy, hLen), Math.atan2(dx, dz), 0),
          color: '#3f3632',
        });

        // 夜间温柔暖橘照明光晕
        kit.lights.push({ pos: new THREE.Vector3(mx, topY - 0.55, mz), color: '#ffd088', intensity: 1.35, distance: 8.0 });
      }
    }
  }

  /** 汀步花径：浅奶油圆润石汀步 + 石缝间自然绽放的粉白黄紫小花丛 */
  private buildGarden(kit: Kit, g: CellGeom, rng: Rng): void {
    const c = GRID.cell(g.v);
    const flowerCols = [P.flowerPink, P.flowerRose, '#ffe484', P.flowerLavender, '#fffaf2'];
    if (g.deg !== 2) {
      kit.stone.add(slabGeometry(rng), {
        m: alignToGround(c.x, c.z, rng.range(0, Math.PI * 2), 0.54, -0.008, 0.65),
        color: vary('#efe7d8', rng, 0.03, 0.02, 0),
      });
    }
    for (const br of g.branches) {
      let stepIdx = 0;
      for (const s of samplePolyline(br, 0.72, 0.28)) {
        const nx = -s.tz;
        const nz = s.tx;
        const sway = (stepIdx++ % 2 === 0 ? 1 : -1) * 0.17 + rng.jitter(0.06);
        const px = s.x + nx * sway;
        const pz = s.z + nz * sway;
        const sc = rng.range(0.42, 0.54);
        kit.stone.add(slabGeometry(rng), {
          m: alignToGround(px, pz, Math.atan2(s.tx, s.tz) + rng.jitter(0.5), sc, -0.008, 0.68),
          color: vary(stepIdx % 2 === 0 ? '#f3ece0' : '#e9dfd0', rng, 0.03, 0.02, 0),
        });
        // 石汀步两侧点缀温柔的小花簇与嫩叶
        for (const side of [-1, 1]) {
          if (!rng.chance(0.72)) continue;
          const fx = s.x + nx * (side * rng.range(0.54, 0.78)) + s.tx * rng.jitter(0.18);
          const fz = s.z + nz * (side * rng.range(0.54, 0.78)) + s.tz * rng.jitter(0.18);
          const fy = heightAt(fx, fz);
          if (fy < 0.45) continue;
          kit.leaves.add(sphere(rng.range(0.11, 0.16), 7, 5), {
            m: T(fx, fy + 0.05, fz, 0, 0, 0, 1.2, 0.58, 1.2),
            color: vary(P.leaf2, rng, 0.05, 0.04, 0.01),
            attrs: { wind: 0.12 },
          });
          const fCol = rng.pick(flowerCols);
          for (let b = 0; b < 2; b++) {
            kit.flowers.add(sphere(rng.range(0.058, 0.088), 7, 5), {
              m: T(fx + rng.jitter(0.09), fy + 0.11 + rng.range(0, 0.04), fz + rng.jitter(0.09)),
              color: fCol,
              attrs: { wind: 0.16 },
            });
          }
        }
      }
    }
  }

  /** 海边小铁轨：深木枕木 + 双条银灰钢轨（可一直铺进浅海变成《千与千寻》海上小铁道！） */
  private buildRail(kit: Kit, g: CellGeom, rng: Rng): void {
    const gauge = 0.44;
    const sleeperW = 1.48;
    for (const br of g.branches) {
      const pts = samplePolyline(br, 0.42, 0.18);
      const ys = pts.map((s) => Math.max(heightAt(s.x, s.z) + 0.075, 0.28));
      for (let i = 0; i < pts.length; i++) {
        const s = pts[i];
        const y = ys[i];
        const rotY = Math.atan2(s.tx, s.tz);
        // 横铺实木枕木
        kit.wood.add(rbox(sleeperW, 0.075, 0.18, 0.014), {
          m: T(s.x, y, s.z, 0, rotY + rng.jitter(0.012), 0),
          color: vary(i % 3 === 0 ? '#6e4e36' : '#7f5c41', rng, 0.04, 0.03, 0.01),
        });
        // 如果伸进浅滩或海面：每隔 3 根枕木打一对水中木桥桩，支撑起梦幻海上小铁道
        const gy0 = heightAt(s.x, s.z);
        if (gy0 < 0.2 && i % 3 === 1) {
          const nx = -s.tz;
          const nz = s.tx;
          for (const side of [-0.54, 0.54]) {
            const px = s.x + nx * side;
            const pz = s.z + nz * side;
            const gy = heightAt(px, pz);
            const pileH = Math.max(0.55, y - gy + 0.35);
            kit.wood.add(rbox(0.11, pileH, 0.11, 0.014), {
              m: T(px, y - pileH * 0.5 - 0.02, pz),
              color: P.woodDark,
            });
          }
        }
      }
      // 双条连续银灰金属钢轨，顺着曲线与山坡平滑起伏
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const nxA = -a.tz;
        const nzA = a.tx;
        const nxB = -b.tz;
        const nzB = b.tx;
        for (const side of [-gauge, gauge]) {
          const ax = a.x + nxA * side;
          const az = a.z + nzA * side;
          const ay = ys[i] + 0.068;
          const bx = b.x + nxB * side;
          const bz = b.z + nzB * side;
          const by = ys[i + 1] + 0.068;
          const dx = bx - ax;
          const dy = by - ay;
          const dz = bz - az;
          const horiz = Math.hypot(dx, dz);
          const len = Math.hypot(horiz, dy);
          if (len < 0.05) continue;
          const yaw = Math.atan2(dx, dz);
          const pitch = -Math.atan2(dy, horiz);
          kit.metal.add(rbox(0.068, 0.068, len + 0.05, 0.01), {
            m: T((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5, pitch, yaw, 0),
            color: '#7f8994',
          });
        }
      }
    }
  }

  /** 现代道路：贴地柔和深灰沥青 + 浅石路缘 + 奶油白虚线与路口斑马线 */
  private buildModern(kit: Kit, g: CellGeom, rng: Rng): void {
    const c = GRID.cell(g.v);
    const hw = g.halfW;
    const asphalt = vary('#535863', rng, 0.01, 0.015, 0.005);
    const asphaltMid = asphalt.clone().multiplyScalar(1.04);
    const curb = new THREE.Color('#ddd6c8');
    const curbEdge = new THREE.Color('#c3bbb0');
    const stripe = new THREE.Color('#f6f0e2');

    const roadProfile = [
      { u: -hw - 0.14, dy: -0.06, col: curbEdge },
      { u: -hw - 0.02, dy: 0.088, col: curb },
      { u: -hw + 0.15, dy: 0.088, col: curb },
      { u: -hw + 0.18, dy: 0.048, col: asphalt },
      { u: 0, dy: 0.062, col: asphaltMid },
      { u: hw - 0.18, dy: 0.048, col: asphalt },
      { u: hw - 0.15, dy: 0.088, col: curb },
      { u: hw + 0.02, dy: 0.088, col: curb },
      { u: hw + 0.14, dy: -0.06, col: curbEdge },
    ];
    const asphaltOnly = [
      { u: -hw + 0.06, dy: 0.044, col: asphalt },
      { u: 0, dy: 0.064, col: asphaltMid },
      { u: hw - 0.06, dy: 0.044, col: asphalt },
    ];
    const dashProfile = [
      { u: -0.055, dy: 0.072, col: stripe },
      { u: 0.055, dy: 0.072, col: stripe },
    ];

    if (g.deg !== 2) {
      // 路口与尽头用圆盘无缝衔接
      addConformalDisk(kit.stone, c.x, c.z, hw + 0.02, 0.064, 0.045, asphalt, 16);
    }

    for (const br of g.branches) {
      if (g.deg >= 3) {
        // 岔口：整段铺沥青，离路口中心稍远再画路缘
        addConformalStrip(kit.stone, br, asphaltOnly);
        addConformalStrip(kit.stone, br, roadProfile, (x, z) => Math.hypot(x - c.x, z - c.z) < hw * 0.82);
      } else {
        addConformalStrip(kit.stone, br, roadProfile);
      }
      // 奶油白虚线
      const len = polyLength(br);
      const samples = samplePolyline(br, 0.35, 0.15);
      for (let i = 0; i < samples.length - 1; i++) {
        const s0 = samples[i];
        const s1 = samples[i + 1];
        if (g.deg >= 3 && Math.hypot(s0.x - c.x, s0.z - c.z) < hw * 0.95) continue;
        if (Math.floor(s0.s / 0.72) % 2 !== 0) continue;
        addConformalStrip(
          kit.plaster,
          [
            [s0.x, s0.z],
            [s1.x, s1.z],
          ],
          dashProfile,
        );
      }
      // 3+ 岔口处加一道小斑马线
      if (g.deg >= 3 && len > hw * 0.9) {
        const cw = samplePolyline(br, 0.1, Math.min(len - 0.25, hw * 0.98))[0];
        if (cw) {
          const nx = -cw.tz;
          const nz = cw.tx;
          for (let k = -2; k <= 2; k++) {
            const bx = cw.x + nx * (k * 0.36);
            const bz = cw.z + nz * (k * 0.36);
            const y = heightAt(bx, bz) + 0.073;
            kit.plaster.add(rbox(0.16, 0.016, 0.52, 0.004), {
              m: T(bx, y, bz, 0, Math.atan2(cw.tx, cw.tz), 0),
              color: stripe,
            });
          }
        }
      }
    }
  }

  /** 木栈道：横铺温暖木板 + 枕木纵梁 + 短木桩（可一直延伸到沙滩与浅海，临海尽头自动长出木栈桥码头与摇桨小木船） */
  private buildWood(kit: Kit, g: CellGeom, rng: Rng): void {
    const hw = g.halfW;
    const c = GRID.cell(g.v);
    const plankW = hw * 1.92;
    for (const br of g.branches) {
      let n = 0;
      for (const s of samplePolyline(br, 0.31, 0.14)) {
        const gy0 = heightAt(s.x, s.z);
        const y = Math.max(gy0 + 0.13, 0.34);
        const rot = Math.atan2(s.tx, s.tz);
        kit.wood.add(rbox(plankW, 0.055, 0.23, 0.012), {
          m: T(s.x, y, s.z, 0, rot + rng.jitter(0.015), 0),
          color: vary(n % 4 === 0 ? P.wood : P.woodLight, rng, 0.05, 0.04, 0.01),
        });
        // 每 4 块木板下面打一对木桩（浅滩/海面处木桩一直扎进海底）
        if (n++ % 4 === 1) {
          const nx = -s.tz;
          const nz = s.tx;
          for (const side of [-hw * 0.72, hw * 0.72]) {
            const px = s.x + nx * side;
            const pz = s.z + nz * side;
            const gy = heightAt(px, pz);
            const pileH = Math.max(0.55, y - gy + 0.38);
            kit.wood.add(rbox(0.11, pileH, 0.11, 0.015), {
              m: T(px, y - pileH / 2 - 0.02, pz),
              color: P.woodDark,
            });
          }
        }
      }
    }
    const cy = Math.max(heightAt(c.x, c.z) + 0.135, 0.345);
    if (g.deg !== 2) {
      kit.wood.add(rbox(plankW * 0.9, 0.055, plankW * 0.9, 0.015), {
        m: T(c.x, cy, c.z, 0, (hash1(g.v) % 360) * 0.01, 0),
        color: vary(P.woodLight, rng, 0.04, 0.03, 0),
      });
    }
    // 临海尽头的木栈道（g.deg <= 1 且靠近海岸或已在浅滩）：朝大海方向自动伸出木栈桥码头 + 摇桨小木船！
    if (g.deg <= 1 && heightAt(c.x, c.z) < 1.38) {
      let bestH = Infinity;
      let seaDir: [number, number] | null = null;
      let startDist = 0.6;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const dx = Math.cos(a);
        const dz = Math.sin(a);
        const hFar = heightAt(c.x + dx * 4.5, c.z + dz * 4.5);
        if (hFar < 0.05 && hFar < bestH && !this.blocked(c.x + dx * 2.5, c.z + dz * 2.5, 0.8)) {
          bestH = hFar;
          seaDir = [dx, dz];
          // 找到水岸交界处作为栈桥入海起点
          startDist = 0.4;
          for (let d = 0.4; d <= 2.4; d += 0.4) {
            if (heightAt(c.x + dx * d, c.z + dz * d) > 0.48) startDist = d;
          }
        }
      }
      if (seaDir) {
        buildSeasidePierAndBoat(kit, rng, c.x + seaDir[0] * startDist, c.z + seaDir[1] * startDist, seaDir[0], seaDir[1]);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 路边氛围感点缀：风格匹配的路灯、长椅、木栅栏、指路牌、花坛、迷你站牌
  // ---------------------------------------------------------------------------
  private buildProps(kit: Kit, g: CellGeom, rng: Rng): void {
    const br = g.branches[0];
    if (!br || br.length < 2) return;
    const midIdx = Math.floor(br.length / 2);
    const p0 = br[Math.max(0, midIdx - 1)];
    const p1 = br[Math.min(br.length - 1, midIdx)];
    const mx = (p0[0] + p1[0]) / 2;
    const mz = (p0[1] + p1[1]) / 2;
    let tx = p1[0] - p0[0];
    let tz = p1[1] - p0[1];
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    const nx = -tz;
    const nz = tx;

    const minH = g.kind === 'wood' || g.kind === 'rail' ? 0.14 : 0.48;
    const canPlace = (x: number, z: number, r: number) => {
      if (heightAt(x, z) < minH) return false;
      if (normalAt(x, z).y < 0.8) return false;
      if (this.distance(x, z) < 0.22) return false;
      if (this.blocked(x, z, r)) return false;
      return true;
    };

    const pickSide = (off: number, r: number, pref: number): { x: number; z: number; side: number } | null => {
      for (const side of [pref, -pref]) {
        const x = mx + nx * off * side;
        const z = mz + nz * off * side;
        if (canPlace(x, z, r)) return { x, z, side };
      }
      return null;
    };

    const pref = hash1(g.v ^ 0x77) % 2 === 0 ? 1 : -1;
    const off = g.halfW + (g.kind === 'modern' ? 0.56 : 0.48);

    // 1. 路灯（每 2–3 格一盏，绝不扎堆；灯笼街自带跨街暖光灯笼廊，跳过重复路灯）
    if (g.kind !== 'brick' && this.hasLamp(g.v)) {
      const spot = pickSide(off, 0.45, pref);
      if (spot) {
        const y = heightAt(spot.x, spot.z);
        // 朝向路面中心
        const faceRoad = Math.atan2(-nx * spot.side, -nz * spot.side);
        if (g.kind === 'dirt') rusticLampPost(kit, rng, spot.x, y, spot.z, faceRoad);
        else if (g.kind === 'stone') lampPost(kit, rng, spot.x, y, spot.z);
        else if (g.kind === 'modern') modernLampPost(kit, rng, spot.x, y, spot.z, faceRoad);
        else bollardLamp(kit, rng, spot.x, y, spot.z);
      }
      return;
    }

    // 2. 其余路边点缀
    const roll = (hash1(g.v ^ 0x31a) % 100) / 100;
    if (g.kind === 'dirt') {
      if (g.deg >= 3 && roll < 0.65) {
        const spot = pickSide(off + 0.1, 0.4, pref);
        if (spot) signPost(kit, rng, spot.x, heightAt(spot.x, spot.z), spot.z, Math.atan2(tx, tz));
      } else if (g.deg === 2 && roll < 0.4) {
        const spot = pickSide(off + 0.12, 0.7, pref);
        if (spot) rusticFence(kit, rng, spot.x, heightAt(spot.x, spot.z), spot.z, Math.atan2(-tz, tx));
      } else if (roll > 0.85) {
        const spot = pickSide(off + 0.08, 0.4, pref);
        if (spot) crate(kit, rng, spot.x, heightAt(spot.x, spot.z), spot.z, rng.range(0, 6.2), 0.44, P.flowerYellow);
      }
    } else if (g.kind === 'stone' || g.kind === 'brick') {
      if (roll < 0.28) {
        const spot = pickSide(off + 0.22, 0.75, pref);
        if (spot) bench(kit, rng, spot.x, heightAt(spot.x, spot.z), spot.z, Math.atan2(-nx * spot.side, -nz * spot.side));
      } else if (roll < 0.65) {
        const spot = pickSide(off + 0.08, 0.45, pref);
        if (spot) roadPlanter(kit, rng, spot.x, heightAt(spot.x, spot.z), spot.z, Math.atan2(-nx * spot.side, -nz * spot.side), false);
      }
    } else if (g.kind === 'garden') {
      if (roll < 0.42) {
        const spot = pickSide(off + 0.08, 0.45, pref);
        if (spot) roadPlanter(kit, rng, spot.x, heightAt(spot.x, spot.z), spot.z, Math.atan2(-nx * spot.side, -nz * spot.side), false);
      } else if (roll < 0.68) {
        const spot = pickSide(g.halfW + 0.16, 0.25, pref);
        if (spot) bollardLamp(kit, rng, spot.x, heightAt(spot.x, spot.z), spot.z, 0.6);
      }
    } else if (g.kind === 'rail') {
      if (roll < 0.28) {
        const spot = pickSide(off + 0.1, 0.4, pref);
        if (spot) signPost(kit, rng, spot.x, heightAt(spot.x, spot.z), spot.z, Math.atan2(tx, tz));
      } else if (roll < 0.5) {
        const spot = pickSide(off + 0.22, 0.75, pref);
        if (spot) bench(kit, rng, spot.x, heightAt(spot.x, spot.z), spot.z, Math.atan2(-nx * spot.side, -nz * spot.side));
      }
    } else if (g.kind === 'modern') {
      if (roll < 0.24) {
        const spot = pickSide(off + 0.24, 0.78, pref);
        if (spot) bench(kit, rng, spot.x, heightAt(spot.x, spot.z), spot.z, Math.atan2(-nx * spot.side, -nz * spot.side));
      } else if (roll < 0.4) {
        const spot = pickSide(off + 0.12, 0.45, pref);
        if (spot) busStopSign(kit, rng, spot.x, heightAt(spot.x, spot.z), spot.z, Math.atan2(-nx * spot.side, -nz * spot.side));
      } else if (roll < 0.72) {
        const spot = pickSide(off + 0.12, 0.45, pref);
        if (spot) roadPlanter(kit, rng, spot.x, heightAt(spot.x, spot.z), spot.z, Math.atan2(-nx * spot.side, -nz * spot.side), true);
      }
    } else if (g.kind === 'wood' && roll < 0.32) {
      const spot = pickSide(g.halfW + 0.16, 0.25, pref);
      if (spot) bollardLamp(kit, rng, spot.x, heightAt(spot.x, spot.z), spot.z, 0.65);
    }
  }
}
