import * as THREE from 'three';
import { GeoBuilder, extrude, T } from '../core/geo';
import { M } from '../render/materials';

// ---------------------------------------------------------------------------
// 建筑工具包：按材质分桶收集零件，最后合并成少量网格；屋瓦用实例化渲染。
// ---------------------------------------------------------------------------

/** tileLite / scaleLite：房块屋顶大规模实例化专用轻量倒角瓦（方弧陶瓦 vs 鱼鳞圆尾石板瓦） */
export type ShingleKind = 'scale' | 'scaleLite' | 'tile' | 'tileLite';

export interface NightLight {
  pos: THREE.Vector3;
  color: THREE.ColorRepresentation;
  intensity: number;
  distance: number;
}

const shingleCache = new Map<ShingleKind, THREE.BufferGeometry>();

/** 瓦片几何：顶边在 y=0，向下延伸；厚度沿 +z */
export function shingleGeometry(kind: ShingleKind): THREE.BufferGeometry {
  const cached = shingleCache.get(kind);
  if (cached) return cached;
  const s = new THREE.Shape();
  if (kind === 'scale' || kind === 'scaleLite') {
    const w = kind === 'scaleLite' ? 0.316 : 0.3;
    const h = kind === 'scaleLite' ? 0.36 : 0.34;
    const r = w / 2;
    s.moveTo(-r, 0);
    s.lineTo(-r, -(h - r));
    s.absarc(0, -(h - r), r, Math.PI, Math.PI * 2, false);
    s.lineTo(r, 0);
    s.lineTo(-r, 0);
  } else {
    const w = 0.32;
    const h = 0.365;
    const r = 0.095;
    s.moveTo(-w / 2, 0);
    s.lineTo(-w / 2, -h + r);
    s.quadraticCurveTo(-w / 2, -h - 0.012, 0, -h - 0.014);
    s.quadraticCurveTo(w / 2, -h - 0.012, w / 2, -h + r);
    s.lineTo(w / 2, 0);
    s.lineTo(-w / 2, 0);
  }
  const g =
    kind === 'tileLite'
      ? extrude(s, 0.032, 0.014, 1, 4)
      : kind === 'scaleLite'
        ? extrude(s, 0.028, 0.012, 1, 5)
        : extrude(s, 0.032, 0.014, 2, 10);
  g.translate(0, 0, 0.026);
  const b = new GeoBuilder();
  b.add(g, { color: '#ffffff' });
  const out = b.build();
  shingleCache.set(kind, out);
  return out;
}

export const SHINGLE_SIZE: Record<ShingleKind, { w: number; h: number; step: number }> = {
  scale: { w: 0.3, h: 0.34, step: 0.19 },
  scaleLite: { w: 0.316, h: 0.36, step: 0.21 },
  tile: { w: 0.32, h: 0.365, step: 0.21 },
  tileLite: { w: 0.32, h: 0.365, step: 0.21 },
};

export class Kit {
  plaster = new GeoBuilder();
  wood = new GeoBuilder();
  stone = new GeoBuilder();
  roof = new GeoBuilder();
  glass = new GeoBuilder(['glow']);
  metal = new GeoBuilder();
  bulb = new GeoBuilder();
  leaves = new GeoBuilder(['wind']);
  leafCards = new GeoBuilder(['wind'], true);
  flowers = new GeoBuilder();
  canvas = new GeoBuilder();
  shingles = new Map<ShingleKind, { mats: number[]; cols: number[] }>();
  lights: NightLight[] = [];
  /** 额外的网格（例如招牌这种需要贴图的） */
  extras: THREE.Object3D[] = [];
  /** 烟囱冒烟点 */
  smoke: THREE.Vector3[] = [];

  addShingle(kind: ShingleKind, m: THREE.Matrix4, c: THREE.Color): void {
    let slot = this.shingles.get(kind);
    if (!slot) {
      slot = { mats: [], cols: [] };
      this.shingles.set(kind, slot);
    }
    slot.mats.push(...m.elements);
    slot.cols.push(c.r, c.g, c.b);
  }

  build(name: string): THREE.Group {
    const g = new THREE.Group();
    g.name = name;
    const add = (b: GeoBuilder, mat: THREE.Material, n: string, cast = true) => {
      if (!b.count) return;
      const mesh = new THREE.Mesh(b.build(), mat);
      mesh.name = `${name}-${n}`;
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      g.add(mesh);
    };
    add(this.plaster, M.plaster, 'plaster');
    add(this.wood, M.wood, 'wood');
    add(this.stone, M.stone, 'stone');
    add(this.roof, M.roof, 'roof');
    add(this.glass, M.glass, 'glass');
    add(this.metal, M.metal, 'metal');
    add(this.bulb, M.lantern, 'bulb', false);
    add(this.leaves, M.foliage, 'leaves');
    add(this.leafCards, M.leafCard, 'leafCards');
    add(this.flowers, M.flowerStatic, 'flowers');
    add(this.canvas, M.canvas, 'canvas');
    for (const [kind, slot] of this.shingles) {
      const count = slot.mats.length / 16;
      const mesh = new THREE.InstancedMesh(shingleGeometry(kind), M.roof, count);
      mesh.instanceMatrix.array.set(slot.mats);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(slot.cols), 3);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.name = `${name}-shingles-${kind}`;
      mesh.userData.sharedGeo = true;
      g.add(mesh);
    }
    for (const e of this.extras) g.add(e);
    return g;
  }
}

export { T };
