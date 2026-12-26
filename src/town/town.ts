import * as THREE from 'three';
import { heightAt, coastDistance, buried } from '../world/terrain';
import { pathDistance, paths, forEachBlocker, ellipseDistance } from '../world/layout';
import { GRID, land } from '../world/land';
import type { Rect } from '../game/shapes';
import type { Entity } from '../game/entities';
import { cellDistance, inCell, type Cell, type Grid } from './grid';
import { buildTownHouse, FH, MAX_FLOORS, PLINTH, type Built, type Stoop, type TownCtx } from './building';

// ---------------------------------------------------------------------------
// 小镇格子：房块落在不规则网格上，每格一列，往上叠就加一层（每层记自己的颜色）。
// 相邻有房块的格子连成一栋，整栋一起重建。世界只认状态：stacks 就是全部，几何是它的函数。
// ---------------------------------------------------------------------------

/** 一格为什么盖不了（null = 可以盖） */
export type Lock = 'sea' | 'path' | 'pond' | 'steep' | 'edge' | null;

export interface TownHouse {
  key: string;
  cells: number[];
  y0: number;
  built: Built;
  /** 生成门、踏脚石与跨街魔法时看过的别的格子及其层数：层数变了就要重建，保证几何严格只是 stacks 的函数 */
  env: Map<number, number>;
  /** 零边距外接矩形（加速 covers / trodden / houseRect） */
  rect?: Rect;
}

interface Cached {
  cells: number[];
  built: Built;
  env: Map<number, number>;
}

export interface Placed {
  v: number;
  /** 新的一层是第几层（0 = 地面一层） */
  level: number;
  /** 吸附到的格子（不是点到的那一格） */
  snapped: boolean;
}

/** 石板踏脚石的半径 */
const STONE_R = 0.32;
/** 拆掉的房子留着备用（撤销、重做时直接拿回来），最多留这么多栋（大房子的几何有几十兆） */
const CACHE_MAX = 12;

export function disposeBuilt(b: Built): void {
  b.group.traverse((o) => {
    if ((o as THREE.Points).isPoints) {
      (o as THREE.Points).geometry.dispose();
      ((o as THREE.Points).material as THREE.Material).dispose();
      return;
    }
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose();
    if (!m.userData.sharedGeo) m.geometry.dispose();
    if (m.name === 'light-pool') (m.material as THREE.Material).dispose();
  });
}

export class Town {
  readonly grid: Grid = GRID;
  /** 每格从下往上每层的颜色 */
  readonly stacks = new Map<number, number[]>();
  readonly houses = new Map<string, TownHouse>();
  /** 格子 → 所在那栋的 key */
  private houseOf = new Map<number, string>();
  private locks = new Map<number, Lock>();
  private cache = new Map<string, Cached>();
  /** 正在生成的那一栋看过哪些格子（见 footFree） */
  private probing: Set<number> | null = null;
  /** 玩家放的东西（池塘）也占格 */
  entities: () => Entity[] = () => [];
  readonly ctx: TownCtx;

  constructor() {
    this.ctx = {
      grid: this.grid,
      stack: (v) => this.stacks.get(v) ?? [],
      ground: heightAt,
      pathDistance,
      free: (x, z) => this.footFree(x, z),
      nearFlowers: (x, z, r) => this.hasFlowersNear(x, z, r),
      probe: (v) => this.probing?.add(v),
      clearProbes: () => this.probing?.clear(),
    };
  }

  private hasFlowersNear(x: number, z: number, r: number): boolean {
    const r2 = r * r;
    for (const e of this.entities()) {
      if (!e.attached || e.lifted || e.kind !== 'flowers') continue;
      const dx = e.state.x - x;
      const dz = e.state.z - z;
      if (dx * dx + dz * dz <= r2) return true;
    }
    return false;
  }

  cell(v: number): Cell | null {
    return v >= 0 ? this.grid.cell(v) : null;
  }

  floors(v: number): number {
    return v >= 0 ? (this.stacks.get(v)?.length ?? 0) : 0;
  }

