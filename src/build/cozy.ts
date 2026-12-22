import * as THREE from 'three';
import { GeoBuilder, rbox, cyl, sphere, lathe, extrude, T, mul, vary, catenary, taperTube } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { Kit } from './kit';
import { M } from '../render/materials';
import { stripeGeometry, parasol, cup } from './props';
import { type PondDef } from '../world/terrain';
import { ellipseDistance } from '../world/layout';

// ---------------------------------------------------------------------------
// 方案一精雕版：手绘微缩手办级庭院生活、童话奇观与水景 3D 构件
//   - 用贝塞尔剪影挤出（ExtrudeGeometry + Bevel）、凹弧旋转曲面（LatheGeometry）、
//     悬链线自然垂布（Catenary Canvas）、多层立体玫瑰与紫藤花瀑彻底告别方块拼凑感！
//   - 并返回独立动画部件（木马转盘、秋千座椅、篝火火舌、热气球囊、天鹅船）驱动微风动态。
// ---------------------------------------------------------------------------

const PI = Math.PI;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** 雕刻一朵多层花瓣的立体小玫瑰（外 5 瓣 + 内 4 瓣 + 花蕊 + 2 片绿叶） */
function addSculptedRose(
  kit: Kit,
  x: number,
  y: number,
  z: number,
  scale: number,
  color: string,
  rng: Rng,
  tiltX = 0,
  tiltZ = 0,
): void {
  const yaw = rng.range(0, PI * 2);
  const M0 = T(x, y, z, tiltX, yaw, tiltZ, scale, scale, scale);
  const at = (m: THREE.Matrix4) => mul(M0, m);

  // 2 片外伸绿叶托底
  for (let i = 0; i < 2; i++) {
    const a = i * PI + 0.4;
    kit.leaves.add(sphere(1, 5, 3), {
      m: at(T(Math.cos(a) * 0.085, -0.015, Math.sin(a) * 0.085, 0.15, -a, 0.25, 0.075, 0.014, 0.042)),
      color: vary(rng.pick([P.grass, P.grassLight, P.grassDeep]), rng, 0.03, 0.03, 0),
      attrs: { wind: 0.22 },
    });
  }
  // 外层 5 片微张花瓣
  const outerCol = vary(color, rng, 0.02, 0.03, 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2;
    kit.flowers.add(sphere(1, 5, 3), {
      m: at(T(Math.cos(a) * 0.048, 0.016, Math.sin(a) * 0.048, 0, -a, 0.65, 0.048, 0.014, 0.038)),
      color: outerCol,
    });
  }
  // 内层 4 片卷拢花瓣
  const innerCol = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.22);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + 0.4;
    kit.flowers.add(sphere(1, 4, 3), {
      m: at(T(Math.cos(a) * 0.024, 0.034, Math.sin(a) * 0.024, 0, -a, 1.05, 0.034, 0.013, 0.028)),
      color: innerCol,
    });
  }
  // 暖金花蕊
  kit.flowers.add(sphere(0.016, 4, 3), { m: at(T(0, 0.042, 0)), color: '#ffe17a' });
}

/** 雕刻一簇高低错落的玫瑰与绿叶花团 */
function addRoseCluster(
  kit: Kit,
  rng: Rng,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  count: number,
  palette = ['#f799b8', '#ffc4d9', '#fff4f7', '#d8b4f2', '#ff8aa6'],
): void {
  for (let i = 0; i < count; i++) {
    const a = rng.range(0, PI * 2);
    const r = Math.sqrt(rng.next());
    const x = cx + Math.cos(a) * r * rx;
    const z = cz + Math.sin(a) * r * rz;
    const y = cy + rng.range(-ry * 0.3, ry);
    addSculptedRose(kit, x, y, z, rng.range(0.75, 1.18), rng.pick(palette), rng, rng.jitter(0.28), rng.jitter(0.28));
  }
}

/** 雕刻一串垂坠渐细的紫藤/樱花花瀑 */
function addWisteriaRaceme(kit: Kit, x: number, y: number, z: number, len: number, rng: Rng): void {
  const tiers = Math.max(4, Math.round(len / 0.085));
  const cols = ['#cca5ed', '#dfbef8', '#f5b8d4', '#efe0fc'];
  // 顶部绿叶小冠
  for (let k = 0; k < 2; k++) {
    const a = k * PI + rng.range(0, PI);
    kit.leaves.add(sphere(1, 5, 4), {
      m: T(x + Math.cos(a) * 0.04, y, z + Math.sin(a) * 0.04, 0.2, -a, 0.2, 0.055, 0.012, 0.032),
      color: '#639e50',
      attrs: { wind: 0.35 },
    });
  }
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const fy = y - 0.03 - t * len;
    const spread = 0.038 * (1 - t * 0.72);
    const florets = t < 0.6 ? 3 : 2;
    const col = cols[Math.min(cols.length - 1, Math.floor(t * cols.length))];
    for (let k = 0; k < florets; k++) {
      const a = (k / florets) * PI * 2 + i * 1.1;
      kit.flowers.add(sphere(1, 5, 4), {
        m: T(
          x + Math.cos(a) * spread,
          fy + rng.jitter(0.012),
          z + Math.sin(a) * spread,
          0.35,
          a,
          0,
          0.036 * (1 - t * 0.38),
          0.046 * (1 - t * 0.38),
          0.028 * (1 - t * 0.38),
        ),
        color: vary(col, rng, 0.02, 0.03, 0),
      });
    }
  }
}

// ---------------------------------------------------------------------------
// 3. 🌙 月亮花灯（雕花石盆花坛 + 巴黎铁艺卷草S弧灯杆 + 金色弯月与悬垂星芒满月灯）
// ---------------------------------------------------------------------------
export function moonFlowerLamp(kit: Kit, rng: Rng): void {
  // 古典雕花旋转白石花钵底座（Lathe 优雅曲线）
  kit.stone.add(
    lathe(
      [
        [0, 0],
        [0.39, 0],
        [0.4, 0.05],
        [0.33, 0.09],
        [0.27, 0.14],
        [0.34, 0.24],
        [0.38, 0.28],
        [0.37, 0.31],
        [0.31, 0.31],
        [0.28, 0.26],
        [0, 0.26],
      ],
      22,
    ),
    { color: '#f5efe4' },
  );
  kit.stone.add(cyl(0.29, 0.29, 0.04, 18), { m: T(0, 0.27, 0), color: '#7d5b40' });
  addRoseCluster(kit, rng, 0, 0.3, 0, 0.24, 0.06, 0.24, 8);

  // 优雅 S 型弧顶法式白铁艺灯杆
  const stemPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    let y: number;
    let z: number;
    if (t < 0.68) {
      y = 0.26 + (t / 0.68) * 1.92;
      z = Math.sin(t * PI) * 0.04;
    } else {
      const u = (t - 0.68) / 0.32;
      const ang = u * PI * 0.88;
      y = 2.18 + Math.sin(ang) * 0.42;
      z = (1 - Math.cos(ang)) * 0.34;
    }
    stemPts.push(V(0, y, z));
  }
  kit.metal.add(taperTube(stemPts, (t) => 0.046 * (1 - t * 0.52), 10, 18), { color: '#f7f1e7' });
  // 底座与中段雕花金环
  kit.metal.add(lathe([[0, 0.26], [0.11, 0.26], [0.09, 0.34], [0.065, 0.42], [0.05, 0.48], [0, 0.48]], 14), { color: '#dfb158' });
  kit.metal.add(cyl(0.065, 0.065, 0.05, 14), { m: T(0, 1.38, 0.03), color: '#dfb158' });

  // 灯臂下方优雅的锻铁涡卷花饰（Scroll Filigree）
  const scrollPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 14; i++) {
    const u = i / 14;
    const a = u * PI * 1.65;
    const r = 0.22 * (1 - u * 0.55);
    scrollPts.push(V(0, 1.98 + Math.sin(a) * r, 0.22 - Math.cos(a) * r));
  }
  kit.metal.add(taperTube(scrollPts, () => 0.015, 6, 14), { color: '#dfb158' });

  // 顺着灯杆盘旋攀援的立体玫瑰藤蔓
  for (let i = 0; i < 11; i++) {
    const t = i / 10;
    const y = 0.46 + t * 1.68;
    const a = t * PI * 3.2;
    const r = 0.065;
    const fx = Math.cos(a) * r;
    const fz = Math.sin(a) * r + 0.02;
    if (i % 2 === 0) {
      addSculptedRose(kit, fx, y, fz, 0.72, rng.pick(['#ff9ab5', '#ffd2e3', '#fff5f7', '#d8b4f2']), rng, 0.4, a);
    } else {
      kit.leaves.add(sphere(1, 5, 4), {
        m: T(fx, y, fz, 0.2, a, 0.2, 0.065, 0.014, 0.035),
        color: '#639e50',
        attrs: { wind: 0.2 },
      });
    }
  }

  // 顶端精雕金色弯月（ExtrudeGeometry 真正尖角新月）与悬垂发光星月灯球
  const moonY = 2.24;
  const moonZ = 0.62;
  const moonShape = new THREE.Shape();
  moonShape.absarc(0, 0, 0.34, -PI * 0.55, PI * 0.72, false);
  moonShape.absarc(0.11, 0.04, 0.27, PI * 0.64, -PI * 0.48, true);
  const moonGeo = extrude(moonShape, 0.042, 0.014, 2, 16);
  moonGeo.rotateY(PI / 2);
  kit.metal.add(moonGeo, { m: T(-0.02, moonY, moonZ), color: '#ecc060' });

  // 弯月顶角点缀两朵立体小玫瑰
  addSculptedRose(kit, 0, moonY + 0.27, moonZ - 0.16, 0.75, '#ff9db8', rng, -0.3, 0);
  addSculptedRose(kit, 0.04, moonY + 0.18, moonZ - 0.28, 0.62, '#d9b5f5', rng, 0.2, 0.4);

  // 弯月内吊着暖光磨砂玻璃满月球 + 迷你四角星吊坠
  kit.metal.add(cyl(0.008, 0.008, 0.18, 6), { m: T(0, moonY + 0.22, moonZ + 0.04), color: '#ecc060' });
  kit.metal.add(lathe([[0, 0], [0.06, 0], [0.08, 0.02], [0.04, 0.05], [0, 0.06]], 12), {
    m: T(0, moonY + 0.12, moonZ + 0.04),
    color: '#ecc060',
  });
  kit.bulb.add(sphere(0.135, 16, 12), { m: T(0, moonY - 0.01, moonZ + 0.04), color: '#fff3c4' });
  kit.glass.add(sphere(0.165, 16, 12), { m: T(0, moonY - 0.01, moonZ + 0.04), color: '#fff8de', attrs: { glow: 1 } });

  // 垂在月尖的小金星挂坠
  kit.metal.add(cyl(0.006, 0.006, 0.15, 5), { m: T(0, moonY - 0.38, moonZ + 0.12), color: '#ecc060' });
  kit.bulb.add(sphere(0.036, 8, 6), { m: T(0, moonY - 0.47, moonZ + 0.12, 0, 0, 0, 0.65, 1.35, 0.65), color: '#fff4ba' });

  kit.lights.push({ pos: V(0, moonY, moonZ), color: '#ffcf7d', intensity: 1.9, distance: 7.0 });
}

