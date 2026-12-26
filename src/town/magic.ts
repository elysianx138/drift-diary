import * as THREE from 'three';
import { blob, cyl, rbox, sphere, taperTube, T, vary } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { Kit } from '../build/kit';
import { bistroChair, bistroTable, cup, stringLights, vase } from '../build/props';
import { pottedPlant } from '../build/parts';
import { alignToGround, PATH_STONES, slabGeometry } from '../build/stones';
import { stoneBox } from '../core/geo';
import { coastDistance } from '../world/terrain';
import { pathKindAt } from '../world/layout';
import type { Cell } from './grid';
import { FH, MAX_FLOORS, hash3, type BlockColor, type TownCtx } from './building';

// ---------------------------------------------------------------------------
// 第三步（后半部分）：建筑形态与空间魔法
//   1. 4 层独立单格高塔 → 海角灯塔（360° 观景回廊 + 玻璃灯笼室 + 发光灯头 + 红顶风向标）
//                        或 童话四面钟楼（四面发光圆钟盘 + 飞檐钟亭 + 悬吊铜钟 + 尖顶星芒）
//   2. 1 层薄荷色附属侧翼 / 花园房 → 透亮白木格玻璃阳光花房（玻璃斜顶天窗 + 落地花格窗 + 室内花艺桌）
//   3. 跨街暖光灯串与彩旗花环（两栋 2 层以上建筑隔街或夹巷相对时，二楼屋檐间自动拉起灯串与彩旗）
//   4. 围合小院魔法（被 2 面以上房屋围合的 L/U 型空地自动铺设石板汀步、花架下午茶座或石泉晒衣绳）
//   5. 临水木桩吊脚支柱 + 海边木栈桥码头与停泊摇桨小木船
// ---------------------------------------------------------------------------

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

let sunroomGlassMat: THREE.MeshStandardMaterial | null = null;
function getSunroomGlassMat(): THREE.MeshStandardMaterial {
  if (!sunroomGlassMat) {
    sunroomGlassMat = new THREE.MeshStandardMaterial({
      color: '#dff5fa',
      roughness: 0.14,
      metalness: 0.08,
      transparent: true,
      opacity: 0.3,
      emissive: new THREE.Color('#fff2cf'),
      emissiveIntensity: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }
  return sunroomGlassMat;
}

// ---------------------------------------------------------------------------
// 1. 4 层高塔：海角灯塔 vs 童话四面钟楼
// ---------------------------------------------------------------------------

/** 是否是 4 层单格塔楼（独立 4 层高塔，或多格建筑上拔地而起的 4 层单格塔尖） */
export function isTowerCell(v: number, cells: number[], ctx: TownCtx): boolean {
  const f = ctx.stack(v).length;
  if (f < MAX_FLOORS) return false;
  const cell = ctx.grid.cell(v);
  for (const w of cell.nbr) {
    if (w >= 0 && cells.includes(w) && ctx.stack(w).length === f) return false;
  }
  return true;
}

/** 贴近海岸线（离海岸 < 5.8 米）或顶层为雾蓝色（4）的 4 层塔楼作为「海角灯塔」；顶层为暖阳色（8）的四面钟楼始终为钟楼 */
export function isLighthouseTower(v: number, ctx: TownCtx): boolean {
  const cell = ctx.grid.cell(v);
  const st = ctx.stack(v);
  const topColor = st[st.length - 1] ?? 0;
  if (topColor === 8) return false;
  if (topColor === 4) return true;
  if (coastDistance(cell.x, cell.z) < 5.8) return true;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    if (ctx.ground(cell.x + Math.cos(a) * 4.5, cell.z + Math.sin(a) * 4.5) < 0.36) return true;
  }
  return false;
}

/** 钟楼第 4 层外墙中央的发光大圆钟盘（带金框、12 刻度与时针分针） */
export function buildClockFace(kit: Kit, x: number, y: number, z: number, rotY: number): void {
  const M0 = T(x, y, z, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => M0.clone().multiply(m);
  // 金色外框与微发光奶油钟面
  kit.metal.add(new THREE.TorusGeometry(0.46, 0.055, 8, 20), { m: at(T(0, 0, 0.045)), color: '#d8a648' });
  kit.bulb.add(cyl(0.44, 0.44, 0.05, 20), { m: at(T(0, 0, 0.025, Math.PI / 2, 0, 0)), color: '#fff8e4' });
  // 12 个整点刻度
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = 0.35;
    const major = i % 3 === 0;
    kit.metal.add(rbox(0.035, major ? 0.095 : 0.06, 0.03, 0.008), {
      m: at(T(Math.cos(a) * r, Math.sin(a) * r, 0.06, 0, 0, a - Math.PI / 2)),
      color: P.iron,
    });
  }
  // 时针（指向 10 点）与分针（指向 2 点）+ 中心铜帽
  kit.metal.add(rbox(0.045, 0.22, 0.03, 0.008), {
    m: at(T(-0.07, 0.05, 0.068, 0, 0, 0.95)),
    color: P.iron,
  });
  kit.metal.add(rbox(0.034, 0.31, 0.03, 0.008), {
    m: at(T(0.11, 0.07, 0.072, 0, 0, -0.95)),
    color: P.iron,
  });
  kit.metal.add(sphere(0.045, 7, 5), { m: at(T(0, 0, 0.08)), color: '#d8a648' });
}

/** 建造 4 层单格塔顶（海角灯塔 或 童话钟楼），返回塔尖高度 */
export function buildTowerCrown(kit: Kit, ctx: TownCtx, v: number, eaveY: number, col: BlockColor): number {
  const cell = ctx.grid.cell(v);
  const rng = new Rng(hash3(v, MAX_FLOORS, 501));
  const lighthouse = isLighthouseTower(v, ctx);
  const cx = cell.x;
  const cz = cell.z;
  const n = cell.cx.length;

  // 1. 挑出式观景回廊平台（沿对偶格轮廓外扩 0.28 米）+ 铁艺围栏
  const outPts: [number, number][] = [];
  let avgR = 0;
  for (let i = 0; i < n; i++) {
    const dx = cell.cx[i] - cx;
    const dz = cell.cz[i] - cz;
    const d = Math.hypot(dx, dz) || 1;
    avgR += d;
    const k = (d + 0.3) / d;
    outPts.push([cx + dx * k, cz + dz * k]);
  }
  avgR /= n;

  for (let i = 0; i < n; i++) {
    const [ax, az] = outPts[i];
    const [bx, bz] = outPts[(i + 1) % n];
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    const L = Math.hypot(bx - ax, bz - az);
    const rotY = Math.atan2(bx - ax, bz - az);
    // 平台边梁与托臂
    kit.stone.add(rbox(0.28, 0.16, L + 0.14, 0.03), {
      m: T(mx, eaveY + 0.04, mz, 0, rotY, 0),
      color: P.trimWhite,
    });
    // 回廊铁艺栏杆（顶栏 + 立柱）
    const railH = 0.56;
    kit.metal.add(rbox(0.04, 0.04, L + 0.04, 0.01), {
      m: T(mx, eaveY + 0.12 + railH, mz, 0, rotY, 0),
      color: P.iron,
    });
    const posts = Math.max(3, Math.round(L / 0.42));
    for (let p = 0; p <= posts; p++) {
      const t = p / posts;
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      kit.metal.add(cyl(0.016, 0.016, railH, 5), {
        m: T(px, eaveY + 0.12 + railH / 2, pz),
        color: P.iron,
      });
    }
  }
  // 平台中心圆盘封底
  kit.stone.add(cyl(avgR + 0.12, avgR + 0.04, 0.16, 12), {
    m: T(cx, eaveY + 0.04, cz),
    color: P.trimWhite,
  });

  if (lighthouse) {
    // ---------------- 海角灯塔：红白底座 + 八角玻璃灯笼室 + 巨型发光透镜 + 红铜圆穹顶与风向标 ----------------
    const rLantern = Math.min(1.05, avgR * 0.68);
    const hLantern = 1.45;
    const baseY = eaveY + 0.12;
    // 红白灯室下裙座
    kit.plaster.add(cyl(rLantern + 0.08, rLantern + 0.14, 0.36, 12), {
      m: T(cx, baseY + 0.18, cz),
      color: '#d85c4a',
    });
    // 透亮八角玻璃灯笼外罩 + 8 根铁艺竖框
    const glassY = baseY + 0.36 + hLantern / 2;
    const lanternGlass = new THREE.Mesh(new THREE.CylinderGeometry(rLantern, rLantern, hLantern, 12, 1, true), getSunroomGlassMat());
    lanternGlass.applyMatrix4(T(cx, glassY, cz));
    lanternGlass.renderOrder = 4;
    lanternGlass.name = 'lighthouse-glass';
    kit.extras.push(lanternGlass);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      kit.metal.add(cyl(0.024, 0.024, hLantern + 0.06, 6), {
        m: T(cx + Math.cos(a) * rLantern, glassY, cz + Math.sin(a) * rLantern),
        color: P.iron,
      });
    }
    // 灯室中央：多层发光菲涅尔金色灯芯 + 十字光芒环 + 远射暖光
    kit.bulb.add(cyl(rLantern * 0.48, rLantern * 0.48, hLantern * 0.68, 14), {
      m: T(cx, glassY, cz),
      color: '#ffe588',
    });
    kit.bulb.add(sphere(rLantern * 0.56, 12, 10), {
      m: T(cx, glassY, cz),
      color: '#fff3b8',
    });
    kit.lights.push({ pos: V(cx, glassY + 0.1, cz), color: '#ffe08a', intensity: 2.9, distance: 22 });

    // 珊瑚红圆拱顶盖 + 避雷针与金色海鸥风向标
    const domeY = baseY + 0.36 + hLantern;
    kit.roof.add(cyl(rLantern + 0.18, rLantern + 0.22, 0.1, 14), {
      m: T(cx, domeY + 0.04, cz),
      color: '#d85c4a',
    });
    kit.roof.add(sphere(rLantern + 0.12, 14, 10), {
      m: T(cx, domeY + 0.06, cz, 0, 0, 0, 1, 0.68, 1),
      color: '#d85c4a',
    });
    const spireBase = domeY + (rLantern + 0.12) * 0.68;
    kit.metal.add(cyl(0.02, 0.05, 0.95, 6), { m: T(cx, spireBase + 0.45, cz), color: '#d8a648' });
    kit.bulb.add(sphere(0.11, 8, 6), { m: T(cx, spireBase + 0.95, cz), color: '#ffe588' });
    // 风向标横杆
    kit.metal.add(rbox(0.68, 0.035, 0.02, 0.008), { m: T(cx, spireBase + 0.72, cz, 0, rng.range(0, Math.PI), 0), color: '#d8a648' });
    return spireBase + 1.05;
  }

  // ---------------- 童话四面钟楼：四柱飞檐钟亭 + 悬吊金色大铜钟 + 高耸尖顶与星芒 ----------------
  const belfryR = Math.min(0.95, avgR * 0.62);
  const belfryH = 1.32;
  const baseY = eaveY + 0.12;
  // 钟亭基座与四根白木立柱
  kit.stone.add(rbox(belfryR * 2.1, 0.2, belfryR * 2.1, 0.04), {
    m: T(cx, baseY + 0.1, cz),
    color: P.trimWhite,
  });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      kit.wood.add(rbox(0.13, belfryH, 0.13, 0.025), {
        m: T(cx + sx * belfryR * 0.78, baseY + 0.2 + belfryH / 2, cz + sz * belfryR * 0.78),
        color: P.trimWhite,
      });
    }
  }
  // 钟亭中央悬吊金色大铜钟 + 夜里温暖钟亭灯光
  const bellY = baseY + 0.2 + belfryH * 0.56;
  kit.metal.add(cyl(0.18, 0.38, 0.46, 14), { m: T(cx, bellY, cz), color: '#dfa842' });
  kit.metal.add(new THREE.TorusGeometry(0.38, 0.045, 7, 14), { m: T(cx, bellY - 0.22, cz, Math.PI / 2, 0, 0), color: '#c98e2e' });
  kit.bulb.add(sphere(0.11, 8, 6), { m: T(cx, bellY - 0.28, cz), color: '#ffe588' });
  kit.lights.push({ pos: V(cx, bellY, cz), color: P.lampGlow, intensity: 2.1, distance: 15 });

  // 高耸八角尖顶（Witch-hat Spire）+ 顶部发光星芒
  const roofBase = baseY + 0.2 + belfryH;
  const spireH = 1.95;
  kit.roof.add(cyl(0.04, belfryR * 1.38, spireH, 8), {
    m: T(cx, roofBase + spireH / 2, cz, 0, Math.PI / 8, 0),
    color: col.roof,
  });
  kit.metal.add(cyl(0.02, 0.045, 0.65, 6), { m: T(cx, roofBase + spireH + 0.3, cz), color: '#d8a648' });
  kit.bulb.add(sphere(0.13, 8, 6), {
    m: T(cx, roofBase + spireH + 0.66, cz, 0, 0, Math.PI / 4, 1.25, 1.25, 0.6),
    color: '#ffe588',
  });
  return roofBase + spireH + 0.78;
}

