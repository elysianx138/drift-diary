import * as THREE from 'three';
import { GeoBuilder, blob, taperTube, sphericalNormals, T, sphere } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { noise, smoothstep, clamp } from '../core/noise';

// ---------------------------------------------------------------------------
// 程序化植物（真实分叉枝干 + 枝梢分层叶片卡片喷簇）：
//   每棵树由「抓地树根 → 弯曲渐细主干 → 错落高度一级主枝 → 二级分叉侧枝」构成真实木质骨架，
//   仅在各枝梢末端生长扁平/层叠的 alpha-cutout 叶片卡片簇，枝间保留透气采光缝隙，
//   彻底告别「一片叶子包裹一个大球」的棒棒糖造型。
// ---------------------------------------------------------------------------

export interface PlantGeo {
  wood?: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
  /** 风格化叶片卡片外冠（Alpha-cutout 叶簇 + 分层球面法线 + 逆光透绿） */
  cards?: THREE.BufferGeometry;
  /** 占地半径（用于避让） */
  radius: number;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function canopyColor(center: THREE.Vector3, halfH: number, cols: string[], hueNoise = 0.08) {
  const dark = new THREE.Color(cols[0]);
  const mid = new THREE.Color(cols[1]);
  const light = new THREE.Color(cols[2]);
  const out = new THREE.Color();
  return (p: THREE.Vector3) => {
    const t = clamp((p.y - (center.y - halfH)) / (2 * Math.max(0.25, halfH)), 0, 1);
    out.copy(dark).lerp(mid, smoothstep(0.0, 0.48, t)).lerp(light, smoothstep(0.42, 1.0, t) * 0.92);
    const n = noise.noise3(p.x * 0.95 + 11, p.y * 0.95, p.z * 0.95 - 7);
    out.multiplyScalar(1 + n * hueNoise);
    return out;
  };
}

function barkColor(base = P.trunk, light = P.trunkLight) {
  const a = new THREE.Color(base);
  const b = new THREE.Color(light);
  const moss = new THREE.Color(P.moss);
  const out = new THREE.Color();
  return (p: THREE.Vector3) => {
    const n = noise.noise3(p.x * 3.1, p.y * 1.2, p.z * 3.1);
    out.copy(a).lerp(b, 0.5 + n * 0.5);
    out.lerp(moss, smoothstep(0.35, 0.0, p.y) * 0.35);
    return out;
  };
}

export interface CanopyOpts {
  R: number;
  squash?: number;
  lobes?: number;
  colors: string[];
  normalBlend?: number;
  lowest?: number;
}

let _cuppedCardGeo: THREE.BufferGeometry | null = null;
/** 微拱形单叶簇卡片（4 个三角面，UV 0..1，中心略微朝 +Z 拱起以消除侧视纸片感） */
function getCuppedLeafCardGeo(): THREE.BufferGeometry {
  if (_cuppedCardGeo) return _cuppedCardGeo;
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array([
    0, 0, 0.09,
    -0.5, -0.5, -0.04,
    0.5, -0.5, -0.04,
    0.5, 0.5, -0.04,
    -0.5, 0.5, -0.04,
  ]);
  const uv = new Float32Array([
    0.5, 0.5,
    0, 0,
    1, 0,
    1, 1,
    0, 1,
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]);
  g.computeVertexNormals();
  _cuppedCardGeo = g;
  return g;
}

const _cardUp = new THREE.Vector3(0, 1, 0);
const _cardAltUp = new THREE.Vector3(1, 0, 0);
const _cardX = new THREE.Vector3();
const _cardY = new THREE.Vector3();
const _cardZ = new THREE.Vector3();
const _cardRot = new THREE.Matrix4();

/** 在单个枝梢或灌木簇上按黄金角分布扁平层叠的叶片卡片簇，保留局部云团明暗层次 */
export function buildLeafCardShell(
  rng: Rng,
  center: THREE.Vector3,
  o: CanopyOpts & { cardCount?: number; cardScale?: [number, number]; windBase?: number },
): THREE.BufferGeometry {
  const b = new GeoBuilder(['wind'], true);
  const squash = o.squash ?? 0.62;
  const colorFn = canopyColor(center, o.R * squash, o.colors, 0.1);
  const wBase = o.windBase ?? 0.45;
  const windFn = (p: THREE.Vector3) => wBase + (1 - wBase) * clamp((p.y - center.y + o.R * squash) / (2 * Math.max(0.2, o.R * squash)), 0, 1);
  const attrs = { wind: windFn };
  const cardGeo = getCuppedLeafCardGeo();
  const count = o.cardCount ?? Math.max(16, Math.round(o.R * 22));
  const [s0, s1] = o.cardScale ?? [0.58, 0.88];
  const lowest = o.lowest ?? -0.45;
  const golden = 2.399963229728653;

  for (let i = 0; i < count; i++) {
    const frac = (i + 0.5) / count;
    const sinEl = lowest + frac * (1.0 - lowest);
    const cosEl = Math.sqrt(Math.max(0.001, 1.0 - sinEl * sinEl));
    const az = i * golden + rng.jitter(0.42);
    const dirX = Math.cos(az) * cosEl;
    const dirY = sinEl;
    const dirZ = Math.sin(az) * cosEl;

    // 刻意拉大内外径落差（0.38..1.18R），形成凹凸错落的自然枝叶边缘而非平滑圆球壳
    const shellK = i % 3 === 0 ? rng.range(0.38, 0.68) : rng.range(0.76, 1.16);
    const px = center.x + dirX * o.R * shellK;
    const py = center.y + dirY * o.R * squash * shellK;
    const pz = center.z + dirZ * o.R * shellK;

    _cardZ.set(dirX + rng.jitter(0.36), dirY + 0.18 + rng.jitter(0.28), dirZ + rng.jitter(0.36)).normalize();
    const refUp = Math.abs(_cardZ.y) > 0.92 ? _cardAltUp : _cardUp;
    _cardX.crossVectors(refUp, _cardZ).normalize();
    _cardY.crossVectors(_cardZ, _cardX).normalize();
    const roll = rng.range(0, Math.PI * 2);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const rxX = _cardX.x * cr + _cardY.x * sr;
    const rxY = _cardX.y * cr + _cardY.y * sr;
    const rxZ = _cardX.z * cr + _cardY.z * sr;
    const ryX = -_cardX.x * sr + _cardY.x * cr;
    const ryY = -_cardX.y * sr + _cardY.y * cr;
    const ryZ = -_cardX.z * sr + _cardY.z * cr;

    const sc = o.R * rng.range(s0, s1);
    _cardRot.set(
      rxX * sc, ryX * sc, _cardZ.x * sc, px,
      rxY * sc, ryY * sc, _cardZ.y * sc, py,
      rxZ * sc, ryZ * sc, _cardZ.z * sc, pz,
      0, 0, 0, 1,
    );
    b.add(cardGeo, { m: _cardRot, colorFn, attrs });
  }
  const g = b.build(false);
  sphericalNormals(g, center, o.normalBlend ?? 0.86);
  return g;
}

/** 枝梢内部极紧凑的深色阴影小核（仅 0.34R，绝对不会从叶缝露成圆球，但能赋予枝簇内部厚重阴影体积） */
export function buildCanopy(rng: Rng, center: THREE.Vector3, o: CanopyOpts): THREE.BufferGeometry {
  const b = new GeoBuilder(['wind']);
  const squash = o.squash ?? 0.62;
  const baseColorFn = canopyColor(center, o.R * squash, o.colors);
  const coreTmp = new THREE.Color();
  const colorFn = (p: THREE.Vector3) => coreTmp.copy(baseColorFn(p)).multiplyScalar(0.8);
  const windFn = (p: THREE.Vector3) => 0.45 + 0.55 * clamp((p.y - center.y + o.R * squash) / (2 * Math.max(0.2, o.R * squash)), 0, 1);
  const attrs = { wind: windFn };

  b.add(blob(o.R * 0.36, { detail: 1, amp: 0.24, freq: 1.9, seed: rng.range(0, 60) }), {
    m: T(center.x, center.y, center.z, 0, rng.range(0, 6.3), 0, 1.05, squash * 0.9, 1.05),
    colorFn,
    attrs,
  });
  const g = b.build();
  sphericalNormals(g, center, o.normalBlend ?? 0.8);
  return g;
}

/** 在指定枝梢点集上组装多层错落叶簇（每枝各自成团，枝间透出真实木质枝干与天光空隙） */
export interface BranchTip {
  pos: THREE.Vector3;
  r: number;
  squash: number;
  cards?: number;
}

export function buildBranchFoliage(
  rng: Rng,
  tips: BranchTip[],
  colors: string[],
  lb: GeoBuilder,
  cb: GeoBuilder,
  cardScale: [number, number] = [0.62, 0.94],
): void {
  const darkCol = new THREE.Color(colors[0]);
  const midCol = new THREE.Color(colors[1]);
  const lightCol = new THREE.Color(colors[2]);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const t of tips) {
    minY = Math.min(minY, t.pos.y - t.r * t.squash);
    maxY = Math.max(maxY, t.pos.y + t.r * t.squash);
  }
  const spanY = Math.max(0.5, maxY - minY);

