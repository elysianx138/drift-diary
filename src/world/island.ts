import { Rng } from '../core/rng';
import { noise } from '../core/noise';
import { GRID, type Rect } from './land';
import { heightAt, normalAt, cliffiness, coastDistance } from './terrain';
import { blockedBy } from './layout';
import type { EntityState } from '../game/entities';

// ---------------------------------------------------------------------------
// 开局小岛：一座半径约 32 米、海岸弯弯曲曲的岛，东边海上一块小沙洲。
// 岛的形状只由种子决定（同一个种子永远是同一座岛）。
// ---------------------------------------------------------------------------

export const ISLAND_SEED = 7;
export const ISLAND_R = 32;

/** 开局小岛的陆地格 */
export function initialLand(seed = ISLAND_SEED): number[] {
  const s = seed * 1.37;
  const radius = (a: number) =>
    ISLAND_R *
    (1 +
      noise.noise2(Math.cos(a) * 1.05 + 3.3 + s, Math.sin(a) * 1.05 - 1.7) * 0.17 +
      noise.noise2(Math.cos(a) * 2.6 - 5.1 + s, Math.sin(a) * 2.6 + 2.2) * 0.08 +
      noise.noise2(Math.cos(a) * 5.5 + 1.1, Math.sin(a) * 5.5 + 7.7 + s) * 0.03);
  const R = ISLAND_R * 1.4;
  const cells = GRID.inRect(-R, -R, R, R).filter((v) => {
    const [x, z] = GRID.pos(v);
    return Math.hypot(x, z) < radius(Math.atan2(z, x));
  });
  // 东边海上的小沙洲
  const islet = GRID.near(ISLAND_R + 12, 9, 3.2);
  return [...cells, ...islet];
}

// ---------------------------------------------------------------------------
// 树与灌木：缓丘上几片小树林、草地边缘一圈灌木、草地里零星几棵树。
// 生成的是物件的状态（种类、位置、种子），交给玩法层变成可以选中、搬动的树和花丛。
// ---------------------------------------------------------------------------

/** 树的种类编号（见 game/entities.ts 的 TREE_KINDS） */
const TREE = { round: 0, small: 1, apple: 2, orange: 3, sakura: 4, cypress: 5 };
/** 花丛的种类编号：0 绣球、1 粉绣球、2 玫瑰丛、5 绿灌木 */
const BUSH = { hydrangea: 0, pink: 1, rose: 2, green: 5 };

export interface ScatterOpts {
  rng: Rng;
  /** 1 = 开局小岛的密度；新涂出来的地方稀疏一些 */
  density?: number;
  /** 只在新出现的陆地上长 */
  fresh?: (x: number, z: number) => boolean;
  /** 这一点附近已经有东西 */
  occupied?: (x: number, z: number, r: number) => boolean;
}

export function scatterPlants(r: Rect, o: ScatterOpts): EntityState[] {
  const { rng } = o;
  const k = o.density ?? 1;
  const out: EntityState[] = [];
  const trees: [number, number][] = [];
  const bushes: [number, number][] = [];
  const clear = (x: number, z: number, rt: number, rb: number) =>
    trees.every(([a, b]) => Math.hypot(a - x, b - z) > rt) && bushes.every(([a, b]) => Math.hypot(a - x, b - z) > rb);
  const ground = (x: number, z: number, minS: number) =>
    coastDistance(x, z) > minS && heightAt(x, z) > 0.75 && normalAt(x, z).y > 0.82 && !blockedBy(x, z, 0.6) && (!o.fresh || o.fresh(x, z)) && !(o.occupied?.(x, z, 1.2) ?? false);
  const seed = () => Math.floor(rng.next() * 1e9);
  const tree = (x: number, z: number, variant: number) => {
    out.push({ kind: 'tree', x, z, rot: rng.range(0, Math.PI * 2), seed: seed(), variant });
    trees.push([x, z]);
  };
  const bush = (x: number, z: number, variant: number) => {
    out.push({ kind: 'flowers', x, z, rot: rng.range(0, Math.PI * 2), seed: seed(), variant });
    bushes.push([x, z]);
  };

  // 小树林：长在离海岸远一点、树林噪声高的地方
  const step = 10;
  for (let z = Math.floor(r.z0 / step) * step; z < r.z1; z += step) {
    for (let x = Math.floor(r.x0 / step) * step; x < r.x1; x += step) {
      const cx = x + rng.next() * step;
      const cz = z + rng.next() * step;
      const forest = noise.noise2(cx * 0.035 + 21, cz * 0.035 - 13);
      if (forest < 0.12 || !rng.chance(0.75 * k) || !ground(cx, cz, 6)) continue;
      const c = cliffiness(cx, cz);
      const kind = c > 0.45 ? TREE.cypress : rng.pick([TREE.round, TREE.round, TREE.small, TREE.apple, TREE.orange, TREE.cypress]);
      const n = rng.int(3, 6);
      for (let i = 0; i < n * 3 && n > 0; i++) {
        const a = rng.range(0, Math.PI * 2);
        const d = i === 0 ? 0 : rng.range(2.3, 4.6);
        const x2 = cx + Math.cos(a) * d;
        const z2 = cz + Math.sin(a) * d;
        if (!ground(x2, z2, 4) || !clear(x2, z2, 2.4, 1.4)) continue;
        tree(x2, z2, rng.chance(0.18) ? (kind === TREE.cypress ? TREE.round : TREE.cypress) : kind);
        if (trees.length % 3 === 0 && rng.chance(0.5)) {
          // 树下的小灌木
          const bx = x2 + rng.jitter(1.6);
          const bz = z2 + rng.jitter(1.6);
          if (ground(bx, bz, 3) && clear(bx, bz, 1.3, 1.4)) bush(bx, bz, BUSH.green);
        }
      }
    }
  }

  // 草地上零星的树，偶尔一棵樱花
  const lone = 8;
  for (let z = Math.floor(r.z0 / lone) * lone; z < r.z1; z += lone) {
    for (let x = Math.floor(r.x0 / lone) * lone; x < r.x1; x += lone) {
      const tx = x + rng.next() * lone;
      const tz = z + rng.next() * lone;
      if (!rng.chance(0.13 * k) || !ground(tx, tz, 4) || !clear(tx, tz, 4.5, 1.6)) continue;
      tree(tx, tz, rng.chance(0.25) ? TREE.sakura : rng.pick([TREE.round, TREE.small, TREE.apple, TREE.orange]));
    }
  }

  // 草地边缘（沙滩上方）的一圈灌木，柔化草地与沙滩的交界
  const rim = 2.4;
  for (let z = Math.floor(r.z0 / rim) * rim; z < r.z1; z += rim) {
    for (let x = Math.floor(r.x0 / rim) * rim; x < r.x1; x += rim) {
      const bx = x + rng.next() * rim;
      const bz = z + rng.next() * rim;
      const s = coastDistance(bx, bz);
      if (s < 2.6 || s > 4.8 || !rng.chance(0.2 * k) || !ground(bx, bz, 2.6) || !clear(bx, bz, 1.6, 1.5)) continue;
      const p = rng.next();
      bush(bx, bz, p < 0.62 ? BUSH.green : p < 0.8 ? BUSH.hydrangea : p < 0.9 ? BUSH.pink : BUSH.rose);
    }
  }
  return out;
}