// ---------------------------------------------------------------------------
// 4. 🧺 草莓野餐（荷叶蕾丝边格纹野餐毯 + 编织野餐篮 + 奶油裱花草莓蛋糕 + 茶具 + 花伞）
// ---------------------------------------------------------------------------
export function strawberryPicnic(kit: Kit, rng: Rng): void {
  const bw = 1.76;
  const bd = 1.58;

  // 带柔和微拱贴地感的蕾丝边奶油底毯
  kit.canvas.add(rbox(bw + 0.08, 0.022, bd + 0.08, 0.01), { m: T(0, 0.016, 0), color: '#fff8f0' });
  // 四周精致的波浪蕾丝花边（Scalloped Lace Fringe）
  const scCountX = 11;
  const scCountZ = 10;
  for (let i = 0; i < scCountX; i++) {
    const x = -bw / 2 + ((i + 0.5) / scCountX) * bw;
    for (const s of [-1, 1]) {
      kit.canvas.add(cyl(0.072, 0.072, 0.018, 12), { m: T(x, 0.014, s * (bd / 2 + 0.045)), color: '#fff9f2' });
    }
  }
  for (let i = 0; i < scCountZ; i++) {
    const z = -bd / 2 + ((i + 0.5) / scCountZ) * bd;
    for (const s of [-1, 1]) {
      kit.canvas.add(cyl(0.072, 0.072, 0.018, 12), { m: T(s * (bw / 2 + 0.045), 0.014, z), color: '#fff9f2' });
    }
  }
  // 6x5 更细腻的草莓粉白格纹（微微错落模拟柔和布面起伏）
  const cols = 6;
  const rows = 5;
  const cw = bw / cols;
  const cd = bd / rows;
  for (let ix = 0; ix < cols; ix++) {
    for (let iz = 0; iz < rows; iz++) {
      const x = -bw / 2 + cw * (ix + 0.5);
      const z = -bd / 2 + cd * (iz + 0.5);
      const col = (ix + iz) % 2 === 0 ? '#f6adc5' : (ix % 2 === 0 ? '#fff7ee' : '#fcd8e4');
      const ripple = Math.sin(ix * 1.3 + iz * 0.9) * 0.004;
      kit.canvas.add(rbox(cw - 0.008, 0.024, cd - 0.008, 0.006), { m: T(x, 0.025 + ripple, z), color: col });
    }
  }

  // 两只圆润饱满的压褶马卡龙抱枕（带中心纽扣）
  const addCushion = (x: number, z: number, ry: number, col: string, btnCol: string) => {
    kit.canvas.add(sphere(1, 14, 10), { m: T(x, 0.085, z, 0.04, ry, 0, 0.24, 0.075, 0.21), color: col });
    kit.canvas.add(sphere(0.026, 8, 6), { m: T(x, 0.158, z), color: btnCol });
  };
  addCushion(-0.5, 0.42, 0.4, '#fff2d8', '#f49ab5');
  addCushion(0.56, 0.36, -0.5, '#d5c0f0', '#fff7eb');

  // 精雕藤编野餐篮（带编织肋条、皮扣带、翻开的格子衬布、法棍、红苹果与花束）
  const bx = -0.42;
  const bz = -0.24;
  const bM = T(bx, 0.03, bz, 0, 0.28, 0);
  const bAt = (m: THREE.Matrix4) => mul(bM, m);
  // 篮身 + 三道水平编织藤条箍 + 两条深棕皮扣带
  kit.wood.add(rbox(0.48, 0.25, 0.34, 0.045), { m: bAt(T(0, 0.13, 0)), color: '#c99760' });
  for (const h of [0.06, 0.13, 0.2]) {
    kit.wood.add(rbox(0.505, 0.026, 0.365, 0.012), { m: bAt(T(0, h, 0)), color: '#b58149' });
  }
  for (const sx of [-0.14, 0.14]) {
    kit.wood.add(rbox(0.038, 0.26, 0.36, 0.01), { m: bAt(T(sx, 0.135, 0)), color: '#7d4d2a' });
  }
  // 搭在篮口的粉白格子餐巾
  kit.canvas.add(rbox(0.51, 0.04, 0.37, 0.015), { m: bAt(T(0, 0.255, 0)), color: '#fff6ee' });
  // 半敞开的双开篮盖 + 拱形藤编提手
  kit.wood.add(rbox(0.24, 0.032, 0.35, 0.014), { m: bAt(T(-0.14, 0.295, -0.02, 0, 0, 0.32)), color: '#bd8a52' });
  kit.wood.add(rbox(0.24, 0.032, 0.35, 0.014), { m: bAt(T(0.14, 0.285, 0.02, 0, 0, -0.18)), color: '#bd8a52' });
  kit.wood.add(new THREE.TorusGeometry(0.18, 0.02, 8, 18, PI), { m: bAt(T(0, 0.25, 0)), color: '#9c6835' });
  // 探出篮子的酥脆法棍、红苹果与两朵玫瑰
  kit.wood.add(sphere(1, 10, 8), { m: bAt(T(0.14, 0.31, 0.04, 0.25, 0.2, 0.95, 0.055, 0.2, 0.055)), color: '#e2a552' });
  kit.flowers.add(sphere(0.052, 10, 8), { m: bAt(T(-0.08, 0.305, 0.06)), color: '#e64949' });
  addSculptedRose(kit, bx - 0.18, 0.34, bz + 0.08, 0.65, '#ff9ab5', rng);

  // 中央欧式高脚白瓷蛋糕盘 + 双层奶油裱花草莓蛋糕
  const cx = 0.12;
  const cz = 0.06;
  kit.plaster.add(
    lathe(
      [
        [0, 0.03],
        [0.14, 0.03],
        [0.12, 0.06],
        [0.055, 0.08],
        [0.06, 0.12],
        [0.24, 0.14],
        [0.26, 0.16],
        [0.23, 0.165],
        [0, 0.15],
      ],
      22,
    ),
    { m: T(cx, 0, cz), color: '#ffffff' },
  );
  // 双层海绵奶油蛋糕 + 草莓夹心层 + 顶圈 8 颗雪白奶油裱花球 + 鲜红草莓与绿蒂
  kit.plaster.add(cyl(0.18, 0.185, 0.11, 20), { m: T(cx, 0.215, cz), color: '#fff7ec' });
  kit.flowers.add(cyl(0.188, 0.188, 0.024, 20), { m: T(cx, 0.235, cz), color: '#ff9ab5' });
  kit.plaster.add(cyl(0.125, 0.128, 0.09, 18), { m: T(cx, 0.31, cz), color: '#fff9f2' });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2;
    const rx = cx + Math.cos(a) * 0.15;
    const rz = cz + Math.sin(a) * 0.15;
    kit.plaster.add(sphere(0.026, 8, 6), { m: T(rx, 0.275, rz), color: '#ffffff' });
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    const sx = cx + Math.cos(a) * 0.078;
    const sz = cz + Math.sin(a) * 0.078;
    kit.plaster.add(sphere(0.025, 7, 5), { m: T(sx, 0.362, sz), color: '#ffffff' });
    kit.flowers.add(sphere(0.031, 8, 6), { m: T(sx, 0.382, sz, 0, 0, 0, 0.88, 1.25, 0.88), color: '#e6394e' });
    kit.leaves.add(cyl(0.022, 0.005, 0.012, 5), { m: T(sx, 0.365, sz), color: '#589648', attrs: { wind: 0.05 } });
  }
  kit.flowers.add(sphere(0.038, 8, 6), { m: T(cx, 0.398, cz, 0, 0, 0, 0.9, 1.3, 0.9), color: '#e6394e' });

  // 雕花木托盘 + 曲线优雅的英式白瓷茶壶（带弯壶嘴与弧形把手）+ 两只下午茶杯
  const tx = 0.46;
  const tz = -0.26;
  kit.wood.add(rbox(0.46, 0.03, 0.32, 0.015), { m: T(tx, 0.045, tz, 0, -0.2, 0), color: '#ba8856' });
  kit.plaster.add(
    lathe(
      [
        [0, 0.06],
        [0.06, 0.06],
        [0.095, 0.11],
        [0.092, 0.16],
        [0.058, 0.205],
        [0.065, 0.22],
        [0.025, 0.24],
        [0, 0.25],
      ],
      16,
    ),
    { m: T(tx - 0.08, 0, tz), color: '#fff8f2' },
  );
  kit.flowers.add(sphere(0.022, 7, 5), { m: T(tx - 0.08, 0.258, tz), color: '#f49ab5' });
  // 茶壶弯嘴与拱形手柄
  kit.plaster.add(
    taperTube([V(tx - 0.01, 0.12, tz), V(tx + 0.04, 0.16, tz), V(tx + 0.06, 0.21, tz)], (t) => 0.02 * (1 - t * 0.45), 6, 6),
    { color: '#fff8f2' },
  );
  kit.plaster.add(new THREE.TorusGeometry(0.052, 0.011, 6, 12, PI * 1.2), {
    m: T(tx - 0.165, 0.145, tz, 0, 0, PI * 0.45),
    color: '#fff8f2',
  });
  cup(kit, tx + 0.11, 0.06, tz - 0.05, 0.6);
  cup(kit, tx + 0.09, 0.06, tz + 0.08, -0.5);

  // 一侧粉白条纹花边阳伞 + 伞下暖光野餐小提灯 + 草地一角点缀两朵小玫瑰
  parasol(kit, rng, -0.46, 0.02, -0.46, ['#f598b2', '#fff7eb'], 1.02);
  kit.metal.add(cyl(0.008, 0.008, 0.24, 6), { m: T(-0.26, 1.88, -0.26), color: '#dfb158' });
  kit.bulb.add(sphere(0.072, 10, 8), { m: T(-0.26, 1.72, -0.26), color: '#fff0be' });
  addSculptedRose(kit, 0.88, 0.06, 0.56, 0.85, '#ff9db8', rng);
  addSculptedRose(kit, -0.82, 0.06, 0.62, 0.78, '#d8b4f2', rng);

  kit.lights.push({ pos: V(0, 1.05, 0), color: '#ffd184', intensity: 1.6, distance: 5.8 });
}

// ---------------------------------------------------------------------------
// 5. ⛺ 篝火露营（垂弧奶油帆布帐篷 + 掀开系带门帘 + 彩旗串灯 + 呼吸火舌与原木小桌）
// ---------------------------------------------------------------------------
export interface CampfireAnim {
  flames: THREE.Group;
  fireLocal: THREE.Vector3;
}

