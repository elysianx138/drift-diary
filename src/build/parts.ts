import * as THREE from 'three';
import { GeoBuilder, rbox, cyl, sphere, lathe, extrude, T, mul, vary, archShape, archPath, heartPath, roundRectShape, blob, stoneBox } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { Kit, type ShingleKind, SHINGLE_SIZE } from './kit';

// ---------------------------------------------------------------------------
// 建筑零件库：石块地基、山墙、瓦屋顶、窗、门、烟囱、壁灯、花箱……
// 所有坐标都在「建筑局部空间」：y 向上，+z 是正面。
// ---------------------------------------------------------------------------

const PI = Math.PI;

const STONES = [P.stone, P.stoneWarm, '#b9b2a5', '#cbc1b0', '#d6ccbb', '#aea596'];

// ---------------------------------------------------------------------------
// 石块地基：沿矩形四边砌两排错缝的圆角石块
// ---------------------------------------------------------------------------
export function stonePlinth(
  kit: Kit,
  rng: Rng,
  cx: number,
  cz: number,
  w: number,
  d: number,
  y0: number,
  h: number,
  sides: ('n' | 's' | 'e' | 'w')[] = ['n', 's', 'e', 'w'],
): void {
  kit.stone.add(rbox(w - 0.08, h, d - 0.08, 0.03), { m: T(cx, y0 + h / 2, cz), color: '#958c7e' });
  const rows = Math.max(1, Math.round(h / 0.27));
  const rowH = h / rows;
  const edges = {
    s: [-w / 2, d / 2, w / 2, d / 2, 0, 1],
    n: [w / 2, -d / 2, -w / 2, -d / 2, 0, -1],
    e: [w / 2, d / 2, w / 2, -d / 2, 1, 0],
    w: [-w / 2, -d / 2, -w / 2, d / 2, -1, 0],
  } as const;
  for (const sd of sides) {
    const [ax, az, bx, bz, nx, nz] = edges[sd];
    const len = Math.hypot(bx - ax, bz - az);
    const tx = (bx - ax) / len;
    const tz = (bz - az) / len;
    const rotY = Math.atan2(-tz, tx);
    for (let r = 0; r < rows; r++) {
      let t = -0.1 - (r % 2) * 0.2;
      while (t < len + 0.1) {
        const sl = rng.range(0.3, 0.55);
        const s0 = Math.max(t, -0.08);
        const s1 = Math.min(t + sl, len + 0.08);
        if (s1 - s0 > 0.1) {
          const mid = (s0 + s1) / 2;
          const out = rng.range(0.03, 0.07);
          const px = cx + ax + tx * mid + nx * out;
          const pz = cz + az + tz * mid + nz * out;
          const py = y0 + rowH * (r + 0.5) + rng.jitter(0.01);
          kit.stone.add(stoneBox(), {
            m: T(px, py, pz, rng.jitter(0.03), rotY + rng.jitter(0.035), rng.jitter(0.035), s1 - s0 - 0.04, rowH - 0.04, 0.22),
            color: vary(rng.pick(STONES), rng, 0.05, 0.04, 0.012),
          });
        }
        t += sl;
      }
    }
  }
}

/** 圆形塔楼的石基 */
export function stonePlinthRound(kit: Kit, rng: Rng, cx: number, cz: number, r: number, y0: number, h: number, a0 = 0, a1 = PI * 2): void {
  kit.stone.add(cyl(r - 0.04, r - 0.04, h, 32), { m: T(cx, y0 + h / 2, cz), color: '#958c7e' });
  const rows = Math.max(1, Math.round(h / 0.27));
  const rowH = h / rows;
  const circ = r * (a1 - a0);
  for (let k = 0; k < rows; k++) {
    let t = (k % 2) * 0.2;
    while (t < circ) {
      const sl = rng.range(0.3, 0.5);
      const mid = Math.min(t + sl / 2, circ);
      const a = a0 + mid / r;
      const rr = r + rng.range(0.02, 0.06);
      kit.stone.add(stoneBox(), {
        m: T(cx + Math.cos(a) * rr, y0 + rowH * (k + 0.5), cz + Math.sin(a) * rr, rng.jitter(0.03), -a + PI / 2 + rng.jitter(0.03), 0, Math.min(sl, circ - t) - 0.04, rowH - 0.04, 0.22),
        color: vary(rng.pick(STONES), rng, 0.05, 0.04, 0.012),
      });
      t += sl;
    }
  }
}

// ---------------------------------------------------------------------------
// 山墙体：五边形截面拉伸
// ---------------------------------------------------------------------------
export interface GableBodyOpts {
  cx: number;
  cz: number;
  span: number;
  len: number;
  y0: number;
  eave: number;
  pitch: number;
  axis: 'x' | 'z';
  color: string;
}

export function gableBody(kit: Kit, o: GableBodyOpts): number {
  const half = o.span / 2;
  const rise = half * Math.tan(o.pitch);
  const b = 0.035;
  const H = o.eave - o.y0;
  const s = new THREE.Shape();
  s.moveTo(-half + b, b);
  s.lineTo(half - b, b);
  s.lineTo(half - b, H - b);
  s.lineTo(0, H + rise - b * 2.2);
  s.lineTo(-half + b, H - b);
  s.lineTo(-half + b, b);
  const g = extrude(s, o.len - 2 * b, b, 2, 1);
  kit.plaster.add(g, { m: T(o.cx, o.y0, o.cz, 0, o.axis === 'x' ? PI / 2 : 0, 0), color: o.color });
  return o.eave + rise;
}

