import * as THREE from 'three';
import { GeoBuilder, blob, lathe, lite, sphere, stoneBox, taperTube, T, vary } from '../core/geo';
import { Rng } from '../core/rng';
import { tr } from '../core/i18n';
import { P } from '../core/palette';
import { Kit, type NightLight } from '../build/kit';
import { windowPart, doorPart, gableRoof, stoneChimney, wallLantern, pottedPlant } from '../build/parts';
import { slabGeometry, alignToGround, PATH_STONES } from '../build/stones';
import { M } from '../render/materials';
import { buildRoof, type CapSink, type RoofCell, type SideTag } from './roof';
import { Acc } from './acc';
import type { Cell, Grid } from './grid';
import { buildShopCanopy, buildShopWindow, buildShopExterior, shopKindForColor, type ShopKind } from './shops';
import {
  buildClockFace,
  buildCourtyardMagic,
  buildCrossStreetMagic,
  buildSunroomCell,
  buildSunroomWall,
  buildTowerCrown,
  buildWaterStilts,
  isLighthouseTower,
  isSunroomCell,
  isTowerCell,
} from './magic';
import {
  buildResidentialPorchLife,
  buildResidentialWallFeature,
  buildRoofDormers,
  type BalconySpot,
  type PorchSpot,
} from './residential';

// ---------------------------------------------------------------------------
// 房块：网格上一列一列的小屋。相邻的列连成一栋，整栋一起生成：
//   每层的墙（各层可以不同颜色）、腰线与转角柱、窗（一楼带百叶和花箱）、
//   石基（坡地上低的一侧自动垫高）、按高度分区的屋顶、朝向小路的门（雨棚、台阶、花盆、壁灯、踏脚石）、烟囱。
// 所有零件都来自原有住宅的同一套零件库，几何直接放在世界坐标里。
// ---------------------------------------------------------------------------

/** 层高 */
export const FH = 2.45;
/** 地面最高处到一楼地板的石基高度 */
export const PLINTH = 0.3;
export const MAX_FLOORS = 4;

export interface BlockColor {
  label: string;
  wall: string;
  roof: string;
  shutter: string;
  door: string;
  /** 腰线、转角柱、窗楣 */
  trim: string;
  /** 开成商铺时遮阳篷的条纹色（另一道是奶白） */
  awning: string;
  /** 纯民居 / 温室（永远不自动开店，保持温馨居家感） */
  residential?: boolean;
  /** 显式商铺（只要门墙宽度足够，首层即展示对应店铺门面与招牌） */
  alwaysShop?: boolean;
}

export const BLOCK_COLORS: BlockColor[] = [
  // 0~5：小镇商铺（保留旧存档 0~4 索引兼容，新增 5=月光邮局）
  { label: tr('烘焙坊', 'Bakery'), wall: P.plasterCream, roof: '#d27358', shutter: P.shutterSage, door: '#6f93b8', trim: '#b98b62', awning: '#d9826b', alwaysShop: true },
  { label: tr('咖啡馆', 'Cafe'), wall: P.plasterPink, roof: P.roofTeal, shutter: P.trimWhite, door: P.doorTeal, trim: P.trimWhite, awning: '#5f9ea3', alwaysShop: true },
  { label: tr('鲜花铺', 'Florist'), wall: P.plasterMint, roof: P.roofCoral, shutter: P.shutterBlue, door: '#c98a5e', trim: P.trimWhite, awning: '#e99a8a', alwaysShop: true },
  { label: tr('晴空冰屋', 'Gelato Shop'), wall: '#f4dcab', roof: P.roofSlate, shutter: P.shutterSage, door: P.doorBlue, trim: '#b98b62', awning: '#7a93a8' },
  { label: tr('海风书屋', 'Bookshop'), wall: '#d5e2ea', roof: '#d27358', shutter: P.trimWhite, door: '#d27358', trim: P.trimWhite, awning: '#d27358' },
  { label: tr('海风邮局', 'Post Office'), wall: '#f5efe0', roof: '#4b7f6e', shutter: '#d87664', door: '#d46252', trim: P.trimWhite, awning: '#4b7f6e', alwaysShop: true },
  // 6~8：三款纯温馨海岛民居（永远保持居家感，带烟囱/花箱/小阳台）
  { label: tr('奶油小木屋', 'Cottage'), wall: '#f8efe0', roof: '#d27358', shutter: P.shutterSage, door: '#b37b4c', trim: '#b98b62', awning: '#d9826b', residential: true },
  { label: tr('海风阳台居', 'Balcony Home'), wall: '#f7dcd6', roof: '#4f8d93', shutter: P.trimWhite, door: '#4f8d93', trim: P.trimWhite, awning: '#5f9ea3', residential: true },
  { label: tr('暖阳阁楼屋', 'Attic Cottage'), wall: '#f6e0b3', roof: '#647b94', shutter: P.shutterSage, door: '#6e8ead', trim: '#b98b62', awning: '#7a93a8', residential: true },
  // 9：专属透明玻璃阳光花房地标
  { label: tr('阳光花房', 'Sunroom'), wall: P.plasterMint, roof: P.roofCoral, shutter: P.trimWhite, door: '#c98a5e', trim: P.trimWhite, awning: '#8bc4a8', residential: true },
];

/** 门前 1.4 米处离小路这么近，算「临街」（门口的踏脚石能连上小路） */
export const SHOP_DIST = 4.0;
/** 开店至少要这么长的一面墙（门 + 遮阳篷） */
const SHOP_WALL = 2.3;

const STONES = [P.stone, P.stoneWarm, '#b9b2a5', '#cbc1b0', '#d6ccbb', '#aea596'];
const BOX_FLOWERS = [
  [P.flowerRose, '#ff8fa8', '#fff4f4', P.flowerCoral],
  [P.flowerYellow, '#fff4d6', P.flowerCoral],
  [P.flowerLavender, '#c9b3f0', '#fff4f4'],
  [P.flowerPink, '#ffd1e3', '#fff4f4'],
];

/** 稳定的整数散列：同一格、同一面墙、同一层永远得到同一扇窗 */
export function hash3(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35) ^ Math.imul(c + 0x27d4eb2f, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0 || 1;
}