export function campfireTent(kit: Kit, rng: Rng): CampfireAnim {
  const tz = -0.4;
  const tw = 1.44;
  const td = 1.38;
  const th = 1.38;
  const halfW = tw / 2;

  // 温暖木栈地台 + 铺满账内的柔和毛绒地毯与双抱枕
  kit.wood.add(rbox(tw + 0.22, 0.065, td + 0.22, 0.022), { m: T(0, 0.032, tz), color: '#b58352' });
  kit.canvas.add(rbox(tw - 0.2, 0.05, td - 0.16, 0.022), { m: T(0, 0.082, tz + 0.04), color: '#f7c4d6' });
  kit.canvas.add(sphere(1, 12, 8), { m: T(-0.24, 0.15, tz - 0.26, 0.18, 0.2, 0, 0.21, 0.08, 0.16), color: '#fff6ea' });
  kit.canvas.add(sphere(1, 12, 8), { m: T(0.24, 0.15, tz - 0.24, 0.18, -0.25, 0, 0.2, 0.08, 0.16), color: '#a8dfd2' });

  // 真正带自然垂弧（Catenary Sag）的帆布帐篷顶（ExtrudeGeometry 曲线截面）
  const tentProfile = new THREE.Shape();
  tentProfile.moveTo(-halfW - 0.04, 0.06);
  tentProfile.quadraticCurveTo(-halfW * 0.44, th * 0.56, 0, th + 0.03);
  tentProfile.quadraticCurveTo(halfW * 0.44, th * 0.56, halfW + 0.04, 0.06);
  tentProfile.lineTo(halfW - 0.02, 0.06);
  tentProfile.quadraticCurveTo(halfW * 0.4, th * 0.54, 0, th - 0.04);
  tentProfile.quadraticCurveTo(-halfW * 0.4, th * 0.54, -halfW + 0.02, 0.06);
  tentProfile.closePath();
  const tentCanopy = extrude(tentProfile, td, 0.015, 2, 14);
  tentCanopy.translate(0, 0, -td / 2);
  kit.canvas.add(tentCanopy, { m: T(0, 0, tz), color: '#fbf0dc' });

  // 背面封闭帆布墙
  const backTri = new THREE.Shape();
  backTri.moveTo(-halfW + 0.02, 0.06);
  backTri.quadraticCurveTo(-halfW * 0.4, th * 0.54, 0, th - 0.03);
  backTri.quadraticCurveTo(halfW * 0.4, th * 0.54, halfW - 0.02, 0.06);
  backTri.closePath();
  kit.canvas.add(extrude(backTri, 0.04, 0.008, 1, 12), { m: T(0, 0, tz - td * 0.48), color: '#efe0c4' });

  // 正面优雅向两侧撩起系带的门帘（左/右两片弧形窗帘感布幔）
  for (const s of [-1, 1]) {
    const flap = new THREE.Shape();
    flap.moveTo(0, th - 0.04);
    flap.quadraticCurveTo(s * halfW * 0.42, th * 0.54, s * (halfW - 0.02), 0.06);
    flap.lineTo(s * (halfW - 0.24), 0.06);
    flap.quadraticCurveTo(s * halfW * 0.52, th * 0.45, s * 0.05, th - 0.14);
    flap.closePath();
    kit.canvas.add(extrude(flap, 0.035, 0.01, 1, 12), { m: T(0, 0, tz + td * 0.46), color: '#f3dfbe' });
    // 玫瑰色布艺系带结
    kit.canvas.add(rbox(0.11, 0.045, 0.08, 0.015), {
      m: T(s * halfW * 0.65, 0.46, tz + td * 0.49, 0, 0, s * 0.35),
      color: '#e88ba5',
    });
  }

  // 交叉实木露营支架 + 脊梁横杆 + 顶部风绳木钉
  const slopeLen = Math.hypot(halfW, th);
  const slopeAng = Math.atan2(halfW, th);
  kit.wood.add(cyl(0.034, 0.034, td + 0.38, 10), { m: T(0, th + 0.05, tz, PI / 2, 0, 0), color: '#8c5e37' });
  for (const zEnd of [tz - td * 0.5, tz + td * 0.5]) {
    kit.wood.add(cyl(0.03, 0.036, slopeLen + 0.26, 10), {
      m: T(-halfW * 0.47, th * 0.55, zEnd, 0, 0, -slopeAng),
      color: '#8c5e37',
    });
    kit.wood.add(cyl(0.03, 0.036, slopeLen + 0.26, 10), {
      m: T(halfW * 0.47, th * 0.55, zEnd, 0, 0, slopeAng),
      color: '#8c5e37',
    });
  }

  // 帐篷门楣垂挂的彩色三角露营小旗与 7 颗暖光灯串 + 帐篷内小提灯
  const buntCols = ['#f49ab5', '#a8dfd2', '#f7d88a', '#cdb8ea', '#f49ab5'];
  for (let i = 0; i < 5; i++) {
    const u = (i / 4) * 2 - 1;
    const fx = u * 0.44;
    const fy = 1.06 - (1 - u * u) * 0.14;
    const tri = new THREE.Shape();
    tri.moveTo(-0.065, 0);
    tri.lineTo(0.065, 0);
    tri.lineTo(0, -0.11);
    tri.closePath();
    kit.canvas.add(extrude(tri, 0.012, 0.003, 1, 4), { m: T(fx, fy, tz + td * 0.52), color: buntCols[i] });
    kit.bulb.add(sphere(0.036, 8, 6), { m: T(fx, fy + 0.02, tz + td * 0.535), color: '#fff1be' });
  }
  kit.bulb.add(sphere(0.065, 10, 8), { m: T(0, 0.96, tz + 0.18), color: '#ffe59c' });

  // 前方河卵石围成的篝火坑（中心 x = -0.14, z = 0.64）
  const fx = -0.14;
  const fz = 0.64;
  kit.stone.add(cyl(0.32, 0.34, 0.03, 16), { m: T(fx, 0.015, fz), color: '#4c4138' });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2;
    const rad = 0.31 + rng.jitter(0.02);
    kit.stone.add(sphere(rng.range(0.078, 0.11), 8, 6), {
      m: T(fx + Math.cos(a) * rad, 0.058, fz + Math.sin(a) * rad, rng.jitter(0.2), a, rng.jitter(0.2), 1.25, 0.72, 0.95),
      color: vary(rng.pick([P.stone, P.stoneWarm, '#bfb6a8']), rng, 0.04, 0.03, 0),
    });
  }
  // 交叉原木柴火
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2 + 0.25;
    kit.wood.add(cyl(0.032, 0.042, 0.44, 8), {
      m: T(fx + Math.cos(a) * 0.04, 0.095, fz + Math.sin(a) * 0.04, 0.38, a, PI / 2 - 0.38),
      color: i % 2 === 0 ? '#6e4526' : '#59361e',
    });
  }

  // 会呼吸摇曳的 3 层精雕火舌组（放入 kit.extras 供动态跳动）
  const flames = new THREE.Group();
  flames.position.set(fx, 0.12, fz);
  const fBuild = new GeoBuilder();
  // 外层橙红火舌
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + 0.4;
    fBuild.add(sphere(1, 8, 6), {
      m: T(Math.cos(a) * 0.055, 0.1, Math.sin(a) * 0.055, 0.18, a, 0.15, 0.07, 0.16, 0.065),
      color: '#ff7d2e',
    });
  }
  // 中层琥珀火苗 + 中心明黄焰心
  fBuild.add(sphere(1, 10, 8), { m: T(0, 0.16, 0, 0, 0, 0, 0.095, 0.21, 0.095), color: '#ffb338' });
  fBuild.add(sphere(1, 8, 6), { m: T(0.015, 0.13, -0.01, 0, 0, 0, 0.058, 0.14, 0.058), color: '#fff08a' });
  const flameMesh = new THREE.Mesh(fBuild.build(), M.lantern);
  flames.add(flameMesh);
  kit.extras.push(flames);

  // 篝火旁的雕琢原木坐凳（带搭在上面的奶油格纹小毛毯）与露营折叠小方桌、热可可杯
  kit.wood.add(cyl(0.115, 0.115, 0.72, 12), { m: T(0.56, 0.115, 0.56, 0, -0.45, PI / 2), color: '#9c6b3f' });
  kit.canvas.add(rbox(0.28, 0.04, 0.24, 0.015), { m: T(0.56, 0.225, 0.56, 0, -0.45, 0), color: '#f7b8cc' });
  kit.wood.add(rbox(0.32, 0.03, 0.26, 0.01), { m: T(0.32, 0.22, 0.34, 0, 0.3, 0), color: '#b58453' });
  for (const sx of [-0.12, 0.12]) {
    for (const sz of [-0.09, 0.09]) {
      kit.wood.add(cyl(0.014, 0.014, 0.22, 6), { m: T(0.32 + sx, 0.11, 0.34 + sz), color: '#8a5d36' });
    }
  }
  cup(kit, 0.32, 0.235, 0.34, 1.1);

  kit.lights.push({ pos: V(fx, 0.45, fz), color: '#ffa84a', intensity: 2.2, distance: 7.2 });
  return { flames, fireLocal: V(fx, 0.18, fz) };
}

// ---------------------------------------------------------------------------
// 6. 🌸 花藤秋千（拱形欧式白木花架 + 垂瀑紫藤与立体玫瑰 + 微风轻晃的双人秋千椅）
// ---------------------------------------------------------------------------
export interface SwingAnim {
  seatPivot: THREE.Group;
}

