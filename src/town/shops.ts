import * as THREE from 'three';
import { cyl, rbox, sphere, stoneBox, taperTube, T, vary, blob } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { Kit } from '../build/kit';
import { awning } from '../build/cafe';
import { flowerFill, pottedPlant } from '../build/parts';
import { bistroTable, bistroChair, cup, vase, parasol, bench, stringLights } from '../build/props';
import { U } from '../render/materials';
import type { BlockColor, TownCtx } from './building';

// ---------------------------------------------------------------------------
// 五种女性向治愈系临街小店（与 5 种房块颜色一一对应）：
//   0 奶油 → 月光烘焙（巨型立体牛角可颂雕塑 + 带木轮复古面包推车 + 双层蛋糕橱窗）
//   1 樱粉 → 月光咖啡（巨型白瓷咖啡杯与发光金弯月 + 法式铁艺花阳台 + 露天咖啡座/花丛阳伞）
//   2 薄荷 → 绿意花房（白木格玻璃温室花棚 + 巨型立体花环 + 爬墙花藤 + 爆棚鲜花梯架）
//   3 杏黄 → 晴空冰屋（巨型双球樱桃冰淇淋雕塑 + 彩色三角旗 + 粉白大阳伞冰屋座）
//   4 雾蓝 → 海风书屋（巨型翻开精装书与发光星 + 复古深蓝篷 + 巴黎风带棚露天旧书箱 + 阅读长椅）
// ---------------------------------------------------------------------------

export type ShopKind = 'bakery' | 'cafe' | 'florist' | 'gelato' | 'bookshop' | 'post';

export interface ShopMeta {
  kind: ShopKind;
  name: string;
  en: string;
  menuTitle: string;
  menuItems: string[];
  accent: string;
  boardBg: string;
}

export const SHOP_BY_COLOR: ShopKind[] = ['bakery', 'cafe', 'florist', 'gelato', 'bookshop', 'post'];

export const SHOP_META: Record<ShopKind, ShopMeta> = {
  bakery: {
    kind: 'bakery',
    name: '月光烘焙',
    en: 'BAKERY',
    menuTitle: '新鲜出炉',
    menuItems: ['黄油可颂', '海盐卷', '草莓奶油塔', '核桃欧包'],
    accent: '#d9825b',
    boardBg: '#3c312b',
  },
  cafe: {
    kind: 'cafe',
    name: '月光咖啡',
    en: 'MOON CAFÉ',
    menuTitle: '今日特调',
    menuItems: ['月光拿铁', '樱花可颂', '海盐奶油', '暖心热可可'],
    accent: '#5f9ea3',
    boardBg: '#2f3b37',
  },
  florist: {
    kind: 'florist',
    name: '绿意花房',
    en: 'FLORIST',
    menuTitle: '今日鲜切',
    menuItems: ['法式粉玫瑰', '晴空绣球', '铃兰花束', '普罗旺斯薰衣草'],
    accent: '#68a47c',
    boardBg: '#2f3e34',
  },
  gelato: {
    kind: 'gelato',
    name: '晴空冰屋',
    en: 'GELATO',
    menuTitle: '今日口味',
    menuItems: ['白桃雪芭', '海盐香草', '宇治抹茶', '草莓酸奶'],
    accent: '#e5929b',
    boardBg: '#383d4a',
  },
  bookshop: {
    kind: 'bookshop',
    name: '海风书屋',
    en: 'BOOKS',
    menuTitle: '店主推荐',
    menuItems: ['海边童话集', '植物手绘本', '星夜诗选', '手账印章'],
    accent: '#4a668a',
    boardBg: '#2d3542',
  },
  post: {
    kind: 'post',
    name: '海风邮局',
    en: 'MOON POST',
    menuTitle: '今日寄件',
    menuItems: ['海岛明信片', '四季纪念戳', '漂流瓶信封', '暖心小邮包'],
    accent: '#4a7d6c',
    boardBg: '#293b34',
  },
};

export function shopKindForColor(colorIndex: number): ShopKind {
  return SHOP_BY_COLOR[((colorIndex % SHOP_BY_COLOR.length) + SHOP_BY_COLOR.length) % SHOP_BY_COLOR.length];
}

// ---------------------------------------------------------------------------
// 共享材质：透亮橱窗玻璃 + 暖光内壁 + 缓存招牌/横匾/黑板贴图
// ---------------------------------------------------------------------------
let showcaseGlassMat: THREE.MeshStandardMaterial | null = null;
function getShowcaseGlassMat(): THREE.MeshStandardMaterial {
  if (!showcaseGlassMat) {
    showcaseGlassMat = new THREE.MeshStandardMaterial({
      color: '#eaf7fe',
      transparent: true,
      opacity: 0.17,
      roughness: 0.08,
      metalness: 0.14,
      depthWrite: false,
    });
  }
  return showcaseGlassMat;
}