export interface TownCtx {
  grid: Grid;
  /** 格子 v 每一层的颜色（下标 = 层）；空格子是空数组 */
  stack(v: number): readonly number[];
  ground(x: number, z: number): number;
  pathDistance(x: number, z: number): number;
  /** 门外这一点能不能落脚：不压栅栏、路灯、别的房子，不在海里 */
  free(x: number, z: number): boolean;
  /** 附近 r 米内有没有花丛（咖啡馆旁有花丛时自动撑起阳伞） */
  nearFlowers?(x: number, z: number, r: number): boolean;
  /** 记录生成此栋时探查过的周边格子：当该格盖了或拆了房子时自动触发本栋重算（跨街灯串、围合小院用） */
  probe?(v: number): void;
  /** 清除选门试探阶段误记的四周邻居格子，仅保留最终实际门前与空间魔法探查过的格子 */
  clearProbes?(): void;
}

/** 门口台阶的占地（局部 +z 朝外），草不长在上面 */
export interface Stoop {
  x: number;
  z: number;
  nx: number;
  nz: number;
  w: number;
  d: number;
}

export interface Built {
  group: THREE.Group;
  smoke: THREE.Vector3[];
  lights: NightLight[];
  /** 每格屋顶在格心处的高度（拾取用） */
  tops: Map<number, number>;
  stoop: Stoop | null;
  stones: [number, number][];
  /** 门口摆出来的东西（桌椅、花架、书摊、面包筐、黑板）：[x, z, 半径]，草和树给它们让位 */
  props: [number, number, number][];
  /** 一楼开成了店铺 */
  shop: boolean;
  /** 开的是哪家店（null = 住宅） */
  shopKind: ShopKind | null;
  /** 居民楼二楼/三楼的生活小阳台位置（供 TownLife 生成凭栏看海、喝茶、浇花的居家居民） */
  balconies: BalconySpot[];
  /** 居民楼一楼家门口的休闲门廊位置（供 TownLife 生成晒太阳、看报的居民） */
  porches: PorchSpot[];
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** 精雕叠瓦凸缘筒脊瓦：带首尾凸起止水箍环与微拱筒身，全局单网格实例化渲染 */
const CAP_GEO = new GeoBuilder()
  .add(
    lathe(
      [
        [0.0, -0.095],
        [0.098, -0.095],
        [0.104, -0.06],
        [0.102, 0.045],
        [0.118, 0.062],
        [0.118, 0.092],
        [0.096, 0.102],
        [0.0, 0.102],
      ],
      12,
    ),
    { color: '#ffffff' },
  )
  .build();

/**
 * 墙上的木条（腰线、转角柱）：单位圆角块按尺寸缩放。
 * 墙有长有短，若每种长度都新建一个圆角块，盖一栋要多花几百毫秒。
 */
function bar(kit: Kit, a: THREE.Vector3, b: THREE.Vector3, normal: THREE.Vector3, color: string, w: number, proud: number): void {
  const dir = b.clone().sub(a);
  const len = dir.length();
  dir.normalize();
  const z = normal.clone().normalize();
  const y = z.clone().cross(dir).normalize();
  const m = new THREE.Matrix4()
    .makeBasis(dir, y, z)
    .scale(V(len, w, proud + 0.02))
    .setPosition(a.clone().add(b).multiplyScalar(0.5).addScaledVector(z, proud / 2));
  kit.wood.add(stoneBox(1, 0.06), { m, color });
}

// ---------------------------------------------------------------------------
// 屋顶分区与每条边的意义
// ---------------------------------------------------------------------------

/** 同一栋里层数相同、彼此相连的格子共用一片屋顶 */
function splitRegions(grid: Grid, cells: number[], floors: (v: number) => number): number[][] {
  const set = new Set(cells);
  const seen = new Set<number>();
  const out: number[][] = [];
  for (const v of [...cells].sort((a, b) => a - b)) {
    if (seen.has(v)) continue;
    const f = floors(v);
    const reg: number[] = [];
    const q = [v];
    seen.add(v);
    while (q.length) {
      const u = q.pop()!;
      reg.push(u);
      for (const w of grid.cell(u).nbr) {
        if (w >= 0 && set.has(w) && !seen.has(w) && floors(w) === f) {
          seen.add(w);
          q.push(w);
        }
      }
    }
    out.push(reg.sort((a, b) => a - b));
  }
  return out;
}

/** 与第 i 条边最「对面」的边（法线几乎反向），没有则 -1 */
function opposite(cell: Cell, i: number): number {
  let best = -1;
  let bd = -0.5;
  for (let j = 0; j < cell.nx.length; j++) {
    if (j === i) continue;
    const d = cell.nx[i] * cell.nx[j] + cell.nz[i] * cell.nz[j];
    if (d < bd) {
      bd = d;
      best = j;
    }
  }
  return best;
}

/**
 * 屋顶在每条边上怎么收：
 *   一排房子的两端是山墙、两侧是屋檐；拐角、T 字、十字处全是屋檐（自然出现斜脊和天沟）；
 *   单独一格的四边形：短的一对边做山墙；三角形、五边形四面坡（像个小塔）；
 *   贴着更高的墙：屋脊顶到墙上。
 */
function roofTags(cell: Cell, base: ('in' | 'wall' | 'out')[], v: number): SideTag[] {
  const n = base.length;
  const tags: SideTag[] = base.map((t) => (t === 'out' ? 'eave' : t));
  const ins: number[] = [];
  const walls: number[] = [];
  base.forEach((t, i) => (t === 'in' ? ins.push(i) : t === 'wall' ? walls.push(i) : 0));
  const anchors = ins.length ? ins : walls;
  if (anchors.length === 0) {
    if (n === 4) {
      const len = (i: number) => Math.hypot(cell.cx[(i + 1) % 4] - cell.cx[i], cell.cz[(i + 1) % 4] - cell.cz[i]);
      const a = len(0) + len(2);
      const b = len(1) + len(3);
      const g = Math.abs(a - b) < 0.2 ? hash3(v, 1, 2) & 1 : a < b ? 0 : 1;
      tags[g] = tags[g + 2] = 'gable';
    }
  } else if (anchors.length === 1) {
    const o = opposite(cell, anchors[0]);
    if (o >= 0 && tags[o] === 'eave') tags[o] = 'gable';
  }
  return tags;
}

// ---------------------------------------------------------------------------
// 零件
// ---------------------------------------------------------------------------

/** 把一个局部坐标里搭好的小工具包（门、雨棚、台阶）并进大工具包 */
function mergeKit(dst: Kit, src: Kit, m: THREE.Matrix4): void {
  for (const key of ['plaster', 'wood', 'stone', 'roof', 'glass', 'metal', 'bulb', 'leaves', 'flowers', 'canvas'] as const) dst[key].merge(src[key], m);
  const tmp = new THREE.Matrix4();
  const c = new THREE.Color();
  for (const [kind, slot] of src.shingles) {
    for (let i = 0; i < slot.mats.length / 16; i++) {
      tmp.fromArray(slot.mats, i * 16).premultiply(m);
      dst.addShingle(kind, tmp, c.setRGB(slot.cols[i * 3], slot.cols[i * 3 + 1], slot.cols[i * 3 + 2]));
    }
  }
  for (const l of src.lights) dst.lights.push({ ...l, pos: l.pos.clone().applyMatrix4(m) });
  for (const p of src.smoke) dst.smoke.push(p.clone().applyMatrix4(m));
  for (const e of src.extras) {
    e.applyMatrix4(m);
    dst.extras.push(e);
  }
}

/** 沿一条墙脚砌两三排错缝的圆角石块；石块整块埋在土里的就不砌了 */
function plinthEdge(kit: Kit, core: Acc, rng: Rng, ctx: TownCtx, ax: number, az: number, bx: number, bz: number, nrm: THREE.Vector3, y0: number): void {
  const L = Math.hypot(bx - ax, bz - az);
  const tx = (bx - ax) / L;
  const tz = (bz - az) / L;
  const o = 0.05;
  let gmin = Infinity;
  for (let s = 0; s <= 6; s++) {
    const t = s / 6;
    gmin = Math.min(gmin, ctx.ground(ax + (bx - ax) * t + nrm.x * 0.2, az + (bz - az) * t + nrm.z * 0.2));
  }
  const yb = Math.min(gmin, y0 - PLINTH) - 0.3;
  const px0 = ax + nrm.x * o * 0.6;
  const pz0 = az + nrm.z * o * 0.6;
  const px1 = bx + nrm.x * o * 0.6;
  const pz1 = bz + nrm.z * o * 0.6;
  core.quad(V(px0, yb, pz0), V(px1, yb, pz1), V(px1, y0, pz1), V(px0, y0, pz0), nrm);
  const rowH = 0.26;
  const rows = Math.max(1, Math.ceil((y0 - gmin) / rowH));
  const rotY = Math.atan2(-tz, tx);
  for (let r = 0; r < rows; r++) {
    const top = y0 - r * rowH;
    let t = -0.08 - (r % 2) * 0.2;
    while (t < L + 0.08) {
      const sl = rng.range(0.3, 0.55);
      const s0 = Math.max(t, -0.08);
      const s1 = Math.min(t + sl, L + 0.08);
      t += sl;
      if (s1 - s0 <= 0.1) continue;
      const mid = (s0 + s1) / 2;
      const out = o + rng.range(0.03, 0.07);
      const x = ax + tx * mid + nrm.x * out;
      const z = az + tz * mid + nrm.z * out;
      const col = vary(rng.pick(STONES), rng, 0.05, 0.04, 0.012);
      if (top < ctx.ground(x, z) - 0.02) continue;
      kit.stone.add(stoneBox(1, 0.2), {
        m: T(x, top - rowH / 2 + rng.jitter(0.01), z, rng.jitter(0.03), rotY + rng.jitter(0.035), rng.jitter(0.035), s1 - s0 - 0.04, rowH - 0.04, 0.22),
        color: col,
      });
    }
  }
  // 石基顶部一整道连续倒角压顶台口石（Water-Table Drip Ledge），消除灰泥墙直插乱石的生硬接缝
  const capMidX = (ax + bx) * 0.5 + nrm.x * 0.052;
  const capMidZ = (az + bz) * 0.5 + nrm.z * 0.052;
  kit.stone.add(stoneBox(1, 0.22), {
    m: T(capMidX, y0 - 0.015, capMidZ, 0, rotY, 0, L + 0.08, 0.085, 0.22),
    color: '#c9c0b1',
  });
  buildWaterStilts(kit, ax, az, bx, bz, nrm, y0, gmin);
}

/**
 * 贴地柔和过渡（Smooth Plinth Grounding）：在 clearProbes 之后为非门面草坡墙根缝隙点缀微缩苔石、三叶草垫与碎花，
 * 使 ctx.free 对斜角邻格的探测完整保留在 TownHouse.env 中，保证盖房先后顺序完全一致。
 */
function buildPlinthGrounding(kit: Kit, ctx: TownCtx, cells: number[], y0: number, door: DoorPick | null): void {
  const { grid } = ctx;
  for (const v of cells) {
    const cell = grid.cell(v);
    const n = cell.cx.length;
    for (let i = 0; i < n; i++) {
      const w = cell.nbr[i];
      if (w >= 0 && ctx.stack(w).length > 0) continue;
      if (door !== null && door.v === v && door.edge === i) continue;
      const j = (i + 1) % n;
      const ax = cell.cx[i];
      const az = cell.cz[i];
      const bx = cell.cx[j];
      const bz = cell.cz[j];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 1.4) continue;
      const tx = (bx - ax) / L;
      const tz = (bz - az) / L;
      const nx = cell.nx[i];
      const nz = cell.nz[i];
      let gmin = Infinity;
      for (let s = 0; s <= 6; s++) {
        const t = s / 6;
        gmin = Math.min(gmin, ctx.ground(ax + (bx - ax) * t + nx * 0.2, az + (bz - az) * t + nz * 0.2));
      }
      if (gmin < 0.62) continue;
      const rotY = Math.atan2(-tz, tx);
      const rng = new Rng(hash3(v, i, 293));
      const tufts = rng.chance(0.75) ? 2 : 1;
      for (let k = 0; k < tufts; k++) {
        const tt = rng.range(0.22, 0.78);
        const outD = rng.range(0.19, 0.26);
        const gx = ax + tx * (L * tt) + nx * outD;
        const gz = az + tz * (L * tt) + nz * outD;
        const gy = ctx.ground(gx, gz);
        if (gy < 0.62 || gy > y0 - 0.04 || ctx.pathDistance(gx, gz) < 0.45 || !ctx.free(gx, gz)) continue;
        kit.stone.add(stoneBox(1, 0.25), {
          m: T(
            gx - nx * 0.03,
            gy + 0.025,
            gz - nz * 0.03,
            rng.jitter(0.08),
            rotY + rng.jitter(0.4),
            rng.jitter(0.08),
            rng.range(0.16, 0.24),
            0.11,
            rng.range(0.14, 0.2),
          ),
          color: vary('#a8a68e', rng, 0.04, 0.04, 0.01),
        });
        kit.leaves.add(blob(rng.range(0.105, 0.15), { detail: 1, amp: 0.28, freq: 3, seed: rng.range(0, 99), squashY: 0.62 }), {
          m: T(gx + nx * 0.03, gy + 0.048, gz + nz * 0.03),
          color: vary(rng.pick([P.leaf1, P.leaf2, P.moss]), rng, 0.04, 0.04, 0.01),
          attrs: { wind: 0.12 },
        });
        if (rng.chance(0.65)) {
          const fCols = rng.pick(BOX_FLOWERS);
          for (let f = 0; f < 2; f++) {
            kit.flowers.add(sphere(rng.range(0.032, 0.046), 6, 5), {
              m: T(gx + rng.jitter(0.09), gy + rng.range(0.09, 0.13), gz + rng.jitter(0.09)),
              color: rng.pick(fCols),
            });
          }
        }
      }
    }
  }
}

