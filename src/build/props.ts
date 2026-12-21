import * as THREE from 'three';
import { GeoBuilder, rbox, cyl, sphere, lathe, extrude, T, mul, vary, catenary, taperTube, blob } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { Kit } from './kit';

// ---------------------------------------------------------------------------
// 小道具：桌椅、阳伞、杯子、灯串、灯柱、长椅、木栅栏、黑板菜单……
// 全部写进 Kit 的各个材质桶。
// ---------------------------------------------------------------------------

const PI = Math.PI;

/** 按三角形重心给非索引几何上色（条纹布料用，避免条纹边界被插值成渐变） */
export function stripeGeometry(
  g: THREE.BufferGeometry,
  pick: (cx: number, cy: number, cz: number) => THREE.ColorRepresentation,
): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const pos = ng.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    c.set(pick(cx, cy, cz));
    for (let k = 0; k < 3; k++) {
      cols[(i + k) * 3] = c.r;
      cols[(i + k) * 3 + 1] = c.g;
      cols[(i + k) * 3 + 2] = c.b;
    }
  }
  ng.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  if (!ng.attributes.normal) ng.computeVertexNormals();
  return ng;
}

// ---------------------------------------------------------------------------
// 小圆桌与小酒馆椅
// ---------------------------------------------------------------------------
export function bistroTable(kit: Kit, rng: Rng, x: number, y: number, z: number, top = '#f6f1e7'): void {
  kit.metal.add(lathe([[0, 0], [0.24, 0], [0.24, 0.025], [0.06, 0.06], [0.03, 0.1], [0.0, 0.1]], 20), { m: T(x, y, z), color: P.iron });
  kit.metal.add(cyl(0.025, 0.03, 0.62, 10), { m: T(x, y + 0.4, z), color: P.iron });
  kit.wood.add(lathe([[0, 0], [0.4, 0], [0.42, 0.015], [0.42, 0.035], [0.4, 0.05], [0, 0.05]], 28), { m: T(x, y + 0.7, z), color: top });
}

export function bistroChair(kit: Kit, rng: Rng, x: number, y: number, z: number, faceY: number, seat = '#c99b62'): void {
  const M0 = T(x, y, z, 0, faceY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  const sh = 0.46;
  // 椅面
  kit.wood.add(cyl(0.2, 0.2, 0.045, 18), { m: at(T(0, sh, 0)), color: vary(seat, rng, 0.03, 0.03, 0) });
  // 四条略外撇的腿
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + (i * PI) / 2;
    const top = new THREE.Vector3(Math.cos(a) * 0.14, sh, Math.sin(a) * 0.14);
    const bot = new THREE.Vector3(Math.cos(a) * 0.19, 0, Math.sin(a) * 0.19);
    kit.metal.add(taperTube([bot, bot.clone().lerp(top, 0.5), top], () => 0.012, 5, 2, false), { m: at(new THREE.Matrix4()), color: P.iron });
  }
  // 靠背：一道弧形 + 两根立柱
  const back = new THREE.TorusGeometry(0.17, 0.016, 6, 16, PI * 0.9);
  kit.metal.add(back, { m: at(T(0, sh + 0.38, 0, PI / 2, PI + PI * 0.05, 0)), color: P.iron });
  for (const s of [-1, 1]) {
    kit.metal.add(cyl(0.012, 0.012, 0.4, 5), { m: at(T(s * 0.13, sh + 0.2, -0.12)), color: P.iron });
  }
  kit.metal.add(rbox(0.26, 0.08, 0.015, 0.006), { m: at(T(0, sh + 0.28, -0.155)), color: P.iron });
}

/** 咖啡杯 + 小碟 */
export function cup(kit: Kit, x: number, y: number, z: number, rot = 0): void {
  kit.wood.add(lathe([[0, 0], [0.06, 0], [0.065, 0.008], [0.03, 0.012], [0, 0.012]], 16), { m: T(x, y, z), color: '#fffaf2' });
  kit.wood.add(lathe([[0, 0], [0.025, 0], [0.035, 0.01], [0.04, 0.05], [0.036, 0.052], [0.03, 0.012], [0, 0.012]], 14), { m: T(x, y + 0.01, z), color: '#fffaf2' });
  kit.wood.add(cyl(0.031, 0.031, 0.005, 12), { m: T(x, y + 0.052, z), color: '#7a4a2e' });
  kit.wood.add(new THREE.TorusGeometry(0.014, 0.004, 5, 10, PI * 1.3), { m: T(x + Math.cos(rot) * 0.04, y + 0.035, z + Math.sin(rot) * 0.04, 0, -rot, PI * 0.35), color: '#fffaf2' });
}