export function flowerSwing(kit: Kit, rng: Rng): SwingAnim {
  const span = 1.62;
  const h = 2.04;
  const legSpread = 0.52;

  // 左右雕花白木双柱格栅花架（代替简单斜木条，像英式花园花门秋千）
  for (const s of [-1, 1]) {
    const x = s * (span / 2);
    // 雕花方石基座
    kit.stone.add(rbox(0.28, 0.1, legSpread + 0.32, 0.025), { m: T(x, 0.05, 0), color: '#f2eadc' });
    // 前后两根立柱 + 顶端车床圆球柱头
    for (const sz of [-1, 1]) {
      const z = sz * (legSpread / 2);
      kit.wood.add(rbox(0.088, h, 0.088, 0.02), { m: T(x, h / 2 + 0.05, z), color: '#faf4ea' });
      kit.wood.add(sphere(0.062, 10, 8), { m: T(x, h + 0.14, z), color: '#faf4ea' });
    }
    // 侧面浪漫菱形/横条木格栅
    for (let k = 0; k < 5; k++) {
      const gy = 0.38 + k * 0.34;
      kit.wood.add(rbox(0.042, 0.036, legSpread, 0.008), { m: T(x, gy, 0), color: '#f2eadc' });
    }
    kit.wood.add(rbox(0.036, h * 0.78, 0.036, 0.008), { m: T(x, h * 0.48, 0), color: '#f2eadc' });
    // 柱脚盛放的立体玫瑰花丛
    addRoseCluster(kit, rng, x, 0.12, 0, 0.26, 0.12, 0.38, 7);
  }

  // 顶部优雅拱形花门檐梁（5 根弧形花架横木 + 雕花牛腿托）
  kit.wood.add(rbox(span + 0.48, 0.11, 0.12, 0.025), { m: T(0, h + 0.02, 0), color: '#faf4ea' });
  for (const sz of [-0.24, 0.24]) {
    kit.wood.add(rbox(span + 0.38, 0.075, 0.075, 0.018), { m: T(0, h + 0.09, sz), color: '#f5ede0' });
  }
  for (let i = 0; i < 7; i++) {
    const rx = -span * 0.56 + (i / 6) * (span * 1.12);
    kit.wood.add(rbox(0.06, 0.06, legSpread + 0.38, 0.015), { m: T(rx, h + 0.14, 0), color: '#faf4ea' });
  }
  // 顶梁两端弧形木托架
  for (const s of [-1, 1]) {
    const brace = [V(s * (span / 2 - 0.04), h - 0.36, 0), V(s * (span / 2 - 0.12), h - 0.12, 0), V(s * (span / 2 - 0.38), h, 0)];
    kit.wood.add(taperTube(brace, () => 0.028, 8, 8), { color: '#f2eadc' });
  }

  // 顶梁满铺的立体玫瑰花拱 + 9 串垂坠摇曳的紫藤花瀑
  addRoseCluster(kit, rng, 0, h + 0.18, 0, span * 0.54, 0.15, 0.26, 18);
  for (let i = 0; i < 9; i++) {
    const vx = -span * 0.46 + (i / 8) * span * 0.92;
    const vz = (i % 2 === 0 ? 1 : -1) * 0.16;
    addWisteriaRaceme(kit, vx, h + 0.05, vz, rng.range(0.32, 0.58), rng);
  }
  // 顶梁下方 5 颗暖光小夜灯
  for (let i = 0; i < 5; i++) {
    const lx = -0.6 + i * 0.3;
    kit.bulb.add(sphere(0.04, 8, 6), { m: T(lx, h - 0.05, 0.12), color: '#fff2c2' });
  }

  // 会随微风轻轻晃动的双人秋千座椅（以顶梁 y = h 为摆动枢轴）
  const seatPivot = new THREE.Group();
  seatPivot.position.set(0, h, 0);
  const ropeLen = h - 0.54;
  const seatW = 1.08;
  const woodB = new GeoBuilder();
  const metalB = new GeoBuilder();
  const canvasB = new GeoBuilder();

  for (const s of [-1, 1]) {
    const rx = s * (seatW * 0.45);
    // 顶部黄铜挂环 + 双股麻绳
    metalB.add(new THREE.TorusGeometry(0.036, 0.01, 6, 12), { m: T(rx, -0.02, 0, 0, PI / 2, 0), color: '#dfb158' });
    woodB.add(cyl(0.015, 0.015, ropeLen, 8), { m: T(rx, -ropeLen / 2, -0.04), color: '#c9a36e' });
    woodB.add(cyl(0.015, 0.015, ropeLen, 8), { m: T(rx, -ropeLen / 2, 0.14), color: '#c9a36e' });
    // 两侧弧形木扶手
    woodB.add(rbox(0.055, 0.24, 0.44, 0.015), { m: T(s * (seatW / 2), -ropeLen + 0.13, 0.03), color: '#faf4ea' });
  }
  // 镂空木条座板 + 舒适微仰的木条靠背
  for (let i = 0; i < 4; i++) {
    woodB.add(rbox(seatW, 0.042, 0.085, 0.012), { m: T(0, -ropeLen, -0.11 + i * 0.1), color: '#fff9f0' });
  }
  for (let i = 0; i < 7; i++) {
    const sx = -seatW * 0.42 + (i / 6) * seatW * 0.84;
    woodB.add(rbox(0.075, 0.42, 0.036, 0.01), { m: T(sx, -ropeLen + 0.23, -0.17, -0.18, 0, 0), color: '#fff9f0' });
  }
  woodB.add(rbox(seatW + 0.06, 0.065, 0.05, 0.016), { m: T(0, -ropeLen + 0.44, -0.21, -0.18, 0, 0), color: '#f5ede0' });
  // 蓬松软垫与两只温柔抱枕
  canvasB.add(rbox(seatW - 0.12, 0.065, 0.36, 0.028), { m: T(0, -ropeLen + 0.05, 0.03), color: '#fce3ec' });
  canvasB.add(sphere(1, 10, 8), { m: T(-0.26, -ropeLen + 0.18, -0.07, -0.15, 0.2, 0, 0.16, 0.13, 0.07), color: '#f7a8c4' });
  canvasB.add(sphere(1, 10, 8), { m: T(0.26, -ropeLen + 0.18, -0.07, -0.15, -0.2, 0, 0.16, 0.13, 0.07), color: '#d4b5f2' });

  const wMesh = new THREE.Mesh(woodB.build(), M.wood);
  const mMesh = new THREE.Mesh(metalB.build(), M.metal);
  const cMesh = new THREE.Mesh(canvasB.build(), M.canvas);
  wMesh.castShadow = wMesh.receiveShadow = true;
  cMesh.castShadow = cMesh.receiveShadow = true;
  seatPivot.add(wMesh, mMesh, cMesh);
  kit.extras.push(seatPivot);

  kit.lights.push({ pos: V(0, 1.6, 0.12), color: '#ffd494', intensity: 1.7, distance: 6.2 });
  return { seatPivot };
}

// ---------------------------------------------------------------------------
// 7. ⛲ 许愿喷泉（古典阶梯雕花白石双层水钵 + 四面铜狮涌水口 + 莲花喷头 + 涟漪花瓣）
// ---------------------------------------------------------------------------
export function wishingFountain(kit: Kit, rng: Rng): void {
  const rOuter = 1.12;

  // 双层八角/圆形古典阶梯基座与卷唇雕塑下水钵
  kit.stone.add(cyl(rOuter + 0.08, rOuter + 0.14, 0.09, 8), { m: T(0, 0.045, 0), color: '#eee5d6' });
  kit.stone.add(
    lathe(
      [
        [0, 0.08],
        [rOuter - 0.16, 0.08],
        [rOuter - 0.16, 0.44],
        [rOuter + 0.06, 0.46],
        [rOuter + 0.09, 0.42],
        [rOuter + 0.04, 0.36],
        [rOuter + 0.02, 0.14],
        [rOuter + 0.08, 0.09],
      ],
      28,
    ),
    { color: '#f7f1e6' },
  );
  // 池沿外侧 8 根古典雕花柱饰
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2;
    kit.stone.add(rbox(0.11, 0.32, 0.09, 0.025), {
      m: T(Math.cos(a) * (rOuter + 0.01), 0.25, Math.sin(a) * (rOuter + 0.01), 0, -a, 0),
      color: '#f2eadb',
    });
  }

  // 底层碧蓝发光池水 + 同心水波涟漪圈
  kit.glass.add(cyl(rOuter - 0.15, rOuter - 0.15, 0.05, 28), {
    m: T(0, 0.37, 0),
    color: '#78d8d0',
    attrs: { glow: 0.55 },
  });
  for (const rr of [0.38, 0.62, 0.84]) {
    kit.glass.add(new THREE.TorusGeometry(rr, 0.01, 5, 28), {
      m: T(0, 0.402, 0, PI / 2, 0, 0),
      color: '#e6fdff',
      attrs: { glow: 0.8 },
    });
  }

  // 池面漂浮的立体玫瑰与许愿金币微光
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2 + 0.25;
    const pr = rng.range(0.48, 0.78);
    addSculptedRose(kit, Math.cos(a) * pr, 0.41, Math.sin(a) * pr, 0.68, i % 2 === 0 ? '#ff9db8' : '#ffd2e3', rng);
  }

  // 中央精雕古典曲线石柱 + 莲瓣卷边上层水钵 + 顶层莲花喷水冠
  kit.stone.add(
    lathe(
      [
        [0, 0.36],
        [0.34, 0.36],
        [0.32, 0.46],
        [0.2, 0.58],
        [0.16, 0.86],
        [0.24, 0.96],
        [0.54, 1.06],
        [0.6, 1.16],
        [0.54, 1.18],
        [0.44, 1.12],
        [0.18, 1.04],
        [0.14, 1.38],
        [0.22, 1.48],
        [0.16, 1.56],
        [0.08, 1.62],
        [0, 1.65],
      ],
      26,
    ),
    { color: '#f8f2e8' },
  );
  // 上层水钵水面 + 4 只古典金色出水口
  kit.glass.add(cyl(0.49, 0.49, 0.04, 24), { m: T(0, 1.13, 0), color: '#8ae4dc', attrs: { glow: 0.68 } });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2;
    kit.metal.add(sphere(0.055, 8, 6), { m: T(Math.cos(a) * 0.56, 1.12, Math.sin(a) * 0.56), color: '#dfb158' });
    // 上钵垂落到下池的晶莹水柱
    const dropArc: THREE.Vector3[] = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      const r = 0.57 + t * 0.24;
      const y = 1.12 - t * t * 0.74;
      dropArc.push(V(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    kit.glass.add(taperTube(dropArc, (t) => 0.018 + t * 0.01, 6, 8), { color: '#e2fcff', attrs: { glow: 0.72 } });
  }

  // 顶端金色莲花喷头与 8 道晶莹顶泉水弧（再叠加 entities.ts 里的 fountainSpray 实时飞溅水花！）
  kit.metal.add(lathe([[0, 1.62], [0.09, 1.64], [0.11, 1.71], [0.05, 1.76], [0, 1.79]], 14), { color: '#e6b455' });
  kit.bulb.add(sphere(0.085, 10, 8), { m: T(0, 1.82, 0, 0, 0, 0, 0.85, 1.35, 0.85), color: '#dcfbff' });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2 + PI / 8;
    const arc: THREE.Vector3[] = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      const r = 0.04 + t * 0.36;
      const y = 1.78 + Math.sin(t * PI) * 0.2 - t * 0.65;
      arc.push(V(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    kit.glass.add(taperTube(arc, (t) => 0.014 + t * 0.008, 5, 8), { color: '#e4fdff', attrs: { glow: 0.75 } });
  }

  // 喷泉四角盛放的立体玫瑰花丛
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + PI / 4;
    addRoseCluster(kit, rng, Math.cos(a) * (rOuter + 0.15), 0.08, Math.sin(a) * (rOuter + 0.15), 0.24, 0.08, 0.24, 5);
  }

  kit.lights.push({ pos: V(0, 1.2, 0), color: '#ffe4a0', intensity: 1.95, distance: 6.8 });
}

// ---------------------------------------------------------------------------
// 8. 🎠 旋转木马（凹弧童话条纹伞顶 + 24 片荷叶花边檐口 + 贝塞尔曲线雕塑奔马）
// ---------------------------------------------------------------------------
export interface CarouselAnim {
  rotor: THREE.Group;
  horses: THREE.Group[];
}

/** 用平滑贝塞尔曲线剪影 + 立体圆角倒角挤出（ExtrudeGeometry）雕刻出优雅的童话小木马！ */
function buildSculptedHorse(bodyColor: string, saddleColor: string, maneColor: string): THREE.Group {
  const g = new THREE.Group();

  // 1. 小马躯干、优雅弯颈、俏皮马头、跃起前蹄与舒展后腿（平滑 Bezier 侧影）
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-0.24, 0.02); // 臀部后沿
  bodyShape.quadraticCurveTo(-0.28, -0.08, -0.25, -0.21); // 后腿上部
  bodyShape.quadraticCurveTo(-0.28, -0.26, -0.32, -0.25); // 舒展后蹄
  bodyShape.quadraticCurveTo(-0.23, -0.17, -0.15, -0.09); // 后腹
  bodyShape.quadraticCurveTo(0.0, -0.11, 0.11, -0.07); // 胸腹弧线
  bodyShape.quadraticCurveTo(0.18, -0.15, 0.26, -0.18); // 跃起前膝
  bodyShape.quadraticCurveTo(0.29, -0.22, 0.25, -0.25); // 前蹄弯起
  bodyShape.quadraticCurveTo(0.18, -0.18, 0.13, -0.02); // 胸口
  bodyShape.quadraticCurveTo(0.22, 0.09, 0.21, 0.24); // 拱起的优雅马颈
  bodyShape.quadraticCurveTo(0.28, 0.22, 0.34, 0.17); // 俏皮吻部
  bodyShape.quadraticCurveTo(0.35, 0.23, 0.29, 0.29); // 鼻梁
  bodyShape.quadraticCurveTo(0.23, 0.34, 0.19, 0.37); // 小马尖耳
  bodyShape.quadraticCurveTo(0.15, 0.32, 0.13, 0.26); // 后脑
  bodyShape.quadraticCurveTo(0.1, 0.14, 0.05, 0.08); // 颈背
  bodyShape.quadraticCurveTo(-0.08, 0.07, -0.24, 0.02); // 马背回到臀部

  const bodyGeo = extrude(bodyShape, 0.11, 0.034, 1, 5);
  bodyGeo.translate(0, 0, -0.055);
  // 旋转使马头朝向 +Z（与切线奔跑方向一致）
  bodyGeo.rotateY(-PI / 2);

  // 2. 飘逸的 S 形鬃毛与蓬松马尾（单独曲线剪影挤出）
  const maneShape = new THREE.Shape();
  maneShape.moveTo(0.16, 0.32);
  maneShape.quadraticCurveTo(0.06, 0.26, 0.07, 0.16);
  maneShape.quadraticCurveTo(0.02, 0.11, 0.05, 0.06);
  maneShape.quadraticCurveTo(0.12, 0.12, 0.15, 0.26);
  maneShape.closePath();
  const maneGeo = extrude(maneShape, 0.06, 0.018, 1, 4);
  maneGeo.translate(0, 0, -0.03);
  maneGeo.rotateY(-PI / 2);

  const tailShape = new THREE.Shape();
  tailShape.moveTo(-0.23, 0.03);
  tailShape.quadraticCurveTo(-0.34, 0.06, -0.37, -0.05);
  tailShape.quadraticCurveTo(-0.4, -0.15, -0.34, -0.19);
  tailShape.quadraticCurveTo(-0.32, -0.09, -0.24, -0.03);
  tailShape.closePath();
  const tailGeo = extrude(tailShape, 0.055, 0.018, 1, 4);
  tailGeo.translate(0, 0, -0.0275);
  tailGeo.rotateY(-PI / 2);

  const b = new GeoBuilder();
  b.add(bodyGeo, { color: bodyColor });
  b.add(maneGeo, { color: maneColor });
  b.add(tailGeo, { color: maneColor });

  // 华丽层叠马鞍毯与金色缰绳点缀
  b.add(rbox(0.2, 0.08, 0.2, 0.035), { m: T(0, 0.05, -0.03), color: saddleColor });
  b.add(rbox(0.215, 0.028, 0.22, 0.012), { m: T(0, 0.02, -0.03), color: '#ecc060' });
  // 小马双目（深栗色圆珠）
  for (const s of [-1, 1]) {
    b.add(sphere(0.016, 6, 5), { m: T(s * 0.075, 0.26, 0.24), color: '#3b2d2f' });
  }

  const mesh = new THREE.Mesh(b.build(), M.plaster);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  return g;
}