// ---------------------------------------------------------------------------
// 2. 薄荷玻璃阳光花房（1 层薄荷色侧翼 / 花园花房）
// ---------------------------------------------------------------------------

/** 判断格子 v 是否应建造成「薄荷玻璃阳光花房」：1 层、薄荷色（2），且是多格建筑的侧翼或非临街店铺的独立花园房 */
export function isSunroomCell(v: number, cells: number[], ctx: TownCtx, doorV: number | null, hasShop: boolean): boolean {
  const st = ctx.stack(v);
  if (st.length !== 1) return false;
  if (st[0] === 9) return true;
  if (st[0] !== 2) return false;
  if (cells.length >= 2) return !(hasShop && doorV === v);
  return !hasShop;
}

/** 玻璃阳光花房的一面落地白木格玻璃墙（取代普通灰泥实墙） */
export function buildSunroomWall(
  kit: Kit,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  base: number,
  nrm: THREE.Vector3,
  isDoor: boolean,
): void {
  const L = Math.hypot(bx - ax, bz - az);
  const mx = (ax + bx) / 2;
  const mz = (az + bz) / 2;
  const rotY = Math.atan2(nrm.x, nrm.z);
  const kneeH = 0.56;
  const topY = base + FH;

  // 下半部薄荷色矮胸墙 + 白木压顶窗台
  const tx = (bx - ax) / L;
  const tz = (bz - az) / L;
  kit.plaster.add(rbox(L, kneeH, 0.14, 0.02), {
    m: T(mx - nrm.x * 0.02, base + kneeH / 2, mz - nrm.z * 0.02, 0, rotY, 0),
    color: P.plasterMint,
  });
  kit.wood.add(rbox(L + 0.08, 0.08, 0.22, 0.02), {
    m: T(mx + nrm.x * 0.02, base + kneeH, mz + nrm.z * 0.02, 0, rotY, 0),
    color: P.trimWhite,
  });
  kit.wood.add(rbox(L + 0.1, 0.11, 0.22, 0.02), {
    m: T(mx + nrm.x * 0.02, topY - 0.05, mz + nrm.z * 0.02, 0, rotY, 0),
    color: P.trimWhite,
  });

  // 如果这面墙上有门，只在两侧留白木立柱；否则整面墙做成通透白木格落地玻璃窗
  const glassH = FH - kneeH - 0.08;
  const glassY = base + kneeH + glassH / 2;
  const cols = Math.max(2, Math.round(L / 0.85));
  for (let i = 0; i <= cols; i++) {
    const t = i / cols;
    if (isDoor && t > 0.25 && t < 0.75) continue;
    const px = ax + tx * (L * t) + nrm.x * 0.02;
    const pz = az + tz * (L * t) + nrm.z * 0.02;
    kit.wood.add(rbox(0.075, glassH + 0.06, 0.12, 0.015), {
      m: T(px, glassY, pz, 0, rotY, 0),
      color: P.trimWhite,
    });
  }
  if (!isDoor) {
    // 横向纤细白木窗棂
    kit.wood.add(rbox(L - 0.04, 0.045, 0.09, 0.01), {
      m: T(mx + nrm.x * 0.02, glassY + 0.18, mz + nrm.z * 0.02, 0, rotY, 0),
      color: P.trimWhite,
    });
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(0.4, L - 0.12), glassH - 0.04), getSunroomGlassMat());
    pane.applyMatrix4(T(mx + nrm.x * 0.03, glassY, mz + nrm.z * 0.03, 0, rotY, 0));
    pane.renderOrder = 4;
    pane.name = 'sunroom-glass';
    kit.extras.push(pane);
  }
}