  for (const tip of tips) {
    // 每枝团按其在整棵树中的高低微调明暗（低枝偏深郁阴凉，高枝偏明快向阳）
    const hFrac = clamp((tip.pos.y - minY) / spanY, 0, 1);
    const c0 = darkCol.clone().lerp(midCol, hFrac * 0.28).getStyle();
    const c1 = midCol.clone().lerp(lightCol, hFrac * 0.32).getStyle();
    const c2 = lightCol.clone().offsetHSL(0, 0, (hFrac - 0.35) * 0.05).getStyle();
    const tipCols = [c0, c1, c2];
    lb.add(buildCanopy(rng, tip.pos, { R: tip.r, squash: tip.squash, colors: tipCols }), { keep: true });
    cb.add(
      buildLeafCardShell(rng, tip.pos, {
        R: tip.r,
        squash: tip.squash,
        colors: tipCols,
        cardCount: tip.cards ?? Math.max(18, Math.round(tip.r * 21)),
        cardScale,
        lowest: -0.38,
      }),
      { keep: true },
    );
  }
}

function trunkTube(rng: Rng, pts: THREE.Vector3[], r0: number, r1: number, flare = 0.65, colorFn = barkColor()): THREE.BufferGeometry {
  const g = taperTube(pts, (t) => r0 + (r1 - r0) * t + r0 * flare * Math.pow(1 - t, 6), 10, 14);
  const b = new GeoBuilder(['wind']);
  b.add(g, { colorFn, attrs: { wind: 0 } });
  return b.build();
}

function limbTube(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, rng: Rng, arch = 0.16): THREE.BufferGeometry {
  const mid = from.clone().lerp(to, 0.5).add(V(rng.jitter(0.14), arch + rng.range(-0.04, 0.12), rng.jitter(0.14)));
  return taperTube([from, mid, to], (t) => r0 + (r1 - r0) * t, 7, 7);
}

function mergeWood(parts: THREE.BufferGeometry[], colorFn = barkColor()): THREE.BufferGeometry {
  const b = new GeoBuilder();
  for (const p of parts) b.add(p, p.attributes.color ? { keep: true } : { colorFn });
  return b.build();
}