let conservatoryGlassMat: THREE.MeshStandardMaterial | null = null;
function getConservatoryGlassMat(): THREE.MeshStandardMaterial {
  if (!conservatoryGlassMat) {
    conservatoryGlassMat = new THREE.MeshStandardMaterial({
      color: '#e6f7f1',
      transparent: true,
      opacity: 0.36,
      roughness: 0.12,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
  }
  return conservatoryGlassMat;
}

let interiorGlowMat: THREE.ShaderMaterial | null = null;
/** 橱窗内壁背景：白天清亮暖奶油、夜里亮起温柔金光，把屋里的微缩陈设衬得通透清晰 */
function getInteriorWallMat(): THREE.ShaderMaterial {
  if (!interiorGlowMat) {
    interiorGlowMat = new THREE.ShaderMaterial({
      uniforms: {
        uNight: U.uNight,
        uDay: { value: new THREE.Color('#f4e7d0') },
        uGlow: { value: new THREE.Color('#ffd48c') },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uNight;
        uniform vec3 uDay;
        uniform vec3 uGlow;
        varying vec2 vUv;
        void main() {
          float d = length((vUv - vec2(0.5, 0.72)) * vec2(1.0, 1.25));
          float lamp = smoothstep(1.0, 0.0, d);
          vec3 dayCol = uDay * (0.82 + 0.25 * lamp);
          vec3 nightCol = uGlow * (0.62 + 1.0 * lamp);
          vec3 col = mix(dayCol, nightCol, smoothstep(0.15, 0.85, uNight));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }
  return interiorGlowMat;
}

const signMatCache = new Map<ShopKind, THREE.MeshStandardMaterial>();
const fasciaMatCache = new Map<ShopKind, THREE.MeshStandardMaterial>();
const menuMatCache = new Map<ShopKind, THREE.MeshStandardMaterial>();

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function drawSignIcon(g: CanvasRenderingContext2D, kind: ShopKind): void {
  const cx = 192;
  const cy = 112;
  if (kind === 'bakery') {
    g.fillStyle = '#e5a454';
    g.beginPath();
    g.ellipse(cx, cy + 8, 56, 28, -0.1, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f2be72';
    g.beginPath();
    g.ellipse(cx, cy, 34, 24, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#b46f34';
    g.lineWidth = 5;
    for (const dx of [-24, 0, 24]) {
      g.beginPath();
      g.arc(cx + dx, cy + 4, 18, -1.1, 1.1);
      g.stroke();
    }
  } else if (kind === 'cafe') {
    g.fillStyle = '#e8b85a';
    g.beginPath();
    g.arc(cx - 8, cy - 8, 42, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f7efe0';
    g.beginPath();
    g.arc(cx + 12, cy - 18, 38, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#7a4a2e';
    roundRect(g, cx - 18, cy + 6, 38, 34, 8);
    g.fill();
    g.strokeStyle = '#7a4a2e';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(cx + 22, cy + 22, 10, -1.2, 1.2);
    g.stroke();
  } else if (kind === 'florist') {
    g.strokeStyle = '#5f9a4c';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(cx, cy + 46);
    g.lineTo(cx, cy - 6);
    g.moveTo(cx, cy + 42);
    g.lineTo(cx - 24, cy + 4);
    g.moveTo(cx, cy + 42);
    g.lineTo(cx + 24, cy + 4);
    g.stroke();
    for (const [dx, dy, col] of [
      [0, -14, '#f492b6'],
      [-26, 2, '#ffd75e'],
      [26, 2, '#a78ad9'],
      [-12, -26, '#fffaf2'],
      [14, -22, '#ff9f7f'],
    ] as [number, number, string][]) {
      g.fillStyle = col;
      g.beginPath();
      g.arc(cx + dx, cy + dy, 15, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#d9826b';
    roundRect(g, cx - 14, cy + 28, 28, 12, 5);
    g.fill();
  } else if (kind === 'gelato') {
    g.fillStyle = '#e5b878';
    g.beginPath();
    g.moveTo(cx - 24, cy + 4);
    g.lineTo(cx + 24, cy + 4);
    g.lineTo(cx, cy + 54);
    g.closePath();
    g.fill();
    g.fillStyle = '#a7e2c8';
    g.beginPath();
    g.arc(cx + 12, cy - 2, 22, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f7b2c8';
    g.beginPath();
    g.arc(cx - 10, cy - 12, 24, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#e8607a';
    g.beginPath();
    g.arc(cx - 12, cy - 36, 7, 0, Math.PI * 2);
    g.fill();
  } else if (kind === 'post') {
    // 奶油信封 + 珊瑚红火漆印
    g.fillStyle = '#fff9ec';
    roundRect(g, cx - 54, cy - 28, 108, 70, 10);
    g.fill();
    g.strokeStyle = '#4a7d6c';
    g.lineWidth = 6;
    g.stroke();
    g.beginPath();
    g.moveTo(cx - 50, cy - 24);
    g.lineTo(cx, cy + 12);
    g.lineTo(cx + 50, cy - 24);
    g.stroke();
    g.fillStyle = '#d96254';
    g.beginPath();
    g.arc(cx, cy + 12, 16, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffe594';
    g.beginPath();
    g.arc(cx, cy + 12, 6, 0, Math.PI * 2);
    g.fill();
  } else {
    g.fillStyle = '#4a668a';
    roundRect(g, cx - 44, cy - 14, 42, 52, 6);
    g.fill();
    roundRect(g, cx + 2, cy - 14, 42, 52, 6);
    g.fill();
    g.fillStyle = '#fffaf0';
    roundRect(g, cx - 38, cy - 8, 34, 42, 4);
    g.fill();
    roundRect(g, cx + 4, cy - 8, 34, 42, 4);
    g.fill();
    g.fillStyle = '#e8c16a';
    g.beginPath();
    g.arc(cx, cy - 34, 8, 0, Math.PI * 2);
    g.fill();
  }
}

function getShopSignMat(kind: ShopKind): THREE.MeshStandardMaterial {
  let mat = signMatCache.get(kind);
  if (mat) return mat;
  const meta = SHOP_META[kind];
  if (typeof document === 'undefined') {
    mat = new THREE.MeshStandardMaterial({ color: '#f7efe0', roughness: 0.85 });
    signMatCache.set(kind, mat);
    return mat;
  }
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 300;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f7efe0';
  roundRect(g, 8, 8, 368, 284, 38);
  g.fill();
  g.lineWidth = 11;
  g.strokeStyle = meta.accent;
  roundRect(g, 20, 20, 344, 260, 28);
  g.stroke();
  drawSignIcon(g, kind);
  g.fillStyle = '#3d3a4a';
  g.textAlign = 'center';
  g.font = '600 58px "Noto Serif SC","Songti SC","STSong","SimSun",serif';
  g.fillText(meta.name, 192, 226);
  g.font = '600 22px Georgia, "Times New Roman", serif';
  g.fillStyle = meta.accent;
  g.fillText(meta.en, 192, 262);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  signMatCache.set(kind, mat);
  return mat;
}

/** 门头正面大横匾贴图：从街对面一眼就能看清店名 */
function getFasciaMat(kind: ShopKind): THREE.MeshStandardMaterial {
  let mat = fasciaMatCache.get(kind);
  if (mat) return mat;
  const meta = SHOP_META[kind];
  if (typeof document === 'undefined') {
    mat = new THREE.MeshStandardMaterial({ color: meta.boardBg, roughness: 0.85 });
    fasciaMatCache.set(kind, mat);
    return mat;
  }
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d')!;
  const dark = kind === 'bookshop' || kind === 'cafe';
  g.fillStyle = dark ? meta.boardBg : '#fff9ee';
  roundRect(g, 4, 4, 504, 120, 24);
  g.fill();
  g.lineWidth = 8;
  g.strokeStyle = meta.accent;
  roundRect(g, 14, 14, 484, 100, 18);
  g.stroke();
  g.fillStyle = dark ? '#fff8ec' : '#3e3640';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 58px "Noto Serif SC","Songti SC","STSong","SimSun",serif';
  g.fillText(meta.name, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82 });
  fasciaMatCache.set(kind, mat);
  return mat;
}

function getShopMenuMat(kind: ShopKind): THREE.MeshStandardMaterial {
  let mat = menuMatCache.get(kind);
  if (mat) return mat;
  const meta = SHOP_META[kind];
  if (typeof document === 'undefined') {
    mat = new THREE.MeshStandardMaterial({ color: meta.boardBg, roughness: 0.9 });
    menuMatCache.set(kind, mat);
    return mat;
  }
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 480;
  const g = c.getContext('2d')!;
  g.fillStyle = meta.boardBg;
  g.fillRect(0, 0, 320, 480);
  g.strokeStyle = 'rgba(255,255,255,0.14)';
  g.lineWidth = 4;
  roundRect(g, 16, 16, 288, 448, 18);
  g.stroke();
  g.fillStyle = '#f6f1e4';
  g.textAlign = 'center';
  g.font = '600 42px "Noto Serif SC","Songti SC","SimSun",serif';
  g.fillText(meta.menuTitle, 160, 82);
  g.strokeStyle = meta.accent;
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(64, 104);
  g.lineTo(256, 104);
  g.stroke();
  g.font = '26px "Noto Serif SC","Songti SC","SimSun",serif';
  meta.menuItems.forEach((l, i) => g.fillText(l, 160, 164 + i * 58));
  g.fillStyle = meta.accent;
  g.font = '34px serif';
  g.fillText('✦', 160, 424);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
  menuMatCache.set(kind, mat);
  return mat;
}

// ---------------------------------------------------------------------------
// 1. 差异化店面雨棚 + 巨型 3D 标志雕塑 + 正面横匾 + 二楼特色装饰
// ---------------------------------------------------------------------------
export function buildShopCanopy(
  local: Kit,
  rng: Rng,
  kind: ShopKind,
  x0: number,
  x1: number,
  yTop: number,
  depth: number,
  drop: number,
  col: BlockColor,
  floors: number,
): void {
  const xm = (x0 + x1) / 2;
  const span = x1 - x0;

  // A. 差异化雨棚：花店是白木格玻璃温室花棚，书店是复古深蓝篷，其余按店色条纹篷
  if (kind === 'florist') {
    buildConservatoryCanopy(local, rng, x0, x1, yTop, depth, drop, floors);
  } else {
    const stripeB = kind === 'bookshop' ? '#3d5575' : kind === 'gelato' ? '#7fb4cf' : kind === 'post' ? '#4b7f6e' : col.awning;
    awning(local, x0, x1, yTop, 0.02, depth, drop, [P.awningA, stripeB]);
  }

  // B. 遮阳篷前缘暖色小灯串 + 店前柔光
  stringLights(local, new THREE.Vector3(x0 + 0.08, yTop - drop - 0.11, depth + 0.02), new THREE.Vector3(x1 - 0.08, yTop - drop - 0.11, depth + 0.02), 0.13, 0.28);
  local.lights.push({ pos: new THREE.Vector3(xm, yTop - drop - 0.3, depth + 0.45), color: P.lampGlow, intensity: 1.35, distance: 7.6 });

  // C. 晴空冰屋专属：篷沿一排彩色马卡龙三角小彩旗（Bunting）
  if (kind === 'gelato') {
    const flagCols = ['#f7aec8', '#a8e3c7', '#ffe88e', '#9dc8f0', '#ffb899'];
    const count = Math.max(5, Math.floor(span / 0.32));
    for (let i = 0; i < count; i++) {
      const fx = x0 + ((i + 0.5) / count) * span;
      const tri = new THREE.Shape();
      tri.moveTo(-0.12, 0);
      tri.lineTo(0.12, 0);
      tri.lineTo(0, -0.22);
      tri.closePath();
      local.canvas.add(new THREE.ShapeGeometry(tri), {
        m: T(fx, yTop - drop - 0.02, depth + 0.035),
        color: flagCols[i % flagCols.length],
      });
    }
  }

  // D. 门头正面横匾（挂在雨棚正前檐口，1 层屋檐不会遮挡，3D 店标立在横匾后上方互不遮挡）
  const fw = Math.min(span * 0.64, 1.42);
  const fh = 0.32;
  const fy = yTop - drop + 0.05;
  const fz = depth + 0.045;
  local.wood.add(rbox(fw + 0.07, fh + 0.07, 0.055, 0.016), { m: T(xm, fy, fz - 0.02), color: kind === 'bookshop' ? P.woodDark : P.wood });
  const fascia = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), getFasciaMat(kind));
  fascia.applyMatrix4(T(xm, fy, fz + 0.015));
  fascia.castShadow = true;
  fascia.name = 'shop-fascia';
  local.extras.push(fascia);

  // E. 巨型 3D 立体店标雕塑（立在雨棚斜面上方，50 米外 0.5 秒一眼识别！）
  buildShopEmblem(local, rng, kind, xm, yTop - drop * 0.28 + 0.08, depth * 0.52);

  // F. 双面铁艺侧挂小招牌
  buildShopSign(local, kind, x1 + 0.02, yTop - 0.1, 0.04);

  // G. 咖啡馆二楼专属：法式铁艺小花阳台（与其它四家拉开建筑层次）
  if (kind === 'cafe' && floors >= 2) {
    buildCafeBalcony(local, rng, xm, 2.72);
  }
}

/** 绿意花房专属：白色木格玻璃温室花棚 + 爬满屋檐与二楼墙面的彩色花藤 */
function buildConservatoryCanopy(local: Kit, rng: Rng, x0: number, x1: number, yTop: number, depth: number, drop: number, floors: number): void {
  const xm = (x0 + x1) / 2;
  const span = x1 - x0;
  const pitch = Math.atan2(drop, depth);
  const len = Math.hypot(depth, drop);
  const yMid = yTop - drop / 2;
  const zMid = depth / 2;

  // 白木横梁与椽条
  local.wood.add(rbox(span + 0.06, 0.08, 0.09, 0.02), { m: T(xm, yTop, 0.05), color: P.trimWhite });
  local.wood.add(rbox(span + 0.1, 0.09, 0.09, 0.02), { m: T(xm, yTop - drop, depth + 0.02), color: P.trimWhite });
  const rafters = Math.max(4, Math.round(span / 0.55) + 1);
  for (let i = 0; i < rafters; i++) {
    const rx = x0 + (i / (rafters - 1)) * span;
    local.wood.add(rbox(0.055, 0.07, len + 0.08, 0.014), { m: T(rx, yMid, zMid, pitch, 0, 0), color: P.trimWhite });
  }
  // 两侧白木三角撑
  for (const sx of [x0 + 0.06, x1 - 0.06]) {
    local.wood.add(
      taperTube([new THREE.Vector3(sx, yTop - drop - 0.45, 0.04), new THREE.Vector3(sx, yTop - drop - 0.15, depth * 0.55), new THREE.Vector3(sx, yTop - drop, depth)], () => 0.032, 6, 6, false),
      { color: P.trimWhite },
    );
  }
  // 透亮玻璃花棚顶板
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(span, len), getConservatoryGlassMat());
  glass.applyMatrix4(T(xm, yMid + 0.035, zMid, -Math.PI / 2 + pitch, 0, 0));
  glass.renderOrder = 4;
  glass.name = 'florist-canopy-glass';
  local.extras.push(glass);

  // 铺满花棚边缘和垂下来的绿藤彩花！
  const bloomCols = [P.flowerPink, P.flowerYellow, P.flowerLavender, P.flowerRose, P.flowerCoral, '#fffaf2'];
  const n = Math.max(10, Math.floor(span * 5));
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const fx = x0 + t * span + rng.jitter(0.08);
    const fz = depth * rng.range(0.55, 1.06);
    const fy = yTop - (fz / depth) * drop + rng.range(0.04, 0.14);
    local.leaves.add(blob(rng.range(0.14, 0.22), { detail: 1, amp: 0.28, freq: 3, seed: rng.range(0, 99) }), {
      m: T(fx, fy, fz),
      color: vary(rng.pick([P.leaf1, P.leaf2, P.leaf3]), rng, 0.04, 0.04, 0),
      attrs: { wind: 0.18 },
    });
    if (rng.chance(0.78)) {
      local.flowers.add(sphere(rng.range(0.07, 0.11), 7, 5), {
        m: T(fx + rng.jitter(0.09), fy + rng.range(0.04, 0.12), fz + rng.range(0.04, 0.12)),
        color: rng.pick(bloomCols),
      });
    }
  }

  // 两道彩色爬藤顺着墙角一直爬上二楼！
  const climbTop = floors >= 2 ? 4.45 : yTop + 0.2;
  for (const sx of [x0 + 0.08, x1 - 0.08]) {
    for (let y = 0.45; y < climbTop; y += 0.34) {
      const lx = sx + rng.jitter(0.14);
      local.leaves.add(blob(rng.range(0.15, 0.23), { detail: 1, amp: 0.3, freq: 3, seed: rng.range(0, 99) }), {
        m: T(lx, y, 0.1),
        color: vary(rng.pick([P.leaf1, P.leaf2, P.leafDark]), rng, 0.04, 0.03, 0),
        attrs: { wind: 0.15 },
      });
      if (rng.chance(0.72)) {
        local.flowers.add(sphere(rng.range(0.065, 0.105), 7, 5), {
          m: T(lx + rng.jitter(0.08), y + rng.jitter(0.08), 0.18),
          color: rng.pick(bloomCols),
        });
      }
    }
  }
}

/** 巨型 3D 立体店标雕塑（立在遮阳篷上，远看 0.5 秒就能认出每家店！） */
function buildShopEmblem(local: Kit, rng: Rng, kind: ShopKind, x: number, y: number, z: number): void {
  const M0 = T(x, y, z);
  const at = (m: THREE.Matrix4) => M0.clone().multiply(m);
  // 精致铁艺小底座托住雕塑
  local.metal.add(rbox(0.54, 0.06, 0.28, 0.015), { m: at(T(0, -0.02, 0)), color: P.iron });

  if (kind === 'bakery') {
    // 巨型金黄立体牛角可颂（弧形五段层叠，烤色诱人！）
    const segs = [
      { a: -0.75, s: 0.14, col: '#c97836' },
      { a: -0.38, s: 0.21, col: '#df9444' },
      { a: 0.0, s: 0.26, col: '#f0b25c' },
      { a: 0.38, s: 0.21, col: '#df9444' },
      { a: 0.75, s: 0.14, col: '#c97836' },
    ];
    for (const sg of segs) {
      const cx = Math.sin(sg.a) * 0.52;
      const cy = Math.cos(sg.a) * 0.26 + 0.18;
      local.wood.add(sphere(sg.s, 10, 8), {
        m: at(T(cx, cy, 0.02, 0, 0, -sg.a * 0.85, 1.05, 0.82, 0.85)),
        color: sg.col,
      });
    }
    // 两条金黄小麦穗斜插在可颂后面
    for (const s of [-1, 1]) {
      local.wood.add(cyl(0.016, 0.016, 0.56, 5), { m: at(T(s * 0.34, 0.38, -0.08, 0, 0, -s * 0.52)), color: '#e8c264' });
      for (let k = 0; k < 3; k++) {
        local.wood.add(sphere(0.042, 6, 5), { m: at(T(s * (0.4 + k * 0.07), 0.44 + k * 0.08, -0.08, 0, 0, 0, 1.3, 0.7, 0.7)), color: '#f3d175' });
      }
    }
  } else if (kind === 'cafe') {
    // 巨型白瓷热咖啡杯 + 发光金色新月雕塑！
    // 小碟
    local.wood.add(cyl(0.36, 0.24, 0.055, 16), { m: at(T(-0.04, 0.04, 0.04)), color: '#fffaf2' });
    // 大白瓷杯身 + 咖啡液面 + 杯把
    local.wood.add(cyl(0.27, 0.2, 0.4, 16), { m: at(T(-0.04, 0.26, 0.04)), color: '#fffaf2' });
    local.wood.add(cyl(0.245, 0.245, 0.025, 14), { m: at(T(-0.04, 0.455, 0.04)), color: '#6b3e24' });
    local.wood.add(new THREE.TorusGeometry(0.13, 0.036, 7, 14, Math.PI * 1.25), {
      m: at(T(0.21, 0.27, 0.04, 0, 0, -Math.PI * 0.62)),
      color: '#fffaf2',
    });
    // 杯口两缕可爱的立体白热气
    for (const [dx, h] of [
      [-0.1, 0.72],
      [0.04, 0.8],
    ] as [number, number][]) {
      local.plaster.add(
        taperTube([new THREE.Vector3(dx, 0.5, 0.04), new THREE.Vector3(dx + 0.05, (0.5 + h) / 2, 0.04), new THREE.Vector3(dx - 0.02, h, 0.04)], (t) => 0.032 * (1 - t * 0.5), 6, 8),
        { m: at(new THREE.Matrix4()), color: '#ffffff' },
      );
    }
    // 后面弯着一轮夜间也会发光的金色弯月！
    const moon = new THREE.Shape();
    moon.absarc(0, 0, 0.38, Math.PI * 0.38, Math.PI * 1.62, false);
    moon.absarc(0.17, 0, 0.354, -1.655, 1.655, true);
    local.bulb.add(new THREE.ExtrudeGeometry(moon, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 }), {
      m: at(T(-0.22, 0.56, -0.1, 0, 0, -0.15)),
      color: '#ffdb78',
    });
  } else if (kind === 'florist') {
    // 超大立体鲜花花环（直径约 0.85 米，粉黄紫彩花围满一圈！）
    local.leaves.add(new THREE.TorusGeometry(0.36, 0.11, 8, 18), {
      m: at(T(0, 0.44, 0.04)),
      color: P.leaf2,
      attrs: { wind: 0.08 },
    });
    const wCols = [P.flowerPink, P.flowerYellow, P.flowerLavender, P.flowerRose, '#fffaf2', P.flowerCoral];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      local.flowers.add(sphere(rng.range(0.085, 0.115), 8, 6), {
        m: at(T(Math.cos(a) * 0.36, 0.44 + Math.sin(a) * 0.36, 0.14)),
        color: wCols[i % wCols.length],
      });
    }
    // 花环下方一只珊瑚粉大蝴蝶结
    for (const s of [-1, 1]) {
      local.canvas.add(sphere(0.11, 8, 6), { m: at(T(s * 0.12, 0.08, 0.16, 0, 0, -s * 0.35, 1.3, 0.72, 0.55)), color: '#e9899e' });
    }
    local.canvas.add(sphere(0.065, 7, 5), { m: at(T(0, 0.08, 0.18)), color: '#d86d85' });
  } else if (kind === 'gelato') {
    // 巨型 3D 双球樱桃冰淇淋甜筒雕塑（斜立，草莓粉 + 薄荷绿 + 红樱桃！）
    const GM = at(T(0, 0.1, 0.06, 0, 0, -0.22));
    const gat = (m: THREE.Matrix4) => GM.clone().multiply(m);
    // 脆皮蛋筒
    local.wood.add(cyl(0.24, 0.02, 0.56, 12), { m: gat(T(0, 0.28, 0)), color: '#e3b06f' });
    local.wood.add(new THREE.TorusGeometry(0.24, 0.03, 6, 14), { m: gat(T(0, 0.54, 0, Math.PI / 2, 0, 0)), color: '#d49b56' });
    // 下层薄荷绿大球 + 上层草莓粉大球
    local.flowers.add(sphere(0.25, 12, 10), { m: gat(T(0.05, 0.64, 0)), color: '#9ee0c4' });
    local.flowers.add(sphere(0.24, 12, 10), { m: gat(T(-0.04, 0.9, 0.02)), color: '#f7a9c6' });
    // 奶油尖与鲜红大樱桃
    local.plaster.add(sphere(0.1, 8, 6), { m: gat(T(-0.05, 1.12, 0.02)), color: '#fffaf2' });
    local.flowers.add(sphere(0.085, 8, 6), { m: gat(T(-0.05, 1.22, 0.03)), color: '#e84863' });
  } else if (kind === 'post') {
    // 月光邮局：巨型立体奶油火漆信封 + 发光金色弯月邮徽！
    const PM = at(T(0, 0.36, 0.06, 0, 0, -0.06));
    const pat = (m: THREE.Matrix4) => PM.clone().multiply(m);
    // 信封主体 + 深绿镶边
    local.wood.add(rbox(0.86, 0.56, 0.1, 0.025), { m: pat(T(0, 0, -0.01)), color: '#4a7d6c' });
    local.plaster.add(rbox(0.78, 0.48, 0.11, 0.02), { m: pat(T(0, 0, 0.01)), color: '#fff8ea' });
    // 信封折痕两道斜边
    for (const s of [-1, 1]) {
      local.wood.add(rbox(0.42, 0.036, 0.03, 0.01), { m: pat(T(s * 0.18, 0.09, 0.068, 0, 0, -s * 0.56)), color: '#d4bfa0' });
    }
    // 珊瑚红立体火漆圆印章 + 金色小星点
    local.flowers.add(cyl(0.125, 0.125, 0.05, 14), { m: pat(T(0, -0.02, 0.08, Math.PI / 2, 0, 0)), color: '#d85c4e' });
    local.bulb.add(sphere(0.052, 8, 6), { m: pat(T(0, -0.02, 0.11)), color: '#ffe388' });
    // 信封右上角一只夜间发光的小弯月邮戳饰件
    local.bulb.add(sphere(0.09, 8, 6), { m: pat(T(0.32, 0.34, 0.05)), color: '#ffe082' });
  } else {
    // 海风书屋：巨型立体翻开精装书 + 夜里发光的金色星星！
    const BM = at(T(0, 0.34, 0.06, 0.25, 0, 0));
    const bat = (m: THREE.Matrix4) => BM.clone().multiply(m);
    // 复古深蓝精装书皮（左右对称张开）
    for (const s of [-1, 1]) {
      local.wood.add(rbox(0.46, 0.56, 0.05, 0.015), { m: bat(T(s * 0.23, 0, -0.02, 0, -s * 0.36, 0)), color: '#3b577c' });
      // 奶油色书页
      local.plaster.add(rbox(0.42, 0.5, 0.06, 0.014), { m: bat(T(s * 0.21, 0.01, 0.03, 0, -s * 0.32, 0)), color: '#fffaf0' });
    }
    // 书脊 + 珊瑚红丝带书签
    local.wood.add(cyl(0.045, 0.045, 0.56, 8), { m: bat(T(0, 0, -0.07)), color: '#d9a452' });
    local.canvas.add(rbox(0.055, 0.36, 0.02, 0.005), { m: bat(T(0.08, -0.26, 0.08, 0, 0, 0.14)), color: '#d8665e' });
    // 书上方漂浮发光的金色星星（夜里闪亮）
    local.bulb.add(sphere(0.11, 8, 6), { m: at(T(0, 0.78, 0.06, 0, 0, Math.PI / 4, 1.2, 1.2, 0.5)), color: '#ffe082' });
    local.bulb.add(sphere(0.07, 6, 5), { m: at(T(-0.26, 0.72, 0.06)), color: '#ffeaa8' });
    local.bulb.add(sphere(0.06, 6, 5), { m: at(T(0.25, 0.68, 0.06)), color: '#ffeaa8' });
  }
}

/** 咖啡馆二楼法式铁艺花阳台 */
function buildCafeBalcony(local: Kit, rng: Rng, x: number, y: number): void {
  const M0 = T(x, y, 0.02);
  const at = (m: THREE.Matrix4) => M0.clone().multiply(m);
  const w = 1.45;
  const d = 0.38;
  const h = 0.58;
  local.stone.add(rbox(w + 0.12, 0.08, d + 0.06, 0.02), { m: at(T(0, 0, d / 2)), color: P.trimWhite });
  local.metal.add(rbox(w, 0.038, 0.038, 0.01), { m: at(T(0, h, d)), color: P.iron });
  local.metal.add(rbox(w, 0.03, 0.03, 0.008), { m: at(T(0, 0.08, d)), color: P.iron });
  for (const s of [-1, 1]) {
    local.metal.add(rbox(0.035, 0.035, d, 0.008), { m: at(T(s * (w / 2), h, d / 2)), color: P.iron });
  }
  const bars = 9;
  for (let i = 0; i < bars; i++) {
    const bx = ((i / (bars - 1)) - 0.5) * w;
    local.metal.add(cyl(0.014, 0.014, h, 5), { m: at(T(bx, h / 2, d)), color: P.iron });
  }
  // 阳台上挂两盒粉红天竺葵
  for (const sx of [-0.36, 0.36]) {
    local.wood.add(rbox(0.42, 0.16, 0.16, 0.02), { m: at(T(sx, h - 0.05, d + 0.08)), color: P.terracottaPot });
    flowerFill(local, rng, (m) => at(T(sx, h + 0.02, d + 0.08).multiply(m)), 0.38, 0.14, 0.14, 0, [P.flowerPink, P.flowerRose, '#fffaf2']);
  }
}

// ---------------------------------------------------------------------------
// 2. 立体陈列橱窗（放大 1.35 倍的童话微缩内景，中近景即可清晰辨认）
// ---------------------------------------------------------------------------
export function buildShopWindow(kit: Kit, rng: Rng, kind: ShopKind, x: number, z: number, base: number, rotY: number, w: number, col: BlockColor): void {
  const M0 = T(x, base + 1.12, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => M0.clone().multiply(m);
  const h = 1.46;
  const d = 0.46;
  const f = 0.07;
  const frameCol = kind === 'bookshop' ? P.woodDark : P.trimWhite;

  kit.wood.add(rbox(w + 0.12, f, d + 0.08, 0.02), { m: at(T(0, h / 2, d / 2)), color: frameCol });
  kit.wood.add(rbox(w + 0.14, 0.09, d + 0.1, 0.022), { m: at(T(0, -h / 2 - 0.02, d / 2 + 0.02)), color: frameCol });
  for (const s of [-1, 1]) {
    kit.wood.add(rbox(f, h, f, 0.016), { m: at(T(s * (w / 2), 0, d)), color: frameCol });
    kit.wood.add(rbox(f, h, f, 0.016), { m: at(T(s * (w / 2), 0, 0.03)), color: frameCol });
    kit.wood.add(rbox(f, f, d, 0.015), { m: at(T(s * (w / 2), h / 2, d / 2)), color: frameCol });
    kit.wood.add(rbox(f, f, d, 0.015), { m: at(T(s * (w / 2), -h / 2, d / 2)), color: frameCol });
  }
  // 细木窗棂
  kit.wood.add(rbox(0.028, h - 0.04, 0.028, 0.008), { m: at(T(0, 0, d)), color: frameCol });
  kit.roof.add(rbox(w + 0.18, 0.055, d + 0.14, 0.014), { m: at(T(0, h / 2 + 0.055, d / 2 + 0.02, 0.18, 0, 0)), color: kind === 'bookshop' ? '#3d5575' : col.awning });

  // 暖光内壁背景
  const back = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.06, h - 0.06), getInteriorWallMat());
  back.applyMatrix4(at(T(0, 0, 0.035)));
  back.name = 'shop-interior-back';
  kit.extras.push(back);

  // 顶部小吊灯
  const lampCount = w >= 1.15 ? 2 : 1;
  for (let i = 0; i < lampCount; i++) {
    const lx = lampCount === 1 ? 0 : i === 0 ? -w * 0.25 : w * 0.25;
    kit.metal.add(cyl(0.008, 0.008, 0.16, 5), { m: at(T(lx, h / 2 - 0.1, d * 0.54)), color: P.iron });
    kit.metal.add(cyl(0.04, 0.105, 0.075, 8), { m: at(T(lx, h / 2 - 0.19, d * 0.54)), color: col.awning });
    kit.bulb.add(sphere(0.048, 8, 6), { m: at(T(lx, h / 2 - 0.24, d * 0.54)), color: P.lampGlow });
  }

  buildWindowInterior(kit, rng, kind, at, w, h, d);

  // 透亮反光玻璃前片 + 两侧片
  const glassMat = getShowcaseGlassMat();
  const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.02, h - 0.04), glassMat);
  frontGlass.applyMatrix4(at(T(0, 0, d + 0.01)));
  frontGlass.renderOrder = 4;
  frontGlass.name = 'shop-glass';
  kit.extras.push(frontGlass);
  for (const s of [-1, 1]) {
    const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(d - 0.02, h - 0.04), glassMat);
    sideGlass.applyMatrix4(at(T(s * (w / 2 + 0.005), 0, d / 2, 0, (s * Math.PI) / 2, 0)));
    sideGlass.renderOrder = 4;
    sideGlass.name = 'shop-glass';
    kit.extras.push(sideGlass);
  }

  // 橱窗下方花槽
  const baseM = T(x, base + 0.2, z, 0, rotY, 0);
  const bat = (m: THREE.Matrix4) => baseM.clone().multiply(m);
  kit.wood.add(stoneBox(1, 0.12), { m: bat(T(0, 0, 0.24, 0, 0, 0, w + 0.14, 0.34, 0.38)), color: kind === 'bookshop' ? P.woodDark : col.awning });
  const boxCols =
    kind === 'florist'
      ? [P.flowerPink, P.flowerYellow, P.flowerLavender, P.flowerRose, '#fffaf2']
      : kind === 'gelato'
        ? ['#ffd1e3', '#bfe8d8', '#fff0b8', '#fffaf2']
        : [P.trimWhite, P.flowerPink, '#ffc4d6', P.flowerLavender];
  flowerFill(kit, rng, (m) => bat(T(0, 0.02, 0.26).multiply(m)), w + 0.04, 0.24, 0.2, 0, boxCols);
}

/** 橱窗内部的放大版童话微缩摆设 */
function buildWindowInterior(kit: Kit, rng: Rng, kind: ShopKind, at: (m: THREE.Matrix4) => THREE.Matrix4, w: number, h: number, d: number): void {
  const innerW = w - 0.14;
  const bot = -h / 2 + 0.04;
  const midZ = d * 0.54;

  if (kind === 'bakery') {
    for (const sy of [bot + 0.06, bot + 0.5]) {
      kit.wood.add(rbox(innerW, 0.045, d * 0.68, 0.01), { m: at(T(0, sy, midZ)), color: P.woodLight });
    }
    // 中央超显眼的双层草莓奶油大蛋糕！
    kit.wood.add(cyl(0.17, 0.17, 0.03, 14), { m: at(T(0, bot + 0.54, midZ + 0.02)), color: '#fffaf2' });
    kit.plaster.add(cyl(0.15, 0.15, 0.16, 14), { m: at(T(0, bot + 0.64, midZ + 0.02)), color: '#fff5e8' });
    kit.plaster.add(cyl(0.105, 0.105, 0.13, 12), { m: at(T(0, bot + 0.78, midZ + 0.02)), color: '#ffeef2' });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      kit.flowers.add(sphere(0.036, 7, 5), { m: at(T(Math.cos(a) * 0.055, bot + 0.87, midZ + 0.02 + Math.sin(a) * 0.055)), color: '#e84c66' });
    }
    // 下层大金黄欧包与牛角包
    const n = Math.max(3, Math.floor(innerW / 0.3));
    for (let i = 0; i < n; i++) {
      const lx = ((i + 0.5) / n - 0.5) * (innerW - 0.12);
      kit.wood.add(sphere(0.12, 9, 7), { m: at(T(lx, bot + 0.17, midZ + 0.03, 0, 0, 0, 1.2, 0.72, 0.95)), color: i % 2 === 0 ? '#e5a454' : '#cf823e' });
    }
  } else if (kind === 'cafe') {
    kit.wood.add(rbox(innerW, 0.3, d * 0.68, 0.018), { m: at(T(0, bot + 0.15, midZ)), color: P.wood });
    kit.wood.add(rbox(innerW + 0.02, 0.045, d * 0.74, 0.012), { m: at(T(0, bot + 0.32, midZ)), color: '#f7efe2' });
    kit.metal.add(rbox(0.36, 0.32, 0.24, 0.028), { m: at(T(-innerW * 0.22, bot + 0.5, midZ)), color: '#dae2e6' });
    kit.metal.add(rbox(0.34, 0.09, 0.22, 0.018), { m: at(T(-innerW * 0.22, bot + 0.68, midZ)), color: P.roofTeal });
    for (let k = 0; k < 2; k++) {
      kit.wood.add(cyl(0.055, 0.046, 0.08, 10), { m: at(T(innerW * 0.12, bot + 0.38 + k * 0.085, midZ + 0.04)), color: '#fffaf2' });
    }
    kit.wood.add(cyl(0.14, 0.14, 0.03, 12), { m: at(T(innerW * 0.3, bot + 0.36, midZ)), color: '#f7efe2' });
    kit.wood.add(sphere(0.11, 8, 6), { m: at(T(innerW * 0.3, bot + 0.43, midZ, 0, 0, 0, 1, 0.68, 1)), color: '#e5a45a' });
  } else if (kind === 'florist') {
    kit.wood.add(rbox(innerW, 0.055, d * 0.66, 0.01), { m: at(T(0, bot + 0.06, midZ)), color: P.woodLight });
    kit.wood.add(rbox(innerW * 0.92, 0.05, d * 0.38, 0.01), { m: at(T(0, bot + 0.44, midZ - 0.06)), color: P.woodLight });
    const cols = [P.flowerPink, P.flowerYellow, P.flowerLavender, P.flowerRose, P.hydrangeaBlue, P.flowerCoral];
    const n = Math.max(3, Math.floor(innerW / 0.28));
    for (let i = 0; i < n; i++) {
      const lx = ((i + 0.5) / n - 0.5) * (innerW - 0.12);
      kit.wood.add(cyl(0.095, 0.07, 0.17, 8), { m: at(T(lx, bot + 0.17, midZ + 0.05)), color: P.terracottaPot });
      kit.leaves.add(blob(0.12, { detail: 1, amp: 0.25, freq: 3, seed: i * 17 + 3 }), { m: at(T(lx, bot + 0.31, midZ + 0.05)), color: P.leaf2, attrs: { wind: 0.02 } });
      kit.flowers.add(sphere(0.085, 8, 6), { m: at(T(lx, bot + 0.4, midZ + 0.06)), color: cols[i % cols.length] });
      kit.wood.add(cyl(0.065, 0.058, 0.18, 8), { m: at(T(lx * 0.85, bot + 0.56, midZ - 0.05)), color: '#d7ebe6' });
      kit.flowers.add(sphere(0.09, 8, 6), { m: at(T(lx * 0.85, bot + 0.71, midZ - 0.05)), color: cols[(i + 2) % cols.length] });
    }
  } else if (kind === 'gelato') {
    kit.wood.add(rbox(innerW, 0.38, d * 0.7, 0.022), { m: at(T(0, bot + 0.19, midZ)), color: '#fff8ee' });
    kit.wood.add(rbox(innerW - 0.06, 0.045, d * 0.58, 0.01), { m: at(T(0, bot + 0.39, midZ)), color: '#dceef2' });
    const flavors = ['#f7a4c6', '#9ce0c2', '#ffe57a', '#c5aaf2', '#ffb08e'];
    const n = Math.min(5, Math.max(3, Math.floor(innerW / 0.23)));
    for (let i = 0; i < n; i++) {
      const lx = ((i + 0.5) / n - 0.5) * (innerW - 0.12);
      kit.flowers.add(sphere(0.105, 9, 7), { m: at(T(lx, bot + 0.47, midZ + 0.02, 0, 0, 0, 1.05, 0.78, 1.05)), color: flavors[i % flavors.length] });
    }
    kit.wood.add(cyl(0.06, 0.02, 0.2, 8), { m: at(T(innerW * 0.36, bot + 0.54, midZ - 0.06)), color: '#e2b274' });
  } else if (kind === 'post') {
    // 邮局橱窗：木质信件分拣格 + 系红丝带的牛皮纸邮包 + 暖黄复古台灯
    kit.wood.add(rbox(innerW, 0.05, d * 0.66, 0.01), { m: at(T(0, bot + 0.06, midZ)), color: P.wood });
    kit.wood.add(rbox(innerW * 0.94, 0.045, d * 0.42, 0.01), { m: at(T(0, bot + 0.48, midZ - 0.04)), color: P.wood });
    // 牛皮纸小邮包 + 珊瑚红丝带
    for (const [px, pw, ph] of [
      [-innerW * 0.28, 0.28, 0.22],
      [0.02, 0.24, 0.18],
    ] as [number, number, number][]) {
      kit.wood.add(rbox(pw, ph, 0.2, 0.018), { m: at(T(px, bot + 0.09 + ph / 2, midZ + 0.03)), color: '#d6a972' });
      kit.canvas.add(rbox(0.035, ph + 0.02, 0.22, 0.006), { m: at(T(px, bot + 0.09 + ph / 2, midZ + 0.03)), color: '#d85c4e' });
    }
    // 上层粉白蓝明信片立架
    const cardCols = ['#fff8ea', '#f9dce4', '#d8edf5', '#f6e8c8'];
    for (let i = 0; i < 4; i++) {
      const lx = ((i + 0.5) / 4 - 0.5) * (innerW - 0.14);
      kit.plaster.add(rbox(0.14, 0.2, 0.035, 0.008), { m: at(T(lx, bot + 0.6, midZ - 0.02, -0.15, 0, (i % 2 ? 0.08 : -0.08))), color: cardCols[i] });
    }
    // 右侧暖黄邮局绿罩复古台灯
    kit.metal.add(cyl(0.055, 0.075, 0.16, 8), { m: at(T(innerW * 0.32, bot + 0.15, midZ + 0.03)), color: P.gold });
    kit.bulb.add(cyl(0.07, 0.13, 0.13, 10), { m: at(T(innerW * 0.32, bot + 0.3, midZ + 0.03)), color: '#ffe29c' });
  } else {
    const shelfYs = [bot + 0.05, bot + 0.4, bot + 0.76];
    const bookCols = ['#4d828c', '#cf6464', '#dfa350', '#5a72a0', '#70a376', '#e6c58e', '#9c6fa0', '#d98260'];
    for (const sy of shelfYs) {
      kit.wood.add(rbox(innerW, 0.04, d * 0.62, 0.008), { m: at(T(0, sy, midZ - 0.02)), color: P.woodDark });
    }
    for (let row = 0; row < 3; row++) {
      const sy = shelfYs[row] + 0.02;
      let bx = -innerW / 2 + 0.06;
      let bi = row * 7;
      while (bx < innerW / 2 - 0.08) {
        if (row === 0 && bx > innerW * 0.14) break;
        const bw = rng.range(0.056, 0.085);
        const bh = rng.range(0.24, 0.31);
        kit.wood.add(rbox(bw, bh, 0.2, 0.008), {
          m: at(T(bx + bw / 2, sy + bh / 2, midZ - 0.01, 0, 0, rng.chance(0.14) ? 0.14 : 0)),
          color: bookCols[bi++ % bookCols.length],
        });
        bx += bw + 0.01;
      }
    }
    kit.metal.add(cyl(0.055, 0.072, 0.16, 8), { m: at(T(innerW * 0.32, bot + 0.15, midZ + 0.03)), color: P.gold });
    kit.bulb.add(cyl(0.07, 0.125, 0.13, 10), { m: at(T(innerW * 0.32, bot + 0.3, midZ + 0.03)), color: '#ffdf9a' });
  }
}

// ---------------------------------------------------------------------------
// 3. 铁艺双面悬挂招牌
// ---------------------------------------------------------------------------
export function buildShopSign(local: Kit, kind: ShopKind, x: number, y: number, z: number): void {
  const M0 = T(x, y, z);
  const at = (m: THREE.Matrix4) => M0.clone().multiply(m);
  local.metal.add(cyl(0.016, 0.016, 0.85, 6), { m: at(T(0, 0, 0.42, Math.PI / 2, 0, 0)), color: P.iron });
  local.metal.add(
    taperTube([new THREE.Vector3(0, -0.34, 0.02), new THREE.Vector3(0, -0.14, 0.18), new THREE.Vector3(0, 0, 0.48)], () => 0.014, 5, 8, false),
    { m: at(new THREE.Matrix4()), color: P.iron },
  );
  for (const dz of [0.26, 0.68]) {
    local.metal.add(cyl(0.01, 0.01, 0.12, 5), { m: at(T(0, -0.06, dz)), color: P.iron });
  }
  local.wood.add(rbox(0.045, 0.46, 0.58, 0.014), { m: at(T(0, -0.33, 0.47)), color: P.woodDark });
  const mat = getShopSignMat(kind);
  for (const s of [-1, 1]) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.42), mat);
    face.applyMatrix4(at(T(s * 0.025, -0.33, 0.47, 0, (s * Math.PI) / 2, 0)));
    face.castShadow = true;
    face.name = 'shop-sign';
    local.extras.push(face);
  }
}