/** 玻璃阳光花房的室内微缩植物园 + 白木格玻璃天窗斜顶，返回屋顶中心高度 */
export function buildSunroomCell(kit: Kit, cell: Cell, y0: number, rng: Rng): number {
  const cx = cell.x;
  const cz = cell.z;
  const eaveY = y0 + FH;
  const apexY = eaveY + 1.15;
  const n = cell.cx.length;

  // 1. 室内木地板 + 中央花艺木桌 + 满满的热带绿植与鲜花盆栽（透过玻璃四面可见！）
  kit.wood.add(cyl(1.45, 1.45, 0.08, 10), { m: T(cx, y0 + 0.04, cz), color: P.woodLight });
  // 中央花艺长桌
  kit.wood.add(rbox(1.25, 0.07, 0.72, 0.016), { m: T(cx, y0 + 0.74, cz, 0, 0.25, 0), color: P.wood });
  for (const sx of [-0.5, 0.5]) {
    for (const sz of [-0.26, 0.26]) {
      kit.wood.add(cyl(0.035, 0.03, 0.72, 5), { m: T(cx + sx, y0 + 0.37, cz + sz), color: P.woodDark });
    }
  }
  const bloomCols = [P.flowerPink, P.flowerYellow, P.flowerLavender, P.flowerRose, P.flowerCoral, '#fffaf2'];
  // 桌上 3 盆高低错落的鲜花与角落 4 株大绿植
  for (const [dx, dz, sc] of [
    [-0.36, 0.04, 1.0],
    [0.0, -0.05, 1.25],
    [0.36, 0.06, 0.95],
  ] as [number, number, number][]) {
    kit.wood.add(cyl(0.12 * sc, 0.09 * sc, 0.22 * sc, 8), { m: T(cx + dx, y0 + 0.77 + 0.11 * sc, cz + dz), color: P.terracottaPot });
    kit.leaves.add(blob(0.18 * sc, { detail: 1, amp: 0.28, freq: 3, seed: rng.range(0, 99) }), {
      m: T(cx + dx, y0 + 0.77 + 0.28 * sc, cz + dz),
      color: vary(P.leaf2, rng, 0.04, 0.04, 0),
    });
    for (let f = 0; f < 4; f++) {
      kit.flowers.add(sphere(0.065 * sc, 7, 5), {
        m: T(cx + dx + rng.jitter(0.1), y0 + 0.77 + 0.36 * sc + rng.range(0, 0.08), cz + dz + rng.jitter(0.1)),
        color: rng.pick(bloomCols),
      });
    }
  }
  for (let i = 0; i < n; i++) {
    const px = cx + (cell.cx[i] - cx) * 0.58;
    const pz = cz + (cell.cz[i] - cz) * 0.58;
    kit.wood.add(cyl(0.18, 0.14, 0.32, 8), { m: T(px, y0 + 0.18, pz), color: i % 2 === 0 ? P.terracottaPot : '#b8c8cc' });
    kit.leaves.add(blob(0.28, { detail: 1, amp: 0.32, freq: 3, seed: rng.range(0, 99) }), {
      m: T(px, y0 + 0.52, pz),
      color: vary(rng.pick([P.leaf1, P.leaf2, P.leaf3]), rng, 0.04, 0.04, 0),
    });
    for (let f = 0; f < 3; f++) {
      kit.flowers.add(sphere(0.075, 7, 5), {
        m: T(px + rng.jitter(0.14), y0 + 0.68 + rng.range(0, 0.12), pz + rng.jitter(0.14)),
        color: rng.pick(bloomCols),
      });
    }
  }
  // 花房顶部垂下的暖光球形吊灯
  kit.metal.add(cyl(0.012, 0.012, 0.45, 5), { m: T(cx, apexY - 0.25, cz), color: P.iron });
  kit.bulb.add(sphere(0.11, 10, 8), { m: T(cx, apexY - 0.5, cz), color: P.lampGlow });
  kit.lights.push({ pos: V(cx, y0 + 1.5, cz), color: P.lampGlow, intensity: 1.55, distance: 8.5 });

  // 2. 白木格金字塔玻璃天窗屋顶 + 屋檐花藤
  const pos: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = cell.cx[i] + (cell.cx[i] - cx) * 0.04;
    const az = cell.cz[i] + (cell.cz[i] - cz) * 0.04;
    const bx = cell.cx[j] + (cell.cx[j] - cx) * 0.04;
    const bz = cell.cz[j] + (cell.cz[j] - cz) * 0.04;
    // 斜梁与中肋
    kit.wood.add(
      taperTube([V(ax, eaveY, az), V((ax + cx) / 2, (eaveY + apexY) / 2 + 0.02, (az + cz) / 2), V(cx, apexY, cz)], () => 0.045, 5, 6, false),
      { color: P.trimWhite },
    );
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    kit.wood.add(
      taperTube([V(mx, eaveY, mz), V(cx, apexY, cz)], () => 0.032, 5, 4, false),
      { color: P.trimWhite },
    );
    pos.push(ax, eaveY, az, bx, eaveY, bz, cx, apexY, cz);
    // 檐角垂花
    if (rng.chance(0.85)) {
      kit.leaves.add(blob(0.18, { detail: 1, amp: 0.28, freq: 3, seed: rng.range(0, 99) }), {
        m: T(mx, eaveY + 0.04, mz),
        color: P.leaf2,
        attrs: { wind: 0.14 },
      });
      kit.flowers.add(sphere(0.08, 7, 5), {
        m: T(mx + rng.jitter(0.08), eaveY + 0.1, mz + rng.jitter(0.08)),
        color: rng.pick(bloomCols),
      });
    }
  }
  const skyGeo = new THREE.BufferGeometry();
  skyGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  skyGeo.computeVertexNormals();
  const skyMesh = new THREE.Mesh(skyGeo, getSunroomGlassMat());
  skyMesh.renderOrder = 4;
  skyMesh.name = 'sunroom-skylight';
  kit.extras.push(skyMesh);

  // 玻璃屋顶顶尖白木雕花宝顶
  kit.wood.add(cyl(0.03, 0.12, 0.24, 8), { m: T(cx, apexY + 0.1, cz), color: P.trimWhite });
  kit.wood.add(sphere(0.08, 8, 6), { m: T(cx, apexY + 0.24, cz), color: P.trimWhite });
  return apexY + 0.28;
}

// ---------------------------------------------------------------------------
// 3. 跨街暖光灯串、彩色三角旗与「窄巷锻铁石柱玫瑰花拱门」（邻接空间魔法）
// ---------------------------------------------------------------------------

