import * as THREE from 'three';
import { GeoBuilder, taperTube, vary } from '../core/geo';
import { Rng } from '../core/rng';
import { M } from '../render/materials';
import { SceneryLayer } from './scenery';

// ---------------------------------------------------------------------------
// 散落的小景物层：海滨草这类不需要单独选中的东西，按区块合并绘制，地形改动后会重新贴地。
// 树和花丛是可以选中、搬动的物件（见 game/entities.ts），岩石在 rocks.ts。
// ---------------------------------------------------------------------------

export class Planter {
  woodLayer = new SceneryLayer(M.wood, 'tree-wood');
  leafLayer = new SceneryLayer(M.foliage, 'tree-leaves', ['wind']);
}

/** 一丛海滨草（以草丛根部为原点） */
export function beachTuft(rng: Rng, cols = ['#c3cb84', '#b4c27a', '#d3d595', '#a9bd74']): THREE.BufferGeometry {
  const blades = rng.int(10, 16);
  const tuft = new THREE.Vector3(0, 0, 0);
  const col = rng.pick(cols);
  const tb = new GeoBuilder(['wind']);
  for (let k = 0; k < blades; k++) {
    const ba = rng.range(0, Math.PI * 2);
    const lean = rng.range(0.1, 0.32);
    const len = rng.range(0.28, 0.55);
    const base = tuft.clone().add(new THREE.Vector3(Math.cos(ba) * 0.05, 0, Math.sin(ba) * 0.05));
    const tip = base.clone().add(new THREE.Vector3(Math.cos(ba) * lean, len, Math.sin(ba) * lean));
    const mid = base.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, len * 0.12, 0));
    tb.add(taperTube([base, mid, tip], (t) => 0.014 * (1 - t) + 0.002, 3, 5, false), {
      color: vary(col, rng, 0.05, 0.04, 0.01),
      attrs: { wind: (p) => Math.max(0, (p.y - base.y) / len) * 0.9 },
    });
  }
  return tb.build();
}