export function fairyCarousel(kit: Kit, _rng: Rng): CarouselAnim {
  const R = 1.3;
  const canopyY = 2.08;
  const apexY = 3.04;

  // 三层阶梯奶油与鎏金圆形底座 + 周边矮雕花金柱
  kit.stone.add(cyl(R + 0.16, R + 0.2, 0.08, 28), { m: T(0, 0.04, 0), color: '#f3ebdc' });
  kit.wood.add(cyl(R + 0.06, R + 0.08, 0.09, 28), { m: T(0, 0.125, 0), color: '#e6b868' });
  kit.plaster.add(cyl(R, R, 0.05, 28), { m: T(0, 0.195, 0), color: '#fff9ef' });
  // 底座边缘一圈小金球栏柱
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * PI * 2;
    kit.metal.add(cyl(0.018, 0.022, 0.18, 6), { m: T(Math.cos(a) * (R - 0.03), 0.28, Math.sin(a) * (R - 0.03)), color: '#e6b455' });
    kit.metal.add(sphere(0.028, 7, 5), { m: T(Math.cos(a) * (R - 0.03), 0.38, Math.sin(a) * (R - 0.03)), color: '#f2c86c' });
  }

  // 中央雕花鎏金镜面柱
  kit.plaster.add(
    lathe(
      [
        [0, 0.22],
        [0.34, 0.22],
        [0.3, 0.32],
        [0.23, 0.44],
        [0.22, canopyY - 0.26],
        [0.31, canopyY - 0.1],
        [0.36, canopyY],
        [0, canopyY],
      ],
      20,
    ),
    { color: '#fff5e5' },
  );
  for (const h of [0.34, 0.92, 1.5, canopyY - 0.12]) {
    kit.metal.add(new THREE.TorusGeometry(0.245, 0.026, 8, 20), { m: T(0, h, 0, PI / 2, 0, 0), color: '#e6b455' });
  }

  // 优雅内凹曲线的童话条纹伞顶（LatheGeometry 真正柔和凹弧轮廓，绝非生硬圆锥！）
  const canopyProfile: [number, number][] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const r = (R + 0.14) * Math.pow(1 - t, 1.28);
    const y = canopyY + Math.pow(t, 0.85) * (apexY - canopyY);
    canopyProfile.push([r, y]);
  }
  const rawCanopy = lathe(canopyProfile, 32);
  const stripedRoof = stripeGeometry(rawCanopy, (cx, _cy, cz) => {
    const a = Math.atan2(cz, cx) + PI;
    const seg = Math.floor((a / (PI * 2)) * 16);
    return seg % 2 === 0 ? '#f499b5' : '#fff8ec';
  });
  kit.canvas.add(stripedRoof, { keep: true });

  // 24 片立体波浪荷叶边帷幔（Scalloped Valance）+ 金边饰带 + 16 颗游乐园暖光灯泡
  kit.metal.add(cyl(R + 0.15, R + 0.15, 0.085, 32), { m: T(0, canopyY - 0.01, 0), color: '#e6b455' });
  const scallops = 24;
  for (let i = 0; i < scallops; i++) {
    const a = (i / scallops) * PI * 2;
    const sx = Math.cos(a) * (R + 0.12);
    const sz = Math.sin(a) * (R + 0.12);
    kit.canvas.add(cyl(0.11, 0.11, 0.032, 12), {
      m: T(sx, canopyY - 0.085, sz, PI / 2, -a + PI / 2, 0),
      color: i % 2 === 0 ? '#f499b5' : '#fff8ec',
    });
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * PI * 2;
    kit.bulb.add(sphere(0.044, 8, 6), {
      m: T(Math.cos(a) * (R + 0.11), canopyY - 0.055, Math.sin(a) * (R + 0.11)),
      color: '#fff2be',
    });
  }

  // 顶冠金色莲座 + 发光童话星芒
  kit.metal.add(lathe([[0, apexY - 0.04], [0.16, apexY - 0.02], [0.12, apexY + 0.08], [0.05, apexY + 0.16], [0, apexY + 0.24]], 14), {
    color: '#ecc060',
  });
  kit.bulb.add(sphere(0.08, 10, 8), { m: T(0, apexY + 0.28, 0, 0, 0, 0, 0.8, 1.45, 0.8), color: '#fff4c2' });

  // 可旋转木马转盘（4 根黄铜杆 + 4 匹平滑雕塑马卡龙色小木马）
  const rotor = new THREE.Group();
  rotor.name = 'carousel-rotor';
  const poleBuilder = new GeoBuilder();
  const rHorse = 0.82;
  const horseSpecs: [string, string, string][] = [
    ['#fff8f0', '#f499b5', '#f2c86b'], // 奶油白马 + 樱粉鞍 + 金鬃
    ['#fad0de', '#82c8bd', '#fff8ef'], // 樱粉小马 + 薄荷鞍 + 奶白鬃
    ['#b5e3d8', '#f499b5', '#fff8ef'], // 薄荷小马 + 樱粉鞍 + 奶白鬃
    ['#fae0b0', '#c8a8e8', '#fff8ef'], // 杏黄小马 + 紫藤鞍 + 奶白鬃
  ];
  const horses: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2;
    const hx = Math.cos(a) * rHorse;
    const hz = Math.sin(a) * rHorse;
    poleBuilder.add(cyl(0.022, 0.022, canopyY - 0.22, 10), {
      m: T(hx, (canopyY + 0.22) / 2, hz),
      color: '#e6b455',
    });
    // 杆头与杆脚金环
    poleBuilder.add(sphere(0.036, 8, 6), { m: T(hx, 0.24, hz), color: '#ecc060' });
    poleBuilder.add(sphere(0.036, 8, 6), { m: T(hx, canopyY - 0.06, hz), color: '#ecc060' });
    const [bodyCol, saddleCol, maneCol] = horseSpecs[i];
    const horse = buildSculptedHorse(bodyCol, saddleCol, maneCol);
    horse.position.set(hx, 0.88, hz);
    horse.rotation.y = -a + PI;
    rotor.add(horse);
    horses.push(horse);
  }
  const polesMesh = new THREE.Mesh(poleBuilder.build(), M.metal);
  polesMesh.castShadow = true;
  rotor.add(polesMesh);
  kit.extras.push(rotor);

  kit.lights.push({ pos: V(0, 1.65, 0), color: '#ffd58a', intensity: 2.3, distance: 7.8 });
  return { rotor, horses };
}

// ---------------------------------------------------------------------------
// 9. 🎈 马卡龙热气球（八角木停泊台 + 16 瓣鼓胀质感马卡龙球囊 + 装饰彩旗带 + 藤编吊篮）
// ---------------------------------------------------------------------------
export interface BalloonAnim {
  floater: THREE.Group;
}

