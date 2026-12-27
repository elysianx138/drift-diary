import { noise } from '../core/noise';
import { Grid } from '../town/grid';

// ---------------------------------------------------------------------------
// 陆地：哪些格子是陆地，就是全部状态。
// 海岸线 = 一个平滑的「陆地程度」场的等值线：每个格心是 1（陆地）或 0（海），
// 中间用平滑的核函数插值，再加一点噪声，海岸就有了自然的弯，不会是方方正正的格子边。
// 地形只关心「离海岸多远」（陆地上为正、海里为负），这张距离表按 25 米的块算好存着。
// ---------------------------------------------------------------------------

export const GRID_SEED = 20251119;
/** 全世界共用的一张不规则网格（房块、陆地都在它上面） */
export const GRID = new Grid(GRID_SEED);

/** 海岸所在的「陆地程度」 */
const COAST_T = 0.45;
/** 插值核半径（格心间距约 2.5–3.8 米） */
const KERNEL = 4.6;
/** 距离表的采样间距 */
const RES = 0.5;
/** 块边长（与地形块一致） */
export const TILE = 25;
const N = Math.round(TILE / RES) + 1;
/** 离海岸最远算到多少米（naturalHeight 在 -7.5..+4.5 米外高度已恒定，8 米绰绰有余且省一半计算面积） */
export const REACH = 8;
const BK = 2.5;
const NB = Math.ceil(TILE / BK);
const OFF = 32768;

export const tileKey = (i: number, j: number) => (i + OFF) * 65536 + (j + OFF);
export type LandSurface = 'grass' | 'sand' | 'rock';
import type { WaterKind } from '../core/worldTypes';
export type { WaterKind };
export type MeadowKind = 'lavender' | 'sunflower' | 'muhly' | 'tulip' | 'daisy';
export const MAX_LAND_ELEV = 3;
/** 人工湖 / 运河 / 温泉在各山丘层高的统一水平面高度 */
export const WATER_TIER_BASE = 1.04;
export const WATER_TIER_STEP = 2.25;
export const waterLevelForElev = (e: number): number => WATER_TIER_BASE + e * WATER_TIER_STEP;

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

interface CoastTile {
  i: number;
  j: number;
  /** 「陆地程度」采样（N×N） */
  L: Float32Array;
  /** 到海岸的有符号距离采样（N×N） */
  S: Float32Array;
  /** 平滑山丘高度层（0=平原，1~3=山坡/山顶） */
  E: Float32Array;
  /** 沙滩地表权重（0~1） */
  B: Float32Array;
  /** 礁岩地表权重（0~1） */
  R: Float32Array;
  /** 自由水系权重（0~1） */
  WW: Float32Array;
  /** 石砌运河权重（0~1） */
  WC: Float32Array;
  /** 秘境温泉权重（0~1） */
  WO: Float32Array;
  /** 海岸线段 [ax, az, bx, bz, ...] */
  segs: number[];
  /** 块内 2.5 米一格的线段索引 */
  bk: number[][];
}

/** Wendland 核：平滑、有限支撑 */
function kernel(d: number): number {
  if (d >= KERNEL) return 0;
  const t = 1 - d / KERNEL;
  const t2 = t * t;
  return t2 * t2 * ((4 * d) / KERNEL + 1);
}

function coastNoise(x: number, z: number): number {
  return noise.noise2(x * 0.17 + 11.3, z * 0.17 - 4.1) * 0.11 + noise.noise2(x * 0.47 - 2.7, z * 0.47 + 8.8) * 0.035;
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(px - ax - vx * t, pz - az - vz * t);
}

export class Land {
  /** 陆地格 */
  readonly cells = new Set<number>();
  /** 格子的堆山层高（1..MAX_LAND_ELEV；缺省为 0 平原） */
  readonly elev = new Map<number, number>();
  /** 格子的基础地貌材质（'sand' | 'rock'；缺省为 'grass'） */
  readonly surface = new Map<number, LandSurface>();
  /** 格子的自由水系类型（清澈溪湖 / 石砌运河 / 秘境温泉） */
  readonly water = new Map<number, WaterKind>();
  /** 格子的漫山花海类型（薰衣草 / 向日葵 / 粉黛草 / 郁金香 / 白雏菊） */
  readonly meadow = new Map<number, MeadowKind>();
  private tiles = new Map<number, CoastTile>();
  /** 陆地格的范围（镜头、阴影用） */
  bounds: Rect = { x0: 0, z0: 0, x1: 0, z1: 0 };
  /** 状态改变的次数（缓存失效用） */
  version = 0;

