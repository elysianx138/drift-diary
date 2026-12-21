// 占地形状：建筑、树、池塘在地面上占多大的地方。
// 局部坐标与 siteToWorld / three 的 rotation.y 一致：world = (x + lx·c + lz·s, z − lx·s + lz·c)。

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export type Shape =
  | { t: 'rect'; x0: number; z0: number; x1: number; z1: number }
  | { t: 'circle'; x: number; z: number; r: number }
  | { t: 'ellipse'; rx: number; rz: number };

export interface Pose {
  x: number;
  z: number;
  rot: number;
}

export function toLocal(p: Pose, wx: number, wz: number): [number, number] {
  const dx = wx - p.x;
  const dz = wz - p.z;
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  return [dx * c - dz * s, dx * s + dz * c];
}

export function toWorld(p: Pose, lx: number, lz: number): [number, number] {
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  return [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
}

function shapeSDF(sh: Shape, lx: number, lz: number): number {
  if (sh.t === 'rect') {
    const cx = (sh.x0 + sh.x1) / 2;
    const cz = (sh.z0 + sh.z1) / 2;
    const qx = Math.abs(lx - cx) - (sh.x1 - sh.x0) / 2;
    const qz = Math.abs(lz - cz) - (sh.z1 - sh.z0) / 2;
    return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
  }
  if (sh.t === 'circle') return Math.hypot(lx - sh.x, lz - sh.z) - sh.r;
  return (Math.hypot(lx / sh.rx, lz / sh.rz) - 1) * Math.min(sh.rx, sh.rz);
}

/** 世界坐标点到一组形状的有符号距离（外部为正） */
export function footprintSDF(p: Pose, shapes: Shape[], wx: number, wz: number): number {
  const [lx, lz] = toLocal(p, wx, wz);
  let d = Infinity;
  for (const sh of shapes) d = Math.min(d, shapeSDF(sh, lx, lz));
  return d;
}

/** 形状边界上的采样点（世界坐标），外加各形状中心 */
export function footprintSamples(p: Pose, shapes: Shape[], spacing = 0.35): [number, number][] {
  const out: [number, number][] = [];
  const push = (lx: number, lz: number) => out.push(toWorld(p, lx, lz));
  for (const sh of shapes) {
    if (sh.t === 'rect') {
      const w = sh.x1 - sh.x0;
      const d = sh.z1 - sh.z0;
      const nx = Math.max(1, Math.ceil(w / spacing));
      const nz = Math.max(1, Math.ceil(d / spacing));
      for (let i = 0; i <= nx; i++) {
        push(sh.x0 + (w * i) / nx, sh.z0);
        push(sh.x0 + (w * i) / nx, sh.z1);
      }
      for (let j = 1; j < nz; j++) {
        push(sh.x0, sh.z0 + (d * j) / nz);
        push(sh.x1, sh.z0 + (d * j) / nz);
      }
      push((sh.x0 + sh.x1) / 2, (sh.z0 + sh.z1) / 2);
    } else if (sh.t === 'circle') {
      const n = Math.max(8, Math.ceil((2 * Math.PI * sh.r) / spacing));
      for (let i = 0; i < n; i++) push(sh.x + Math.cos((i / n) * Math.PI * 2) * sh.r, sh.z + Math.sin((i / n) * Math.PI * 2) * sh.r);
      push(sh.x, sh.z);
    } else {
      const n = Math.max(12, Math.ceil((2 * Math.PI * Math.max(sh.rx, sh.rz)) / spacing));
      for (let i = 0; i < n; i++) push(Math.cos((i / n) * Math.PI * 2) * sh.rx, Math.sin((i / n) * Math.PI * 2) * sh.rz);
      push(0, 0);
    }
  }
  return out;
}

/** 内部网格采样（判断地形起伏、是否在陆地上） */
export function footprintGrid(p: Pose, shapes: Shape[], spacing = 0.6): [number, number][] {
  const out: [number, number][] = [];
  for (const sh of shapes) {
    if (sh.t === 'rect') {
      for (let lx = sh.x0; lx <= sh.x1 + 1e-6; lx += Math.min(spacing, sh.x1 - sh.x0)) {
        for (let lz = sh.z0; lz <= sh.z1 + 1e-6; lz += Math.min(spacing, sh.z1 - sh.z0)) out.push(toWorld(p, lx, lz));
      }
    } else {
      const rx = sh.t === 'circle' ? sh.r : sh.rx;
      const rz = sh.t === 'circle' ? sh.r : sh.rz;
      const cx = sh.t === 'circle' ? sh.x : 0;
      const cz = sh.t === 'circle' ? sh.z : 0;
      for (let lx = -rx; lx <= rx + 1e-6; lx += spacing) {
        for (let lz = -rz; lz <= rz + 1e-6; lz += spacing) {
          if ((lx / rx) ** 2 + (lz / rz) ** 2 <= 1.0001) out.push(toWorld(p, cx + lx, cz + lz));
        }
      }
      out.push(toWorld(p, cx, cz));
    }
  }
  return out;
}

/** 世界坐标下的外接矩形 */
export function footprintAABB(p: Pose, shapes: Shape[], pad = 0): Rect {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  const add = (lx: number, lz: number) => {
    const [x, z] = toWorld(p, lx, lz);
    x0 = Math.min(x0, x);
    z0 = Math.min(z0, z);
    x1 = Math.max(x1, x);
    z1 = Math.max(z1, z);
  };
  for (const sh of shapes) {
    if (sh.t === 'rect') {
      add(sh.x0, sh.z0);
      add(sh.x1, sh.z0);
      add(sh.x0, sh.z1);
      add(sh.x1, sh.z1);
    } else {
      const rx = sh.t === 'circle' ? sh.r : sh.rx;
      const rz = sh.t === 'circle' ? sh.r : sh.rz;
      const cx = sh.t === 'circle' ? sh.x : 0;
      const cz = sh.t === 'circle' ? sh.z : 0;
      const r = Math.max(rx, rz);
      add(cx - r, cz - r);
      add(cx + r, cz + r);
      add(cx - r, cz + r);
      add(cx + r, cz - r);
    }
  }
  return { x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad };
}

/**
 * 距离场的等值线（行进正方形），返回若干闭合折线。
 * 多个矩形叠在一起的建筑由此得到一条圆润的整体外轮廓。
 */
export function contourLoops(sdf: (x: number, z: number) => number, b: Rect, cell: number, iso: number): [number, number][][] {
  const nx = Math.max(2, Math.ceil((b.x1 - b.x0) / cell));
  const nz = Math.max(2, Math.ceil((b.z1 - b.z0) / cell));
  const W = nx + 1;
  const v = new Float32Array(W * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) v[j * W + i] = sdf(b.x0 + i * cell, b.z0 + j * cell) - iso;
  const pts = new Map<number, [number, number]>();
  const adj = new Map<number, number[]>();
  // 边编号：水平边 H(i,j) = (j·W+i)·2，竖直边 V(i,j) = (j·W+i)·2+1
  const H = (i: number, j: number) => (j * W + i) * 2;
  const V = (i: number, j: number) => (j * W + i) * 2 + 1;
  const point = (key: number): void => {
    if (pts.has(key)) return;
    const k = key >> 1;
    const i = k % W;
    const j = (k - i) / W;
    const a = v[j * W + i];
    if ((key & 1) === 0) {
      const bb = v[j * W + i + 1];
      const t = a / (a - bb);
      pts.set(key, [b.x0 + (i + t) * cell, b.z0 + j * cell]);
    } else {
      const bb = v[(j + 1) * W + i];
      const t = a / (a - bb);
      pts.set(key, [b.x0 + i * cell, b.z0 + (j + t) * cell]);
    }
  };
  const link = (p: number, q: number) => {
    point(p);
    point(q);
    if (!adj.has(p)) adj.set(p, []);
    if (!adj.has(q)) adj.set(q, []);
    adj.get(p)!.push(q);
    adj.get(q)!.push(p);
  };
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const c0 = v[j * W + i] < 0 ? 1 : 0;
      const c1 = v[j * W + i + 1] < 0 ? 2 : 0;
      const c2 = v[(j + 1) * W + i + 1] < 0 ? 4 : 0;
      const c3 = v[(j + 1) * W + i] < 0 ? 8 : 0;
      const kase = c0 | c1 | c2 | c3;
      if (kase === 0 || kase === 15) continue;
      const e0 = H(i, j);
      const e1 = V(i + 1, j);
      const e2 = H(i, j + 1);
      const e3 = V(i, j);
      const center = (v[j * W + i] + v[j * W + i + 1] + v[(j + 1) * W + i + 1] + v[(j + 1) * W + i]) / 4 < 0;
      switch (kase) {
        case 1: case 14: link(e3, e0); break;
        case 2: case 13: link(e0, e1); break;
        case 3: case 12: link(e3, e1); break;
        case 4: case 11: link(e1, e2); break;
        case 6: case 9: link(e0, e2); break;
        case 7: case 8: link(e3, e2); break;
        case 5:
          if (center) { link(e3, e2); link(e0, e1); } else { link(e3, e0); link(e1, e2); }
          break;
        case 10:
          if (center) { link(e3, e0); link(e1, e2); } else { link(e0, e1); link(e3, e2); }
          break;
      }
    }
  }
  const loops: [number, number][][] = [];
  const seen = new Set<number>();
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const loop: [number, number][] = [];
    let prev = -1;
    let cur = start;
    while (!seen.has(cur)) {
      seen.add(cur);
      loop.push(pts.get(cur)!);
      const nb = adj.get(cur)!;
      const next = nb[0] !== prev ? nb[0] : nb[1];
      if (next === undefined) break;
      prev = cur;
      cur = next;
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x0 <= b.x1 && a.x1 >= b.x0 && a.z0 <= b.z1 && a.z1 >= b.z0;
}

export function circleRect(x: number, z: number, r: number): Rect {
  return { x0: x - r, z0: z - r, x1: x + r, z1: z + r };
}
