import * as THREE from 'three';
import { cyl, GeoBuilder, rbox, sphere, T } from '../../core/geo';
import { P } from '../../core/palette';
import { M } from '../../render/materials';
import { makeBlobShadow } from './primitives';

export type HeldItem =
  | 'none'
  | 'baguette'
  | 'bouquet'
  | 'book'
  | 'cup'
  | 'camera'
  | 'marshmallow'
  | 'palette'
  | 'letter'
  | 'rod'
  | 'watering_can'
  | 'broom'
  | 'picnic_basket';

export interface PersonLook {
  hatColor: string | null;
  hatStyle: 'straw' | 'beret' | 'chef' | 'bun' | 'cap' | 'painter' | 'postman';
  hairColor: string;
  outfitColor: string;
  accentColor: string;
  /** 专属服饰款式：默认针织 / 画师颜料围裙 / 复古双排扣邮差制服 */
  uniformStyle?: 'default' | 'apron' | 'postman';
  /** 专属背饰：默认藤编书包 / 木质画板与卷筒画纸 / 露信封的斜挎邮差皮包 */
  backStyle?: 'satchel' | 'easel' | 'mailbag';
  scale?: number;
  hasCane?: boolean;
  umbrellaColor?: string;
}

export interface PersonRig {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  cane: THREE.Mesh | null;
  umbrella: THREE.Group | null;
  scarf: THREE.Mesh;
  towel: THREE.Mesh;
  lantern: THREE.Mesh;
  cameraFlash: THREE.Mesh;
  heldMeshes: Record<Exclude<HeldItem, 'none'>, THREE.Object3D>;
}