/** 构造真实 16 瓣充气鼓胀（Gore Puffing）的热气球囊体 */
function buildPuffedEnvelope(): THREE.BufferGeometry {
  const segR = 48; // 每瓣 3 段，16 瓣丝滑鼓胀
  const rings = 14;
  const profile: [number, number][] = [
    [0.34, 1.66],
    [0.44, 1.84],
    [0.62, 2.08],
    [0.84, 2.36],
    [1.04, 2.66],
    [1.18, 2.96],
    [1.24, 3.24],
    [1.22, 3.5],
    [1.12, 3.74],
    [0.94, 3.94],
    [0.7, 4.1],
    [0.44, 4.2],
    [0.2, 4.26],
    [0.0, 4.28],
  ];
  const positions: number[] = [];
  const indices: number[] = [];
  for (let iy = 0; iy < rings; iy++) {
    const [baseR, y] = profile[iy];
    const puffAmt = Math.sin((iy / (rings - 1)) * PI) * 0.055;
    for (let ix = 0; ix <= segR; ix++) {
      const u = ix / segR;
      const a = u * PI * 2;
      // 16 瓣纵向充气弧形鼓胀
      const lobe = Math.abs(Math.sin(a * 8));
      const r = baseR + puffAmt * Math.pow(lobe, 0.7);
      positions.push(Math.cos(a) * r, y, Math.sin(a) * r);
    }
  }
  const stride = segR + 1;
  for (let iy = 0; iy < rings - 1; iy++) {
    for (let ix = 0; ix < segR; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function macaronBalloon(kit: Kit, _rng: Rng): BalloonAnim {
  // 八角石台 + 木板停泊甲板 + 4 根系留木桩与彩旗
  kit.stone.add(cyl(1.02, 1.1, 0.08, 8), { m: T(0, 0.04, 0), color: '#ece3d5' });
  kit.wood.add(cyl(0.88, 0.88, 0.06, 8), { m: T(0, 0.095, 0), color: '#c4935e' });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + PI / 4;
    const ax = Math.cos(a) * 0.82;
    const az = Math.sin(a) * 0.82;
    kit.wood.add(cyl(0.045, 0.055, 0.28, 10), { m: T(ax, 0.19, az), color: '#8f6036' });
    kit.metal.add(sphere(0.048, 8, 6), { m: T(ax, 0.34, az), color: '#dfb158' });
    const ropePts = catenary(V(ax, 0.26, az), V(Math.cos(a) * 0.35, 0.58, Math.sin(a) * 0.35), 0.06, 8);
    kit.wood.add(taperTube(ropePts, () => 0.013, 5, 8), { color: '#cba673' });
  }

  // 整体轻盈起伏悬浮组（藤编吊篮 + 燃烧器 + 16 瓣鼓胀马卡龙球囊 + 赤道装饰彩旗带）
  const floater = new THREE.Group();
  floater.name = 'balloon-floater';

  const basketB = new GeoBuilder();
  const metalB = new GeoBuilder();
  const bulbB = new GeoBuilder();
  const canvasB = new GeoBuilder();

  // 精雕藤编吊篮（编织肋条 + 深棕包皮护角 + 上沿厚藤圈）
  const basketY = 0.56;
  basketB.add(rbox(0.68, 0.5, 0.68, 0.055), { m: T(0, basketY + 0.25, 0), color: '#c79258' });
  for (const h of [0.1, 0.24, 0.38]) {
    basketB.add(rbox(0.71, 0.032, 0.71, 0.015), { m: T(0, basketY + h, 0), color: '#b07b44' });
  }
  basketB.add(rbox(0.74, 0.075, 0.74, 0.03), { m: T(0, basketY + 0.5, 0), color: '#8f5d32' });
  // 4 只挂在篮外的马卡龙小沙袋
  const bagCols = ['#f49ab5', '#98d6c8', '#f6d48f', '#cdb8ea'];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2;
    canvasB.add(sphere(0.068, 8, 6), {
      m: T(Math.cos(a) * 0.38, basketY + 0.34, Math.sin(a) * 0.38, 0, 0, 0, 0.85, 1.28, 0.85),
      color: bagCols[i],
    });
  }

  // 黄铜燃烧器框架、4 根钢索与双层温暖火苗
  const throatY = 1.68;
  metalB.add(new THREE.TorusGeometry(0.28, 0.018, 6, 16), { m: T(0, 1.38, 0, PI / 2, 0, 0), color: '#dfb158' });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + PI / 4;
    const p0 = V(Math.cos(a) * 0.3, basketY + 0.5, Math.sin(a) * 0.3);
    const p1 = V(Math.cos(a) * 0.34, throatY, Math.sin(a) * 0.34);
    metalB.add(taperTube([p0, p0.clone().lerp(p1, 0.5), p1], () => 0.013, 6, 5), { color: '#dfb158' });
  }
  bulbB.add(sphere(0.125, 10, 8), { m: T(0, 1.46, 0, 0, 0, 0, 0.85, 1.45, 0.85), color: '#ffb84d' });
  bulbB.add(sphere(0.075, 8, 6), { m: T(0, 1.56, 0, 0, 0, 0, 0.72, 1.4, 0.72), color: '#fff3a8' });

  // 16 瓣充气鼓胀马卡龙条纹球囊 + 顶部金色冠帽 + 赤道波浪装饰彩旗环
  const rawEnvelope = buildPuffedEnvelope();
  const goreCols = ['#f59bb7', '#fff7ea', '#98d6c8', '#fff7ea', '#cdb8ea', '#fff7ea', '#f7d894', '#fff7ea'];
  const stripedEnvelope = stripeGeometry(rawEnvelope, (cx, cy, cz) => {
    if (cy > 3.1 && cy < 3.38) return '#f6d07a';
    const a = Math.atan2(cz, cx) + PI;
    const seg = Math.floor((a / (PI * 2)) * 16);
    return goreCols[seg % goreCols.length];
  });
  // 赤道下方 16 片金色小彩旗流苏
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * PI * 2;
    const tri = new THREE.Shape();
    tri.moveTo(-0.12, 0);
    tri.lineTo(0.12, 0);
    tri.lineTo(0, -0.2);
    tri.closePath();
    canvasB.add(extrude(tri, 0.015, 0.004, 1, 4), {
      m: T(Math.cos(a) * 1.25, 3.12, Math.sin(a) * 1.25, 0, -a + PI / 2, 0),
      color: i % 2 === 0 ? '#f49ab5' : '#f6d07a',
    });
  }
  metalB.add(sphere(0.12, 10, 8), { m: T(0, 4.28, 0, 0, 0, 0, 1.2, 0.65, 1.2), color: '#ecc060' });

  const envMesh = new THREE.Mesh(stripedEnvelope, M.canvas);
  envMesh.castShadow = envMesh.receiveShadow = true;
  const basketMesh = new THREE.Mesh(basketB.build(), M.wood);
  basketMesh.castShadow = basketMesh.receiveShadow = true;
  const canvasMesh = new THREE.Mesh(canvasB.build(), M.canvas);
  canvasMesh.castShadow = true;
  const metalMesh = new THREE.Mesh(metalB.build(), M.metal);
  const bulbMesh = new THREE.Mesh(bulbB.build(), M.lantern);
  floater.add(envMesh, basketMesh, canvasMesh, metalMesh, bulbMesh);

  kit.extras.push(floater);
  kit.lights.push({ pos: V(0, 1.55, 0), color: '#ffc978', intensity: 2.0, distance: 7.2 });
  return { floater };
}

// ---------------------------------------------------------------------------
// 水景精雕：🦢 随波轻轻摇曳的天鹅脚踏船（独立 Group） + 🪷 双层莲花许愿河灯
// ---------------------------------------------------------------------------

/** 构造一艘优雅精致的白色天鹅脚踏船（带三层雕塑羽翼、珍珠金皇冠与粉白遮阳顶棚） */
export function buildSwanBoatMesh(rng: Rng): THREE.Group {
  const g = new THREE.Group();
  const bodyB = new GeoBuilder();
  const canvasB = new GeoBuilder();
  const metalB = new GeoBuilder();

  // 流线型白瓷天鹅船身 + 船尾上翘羽尾
  bodyB.add(sphere(1, 18, 12), { m: T(0, 0.09, 0, 0, 0, 0, 0.44, 0.19, 0.68), color: '#ffffff' });
  bodyB.add(sphere(1, 10, 8), { m: T(0, 0.22, -0.58, -0.45, 0, 0, 0.24, 0.11, 0.26), color: '#ffffff' });
  // 粉色双人座舱与软垫
  canvasB.add(rbox(0.5, 0.14, 0.44, 0.04), { m: T(0, 0.19, -0.06), color: '#f7b2c8' });
  canvasB.add(rbox(0.46, 0.22, 0.08, 0.03), { m: T(0, 0.3, -0.25, -0.15, 0, 0), color: '#fce0eb' });

  // 左右两侧 3 层叠羽翅膀（立体雕塑感！）
  for (const s of [-1, 1]) {
    for (let layer = 0; layer < 3; layer++) {
      bodyB.add(sphere(1, 10, 8), {
        m: T(
          s * (0.37 + layer * 0.02),
          0.22 + layer * 0.045,
          -0.02 - layer * 0.11,
          0.22 - layer * 0.05,
          s * (0.14 + layer * 0.04),
          -s * (0.28 + layer * 0.08),
          0.1,
          0.17 - layer * 0.02,
          0.42 - layer * 0.06,
        ),
        color: layer === 1 ? '#fdfaf3' : '#ffffff',
      });
    }
  }

  // 优雅 S 形鹅颈 + 雕塑头部、深棕圆眼、橘红扁喙与珍珠迷你金冠
  const neckPts = [
    V(0, 0.18, 0.5),
    V(0, 0.42, 0.68),
    V(0, 0.68, 0.6),
    V(0, 0.88, 0.66),
    V(0, 0.94, 0.74),
  ];
  bodyB.add(taperTube(neckPts, (t) => 0.105 * (1 - t * 0.44), 10, 14), { color: '#ffffff' });
  bodyB.add(sphere(0.115, 12, 10), { m: T(0, 0.94, 0.76, 0, 0, 0, 0.86, 0.92, 1.18), color: '#ffffff' });
  bodyB.add(sphere(0.068, 8, 6), { m: T(0, 0.91, 0.91, 0.14, 0, 0, 0.78, 0.46, 1.38), color: '#f28b30' });
  for (const s of [-1, 1]) {
    bodyB.add(sphere(0.018, 6, 5), { m: T(s * 0.082, 0.97, 0.81), color: '#33292b' });
  }
  // 迷你金皇冠
  metalB.add(cyl(0.062, 0.046, 0.07, 8), { m: T(0, 1.07, 0.75), color: '#ecc060' });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2;
    metalB.add(sphere(0.016, 6, 5), { m: T(Math.cos(a) * 0.055, 1.115, 0.75 + Math.sin(a) * 0.055), color: '#fff8e4' });
  }

  // 座舱上方小巧浪漫的粉白条纹遮阳篷
  for (const s of [-1, 1]) {
    metalB.add(cyl(0.012, 0.012, 0.62, 6), { m: T(s * 0.26, 0.5, -0.14), color: '#dfb158' });
  }
  const roofCurve = new THREE.Shape();
  roofCurve.moveTo(-0.32, 0);
  roofCurve.quadraticCurveTo(0, 0.12, 0.32, 0);
  roofCurve.lineTo(0.32, -0.025);
  roofCurve.quadraticCurveTo(0, 0.095, -0.32, -0.025);
  roofCurve.closePath();
  const rawTop = extrude(roofCurve, 0.48, 0.008, 1, 10);
  rawTop.translate(0, 0, -0.24);
  const stripedTop = stripeGeometry(rawTop, (cx) => (Math.floor((cx + 0.35) / 0.11) % 2 === 0 ? '#f59bb7' : '#fff8ee'));
  canvasB.add(stripedTop, { m: T(0, 0.78, -0.14), keep: true });

  const bodyMesh = new THREE.Mesh(bodyB.build(), M.plaster);
  const canvasMesh = new THREE.Mesh(canvasB.build(), M.canvas);
  const metalMesh = new THREE.Mesh(metalB.build(), M.metal);
  bodyMesh.castShadow = bodyMesh.receiveShadow = true;
  canvasMesh.castShadow = true;
  g.add(bodyMesh, canvasMesh, metalMesh);
  g.rotation.y = rng.range(-0.4, 0.4);
  return g;
}

/** 保留旧函数签名兼容（如有直接合并进 pondDecor 的需求） */
export function buildPondSwanBoat(solids: GeoBuilder, q: PondDef, rng: Rng): void {
  const bx = q.x - q.rx * 0.14;
  const bz = q.z + q.rz * 0.06;
  const y = q.level + 0.02;
  const yaw = rng.range(-0.4, 0.4);
  const M0 = T(bx, y, bz, 0, yaw, 0);
  const at = (m: THREE.Matrix4) => mul(M0, m);
  solids.add(sphere(1, 14, 10), { m: at(T(0, 0.09, 0, 0, 0, 0, 0.44, 0.19, 0.66)), color: '#ffffff' });
  solids.add(rbox(0.48, 0.13, 0.42, 0.03), { m: at(T(0, 0.18, -0.06)), color: '#f7b2c8' });
  const neckPts = [V(0, 0.18, 0.48), V(0, 0.45, 0.66), V(0, 0.72, 0.58), V(0, 0.9, 0.7)];
  solids.add(taperTube(neckPts, (t) => 0.1 * (1 - t * 0.42), 8, 12), { m: M0, color: '#ffffff' });
  solids.add(sphere(0.11, 10, 8), { m: at(T(0, 0.91, 0.72)), color: '#ffffff' });
}