function placeWindow(kit: Kit, rng: Rng, x: number, z: number, base: number, rotY: number, room: number, k: number, col: BlockColor): void {
  const glow = rng.chance(0.7) ? rng.range(0.55, 1) : 0;
  const r = rng.next();
  if ((k > 0 && r < 0.28 && room > 0.92) || (k === 0 && col.residential && r < 0.2 && room > 1.15)) {
    const box = k === 0 && rng.chance(0.55) ? rng.pick(BOX_FLOWERS) : null;
    windowPart(kit, rng, {
      x,
      y: base + (k === 0 ? 1.32 : 1.3),
      z,
      rotY,
      w: k === 0 ? 0.68 : 0.62,
      h: k === 0 ? 1.02 : 0.94,
      type: 'arch',
      glow,
      frame: P.trimWhite,
      keystone: col.trim,
      box,
    });
    return;
  }
  if (k > 0 && r < 0.36) {
    windowPart(kit, rng, { x, y: base + 1.4, z, rotY, w: 0.56, h: 0.56, type: 'round', glow, frame: P.trimWhite });
    return;
  }
  // 宽度按 5 厘米取整：窗框的圆角块能复用缓存
  const w = Math.round(Math.min(0.9, room * 0.42) / 0.05) * 0.05;
  const h = k === 0 ? 1.1 : 1.0;
  const shutters = room >= 2 * w + 0.35 && rng.chance(0.75) ? col.shutter : null;
  const box = rng.chance(k === 0 ? 0.62 : 0.32) ? rng.pick(BOX_FLOWERS) : null;
  windowPart(kit, rng, { x, y: base + (k === 0 ? 1.3 : 1.28), z, rotY, w, h, shutters, box, glow, lintel: col.trim });
}