  constructor(readonly grid: Grid) {}

  has(v: number): boolean {
    return this.cells.has(v);
  }

  elevOf(v: number): number {
    return this.elev.get(v) ?? 0;
  }

  surfaceOf(v: number): LandSurface {
    return this.surface.get(v) ?? 'grass';
  }

  waterOf(v: number): WaterKind | null {
    return this.water.get(v) ?? null;
  }

  hasWater(v: number): boolean {
    return this.water.has(v);
  }

  meadowOf(v: number): MeadowKind | null {
    return this.meadow.get(v) ?? null;
  }

  hasMeadow(v: number): boolean {
    return this.meadow.has(v);
  }

  /** 一点所在的格子是不是陆地 */
  isLandAt(x: number, z: number): boolean {
    const v = this.grid.at(x, z);
    return v >= 0 && this.cells.has(v);
  }

  // ---------------------------------------------------------------------------
  // 修改（返回需要重算地形的范围）
  // ---------------------------------------------------------------------------
  set(add: number[], remove: number[] = []): Rect | null {
    const changed: number[] = [];
    for (const v of add) {
      if (this.cells.has(v)) continue;
      this.cells.add(v);
      changed.push(v);
    }
    for (const v of remove) {
      if (!this.cells.has(v)) continue;
      this.cells.delete(v);
      this.elev.delete(v);
      this.surface.delete(v);
      this.water.delete(v);
      this.meadow.delete(v);
      changed.push(v);
    }
    if (!changed.length) return null;
    this.version++;
    let r: Rect = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    for (const v of changed) {
      const c = this.grid.cell(v);
      r = { x0: Math.min(r.x0, c.x0), z0: Math.min(r.z0, c.z0), x1: Math.max(r.x1, c.x1), z1: Math.max(r.z1, c.z1) };
    }
    this.updateBounds();
    // 「陆地程度」在格子外一个核半径内会变；距离表再往外 REACH 米都会变
    const lr = { x0: r.x0 - KERNEL, z0: r.z0 - KERNEL, x1: r.x1 + KERNEL, z1: r.z1 + KERNEL };
    const sr = { x0: lr.x0 - REACH, z0: lr.z0 - REACH, x1: lr.x1 + REACH, z1: lr.z1 + REACH };
    // 新出现陆地的地方：周围的块都要建起来
    for (const [i, j] of this.tilesIn(sr)) {
      if (!this.tiles.has(tileKey(i, j))) this.tiles.set(tileKey(i, j), this.emptyTile(i, j));
    }
    for (const [i, j] of this.tilesIn(lr)) {
      const t = this.tiles.get(tileKey(i, j));
      if (t) this.computeField(t, lr);
    }
    for (const [i, j] of this.tilesIn(sr)) {
      const t = this.tiles.get(tileKey(i, j));
      if (t) this.computeDistance(t, sr);
    }
    // 整块都在远海里（离海岸超过 REACH 且没有陆地）：收掉，避免涂远再撤销留下空块
    for (const [i, j] of this.tilesIn(sr)) {
      const k = tileKey(i, j);
      const t = this.tiles.get(k);
      if (!t || t.segs.length) continue;
      let any = false;
      for (let q = 0; q < t.S.length; q++) {
        if (t.S[q] > -REACH + 1e-4 || t.L[q] > 1e-4) {
          any = true;
          break;
        }
      }
      if (!any) this.tiles.delete(k);
    }
    return sr;
  }

  /** 修改已有陆地格的山丘高度或地表材质（草地 / 沙滩 / 礁岩），返回需要重烘地形的范围 */
  setProps(elevList: [number, number][], surfList: [number, LandSurface][] = []): Rect | null {
    const changed: number[] = [];
    for (const [v, rawE] of elevList) {
      const e = Math.max(0, Math.min(MAX_LAND_ELEV, Math.round(rawE)));
      const prev = this.elevOf(v);
      if (prev === e) continue;
      if (e === 0) this.elev.delete(v);
      else this.elev.set(v, e);
      changed.push(v);
    }
    for (const [v, sf] of surfList) {
      const prev = this.surfaceOf(v);
      if (prev === sf) continue;
      if (sf === 'grass') this.surface.delete(v);
      else this.surface.set(v, sf);
      changed.push(v);
    }
    if (!changed.length) return null;
    this.version++;
    let r: Rect = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    for (const v of changed) {
      const c = this.grid.cell(v);
      r = { x0: Math.min(r.x0, c.x0), z0: Math.min(r.z0, c.z0), x1: Math.max(r.x1, c.x1), z1: Math.max(r.z1, c.z1) };
    }
    const lr = { x0: r.x0 - KERNEL - 0.6, z0: r.z0 - KERNEL - 0.6, x1: r.x1 + KERNEL + 0.6, z1: r.z1 + KERNEL + 0.6 };
    for (const [i, j] of this.tilesIn(lr)) {
      const t = this.tiles.get(tileKey(i, j));
      if (t) this.computeField(t, lr, false);
    }
    return lr;
  }

