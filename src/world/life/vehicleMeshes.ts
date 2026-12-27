import * as THREE from 'three';
import { cyl, GeoBuilder, rbox, sphere, T } from '../../core/geo';
import { P } from '../../core/palette';
import { M } from '../../render/materials';
import { getCarBeamMat } from './primitives';

export interface CarStyle {
  name: string;
  bodyColor: string;
  roofColor: string;
  kind: 'beetle' | 'van' | 'roadster';
}

export const CAR_STYLES: CarStyle[] = [
  { name: '奶油烘焙配送车', bodyColor: '#f5dfb8', roofColor: '#d97a64', kind: 'van' },
  { name: '薄荷甲壳虫', bodyColor: '#8cd1b8', roofColor: '#fffaf0', kind: 'beetle' },
  { name: '樱粉敞篷小跑车', bodyColor: '#f2a8be', roofColor: '#fff8ee', kind: 'roadster' },
];

export interface TramStyle {
  name: string;
  lowerColor: string;
  upperColor: string;
  stripeColor: string;
  roofColor: string;
}

export const TRAM_STYLES: TramStyle[] = [
  { name: '镰仓江之电号', lowerColor: '#2f6a4f', upperColor: '#f7e9be', stripeColor: '#e6b85a', roofColor: '#b5bec6' },
  { name: '月光海列车号', lowerColor: '#c74f48', upperColor: '#faf0dc', stripeColor: '#e8bd64', roofColor: '#66727f' },
];