interface DoorPick {
  v: number;
  edge: number;
  /** 门在这条边上的位置（0..1） */
  t: number;
  /** 这面墙的长度 */
  L: number;
  x: number;
  z: number;
  nx: number;
  nz: number;
  /** 临街或临海一楼开的小店类型（null = 住宅） */
  shop: ShopKind | null;
}

/** 店铺门面上，立体橱窗在墙上的位置（门在 0.3） */
const SHOP_WIN_T = 0.72;

/** 门开在一楼朝向最近小路的那面墙上；门外要能站人，台阶别太高 */
function pickDoor(ctx: TownCtx, cells: number[], y0: number): DoorPick | null {
  const { grid } = ctx;
  let best: DoorPick | null = null;
  let bestScore = Infinity;
  for (const v of cells) {
    const cell = grid.cell(v);
    const n = cell.cx.length;
    for (let i = 0; i < n; i++) {
      const w = cell.nbr[i];
      if (w >= 0 && ctx.stack(w).length > 0) continue;
      const j = (i + 1) % n;
      const L = Math.hypot(cell.cx[j] - cell.cx[i], cell.cz[j] - cell.cz[i]);
      if (L < 1.7) continue;
      const t = L >= 3.3 ? 0.32 : 0.5;
      const x = cell.cx[i] + (cell.cx[j] - cell.cx[i]) * t;
      const z = cell.cz[i] + (cell.cz[j] - cell.cz[i]) * t;
      const nx = cell.nx[i];
      const nz = cell.nz[i];
      let s = Math.min(ctx.pathDistance(x + nx * 1.4, z + nz * 1.4), 30) + 0.7 * Math.max(0, y0 - ctx.ground(x + nx, z + nz) - 0.35);
      for (const d of [0.45, 0.9, 1.35]) if (!ctx.free(x + nx * d, z + nz * d)) s += 100;
      s += (hash3(v, i, 5) % 997) * 1e-5;
      if (s < bestScore) {
        bestScore = s;
        best = { v, edge: i, t, L, x, z, nx, nz, shop: null };
      }
    }
  }
  if (!best) return null;
  const groundColorIdx = ctx.stack(best.v)[0] ?? 0;
  const groundCol = BLOCK_COLORS[groundColorIdx] ?? BLOCK_COLORS[0];
  // 纯民居与阳光花房永远保持温馨居家外观，不自动变商铺
  if (groundCol.residential) return best;

  // 显式商铺（烘焙坊/咖啡馆/鲜花铺/月光邮局）：只要门墙宽度够用，一层独立小屋也能直接开店展示门面；
  // 其余旧款色块维持原逻辑（临路大房/海边大房自动开店）。
  const wide = cells.length >= 2;
  const tall = cells.some((v) => ctx.stack(v).length >= 2);
  let b: DoorPick | null = null;
  if (groundCol.alwaysShop && best.L >= SHOP_WALL) b = best;
  else if ((wide || tall) && best.L >= SHOP_WALL && ctx.pathDistance(best.x + best.nx * 1.4, best.z + best.nz * 1.4) < SHOP_DIST) b = best;
  else if (wide) b = seaDoor(ctx, cells, y0);
  if (!b) return best;
  // 门挪到墙的三成处，空出来的地方开一扇立体大橱窗
  const cell = grid.cell(b.v);
  const j = (b.edge + 1) % cell.cx.length;
  b.shop = shopKindForColor(ctx.stack(b.v)[0] ?? 0);
  b.t = b.L >= 3.0 ? 0.3 : 0.5;
  b.x = cell.cx[b.edge] + (cell.cx[j] - cell.cx[b.edge]) * b.t;
  b.z = cell.cz[b.edge] + (cell.cz[j] - cell.cz[b.edge]) * b.t;
  return b;
}

