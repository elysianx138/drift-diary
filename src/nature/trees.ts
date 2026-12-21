import * as THREE from 'three';
import { GeoBuilder, blob, taperTube, sphericalNormals, T, sphere } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { noise, smoothstep, clamp } from '../core/noise';

// ---------------------------------------------------------------------------
// 程序化植物：树干是弯曲渐细的管子，树冠是一团团噪声团块 + 表面的小叶簇，
// 法线朝树冠中心外发散，于是整棵树像一朵柔软的云那样受光。
// ---------------------------------------------------------------------------

export interface PlantGeo {
  wood?: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
  /** 占地半径（用于避让） */
  radius: number;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function canopyColor(center: THREE.Vector3, halfH: number, cols: string[], hueNoise = 0.07) {
  const dark = new THREE.Color(cols[0]);
  const mid = new THREE.Color(cols[1]);
  const light = new THREE.Color(cols[2]);
  const out = new THREE.Color();
  return (p: THREE.Vector3) => {
    const t = clamp((p.y - (center.y - halfH)) / (2 * halfH), 0, 1);
    out.copy(dark).lerp(mid, smoothstep(0.0, 0.5, t)).lerp(light, smoothstep(0.45, 1.0, t) * 0.9);
    const n = noise.noise3(p.x * 0.8 + 11, p.y * 0.8, p.z * 0.8 - 7);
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
    // 树根处一点苔绿
    out.lerp(moss, smoothstep(0.35, 0.0, p.y) * 0.35);
    return out;
  };
}

export interface CanopyOpts {
  R: number;
  squash?: number;
  lobes?: number;
  clumps?: number;
  colors: string[];
  normalBlend?: number;
  clumpSize?: [number, number];
  /** 叶簇分布的最低仰角（-1..1，越小越往下长） */
  lowest?: number;
}

export function buildCanopy(rng: Rng, center: THREE.Vector3, o: CanopyOpts): THREE.BufferGeometry {
  const b = new GeoBuilder(['wind']);
  const squash = o.squash ?? 0.85;
  const colorFn = canopyColor(center, o.R * squash, o.colors);
  const windFn = (p: THREE.Vector3) => 0.45 + 0.55 * clamp((p.y - center.y + o.R * squash) / (2 * o.R * squash), 0, 1);
  const attrs = { wind: windFn };

  // 核心
  b.add(blob(o.R * 0.8, { detail: 3, amp: 0.1, freq: 1.3, seed: rng.range(0, 60) }), {
    m: T(center.x, center.y, center.z, 0, rng.range(0, 6.3), 0, 1, squash, 1),
    colorFn,
    attrs,
  });
  // 外围大叶团
  const lobes = o.lobes ?? 7;
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + rng.jitter(0.45);
    const el = rng.range(-0.35, 0.95);
    const d = o.R * rng.range(0.4, 0.58);
    const r = o.R * rng.range(0.42, 0.56);
    const pos = V(Math.cos(a) * Math.cos(el) * d, Math.sin(el) * d * squash, Math.sin(a) * Math.cos(el) * d).add(center);
    b.add(blob(r, { detail: 3, amp: 0.13, freq: 1.6, seed: rng.range(0, 60) }), {
      m: T(pos.x, pos.y, pos.z, rng.jitter(0.4), rng.range(0, 6.3), 0, 1, rng.range(0.82, 0.98), 1),
      colorFn,
      attrs,
    });
  }
  // 表面的小叶簇：让轮廓毛茸茸的
  const clumps = o.clumps ?? 26;
  const [cs0, cs1] = o.clumpSize ?? [0.17, 0.25];
  const lowest = o.lowest ?? -0.5;
  for (let i = 0; i < clumps; i++) {
    const u = rng.range(0, Math.PI * 2);
    const v = Math.asin(rng.range(lowest, 1.0));
    const dir = V(Math.cos(u) * Math.cos(v), Math.sin(v), Math.sin(u) * Math.cos(v));
    const r = o.R * rng.range(cs0, cs1);
    const pos = dir.multiplyScalar(o.R * rng.range(0.8, 0.95));
    pos.y *= squash;
    pos.add(center);
    b.add(blob(r, { detail: 2, amp: 0.2, freq: 2.0, seed: rng.range(0, 60) }), {
      m: T(pos.x, pos.y, pos.z, 0, rng.range(0, 6.3), 0, 1, 0.9, 1),
      colorFn,
      attrs,
    });
  }
  const g = b.build();
  sphericalNormals(g, center, o.normalBlend ?? 0.7);
  return g;
}

