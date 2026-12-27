import * as THREE from 'three';

// ---------------------------------------------------------------------------
// 程序化植物叶簇 Alpha-Cutout 贴图（Tiny Glade / 吉卜力风树冠叶片卡片专用）
//   - 256x256 离屏 Canvas 一次性绘制 11 片自然错落、带叶尖与微叶脉明暗渐变的植物叶簇；
//   - 输出纯中性灰白 RGB（由顶点色赋予翠绿/樱粉/红枫/金杏/星月蓝紫）+ 清晰 Alpha 剪影；
//   - 配合 alphaTest: 0.42 与球面法线传递（sphericalNormals），在保持丝滑受光体积的
//     同时将树冠轮廓彻底打破为细腻飘逸的单片树叶，并自动投射斑驳树影（PCSS）。
// ---------------------------------------------------------------------------

let cachedTex: THREE.Texture | null = null;

function drawLeaf(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angle: number,
  len: number,
  wid: number,
  shade: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  // 叶柄根部略深、叶尖向阳微亮，近景也能看出单片叶子的体积层次
  const grad = ctx.createLinearGradient(0, 0, len, 0);
  const v0 = Math.round(Math.min(255, Math.max(150, shade * 212)));
  const v1 = Math.round(Math.min(255, Math.max(175, shade * 246)));
  const v2 = Math.round(Math.min(255, Math.max(190, shade * 255)));
  grad.addColorStop(0, `rgb(${v0},${v0},${v0})`);
  grad.addColorStop(0.55, `rgb(${v1},${v1},${v1})`);
  grad.addColorStop(1, `rgb(${v2},${v2},${v2})`);

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.28, -wid, len * 0.72, -wid * 0.76, len, 0);
  ctx.bezierCurveTo(len * 0.72, wid * 0.76, len * 0.28, wid, 0, 0);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // 极细腻的中脉高光，增强近景叶片辨识度
  ctx.strokeStyle = `rgba(255,255,255,0.22)`;
  ctx.lineWidth = Math.max(1.2, wid * 0.08);
  ctx.beginPath();
  ctx.moveTo(len * 0.08, 0);
  ctx.lineTo(len * 0.82, 0);
  ctx.stroke();

  ctx.restore();
}

export function createLeafClusterTexture(): THREE.Texture {
  if (cachedTex) return cachedTex;

  // Node.js / SSR 单测环境无 DOM Canvas：返回轻量 4x4 菱形 Alpha DataTexture
  if (typeof document === 'undefined') {
    const data = new Uint8Array(4 * 4 * 4);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const i = (y * 4 + x) * 4;
        const inside = Math.abs(x - 1.5) + Math.abs(y - 1.5) <= 2.1;
        data[i] = 240;
        data[i + 1] = 240;
        data[i + 2] = 240;
        data[i + 3] = inside ? 255 : 0;
      }
    }
    const dt = new THREE.DataTexture(data, 4, 4, THREE.RGBAFormat);
    dt.colorSpace = THREE.SRGBColorSpace;
    dt.needsUpdate = true;
    cachedTex = dt;
    return dt;
  }

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  // 第一层：6 片较大外延主叶，勾勒自然锯齿状蓬松剪影
  const outerLeaves: [number, number, number, number, number, number][] = [
    [-2.55, 86, 36, 0.90, -10, -6],
    [-1.62, 92, 38, 0.95, 2, -10],
    [-0.58, 88, 35, 0.94, 10, -4],
    [0.42, 86, 36, 0.92, 8, 8],
    [1.48, 90, 37, 0.88, -2, 10],
    [2.48, 84, 34, 0.89, -12, 6],
  ];
  for (const [ang, len, wid, shade, ox, oy] of outerLeaves) {
    drawLeaf(ctx, cx + ox, cy + oy, ang, len, wid, shade);
  }

  // 第二层：5 片向阳内层叠叶，填实叶簇中心并形成丰富亮暗叠层
  const innerLeaves: [number, number, number, number, number, number][] = [
    [-2.05, 68, 31, 0.98, -4, -4],
    [-1.08, 72, 32, 1.0, 5, -5],
    [-0.08, 66, 30, 0.99, 6, 2],
    [0.98, 68, 31, 0.96, 1, 6],
    [2.02, 65, 29, 0.97, -6, 4],
  ];
  for (const [ang, len, wid, shade, ox, oy] of innerLeaves) {
    drawLeaf(ctx, cx + ox, cy + oy, ang, len, wid, shade);
  }

  // 中心小芽团封心，避免卡片正中透洞
  const centerGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 28);
  centerGrad.addColorStop(0, 'rgba(235,235,235,1)');
  centerGrad.addColorStop(1, 'rgba(220,220,220,0)');
  ctx.fillStyle = centerGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, 28, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedTex = tex;
  return tex;
}
