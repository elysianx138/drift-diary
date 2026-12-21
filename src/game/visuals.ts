import * as THREE from 'three';
import { heightAt } from '../world/terrain';

// ---------------------------------------------------------------------------
// 交互反馈的小部件：贴地的柔光环、半透明的预览材质、补间动画。
// ---------------------------------------------------------------------------

const ringVert = /* glsl */ `
attribute vec2 aUv;
varying vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const ringFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uPulse;
varying vec2 vUv;
void main() {
  // 横向：两边柔和、中间实；纵向：沿环缓缓流动的一点亮斑
  float edge = smoothstep(0.0, 0.42, vUv.y) * smoothstep(1.0, 0.58, vUv.y);
  float flow = 0.86 + 0.14 * sin(vUv.x * 2.2 - uTime * 2.4);
  float pulse = 1.0 - uPulse * (0.18 + 0.18 * sin(uTime * 3.2));
  gl_FragColor = vec4(uColor * (1.0 + 0.25 * flow), edge * uOpacity * flow * pulse);
}
`;

export const RING_COLORS = {
  select: new THREE.Color('#fff4dc'),
  ok: new THREE.Color('#f4ffe6'),
  bad: new THREE.Color('#ff8f7a'),
  land: new THREE.Color('#fff8e8'),
};

/** 贴着地面的一圈柔光（选中、预览） */
export class GroundRing {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private geo = new THREE.BufferGeometry();

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: ringVert,
      fragmentShader: ringFrag,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: RING_COLORS.select.clone() },
        uOpacity: { value: 0.9 },
        uTime: { value: 0 },
        uPulse: { value: 0 },
      },
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.renderOrder = 8;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.name = 'ground-ring';
  }

  set color(c: THREE.Color) {
    (this.mat.uniforms.uColor.value as THREE.Color).copy(c);
  }

  set opacity(v: number) {
    this.mat.uniforms.uOpacity.value = v;
  }

  set pulse(v: number) {
    this.mat.uniforms.uPulse.value = v;
  }

  update(t: number): void {
    this.mat.uniforms.uTime.value = t;
  }

  /**
   * loops：世界坐标的闭合折线；y：给定点的高度（默认贴地形）
   */
  setLoops(loops: [number, number][][], width: number, y: (x: number, z: number) => number = (x, z) => heightAt(x, z) + 0.05): void {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (const loop of loops) {
      const n = loop.length;
      if (n < 3) continue;
      const base = pos.length / 3;
      let along = 0;
      for (let i = 0; i <= n; i++) {
        const p = loop[i % n];
        const a = loop[(i - 1 + n) % n];
        const b = loop[(i + 1) % n];
        let tx = b[0] - a[0];
        let tz = b[1] - a[1];
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        // 法线朝外（对逆时针与顺时针都只是把带子放在线的两侧，宽度对称）
        const nx = -tz;
        const nz = tx;
        if (i > 0) along += Math.hypot(p[0] - loop[(i - 1) % n][0], p[1] - loop[(i - 1) % n][1]);
        for (const s of [-1, 1]) {
          const x = p[0] + nx * s * width * 0.5;
          const z = p[1] + nz * s * width * 0.5;
          pos.push(x, y(x, z), z);
          uv.push(along, s < 0 ? 0 : 1);
        }
      }
      for (let i = 0; i < n; i++) {
        const k = base + i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    this.geo.dispose();
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geo.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
    this.geo.setIndex(idx);
    this.mesh.geometry = this.geo;
  }
}

// ---------------------------------------------------------------------------
// 预览材质：保留顶点色的半透明奶油色；不合适的位置泛一点珊瑚红
// ---------------------------------------------------------------------------
function ghost(vertexColors: boolean, emissive: string, intensity: number, opacity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    vertexColors,
    color: vertexColors ? '#ffffff' : '#f6eddc',
    transparent: true,
    opacity,
    roughness: 0.9,
    emissive: new THREE.Color(emissive),
    emissiveIntensity: intensity,
    depthWrite: true,
  });
}

export const GHOST = {
  ok: ghost(true, '#fff4e0', 0.3, 0.62),
  okPlain: ghost(false, '#fff4e0', 0.3, 0.62),
  bad: ghost(true, '#ff6a55', 0.55, 0.55),
  badPlain: ghost(false, '#ff6a55', 0.55, 0.55),
};

/** 把一个物体的所有网格换成预览材质（会记住原材质，便于恢复） */
export function applyGhost(root: THREE.Object3D, bad: boolean): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.noGhost) return;
    if (!m.userData.origMat) m.userData.origMat = m.material;
    const hasColor = !!m.geometry.attributes.color || !!(m as THREE.InstancedMesh).instanceColor;
    m.material = bad ? (hasColor ? GHOST.bad : GHOST.badPlain) : hasColor ? GHOST.ok : GHOST.okPlain;
    m.castShadow = false;
  });
}

export function clearGhost(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.userData.origMat) return;
    m.material = m.userData.origMat as THREE.Material;
    delete m.userData.origMat;
    m.castShadow = m.userData.cast !== false;
  });
}

// ---------------------------------------------------------------------------
// 补间
// ---------------------------------------------------------------------------
export interface Tween {
  t: number;
  dur: number;
  step: (k: number) => void;
  done?: () => void;
  key?: unknown;
}

export class Tweens {
  private list: Tween[] = [];

  add(dur: number, step: (k: number) => void, done?: () => void, key?: unknown): void {
    if (key !== undefined) this.cancel(key);
    this.list.push({ t: 0, dur, step, done, key });
    step(0);
  }

  has(key: unknown): boolean {
    return this.list.some((tw) => tw.key === key);
  }

  cancel(key: unknown, finish = false): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const tw = this.list[i];
      if (tw.key !== key) continue;
      this.list.splice(i, 1);
      if (finish) {
        tw.step(1);
        tw.done?.();
      }
    }
  }

  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const tw = this.list[i];
      tw.t = Math.min(tw.dur, tw.t + dt);
      tw.step(tw.t / tw.dur);
      if (tw.t >= tw.dur) {
        this.list.splice(i, 1);
        tw.done?.();
      }
    }
  }
}

export const ease = {
  outBack: (k: number, s = 1.7) => 1 + (s + 1) * Math.pow(k - 1, 3) + s * Math.pow(k - 1, 2),
  outCubic: (k: number) => 1 - Math.pow(1 - k, 3),
  inOutCubic: (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2),
  inBack: (k: number, s = 1.7) => (s + 1) * k * k * k - s * k * k,
  /** 落地：先落下，再轻轻弹一下 */
  settle: (k: number) => {
    if (k < 0.62) {
      const t = k / 0.62;
      return 1 - t * t;
    }
    const t = (k - 0.62) / 0.38;
    return Math.sin(t * Math.PI) * 0.12;
  },
};
