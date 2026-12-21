import { Rng } from '../core/rng';

// ---------------------------------------------------------------------------
// 无限的不规则四边形网格（Townscaper 的做法，按区块按需生成）：
//   六边形三角网 → 随机两两合并成四边形 → 全部细分成四边形 → 松弛成接近正方形。
// 三角形按所在区块（约 48 米、边界是弯曲的）分组；每个区块用自己的种子合并、细分、松弛，
// 区块交界处的格点保持原位，所以相邻区块各自生成也能严丝合缝地拼上。
// 房块落在网格「顶点」上；顶点周围几个四边形的中心围成的多边形（对偶格）就是这一格的占地。
// 每个顶点有一个全局固定的编号（由六边形格点坐标算出来），同一个位置永远是同一个编号。
// ---------------------------------------------------------------------------

export interface Cell {
  /** 格子编号（= 网格顶点编号） */
  id: number;
  /** 格心（网格顶点） */
  x: number;
  z: number;
  /** 对偶格角点（相邻四边形的中心），逆时针 */
  cx: number[];
  cz: number[];
  /** 第 i 条边（角点 i → i+1）对面的邻居格 */
  nbr: number[];
  /** 第 i 个角点所在的四边形 */
  quad: number[];
  /** 第 i 条边朝外的单位法线 */
  nx: number[];
  nz: number[];
  /** 包围盒 */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export const SPACING = 6.5;
const ROW = (SPACING * Math.sqrt(3)) / 2;
/** 区块边长 */
const CS = 48;
/** 区块边界的弯曲幅度 */
const WARP = 6;
const OFF = 32768;
const RELAX = 60;

// ---------------------------------------------------------------------------
// 编号：种类（0 格点 / 1 边中点 / 2 三角形或多边形中心）+ 格点坐标 + 子编号
// ---------------------------------------------------------------------------
const enc = (kind: number, q: number, r: number, sub: number): number => ((kind * 65536 + (q + OFF)) * 65536 + (r + OFF)) * 4 + sub;

function dec(id: number): [number, number, number, number] {
  const sub = id % 4;
  let rest = (id - sub) / 4;
  const rr = rest % 65536;
  rest = (rest - rr) / 65536;
  const qq = rest % 65536;
  const kind = (rest - qq) / 65536;
  return [kind, qq - OFF, rr - OFF, sub];
}

const latId = (q: number, r: number) => enc(0, q, r, 0);
const triId = (q: number, r: number, t: number) => enc(2, q, r, t);
const latPos = (q: number, r: number): [number, number] => [SPACING * (q + r / 2), ROW * r];

/** 三角形的三个格点（逆时针） */
function triVerts(q: number, r: number, t: number): [number, number][] {
  return t === 0
    ? [
        [q, r],
        [q + 1, r],
        [q, r + 1],
      ]
    : [
        [q + 1, r],
        [q + 1, r + 1],
        [q, r + 1],
      ];
}

/** 三角形第 k 条边（顶点 k → k+1）对面的三角形 */
function triAcross(q: number, r: number, t: number, k: number): [number, number, number] {
  if (t === 0) return k === 0 ? [q, r - 1, 1] : k === 1 ? [q, r, 1] : [q - 1, r, 1];
  return k === 0 ? [q + 1, r, 0] : k === 1 ? [q, r + 1, 0] : [q, r, 0];
}

/** 两个相邻格点之间那条边的中点编号 */
function midId(q1: number, r1: number, q2: number, r2: number): number {
  if (r1 === r2) return enc(1, Math.min(q1, q2), r1, 0);
  if (q1 === q2) return enc(1, q1, Math.min(r1, r2), 1);
  return enc(1, Math.min(q1, q2), Math.min(r1, r2), 2);
}

function midEnds(q: number, r: number, dir: number): [number, number, number, number] {
  if (dir === 0) return [q, r, q + 1, r];
  if (dir === 1) return [q, r, q, r + 1];
  return [q + 1, r, q, r + 1];
}

/** 一条边两侧的三角形 */
function midTris(q: number, r: number, dir: number): [number, number, number][] {
  if (dir === 0)
    return [
      [q, r, 0],
      [q, r - 1, 1],
    ];
  if (dir === 1)
    return [
      [q, r, 0],
      [q - 1, r, 1],
    ];
  return [
    [q, r, 0],
    [q, r, 1],
  ];
}

/** 一个格点周围的六个三角形 */
function latTris(q: number, r: number): [number, number, number][] {
  return [
    [q, r, 0],
    [q - 1, r, 0],
    [q, r - 1, 0],
    [q - 1, r, 1],
    [q - 1, r - 1, 1],
    [q, r - 1, 1],
  ];
}

// ---------------------------------------------------------------------------
// 区块
// ---------------------------------------------------------------------------
const warpX = (z: number) => 3.6 * Math.sin(z * 0.087 + 1.3) + 2.2 * Math.sin(z * 0.21 + 0.4);
const warpZ = (x: number) => 3.6 * Math.sin(x * 0.079 + 2.1) + 2.2 * Math.sin(x * 0.23 + 5.2);

function chunkOfPoint(x: number, z: number): [number, number] {
  return [Math.floor((x + warpX(z)) / CS), Math.floor((z + warpZ(x)) / CS)];
}

function chunkOfTri(q: number, r: number, t: number): [number, number] {
  const v = triVerts(q, r, t);
  let x = 0;
  let z = 0;
  for (const [a, b] of v) {
    const p = latPos(a, b);
    x += p[0];
    z += p[1];
  }
  return chunkOfPoint(x / 3, z / 3);
}

const chunkKey = (i: number, j: number) => (i + OFF) * 65536 + (j + OFF);

function hash2(a: number, b: number, seed: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35) ^ Math.imul(seed + 0x27d4eb2f, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0 || 1;
}

interface Chunk {
  key: number;
  /** 区块自己松弛过的顶点（内部格点、内部边中点、多边形中心）的位置 */
  pos: Map<number, [number, number]>;
  /** 顶点 → 这个区块里以它为角的四边形 */
  vq: Map<number, number[]>;
  /** 四边形编号 → 四个角（逆时针） */
  quads: Map<number, number[]>;
}

const BUCKET = 4;
const bucketKey = (i: number, j: number) => (i + OFF) * 65536 + (j + OFF);

export class Grid {
  private chunks = new Map<number, Chunk>();
  private cells = new Map<number, Cell>();
  private buckets = new Map<number, number[]>();
  private bucketed = new Set<number>();