/** 小花瓶 */
export function vase(kit: Kit, rng: Rng, x: number, y: number, z: number, color: string): void {
  kit.wood.add(lathe([[0, 0], [0.03, 0], [0.04, 0.04], [0.02, 0.09], [0.022, 0.1], [0, 0.1]], 12), { m: T(x, y, z), color: '#bfe0e8' });
  for (let i = 0; i < 3; i++) {
    kit.flowers.add(sphere(0.022, 8, 6), { m: T(x + rng.jitter(0.03), y + 0.13 + rng.range(0, 0.03), z + rng.jitter(0.03)), color });
  }
  kit.leaves.add(blob(0.03, { detail: 1, amp: 0.3, freq: 3, seed: rng.range(0, 99) }), { m: T(x, y + 0.1, z), color: '#5f9a4c', attrs: { wind: 0.05 } });
}

// ---------------------------------------------------------------------------
// 条纹阳伞
// ---------------------------------------------------------------------------
export function parasol(kit: Kit, rng: Rng, x: number, y: number, z: number, cols: [string, string] = [P.awningA, P.awningB], r = 1.15): void {
  kit.wood.add(cyl(0.03, 0.03, 2.3, 8), { m: T(x, y + 1.15, z), color: P.woodLight });
  const segs = 12;
  const canopy = new THREE.CylinderGeometry(0.04, r, 0.42, segs, 3, true);
  const sc = stripeGeometry(canopy, (cx, _cy, cz) => {
    const a = Math.atan2(cz, cx) + PI;
    return Math.floor((a / (PI * 2)) * segs + 0.5) % 2 === 0 ? cols[0] : cols[1];
  });
  kit.canvas.add(sc, { m: T(x, y + 2.25, z), keep: true });
  // 下摆的花边
  for (let i = 0; i < segs; i++) {
    const a = ((i + 0.5) / segs) * PI * 2;
    const flap = new THREE.Shape();
    const w = ((2 * PI * r) / segs) * 0.5;
    flap.moveTo(-w, 0);
    flap.lineTo(w, 0);
    flap.lineTo(w, -0.06);
    flap.absarc(0, -0.06, w, 0, -PI, true);
    flap.lineTo(-w, 0);
    const g = new THREE.ShapeGeometry(flap, 8);
    kit.canvas.add(g, {
      m: T(x + Math.cos(a) * r * 0.985, y + 2.04, z + Math.sin(a) * r * 0.985, 0, PI / 2 - a, 0),
      color: i % 2 === 0 ? cols[1] : cols[0],
    });
  }
  kit.wood.add(sphere(0.05, 10, 8), { m: T(x, y + 2.5, z), color: P.woodLight });
}

// ---------------------------------------------------------------------------
// 灯串：悬链线电线 + 一串小暖灯泡
// ---------------------------------------------------------------------------
export function stringLights(kit: Kit, a: THREE.Vector3, b: THREE.Vector3, sag = 0.35, spacing = 0.32, lightEvery = 0): void {
  const pts = catenary(a, b, sag, 24);
  kit.metal.add(taperTube(pts, () => 0.008, 4, 24, false), { color: '#3a3533' });
  const curve = new THREE.CatmullRomCurve3(pts);
  const len = curve.getLength();
  const n = Math.max(2, Math.floor(len / spacing));
  for (let i = 1; i < n; i++) {
    const p = curve.getPointAt(i / n);
    kit.metal.add(cyl(0.012, 0.012, 0.04, 6), { m: T(p.x, p.y - 0.02, p.z), color: '#3a3533' });
    kit.bulb.add(sphere(0.032, 10, 8), { m: T(p.x, p.y - 0.065, p.z, 0, 0, 0, 1, 1.25, 1), color: i % 5 === 2 ? '#ffd9a8' : P.lampGlow });
  }
  if (lightEvery > 0) {
    for (let t = 0.25; t < 1; t += lightEvery) {
      const p = curve.getPointAt(t);
      kit.lights.push({ pos: p.clone().add(new THREE.Vector3(0, -0.2, 0)), color: P.lampGlow, intensity: 0.6, distance: 5 });
    }
  }
}