/** 在两栋隔小路相对的房屋之间架起一座「微缩锻铁石柱玫瑰花藤拱门 + 拱心暖光吊灯」 */
export function buildAlleyFlowerArch(
  kit: Kit,
  rng: Rng,
  mx: number,
  mz: number,
  ux: number,
  uz: number,
  gLeft: number,
  gRight: number,
  spanHalf: number,
): void {
  // 局部 +X 沿 (ux, 0, uz) 横跨小路，局部 +Z 沿 (-uz, 0, ux) 顺着小路走向（右手正交基 det = +1）
  const rotY = Math.atan2(-uz, ux);
  const baseY = Math.min(gLeft, gRight);
  const M0 = T(mx, baseY, mz, 0, rotY, 0);
  const at = (m: THREE.Matrix4) => M0.clone().multiply(m);

  const pedH = 0.46;
  const postTop = 1.98;
  const apexY = 2.68;
  const zOff = 0.11;
  const bloomCols = [P.flowerPink, P.flowerCoral, P.flowerRose, '#fffaf2', P.flowerLavender];

  // 1. 两侧青石倒角柱础墩座 + 双排纤细锻铁立柱与横格花架
  for (const s of [-1, 1]) {
    const x = s * spanHalf;
    const drop = s < 0 ? gLeft - baseY : gRight - baseY;
    const ph = pedH + Math.max(0, drop);
    kit.stone.add(rbox(0.30, ph + 0.12, 0.32, 0.032), {
      m: at(T(x, (ph - 0.12) / 2, 0)),
      color: P.stoneWarm,
    });
    kit.stone.add(rbox(0.36, 0.075, 0.38, 0.022), {
      m: at(T(x, ph + 0.02, 0)),
      color: '#dfd6c7',
    });

    const pH = postTop - ph;
    for (const tz of [-zOff, zOff]) {
      kit.metal.add(cyl(0.024, 0.028, pH, 7), {
        m: at(T(x, ph + 0.05 + pH / 2, tz)),
        color: P.iron,
      });
    }
    for (let r = 0; r < 4; r++) {
      const ry = ph + 0.28 + r * ((pH - 0.36) / 3);
      kit.metal.add(rbox(0.024, 0.024, zOff * 2 + 0.03, 0.006), {
        m: at(T(x, ry, 0)),
        color: P.iron,
      });
    }
  }

  // 2. 双肋圆弧锻铁拱圈 + 拱顶横向花格撑杆
  const archSegs = 12;
  for (const tz of [-zOff, zOff]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= archSegs; i++) {
      const a = Math.PI - (i / archSegs) * Math.PI;
      const ax = Math.cos(a) * spanHalf;
      const ay = postTop + Math.sin(a) * (apexY - postTop);
      pts.push(V(ax, ay, tz).applyMatrix4(M0));
    }
    kit.metal.add(taperTube(pts, () => 0.026, 6, 12), { color: P.iron });
  }
  for (let i = 1; i < archSegs; i++) {
    const a = Math.PI - (i / archSegs) * Math.PI;
    const ax = Math.cos(a) * spanHalf;
    const ay = postTop + Math.sin(a) * (apexY - postTop);
    kit.metal.add(rbox(0.024, 0.024, zOff * 2 + 0.04, 0.006), {
      m: at(T(ax, ay, 0)),
      color: P.iron,
    });
  }

  // 3. 攀爬而上的繁茂绿藤与多层立体玫瑰花簇
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const a = Math.PI * (1 - t);
    const fx = Math.cos(a) * (spanHalf + 0.03);
    const fy = postTop - 0.15 + Math.sin(a) * (apexY - postTop + 0.2);
    const fz = rng.jitter(zOff * 0.9);
    kit.leaves.add(blob(rng.range(0.14, 0.21), { detail: 1, amp: 0.28, freq: 3, seed: rng.range(0, 99) }), {
      m: at(T(fx, fy, fz)),
      color: vary(rng.pick([P.leaf1, P.leaf2, P.leaf3]), rng, 0.04, 0.04, 0),
      attrs: { wind: 0.16 },
    });
    if (i % 2 === 0 || rng.chance(0.55)) {
      for (let b = 0; b < 2; b++) {
        kit.flowers.add(sphere(rng.range(0.052, 0.078), 7, 5), {
          m: at(T(fx + rng.jitter(0.09), fy + 0.05 + rng.jitter(0.07), fz + rng.jitter(0.09))),
          color: rng.pick(bloomCols),
        });
      }
    }
  }
  // 两侧柱身攀缘绿藤
  for (const s of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const ly = pedH + 0.24 + k * 0.36;
      kit.leaves.add(blob(0.13, { detail: 1, amp: 0.26, freq: 3, seed: rng.range(0, 99) }), {
        m: at(T(s * (spanHalf + 0.04), ly, rng.jitter(0.08))),
        color: vary(P.leaf2, rng, 0.04, 0.04, 0),
        attrs: { wind: 0.12 },
      });
      if (k % 2 === 1) {
        kit.flowers.add(sphere(0.055, 7, 5), {
          m: at(T(s * (spanHalf + 0.08), ly + 0.04, rng.jitter(0.08))),
          color: rng.pick(bloomCols),
        });
      }
    }
  }

  // 4. 拱心垂挂锻铁暖光小提灯
  kit.metal.add(cyl(0.012, 0.012, 0.22, 5), { m: at(T(0, apexY - 0.11, 0)), color: P.iron });
  kit.metal.add(cyl(0.02, 0.095, 0.08, 7), { m: at(T(0, apexY - 0.22, 0)), color: P.iron });
  kit.bulb.add(sphere(0.072, 8, 6), { m: at(T(0, apexY - 0.29, 0)), color: P.lampGlow });
  const lightWorld = V(0, apexY - 0.32, 0).applyMatrix4(M0);
  kit.lights.push({ pos: lightWorld, color: P.lampGlow, intensity: 1.35, distance: 7.5 });
}

/** 判断对偶格 cm 的第 e 条边在 cm 对面最正对（法线最反向且不相邻）的那条边编号 */
function oppositeCellEdge(cm: Cell, e: number): number {
  const n = cm.nbr.length;
  let best = -1;
  let bestDot = -0.52;
  for (let j = 0; j < n; j++) {
    if (j === e || (j + 1) % n === e || (e + 1) % n === j) continue;
    const dot = cm.nx[e] * cm.nx[j] + cm.nz[e] * cm.nz[j];
    if (dot < bestDot) {
      bestDot = dot;
      best = j;
    }
  }
  return best;
}

/** 校验拱门石墩中心 (px, pz) 是否与房屋 cell 在 edgeIdx 边上可能生成的任何门、台阶、门头雨棚及商铺遮阳棚保持充足纯几何净距 */
function pierClearsWallDoors(cell: Cell, edgeIdx: number, px: number, pz: number): boolean {
  const n = cell.cx.length;
  const j = (edgeIdx + 1) % n;
  const ax = cell.cx[edgeIdx];
  const az = cell.cz[edgeIdx];
  const bx = cell.cx[j];
  const bz = cell.cz[j];
  const nx = cell.nx[edgeIdx];
  const nz = cell.nz[edgeIdx];
  const outD = (px - ax) * nx + (pz - az) * nz;
  // 石墩半宽 0.18m，距外墙至少留 0.20m，防止切入灰泥墙或转角隅石
  if (outD < 0.2) return false;
  const L = Math.hypot(bx - ax, bz - az);
  if (L < 1.7) return true;
  // 任何可开店宽墙（L >= 2.6，无论单层商铺或双层/多格冰淇淋店/书店）遮阳棚范围为 s ∈ [0.20, L - 0.20]、外探 0.95m；
  // 纯几何避让使选举仅依赖层数而不依赖色块编号，严格兼容同层数换色与阳光花房改造
  if (L >= 2.6 && outD < 1.12) {
    const s = ((px - ax) * (bx - ax) + (pz - az) * (bz - az)) / L;
    if (s > 0.19 && s < L - 0.19) return false;
  }
  const doorTs = L >= 3.3 ? [0.3, 0.32, 0.5] : L >= 3.0 ? [0.3, 0.5] : [0.5];
  for (const t of doorTs) {
    const dx = ax + (bx - ax) * t;
    const dz = az + (bz - az) * t;
    const rx = px - dx;
    const rz = pz - dz;
    const lz = rx * nx + rz * nz;
    const lx = Math.abs(rx * nz - rz * nx);
    // 台阶宽 1.6m（半宽 0.80m）、探出至 0.85m；要求纵向或外向至少留出 >= 0.27m 净空（大于石墩半宽 0.18m）
    const qx = lx - 0.82;
    const qz = Math.abs(lz - 0.42) - 0.42;
    const boxDist = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
    if (boxDist < 0.27) return false;
  }
  return true;
}