  constructor(readonly seed: number) {}

  // ---------------------------------------------------------------------------
  // 区块生成
  // ---------------------------------------------------------------------------
  private chunk(i: number, j: number): Chunk {
    const key = chunkKey(i, j);
    let ch = this.chunks.get(key);
    if (!ch) {
      ch = this.generate(i, j);
      this.chunks.set(key, ch);
    }
    return ch;
  }

  private generate(ci: number, cj: number): Chunk {
    // 1. 属于这个区块的三角形
    const pad = WARP + SPACING * 2;
    const x0 = ci * CS - pad;
    const x1 = (ci + 1) * CS + pad;
    const z0 = cj * CS - pad;
    const z1 = (cj + 1) * CS + pad;
    const r0 = Math.floor(z0 / ROW) - 1;
    const r1 = Math.ceil(z1 / ROW) + 1;
    const tris: [number, number, number][] = [];
    const mine = new Set<number>();
    for (let r = r0; r <= r1; r++) {
      const q0 = Math.floor(x0 / SPACING - r / 2) - 1;
      const q1 = Math.ceil(x1 / SPACING - r / 2) + 1;
      for (let q = q0; q <= q1; q++) {
        for (let t = 0; t < 2; t++) {
          const [a, b] = chunkOfTri(q, r, t);
          if (a !== ci || b !== cj) continue;
          tris.push([q, r, t]);
          mine.add(triId(q, r, t));
        }
      }
    }
    const inChunk = (q: number, r: number, t: number) => mine.has(triId(q, r, t));

    // 2. 随机两两合并成四边形（只和同一区块的邻居合并）
    const rng = new Rng(hash2(ci, cj, this.seed));
    tris.sort((a, b) => triId(...a) - triId(...b));
    for (let k = tris.length - 1; k > 0; k--) {
      const m = Math.floor(rng.next() * (k + 1));
      [tris[k], tris[m]] = [tris[m], tris[k]];
    }
    const used = new Set<number>();
    const polys: { lat: [number, number][]; center: number }[] = [];
    for (const [q, r, t] of tris) {
      const id = triId(q, r, t);
      if (used.has(id)) continue;
      used.add(id);
      const tv = triVerts(q, r, t);
      const cands: [number, number, number, number][] = [];
      for (let k = 0; k < 3; k++) {
        const [aq, ar, at] = triAcross(q, r, t, k);
        if (inChunk(aq, ar, at) && !used.has(triId(aq, ar, at))) cands.push([aq, ar, at, k]);
      }
      if (!cands.length) {
        polys.push({ lat: tv, center: id });
        continue;
      }
      const [aq, ar, at, k] = cands[Math.floor(rng.next() * cands.length)];
      const oid = triId(aq, ar, at);
      used.add(oid);
      const a = tv[k];
      const b = tv[(k + 1) % 3];
      const o = triVerts(aq, ar, at).find((p) => !(p[0] === a[0] && p[1] === a[1]) && !(p[0] === b[0] && p[1] === b[1]))!;
      polys.push({ lat: [a, o, b, tv[(k + 2) % 3]], center: Math.min(id, oid) });
    }

    // 3. 细分：每个多边形从中心连到各边中点，全部变成四边形
    const pos = new Map<number, [number, number]>();
    const quads = new Map<number, number[]>();
    const vq = new Map<number, number[]>();
    const fixed = new Set<number>();
    const initPos = (v: number, p: [number, number]) => {
      if (!pos.has(v)) pos.set(v, [p[0], p[1]]);
    };
    for (const { lat, center } of polys) {
      const n = lat.length;
      let cx = 0;
      let cz = 0;
      for (const [q, r] of lat) {
        const p = latPos(q, r);
        cx += p[0];
        cz += p[1];
        const v = latId(q, r);
        initPos(v, p);
        if (latTris(q, r).some(([a, b, c]) => !inChunk(a, b, c))) fixed.add(v);
      }
      initPos(center, [cx / n, cz / n]);
      const mids: number[] = [];
      for (let i = 0; i < n; i++) {
        const [qa, ra] = lat[i];
        const [qb, rb] = lat[(i + 1) % n];
        const m = midId(qa, ra, qb, rb);
        const pa = latPos(qa, ra);
        const pb = latPos(qb, rb);
        initPos(m, [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2]);
        const [, mq, mr, md] = dec(m);
        if (midTris(mq, mr, md).some(([a, b, c]) => !inChunk(a, b, c))) fixed.add(m);
        mids.push(m);
      }
      for (let i = 0; i < n; i++) {
        const corners = [latId(...lat[i]), mids[i], center, mids[(i + n - 1) % n]];
        const qid = center * 4 + i;
        quads.set(qid, corners);
        for (const v of corners) {
          let l = vq.get(v);
          if (!l) vq.set(v, (l = []));
          l.push(qid);
        }
      }
    }

    // 4. 松弛：带均匀尺寸场（sizing field）的正方形拟合 + 轻量拉普拉斯平滑
    //    - 保留区块交界处顶点固定，确保相邻区块无缝拼接且现有存档格子 ID 100% 兼容
    //    - 将每个四边形拟合正方形的半径向区块平均目标半径收敛，显著降低「一个大一个小」的面积方差
    const ids = [...pos.keys()];
    const force = new Map<number, [number, number]>();
    const nbrs = new Map<number, Set<number>>();
    for (const v of ids) {
      force.set(v, [0, 0]);
      nbrs.set(v, new Set());
    }
    let sumR = 0;
    let cntR = 0;
    for (const corners of quads.values()) {
      let ox = 0;
      let oz = 0;
      for (let i = 0; i < 4; i++) {
        const a = corners[i];
        const b = corners[(i + 1) % 4];
        nbrs.get(a)!.add(b);
        nbrs.get(b)!.add(a);
        const p = pos.get(a)!;
        ox += p[0];
        oz += p[1];
      }
      ox /= 4;
      oz /= 4;
      for (const v of corners) {
        const p = pos.get(v)!;
        sumR += Math.hypot(p[0] - ox, p[1] - oz);
        cntR++;
      }
    }
    const targetR = cntR > 0 ? sumR / cntR : SPACING * 0.36;
    const SIZING_BLEND = 0.5;
    const LAPLACIAN_WEIGHT = 0.2;
    for (let it = 0; it < RELAX; it++) {
      for (const f of force.values()) {
        f[0] = 0;
        f[1] = 0;
      }
      for (const corners of quads.values()) {
        let ox = 0;
        let oz = 0;
        for (const v of corners) {
          const p = pos.get(v)!;
          ox += p[0];
          oz += p[1];
        }
        ox /= 4;
        oz /= 4;
        let sx = 0;
        let sz = 0;
        for (let i = 0; i < 4; i++) {
          const p = pos.get(corners[i])!;
          let rx = p[0] - ox;
          let rz = p[1] - oz;
          for (let k = 0; k < i; k++) {
            const t = rx;
            rx = rz;
            rz = -t;
          }
          sx += rx;
          sz += rz;
        }
        sx /= 4;
        sz /= 4;
        const r = Math.hypot(sx, sz);
        if (r > 1e-4) {
          const scale = (r + (targetR - r) * SIZING_BLEND) / r;
          sx *= scale;
          sz *= scale;
        }
        for (let i = 0; i < 4; i++) {
          let rx = sx;
          let rz = sz;
          for (let k = 0; k < i; k++) {
            const t = rx;
            rx = -rz;
            rz = t;
          }
          const p = pos.get(corners[i])!;
          const f = force.get(corners[i])!;
          f[0] += ox + rx - p[0];
          f[1] += oz + rz - p[1];
        }
      }
      for (const v of ids) {
        if (fixed.has(v)) continue;
        const ns = nbrs.get(v)!;
        if (!ns.size) continue;
        let ax = 0;
        let az = 0;
        for (const u of ns) {
          const pu = pos.get(u)!;
          ax += pu[0];
          az += pu[1];
        }
        const p = pos.get(v)!;
        const f = force.get(v)!;
        f[0] += (ax / ns.size - p[0]) * LAPLACIAN_WEIGHT;
        f[1] += (az / ns.size - p[1]) * LAPLACIAN_WEIGHT;
      }
      for (const v of ids) {
        if (fixed.has(v)) continue;
        const p = pos.get(v)!;
        const f = force.get(v)!;
        p[0] += f[0] * 0.16;
        p[1] += f[1] * 0.16;
      }
    }
    // 交界处的点不属于这个区块（位置由格点坐标决定，见 pos()）
    for (const v of fixed) pos.delete(v);

    const ch: Chunk = { key: chunkKey(ci, cj), pos, vq, quads };
    // 顶点登记进空间桶（位置此刻已经确定）
    this.chunks.set(ch.key, ch);
    for (const v of vq.keys()) {
      if (this.bucketed.has(v)) continue;
      this.bucketed.add(v);
      const [x, z] = this.pos(v);
      const k = bucketKey(Math.floor(x / BUCKET), Math.floor(z / BUCKET));
      let l = this.buckets.get(k);
      if (!l) this.buckets.set(k, (l = []));
      l.push(v);
    }
    return ch;
  }

