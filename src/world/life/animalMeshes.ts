import * as THREE from 'three';
import { cyl, GeoBuilder, rbox, sphere, T } from '../../core/geo';
import { M } from '../../render/materials';
import { makeBlobShadow, makeHeartMesh } from './primitives';

/** 构造一只圆滚滚的治愈系小猫咪（橘猫 / 雪白猫 / 奶油三花猫） */
export function createCatMesh(paletteIdx: number): {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  tailPivot: THREE.Group;
  heart: THREE.Mesh;
  colorName: string;
} {
  const styles = [
    { name: '小橘猫', body: '#f09c54', ear: '#d97836', spot: '#fff6e8' },
    { name: '雪白小猫', body: '#fffaf2', ear: '#f4b8c4', spot: '#fffaf2' },
    { name: '三花小猫', body: '#fff6ea', ear: '#e2884a', spot: '#4a3d36' },
    { name: '奶牛小猫', body: '#fffaf2', ear: '#3a3538', spot: '#3a3538' },
    { name: '银渐层猫', body: '#d2d7de', ear: '#8e96a2', spot: '#f4f7fa' },
    { name: '暹罗小猫', body: '#f3e5cf', ear: '#5d4436', spot: '#725646' },
  ];
  const st = styles[paletteIdx % styles.length];
  const root = new THREE.Group();
  root.name = 'town-cat';
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const b = new GeoBuilder();
  // 圆润猫身与四只小白爪
  b.add(sphere(0.11, 9, 7), { m: T(0, 0.1, 0, 0, 0, 0, 0.85, 0.78, 1.35), color: st.body });
  b.add(sphere(0.065, 7, 5), { m: T(0.03, 0.12, -0.02), color: st.spot });
  for (const sx of [-0.05, 0.05]) {
    for (const sz of [-0.08, 0.08]) {
      b.add(cyl(0.022, 0.018, 0.08, 6), { m: T(sx, 0.04, sz), color: '#fffaf2' });
    }
  }
  const bodyMesh = new THREE.Mesh(b.build(), M.plaster);
  bodyPivot.add(bodyMesh);
  root.add(makeBlobShadow(0.16));

  // 猫咪脑袋 + 两只尖尖三角耳
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.16, 0.13);
  bodyPivot.add(headPivot);
  const hb = new GeoBuilder();
  hb.add(sphere(0.082, 9, 7), { m: T(0, 0.02, 0, 0, 0, 0, 1.05, 0.95, 0.95), color: st.body });
  for (const s of [-1, 1]) {
    hb.add(cyl(0.004, 0.036, 0.065, 4), { m: T(s * 0.052, 0.088, 0, 0, 0, -s * 0.28), color: st.ear });
    hb.add(sphere(0.013, 5, 4), { m: T(s * 0.032, 0.028, 0.072), color: '#2b201b' });
  }
  hb.add(sphere(0.012, 5, 4), { m: T(0, 0.012, 0.08), color: '#f294a2' });
  const headMesh = new THREE.Mesh(hb.build(), M.plaster);
  headPivot.add(headMesh);

  // 高高翘起的摇摆猫尾巴
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.12, -0.13);
  bodyPivot.add(tailPivot);
  const tb = new GeoBuilder();
  tb.add(cyl(0.018, 0.014, 0.18, 6), { m: T(0, 0.08, -0.04, -0.5, 0, 0), color: st.ear });
  const tailMesh = new THREE.Mesh(tb.build(), M.plaster);
  tailPivot.add(tailMesh);

  const heart = makeHeartMesh(0.45);
  root.add(heart);

  return { root, bodyPivot, headPivot, tailPivot, heart, colorName: st.name };
}