interface ElectedArch {
  v: number;
  w: number;
  archX: number;
  archZ: number;
  ux: number;
  uz: number;
  gL: number;
  gR: number;
  spanHalf: number;
  score: number;
}

/**
 * 为路格 midCell 在全镇范围内唯一、确定性地选举至多一对正对花巷拱门（杜绝 4/5/6 边形路格双对边 X 交叉重叠，且严格独立于盖房顺序）。
 */
function electArchForMidCell(ctx: TownCtx, midCell: number): ElectedArch | null {
  ctx.probe?.(midCell);
  if (ctx.stack(midCell).length > 0) return null;
  const cm = ctx.grid.cell(midCell);
  const rkCenter = pathKindAt(cm.x, cm.z);
  if (rkCenter === 'modern' || rkCenter === 'rail') return null;

  const n = cm.nbr.length;
  for (const u of cm.nbr) {
    if (u >= 0) ctx.probe?.(u);
  }

  let best: ElectedArch | null = null;
  for (let i = 0; i < n; i++) {
    const opp = oppositeCellEdge(cm, i);
    if (opp <= i || oppositeCellEdge(cm, opp) !== i) continue;
    const uA = cm.nbr[i];
    const uB = cm.nbr[opp];
    if (uA < 0 || uB < 0) continue;
    const v = Math.min(uA, uB);
    const w = Math.max(uA, uB);
    const iv = uA < uB ? i : opp;
    const iw = uA < uB ? opp : i;
    const cv = ctx.grid.cell(v);
    const cw = ctx.grid.cell(w);
    if (cv.nbr.includes(w)) continue;
    const fv = ctx.stack(v).length;
    const fw = ctx.stack(w).length;
    if (fv < 1 || fw < 1) continue;
    const dist = Math.hypot(cw.x - cv.x, cw.z - cv.z);
    if (dist < 4.2 || dist > 7.5) continue;
    if (!(fv === 1 || fw === 1 || hash3(v, w, 313) % 3 === 0)) continue;

    const evOnV = cv.nbr.indexOf(midCell);
    const ewOnW = cw.nbr.indexOf(midCell);
    if (evOnV < 0 || ewOnW < 0) continue;

    const iv2 = (iv + 1) % n;
    const iw2 = (iw + 1) % n;
    const avx = cm.cx[iv];
    const avz = cm.cz[iv];
    const bvx = cm.cx[iv2];
    const bvz = cm.cz[iv2];
    // 对边沿巷道同向对齐：cm 的 iv 边从 av -> bv，对边 iw 反向，故取 bw -> aw 与 av -> bv 对齐
    let awx = cm.cx[iw2];
    let awz = cm.cz[iw2];
    let bwx = cm.cx[iw];
    let bwz = cm.cz[iw];
    if ((bvx - avx) * (bwx - awx) + (bvz - avz) * (bwz - awz) < 0) {
      const tx = awx;
      const tz = awz;
      awx = bwx;
      awz = bwz;
      bwx = tx;
      bwz = tz;
    }

    // 优先立在窄巷入口端头（避开墙中门廊踏步与 [0.20, L-0.20] 商铺雨棚并自然框景巷口），若两侧无门也可立于巷中
    const uOrder =
      (hash3(v, w, 509) & 1) === 0
        ? [0.06, 0.04, -0.03, -0.08, 0.94, 0.96, 1.03, 1.08, 0.5]
        : [0.94, 0.96, 1.03, 1.08, 0.06, 0.04, -0.03, -0.08, 0.5];
    for (const um of uOrder) {
      const pvx = avx + (bvx - avx) * um;
      const pvz = avz + (bvz - avz) * um;
      const pwx = awx + (bwx - awx) * um;
      const pwz = awz + (bwz - awz) * um;
      const wallSpan = Math.hypot(pwx - pvx, pwz - pvz);
      if (wallSpan < 2.24) continue;
      const archX = (pvx + pwx) * 0.5;
      const archZ = (pvz + pwz) * 0.5;
      const archPathD = ctx.pathDistance(archX, archZ);
      if (archPathD > 0.92) continue;
      const rkArch = pathKindAt(archX, archZ);
      if (rkArch === 'modern' || rkArch === 'rail') continue;

      const ux = (pwx - pvx) / wallSpan;
      const uz = (pwz - pvz) / wallSpan;
      const spanHalf = Math.min(1.28, wallSpan * 0.5 - 0.25);
      if (spanHalf < 0.87) continue;
      const lx = archX - ux * spanHalf;
      const lz = archZ - uz * spanHalf;
      const rx = archX + ux * spanHalf;
      const rz = archZ + uz * spanHalf;

      if (!pierClearsWallDoors(cv, evOnV, lx, lz)) continue;
      if (!pierClearsWallDoors(cw, ewOnW, rx, rz)) continue;
      if (!ctx.free(lx, lz) || !ctx.free(rx, rz)) continue;
      const gL = ctx.ground(lx, lz);
      const gR = ctx.ground(rx, rz);
      if (gL < 0.52 || gR < 0.52 || Math.abs(gL - gR) > 0.55) continue;

      const score = ctx.pathDistance(pvx, pvz) + ctx.pathDistance(pwx, pwz) - 2 * archPathD;
      if (!best || score > best.score + 1e-6 || (Math.abs(score - best.score) <= 1e-6 && v < best.v)) {
        best = { v, w, archX, archZ, ux, uz, gL, gR, spanHalf, score };
      }
      break;
    }
  }
  return best;
}