// ---------------------------------------------------------------------------
// 屋顶：屋面板 + 实例化瓦片 + 屋脊 + 带花边的博风板
// ---------------------------------------------------------------------------
export interface RoofOpts {
  cx: number;
  cz: number;
  span: number;
  len: number;
  eave: number;
  pitch: number;
  axis: 'x' | 'z';
  kind: ShingleKind;
  color: string;
  overEave?: number;
  overGable?: number;
  slabColor?: string;
  trimColor?: string;
  /** 在建筑局部坐标里判断某处是否挖空（烟囱、与主屋顶相交的屋檐） */
  exclude?: (bx: number, bz: number) => boolean;
  /** 两端是否装博风板 [-端, +端] */
  ends?: [boolean, boolean];
  lace?: boolean;
  ridgeColor?: string;
}

export function gableRoof(kit: Kit, rng: Rng, o: RoofOpts): { ridgeY: number } {
  const oe = o.overEave ?? 0.42;
  const og = o.overGable ?? 0.32;
  const half = o.span / 2;
  const cosP = Math.cos(o.pitch);
  const sinP = Math.sin(o.pitch);
  const tanP = Math.tan(o.pitch);
  const ridgeY = o.eave + half * tanP;
  const run = half + oe;
  const L = run / cosP;
  const Ltot = o.len + 2 * og;
  const th = 0.11;
  const base = T(o.cx, 0, o.cz, 0, o.axis === 'z' ? PI / 2 : 0, 0);
  const S = SHINGLE_SIZE[o.kind];
  const slabColor = o.slabColor ?? '#8a6248';
  const trim = o.trimColor ?? P.trimWhite;
  const tmp = new THREE.Vector3();
  const toBuilding = (p: THREE.Vector3) => tmp.copy(p).applyMatrix4(base);
  const ends = o.ends ?? [true, true];

  for (const side of [1, -1]) {
    const X = new THREE.Vector3(side, 0, 0);
    const V = new THREE.Vector3(0, sinP, -side * cosP);
    const N = new THREE.Vector3(0, cosP, side * sinP);
    const O = new THREE.Vector3(0, ridgeY - run * tanP, side * run);
    const pointAt = (u: number, v: number, n: number) =>
      O.clone().addScaledVector(X, u).addScaledVector(V, v).addScaledVector(N, n);
    const excluded = (u: number, v: number) => {
      if (!o.exclude) return false;
      const b = toBuilding(pointAt(u, v, 0));
      return o.exclude(b.x, b.z);
    };

    // 屋面板（分条，便于挖洞）
    const strip = 0.4;
    const slabBasis = new THREE.Matrix4().makeBasis(X, N, X.clone().cross(N));
    for (let u0 = -Ltot / 2; u0 < Ltot / 2 - 1e-4; u0 += strip) {
      const u1 = Math.min(u0 + strip, Ltot / 2);
      const um = (u0 + u1) / 2;
      let vs = 0;
      while (vs < L && (excluded(um, vs) || excluded(u0 + 0.02, vs) || excluded(u1 - 0.02, vs))) vs += 0.08;
      if (vs >= L - 0.05) continue;
      let ve = L;
      // 中段的洞（烟囱）：找到第一个被挖空的位置
      for (let v = vs; v < L; v += 0.08) {
        if (excluded(um, v)) {
          ve = v;
          break;
        }
      }
      const segs: [number, number][] = [[vs, ve]];
      if (ve < L) {
        let v2 = ve;
        while (v2 < L && excluded(um, v2)) v2 += 0.08;
        if (v2 < L - 0.05) segs.push([v2, L]);
      }
      for (const [a, bb] of segs) {
        if (bb - a < 0.05) continue;
        const c = pointAt(um, (a + bb) / 2, th / 2);
        const m = new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(slabBasis);
        kit.roof.add(rbox(u1 - u0 + 0.002, th, bb - a, 0.015, 1), { m: mul(base, m), color: slabColor });
      }
    }

    // 瓦片
    const shBasis = new THREE.Matrix4().makeBasis(X, V, N);
    const kick = new THREE.Matrix4().makeRotationX(-0.13);
    const rows = Math.ceil((L + 0.1) / S.step);
    const baseCol = new THREE.Color(o.color);
    const dark = baseCol.clone().multiplyScalar(0.82);
    for (let j = 0; j < rows; j++) {
      const vBottom = -0.05 + j * S.step;
      if (vBottom > L - 0.06) break;
      const vTop = vBottom + S.h;
      const off = (j % 2) * (S.w / 2);
      const cols = Math.ceil(Ltot / S.w) + 2;
      for (let i = 0; i < cols; i++) {
        const u = -Ltot / 2 + S.w / 2 + i * S.w - off;
        if (u < -Ltot / 2 + S.w * 0.2 || u > Ltot / 2 - S.w * 0.2) continue;
        if (excluded(u, vBottom + S.h * 0.5) || excluded(u, vBottom + 0.04)) continue;
        const p = pointAt(u, Math.min(vTop, L + 0.08), th + 0.002 + j * 0.0006);
        const m = new THREE.Matrix4()
          .makeTranslation(p.x, p.y, p.z)
          .multiply(shBasis)
          .multiply(kick)
          .multiply(new THREE.Matrix4().makeRotationZ(rng.jitter(0.035)));
        const c = vary(baseCol, rng, 0.055, 0.05, 0.012);
        c.lerp(dark, (1 - j / rows) * 0.25);
        if (rng.chance(0.05)) c.multiplyScalar(rng.chance(0.5) ? 1.12 : 0.88);
        kit.addShingle(o.kind, mul(base, m), c);
      }
    }

    // 博风板（两端）
    for (const e of [-1, 1]) {
      if (!ends[e < 0 ? 0 : 1]) continue;
      const ux = e * (Ltot / 2 + 0.035);
      const c = pointAt(ux, L / 2, th / 2 + 0.03);
      const basis = new THREE.Matrix4().makeBasis(X, N, X.clone().cross(N));
      const m = new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(basis);
      kit.wood.add(rbox(0.07, 0.26, L + 0.04, 0.02), { m: mul(base, m), color: trim });
      if (o.lace !== false) {
        // 花边：一串挂在博风板下的小半圆
        const n = Math.floor(L / 0.2);
        for (let k = 0; k < n; k++) {
          const v = 0.12 + k * ((L - 0.24) / Math.max(1, n - 1));
          const q = pointAt(ux, v, -0.06);
          const disc = new THREE.Matrix4().makeTranslation(q.x, q.y, q.z).multiply(basis).multiply(new THREE.Matrix4().makeRotationZ(PI / 2));
          kit.wood.add(cyl(0.065, 0.065, 0.045, 12), { m: mul(base, disc), color: trim });
        }
      }
    }
  }

  // 屋脊
  const capY = ridgeY + th / cosP + 0.035;
  kit.roof.add(cyl(0.1, 0.1, Ltot + 0.06, 14), {
    m: mul(base, T(0, capY, 0, 0, 0, PI / 2)),
    color: o.ridgeColor ?? new THREE.Color(o.color).multiplyScalar(0.78),
  });
  for (const e of [-1, 1]) {
    if (!ends[e < 0 ? 0 : 1]) continue;
    kit.roof.add(sphere(0.13, 12, 10), { m: mul(base, T(e * (Ltot / 2 + 0.04), capY, 0)), color: o.ridgeColor ?? new THREE.Color(o.color).multiplyScalar(0.78) });
  }
  return { ridgeY };
}