/** 构造一只欢快摇尾巴的治愈小狗（柴犬 / 短腿柯基 / 蓬松萨摩耶 3 种外形） */
export function createDogMesh(breedIdx = 0): {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  tailPivot: THREE.Group;
  legs: THREE.Mesh[];
  heart: THREE.Mesh;
} {
  const breeds = [
    { body: '#e6a15c', chest: '#fff8ec', ear: '#d48842', collar: '#d9534f', legH: 0.11, bodyL: 0.30, bodyY: 0.16, earH: 0.07, fluff: 1.0 }, // 暖黄柴犬
    { body: '#d88c48', chest: '#fffaf2', ear: '#c67836', collar: '#4c9f70', legH: 0.075, bodyL: 0.36, bodyY: 0.135, earH: 0.095, fluff: 0.96 }, // 短腿大耳柯基
    { body: '#fffdf8', chest: '#ffffff', ear: '#f6e7df', collar: '#64a6d8', legH: 0.125, bodyL: 0.33, bodyY: 0.18, earH: 0.068, fluff: 1.15 }, // 蓬松微笑萨摩耶
  ];
  const br = breeds[breedIdx % breeds.length];

  const root = new THREE.Group();
  root.name = 'town-dog';
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const b = new GeoBuilder();
  // 小狗身体 + 胸毛 + 彩色项圈
  b.add(rbox(0.16 * br.fluff, 0.15 * br.fluff, br.bodyL, 0.055), { m: T(0, br.bodyY, 0), color: br.body });
  b.add(sphere(0.078 * br.fluff, 7, 5), { m: T(0, br.bodyY - 0.01, br.bodyL * 0.36), color: br.chest });
  b.add(cyl(0.068 * br.fluff, 0.068 * br.fluff, 0.03, 8), { m: T(0, br.bodyY + 0.04, br.bodyL * 0.4, 0.6, 0, 0), color: br.collar });
  const bodyMesh = new THREE.Mesh(b.build(), M.plaster);
  bodyPivot.add(bodyMesh);
  root.add(makeBlobShadow(0.2 * br.fluff));

  const headPivot = new THREE.Group();
  headPivot.position.set(0, br.bodyY + 0.07, br.bodyL * 0.5);
  bodyPivot.add(headPivot);
  const hb = new GeoBuilder();
  hb.add(sphere(0.088 * br.fluff, 9, 7), { m: T(0, 0.03, 0), color: br.body });
  hb.add(rbox(0.07, 0.055, 0.08, 0.02), { m: T(0, 0.01, 0.065), color: br.chest });
  hb.add(sphere(0.016, 5, 4), { m: T(0, 0.025, 0.11), color: '#2b201b' });
  for (const s of [-1, 1]) {
    hb.add(cyl(0.005, 0.038, br.earH, 4), { m: T(s * 0.055, 0.095 + br.earH * 0.1, -0.01, 0.15, 0, -s * 0.24), color: br.ear });
    hb.add(sphere(0.014, 5, 4), { m: T(s * 0.036, 0.045, 0.076), color: '#2b201b' });
  }
  const headMesh = new THREE.Mesh(hb.build(), M.plaster);
  headPivot.add(headMesh);

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, br.bodyY + 0.06, -br.bodyL * 0.47);
  bodyPivot.add(tailPivot);
  const tb = new GeoBuilder();
  tb.add(sphere(0.046 * br.fluff, 7, 5), { m: T(0, 0.05, -0.02, 0, 0, 0, 0.75, 1.25, 1.15), color: br.body });
  tailPivot.add(new THREE.Mesh(tb.build(), M.plaster));

  const lb = new GeoBuilder();
  lb.add(cyl(0.022, 0.018, br.legH, 6), { m: T(0, -br.legH * 0.45, 0), color: br.chest });
  const legGeo = lb.build();
  const legs: THREE.Mesh[] = [];
  const legZ = br.bodyL * 0.34;
  for (const [lx, lz] of [
    [-0.055, legZ],
    [0.055, legZ],
    [-0.055, -legZ],
    [0.055, -legZ],
  ] as [number, number][]) {
    const lm = new THREE.Mesh(legGeo, M.plaster);
    lm.position.set(lx, br.legH, lz);
    bodyPivot.add(lm);
    legs.push(lm);
  }

  const heart = makeHeartMesh(0.5);
  root.add(heart);

  return { root, bodyPivot, headPivot, tailPivot, legs, heart };
}

/** 构造一只鸭妈妈或毛茸茸小黄鸭 */
export function createDuckUnit(isMama: boolean): THREE.Group {
  const g = new THREE.Group();
  const sc = isMama ? 1.0 : 0.56;
  const col = isMama ? '#fffaf2' : '#ffe270';
  const beak = isMama ? '#f29441' : '#f5a642';
  const b = new GeoBuilder();
  b.add(sphere(0.11 * sc, 8, 6), { m: T(0, 0.05 * sc, 0, 0, 0, 0, 0.88, 0.72, 1.32), color: col });
  b.add(sphere(0.072 * sc, 8, 6), { m: T(0, 0.14 * sc, 0.09 * sc), color: col });
  b.add(rbox(0.055 * sc, 0.026 * sc, 0.065 * sc, 0.008 * sc), { m: T(0, 0.135 * sc, 0.16 * sc), color: beak });
  for (const s of [-1, 1]) {
    b.add(sphere(0.013 * sc, 5, 4), { m: T(s * 0.038 * sc, 0.155 * sc, 0.13 * sc), color: '#261e1a' });
  }
  const m = new THREE.Mesh(b.build(), M.plaster);
  g.add(m);
  return g;
}

