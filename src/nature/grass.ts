import * as THREE from 'three';
import { GeoBuilder, T, sphere, lathe } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { noise, smoothstep } from '../core/noise';
import { heightAt, normalAt, groundColorAt } from '../world/terrain';
import { land } from '../world/land';
import { pathDistance, blockedBy } from '../world/layout';
import { M } from '../render/materials';

// ---------------------------------------------------------------------------
// 草：数万片实例化草叶，颜色取自脚下地面，随阵风起伏。
// 花：成片生长的雏菊、郁金香、薰衣草、绒球花，花茎跟草一起摆动。
// ---------------------------------------------------------------------------

function bladeGeometry(): THREE.BufferGeometry {
  const segs = 2;
  const w0 = 0.125;
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t;
    const w = w0 * Math.pow(1 - t, 0.85) * (i === segs ? 0 : 1);
    const z = 0.22 * t * t;
    pos.push(-w / 2, y, z, w / 2, y, z);
    // 法线竖直向上：草叶和地面一样均匀受光，草地显得柔软而不是一片片纸
    nor.push(0, 1, 0.04, 0, 1, 0.04);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const n = new THREE.Float32BufferAttribute(nor, 3);
  for (let i = 0; i < n.count; i++) {
    const v = new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  g.setAttribute('normal', n);
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 3).fill(1), 3));
  g.setIndex(idx);
  return g;
}

/** 房块、池塘所占的地面：不长草、花被收起（由玩法层注册） */
export const groundClaims: { test: (x: number, z: number) => boolean } = { test: () => false };

/** 草地密度：0 表示不长草 */
export function grassDensity(x: number, z: number): number {
  const h = heightAt(x, z);
  if (h < 0.5) return 0;
  const n = normalAt(x, z);
  if (n.y < 0.72) return 0;
  const bare = Math.max(land.sandWeight(x, z), land.rockWeight(x, z), land.waterWeight(x, z) * 1.45);
  if (bare > 0.45) return 0;
  const pd = pathDistance(x, z);
  if (pd < -0.05) return 0;
  if (blockedBy(x, z)) return 0;
  if (groundClaims.test(x, z)) return 0;
  const beach = smoothstep(0.5, 0.85, h);
  const patch = 0.6 + 0.4 * noise.noise2(x * 0.22 + 4, z * 0.22 - 9);
  const path = smoothstep(-0.05, 0.45, pd);
  return beach * patch * (0.35 + 0.65 * path) * smoothstep(0.72, 0.85, n.y) * (1 - smoothstep(0.18, 0.48, bare));
}

// ---------------------------------------------------------------------------
// 草按 6.3 米见方的块生长（= 36×36 个草格）：哪里有陆地才长；每块用自己的种子，
// 块内预采样 7×7 高度/法线/小路距离/地面颜色网格并双线性插值，省去每片草重复查询地形。
// ---------------------------------------------------------------------------
const N_BLADES = 36;
const STEP = 0.175;
const GCH = N_BLADES * STEP;
const OFF = 32768;
/** 离镜头看点多远以外不画草 */
const GRASS_FAR = 95;
const SG = 6;
const SG1 = SG + 1;
const S_STEP = GCH / SG;

/** 开关：远景密集散草易产生噪点与密集恐惧感，默认关闭以保留丝绒草甸基底 */
const ENABLE_GRASS_BLADES = false;

interface GrassChunk {
  ci: number;
  cj: number;
  mesh: THREE.InstancedMesh | null;
}

export class GrassField {
  readonly group = new THREE.Group();
  private chunks = new Map<number, GrassChunk>();
  private queue: number[] = [];
  private queued = new Set<number>();
  private geo = bladeGeometry();
  private _m = new THREE.Matrix4();
  private _q = new THREE.Quaternion();
  private _e = new THREE.Euler();
  private _s = new THREE.Vector3();
  private _p = new THREE.Vector3();
  private _c = new THREE.Color();
  private gridH = new Float32Array(SG1 * SG1);
  private gridNY = new Float32Array(SG1 * SG1);
  private gridPD = new Float32Array(SG1 * SG1);
  private gridBare = new Float32Array(SG1 * SG1);
  private gridCol = new Float32Array(SG1 * SG1 * 3);
  private lastFocusX = Infinity;
  private lastFocusZ = Infinity;

