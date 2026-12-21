import * as THREE from 'three';
import { clamp } from '../core/noise';
import { displayHeightAt, DEEP } from './terrain';
import type { Rect } from './land';

// ---------------------------------------------------------------------------
// 水深贴图：海水、池塘按它画出浅滩的颜色、岸边的泡沫。
// 世界没有边界，所以贴图跟着镜头走：近处一张精细的（128 米，0.25 米一像素），
// 外面一张粗一些的（512 米，1 米一像素）；镜头走远了就整张挪过去重填。
// ---------------------------------------------------------------------------

const N = 512;

interface Level {
  tex: THREE.DataTexture;
  data: Uint16Array;
  texel: number;
  min: THREE.Vector2;
  size: number;
}

function makeLevel(texel: number): Level {
  const data = new Uint16Array(N * N).fill(THREE.DataUtils.toHalfFloat(DEEP));
  const tex = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.HalfFloatType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return { tex, data, texel, min: new THREE.Vector2(1e9, 1e9), size: N * texel };
}

export class DepthMap {
  private fine = makeLevel(0.25);
  private coarse = makeLevel(1);
  /** 着色器直接引用这几个 uniform 对象：挪动贴图时所有水面一起更新 */
  readonly uniforms = {
    uHeight: { value: this.fine.tex as THREE.Texture },
    uHeightMin: { value: this.fine.min },
    uHeightSize: { value: this.fine.size },
    uHeight2: { value: this.coarse.tex as THREE.Texture },
    uHeightMin2: { value: this.coarse.min },
    uHeightSize2: { value: this.coarse.size },
  };

  /** 镜头看着 (x, z)：离贴图中心太远就整张挪过去 */
  follow(x: number, z: number): void {
    for (const lv of [this.fine, this.coarse]) {
      const cx = lv.min.x + lv.size / 2;
      const cz = lv.min.y + lv.size / 2;
      if (Math.abs(x - cx) < lv.size / 4 && Math.abs(z - cz) < lv.size / 4) continue;
      // 对齐到像素：挪过去前后，同一处的像素中心不变
      lv.min.set(Math.round((x - lv.size / 2) / lv.texel) * lv.texel, Math.round((z - lv.size / 2) / lv.texel) * lv.texel);
      this.fill(lv, 0, N - 1, 0, N - 1);
    }
    this.uniforms.uHeightSize.value = this.fine.size;
    this.uniforms.uHeightSize2.value = this.coarse.size;
  }

  /** 一块地形变了（或正在升降） */
  update(r: Rect): void {
    for (const lv of [this.fine, this.coarse]) {
      const c = (v: number) => Math.max(0, Math.min(N - 1, v));
      const i0 = c(Math.floor((r.x0 - lv.min.x) / lv.texel) - 1);
      const i1 = c(Math.ceil((r.x1 - lv.min.x) / lv.texel) + 1);
      const j0 = c(Math.floor((r.z0 - lv.min.y) / lv.texel) - 1);
      const j1 = c(Math.ceil((r.z1 - lv.min.y) / lv.texel) + 1);
      if (i0 > i1 || j0 > j1 || r.x1 < lv.min.x || r.z1 < lv.min.y || r.x0 > lv.min.x + lv.size || r.z0 > lv.min.y + lv.size) continue;
      this.fill(lv, i0, i1, j0, j1);
    }
  }

  private fill(lv: Level, i0: number, i1: number, j0: number, j1: number): void {
    for (let j = j0; j <= j1; j++) {
      const z = lv.min.y + (j + 0.5) * lv.texel;
      for (let i = i0; i <= i1; i++) {
        lv.data[j * N + i] = THREE.DataUtils.toHalfFloat(clamp(displayHeightAt(lv.min.x + (i + 0.5) * lv.texel, z), -8, 8));
      }
    }
    lv.tex.needsUpdate = true;
  }
}
