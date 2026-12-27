import * as THREE from 'three';

// ---------------------------------------------------------------------------
// 程序化无缝平铺 PBR 复合贴图（三平面投影专用，启动时纯 CPU 一次性烘焙，零外部资源依赖）
//   通道打包（Linear / NoColorSpace，完整硬件 Mipmap 抗锯齿）：
//     R / G : 切线空间微表面法线 XY（0.5 = 水平，近景侧光呈现真实抹灰/砖缝/木纹/陶釉立体浮雕）
//     B     : 微孔隙/腔体 AO（0.5 = 中性，<0.5 凹缝微暗，>0.5 凸脊微亮）
//     A     : 微粗糙度偏移（0.5 = 中性，<0.5 温润抛光面/窑釉，>0.5 哑光砂浆/木纹纤维沟）
// ---------------------------------------------------------------------------

export type PbrSurface = 'plaster' | 'stone' | 'wood' | 'roof';

export interface PbrMapSpec {
  texture: THREE.DataTexture;
  /** 世界空间每米平铺次数 */
  scale: number;
  /** 三平面法线微浮雕强度 */
  normalScale: number;
  /** 微孔隙漫反射明暗调制强度 */
  cavityStrength: number;
  /** 微粗糙度波动幅度 */
  roughStrength: number;
}

const SIZE = 256;
const cache = new Map<PbrSurface, PbrMapSpec>();