export function buildCrossStreetMagic(kit: Kit, ctx: TownCtx, cells: number[], y0: number): void {
  const ownSet = new Set(cells);
  const flagCols = ['#f7aec8', '#a8e3c7', '#ffe88e', '#9dc8f0', '#ffb899'];
  const bloomCols = [P.flowerPink, P.flowerYellow, P.flowerLavender, P.flowerRose, '#fffaf2'];
  const connectedOther = new Set<number>();
  const archMidCells = new Set<number>();

  for (const v of cells) {
    const fv = ctx.stack(v).length;
    if (fv < 1) continue;
    const cv = ctx.grid.cell(v);
    // 1. 窄巷玫瑰花藤拱门：扫描与 v 直接相邻的路格 midCell，全镇唯一选举正对拱门对
    for (const midCell of cv.nbr) {
      if (midCell < 0 || archMidCells.has(midCell)) continue;
      const cm = ctx.grid.cell(midCell);
      if (ctx.pathDistance(cm.x, cm.z) > 1.25) continue;
      const iv = cm.nbr.indexOf(v);
      if (iv < 0) continue;
      const opp = oppositeCellEdge(cm, iv);
      if (opp < 0 || oppositeCellEdge(cm, opp) !== iv) continue;
      const w = cm.nbr[opp];
      if (w < 0 || v >= w || cv.nbr.includes(w)) continue;
      archMidCells.add(midCell);
      const elected = electArchForMidCell(ctx, midCell);
      if (elected && ownSet.has(elected.v)) {
        buildAlleyFlowerArch(
          kit,
          new Rng(hash3(elected.v, elected.w, 617)),
          elected.archX,
          elected.archZ,
          elected.ux,
          elected.uz,
          elected.gL,
          elected.gR,
          elected.spanHalf,
        );
      }
    }

    // 2. 二楼以上跨街暖光灯串与马卡龙三角彩旗（仅由 v < w 的一侧负责探查与生成，避免对侧冗余重算）
    const nearby = ctx.grid.near(cv.x, cv.z, 8.2);
    for (const w of nearby) {
      if (w <= v || ownSet.has(w) || cv.nbr.includes(w)) continue;
      const cw = ctx.grid.cell(w);
      const dist = Math.hypot(cw.x - cv.x, cw.z - cv.z);
      if (dist < 4.2 || dist > 8.2) continue;
      const mx = (cv.x + cw.x) / 2;
      const mz = (cv.z + cw.z) / 2;
      const midPathD = ctx.pathDistance(mx, mz);
      // 只有中间确实隔着一条小路时才探查对街格子（避免无路空地上盖房触发 9 米内所有邻居重算！）
      if (midPathD > 1.85) continue;
      if (fv < 2) continue;
      ctx.probe?.(w);
      const fw = ctx.stack(w).length;
      if (fw < 2 || connectedOther.has(w)) continue;

      const midCell = ctx.grid.at(mx, mz);
      if (midCell >= 0 && midCell !== v && midCell !== w) {
        ctx.probe?.(midCell);
        if (ctx.stack(midCell).length > 0) continue;
      }

      const dx = (cw.x - cv.x) / dist;
      const dz = (cw.z - cv.z) / dist;
      connectedOther.add(w);
      // 两端锚在各自朝向街面的二楼檐口附近
      const rV = 1.65;
      const rW = 1.65;
      const ax = cv.x + dx * rV;
      const az = cv.z + dz * rV;
      const bx = cw.x - dx * rW;
      const bz = cw.z - dz * rW;
      const ay = y0 + Math.min(2, fv) * FH - 0.22;
      const by = ctx.ground(cw.x, cw.z) + 0.3 + Math.min(2, fw) * FH - 0.22;
      const sag = Math.min(0.65, dist * 0.085);

      const pA = V(ax, ay, az);
      const pB = V(bx, by, bz);
      stringLights(kit, pA, pB, sag, 0.52);

      // 沿悬链线挂一排马卡龙三角小彩旗 + 中央空中花球与柔和街灯
      const rng = new Rng(hash3(v, w, 881));
      const rotY = Math.atan2(bz - az, -(bx - ax));
      const count = Math.max(5, Math.floor((dist - 2.6) / 0.65));
      for (let i = 1; i < count; i++) {
        const t = i / count;
        const px = ax + (bx - ax) * t;
        const pz = az + (bz - az) * t;
        const py = ay + (by - ay) * t - Math.sin(t * Math.PI) * sag;
        if (i === Math.floor(count / 2)) {
          // 街道正中央挂一簇空中鲜花吊球
          kit.leaves.add(blob(0.19, { detail: 1, amp: 0.25, freq: 3, seed: rng.range(0, 99) }), {
            m: T(px, py - 0.1, pz),
            color: P.leaf2,
            attrs: { wind: 0.2 },
          });
          for (let f = 0; f < 5; f++) {
            kit.flowers.add(sphere(0.075, 7, 5), {
              m: T(px + rng.jitter(0.11), py - 0.1 + rng.jitter(0.09), pz + rng.jitter(0.11)),
              color: rng.pick(bloomCols),
            });
          }
        } else {
          const tri = new THREE.Shape();
          tri.moveTo(-0.14, 0);
          tri.lineTo(0.14, 0);
          tri.lineTo(0, -0.25);
          tri.closePath();
          kit.canvas.add(new THREE.ShapeGeometry(tri), {
            m: T(px, py - 0.02, pz, 0, rotY, 0),
            color: flagCols[i % flagCols.length],
          });
        }
      }
      kit.lights.push({
        pos: V(mx, (ay + by) / 2 - sag - 0.2, mz),
        color: P.lampGlow,
        intensity: 1.45,
        distance: 9.0,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// 4. 围合小院魔法（L 型 / U 型 / 四合院空地 → 石板汀步 + 花架下午茶座 或 许愿泉晒衣绳）
// ---------------------------------------------------------------------------

export function buildCourtyardMagic(
  kit: Kit,
  ctx: TownCtx,
  cells: number[],
  props: [number, number, number][],
): void {
  if (cells.length < 2) return;
  const ownSet = new Set(cells);
  const nbrCounts = new Map<number, number>();
  for (const v of cells) {
    const c = ctx.grid.cell(v);
    for (const w of c.nbr) {
      if (w >= 0 && !ownSet.has(w)) nbrCounts.set(w, (nbrCounts.get(w) ?? 0) + 1);
    }
  }

  for (const [w, ownCount] of nbrCounts) {
    // 至少被本栋建筑 2 面墙围合（L 型转角院、U 型三合院或四合天井），不会跨空地误触发邻居重算
    if (ownCount < 2) continue;
    ctx.probe?.(w);
    if (ctx.stack(w).length > 0) continue;
    const cw = ctx.grid.cell(w);
    const g = ctx.ground(cw.x, cw.z);
    if (g < 0.58) continue;
    if (ctx.pathDistance(cw.x, cw.z) < 0.75) continue;
    if (!ctx.free(cw.x, cw.z)) continue;
    // 避开已经摆放了店铺外摆桌椅的位置
    if (props.some(([px, pz, pr]) => Math.hypot(px - cw.x, pz - cw.z) < pr + 1.25)) continue;

    const rng = new Rng(hash3(w, ownCount, 919));
    const cx = cw.x;
    const cz = cw.z;

    const bloomCols = [P.flowerPink, P.flowerYellow, P.flowerLavender, P.flowerRose, P.flowerCoral, '#fffaf2'];

    // 1. 嵌缝青石圆盘庭院露台（Inlaid Stone Courtyard Terrace Medallion）+ 放射倒角路缘石 + 环形汀步
    // 沿露台外周采样地形高度：若周圈跌入水面或陡坎过大则跳过；否则将青石台基与每块路缘石底部深深扎入局部最低土层之下，杜绝坡地悬空
    const patioR = 1.16;
    let gMinPerim = g;
    let gMaxPerim = g;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const gh = ctx.ground(cx + Math.cos(a) * (patioR + 0.12), cz + Math.sin(a) * (patioR + 0.12));
      gMinPerim = Math.min(gMinPerim, gh);
      gMaxPerim = Math.max(gMaxPerim, gh);
    }
    if (gMinPerim < 0.52 || gMaxPerim - gMinPerim > 0.85) continue;

    const patioBase = Math.max(g, gMaxPerim - 0.03);
    const cylTop = patioBase + 0.048;
    const cylBot = Math.min(patioBase - 0.192, gMinPerim - 0.18);
    const cylH = cylTop - cylBot;
    kit.stone.add(cyl(patioR, patioR + 0.06 + Math.min(0.14, cylH * 0.18), cylH, 18), {
      m: T(cx, (cylTop + cylBot) * 0.5, cz),
      color: '#d7cebd',
    });
    const curbCount = 14;
    const curbTop = patioBase + 0.06;
    for (let i = 0; i < curbCount; i++) {
      const a = (i / curbCount) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const kx = cx + ca * (patioR - 0.04);
      const kz = cz + sa * (patioR - 0.04);
      const gk = Math.min(ctx.ground(kx, kz), ctx.ground(cx + ca * (patioR + 0.1), cz + sa * (patioR + 0.1)));
      const curbBot = Math.min(patioBase - 0.1, gk - 0.14);
      const curbH = curbTop - curbBot;
      kit.stone.add(stoneBox(1, 0.22), {
        m: T(kx, (curbTop + curbBot) * 0.5, kz, 0, -a, 0, 0.22, curbH, 0.44),
        color: vary(i % 2 === 0 ? P.stoneWarm : '#dfd7c8', rng, 0.035, 0.03, 0.008),
      });
    }
    const ringCount = 6;
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2 + rng.jitter(0.15);
      const r = rng.range(1.36, 1.62);
      const sx = cx + Math.cos(a) * r;
      const sz = cz + Math.sin(a) * r;
      if (ctx.ground(sx, sz) < 0.52 || !ctx.free(sx, sz)) continue;
      kit.stone.add(slabGeometry(rng), {
        m: alignToGround(sx, sz, rng.range(0, Math.PI * 2), rng.range(0.26, 0.34), -0.032, 0.75),
        color: vary(rng.pick(PATH_STONES), rng, 0.04, 0.03, 0.01),
      });
    }
    // 露台两侧点缀陶土花钵
    for (const pa of [0.45, Math.PI + 0.45]) {
      const px = cx + Math.cos(pa) * (patioR - 0.14);
      const pz = cz + Math.sin(pa) * (patioR - 0.14);
      pottedPlant(kit, rng, px, patioBase + 0.048, pz, 0.68, bloomCols);
    }
    if ((hash3(w, 17, 29) & 1) === 0) {
      // ---------------- 形态 A：爬藤木花架 + 庭院下午茶圆桌 ----------------
      const pw = 1.65;
      const pd = 1.65;
      const ph = 2.08;
      const topY = patioBase + ph - 0.04;
      for (const sx of [-pw / 2, pw / 2]) {
        for (const sz of [-pd / 2, pd / 2]) {
          const px = cx + sx;
          const pz = cz + sz;
          const py = Math.min(patioBase, ctx.ground(px, pz)) - 0.12;
          const postH = topY - py;
          kit.wood.add(rbox(0.09, postH, 0.09, 0.018), { m: T(px, (topY + py) * 0.5, pz), color: P.wood });
        }
      }
      for (const sx of [-pw / 2, pw / 2]) {
        kit.wood.add(rbox(0.08, 0.1, pd + 0.24, 0.016), { m: T(cx + sx, topY, cz), color: P.wood });
      }
      for (let i = -2; i <= 2; i++) {
        kit.wood.add(rbox(pw + 0.28, 0.06, 0.07, 0.014), { m: T(cx, topY + 0.07, cz + i * 0.36), color: P.woodLight });
      }
      // 花架顶上的绿藤与繁花
      for (let i = 0; i < 9; i++) {
        const fx = cx + rng.range(-pw * 0.45, pw * 0.45);
        const fz = cz + rng.range(-pd * 0.45, pd * 0.45);
        kit.leaves.add(blob(rng.range(0.18, 0.26), { detail: 1, amp: 0.28, freq: 3, seed: rng.range(0, 99) }), {
          m: T(fx, topY + 0.14, fz),
          color: vary(rng.pick([P.leaf1, P.leaf2, P.leaf3]), rng, 0.04, 0.04, 0.01),
          attrs: { wind: 0.15 },
        });
        if (rng.chance(0.8)) {
          kit.flowers.add(sphere(rng.range(0.07, 0.105), 7, 5), {
            m: T(fx + rng.jitter(0.09), topY + 0.24, fz + rng.jitter(0.09)),
            color: rng.pick(bloomCols),
          });
        }
      }
      // 花架下的下午茶小圆桌与两把椅子 + 暖光小吊灯（稳落在青石圆盘露台上）
      bistroTable(kit, rng, cx, patioBase + 0.048, cz, '#fff8ee');
      bistroChair(kit, rng, cx - 0.56, patioBase + 0.048, cz, Math.PI / 2, '#d6a46c');
      bistroChair(kit, rng, cx + 0.56, patioBase + 0.048, cz, -Math.PI / 2, '#d6a46c');
      cup(kit, cx + 0.11, patioBase + 0.798, cz + 0.05, rng.range(0, 6));
      vase(kit, rng, cx - 0.05, patioBase + 0.798, cz - 0.04, P.flowerPink);
      kit.bulb.add(sphere(0.075, 8, 6), { m: T(cx, topY - 0.12, cz), color: P.lampGlow });
      kit.lights.push({ pos: V(cx, topY - 0.2, cz), color: P.lampGlow, intensity: 1.35, distance: 7.5 });
    } else {
      // ---------------- 形态 B：石砌许愿小花泉 + 治愈系晒衣绳与微风床单 ----------------
      // 中央圆形石砌小喷泉水池（稳立在青石圆盘露台上）
      kit.stone.add(cyl(0.62, 0.68, 0.34, 14), { m: T(cx, patioBase + 0.18, cz), color: P.stoneWarm });
      kit.glass.add(cyl(0.5, 0.5, 0.06, 14), { m: T(cx, patioBase + 0.33, cz), color: '#7fc8dc', attrs: { glow: 0.35 } });
      kit.stone.add(cyl(0.14, 0.18, 0.56, 10), { m: T(cx, patioBase + 0.41, cz), color: P.trimWhite });
      kit.stone.add(cyl(0.28, 0.12, 0.1, 10), { m: T(cx, patioBase + 0.69, cz), color: P.trimWhite });
      kit.bulb.add(sphere(0.085, 8, 6), { m: T(cx, patioBase + 0.79, cz), color: '#bfefff' });

      // 喷泉侧后方立一对木晒衣杆，挂着随风轻拂的彩色小衣服与手帕
      const rot = rng.range(0, Math.PI);
      const dx = Math.cos(rot) * 0.92;
      const dz = Math.sin(rot) * 0.92;
      const ox = -Math.sin(rot) * 0.82;
      const oz = Math.cos(rot) * 0.82;
      const p1 = V(cx + ox - dx, ctx.ground(cx + ox - dx, cz + oz - dz), cz + oz - dz);
      const p2 = V(cx + ox + dx, ctx.ground(cx + ox + dx, cz + oz + dz), cz + oz + dz);
      const poleH = 1.68;
      for (const p of [p1, p2]) {
        kit.wood.add(cyl(0.04, 0.048, poleH, 6), { m: T(p.x, p.y + poleH / 2 - 0.04, p.z), color: P.wood });
      }
      const top1 = V(p1.x, p1.y + poleH - 0.12, p1.z);
      const top2 = V(p2.x, p2.y + poleH - 0.12, p2.z);
      stringLights(kit, top1, top2, 0.14, 0.45);
      const clothCols = ['#fffaf0', '#ffd6e4', '#c5ebd8', '#cde4f7'];
      for (let i = 0; i < 4; i++) {
        const t = 0.18 + i * 0.21;
        const lx = top1.x + (top2.x - top1.x) * t;
        const lz = top1.z + (top2.z - top1.z) * t;
        const ly = top1.y + (top2.y - top1.y) * t - Math.sin(t * Math.PI) * 0.14;
        const cw2 = i % 2 === 0 ? 0.3 : 0.24;
        const ch2 = i % 2 === 0 ? 0.44 : 0.34;
        kit.canvas.add(rbox(cw2, ch2, 0.03, 0.008), {
          m: T(lx, ly - ch2 / 2 - 0.02, lz, 0.08, rot, 0),
          color: clothCols[i % clothCols.length],
        });
      }
      kit.lights.push({ pos: V(cx, g + 1.15, cz), color: P.lampGlow, intensity: 1.25, distance: 7.0 });
    }
    props.push([cx, cz, 1.35]);
  }
}

// ---------------------------------------------------------------------------
// 5A. 临水房屋木桩吊脚支柱（海边或池塘边低洼墙脚自动打下结实木桩与横梁）
// ---------------------------------------------------------------------------

export function buildWaterStilts(
  kit: Kit,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  nrm: THREE.Vector3,
  y0: number,
  gmin: number,
): void {
  if (gmin >= 0.46) return;
  const L = Math.hypot(bx - ax, bz - az);
  if (L < 0.9) return;
  const tx = (bx - ax) / L;
  const tz = (bz - az) / L;
  const rotY = Math.atan2(nrm.x, nrm.z);
  const out = 0.22;
  const mx = (ax + bx) / 2 + nrm.x * out;
  const mz = (az + bz) / 2 + nrm.z * out;

  // 外挑枕木横梁
  kit.wood.add(rbox(L + 0.12, 0.14, 0.26, 0.025), {
    m: T(mx, y0 - 0.12, mz, 0, rotY, 0),
    color: P.wood,
  });

  // 竖直入水圆木桩
  const count = Math.max(2, Math.round(L / 1.15) + 1);
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const px = ax + tx * (L * t) + nrm.x * out;
    const pz = az + tz * (L * t) + nrm.z * out;
    const bot = Math.min(gmin - 0.45, -0.55);
    const h = y0 - bot;
    kit.wood.add(cyl(0.095, 0.085, h, 7), {
      m: T(px, (y0 + bot) / 2, pz),
      color: P.woodDark,
    });
  }
}

// ---------------------------------------------------------------------------
// 5B. 海边木栈桥码头与停泊摇桨小木船（木栈道延伸到海岸浅滩尽头时触发）
// ---------------------------------------------------------------------------

export function buildSeasidePierAndBoat(
  kit: Kit,
  rng: Rng,
  x: number,
  z: number,
  dirX: number,
  dirZ: number,
): void {
  const rotY = Math.atan2(dirX, dirZ);
  const nx = -dirZ;
  const nz = dirX;
  const deckY = Math.max(0.38, 0.28);
  const pierLen = 3.2;
  const pierW = 1.75;

  // 1. 伸入海面的木栈桥甲板与两侧双排海底木桩
  const planks = 10;
  for (let i = 0; i < planks; i++) {
    const d = 0.45 + (i / (planks - 1)) * pierLen;
    const px = x + dirX * d;
    const pz = z + dirZ * d;
    kit.wood.add(rbox(pierW, 0.065, 0.26, 0.014), {
      m: T(px, deckY, pz, 0, rotY + rng.jitter(0.012), 0),
      color: vary(i % 3 === 0 ? P.wood : P.woodLight, rng, 0.04, 0.03, 0.01),
    });
  }
  // 纵梁
  for (const side of [-pierW * 0.38, pierW * 0.38]) {
    const bx = x + dirX * (0.45 + pierLen / 2) + nx * side;
    const bz = z + dirZ * (0.45 + pierLen / 2) + nz * side;
    kit.wood.add(rbox(0.11, 0.1, pierLen + 0.25, 0.018), {
      m: T(bx, deckY - 0.07, bz, 0, rotY, 0),
      color: P.woodDark,
    });
  }
  // 两侧系缆木桩（带缆绳圈）
  for (const d of [0.7, 1.85, 3.45]) {
    for (const side of [-pierW * 0.48, pierW * 0.48]) {
      const px = x + dirX * d + nx * side;
      const pz = z + dirZ * d + nz * side;
      const pileTop = deckY + 0.46;
      const pileBot = -1.1;
      kit.wood.add(cyl(0.095, 0.085, pileTop - pileBot, 7), {
        m: T(px, (pileTop + pileBot) / 2, pz),
        color: P.woodDark,
      });
      kit.canvas.add(new THREE.TorusGeometry(0.1, 0.022, 6, 10), {
        m: T(px, deckY + 0.26, pz, Math.PI / 2, 0, 0),
        color: '#d9c39a',
      });
    }
  }

  // 2. 栈桥尽头的渔火木挂灯柱
  const tipX = x + dirX * 3.45 - nx * (pierW * 0.46);
  const tipZ = z + dirZ * 3.45 - nz * (pierW * 0.46);
  kit.wood.add(cyl(0.055, 0.065, 1.55, 6), { m: T(tipX, deckY + 0.78, tipZ), color: P.woodDark });
  kit.wood.add(rbox(0.06, 0.06, 0.42, 0.012), {
    m: T(tipX + nx * 0.16, deckY + 1.48, tipZ + nz * 0.16, 0, rotY + Math.PI / 2, 0),
    color: P.wood,
  });
  const lanternX = tipX + nx * 0.32;
  const lanternZ = tipZ + nz * 0.32;
  kit.metal.add(cyl(0.11, 0.08, 0.22, 7), { m: T(lanternX, deckY + 1.3, lanternZ), color: P.iron });
  kit.bulb.add(sphere(0.085, 8, 6), { m: T(lanternX, deckY + 1.3, lanternZ), color: P.lampGlow });
  kit.lights.push({ pos: V(lanternX, deckY + 1.25, lanternZ), color: P.lampGlow, intensity: 1.65, distance: 10 });

  // 3. 停泊在栈桥旁边的治愈系摇桨小木船（船身 + 船头船尾甲板 + 两道横座板 + 一对木船桨 + 船头小提灯）
  const boatSide = 1;
  const bx = x + dirX * 2.35 + nx * (pierW * 0.5 + 0.88) * boatSide;
  const bz = z + dirZ * 2.35 + nz * (pierW * 0.5 + 0.88) * boatSide;
  const by = 0.04;
  const boatRot = rotY + 0.14;
  const BM = T(bx, by, bz, 0.025, boatRot, -0.03);
  const bat = (m: THREE.Matrix4) => BM.clone().multiply(m);

  // 船底与弧形船舷（用 5 段渐变宽度的船身拼出尖头木船）
  const hullSegs = [
    { z: -1.05, w: 0.26, l: 0.42 },
    { z: -0.58, w: 0.72, l: 0.56 },
    { z: 0.0, w: 0.94, l: 0.68 },
    { z: 0.58, w: 0.74, l: 0.56 },
    { z: 1.05, w: 0.28, l: 0.42 },
  ];
  for (const hs of hullSegs) {
    // 奶油白与珊瑚红双色船壳外沿 + 温暖木色内舱
    kit.wood.add(rbox(hs.w, 0.26, hs.l, 0.04), { m: bat(T(0, 0.11, hs.z)), color: '#d86b56' });
    kit.wood.add(rbox(hs.w + 0.05, 0.07, hs.l + 0.03, 0.02), { m: bat(T(0, 0.24, hs.z)), color: P.trimWhite });
    kit.wood.add(rbox(Math.max(0.12, hs.w - 0.16), 0.12, Math.max(0.12, hs.l - 0.08), 0.02), {
      m: bat(T(0, 0.08, hs.z)),
      color: P.woodDark,
    });
  }
  // 两块横座木板
  for (const sz of [-0.36, 0.32]) {
    kit.wood.add(rbox(0.78, 0.055, 0.24, 0.012), { m: bat(T(0, 0.22, sz)), color: P.woodLight });
  }
  // 斜架在船舷两侧的一对木船桨
  for (const s of [-1, 1]) {
    kit.wood.add(cyl(0.022, 0.022, 1.35, 6), {
      m: bat(T(s * 0.55, 0.28, -0.05, 0.22, s * 0.35, s * 1.18)),
      color: P.woodLight,
    });
    kit.wood.add(rbox(0.13, 0.36, 0.025, 0.008), {
      m: bat(T(s * 1.08, 0.06, -0.22, 0.22, s * 0.35, s * 1.18)),
      color: '#e5b06c',
    });
  }
  // 船头立着一盏暖光小提灯
  kit.wood.add(cyl(0.024, 0.028, 0.38, 5), { m: bat(T(0, 0.38, 1.08, 0.18, 0, 0)), color: P.woodDark });
  kit.bulb.add(sphere(0.065, 8, 6), { m: bat(T(0, 0.56, 1.12)), color: P.lampGlow });

  // 系船缆绳连到栈桥木桩
  const ropeStart = V(x + dirX * 1.85 + nx * (pierW * 0.48), deckY + 0.24, z + dirZ * 1.85 + nz * (pierW * 0.48));
  const ropeEnd = V(bx - nx * 0.35, by + 0.25, bz + dirZ * 0.85);
  const ropeMid = ropeStart.clone().lerp(ropeEnd, 0.5).add(V(0, -0.1, 0));
  kit.canvas.add(taperTube([ropeStart, ropeMid, ropeEnd], () => 0.018, 5, 6, false), { color: '#d9c39a' });
}
