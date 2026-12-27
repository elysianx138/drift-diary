import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Rng } from './rng';
import { noise } from './noise';

// ---------------------------------------------------------------------------
// 几何构建工具：所有程序化模型都用「零件 + 变换 + 顶点色」拼装，最后按材质合并成少量网格。
// ---------------------------------------------------------------------------

const _c = new THREE.Color();
const _hsl = { h: 0, s: 0, l: 0 };

export function col(c: THREE.ColorRepresentation): THREE.Color {
  return new THREE.Color(c);
}

/** 在 HSL 空间里抖动颜色，让成排的瓦片、石块、木板各不相同 */
export function vary(c: THREE.ColorRepresentation, rng: Rng, l = 0.05, s = 0.04, h = 0.01): THREE.Color {
  const out = new THREE.Color(c);
  out.getHSL(_hsl);
  out.setHSL(
    (_hsl.h + rng.jitter(h) + 1) % 1,
    THREE.MathUtils.clamp(_hsl.s + rng.jitter(s), 0, 1),
    THREE.MathUtils.clamp(_hsl.l + rng.jitter(l), 0, 1),
  );
  return out;
}

export function mixCol(a: THREE.ColorRepresentation, b: THREE.ColorRepresentation, t: number): THREE.Color {
  return new THREE.Color(a).lerp(_c.set(b), t);
}

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export function T(
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = sx,
  sz = sx,
): THREE.Matrix4 {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

export function mul(...ms: THREE.Matrix4[]): THREE.Matrix4 {
  const out = new THREE.Matrix4();
  for (const m of ms) out.multiply(m);
  return out;
}

export interface AddOpts {
  color?: THREE.ColorRepresentation | THREE.Color;
  /** 顶点色函数（世界/局部坐标 → 颜色），优先于 color */
  colorFn?: (p: THREE.Vector3, n: THREE.Vector3) => THREE.Color;
  m?: THREE.Matrix4;
  /** 额外的逐顶点属性（例如风摆权重） */
  attrs?: Record<string, number | ((p: THREE.Vector3) => number)>;
  /** 保留源几何上已有的 color 与附加属性 */
  keep?: boolean;
}

const _nm = new THREE.Matrix3();
const _baseCol = new THREE.Color();
const _vPos = new THREE.Vector3();
const _vNor = new THREE.Vector3();

export class GeoBuilder {
  private _count = 0;
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private uv: number[] | null;
  private idx: number[] = [];
  private extra: Map<string, number[]>;
  readonly attrNames: string[];

  constructor(attrNames: string[] = [], keepUv = false) {
    this.attrNames = attrNames;
    this.uv = keepUv ? [] : null;
    this.extra = new Map(attrNames.map((n) => [n, []]));
  }

  get count(): number {
    return this._count;
  }

  add(geo: THREE.BufferGeometry, opts: AddOpts = {}): this {
    const posAttr = geo.attributes.position as THREE.BufferAttribute | undefined;
    if (!posAttr || posAttr.count === 0) return this;
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const norAttr = geo.attributes.normal as THREE.BufferAttribute;
    const posArr = posAttr.array;
    const norArr = norAttr.array;
    const n = posAttr.count;
    const baseVertex = this.pos.length / 3;

    if (geo.index) {
      const idxArr = geo.index.array;
      const m = idxArr.length;
      for (let i = 0; i < m; i++) this.idx.push(baseVertex + idxArr[i]);
    } else {
      for (let i = 0; i < n; i++) this.idx.push(baseVertex + i);
    }

    const keepCol = !!(opts.keep && geo.attributes.color);
    const colArr = keepCol ? (geo.attributes.color as THREE.BufferAttribute).array : null;
    const colorFn = opts.colorFn;
    let cr = 1;
    let cg = 1;
    let cb = 1;
    if (!keepCol && !colorFn && opts.color !== undefined) {
      if (opts.color instanceof THREE.Color) {
        cr = opts.color.r;
        cg = opts.color.g;
        cb = opts.color.b;
      } else {
        _baseCol.set(opts.color as THREE.ColorRepresentation);
        cr = _baseCol.r;
        cg = _baseCol.g;
        cb = _baseCol.b;
      }
    }

    const mat = opts.m;
    let m00 = 1, m01 = 0, m02 = 0, m10 = 0, m11 = 1, m12 = 0, m20 = 0, m21 = 0, m22 = 1, tx = 0, ty = 0, tz = 0;
    let n00 = 1, n01 = 0, n02 = 0, n10 = 0, n11 = 1, n12 = 0, n20 = 0, n21 = 0, n22 = 1;
    if (mat) {
      const e = mat.elements;
      m00 = e[0]; m01 = e[1]; m02 = e[2];
      m10 = e[4]; m11 = e[5]; m12 = e[6];
      m20 = e[8]; m21 = e[9]; m22 = e[10];
      tx = e[12]; ty = e[13]; tz = e[14];
      _nm.getNormalMatrix(mat);
      const ne = _nm.elements;
      n00 = ne[0]; n01 = ne[1]; n02 = ne[2];
      n10 = ne[3]; n11 = ne[4]; n12 = ne[5];
      n20 = ne[6]; n21 = ne[7]; n22 = ne[8];
    }

    const { pos, nor, col } = this;
    const uvDst = this.uv;
    const uvAttr = uvDst ? (geo.attributes.uv as THREE.BufferAttribute | undefined) : undefined;
    const uvArr = uvAttr?.array ?? null;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      const ox = posArr[i3];
      const oy = posArr[i3 + 1];
      const oz = posArr[i3 + 2];
      const onx = norArr[i3];
      const ony = norArr[i3 + 1];
      const onz = norArr[i3 + 2];

      let vx: number, vy: number, vz: number;
      let nx: number, ny: number, nz: number;
      if (mat) {
        vx = m00 * ox + m10 * oy + m20 * oz + tx;
        vy = m01 * ox + m11 * oy + m21 * oz + ty;
        vz = m02 * ox + m12 * oy + m22 * oz + tz;
        nx = n00 * onx + n10 * ony + n20 * onz;
        ny = n01 * onx + n11 * ony + n21 * onz;
        nz = n02 * onx + n12 * ony + n22 * onz;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl;
        ny /= nl;
        nz /= nl;
      } else {
        vx = ox; vy = oy; vz = oz;
        nx = onx; ny = ony; nz = onz;
      }
      pos.push(vx, vy, vz);
      nor.push(nx, ny, nz);
      if (uvDst) {
        if (uvArr) {
          const i2 = i * 2;
          uvDst.push(uvArr[i2], uvArr[i2 + 1]);
        } else {
          uvDst.push(0, 0);
        }
      }

      if (colArr) {
        col.push(colArr[i3], colArr[i3 + 1], colArr[i3 + 2]);
      } else if (colorFn) {
        const c = colorFn(_vPos.set(vx, vy, vz), _vNor.set(nx, ny, nz));
        col.push(c.r, c.g, c.b);
      } else {
        col.push(cr, cg, cb);
      }
    }

    for (let a = 0; a < this.attrNames.length; a++) {
      const name = this.attrNames[a];
      const dst = this.extra.get(name)!;
      const v = opts.attrs?.[name];
      if (opts.keep && geo.attributes[name] && v === undefined) {
        const srcArr = (geo.attributes[name] as THREE.BufferAttribute).array;
        for (let i = 0; i < n; i++) dst.push(srcArr[i]);
      } else if (typeof v === 'function') {
        const base3 = baseVertex * 3;
        for (let i = 0; i < n; i++) {
          const k3 = base3 + i * 3;
          dst.push(v(_vPos.set(pos[k3], pos[k3 + 1], pos[k3 + 2])));
        }
      } else {
        const fillVal = typeof v === 'number' ? v : 0;
        for (let i = 0; i < n; i++) dst.push(fillVal);
      }
    }

    this._count++;
    return this;
  }

  /** 把另一个构建器的所有零件并入（可带变换） */
  merge(other: GeoBuilder, m?: THREE.Matrix4): this {
    if (other._count === 0 || other.pos.length === 0) return this;
    const baseVertex = this.pos.length / 3;
    const n = other.pos.length / 3;
    const oIdx = other.idx;
    for (let i = 0; i < oIdx.length; i++) this.idx.push(baseVertex + oIdx[i]);

    const oPos = other.pos;
    const oNor = other.nor;
    const oCol = other.col;
    if (m) {
      const e = m.elements;
      const m00 = e[0], m01 = e[1], m02 = e[2];
      const m10 = e[4], m11 = e[5], m12 = e[6];
      const m20 = e[8], m21 = e[9], m22 = e[10];
      const tx = e[12], ty = e[13], tz = e[14];
      _nm.getNormalMatrix(m);
      const ne = _nm.elements;
      const n00 = ne[0], n01 = ne[1], n02 = ne[2];
      const n10 = ne[3], n11 = ne[4], n12 = ne[5];
      const n20 = ne[6], n21 = ne[7], n22 = ne[8];
      for (let i = 0; i < n; i++) {
        const i3 = i * 3;
        const ox = oPos[i3], oy = oPos[i3 + 1], oz = oPos[i3 + 2];
        const onx = oNor[i3], ony = oNor[i3 + 1], onz = oNor[i3 + 2];
        this.pos.push(
          m00 * ox + m10 * oy + m20 * oz + tx,
          m01 * ox + m11 * oy + m21 * oz + ty,
          m02 * ox + m12 * oy + m22 * oz + tz,
        );
        let nx = n00 * onx + n10 * ony + n20 * onz;
        let ny = n01 * onx + n11 * ony + n21 * onz;
        let nz = n02 * onx + n12 * ony + n22 * onz;
        const nl = Math.hypot(nx, ny, nz) || 1;
        this.nor.push(nx / nl, ny / nl, nz / nl);
        this.col.push(oCol[i3], oCol[i3 + 1], oCol[i3 + 2]);
      }
    } else {
      for (let i = 0; i < oPos.length; i++) {
        this.pos.push(oPos[i]);
        this.nor.push(oNor[i]);
        this.col.push(oCol[i]);
      }
    }

    if (this.uv) {
      if (other.uv) {
        for (let i = 0; i < other.uv.length; i++) this.uv.push(other.uv[i]);
      } else {
        for (let i = 0; i < n; i++) this.uv.push(0, 0);
      }
    }

    for (const name of this.attrNames) {
      const dst = this.extra.get(name)!;
      const src = other.extra.get(name);
      if (src) {
        for (let i = 0; i < n; i++) dst.push(src[i]);
      } else {
        for (let i = 0; i < n; i++) dst.push(0);
      }
    }
    this._count += other._count;
    return this;
  }

  build(bakeAO = true): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    if (this._count === 0 || this.pos.length === 0) {
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
      return g;
    }
    const vCount = this.pos.length / 3;
    const posArr = new Float32Array(this.pos);
    const norArr = new Float32Array(this.nor);
    const colArr = new Float32Array(this.col);

    // 零 GPU 额外开销的「手作微缩模型顶点色烘焙 AO」：
    //   - 底座接触微暗 + 屋檐/悬挑朝下面微影 + 向阳顶面微提亮
    //   - 手机流畅档关闭重型 N8AO 时依然拥有惊艳的雕塑立体层次！
    if (bakeAO && !this.attrNames.includes('glow') && vCount > 12) {
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 1; i < posArr.length; i += 3) {
        const y = posArr[i];
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const spanY = maxY - minY;
      if (spanY > 0.28) {
        const invSpan = 1 / spanY;
        for (let i = 0; i < vCount; i++) {
          const i3 = i * 3;
          const hNorm = (posArr[i3 + 1] - minY) * invSpan;
          const ny = norArr[i3 + 1];
          // 1. 贴地底座接触遮蔽（0..22% 高度温柔压深最多 11%）
          let shade = hNorm < 0.22 ? 0.89 + (hNorm / 0.22) * 0.11 : 1.0;
          // 2. 屋檐底/悬挑朝下面立体微影（ny < -0.15 压深最多 11%）
          if (ny < -0.15) {
            const under = Math.min(1, (-ny - 0.15) / 0.85);
            shade *= 1.0 - under * 0.11;
          } else if (ny > 0.58 && hNorm > 0.5) {
            // 3. 向阳顶面微奶油高光（最多 +4.5%）
            const topK = ((ny - 0.58) / 0.42) * ((hNorm - 0.5) / 0.5);
            shade *= 1.0 + topK * 0.045;
          }
          // 暗部极轻偏向冷紫褐、亮部极轻偏向暖奶油，增强手绘绘本色温层次
          const coolShift = shade < 1.0 ? (1.0 - shade) * 0.14 : 0;
          colArr[i3] = Math.min(1, colArr[i3] * shade * (1 - coolShift * 0.35));
          colArr[i3 + 1] = Math.min(1, colArr[i3 + 1] * shade * (1 - coolShift * 0.2));
          colArr[i3 + 2] = Math.min(1, colArr[i3 + 2] * shade * (1 + coolShift * 0.35));
        }
      }
    }

    g.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(norArr, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    if (this.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    for (const [name, arr] of this.extra) {
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(arr), 1));
    }
    const idxArr = vCount > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx);
    g.setIndex(new THREE.BufferAttribute(idxArr, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// ---------------------------------------------------------------------------
// 基础形体
// ---------------------------------------------------------------------------

/**
 * 缓存的基础形体存成普通 BufferGeometry（数据完全相同）。
 * three 的 clone() 会先用默认参数 new 一个同类几何再覆盖：圆角块每拼一次零件就白白重建一遍。
 */
function plain(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry().copy(g);
  g.dispose();
  return out;
}

/**
 * 轻量模式：圆角块只倒一道角（108 片三角形，而不是 300 片）。
 * 小镇房块一栋就有几百扇窗框、几百块石头，远看分不出差别；只在 lite() 包住的生成过程里生效。
 */
let liteBoxes = false;
export function lite<T>(fn: () => T): T {
  const prev = liteBoxes;
  liteBoxes = true;
  try {
    return fn();
  } finally {
    liteBoxes = prev;
  }
}

/**
 * 24 顶点真实 45° 倒角盒（Chamfered Box）：
 * 与普通 BoxGeometry 同为 24 顶点，但拥有真实的 12 条倒角棱边与 8 个切角顶点，
 * 让房块的窗框、石基、木梁和招牌在保持 20ms 极致速度的同时，拥有手办/黏土微缩模型的温润边角高光。
 */
function makeChamferBox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const hx = w * 0.5;
  const hy = h * 0.5;
  const hz = d * 0.5;
  const cr = Math.max(0.002, Math.min(r, hx * 0.42, hy * 0.42, hz * 0.42));
  const pos = new Float32Array(24 * 3);
  const nor = new Float32Array(24 * 3);

  const idxOf = (sx: number, sy: number, sz: number, axis: 0 | 1 | 2) =>
    (((sx > 0 ? 1 : 0) | (sy > 0 ? 2 : 0) | (sz > 0 ? 4 : 0)) * 3) + axis;

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const vx = idxOf(sx, sy, sz, 0);
        const vy = idxOf(sx, sy, sz, 1);
        const vz = idxOf(sx, sy, sz, 2);
        pos[vx * 3] = sx * hx;
        pos[vx * 3 + 1] = sy * (hy - cr);
        pos[vx * 3 + 2] = sz * (hz - cr);
        pos[vy * 3] = sx * (hx - cr);
        pos[vy * 3 + 1] = sy * hy;
        pos[vy * 3 + 2] = sz * (hz - cr);
        pos[vz * 3] = sx * (hx - cr);
        pos[vz * 3 + 1] = sy * (hy - cr);
        pos[vz * 3 + 2] = sz * hz;

        const setN = (id: number, a: number, b: number, c: number) => {
          const l = Math.hypot(a, b, c) || 1;
          nor[id * 3] = a / l;
          nor[id * 3 + 1] = b / l;
          nor[id * 3 + 2] = c / l;
        };
        setN(vx, sx * 0.88, sy * 0.34, sz * 0.34);
        setN(vy, sx * 0.34, sy * 0.88, sz * 0.34);
        setN(vz, sx * 0.34, sy * 0.34, sz * 0.88);
      }
    }
  }

  const indices: number[] = [];
  const pushTri = (a: number, b: number, c: number, ox: number, oy: number, oz: number) => {
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
    const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    if (cx * ox + cy * oy + cz * oz >= 0) indices.push(a, b, c);
    else indices.push(a, c, b);
  };
  const pushQuad = (a: number, b: number, c: number, d0: number, ox: number, oy: number, oz: number) => {
    pushTri(a, b, c, ox, oy, oz);
    pushTri(a, c, d0, ox, oy, oz);
  };

  // 6 个主面
  for (const sx of [-1, 1]) {
    pushQuad(idxOf(sx, -1, -1, 0), idxOf(sx, -1, 1, 0), idxOf(sx, 1, 1, 0), idxOf(sx, 1, -1, 0), sx, 0, 0);
  }
  for (const sy of [-1, 1]) {
    pushQuad(idxOf(-1, sy, -1, 1), idxOf(1, sy, -1, 1), idxOf(1, sy, 1, 1), idxOf(-1, sy, 1, 1), 0, sy, 0);
  }
  for (const sz of [-1, 1]) {
    pushQuad(idxOf(-1, -1, sz, 2), idxOf(1, -1, sz, 2), idxOf(1, 1, sz, 2), idxOf(-1, 1, sz, 2), 0, 0, sz);
  }
  // 12 条斜切倒角棱面
  for (const sy of [-1, 1]) {
    for (const sz of [-1, 1]) {
      pushQuad(idxOf(-1, sy, sz, 1), idxOf(1, sy, sz, 1), idxOf(1, sy, sz, 2), idxOf(-1, sy, sz, 2), 0, sy, sz);
    }
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      pushQuad(idxOf(sx, -1, sz, 0), idxOf(sx, 1, sz, 0), idxOf(sx, 1, sz, 2), idxOf(sx, -1, sz, 2), sx, 0, sz);
    }
  }
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      pushQuad(idxOf(sx, sy, -1, 0), idxOf(sx, sy, 1, 0), idxOf(sx, sy, 1, 1), idxOf(sx, sy, -1, 1), sx, sy, 0);
    }
  }
  // 8 个切角三角面
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pushTri(idxOf(sx, sy, sz, 0), idxOf(sx, sy, sz, 1), idxOf(sx, sy, sz, 2), sx, sy, sz);
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(indices);
  return g;
}

