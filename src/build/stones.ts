import * as THREE from 'three';
import { extrude } from '../core/geo';
import { Rng } from '../core/rng';
import { heightAt, normalAt } from '../world/terrain';

// ---------------------------------------------------------------------------
// 石板：不规则的扁平石块（门口的踏脚石、以后的小路都用它）。
// ---------------------------------------------------------------------------

const up = new THREE.Vector3(0, 1, 0);

/** 石板的几种石色 */
export const PATH_STONES = ['#d8cdb9', '#cfc3ad', '#e2d8c6', '#c6b9a3', '#d4c6ae'];

/** 不规则的扁平石板（缓存若干种轮廓） */
const slabCache: THREE.BufferGeometry[] = [];
export function slabGeometry(rng: Rng): THREE.BufferGeometry {
  if (slabCache.length < 10) {
    const s = new THREE.Shape();
    const n = rng.int(6, 8);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng.jitter(0.25);
      const r = rng.range(0.78, 1.0);
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r * rng.range(0.7, 0.9);
      if (i === 0) s.moveTo(x, y);
      else s.lineTo(x, y);
    }
    s.closePath();
    const g = extrude(s, 0.12, 0.05, 1, 1);
    g.rotateX(-Math.PI / 2);
    slabCache.push(g);
    return g;
  }
  return rng.pick(slabCache);
}

/** 贴着地面摆放（随坡度倾斜） */
export function alignToGround(x: number, z: number, rotY: number, s: number, lift: number, sy = 1): THREE.Matrix4 {
  const n = normalAt(x, z);
  const q = new THREE.Quaternion().setFromUnitVectors(up, n);
  const qy = new THREE.Quaternion().setFromAxisAngle(up, rotY);
  q.multiply(qy);
  return new THREE.Matrix4().compose(new THREE.Vector3(x, heightAt(x, z) + lift, z), q, new THREE.Vector3(s, sy, s));
}