  /** 批量修改自由水系（清澈溪湖 / 石砌运河 / 秘境温泉，null = 填平回陆地），返回需要重烘地形的范围 */
  setWater(waterList: [number, WaterKind | null][]): Rect | null {
    const changed: number[] = [];
    for (const [v, wk] of waterList) {
      if (wk && !this.cells.has(v)) continue;
      const prev = this.waterOf(v);
      if (prev === wk) continue;
      if (!wk) this.water.delete(v);
      else {
        this.water.set(v, wk);
        this.meadow.delete(v);
      }
      changed.push(v);
    }
    if (!changed.length) return null;
    this.version++;
    let r: Rect = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    for (const v of changed) {
      const c = this.grid.cell(v);
      r = { x0: Math.min(r.x0, c.x0), z0: Math.min(r.z0, c.z0), x1: Math.max(r.x1, c.x1), z1: Math.max(r.z1, c.z1) };
    }
    const lr = { x0: r.x0 - KERNEL - 0.8, z0: r.z0 - KERNEL - 0.8, x1: r.x1 + KERNEL + 0.8, z1: r.z1 + KERNEL + 0.8 };
    for (const [i, j] of this.tilesIn(lr)) {
      const t = this.tiles.get(tileKey(i, j));
      if (t) this.computeField(t, lr, false);
    }
    return lr;
  }

  /** 批量修改漫山花海（null = 擦除花海） */
  setMeadow(list: [number, MeadowKind | null][]): Rect | null {
    const changed: number[] = [];
    for (const [v, mk] of list) {
      if (mk && (!this.cells.has(v) || this.water.has(v))) continue;
      const prev = this.meadowOf(v);
      if (prev === mk) continue;
      if (!mk) this.meadow.delete(v);
      else this.meadow.set(v, mk);
      changed.push(v);
    }
    if (!changed.length) return null;
    this.version++;
    let r: Rect = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    for (const v of changed) {
      const c = this.grid.cell(v);
      r = { x0: Math.min(r.x0, c.x0), z0: Math.min(r.z0, c.z0), x1: Math.max(r.x1, c.x1), z1: Math.max(r.z1, c.z1) };
    }
    return { x0: r.x0 - 2.5, z0: r.z0 - 2.5, x1: r.x1 + 2.5, z1: r.z1 + 2.5 };
  }

  /** 清空所有自定义高度、地貌材质、自由水系与漫山花海（切换梦境岛屿或重置时使用） */
  clearProps(): Rect | null {
    const eList: [number, number][] = [...this.elev.keys()].map((v) => [v, 0]);
    const sList: [number, LandSurface][] = [...this.surface.keys()].map((v) => [v, 'grass']);
    const wList: [number, WaterKind | null][] = [...this.water.keys()].map((v) => [v, null]);
    this.meadow.clear();
    const r1 = this.setProps(eList, sList);
    const r2 = this.setWater(wList);
    if (!r1) return r2;
    if (!r2) return r1;
    return {
      x0: Math.min(r1.x0, r2.x0),
      z0: Math.min(r1.z0, r2.z0),
      x1: Math.max(r1.x1, r2.x1),
      z1: Math.max(r1.z1, r2.z1),
    };
  }

  private updateBounds(): void {
    let b: Rect = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    for (const v of this.cells) {
      const c = this.grid.cell(v);
      b = { x0: Math.min(b.x0, c.x0), z0: Math.min(b.z0, c.z0), x1: Math.max(b.x1, c.x1), z1: Math.max(b.z1, c.z1) };
    }
    this.bounds = this.cells.size ? b : { x0: 0, z0: 0, x1: 0, z1: 0 };
  }

  tilesIn(r: Rect): [number, number][] {
    const out: [number, number][] = [];
    for (let j = Math.floor(r.z0 / TILE); j <= Math.floor(r.z1 / TILE); j++) for (let i = Math.floor(r.x0 / TILE); i <= Math.floor(r.x1 / TILE); i++) out.push([i, j]);
    return out;
  }