const rboxCache = new Map<string, THREE.BufferGeometry>();
export function rbox(w: number, h: number, d: number, r = 0.03, seg = 2): THREE.BufferGeometry {
  if (liteBoxes) {
    w = Math.max(0.01, Math.round(w * 50) / 50);
    h = Math.max(0.01, Math.round(h * 50) / 50);
    d = Math.max(0.01, Math.round(d * 50) / 50);
    const cr = Math.max(0.008, Math.round(Math.min(r, w * 0.35, h * 0.35, d * 0.35) * 100) / 100);
    const key = `lite_${w.toFixed(2)}_${h.toFixed(2)}_${d.toFixed(2)}_${cr.toFixed(2)}`;
    let g = rboxCache.get(key);
    if (!g) {
      g = makeChamferBox(w, h, d, cr);
      rboxCache.set(key, g);
    }
    return g;
  }
  const rr = Math.min(r, w * 0.49, h * 0.49, d * 0.49);
  const key = `${w.toFixed(3)}_${h.toFixed(3)}_${d.toFixed(3)}_${rr.toFixed(3)}_${seg}`;
  let g = rboxCache.get(key);
  if (!g) {
    g = plain(new RoundedBoxGeometry(w, h, d, seg, rr));
    g.deleteAttribute('uv');
    rboxCache.set(key, g);
  }
  return g;
}

