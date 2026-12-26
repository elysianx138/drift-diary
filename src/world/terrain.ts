import * as THREE from 'three';
import { noise, smoothstep, lerp } from '../core/noise';
import { P } from '../core/palette';
import { ellipseDistance, pathDistance, pathKindAt, setHeightProbe, type PondShape } from './layout';
import { makeMaterial } from '../render/materials';
import { land, TILE, tileKey, WATER_TIER_BASE, WATER_TIER_STEP, type Rect } from './land';

// ---------------------------------------------------------------------------
// 地形：高度只取决于「离海岸多远」（见 land.ts）——海里是缓缓下去的浅滩和海床，
// 岸上是湿沙、沙滩、草地，内陆有噪声做的缓丘，一部分海岸是带岩层的峭壁。
// 网格按 25 米一块，只在陆地附近生成；顶点间距 0.25 米，块与块之间严丝合缝。
// ---------------------------------------------------------------------------

export const STEP = 0.25;
const SEG = Math.round(TILE / STEP);
const NV = SEG + 1;
/** 远海海床 */
export const DEEP = -5.0;

export interface PondDef extends PondShape {
  id: number;
  level: number;
}

/** 玩家挖的池塘 */
export const PONDS: PondDef[] = [];

/** 房块四周踩出来的泥土：到最近房块的距离（没有房块时为 Infinity，由玩法层注册） */
export const townGround = { distance: (_x: number, _z: number): number => Infinity };

// ---------------------------------------------------------------------------
// 高度函数
// ---------------------------------------------------------------------------

/** 0 = 沙滩缓坡，1 = 岩石峭壁（大片大片地分布） */
export function cliffiness(x: number, z: number): number {
  return smoothstep(0.22, 0.62, noise.noise2(x * 0.021 + 33.1, z * 0.021 - 7.4) + noise.noise2(x * 0.06 - 4, z * 0.06 + 9) * 0.15);
}

/** 内陆的地面：平坦舒缓的治愈草坪台地（仅保留极微小的自然起伏，方便自由盖房与摆店） */
function plateauHeight(x: number, z: number, c: number): number {
  let h = 1.18 + noise.fbm2(x * 0.035 + 10.0, z * 0.035 - 4.0, 2) * 0.14;
  h += 0.16 * smoothstep(0.05, 0.75, noise.noise2(x * 0.022 - 7.3, z * 0.022 + 3.1));
  h += 0.32 * c;
  return h;
}

/** 由离海岸的距离 s 得到地面高度（未计池塘，叠加玩家堆山层高与沙滩/礁石微调） */
export function naturalHeight(x: number, z: number, s = land.coast(x, z)): number {
  const c = cliffiness(x, z);
  const deep = lerp(-4.8, -5.5, c);
  const seaW = lerp(7.5, 3.0, c);
  if (s <= -seaW) return deep;
  const plateau = plateauHeight(x, z, c);
  const shelf = lerp(0.0, -0.6, c);
  const beachW = lerp(1.9, 0.25, c) + noise.noise2(x * 0.15, z * 0.15) * 0.5 * (1 - c);
  const beachTop = lerp(0.42, 0.2, c);
  const rise = lerp(1.8, 1.35, c);
  const t1 = smoothstep(-seaW, 0, s);
  const t2 = smoothstep(0, Math.max(0.2, beachW), s);
  const t3 = smoothstep(beachW, beachW + rise, s);
  let h = deep + (shelf - deep) * t1 + (beachTop - shelf) * t2 + (plateau - beachTop) * t3;
  // 海底的沙波纹
  if (s < 0) h += noise.noise2(x * 0.3, z * 0.3) * 0.15 * t1;
  if (s > -0.8) {
    const coastMask = smoothstep(-0.6, 1.2, s);
    // 玩家堆山高度：每层约 2.25 米，带轻微台地塑形，让山顶宽平可盖灯塔/钟楼/小屋，山腰柔和隆起
    const elev = land.elevation(x, z);
    let shaped = 0;
    if (elev > 0.001) {
      const tier = Math.floor(elev);
      const frac = elev - tier;
      shaped = tier + smoothstep(0.1, 0.9, frac);
      h += shaped * WATER_TIER_STEP * coastMask;
    }
    // 玩家刷出的金色沙滩：在平地上柔和压低贴海；海角礁石：微抬岩石台感
    const sandW = land.sandWeight(x, z);
    if (sandW > 0.005) {
      const flatMask = 1 - smoothstep(0.05, 0.45, elev);
      h -= 0.44 * sandW * coastMask * flatMask;
    }
    const rockW = land.rockWeight(x, z);
    if (rockW > 0.005) {
      h += (0.16 + noise.noise2(x * 0.28 + 3, z * 0.28 - 5) * 0.08) * rockW * coastMask;
    }
    // 玩家自由引水（人工湖 / 石砌运河 / 秘境温泉）：平滑雕刻有机河床与湖盆，支持山顶天池
    const ww = land.waterWeight(x, z);
    if (ww > 0.005) {
      const canalW = land.canalWeight(x, z);
      const tierY = WATER_TIER_BASE + shaped * WATER_TIER_STEP * coastMask;
      const bankY = tierY + 0.24;
      const bedY = tierY - 0.88;
      const basinT = canalW > 0.35 ? smoothstep(0.32, 0.56, ww) : smoothstep(0.24, 0.66, ww);
      const rimT = smoothstep(0.08, 0.32, ww);
      const inlandMask = smoothstep(0.4, 1.8, s);
      const target = lerp(lerp(h, bankY, inlandMask), bedY, basinT);
      h = lerp(h, target, Math.max(basinT, rimT * 0.68 * inlandMask));
    }
  }
  return h;
}

