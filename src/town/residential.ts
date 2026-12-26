import * as THREE from 'three';
import { blob, cyl, rbox, sphere, T, mul, vary } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { Kit } from '../build/kit';
import { doorPart, flowerFill, pottedPlant, wallLantern, windowPart } from '../build/parts';
import type { BlockColor, TownCtx } from './building';
import type { RoofField } from './roof';

// ---------------------------------------------------------------------------
// 童话居民楼 · 百变生活户型与烟火细节系统：
//   玩家随手一扫或叠楼时，非店铺墙面会根据墙宽、楼层、朝向和邻居关系，有机组合出：
//   1. 立体阳光飘窗（透过玻璃能看见微缩书房台灯、下午茶吉他、窗帘与睡猫）
//   2. 二楼/三楼生活小阳台（晒太阳的蓬松花被子、晾衣绳彩色衣服、藤椅咖啡座、瀑布花箱）
//   3. 宫崎骏风外挂复式木楼梯 + 二楼入户小木门 + 楼梯下壁炉劈柴堆
//   4. 斜屋顶阁楼老虎窗（Attic Dormer）与黄铜观星望远镜 / 铁艺小猫风向标
//   5. 一楼家门口的日常烟火（复古花篮单车、红顶小邮筒、门垫上的大小雨靴、门廊长椅）
//   同时输出 BalconySpot 与 PorchSpot 供 TownLife 在阳台上和家门口生成鲜活的居家居民！
// ---------------------------------------------------------------------------

export interface BalconySpot {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  rotY: number;
}