const stoneUnit = new Map<number, THREE.BufferGeometry>();
/**
 * 石块：单位圆角盒按尺寸缩放（圆角随之略呈椭圆，对石头来说反而更自然）。
 * 大量调用时比逐个生成 RoundedBoxGeometry 快得多。
 */
export function stoneBox(seg = 2, round = 0.2): THREE.BufferGeometry {
  if (liteBoxes) {
    const rk = Math.round(round * 100);
    let g = stoneUnit.get(-rk - 1);
    if (!g) {
      g = makeChamferBox(1, 1, 1, Math.min(0.28, Math.max(0.08, round)));
      stoneUnit.set(-rk - 1, g);
    }
    return g;
  }
  const k = seg * 100 + Math.round(round * 100);
  let g = stoneUnit.get(k);
  if (!g) {
    g = plain(new RoundedBoxGeometry(1, 1, 1, seg, round));
    g.deleteAttribute('uv');
    stoneUnit.set(k, g);
  }
  return g;
}

const primCache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = primCache.get(key);
  if (!g) {
    g = plain(make());
    g.deleteAttribute('uv');
    primCache.set(key, g);
  }
  return g;
}

export function cyl(rTop: number, rBot: number, h: number, seg = 16, open = false): THREE.BufferGeometry {
  if (liteBoxes) {
    rTop = Math.round(rTop * 200) / 200;
    rBot = Math.round(rBot * 200) / 200;
    h = Math.round(h * 50) / 50;
    seg = Math.min(seg, 10);
  }
  return cached(`c${rTop.toFixed(4)}_${rBot.toFixed(4)}_${h.toFixed(4)}_${seg}_${open}`, () => new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open));
}