// ---------------------------------------------------------------------------
// 窗
// ---------------------------------------------------------------------------
export interface WinOpts {
  x: number;
  y: number;
  z: number;
  rotY: number;
  w: number;
  h: number;
  type?: 'rect' | 'arch' | 'round';
  frame?: string;
  shutters?: string | null;
  heart?: boolean;
  box?: string[] | null;
  glow?: number;
  sill?: string | null;
  lintel?: string | null;
  keystone?: string | null;
  panes?: boolean;
}

const partGeoCache = new Map<string, THREE.BufferGeometry>();
function cachedPartGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = partGeoCache.get(key);
  if (!g) {
    g = make();
    g.deleteAttribute('uv');
    partGeoCache.set(key, g);
  }
  return g;
}

function glassColor(rng: Rng): THREE.Color {
  return vary(P.glass, rng, 0.04, 0.05, 0.01);
}

export function windowPart(kit: Kit, rng: Rng, o: WinOpts): void {
  const M0 = T(o.x, o.y, o.z, 0, o.rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  const frame = o.frame ?? P.trimWhite;
  const type = o.type ?? 'rect';
  const f = 0.078;
  const fd = 0.135;
  const glow = o.glow ?? 1;
  const w = Math.round(o.w * 50) / 50;
  const h = Math.round(o.h * 50) / 50;
  const innerSash = '#f3ece0';

  if (type === 'rect') {
    // 外层深倒角主窗框
    kit.wood.add(rbox(w, f, fd, 0.022), { m: at(T(0, h / 2 - f / 2, fd / 2)), color: frame });
    kit.wood.add(rbox(w, f, fd, 0.022), { m: at(T(0, -h / 2 + f / 2, fd / 2)), color: frame });
    kit.wood.add(rbox(f, h - 2 * f + 0.004, fd, 0.022), { m: at(T(-w / 2 + f / 2, 0, fd / 2)), color: frame });
    kit.wood.add(rbox(f, h - 2 * f + 0.004, fd, 0.022), { m: at(T(w / 2 - f / 2, 0, fd / 2)), color: frame });
    // 内嵌退台次窗扇线框（营造真实双层窗洞阴影纵深）
    const iw = w - 2 * f + 0.01;
    const ih = h - 2 * f + 0.01;
    const sf = 0.028;
    kit.wood.add(rbox(iw, sf, 0.045, 0.008), { m: at(T(0, ih / 2 - sf / 2, 0.048)), color: innerSash });
    kit.wood.add(rbox(iw, sf, 0.045, 0.008), { m: at(T(0, -ih / 2 + sf / 2, 0.048)), color: innerSash });
    kit.wood.add(rbox(sf, ih - 2 * sf, 0.045, 0.008), { m: at(T(-iw / 2 + sf / 2, 0, 0.048)), color: innerSash });
    kit.wood.add(rbox(sf, ih - 2 * sf, 0.045, 0.008), { m: at(T(iw / 2 - sf / 2, 0, 0.048)), color: innerSash });

    kit.glass.add(rbox(w - 2 * f + 0.04, h - 2 * f + 0.04, 0.02, 0.005), { m: at(T(0, 0, 0.024)), color: glassColor(rng), attrs: { glow } });
    if (o.panes !== false) {
      kit.wood.add(rbox(0.036, h - 2 * f, 0.052, 0.012), { m: at(T(0, 0, 0.054)), color: frame });
      kit.wood.add(rbox(w - 2 * f, 0.036, 0.052, 0.012), { m: at(T(0, (h - 2 * f) * 0.12, 0.054)), color: frame });
    }
    if (o.lintel !== null) {
      const lc = o.lintel ?? frame;
      // 双层阶梯古典挑檐窗楣（下托线 + 上挑滴水檐帽）
      kit.wood.add(rbox(w + 0.14, 0.082, 0.095, 0.02), { m: at(T(0, h / 2 + 0.042, 0.048)), color: lc });
      kit.wood.add(rbox(w + 0.24, 0.052, 0.145, 0.018), { m: at(T(0, h / 2 + 0.098, 0.072)), color: lc });
    }
  } else if (type === 'arch') {
    const g = cachedPartGeo(`arch_f2_${w}_${h}`, () => {
      const outer = archShape(w + 2 * f, h + 2 * f, 14);
      outer.holes.push(archPath(w, h, 14, 0, f));
      const geo = extrude(outer, fd, 0.018, 1, 1);
      geo.translate(0, -h / 2 - f, fd / 2);
      return geo;
    });
    kit.wood.add(g, { m: M0, color: frame });
    const gl = cachedPartGeo(`arch_g2_${w}_${h}`, () => {
      const geo = extrude(archShape(w + 0.03, h + 0.015, 14), 0.02, 0, 1, 1);
      geo.translate(0, -h / 2 - 0.0075, 0.024);
      return geo;
    });
    kit.glass.add(gl, { m: M0, color: glassColor(rng), attrs: { glow } });
    const spring = -h / 2 + (h - w / 2);
    if (o.panes !== false) {
      kit.wood.add(rbox(0.036, h, 0.052, 0.012), { m: at(T(0, 0, 0.052)), color: frame });
      kit.wood.add(rbox(w, 0.036, 0.052, 0.012), { m: at(T(0, spring, 0.052)), color: frame });
      for (const s of [-1, 1]) {
        const a = PI / 2 - (s * PI) / 4;
        const r = w / 2;
        kit.wood.add(rbox(0.032, r, 0.046, 0.01), {
          m: at(T(Math.cos(a) * r * 0.5, spring + Math.sin(a) * r * 0.5, 0.052, 0, 0, (-s * PI) / 4)),
          color: frame,
        });
      }
    }
    if (o.keystone !== null) {
      const kc = o.keystone ?? frame;
      // 拱顶梯形楔石 + 左右起拱墩石
      kit.wood.add(rbox(0.135, 0.18, 0.145, 0.026), { m: at(T(0, h / 2 + f * 0.6, 0.075)), color: kc });
      for (const s of [-1, 1]) {
        kit.wood.add(rbox(0.085, 0.07, 0.14, 0.018), { m: at(T(s * (w / 2 + f * 0.65), spring, 0.07)), color: kc });
      }
    }
  } else {
    const r = w / 2;
    const g = cachedPartGeo(`round_f_${w}`, () => {
      const ring = new THREE.Shape();
      ring.absarc(0, 0, r + f, 0, PI * 2, false);
      const hole = new THREE.Path();
      hole.absarc(0, 0, r, 0, PI * 2, true);
      ring.holes.push(hole);
      const geo = extrude(ring, fd, 0.015, 1, 16);
      geo.translate(0, 0, fd / 2);
      return geo;
    });
    kit.wood.add(g, { m: M0, color: frame });
    const gd = cachedPartGeo(`round_g_${w}`, () => {
      const disc = new THREE.Shape();
      disc.absarc(0, 0, r + 0.015, 0, PI * 2, false);
      const geo = extrude(disc, 0.02, 0, 1, 16);
      geo.translate(0, 0, 0.025);
      return geo;
    });
    kit.glass.add(gd, { m: M0, color: glassColor(rng), attrs: { glow } });
    if (o.panes !== false) {
      kit.wood.add(rbox(0.036, 2 * r, 0.05, 0.01), { m: at(T(0, 0, 0.05)), color: frame });
      kit.wood.add(rbox(2 * r, 0.036, 0.05, 0.01), { m: at(T(0, 0, 0.05)), color: frame });
    }
  }

  // 双层倒角滴水窗台 + 对称雕花小托臂（Corbel Brackets）
  if (o.sill !== null && type !== 'round') {
    const sc = o.sill ?? frame;
    kit.wood.add(rbox(w + 0.24, 0.068, 0.22, 0.024), { m: at(T(0, -h / 2 - 0.034, 0.105)), color: sc });
    kit.wood.add(rbox(w + 0.16, 0.038, 0.15, 0.014), { m: at(T(0, -h / 2 - 0.078, 0.072)), color: sc });
    if (!o.box && w >= 0.45) {
      for (const sx of [-1, 1]) {
        kit.wood.add(rbox(0.065, 0.11, 0.125, 0.018), {
          m: at(T(sx * Math.max(0.14, w * 0.34), -h / 2 - 0.11, 0.062)),
          color: sc,
        });
      }
    }
  }

  // 百叶窗（打开状态，贴在墙上）：带心形镂空、立体倾斜百叶栅条与锻铁铰链
  if (o.shutters && type === 'rect') {
    const sw = Math.round((w / 2 + 0.04) * 50) / 50;
    const hasHeart = o.heart !== false;
    const g = cachedPartGeo(`shutter_${sw}_${h}_${hasHeart ? 1 : 0}`, () => {
      const shape = roundRectShape(sw, h, 0.035);
      if (hasHeart) shape.holes.push(heartPath(0.1, 0, h * 0.27));
      return extrude(shape, 0.038, 0.01, 1, 4);
    });
    const louverCol = vary(o.shutters, rng, 0.035, 0, 0);
    const slatW = Math.max(0.08, sw - 0.09);
    for (const s of [-1, 1]) {
      const cx = s * (w / 2 + 0.062 + sw / 2);
      kit.wood.add(g, { m: at(T(cx, 0, 0.032)), color: o.shutters });
      for (const yy of [h / 2 - 0.13, -h / 2 + 0.13]) {
        kit.wood.add(rbox(sw - 0.035, 0.048, 0.022, 0.008), { m: at(T(cx, yy, 0.06)), color: louverCol });
      }
      // 下半扇 4 道立体斜倾百叶木条，受阳光投出精致细密横影
      const lTop = hasHeart ? h * 0.06 : h * 0.24;
      const lBot = -h / 2 + 0.21;
      if (lTop > lBot + 0.08) {
        const slats = 4;
        for (let li = 0; li < slats; li++) {
          const ly = lBot + ((li + 0.5) / slats) * (lTop - lBot);
          kit.wood.add(rbox(slatW, 0.034, 0.024, 0.006), {
            m: at(T(cx, ly, 0.056, 0.42, 0, 0)),
            color: louverCol,
          });
        }
      }
      for (const hy of [h / 2 - 0.18, -h / 2 + 0.18]) {
        kit.metal.add(rbox(0.065, 0.028, 0.032, 0.008), { m: at(T(s * (w / 2 + 0.042), hy, 0.044)), color: P.iron });
        kit.metal.add(cyl(0.014, 0.014, 0.065, 6), { m: at(T(s * (w / 2 + 0.018), hy, 0.046)), color: P.iron });
      }
    }
  }

  // 雕花托架窗下花箱（带压顶边沿线与底部双木托臂）
  if (o.box && type !== 'round') {
    const by = -h / 2 - 0.2;
    const boxWood = vary(P.wood, rng, 0.04, 0.03, 0);
    kit.wood.add(rbox(w + 0.12, 0.19, 0.2, 0.03), { m: at(T(0, by, 0.17)), color: boxWood });
    kit.wood.add(rbox(w + 0.16, 0.042, 0.23, 0.015), { m: at(T(0, by + 0.09, 0.175)), color: boxWood });
    for (const sx of [-1, 1]) {
      kit.wood.add(rbox(0.055, 0.13, 0.16, 0.015), {
        m: at(T(sx * Math.max(0.14, w * 0.34), by - 0.11, 0.095)),
        color: P.woodDark,
      });
    }
    flowerFill(kit, rng, at, w + 0.04, 0.16, by + 0.1, 0.17, o.box);
  }
}

/** 往一个长条花槽里塞满叶子和花，并让几缕垂下来 */
export function flowerFill(
  kit: Kit,
  rng: Rng,
  at: (m: THREE.Matrix4) => THREE.Matrix4,
  len: number,
  depth: number,
  y: number,
  z: number,
  colors: string[],
): void {
  const leafCols = ['#4f8a46', '#62a052', '#7cb35e'];
  const n = Math.max(3, Math.round(len / 0.13));
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + (i + 0.5) * (len / n) + rng.jitter(0.03);
    kit.leaves.add(blob(rng.range(0.085, 0.12), { detail: 1, amp: 0.25, freq: 3, seed: rng.range(0, 99) }), {
      m: at(T(x, y + 0.03, z + rng.jitter(depth * 0.25))),
      color: vary(rng.pick(leafCols), rng, 0.04, 0.04, 0.01),
      attrs: { wind: 0.12 },
    });
  }
  const fl = Math.round(len / 0.07);
  for (let i = 0; i < fl; i++) {
    const x = -len / 2 + rng.range(0.03, len - 0.03);
    const c = vary(rng.pick(colors), rng, 0.05, 0.03, 0.01);
    kit.flowers.add(blob(rng.range(0.035, 0.05), { detail: 1, amp: 0.3, freq: 3.5, seed: rng.range(0, 99) }), {
      m: at(T(x, y + rng.range(0.08, 0.15), z + rng.jitter(depth * 0.35))),
      color: c,
    });
  }
  // 垂下来的藤叶
  const trails = Math.round(len / 0.3);
  for (let i = 0; i < trails; i++) {
    const x = -len / 2 + rng.range(0.05, len - 0.05);
    const drop = rng.range(0.12, 0.3);
    for (let k = 0; k < 4; k++) {
      const t = k / 3;
      kit.leaves.add(blob(0.045 - t * 0.012, { detail: 1, amp: 0.3, freq: 3, seed: rng.range(0, 99) }), {
        m: at(T(x + rng.jitter(0.02), y - 0.04 - t * drop, z + depth * 0.55 + 0.02)),
        color: vary('#5d9a4c', rng, 0.05, 0.04, 0.01),
        attrs: { wind: 0.2 + t * 0.3 },
      });
    }
  }
}