function trunkTube(rng: Rng, pts: THREE.Vector3[], r0: number, r1: number, flare = 0.6, colorFn = barkColor()): THREE.BufferGeometry {
  const g = taperTube(pts, (t) => r0 + (r1 - r0) * t + r0 * flare * Math.pow(1 - t, 7), 10, 14);
  const b = new GeoBuilder(['wind']);
  b.add(g, { colorFn, attrs: { wind: 0 } });
  return b.build();
}

function branchTube(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, rng: Rng): THREE.BufferGeometry {
  const mid = from.clone().lerp(to, 0.5).add(V(rng.jitter(0.15), rng.range(0.05, 0.2), rng.jitter(0.15)));
  return taperTube([from, mid, to], (t) => r0 + (r1 - r0) * t, 7, 6);
}

function mergeWood(parts: THREE.BufferGeometry[], colorFn = barkColor()): THREE.BufferGeometry {
  const b = new GeoBuilder();
  for (const p of parts) b.add(p, p.attributes.color ? { keep: true } : { colorFn });
  return b.build();
}

// ---------------------------------------------------------------------------
// 圆冠树
// ---------------------------------------------------------------------------
export function roundTree(rng: Rng, scale = 1, colors = [P.leafDark, P.leaf1, P.leaf3]): PlantGeo {
  const h = rng.range(1.9, 2.4) * scale;
  const R = rng.range(1.75, 2.15) * scale;
  const lean = rng.range(0.1, 0.32) * scale;
  const dirA = rng.range(0, Math.PI * 2);
  const top = V(Math.cos(dirA) * lean, h, Math.sin(dirA) * lean);
  const trunkPts = [
    V(0, -0.15, 0),
    V(Math.cos(dirA) * lean * 0.15 + rng.jitter(0.04), h * 0.35, Math.sin(dirA) * lean * 0.15 + rng.jitter(0.04)),
    V(Math.cos(dirA) * lean * 0.6, h * 0.75, Math.sin(dirA) * lean * 0.6),
    top.clone().add(V(0, 0.5 * scale, 0)),
  ];
  const parts = [trunkTube(rng, trunkPts, 0.2 * scale, 0.09 * scale)];
  const center = top.clone().add(V(0, R * 0.62, 0));
  for (let i = 0; i < 3; i++) {
    const a = dirA + (i / 3) * Math.PI * 2 + rng.jitter(0.5);
    const to = center.clone().add(V(Math.cos(a) * R * 0.5, rng.range(-0.1, 0.4) * R, Math.sin(a) * R * 0.5));
    parts.push(branchTube(top.clone().add(V(0, -0.25 * scale, 0)), to, 0.08 * scale, 0.03 * scale, rng));
  }
  const leaves = buildCanopy(rng, center, { R, squash: 0.84, colors, lobes: 7, clumps: 30 });
  return { wood: mergeWood(parts), leaves, radius: R * 0.9 };
}

// ---------------------------------------------------------------------------
// 樱花树：舒展的伞形树冠，三根主枝
// ---------------------------------------------------------------------------
export function blossomTree(rng: Rng, scale = 1): PlantGeo {
  const s = scale;
  const lean = 0.35 * s;
  const dirA = rng.range(0, Math.PI * 2);
  const base = V(0, -0.15, 0);
  const fork = V(Math.cos(dirA) * lean, 1.55 * s, Math.sin(dirA) * lean);
  const trunkPts = [
    base,
    V(Math.cos(dirA) * lean * 0.1, 0.5 * s, Math.sin(dirA) * lean * 0.1),
    V(Math.cos(dirA) * lean * 0.55 - Math.sin(dirA) * 0.08, 1.05 * s, Math.sin(dirA) * lean * 0.55),
    fork,
  ];
  const parts = [trunkTube(rng, trunkPts, 0.26 * s, 0.15 * s, 0.7, barkColor('#6e4f3f', '#8c6a58'))];
  const centers: { c: THREE.Vector3; R: number }[] = [];
  for (let i = 0; i < 3; i++) {
    const a = dirA + 0.6 + (i / 3) * Math.PI * 2 + rng.jitter(0.35);
    const len = rng.range(1.5, 2.0) * s;
    const end = fork.clone().add(V(Math.cos(a) * len, rng.range(0.9, 1.4) * s, Math.sin(a) * len));
    const mid = fork.clone().lerp(end, 0.5).add(V(0, 0.25 * s, 0));
    parts.push(taperTube([fork.clone(), mid, end], (t) => (0.15 - 0.1 * t) * s, 8, 8));
    centers.push({ c: end.clone().add(V(0, 0.45 * s, 0)), R: rng.range(1.35, 1.6) * s });
  }
  const pink = ['#ec9db5', '#f6bccd', '#fde4ec'];
  const lb = new GeoBuilder(['wind']);
  const mainC = fork.clone().add(V(0, 2.0 * s, 0));
  lb.add(buildCanopy(rng, mainC, { R: 2.25 * s, squash: 0.62, colors: pink, lobes: 6, clumps: 34, clumpSize: [0.14, 0.22] }), { keep: true });
  for (const { c, R } of centers) {
    lb.add(buildCanopy(rng, c, { R, squash: 0.72, colors: pink, lobes: 4, clumps: 16, clumpSize: [0.15, 0.24] }), { keep: true });
  }
  return { wood: mergeWood(parts, barkColor('#6e4f3f', '#8c6a58')), leaves: lb.build(), radius: 2.6 * s };
}