/** 海边小店：一楼朝着海滩、门外能站人的那面墙（挑看海最开阔的一面） */
function seaDoor(ctx: TownCtx, cells: number[], y0: number): DoorPick | null {
  const { grid } = ctx;
  let best: DoorPick | null = null;
  let bestScore = Infinity;
  for (const v of cells) {
    const cell = grid.cell(v);
    const n = cell.cx.length;
    for (let i = 0; i < n; i++) {
      const w = cell.nbr[i];
      if (w >= 0 && ctx.stack(w).length > 0) continue;
      const j = (i + 1) % n;
      const L = Math.hypot(cell.cx[j] - cell.cx[i], cell.cz[j] - cell.cz[i]);
      if (L < SHOP_WALL) continue;
      const x = (cell.cx[i] + cell.cx[j]) / 2;
      const z = (cell.cz[i] + cell.cz[j]) / 2;
      const nx = cell.nx[i];
      const nz = cell.nz[i];
      // 门前三米处已经是沙滩，而且是缓缓下去的沙滩（不是悬崖）
      const far = ctx.ground(x + nx * 3, z + nz * 3);
      if (far > 0.62 || far < 0.15) continue;
      if (ctx.ground(x + nx, z + nz) - far > 0.75) continue;
      if (!ctx.free(x + nx * 0.45, z + nz * 0.45) || !ctx.free(x + nx * 0.9, z + nz * 0.9)) continue;
      if (y0 - ctx.ground(x + nx, z + nz) > 1.2) continue;
      const s = far + (hash3(v, i, 13) % 997) * 1e-5;
      if (s < bestScore) {
        bestScore = s;
        best = { v, edge: i, t: 0.5, L, x, z, nx, nz, shop: null };
      }
    }
  }
  return best;
}

/** 店铺橱窗的宽度（门和墙角之间放得下多宽） */
function shopWindowW(d: DoorPick): number {
  const L = d.L;
  const half = Math.min((SHOP_WIN_T - d.t) * L - 0.72, (1 - SHOP_WIN_T) * L - 0.22);
  return THREE.MathUtils.clamp(Math.round((2 * half - 0.1) / 0.05) * 0.05, 0, 1.45);
}

interface DoorResult {
  stoop: Stoop;
  stones: [number, number][];
  props: [number, number, number][];
  porches: PorchSpot[];
}

/**
 * 门、门廊、台阶、花盆（在门的局部坐标里搭好再放上墙：+z 朝外，+x 指向这面墙的起点），门外铺几块踏脚石。
 * 开成咖啡馆的：玻璃双开门、整面墙的条纹遮阳篷和灯串、黑板菜单，橱窗前的空地上摆一张小圆桌。
 */
