import * as THREE from 'three';
import { cyl, GeoBuilder, rbox, sphere, stoneBox, taperTube, T, vary } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { M } from '../render/materials';
import { Kit } from './kit';
import { buildCanopy, buildLeafCardShell } from '../nature/trees';

// ---------------------------------------------------------------------------
// 5 座全新 3D 精雕海岛地标与稀世奇观：
//   15: 荷兰大风车（海岛经典 · 动态风帆旋转）
//   16: 中式飞檐古塔（海岛经典 · 五层八角琉璃飞檐）
//   17: 星海天文台（筑梦奇观 · 限 1 座 · 旋转穹顶与镀金望远镜）
//   18: 初雪星愿圣诞树（冬天的第一场雪 SNOW2026 限定 · 限 1 座）
//   19: 星海月光神树（我心中的小岛 MYISLAND 限定 · 限 1 座）
// ---------------------------------------------------------------------------

const PI = Math.PI;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------------------
// 15. 🌬️ 荷兰大风车（海岛经典）
// ---------------------------------------------------------------------------
export interface WindmillAnim {
  sailsPivot: THREE.Group;
}

export function dutchWindmill(kit: Kit, rng: Rng): WindmillAnim {
  // 八角石砌基台
  kit.stone.add(cyl(1.88, 2.04, 0.42, 8), { m: T(0, 0.21, 0), color: '#cfc7b8' });
  kit.stone.add(cyl(1.72, 1.84, 1.25, 10), { m: T(0, 1.02, 0), color: '#ddd4c4' });
  // 向上柔和收窄的奶油灰泥风车塔身
  kit.plaster.add(cyl(1.12, 1.66, 3.85, 12), { m: T(0, 3.45, 0), color: '#f7efe0' });

  // 2.65m 处的环绕木质观景廊台与围栏
  const galY = 2.45;
  kit.wood.add(cyl(1.96, 1.82, 0.14, 12), { m: T(0, galY, 0), color: '#9c6e46' });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2;
    const rx = Math.cos(a) * 1.86;
    const rz = Math.sin(a) * 1.86;
    kit.wood.add(rbox(0.07, 0.62, 0.07, 0.012), { m: T(rx, galY + 0.36, rz, 0, -a, 0), color: '#f5ede0' });
    const na = ((i + 1) / 12) * PI * 2;
    const nx = Math.cos(na) * 1.86;
    const nz = Math.sin(na) * 1.86;
    const len = Math.hypot(nx - rx, nz - rz);
    kit.wood.add(rbox(len + 0.05, 0.06, 0.06, 0.01), {
      m: T((rx + nx) * 0.5, galY + 0.64, (rz + nz) * 0.5, 0, Math.atan2(nx - rx, nz - rz) + PI / 2, 0),
      color: '#f5ede0',
    });
  }

  // 一楼珊瑚红木门 + 门前石阶 + 暖光壁灯
  kit.wood.add(rbox(0.76, 1.32, 0.16, 0.025), { m: T(0, 1.08, 1.68), color: '#cf644c' });
  kit.wood.add(rbox(0.92, 0.12, 0.24, 0.02), { m: T(0, 1.76, 1.72), color: '#f5ede0' });
  kit.stone.add(rbox(1.05, 0.24, 0.45, 0.02), { m: T(0, 0.16, 1.98), color: '#ded5c5' });
  kit.bulb.add(sphere(0.085, 8, 6), { m: T(0.56, 1.56, 1.8), color: '#ffd984' });

  // 塔身四周三扇发光圆窗 + 郁金香花箱
  for (const ang of [PI * 0.5, PI, PI * 1.5]) {
    const wx = Math.sin(ang) * 1.38;
    const wz = Math.cos(ang) * 1.38;
    kit.wood.add(rbox(0.56, 0.68, 0.12, 0.018), { m: T(wx, 3.65, wz, 0, ang, 0), color: '#5b8a8f' });
    kit.bulb.add(rbox(0.42, 0.52, 0.14, 0.012), { m: T(wx, 3.65, wz, 0, ang, 0), color: '#ffdf92' });
    // 花箱
    kit.wood.add(rbox(0.58, 0.15, 0.18, 0.015), { m: T(Math.sin(ang) * 1.48, 3.24, Math.cos(ang) * 1.48, 0, ang, 0), color: '#c48f60' });
    kit.flowers.add(sphere(0.11, 6, 5), { m: T(Math.sin(ang) * 1.5, 3.36, Math.cos(ang) * 1.5), color: rng.pick([P.flowerPink, '#ffd454', '#ff7d8e']) });
  }

  // 顶部珊瑚红圆穹顶帽 + 后部木质调风尾杆
  kit.roof.add(cyl(0.28, 1.32, 1.42, 12), { m: T(0, 5.95, 0), color: '#c85e49' });
  kit.metal.add(sphere(0.16, 8, 6), { m: T(0, 6.72, 0), color: '#f2c75c' });
  kit.wood.add(rbox(0.12, 0.12, 2.2, 0.018), { m: T(0, 5.35, -1.65, 0.42, 0, 0), color: '#8f623d' });

  // 动态旋转四叶木格大风帆（sailsPivot）
  const sailsPivot = new THREE.Group();
  sailsPivot.position.set(0, 5.22, 1.24);
  const woodB = new GeoBuilder();
  const sailB = new GeoBuilder();
  const metalB = new GeoBuilder();

  metalB.add(cyl(0.22, 0.26, 0.46, 12), { m: T(0, 0, -0.05, PI / 2, 0, 0), color: '#594c46' });
  metalB.add(sphere(0.22, 10, 8), { m: T(0, 0, 0.16), color: '#e6b856' });

  const armLen = 3.1;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2;
    const M0 = T(0, 0, 0.08, 0, 0, a);
    const at = (m: THREE.Matrix4) => M0.clone().multiply(m);
    // 主木杆
    woodB.add(rbox(0.11, armLen, 0.09, 0.015), { m: at(T(0, armLen * 0.5, 0)), color: '#8a5d3b' });
    // 5 道木格横条 + 奶油米白风帆布
    for (let k = 0; k < 5; k++) {
      const sy = 0.72 + k * 0.55;
      woodB.add(rbox(0.72, 0.05, 0.04, 0.008), { m: at(T(0.32, sy, 0.02)), color: '#b58454' });
    }
    sailB.add(rbox(0.62, armLen - 0.62, 0.032, 0.008), {
      m: at(T(0.36, armLen * 0.5 + 0.25, 0.045, 0, -0.14, 0)),
      color: i % 2 === 0 ? '#fff7e8' : '#f7e4be',
    });
  }

  const wm = new THREE.Mesh(woodB.build(), M.wood);
  wm.castShadow = true;
  const sm = new THREE.Mesh(sailB.build(), M.canvas);
  sm.castShadow = true;
  const mm = new THREE.Mesh(metalB.build(), M.metal);
  sailsPivot.add(wm, sm, mm);
  kit.extras.push(sailsPivot);

  kit.lights.push({ pos: V(0, 1.5, 1.9), color: '#ffd888', intensity: 1.75, distance: 7.5 });
  return { sailsPivot };
}