  constructor() {
    this.group.name = 'grass';
  }

  private key(ci: number, cj: number): number {
    return (ci + OFF) * 65536 + (cj + OFF);
  }

  private regrow(ch: GrassChunk): void {
    if (ch.mesh) {
      this.group.remove(ch.mesh);
      ch.mesh.dispose();
      ch.mesh = null;
    }
    if (!ENABLE_GRASS_BLADES) return;
    const x0 = ch.ci * GCH;
    const z0 = ch.cj * GCH;
    const { gridH, gridNY, gridPD, gridBare, gridCol, _c: c, _m: m, _q: q, _e: e, _s: sc, _p: p } = this;
    let maxH = -Infinity;
    for (let j = 0; j <= SG; j++) {
      const gz = z0 + j * S_STEP;
      for (let i = 0; i <= SG; i++) {
        const gx = x0 + i * S_STEP;
        const idx = j * SG1 + i;
        const h = heightAt(gx, gz);
        gridH[idx] = h;
        if (h > maxH) maxH = h;
      }
    }
    // 整块都在海里或沙滩水线以下：直接跳过
    if (maxH <= 0.48) return;

    for (let j = 0; j <= SG; j++) {
      const gz = z0 + j * S_STEP;
      const j0 = Math.max(0, j - 1);
      const j1 = Math.min(SG, j + 1);
      const dz = (j1 - j0) * S_STEP;
      for (let i = 0; i <= SG; i++) {
        const gx = x0 + i * S_STEP;
        const idx = j * SG1 + i;
        const i0 = Math.max(0, i - 1);
        const i1 = Math.min(SG, i + 1);
        const dx = (i1 - i0) * S_STEP;
        const hx = (gridH[j * SG1 + i1] - gridH[j * SG1 + i0]) / dx;
        const hz = (gridH[j1 * SG1 + i] - gridH[j0 * SG1 + i]) / dz;
        gridNY[idx] = 1 / Math.hypot(hx, 1, hz);
        gridPD[idx] = gridH[idx] > 0.42 ? pathDistance(gx, gz) : 2.0;
        gridBare[idx] = gridH[idx] > 0.42 ? Math.max(land.sandWeight(gx, gz), land.rockWeight(gx, gz), land.waterWeight(gx, gz) * 1.45) : 1.0;
        if (gridH[idx] > 0.42) {
          groundColorAt(gx, gz, c);
          gridCol[idx * 3] = c.r;
          gridCol[idx * 3 + 1] = c.g;
          gridCol[idx * 3 + 2] = c.b;
        }
      }
    }

    const rng = new Rng(7001 + (ch.ci * 977 + ch.cj * 7919) * 31);
    const mats: number[] = [];
    const cols: number[] = [];

    for (let k = 0; k < N_BLADES; k++) {
      const gz = z0 + k * STEP;
      for (let l = 0; l < N_BLADES; l++) {
        const gx = x0 + l * STEP;
        const x = gx + rng.next() * STEP;
        const z = gz + rng.next() * STEP;

        const fx = Math.min(SG - 1e-5, Math.max(0, (x - x0) / S_STEP));
        const fz = Math.min(SG - 1e-5, Math.max(0, (z - z0) / S_STEP));
        const i0 = fx | 0;
        const j0 = fz | 0;
        const tx = fx - i0;
        const tz = fz - j0;
        const w00 = (1 - tx) * (1 - tz);
        const w10 = tx * (1 - tz);
        const w01 = (1 - tx) * tz;
        const w11 = tx * tz;
        const k00 = j0 * SG1 + i0;
        const k10 = k00 + 1;
        const k01 = k00 + SG1;
        const k11 = k01 + 1;

        const y = gridH[k00] * w00 + gridH[k10] * w10 + gridH[k01] * w01 + gridH[k11] * w11;
        if (y < 0.5) continue;
        const ny = gridNY[k00] * w00 + gridNY[k10] * w10 + gridNY[k01] * w01 + gridNY[k11] * w11;
        if (ny < 0.72) continue;
        const pd = gridPD[k00] * w00 + gridPD[k10] * w10 + gridPD[k01] * w01 + gridPD[k11] * w11;
        if (pd < -0.05) continue;
        const bare = gridBare[k00] * w00 + gridBare[k10] * w10 + gridBare[k01] * w01 + gridBare[k11] * w11;
        if (bare > 0.46) continue;

        const beach = smoothstep(0.5, 0.85, y);
        const patch = 0.6 + 0.4 * noise.noise2(x * 0.22 + 4, z * 0.22 - 9);
        const pathW = smoothstep(-0.05, 0.45, pd);
        const d = beach * patch * (0.35 + 0.65 * pathW) * smoothstep(0.72, 0.85, ny) * (1 - smoothstep(0.18, 0.46, bare));
        if (d <= 0 || rng.next() > d) continue;
        if (blockedBy(x, z) || groundClaims.test(x, z)) continue;

        const tall = 0.5 + 0.5 * noise.noise2(x * 0.3 - 20, z * 0.3 + 3);
        const nearPath = smoothstep(0.0, 0.8, pd);
        const nearBeach = smoothstep(0.5, 1.05, y);
        const h = (0.16 + 0.22 * tall + rng.range(0, 0.1)) * (0.55 + 0.45 * nearPath) * (0.45 + 0.55 * nearBeach);
        e.set(rng.jitter(0.14), rng.range(0, Math.PI * 2), rng.jitter(0.14));
        q.setFromEuler(e);
        sc.set(rng.range(0.95, 1.65), h, h);
        p.set(x, y - 0.02, z);
        m.compose(p, q, sc);
        const me = m.elements;
        mats.push(
          me[0], me[1], me[2], me[3],
          me[4], me[5], me[6], me[7],
          me[8], me[9], me[10], me[11],
          me[12], me[13], me[14], me[15],
        );

        const cr = gridCol[k00 * 3] * w00 + gridCol[k10 * 3] * w10 + gridCol[k01 * 3] * w01 + gridCol[k11 * 3] * w11;
        const cg = gridCol[k00 * 3 + 1] * w00 + gridCol[k10 * 3 + 1] * w10 + gridCol[k01 * 3 + 1] * w01 + gridCol[k11 * 3 + 1] * w11;
        const cb = gridCol[k00 * 3 + 2] * w00 + gridCol[k10 * 3 + 2] * w10 + gridCol[k01 * 3 + 2] * w01 + gridCol[k11 * 3 + 2] * w11;
        const jitter = (rng.next() - 0.5) * 0.07 + 0.03;
        cols.push(
          Math.min(1, Math.max(0, cr * 1.04 + jitter)),
          Math.min(1, Math.max(0, cg * 1.04 + jitter)),
          Math.min(1, Math.max(0, cb * 1.04 + jitter * 0.7)),
        );
      }
    }
    const count = mats.length / 16;
    if (!count) return;
    const mesh = new THREE.InstancedMesh(this.geo, M.grass, count);
    mesh.instanceMatrix.array.set(mats);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cols), 3);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.name = 'grass';
    // 分块后可以视锥剔除：包围球放宽一点，留给风吹的摆幅
    mesh.computeBoundingSphere();
    mesh.boundingSphere!.radius += 0.6;
    ch.mesh = mesh;
    this.group.add(mesh);
  }

  /** 标记一块区域需要重长（实际工作在 update 里分帧完成） */
  invalidate(x0: number, z0: number, x1: number, z1: number): void {
    for (let cj = Math.floor(z0 / GCH); cj <= Math.floor(z1 / GCH); cj++) {
      for (let ci = Math.floor(x0 / GCH); ci <= Math.floor(x1 / GCH); ci++) {
        const k = this.key(ci, cj);
        if (!this.chunks.has(k)) this.chunks.set(k, { ci, cj, mesh: null });
        if (this.queued.has(k)) continue;
        this.queued.add(k);
        this.queue.push(k);
      }
    }
  }

  get busy(): boolean {
    return this.queue.length > 0;
  }

  /** 每帧最多花 budget 毫秒重长草；focus：镜头看着的地方（远处的块不画） */
  update(budget = 4, focus?: THREE.Vector3): void {
    const t0 = performance.now();
    let regrew = false;
    while (this.queue.length && performance.now() - t0 < budget) {
      this.next();
      regrew = true;
    }
    if (focus) {
      const moved = (focus.x - this.lastFocusX) ** 2 + (focus.z - this.lastFocusZ) ** 2 > 0.64;
      if (regrew || moved) {
        this.lastFocusX = focus.x;
        this.lastFocusZ = focus.z;
        const r2 = GRASS_FAR * GRASS_FAR;
        for (const ch of this.chunks.values()) {
          if (!ch.mesh) continue;
          const dx = (ch.ci + 0.5) * GCH - focus.x;
          const dz = (ch.cj + 0.5) * GCH - focus.z;
          ch.mesh.visible = dx * dx + dz * dz < r2;
        }
      }
    }
  }

  private next(): void {
    const k = this.queue.shift()!;
    this.queued.delete(k);
    this.regrow(this.chunks.get(k)!);
  }

  flush(): void {
    while (this.queue.length) this.next();
  }

  get count(): number {
    let n = 0;
    for (const ch of this.chunks.values()) n += ch.mesh?.count ?? 0;
    return n;
  }

  /** 所有草的数据指纹（测试用） */
  fingerprint(): string {
    let a = 2166136261 >>> 0;
    for (const k of [...this.chunks.keys()].sort((x, y) => x - y)) {
      const m = this.chunks.get(k)!.mesh;
      if (!m) continue;
      for (const arr of [m.instanceMatrix.array as Float32Array, m.instanceColor!.array as Float32Array]) {
        const u = new Uint32Array(arr.buffer, arr.byteOffset, arr.length);
        for (let i = 0; i < u.length; i++) {
          a ^= u[i];
          a = Math.imul(a, 16777619) >>> 0;
        }
      }
    }
    return a.toString(16) + ':' + this.count;
  }
}