/** 构造前轮可真实转向的复古小汽车（内置司机 + 可见乘客座位） */
export function createCarMesh(style: CarStyle): {
  root: THREE.Group;
  chassis: THREE.Group;
  frontLeftPivot: THREE.Group;
  frontRightPivot: THREE.Group;
  wheels: THREE.Mesh[];
  beamMesh: THREE.Mesh;
  passengerMesh: THREE.Mesh;
} {
  const root = new THREE.Group();
  root.name = 'vintage-car';
  const chassis = new THREE.Group();
  root.add(chassis);

  const bodyB = new GeoBuilder();
  const bulbB = new GeoBuilder();

  if (style.kind === 'van') {
    bodyB.add(rbox(0.56, 0.22, 1.02, 0.06), { m: T(0, 0.21, 0), color: style.bodyColor });
    bodyB.add(rbox(0.52, 0.2, 0.86, 0.06), { m: T(0, 0.38, -0.02), color: style.roofColor });
    bodyB.add(rbox(0.535, 0.13, 0.72, 0.02), { m: T(0, 0.37, -0.01), color: '#394b5e' });
    bodyB.add(rbox(0.38, 0.04, 0.46, 0.01), { m: T(0, 0.49, -0.05), color: P.wood });
    bodyB.add(sphere(0.085, 8, 6), { m: T(0, 0.54, -0.05, 0, 0, 0, 1.4, 0.7, 0.9), color: '#e6a14e' });
  } else if (style.kind === 'roadster') {
    bodyB.add(rbox(0.56, 0.21, 0.98, 0.065), { m: T(0, 0.2, 0), color: style.bodyColor });
    bodyB.add(rbox(0.42, 0.12, 0.34, 0.025), { m: T(0, 0.3, -0.06), color: style.roofColor });
    bodyB.add(rbox(0.46, 0.14, 0.04, 0.01), { m: T(0, 0.34, 0.16, -0.35, 0, 0), color: '#d8e8f2' });
  } else {
    bodyB.add(rbox(0.56, 0.21, 0.98, 0.07), { m: T(0, 0.2, 0), color: style.bodyColor });
    bodyB.add(rbox(0.48, 0.19, 0.56, 0.07), { m: T(0, 0.36, -0.03), color: style.roofColor });
    bodyB.add(rbox(0.495, 0.12, 0.44, 0.02), { m: T(0, 0.34, -0.03), color: '#394b5e' });
  }

  bodyB.add(rbox(0.58, 0.045, 0.06, 0.015), { m: T(0, 0.13, 0.5), color: '#e8e4dc' });
  bodyB.add(rbox(0.58, 0.045, 0.06, 0.015), { m: T(0, 0.13, -0.5), color: '#e8e4dc' });

  for (const s of [-1, 1]) {
    bodyB.add(cyl(0.055, 0.055, 0.04, 10), { m: T(s * 0.19, 0.22, 0.49, Math.PI / 2, 0, 0), color: '#fff8ea' });
    bulbB.add(sphere(0.046, 8, 6), { m: T(s * 0.19, 0.22, 0.505), color: '#fff2b2' });
    bulbB.add(rbox(0.07, 0.045, 0.03, 0.008), { m: T(s * 0.2, 0.2, -0.495), color: '#ff5252' });
  }

  const bodyMesh = new THREE.Mesh(bodyB.build(), M.plaster);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  const bulbMesh = new THREE.Mesh(bulbB.build(), M.lantern);
  chassis.add(bodyMesh, bulbMesh);

  // 内置可爱小司机（敞篷小跑车与车窗里清晰可见，告别无人驾驶幽灵车！）
  const drvY = style.kind === 'roadster' ? 0.36 : 0.34;
  const drvZ = style.kind === 'van' ? 0.16 : 0.02;
  const drvB = new GeoBuilder();
  drvB.add(cyl(0.055, 0.075, 0.1, 8), { m: T(-0.11, drvY - 0.05, drvZ), color: '#587898' });
  drvB.add(sphere(0.068, 8, 6), { m: T(-0.11, drvY + 0.04, drvZ), color: '#ffe5d2' });
  drvB.add(sphere(0.072, 8, 6), { m: T(-0.11, drvY + 0.075, drvZ - 0.01, 0, 0, 0, 1.05, 0.58, 1.05), color: '#6b4c3b' });
  const driverMesh = new THREE.Mesh(drvB.build(), M.plaster);
  chassis.add(driverMesh);

  // 招手打车上车后显形的乘客座位小人
  const paxB = new GeoBuilder();
  paxB.add(cyl(0.055, 0.075, 0.1, 8), { m: T(0.11, drvY - 0.05, drvZ - 0.02), color: '#f29eb6' });
  paxB.add(sphere(0.068, 8, 6), { m: T(0.11, drvY + 0.04, drvZ - 0.02), color: '#ffe5d2' });
  paxB.add(cyl(0.105, 0.11, 0.016, 10), { m: T(0.11, drvY + 0.095, drvZ - 0.02), color: '#f4d998' });
  paxB.add(cyl(0.062, 0.068, 0.045, 8), { m: T(0.11, drvY + 0.118, drvZ - 0.02), color: '#f4d998' });
  const passengerMesh = new THREE.Mesh(paxB.build(), M.plaster);
  passengerMesh.visible = false;
  chassis.add(passengerMesh);

  const wheelB = new GeoBuilder();
  wheelB.add(cyl(0.105, 0.105, 0.07, 12), { m: T(0, 0, 0, 0, 0, Math.PI / 2), color: '#2d3036' });
  wheelB.add(cyl(0.06, 0.06, 0.078, 10), { m: T(0, 0, 0, 0, 0, Math.PI / 2), color: '#f5efe2' });
  const wheelGeo = wheelB.build();
  const wheels: THREE.Mesh[] = [];

  const frontLeftPivot = new THREE.Group();
  frontLeftPivot.position.set(-0.27, 0.105, 0.29);
  const frontRightPivot = new THREE.Group();
  frontRightPivot.position.set(0.27, 0.105, 0.29);
  root.add(frontLeftPivot, frontRightPivot);

  const wFL = new THREE.Mesh(wheelGeo, M.wood);
  const wFR = new THREE.Mesh(wheelGeo, M.wood);
  wFL.castShadow = wFR.castShadow = true;
  frontLeftPivot.add(wFL);
  frontRightPivot.add(wFR);
  wheels.push(wFL, wFR);

  for (const wx of [-0.27, 0.27]) {
    const wR = new THREE.Mesh(wheelGeo, M.wood);
    wR.position.set(wx, 0.105, -0.29);
    wR.castShadow = true;
    root.add(wR);
    wheels.push(wR);
  }

  const beamGeo = new THREE.PlaneGeometry(1.15, 2.1);
  beamGeo.rotateX(-Math.PI / 2);
  beamGeo.translate(0, 0.03, 1.48);
  const beamMesh = new THREE.Mesh(beamGeo, getCarBeamMat());
  beamMesh.renderOrder = 3;
  beamMesh.visible = false;
  root.add(beamMesh);

  return { root, chassis, frontLeftPivot, frontRightPivot, wheels, beamMesh, passengerMesh };
}