// ---------------------------------------------------------------------------
// 16. 🏯 中式飞檐古塔（海岛经典 · 五层八角琉璃青瓦飞檐 + 朱红立柱 + 金顶塔刹）
// ---------------------------------------------------------------------------
export function chinesePagoda(kit: Kit, _rng: Rng): void {
  const red = '#c43e32';
  const wall = '#f7efe0';
  const tile = '#3b7369';
  const tileLight = '#4c8b7e';
  const gold = '#f0c454';

  // 两层汉白玉须弥座台基 + 四角石望柱
  kit.stone.add(cyl(2.25, 2.42, 0.34, 8), { m: T(0, 0.17, 0), color: '#e6dfd0' });
  kit.stone.add(cyl(1.88, 2.02, 0.32, 8), { m: T(0, 0.5, 0), color: '#f2ece0' });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2 + PI / 8;
    kit.stone.add(cyl(0.08, 0.095, 0.56, 6), { m: T(Math.cos(a) * 2.1, 0.54, Math.sin(a) * 2.1), color: '#f5f0e4' });
  }
  // 正面石台阶
  kit.stone.add(rbox(1.1, 0.24, 0.65, 0.02), { m: T(0, 0.18, 2.25), color: '#e8e1d2' });

  // 5 层逐层收窄的八角古塔（每层带朱红柱、奶油墙、暖光拱窗、宽阔飞檐翘角与角铃提灯）
  const tiers = 5;
  let curY = 0.66;
  for (let t = 0; t < tiers; t++) {
    const k = 1 - t * 0.125;
    const bodyR = 1.48 * k;
    const bodyH = (t === 0 ? 1.52 : 1.24) * (1 - t * 0.05);
    const roofR = bodyR + 0.72 * (1 - t * 0.06);

    // 塔身奶油八角墙
    kit.plaster.add(cyl(bodyR * 0.96, bodyR, bodyH, 8), { m: T(0, curY + bodyH * 0.5, 0), color: wall });
    // 八根朱红漆柱与斗拱檐梁
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * PI * 2 + PI / 8;
      kit.wood.add(cyl(0.075 * k, 0.085 * k, bodyH + 0.04, 7), {
        m: T(Math.cos(a) * (bodyR + 0.02), curY + bodyH * 0.5, Math.sin(a) * (bodyR + 0.02)),
        color: red,
      });
    }
    // 四面发光暖黄花窗（一楼正面为朱红拱门）
    for (let side = 0; side < 4; side++) {
      const a = (side / 4) * PI * 2;
      const wx = Math.sin(a) * (bodyR - 0.03);
      const wz = Math.cos(a) * (bodyR - 0.03);
      if (t === 0 && side === 0) {
        kit.wood.add(rbox(0.68, 1.12, 0.14, 0.02), { m: T(wx, curY + 0.58, wz, 0, a, 0), color: red });
        kit.bulb.add(rbox(0.42, 0.72, 0.16, 0.015), { m: T(wx, curY + 0.68, wz, 0, a, 0), color: '#ffdc8a' });
      } else {
        kit.wood.add(rbox(0.46 * k, 0.56 * k, 0.12, 0.015), { m: T(wx, curY + bodyH * 0.52, wz, 0, a, 0), color: red });
        kit.bulb.add(rbox(0.32 * k, 0.42 * k, 0.14, 0.01), { m: T(wx, curY + bodyH * 0.52, wz, 0, a, 0), color: '#ffe196' });
      }
    }

    // 朱红平座斗拱腰带
    kit.wood.add(cyl(bodyR + 0.18, bodyR + 0.08, 0.16, 8), { m: T(0, curY + bodyH, 0), color: red });
    // 八角琉璃青瓦飞檐屋顶（两段叠合呈现优雅曲面）
    const roofY = curY + bodyH + 0.12;
    kit.roof.add(cyl(bodyR * 0.85, roofR, 0.44 * k, 8), { m: T(0, roofY + 0.22 * k, 0), color: t % 2 === 0 ? tile : tileLight });
    // 8 根高挑上翘的金色脊端飞檐角 + 檐下暖光小灯笼（奇数层与底层挂灯）
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * PI * 2 + PI / 8;
      const ex = Math.cos(a) * (roofR * 0.96);
      const ez = Math.sin(a) * (roofR * 0.96);
      kit.roof.add(rbox(0.12 * k, 0.1 * k, 0.42 * k, 0.015), {
        m: T(ex, roofY + 0.14 * k, ez, -0.45, -a + PI / 2, 0),
        color: tileLight,
      });
      kit.metal.add(sphere(0.055 * k, 6, 5), { m: T(Math.cos(a) * (roofR * 1.04), roofY + 0.22 * k, Math.sin(a) * (roofR * 1.04)), color: gold });
      if ((t === 0 || t === 2 || t === 4) && i % 2 === 0) {
        kit.bulb.add(sphere(0.078 * k, 7, 5), {
          m: T(Math.cos(a) * (roofR * 0.92), roofY - 0.12, Math.sin(a) * (roofR * 0.92), 0, 0, 0, 0.88, 1.32, 0.88),
          color: '#ff9c68',
        });
      }
    }

    curY += bodyH + 0.42 * k;
  }

  // 顶层攒尖八角宝顶 + 金色塔刹宝珠
  kit.roof.add(cyl(0.14, 0.92, 0.82, 8), { m: T(0, curY + 0.38, 0), color: tile });
  kit.metal.add(cyl(0.05, 0.14, 0.95, 10), { m: T(0, curY + 1.15, 0), color: gold });
  for (let r = 0; r < 3; r++) {
    kit.metal.add(cyl(0.16 - r * 0.03, 0.16 - r * 0.03, 0.06, 10), { m: T(0, curY + 0.92 + r * 0.18, 0), color: gold });
  }
  kit.bulb.add(sphere(0.14, 10, 8), { m: T(0, curY + 1.66, 0), color: '#ffe588' });
  kit.lights.push({ pos: V(0, 1.8, 1.6), color: '#ffcb7e', intensity: 1.9, distance: 8.5 });
}