// ---------------------------------------------------------------------------
// 果树：小一些的树冠，挂着红果
// ---------------------------------------------------------------------------
export function fruitTree(rng: Rng, scale = 1, fruit = '#e9584f'): PlantGeo {
  const t = roundTree(rng, scale * 0.78, [P.leafDark, '#6aa851', '#b4d36e']);
  const box = new THREE.Box3();
  t.leaves.computeBoundingBox();
  box.copy(t.leaves.boundingBox!);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const R = Math.max(size.x, size.z) * 0.5;
  const b = new GeoBuilder(['wind']);
  b.add(t.leaves, { keep: true });
  const fc = new THREE.Color(fruit);
  for (let i = 0; i < 16; i++) {
    const u = rng.range(0, Math.PI * 2);
    const v = rng.range(-0.55, 0.45);
    const d = V(Math.cos(u) * Math.cos(v), Math.sin(v) * (size.y / size.x), Math.sin(u) * Math.cos(v));
    const p = d.multiplyScalar(R * 0.9).add(center);
    const r = rng.range(0.07, 0.095) * scale;
    const c = fc.clone().offsetHSL(rng.jitter(0.02), 0, rng.jitter(0.05));
    b.add(sphere(r, 10, 8), { m: T(p.x, p.y, p.z), color: c, attrs: { wind: 0.8 } });
  }
  return { wood: t.wood, leaves: b.build(), radius: t.radius };
}

// ---------------------------------------------------------------------------
// 意式柏树：细高的火焰形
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
  // 圆柱形发散法线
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
// 灌木与开花灌木
// ---------------------------------------------------------------------------
export function bush(rng: Rng, size = 1, cols = [P.leafDark, P.leaf1, P.leaf2]): PlantGeo {
  const b = new GeoBuilder(['wind']);
  const center = V(0, 0.45 * size, 0);
  const colorFn = canopyColor(center, 0.5 * size, cols, 0.08);
  const n = rng.int(2, 4);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = i === 0 ? 0 : rng.range(0.25, 0.45) * size;
    const r = (i === 0 ? 0.62 : rng.range(0.4, 0.55)) * size;
    b.add(blob(r, { detail: 3, amp: 0.16, freq: 1.8, seed: rng.range(0, 60), flatBottom: -r * 0.55 }), {
      m: T(Math.cos(a) * d, r * 0.6, Math.sin(a) * d, 0, rng.range(0, 6.3), 0, 1, 0.85, 1),
      colorFn,
      attrs: { wind: (p) => 0.15 + 0.35 * clamp(p.y / size, 0, 1) },
    });
  }
  for (let i = 0; i < 10; i++) {
    const u = rng.range(0, Math.PI * 2);
    const v = Math.asin(rng.range(-0.1, 1.0));
    const dir = V(Math.cos(u) * Math.cos(v), Math.sin(v), Math.sin(u) * Math.cos(v));
    const p = dir.multiplyScalar(0.6 * size).add(center);
    p.y *= 0.95;
    b.add(blob(rng.range(0.13, 0.2) * size, { detail: 2, amp: 0.2, freq: 2.4, seed: rng.range(0, 60) }), {
      m: T(p.x, p.y, p.z),
      colorFn,
      attrs: { wind: (pp) => 0.15 + 0.35 * clamp(pp.y / size, 0, 1) },
    });
  }
  const g = b.build();
  sphericalNormals(g, center, 0.55);
  return { leaves: g, radius: 0.75 * size };
}

