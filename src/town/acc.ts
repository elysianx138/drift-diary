import * as THREE from 'three';

// ---------------------------------------------------------------------------
// 三角形累加器：任意形状的墙面、屋面、石基芯按三角形一片片收集，最后变成一个几何。
// 每片三角形用自己的面法线；给出 hint 时把绕向翻成与它同侧（屋面朝上、墙面朝外）。
// ---------------------------------------------------------------------------

const _ab = new THREE.Vector3();
const _ac = new THREE.Vector3();
const _n = new THREE.Vector3();

export class Acc {
  private pos: number[] = [];
  private nor: number[] = [];

  get count(): number {
    return this.pos.length / 9;
  }

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, hint?: THREE.Vector3): void {
    _ab.subVectors(b, a);
    _ac.subVectors(c, a);
    _n.crossVectors(_ab, _ac);
    const len = _n.length();
    if (len < 1e-10) return;
    _n.divideScalar(len);
    let p = b;
    let q = c;
    if (hint && _n.dot(hint) < 0) {
      _n.negate();
      p = c;
      q = b;
    }
    this.pos.push(a.x, a.y, a.z, p.x, p.y, p.z, q.x, q.y, q.z);
    for (let i = 0; i < 3; i++) this.nor.push(_n.x, _n.y, _n.z);
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, hint?: THREE.Vector3): void {
    this.tri(a, b, c, hint);
    this.tri(a, c, d, hint);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    return g;
  }
}