/** 构造精雕黏土风 Q 版居民骨骼（2.2 头身黄金比例 + 精致刘海发型/双丸子/高光亮眼/圆头小皮鞋/小书包/冬季围巾/相机与烤棉花糖） */
export function createPersonRig(look: PersonLook): PersonRig {
  const group = new THREE.Group();
  // 整体采用 1.24 倍黄金黏土微缩尺度（成人约 0.84m，孩童约 0.56m），完美匹配木马/秋千/热气球/天鹅船
  const baseScale = (look.scale ?? 1) * 1.24;
  group.scale.setScalar(baseScale);
  const bodyPivot = new THREE.Group();
  group.add(bodyPivot);

  // 1. 圆润可爱的服装躯干（默认针织开衫 / 写生小画家颜料围裙 / 慢邮小信差海蓝双排扣制服 + 专属背饰！）
  const torsoB = new GeoBuilder();
  torsoB.add(cyl(0.088, 0.152, 0.25, 14), { m: T(0, 0.255, 0), color: look.outfitColor });
  // 裙摆/衣摆柔和滚边
  torsoB.add(cyl(0.148, 0.16, 0.036, 14), { m: T(0, 0.14, 0), color: look.accentColor });
  // 奶油娃娃领
  torsoB.add(cyl(0.095, 0.115, 0.055, 12), { m: T(0, 0.355, 0.005), color: look.accentColor });

  if (look.uniformStyle === 'apron') {
    // 写生小画家：亚麻围裙前片 + 暖红领巾蝴蝶结 + 沾着水彩小色点！
    torsoB.add(rbox(0.14, 0.18, 0.04, 0.014), { m: T(0, 0.23, 0.105), color: '#f7f0e2' });
    torsoB.add(sphere(0.022, 6, 5), { m: T(0, 0.345, 0.108), color: '#d85c52' });
    for (const s of [-1, 1]) {
      torsoB.add(sphere(0.024, 6, 4), { m: T(s * 0.032, 0.342, 0.104, 0, 0, s * 0.3, 1.25, 0.72, 0.55), color: '#d85c52' });
    }
    // 围裙上的柔和颜料小斑点（樱粉 / 天蓝 / 鹅黄）
    torsoB.add(sphere(0.015, 5, 4), { m: T(-0.032, 0.22, 0.127), color: '#f48ea4' });
    torsoB.add(sphere(0.013, 5, 4), { m: T(0.028, 0.195, 0.127), color: '#78b8e6' });
    torsoB.add(sphere(0.012, 5, 4), { m: T(-0.008, 0.175, 0.127), color: '#f4cc5e' });
  } else if (look.uniformStyle === 'postman') {
    // 慢邮小信差：复古双排金铜纽扣 + 邮差领结 + 斜挎棕色背带
    for (const by of [0.295, 0.235, 0.18]) {
      for (const sx of [-0.032, 0.032]) {
        torsoB.add(sphere(0.013, 5, 4), { m: T(sx, by, 0.116), color: '#f0c458' });
      }
    }
    torsoB.add(rbox(0.032, 0.24, 0.02, 0.006), { m: T(0, 0.26, 0.112, 0, 0, 0.52), color: '#9c6438' });
  } else {
    for (const by of [0.295, 0.24]) {
      torsoB.add(sphere(0.014, 6, 5), { m: T(0, by, 0.112), color: '#fff8ec' });
    }
  }

  // 专属背饰（背面一眼辨认角色！）
  if (look.backStyle === 'easel') {
    // 迷你木质画板 + 淡奶油水彩画纸 + 侧面一卷绑红丝带的画纸筒！
    torsoB.add(rbox(0.21, 0.24, 0.026, 0.008), { m: T(0, 0.275, -0.122, 0.08, 0, -0.06), color: '#b57b4a' });
    torsoB.add(rbox(0.17, 0.19, 0.012, 0.004), { m: T(0, 0.278, -0.136, 0.08, 0, -0.06), color: '#fffaf0' });
    torsoB.add(rbox(0.08, 0.055, 0.006, 0.002), { m: T(-0.02, 0.29, -0.144, 0.08, 0, -0.06), color: '#8ac4e2' });
    torsoB.add(rbox(0.09, 0.045, 0.006, 0.002), { m: T(0.02, 0.245, -0.144, 0.08, 0, -0.06), color: '#92c47e' });
    torsoB.add(cyl(0.026, 0.026, 0.22, 8), { m: T(0.095, 0.285, -0.148, 0.12, 0, -0.35), color: '#f8f2e4' });
    torsoB.add(cyl(0.029, 0.029, 0.024, 8), { m: T(0.095, 0.285, -0.148, 0.12, 0, -0.35), color: '#d85c52' });
  } else if (look.backStyle === 'mailbag') {
    // 复古棕色邮差斜挎皮包 + 从包口露出一角带朱红邮戳的白色明信片！
    torsoB.add(rbox(0.165, 0.145, 0.075, 0.022), { m: T(0.04, 0.225, -0.125, 0, 0, -0.08), color: '#9e6236' });
    torsoB.add(rbox(0.172, 0.052, 0.08, 0.014), { m: T(0.04, 0.278, -0.128, 0, 0, -0.08), color: '#7d4924' });
    torsoB.add(sphere(0.016, 5, 4), { m: T(0.04, 0.252, -0.168), color: '#f0c458' });
    // 露出包口的明信片一角 + 朱红邮戳小点
    torsoB.add(rbox(0.085, 0.072, 0.012, 0.003), { m: T(0.075, 0.312, -0.118, -0.12, 0.15, -0.22), color: '#fffcf4' });
    torsoB.add(sphere(0.013, 5, 4), { m: T(0.088, 0.32, -0.126), color: '#d65646' });
  } else {
    // 普通居民：藤编双肩小书包
    torsoB.add(rbox(0.125, 0.135, 0.068, 0.026), { m: T(0, 0.265, -0.122), color: '#cfa06b' });
    torsoB.add(rbox(0.13, 0.042, 0.072, 0.015), { m: T(0, 0.315, -0.124), color: '#b5824a' });
    torsoB.add(sphere(0.014, 5, 4), { m: T(0, 0.292, -0.16), color: '#ecc060' });
  }
  const torsoMesh = new THREE.Mesh(torsoB.build(), M.plaster);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  bodyPivot.add(torsoMesh);
  group.add(makeBlobShadow(0.22));

  // 冬季自动围上的软糯毛绒围巾（季节联动！）
  const scarfB = new GeoBuilder();
  scarfB.add(new THREE.TorusGeometry(0.095, 0.032, 7, 14), { m: T(0, 0.375, 0, Math.PI / 2, 0, 0), color: '#f48fa8' });
  scarfB.add(rbox(0.048, 0.13, 0.028, 0.012), { m: T(0.045, 0.31, 0.105, 0, 0, -0.18), color: '#f48fa8' });
  const scarf = new THREE.Mesh(scarfB.build(), M.canvas);
  scarf.visible = false;
  bodyPivot.add(scarf);

  // 2. 圆润黏土大头（带耳朵、齐/偏分蓬松刘海、带高光点的闪亮大眼、腮红、微笑嘴与精致帽饰）
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.385, 0);
  bodyPivot.add(headPivot);

  const headB = new GeoBuilder();
  headB.add(sphere(0.122, 14, 10), { m: T(0, 0.105, 0, 0, 0, 0, 1.04, 0.98, 1.0), color: '#ffe6d4' });
  // 两只圆润小耳朵
  for (const s of [-1, 1]) {
    headB.add(sphere(0.025, 6, 5), { m: T(s * 0.118, 0.098, 0), color: '#ffd9c2' });
    // 闪亮豆豆眼 + 白色星光高光点 + 粉扑扑腮红
    headB.add(sphere(0.019, 7, 5), { m: T(s * 0.044, 0.106, 0.108), color: '#2b1e1a' });
    headB.add(sphere(0.007, 5, 4), { m: T(s * 0.044 + 0.006, 0.113, 0.124), color: '#ffffff' });
    headB.add(sphere(0.024, 6, 5), { m: T(s * 0.072, 0.08, 0.098, 0, 0, 0, 1.15, 0.72, 0.65), color: '#f796a4' });
  }
  // 微笑小嘴
  headB.add(sphere(0.014, 6, 4), { m: T(0, 0.07, 0.116, 0, 0, 0, 1.35, 0.55, 0.5), color: '#e6787e' });

  // 后脑饱满蓬松发冠 + 额前分束立体刘海（告别光球头！）
  headB.add(sphere(0.128, 14, 10), { m: T(0, 0.122, -0.022, 0, 0, 0, 1.05, 1.0, 1.02), color: look.hairColor });
  for (const bx of [-0.068, -0.022, 0.026, 0.068]) {
    headB.add(sphere(0.042, 7, 5), {
      m: T(bx, 0.172, 0.088 - Math.abs(bx) * 0.25, 0.25, 0, bx * 2.2, 0.85, 1.05, 0.65),
      color: look.hairColor,
    });
  }
  // 两侧垂耳鬓发
  for (const s of [-1, 1]) {
    headB.add(sphere(0.044, 7, 5), { m: T(s * 0.105, 0.085, 0.025, 0, 0, 0, 0.75, 1.35, 0.85), color: look.hairColor });
  }

  if (look.hatStyle === 'straw' && look.hatColor) {
    headB.add(cyl(0.21, 0.22, 0.022, 16), { m: T(0, 0.182, 0), color: look.hatColor });
    headB.add(cyl(0.115, 0.125, 0.078, 14), { m: T(0, 0.222, 0), color: look.hatColor });
    headB.add(cyl(0.122, 0.128, 0.026, 14), { m: T(0, 0.2, 0), color: look.outfitColor });
    // 草帽丝带小蝴蝶结
    for (const s of [-1, 1]) {
      headB.add(sphere(0.028, 6, 4), { m: T(s * 0.032, 0.205, -0.125, 0, 0, s * 0.25, 1.2, 0.75, 0.5), color: look.outfitColor });
    }
  } else if (look.hatStyle === 'beret' && look.hatColor) {
    headB.add(sphere(0.132, 12, 8), { m: T(0.018, 0.21, -0.005, 0, 0, -0.22, 1.12, 0.46, 1.12), color: look.hatColor });
    headB.add(cyl(0.01, 0.014, 0.04, 6), { m: T(0.03, 0.268, -0.005, 0, 0, -0.22), color: look.hatColor });
  } else if (look.hatStyle === 'chef' && look.hatColor) {
    headB.add(cyl(0.108, 0.104, 0.055, 12), { m: T(0, 0.2, 0), color: look.hatColor });
    headB.add(sphere(0.126, 12, 8), { m: T(0, 0.248, 0, 0, 0, 0, 1.04, 0.68, 1.04), color: look.hatColor });
  } else if (look.hatStyle === 'painter' && look.hatColor) {
    // 写生小画家：大号倾斜柔软画家帽 + 侧面一根奶油白鹅毛小羽饰！
    headB.add(sphere(0.148, 14, 9), { m: T(-0.022, 0.214, -0.008, 0.06, 0, 0.28, 1.22, 0.5, 1.18), color: look.hatColor });
    headB.add(cyl(0.01, 0.014, 0.042, 6), { m: T(-0.042, 0.278, -0.008, 0, 0, 0.28), color: look.hatColor });
    headB.add(cyl(0.116, 0.122, 0.028, 14), { m: T(0, 0.184, 0), color: '#4c3832' });
    // 侧插鹅毛小羽饰
    headB.add(sphere(0.024, 7, 5), { m: T(0.125, 0.245, 0.02, 0, 0, -0.42, 0.55, 2.3, 0.45), color: '#fffaf0' });
    headB.add(sphere(0.014, 5, 4), { m: T(0.112, 0.2, 0.025), color: '#d85c52' });
  } else if (look.hatStyle === 'postman' && look.hatColor) {
    // 慢邮小信差：经典复古海蓝大檐邮差帽 + 亮褐帽檐 + 额前金色小翼徽章！
    headB.add(cyl(0.138, 0.116, 0.075, 14), { m: T(0, 0.222, -0.005, -0.06, 0, 0), color: look.hatColor });
    headB.add(cyl(0.12, 0.124, 0.026, 14), { m: T(0, 0.184, 0), color: '#2b3e58' });
    headB.add(rbox(0.16, 0.02, 0.11, 0.008), { m: T(0, 0.176, 0.088, 0.12, 0, 0), color: '#3b2c26' });
    // 额前金色飞翼邮差徽章
    headB.add(sphere(0.022, 6, 5), { m: T(0, 0.214, 0.126, 0, 0, 0, 1.3, 0.85, 0.55), color: '#f4c856' });
  } else if (look.hatStyle === 'cap' && look.hatColor) {
    headB.add(sphere(0.13, 12, 8), { m: T(0, 0.185, 0, 0, 0, 0, 1.1, 0.56, 1.1), color: look.hatColor });
    headB.add(cyl(0.155, 0.155, 0.02, 12), { m: T(0, 0.172, 0.035, 0.08, 0, 0), color: look.hatColor });
  } else {
    // 超可爱的双丸子头 + 樱粉发圈！
    for (const s of [-1, 1]) {
      headB.add(sphere(0.062, 10, 7), { m: T(s * 0.102, 0.225, -0.032), color: look.hairColor });
      headB.add(new THREE.TorusGeometry(0.042, 0.012, 5, 10), { m: T(s * 0.09, 0.205, -0.025, 0.4, s * 0.5, 0), color: '#f7a2be' });
    }
  }
  const headMesh = new THREE.Mesh(headB.build(), M.plaster);
  headPivot.add(headMesh);

  // 秘境温泉泡汤时顶在头顶的软糯小白折叠毛巾！
  const towelB = new GeoBuilder();
  towelB.add(rbox(0.14, 0.036, 0.1, 0.014), { m: T(0, 0.245, 0), color: '#fffcf5' });
  towelB.add(rbox(0.145, 0.014, 0.104, 0.005), { m: T(0, 0.245, 0), color: '#e8dfd0' });
  const towel = new THREE.Mesh(towelB.build(), M.canvas);
  towel.visible = false;
  headPivot.add(towel);

  // 3. 带圆头小皮鞋与白袜的可爱双腿
  const legB = new GeoBuilder();
  legB.add(cyl(0.033, 0.029, 0.12, 8), { m: T(0, -0.06, 0), color: '#fff8ef' });
  legB.add(sphere(1, 8, 6), { m: T(0, -0.125, 0.022, 0, 0, 0, 0.038, 0.028, 0.055), color: '#6b4735' });
  const legGeo = legB.build();
  const leftLeg = new THREE.Mesh(legGeo, M.plaster);
  const rightLeg = new THREE.Mesh(legGeo.clone(), M.plaster);
  leftLeg.position.set(-0.048, 0.145, 0);
  rightLeg.position.set(0.048, 0.145, 0);
  bodyPivot.add(leftLeg, rightLeg);

  // 4. 带泡泡袖口与圆润小手的双臂
  const armB = new GeoBuilder();
  armB.add(sphere(0.038, 7, 5), { m: T(0, -0.015, 0), color: look.outfitColor });
  armB.add(cyl(0.028, 0.025, 0.14, 8), { m: T(0, -0.07, 0), color: look.outfitColor });
  armB.add(sphere(0.028, 7, 5), { m: T(0, -0.148, 0), color: '#ffe6d4' });
  const armGeo = armB.build();
  const leftArm = new THREE.Mesh(armGeo, M.plaster);
  const rightArm = new THREE.Mesh(armGeo.clone(), M.plaster);
  leftArm.position.set(-0.118, 0.345, 0);
  rightArm.position.set(0.118, 0.345, 0);
  bodyPivot.add(leftArm, rightArm);

  // 老人专属木拐杖
  let cane: THREE.Mesh | null = null;
  if (look.hasCane) {
    const cb = new GeoBuilder();
    cb.add(cyl(0.015, 0.012, 0.28, 6), { m: T(0.01, -0.22, 0.06, 0.15, 0, 0), color: P.woodDark });
    cb.add(rbox(0.03, 0.024, 0.07, 0.008), { m: T(0.01, -0.1, 0.045), color: P.woodDark });
    cane = new THREE.Mesh(cb.build(), M.wood);
    rightArm.add(cane);
  }

  // 下雨天撑起的可爱马卡龙花边小圆伞
  let umbrella: THREE.Group | null = null;
  if (look.umbrellaColor) {
    umbrella = new THREE.Group();
    const ub = new GeoBuilder();
    ub.add(cyl(0.01, 0.01, 0.44, 6), { m: T(0.01, 0.07, 0.06), color: P.woodDark });
    ub.add(cyl(0.02, 0.28, 0.14, 12), { m: T(0.01, 0.3, 0.06), color: look.umbrellaColor });
    ub.add(sphere(0.025, 6, 5), { m: T(0.01, 0.38, 0.06), color: '#fffaf0' });
    const um = new THREE.Mesh(ub.build(), M.plaster);
    umbrella.add(um);
    umbrella.visible = false;
    rightArm.add(umbrella);
  }

  // 6 种手持生活道具（法棍、花束、绘本、茶杯、复古拍立得相机、篝火烤棉花糖木签！）
  const bagB = new GeoBuilder();
  bagB.add(rbox(0.075, 0.11, 0.075, 0.012), { m: T(0.01, -0.15, 0.055), color: '#e6cfa8' });
  bagB.add(cyl(0.024, 0.022, 0.18, 7), { m: T(0.01, -0.09, 0.07, 0.35, 0, 0.15), color: '#df9442' });
  const baguetteMesh = new THREE.Mesh(bagB.build(), M.wood);
  baguetteMesh.visible = false;
  rightArm.add(baguetteMesh);

  const flwB = new GeoBuilder();
  flwB.add(cyl(0.045, 0.018, 0.11, 7), { m: T(0.01, -0.15, 0.06, 0.35, 0, 0), color: '#78a868' });
  flwB.add(sphere(0.042, 7, 5), { m: T(0.01, -0.09, 0.085), color: P.flowerPink });
  flwB.add(sphere(0.036, 7, 5), { m: T(0.04, -0.1, 0.07), color: P.flowerYellow });
  flwB.add(sphere(0.036, 7, 5), { m: T(-0.02, -0.1, 0.075), color: P.flowerLavender });
  const bouquetMesh = new THREE.Mesh(flwB.build(), M.plaster);
  bouquetMesh.visible = false;
  rightArm.add(bouquetMesh);

  const bkB = new GeoBuilder();
  bkB.add(rbox(0.09, 0.025, 0.11, 0.006), { m: T(-0.03, -0.13, 0.08, 0.3, 0.2, 0), color: '#3b577c' });
  bkB.add(rbox(0.082, 0.022, 0.1, 0.005), { m: T(-0.03, -0.12, 0.08, 0.3, 0.2, 0), color: '#fffaf0' });
  const bookMesh = new THREE.Mesh(bkB.build(), M.wood);
  bookMesh.visible = false;
  rightArm.add(bookMesh);

  const cupB = new GeoBuilder();
  cupB.add(cyl(0.034, 0.024, 0.075, 8), { m: T(0, -0.13, 0.07), color: '#fffaf2' });
  cupB.add(sphere(0.032, 7, 5), { m: T(0, -0.085, 0.07), color: '#f7a8c4' });
  const cupMesh = new THREE.Mesh(cupB.build(), M.plaster);
  cupMesh.visible = false;
  rightArm.add(cupMesh);

  // 迷你复古拍立得相机 + 拍照瞬间闪光灯泡
  const camGroup = new THREE.Group();
  const camB = new GeoBuilder();
  camB.add(rbox(0.088, 0.072, 0.058, 0.012), { m: T(-0.03, -0.14, 0.08), color: '#fff6ea' });
  camB.add(rbox(0.09, 0.024, 0.06, 0.008), { m: T(-0.03, -0.16, 0.08), color: '#9cd6c8' });
  camB.add(cyl(0.022, 0.022, 0.025, 10), { m: T(-0.03, -0.14, 0.115, Math.PI / 2, 0, 0), color: '#3b3740' });
  const camBody = new THREE.Mesh(camB.build(), M.plaster);
  const flashB = new GeoBuilder();
  flashB.add(sphere(0.045, 7, 5), { m: T(-0.005, -0.115, 0.12), color: '#ffffff' });
  const cameraFlash = new THREE.Mesh(flashB.build(), M.bulb);
  cameraFlash.visible = false;
  camGroup.add(camBody, cameraFlash);
  camGroup.visible = false;
  rightArm.add(camGroup);

  // 篝火烤棉花糖小木签
  const marshB = new GeoBuilder();
  marshB.add(cyl(0.006, 0.006, 0.28, 5), { m: T(0, -0.15, 0.18, Math.PI / 2 - 0.25, 0, 0), color: '#b58453' });
  marshB.add(cyl(0.028, 0.028, 0.042, 8), { m: T(0, -0.11, 0.32, Math.PI / 2 - 0.25, 0, 0), color: '#fff7ea' });
  marshB.add(sphere(0.024, 6, 5), { m: T(0, -0.105, 0.34), color: '#f2ca88' });
  const marshMesh = new THREE.Mesh(marshB.build(), M.plaster);
  marshMesh.visible = false;
  rightArm.add(marshMesh);

  // 写生小画家专属：原木水彩调色盘（嵌 4 色柔和颜料点）+ 细长画笔！
  const palB = new GeoBuilder();
  palB.add(cyl(0.082, 0.082, 0.014, 12), { m: T(-0.02, -0.145, 0.085, 0.35, 0, 0.18, 1.15, 1, 0.85), color: '#d8a66e' });
  palB.add(sphere(0.016, 5, 4), { m: T(-0.055, -0.135, 0.098), color: '#f27c92' });
  palB.add(sphere(0.015, 5, 4), { m: T(-0.018, -0.126, 0.115), color: '#f6cf58' });
  palB.add(sphere(0.015, 5, 4), { m: T(0.022, -0.134, 0.105), color: '#6cb2e2' });
  palB.add(sphere(0.014, 5, 4), { m: T(0.032, -0.15, 0.072), color: '#7cc27e' });
  // 小木画笔与沾粉笔尖
  palB.add(cyl(0.006, 0.008, 0.19, 6), { m: T(0.015, -0.12, 0.11, 1.25, 0, -0.35), color: '#8d5936' });
  palB.add(sphere(0.013, 5, 4), { m: T(0.048, -0.095, 0.195), color: '#f48fa8' });
  const paletteMesh = new THREE.Mesh(palB.build(), M.wood);
  paletteMesh.visible = false;
  rightArm.add(paletteMesh);

  // 慢邮小信差专属：奶油白复古信封 + 朱红火漆印章！
  const letB = new GeoBuilder();
  letB.add(rbox(0.115, 0.082, 0.016, 0.004), { m: T(-0.01, -0.14, 0.095, 0.38, -0.22, 0.1), color: '#fffbf0' });
  letB.add(rbox(0.105, 0.012, 0.018, 0.003), { m: T(-0.01, -0.125, 0.101, 0.38, -0.22, 0.1), color: '#e6d4b8' });
  letB.add(sphere(0.016, 6, 5), { m: T(-0.01, -0.135, 0.106), color: '#d84e42' });
  const letterMesh = new THREE.Mesh(letB.build(), M.plaster);
  letterMesh.visible = false;
  rightArm.add(letterMesh);

  // v1.4 岸边钓鱼专属：细竹钓鱼竿 + 垂落鱼线 + 红白小红浮标
  const rodB = new GeoBuilder();
  rodB.add(cyl(0.005, 0.011, 0.92, 6), { m: T(0, -0.02, 0.44, Math.PI / 2 - 0.34, 0, 0), color: '#c49456' });
  rodB.add(cyl(0.0025, 0.0025, 0.44, 4), { m: T(0, -0.07, 0.87), color: '#e8f1f5' });
  rodB.add(sphere(0.022, 7, 5), { m: T(0, -0.27, 0.87), color: '#e25448' });
  rodB.add(sphere(0.017, 6, 4), { m: T(0, -0.292, 0.87), color: '#fffaf2' });
  const rodMesh = new THREE.Mesh(rodB.build(), M.plaster);
  rodMesh.visible = false;
  rightArm.add(rodMesh);

  // v1.4 庭院浇花专属：复古薄荷绿/铜色小洒水壶 + 长壶嘴 + 莲蓬喷头
  const canB = new GeoBuilder();
  canB.add(cyl(0.056, 0.068, 0.12, 9), { m: T(0, -0.17, 0.08), color: '#6ea89b' });
  canB.add(cyl(0.012, 0.016, 0.16, 6), { m: T(0, -0.15, 0.18, Math.PI / 2 - 0.42, 0, 0), color: '#d6a468' });
  canB.add(cyl(0.028, 0.014, 0.032, 8), { m: T(0, -0.12, 0.25, Math.PI / 2 - 0.42, 0, 0), color: '#e2b878' });
  canB.add(rbox(0.022, 0.078, 0.062, 0.008), { m: T(0, -0.15, 0.02), color: '#5c9386' });
  const canMesh = new THREE.Mesh(canB.build(), M.plaster);
  canMesh.visible = false;
  rightArm.add(canMesh);

  // v1.4 门前扫地专属：手工木柄竹扫把
  const broomB = new GeoBuilder();
  broomB.add(cyl(0.011, 0.012, 0.68, 6), { m: T(0, -0.22, 0.14, 0.35, 0, 0), color: '#a87646' });
  broomB.add(cyl(0.028, 0.088, 0.22, 8), { m: T(0, -0.58, 0.27, 0.35, 0, 0), color: '#deb86c' });
  broomB.add(cyl(0.032, 0.032, 0.026, 8), { m: T(0, -0.49, 0.24, 0.35, 0, 0), color: '#c44f42' });
  const broomMesh = new THREE.Mesh(broomB.build(), M.wood);
  broomMesh.visible = false;
  rightArm.add(broomMesh);

  // v1.4 树下野餐专属：藤编野餐篮 + 小草莓点心
  const basketB = new GeoBuilder();
  basketB.add(rbox(0.14, 0.09, 0.11, 0.022), { m: T(0, -0.19, 0.06), color: '#cf9b5f' });
  basketB.add(rbox(0.146, 0.024, 0.116, 0.008), { m: T(0, -0.145, 0.06), color: '#e86a62' });
  basketB.add(cyl(0.009, 0.009, 0.13, 6), { m: T(0, -0.105, 0.06, 0, 0, Math.PI / 2), color: '#a8753e' });
  const basketMesh = new THREE.Mesh(basketB.build(), M.wood);
  basketMesh.visible = false;
  rightArm.add(basketMesh);

  const lanternB = new GeoBuilder();
  lanternB.add(sphere(0.048, 8, 6), { m: T(0, -0.16, 0.07), color: P.lampGlow });
  const lantern = new THREE.Mesh(lanternB.build(), M.lantern);
  lantern.visible = false;
  leftArm.add(lantern);

  return {
    group,
    bodyPivot,
    headPivot,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    cane,
    umbrella,
    scarf,
    towel,
    lantern,
    cameraFlash,
    heldMeshes: {
      baguette: baguetteMesh,
      bouquet: bouquetMesh,
      book: bookMesh,
      cup: cupMesh,
      camera: camGroup,
      marshmallow: marshMesh,
      palette: paletteMesh,
      letter: letterMesh,
      rod: rodMesh,
      watering_can: canMesh,
      broom: broomMesh,
      picnic_basket: basketMesh,
    },
  };
}