/** 整数周期哈希（0..1），确保任意整数周期 period 下绝对无缝平铺 */
function hash2Periodic(ix: number, iy: number, periodX: number, periodY: number, seed: number): number {
  const x = ((ix % periodX) + periodX) % periodX;
  const y = ((iy % periodY) + periodY) % periodY;
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** 周期性双线性平滑值噪声（u, v ∈ [0, 1)，自然在 0/1 边界完全连续无缝） */
function pnoise(u: number, v: number, freqX: number, freqY: number, seed: number): number {
  const x = u * freqX;
  const y = v * freqY;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = hash2Periodic(ix, iy, freqX, freqY, seed);
  const n10 = hash2Periodic(ix + 1, iy, freqX, freqY, seed);
  const n01 = hash2Periodic(ix, iy + 1, freqX, freqY, seed);
  const n11 = hash2Periodic(ix + 1, iy + 1, freqX, freqY, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function bakeSurface(kind: PbrSurface): PbrMapSpec {
  const height = new Float32Array(SIZE * SIZE);
  const rough = new Float32Array(SIZE * SIZE);

  for (let py = 0; py < SIZE; py++) {
    const v = py / SIZE;
    for (let px = 0; px < SIZE; px++) {
      const u = px / SIZE;
      const idx = py * SIZE + px;

      if (kind === 'plaster') {
        // 手工石灰抹灰：柔和弧形抹刀波浪 + 细微石灰矿物砂粒
        const warp = (pnoise(u, v, 4, 4, 11) - 0.5) * 0.14;
        const trowel = pnoise(u + warp, v - warp * 0.6, 5, 8, 17) * 0.56 + pnoise(u, v, 10, 10, 23) * 0.24;
        const grit = pnoise(u, v, 36, 36, 31) * 0.2;
        const h = trowel + grit;
        height[idx] = h;
        // 抹平高脊略润泽，微小气孔凹坑更哑光
        rough[idx] = clamp01(0.5 + (0.5 - h) * 0.65 + (grit - 0.1) * 0.9);
      } else if (kind === 'stone') {
        // 手凿青石/石基：粗砺凿面起伏 + 细微天然石裂孔隙与磨润棱面
        const macro = pnoise(u, v, 6, 6, 41) * 0.48;
        const chisel = pnoise(u, v, 14, 18, 47) * 0.3;
        const pores = pnoise(u, v, 42, 42, 53);
        const pit = pores < 0.24 ? (0.24 - pores) * 1.4 : 0;
        const h = clamp01(macro + chisel + pores * 0.22 - pit);
        height[idx] = h;
        // 凸面略带微光，凹坑与凿痕处偏粉哑
        rough[idx] = clamp01(0.46 + pit * 1.15 + (0.5 - macro) * 0.45);
      } else if (kind === 'wood') {
        // 实木板材/树皮：沿 V 轴拉长的木纹纤维 + 细微板缝凹槽 + 年轮微摆
        const warp = (pnoise(u, v, 4, 2, 61) - 0.5) * 0.08;
        const fibers = pnoise(u + warp, v, 32, 4, 67) * 0.52 + pnoise(u, v, 64, 8, 73) * 0.24;
        const ring = Math.sin((u + warp) * Math.PI * 16) * 0.5 + 0.5;
        // 4 条极细微的竖向拼板微缝（让木作梁柱与树干近看更有质感）
        const seamDist = Math.abs(((u * 4) % 1) - 0.5);
        const seam = seamDist > 0.47 ? (seamDist - 0.47) / 0.03 : 0;
        const h = clamp01(fibers * 0.72 + ring * 0.28 - seam * 0.36);
        height[idx] = h;
        // 心材纤维微缎光，沟纹与拼缝哑光
        rough[idx] = clamp01(0.42 + (0.5 - fibers) * 0.6 + seam * 0.48);
      } else {
        // 窑烧陶瓦/石板釉面：温和手工拉坯波纹 + 细微窑变矿物微粒
        const glaze = pnoise(u, v, 6, 12, 83) * 0.58 + pnoise(u, v, 16, 16, 89) * 0.26;
        const mineral = pnoise(u, v, 34, 34, 97) * 0.16;
        const h = glaze + mineral;
        height[idx] = h;
        // 釉面亮斑与哑光窑斑交替，阳光下有真实手工陶瓦微光泽
        rough[idx] = clamp01(0.44 + (0.52 - glaze) * 0.85 + (mineral - 0.08) * 0.6);
      }
    }
  }

  // Sobel 周期梯度转切线空间法线 XY + 局部高通腔体 AO（B）+ 微粗糙度（A）
  const data = new Uint8Array(SIZE * SIZE * 4);
  const normalGain = kind === 'stone' ? 3.2 : kind === 'wood' ? 2.8 : kind === 'plaster' ? 2.1 : 1.7;

  const at = (x: number, y: number) => height[(((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE)];
  for (let py = 0; py < SIZE; py++) {
    for (let px = 0; px < SIZE; px++) {
      const tl = at(px - 1, py - 1);
      const tc = at(px, py - 1);
      const tr = at(px + 1, py - 1);
      const ml = at(px - 1, py);
      const mc = at(px, py);
      const mr = at(px + 1, py);
      const bl = at(px - 1, py + 1);
      const bc = at(px, py + 1);
      const br = at(px + 1, py + 1);

      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * normalGain;
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * normalGain;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;

      // 局部微腔体：比周围均值低即为凹缝（< 0.5），高即为凸脊（> 0.5）
      const avg = (tl + tc + tr + ml + mr + bl + bc + br) * 0.125;
      const cavity = clamp01(0.5 + (mc - avg) * 2.8 + (mc - 0.5) * 0.35);

      const o = (py * SIZE + px) * 4;
      data[o] = Math.round(clamp01(nx * 0.5 + 0.5) * 255);
      data[o + 1] = Math.round(clamp01(ny * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round(cavity * 255);
      data[o + 3] = Math.round(clamp01(rough[py * SIZE + px]) * 255);
    }
  }

  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  if (kind === 'plaster') {
    return { texture, scale: 0.72, normalScale: 0.24, cavityStrength: 0.11, roughStrength: 0.18 };
  }
  if (kind === 'stone') {
    return { texture, scale: 1.05, normalScale: 0.36, cavityStrength: 0.18, roughStrength: 0.24 };
  }
  if (kind === 'wood') {
    return { texture, scale: 0.92, normalScale: 0.32, cavityStrength: 0.15, roughStrength: 0.24 };
  }
  return { texture, scale: 1.15, normalScale: 0.16, cavityStrength: 0.08, roughStrength: 0.22 };
}

export function getProceduralPbrMap(kind: PbrSurface): PbrMapSpec {
  let spec = cache.get(kind);
  if (!spec) {
    spec = bakeSurface(kind);
    cache.set(kind, spec);
  }
  return spec;
}