  /** 一个顶点被哪些区块的四边形用到 */
  private chunksOf(v: number): [number, number][] {
    const [kind, q, r, sub] = dec(v);
    const tris = kind === 0 ? latTris(q, r) : kind === 1 ? midTris(q, r, sub) : [[q, r, sub] as [number, number, number]];
    const out: [number, number][] = [];
    const seen = new Set<number>();
    for (const [a, b, c] of tris) {
      const [i, j] = chunkOfTri(a, b, c);
      const k = chunkKey(i, j);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push([i, j]);
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // 查询
  // ---------------------------------------------------------------------------
  /** 顶点（格心）位置 */
  pos(v: number): [number, number] {
    const [kind, q, r, sub] = dec(v);
    const chs = this.chunksOf(v);
    if (chs.length === 1) {
      const p = this.chunk(chs[0][0], chs[0][1]).pos.get(v);
      if (p) return p;
    }
    if (kind === 0) return latPos(q, r);
    const [qa, ra, qb, rb] = midEnds(q, r, sub);
    const a = latPos(qa, ra);
    const b = latPos(qb, rb);
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }

  /** 四边形的四个角 */
  quadVerts(qid: number): number[] {
    const center = Math.floor(qid / 4);
    const [, q, r, t] = dec(center);
    const [i, j] = chunkOfTri(q, r, t);
    return this.chunk(i, j).quads.get(qid)!;
  }

  quadCenter(qid: number): [number, number] {
    let x = 0;
    let z = 0;
    for (const v of this.quadVerts(qid)) {
      const p = this.pos(v);
      x += p[0];
      z += p[1];
    }
    return [x / 4, z / 4];
  }

  /** 以 v 为角的所有四边形 */
  quadsAround(v: number): number[] {
    const out: number[] = [];
    for (const [i, j] of this.chunksOf(v)) out.push(...(this.chunk(i, j).vq.get(v) ?? []));
    return out;
  }

  /** 与 q 共用边 a-b 的另一个四边形 */
  quadAcross(qid: number, a: number, b: number): number | null {
    for (const o of this.quadsAround(a)) {
      if (o !== qid && this.quadVerts(o).includes(b)) return o;
    }
    return null;
  }

  /** 格子（对偶格） */
  cell(v: number): Cell {
    let c = this.cells.get(v);
    if (c) return c;
    const [px, pz] = this.pos(v);
    const centers = new Map<number, [number, number]>();
    const around = this.quadsAround(v);
    for (const q of around) centers.set(q, this.quadCenter(q));
    around.sort((a, b) => {
      const pa = centers.get(a)!;
      const pb = centers.get(b)!;
      return Math.atan2(pa[1] - pz, pa[0] - px) - Math.atan2(pb[1] - pz, pb[0] - px);
    });
    const n = around.length;
    const side = (q: number) => {
      const vs = this.quadVerts(q);
      const k = vs.indexOf(v);
      return [vs[(k + 1) % 4], vs[(k + 3) % 4]];
    };
    c = { id: v, x: px, z: pz, cx: [], cz: [], nbr: [], quad: around, nx: [], nz: [], x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    for (const q of around) {
      const [x, z] = centers.get(q)!;
      c.cx.push(x);
      c.cz.push(z);
      c.x0 = Math.min(c.x0, x);
      c.z0 = Math.min(c.z0, z);
      c.x1 = Math.max(c.x1, x);
      c.z1 = Math.max(c.z1, z);
    }
    for (let i = 0; i < n; i++) {
      const a = side(around[i]);
      const b = side(around[(i + 1) % n]);
      c.nbr.push(a.find((w) => b.includes(w)) ?? -1);
      const j = (i + 1) % n;
      const dx = c.cx[j] - c.cx[i];
      const dz = c.cz[j] - c.cz[i];
      const l = Math.hypot(dx, dz) || 1;
      c.nx.push(dz / l);
      c.nz.push(-dx / l);
    }
    this.cells.set(v, c);
    return c;
  }

  /** 保证一块区域里的区块都生成了 */
  private ensure(x0: number, z0: number, x1: number, z1: number): void {
    const [i0, j0] = [Math.floor((x0 - WARP) / CS), Math.floor((z0 - WARP) / CS)];
    const [i1, j1] = [Math.floor((x1 + WARP) / CS), Math.floor((z1 + WARP) / CS)];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.chunk(i, j);
  }

  /** 半径 r 以内的格子（按格心距离排序） */
  near(x: number, z: number, r: number): number[] {
    this.ensure(x - r, z - r, x + r, z + r);
    const out: [number, number][] = [];
    const i0 = Math.floor((x - r) / BUCKET);
    const i1 = Math.floor((x + r) / BUCKET);
    const j0 = Math.floor((z - r) / BUCKET);
    const j1 = Math.floor((z + r) / BUCKET);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const l = this.buckets.get(bucketKey(i, j));
        if (!l) continue;
        for (const v of l) {
          const p = this.pos(v);
          const d = Math.hypot(p[0] - x, p[1] - z);
          if (d <= r) out.push([d, v]);
        }
      }
    }
    out.sort((a, b) => a[0] - b[0]);
    return out.map((p) => p[1]);
  }

  /** 矩形范围里的格子（格心在范围内） */
  inRect(x0: number, z0: number, x1: number, z1: number): number[] {
    this.ensure(x0, z0, x1, z1);
    const out: number[] = [];
    for (let j = Math.floor(z0 / BUCKET); j <= Math.floor(z1 / BUCKET); j++) {
      for (let i = Math.floor(x0 / BUCKET); i <= Math.floor(x1 / BUCKET); i++) {
        for (const v of this.buckets.get(bucketKey(i, j)) ?? []) {
          const [x, z] = this.pos(v);
          if (x >= x0 && x <= x1 && z >= z0 && z <= z1) out.push(v);
        }
      }
    }
    return out;
  }

  /** 包含这一点的格子 */
  at(x: number, z: number): number {
    for (const v of this.near(x, z, 6)) if (inCell(this.cell(v), x, z)) return v;
    return -1;
  }
}

// ---------------------------------------------------------------------------
// 几何工具
// ---------------------------------------------------------------------------

/** 点是否在对偶格里 */
export function inCell(c: Cell, x: number, z: number): boolean {
  if (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) return false;
  let inside = false;
  const n = c.cx.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = c.cx[i];
    const zi = c.cz[i];
    const xj = c.cx[j];
    const zj = c.cz[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** 到对偶格边界的有符号距离（里面为负） */
export function cellDistance(c: Cell, x: number, z: number): number {
  let best = Infinity;
  const n = c.cx.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = c.cx[i];
    const az = c.cz[i];
    const vx = c.cx[j] - ax;
    const vz = c.cz[j] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
    best = Math.min(best, Math.hypot(x - ax - vx * t, z - az - vz * t));
  }
  return inCell(c, x, z) ? -best : best;
}