function buildDoor(kit: Kit, ctx: TownCtx, d: DoorPick, y0: number, col: BlockColor, rng: Rng): DoorResult {
  const local = new Kit();
  const props: [number, number, number][] = [];
  // 门的局部坐标 → 世界坐标（水平）
  const wx = (lx: number, lz: number): [number, number] => [d.x + d.nz * lx + d.nx * lz, d.z - d.nx * lx + d.nz * lz];
  if (d.shop) {
    doorPart(local, rng, { x: 0, y: 0, z: 0, rotY: 0, w: 1.1, h: 2.2, color: col.door, frame: d.shop === 'bookshop' ? P.woodDark : P.trimWhite, glazed: true });
    // 差异化店面雨棚 + 巨型 3D 标志雕塑 + 正面横匾 + 侧挂招牌 + 灯串
    const x0 = -(1 - d.t) * d.L + 0.2;
    const x1 = d.t * d.L - 0.2;
    buildShopCanopy(local, rng, d.shop, x0, x1, 2.38, 0.95, 0.42, col, ctx.stack(d.v).length);
  } else {
    doorPart(local, rng, { x: 0, y: 0, z: 0, rotY: 0, w: 0.95, h: 1.98, color: col.door, frame: P.trimWhite, porthole: rng.chance(0.5) });
    const hoodY = 2.32;
    gableRoof(local, rng, {
      cx: 0,
      cz: 0.34,
      span: 1.3,
      len: 0.7,
      eave: hoodY,
      pitch: THREE.MathUtils.degToRad(38),
      axis: 'z',
      kind: 'tile',
      color: col.roof,
      overEave: 0.12,
      overGable: 0.02,
      ends: [true, false],
      lace: false,
    });
    for (const s of [-1, 1]) {
      const a = V(s * 0.7, hoodY - 0.55, 0.02);
      const b = V(s * 0.68, hoodY - 0.02, 0.62);
      local.wood.add(taperTube([a, a.clone().lerp(b, 0.5).add(V(0, -0.12, 0.02)), b], () => 0.035, 6, 8), { color: col.trim === P.trimWhite ? '#b98b62' : col.trim });
    }
  }
  // 台阶：一级级落到门外的地面上
  const drop = y0 - ctx.ground(d.x + d.nx * 0.45, d.z + d.nz * 0.45);
  const want = THREE.MathUtils.clamp(Math.ceil(drop / 0.24), 1, 6);
  const rise = Math.max(0.06, drop / want);
  let steps = 0;
  for (let k = 0; k < want; k++) {
    const top = -k * rise;
    const zc = 0.21 + k * 0.4;
    const g = ctx.ground(d.x + d.nx * zc, d.z + d.nz * zc) - y0;
    if (k > 0 && g > top - 0.05) break;
    const bottom = Math.min(g, top - 0.1) - 0.15;
    local.stone.add(stoneBox(1, 0.1), { m: T(0, (top + bottom) / 2, zc, 0, 0, 0, 1.36 + k * 0.12, top - bottom, 0.42), color: vary(k % 2 ? P.stone : P.stoneWarm, rng, 0.04, 0.03, 0) });
    steps++;
  }
  if (d.shop) {
    const potCols =
      d.shop === 'florist'
        ? [P.flowerYellow, P.flowerPink, P.flowerLavender, P.flowerCoral]
        : d.shop === 'bakery'
          ? [P.flowerYellow, '#fff4d6', P.flowerPeach]
          : [P.flowerPink, '#ffd6e2'];
    pottedPlant(local, rng, -0.72, 0, 0.24, d.shop === 'florist' ? 0.92 : 0.8, potCols);
    if (d.shop === 'florist') pottedPlant(local, rng, 0.72, 0, 0.24, 0.88, [P.hydrangeaBlue, P.flowerLavender, '#fffaf2']);
  } else {
    pottedPlant(local, rng, 0.64, 0, 0.24, 0.72, rng.pick(BOX_FLOWERS));
    wallLantern(local, -0.86, 1.72, 0, 0, 0.85);
  }
  const rotY = Math.atan2(d.nx, d.nz);
  mergeKit(kit, local, T(d.x, y0, d.z, 0, rotY, 0));

  // 踏脚石：朝最近的小路拐过去，碰到小路、别的房子或海边就停
  const stones: [number, number][] = [];
  let sx = d.x + d.nx * (steps * 0.4 + 0.45);
  let sz = d.z + d.nz * (steps * 0.4 + 0.45);
  let dx = d.nx;
  let dz = d.nz;
  for (let i = 0; i < 7; i++) {
    const pd = ctx.pathDistance(sx, sz);
    if (pd < 0.15 || (i >= 3 && pd > 9)) break;
    // 石板只铺在草地上：走到沙滩边就停
    if (!ctx.free(sx, sz) || ctx.ground(sx, sz) < 0.7) break;
    const side = (i % 2 ? 1 : -1) * rng.range(0.04, 0.14);
    const x = sx - dz * side;
    const z = sz + dx * side;
    kit.stone.add(slabGeometry(rng), {
      m: alignToGround(x, z, rng.range(0, Math.PI * 2), rng.range(0.26, 0.33), -0.035, 0.75),
      color: vary(rng.pick(PATH_STONES), rng, 0.04, 0.03, 0.01),
    });
    if (i % 2 === 1 && pd > 0.55) {
      const tuftSide = (i % 4 === 1 ? 1 : -1) * 0.24;
      const tx2 = x - dz * tuftSide;
      const tz2 = z + dx * tuftSide;
      const ty2 = ctx.ground(tx2, tz2);
      if (ty2 >= 0.68 && ctx.pathDistance(tx2, tz2) >= 0.25 && ctx.free(tx2, tz2)) {
        kit.leaves.add(blob(0.085, { detail: 1, amp: 0.26, freq: 3, seed: rng.range(0, 99), squashY: 0.55 }), {
          m: T(tx2, ty2 + 0.03, tz2),
          color: vary(P.leaf2, rng, 0.04, 0.04, 0),
          attrs: { wind: 0.1 },
        });
      }
    }
    stones.push([x, z]);
    if (pd < 9) {
      const e = 0.3;
      const gx = ctx.pathDistance(sx + e, sz) - ctx.pathDistance(sx - e, sz);
      const gz = ctx.pathDistance(sx, sz + e) - ctx.pathDistance(sx, sz - e);
      const gl = Math.hypot(gx, gz) || 1;
      dx = dx * 0.5 - (gx / gl) * 0.5;
      dz = dz * 0.5 - (gz / gl) * 0.5;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
    }
    sx += dx * 0.62;
    sz += dz * 0.62;
  }
  const depth = steps * 0.4 + 0.15;

  const porches: PorchSpot[] = [];
  if (d.shop) {
    buildShopExterior(kit, ctx, rng, d.shop, d, rotY, col, wx, stones, props, spotFree, SHOP_WIN_T);
  } else {
    buildResidentialPorchLife(kit, ctx, rng, d, y0, rotY, col, stones, props, porches, spotFree);
  }
  return { stoop: { x: d.x + d.nx * depth * 0.5, z: d.z + d.nz * depth * 0.5, nx: d.nx, nz: d.nz, w: 1.6, d: depth }, stones, props, porches };
}

/** 门口摆东西的地方：能落脚（草地或干沙滩）、不堵在路中央、不压踏脚石（允许紧贴店铺路边的人行道） */
function spotFree(ctx: TownCtx, x: number, z: number, r: number, stones: [number, number][], verge = false): boolean {
  if (!ctx.free(x, z) || ctx.ground(x, z) < 0.5) return false;
  if (ctx.pathDistance(x, z) < (verge ? -0.32 : r * 0.35)) return false;
  for (const [sx, sz] of stones) if (Math.hypot(sx - x, sz - z) < r + 0.28) return false;
  return true;
}

// ---------------------------------------------------------------------------
// 一栋
// ---------------------------------------------------------------------------

export function buildTownHouse(ctx: TownCtx, cells: number[], y0: number, name: string): Built {
  // 一栋有几百扇窗框、几百块石头：圆角块用轻量版本
  return lite(() => build(ctx, cells, y0, name));
}