// ---------------------------------------------------------------------------
// 门
// ---------------------------------------------------------------------------
export interface DoorOpts {
  x: number;
  y: number;
  z: number;
  rotY: number;
  w: number;
  h: number;
  color: string;
  frame?: string;
  porthole?: boolean;
  glazed?: boolean;
  double?: boolean;
}

/** 马蹄形门框（底部开口） */
function horseshoe(wo: number, ho: number, wi: number, hi: number, seg = 24): THREE.Shape {
  const s = new THREE.Shape();
  const ro = wo / 2;
  const ri = wi / 2;
  const so = ho - ro;
  const si = hi - ri;
  s.moveTo(-ro, 0);
  s.lineTo(-ro, so);
  for (let i = 1; i <= seg; i++) {
    const a = PI - (i / seg) * PI;
    s.lineTo(Math.cos(a) * ro, so + Math.sin(a) * ro);
  }
  s.lineTo(ro, 0);
  s.lineTo(ri, 0);
  s.lineTo(ri, si);
  for (let i = 1; i <= seg; i++) {
    const a = (i / seg) * PI;
    s.lineTo(Math.cos(a) * ri, si + Math.sin(a) * ri);
  }
  s.lineTo(-ri, 0);
  s.lineTo(-ro, 0);
  return s;
}