/** 树干底部 4 条自然外展抓地的裸露树根 */
function addSurfaceRoots(parts: THREE.BufferGeometry[], rng: Rng, baseR: number, count = 4): void {
  const a0 = rng.range(0, Math.PI * 2);
  for (let i = 0; i < count; i++) {
    const a = a0 + (i / count) * Math.PI * 2 + rng.jitter(0.38);
    const len = baseR * rng.range(2.2, 3.2);
    const p0 = V(Math.cos(a) * baseR * 0.45, baseR * 1.15, Math.sin(a) * baseR * 0.45);
    const p1 = V(Math.cos(a) * len * 0.56, baseR * 0.28, Math.sin(a) * len * 0.56);
    const p2 = V(Math.cos(a) * len, -0.14, Math.sin(a) * len);
    parts.push(taperTube([p0, p1, p2], (t) => baseR * (0.5 - 0.36 * t), 6, 6));
  }
}

// ---------------------------------------------------------------------------
// 1. 乡野橡树（roundTree）：古朴微曲树干 + 4~5 条错落主枝 + 11~13 团高低分叉叶云
// ---------------------------------------------------------------------------
export function roundTree(rng: Rng, scale = 1, colors = [P.leafDark, P.leaf1, P.leaf3]): PlantGeo {
  const s = scale;
  const forkH = rng.range(1.65, 2.05) * s;
  const lean = rng.range(0.16, 0.36) * s;
  const dirA = rng.range(0, Math.PI * 2);
  const fork = V(Math.cos(dirA) * lean, forkH, Math.sin(dirA) * lean);
  const crownTop = fork.clone().add(V(Math.cos(dirA) * 0.14 * s, rng.range(1.65, 2.05) * s, Math.sin(dirA) * 0.14 * s));

  const trunkPts = [
    V(0, -0.15, 0),
    V(Math.cos(dirA) * lean * 0.18 + rng.jitter(0.05), forkH * 0.42, Math.sin(dirA) * lean * 0.18 + rng.jitter(0.05)),
    fork,
    crownTop,
  ];
  const parts = [trunkTube(rng, trunkPts, 0.24 * s, 0.08 * s)];
  addSurfaceRoots(parts, rng, 0.24 * s, 4);

  const tips: BranchTip[] = [];
  // 4~5 根不同高度与伸展长度的一级主枝 + 每主枝分出 2 根二级侧枝，形成舒展不规则橡树冠
  const boughCount = rng.int(4, 5);
  for (let i = 0; i < boughCount; i++) {
    const a = dirA + (i / boughCount) * Math.PI * 2 + rng.jitter(0.36);
    const startY = forkH * rng.range(0.84, 1.06) + (i % 2) * 0.38 * s;
    const start = V(Math.cos(dirA) * lean * 0.85, startY, Math.sin(dirA) * lean * 0.85);
    const reach = rng.range(1.25, 1.85) * s;
    const lift = rng.range(0.68, 1.25) * s;
    const bEnd = start.clone().add(V(Math.cos(a) * reach, lift, Math.sin(a) * reach));
    parts.push(limbTube(start, bEnd, 0.115 * s, 0.048 * s, rng, 0.18 * s));

    // 主枝末端叶云
    tips.push({
      pos: bEnd.clone().add(V(0, 0.26 * s, 0)),
      r: rng.range(0.88, 1.18) * s,
      squash: rng.range(0.54, 0.68),
      cards: 20,
    });

    // 侧分二级细枝（左右偏转伸向空隙，打破规则球体轮廓）
    const subA = a + (i % 2 === 0 ? 1 : -1) * rng.range(0.45, 0.78);
    const subFrom = start.clone().lerp(bEnd, 0.58);
    const subEnd = subFrom.clone().add(V(Math.cos(subA) * rng.range(0.75, 1.15) * s, rng.range(0.48, 0.92) * s, Math.sin(subA) * rng.range(0.75, 1.15) * s));
    parts.push(limbTube(subFrom, subEnd, 0.068 * s, 0.026 * s, rng, 0.12 * s));
    tips.push({
      pos: subEnd.clone().add(V(0, 0.2 * s, 0)),
      r: rng.range(0.72, 0.96) * s,
      squash: rng.range(0.52, 0.66),
      cards: 16,
    });
  }

  // 树顶主梢 2 团高低错落冠顶（而非居中大圆球）
  tips.push({
    pos: crownTop.clone().add(V(rng.jitter(0.28) * s, 0.42 * s, rng.jitter(0.28) * s)),
    r: rng.range(1.05, 1.28) * s,
    squash: 0.58,
    cards: 24,
  });
  tips.push({
    pos: crownTop.clone().add(V(-Math.cos(dirA) * 0.48 * s, 0.15 * s, -Math.sin(dirA) * 0.48 * s)),
    r: rng.range(0.82, 1.02) * s,
    squash: 0.56,
    cards: 18,
  });

  const lb = new GeoBuilder(['wind']);
  const cb = new GeoBuilder(['wind'], true);
  buildBranchFoliage(rng, tips, colors, lb, cb, [0.64, 0.96]);
  return { wood: mergeWood(parts), leaves: lb.build(), cards: cb.build(false), radius: 2.05 * s };
}