// ---------------------------------------------------------------------------
// 4. 门前超大号英雄道具（复古面包推车 / 鲜花瀑布花架 / 巴黎带棚书摊 / 冰屋阳伞桌 / 咖啡座）
// ---------------------------------------------------------------------------
function menuBoard(kit: Kit, kind: ShopKind, x: number, y: number, z: number, rotY: number): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  for (const s of [-1, 1]) kit.wood.add(stoneBox(1, 0.06), { m: M0.clone().multiply(T(0, 0.46, s * 0.1, s * 0.2, 0, 0, 0.62, 0.95, 0.04)), color: P.woodLight });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.8), getShopMenuMat(kind));
  board.applyMatrix4(M0.clone().multiply(T(0, 0.47, 0.125, 0.2, 0, 0)));
  board.castShadow = true;
  board.receiveShadow = true;
  board.name = 'menu-board';
  kit.extras.push(board);
}

/** 月光烘焙门口：带木轮与小布篷的复古木制面包手推车（车上堆满金黄法棍与欧包！） */
function bakeryCart(kit: Kit, rng: Rng, x: number, y: number, z: number, rotY: number): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => M0.clone().multiply(m);
  // 车厢与推把
  kit.wood.add(rbox(1.12, 0.44, 0.56, 0.025), { m: at(T(0, 0.56, 0)), color: vary(P.woodLight, rng, 0.04, 0.03, 0) });
  kit.wood.add(rbox(1.18, 0.06, 0.62, 0.015), { m: at(T(0, 0.78, 0)), color: P.wood });
  // 两个带辐条的大木轮
  for (const sx of [-0.36, 0.36]) {
    kit.wood.add(new THREE.TorusGeometry(0.26, 0.036, 7, 14), { m: at(T(sx, 0.28, 0.28)), color: P.woodDark });
    kit.wood.add(new THREE.TorusGeometry(0.26, 0.036, 7, 14), { m: at(T(sx, 0.28, -0.28)), color: P.woodDark });
    for (let k = 0; k < 4; k++) {
      kit.wood.add(cyl(0.015, 0.015, 0.5, 5), { m: at(T(sx, 0.28, 0.28, 0, 0, (k * Math.PI) / 4)), color: P.wood });
    }
  }
  // 小篷立柱 + 红白条纹小车顶篷
  for (const sx of [-0.52, 0.52]) {
    for (const sz of [-0.24, 0.24]) {
      kit.wood.add(cyl(0.022, 0.022, 0.85, 6), { m: at(T(sx, 1.2, sz)), color: P.wood });
    }
  }
  for (let i = 0; i < 6; i++) {
    const px = -0.6 + (i + 0.5) * (1.2 / 6);
    kit.canvas.add(rbox(0.2, 0.05, 0.76, 0.012), { m: at(T(px, 1.62, 0, 0.14, 0, 0)), color: i % 2 === 0 ? P.awningA : '#d9826b' });
  }
  // 满满一车金黄大欧包与高高探出的法棍！
  for (let i = 0; i < 4; i++) {
    kit.wood.add(sphere(0.13, 9, 7), {
      m: at(T(-0.34 + i * 0.16, 0.87 + (i % 2) * 0.05, rng.jitter(0.1), 0, 0, 0, 1.15, 0.72, 0.95)),
      color: vary(i % 2 === 0 ? '#e6a452' : '#d2843e', rng, 0.04, 0.03, 0),
    });
  }
  // 右侧大面包篮插满法棍
  kit.wood.add(cyl(0.21, 0.17, 0.24, 10), { m: at(T(0.32, 0.88, 0)), color: '#b98852' });
  for (let i = 0; i < 5; i++) {
    kit.wood.add(cyl(0.042, 0.048, 0.58, 7), {
      m: at(T(0.32 + rng.jitter(0.07), 1.08, rng.jitter(0.07), rng.jitter(0.24), 0, rng.jitter(0.24))),
      color: vary('#de984c', rng, 0.04, 0.03, 0),
    });
  }
}