export function sphere(r: number, w = 16, h = 12): THREE.BufferGeometry {
  if (liteBoxes) {
    r = Math.max(0.005, Math.round(r * 200) / 200);
    w = Math.min(w, 10);
    h = Math.min(h, 8);
  }
  return cached(`s${r.toFixed(4)}_${w}_${h}`, () => new THREE.SphereGeometry(r, w, h));
}

export function lathe(pts: [number, number][], seg = 24): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    pts.map(([x, y]) => new THREE.Vector2(Math.max(0.0001, x), y)),
    seg,
  );
}

export function extrude(shape: THREE.Shape, depth: number, bevel = 0.02, bevelSeg = 2, curveSeg = 16): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: bevelSeg,
    curveSegments: curveSeg,
  });
  // 让挤出体在 z 上居中
  g.translate(0, 0, -depth / 2);
  return g;
}

/** 平滑变粗细的管子（树干、藤蔓、铁艺） */
export function taperTube(
  pts: THREE.Vector3[],
  radius: (t: number) => number,
  radialSeg = 8,
  lengthSeg = 12,
  closeEnds = true,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const frames = curve.computeFrenetFrames(lengthSeg, false);
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  for (let i = 0; i <= lengthSeg; i++) {
    const t = i / lengthSeg;
    curve.getPointAt(t, P);
    const r = radius(t);
    const nrm = frames.normals[i];
    const bin = frames.binormals[i];
    for (let j = 0; j <= radialSeg; j++) {
      const a = (j / radialSeg) * Math.PI * 2;
      const sin = Math.sin(a);
      const cos = -Math.cos(a);
      N.set(cos * nrm.x + sin * bin.x, cos * nrm.y + sin * bin.y, cos * nrm.z + sin * bin.z).normalize();
      positions.push(P.x + r * N.x, P.y + r * N.y, P.z + r * N.z);
      normals.push(N.x, N.y, N.z);
    }
  }
  for (let i = 0; i < lengthSeg; i++) {
    for (let j = 0; j < radialSeg; j++) {
      const a = i * (radialSeg + 1) + j;
      const b = (i + 1) * (radialSeg + 1) + j;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  if (closeEnds) {
    for (const end of [0, 1]) {
      const t = end;
      curve.getPointAt(t, P);
      const tan = curve.getTangentAt(t).multiplyScalar(end === 0 ? -1 : 1);
      const centerIdx = positions.length / 3;
      positions.push(P.x, P.y, P.z);
      normals.push(tan.x, tan.y, tan.z);
      const ring = end === 0 ? 0 : lengthSeg * (radialSeg + 1);
      for (let j = 0; j < radialSeg; j++) {
        if (end === 0) indices.push(centerIdx, ring + j, ring + j + 1);
        else indices.push(centerIdx, ring + j + 1, ring + j);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setIndex(indices);
  return g;
}

/**
 * 有机团块：噪声扰动的球体，用于树冠、灌木、石头、云朵。
 * flatBottom: 把底部压平（石头、云）。
 */
export function blob(
  r: number,
  opts: { detail?: number; amp?: number; freq?: number; seed?: number; squashY?: number; flatBottom?: number } = {},
): THREE.BufferGeometry {
  const { detail = 3, amp = 0.18, freq = 1.6, seed = 0, squashY = 1, flatBottom } = opts;
  if (liteBoxes || detail <= 1) {
    const qr = Math.round(r * 50) / 50;
    const qs = Math.abs(Math.round(seed * 3)) % 16;
    const key = `blob_${qr.toFixed(2)}_${detail}_${amp.toFixed(2)}_${freq.toFixed(1)}_${qs}_${squashY.toFixed(2)}_${flatBottom ?? 'n'}`;
    return cached(key, () => makeBlob(qr, detail, amp, freq, qs, squashY, flatBottom));
  }
  return makeBlob(r, detail, amp, freq, seed, squashY, flatBottom);
}

function makeBlob(
  r: number,
  detail: number,
  amp: number,
  freq: number,
  seed: number,
  squashY: number,
  flatBottom?: number,
): THREE.BufferGeometry {
  const unit = unitIcosphere(detail);
  const src = unit.attributes.position.array as Float32Array;
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    const dx = src[i];
    const dy = src[i + 1];
    const dz = src[i + 2];
    const n = noise.noise3(dx * freq + seed * 7.13, dy * freq + seed * 3.71, dz * freq - seed * 1.37);
    const n2 = noise.noise3(dx * freq * 2.7 - seed, dy * freq * 2.7 + seed * 2.1, dz * freq * 2.7) * 0.35;
    const s = r * (1 + (n + n2) * amp);
    let y = dy * s * squashY;
    if (flatBottom !== undefined && y < flatBottom) y = flatBottom + (y - flatBottom) * 0.15;
    out[i] = dx * s;
    out[i + 1] = y;
    out[i + 2] = dz * s;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(out, 3));
  g.setIndex(unit.index);
  g.computeVertexNormals();
  return g;
}

const icoCache = new Map<number, THREE.BufferGeometry>();
/** 焊接好顶点的单位二十面球（按细分级别缓存） */
function unitIcosphere(detail: number): THREE.BufferGeometry {
  let g = icoCache.get(detail);
  if (!g) {
    const raw = new THREE.IcosahedronGeometry(1, detail);
    raw.deleteAttribute('normal');
    raw.deleteAttribute('uv');
    g = mergeVerticesSimple(raw);
    icoCache.set(detail, g);
  }
  return g;
}

/** 轻量顶点焊接（按位置量化），让 Icosahedron 之类的几何可以平滑着色 */
export function mergeVerticesSimple(g: THREE.BufferGeometry, tol = 1e-4): THREE.BufferGeometry {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const map = new Map<string, number>();
  const newPos: number[] = [];
  const idx: number[] = [];
  const inv = 1 / tol;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const key = `${Math.round(x * inv)}_${Math.round(y * inv)}_${Math.round(z * inv)}`;
    let id = map.get(key);
    if (id === undefined) {
      id = newPos.length / 3;
      map.set(key, id);
      newPos.push(x, y, z);
    }
    idx.push(id);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(newPos, 3));
  out.setIndex(idx);
  return out;
}

/** 让法线朝「团块中心」外发散：树冠、灌木会像一团柔软的云那样受光 */
export function sphericalNormals(g: THREE.BufferGeometry, center: THREE.Vector3, amount = 0.7): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const s = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    s.copy(p).sub(center).normalize();
    n.lerp(s, amount).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  nor.needsUpdate = true;
}

/** 圆角矩形 Shape */
export function roundRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2,
    y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** 拱形（下方矩形 + 上方半圆），底边在 y=0 */
export function archShape(w: number, h: number, segments = 20): THREE.Shape {
  const s = new THREE.Shape();
  const r = w / 2;
  const straight = Math.max(0, h - r);
  s.moveTo(-r, 0);
  s.lineTo(r, 0);
  s.lineTo(r, straight);
  for (let i = 1; i <= segments; i++) {
    const a = (i / segments) * Math.PI;
    s.lineTo(Math.cos(a) * r, straight + Math.sin(a) * r);
  }
  s.lineTo(-r, 0);
  return s;
}

/** 拱形路径（作为洞） */
export function archPath(w: number, h: number, segments = 20, ox = 0, oy = 0): THREE.Path {
  const p = new THREE.Path();
  const r = w / 2;
  const straight = Math.max(0, h - r);
  p.moveTo(ox - r, oy);
  p.lineTo(ox - r, oy + straight);
  for (let i = 1; i <= segments; i++) {
    const a = Math.PI - (i / segments) * Math.PI;
    p.lineTo(ox + Math.cos(a) * r, oy + straight + Math.sin(a) * r);
  }
  p.lineTo(ox + r, oy);
  p.lineTo(ox - r, oy);
  return p;
}

export function heartPath(size: number, ox = 0, oy = 0): THREE.Path {
  const p = new THREE.Path();
  const s = size;
  p.moveTo(ox, oy - s * 0.55);
  p.bezierCurveTo(ox - s * 0.9, oy + s * 0.05, ox - s * 0.45, oy + s * 0.7, ox, oy + s * 0.25);
  p.bezierCurveTo(ox + s * 0.45, oy + s * 0.7, ox + s * 0.9, oy + s * 0.05, ox, oy - s * 0.55);
  return p;
}

/** 二次悬链线（灯串、绳索） */
export function catenary(a: THREE.Vector3, b: THREE.Vector3, sag: number, n = 16): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = a.clone().lerp(b, t);
    p.y -= sag * 4 * t * (1 - t);
    pts.push(p);
  }
  return pts;
}

export function flipNormals(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const pos = ng.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 3) {
    const x = pos.getX(i + 1),
      y = pos.getY(i + 1),
      z = pos.getZ(i + 1);
    pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
    pos.setXYZ(i + 2, x, y, z);
  }
  const nor = ng.attributes.normal as THREE.BufferAttribute | undefined;
  if (nor) for (let i = 0; i < nor.count; i++) nor.setXYZ(i, -nor.getX(i), -nor.getY(i), -nor.getZ(i));
  return ng;
}