// ---------------------------------------------------------------------------
// 2. 樱花树（blossomTree）：低分叉斜逸古樱干 + 4 根广展伞枝 + 层叠轻盈樱花云
// ---------------------------------------------------------------------------
export function blossomTree(rng: Rng, scale = 1): PlantGeo {
  const s = scale;
  const lean = 0.42 * s;
  const dirA = rng.range(0, Math.PI * 2);
  const fork = V(Math.cos(dirA) * lean, 1.48 * s, Math.sin(dirA) * lean);
  const trunkPts = [
    V(0, -0.15, 0),
    V(Math.cos(dirA) * lean * 0.12, 0.52 * s, Math.sin(dirA) * lean * 0.12),
    V(Math.cos(dirA) * lean * 0.6 - Math.sin(dirA) * 0.08 * s, 1.02 * s, Math.sin(dirA) * lean * 0.6),
    fork,
  ];
  const bark = barkColor('#66483b', '#866454');
  const parts = [trunkTube(rng, trunkPts, 0.27 * s, 0.15 * s, 0.72, bark)];
  addSurfaceRoots(parts, rng, 0.27 * s, 4);

  const tips: BranchTip[] = [];
  for (let i = 0; i < 4; i++) {
    const a = dirA + 0.35 + (i / 4) * Math.PI * 2 + rng.jitter(0.32);
    const len = rng.range(1.6, 2.25) * s;
    const end = fork.clone().add(V(Math.cos(a) * len, rng.range(0.82, 1.38) * s, Math.sin(a) * len));
    parts.push(limbTube(fork, end, 0.135 * s, 0.048 * s, rng, 0.24 * s));
    tips.push({
      pos: end.clone().add(V(0, 0.26 * s, 0)),
      r: rng.range(0.95, 1.25) * s,
      squash: rng.range(0.45, 0.56),
      cards: 22,
    });
    // 每根伞枝再分出 1 条斜上副枝，托起上方花云
    const subA = a + (i % 2 === 0 ? 0.52 : -0.52);
    const subFrom = fork.clone().lerp(end, 0.52);
    const subEnd = subFrom.clone().add(V(Math.cos(subA) * rng.range(0.95, 1.35) * s, rng.range(0.72, 1.15) * s, Math.sin(subA) * rng.range(0.95, 1.35) * s));
    parts.push(limbTube(subFrom, subEnd, 0.08 * s, 0.03 * s, rng, 0.16 * s));
    tips.push({
      pos: subEnd.clone().add(V(0, 0.24 * s, 0)),
      r: rng.range(0.82, 1.08) * s,
      squash: 0.48,
      cards: 18,
    });
  }
  // 中央偏顶樱云
  tips.push({
    pos: fork.clone().add(V(rng.jitter(0.22) * s, 1.95 * s, rng.jitter(0.22) * s)),
    r: 1.18 * s,
    squash: 0.48,
    cards: 24,
  });

  const pink = ['#e690aa', '#f5b8ca', '#fde6ee'];
  const lb = new GeoBuilder(['wind']);
  const cb = new GeoBuilder(['wind'], true);
  buildBranchFoliage(rng, tips, pink, lb, cb, [0.64, 0.96]);
  return { wood: mergeWood(parts, bark), leaves: lb.build(), cards: cb.build(false), radius: 2.55 * s };
}

// ---------------------------------------------------------------------------
// 3. 果树（fruitTree）：分叉枝头挂满红苹果/蜜柑橘
// ---------------------------------------------------------------------------
export function fruitTree(rng: Rng, scale = 1, fruit = '#e9584f'): PlantGeo {
  const t = roundTree(rng, scale * 0.82, [P.leafDark, '#6aa851', '#b4d36e']);
  const b = new GeoBuilder(['wind']);
  b.add(t.leaves, { keep: true });
  const cardPos = t.cards?.attributes.position;
  const fc = new THREE.Color(fruit);
  if (cardPos && cardPos.count > 20) {
    const stride = Math.max(1, Math.floor(cardPos.count / 18));
    for (let i = 0; i < 16; i++) {
      const idx = (i * stride + rng.int(0, Math.max(1, stride - 1))) % cardPos.count;
      const px = cardPos.getX(idx);
      const py = cardPos.getY(idx) - 0.06 * scale;
      const pz = cardPos.getZ(idx);
      const r = rng.range(0.075, 0.098) * scale;
      const c = fc.clone().offsetHSL(rng.jitter(0.02), 0, rng.jitter(0.05));
      b.add(sphere(r, 9, 7), { m: T(px, py, pz), color: c, attrs: { wind: 0.78 } });
    }
  }
  return { wood: t.wood, leaves: b.build(), cards: t.cards, radius: t.radius };
}

// ---------------------------------------------------------------------------
// 4. 意式柏树（cypress）：修长火焰形分层针叶尖塔
// ---------------------------------------------------------------------------
export function cypress(rng: Rng, scale = 1): PlantGeo {
  const H = rng.range(4.6, 6.0) * scale;
  const W = rng.range(0.8, 0.95) * scale;
  const parts = [trunkTube(rng, [V(0, -0.15, 0), V(0, 0.4, 0), V(0, 0.9, 0)], 0.13 * scale, 0.1 * scale, 0.5)];
  const b = new GeoBuilder(['wind']);
  const cols = ['#2c5a3e', '#3f7650', '#679a62'];
  const center = V(0, H * 0.5, 0);
  const colorFn = canopyColor(center, H * 0.5, cols, 0.08);
  const n = 15;
  for (let k = 0; k < n; k++) {
    const t = (k / (n - 1)) * 0.94;
    const y = 0.6 + t * (H - 1.0);
    const bulge = 0.6 + 0.4 * Math.sin(Math.min(1, t * 1.9) * Math.PI * 0.5);
    const r = Math.max(0.2 * scale, W * bulge * Math.pow(1 - t, 0.8));
    const ys = 1.3 + t * 0.6;
    b.add(blob(r, { detail: 2, amp: 0.18, freq: 2.2, seed: rng.range(0, 60) }), {
      m: T(rng.jitter(0.04), y, rng.jitter(0.04), 0, rng.range(0, 6.3), 0, 1, ys, 1),
      colorFn,
      attrs: { wind: (p) => 0.2 + 0.6 * (p.y / H) },
    });
  }
  for (let i = 0; i < 22; i++) {
    const t = rng.range(0.05, 0.85);
    const y = 0.55 + t * (H - 1.0);
    const rr = W * Math.pow(1 - t, 0.65) * 0.95;
    const a = rng.range(0, Math.PI * 2);
    b.add(blob(rng.range(0.16, 0.24) * scale, { detail: 1, amp: 0.15, freq: 2.5, seed: rng.range(0, 60) }), {
      m: T(Math.cos(a) * rr, y, Math.sin(a) * rr, 0, 0, 0, 1, 1.3, 1),
      colorFn,
      attrs: { wind: (p) => 0.2 + 0.6 * (p.y / H) },
    });
  }
  const g = b.build();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const pp = new THREE.Vector3();
  const nn = new THREE.Vector3();
  const cn = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    pp.fromBufferAttribute(pos, i);
    nn.fromBufferAttribute(nor, i);
    cn.set(pp.x, 0.25 + (pp.y / H) * 0.5, pp.z).normalize();
    nn.lerp(cn, 0.6).normalize();
    nor.setXYZ(i, nn.x, nn.y, nn.z);
  }
  return { wood: mergeWood(parts), leaves: g, radius: W };
}