  get empty(): boolean {
    return this.stacks.size === 0;
  }

  // ---------------------------------------------------------------------------
  // 能不能盖
  // ---------------------------------------------------------------------------

  /** 一格的锁定原因。原有的房子、小路、池塘、花园所在的格子永远锁住；扩岛、挖池塘后重算 */
  lockOf(v: number): Lock {
    const cached = this.locks.get(v);
    if (cached !== undefined) return cached;
    const l = this.computeLock(v);
    this.locks.set(v, l);
    return l;
  }

  /** 地形变了（扩岛、池塘、建筑地台）：锁要重算 */
  invalidateLocks(): void {
    this.locks.clear();
  }

  free(v: number): boolean {
    return v >= 0 && this.floors(v) === 0 && this.lockOf(v) === null;
  }

  private computeLock(v: number): Lock {
    const c = this.cell(v);
    if (!c) return 'edge';
    if (!land.has(v)) return 'sea';
    if (paths.hasCell(v)) return 'path';
    const pts = this.cellSamples(c, v);
    let hmin = Infinity;
    let hmax = -Infinity;
    for (const [x, z] of pts) {
      // 整格都要在陆地上，离海岸留一点沙滩
      if (coastDistance(x, z) < 0.55) return 'sea';
      const h = heightAt(x, z);
      if (h < 0.38) return 'sea';
      hmin = Math.min(hmin, h);
      hmax = Math.max(hmax, h);
    }
    // 起伏太大：石基会垫得太高
    if (hmax - hmin > 1.65) return 'steep';
    // 玩家挖的池塘
    for (const e of this.entities()) {
      if (!e.attached || e.lifted || !e.pond) continue;
      for (const [x, z] of pts) if (ellipseDistance(e.pond, x, z) < 0.6) return 'pond';
    }
    return null;
  }