/** 在池塘水面上摆放双层立体莲花许愿河灯（带翠绿莲叶托与暖金自发光烛芯） */
export function buildPondLotusLanterns(solids: GeoBuilder, bulbs: GeoBuilder, q: PondDef, rng: Rng, count = 6): void {
  let placed = 0;
  for (let i = 0; i < 48 && placed < count; i++) {
    const a = (placed / count) * PI * 2 + rng.jitter(0.32);
    const r = rng.range(0.32, 0.78);
    const x = q.x + Math.cos(a) * r * q.rx * 0.82;
    const z = q.z + Math.sin(a) * r * q.rz * 0.82;
    if (ellipseDistance(q, x, z) > -0.42) continue;
    placed++;

    const cy = q.level + 0.022;
    // 翠绿莲叶底托
    solids.add(cyl(0.14, 0.14, 0.014, 14), { m: T(x, cy, z), color: '#58984c' });
    const petalCol = rng.pick(['#ff9ab5', '#ffc2d6', '#fff2f6', '#f7b2c8']);
    for (let layer = 0; layer < 2; layer++) {
      const n = layer === 0 ? 8 : 6;
      for (let k = 0; k < n; k++) {
        const pa = (k / n) * PI * 2 + layer * 0.38;
        const pr = layer === 0 ? 0.088 : 0.056;
        solids.add(sphere(1, 6, 4), {
          m: T(x + Math.cos(pa) * pr, cy + 0.016 + layer * 0.024, z + Math.sin(pa) * pr, 0, -pa, layer === 0 ? 0.46 : 0.86, 0.078, 0.018, 0.038),
          color: petalCol,
        });
      }
    }
    // 暖金许愿烛芯（夜间自发光）
    bulbs.add(sphere(0.044, 8, 6), {
      m: T(x, cy + 0.062, z, 0, 0, 0, 0.82, 1.38, 0.82),
      color: '#ffe58f',
    });
  }
}

// ---------------------------------------------------------------------------
// 10. 🏖️ 沙滩遮阳伞躺椅（蓝白条纹海滨大遮阳伞 + 双人木躺椅 + 冰饮小桌，可直接摆在金色沙滩！）
// ---------------------------------------------------------------------------
export function beachLoungerSet(kit: Kit, rng: Rng): void {
  // 中央微微倾斜的蓝白条纹沙滩大遮阳伞
  const poleH = 2.05;
  const tilt = 0.08;
  kit.wood.add(cyl(0.036, 0.042, poleH, 10), { m: T(0, poleH * 0.5, -0.18, tilt, 0, 0), color: '#f7f0e2' });
  kit.stone.add(cyl(0.2, 0.24, 0.1, 12), { m: T(0, 0.05, -0.25), color: '#e6decb' });
  const topY = poleH - 0.02;
  const topZ = -0.18 + Math.sin(tilt) * poleH * 0.5;
  const panels = 8;
  for (let i = 0; i < panels; i++) {
    const a = (i / panels) * PI * 2;
    const col = i % 2 === 0 ? '#69b8e2' : '#fffaf2';
    const px = Math.cos(a) * 0.54;
    const pz = topZ + Math.sin(a) * 0.54;
    kit.canvas.add(rbox(0.56, 0.045, 0.96, 0.015), {
      m: T(px, topY - 0.16, pz, 0.34, -a + PI / 2, 0),
      color: col,
    });
  }
  kit.metal.add(sphere(0.075, 8, 6), { m: T(0, topY + 0.04, topZ), color: '#f2c862' });

  // 左右双人原木沙滩躺椅 + 奶油/薄荷沙滩浴巾与靠枕
  const towelCols = ['#96dfd2', '#ffe28c'];
  const pillowCols = ['#ffbed2', '#8fd0f2'];
  for (let idx = 0; idx < 2; idx++) {
    const sx = idx === 0 ? -0.68 : 0.68;
    const yaw = idx === 0 ? 0.1 : -0.1;
    const M0 = T(sx, 0, 0.12, 0, yaw, 0);
    const at = (m: THREE.Matrix4) => mul(M0, m);
    // 四条短木腿 + 躺椅平板框
    for (const lx of [-0.22, 0.22]) {
      for (const lz of [-0.45, 0.45]) {
        kit.wood.add(rbox(0.055, 0.24, 0.055, 0.01), { m: at(T(lx, 0.12, lz)), color: '#b58454' });
      }
    }
    kit.wood.add(rbox(0.56, 0.06, 1.12, 0.015), { m: at(T(0, 0.24, 0.06)), color: '#d7aa78' });
    // 微仰靠背
    kit.wood.add(rbox(0.54, 0.055, 0.54, 0.015), { m: at(T(0, 0.44, -0.58, 0.62, 0, 0)), color: '#d7aa78' });
    // 柔软彩色沙滩浴巾与头枕
    kit.canvas.add(rbox(0.48, 0.032, 1.0, 0.012), { m: at(T(0, 0.285, 0.08)), color: towelCols[idx] });
    kit.canvas.add(rbox(0.46, 0.03, 0.46, 0.012), { m: at(T(0, 0.465, -0.56, 0.62, 0, 0)), color: towelCols[idx] });
    kit.canvas.add(cyl(0.065, 0.065, 0.34, 9), { m: at(T(0, 0.58, -0.68, 0, 0, PI / 2)), color: pillowCols[idx] });
  }

  // 中间圆木茶几 + 两杯海盐苏打冰饮（带彩管）
  kit.wood.add(cyl(0.24, 0.24, 0.04, 12), { m: T(0, 0.36, 0.24), color: '#e6c292' });
  kit.wood.add(cyl(0.04, 0.055, 0.36, 8), { m: T(0, 0.18, 0.24), color: '#b88856' });
  for (const [dx, col] of [
    [-0.08, '#7ad8f5'],
    [0.08, '#ff9cb5'],
  ] as const) {
    kit.glass.add(cyl(0.042, 0.034, 0.12, 9), { m: T(dx, 0.44, 0.24), color: col });
    kit.wood.add(cyl(0.008, 0.008, 0.16, 5), { m: T(dx + 0.015, 0.5, 0.24, 0, 0, -0.22), color: '#fff8ec' });
  }
  // 沙滩边一枚小粉海星点缀
  kit.flowers.add(sphere(0.065, 7, 5), { m: T(rng.range(-0.3, 0.3), 0.025, 0.78, 0, 0, 0, 1.3, 0.35, 1.3), color: '#ff9a8b' });
}

// ---------------------------------------------------------------------------
// 11. 🥤 日式发光贩卖机（日漫灵魂街角单品：奶油薄荷机身 + 夜晚整块暖光饮料橱窗 + 回收桶）
// ---------------------------------------------------------------------------
export function vendingMachine(kit: Kit, _rng: Rng): void {
  const bodyW = 0.86;
  const bodyH = 1.62;
  const bodyD = 0.54;
  // 奶油白主体 + 薄荷青顶部与侧边装饰框
  kit.stone.add(rbox(bodyW, bodyH, bodyD, 0.04), { m: T(-0.14, bodyH * 0.5, 0), color: '#faf4e8' });
  kit.roof.add(rbox(bodyW + 0.03, 0.22, bodyD + 0.03, 0.035), { m: T(-0.14, bodyH - 0.1, 0), color: '#6cb8b4' });
  kit.stone.add(rbox(bodyW + 0.02, 0.08, bodyD + 0.02, 0.02), { m: T(-0.14, 0.04, 0), color: '#7a828c' });

  // 夜晚整块发出温暖亮光的饮料展示橱窗
  kit.bulb.add(rbox(0.68, 0.66, 0.04, 0.015), { m: T(-0.14, 1.1, bodyD * 0.5 - 0.01), color: '#fff4d4' });
  // 3 排彩色微缩饮料瓶（樱花粉、蜜瓜绿、苏打蓝、柚子黄、牛奶白）
  const drinkCols = ['#ff8fab', '#72cc84', '#6ec4f2', '#ffd652', '#fff8ee', '#ff9e70'];
  for (let row = 0; row < 3; row++) {
    const ry = 0.88 + row * 0.21;
    kit.metal.add(rbox(0.64, 0.02, 0.06, 0.005), { m: T(-0.14, ry - 0.06, bodyD * 0.5 + 0.01), color: '#c8d0d6' });
    for (let col = 0; col < 6; col++) {
      const rx = -0.4 + col * 0.104;
      kit.roof.add(cyl(0.026, 0.028, 0.11, 7), {
        m: T(rx, ry, bodyD * 0.5 + 0.02),
        color: drinkCols[(row * 2 + col) % drinkCols.length],
      });
    }
  }
  // 发光选钮栏 + 投币口 + 底部取货凹槽
  kit.bulb.add(rbox(0.58, 0.075, 0.03, 0.01), { m: T(-0.14, 0.68, bodyD * 0.5 + 0.01), color: '#ffe092' });
  kit.metal.add(rbox(0.56, 0.24, 0.06, 0.02), { m: T(-0.14, 0.32, bodyD * 0.5 - 0.01), color: '#4c545e' });
  kit.metal.add(rbox(0.12, 0.18, 0.04, 0.01), { m: T(0.16, 0.64, bodyD * 0.5 + 0.01), color: '#8a929c' });

  // 旁边的日式圆筒空瓶回收垃圾桶
  kit.stone.add(cyl(0.17, 0.15, 0.62, 10), { m: T(0.5, 0.31, 0.02), color: '#e6ecee' });
  kit.roof.add(cyl(0.18, 0.18, 0.14, 10), { m: T(0.5, 0.65, 0.02), color: '#6cb8b4' });
  kit.metal.add(cyl(0.065, 0.065, 0.04, 8), { m: T(0.5, 0.72, 0.02), color: '#4c545e' });

  kit.lights.push({ pos: V(-0.14, 1.05, 0.45), color: '#ffe5a8', intensity: 1.75, distance: 5.8 });
}

// ---------------------------------------------------------------------------
// 12. 🚉 海边铁道候车亭（镰仓高校前 / 无人小车站：木雨棚 + 观海背窗 + 长椅 + 蓝白站牌 + 站台灯）
// ---------------------------------------------------------------------------
export function seasideStationShelter(kit: Kit, _rng: Rng): void {
  const w = 2.4;
  const d = 1.25;
  const h = 2.15;
  // 站台石木地基台面
  kit.stone.add(rbox(w + 0.32, 0.16, d + 0.34, 0.03), { m: T(0, 0.08, 0), color: '#dfd7c8' });
  kit.wood.add(rbox(w + 0.18, 0.06, d + 0.2, 0.015), { m: T(0, 0.17, 0), color: '#c49664' });

  // 四角暖原木立柱
  for (const sx of [-w * 0.44, w * 0.44]) {
    for (const sz of [-d * 0.42, d * 0.42]) {
      const ph = sz < 0 ? h - 0.12 : h + 0.1;
      kit.wood.add(rbox(0.1, ph, 0.1, 0.016), { m: T(sx, 0.18 + ph * 0.5, sz), color: '#8f6342' });
    }
  }
  // 后方木质防风背墙（中间留大海景玻璃窗框）
  kit.wood.add(rbox(w * 0.9, 0.85, 0.09, 0.015), { m: T(0, 0.6, -d * 0.42), color: '#f3ebdc' });
  kit.wood.add(rbox(w * 0.9, 0.1, 0.1, 0.015), { m: T(0, 1.88, -d * 0.42), color: '#8f6342' });
  kit.glass.add(rbox(w * 0.82, 0.82, 0.04, 0.008), { m: T(0, 1.44, -d * 0.42), color: '#b8e0ea' });
  // 窗棂分格
  for (const mx of [-0.36, 0.36]) {
    kit.wood.add(rbox(0.055, 0.84, 0.08, 0.01), { m: T(mx, 1.44, -d * 0.42), color: '#f5efe2' });
  }

  // 单坡微倾青灰海风屋顶 + 奶油椽子
  kit.roof.add(rbox(w + 0.52, 0.11, d + 0.58, 0.02), { m: T(0, h + 0.2, 0, -0.18, 0, 0), color: '#4f7f88' });
  kit.wood.add(rbox(w + 0.4, 0.07, 0.08, 0.012), { m: T(0, h + 0.12, d * 0.46), color: '#f5efe2' });

  // 候车长木椅（居民可以坐下来等江之电小电车！）
  kit.wood.add(rbox(1.75, 0.075, 0.42, 0.016), { m: T(0, 0.54, -0.18), color: '#d7a874' });
  for (const sx of [-0.66, 0, 0.66]) {
    kit.wood.add(rbox(0.08, 0.36, 0.34, 0.012), { m: T(sx, 0.36, -0.18), color: '#8a5d3b' });
  }

  // 右侧经典蓝白日式铁道站名牌（江之电风格）
  kit.metal.add(cyl(0.028, 0.032, 1.85, 8), { m: T(w * 0.58, 1.0, 0.28), color: '#5b6672' });
  kit.stone.add(rbox(0.68, 0.38, 0.06, 0.015), { m: T(w * 0.58, 1.72, 0.28), color: '#fffcf5' });
  kit.roof.add(rbox(0.66, 0.12, 0.068, 0.01), { m: T(w * 0.58, 1.82, 0.28), color: '#4682a4' });
  kit.roof.add(rbox(0.44, 0.045, 0.07, 0.008), { m: T(w * 0.58, 1.64, 0.28), color: '#569868' });

  // 檐下暖黄球形站台灯
  kit.metal.add(cyl(0.016, 0.016, 0.24, 6), { m: T(0, h + 0.04, 0.16), color: '#494e56' });
  kit.bulb.add(sphere(0.125, 10, 8), { m: T(0, h - 0.12, 0.16), color: '#ffd984' });
  kit.lights.push({ pos: V(0, h - 0.16, 0.25), color: '#ffd480', intensity: 1.8, distance: 6.8 });
}