// ---------------------------------------------------------------------------
// 花
// ---------------------------------------------------------------------------
type FlowerKind = 'daisy' | 'tulip' | 'lavender' | 'pom' | 'cosmos' | 'sunflower' | 'muhly';

const STEM = new THREE.Color('#5e9445');
const LEAF = new THREE.Color('#6aa04d');

function stem(b: GeoBuilder, h: number, r = 0.008): void {
  b.add(new THREE.CylinderGeometry(r * 0.8, r, h, 5, 1), { m: T(0, h / 2, 0), color: STEM, attrs: { tint: 0 } });
}

function flowerGeometry(kind: FlowerKind): THREE.BufferGeometry {
  const b = new GeoBuilder(['tint']);
  if (kind === 'daisy' || kind === 'cosmos') {
    const h = kind === 'daisy' ? 0.3 : 0.38;
    stem(b, h);
    const petals = kind === 'daisy' ? 9 : 7;
    const pl = kind === 'daisy' ? 0.034 : 0.045;
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2;
      b.add(sphere(1, 6, 4), {
        m: T(Math.cos(a) * pl, h + 0.004, Math.sin(a) * pl, 0, -a, 0.12, pl * 0.95, 0.006, pl * 0.38),
        color: '#ffffff',
        attrs: { tint: 1 },
      });
    }
    b.add(sphere(kind === 'daisy' ? 0.019 : 0.016, 8, 6), {
      m: T(0, h + 0.01, 0, 0, 0, 0, 1, 0.6, 1),
      color: kind === 'daisy' ? '#ffcf3d' : '#f5d36b',
      attrs: { tint: 0 },
    });
  } else if (kind === 'tulip') {
    const h = 0.32;
    stem(b, h, 0.01);
    b.add(sphere(1, 6, 4), { m: T(0.03, 0.09, 0, 0, 0, -0.45, 0.022, 0.1, 0.012), color: LEAF, attrs: { tint: 0 } });
    b.add(sphere(1, 6, 4), { m: T(-0.025, 0.07, 0.01, 0, 0.5, 0.5, 0.02, 0.085, 0.012), color: LEAF, attrs: { tint: 0 } });
    b.add(
      lathe(
        [
          [0.0, 0.0],
          [0.022, 0.006],
          [0.034, 0.03],
          [0.033, 0.06],
          [0.024, 0.078],
          [0.0, 0.07],
        ],
        8,
      ),
      { m: T(0, h - 0.012, 0), color: '#ffffff', attrs: { tint: 1 } },
    );
  } else if (kind === 'lavender') {
    const h = 0.36;
    stem(b, h, 0.006);
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const a = i * 2.4;
      b.add(sphere(1, 5, 4), {
        m: T(Math.cos(a) * 0.008, h * 0.55 + t * h * 0.47, Math.sin(a) * 0.008, 0, 0, 0, 0.016 * (1 - t * 0.35), 0.022, 0.016 * (1 - t * 0.35)),
        color: '#ffffff',
        attrs: { tint: 1 },
      });
    }
  } else if (kind === 'sunflower') {
    // 宫崎骏夏日向日葵：高挑绿茎 + 两片阔叶 + 温暖深褐花盘 + 14 片向阳金瓣
    const h = 0.68;
    stem(b, h, 0.015);
    b.add(sphere(1, 6, 4), { m: T(0.065, h * 0.42, 0, 0, 0.2, -0.58, 0.068, 0.014, 0.048), color: LEAF, attrs: { tint: 0 } });
    b.add(sphere(1, 6, 4), { m: T(-0.06, h * 0.56, 0.02, 0, -0.35, 0.55, 0.062, 0.014, 0.044), color: LEAF, attrs: { tint: 0 } });
    const tilt = 0.52;
    const headY = h + 0.03;
    // 花盘（深焦糖褐）
    b.add(sphere(0.068, 9, 7), { m: T(0, headY, 0.02, tilt, 0, 0, 1.0, 0.42, 1.0), color: '#6b4425', attrs: { tint: 0 } });
    // 14 片放射状金黄花瓣
    const petals = 14;
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2;
      const rx = Math.cos(a) * 0.095;
      const ry = Math.sin(a) * 0.095;
      b.add(sphere(1, 6, 4), {
        m: T(rx, headY + ry * Math.sin(tilt) * 0.45, 0.02 + ry * Math.cos(tilt) * 0.92, tilt, -a, 0.08, 0.056, 0.01, 0.022),
        color: '#ffffff',
        attrs: { tint: 1 },
      });
    }
  } else if (kind === 'muhly') {
    // 粉黛乱子草：纤细翠绿基茎 + 蓬松云雾感多层粉紫花穗
    const h = 0.54;
    stem(b, h * 0.62, 0.006);
    b.add(new THREE.CylinderGeometry(0.004, 0.006, h * 0.56, 4, 1), { m: T(0.028, h * 0.28, 0.015, 0.14, 0, -0.22), color: LEAF, attrs: { tint: 0 } });
    b.add(new THREE.CylinderGeometry(0.004, 0.006, h * 0.52, 4, 1), { m: T(-0.026, h * 0.26, -0.014, -0.14, 0, 0.2), color: LEAF, attrs: { tint: 0 } });
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      const a = i * 2.399;
      const rad = 0.028 + (1 - t) * 0.038;
      b.add(sphere(1, 6, 5), {
        m: T(Math.cos(a) * rad, h * 0.48 + t * h * 0.52, Math.sin(a) * rad, 0, a, 0, 0.044 + (1 - t) * 0.022, 0.056, 0.044 + (1 - t) * 0.022),
        color: '#ffffff',
        attrs: { tint: 1 },
      });
    }
  } else {
    const h = 0.34;
    stem(b, h, 0.007);
    b.add(sphere(0.042, 10, 8), { m: T(0, h + 0.03, 0), color: '#ffffff', attrs: { tint: 1 } });
  }
  return b.build();
}