  /** 格子里的采样点：格心、角、边上与往里收一圈 */
  cellSamples(c: Cell, v: number): [number, number][] {
    const gx = this.grid.cell(v).x;
    const gz = this.grid.cell(v).z;
    const out: [number, number][] = [[gx, gz]];
    const n = c.cx.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      for (const t of [0, 0.25, 0.5, 0.75]) {
        const x = c.cx[i] + (c.cx[j] - c.cx[i]) * t;
        const z = c.cz[i] + (c.cz[j] - c.cz[i]) * t;
        out.push([x, z], [gx + (x - gx) * 0.55, gz + (z - gz) * 0.55]);
      }
    }
    return out;
  }

  /** 门外、踏脚石的落点：不在海里、池塘里，不在别的房块和大石头里 */
  private footFree(x: number, z: number): boolean {
    // 记下离这一点 0.1 米以内的格子：以后它们盖了 / 拆了房子，这一栋要重新铺石板
    let covered = false;
    for (const w of this.grid.near(x, z, 4)) {
      if (cellDistance(this.grid.cell(w), x, z) >= 0.1) continue;
      this.probing?.add(w);
      if (this.floors(w)) covered = true;
    }
    if (covered) return false;
    if (this.ctx.ground(x, z) < 0.42) return false;
    for (const e of this.entities()) {
      if (!e.attached || e.lifted || !e.pond) continue;
      if (ellipseDistance(e.pond, x, z) < 0.35) return false;
    }
    let hit = false;
    forEachBlocker(x - 1.5, z - 1.5, x + 1.5, z + 1.5, (b) => {
      if (!hit && !b.soft && b.r >= 0.3 && !buried(b.h0, b.x, b.z) && Math.hypot(b.x - x, b.z - z) < b.r * 0.7) hit = true;
    });
    return !hit;
  }

  /**
   * 点在 (x, z)：放到哪一格。
   * 点到空地 → 那一格；锁住或已有房子的格子 → 吸附到离点最近的可盖空格。
   * 返回 null 表示附近都没有能盖的地方。
   */
  target(x: number, z: number): Placed | null {
    const v = this.grid.at(x, z);
    if (this.free(v)) return { v, level: 0, snapped: false };
    let best = -1;
    let bd = Infinity;
    for (const w of this.grid.near(x, z, 14)) {
      if (!this.free(w)) continue;
      const d = Math.max(0, cellDistance(this.grid.cell(w), x, z));
      if (d < bd) {
        bd = d;
        best = w;
      }
    }
    if (best < 0 || bd > 9) return null;
    return { v: best, level: 0, snapped: true };
  }

  at(x: number, z: number): number {
    return this.grid.at(x, z);
  }

  // ---------------------------------------------------------------------------
  // 栋
  // ---------------------------------------------------------------------------

  /** 与 v 相连（有房块）的所有格子 */
  component(v: number, stacks: Map<number, number[]> = this.stacks): number[] {
    if (!stacks.get(v)?.length) return [];
    const seen = new Set([v]);
    const q = [v];
    while (q.length) {
      const u = q.pop()!;
      for (const w of this.grid.cell(u).nbr) {
        if (w >= 0 && !seen.has(w) && stacks.get(w)?.length) {
          seen.add(w);
          q.push(w);
        }
      }
    }
    return [...seen].sort((a, b) => a - b);
  }

  /** 一栋的一楼地板高度：占地内最高的地面 + 石基 */
  floorY(cells: number[]): number {
    let y = -Infinity;
    for (const v of cells) for (const [x, z] of this.cellSamples(this.grid.cell(v), v)) y = Math.max(y, this.ctx.ground(x, z));
    return y + PLINTH;
  }

  /** 在空格 v 上加一块后，那一栋的地板会在多高（含它会连上的邻居） */
  previewY(v: number): number {
    const cells = new Set([v]);
    for (const w of this.grid.cell(v).nbr) if (this.floors(w)) for (const u of this.component(w)) cells.add(u);
    return this.floorY([...cells]);
  }

  /** 一栋的身份：成员格子 + 每格的层与颜色 */
  keyOf(cells: number[], stacks: Map<number, number[]> = this.stacks): string {
    return cells.map((v) => `${v}:${stacks.get(v)!.join('')}`).join('|');
  }

  houseAt(v: number): TownHouse | null {
    const k = this.houseOf.get(v);
    return k ? (this.houses.get(k) ?? null) : null;
  }

  /** 某一格屋顶在格心处的高度 */
  topAt(v: number): number {
    const h = this.houseAt(v);
    if (!h) return 0;
    return h.built.tops.get(v) ?? h.y0 + this.floors(v) * FH;
  }

  /**
   * 状态变了以后：受影响的栋重建，其余原样保留。
   * 拆下来的栋放进备用；需要的栋先从备用里找。返回新挂上与拿下来的栋。
   */
  rebuild(touched: Iterable<number>): { added: TownHouse[]; removed: TownHouse[] } {
    const removed: TownHouse[] = [];
    const added: TownHouse[] = [];
    const tset = new Set(touched);
    // 合并、拆分都只在改动的格子与它们的邻居这一圈里发生
    const zone = new Set<number>();
    for (const v of tset) {
      zone.add(v);
      for (const w of this.grid.cell(v).nbr) if (w >= 0) zone.add(w);
    }
    // 挨着改动的栋：形状可能变了（合并、拆分、加层）
    const near = new Set<string>();
    for (const v of zone) {
      const k = this.houseOf.get(v);
      if (k) near.add(k);
    }
    // 不挨着的栋：形状没变，但它的踏脚石正好经过改动的格子，要重铺
    const around = new Set<string>();
    for (const h of this.houses.values()) {
      if (near.has(h.key)) continue;
      for (const v of tset) if (h.env.has(v) && h.env.get(v) !== this.floors(v)) around.add(h.key);
    }
    const comps = new Map<string, number[]>();
    for (const v of zone) {
      if (!this.floors(v)) continue;
      const cells = this.component(v);
      comps.set(this.keyOf(cells), cells);
    }
    for (const k of [...near, ...around]) {
      const h = this.houses.get(k)!;
      const cells = near.has(k) ? (comps.get(k) ?? null) : h.cells;
      if (cells && this.envOk(h.env)) continue;
      this.houses.delete(k);
      for (const v of h.cells) if (this.houseOf.get(v) === k) this.houseOf.delete(v);
      const ck = `${k}@${h.y0.toFixed(3)}#${envSig(h.env)}`;
      const prev = this.cache.get(ck);
      if (prev && prev.built !== h.built) this.onEvict(prev.built);
      this.cache.delete(ck);
      this.cache.set(ck, { cells: h.cells, built: h.built, env: h.env });
      removed.push(h);
      // 形状没变、只是周围变了：原样再生成一遍
      if (cells) comps.set(k, cells);
    }
    for (const [k, cells] of comps) {
      if (this.houses.has(k)) continue;
      const y0 = this.floorY(cells);
      const prefix = `${k}@${y0.toFixed(3)}#`;
      let hit: [string, Cached] | undefined;
      for (const e of this.cache) if (e[0].startsWith(prefix) && this.envOk(e[1].env)) hit = e;
      let h: TownHouse;
      if (hit) {
        this.cache.delete(hit[0]);
        h = { key: k, cells, y0, built: hit[1].built, env: hit[1].env, rect: this.rectOf(cells, hit[1].built, 0) };
      } else h = this.make(k, cells, y0);
      this.houses.set(k, h);
      for (const v of cells) this.houseOf.set(v, k);
      added.push(h);
    }
    this.updateBounds();
    while (this.cache.size > CACHE_MAX) {
      const [ck, c] = this.cache.entries().next().value!;
      this.cache.delete(ck);
      this.onEvict(c.built);
    }
    return { added, removed };
  }

  /** 生成这一栋时看过的格子，现在还是同样的层数 */
  private envOk(env: Map<number, number>): boolean {
    for (const [w, fl] of env) if (this.floors(w) !== fl) return false;
    return true;
  }

  /** 备用里放不下的栋：由显示层释放（还在播缩走动画的，播完再释放） */
  onEvict: (b: Built) => void = disposeBuilt;

  // ---------------------------------------------------------------------------
  // 占地
  // ---------------------------------------------------------------------------
  private bounds: Rect = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };

  private updateBounds(): void {
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (const h of this.houses.values()) {
      const r = h.rect ?? (h.rect = this.rectOf(h.cells, h.built, 0));
      if (r.x0 < x0) x0 = r.x0;
      if (r.z0 < z0) z0 = r.z0;
      if (r.x1 > x1) x1 = r.x1;
      if (r.z1 > z1) z1 = r.z1;
    }
    this.bounds = { x0, z0, x1, z1 };
  }

  /** 这一点在（或离 margin 以内）某个有房块的格子里 */
  cellCovers(x: number, z: number, margin = 0): boolean {
    const b = this.bounds;
    if (x < b.x0 - margin || x > b.x1 + margin || z < b.z0 - margin || z > b.z1 + margin) return false;
    for (const v of this.stacks.keys()) {
      const c = this.grid.cell(v);
      if (x < c.x0 - margin || x > c.x1 + margin || z < c.z0 - margin || z > c.z1 + margin) continue;
      if (cellDistance(c, x, z) < margin) return true;
    }
    return false;
  }

  /** 这一点被房块占着吗：margin 对房子本身，flat 对门口台阶与踏脚石（贴地的东西不用让那么远） */
  covers(x: number, z: number, margin = 0, flat = margin): boolean {
    if (!this.stacks.size) return false;
    const pad = Math.max(margin, flat) + 0.9;
    const b = this.bounds;
    if (x < b.x0 - pad || x > b.x1 + pad || z < b.z0 - pad || z > b.z1 + pad) return false;
    if (this.cellCovers(x, z, margin)) return true;
    for (const h of this.houses.values()) {
      const hr = h.rect ?? (h.rect = this.rectOf(h.cells, h.built, 0));
      if (x < hr.x0 - pad || x > hr.x1 + pad || z < hr.z0 - pad || z > hr.z1 + pad) continue;
      const s = h.built.stoop;
      if (s && stoopDistance(s, x, z) < flat) return true;
      const r = STONE_R + flat;
      for (const [sx, sz] of h.built.stones) if (Math.abs(sx - x) < r && Math.abs(sz - z) < r && Math.hypot(sx - x, sz - z) < r) return true;
      // 咖啡馆门口的桌椅、黑板
      for (const [px, pz, pr] of h.built.props) {
        const rp = pr + flat;
        if (Math.abs(px - x) < rp && Math.abs(pz - z) < rp && Math.hypot(px - x, pz - z) < rp) return true;
      }
    }
    return false;
  }

  /** 到最近的房块（或踏脚石）的距离：地面在房子四周踩出一圈浅色泥土 */
  trodden(x: number, z: number): number {
    if (!this.stacks.size) return Infinity;
    const b = this.bounds;
    if (x < b.x0 - 1.55 || x > b.x1 + 1.55 || z < b.z0 - 1.55 || z > b.z1 + 1.55) return Infinity;
    let best = Infinity;
    for (const h of this.houses.values()) {
      const hr = h.rect ?? (h.rect = this.rectOf(h.cells, h.built, 0));
      if (x < hr.x0 - 1.55 || x > hr.x1 + 1.55 || z < hr.z0 - 1.55 || z > hr.z1 + 1.55) continue;
      for (const v of h.cells) {
        const c = this.grid.cell(v);
        if (x < c.x0 - 1.45 || x > c.x1 + 1.45 || z < c.z0 - 1.45 || z > c.z1 + 1.45) continue;
        best = Math.min(best, cellDistance(c, x, z));
      }
      for (const [sx, sz] of h.built.stones) {
        if (Math.abs(sx - x) > 1.6 || Math.abs(sz - z) > 1.6) continue;
        best = Math.min(best, Math.hypot(sx - x, sz - z) - STONE_R + 0.15);
      }
      // 露天座位下面踩出一小片泥土
      for (const [px, pz, pr] of h.built.props) {
        if (Math.abs(px - x) > pr + 1.45 || Math.abs(pz - z) > pr + 1.45) continue;
        best = Math.min(best, Math.hypot(px - x, pz - z) - pr * 0.8);
      }
    }
    return best;
  }

  /** 每栋（含台阶、踏脚石）的外接矩形 */
  rects(pad = 0.6): Rect[] {
    const out: Rect[] = [];
    for (const h of this.houses.values()) out.push(this.houseRect(h, pad));
    return out;
  }

  houseRect(h: TownHouse, pad = 0.6): Rect {
    const r = h.rect ?? (h.rect = this.rectOf(h.cells, h.built, 0));
    return { x0: r.x0 - pad, z0: r.z0 - pad, x1: r.x1 + pad, z1: r.z1 + pad };
  }

  private rectOf(cells: number[], b: Built, pad: number): Rect {
    const r = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    const add = (x: number, z: number) => {
      r.x0 = Math.min(r.x0, x);
      r.z0 = Math.min(r.z0, z);
      r.x1 = Math.max(r.x1, x);
      r.z1 = Math.max(r.z1, z);
    };
    for (const v of cells) {
      const c = this.grid.cell(v);
      add(c.x0, c.z0);
      add(c.x1, c.z1);
    }
    for (const [x, z] of b.stones) add(x, z);
    if (b.stoop) add(b.stoop.x, b.stoop.z);
    for (const [x, z, pr] of b.props) {
      add(x - pr, z - pr);
      add(x + pr, z + pr);
    }
    return { x0: r.x0 - pad, z0: r.z0 - pad, x1: r.x1 + pad, z1: r.z1 + pad };
  }

  /**
   * 房子与门口台阶脚下的地面采样点，以及每一点地面最多能涨到多高（低于一楼地板）。
   * 踏脚石不在里面：地面变了，石板跟着重铺就好（见 stale / regenerate）。
   */
  samples(area: Rect): [number, number, number][] {
    const out: [number, number, number][] = [];
    for (const h of this.houses.values()) {
      const r = this.houseRect(h, 0.3);
      if (r.x1 < area.x0 || r.x0 > area.x1 || r.z1 < area.z0 || r.z0 > area.z1) continue;
      const cap = h.y0 - 0.15;
      for (const v of h.cells) for (const [x, z] of this.cellSamples(this.grid.cell(v), v)) out.push([x, z, cap]);
      const s = h.built.stoop;
      if (s) for (const t of [0, 0.5, 1]) out.push([s.x + s.nx * s.d * (t - 0.5), s.z + s.nz * s.d * (t - 0.5), cap]);
    }
    return out;
  }

  /** 地形在某块范围里变了（扩岛、池塘）：碰到的栋要重新砌石基、铺石板；备用里的也作废 */
  stale(area: Rect): string[] {
    const hit = (cells: number[], b: Built) => {
      const r = this.rectOf(cells, b, 0.5);
      return r.x1 >= area.x0 && r.x0 <= area.x1 && r.z1 >= area.z0 && r.z0 <= area.z1;
    };
    for (const [ck, c] of [...this.cache]) {
      if (!hit(c.cells, c.built)) continue;
      this.cache.delete(ck);
      this.onEvict(c.built);
    }
    const out: string[] = [];
    for (const h of this.houses.values()) if (hit(h.cells, h.built)) out.push(h.key);
    return out;
  }

  /** 原样重建这几栋（形状不变，石基、石板按新的地面重算） */
  regenerate(keys: string[]): { added: TownHouse[]; removed: TownHouse[] } {
    const removed: TownHouse[] = [];
    const added: TownHouse[] = [];
    for (const k of keys) {
      const h = this.houses.get(k);
      if (!h) continue;
      this.houses.delete(k);
      removed.push(h);
      const nh = this.make(k, h.cells, this.floorY(h.cells));
      this.houses.set(k, nh);
      added.push(nh);
    }
    this.updateBounds();
    return { added, removed };
  }

  private make(k: string, cells: number[], y0: number): TownHouse {
    this.probing = new Set();
    let built: Built;
    let env: Map<number, number>;
    try {
      built = buildTownHouse(this.ctx, cells, y0, `town-${cells[0]}`);
    } finally {
      env = new Map();
      const own = new Set(cells);
      for (const w of this.probing!) if (!own.has(w)) env.set(w, this.floors(w));
      this.probing = null;
    }
    return { key: k, cells, y0, built, env, rect: this.rectOf(cells, built, 0) };
  }

  /** 格子的世界坐标轮廓（往格心收 inset） */
  outline(v: number, inset = 0): [number, number][] {
    const c = this.grid.cell(v);
    const gx = this.grid.cell(v).x;
    const gz = this.grid.cell(v).z;
    return c.cx.map((x, i) => {
      const z = c.cz[i];
      const d = Math.hypot(x - gx, z - gz) || 1;
      const k = Math.max(0, (d - inset) / d);
      return [gx + (x - gx) * k, gz + (z - gz) * k] as [number, number];
    });
  }

  inCell(v: number, x: number, z: number): boolean {
    const c = this.cell(v);
    return !!c && inCell(c, x, z);
  }
}

function envSig(env: Map<number, number>): string {
  return [...env]
    .sort((a, b) => a[0] - b[0])
    .map(([w, fl]) => `${w}:${fl}`)
    .join(',');
}

function stoopDistance(s: Stoop, x: number, z: number): number {
  const dx = x - s.x;
  const dz = z - s.z;
  const lz = dx * s.nx + dz * s.nz;
  const lx = dx * s.nz - dz * s.nx;
  const qx = Math.abs(lx) - s.w / 2;
  const qz = Math.abs(lz) - s.d / 2;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
}

export { FH, MAX_FLOORS, PLINTH };