  /** 有地形数据的块（陆地附近 REACH 米以内） */
  activeTiles(): [number, number][] {
    return [...this.tiles.values()].map((t) => [t.i, t.j]);
  }

  hasTile(i: number, j: number): boolean {
    return this.tiles.has(tileKey(i, j));
  }

  private emptyTile(i: number, j: number): CoastTile {
    const t: CoastTile = {
      i,
      j,
      L: new Float32Array(N * N),
      S: new Float32Array(N * N).fill(-REACH),
      E: new Float32Array(N * N),
      B: new Float32Array(N * N),
      R: new Float32Array(N * N),
      WW: new Float32Array(N * N),
      WC: new Float32Array(N * N),
      WO: new Float32Array(N * N),
      segs: [],
      bk: [],
    };
    this.computeField(t);
    return t;
  }

  // ---------------------------------------------------------------------------
  // 「陆地程度」与海岸线段
  // ---------------------------------------------------------------------------
  /** 只重算 r 范围里的采样（不给就是整块） */
  private span(t: CoastTile, r?: Rect): [number, number, number, number] {
    if (!r) return [0, N - 1, 0, N - 1];
    const x0 = t.i * TILE;
    const z0 = t.j * TILE;
    const c = (v: number) => Math.max(0, Math.min(N - 1, v));
    return [c(Math.floor((r.x0 - x0) / RES)), c(Math.ceil((r.x1 - x0) / RES)), c(Math.floor((r.z0 - z0) / RES)), c(Math.ceil((r.z1 - z0) / RES))];
  }

