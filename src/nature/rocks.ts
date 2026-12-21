import * as THREE from 'three';
import { GeoBuilder, blob, T } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { noise, smoothstep } from '../core/noise';
import { heightAt } from '../world/terrain';
import { block } from '../world/layout';
import type { SceneryLayer } from './scenery';

// ---------------------------------------------------------------------------
// 圆润的岩石：顶部覆盖苔藓（沿海岸线与峭壁的分布见 nature/decorate.ts）。
// ---------------------------------------------------------------------------

const stoneA = new THREE.Color(P.rockWarm);
const stoneB = new THREE.Color(P.rock);
const stoneDark = new THREE.Color(P.rockDark);
const moss = new THREE.Color('#7e9f52');
const mossLight = new THREE.Color('#a3bf68');

export function rockGeometry(rng: Rng, size: number, mossy = 0.6, squash = 0.7): THREE.BufferGeometry {
  const g = blob(size, {
    detail: size > 0.8 ? 3 : 2,
    amp: 0.24,
    freq: 1.15,
    seed: rng.range(0, 100),
    squashY: squash,
    flatBottom: -size * squash * 0.55,
  });
  const out = new THREE.Color();
  const tint = rng.range(0, 1);
  const b = new GeoBuilder();
  b.add(g, {
    colorFn: (p, n) => {
      const nn = noise.noise3(p.x * 2.2 + tint * 10, p.y * 2.2, p.z * 2.2);
      out.copy(stoneA).lerp(stoneB, 0.5 + nn * 0.5).lerp(stoneDark, smoothstep(0.1, -0.6, p.y / size) * 0.45);
      const mossAmt = smoothstep(0.45, 0.85, n.y + nn * 0.25) * mossy;
      out.lerp(nn > 0 ? moss : mossLight, mossAmt);
      return out;
    },
  });
  return b.build();
}

/** 放一块石头进景物层（owner：记在哪次操作名下，撤销时一起收走） */
export function placeRock(rng: Rng, layer: SceneryLayer, x: number, z: number, size: number, sink: number, mossy: number, squash: number, owner: number): void {
  const y = heightAt(x, z);
  const g = rockGeometry(rng, size, mossy, squash);
  layer.add(g, T(x, y - size * squash * sink, z, rng.jitter(0.15), rng.range(0, Math.PI * 2), rng.jitter(0.15)), x, z, owner);
  block(x, z, size * 0.9, false, owner);
}