export function pondReach(p: PondShape): number {
  return Math.max(p.rx, p.rz) * (1.14 + 1.8 / Math.min(p.rx, p.rz)) + 0.3;
}

function carvePond(q: PondDef, x: number, z: number, h: number): number {
  const pd = ellipseDistance(q, x, z);
  if (pd >= 1.8) return h;
  const bank = q.level + 0.16;
  const target = pd < 0 ? bank - 0.95 * smoothstep(0, -1.5, pd) : bank;
  const w = 1 - smoothstep(0.0, 1.8, pd);
  return lerp(h, target, w);
}

/** 假如在高度 h 的地面上再挖一个池塘，地面会变成多高（判断能否放置用） */
export function withPond(q: PondDef, x: number, z: number, h: number): number {
  return carvePond(q, x, z, h);
}

/** 精确高度（不经过网格插值） */
export function heightExact(x: number, z: number): number {
  let h = naturalHeight(x, z);
  for (const q of PONDS) h = carvePond(q, x, z, h);
  return h;
}

/**
 * 沙滩上的小景物（礁石、海滨草）被新土埋住了吗：
 * 放下时地面还在沙滩高度，之后地面又被涂地抬高了一截。
 */
export function buried(h0: number, x: number, z: number): boolean {
  return h0 < 0.65 && heightAt(x, z) - h0 > 0.35;
}

// ---------------------------------------------------------------------------
// 地形配色
// ---------------------------------------------------------------------------
const C = {
  grassDeep: new THREE.Color(P.grassDeep),
  grass: new THREE.Color(P.grass),
  grassLight: new THREE.Color(P.grassLight),
  grassWarm: new THREE.Color(P.grassWarm),
  grassCool: new THREE.Color(P.grassCool),
  sand: new THREE.Color(P.sand),
  sandLight: new THREE.Color(P.sandLight),
  sandWet: new THREE.Color(P.sandWet),
  dirt: new THREE.Color(P.dirt),
  dirtDark: new THREE.Color(P.dirtDark),
  cliff1: new THREE.Color(P.cliff1),
  cliff2: new THREE.Color(P.cliff2),
  cliff3: new THREE.Color(P.cliff3),
  rockDark: new THREE.Color(P.rockDark),
  moss: new THREE.Color(P.moss),
  seabed: new THREE.Color('#e3cf9f'),
  seabedDark: new THREE.Color('#b9b083'),
  mud: new THREE.Color('#8a7a55'),
};

const tmp = new THREE.Color();
const tmp2 = new THREE.Color();