/** 绿意花房门口：饱满三层阶梯鲜花木架 */
function flowerStand(kit: Kit, rng: Rng, x: number, y: number, z: number, rotY: number): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => M0.clone().multiply(m);
  const tiers = [
    { y: 0.26, z: 0.26 },
    { y: 0.6, z: 0.0 },
    { y: 0.94, z: -0.26 },
  ];
  const palettes = [
    [P.flowerPink, '#ffd1e3', P.flowerRose],
    [P.flowerYellow, '#ffe570', P.flowerCoral],
    [P.flowerLavender, P.hydrangeaBlue, '#fffaf2'],
  ];
  for (const sx of [-0.62, 0.62]) {
    kit.wood.add(rbox(0.065, 1.02, 0.065, 0.015), { m: at(T(sx, 0.51, -0.26)), color: P.wood });
    kit.wood.add(rbox(0.065, 0.68, 0.065, 0.015), { m: at(T(sx, 0.34, 0.0)), color: P.wood });
    kit.wood.add(rbox(0.065, 0.32, 0.065, 0.015), { m: at(T(sx, 0.16, 0.26)), color: P.wood });
  }
  tiers.forEach((t, ti) => {
    kit.wood.add(rbox(1.32, 0.05, 0.26, 0.012), { m: at(T(0, t.y, t.z)), color: P.woodLight });
    for (let k = -1; k <= 1; k++) {
      const bx = k * 0.42;
      const bucketCol = (ti + k + 2) % 2 === 0 ? '#b7c7cc' : P.terracottaPot;
      kit.metal.add(cyl(0.13, 0.1, 0.25, 10), { m: at(T(bx, t.y + 0.14, t.z)), color: bucketCol });
      kit.leaves.add(blob(0.16, { detail: 1, amp: 0.26, freq: 3, seed: rng.range(0, 99) }), {
        m: at(T(bx, t.y + 0.3, t.z)),
        color: vary(P.leaf2, rng, 0.04, 0.04, 0),
        attrs: { wind: 0.12 },
      });
      const cols = palettes[(ti + k + 3) % palettes.length];
      for (let f = 0; f < 6; f++) {
        kit.flowers.add(sphere(0.075, 7, 5), {
          m: at(T(bx + rng.jitter(0.12), t.y + 0.38 + rng.range(0, 0.1), t.z + rng.jitter(0.12))),
          color: rng.pick(cols),
        });
      }
    }
  });
}