// ---------------------------------------------------------------------------
// 5. 灌木与绣球
// ---------------------------------------------------------------------------
export function bush(rng: Rng, size = 1, cols = [P.leafDark, P.leaf1, P.leaf2]): PlantGeo {
  const lb = new GeoBuilder(['wind']);
  const cb = new GeoBuilder(['wind'], true);
  const tips: BranchTip[] = [
    { pos: V(0, 0.42 * size, 0), r: 0.54 * size, squash: 0.72, cards: 18 },
  ];
  const sub = rng.int(2, 3);
  for (let i = 0; i < sub; i++) {
    const a = (i / sub) * Math.PI * 2 + rng.jitter(0.5);
    const d = rng.range(0.28, 0.44) * size;
    tips.push({
      pos: V(Math.cos(a) * d, rng.range(0.28, 0.4) * size, Math.sin(a) * d),
      r: rng.range(0.38, 0.48) * size,
      squash: 0.72,
      cards: 14,
    });
  }
  buildBranchFoliage(rng, tips, cols, lb, cb, [0.58, 0.86]);
  return { leaves: lb.build(), cards: cb.build(false), radius: 0.75 * size };
}

/** 绣球：灌木叶片外层绽放蓬松花球 */
export function hydrangea(rng: Rng, size = 1, palette = [P.hydrangeaBlue, P.hydrangeaViolet, '#c4d4fb']): PlantGeo {
  const base = bush(rng, size, ['#3f7a4a', '#5f9a55', '#86b866']);
  const b = new GeoBuilder(['wind']);
  b.add(base.leaves, { keep: true });
  const heads = rng.int(7, 11);
  for (let i = 0; i < heads; i++) {
    const u = rng.range(0, Math.PI * 2);
    const v = rng.range(0.18, 1.2);
    const r = 0.72 * size;
    const p = V(Math.cos(u) * Math.cos(v) * r, 0.42 * size + Math.sin(v) * r * 0.75, Math.sin(u) * Math.cos(v) * r);
    const hr = rng.range(0.17, 0.23) * size;
    const c0 = new THREE.Color(rng.pick(palette));
    const c1 = c0.clone().lerp(new THREE.Color('#ffffff'), 0.35);
    const head = blob(hr, { detail: 2, amp: 0.22, freq: 4.2, seed: rng.range(0, 99) });
    sphericalNormals(head, new THREE.Vector3(0, 0, 0), 0.4);
    const out = new THREE.Color();
    b.add(head, {
      m: T(p.x, p.y, p.z),
      colorFn: (pp) => {
        const n = noise.noise3(pp.x * 9, pp.y * 9, pp.z * 9);
        return out.copy(c0).lerp(c1, 0.5 + n * 0.5);
      },
      attrs: { wind: 0.45 },
    });
  }
  return { leaves: b.build(), cards: base.cards, radius: base.radius };
}

// ---------------------------------------------------------------------------
// 6. 秋日红枫（mapleTree）：京都庭院平展云片式多叉红枫
// ---------------------------------------------------------------------------
export function mapleTree(rng: Rng, scale = 1): PlantGeo {
  const s = scale;
  const lean = 0.36 * s;
  const dirA = rng.range(0, Math.PI * 2);
  const fork = V(Math.cos(dirA) * lean, 1.44 * s, Math.sin(dirA) * lean);
  const trunkPts = [
    V(0, -0.15, 0),
    V(Math.cos(dirA) * lean * 0.14, 0.5 * s, Math.sin(dirA) * lean * 0.14),
    V(Math.cos(dirA) * lean * 0.6, 1.02 * s, Math.sin(dirA) * lean * 0.6),
    fork,
  ];
  const bark = barkColor('#5c463d', '#7c6254');
  const parts = [trunkTube(rng, trunkPts, 0.24 * s, 0.135 * s, 0.72, bark)];
  addSurfaceRoots(parts, rng, 0.24 * s, 4);

  const tips: BranchTip[] = [];
  for (let i = 0; i < 4; i++) {
    const a = dirA + 0.4 + (i / 4) * Math.PI * 2 + rng.jitter(0.32);
    const len = rng.range(1.45, 2.05) * s;
    const end = fork.clone().add(V(Math.cos(a) * len, rng.range(0.68, 1.28) * s, Math.sin(a) * len));
    parts.push(limbTube(fork, end, 0.125 * s, 0.044 * s, rng, 0.2 * s));
    tips.push({
      pos: end.clone().add(V(0, 0.22 * s, 0)),
      r: rng.range(0.92, 1.2) * s,
      squash: 0.42,
      cards: 20,
    });
    const subA = a + (i % 2 === 0 ? 0.55 : -0.55);
    const subFrom = fork.clone().lerp(end, 0.55);
    const subEnd = subFrom.clone().add(V(Math.cos(subA) * rng.range(0.8, 1.15) * s, rng.range(0.55, 0.95) * s, Math.sin(subA) * rng.range(0.8, 1.15) * s));
    parts.push(limbTube(subFrom, subEnd, 0.072 * s, 0.028 * s, rng, 0.12 * s));
    tips.push({
      pos: subEnd.clone().add(V(0, 0.2 * s, 0)),
      r: rng.range(0.74, 0.98) * s,
      squash: 0.42,
      cards: 16,
    });
  }
  tips.push({
    pos: fork.clone().add(V(rng.jitter(0.2) * s, 1.82 * s, rng.jitter(0.2) * s)),
    r: 1.08 * s,
    squash: 0.44,
    cards: 22,
  });

  const reds = ['#b02f25', '#df5a3a', '#f79c4c'];
  const lb = new GeoBuilder(['wind']);
  const cb = new GeoBuilder(['wind'], true);
  buildBranchFoliage(rng, tips, reds, lb, cb, [0.64, 0.96]);
  return { wood: mergeWood(parts, bark), leaves: lb.build(), cards: cb.build(false), radius: 2.4 * s };
}