function build(ctx: TownCtx, cells: number[], y0: number, name: string): Built {
  const { grid } = ctx;
  const kit = new Kit();
  const caps: CapSink = { mats: [], cols: [] };
  const floors = (v: number) => (v < 0 ? 0 : ctx.stack(v).length);
  const walls = new Map<string, Acc>();
  const wallAcc = (c: string) => {
    let a = walls.get(c);
    if (!a) walls.set(c, (a = new Acc()));
    return a;
  };
  const core = new Acc();
  const door = pickDoor(ctx, cells, y0);
  ctx.clearProbes?.();
  const sunroomSet = new Set(cells.filter((v) => isSunroomCell(v, cells, ctx, door?.v ?? null, !!door?.shop)));
  const towerSet = new Set(cells.filter((v) => isTowerCell(v, cells, ctx)));
  const balconies: BalconySpot[] = [];
  const hasExtStair = { value: false };

  // ---------------- 墙、腰线、转角柱、窗、石基 ----------------
  for (const v of cells) {
    const cell = grid.cell(v);
    const st = ctx.stack(v);
    const f = st.length;
    const n = cell.cx.length;
    const isSunroom = sunroomSet.has(v);
    const isTower = towerSet.has(v);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ip = (i - 1 + n) % n;
      const ax = cell.cx[i];
      const az = cell.cz[i];
      const bx = cell.cx[j];
      const bz = cell.cz[j];
      const L = Math.hypot(bx - ax, bz - az);
      const nrm = V(cell.nx[i], 0, cell.nz[i]);
      const rotY = Math.atan2(nrm.x, nrm.z);
      const fw = floors(cell.nbr[i]);
      const fPrev = floors(cell.nbr[ip]);
      for (let k = fw; k < f; k++) {
        const col = BLOCK_COLORS[st[k]];
        const base = y0 + k * FH;
        const isDoor = k === 0 && door !== null && door.v === v && door.edge === i;
        if (isSunroom && k === 0) {
          buildSunroomWall(kit, ax, az, bx, bz, base, nrm, isDoor);
          continue;
        }
        wallAcc(col.wall).quad(V(ax, base - (k === 0 ? 0.03 : 0), az), V(bx, base - (k === 0 ? 0.03 : 0), bz), V(bx, base + FH, bz), V(ax, base + FH, az), nrm);
        const yt = k === 0 ? base + 0.055 : base;
        bar(kit, V(ax, yt, az), V(bx, yt, bz), nrm, col.trim, k === 0 ? 0.095 : 0.125, 0.036);
        if (k > 0) {
          // 层间双阶挑檐腰线（Belt Cornice Drip Ledge），在上下楼层间拉出清晰利落的水平阴影线
          bar(kit, V(ax, base + 0.068, az), V(bx, base + 0.068, bz), nrm, P.trimWhite, 0.056, 0.066);
        }
        if (k === f - 1 && !isTower) {
          // 顶层屋檐下压顶额枋托线（Eave Frieze Molding），承托外露木椽头
          bar(kit, V(ax, base + FH - 0.065, az), V(bx, base + FH - 0.065, bz), nrm, col.trim, 0.105, 0.038);
        }
        // 这一层两面墙都露在外面的拐角：带柱础/柱头与长短交错隅石（Corner Quoins）的立体转角柱
        if (fPrev <= k) {
          const bis = V(cell.nx[ip] + nrm.x, 0, cell.nz[ip] + nrm.z).normalize();
          bar(kit, V(ax, base - (k === 0 ? 0.03 : 0), az), V(ax, base + FH, az), bis, col.trim, 0.145, 0.095);
          const bisRot = Math.atan2(bis.x, bis.z);
          const quoinCol = col.trim === P.trimWhite ? '#ede4d5' : P.stoneWarm;
          for (let qi = 0; qi < 4; qi++) {
            const qy = base + 0.24 + qi * 0.58;
            const qw = qi % 2 === 0 ? 0.23 : 0.18;
            kit.stone.add(stoneBox(1, 0.22), {
              m: T(ax + bis.x * 0.052, qy, az + bis.z * 0.052, 0, bisRot, 0, qw, 0.22, 0.19),
              color: quoinCol,
            });
          }
        }
        // 邻居矮一截时，它的屋顶就靠在这一层墙上：不开窗
        if (fw > 0 && k === fw) continue;
        // 4 层童话钟楼顶层：四面墙挂上发光大圆钟盘
        if (isTower && k === MAX_FLOORS - 1 && !isLighthouseTower(v, ctx) && L >= 1.65) {
          buildClockFace(kit, (ax + bx) / 2, base + 1.28, (az + bz) / 2, rotY);
          continue;
        }
        const rng = new Rng(hash3(v, i, k));
        if (isDoor && door.shop) {
          // 临街小店门面：门旁边一扇带微缩室内陈设的立体大橱窗
          const w = shopWindowW(door);
          if (door.t < 0.5 && w >= 0.8) buildShopWindow(kit, rng, door.shop, ax + (bx - ax) * SHOP_WIN_T, az + (bz - az) * SHOP_WIN_T, base, rotY, w, col);
          continue;
        }
        // 非门面墙尝试生成童话居民楼特色生活立面（立体阳光飘窗房间 / 生活晒被子阳台 / 外挂复式木梯）
        if (
          !isDoor &&
          buildResidentialWallFeature(
            kit,
            rng,
            ctx,
            {
              v,
              edge: i,
              k,
              f,
              fw,
              ax,
              az,
              bx,
              bz,
              L,
              base,
              y0,
              nrm,
              rotY,
              col,
              isDoorWall: door !== null && door.v === v && door.edge === i,
              hasExtStair,
            },
            balconies,
          )
        ) {
          continue;
        }
        const slots = isDoor ? (L >= 3.3 ? [door.t < 0.5 ? 0.76 : 0.24] : []) : L >= 3.7 ? [0.27, 0.73] : L >= 1.45 ? [0.5] : [];
        const room = isDoor ? L * 0.42 : L / Math.max(1, slots.length) - 0.3;
        for (const t of slots) placeWindow(kit, rng, ax + (bx - ax) * t, az + (bz - az) * t, base, rotY, room, k, col);
      }
      if (fw === 0) plinthEdge(kit, core, new Rng(hash3(v, i, 99)), ctx, ax, az, bx, bz, nrm, y0);
    }
  }
  for (const [c, acc] of walls) kit.plaster.add(acc.build(), { color: c });
  if (core.count) kit.stone.add(core.build(), { color: '#958c7e' });
  // 墙面飘窗与外梯检测不计入外部跨栋环境依赖，保持邻居盖房零误触发
  ctx.clearProbes?.();
  buildPlinthGrounding(kit, ctx, cells, y0, door);

  // ---------------- 门 ----------------
  let stoop: Stoop | null = null;
  let stones: [number, number][] = [];
  let props: [number, number, number][] = [];
  let porches: PorchSpot[] = [];
  if (door) {
    const col = BLOCK_COLORS[ctx.stack(door.v)[0]];
    ({ stoop, stones, props, porches } = buildDoor(kit, ctx, door, y0, col, new Rng(hash3(door.v, door.edge, 7))));
  }

  // ---------------- 屋顶（含 4 层海角灯塔 / 童话钟楼 与 1 层薄荷阳光花房玻璃天窗） ----------------
  const regions = splitRegions(grid, cells, floors).map((reg) => {
    const f = floors(reg[0]);
    const tags = new Map<number, SideTag[]>();
    for (const v of reg) {
      const cell = grid.cell(v);
      const base = cell.nbr.map((w) => {
        const fw = floors(w);
        return fw === f ? ('in' as const) : fw > f ? ('wall' as const) : ('out' as const);
      });
      tags.set(v, roofTags(cell, base, v));
    }
    return { reg, f, tags };
  });
  // 最高那片普通屋顶上，挑一格屋脊从中间穿过的，立一根石砌烟囱（灯塔/钟楼/玻璃花房不立烟囱）
  let chim: { v: number; x: number; z: number; region: number } | null = null;
  const tallest = regions.reduce((a, r, i) => (r.f > regions[a].f ? i : a), 0);
  if (regions.length && (door?.shop === 'bakery' || hash3(Math.min(...cells), cells.length, 3) % 10 < 7)) {
    const r = regions[tallest];
    const isSpecial = (r.reg.length === 1 && r.f === MAX_FLOORS) || r.reg.every((u) => sunroomSet.has(u));
    if (!isSpecial) {
      const v = r.reg.find((u) => r.tags.get(u)!.filter((t) => t === 'eave').length >= 2);
      if (v !== undefined) chim = { v, x: grid.cell(v).x, z: grid.cell(v).z, region: tallest };
    }
  }
  const tops = new Map<number, number>();
  regions.forEach(({ reg, f, tags }, ri) => {
    if (reg.length === 1 && f === MAX_FLOORS && towerSet.has(reg[0])) {
      const v = reg[0];
      const topCol = BLOCK_COLORS[ctx.stack(v)[f - 1]];
      const topY = buildTowerCrown(kit, ctx, v, y0 + f * FH, topCol);
      tops.set(v, topY);
      return;
    }
    if (reg.every((u) => sunroomSet.has(u))) {
      for (const v of reg) {
        const topY = buildSunroomCell(kit, grid.cell(v), y0, new Rng(hash3(v, 1, 303)));
        tops.set(v, topY);
      }
      return;
    }
    const roofCells: RoofCell[] = reg.map((v) => {
      const top = BLOCK_COLORS[ctx.stack(v)[f - 1]];
      return { v, cell: grid.cell(v), x: grid.cell(v).x, z: grid.cell(v).z, tags: tags.get(v)!, wall: top.wall, roof: top.roof };
    });
    const tagOf = (a: number, b: number): SideTag | null => {
      const t = tags.get(a);
      if (!t) return null;
      const i = grid.cell(a).nbr.indexOf(b);
      return i >= 0 ? t[i] : null;
    };
    const c = chim && chim.region === ri ? chim : null;
    const spec = {
      cells: roofCells,
      y: y0 + f * FH,
      exclude: c ? (x: number, z: number) => Math.abs(x - c.x) < 0.44 && Math.abs(z - c.z) < 0.48 : undefined,
    };
    const field = buildRoof(kit, new Rng(hash3(reg[0], f, 77)), grid, spec, tagOf, caps);
    field.geos.forEach((g, k) => tops.set(g.rc.v, field.height(k, g.rc.x, g.rc.z, true)));
    // 居民楼斜屋顶自动长出可爱的「阁楼老虎窗（Attic Dormer）」与观星望远镜
    const topCol = BLOCK_COLORS[ctx.stack(reg[0])[f - 1]];
    buildRoofDormers(kit, new Rng(hash3(reg[0], f, 509)), field, spec.y, f, topCol);
    if (c) {
      const k = field.geos.findIndex((g) => g.rc.v === c.v);
      const top = field.height(k, c.x, c.z, true);
      stoneChimney(kit, new Rng(hash3(c.v, f, 11)), c.x, c.z, spec.y - 0.6, top + 0.75, 0.6, 0.66);
    }
  });

  // ---------------- 空间魔法：跨街暖光灯串与彩旗 + 围合小院花架/晒衣绳 ----------------
  buildCrossStreetMagic(kit, ctx, cells, y0);
  buildCourtyardMagic(kit, ctx, cells, props);

  const group = kit.build(name);
  if (caps.mats.length) {
    const count = caps.mats.length / 16;
    const mesh = new THREE.InstancedMesh(CAP_GEO, M.roof, count);
    mesh.instanceMatrix.array.set(caps.mats);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(caps.cols), 3);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.name = `${name}-ridge`;
    mesh.userData.sharedGeo = true;
    group.add(mesh);
  }
  // 瓦片几何是共享缓存，释放时只放实例数据
  group.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) o.userData.sharedGeo = true;
  });
  return {
    group,
    smoke: kit.smoke,
    lights: kit.lights,
    tops,
    stoop,
    stones,
    props,
    shop: !!door?.shop,
    shopKind: door?.shop ?? null,
    balconies,
    porches,
  };
}