/** 构造日式复古海边单节小电车（镰仓江之电 × 千与千寻海上列车：圆润车头 + 全景暖光窗 + 乘客窗影） */
export function createTramMesh(style: TramStyle): {
  root: THREE.Group;
  chassis: THREE.Group;
  wheels: THREE.Mesh[];
  beamMesh: THREE.Mesh;
  passengerMeshes: THREE.Mesh[];
} {
  const root = new THREE.Group();
  root.name = 'japanese-tram';
  const chassis = new THREE.Group();
  root.add(chassis);

  const bodyB = new GeoBuilder();
  const metalB = new GeoBuilder();
  const bulbB = new GeoBuilder();

  // 底盘转向架 + 防撞排障器
  metalB.add(rbox(0.82, 0.12, 2.08, 0.025), { m: T(0, 0.16, 0), color: '#394048' });
  for (const end of [-1, 1]) {
    metalB.add(rbox(0.86, 0.08, 0.12, 0.02), { m: T(0, 0.14, end * 1.14), color: '#4c545e' });
  }

  // 下半车厢（江之电深绿 / 海列车绯红）+ 金色腰带 + 上半奶油车窗带
  bodyB.add(rbox(0.94, 0.42, 2.26, 0.09), { m: T(0, 0.41, 0), color: style.lowerColor });
  bodyB.add(rbox(0.96, 0.055, 2.28, 0.015), { m: T(0, 0.61, 0), color: style.stripeColor });
  bodyB.add(rbox(0.92, 0.42, 2.2, 0.08), { m: T(0, 0.81, 0), color: style.upperColor });

  // 柔和拱形车顶 + 顶上通风盖 + 铜铃
  bodyB.add(rbox(0.96, 0.13, 2.28, 0.06), { m: T(0, 1.04, 0), color: style.roofColor });
  bodyB.add(rbox(0.68, 0.075, 1.88, 0.03), { m: T(0, 1.12, 0), color: '#d8dee4' });

  // 车顶日式菱形金属受电弓（Pantograph）
  metalB.add(rbox(0.32, 0.04, 0.34, 0.01), { m: T(0, 1.17, 0), color: '#5d6670' });
  for (const side of [-0.14, 0.14]) {
    metalB.add(rbox(0.028, 0.3, 0.028, 0.006), { m: T(side, 1.29, 0.08, 0.56, 0, 0), color: '#6b7480' });
    metalB.add(rbox(0.028, 0.3, 0.028, 0.006), { m: T(side, 1.29, -0.08, -0.56, 0, 0), color: '#6b7480' });
    metalB.add(rbox(0.026, 0.28, 0.026, 0.006), { m: T(side, 1.49, 0.08, -0.56, 0, 0), color: '#6b7480' });
    metalB.add(rbox(0.026, 0.28, 0.026, 0.006), { m: T(side, 1.49, -0.08, 0.56, 0, 0), color: '#6b7480' });
  }
  metalB.add(rbox(0.56, 0.032, 0.07, 0.008), { m: T(0, 1.6, 0), color: '#87919c' });

  // 两侧 4 扇大视野全景车窗（夜里透出《千与千寻》海上列车般的暖金灯火！）
  for (const side of [-1, 1]) {
    for (const wz of [-0.72, -0.24, 0.24, 0.72]) {
      metalB.add(rbox(0.035, 0.33, 0.38, 0.015), { m: T(side * 0.458, 0.81, wz), color: '#5a4a3c' });
      bulbB.add(rbox(0.028, 0.27, 0.32, 0.01), { m: T(side * 0.464, 0.81, wz), color: '#ffe5a3' });
    }
  }

  // 前后双向复古车头：三片式车窗 + 车顶正中大圆头灯 + 底部双红尾灯 + 目的地小行先板
  for (const end of [-1, 1]) {
    // 前挡风玻璃
    for (const wx of [-0.24, 0, 0.24]) {
      metalB.add(rbox(0.21, 0.32, 0.04, 0.014), { m: T(wx, 0.81, end * 1.095), color: '#4d4138' });
      bulbB.add(rbox(0.16, 0.26, 0.03, 0.01), { m: T(wx, 0.81, end * 1.105), color: '#ffe8b0' });
    }
    // 车顶中央复古大圆头灯（江之电招牌！）
    metalB.add(cyl(0.11, 0.11, 0.14, 14), { m: T(0, 1.08, end * 1.12, Math.PI / 2, 0, 0), color: '#4a525a' });
    bulbB.add(sphere(0.09, 10, 8), { m: T(0, 1.08, end * 1.18), color: '#fff3ba' });
    // 车头左右小小复古尾灯 & 中央目的地小牌
    for (const sx of [-0.31, 0.31]) {
      bulbB.add(sphere(0.046, 8, 6), { m: T(sx, 0.38, end * 1.135), color: end > 0 ? '#ffe79e' : '#ff5e5e' });
    }
    bodyB.add(rbox(0.32, 0.13, 0.03, 0.01), { m: T(0, 0.42, end * 1.135), color: '#fffaf0' });
  }

  const bodyMesh = new THREE.Mesh(bodyB.build(), M.plaster);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  const metalMesh = new THREE.Mesh(metalB.build(), M.wood);
  metalMesh.castShadow = true;
  const bulbMesh = new THREE.Mesh(bulbB.build(), M.lantern);
  chassis.add(bodyMesh, metalMesh, bulbMesh);

  // 车窗里探出看海的 3 组可切换乘客剪影（有人从候车亭上电车时逐个亮出！）
  const paxConfigs: { z: number; side: number; hat: string; outfit: string }[] = [
    { z: 0.24, side: 1, hat: '#f4d998', outfit: '#f2a4ba' },
    { z: -0.24, side: -1, hat: '#6d8cb0', outfit: '#8cc9b6' },
    { z: -0.72, side: 1, hat: '#ffe066', outfit: '#f2c879' },
  ];
  const passengerMeshes: THREE.Mesh[] = [];
  for (const pc of paxConfigs) {
    const pb = new GeoBuilder();
    const x = pc.side * 0.455;
    pb.add(cyl(0.055, 0.072, 0.11, 8), { m: T(x, 0.72, pc.z), color: pc.outfit });
    pb.add(sphere(0.068, 8, 6), { m: T(x, 0.82, pc.z), color: '#ffe6d4' });
    pb.add(sphere(0.072, 8, 6), { m: T(x, 0.865, pc.z, 0, 0, 0, 1.08, 0.55, 1.08), color: pc.hat });
    const pm = new THREE.Mesh(pb.build(), M.plaster);
    pm.visible = false;
    chassis.add(pm);
    passengerMeshes.push(pm);
  }

  // 4 对铁轨钢轮
  const wheelGeo = new GeoBuilder().add(cyl(0.11, 0.11, 0.06, 12), { m: T(0, 0, 0, 0, 0, Math.PI / 2), color: '#394048' }).build();
  const wheels: THREE.Mesh[] = [];
  for (const wz of [-0.72, -0.34, 0.34, 0.72]) {
    for (const wx of [-0.42, 0.42]) {
      const w = new THREE.Mesh(wheelGeo, M.wood);
      w.position.set(wx, 0.11, wz);
      w.castShadow = true;
      root.add(w);
      wheels.push(w);
    }
  }

  const beamGeo = new THREE.PlaneGeometry(1.5, 2.8);
  beamGeo.rotateX(-Math.PI / 2);
  beamGeo.translate(0, 0.05, 2.25);
  const beamMesh = new THREE.Mesh(beamGeo, getCarBeamMat());
  beamMesh.renderOrder = 3;
  beamMesh.visible = false;
  root.add(beamMesh);

  return { root, chassis, wheels, beamMesh, passengerMeshes };
}