// ---------------------------------------------------------------------------
// 灯柱、长椅、黑板、木箱
// ---------------------------------------------------------------------------
export function lampPost(kit: Kit, rng: Rng, x: number, y: number, z: number, h = 2.3): void {
  kit.stone.add(rbox(0.3, 0.16, 0.3, 0.04), { m: T(x, y + 0.04, z), color: vary(P.stone, rng, 0.04, 0.03, 0) });
  kit.metal.add(lathe([[0, 0], [0.09, 0], [0.09, 0.05], [0.05, 0.12], [0.04, 0.3], [0, 0.3]], 12), { m: T(x, y + 0.1, z), color: P.iron });
  kit.metal.add(cyl(0.032, 0.04, h - 0.4, 8), { m: T(x, y + 0.4 + (h - 0.4) / 2, z), color: P.iron });
  // 灯头
  const ty = y + h;
  kit.metal.add(cyl(0.11, 0.08, 0.06, 6), { m: T(x, ty, z), color: P.iron });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    kit.metal.add(rbox(0.016, 0.3, 0.016, 0.005), { m: T(x + Math.cos(a) * 0.115, ty + 0.18, z + Math.sin(a) * 0.115, 0, 0, Math.cos(a) * 0.12), color: P.iron });
  }
  kit.bulb.add(cyl(0.1, 0.085, 0.28, 6), { m: T(x, ty + 0.18, z), color: P.lampGlow });
  kit.metal.add(cyl(0.0, 0.17, 0.14, 6), { m: T(x, ty + 0.39, z), color: P.iron });
  kit.metal.add(sphere(0.035, 8, 6), { m: T(x, ty + 0.48, z), color: P.iron });
  kit.lights.push({ pos: new THREE.Vector3(x, ty + 0.15, z), color: P.lampGlow, intensity: 1.4, distance: 7.5 });
}

/** 乡村木灯柱：粗木立柱 + 斜撑挑臂 + 吊着的暖色铁艺灯笼（+z 朝向路面） */
export function rusticLampPost(kit: Kit, rng: Rng, x: number, y: number, z: number, rotY: number, h = 2.25): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  const wood = vary(P.wood, rng, 0.04, 0.03, 0);
  kit.stone.add(rbox(0.28, 0.14, 0.28, 0.04), { m: at(T(0, 0.04, 0)), color: vary(P.stoneWarm, rng, 0.04, 0.03, 0) });
  kit.wood.add(rbox(0.11, h, 0.11, 0.02), { m: at(T(0, h / 2, 0)), color: wood });
  // 横梁与斜撑
  kit.wood.add(rbox(0.09, 0.09, 0.62, 0.015), { m: at(T(0, h - 0.12, 0.24)), color: wood });
  kit.wood.add(rbox(0.07, 0.07, 0.38, 0.012), { m: at(T(0, h - 0.32, 0.16, -PI / 4, 0, 0)), color: vary(P.woodDark, rng, 0.03, 0.02, 0) });
  // 吊灯
  const lz = 0.46;
  const ly = h - 0.38;
  kit.metal.add(cyl(0.01, 0.01, 0.18, 5), { m: at(T(0, ly + 0.16, lz)), color: P.iron });
  kit.metal.add(cyl(0.02, 0.14, 0.09, 6), { m: at(T(0, ly + 0.08, lz)), color: P.iron });
  kit.bulb.add(cyl(0.085, 0.07, 0.2, 6), { m: at(T(0, ly - 0.06, lz)), color: '#ffcb7a' });
  kit.metal.add(cyl(0.075, 0.06, 0.04, 6), { m: at(T(0, ly - 0.17, lz)), color: P.iron });
  const lp = new THREE.Vector3(0, ly, lz).applyMatrix4(M0);
  kit.lights.push({ pos: lp, color: '#ffcb7a', intensity: 1.35, distance: 7.2 });
}