/** 海风书屋门口：巴黎塞纳河风带斜顶小木棚的复古露天旧书箱 */
function bookStall(kit: Kit, rng: Rng, x: number, y: number, z: number, rotY: number): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => M0.clone().multiply(m);
  // 深胡桃木柜体 + 四柱 + 复古深蓝小斜顶棚
  kit.wood.add(rbox(1.24, 0.62, 0.52, 0.02), { m: at(T(0, 0.31, 0)), color: P.woodDark });
  kit.wood.add(rbox(1.3, 0.06, 0.58, 0.015), { m: at(T(0, 0.64, 0)), color: P.wood });
  kit.wood.add(rbox(1.22, 0.045, 0.32, 0.01), { m: at(T(0, 1.04, -0.08)), color: P.wood });
  // 侧板与顶棚
  for (const sx of [-0.6, 0.6]) {
    kit.wood.add(rbox(0.055, 0.88, 0.44, 0.014), { m: at(T(sx, 1.08, -0.02)), color: P.woodDark });
  }
  kit.wood.add(rbox(1.22, 0.84, 0.04, 0.01), { m: at(T(0, 1.06, -0.24)), color: P.woodDark });
  kit.roof.add(rbox(1.38, 0.075, 0.72, 0.018), { m: at(T(0, 1.54, 0.04, 0.22, 0, 0)), color: '#3b577c' });
  // 两整排高饱和度彩色精装书脊！
  const cols = ['#4d828c', '#d16262', '#e2a34b', '#526fa3', '#6ca474', '#ead095', '#a06fa6', '#de7f5c'];
  for (const [sy, sz] of [
    [0.67, 0.04],
    [1.06, -0.06],
  ] as [number, number][]) {
    let bx = -0.54;
    let bi = Math.round(sy * 10);
    while (bx < 0.5) {
      const bw = rng.range(0.065, 0.095);
      const bh = rng.range(0.26, 0.34);
      kit.wood.add(rbox(bw, bh, 0.22, 0.009), {
        m: at(T(bx + bw / 2, sy + bh / 2, sz, 0, 0, rng.chance(0.16) ? 0.14 : 0)),
        color: cols[bi++ % cols.length],
      });
      bx += bw + 0.012;
    }
  }
}