export function doorPart(kit: Kit, rng: Rng, o: DoorOpts): void {
  const M0 = T(o.x, o.y, o.z, 0, o.rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  const frame = o.frame ?? P.trimWhite;
  const w = Math.round(o.w * 50) / 50;
  const h = Math.round(o.h * 50) / 50;
  const fg = cachedPartGeo(`door_f2_${w}_${h}`, () => {
    const geo = extrude(horseshoe(w + 0.28, h + 0.14, w, h, 16), 0.16, 0.018, 1, 1);
    geo.translate(0, 0, 0.08);
    return geo;
  });
  kit.wood.add(fg, { m: M0, color: frame });
  // 门洞拱顶楔石与倒角青石门槛
  kit.wood.add(rbox(0.15, 0.19, 0.19, 0.028), { m: at(T(0, h + 0.08, 0.092)), color: frame });
  kit.stone.add(rbox(w + 0.34, 0.068, 0.24, 0.022), { m: at(T(0, 0.03, 0.095)), color: P.stoneWarm });

  const r = w / 2;
  const straight = h - r;
  if (o.glazed) {
    // 玻璃门：两扇带格子的落地门
    const leafW = w / 2;
    for (const s of [-1, 1]) {
      const cx = (s * leafW) / 2;
      const pg = cachedPartGeo(`door_gp_${w}_${h}_${s}`, () => {
        const panel = new THREE.Shape();
        panel.moveTo(0, 0);
        panel.lineTo(s * leafW, 0);
        panel.lineTo(s * leafW, straight);
        const seg = 10;
        for (let i = 1; i <= seg; i++) {
          const a = (s > 0 ? 0 : PI) + (s > 0 ? 1 : -1) * (i / seg) * (PI / 2);
          panel.lineTo(Math.cos(a) * r, straight + Math.sin(a) * r);
        }
        panel.lineTo(0, 0);
        const geo = extrude(panel, 0.05, 0.008, 1, 1);
        geo.translate(0, 0, 0.03);
        return geo;
      });
      kit.wood.add(pg, { m: M0, color: o.color });
      // 玻璃格
      const gw = leafW - 0.16;
      const gh = straight - 0.55;
      kit.glass.add(rbox(gw, gh, 0.02, 0.01), { m: at(T(cx, 0.45 + gh / 2, 0.065)), color: glassColor(rng), attrs: { glow: 1 } });
      kit.wood.add(rbox(0.03, gh, 0.03, 0.008), { m: at(T(cx, 0.45 + gh / 2, 0.08)), color: o.color });
      for (const k of [1, 2]) {
        kit.wood.add(rbox(gw, 0.03, 0.03, 0.008), { m: at(T(cx, 0.45 + (gh * k) / 3, 0.08)), color: o.color });
      }
      kit.metal.add(sphere(0.03, 10, 8), { m: at(T(s * 0.08, 1.0, 0.1)), color: P.gold });
    }
    // 门上的扇形气窗
    const fgl = cachedPartGeo(`door_fan_${w}_${h}`, () => {
      const fan = archShape(w - 0.1, r - 0.05, 12);
      const geo = extrude(fan, 0.02, 0, 1, 1);
      geo.translate(0, straight + 0.03, 0.07);
      return geo;
    });
    kit.glass.add(fgl, { m: M0, color: glassColor(rng), attrs: { glow: 1 } });
    kit.wood.add(rbox(w, 0.05, 0.06, 0.01), { m: at(T(0, straight + 0.02, 0.08)), color: o.color });
    return;
  }

  // 木板门
  const dg = cachedPartGeo(`door_w_${w}_${h}`, () => {
    const geo = extrude(archShape(w, h, 14), 0.07, 0.01, 1, 1);
    geo.translate(0, 0, 0.045);
    return geo;
  });
  kit.wood.add(dg, { m: M0, color: o.color });
  const planks = 5;
  for (let i = 1; i < planks; i++) {
    const x = -r + (i / planks) * w;
    const top = straight + Math.sqrt(Math.max(0, r * r - x * x)) - 0.06;
    kit.wood.add(rbox(0.018, top - 0.06, 0.02, 0.005), { m: at(T(x, 0.06 + (top - 0.06) / 2, 0.088)), color: new THREE.Color(o.color).multiplyScalar(0.72) });
  }
  // 铁艺合页 + 下半门芯立体镶板线框 + 黄铜门把与精致门环
  const panelTrim = new THREE.Color(o.color).multiplyScalar(0.84);
  if (straight > 0.75) {
    kit.wood.add(rbox(w * 0.68, 0.52, 0.024, 0.01), { m: at(T(0, 0.42, 0.086)), color: panelTrim });
    kit.wood.add(rbox(w * 0.52, 0.38, 0.028, 0.01), { m: at(T(0, 0.42, 0.091)), color: o.color });
  }
  for (const yy of [0.42, h * 0.62]) {
    kit.metal.add(rbox(w * 0.55, 0.045, 0.022, 0.01), { m: at(T(-r + w * 0.275, yy, 0.096)), color: P.iron });
    kit.metal.add(cyl(0.035, 0.035, 0.022, 10), { m: at(T(-r + w * 0.55, yy, 0.096, PI / 2, 0, 0)), color: P.iron });
  }
  kit.metal.add(rbox(0.048, 0.14, 0.022, 0.008), { m: at(T(r - 0.16, 0.98, 0.094)), color: P.gold });
  kit.metal.add(sphere(0.036, 10, 8), { m: at(T(r - 0.16, 0.98, 0.118)), color: P.gold });
  if (!o.porthole) {
    const knockerRing = cachedPartGeo('door_knocker_ring', () => new THREE.TorusGeometry(0.052, 0.012, 6, 14));
    kit.metal.add(sphere(0.026, 8, 6), { m: at(T(0, Math.min(1.26, h * 0.64), 0.098)), color: P.gold });
    kit.metal.add(knockerRing, { m: at(T(0, Math.min(1.26, h * 0.64) - 0.045, 0.104)), color: P.gold });
  }
  if (o.porthole) {
    const pr = 0.12;
    const rg = cachedPartGeo(`door_ph_r_${straight.toFixed(2)}`, () => {
      const ring = new THREE.Shape();
      ring.absarc(0, 0, pr + 0.035, 0, PI * 2, false);
      const hole = new THREE.Path();
      hole.absarc(0, 0, pr, 0, PI * 2, true);
      ring.holes.push(hole);
      const geo = extrude(ring, 0.03, 0.006, 1, 14);
      geo.translate(0, straight + 0.05, 0.1);
      return geo;
    });
    kit.metal.add(rg, { m: M0, color: P.gold });
    const dd = cachedPartGeo(`door_ph_g_${straight.toFixed(2)}`, () => {
      const disc = new THREE.Shape();
      disc.absarc(0, 0, pr + 0.005, 0, PI * 2, false);
      const geo = extrude(disc, 0.01, 0, 1, 14);
      geo.translate(0, straight + 0.05, 0.088);
      return geo;
    });
    kit.glass.add(dd, { m: M0, color: glassColor(rng), attrs: { glow: 1 } });
  }
}

// ---------------------------------------------------------------------------
// 石砌烟囱
// ---------------------------------------------------------------------------
export function stoneChimney(
  kit: Kit,
  rng: Rng,
  x: number,
  z: number,
  y0: number,
  y1: number,
  w: number,
  d: number,
  shoulder?: { y: number; w: number; d: number; dx?: number; dz?: number },
): void {
  const course = (yy0: number, yy1: number, cw: number, cd: number, cx: number, cz: number) => {
    kit.stone.add(rbox(cw - 0.06, yy1 - yy0, cd - 0.06, 0.03), { m: T(cx, (yy0 + yy1) / 2, cz), color: '#8f877b' });
    const rowH = 0.22;
    const rows = Math.max(1, Math.round((yy1 - yy0) / rowH));
    const rh = (yy1 - yy0) / rows;
    const faces: [number, number, number, number, number][] = [
      [0, 1, cw, cd / 2, 0],
      [0, -1, cw, cd / 2, PI],
      [1, 0, cd, cw / 2, PI / 2],
      [-1, 0, cd, cw / 2, -PI / 2],
    ];
    for (let r = 0; r < rows; r++) {
      for (const [nx, nz, len, off, rot] of faces) {
        let t = -len / 2 - (r % 2) * 0.12;
        while (t < len / 2) {
          const sl = rng.range(0.24, 0.42);
          const s0 = Math.max(t, -len / 2 - 0.04);
          const s1 = Math.min(t + sl, len / 2 + 0.04);
          if (s1 - s0 > 0.08) {
            const mid = (s0 + s1) / 2;
            const tx = nz !== 0 ? mid * nz : 0;
            const tz = nx !== 0 ? -mid * nx : 0;
            const px = cx + nx * (off + 0.02) + tx;
            const pz = cz + nz * (off + 0.02) + tz;
            kit.stone.add(stoneBox(), {
              m: T(px, yy0 + rh * (r + 0.5), pz, rng.jitter(0.03), rot + rng.jitter(0.04), rng.jitter(0.03), s1 - s0 - 0.035, rh - 0.035, 0.14),
              color: vary(rng.pick(STONES), rng, 0.05, 0.04, 0.012),
            });
          }
          t += sl;
        }
      }
    }
  };
  if (shoulder) {
    const sx = x + (shoulder.dx ?? 0);
    const sz = z + (shoulder.dz ?? 0);
    course(y0, shoulder.y, shoulder.w, shoulder.d, sx, sz);
    // 斜肩
    kit.stone.add(rbox(shoulder.w - 0.02, 0.18, shoulder.d - 0.02, 0.05), { m: T(sx, shoulder.y + 0.05, sz), color: '#b5ab9b' });
    course(shoulder.y + 0.1, y1, w, d, x, z);
  } else {
    course(y0, y1, w, d, x, z);
  }
  // 双层阶梯外挑石砌烟囱压顶檐口
  kit.stone.add(rbox(w + 0.11, 0.075, d + 0.11, 0.026), { m: T(x, y1 + 0.035, z), color: '#bcb2a2' });
  kit.stone.add(rbox(w + 0.22, 0.11, d + 0.22, 0.038), { m: T(x, y1 + 0.115, z), color: '#cfc5b4' });
  const pots = w > 0.7 ? 2 : 1;
  for (let i = 0; i < pots; i++) {
    const px = x + (pots === 1 ? 0 : (i - 0.5) * w * 0.45);
    kit.roof.add(
      lathe(
        [
          [0.0, 0],
          [0.12, 0],
          [0.12, 0.05],
          [0.1, 0.07],
          [0.1, 0.26],
          [0.132, 0.3],
          [0.126, 0.35],
          [0.085, 0.35],
          [0.085, 0.1],
          [0.0, 0.1],
        ],
        16,
      ),
      { m: T(px, y1 + 0.17, z), color: vary(P.terracottaPot, rng, 0.05, 0.05, 0.01) },
    );
    kit.smoke.push(new THREE.Vector3(px, y1 + 0.55, z));
  }
}

// ---------------------------------------------------------------------------
// 壁灯
// ---------------------------------------------------------------------------
export function wallLantern(kit: Kit, x: number, y: number, z: number, rotY: number, scale = 1): void {
  const M0 = mul(T(x, y, z, 0, rotY, 0), T(0, 0, 0, 0, 0, 0, scale));
  const at = (m: THREE.Matrix4) => mul(M0, m);
  kit.metal.add(rbox(0.12, 0.16, 0.04, 0.01), { m: at(T(0, 0.12, 0.02)), color: P.iron });
  kit.metal.add(rbox(0.03, 0.03, 0.3, 0.008), { m: at(T(0, 0.2, 0.17)), color: P.iron });
  kit.metal.add(cyl(0.01, 0.01, 0.12, 6), { m: at(T(0, 0.14, 0.3)), color: P.iron });
  // 灯罩
  kit.metal.add(cyl(0.0, 0.13, 0.11, 6), { m: at(T(0, 0.04, 0.3)), color: P.iron });
  kit.metal.add(sphere(0.025, 8, 6), { m: at(T(0, 0.11, 0.3)), color: P.iron });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + PI / 4;
    kit.metal.add(rbox(0.016, 0.22, 0.016, 0.005), { m: at(T(Math.cos(a) * 0.075, -0.12, 0.3 + Math.sin(a) * 0.075)), color: P.iron });
  }
  kit.metal.add(cyl(0.09, 0.07, 0.03, 8), { m: at(T(0, -0.24, 0.3)), color: P.iron });
  kit.bulb.add(cyl(0.065, 0.065, 0.2, 8), { m: at(T(0, -0.12, 0.3)), color: P.lampGlow });
  const p = new THREE.Vector3(0, -0.1, 0.42).applyMatrix4(M0);
  kit.lights.push({ pos: p, color: P.lampGlow, intensity: 1.0, distance: 6 });
}