/** 现代弯臂路灯：细长弧形深灰灯杆 + 柔和暖白灯头（+z 朝向路面） */
export function modernLampPost(kit: Kit, rng: Rng, x: number, y: number, z: number, rotY: number, h = 2.85): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  const col = '#4a4e57';
  kit.stone.add(cyl(0.14, 0.17, 0.14, 10), { m: at(T(0, 0.06, 0)), color: vary('#cfc9be', rng, 0.02, 0.02, 0) });
  const pts = [
    new THREE.Vector3(0, 0.1, 0),
    new THREE.Vector3(0, h * 0.55, 0),
    new THREE.Vector3(0, h * 0.9, 0.06),
    new THREE.Vector3(0, h, 0.32),
    new THREE.Vector3(0, h - 0.04, 0.68),
  ];
  kit.metal.add(taperTube(pts, (t) => 0.046 * (1 - t * 0.45), 7, 14, false), { m: at(new THREE.Matrix4()), color: col });
  // 扁平柔和灯罩 + 略探出的暖光灯碗（高机位俯视也能看到柔和亮光）
  kit.metal.add(rbox(0.2, 0.05, 0.34, 0.02), { m: at(T(0, h - 0.03, 0.78, 0.08, 0, 0)), color: col });
  kit.bulb.add(rbox(0.17, 0.075, 0.29, 0.025), { m: at(T(0, h - 0.075, 0.78, 0.08, 0, 0)), color: '#ffefc4' });
  const lp = new THREE.Vector3(0, h - 0.12, 0.78).applyMatrix4(M0);
  kit.lights.push({ pos: lp, color: '#ffe8b8', intensity: 1.5, distance: 8.5 });
}

/** 矮木桩灯（木栈道用） */
export function bollardLamp(kit: Kit, rng: Rng, x: number, y: number, z: number, h = 0.78): void {
  kit.wood.add(rbox(0.13, h, 0.13, 0.02), { m: T(x, y + h / 2, z), color: vary(P.wood, rng, 0.04, 0.03, 0) });
  kit.bulb.add(rbox(0.1, 0.13, 0.1, 0.015), { m: T(x, y + h + 0.065, z), color: P.lampGlow });
  kit.metal.add(rbox(0.15, 0.04, 0.15, 0.012), { m: T(x, y + h + 0.145, z), color: P.iron });
  kit.lights.push({ pos: new THREE.Vector3(x, y + h + 0.07, z), color: P.lampGlow, intensity: 0.95, distance: 5.0 });
}

/** 乡村矮木栅栏一小段（沿 +x 方向） */
export function rusticFence(kit: Kit, rng: Rng, x: number, y: number, z: number, rotY: number, len = 1.8): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  const wood = vary(P.woodLight, rng, 0.05, 0.04, 0);
  for (const s of [-1, 1]) {
    kit.wood.add(rbox(0.085, 0.72, 0.085, 0.018), { m: at(T(s * (len / 2), 0.34, 0, rng.jitter(0.04), 0, rng.jitter(0.04))), color: wood });
  }
  for (const ry of [0.28, 0.56]) {
    kit.wood.add(rbox(len + 0.12, 0.065, 0.04, 0.012), { m: at(T(0, ry, 0.045)), color: vary(P.woodLight, rng, 0.04, 0.03, 0) });
  }
}

/** 乡村指路木牌（交叉路口氛围感点缀） */
export function signPost(kit: Kit, rng: Rng, x: number, y: number, z: number, rotY: number): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  kit.wood.add(cyl(0.045, 0.055, 1.55, 7), { m: at(T(0, 0.75, 0)), color: vary(P.wood, rng, 0.04, 0.03, 0) });
  kit.wood.add(rbox(0.56, 0.14, 0.032, 0.01), { m: at(T(0.14, 1.32, 0.04, 0, 0.25, 0.03)), color: P.woodLight });
  kit.wood.add(rbox(0.48, 0.13, 0.032, 0.01), { m: at(T(-0.12, 1.12, -0.04, 0, -0.45, -0.03)), color: P.plasterCream });
}

