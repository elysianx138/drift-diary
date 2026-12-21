import * as THREE from 'three';
import { cyl, sphere, lathe, extrude, T, vary, taperTube } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { Kit, SHINGLE_SIZE, type ShingleKind } from './kit';
import { stripeGeometry } from './props';

// ---------------------------------------------------------------------------
// 原咖啡馆的零件：圆锥屋顶、弯月尖顶、条纹遮阳篷（房块开的咖啡馆用遮阳篷）。
// ---------------------------------------------------------------------------


const PI = Math.PI;

/** 圆锥屋顶：一圈圈逐渐缩小的鱼鳞瓦 */
export function coneRoof(kit: Kit, rng: Rng, cx: number, cz: number, y0: number, r: number, h: number, kind: ShingleKind, color: string): void {
  const S = SHINGLE_SIZE[kind];
  const slant = Math.hypot(r, h);
  const sa = h / slant;
  const ca = r / slant;
  // 底层锥面
  kit.roof.add(lathe([[r - 0.02, -0.06], [r, 0], [0.02, h - 0.02], [0, h]], 40), { m: T(cx, y0, cz), color: '#3c5f63' });
  kit.roof.add(cyl(r, r, 0.08, 40), { m: T(cx, y0 - 0.06, cz), color: '#3c5f63' });
  const base = new THREE.Color(color);
  const dark = base.clone().multiplyScalar(0.8);
  const kick = new THREE.Matrix4().makeRotationX(-0.12);
  // 顶部 18% 用一顶光滑的金属尖帽收口，避免瓦片在尖端挤成一团
  const capV = slant * 0.8;
  const capR = r * (1 - capV / slant);
  kit.metal.add(lathe([[capR + 0.03, 0], [capR + 0.035, 0.05], [0.02, slant * sa - capV * sa - 0.02], [0, slant * sa - capV * sa]], 28), {
    m: T(cx, y0 + capV * sa, cz),
    color: '#3f7479',
  });
  kit.metal.add(cyl(capR + 0.05, capR + 0.05, 0.06, 28), { m: T(cx, y0 + capV * sa + 0.01, cz), color: P.gold });
  let j = 0;
  for (let v = -0.04; v < capV - 0.12; v += S.step * 0.95, j++) {
    const vTop = v + S.h;
    const rv = r * (1 - Math.min(vTop, slant) / slant);
    const rb = r * (1 - Math.max(v, 0) / slant);
    const rm = (rv + rb) / 2;
    const n = Math.max(5, Math.round((2 * PI * rm) / S.w));
    const sw = (2 * PI * rm) / n / S.w;
    for (let i = 0; i < n; i++) {
      const phi = ((i + (j % 2) * 0.5) / n) * PI * 2;
      const c = Math.cos(phi);
      const s = Math.sin(phi);
      const X = new THREE.Vector3(s, 0, -c);
      const V = new THREE.Vector3(-ca * c, sa, -ca * s);
      const N = new THREE.Vector3().crossVectors(X, V);
      const top = Math.min(vTop, slant - 0.05);
      const rr = r * (1 - top / slant);
      const p = new THREE.Vector3(cx + c * rr, y0 + top * sa, cz + s * rr).addScaledVector(N, 0.012 + j * 0.0008);
      const m = new THREE.Matrix4()
        .makeBasis(X, V, N)
        .setPosition(p)
        .multiply(kick)
        .multiply(new THREE.Matrix4().makeScale(Math.min(1.25, sw * 1.05), 1, 1));
      const col = vary(base, rng, 0.05, 0.05, 0.012).lerp(dark, Math.max(0, 0.25 - j * 0.03));
      kit.addShingle(kind, m, col);
    }
  }
}