export function groundColor(x: number, z: number, h: number, ny: number, out: THREE.Color): THREE.Color {
  const slope = 1 - ny;
  const nA = noise.fbm2(x * 0.07 + 31, z * 0.07 - 12, 3);
  const nB = noise.noise2(x * 0.42 + 7, z * 0.42 - 3);
  const nC = noise.noise2(x * 0.05 - 50, z * 0.05 + 20);

  // 草地：几块明暗、冷暖不同的色斑
  const g = tmp.copy(C.grass);
  g.lerp(C.grassLight, smoothstep(-0.25, 0.55, nA) * 0.85);
  g.lerp(C.grassWarm, smoothstep(0.2, 0.75, nC) * 0.55);
  g.lerp(C.grassCool, smoothstep(0.1, 0.7, -nC) * 0.4);
  g.lerp(C.grassDeep, smoothstep(0.25, 0.8, -nA) * 0.45);
  g.multiplyScalar(1 + nB * 0.05);

  // 沙滩
  const sand = tmp2.copy(C.sand).lerp(C.sandLight, smoothstep(0.3, 1.2, h) * 0.6);
  sand.lerp(C.sandWet, 1 - smoothstep(-0.05, 0.22, h));
  if (h < -0.05) {
    sand.copy(C.seabed).lerp(C.seabedDark, smoothstep(0.1, 0.6, nA) * 0.6 + smoothstep(-1.0, -3.5, h) * 0.3);
  }
  sand.multiplyScalar(1 + nB * 0.035);

  const beachTop = 0.5 + nB * 0.12 + nA * 0.08;
  const sandBio = smoothstep(0.18, 0.68, land.sandWeight(x, z));
  const rockBio = smoothstep(0.18, 0.68, land.rockWeight(x, z));
  const grassW = smoothstep(beachTop - 0.08, beachTop + 0.28, h) * (1 - sandBio);
  out.copy(sand).lerp(g, grassW);

  // 玩家刷出的金色细沙地（含轻微阳光暖沙纹理）
  if (sandBio > 0.01 && h >= 0.05) {
    const warmSand = tmp.copy(C.sandLight).lerp(C.sand, smoothstep(-0.2, 0.6, nA) * 0.45);
    warmSand.multiplyScalar(1 + nB * 0.04);
    out.lerp(warmSand, sandBio * 0.92);
  }

  // 峭壁与玩家刷出的海角礁石：分层的暖色岩层
  const elevHere = land.elevation(x, z);
  const slopeRock = smoothstep(0.24, 0.52, slope + nB * 0.08 + (elevHere > 0.15 ? 0.06 : 0));
  const rockW = Math.max(slopeRock, rockBio * smoothstep(0.05, 0.35, h));
  if (rockW > 0) {
    const band = Math.floor((h + noise.noise2(x * 0.2, z * 0.2) * 0.35) * 2.6);
    const bands = [C.cliff1, C.cliff2, C.cliff3, C.cliff2];
    const rc = tmp.copy(bands[((band % 4) + 4) % 4]);
    rc.lerp(C.rockDark, smoothstep(0.75, 1.0, slope) * 0.35 + (h < 0.3 ? 0.25 : 0));
    // 崖顶的苔藓过渡（纯礁石台地保持干净石面）
    rc.lerp(C.moss, smoothstep(0.42, 0.3, slope) * 0.45 * grassW * (1 - rockBio));
    out.lerp(rc, rockW);
  }

  // 自由水系（清澈溪湖 / 石砌运河 / 秘境温泉）：不同风格的岸壁与河床着色
  const ww = land.waterWeight(x, z);
  if (ww > 0.12) {
    const canalW = land.canalWeight(x, z);
    const onsenW = land.onsenWeight(x, z);
    const bankBand = smoothstep(0.12, 0.4, ww) * (1 - smoothstep(0.55, 0.78, ww));
    const bedBand = smoothstep(0.42, 0.72, ww);
    if (canalW > 0.42) {
      // 石砌运河：温润奶油石护岸 + 青石河底
      const wallCol = tmp.set('#dfd6c5').multiplyScalar(1 + nB * 0.04);
      out.lerp(wallCol, bankBand * 0.85);
      const bedCol = tmp.set('#6d8386').lerp(C.seabedDark, 0.25);
      out.lerp(bedCol, bedBand * 0.92);
    } else if (onsenW > 0.42) {
      // 秘境温泉：暖灰温泉汤石岸 + 乳白矿石汤底
      const rockCol = tmp.set('#7a7772').lerp(C.moss, 0.2);
      out.lerp(rockCol, bankBand * 0.78);
      const bedCol = tmp.set('#c4e0db').lerp(C.sandLight, 0.18);
      out.lerp(bedCol, bedBand * 0.92);
    } else {
      // 清澈溪湖：深绿湿润草岸 + 阳光沙砾浅河床
      out.lerp(C.grassDeep, bankBand * 0.5);
      const bedCol = tmp.set('#c9b88e').lerp(C.seabedDark, 0.35 + nA * 0.15);
      out.lerp(bedCol, bedBand * 0.9);
    }
  }

  // 池塘：岸边的湿润深绿和水底泥
  for (const q of PONDS) {
    const qd = ellipseDistance(q, x, z);
    if (qd < 1.2) {
      out.lerp(C.grassDeep, (1 - smoothstep(0, 1.2, qd)) * 0.45);
      if (h < q.level + 0.05) out.copy(C.mud).lerp(C.seabedDark, 0.3);
    }
  }

  // 小路：乡村与石板路刷成柔边暖土路，红砖刷暖陶土，铁轨刷碎石道砟，现代道路刷浅灰路肩，木栈道与汀步花径保留原草地
  const pathD = pathDistance(x, z);
  if (pathD < 0.6) {
    const rk = pathKindAt(x, z);
    if (rk !== 'wood' && rk !== 'garden') {
      const w = 1 - smoothstep(-0.25, 0.55 + nB * 0.15, pathD);
      if (rk === 'modern' || rk === 'rail') {
        const gravel = tmp.set('#a49f96').lerp(C.dirt, 0.16);
        out.lerp(gravel, w * (rk === 'rail' ? 0.72 : 0.85));
      } else if (rk === 'brick') {
        const plaza = tmp.set('#e5dbc8').lerp(C.sandLight, 0.25);
        out.lerp(plaza, w * 0.86);
      } else {
        const dirt = tmp.copy(C.dirt).lerp(C.dirtDark, smoothstep(-0.2, 0.6, nA) * 0.4);
        out.lerp(dirt, w * 0.92);
      }
    }
  }

  // 房块底座与庭院四周的双层自然过渡：外圈柔和衔接温暖庭院草坪，紧贴石基处微沉青苔暖石阴翳
  const td = townGround.distance(x, z);
  if (td < 1.4) {
    const outer = 1 - smoothstep(0.08, 1.15, td + nB * 0.24);
    if (outer > 0) {
      const verge = tmp.copy(C.dirt).lerp(C.moss, 0.22);
      out.lerp(verge, outer * 0.19);
      const inner = 1 - smoothstep(-0.15, 0.42, td + nB * 0.14);
      if (inner > 0) {
        const contact = tmp.copy(C.moss).lerp(C.dirtDark, 0.38);
        out.lerp(contact, inner * 0.2);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 地形块
// ---------------------------------------------------------------------------
interface TTile {
  i: number;
  j: number;
  /** 目标高度（玩法查询用） */
  h: Float32Array;
  /** 显示中的高度（升起 / 沉下的动画） */
  d: Float32Array;
  /** 目标颜色 / 显示中的颜色 */
  c: Float32Array;
  dc: Float32Array;
  geo: THREE.BufferGeometry;
  mesh: THREE.Mesh;
  anim: boolean;
  /** 本次 rebake 实际发生高度变化的顶点范围 [ia, ib, ja, jb]（null 表示无任何顶点变化） */
  changedSpan: [number, number, number, number] | null;
  /** 正在动画中的世界坐标脏区（落定时只刷新此范围的草和景物，而非整块 25x25 米） */
  dirtyRect: Rect | null;
}

const tiles = new Map<number, TTile>();
let sharedIndex: THREE.BufferAttribute | null = null;

function tileAt(x: number, z: number): TTile | undefined {
  return tiles.get(tileKey(Math.floor(x / TILE), Math.floor(z / TILE)));
}

function sampleTile(t: TTile, arr: Float32Array, x: number, z: number): number {
  const fx = Math.min(SEG - 1e-4, Math.max(0, (x - t.i * TILE) / STEP));
  const fz = Math.min(SEG - 1e-4, Math.max(0, (z - t.j * TILE) / STEP));
  const ii = Math.floor(fx);
  const jj = Math.floor(fz);
  const tx = fx - ii;
  const tz = fz - jj;
  const k = jj * NV + ii;
  return (arr[k] * (1 - tx) + arr[k + 1] * tx) * (1 - tz) + (arr[k + NV] * (1 - tx) + arr[k + NV + 1] * tx) * tz;
}

/** 地面高度（目标值：建筑、植物、规则都按它） */
export function heightAt(x: number, z: number): number {
  const t = tileAt(x, z);
  return t ? sampleTile(t, t.h, x, z) : DEEP;
}

/** 正在显示的地面高度（升降动画中途，海水的深浅贴图用） */
export function displayHeightAt(x: number, z: number): number {
  const t = tileAt(x, z);
  return t ? sampleTile(t, t.d, x, z) : DEEP;
}

export function normalAt(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 0.15;
  const hx = heightAt(x + e, z) - heightAt(x - e, z);
  const hz = heightAt(x, z + e) - heightAt(x, z - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}

export function slopeAt(x: number, z: number): number {
  return 1 - normalAt(x, z).y;
}

/** 到海岸的有符号距离（陆地为正） */
export function coastDistance(x: number, z: number): number {
  return land.coast(x, z);
}

/** 地表颜色（取网格顶点色） */
export function groundColorAt(x: number, z: number, out: THREE.Color): THREE.Color {
  const t = tileAt(x, z);
  if (!t) return groundColor(x, z, DEEP, 1, out);
  return out.setRGB(sampleRGB(t, x, z, 0), sampleRGB(t, x, z, 1), sampleRGB(t, x, z, 2));
}

function sampleRGB(t: TTile, x: number, z: number, comp: number): number {
  const fx = Math.min(SEG - 1e-4, Math.max(0, (x - t.i * TILE) / STEP));
  const fz = Math.min(SEG - 1e-4, Math.max(0, (z - t.j * TILE) / STEP));
  const ii = Math.floor(fx);
  const jj = Math.floor(fz);
  const tx = fx - ii;
  const tz = fz - jj;
  const k = jj * NV + ii;
  const a = t.c[k * 3 + comp];
  const b = t.c[(k + 1) * 3 + comp];
  const c = t.c[(k + NV) * 3 + comp];
  const d = t.c[(k + NV + 1) * 3 + comp];
  return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
}

/** 全局顶点格（gi, gj）的高度：目标值或显示值；没有地形块的地方是远海海床 */
function latticeH(gi: number, gj: number, display: boolean): number {
  const ti = Math.floor(gi / SEG);
  const tj = Math.floor(gj / SEG);
  const t = tiles.get(tileKey(ti, tj));
  if (!t) return DEEP;
  const k = (gj - tj * SEG) * NV + (gi - ti * SEG);
  return display ? t.d[k] : t.h[k];
}

export interface TerrainResult {
  group: THREE.Group;
  material: THREE.Material;
}

const _n = new THREE.Vector3();
const _col = new THREE.Color();

export class Terrain {
  readonly group = new THREE.Group();
  readonly material = makeMaterial({ underwater: true, painterly: 0.13, painterlyScale: 1.05, roughness: 0.93, envMapIntensity: 0.72, wrap: 0.10 });
  /** 升降动画落定的一块地（草、花、景物这时才重新贴地） */
  onSettled: (r: Rect) => void = () => {};
  /** 每帧显示高度变化的范围（海水深浅贴图跟着更新） */
  onDisplay: (r: Rect) => void = () => {};

  constructor() {
    this.group.name = 'terrain';
    setHeightProbe(heightAt);
  }

  get tileCount(): number {
    return tiles.size;
  }

  private makeTile(i: number, j: number): TTile {
    const n = NV * NV;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    for (let jj = 0; jj < NV; jj++) {
      for (let ii = 0; ii < NV; ii++) {
        const k = jj * NV + ii;
        pos[k * 3] = i * TILE + ii * STEP;
        pos[k * 3 + 1] = DEEP;
        pos[k * 3 + 2] = j * TILE + jj * STEP;
      }
    }
    if (!sharedIndex) {
      const idx = new Uint16Array(SEG * SEG * 6);
      let p = 0;
      for (let jj = 0; jj < SEG; jj++) {
        for (let ii = 0; ii < SEG; ii++) {
          const a = jj * NV + ii;
          const b = a + NV;
          idx.set([a, b, a + 1, b, b + 1, a + 1], p);
          p += 6;
        }
      }
      sharedIndex = new THREE.BufferAttribute(idx, 1);
    }
    geo.setIndex(sharedIndex);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.name = 'terrain-tile';
    const h = new Float32Array(n).fill(DEEP);
    const c = new Float32Array(n * 3);
    groundColor(i * TILE, j * TILE, DEEP, 1, _col);
    for (let k = 0; k < n; k++) _col.toArray(c, k * 3);
    const t: TTile = { i, j, h, d: h.slice(), c, dc: c.slice(), geo, mesh, anim: false, changedSpan: null, dirtyRect: null };
    tiles.set(tileKey(i, j), t);
    this.group.add(mesh);
    return t;
  }

  /** 陆地变了：重算范围 r 内的地形（animate：从当前样子缓缓升起 / 沉下） */
  rebake(r: Rect, animate = false): void {
    // 新的陆地附近要有地形块（新建的块整块算完，不留未初始化的边缘）
    const fresh = new Set<TTile>();
    for (const [i, j] of land.tilesIn(r)) if (land.hasTile(i, j) && !tiles.has(tileKey(i, j))) fresh.add(this.makeTile(i, j));
    const full = (t: TTile): Rect => ({ x0: t.i * TILE, z0: t.j * TILE, x1: (t.i + 1) * TILE, z1: (t.j + 1) * TILE });
    const touched: TTile[] = [];
    for (const [i, j] of land.tilesIn(r)) {
      const t = tiles.get(tileKey(i, j));
      if (!t) continue;
      const isFresh = fresh.has(t);
      this.computeHeights(t, isFresh ? full(t) : r, isFresh);
      if (t.changedSpan) touched.push(t);
    }
    // 颜色依赖法线：只对高度实际发生变化的顶点范围重算颜色
    for (const t of touched) {
      this.computeColorsSpan(t, t.changedSpan!);
      const [ia, ib, ja, jb] = t.changedSpan!;
      const sub: Rect = {
        x0: t.i * TILE + ia * STEP,
        z0: t.j * TILE + ja * STEP,
        x1: t.i * TILE + ib * STEP,
        z1: t.j * TILE + jb * STEP,
      };
      t.dirtyRect = t.dirtyRect
        ? {
            x0: Math.min(t.dirtyRect.x0, sub.x0),
            z0: Math.min(t.dirtyRect.z0, sub.z0),
            x1: Math.max(t.dirtyRect.x1, sub.x1),
            z1: Math.max(t.dirtyRect.z1, sub.z1),
          }
        : sub;
    }
    for (const t of touched) {
      if (animate) {
        t.anim = true;
      } else {
        t.d.set(t.h);
        t.dc.set(t.c);
        t.dirtyRect = null;
      }
    }
    if (!animate && touched.length) {
      // 等所有块的显示高度都就位后再写网格，这样块交界处的法线能看到邻居的新高度
      for (const t of touched) this.upload(t);
      this.refreshNeighbors(touched);
      this.onDisplay(r);
      for (const t of touched) this.prune(t);
    }
  }

  private prune(t: TTile): void {
    if (land.hasTile(t.i, t.j)) return;
    this.group.remove(t.mesh);
    t.geo.dispose();
    tiles.delete(tileKey(t.i, t.j));
  }

  /** 高度没变，只是房块、小路、池塘边的颜色要重算 */
  recolor(r: Rect): void {
    for (const [i, j] of land.tilesIn(r)) {
      const t = tiles.get(tileKey(i, j));
      if (!t) continue;
      this.computeColors(t, r);
      if (!t.anim) {
        t.dc.set(t.c);
        (t.geo.attributes.color as THREE.BufferAttribute).array.set(t.dc);
        t.geo.attributes.color.needsUpdate = true;
      }
    }
  }

  private span(t: TTile, r: Rect, pad = 0): [number, number, number, number] {
    const c = (v: number) => Math.max(0, Math.min(SEG, v));
    const x0 = t.i * TILE;
    const z0 = t.j * TILE;
    return [c(Math.floor((r.x0 - x0) / STEP) - pad), c(Math.ceil((r.x1 - x0) / STEP) + pad), c(Math.floor((r.z0 - z0) / STEP) - pad), c(Math.ceil((r.z1 - z0) / STEP) + pad)];
  }

  private computeHeights(t: TTile, r: Rect, isFresh = false): void {
    const [ia, ib, ja, jb] = this.span(t, r, 1);
    const x0 = t.i * TILE;
    const z0 = t.j * TILE;
    let ci0 = SEG + 1;
    let ci1 = -1;
    let cj0 = SEG + 1;
    let cj1 = -1;
    for (let jj = ja; jj <= jb; jj++) {
      for (let ii = ia; ii <= ib; ii++) {
        const x = x0 + ii * STEP;
        const z = z0 + jj * STEP;
        const k = jj * NV + ii;
        const nh = heightExact(x, z);
        if (isFresh || Math.abs(nh - t.h[k]) > 1e-6) {
          if (ii < ci0) ci0 = ii;
          if (ii > ci1) ci1 = ii;
          if (jj < cj0) cj0 = jj;
          if (jj > cj1) cj1 = jj;
        }
        t.h[k] = nh;
      }
    }
    if (isFresh) {
      t.changedSpan = [0, SEG, 0, SEG];
    } else if (ci0 <= ci1) {
      t.changedSpan = [Math.max(0, ci0 - 1), Math.min(SEG, ci1 + 1), Math.max(0, cj0 - 1), Math.min(SEG, cj1 + 1)];
    } else {
      t.changedSpan = null;
    }
  }

  private normalInto(gi: number, gj: number, display: boolean, out: THREE.Vector3): THREE.Vector3 {
    const hx = latticeH(gi + 1, gj, display) - latticeH(gi - 1, gj, display);
    const hz = latticeH(gi, gj + 1, display) - latticeH(gi, gj - 1, display);
    return out.set(-hx, 2 * STEP, -hz).normalize();
  }

  private computeColors(t: TTile, r: Rect): void {
    this.computeColorsSpan(t, this.span(t, r, 1));
  }

  private computeColorsSpan(t: TTile, [ia, ib, ja, jb]: [number, number, number, number]): void {
    const x0 = t.i * TILE;
    const z0 = t.j * TILE;
    for (let jj = ja; jj <= jb; jj++) {
      for (let ii = ia; ii <= ib; ii++) {
        const k = jj * NV + ii;
        this.normalInto(t.i * SEG + ii, t.j * SEG + jj, false, _n);
        groundColor(x0 + ii * STEP, z0 + jj * STEP, t.h[k], _n.y, _col);
        _col.toArray(t.c, k * 3);
      }
    }
  }

  /** 把显示中的高度、法线、颜色写进网格（fastAnim=true 时跳过每帧包围盒重算） */
  private upload(t: TTile, fastAnim = false): void {
    const pos = t.geo.attributes.position as THREE.BufferAttribute;
    const nor = t.geo.attributes.normal as THREE.BufferAttribute;
    const col = t.geo.attributes.color as THREE.BufferAttribute;
    const pa = pos.array as Float32Array;
    const na = nor.array as Float32Array;
    const [ia, ib, ja, jb] = fastAnim && t.dirtyRect ? this.span(t, t.dirtyRect, 2) : [0, SEG, 0, SEG];
    for (let jj = ja; jj <= jb; jj++) {
      for (let ii = ia; ii <= ib; ii++) {
        const k = jj * NV + ii;
        pa[k * 3 + 1] = t.d[k];
        this.normalInto(t.i * SEG + ii, t.j * SEG + jj, true, _n);
        na[k * 3] = _n.x;
        na[k * 3 + 1] = _n.y;
        na[k * 3 + 2] = _n.z;
      }
    }
    (col.array as Float32Array).set(t.dc);
    pos.needsUpdate = true;
    nor.needsUpdate = true;
    col.needsUpdate = true;
    if (!fastAnim) {
      t.geo.computeBoundingSphere();
      t.geo.computeBoundingBox();
    }
  }

  /** 相邻块边上的法线要看到这一块的新高度 */
  private refreshNeighbors(ts: TTile[]): void {
    const done = new Set(ts);
    for (const t of ts) {
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const o = tiles.get(tileKey(t.i + di, t.j + dj));
          if (!o || done.has(o) || o.anim) continue;
          done.add(o);
          this.upload(o);
        }
      }
    }
  }

  private animFrame = 0;
  private pendingSettledRect: Rect | null = null;

  /** 升起 / 沉下的动画 */
  update(dt: number): void {
    const k = 1 - Math.exp(-dt * 5.5);
    const updated: TTile[] = [];
    const settled: TTile[] = [];
    for (const t of tiles.values()) {
      if (!t.anim) continue;
      let maxd = 0;
      for (let q = 0; q < t.h.length; q++) {
        const diff = t.h[q] - t.d[q];
        if (Math.abs(diff) > maxd) maxd = Math.abs(diff);
        t.d[q] += diff * k;
      }
      for (let q = 0; q < t.c.length; q++) t.dc[q] += (t.c[q] - t.dc[q]) * k;
      if (maxd < 0.004) {
        t.d.set(t.h);
        t.dc.set(t.c);
        t.anim = false;
        settled.push(t);
      }
      updated.push(t);
    }
    if (updated.length) {
      this.animFrame++;
      let dispRect: Rect | null = null;
      for (const t of updated) {
        const isSettled = !t.anim;
        this.upload(t, !isSettled);
        const tr = t.dirtyRect ?? { x0: t.i * TILE, z0: t.j * TILE, x1: (t.i + 1) * TILE, z1: (t.j + 1) * TILE };
        dispRect = dispRect
          ? { x0: Math.min(dispRect.x0, tr.x0), z0: Math.min(dispRect.z0, tr.z0), x1: Math.max(dispRect.x1, tr.x1), z1: Math.max(dispRect.z1, tr.z1) }
          : { ...tr };
      }
      // 动画中途隔帧合并更新一次水深贴图，落定帧必更新
      if (dispRect && (settled.length > 0 || this.animFrame % 2 === 0)) {
        this.onDisplay(dispRect);
      }
    }
    if (settled.length) {
      this.refreshNeighbors(settled);
      for (const t of settled) {
        const r = t.dirtyRect ?? { x0: t.i * TILE, z0: t.j * TILE, x1: (t.i + 1) * TILE, z1: (t.j + 1) * TILE };
        t.dirtyRect = null;
        this.pendingSettledRect = this.pendingSettledRect
          ? {
              x0: Math.min(this.pendingSettledRect.x0, r.x0),
              z0: Math.min(this.pendingSettledRect.z0, r.z0),
              x1: Math.max(this.pendingSettledRect.x1, r.x1),
              z1: Math.max(this.pendingSettledRect.z1, r.z1),
            }
          : { ...r };
        this.prune(t);
      }
      // 等所有正在升降的分块全部落定后，只触发一次草地、景物与新海岸装饰刷新（彻底消除拖动中途反复卡顿）
      if (!this.animating && this.pendingSettledRect) {
        const sr = this.pendingSettledRect;
        this.pendingSettledRect = null;
        this.onSettled(sr);
      }
    }
  }

  /** 立刻结束所有动画 */
  finish(): void {
    for (const t of tiles.values()) {
      if (!t.anim) continue;
      t.d.set(t.h);
      t.dc.set(t.c);
    }
    this.update(1);
  }

  get animating(): boolean {
    for (const t of tiles.values()) if (t.anim) return true;
    return false;
  }

  animatingIn(r: Rect): boolean {
    for (const [i, j] of land.tilesIn(r)) if (tiles.get(tileKey(i, j))?.anim) return true;
    return false;
  }

  /** 所有地形块的数据指纹（测试用） */
  fingerprint(): string {
    let a = 2166136261 >>> 0;
    const keys = [...tiles.keys()].sort((x, y) => x - y);
    for (const key of keys) {
      const t = tiles.get(key)!;
      for (const arr of [t.h, t.c]) {
        const u = new Uint32Array(arr.buffer, arr.byteOffset, arr.length);
        for (let i = 0; i < u.length; i++) {
          a ^= u[i];
          a = Math.imul(a, 16777619) >>> 0;
        }
      }
    }
    return `${a.toString(16)}:${tiles.size}`;
  }
}