interface FlowerSpec {
  kind: FlowerKind;
  colors: string[];
  scale: [number, number];
}

const SPECS: FlowerSpec[] = [
  { kind: 'daisy', colors: ['#ffffff', '#fff7ec', '#ffe9f0'], scale: [0.8, 1.15] },
  { kind: 'tulip', colors: [P.flowerRose, P.flowerPink, P.flowerYellow, P.flowerCoral, '#fff1e6'], scale: [0.9, 1.2] },
  { kind: 'lavender', colors: [P.flowerLavender, '#9d7fd6', '#b7a0e8'], scale: [0.9, 1.25] },
  { kind: 'pom', colors: [P.flowerPink, '#f7a8c9', P.flowerLavender, '#ffd1e3'], scale: [0.8, 1.1] },
  { kind: 'cosmos', colors: [P.flowerPink, '#ff9ec4', '#ffffff', P.flowerCoral, P.flowerPeach], scale: [0.85, 1.2] },
];

export interface FlowerPlacement {
  x: number;
  z: number;
  kind?: FlowerKind;
  color?: string;
  scale?: number;
}

export class FlowerField {
  private items: Map<FlowerKind, { m: number[]; c: number[]; xz: number[] }> = new Map();
  private meshes: { mesh: THREE.InstancedMesh; base: Float32Array; xz: number[] }[] = [];
  private rng: Rng;