/** 构造海边小白海鸥（低空盘旋或落在沙滩上发呆，支持点击互动） */
export function createSeagullMesh(): {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  heart: THREE.Mesh;
} {
  const root = new THREE.Group();
  root.name = 'town-seagull';
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const b = new GeoBuilder();
  b.add(sphere(0.11, 8, 6), { m: T(0, 0.08, 0, 0, 0, 0, 0.72, 0.65, 1.45), color: '#fffcf7' });
  b.add(sphere(0.068, 8, 6), { m: T(0, 0.145, 0.13), color: '#ffffff' });
  // 橙黄小喙 + 豆豆眼 + 淡灰尾羽
  b.add(cyl(0.008, 0.022, 0.085, 6), { m: T(0, 0.135, 0.21, Math.PI / 2 + 0.12, 0, 0), color: '#f2a43b' });
  for (const s of [-1, 1]) {
    b.add(sphere(0.012, 5, 4), { m: T(s * 0.042, 0.158, 0.165), color: '#24201e' });
  }
  b.add(rbox(0.09, 0.022, 0.11, 0.006), { m: T(0, 0.095, -0.17, 0.18, 0, 0), color: '#ced6de' });
  const bodyMesh = new THREE.Mesh(b.build(), M.plaster);
  bodyPivot.add(bodyMesh);

  const mkWing = (side: number) => {
    const wb = new GeoBuilder();
    wb.add(rbox(0.24, 0.024, 0.11, 0.008), { m: T(side * 0.12, 0, 0), color: '#f2f5f8' });
    wb.add(rbox(0.12, 0.02, 0.09, 0.006), { m: T(side * 0.26, -0.005, -0.015), color: '#7b8794' });
    const wm = new THREE.Mesh(wb.build(), M.plaster);
    wm.position.set(side * 0.055, 0.11, 0.02);
    bodyPivot.add(wm);
    return wm;
  };
  const leftWing = mkWing(-1);
  const rightWing = mkWing(1);
  const heart = makeHeartMesh(0.45);
  root.add(heart);

  return { root, bodyPivot, leftWing, rightWing, heart };
}

/** 构造花海软萌垂耳兔（奶油/焦糖/雪白三色，会在花丛间蹦跶，支持点击摸头） */
export function createRabbitMesh(idx: number): {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  earL: THREE.Mesh;
  earR: THREE.Mesh;
  heart: THREE.Mesh;
  colorName: string;
} {
  const styles = [
    { name: '奶油垂耳兔', body: '#fff6e8', ear: '#efd2ba', belly: '#ffffff' },
    { name: '焦糖小兔子', body: '#d8a272', ear: '#b87c4b', belly: '#fff6e8' },
    { name: '雪球垂耳兔', body: '#fffcfa', ear: '#f4c6d0', belly: '#ffffff' },
  ];
  const st = styles[idx % styles.length];
  const root = new THREE.Group();
  root.name = 'meadow-rabbit';
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const b = new GeoBuilder();
  b.add(sphere(0.115, 9, 7), { m: T(0, 0.105, 0, 0, 0, 0, 0.88, 0.85, 1.18), color: st.body });
  b.add(sphere(0.088, 9, 7), { m: T(0, 0.19, 0.095), color: st.body });
  // 棉花糖圆尾巴
  b.add(sphere(0.052, 7, 5), { m: T(0, 0.11, -0.135), color: st.belly });
  // 粉粉小鼻头 + 亮晶晶眼睛
  b.add(sphere(0.015, 5, 4), { m: T(0, 0.185, 0.178), color: '#f498ac' });
  for (const s of [-1, 1]) {
    b.add(sphere(0.014, 5, 4), { m: T(s * 0.044, 0.21, 0.158), color: '#261d19' });
    b.add(sphere(0.018, 5, 4), { m: T(s * 0.055, 0.172, 0.145), color: '#f8b2c0' });
  }
  const bm = new THREE.Mesh(b.build(), M.plaster);
  bodyPivot.add(bm);
  root.add(makeBlobShadow(0.15));

  const mkEar = (side: number) => {
    const eb = new GeoBuilder();
    eb.add(sphere(0.036, 7, 5), { m: T(0, 0.065, 0, 0, 0, 0, 0.72, 2.25, 0.55), color: st.ear });
    const em = new THREE.Mesh(eb.build(), M.plaster);
    em.position.set(side * 0.052, 0.245, 0.085);
    em.rotation.z = -side * 0.42;
    em.rotation.x = -0.15;
    bodyPivot.add(em);
    return em;
  };
  const earL = mkEar(-1);
  const earR = mkEar(1);
  const heart = makeHeartMesh(0.46);
  root.add(heart);

  return { root, bodyPivot, earL, earR, heart, colorName: st.name };
}