/** 路边小花坛（石板路 / 现代道路用） */
export function roadPlanter(kit: Kit, rng: Rng, x: number, y: number, z: number, rotY: number, modern = false): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  if (modern) {
    kit.stone.add(rbox(0.84, 0.36, 0.42, 0.04), { m: at(T(0, 0.18, 0)), color: '#e6e0d4' });
  } else {
    kit.wood.add(rbox(0.76, 0.34, 0.38, 0.04), { m: at(T(0, 0.17, 0)), color: P.terracottaPot });
  }
  const cols = [P.flowerPink, P.flowerYellow, P.flowerLavender, P.flowerWhite, P.flowerCoral];
  const main = rng.pick(cols);
  for (let i = 0; i < 6; i++) {
    const lx = (i - 2.5) * 0.12 + rng.jitter(0.03);
    const lz = rng.jitter(0.09);
    kit.leaves.add(blob(0.11, { detail: 1, amp: 0.25, freq: 3, seed: rng.range(0, 99) }), {
      m: at(T(lx, 0.41, lz)),
      color: vary(P.leaf2, rng, 0.03, 0.03, 0),
      attrs: { wind: 0.12 },
    });
    kit.flowers.add(sphere(0.055, 7, 5), {
      m: at(T(lx + rng.jitter(0.03), 0.5 + rng.range(0, 0.05), lz + rng.jitter(0.03))),
      color: rng.chance(0.3) ? rng.pick(cols) : main,
    });
  }
}

/** 迷你公交站牌（现代道路氛围感点缀） */
export function busStopSign(kit: Kit, rng: Rng, x: number, y: number, z: number, rotY: number): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  kit.stone.add(cyl(0.14, 0.16, 0.12, 10), { m: at(T(0, 0.06, 0)), color: '#d8d2c6' });
  kit.metal.add(cyl(0.025, 0.028, 1.9, 8), { m: at(T(0, 1.0, 0)), color: '#4a4e57' });
  // 奶油色圆牌 + 青绿边框
  kit.wood.add(cyl(0.24, 0.24, 0.045, 16), { m: at(T(0, 1.96, 0, PI / 2, 0, 0)), color: P.roofTeal });
  kit.wood.add(cyl(0.19, 0.19, 0.055, 16), { m: at(T(0, 1.96, 0, PI / 2, 0, 0)), color: P.plasterCream });
  kit.wood.add(rbox(0.22, 0.34, 0.035, 0.01), { m: at(T(0, 1.46, 0.02)), color: vary(P.plasterWarm, rng, 0.02, 0.02, 0) });
}

export function bench(kit: Kit, rng: Rng, x: number, y: number, z: number, rotY: number, len = 1.5): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  const wood = P.woodLight;
  for (let i = 0; i < 3; i++) {
    kit.wood.add(rbox(len, 0.045, 0.11, 0.015), { m: at(T(0, 0.44, -0.12 + i * 0.125)), color: vary(wood, rng, 0.04, 0.03, 0) });
  }
  for (let i = 0; i < 2; i++) {
    kit.wood.add(rbox(len, 0.1, 0.035, 0.012), { m: at(T(0, 0.68 + i * 0.16, -0.24, -0.18, 0, 0)), color: vary(wood, rng, 0.04, 0.03, 0) });
  }
  for (const s of [-1, 1]) {
    const lx = s * (len / 2 - 0.12);
    kit.metal.add(rbox(0.05, 0.44, 0.05, 0.01), { m: at(T(lx, 0.22, 0.12)), color: P.iron });
    kit.metal.add(rbox(0.05, 0.92, 0.05, 0.01), { m: at(T(lx, 0.46, -0.24, -0.1, 0, 0)), color: P.iron });
    kit.metal.add(rbox(0.04, 0.04, 0.4, 0.01), { m: at(T(lx, 0.4, -0.05)), color: P.iron });
    // 扶手
    kit.metal.add(taperTube([new THREE.Vector3(lx, 0.44, 0.14), new THREE.Vector3(lx, 0.66, 0.1), new THREE.Vector3(lx, 0.66, -0.2)], () => 0.018, 5, 8), { m: at(new THREE.Matrix4()), color: P.iron });
  }
}

