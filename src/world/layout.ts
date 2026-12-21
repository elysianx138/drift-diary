// ---------------------------------------------------------------------------
// 通用的布局工具：池塘形状、到小路的距离、占位登记（植物、岩石散布时互相避让）。
// ---------------------------------------------------------------------------

/** 椭圆池塘（玩家挖的池塘） */
export interface PondShape {
  x: number;
  z: number;
  rx: number;
  rz: number;
  rot: number;
}

/** 到椭圆池塘岸边的近似距离（带一点不规则的起伏），外部为正 */
export function ellipseDistance(p: PondShape, x: number, z: number): number {
  const dx = x - p.x;
  const dz = z - p.z;
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const k = Math.hypot(lx / p.rx, lz / p.rz);
  const a = Math.atan2(lz, lx);
  const wobble = 0.08 * Math.sin(a * 3 + 1.2) + 0.05 * Math.sin(a * 5);
  return (k - 1 - wobble) * Math.min(p.rx, p.rz);
}

export function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

// ---------------------------------------------------------------------------
// 小路：玩家画的小路接到这里（门朝向、咖啡馆、地表颜色、草的疏密都通过它判断）。
// ---------------------------------------------------------------------------
export const NO_PATH = 50;
export type RoadKind = 'dirt' | 'stone' | 'brick' | 'garden' | 'modern' | 'wood' | 'rail';

export const paths = {
  distance: (_x: number, _z: number): number => NO_PATH,
  /** 最近一条路的种类（地表着色用） */
  kindAt: (_x: number, _z: number): RoadKind | null => null,
  /** 某格子本身是不是小路格 */
  hasCell: (_v: number): boolean => false,
};

export function pathDistance(x: number, z: number): number {
  return paths.distance(x, z);
}

export function pathKindAt(x: number, z: number): RoadKind | null {
  return paths.kindAt(x, z);
}

// ---------------------------------------------------------------------------
// 占位登记：植物、岩石散布时避开彼此。
// ---------------------------------------------------------------------------
export interface Blocker {
  x: number;
  z: number;
  r: number;
  /** soft：树冠这类只挡其它植物、不挡草地的占位 */
  soft: boolean;
  /** 0 = 开局小岛；涂地时自动长出的装饰记在那次操作名下，撤销时一并移除 */
  owner: number;
  /** 登记时脚下的地面高度（判断沙滩礁石后来是否被新土埋住） */
  h0: number;
}
// 空间哈希：占位查询只看附近几个格子
const CELL = 2;
const OFF = 32768;
const grid = new Map<number, Blocker[]>();
let maxR = 0;
const key = (i: number, j: number) => (i + OFF) * 65536 + (j + OFF);
// 地形烘焙好后由地形模块提供（避免循环引用）
let heightProbe: ((x: number, z: number) => number) | null = null;
export function setHeightProbe(fn: (x: number, z: number) => number): void {
  heightProbe = fn;
}

export function block(x: number, z: number, r: number, soft = false, owner = 0): void {
  const b = { x, z, r, soft, owner, h0: heightProbe ? heightProbe(x, z) : NaN };
  const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
  let list = grid.get(k);
  if (!list) grid.set(k, (list = []));
  list.push(b);
  if (r > maxR) maxR = r;
}

export function unblockOwner(owner: number): void {
  for (const [k, list] of grid) {
    const kept = list.filter((b) => b.owner !== owner);
    if (kept.length !== list.length) grid.set(k, kept);
  }
}

/** 遍历与矩形范围（含各自半径）可能相交的占位 */
export function forEachBlocker(x0: number, z0: number, x1: number, z1: number, cb: (b: Blocker) => void): void {
  const i0 = Math.floor((x0 - maxR) / CELL);
  const i1 = Math.floor((x1 + maxR) / CELL);
  const j0 = Math.floor((z0 - maxR) / CELL);
  const j1 = Math.floor((z1 + maxR) / CELL);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const list = grid.get(key(i, j));
      if (list) for (const b of list) cb(b);
    }
  }
}

export function blockedBy(x: number, z: number, margin = 0, includeSoft = false): boolean {
  const reach = maxR + margin;
  const i0 = Math.floor((x - reach) / CELL);
  const i1 = Math.floor((x + reach) / CELL);
  const j0 = Math.floor((z - reach) / CELL);
  const j1 = Math.floor((z + reach) / CELL);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const list = grid.get(key(i, j));
      if (!list) continue;
      for (const b of list) {
        if (b.soft && !includeSoft) continue;
        const dx = x - b.x;
        const dz = z - b.z;
        const rr = b.r + margin;
        if (dx * dx + dz * dz < rr * rr) return true;
      }
    }
  }
  return false;
}
