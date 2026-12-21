import { Rng } from '../core/rng';
import { T } from '../core/geo';
import { noise } from '../core/noise';
import { heightAt, normalAt, cliffiness, coastDistance } from '../world/terrain';
import { block, blockedBy, pathDistance } from '../world/layout';
import type { Rect } from '../world/land';
import { placeRock } from './rocks';
import { beachTuft, type Planter } from './vegetation';
import { FlowerField, grassDensity } from './grass';
import type { SceneryLayer } from './scenery';

// ---------------------------------------------------------------------------
// 自然装饰：沿海岸长出礁石（峭壁一带成群、沙滩上零星）、沙滩边一丛丛海滨草、
// 草地上几小片花丛和满地零星的雏菊、草地里偶尔一块大石头。
// 开局小岛和玩家涂出来的新陆地都用它；每次生成都记在一个 owner 名下，撤销时一起收走。
// ---------------------------------------------------------------------------

export interface DecorTarget {
  rocks: SceneryLayer;
  planter: Planter;
}

export interface DecorOpts {
  rng: Rng;
  owner: number;
  /** 只在新出现的陆地上长（涂地：原来就有的地方不再加） */
  fresh?: (x: number, z: number) => boolean;
  /** 这一点附近已经有玩家的东西 */
  occupied?: (x: number, z: number, r: number) => boolean;
  /** 花的多少（1 = 开局小岛的密度） */
  flowers?: number;
}

/** 在 r 范围里按网格抖动采样 */
function scatter(rng: Rng, r: Rect, step: number, cb: (x: number, z: number) => void): void {
  for (let z = Math.floor(r.z0 / step) * step; z < r.z1; z += step) {
    for (let x = Math.floor(r.x0 / step) * step; x < r.x1; x += step) cb(x + rng.next() * step, z + rng.next() * step);
  }
}

/** 装饰一块地方；返回长出来的花田（调用方挂进场景、登记重新贴地） */
export function decorate(t: DecorTarget, r: Rect, o: DecorOpts): FlowerField {
  const { rng, owner } = o;
  const ok = (x: number, z: number, rad: number) => (!o.fresh || o.fresh(x, z)) && !(o.occupied?.(x, z, rad) ?? false);

  // 海岸的礁石：峭壁一带成群，沙滩上零星几块；只放在湿沙与浅水里
  scatter(rng, r, 1.1, (x, z) => {
    const s = coastDistance(x, z);
    if (s < -1.6 || s > 0.5) return;
    const c = cliffiness(x, z);
    if (!rng.chance(c > 0.4 ? 0.2 : 0.03)) return;
    if (heightAt(x, z) > 0.2) return;
    const size = c > 0.4 ? rng.range(0.5, 1.3) : rng.range(0.25, 0.62);
    if (!ok(x, z, size * 0.6) || blockedBy(x, z, size * 0.5)) return;
    placeRock(rng, t.rocks, x, z, size, c > 0.4 ? 0.25 : 0.35, c > 0.4 ? 0.5 : 0.25, rng.range(0.55, 0.85), owner);
    if (c > 0.4 && rng.chance(0.5)) {
      const x2 = x + rng.jitter(0.9);
      const z2 = z + rng.jitter(0.9);
      if (heightAt(x2, z2) < 0.2 && ok(x2, z2, size * 0.4) && !blockedBy(x2, z2, size * 0.3)) placeRock(rng, t.rocks, x2, z2, size * rng.range(0.4, 0.7), 0.3, 0.45, rng.range(0.55, 0.8), owner);
    }
  });

  // 草地里偶尔一块大石头，花会长在它周围
  scatter(rng, r, 7, (x, z) => {
    if (coastDistance(x, z) < 5 || !rng.chance(0.07)) return;
    if (normalAt(x, z).y < 0.85 || pathDistance(x, z) < 0.8) return;
    if (!ok(x, z, 1.0) || blockedBy(x, z, 1.0)) return;
    const size = rng.range(0.35, 0.75);
    placeRock(rng, t.rocks, x, z, size, 0.35, 0.75, rng.range(0.55, 0.75), owner);
    if (rng.chance(0.6)) placeRock(rng, t.rocks, x + rng.jitter(0.9), z + rng.jitter(0.9), size * 0.45, 0.3, 0.7, 0.7, owner);
  });

  // 沙滩边的海滨草：把草地和沙滩柔和地缝在一起
  scatter(rng, r, 1.6, (x, z) => {
    const h = heightAt(x, z);
    if (h < 0.45 || h > 0.8 || !rng.chance(0.16)) return;
    if (normalAt(x, z).y < 0.85 || blockedBy(x, z, 0.3) || pathDistance(x, z) < 0.5 || !ok(x, z, 0.3)) return;
    t.planter.leafLayer.add(beachTuft(rng), T(x, h - 0.03, z), x, z, owner);
    block(x, z, 0.25, false, owner);
  });

  // 花：几小片花丛 + 满地零星的白色小雏菊
  const field = new FlowerField(rng.fork(5));
  const k = o.flowers ?? 1;
  scatter(rng, r, 4.2, (x, z) => {
    if (!rng.chance(0.16 * k) || grassDensity(x, z) < 0.3 || blockedBy(x, z, 0.2) || !ok(x, z, 0.4)) return;
    const big = rng.chance(0.3);
    field.patch(x, z, big ? rng.range(1.2, 2.0) : rng.range(0.5, 1.0), big ? rng.int(40, 70) : rng.int(12, 26));
  });
  scatter(rng, r, 0.95, (x, z) => {
    if (grassDensity(x, z) < 0.2) return;
    const meadow = (0.5 + 0.5 * noise.noise2(x * 0.15 + 3, z * 0.15 + 8)) * 0.55 * k;
    if (rng.next() > meadow || !ok(x, z, 0.1)) return;
    field.add('daisy', x, z, rng.chance(0.8) ? '#ffffff' : '#fff0c2', rng.range(0.7, 1.0));
  });
  return field;
}