// ---------------------------------------------------------------------------
// 17. 🔭 星海天文台（筑梦奇观 · 全岛限 1 座 · 旋转纯白穹顶 + 镀金望远镜 + 星光束）
// ---------------------------------------------------------------------------
export interface ObservatoryAnim {
  domePivot: THREE.Group;
  starRing: THREE.Group;
}

export function starlightObservatory(kit: Kit, _rng: Rng): ObservatoryAnim {
  // 宽阔星辰大理石圆台 + 台阶
  kit.stone.add(cyl(2.35, 2.52, 0.36, 20), { m: T(0, 0.18, 0), color: '#ebe4d8' });
  kit.stone.add(cyl(2.05, 2.15, 0.22, 20), { m: T(0, 0.46, 0), color: '#f7f2e8' });
  kit.stone.add(rbox(1.25, 0.28, 0.65, 0.02), { m: T(0, 0.2, 2.38), color: '#f2ece0' });

  // 纯白新古典圆柱主塔 + 金色腰线与壁柱
  kit.plaster.add(cyl(1.82, 1.88, 3.15, 20), { m: T(0, 2.14, 0), color: '#faf6ee' });
  kit.metal.add(cyl(1.94, 1.94, 0.14, 20), { m: T(0, 3.68, 0), color: '#e6bd5e' });
  kit.metal.add(cyl(1.92, 1.92, 0.1, 20), { m: T(0, 1.05, 0), color: '#e6bd5e' });

  // 8 根典雅立柱与拱形星空蓝玻璃窗
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2;
    const px = Math.sin(a) * 1.86;
    const pz = Math.cos(a) * 1.86;
    kit.stone.add(cyl(0.11, 0.12, 3.05, 8), { m: T(px, 2.12, pz), color: '#f0e9dc' });
    if (i === 0) {
      // 正面拱形星空蓝大门 + 门廊灯
      const da = a + PI / 8;
      kit.wood.add(rbox(0.84, 1.48, 0.18, 0.025), { m: T(Math.sin(da) * 1.82, 1.32, Math.cos(da) * 1.82, 0, da, 0), color: '#4c6d92' });
      kit.bulb.add(rbox(0.56, 0.95, 0.2, 0.015), { m: T(Math.sin(da) * 1.82, 1.46, Math.cos(da) * 1.82, 0, da, 0), color: '#ffe396' });
    } else if (i % 2 === 1) {
      const wa = a + PI / 8;
      kit.wood.add(rbox(0.58, 1.05, 0.14, 0.018), { m: T(Math.sin(wa) * 1.82, 2.38, Math.cos(wa) * 1.82, 0, wa, 0), color: '#537398' });
      kit.bulb.add(rbox(0.42, 0.85, 0.16, 0.012), { m: T(Math.sin(wa) * 1.82, 2.38, Math.cos(wa) * 1.82, 0, wa, 0), color: '#ffe8a8' });
    }
  }

  // 缓缓旋转的纯白天文穹顶 + 镀金天文望远镜 + 柔光星束（domePivot）
  const domePivot = new THREE.Group();
  domePivot.position.set(0, 3.72, 0);

  const domeB = new GeoBuilder();
  const metalB = new GeoBuilder();
  const bulbB = new GeoBuilder();

  // 半球纯白穹顶
  const domeGeo = new THREE.SphereGeometry(1.86, 20, 14, 0, PI * 2, 0, PI * 0.52);
  domeB.add(domeGeo, { color: '#fcfaf4' });
  // 观测天窗滑轨金边
  for (const sx of [-0.42, 0.42]) {
    metalB.add(new THREE.TorusGeometry(1.88, 0.05, 7, 24, PI * 0.52), {
      m: T(sx, 0, 0, 0, PI / 2, 0),
      color: '#e6bd5e',
    });
  }
  // 探出天窗的镀金黄铜大望远镜
  metalB.add(cyl(0.24, 0.34, 2.35, 14), { m: T(0, 1.38, 0.95, 0.72, 0, 0), color: '#e6bc58' });
  metalB.add(cyl(0.28, 0.28, 0.18, 14), { m: T(0, 2.12, 1.72, 0.72, 0, 0), color: '#5b7290' });
  bulbB.add(cyl(0.2, 0.2, 0.06, 12), { m: T(0, 2.2, 1.8, 0.72, 0, 0), color: '#c4ecff' });
  // 穹顶一圈星光小灯珠
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2;
    bulbB.add(sphere(0.068, 7, 5), { m: T(Math.cos(a) * 1.88, 0.12, Math.sin(a) * 1.88), color: '#ffe594' });
  }

  const dm = new THREE.Mesh(domeB.build(), M.stone);
  dm.castShadow = true;
  const mm = new THREE.Mesh(metalB.build(), M.metal);
  mm.castShadow = true;
  const bm = new THREE.Mesh(bulbB.build(), M.lantern);
  // 望远镜口射向星空的柔和透明星光束
  const beamGeo = new THREE.ConeGeometry(0.95, 5.2, 14, 1, true);
  const beamMat = new THREE.MeshBasicMaterial({
    color: '#b8e2ff',
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(0, 3.85, 3.55);
  beam.rotation.x = 0.72 + PI;
  domePivot.add(dm, mm, bm, beam);

  // 环绕天文台穹顶缓缓旋转的金色星环装饰
  const starRing = new THREE.Group();
  starRing.position.set(0, 4.95, 0);
  const srB = new GeoBuilder();
  srB.add(new THREE.TorusGeometry(2.35, 0.025, 6, 36), { m: T(0, 0, 0, 1.28, 0.22, 0), color: '#f2cb68' });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    srB.add(sphere(0.11, 7, 6), { m: T(Math.cos(a) * 2.35, Math.sin(a) * 0.65, Math.sin(a) * 2.25), color: '#ffe89c' });
  }
  const srm = new THREE.Mesh(srB.build(), M.lantern);
  starRing.add(srm);

  kit.extras.push(domePivot, starRing);
  kit.lights.push({ pos: V(0, 2.2, 1.8), color: '#cbe6ff', intensity: 2.1, distance: 10.0 });
  return { domePivot, starRing };
}