// ---------------------------------------------------------------------------
// 7. 金黄银杏（ginkgoTree）：挺拔中轴主干 + 三层宝塔式斜升分枝（绝不再是黄色气球！）
// ---------------------------------------------------------------------------
export function ginkgoTree(rng: Rng, scale = 1): PlantGeo {
  const s = scale;
  const totalH = rng.range(4.8, 5.5) * s;
  const lean = rng.range(0.08, 0.22) * s;
  const dirA = rng.range(0, Math.PI * 2);
  const trunkPts = [
    V(0, -0.15, 0),
    V(Math.cos(dirA) * lean * 0.22, totalH * 0.34, Math.sin(dirA) * lean * 0.22),
    V(Math.cos(dirA) * lean * 0.62, totalH * 0.68, Math.sin(dirA) * lean * 0.62),
    V(Math.cos(dirA) * lean, totalH * 0.92, Math.sin(dirA) * lean),
  ];
  const bark = barkColor('#7a6b5b', '#9d8d79');
  const parts = [trunkTube(rng, trunkPts, 0.22 * s, 0.055 * s, 0.6, bark)];
  addSurfaceRoots(parts, rng, 0.22 * s, 4);

  const tips: BranchTip[] = [];
  // 三层由宽到窄斜向上伸展的银杏侧枝，塑造优雅宝塔轮廓
  const tiers: { hFrac: number; count: number; reach: [number, number]; r: [number, number] }[] = [
    { hFrac: 0.44, count: 4, reach: [1.35, 1.75], r: [0.84, 1.05] },
    { hFrac: 0.66, count: 4, reach: [1.05, 1.42], r: [0.76, 0.96] },
    { hFrac: 0.84, count: 3, reach: [0.68, 0.95], r: [0.64, 0.82] },
  ];
  tiers.forEach((tier, ti) => {
    const aOff = dirA + ti * 0.75;
    for (let i = 0; i < tier.count; i++) {
      const a = aOff + (i / tier.count) * Math.PI * 2 + rng.jitter(0.32);
      const y0 = totalH * tier.hFrac + rng.jitter(0.14) * s;
      const start = V(Math.cos(dirA) * lean * tier.hFrac, y0, Math.sin(dirA) * lean * tier.hFrac);
      const reach = rng.range(tier.reach[0], tier.reach[1]) * s;
      const end = start.clone().add(V(Math.cos(a) * reach, reach * rng.range(0.38, 0.58), Math.sin(a) * reach));
      parts.push(limbTube(start, end, (0.095 - ti * 0.02) * s, 0.03 * s, rng, 0.1 * s));
      tips.push({
        pos: end.clone().add(V(0, 0.18 * s, 0)),
        r: rng.range(tier.r[0], tier.r[1]) * s,
        squash: 0.54,
        cards: 18 - ti * 2,
      });
    }
  });
  // 顶部银杏尖梢
  tips.push({
    pos: V(Math.cos(dirA) * lean, totalH * 1.02, Math.sin(dirA) * lean),
    r: 0.78 * s,
    squash: 0.72,
    cards: 18,
  });

  const gold = ['#c88918', '#f2c234', '#ffec80'];
  const lb = new GeoBuilder(['wind']);
  const cb = new GeoBuilder(['wind'], true);
  buildBranchFoliage(rng, tips, gold, lb, cb, [0.62, 0.94]);
  return { wood: mergeWood(parts, bark), leaves: lb.build(), cards: cb.build(false), radius: 1.95 * s };
}