// ---------------------------------------------------------------------------
// 13. 🎐 日式许愿绘马架（神社木斜顶亭架 + 两排 14 块许愿绘马木牌 + 檐下暖灯）
// ---------------------------------------------------------------------------
export function emaWishRack(kit: Kit, rng: Rng): void {
  const span = 1.65;
  const h = 1.92;
  // 双侧朱红/暖木立柱与石墩脚
  for (const s of [-1, 1]) {
    kit.stone.add(rbox(0.24, 0.14, 0.32, 0.02), { m: T(s * (span * 0.5), 0.07, 0), color: '#cfc7b8' });
    kit.wood.add(rbox(0.11, h, 0.11, 0.016), { m: T(s * (span * 0.5), h * 0.5 + 0.08, 0), color: '#b84234' });
    kit.wood.add(rbox(0.09, 0.09, 0.52, 0.015), { m: T(s * (span * 0.5), 0.18, 0), color: '#8f5a38' });
  }
  // 顶部人字瓦片小斜顶
  kit.roof.add(rbox(span + 0.54, 0.08, 0.58, 0.015), { m: T(0, h + 0.22, 0.2, 0.42, 0, 0), color: '#4b4c54' });
  kit.roof.add(rbox(span + 0.54, 0.08, 0.58, 0.015), { m: T(0, h + 0.22, -0.2, -0.42, 0, 0), color: '#4b4c54' });
  kit.wood.add(rbox(span + 0.62, 0.09, 0.11, 0.02), { m: T(0, h + 0.34, 0), color: '#e6dbc8' });
  kit.wood.add(rbox(span + 0.28, 0.085, 0.09, 0.015), { m: T(0, h + 0.02, 0), color: '#b84234' });

  // 两排横杆 + 14 块微微错落晃动的桧木许愿绘马牌（配朱红挂绳）
  const emaCols = ['#f2d69d', '#f7e3b6', '#ecc98e', '#fae8c4'];
  for (const rowY of [1.48, 0.98]) {
    kit.wood.add(cyl(0.024, 0.024, span, 7), { m: T(0, rowY, 0, 0, 0, PI / 2), color: '#7c5338' });
    for (let i = 0; i < 7; i++) {
      const ex = -span * 0.4 + (i / 6) * span * 0.8;
      const tiltZ = rng.jitter(0.14);
      const tiltY = rng.jitter(0.22);
      kit.wood.add(cyl(0.008, 0.008, 0.12, 4), { m: T(ex, rowY - 0.06, 0.02, 0, 0, tiltZ), color: '#d84737' });
      kit.wood.add(rbox(0.16, 0.2, 0.025, 0.008), {
        m: T(ex, rowY - 0.19, 0.03, 0.08, tiltY, tiltZ),
        color: rng.pick(emaCols),
      });
    }
  }
  // 屋檐两角暖光小提灯
  for (const s of [-0.72, 0.72]) {
    kit.bulb.add(sphere(0.095, 8, 6), { m: T(s, h - 0.08, 0.22, 0, 0, 0, 0.88, 1.25, 0.88), color: '#ffcf76' });
  }
  kit.lights.push({ pos: V(0, h - 0.12, 0.28), color: '#ffc878', intensity: 1.45, distance: 5.4 });
}

// ---------------------------------------------------------------------------
// 14. 🎡 浪漫海边摩天轮（动态匀速旋转 + 8 座始终保持水平的马卡龙吊厢 + 夜间暖金星灯！）
// ---------------------------------------------------------------------------
export interface FerrisAnim {
  wheelPivot: THREE.Group;
  cabins: THREE.Group[];
}

export function ferrisWheel(kit: Kit, _rng: Rng): FerrisAnim {
  const hubY = 4.65;
  const R = 2.85;
  const halfDepth = 0.72;

  // 底部童话石木登乘站台 + 栏杆
  kit.stone.add(cyl(2.15, 2.28, 0.24, 20), { m: T(0, 0.12, 0), color: '#efe7d8' });
  kit.wood.add(cyl(1.92, 1.92, 0.08, 20), { m: T(0, 0.26, 0), color: '#d4a674' });
  // 侧面小售票亭顶棚
  kit.stone.add(rbox(0.76, 1.05, 0.62, 0.03), { m: T(1.52, 0.78, 0.82), color: '#fff8ec' });
  kit.roof.add(rbox(0.92, 0.16, 0.78, 0.025), { m: T(1.52, 1.38, 0.82), color: '#f29ab2' });

  // 前后双侧奶油白 A 字型坚固钢架支腿
  for (const sz of [-halfDepth, halfDepth]) {
    for (const sx of [-1, 1]) {
      const bot = V(sx * 1.65, 0.24, sz * 1.18);
      const top = V(0, hubY, sz);
      const mid = bot.clone().lerp(top, 0.5);
      const dx = top.x - bot.x;
      const dy = top.y - bot.y;
      const dz = top.z - bot.z;
      const len = Math.hypot(dx, dy, dz);
      const legGeo = cyl(0.085, 0.125, len, 10);
      const dir = new THREE.Vector3(dx, dy, dz).normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const mat4 = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
      kit.stone.add(legGeo, { m: mat4, color: '#f9f4eb' });
    }
    // 中央水平加强横梁
    kit.stone.add(rbox(1.85, 0.09, 0.09, 0.015), { m: T(0, hubY * 0.48, sz * 1.08), color: '#e8dfd0' });
  }
  // 中心转轴
  kit.metal.add(cyl(0.18, 0.18, halfDepth * 2.35, 14), { m: T(0, hubY, 0, PI / 2, 0, 0), color: '#e8bc58' });

  // 会缓缓旋转的大轮盘（wheelPivot）
  const wheelPivot = new THREE.Group();
  wheelPivot.position.set(0, hubY, 0);

  const rimB = new GeoBuilder();
  const metalB = new GeoBuilder();
  const bulbB = new GeoBuilder();

  // 双层大圆轮圈（前后各两道奶油金轮环）
  for (const rz of [-0.34, 0.34]) {
    rimB.add(new THREE.TorusGeometry(R, 0.068, 8, 36), { m: T(0, 0, rz), color: '#fff8ec' });
    rimB.add(new THREE.TorusGeometry(R * 0.62, 0.042, 7, 28), { m: T(0, 0, rz), color: '#f3d696' });
  }
  // 8 对优雅辐条 + 16 颗沿外圈排布的夜间暖金小灯泡
  const spokes = 8;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * PI * 2;
    for (const rz of [-0.34, 0.34]) {
      rimB.add(cyl(0.028, 0.028, R, 6), {
        m: T(Math.cos(a) * R * 0.5, Math.sin(a) * R * 0.5, rz, 0, 0, a - PI / 2),
        color: '#f5ecdc',
      });
    }
    // 吊厢横轴杆
    metalB.add(cyl(0.032, 0.032, 0.78, 7), { m: T(Math.cos(a) * R, Math.sin(a) * R, 0, PI / 2, 0, 0), color: '#dfb354' });
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * PI * 2;
    for (const rz of [-0.42, 0.42]) {
      bulbB.add(sphere(0.072, 7, 5), { m: T(Math.cos(a) * R, Math.sin(a) * R, rz), color: i % 2 === 0 ? '#ffe082' : '#ffc2d4' });
    }
  }
  // 中心发光金星轮毂
  bulbB.add(sphere(0.32, 10, 8), { m: T(0, 0, 0.42, 0, 0, 0, 1, 1, 0.42), color: '#ffe38c' });
  bulbB.add(sphere(0.32, 10, 8), { m: T(0, 0, -0.42, 0, 0, 0, 1, 1, 0.42), color: '#ffe38c' });

  const rimMesh = new THREE.Mesh(rimB.build(), M.stone);
  rimMesh.castShadow = true;
  const metalMesh = new THREE.Mesh(metalB.build(), M.metal);
  const bulbMesh = new THREE.Mesh(bulbB.build(), M.lantern);
  wheelPivot.add(rimMesh, metalMesh, bulbMesh);

  // 8 座马卡龙彩色观景小吊厢（每帧反向旋转保持竖直！）
  const cabinCols = ['#f7a3be', '#8dd2f2', '#ffe07c', '#c9aef5', '#96dcc8', '#ffb896', '#f5b2c8', '#a6c8f2'];
  const cabins: THREE.Group[] = [];
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * PI * 2;
    const cabin = new THREE.Group();
    cabin.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);

    const cb = new GeoBuilder();
    const bb = new GeoBuilder();
    const col = cabinCols[i % cabinCols.length];
    // 顶部吊杆
    cb.add(cyl(0.024, 0.024, 0.24, 6), { m: T(0, -0.12, 0), color: '#dfb354' });
    // 马卡龙弧顶与车厢下半身（观景半敞开式复古吊厢：四根细金柱，坐进去的小人清晰可见！）
    cb.add(cyl(0.18, 0.36, 0.14, 10), { m: T(0, -0.24, 0), color: col });
    cb.add(cyl(0.35, 0.27, 0.34, 10), { m: T(0, -0.74, 0), color: col });
    cb.add(cyl(0.36, 0.36, 0.045, 10), { m: T(0, -0.57, 0), color: '#fffaf0' });
    for (const ca of [PI * 0.25, PI * 0.75, PI * 1.25, PI * 1.75]) {
      cb.add(cyl(0.018, 0.018, 0.3, 6), { m: T(Math.cos(ca) * 0.3, -0.43, Math.sin(ca) * 0.3), color: '#e6c373' });
    }
    // 顶部小暖光吊灯（不遮挡乘客视线）
    bb.add(sphere(0.062, 7, 5), { m: T(0, -0.32, 0), color: '#ffe59c' });

    const cm = new THREE.Mesh(cb.build(), M.roof);
    cm.castShadow = true;
    const bm = new THREE.Mesh(bb.build(), M.lantern);
    cabin.add(cm, bm);
    wheelPivot.add(cabin);
    cabins.push(cabin);
  }

  kit.extras.push(wheelPivot);
  kit.lights.push({ pos: V(0, 1.4, 0), color: '#ffd98a', intensity: 2.0, distance: 9.0 });
  return { wheelPivot, cabins };
}