// ---------------------------------------------------------------------------
// 18. 🎄 初雪星愿圣诞树（冬天的第一场雪 SNOW2026 限定 · 全岛限 1 座）
// ---------------------------------------------------------------------------
export function firstSnowChristmasTree(kit: Kit, rng: Rng): void {
  // 覆雪原木圆形广场基台 + 树干
  kit.stone.add(cyl(2.25, 2.42, 0.24, 18), { m: T(0, 0.12, 0), color: '#f2f6fa' });
  kit.wood.add(cyl(0.32, 0.42, 1.35, 10), { m: T(0, 0.75, 0), color: '#7a5236' });

  // 树下 8 个缤纷蝴蝶结圣诞礼盒堆
  const boxCols = ['#dc5252', '#f2c85b', '#68b89e', '#f49ab8', '#78aee0', '#e88b5a'];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2 + rng.jitter(0.18);
    const rr = rng.range(0.75, 1.38);
    const bw = rng.range(0.36, 0.56);
    const bh = rng.range(0.3, 0.52);
    const bx = Math.cos(a) * rr;
    const bz = Math.sin(a) * rr;
    const col = boxCols[i % boxCols.length];
    kit.roof.add(rbox(bw, bh, bw, 0.02), { m: T(bx, 0.24 + bh * 0.5, bz, 0, rng.range(0, 6.2), 0), color: col });
    kit.metal.add(rbox(bw + 0.03, 0.055, bw * 0.22, 0.01), { m: T(bx, 0.24 + bh + 0.01, bz, 0, a, 0), color: '#fff4d4' });
  }

  // 6 层郁郁葱葱的覆雪常青松树冠 + 螺旋暖金彩灯与圣诞球饰
  const layers = 6;
  const ballCols = ['#ff6b78', '#ffd85e', '#8ce0f5', '#fff6e0', '#f7a2c2'];
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    const y = 1.45 + i * 0.92;
    const rad = 2.05 * (1 - t * 0.72);
    const h = 1.38 - t * 0.22;
    kit.leaves.add(cyl(rad * 0.16, rad, h, 11), {
      m: T(0, y, 0, 0, i * 0.45, 0),
      color: i % 2 === 0 ? '#2f6d4c' : '#3b7e58',
      attrs: { wind: 0.12 + t * 0.35 },
    });
    // 枝梢柔软白雪帽
    kit.stone.add(cyl(rad * 0.2, rad * 0.96, h * 0.28, 11), {
      m: T(0, y + h * 0.26, 0, 0, i * 0.45, 0),
      color: '#f4f8fc',
    });
    // 每层环绕的彩灯珠与小彩球
    const ornCount = Math.max(4, Math.round(10 - i * 1.2));
    for (let k = 0; k < ornCount; k++) {
      const a = (k / ornCount) * PI * 2 + i * 0.6;
      const ox = Math.cos(a) * (rad * 0.86);
      const oz = Math.sin(a) * (rad * 0.86);
      const oy = y - h * 0.26 + (k % 2) * 0.16;
      kit.bulb.add(sphere(0.088, 7, 5), { m: T(ox, oy, oz), color: ballCols[(i + k) % ballCols.length] });
    }
  }

  // 树顶巨大发光金色五角星（双菱叠星）
  const starY = 6.92;
  kit.bulb.add(sphere(0.28, 10, 8), { m: T(0, starY, 0, 0, 0, 0, 1, 1.35, 0.55), color: '#ffe57a' });
  kit.bulb.add(sphere(0.28, 10, 8), { m: T(0, starY, 0, 0, 0, PI / 2, 1, 1.35, 0.55), color: '#ffe57a' });
  kit.bulb.add(sphere(0.22, 8, 6), { m: T(0, starY, 0, 0, PI / 2, 0, 1, 1.25, 0.55), color: '#fff4b8' });

  kit.lights.push({ pos: V(0, 3.2, 0), color: '#ffe092', intensity: 2.35, distance: 10.5 });
}