/** 绣球：灌木上顶着一团团蓬松的花球 */
export function hydrangea(rng: Rng, size = 1, palette = [P.hydrangeaBlue, P.hydrangeaViolet, '#c4d4fb']): PlantGeo {
  const base = bush(rng, size, ['#3f7a4a', '#5f9a55', '#86b866']);
  const b = new GeoBuilder(['wind']);
  b.add(base.leaves, { keep: true });
  const heads = rng.int(7, 11);
  for (let i = 0; i < heads; i++) {
    const u = rng.range(0, Math.PI * 2);
    const v = rng.range(0.15, 1.2);
    const r = 0.62 * size;
    const p = V(Math.cos(u) * Math.cos(v) * r, 0.45 * size + Math.sin(v) * r * 0.85, Math.sin(u) * Math.cos(v) * r);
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
  return { leaves: b.build(), radius: base.radius };
}

// ---------------------------------------------------------------------------
// 秋日红枫：京都庭院风格层叠舒展红枫，配温泉/灯笼街/朱红桥绝美
// ---------------------------------------------------------------------------
export function mapleTree(rng: Rng, scale = 1): PlantGeo {
  const s = scale;
  const lean = 0.34 * s;
  const dirA = rng.range(0, Math.PI * 2);
  const fork = V(Math.cos(dirA) * lean, 1.48 * s, Math.sin(dirA) * lean);
  const trunkPts = [
    V(0, -0.15, 0),
    V(Math.cos(dirA) * lean * 0.14, 0.52 * s, Math.sin(dirA) * lean * 0.14),
    V(Math.cos(dirA) * lean * 0.58, 1.05 * s, Math.sin(dirA) * lean * 0.58),
    fork,
  ];
  const parts = [trunkTube(rng, trunkPts, 0.24 * s, 0.14 * s, 0.72, barkColor('#5c463d', '#7c6254'))];
  const reds = ['#b8342a', '#df5a3a', '#f6984d'];
  const lb = new GeoBuilder(['wind']);
  const mainC = fork.clone().add(V(0, 1.85 * s, 0));
  lb.add(buildCanopy(rng, mainC, { R: 2.05 * s, squash: 0.56, colors: reds, lobes: 6, clumps: 30, clumpSize: [0.15, 0.23] }), { keep: true });
  for (let i = 0; i < 3; i++) {
    const a = dirA + 0.5 + (i / 3) * Math.PI * 2 + rng.jitter(0.35);
    const len = rng.range(1.4, 1.95) * s;
    const end = fork.clone().add(V(Math.cos(a) * len, rng.range(0.75, 1.25) * s, Math.sin(a) * len));
    const mid = fork.clone().lerp(end, 0.5).add(V(0, 0.22 * s, 0));
    parts.push(taperTube([fork.clone(), mid, end], (t) => (0.13 - 0.09 * t) * s, 7, 7));
    lb.add(buildCanopy(rng, end.clone().add(V(0, 0.36 * s, 0)), { R: rng.range(1.2, 1.5) * s, squash: 0.55, colors: reds, lobes: 4, clumps: 16, clumpSize: [0.15, 0.24] }), { keep: true });
  }
  return { wood: mergeWood(parts, barkColor('#5c463d', '#7c6254')), leaves: lb.build(), radius: 2.4 * s };
}

// ---------------------------------------------------------------------------
// 金黄银杏：挺拔俊秀的暖金银杏树，通透如秋日暖阳
// ---------------------------------------------------------------------------
export function ginkgoTree(rng: Rng, scale = 1): PlantGeo {
  const s = scale;
  const h = rng.range(2.35, 2.8) * s;
  const lean = rng.range(0.08, 0.22) * s;
  const dirA = rng.range(0, Math.PI * 2);
  const top = V(Math.cos(dirA) * lean, h, Math.sin(dirA) * lean);
  const trunkPts = [
    V(0, -0.15, 0),
    V(Math.cos(dirA) * lean * 0.25, h * 0.4, Math.sin(dirA) * lean * 0.25),
    V(Math.cos(dirA) * lean * 0.65, h * 0.78, Math.sin(dirA) * lean * 0.65),
    top.clone().add(V(0, 0.65 * s, 0)),
  ];
  const parts = [trunkTube(rng, trunkPts, 0.2 * s, 0.085 * s, 0.55, barkColor('#7a6b5b', '#9d8d79'))];
  const gold = ['#d49720', '#f4c638', '#ffea7d'];
  const R = rng.range(1.72, 2.02) * s;
  const center = top.clone().add(V(0, R * 0.85, 0));
  for (let i = 0; i < 3; i++) {
    const a = dirA + (i / 3) * Math.PI * 2 + rng.jitter(0.4);
    const to = center.clone().add(V(Math.cos(a) * R * 0.46, rng.range(-0.15, 0.35) * R, Math.sin(a) * R * 0.46));
    parts.push(branchTube(top.clone().add(V(0, -0.2 * s, 0)), to, 0.075 * s, 0.028 * s, rng));
  }
  const leaves = buildCanopy(rng, center, { R, squash: 1.08, colors: gold, lobes: 8, clumps: 32, clumpSize: [0.16, 0.24] });
  return { wood: mergeWood(parts, barkColor('#7a6b5b', '#9d8d79')), leaves, radius: R * 0.92 };
}

// ---------------------------------------------------------------------------
// 垂丝紫藤树：宽伞树冠下垂落数十串如梦似幻的紫白花瀑，随风轻摆
// ---------------------------------------------------------------------------
export function wisteriaTree(rng: Rng, scale = 1): PlantGeo {
  const s = scale;
  const lean = 0.28 * s;
  const dirA = rng.range(0, Math.PI * 2);
  const fork = V(Math.cos(dirA) * lean, 1.85 * s, Math.sin(dirA) * lean);
  const trunkPts = [
    V(0, -0.15, 0),
    V(Math.cos(dirA) * lean * 0.2, 0.65 * s, Math.sin(dirA) * lean * 0.2),
    V(Math.cos(dirA) * lean * 0.68, 1.3 * s, Math.sin(dirA) * lean * 0.68),
    fork,
  ];
  const parts = [trunkTube(rng, trunkPts, 0.25 * s, 0.14 * s, 0.72, barkColor('#665146', '#846b5c'))];
  const lb = new GeoBuilder(['wind']);
  const crownY = fork.y + 1.48 * s;
  const mainC = V(fork.x, crownY, fork.z);
  const crownCols = ['#7464a8', '#b192e8', '#e5d4ff'];
  lb.add(buildCanopy(rng, mainC, { R: 2.35 * s, squash: 0.46, colors: crownCols, lobes: 6, clumps: 26, clumpSize: [0.14, 0.21] }), { keep: true });

  // 3 根伸展主枝
  for (let i = 0; i < 3; i++) {
    const a = dirA + (i / 3) * Math.PI * 2 + rng.jitter(0.35);
    const end = fork.clone().add(V(Math.cos(a) * 1.6 * s, 0.95 * s, Math.sin(a) * 1.6 * s));
    parts.push(taperTube([fork.clone(), fork.clone().lerp(end, 0.5).add(V(0, 0.24 * s, 0)), end], (t) => (0.12 - 0.08 * t) * s, 7, 7));
  }

  // 28 串自然垂落的紫藤花穗（从顶到底由深紫渐变到柔粉白）
  const cTop = new THREE.Color('#8e6fd4');
  const cMid = new THREE.Color('#c2a5f5');
  const cTip = new THREE.Color('#f7ecff');
  const tmpC = new THREE.Color();
  for (let i = 0; i < 28; i++) {
    const a = i * 2.39996 + rng.jitter(0.25);
    const rr = rng.range(0.65, 2.25) * s;
    const rx = mainC.x + Math.cos(a) * rr;
    const rz = mainC.z + Math.sin(a) * rr;
    const topY = crownY - 0.18 * s - (rr / (2.35 * s)) * 0.25 * s;
    const drop = rng.range(0.78, 1.52) * s;
    const beads = 5;
    for (let k = 0; k < beads; k++) {
      const t = k / (beads - 1);
      const rad = (0.14 - t * 0.068) * s;
      tmpC.copy(cTop).lerp(cMid, smoothstep(0, 0.55, t)).lerp(cTip, smoothstep(0.5, 1.0, t));
      lb.add(sphere(rad, 7, 5), {
        m: T(rx + rng.jitter(0.03), topY - t * drop, rz + rng.jitter(0.03), 0, 0, 0, 0.88, 1.38, 0.88),
        color: tmpC,
        attrs: { wind: 0.45 + t * 0.65 },
      });
    }
  }
  return { wood: mergeWood(parts, barkColor('#665146', '#846b5c')), leaves: lb.build(), radius: 2.45 * s };
}

// ---------------------------------------------------------------------------
// 海边椰子树：微弯细长环纹树干 + 8 片舒展长椰叶 + 青金椰子（可直接种在金色沙滩！）
// ---------------------------------------------------------------------------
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
  // 9 片向四周放射并优雅垂弧的长椰叶
  const fronds = 9;
  const cBase = new THREE.Color('#4d8e46');
  const cMid = new THREE.Color('#6db24f');
  const cTip = new THREE.Color('#a4cf62');
  const tmpC = new THREE.Color();
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + rng.jitter(0.16);
    const len = rng.range(2.05, 2.55) * s;
    const lift = rng.range(0.52, 0.88) * s;
    const segs = 6;
    for (let k = 0; k < segs; k++) {
      const t = (k + 0.4) / segs;
      const dist = t * len;
      const dy = lift * Math.sin(t * Math.PI * 0.82) - t * t * 0.95 * s;
      const fx = top.x + Math.cos(a) * dist;
      const fy = top.y + dy;
      const fz = top.z + Math.sin(a) * dist;
      const pitch = 0.55 - t * 1.15;
      const wLeaf = (0.36 * Math.sin(t * Math.PI * 0.85) + 0.08) * s;
      const lLeaf = (len / segs) * 0.95;
      tmpC.copy(cBase).lerp(cMid, smoothstep(0, 0.5, t)).lerp(cTip, smoothstep(0.45, 1.0, t));
      lb.add(sphere(1, 7, 5), {
        m: T(fx, fy, fz, 0, -a, pitch, lLeaf, 0.065 * s, wLeaf),
        color: tmpC,
        attrs: { wind: 0.35 + t * 0.65 },
      });
    }
  }
  return { wood: wb.build(), leaves: lb.build(), radius: 1.95 * s };
}