export interface PorchSpot {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  rotY: number;
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const QUILT_PALETTES = [
  { main: '#f08c7a', stripe: '#fff6ea', accent: '#f5cb78' },
  { main: '#7fb8d4', stripe: '#fffaf0', accent: '#f4a394' },
  { main: '#95c9a8', stripe: '#fff9ee', accent: '#f2c879' },
  { main: '#e8a2b8', stripe: '#fff8f2', accent: '#9ad1c6' },
];

const BOX_FLOWERS = [
  [P.flowerRose, '#ff8fa8', '#fff4f4', P.flowerCoral],
  [P.flowerYellow, '#fff4d6', P.flowerCoral],
  [P.flowerLavender, '#c9b3f0', '#fff4f4'],
  [P.flowerPink, '#ffd1e3', '#fff4f4'],
];

export interface WallFeatureCtx {
  v: number;
  edge: number;
  k: number;
  f: number;
  fw: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  L: number;
  base: number;
  y0: number;
  nrm: THREE.Vector3;
  rotY: number;
  col: BlockColor;
  isDoorWall: boolean;
  hasExtStair: { value: boolean };
}

/**
 * 尝试在一面住宅墙上生成特色房间户型（立体飘窗、生活小阳台、外挂复式木梯、藤蔓花窗）。
 * 返回 true 表示已生成特色户型（不再生成普通平窗）。
 */
export function buildResidentialWallFeature(
  kit: Kit,
  rng: Rng,
  ctx: TownCtx,
  w: WallFeatureCtx,
  balconies: BalconySpot[],
): boolean {
  const { ax, az, bx, bz, L, base, k, f, fw, nrm, rotY, col, isDoorWall } = w;
  if (L < 1.85) return false;

  const mx = (ax + bx) / 2;
  const mz = (az + bz) / 2;
  const roll = rng.next();

  // 1. 宫崎骏风「外挂复式斜木楼梯 + 二楼入户小门」（每栋最多 1 座，位于 2 楼侧墙且 1 楼不是主门面）
  if (
    !w.hasExtStair.value &&
    k === 1 &&
    fw === 0 &&
    !isDoorWall &&
    L >= 2.35 &&
    roll < 0.24
  ) {
    const outX = mx + nrm.x * 0.85;
    const outZ = mz + nrm.z * 0.85;
    if (ctx.ground(outX, outZ) >= 0.52 && ctx.free(outX, outZ)) {
      w.hasExtStair.value = true;
      buildExteriorStaircase(kit, rng, ctx, mx, mz, base, w.y0, L, nrm, rotY, col);
      return true;
    }
  }

  // 2. 二楼 / 三楼「生活小阳台」（晒太阳花被子 / 晾衣架 / 阳台下午茶座）
  if (k >= 1 && k <= 2 && L >= 2.0 && roll < 0.54) {
    const bw = Math.min(1.88, Math.max(1.36, L * 0.64));
    buildLivingBalcony(kit, rng, mx, base, mz, bw, nrm, rotY, col, k === f - 1);
    balconies.push({
      x: mx + nrm.x * 0.36,
      y: base + 0.08,
      z: mz + nrm.z * 0.36,
      nx: nrm.x,
      nz: nrm.z,
      rotY,
    });
    return true;
  }

  // 3. 一楼 / 二楼「立体阳光飘窗 / 凸肚窗」（带三面采光与微缩室内房间陈设）
  if ((k === 0 || k === 1) && !isDoorWall && L >= 2.05 && roll < 0.78) {
    const outX = mx + nrm.x * 0.55;
    const outZ = mz + nrm.z * 0.55;
    if (k > 0 || (ctx.ground(outX, outZ) >= 0.48 && ctx.free(outX, outZ))) {
      const bw = Math.min(1.62, Math.max(1.22, L * 0.54));
      buildBayWindowRoom(kit, rng, mx, base, mz, bw, rotY, col, k);
      // 宽墙两侧顺便爬一点温柔的墙角翠绿花藤
      if (L >= 2.9 && rng.chance(0.55)) {
        buildWallIvy(kit, rng, ax + (bx - ax) * 0.14, base, az + (bz - az) * 0.14, rotY);
      }
      return true;
    }
  }

  // 4. 墙角爬藤点缀（返回 false 继续生成常规百叶花窗，但给墙面增添自然生机）
  if (k === 0 && L >= 2.3 && rng.chance(0.38)) {
    const sideT = rng.chance(0.5) ? 0.15 : 0.85;
    buildWallIvy(kit, rng, ax + (bx - ax) * sideT, base, az + (bz - az) * sideT, rotY);
  }
  return false;
}

// ---------------------------------------------------------------------------
// 户型 1：立体阳光飘窗（内含 3 种微缩房间：暖灯书房 / 下午茶琴房 / 窗帘睡猫卧室）
// ---------------------------------------------------------------------------
function buildBayWindowRoom(
  kit: Kit,
  rng: Rng,
  wx: number,
  base: number,
  wz: number,
  w: number,
  rotY: number,
  col: BlockColor,
  level: number,
): void {
  const M0 = T(wx, base, wz, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  const sillY = 0.62;
  const winH = 1.24;
  const depth = 0.42;
  const topY = sillY + winH;

  // 1. 飘窗底部厚木台板 + 两根斜撑雕花木托臂
  kit.wood.add(rbox(w + 0.14, 0.1, depth + 0.1, 0.02), {
    m: at(T(0, sillY - 0.04, depth / 2 + 0.02)),
    color: col.trim,
  });
  kit.plaster.add(rbox(w, 0.22, depth, 0.02), {
    m: at(T(0, sillY - 0.18, depth / 2)),
    color: col.wall,
  });
  for (const sx of [-w * 0.36, w * 0.36]) {
    kit.wood.add(rbox(0.09, 0.36, 0.12, 0.018), {
      m: at(T(sx, sillY - 0.24, depth * 0.42, 0.55, 0, 0)),
      color: P.woodDark,
    });
  }

  // 2. 飘窗内部暗色木地板与后背内衬（凸显室内景深）
  kit.wood.add(rbox(w - 0.08, 0.04, depth - 0.04, 0.01), {
    m: at(T(0, sillY + 0.02, depth / 2)),
    color: P.woodLight,
  });
  kit.plaster.add(rbox(w - 0.12, winH - 0.08, 0.04, 0.01), {
    m: at(T(0, sillY + winH / 2, 0.03)),
    color: '#fdf3e1',
  });

  // 3. 3 种随机微缩房间生活内景
  const roomStyle = rng.int(0, 2);
  if (roomStyle === 0) {
    // --- 主题 A：暖橘阅读书房（软垫 + 两个靠枕 + 摊开的绘本 + 暖黄复古小台灯） ---
    kit.canvas.add(rbox(w * 0.76, 0.07, depth * 0.68, 0.02), {
      m: at(T(0, sillY + 0.07, depth * 0.48)),
      color: '#f5d6b8',
    });
    // 两个彩色抱枕
    kit.canvas.add(rbox(0.24, 0.22, 0.1, 0.03), {
      m: at(T(-w * 0.26, sillY + 0.19, depth * 0.35, -0.25, 0.3, 0.1)),
      color: '#e87a68',
    });
    kit.canvas.add(rbox(0.22, 0.2, 0.1, 0.03), {
      m: at(T(-w * 0.12, sillY + 0.17, depth * 0.38, -0.2, 0.15, -0.1)),
      color: '#f2c86b',
    });
    // 摊开的书本
    kit.canvas.add(rbox(0.24, 0.035, 0.18, 0.008), {
      m: at(T(0.05, sillY + 0.11, depth * 0.54, 0, 0.25, 0)),
      color: '#fffaf0',
    });
    // 暖黄复古小台灯
    const lx = w * 0.25;
    const lz = depth * 0.52;
    kit.metal.add(cyl(0.045, 0.07, 0.04, 8), { m: at(T(lx, sillY + 0.11, lz)), color: P.gold });
    kit.metal.add(cyl(0.016, 0.016, 0.22, 6), { m: at(T(lx, sillY + 0.22, lz)), color: P.gold });
    kit.bulb.add(cyl(0.08, 0.14, 0.15, 10), { m: at(T(lx, sillY + 0.34, lz)), color: '#ffdf8e' });
  } else if (roomStyle === 1) {
    // --- 主题 B：琴房与下午茶飘窗（小圆茶几 + 茶具 + 斜靠窗边的微缩木吉他 + 绿植） ---
    kit.wood.add(cyl(0.22, 0.22, 0.035, 10), { m: at(T(-0.12, sillY + 0.24, depth * 0.52)), color: P.wood });
    kit.wood.add(cyl(0.03, 0.045, 0.22, 6), { m: at(T(-0.12, sillY + 0.13, depth * 0.52)), color: P.woodDark });
    // 茶壶与小杯
    kit.plaster.add(sphere(0.075, 8, 6), { m: at(T(-0.14, sillY + 0.31, depth * 0.5)), color: '#fffaf2' });
    kit.plaster.add(cyl(0.038, 0.03, 0.06, 8), { m: at(T(-0.02, sillY + 0.28, depth * 0.56)), color: '#f29b88' });
    // 微缩木吉他（琴身 + 琴颈）
    const gx = w * 0.24;
    const gz = depth * 0.46;
    kit.wood.add(cyl(0.13, 0.13, 0.06, 10), {
      m: at(T(gx, sillY + 0.19, gz, Math.PI / 2 - 0.2, 0.3, -0.22)),
      color: '#c97b42',
    });
    kit.wood.add(cyl(0.095, 0.095, 0.06, 10), {
      m: at(T(gx - 0.04, sillY + 0.33, gz - 0.02, Math.PI / 2 - 0.2, 0.3, -0.22)),
      color: '#c97b42',
    });
    kit.wood.add(rbox(0.035, 0.32, 0.025, 0.006), {
      m: at(T(gx - 0.08, sillY + 0.5, gz - 0.04, -0.2, 0.3, 0.22)),
      color: P.woodDark,
    });
    // 垂吊小盆栽
    kit.wood.add(cyl(0.08, 0.06, 0.14, 8), { m: at(T(-w * 0.3, sillY + 0.11, depth * 0.5)), color: P.terracottaPot });
    kit.leaves.add(blob(0.12, { detail: 1, amp: 0.25, freq: 3, seed: rng.range(0, 50) }), {
      m: at(T(-w * 0.3, sillY + 0.22, depth * 0.52)),
      color: P.leaf2,
    });
  } else {
    // --- 主题 C：花艺窗帘与睡猫飘窗（束起的双侧柔色窗帘 + 3盆多肉鲜花 + 熟睡小橘猫） ---
    const curtainCol = rng.pick(['#ffd9df', '#f9e6c3', '#c8e8dc', '#d7e5f5']);
    for (const s of [-1, 1]) {
      kit.canvas.add(rbox(0.18, winH - 0.12, 0.08, 0.02), {
        m: at(T(s * (w * 0.38), sillY + winH / 2, depth * 0.35, 0, 0, s * 0.08)),
        color: curtainCol,
      });
    }
    // 软垫上蜷缩打盹的小橘猫
    kit.canvas.add(cyl(0.18, 0.2, 0.05, 10), { m: at(T(-0.1, sillY + 0.06, depth * 0.52)), color: '#fff6e8' });
    kit.wood.add(sphere(0.11, 8, 6), { m: at(T(-0.12, sillY + 0.12, depth * 0.52, 0, 0, 0, 1.25, 0.75, 1.0)), color: '#e8934c' });
    kit.wood.add(sphere(0.075, 8, 6), { m: at(T(-0.02, sillY + 0.14, depth * 0.55)), color: '#e8934c' });
    // 窗台花盆
    for (const dx of [0.16, 0.32]) {
      kit.wood.add(cyl(0.07, 0.05, 0.12, 8), { m: at(T(dx, sillY + 0.1, depth * 0.56)), color: P.terracottaPot });
      kit.flowers.add(sphere(0.075, 7, 5), {
        m: at(T(dx, sillY + 0.2, depth * 0.56)),
        color: rng.pick([P.flowerPink, P.flowerYellow, P.flowerCoral]),
      });
    }
  }

  // 4. 三面外凸白木窗框 + 发光玻璃（正面 + 左右斜边立柱）
  const frameCol = P.trimWhite;
  for (const sx of [-w / 2 + 0.04, w / 2 - 0.04]) {
    kit.wood.add(rbox(0.075, winH, 0.075, 0.015), { m: at(T(sx, sillY + winH / 2, depth - 0.03)), color: frameCol });
    kit.wood.add(rbox(0.07, winH, 0.07, 0.015), { m: at(T(sx * 1.04, sillY + winH / 2, 0.04)), color: frameCol });
  }
  // 中间窗棂与上下横框
  kit.wood.add(rbox(w, 0.07, depth, 0.015), { m: at(T(0, topY - 0.02, depth / 2)), color: frameCol });
  kit.wood.add(rbox(w - 0.08, 0.04, 0.05, 0.01), { m: at(T(0, sillY + winH * 0.58, depth - 0.02)), color: frameCol });
  kit.wood.add(rbox(0.04, winH - 0.08, 0.05, 0.01), { m: at(T(0, sillY + winH / 2, depth - 0.02)), color: frameCol });

  // 半透温暖玻璃面板（正面 + 左右侧面）
  const glow = level === 0 ? 0.85 : 0.75;
  kit.glass.add(rbox(w - 0.12, winH - 0.1, 0.02, 0.005), {
    m: at(T(0, sillY + winH / 2, depth - 0.04)),
    color: vary(P.glass, rng, 0.03, 0.04, 0.01),
    attrs: { glow },
  });
  for (const s of [-1, 1]) {
    kit.glass.add(rbox(0.02, winH - 0.1, depth - 0.08, 0.005), {
      m: at(T(s * (w / 2 - 0.05), sillY + winH / 2, depth / 2)),
      color: vary(P.glass, rng, 0.03, 0.04, 0.01),
      attrs: { glow },
    });
  }

  // 5. 飘窗上方斜坡小瓦檐 + 飘窗下挂花箱
  kit.roof.add(rbox(w + 0.22, 0.12, depth + 0.18, 0.025), {
    m: at(T(0, topY + 0.08, depth / 2 + 0.03, 0.22, 0, 0)),
    color: col.roof,
  });
  kit.wood.add(rbox(w + 0.24, 0.06, depth + 0.18, 0.015), {
    m: at(T(0, topY + 0.02, depth / 2 + 0.02)),
    color: frameCol,
  });

  if (rng.chance(0.65)) {
    kit.wood.add(rbox(w * 0.78, 0.16, 0.16, 0.02), {
      m: at(T(0, sillY - 0.08, depth + 0.08)),
      color: P.wood,
    });
    flowerFill(kit, rng, at, w * 0.72, 0.13, sillY, depth + 0.08, rng.pick(BOX_FLOWERS));
  }
}

// ---------------------------------------------------------------------------
// 户型 2：二楼/三楼「生活小阳台」（晒太阳的花被子 / 晾衣绳衣服 / 下午茶藤椅）
// ---------------------------------------------------------------------------
function buildLivingBalcony(
  kit: Kit,
  rng: Rng,
  wx: number,
  base: number,
  wz: number,
  w: number,
  _nrm: THREE.Vector3,
  rotY: number,
  col: BlockColor,
  hasCanopy: boolean,
): void {
  const M0 = T(wx, base, wz, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  const depth = 0.66;
  const railH = 0.74;

  // 1. 阳台入户双扇玻璃门 + 门边暖光小壁灯
  doorPart(kit, rng, {
    x: wx,
    y: base + 0.04,
    z: wz,
    rotY,
    w: Math.min(1.02, w * 0.65),
    h: 1.88,
    color: col.door,
    frame: P.trimWhite,
    glazed: true,
  });
  const lanPos = V(Math.min(0.75, w * 0.42), 1.55, 0.02).applyMatrix4(M0);
  wallLantern(kit, lanPos.x, lanPos.y, lanPos.z, rotY, 0.78);

  // 2. 外挑木阳台底板 + 白木压边 + 底部两根三角铁艺/木斜撑
  kit.wood.add(rbox(w + 0.08, 0.11, depth + 0.06, 0.02), {
    m: at(T(0, 0.02, depth / 2)),
    color: P.wood,
  });
  kit.wood.add(rbox(w + 0.14, 0.06, depth + 0.1, 0.015), {
    m: at(T(0, -0.02, depth / 2)),
    color: col.trim,
  });
  for (const sx of [-w * 0.38, w * 0.38]) {
    kit.wood.add(rbox(0.08, 0.42, 0.1, 0.015), {
      m: at(T(sx, -0.22, depth * 0.45, 0.62, 0, 0)),
      color: P.woodDark,
    });
  }

  // 3. 阳台三面护栏（白木或铁艺立柱 + 密集竖栏杆 + 顶扶手）
  const railCol = rng.chance(0.55) ? P.trimWhite : P.iron;
  const hw = w / 2;
  // 正面与两侧顶底横梁
  kit.wood.add(rbox(w + 0.06, 0.055, 0.06, 0.012), { m: at(T(0, railH, depth)), color: railCol });
  kit.wood.add(rbox(w + 0.04, 0.04, 0.05, 0.01), { m: at(T(0, 0.12, depth)), color: railCol });
  for (const s of [-1, 1]) {
    kit.wood.add(rbox(0.06, 0.055, depth + 0.04, 0.012), { m: at(T(s * hw, railH, depth / 2)), color: railCol });
    kit.wood.add(rbox(0.075, railH + 0.08, 0.075, 0.015), { m: at(T(s * hw, railH / 2 + 0.04, depth)), color: railCol });
    // 侧面竖栏
    for (const tz of [0.28, 0.56]) {
      kit.metal.add(cyl(0.016, 0.016, railH - 0.08, 6), { m: at(T(s * hw, railH / 2 + 0.04, depth * tz)), color: railCol });
    }
  }
  // 正面竖栏杆
  const bars = Math.max(5, Math.round(w / 0.18));
  for (let i = 1; i < bars; i++) {
    const bx = -hw + (i / bars) * w;
    kit.metal.add(cyl(0.016, 0.016, railH - 0.08, 6), { m: at(T(bx, railH / 2 + 0.04, depth)), color: railCol });
  }

  // 4. 顶层阳台可选配小巧的条纹遮阳小雨篷
  if (hasCanopy && rng.chance(0.55)) {
    const aw = w + 0.12;
    const stripes = 5;
    const sw = aw / stripes;
    for (let i = 0; i < stripes; i++) {
      kit.canvas.add(rbox(sw + 0.01, 0.045, 0.56, 0.01), {
        m: at(T(-aw / 2 + (i + 0.5) * sw, 2.04, 0.26, 0.34, 0, 0)),
        color: i % 2 === 0 ? col.awning : '#fff7ea',
      });
    }
  }

  // 5. 阳台上 3 种真实居家生活细节（晒大花被子 / 晾衣绳衣服 / 下午茶休闲座）
  const lifeMode = rng.int(0, 2);
  if (lifeMode === 0) {
    // --- 场景 A：栏杆上晒着蓬松的太阳花被子 + 大白枕头 + 角落绿植 ---
    const qp = rng.pick(QUILT_PALETTES);
    const qw = Math.min(0.96, w * 0.54);
    const qx = -w * 0.14;
    // 搭在栏杆顶部的圆润被子折弯 + 垂在栏杆外侧的厚被面 + 内侧白里布
    kit.canvas.add(rbox(qw, 0.11, 0.22, 0.03), {
      m: at(T(qx, railH + 0.04, depth)),
      color: qp.main,
    });
    kit.canvas.add(rbox(qw, 0.52, 0.08, 0.025), {
      m: at(T(qx, railH - 0.22, depth + 0.06, 0.06, 0, 0)),
      color: qp.main,
    });
    // 被面上的撞色条纹图案（远远看过去一眼就是晒被子！）
    kit.canvas.add(rbox(qw - 0.06, 0.12, 0.086, 0.015), {
      m: at(T(qx, railH - 0.16, depth + 0.063, 0.06, 0, 0)),
      color: qp.stripe,
    });
    kit.canvas.add(rbox(qw - 0.06, 0.09, 0.086, 0.015), {
      m: at(T(qx, railH - 0.34, depth + 0.072, 0.06, 0, 0)),
      color: qp.accent,
    });
    // 栏杆旁一起晒太阳的蓬松白枕头
    kit.canvas.add(rbox(0.32, 0.12, 0.22, 0.03), {
      m: at(T(w * 0.26, railH + 0.04, depth, 0.18, 0.12, 0)),
      color: '#fffaf2',
    });
    // 阳台角落花盆
    pottedPlant(kit, rng, wx + Math.cos(rotY) * (w * 0.34) + Math.sin(rotY) * 0.38, base + 0.06, wz - Math.sin(rotY) * (w * 0.34) + Math.cos(rotY) * 0.38, 0.82);
  } else if (lifeMode === 1) {
    // --- 场景 B：阳台栏杆瀑布花箱 + 休闲木椅与热茶小圆几 ---
    const fw = Math.min(0.95, w * 0.55);
    kit.wood.add(rbox(fw, 0.16, 0.17, 0.02), {
      m: at(T(-w * 0.12, railH - 0.06, depth + 0.09)),
      color: P.wood,
    });
    flowerFill(kit, rng, at, fw - 0.06, 0.14, railH + 0.02, depth + 0.09, rng.pick(BOX_FLOWERS));

    // 阳台一侧的小圆茶几与咖啡杯
    const tx = w * 0.26;
    const tz = depth * 0.55;
    kit.wood.add(cyl(0.18, 0.18, 0.03, 10), { m: at(T(tx, 0.46, tz)), color: '#fff6e8' });
    kit.wood.add(cyl(0.025, 0.04, 0.42, 6), { m: at(T(tx, 0.24, tz)), color: P.woodDark });
    kit.plaster.add(cyl(0.04, 0.032, 0.07, 8), { m: at(T(tx - 0.03, 0.51, tz + 0.02)), color: '#e87a68' });
  } else {
    // --- 场景 C：阳台侧边迷你晾衣架（挂着随风微摆的彩色小衣服）+ 红色洒水壶与花盆 ---
    const clothCols = ['#fff8ee', '#ffcad8', '#a8dfc8', '#a6d0f2'];
    // 横向晾衣杆
    kit.metal.add(cyl(0.012, 0.012, w * 0.72, 6), {
      m: at(T(0, 1.58, depth * 0.78, 0, 0, Math.PI / 2)),
      color: P.trimWhite,
    });
    for (let i = 0; i < 3; i++) {
      const cx = -w * 0.22 + i * (w * 0.22);
      const cw = i === 1 ? 0.26 : 0.22;
      const ch = i === 1 ? 0.38 : 0.32;
      kit.canvas.add(rbox(cw, ch, 0.03, 0.008), {
        m: at(T(cx, 1.56 - ch / 2, depth * 0.78, 0.08, 0.1 * (i - 1), 0)),
        color: clothCols[(i + rng.int(0, 3)) % clothCols.length],
      });
    }
    // 栏杆花箱 + 红色小洒水壶
    kit.wood.add(rbox(w * 0.5, 0.15, 0.16, 0.02), {
      m: at(T(w * 0.15, railH - 0.06, depth + 0.08)),
      color: P.terracottaPot,
    });
    flowerFill(kit, rng, at, w * 0.45, 0.13, railH + 0.02, depth + 0.08, rng.pick(BOX_FLOWERS));
    // 红色小洒水壶放在阳台地板上
    kit.metal.add(cyl(0.08, 0.09, 0.18, 8), { m: at(T(-w * 0.3, 0.15, depth * 0.55)), color: '#e26a5c' });
    kit.metal.add(cyl(0.015, 0.02, 0.18, 6), { m: at(T(-w * 0.22, 0.2, depth * 0.55, 0, 0, -0.75)), color: '#e26a5c' });
  }
}

// ---------------------------------------------------------------------------
// 户型 3：宫崎骏风「外挂复式斜木楼梯 + 二楼入户门廊 + 楼梯下壁炉劈柴堆」
// ---------------------------------------------------------------------------
function buildExteriorStaircase(
  kit: Kit,
  rng: Rng,
  ctx: TownCtx,
  wx: number,
  wz: number,
  base2F: number,
  y0: number,
  L: number,
  nrm: THREE.Vector3,
  rotY: number,
  col: BlockColor,
): void {
  const M0 = T(wx, base2F, wz, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);

  const dir = rng.chance(0.5) ? 1 : -1;
  const doorX = dir * Math.min(0.62, L * 0.22);
  const platW = 0.86;
  const platD = 0.68;

  // 1. 二楼入户小木门 + 暖光壁灯
  const worldDoor = V(doorX, 0.04, 0).applyMatrix4(M0);
  doorPart(kit, rng, {
    x: worldDoor.x,
    y: worldDoor.y,
    z: worldDoor.z,
    rotY,
    w: 0.78,
    h: 1.78,
    color: col.door,
    frame: P.trimWhite,
    porthole: true,
  });
  const lanPos2 = V(doorX - dir * 0.52, 1.48, 0.02).applyMatrix4(M0);
  wallLantern(kit, lanPos2.x, lanPos2.y, lanPos2.z, rotY, 0.78);

  // 2. 二楼门外木平台与支撑立柱
  kit.wood.add(rbox(platW, 0.1, platD, 0.02), { m: at(T(doorX, 0.0, platD / 2)), color: P.wood });
  const groundPt = V(doorX, 0, platD - 0.08).applyMatrix4(M0);
  const gY = ctx.ground(groundPt.x, groundPt.z);
  const postH = Math.max(1.8, base2F - gY);
  for (const sx of [doorX - platW * 0.42, doorX + platW * 0.42]) {
    kit.wood.add(rbox(0.085, postH, 0.085, 0.015), {
      m: at(T(sx, -postH / 2, platD - 0.06)),
      color: P.woodDark,
    });
  }
  // 平台正面与外侧栏杆
  const railH = 0.72;
  kit.wood.add(rbox(platW, 0.05, 0.05, 0.01), { m: at(T(doorX, railH, platD - 0.04)), color: P.trimWhite });
  kit.wood.add(rbox(0.05, 0.05, platD, 0.01), { m: at(T(doorX + dir * (platW / 2 - 0.03), railH, platD / 2)), color: P.trimWhite });
  for (let b = -1; b <= 1; b++) {
    kit.wood.add(cyl(0.016, 0.016, railH, 6), { m: at(T(doorX + b * 0.26, railH / 2, platD - 0.04)), color: P.trimWhite });
  }

  // 3. 沿墙斜向下延伸的 8 级木阶梯 + 斜扶手
  const stairStartX = doorX - dir * (platW / 2);
  const stairRun = Math.min(1.55, L * 0.56);
  const stairEndX = stairStartX - dir * stairRun;
  const footWorld = V(stairEndX, 0, platD * 0.5).applyMatrix4(M0);
  const footGroundY = Math.max(ctx.ground(footWorld.x, footWorld.z), y0 - 0.35);
  const dropH = Math.max(1.6, base2F - footGroundY);
  const steps = 8;

  for (let s = 0; s < steps; s++) {
    const t = (s + 0.5) / steps;
    const sx = stairStartX + (stairEndX - stairStartX) * t;
    const sy = -dropH * t;
    kit.wood.add(rbox(0.24, 0.06, platD * 0.78, 0.012), {
      m: at(T(sx, sy, platD * 0.48)),
      color: s % 2 === 0 ? P.wood : P.woodLight,
    });
    // 每一级或隔一级立一根栏杆小木柱
    if (s % 2 === 0 || s === steps - 1) {
      kit.wood.add(cyl(0.018, 0.018, railH, 6), {
        m: at(T(sx, sy + railH / 2, platD * 0.84)),
        color: P.trimWhite,
      });
    }
  }
  // 斜向木扶手与斜梁（Stringer）
  const diagLen = Math.hypot(stairRun, dropH);
  const diagAngle = Math.atan2(dropH, stairRun) * dir;
  const midX = (stairStartX + stairEndX) / 2;
  const midY = -dropH / 2;
  kit.wood.add(rbox(diagLen + 0.1, 0.055, 0.055, 0.012), {
    m: at(T(midX, midY + railH, platD * 0.84, 0, 0, diagAngle)),
    color: P.trimWhite,
  });
  kit.wood.add(rbox(diagLen + 0.12, 0.11, 0.06, 0.012), {
    m: at(T(midX, midY - 0.04, platD * 0.82, 0, 0, diagAngle)),
    color: P.woodDark,
  });

  // 4. 楼梯下方的一楼墙根：整齐码放的壁炉劈柴堆（Firewood Stack）与花盆
  const logBaseY = -(base2F - y0) + 0.08;
  for (let row = 0; row < 3; row++) {
    const cols = 4 - (row % 2);
    for (let c = 0; c < cols; c++) {
      const lx = doorX + (c - (cols - 1) / 2) * 0.13;
      const ly = logBaseY + row * 0.11;
      kit.wood.add(cyl(0.052, 0.052, 0.36, 7), {
        m: at(T(lx, ly, 0.22, Math.PI / 2, 0, 0)),
        color: (row + c) % 2 === 0 ? P.wood : P.woodDark,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// 户型 4：墙角攀爬花藤（Climbing Ivy & Flowers）
// ---------------------------------------------------------------------------
function buildWallIvy(kit: Kit, rng: Rng, x: number, base: number, z: number, rotY: number): void {
  const M0 = T(x, base, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  const leafCols = [P.leaf1, P.leaf2, P.leaf3];
  const bloomCols = [P.flowerPink, P.flowerYellow, P.flowerRose, '#fffaf2'];
  const tufts = 7;
  for (let i = 0; i < tufts; i++) {
    const t = i / (tufts - 1);
    const ix = Math.sin(t * 4.2) * 0.18 + rng.jitter(0.05);
    const iy = 0.22 + t * 1.85;
    const r = 0.13 - t * 0.03;
    kit.leaves.add(blob(r, { detail: 1, amp: 0.28, freq: 3, seed: rng.range(0, 60) }), {
      m: at(T(ix, iy, 0.06)),
      color: vary(rng.pick(leafCols), rng, 0.04, 0.04, 0.01),
      attrs: { wind: 0.12 },
    });
    if (i % 2 === 1) {
      kit.flowers.add(sphere(0.055, 7, 5), {
        m: at(T(ix + rng.jitter(0.04), iy + 0.03, 0.11)),
        color: rng.pick(bloomCols),
      });
    }
  }
}

// ---------------------------------------------------------------------------
// 户型 5：斜屋顶「阁楼老虎窗（Attic Dormer Window）」与观星望远镜
// ---------------------------------------------------------------------------
export function buildRoofDormers(
  kit: Kit,
  rng: Rng,
  field: RoofField,
  eaveY: number,
  floors: number,
  col: BlockColor,
): void {
  let builtCount = 0;
  const maxDormers = Math.min(3, Math.max(1, Math.ceil(field.geos.length * 0.75)));

  for (const g of field.geos) {
    if (builtCount >= maxDormers) break;
    const { cell, tags } = g.rc;
    const n = cell.cx.length;
    for (let i = 0; i < n; i++) {
      if (builtCount >= maxDormers) break;
      if (tags[i] !== 'eave') continue;
      const j = (i + 1) % n;
      const ax = cell.cx[i];
      const az = cell.cz[i];
      const bx = cell.cx[j];
      const bz = cell.cz[j];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 2.15 || !rng.chance(0.58)) continue;

      const nx = cell.nx[i];
      const nz = cell.nz[i];
      const rotY = Math.atan2(nx, nz);
      // 放在屋檐边中心往屋脊方向退 0.52m 的坡面上
      const mx = (ax + bx) / 2 - nx * 0.52;
      const mz = (az + bz) / 2 - nz * 0.52;
      if (field.spec.exclude?.(mx, mz)) continue;

      const dy = eaveY + 0.34;
      const M0 = T(mx, dy, mz, 0, rotY, 0);
      const at = (m: THREE.Matrix4) => mul(M0, m);

      const dw = 0.78;
      const dh = 0.76;
      const dd = 0.64;

      // 老虎窗灰泥小厢体（向下延展 16cm 裙边嵌入微凹飞檐屋面板内部，彻底消除侧颊悬空缝隙且不穿破檐底）
      const skirt = 0.16;
      kit.plaster.add(rbox(dw, dh + skirt, dd, 0.02), {
        m: at(T(0, (dh - skirt) / 2, 0)),
        color: col.wall,
      });
      // 老虎窗双坡小尖顶（左右两片斜屋面与白木博风板精确分层，彻底杜绝 Z-fighting 闪烁！）
      for (const s of [-1, 1]) {
        const ridgeBias = s > 0 ? 0.004 : 0;
        kit.roof.add(rbox(dw * 0.66, 0.08, dd + 0.22, 0.015), {
          m: at(T(s * (dw * 0.24), dh + 0.145 + ridgeBias, 0.04, 0, 0, -s * 0.58)),
          color: col.roof,
        });
        // 白木博风板退至红瓦屋檐正下方（前表面错开 3.5cm，立体挑檐零共面！）
        kit.wood.add(rbox(dw * 0.58, 0.055, 0.05, 0.01), {
          m: at(T(s * (dw * 0.225), dh + 0.092, dd / 2 + 0.085, 0, 0, -s * 0.58)),
          color: P.trimWhite,
        });
      }
      // 尖顶小圆宝珠
      kit.roof.add(sphere(0.065, 8, 6), { m: at(T(0, dh + 0.305, dd / 2 + 0.125)), color: P.trimWhite });

      // 老虎窗正面的发光小木窗 + 迷你垂花箱
      const winWorld = V(0, dh * 0.52, dd / 2 + 0.01).applyMatrix4(M0);
      windowPart(kit, rng, {
        x: winWorld.x,
        y: winWorld.y,
        z: winWorld.z,
        rotY,
        w: 0.48,
        h: 0.52,
        type: rng.chance(0.5) ? 'arch' : 'rect',
        frame: P.trimWhite,
        glow: 0.9,
        box: rng.pick(BOX_FLOWERS),
      });

      // 高层屋顶老虎窗旁偶现一架指向星空的「黄铜天文望远镜」
      if (floors >= 2 && builtCount === 0 && rng.chance(0.45)) {
        const tx = dw * 0.68;
        const tz = 0.18;
        // 三脚架 + 黄铜镜筒
        for (const a of [-0.4, 0, 0.4]) {
          kit.wood.add(cyl(0.014, 0.012, 0.42, 5), {
            m: at(T(tx + Math.sin(a) * 0.08, 0.18, tz + Math.cos(a) * 0.06, -0.2, 0, a * 0.4)),
            color: P.woodDark,
          });
        }
        kit.metal.add(cyl(0.032, 0.048, 0.46, 8), {
          m: at(T(tx, 0.42, tz + 0.05, 1.05, 0.25, 0)),
          color: P.gold,
        });
        kit.glass.add(sphere(0.042, 8, 6), {
          m: at(T(tx + 0.05, 0.53, tz + 0.23)),
          color: '#bfefff',
          attrs: { glow: 0.6 },
        });
      }

      builtCount++;
    }
  }
}

// ---------------------------------------------------------------------------
// 户型 6：一楼居民家门口的日常烟火（复古花篮单车、红顶邮筒、大小雨靴、门廊长椅）
// ---------------------------------------------------------------------------
export function buildResidentialPorchLife(
  kit: Kit,
  ctx: TownCtx,
  rng: Rng,
  door: { x: number; z: number; nx: number; nz: number; L: number },
  y0: number,
  rotY: number,
  col: BlockColor,
  stones: [number, number][],
  props: [number, number, number][],
  porches: PorchSpot[],
  spotFree: (ctx: TownCtx, x: number, z: number, r: number, stones: [number, number][], verge?: boolean) => boolean,
): void {
  const tx = -door.nz;
  const tz = door.nx;

  // 1. 门阶旁：欢迎门垫上的「一大一小两双彩色雨靴」或「复古红顶小邮筒」
  const postSide = rng.chance(0.5) ? 1 : -1;
  const mbX = door.x + tx * (postSide * 0.88) + door.nx * 0.72;
  const mbZ = door.z + tz * (postSide * 0.88) + door.nz * 0.72;
  if (spotFree(ctx, mbX, mbZ, 0.32, stones, true)) {
    const gy = ctx.ground(mbX, mbZ);
    buildMailbox(kit, mbX, gy, mbZ, rotY);
    props.push([mbX, mbZ, 0.32]);
  }

  // 台阶侧面放一双明黄色和樱粉色的小雨靴
  const bootX = door.x - tx * (postSide * 0.62) + door.nx * 0.36;
  const bootZ = door.z - tz * (postSide * 0.62) + door.nz * 0.36;
  const bootY = Math.max(ctx.ground(bootX, bootZ), y0 - 0.32);
  buildRainBoots(kit, bootX, bootY, bootZ, rotY);

  // 2. 一楼窗下墙边：斜靠着的「复古花篮自行车」或「门廊白木长椅 / 劈柴堆」
  for (const side of [1, -1]) {
    const along = side * rng.range(1.18, Math.min(1.65, door.L * 0.45));
    const out = 0.52;
    const px = door.x + tx * along + door.nx * out;
    const pz = door.z + tz * along + door.nz * out;
    if (!spotFree(ctx, px, pz, 0.52, stones, true)) continue;
    const gy = ctx.ground(px, pz);

    if (side === 1) {
      buildVintageBicycle(kit, rng, px, gy, pz, rotY + (side * 0.12), col);
      props.push([px, pz, 0.55]);
    } else {
      buildPorchBench(kit, px, gy, pz, rotY);
      props.push([px, pz, 0.58]);
      // 记录这个门廊生活点，让 TownLife 可以派居民在家门口晒太阳/看报/逗狗
      porches.push({
        x: px + door.nx * 0.32,
        y: gy,
        z: pz + door.nz * 0.32,
        nx: door.nx,
        nz: door.nz,
        rotY,
      });
    }
  }
}

/** 复古红顶小邮筒（插着一封微露白角的信件） */
function buildMailbox(kit: Kit, x: number, y: number, z: number, rotY: number): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  kit.wood.add(rbox(0.075, 0.72, 0.075, 0.015), { m: at(T(0, 0.34, 0)), color: P.trimWhite });
  kit.metal.add(rbox(0.24, 0.22, 0.32, 0.03), { m: at(T(0, 0.76, 0.04)), color: '#d95b52' });
  kit.metal.add(cyl(0.12, 0.12, 0.32, 10), { m: at(T(0, 0.86, 0.04, Math.PI / 2, 0, 0)), color: '#d95b52' });
  // 微露出来的白色信封与红色收信小旗
  kit.canvas.add(rbox(0.14, 0.09, 0.02, 0.004), { m: at(T(0, 0.82, 0.21, 0.2, 0.1, 0)), color: '#fffaf0' });
  kit.metal.add(rbox(0.02, 0.14, 0.05, 0.005), { m: at(T(0.13, 0.88, 0.06)), color: '#f5cb5c' });
}

/** 家门口整整齐齐摆放的小黄雨靴 */
function buildRainBoots(kit: Kit, x: number, y: number, z: number, rotY: number): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  // 欢迎小地垫
  kit.canvas.add(rbox(0.46, 0.025, 0.28, 0.008), { m: at(T(0, 0.012, 0)), color: '#c98e62' });
  for (const [dx, col, sc] of [
    [-0.1, '#f4c84b', 1.0],
    [-0.01, '#f4c84b', 1.0],
    [0.09, '#f28fa2', 0.78],
    [0.16, '#f28fa2', 0.78],
  ] as [number, string, number][]) {
    kit.canvas.add(cyl(0.032 * sc, 0.03 * sc, 0.13 * sc, 7), { m: at(T(dx, 0.075 * sc, -0.02)), color: col });
    kit.canvas.add(rbox(0.058 * sc, 0.042 * sc, 0.1 * sc, 0.012), { m: at(T(dx, 0.03 * sc, 0.02)), color: col });
  }
}

/** 斜靠在居民楼窗下的复古花篮自行车 */
function buildVintageBicycle(kit: Kit, rng: Rng, x: number, y: number, z: number, rotY: number, col: BlockColor): void {
  const M0 = T(x, y, z, 0.14, rotY + Math.PI / 2, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  const bikeCol = rng.pick([col.shutter, '#5fa8a0', '#e06d5e', '#6f93b8']);
  const wheelR = 0.24;

  // 前后车轮（深色轮胎 + 浅木/金属轮毂）
  for (const wz of [-0.34, 0.34]) {
    kit.metal.add(cyl(wheelR, wheelR, 0.035, 12), {
      m: at(T(0, wheelR, wz, 0, 0, Math.PI / 2)),
      color: P.iron,
    });
    kit.metal.add(cyl(wheelR * 0.72, wheelR * 0.72, 0.04, 10), {
      m: at(T(0, wheelR, wz, 0, 0, Math.PI / 2)),
      color: P.trimWhite,
    });
  }
  // 车架横梁、斜梁与立管
  kit.metal.add(cyl(0.018, 0.018, 0.56, 6), { m: at(T(0, wheelR + 0.18, 0, Math.PI / 2 - 0.18, 0, 0)), color: bikeCol });
  kit.metal.add(cyl(0.018, 0.018, 0.42, 6), { m: at(T(0, wheelR + 0.12, -0.16, 0.32, 0, 0)), color: bikeCol });
  kit.metal.add(cyl(0.018, 0.018, 0.44, 6), { m: at(T(0, wheelR + 0.16, 0.28, -0.22, 0, 0)), color: bikeCol });
  // 棕色皮革车座 + 银色弯把
  kit.wood.add(rbox(0.09, 0.05, 0.18, 0.015), { m: at(T(0, wheelR + 0.34, -0.18)), color: P.woodDark });
  kit.metal.add(rbox(0.32, 0.03, 0.08, 0.01), { m: at(T(0, wheelR + 0.4, 0.25)), color: P.trimWhite });
  // 车头藤编花篮 + 鲜花
  kit.wood.add(rbox(0.18, 0.15, 0.16, 0.02), { m: at(T(0, wheelR + 0.32, 0.36)), color: P.woodLight });
  kit.flowers.add(sphere(0.085, 7, 5), {
    m: at(T(0, wheelR + 0.42, 0.36)),
    color: rng.pick([P.flowerPink, P.flowerYellow, P.flowerCoral]),
  });
}

/** 家门口的白木靠背长椅 + 摊开的早报与抱枕 */
function buildPorchBench(kit: Kit, x: number, y: number, z: number, rotY: number): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  const bw = 0.92;
  kit.wood.add(rbox(bw, 0.06, 0.38, 0.015), { m: at(T(0, 0.34, 0)), color: P.trimWhite });
  kit.wood.add(rbox(bw, 0.34, 0.055, 0.015), { m: at(T(0, 0.54, -0.16, -0.12, 0, 0)), color: P.trimWhite });
  for (const sx of [-bw * 0.42, bw * 0.42]) {
    kit.wood.add(rbox(0.06, 0.34, 0.34, 0.012), { m: at(T(sx, 0.17, 0)), color: P.wood });
    kit.wood.add(rbox(0.06, 0.05, 0.38, 0.012), { m: at(T(sx, 0.48, 0)), color: P.wood });
  }
  // 长椅上的靠枕与折叠报纸
  kit.canvas.add(rbox(0.22, 0.18, 0.09, 0.025), { m: at(T(-0.24, 0.45, -0.06, -0.2, 0.25, 0.1)), color: '#f29b88' });
  kit.canvas.add(rbox(0.22, 0.025, 0.16, 0.005), { m: at(T(0.18, 0.38, 0.02, 0, -0.3, 0)), color: '#fffaf0' });
}