// ---------------------------------------------------------------------------
// 8. 垂丝紫藤树（wisteriaTree）：苍劲主干 + 4 根广展花棚主枝 + 垂瀑花穗
// ---------------------------------------------------------------------------
export function wisteriaTree(rng: Rng, scale = 1): PlantGeo {
  const s = scale;
  const lean = 0.34 * s;
  const dirA = rng.range(0, Math.PI * 2);
  const fork = V(Math.cos(dirA) * lean, 1.88 * s, Math.sin(dirA) * lean);
  const trunkPts = [
    V(0, -0.15, 0),
    V(Math.cos(dirA) * lean * 0.2, 0.65 * s, Math.sin(dirA) * lean * 0.2),
    V(Math.cos(dirA) * lean * 0.68, 1.3 * s, Math.sin(dirA) * lean * 0.68),
    fork,
  ];
  const bark = barkColor('#665146', '#846b5c');
  const parts = [trunkTube(rng, trunkPts, 0.25 * s, 0.14 * s, 0.72, bark)];
  addSurfaceRoots(parts, rng, 0.25 * s, 4);

  const tips: BranchTip[] = [];
  const branchEnds: THREE.Vector3[] = [];
  for (let i = 0; i < 4; i++) {
    const a = dirA + (i / 4) * Math.PI * 2 + rng.jitter(0.32);
    const len = rng.range(1.65, 2.15) * s;
    const end = fork.clone().add(V(Math.cos(a) * len, rng.range(0.75, 1.15) * s, Math.sin(a) * len));
    parts.push(limbTube(fork, end, 0.125 * s, 0.044 * s, rng, 0.24 * s));
    branchEnds.push(end);
    tips.push({
      pos: end.clone().add(V(0, 0.24 * s, 0)),
      r: rng.range(0.95, 1.2) * s,
      squash: 0.42,
      cards: 20,
    });
  }
  tips.push({
    pos: fork.clone().add(V(0, 1.38 * s, 0)),
    r: 1.15 * s,
    squash: 0.44,
    cards: 22,
  });

  const crownCols = ['#6d5da2', '#ab8ce6', '#e6d6ff'];
  const lb = new GeoBuilder(['wind']);
  const cb = new GeoBuilder(['wind'], true);
  buildBranchFoliage(rng, tips, crownCols, lb, cb, [0.64, 0.94]);

  // 28 串从枝干下方自然垂落的紫藤花穗（挂在各主枝下方，层次错落）
  const cTop = new THREE.Color('#8e6fd4');
  const cMid = new THREE.Color('#c2a5f5');
  const cTip = new THREE.Color('#f7ecff');
  const tmpC = new THREE.Color();
  for (let i = 0; i < 28; i++) {
    const bRef = branchEnds[i % branchEnds.length];
    const anchor = fork.clone().lerp(bRef, rng.range(0.38, 1.08));
    const rx = anchor.x + rng.jitter(0.45) * s;
    const rz = anchor.z + rng.jitter(0.45) * s;
    const topY = anchor.y + 0.05 * s;
    const drop = rng.range(0.82, 1.55) * s;
    const beads = 5;
    for (let k = 0; k < beads; k++) {
      const t = k / (beads - 1);
      const rad = (0.125 - t * 0.062) * s;
      tmpC.copy(cTop).lerp(cMid, smoothstep(0, 0.55, t)).lerp(cTip, smoothstep(0.5, 1.0, t));
      lb.add(sphere(rad, 7, 5), {
        m: T(rx + rng.jitter(0.03), topY - t * drop, rz + rng.jitter(0.03), 0, 0, 0, 0.84, 1.45, 0.84),
        color: tmpC,
        attrs: { wind: 0.45 + t * 0.65 },
      });
    }
  }
  return { wood: mergeWood(parts, bark), leaves: lb.build(), cards: cb.build(false), radius: 2.45 * s };
}

// ---------------------------------------------------------------------------
// 9. 海边椰子树（palmTree）：微弯环纹树干 + 真实羽状弯弧椰叶（中央叶轴 + 对生 V 型羽裂小叶）
// ---------------------------------------------------------------------------
let _palmBladeGeo: THREE.BufferGeometry | null = null;
function getPalmBladeGeo(): THREE.BufferGeometry {
  if (_palmBladeGeo) return _palmBladeGeo;
  const g = new THREE.BufferGeometry();
  // 狭长微弯立体尖叶（正反双面微厚，俯视与仰视均无背面剔除）
  const pos = new Float32Array([
    0, 0.01, -0.045,
    0, 0.01, 0.045,
    0.48, 0.032, -0.072,
    0.48, 0.032, 0.072,
    1.0, -0.14, 0,
    0, -0.012, -0.045,
    0, -0.012, 0.045,
    0.48, 0.008, -0.072,
    0.48, 0.008, 0.072,
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex([
    0, 1, 3, 0, 3, 2, 2, 3, 4,
    6, 5, 7, 6, 7, 8, 8, 7, 4,
  ]);
  g.computeVertexNormals();
  _palmBladeGeo = g;
  return g;
}

export function palmTree(rng: Rng, scale = 1): PlantGeo {
  const s = scale;
  const h = rng.range(4.2, 5.2) * s;
  const dirA = rng.range(0, Math.PI * 2);
  const lean = rng.range(0.65, 1.15) * s;
  const top = V(Math.cos(dirA) * lean, h, Math.sin(dirA) * lean);
  const trunkPts = [
    V(0, -0.2, 0),
    V(Math.cos(dirA) * lean * 0.22, h * 0.3, Math.sin(dirA) * lean * 0.22),
    V(Math.cos(dirA) * lean * 0.65, h * 0.66, Math.sin(dirA) * lean * 0.65),
    top,
  ];
  const trunk = taperTube(
    trunkPts,
    (t) => (0.2 - 0.095 * t + 0.012 * Math.sin(t * 48)) * s + 0.09 * s * Math.pow(1 - t, 6),
    10,
    22,
  );
  const wb = new GeoBuilder(['wind']);
  wb.add(trunk, { colorFn: barkColor('#8f7054', '#b49474'), attrs: { wind: 0 } });

  const lb = new GeoBuilder(['wind']);
  // 树冠下方 3 颗圆滚滚青椰子
  for (let i = 0; i < 3; i++) {
    const a = dirA + (i / 3) * Math.PI * 2 + 0.4;
    lb.add(sphere(0.14 * s, 8, 6), {
      m: T(top.x + Math.cos(a) * 0.17 * s, top.y - 0.14 * s, top.z + Math.sin(a) * 0.17 * s, 0, 0, 0, 0.92, 1.12, 0.92),
      color: i === 0 ? '#789c46' : '#8ea849',
      attrs: { wind: 0.3 },
    });
  }

  // 10 片真实羽状弯弧长椰叶：中央叶柄弯管 + 两侧 11 对尖羽裂小叶
  const blade = getPalmBladeGeo();
  const fronds = 10;
  const cBase = new THREE.Color('#468642');
  const cMid = new THREE.Color('#6db24f');
  const cTip = new THREE.Color('#a4cf62');
  const tmpC = new THREE.Color();
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + rng.jitter(0.16);
    const len = rng.range(2.15, 2.7) * s;
    const lift = rng.range(0.56, 0.95) * s;
    const droop = rng.range(0.95, 1.32) * s;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const rachisPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      rachisPts.push(V(top.x + ca * t * len, top.y + lift * Math.sin(t * Math.PI * 0.78) - t * t * droop, top.z + sa * t * len));
    }
    lb.add(taperTube(rachisPts, (t) => (0.042 - 0.032 * t) * s, 5, 10), {
      color: '#5a9445',
      attrs: { wind: (p) => 0.3 + 0.55 * clamp(Math.hypot(p.x - top.x, p.z - top.z) / len, 0, 1) },
    });

    const pairs = 11;
    for (let k = 1; k <= pairs; k++) {
      const t = 0.14 + (k / (pairs + 0.6)) * 0.84;
      const dist = t * len;
      const dy = lift * Math.sin(t * Math.PI * 0.78) - t * t * droop;
      const fx = top.x + ca * dist;
      const fy = top.y + dy;
      const fz = top.z + sa * dist;
      const leafletLen = (0.68 * Math.sin(t * Math.PI * 0.88) + 0.16) * s;
      tmpC.copy(cBase).lerp(cMid, smoothstep(0, 0.5, t)).lerp(cTip, smoothstep(0.45, 1.0, t));
      for (const side of [-1, 1]) {
        const yaw = -a + side * (1.05 - t * 0.35);
        const pitch = -0.18 - t * 0.42;
        const roll = side * 0.38;
        lb.add(blade, {
          m: T(fx, fy, fz, roll, yaw, pitch, leafletLen, leafletLen * 0.9, leafletLen * 0.85),
          color: tmpC,
          attrs: { wind: 0.35 + t * 0.65 },
        });
      }
    }
  }
  return { wood: wb.build(), leaves: lb.build(), radius: 1.95 * s };
}