// ---------------------------------------------------------------------------
// 岚山翠竹林：5~7 根修长翠绿竹节竹竿 + 摇曳细竹叶云簇（配灯笼街与秘境温泉封神！）
// ---------------------------------------------------------------------------
export function bambooGrove(rng: Rng, scale = 1): PlantGeo {
  const s = scale;
  const wb = new GeoBuilder(['wind']);
  const lb = new GeoBuilder(['wind']);
  const stalks = rng.int(5, 7);
  const cNode = new THREE.Color('#b6d67a');
  const cStalk1 = new THREE.Color('#5a9846');
  const cStalk2 = new THREE.Color('#74b052');
  const leafCols = ['#3c7e42', '#64aa50', '#a6d46c'];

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

    // 每根竹竿中上部生出 2~3 团轻盈翠绿竹叶簇
    for (let k = 0; k < 3; k++) {
      const kt = 0.62 + k * 0.18;
      const lx = bx + Math.cos(a) * sway * kt + rng.jitter(0.32) * s;
      const ly = h * kt + rng.range(-0.1, 0.25) * s;
      const lz = bz + Math.sin(a) * sway * kt + rng.jitter(0.32) * s;
      const lc = V(lx, ly, lz);
      lb.add(buildCanopy(rng, lc, { R: rng.range(0.55, 0.85) * s, squash: 0.45, colors: leafCols, lobes: 3, clumps: 8, clumpSize: [0.2, 0.32] }), { keep: true });
    }
  }
  return { wood: wb.build(), leaves: lb.build(), radius: 1.45 * s };
}

/** 玫瑰丛：小花点缀 */
export function roseBush(rng: Rng, size = 1, colors = [P.flowerRose, P.flowerPink, '#fff3f0']): PlantGeo {
  const base = bush(rng, size, ['#355f3c', '#4e8749', '#78ad5d']);
  const b = new GeoBuilder(['wind']);
  b.add(base.leaves, { keep: true });
  const n = rng.int(14, 22);
  const col = rng.pick(colors);
  for (let i = 0; i < n; i++) {
    const u = rng.range(0, Math.PI * 2);
    const v = rng.range(-0.1, 1.2);
    const r = 0.64 * size;
    const p = V(Math.cos(u) * Math.cos(v) * r, 0.45 * size + Math.sin(v) * r * 0.85, Math.sin(u) * Math.cos(v) * r);
    const c = new THREE.Color(col).offsetHSL(rng.jitter(0.015), 0, rng.jitter(0.06));
    b.add(blob(rng.range(0.07, 0.1) * size, { detail: 1, amp: 0.25, freq: 3, seed: rng.range(0, 99) }), {
      m: T(p.x, p.y, p.z),
      color: c,
      attrs: { wind: 0.4 },
    });
  }
  return { leaves: b.build(), radius: base.radius };
}