export function crate(kit: Kit, rng: Rng, x: number, y: number, z: number, rotY: number, s = 0.45, fill?: string): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  const c = vary(P.woodLight, rng, 0.05, 0.04, 0.01);
  for (const side of [-1, 1]) {
    kit.wood.add(rbox(s, s * 0.7, 0.03, 0.01), { m: at(T(0, s * 0.35, side * (s / 2 - 0.015))), color: c });
    kit.wood.add(rbox(0.03, s * 0.7, s, 0.01), { m: at(T(side * (s / 2 - 0.015), s * 0.35, 0)), color: c });
  }
  kit.wood.add(rbox(s - 0.04, 0.02, s - 0.04, 0.005), { m: at(T(0, 0.03, 0)), color: c });
  if (fill) {
    for (let i = 0; i < 9; i++) {
      kit.flowers.add(sphere(0.06, 10, 8), { m: at(T(rng.jitter(s * 0.32), s * 0.62 + rng.range(0, 0.04), rng.jitter(s * 0.32))), color: vary(fill, rng, 0.05, 0.04, 0.01) });
    }
  }
}

export function chalkboard(kit: Kit, x: number, y: number, z: number, rotY: number, tex: THREE.Texture): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  for (const s of [-1, 1]) {
    const tilt = s * 0.2;
    kit.wood.add(rbox(0.62, 0.95, 0.04, 0.02), { m: at(T(0, 0.46, s * 0.1, tilt, 0, 0)), color: P.woodLight });
  }
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.8), mat);
  board.applyMatrix4(at(T(0, 0.47, 0.125, 0.2, 0, 0)));
  board.castShadow = true;
  board.receiveShadow = true;
  kit.extras.push(board);
}

// ---------------------------------------------------------------------------
// 画布贴图：招牌、黑板菜单
// ---------------------------------------------------------------------------
export function signTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 400;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f7efe0';
  roundRect(g, 8, 8, 496, 384, 46);
  g.fill();
  g.lineWidth = 14;
  g.strokeStyle = '#4f8d93';
  roundRect(g, 22, 22, 468, 356, 36);
  g.stroke();
  // 月亮
  g.fillStyle = '#e8b85a';
  g.beginPath();
  g.arc(256, 128, 58, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f7efe0';
  g.beginPath();
  g.arc(282, 112, 52, 0, Math.PI * 2);
  g.fill();
  // 咖啡杯
  g.fillStyle = '#7a4a2e';
  g.beginPath();
  g.moveTo(236, 150);
  g.lineTo(276, 150);
  g.lineTo(270, 186);
  g.lineTo(242, 186);
  g.closePath();
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = '#7a4a2e';
  g.beginPath();
  g.arc(279, 164, 10, -1.2, 1.2);
  g.stroke();
  g.fillStyle = '#3d3a4a';
  g.textAlign = 'center';
  g.font = '600 82px "Noto Serif SC","Songti SC","STSong","SimSun",serif';
  g.fillText('月光咖啡', 256, 290);
  g.font = '600 34px Georgia, "Times New Roman", serif';
  g.fillStyle = '#4f8d93';
  g.fillText('M O O N   C A F É', 256, 348);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function menuTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 480;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2f3b37';
  g.fillRect(0, 0, 320, 480);
  g.strokeStyle = 'rgba(255,255,255,0.08)';
  for (let i = 0; i < 40; i++) {
    g.beginPath();
    g.moveTo(Math.random() * 320, Math.random() * 480);
    g.lineTo(Math.random() * 320, Math.random() * 480);
    g.stroke();
  }
  g.fillStyle = '#f6f1e4';
  g.textAlign = 'center';
  g.font = '600 46px "Noto Serif SC","Songti SC","SimSun",serif';
  g.fillText('今日', 160, 78);
  g.font = '28px "Noto Serif SC","Songti SC","SimSun",serif';
  const lines = ['月光拿铁', '樱花可颂', '海盐奶油', '热可可'];
  lines.forEach((l, i) => g.fillText(l, 160, 150 + i * 60));
  g.fillStyle = '#f2b6c6';
  g.font = '40px serif';
  g.fillText('♡', 160, 420);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export { GeoBuilder, extrude };