// ---------------------------------------------------------------------------
// 19. ✨ 星海月光神树（我心中的小岛 MYISLAND 限定 · 全岛限 1 座）
// ---------------------------------------------------------------------------
export function starryMoonTree(kit: Kit, rng: Rng): void {
  // 精雕汉白玉月池底座：直接用 28 段 CylinderGeometry 避开 lite() 10 边压缩，配 18 块独立倒角压顶池沿石
  kit.stone.add(new THREE.CylinderGeometry(2.34, 2.52, 0.24, 28), { m: T(0, 0.1, 0), color: '#e2dde8' });
  kit.stone.add(new THREE.CylinderGeometry(2.08, 2.2, 0.18, 28), { m: T(0, 0.24, 0), color: '#ece7f2' });
  const rimCount = 18;
  for (let i = 0; i < rimCount; i++) {
    const a = (i / rimCount) * PI * 2;
    const rx = Math.cos(a) * 2.02;
    const rz = Math.sin(a) * 2.02;
    kit.stone.add(stoneBox(1, 0.24), {
      m: T(rx, 0.34, rz, 0, -a, 0, 0.28, 0.12, 0.64),
      color: vary(i % 2 === 0 ? '#f0ebf5' : '#e5dff0', rng, 0.025, 0.02, 0.006),
    });
  }
  // 柔和通透的静谧蓝星水池（替代生硬大亮片）
  kit.glass.add(new THREE.CylinderGeometry(1.88, 1.88, 0.05, 28), { m: T(0, 0.31, 0), color: '#8ab8df', attrs: { glow: 0.45 } });
  // 池中中心托起神树根部的月白小石岛
  kit.stone.add(new THREE.CylinderGeometry(0.76, 0.92, 0.22, 20), { m: T(0, 0.36, 0), color: '#e8e2ef' });

  // 银白珍珠色古韵盘曲神树干 + 4 条抓地树根 + 5 根舒展主枝
  const trunkPts = [V(0, 0.32, 0), V(0.18, 1.38, -0.1), V(-0.14, 2.52, 0.14), V(0, 3.55, 0)];
  kit.wood.add(taperTube(trunkPts, (t) => 0.42 - 0.17 * t + 0.16 * Math.pow(1 - t, 5), 11, 16), {
    color: '#e4deec',
  });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + 0.35;
    kit.wood.add(
      taperTube(
        [
          V(Math.cos(a) * 0.24, 0.72, Math.sin(a) * 0.24),
          V(Math.cos(a) * 0.56, 0.48, Math.sin(a) * 0.56),
          V(Math.cos(a) * 0.86, 0.26, Math.sin(a) * 0.86),
        ],
        (t) => 0.16 - 0.11 * t,
        6,
        6,
      ),
      { color: '#dcd5e6' },
    );
  }
  const branchEnds: THREE.Vector3[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2 + 0.35;
    const end = V(Math.cos(a) * 2.15, 4.72 + (i % 2) * 0.42, Math.sin(a) * 2.15);
    const mid = V(Math.cos(a) * 1.12, 4.22, Math.sin(a) * 1.12);
    kit.wood.add(taperTube([V(0, 3.22, 0), mid, end], (t) => 0.21 - 0.13 * t, 8, 9), { color: '#d8d0e4' });
    branchEnds.push(end);
  }

  // 绘本雾感星月叶片卡片树冠（替代 5 个塑料大圆球）：低饱和莫兰迪蓝紫 / 雾薰衣草 / 珍珠粉白
  const palettes: string[][] = [
    ['#687ab8', '#8e9ed6', '#d8e0f8'],
    ['#7f6ea8', '#ab9ad8', '#eae0fa'],
    ['#8a78ad', '#c4a8dc', '#f6e8f8'],
    ['#6c8ea8', '#96bcd6', '#dcedf8'],
  ];
  const centers = [V(0, 5.55, 0), ...branchEnds.map((p) => p.clone().add(V(0, 0.5, 0)))];
  for (let idx = 0; idx < centers.length; idx++) {
    const cc = centers[idx];
    const rad = idx === 0 ? 2.1 : 1.48;
    const cols = palettes[idx % palettes.length];
    kit.leaves.add(buildCanopy(rng, cc, { R: rad, squash: 0.62, colors: cols, lobes: 4 }), { keep: true });
    kit.leafCards.add(
      buildLeafCardShell(rng, cc, {
        R: rad,
        squash: 0.62,
        colors: cols,
        cardCount: idx === 0 ? 68 : 40,
        cardScale: [0.46, 0.66],
      }),
      { keep: true },
    );
  }

  // 18 颗从神树枝干垂落的发光金星与弯月水晶挂坠
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * PI * 2 + rng.jitter(0.15);
    const rr = rng.range(0.95, 2.45);
    const gx = Math.cos(a) * rr;
    const gz = Math.sin(a) * rr;
    const dropLen = rng.range(0.55, 1.45);
    const topY = 4.65;
    kit.metal.add(cyl(0.008, 0.008, dropLen, 4), { m: T(gx, topY - dropLen * 0.5, gz), color: '#f2d078' });
    kit.bulb.add(sphere(i % 3 === 0 ? 0.125 : 0.085, 8, 6), {
      m: T(gx, topY - dropLen, gz),
      color: i % 2 === 0 ? '#ffe688' : '#b8e8ff',
    });
  }

  // 树冠正中悬浮的巨型发光金弯月
  kit.bulb.add(new THREE.TorusGeometry(0.46, 0.1, 8, 20, PI * 1.35), {
    m: T(0, 7.15, 0, 0, 0, 0.45),
    color: '#ffe588',
  });

  kit.lights.push({ pos: V(0, 3.6, 0), color: '#b4d8ff', intensity: 2.35, distance: 11.0 });
}