  constructor(rng: Rng) {
    this.rng = rng;
  }

  add(kind: FlowerKind, x: number, z: number, color: THREE.ColorRepresentation, scale = 1): void {
    const rng = this.rng;
    let slot = this.items.get(kind);
    if (!slot) {
      slot = { m: [], c: [], xz: [] };
      this.items.set(kind, slot);
    }
    const y = heightAt(x, z) - 0.01;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rng.jitter(0.12), rng.range(0, Math.PI * 2), rng.jitter(0.12))),
      new THREE.Vector3(scale, scale * rng.range(0.85, 1.15), scale),
    );
    slot.m.push(...m.elements);
    slot.xz.push(x, z);
    const c = new THREE.Color(color).offsetHSL(rng.jitter(0.01), 0, rng.jitter(0.03));
    slot.c.push(c.r, c.g, c.b);
  }

  /** 地形改动后：区域内的花重新贴地；被建筑、池塘占住或沉到水边的花收起来 */
  resnap(x0: number, z0: number, x1: number, z1: number, hidden: (x: number, z: number) => boolean): void {
    for (const { mesh, base, xz } of this.meshes) {
      const arr = mesh.instanceMatrix.array as Float32Array;
      let touched = false;
      for (let i = 0; i < xz.length / 2; i++) {
        const x = xz[i * 2];
        const z = xz[i * 2 + 1];
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        touched = true;
        const o = i * 16;
        if (hidden(x, z) || heightAt(x, z) < 0.45) {
          arr.fill(0, o, o + 16);
          continue;
        }
        for (let k = 0; k < 16; k++) arr[o + k] = base[o + k];
        arr[o + 13] = heightAt(x, z) - 0.01;
      }
      if (touched) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** 一片花丛：在 (x,z) 周围按高斯分布生长 */
  patch(x: number, z: number, radius: number, count: number, specIndex?: number, colorPick?: string): void {
    const rng = this.rng;
    const spec = SPECS[specIndex ?? rng.int(0, SPECS.length - 1)];
    const color = colorPick ?? rng.pick(spec.colors);
    for (let i = 0; i < count; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.abs(rng.gauss()) * radius * 0.5;
      const fx = x + Math.cos(a) * r;
      const fz = z + Math.sin(a) * r;
      if (grassDensity(fx, fz) <= 0.05) continue;
      const c = rng.chance(0.12) ? rng.pick(spec.colors) : color;
      this.add(spec.kind, fx, fz, c, rng.range(spec.scale[0], spec.scale[1]));
    }
  }

  build(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'flowers';
    for (const [kind, slot] of this.items) {
      const count = slot.m.length / 16;
      if (!count) continue;
      const mesh = new THREE.InstancedMesh(flowerGeometry(kind), M.flower, count);
      mesh.instanceMatrix.array.set(slot.m);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(slot.c), 3);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      group.add(mesh);
      this.meshes.push({ mesh, base: new Float32Array(slot.m), xz: slot.xz });
    }
    return group;
  }

  dispose(): void {
    for (const { mesh } of this.meshes) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.meshes = [];
  }
}

/** 单独一簇花的几何（玩家放置的花丛用），与花田共用同一套花型 */
export function flowerKindGeometry(kind: FlowerKind): THREE.BufferGeometry {
  return flowerGeometry(kind);
}

export type { FlowerKind };

export const FLOWER_SPECS = SPECS;