/** 弯月尖顶 */
export function moonFinial(kit: Kit, x: number, y: number, z: number): void {
  kit.metal.add(lathe([[0, 0], [0.12, 0], [0.1, 0.06], [0.04, 0.12], [0.03, 0.3], [0, 0.3]], 16), { m: T(x, y, z), color: P.gold });
  kit.metal.add(sphere(0.09, 16, 12), { m: T(x, y + 0.36, z), color: P.gold });
  kit.metal.add(cyl(0.014, 0.014, 0.5, 6), { m: T(x, y + 0.65, z), color: P.gold });
  const moon = new THREE.Shape();
  moon.absarc(0, 0, 0.26, PI * 0.15, PI * 1.85, false);
  moon.absarc(0.12, 0.0, 0.2, PI * 1.62, PI * 0.38, true);
  const g = extrude(moon, 0.04, 0.012, 2, 24);
  kit.metal.add(g, { m: T(x, y + 1.05, z, 0, PI / 4, 0.4), color: '#f2cf72' });
  kit.metal.add(sphere(0.05, 10, 8), { m: T(x, y + 0.92, z), color: P.gold });
}

/** 条纹遮阳篷：微微下垂的布面 + 波浪下摆 + 两侧三角（房块临街开的咖啡馆也用它） */
export function awning(kit: Kit, x0: number, x1: number, yTop: number, z0: number, depth: number, drop: number, cols: [string, string]): void {
  const stripe = 0.24;
  const pick = (cx: number) => (Math.floor((cx - x0) / stripe) % 2 === 0 ? cols[0] : cols[1]);
  const nx = Math.max(2, Math.round((x1 - x0) / 0.06));
  const nv = 10;
  const pos: number[] = [];
  const P3 = (u: number, v: number) => {
    const x = x0 + (x1 - x0) * u;
    const z = z0 + depth * v;
    const y = yTop - drop * v - Math.sin(v * PI) * 0.05;
    return [x, y, z];
  };
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nv; k++) {
      const a = P3(i / nx, k / nv);
      const b = P3((i + 1) / nx, k / nv);
      const c = P3((i + 1) / nx, (k + 1) / nv);
      const d = P3(i / nx, (k + 1) / nv);
      pos.push(...a, ...d, ...c, ...a, ...c, ...b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  kit.canvas.add(stripeGeometry(g, (cx) => pick(cx)), { keep: true });
  // 下摆：每道条纹一片圆弧
  const yEdge = yTop - drop;
  const zEdge = z0 + depth;
  for (let x = x0; x < x1 - 0.01; x += stripe) {
    const w = Math.min(stripe, x1 - x);
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(w, 0);
    s.lineTo(w, -0.16);
    s.absarc(w / 2, -0.16, w / 2, 0, -PI, true);
    s.lineTo(0, 0);
    const sg = new THREE.ShapeGeometry(s, 10);
    kit.canvas.add(sg, { m: T(x, yEdge + 0.005, zEdge), color: pick(x + w / 2) });
  }
  // 侧面三角
  for (const xs of [x0, x1]) {
    const tri = new THREE.Shape();
    tri.moveTo(0, 0);
    tri.lineTo(-depth, -drop);
    tri.lineTo(0, -drop);
    tri.lineTo(0, 0);
    const tg = new THREE.ShapeGeometry(tri);
    kit.canvas.add(tg, { m: T(xs, yTop, z0, 0, PI / 2, 0), color: cols[1] });
  }
  // 铁杆
  for (const xs of [x0 + 0.05, (x0 + x1) / 2, x1 - 0.05]) {
    const a = new THREE.Vector3(xs, yTop - drop - 0.85, z0 + 0.02);
    const b = new THREE.Vector3(xs, yTop - drop + 0.02, zEdge - 0.04);
    kit.metal.add(taperTube([a, a.clone().lerp(b, 0.5), b], () => 0.012, 5, 4), { color: P.iron });
  }
  kit.metal.add(cyl(0.02, 0.02, x1 - x0, 8), { m: T((x0 + x1) / 2, yEdge, zEdge, 0, 0, PI / 2), color: P.iron });
}