// ---------------------------------------------------------------------------
// 10. 岚山翠竹林（bambooGrove）
// ---------------------------------------------------------------------------
export function bambooGrove(rng: Rng, scale = 1): PlantGeo {
  const s = scale;
  const wb = new GeoBuilder(['wind']);
  const lb = new GeoBuilder(['wind']);
  const cb = new GeoBuilder(['wind'], true);
  const stalks = rng.int(5, 7);
  const cNode = new THREE.Color('#b6d67a');
  const cStalk1 = new THREE.Color('#5a9846');
  const cStalk2 = new THREE.Color('#74b052');
  const leafCols = ['#3c7e42', '#64aa50', '#a6d46c'];

  const tips: BranchTip[] = [];
  for (let i = 0; i < stalks; i++) {
    const a = (i / stalks) * Math.PI * 2 + rng.jitter(0.4);
    const r0 = i === 0 ? rng.range(0, 0.12) * s : rng.range(0.22, 0.56) * s;
    const bx = Math.cos(a) * r0;
    const bz = Math.sin(a) * r0;
    const h = rng.range(3.6, 5.1) * s;
    const sway = rng.range(0.28, 0.68) * s;
    const tx = bx + Math.cos(a) * sway;
    const tz = bz + Math.sin(a) * sway;
    const pts = [
      V(bx, -0.15, bz),
      V(bx + Math.cos(a) * sway * 0.18, h * 0.35, bz + Math.sin(a) * sway * 0.18),
      V(bx + Math.cos(a) * sway * 0.55, h * 0.7, bz + Math.sin(a) * sway * 0.55),
      V(tx, h, tz),
    ];
    const culm = taperTube(pts, (t) => (0.068 - 0.032 * t + 0.008 * Math.pow(Math.abs(Math.sin(t * 22)), 6)) * s, 7, 16);
    const baseCol = i % 2 === 0 ? cStalk1 : cStalk2;
    wb.add(culm, {
      colorFn: (p) => {
        const ring = Math.pow(Math.abs(Math.sin(p.y * 5.2)), 8);
        return baseCol.clone().lerp(cNode, ring * 0.55);
      },
      attrs: { wind: (p) => 0.15 + 0.65 * clamp(p.y / h, 0, 1) },
    });

    for (let k = 0; k < 3; k++) {
      const kt = 0.62 + k * 0.18;
      tips.push({
        pos: V(bx + Math.cos(a) * sway * kt + rng.jitter(0.32) * s, h * kt + rng.range(-0.1, 0.25) * s, bz + Math.sin(a) * sway * kt + rng.jitter(0.32) * s),
        r: rng.range(0.55, 0.82) * s,
        squash: 0.42,
        cards: 16,
      });
    }
  }
  buildBranchFoliage(rng, tips, leafCols, lb, cb, [0.56, 0.82]);
  return { wood: wb.build(), leaves: lb.build(), cards: cb.build(false), radius: 1.45 * s };
}

/** 玫瑰丛：小花点缀于叶片外层 */
export function roseBush(rng: Rng, size = 1, colors = [P.flowerRose, P.flowerPink, '#fff3f0']): PlantGeo {
  const base = bush(rng, size, ['#355f3c', '#4e8749', '#78ad5d']);
  const b = new GeoBuilder(['wind']);
  b.add(base.leaves, { keep: true });
  const n = rng.int(14, 22);
  const col = rng.pick(colors);
  for (let i = 0; i < n; i++) {
    const u = rng.range(0, Math.PI * 2);
    const v = rng.range(-0.05, 1.2);
    const r = 0.78 * size;
    const p = V(Math.cos(u) * Math.cos(v) * r, 0.42 * size + Math.sin(v) * r * 0.72, Math.sin(u) * Math.cos(v) * r);
    const c = new THREE.Color(col).offsetHSL(rng.jitter(0.015), 0, rng.jitter(0.06));
    b.add(blob(rng.range(0.07, 0.1) * size, { detail: 1, amp: 0.25, freq: 3, seed: rng.range(0, 99) }), {
      m: T(p.x, p.y, p.z),
      color: c,
      attrs: { wind: 0.4 },
    });
  }
  return { leaves: b.build(), cards: base.cards, radius: base.radius };
}