// ---------------------------------------------------------------------------
// 陶土花盆 + 植物
// ---------------------------------------------------------------------------
export function pottedPlant(kit: Kit, rng: Rng, x: number, y: number, z: number, size = 1, flowers?: string[]): void {
  const s = size;
  kit.roof.add(
    lathe(
      [
        [0.0, 0],
        [0.15 * s, 0],
        [0.2 * s, 0.24 * s],
        [0.23 * s, 0.26 * s],
        [0.23 * s, 0.31 * s],
        [0.19 * s, 0.31 * s],
        [0.19 * s, 0.27 * s],
        [0.0, 0.27 * s],
      ],
      18,
    ),
    { m: T(x, y, z), color: vary(P.terracottaPot, rng, 0.05, 0.05, 0.01) },
  );
  const leafCols = ['#4f8a46', '#62a052', '#7cb35e'];
  for (let i = 0; i < 4; i++) {
    const a = rng.range(0, PI * 2);
    const d = i === 0 ? 0 : 0.1 * s;
    kit.leaves.add(blob(rng.range(0.13, 0.18) * s, { detail: 2, amp: 0.25, freq: 2.5, seed: rng.range(0, 99) }), {
      m: T(x + Math.cos(a) * d, y + 0.36 * s + (i === 0 ? 0.08 * s : 0), z + Math.sin(a) * d),
      color: vary(rng.pick(leafCols), rng, 0.04, 0.04, 0.01),
      attrs: { wind: 0.25 },
    });
  }
  if (flowers) {
    for (let i = 0; i < 9; i++) {
      const a = rng.range(0, PI * 2);
      const r = rng.range(0.05, 0.17) * s;
      kit.flowers.add(blob(rng.range(0.035, 0.05) * s, { detail: 1, amp: 0.3, freq: 3.5, seed: rng.range(0, 99) }), {
        m: T(x + Math.cos(a) * r, y + rng.range(0.42, 0.55) * s, z + Math.sin(a) * r),
        color: vary(rng.pick(flowers), rng, 0.05, 0.03, 0.01),
      });
    }
  }
}

/** 墙面上的木构架梁 */
export function beam(kit: Kit, a: THREE.Vector3, b: THREE.Vector3, normal: THREE.Vector3, color: string, w = 0.1, proud = 0.03): void {
  const dir = b.clone().sub(a);
  const len = dir.length();
  dir.normalize();
  const mid = a.clone().add(b).multiplyScalar(0.5).addScaledVector(normal, proud / 2);
  const x = dir;
  const z = normal.clone().normalize();
  const y = z.clone().cross(x).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z).setPosition(mid);
  kit.wood.add(rbox(len, w, proud + 0.02, 0.012), { m, color });
}

export { GeoBuilder };