function gelatoCup(kit: Kit, x: number, y: number, z: number, scoopA: string, scoopB: string): void {
  kit.wood.add(cyl(0.065, 0.042, 0.1, 10), { m: T(x, y + 0.05, z), color: '#fffaf2' });
  kit.flowers.add(sphere(0.055, 8, 6), { m: T(x - 0.018, y + 0.12, z), color: scoopA });
  kit.flowers.add(sphere(0.05, 8, 6), { m: T(x + 0.022, y + 0.14, z + 0.01), color: scoopB });
}

export interface ShopDoorCtx {
  v: number;
  t: number;
  L: number;
  x: number;
  z: number;
  nx: number;
  nz: number;
}

export function buildShopExterior(
  kit: Kit,
  ctx: TownCtx,
  rng: Rng,
  kind: ShopKind,
  d: ShopDoorCtx,
  rotY: number,
  col: BlockColor,
  wx: (lx: number, lz: number) => [number, number],
  stones: [number, number][],
  props: [number, number, number][],
  spotFree: (ctx: TownCtx, x: number, z: number, r: number, stones: [number, number][], verge?: boolean) => boolean,
  shopWinT: number,
): void {
  // 1. 黑板菜单架
  for (const [mlx, mlz] of [
    [0.88, 0.68],
    [-0.88, 0.72],
    [0.95, 0.95],
  ] as [number, number][]) {
    const [mx, mz] = wx(mlx, mlz);
    if (!spotFree(ctx, mx, mz, 0.32, stones, true)) continue;
    menuBoard(kit, kind, mx, ctx.ground(mx, mz) - 0.02, mz, rotY + (mlx > 0 ? 0.32 : -0.32));
    props.push([mx, mz, 0.38]);
    break;
  }

  const wlx = -(shopWinT - d.t) * d.L;
  const along = Math.atan2(d.nz, -d.nx);

  if (kind === 'florist') {
    for (const [lx, lz] of [
      [wlx, 0.85],
      [wlx, 1.2],
      [d.t * d.L - 0.55, 0.95],
    ] as [number, number][]) {
      const [fx, fz] = wx(lx, lz);
      if (!spotFree(ctx, fx, fz, 0.52, stones, true)) continue;
      flowerStand(kit, rng, fx, ctx.ground(fx, fz) - 0.02, fz, rotY);
      props.push([fx, fz, 0.8]);
      break;
    }
    // 两只超大花桶左右守着店门
    for (const [plx, plz, cols] of [
      [wlx - 0.88, 0.78, [P.flowerYellow, '#ffe570', P.flowerCoral]],
      [d.t * d.L - 0.35, 0.82, [P.hydrangeaBlue, P.flowerLavender, P.flowerPink]],
    ] as [number, number, string[]][]) {
      const [px, pz] = wx(plx, plz);
      if (spotFree(ctx, px, pz, 0.3, stones, true)) {
        pottedPlant(kit, rng, px, ctx.ground(px, pz) - 0.02, pz, 1.12, cols);
        props.push([px, pz, 0.42]);
      }
    }
    return;
  }

  if (kind === 'bookshop') {
    let placedStall = false;
    for (const [lx, lz] of [
      [wlx, 0.82],
      [wlx, 1.18],
      [d.t * d.L - 0.55, 0.92],
    ] as [number, number][]) {
      const [bx, bz] = wx(lx, lz);
      if (!spotFree(ctx, bx, bz, 0.5, stones, true)) continue;
      bookStall(kit, rng, bx, ctx.ground(bx, bz) - 0.02, bz, rotY);
      props.push([bx, bz, 0.74]);
      placedStall = true;
      break;
    }
    for (const [lx, lz] of [
      [placedStall ? wlx : d.t * d.L - 0.55, placedStall ? 1.72 : 1.15],
      [d.t * d.L - 0.55, 1.5],
    ] as [number, number][]) {
      const [sx, sz] = wx(lx, lz);
      if (!spotFree(ctx, sx, sz, 0.55, stones, false)) continue;
      bench(kit, rng, sx, ctx.ground(sx, sz) - 0.02, sz, rotY);
      props.push([sx, sz, 0.8]);
      break;
    }
    return;
  }

  if (kind === 'post') {
    // 门前标志性的复古圆柱大邮筒（经典邮局珊瑚红/墨绿圆顶邮筒 + 金色投信口 + 暖木长椅）
    for (const [lx, lz] of [
      [wlx, 0.78],
      [d.t * d.L - 0.42, 0.82],
      [wlx, 1.12],
    ] as [number, number][]) {
      const [px, pz] = wx(lx, lz);
      if (!spotFree(ctx, px, pz, 0.36, stones, true)) continue;
      const py = ctx.ground(px, pz) - 0.02;
      const PM = T(px, py, pz, 0, rotY, 0);
      const pat = (m: THREE.Matrix4) => PM.clone().multiply(m);
      // 底座石墩 + 珊瑚红圆柱筒身 + 圆顶帽 + 金色投信口铭牌
      kit.stone.add(cyl(0.24, 0.27, 0.14, 12), { m: pat(T(0, 0.07, 0)), color: '#c8bfb0' });
      kit.metal.add(cyl(0.19, 0.2, 0.82, 14), { m: pat(T(0, 0.54, 0)), color: '#d45a4c' });
      kit.metal.add(cyl(0.23, 0.22, 0.07, 14), { m: pat(T(0, 0.96, 0)), color: '#b54539' });
      kit.metal.add(sphere(0.2, 12, 8), { m: pat(T(0, 0.98, 0, 0, 0, 0, 1, 0.62, 1)), color: '#d45a4c' });
      kit.metal.add(rbox(0.22, 0.09, 0.06, 0.015), { m: pat(T(0, 0.76, 0.18)), color: P.gold });
      kit.plaster.add(rbox(0.16, 0.16, 0.03, 0.01), { m: pat(T(0, 0.56, 0.19)), color: '#fff8ea' });
      props.push([px, pz, 0.48]);
      break;
    }
    for (const [lx, lz] of [
      [d.t * d.L - 0.55, 1.18],
      [wlx, 1.48],
    ] as [number, number][]) {
      const [sx, sz] = wx(lx, lz);
      if (!spotFree(ctx, sx, sz, 0.55, stones, false)) continue;
      bench(kit, rng, sx, ctx.ground(sx, sz) - 0.02, sz, rotY);
      props.push([sx, sz, 0.78]);
      break;
    }
    return;
  }

  if (kind === 'bakery') {
    for (const [lx, lz] of [
      [wlx, 0.86],
      [wlx, 1.25],
      [d.t * d.L - 0.55, 0.95],
    ] as [number, number][]) {
      const [bx, bz] = wx(lx, lz);
      if (!spotFree(ctx, bx, bz, 0.52, stones, true)) continue;
      bakeryCart(kit, rng, bx, ctx.ground(bx, bz) - 0.02, bz, rotY);
      props.push([bx, bz, 0.78]);
      break;
    }
    return;
  }

  // 咖啡馆 & 晴空冰屋
  const nearFlowers = kind === 'cafe' && (ctx.nearFlowers?.(d.x, d.z, 6.0) ?? false);
  const withParasol = kind === 'gelato' || nearFlowers;
  const spots: [number, number][] = [
    [wlx, 1.15],
    [wlx, 1.55],
    [d.t * d.L - 0.55, 1.35],
    [wlx, 0.92],
    [-1.08, 1.2],
    [1.08, 1.2],
  ];
  for (const [lx, lz] of spots) {
    const [tx, tz] = wx(lx, lz);
    const ca: [number, number] = [tx + d.nz * 0.58, tz - d.nx * 0.58];
    const cb: [number, number] = [tx - d.nz * 0.58, tz + d.nx * 0.58];
    if (!spotFree(ctx, tx, tz, 0.45, stones, true)) continue;
    const g = ctx.ground(tx, tz);
    const hasA = spotFree(ctx, ...ca, 0.22, stones, true) && Math.abs(ctx.ground(...ca) - g) <= 0.25;
    const hasB = spotFree(ctx, ...cb, 0.22, stones, true) && Math.abs(ctx.ground(...cb) - g) <= 0.25;
    if (!hasA && !hasB) continue;
    bistroTable(kit, rng, tx, g - 0.02, tz, kind === 'gelato' ? '#fff7f0' : '#f6f1e7');
    if (hasA) bistroChair(kit, rng, ca[0], ctx.ground(...ca) - 0.02, ca[1], along + Math.PI + rng.jitter(0.22), kind === 'gelato' ? '#f4b6c8' : '#c99b62');
    if (hasB) bistroChair(kit, rng, cb[0], ctx.ground(...cb) - 0.02, cb[1], along + rng.jitter(0.22), kind === 'gelato' ? '#f4b6c8' : '#c99b62');
    if (withParasol) {
      const pCols: [string, string] = kind === 'gelato' ? ['#fff8f2', '#f398b6'] : [P.awningA, col.awning];
      parasol(kit, rng, tx, g - 0.02, tz, pCols, 1.1);
    }
    if (kind === 'gelato') {
      gelatoCup(kit, tx + 0.13, g + 0.73, tz + 0.05, '#f7a4c6', '#9ee0c4');
      gelatoCup(kit, tx - 0.14, g + 0.73, tz - 0.06, '#ffe57a', '#c5aaf2');
    } else {
      cup(kit, tx + 0.12, g + 0.73, tz + 0.05, rng.range(0, 6));
      if (rng.chance(0.6)) cup(kit, tx - 0.14, g + 0.73, tz - 0.08, rng.range(0, 6));
      vase(kit, rng, tx, g + 0.73, tz - 0.02, rng.pick([P.flowerPink, P.flowerYellow, '#fff4f4']));
    }
    props.push([tx, tz, 0.88]);
    break;
  }
}