  private computeField(t: CoastTile, r?: Rect, rebuildCoast = true): void {
    const x0 = t.i * TILE;
    const z0 = t.j * TILE;
    const [ia, ib, ja, jb] = this.span(t, r);
    const W = new Float32Array(N * N);
    const L = new Float32Array(N * N);
    const E = new Float32Array(N * N);
    const B = new Float32Array(N * N);
    const RK = new Float32Array(N * N);
    const WW = new Float32Array(N * N);
    const WC = new Float32Array(N * N);
    const WO = new Float32Array(N * N);
    const WL = new Float32Array(N * N);
    const R = Math.ceil(KERNEL / RES);
    const qx0 = x0 + ia * RES;
    const qz0 = z0 + ja * RES;
    const qx1 = x0 + ib * RES;
    const qz1 = z0 + jb * RES;
    for (const v of this.grid.inRect(qx0 - KERNEL, qz0 - KERNEL, qx1 + KERNEL, qz1 + KERNEL)) {
      const [px, pz] = this.grid.pos(v);
      const isLand = this.cells.has(v) ? 1 : 0;
      const ev = isLand ? (this.elev.get(v) ?? 0) : 0;
      const sf = isLand ? this.surface.get(v) : undefined;
      const isSand = sf === 'sand' ? 1 : 0;
      const isRock = sf === 'rock' ? 1 : 0;
      const wk = isLand ? this.water.get(v) : undefined;
      const isWater = wk ? 1 : 0;
      const isCanal = wk === 'canal' ? 1 : 0;
      const isOnsen = wk === 'onsen' ? 1 : 0;
      const ci = Math.round((px - x0) / RES);
      const cj = Math.round((pz - z0) / RES);
      for (let jj = Math.max(ja, cj - R); jj <= Math.min(jb, cj + R); jj++) {
        const dz = z0 + jj * RES - pz;
        for (let ii = Math.max(ia, ci - R); ii <= Math.min(ib, ci + R); ii++) {
          const k = kernel(Math.hypot(x0 + ii * RES - px, dz));
          if (!k) continue;
          const idx = jj * N + ii;
          W[idx] += k;
          if (isLand) {
            L[idx] += k;
            WL[idx] += k;
            if (ev) E[idx] += k * ev;
            if (isSand) B[idx] += k;
            if (isRock) RK[idx] += k;
            if (isWater) {
              WW[idx] += k;
              if (isCanal) WC[idx] += k;
              if (isOnsen) WO[idx] += k;
            }
          }
        }
      }
    }
    for (let jj = ja; jj <= jb; jj++) {
      for (let ii = ia; ii <= ib; ii++) {
        const idx = jj * N + ii;
        const x = x0 + ii * RES;
        const z = z0 + jj * RES;
        if (rebuildCoast) {
          t.L[idx] = (W[idx] > 0 ? L[idx] / W[idx] : 0) + (L[idx] > 0 && L[idx] < W[idx] ? coastNoise(x, z) : 0);
        }
        // 山丘高度用总权重 W 归一，使海岸边缘自然落回水面；地貌材质用陆地权重 WL 归一，在海岸边也饱满显色
        t.E[idx] = W[idx] > 0 ? E[idx] / W[idx] : 0;
        t.B[idx] = WL[idx] > 0 ? B[idx] / WL[idx] : 0;
        t.R[idx] = WL[idx] > 0 ? RK[idx] / WL[idx] : 0;
        t.WW[idx] = W[idx] > 0 ? WW[idx] / W[idx] : 0;
        t.WC[idx] = WW[idx] > 0 ? WC[idx] / WW[idx] : 0;
        t.WO[idx] = WW[idx] > 0 ? WO[idx] / WW[idx] : 0;
      }
    }
    if (!rebuildCoast) return;
    // 行进正方形：海岸线段
    const segs: number[] = [];
    const lerpPt = (ia: number, ib: number): [number, number] => {
      const a = t.L[ia] - COAST_T;
      const b = t.L[ib] - COAST_T;
      const k = Math.abs(a - b) < 1e-9 ? 0.5 : a / (a - b);
      const ax = x0 + (ia % N) * RES;
      const az = z0 + Math.floor(ia / N) * RES;
      const bx = x0 + (ib % N) * RES;
      const bz = z0 + Math.floor(ib / N) * RES;
      return [ax + (bx - ax) * k, az + (bz - az) * k];
    };
    for (let jj = 0; jj < N - 1; jj++) {
      for (let ii = 0; ii < N - 1; ii++) {
        const i00 = jj * N + ii;
        const i10 = i00 + 1;
        const i01 = i00 + N;
        const i11 = i01 + 1;
        const code = (t.L[i00] >= COAST_T ? 1 : 0) | (t.L[i10] >= COAST_T ? 2 : 0) | (t.L[i11] >= COAST_T ? 4 : 0) | (t.L[i01] >= COAST_T ? 8 : 0);
        if (code === 0 || code === 15) continue;
        const E0 = () => lerpPt(i00, i10);
        const E1 = () => lerpPt(i10, i11);
        const E2 = () => lerpPt(i01, i11);
        const E3 = () => lerpPt(i00, i01);
        const add = (p: [number, number], q: [number, number]) => segs.push(p[0], p[1], q[0], q[1]);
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
            const mid = (t.L[i00] + t.L[i10] + t.L[i11] + t.L[i01]) / 4 >= COAST_T;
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
    t.segs = segs;
    t.bk = Array.from({ length: NB * NB }, () => []);
    for (let s = 0; s < segs.length; s += 4) {
      const bx0 = Math.floor((Math.min(segs[s], segs[s + 2]) - x0) / BK);
      const bx1 = Math.floor((Math.max(segs[s], segs[s + 2]) - x0) / BK);
      const bz0 = Math.floor((Math.min(segs[s + 1], segs[s + 3]) - z0) / BK);
      const bz1 = Math.floor((Math.max(segs[s + 1], segs[s + 3]) - z0) / BK);
      for (let bj = Math.max(0, bz0); bj <= Math.min(NB - 1, bz1); bj++) for (let bi = Math.max(0, bx0); bi <= Math.min(NB - 1, bx1); bi++) t.bk[bj * NB + bi].push(s);
    }
  }

  /** 到最近海岸线段的距离（最多 REACH） */
  private coastDist(x: number, z: number, r: number): number {
    let best = r;
    const ti0 = Math.floor((x - r) / TILE);
    const ti1 = Math.floor((x + r) / TILE);
    const tj0 = Math.floor((z - r) / TILE);
    const tj1 = Math.floor((z + r) / TILE);
    for (let tj = tj0; tj <= tj1; tj++) {
      for (let ti = ti0; ti <= ti1; ti++) {
        const t = this.tiles.get(tileKey(ti, tj));
        if (!t || !t.segs.length) continue;
        const ox = ti * TILE;
        const oz = tj * TILE;
        const bi0 = Math.max(0, Math.floor((x - r - ox) / BK));
        const bi1 = Math.min(NB - 1, Math.floor((x + r - ox) / BK));
        const bj0 = Math.max(0, Math.floor((z - r - oz) / BK));
        const bj1 = Math.min(NB - 1, Math.floor((z + r - oz) / BK));
        for (let bj = bj0; bj <= bj1; bj++) {
          for (let bi = bi0; bi <= bi1; bi++) {
            for (const s of t.bk[bj * NB + bi]) {
              const d = segDist(x, z, t.segs[s], t.segs[s + 1], t.segs[s + 2], t.segs[s + 3]);
              if (d < best) best = d;
            }
          }
        }
      }
    }
    return best;
  }

  private computeDistance(t: CoastTile, r?: Rect): void {
    const x0 = t.i * TILE;
    const z0 = t.j * TILE;
    const [ia, ib, ja, jb] = this.span(t, r);
    for (let jj = ja; jj <= jb; jj++) {
      for (let ii = ia; ii <= ib; ii++) {
        const idx = jj * N + ii;
        const lv = t.L[idx];
        // 深入内陆（核函数已满 1）或远海（核函数为 0）：海岸必在 >2.2 米外，超过 5 米后地形高度已恒定
        if (lv >= 0.999) {
          const x = x0 + ii * RES;
          const z = z0 + jj * RES;
          t.S[idx] = this.coastDist(x, z, 5.2);
          continue;
        }
        const x = x0 + ii * RES;
        const z = z0 + jj * RES;
        let d = this.coastDist(x, z, 3.2);
        if (d >= 3.2) d = this.coastDist(x, z, REACH);
        t.S[idx] = lv >= COAST_T ? d : -d;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 查询
  // ---------------------------------------------------------------------------
  private sample(arr: 'L' | 'S' | 'E' | 'B' | 'R' | 'WW' | 'WC' | 'WO', x: number, z: number, outside: number): number {
    const i = Math.floor(x / TILE);
    const j = Math.floor(z / TILE);
    const t = this.tiles.get(tileKey(i, j));
    if (!t) return outside;
    const a = t[arr];
    const fx = Math.min(N - 1.0001, Math.max(0, (x - i * TILE) / RES));
    const fz = Math.min(N - 1.0001, Math.max(0, (z - j * TILE) / RES));
    const ii = Math.floor(fx);
    const jj = Math.floor(fz);
    const tx = fx - ii;
    const tz = fz - jj;
    const k = jj * N + ii;
    return (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - tz) + (a[k + N] * (1 - tx) + a[k + N + 1] * tx) * tz;
  }

  /** 到海岸的有符号距离（陆地为正，最多 ±REACH） */
  coast(x: number, z: number): number {
    return this.sample('S', x, z, -REACH);
  }

  /** 「陆地程度」（0 海，1 陆地，海岸在 COAST_T） */
  field(x: number, z: number): number {
    return this.sample('L', x, z, 0);
  }

  /** 堆山高度层（0..MAX_LAND_ELEV） */
  elevation(x: number, z: number): number {
    return this.sample('E', x, z, 0);
  }

  /** 金色沙滩权重（0..1） */
  sandWeight(x: number, z: number): number {
    return this.sample('B', x, z, 0);
  }

  /** 海角礁石权重（0..1） */
  rockWeight(x: number, z: number): number {
    return this.sample('R', x, z, 0);
  }

  /** 自由水系权重（0..1，平滑有机岸线） */
  waterWeight(x: number, z: number): number {
    return this.sample('WW', x, z, 0);
  }

  /** 石砌运河风格权重（0..1） */
  canalWeight(x: number, z: number): number {
    return this.sample('WC', x, z, 0);
  }

  /** 秘境温泉风格权重（0..1） */
  onsenWeight(x: number, z: number): number {
    return this.sample('WO', x, z, 0);
  }

  /** 查询一点所在自由水系的水平面高度（不在水里时返回 null） */
  waterLevelAt(x: number, z: number): number | null {
    if (!this.water.size) return null;
    const v = this.grid.at(x, z);
    if (v >= 0 && this.water.has(v)) return waterLevelForElev(this.elevOf(v));
    if (this.waterWeight(x, z) > 0.24 && v >= 0) {
      let best = -1;
      let bestD = Infinity;
      for (const w of this.grid.cell(v).nbr) {
        if (w < 0 || !this.water.has(w)) continue;
        const [wx, wz] = this.grid.pos(w);
        const d = (wx - x) * (wx - x) + (wz - z) * (wz - z);
        if (d < bestD) {
          bestD = d;
          best = w;
        }
      }
      if (best >= 0) return waterLevelForElev(this.elevOf(best));
    }
    return null;
  }
}

export const land = new Land(GRID);
