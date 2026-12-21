import * as THREE from 'three';
import { cyl, GeoBuilder, rbox, sphere, T } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { M, U } from '../render/materials';
import { sound } from '../core/audio';
import { heightAt, normalAt, PONDS } from './terrain';
import { GRID, land, waterLevelForElev } from './land';
import { roadSurfaceY, type RoadNetwork } from './roads';
import type { Town, TownHouse } from '../town/town';
import type { ShopKind } from '../town/shops';
import type { Entity, InteractPose, InteractSlot } from '../game/entities';

// ---------------------------------------------------------------------------
// 小镇生命力、黏土风精雕 Q 版居民、全场景深度交互（旋转木马/热气球升空/摩天轮/
// 温泉泡汤/五大地标打卡/候车亭真载客电车/路边打车）、治愈小动物（猫/柴犬/游鸭/海鸥/花海兔）
// ---------------------------------------------------------------------------

export type SeasonKind = 'spring' | 'summer' | 'autumn' | 'winter';
export type WeatherKind = 'clear' | 'rain' | 'petals' | 'leaves' | 'snow';
export type VillagerRole = 'shopkeeper' | 'elder' | 'mother_child' | 'couple' | 'traveler' | 'artist' | 'postman';
type HeldItem =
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
type LifeState =
  | 'indoors'
  | 'walking_out'
  | 'at_goal'
  | 'walking_home'
  | 'greeting'
  | 'poked'
  | 'waiting_car'
  | 'riding_car'
  | 'waiting_tram'
  | 'riding_tram';

interface PersonLook {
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

interface PersonRig {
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

interface GoalTarget {
  kind:
    | 'shop'
    | 'cafe_sit'
    | 'sea'
    | 'neighbor'
    | 'interact'
    | 'delivery'
    | 'onsen'
    | 'fishing'
    | 'gardening'
    | 'sweeping'
    | 'picnic';
  shopKind: ShopKind | null;
  cellV: number;
  spot: THREE.Vector2;
  lookAt: THREE.Vector2;
  slot?: InteractSlot;
  onsenSpot?: OnsenSpot;
}

interface Villager {
  id: number;
  role: VillagerRole;
  homeKey: string;
  root: THREE.Group;
  main: PersonRig;
  /** 母子同行的小朋友 或 情侣同行的伴侣 */
  companion: PersonRig | null;
  /** 走路时的基础左右编队偏移（双人交互上下车时还原用） */
  mainWalkOffset: THREE.Vector3;
  compWalkOffset: THREE.Vector3;
  chatBubble: THREE.Mesh;
  moodSprite: THREE.Sprite;
  moodIcon: string;
  held: HeldItem;
  state: LifeState;
  prevState: LifeState;
  timer: number;
  greetCooldown: number;
  greetPartner: Villager | null;
  sitting: boolean;
  runningInRain: boolean;
  usingUmbrella: boolean;
  doorScale: number;
  waypoints: THREE.Vector2[];
  wpIndex: number;
  segProgress: number;
  segLen: number;
  speed: number;
  maxSpeed: number;
  laneOff: number;
  /** 迎面相遇时的柔和物理侧身避让偏移（告别行人穿模） */
  avoidOff: number;
  /** 本次出门是否已执行过“买完咖啡/面包去逛公园海边”的二段因果链 */
  secondStopDone: boolean;
  phase: number;
  heading: number;
  headYaw: number;
  headPitch: number;
  goal: GoalTarget | null;
  /** 当前正在体验的场景交互槽位 */
  activeSlot: InteractSlot | null;
  activeOnsen: OnsenSpot | null;
  prepareLeaveFired: boolean;
  /** 喷泉抛币、拍照闪光与店长吆喝计时 */
  actionTimer: number;
  coinMesh: THREE.Mesh;
  coinT: number;
  /** 树下野餐时在脚下展开的红白格野餐垫 */
  picnicBlanket: THREE.Mesh;
  /** 真实乘车与等车状态 */
  ridingCar: Car | null;
  ridingTram: Tram | null;
  rideTimer: number;
  waitBoardTimer: number;
  rideStopsLeft: number;
  pos: THREE.Vector3;
}

interface TownCat {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  tailPivot: THREE.Group;
  heart: THREE.Mesh;
  homeKey: string;
  colorName: string;
  pos: THREE.Vector3;
  target: THREE.Vector2;
  origin: THREE.Vector2;
  heading: number;
  state: 'sleep' | 'sit' | 'walk' | 'poked';
  timer: number;
  phase: number;
}

interface TownDog {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  tailPivot: THREE.Group;
  legs: THREE.Mesh[];
  heart: THREE.Mesh;
  currV: number;
  prevV: number;
  nextV: number;
  p0: THREE.Vector2;
  p1: THREE.Vector2;
  p2: THREE.Vector2;
  t: number;
  segLen: number;
  speed: number;
  heading: number;
  phase: number;
  pokeTimer: number;
  pos: THREE.Vector3;
}

interface DuckFamily {
  pondId: number;
  root: THREE.Group;
  mama: THREE.Group;
  ducklings: THREE.Group[];
  heart: THREE.Mesh;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  level: number;
  angle: number;
  speed: number;
  pokeTimer: number;
  trail: { x: number; z: number; rot: number }[];
  pos: THREE.Vector3;
}

interface HomeResident {
  homeKey: string;
  spotKind: 'balcony' | 'porch';
  activity: 'coffee' | 'flowers' | 'book' | 'view';
  root: THREE.Group;
  rig: PersonRig;
  heart: THREE.Mesh;
  pos: THREE.Vector3;
  baseRotY: number;
  phase: number;
  pokeTimer: number;
  waveTimer: number;
}

interface CarStyle {
  name: string;
  bodyColor: string;
  roofColor: string;
  kind: 'beetle' | 'van' | 'roadster';
}

const CAR_STYLES: CarStyle[] = [
  { name: '奶油烘焙配送车', bodyColor: '#f5dfb8', roofColor: '#d97a64', kind: 'van' },
  { name: '薄荷甲壳虫', bodyColor: '#8cd1b8', roofColor: '#fffaf0', kind: 'beetle' },
  { name: '樱粉敞篷小跑车', bodyColor: '#f2a8be', roofColor: '#fff8ee', kind: 'roadster' },
];

interface Car {
  styleName: string;
  root: THREE.Group;
  chassis: THREE.Group;
  frontLeftPivot: THREE.Group;
  frontRightPivot: THREE.Group;
  wheels: THREE.Mesh[];
  beamMesh: THREE.Mesh;
  passengerMesh: THREE.Mesh;
  passenger: Villager | null;
  destV: number;
  rideTimer: number;
  currV: number;
  prevV: number;
  nextV: number;
  p0: THREE.Vector2;
  p1: THREE.Vector2;
  p2: THREE.Vector2;
  t: number;
  segLen: number;
  speed: number;
  maxSpeed: number;
  laneOff: number;
  targetLaneOff: number;
  parkTimer: number;
  parkCooldown: number;
  pokeTimer: number;
  heading: number;
  pitch: number;
  pos: THREE.Vector3;
  seed: number;
}

interface TramStyle {
  name: string;
  lowerColor: string;
  upperColor: string;
  stripeColor: string;
  roofColor: string;
}

const TRAM_STYLES: TramStyle[] = [
  { name: '镰仓江之电号', lowerColor: '#2f6a4f', upperColor: '#f7e9be', stripeColor: '#e6b85a', roofColor: '#b5bec6' },
  { name: '月光海列车号', lowerColor: '#c74f48', upperColor: '#faf0dc', stripeColor: '#e8bd64', roofColor: '#66727f' },
];

interface Tram {
  styleName: string;
  root: THREE.Group;
  chassis: THREE.Group;
  wheels: THREE.Mesh[];
  beamMesh: THREE.Mesh;
  passengerMeshes: THREE.Mesh[];
  passengers: Villager[];
  componentId: number;
  /** 纯闭环长轨上的同向有序轨道格（彻底杜绝两车对撞死锁！） */
  loopOrder: number[] | null;
  loopIdx: number;
  currV: number;
  prevV: number;
  nextV: number;
  p0: THREE.Vector2;
  p1: THREE.Vector2;
  p2: THREE.Vector2;
  t: number;
  segLen: number;
  speed: number;
  maxSpeed: number;
  waitTimer: number;
  stationCooldown: number;
  stuckTimer: number;
  pokeTimer: number;
  heading: number;
  pos: THREE.Vector3;
  seed: number;
}

interface StationStop {
  entityId: number;
  railV: number;
  spot: THREE.Vector2;
  exitSpot: THREE.Vector2;
}

interface OnsenSpot {
  cellV: number;
  x: number;
  z: number;
  waterY: number;
  approach: THREE.Vector2;
  occupant: number | null;
}

interface TownSeagull {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  heart: THREE.Mesh;
  anchor: THREE.Vector2;
  pos: THREE.Vector3;
  angle: number;
  radius: number;
  alt: number;
  speed: number;
  state: 'fly' | 'perch';
  timer: number;
  phase: number;
  pokeTimer: number;
}

interface MeadowRabbit {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  earL: THREE.Mesh;
  earR: THREE.Mesh;
  heart: THREE.Mesh;
  origin: THREE.Vector2;
  target: THREE.Vector2;
  pos: THREE.Vector3;
  heading: number;
  state: 'idle' | 'hop' | 'poked';
  timer: number;
  phase: number;
  colorName: string;
}

const _v2A = new THREE.Vector2();
const _v2B = new THREE.Vector2();
const _norm = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _mat = new THREE.Matrix4();
const _xAxis = new THREE.Vector3();
const _yAxis = new THREE.Vector3();
const _zAxis = new THREE.Vector3();

function evalQuadBezier(p0: THREE.Vector2, p1: THREE.Vector2, p2: THREE.Vector2, t: number, outPos: THREE.Vector2, outTan: THREE.Vector2): void {
  const u = 1 - t;
  outPos.x = u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x;
  outPos.y = u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y;
  outTan.x = 2 * u * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
  outTan.y = 2 * u * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
  const l = Math.hypot(outTan.x, outTan.y) || 1;
  outTan.x /= l;
  outTan.y /= l;
}

let carBeamMat: THREE.MeshBasicMaterial | null = null;
function getCarBeamMat(): THREE.MeshBasicMaterial {
  if (!carBeamMat) {
    if (typeof document === 'undefined') {
      carBeamMat = new THREE.MeshBasicMaterial({ color: '#ffefb8', transparent: true, opacity: 0.35, depthWrite: false });
      return carBeamMat;
    }
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(64, 16, 4, 64, 72, 60);
    grd.addColorStop(0, 'rgba(255, 240, 190, 0.52)');
    grd.addColorStop(0.55, 'rgba(255, 232, 168, 0.2)');
    grd.addColorStop(1, 'rgba(255, 232, 168, 0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    carBeamMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }
  return carBeamMat;
}

function makeHeartMesh(yOffset = 0.92): THREE.Mesh {
  const b = new GeoBuilder();
  b.add(sphere(0.044, 7, 5), { m: T(-0.026, 0.02, 0), color: '#ff7d9c' });
  b.add(sphere(0.044, 7, 5), { m: T(0.026, 0.02, 0), color: '#ff7d9c' });
  b.add(cyl(0.052, 0.004, 0.065, 8), { m: T(0, -0.015, 0), color: '#ff7d9c' });
  const m = new THREE.Mesh(b.build(), M.plaster);
  m.position.set(0, yOffset, 0);
  m.visible = false;
  return m;
}

const moodMatCache = new Map<string, THREE.SpriteMaterial>();
function getMoodMat(icon: string): THREE.SpriteMaterial {
  let mat = moodMatCache.get(icon);
  if (mat) return mat;
  if (typeof document === 'undefined') {
    mat = new THREE.SpriteMaterial({ color: '#fff8f2', transparent: true, opacity: 0.92, depthWrite: false });
    moodMatCache.set(icon, mat);
    return mat;
  }
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  // 软乎乎的奶油云朵气泡底座 + 小尾巴
  g.save();
  g.shadowColor = 'rgba(72, 48, 60, 0.2)';
  g.shadowBlur = 10;
  g.shadowOffsetY = 4;
  g.fillStyle = 'rgba(255, 251, 245, 0.95)';
  g.beginPath();
  g.arc(64, 54, 38, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(52, 86);
  g.lineTo(64, 106);
  g.lineTo(76, 86);
  g.closePath();
  g.fill();
  g.restore();
  g.strokeStyle = 'rgba(240, 185, 195, 0.72)';
  g.lineWidth = 3.5;
  g.beginPath();
  g.arc(64, 54, 38, 0, Math.PI * 2);
  g.stroke();
  g.font = '46px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(icon, 64, 57);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  moodMatCache.set(icon, mat);
  return mat;
}

function makeMoodSprite(icon = '✨', yOffset = 1.05): THREE.Sprite {
  const sp = new THREE.Sprite(getMoodMat(icon));
  sp.position.set(0, yOffset, 0);
  sp.scale.set(0.36, 0.36, 1);
  sp.visible = false;
  sp.renderOrder = 8;
  return sp;
}

/** 全局复用的柔和圆形接触阴影（Blob Shadow）：替掉 240+ 个碎零件动态阴影 Draw Call，手机端与远景更丝滑温润！ */
let _blobShadowGeo: THREE.PlaneGeometry | null = null;
let _blobShadowMat: THREE.MeshBasicMaterial | null = null;
function makeBlobShadow(radius: number): THREE.Mesh {
  if (!_blobShadowGeo || !_blobShadowMat) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(54, 40, 36, 0.34)');
    grad.addColorStop(0.58, 'rgba(54, 40, 36, 0.16)');
    grad.addColorStop(1, 'rgba(54, 40, 36, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    _blobShadowGeo = new THREE.PlaneGeometry(1, 1);
    _blobShadowGeo.rotateX(-Math.PI / 2);
    _blobShadowMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
  }
  const m = new THREE.Mesh(_blobShadowGeo, _blobShadowMat);
  m.scale.set(radius * 2, 1, radius * 2);
  m.position.y = 0.018;
  m.renderOrder = 1;
  return m;
}

/** 构造精雕黏土风 Q 版居民骨骼（2.2 头身黄金比例 + 精致刘海发型/双丸子/高光亮眼/圆头小皮鞋/小书包/冬季围巾/相机与烤棉花糖） */
function createPersonRig(look: PersonLook): PersonRig {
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

/** 构造一只圆滚滚的治愈系小猫咪（橘猫 / 雪白猫 / 奶油三花猫） */
function createCatMesh(paletteIdx: number): {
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
function createDogMesh(breedIdx = 0): {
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
function createDuckUnit(isMama: boolean): THREE.Group {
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
function createSeagullMesh(): {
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
function createRabbitMesh(idx: number): {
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

/** 构造前轮可真实转向的复古小汽车（内置司机 + 可见乘客座位） */
function createCarMesh(style: CarStyle): {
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
function createTramMesh(style: TramStyle): {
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

export class TownLife {
  readonly group = new THREE.Group();
  private villagers: Villager[] = [];
  private homeResidents: HomeResident[] = [];
  private cats: TownCat[] = [];
  private dogs: TownDog[] = [];
  private ducks: DuckFamily[] = [];
  private gulls: TownSeagull[] = [];
  private rabbits: MeadowRabbit[] = [];
  private cars: Car[] = [];
  private trams: Tram[] = [];
  private stations: StationStop[] = [];
  private onsenSpots: OnsenSpot[] = [];
  /** v1.4 岸边钓鱼位（溪流/运河/池塘边缘）与树下野餐草地缓存 */
  private fishingSpots: { cellV: number; spot: THREE.Vector2; lookAt: THREE.Vector2 }[] = [];
  private picnicSpots: { cellV: number; spot: THREE.Vector2; lookAt: THREE.Vector2 }[] = [];
  private rng = new Rng(20261121);
  private syncTimer = 0;
  private lastSig = '';
  private lastPreset = 'afternoon';
  private modernCells: number[] = [];
  private modernSet = new Set<number>();
  private railCells: number[] = [];
  private railSet = new Set<number>();
  private walkCells: number[] = [];
  private walkSet = new Set<number>();
  private nextId = 1;

  /** 当前时段（morning / afternoon / golden / night）、季节（spring / summer / autumn / winter）与天气（clear / rain / petals / leaves / snow） */
  preset = 'afternoon';
  season: SeasonKind = 'summer';
  weather: WeatherKind = 'clear';
  private rainMesh: THREE.InstancedMesh | null = null;
  private petalMesh: THREE.InstancedMesh | null = null;
  private leafMesh: THREE.InstancedMesh | null = null;
  private snowMesh: THREE.InstancedMesh | null = null;
  private rippleMesh: THREE.InstancedMesh | null = null;
  private rainbowMesh: THREE.Mesh | null = null;
  private rainbowMat: THREE.ShaderMaterial | null = null;
  private shootingStar: {
    group: THREE.Group;
    active: boolean;
    t: number;
    timer: number;
    start: THREE.Vector3;
    end: THREE.Vector3;
  } | null = null;
  private weatherDrops: { x: number; y: number; z: number; vy: number; vx: number; vz: number; rot: number; sc: number }[] = [];
  private ripples: { x: number; z: number; t: number; speed: number }[] = [];
  /** 《月光啾啾》居民动态回调（连接顶部 Chirper 动态条） */
  onChirp?: (c: { author: string; avatar: string; text: string; tag?: string; pos?: { x: number; y: number; z: number } }) => void;
  private ambientChirpTimer = 14;
  private chirpCooldown = 0;

  constructor(
    private roads: RoadNetwork,
    private town: Town,
    private getEntities: () => Entity[] = () => [],
  ) {
    this.group.name = 'town-life';
    this.initWeatherParticles();
  }

  private initWeatherParticles(): void {
    const count = 240;
    for (let i = 0; i < count; i++) {
      this.weatherDrops.push({
        x: (Math.random() - 0.5) * 44,
        y: Math.random() * 18,
        z: (Math.random() - 0.5) * 44,
        vy: 11 + Math.random() * 4,
        vx: (Math.random() - 0.5) * 1.4,
        vz: (Math.random() - 0.5) * 1.4,
        rot: Math.random() * Math.PI * 2,
        sc: 0.75 + Math.random() * 0.65,
      });
    }
    const rainGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.58, 4);
    const rainMat = new THREE.MeshBasicMaterial({ color: '#d8ecff', transparent: true, opacity: 0.45, depthWrite: false });
    this.rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, count);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    this.group.add(this.rainMesh);

    const petalGeo = new THREE.CircleGeometry(0.068, 6);
    petalGeo.scale(1, 0.65, 1);
    const petalMat = new THREE.MeshBasicMaterial({ color: '#ffc4d6', transparent: true, opacity: 0.88, side: THREE.DoubleSide });
    this.petalMesh = new THREE.InstancedMesh(petalGeo, petalMat, count);
    this.petalMesh.frustumCulled = false;
    this.petalMesh.visible = false;
    this.group.add(this.petalMesh);

    // 金秋枫叶与银杏叶（多色实例）
    const leafGeo = new THREE.CircleGeometry(0.085, 5);
    leafGeo.scale(1.15, 0.72, 1);
    const leafMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.92, side: THREE.DoubleSide });
    this.leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, count);
    const leafPalette = [
      new THREE.Color('#e85a3c'),
      new THREE.Color('#f29b38'),
      new THREE.Color('#f5cb42'),
      new THREE.Color('#d13f2e'),
      new THREE.Color('#e07b39'),
    ];
    for (let i = 0; i < count; i++) {
      this.leafMesh.setColorAt(i, leafPalette[i % leafPalette.length]);
    }
    this.leafMesh.instanceColor!.needsUpdate = true;
    this.leafMesh.frustumCulled = false;
    this.leafMesh.visible = false;
    this.group.add(this.leafMesh);

    // 冬日晶莹雪花
    const snowGeo = new THREE.CircleGeometry(0.055, 6);
    const snowMat = new THREE.MeshBasicMaterial({ color: '#f5f9ff', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
    this.snowMesh = new THREE.InstancedMesh(snowGeo, snowMat, count);
    this.snowMesh.frustumCulled = false;
    this.snowMesh.visible = false;
    this.group.add(this.snowMesh);

    // 雨天地面与海面溅起的涟漪水圈
    const ripCount = 60;
    for (let i = 0; i < ripCount; i++) {
      this.ripples.push({
        x: (Math.random() - 0.5) * 34,
        z: (Math.random() - 0.5) * 34,
        t: Math.random(),
        speed: 0.9 + Math.random() * 0.6,
      });
    }
    const ripGeo = new THREE.RingGeometry(0.11, 0.145, 14);
    ripGeo.rotateX(-Math.PI / 2);
    const ripMat = new THREE.MeshBasicMaterial({ color: '#e6f4ff', transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false });
    this.rippleMesh = new THREE.InstancedMesh(ripGeo, ripMat, ripCount);
    this.rippleMesh.frustumCulled = false;
    this.rippleMesh.visible = false;
    this.group.add(this.rippleMesh);

    // 太阳雨跨海七彩彩虹拱桥
    const rbGeo = new THREE.RingGeometry(42, 48.5, 64, 1, 0.08, Math.PI - 0.16);
    this.rainbowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uOpacity: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vLocal;
        void main() {
          vLocal = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying vec3 vLocal;
        vec3 rainbowColor(float t) {
          vec3 c = 0.5 + 0.5 * cos(6.28318 * (t * 0.82 + vec3(0.0, 0.33, 0.67)));
          return mix(c, vec3(1.0), 0.18);
        }
        void main() {
          float r = length(vLocal.xy);
          float band = clamp((r - 42.0) / 6.5, 0.0, 1.0);
          float edge = smoothstep(0.0, 0.22, band) * (1.0 - smoothstep(0.78, 1.0, band));
          float hFade = smoothstep(1.5, 16.0, vLocal.y);
          vec3 col = rainbowColor(1.0 - band);
          gl_FragColor = vec4(col, edge * hFade * uOpacity);
        }
      `,
    });
    this.rainbowMesh = new THREE.Mesh(rbGeo, this.rainbowMat);
    this.rainbowMesh.position.set(0, -2, -26);
    this.rainbowMesh.rotation.y = 0.28;
    this.rainbowMesh.renderOrder = 2;
    this.rainbowMesh.frustumCulled = false;
    this.rainbowMesh.visible = false;
    this.group.add(this.rainbowMesh);

    // 月夜晴空流星
    const starGroup = new THREE.Group();
    const headMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 8, 6),
      new THREE.MeshBasicMaterial({ color: '#fff8d8', transparent: true, opacity: 0.95 }),
    );
    const tailGeo = new THREE.ConeGeometry(0.11, 5.2, 6, 1, true);
    tailGeo.rotateX(Math.PI / 2);
    tailGeo.translate(0, 0, -2.6);
    const tailMesh = new THREE.Mesh(
      tailGeo,
      new THREE.MeshBasicMaterial({ color: '#ffdca8', transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    starGroup.add(headMesh, tailMesh);
    starGroup.visible = false;
    this.group.add(starGroup);
    this.shootingStar = {
      group: starGroup,
      active: false,
      t: 0,
      timer: 2.5,
      start: new THREE.Vector3(),
      end: new THREE.Vector3(),
    };
  }

  setSeason(s: SeasonKind, autoWeather = true): void {
    this.season = s;
    if (autoWeather) {
      if (s === 'spring') this.setWeather('petals');
      else if (s === 'summer') this.setWeather('clear');
      else if (s === 'autumn') this.setWeather('leaves');
      else if (s === 'winter') this.setWeather('snow');
    }
  }

  setWeather(w: WeatherKind): void {
    this.weather = w;
    if (this.rainMesh) this.rainMesh.visible = w === 'rain';
    if (this.rippleMesh) this.rippleMesh.visible = w === 'rain';
    if (this.petalMesh) this.petalMesh.visible = w === 'petals';
    if (this.leafMesh) this.leafMesh.visible = w === 'leaves';
    if (this.snowMesh) this.snowMesh.visible = w === 'snow';
    // 一旦开始下雨，外面没带伞的居民赶紧往家跑！
    if (w === 'rain') {
      for (const v of this.villagers) {
        if (v.state === 'indoors') continue;
        if (!v.usingUmbrella && v.state !== 'walking_home') {
          this.startGoingHome(v);
        }
      }
      this.onChirp?.({
        author: '橘子婆婆',
        avatar: '👵',
        text: '忽然飘起温柔太阳雨啦！快跑回家收阳台上的花被子，不过海面上的七彩彩虹真美呀🌈',
        tag: '#太阳雨彩虹',
      });
    } else if (w === 'petals') {
      this.onChirp?.({
        author: '海风与苏打',
        avatar: '💑',
        text: '满天樱花雨飘落下来了！每阵海风都是甜甜的粉色，好想把这一刻拍进拍立得🌸',
        tag: '#樱花雨浪漫',
      });
    } else if (w === 'leaves') {
      this.onChirp?.({
        author: '海风书店老板',
        avatar: '📚',
        text: '银杏和红枫叶飘满石板街啦，泡一壶热红茶坐在窗边看落叶最惬意不过了🍁',
        tag: '#金秋月光镇',
      });
    } else if (w === 'snow') {
      this.onChirp?.({
        author: '小草莓和妈妈',
        avatar: '🍓',
        text: '下初雪啦！！屋顶全盖上了奶油雪霜，大家快围上毛绒围巾去烤棉花糖呀❄️',
        tag: '#童话初雪夜',
      });
    }
  }

  cycleWeather(): WeatherKind {
    const order: WeatherKind[] = ['clear', 'rain', 'petals', 'leaves', 'snow'];
    const next = order[(order.indexOf(this.weather) + 1) % order.length];
    this.setWeather(next);
    return next;
  }

  syncNow(): void {
    this.lastSig = '';
    this.syncPopulation();
  }

  private housesWithDoors(): TownHouse[] {
    const out: TownHouse[] = [];
    for (const h of this.town.houses.values()) {
      if (h.built.stoop) out.push(h);
    }
    return out;
  }

  private syncPopulation(): void {
    const houses = this.housesWithDoors();
    const houseKeys = houses.map((h) => h.key).sort();
    const pondKeys = PONDS.map((p) => `${p.id}:${p.x.toFixed(1)},${p.z.toFixed(1)}`).join(';');
    const ents = this.getEntities();
    let railN = 0;
    let modN = 0;
    for (const k of this.roads.cells.values()) {
      if (k === 'rail') railN++;
      else if (k === 'modern') modN++;
    }
    let entSig = 0;
    let stationCount = 0;
    for (const e of ents) {
      if (!e.attached || e.lifted) continue;
      entSig = (entSig * 31 + e.id * 7 + e.state.variant) | 0;
      if (e.kind === 'lamp' && e.state.variant === 12) stationCount++;
    }
    const sig = `${this.roads.cells.size}:${railN}:${modN}|${land.version}|${entSig}:${stationCount}|${houseKeys.join(';')}|${pondKeys}`;
    if (sig === this.lastSig) return;
    this.lastSig = sig;

    this.modernCells = [];
    this.railCells = [];
    this.walkCells = [];
    for (const [v, k] of this.roads.cells) {
      if (k === 'modern') this.modernCells.push(v);
      if (k === 'rail') this.railCells.push(v);
      else this.walkCells.push(v); // 铁轨不作为普通步行街与遛狗路径
    }
    this.modernSet = new Set(this.modernCells);
    this.railSet = new Set(this.railCells);
    this.walkSet = new Set(this.walkCells);

    // 0a. 缓存「铁道候车亭」与最近铁轨格的对应关系（仅变更时重建，零帧开销）
    this.stations = [];
    if (this.railCells.length >= 3) {
      for (const e of ents) {
        if (!e.attached || e.lifted || e.kind !== 'lamp' || e.state.variant !== 12) continue;
        let bestV = -1;
        let bestD2 = 38; // 6.1m 内有效靠站
        for (const rv of this.railCells) {
          const rc = GRID.cell(rv);
          const d2 = (rc.x - e.state.x) ** 2 + (rc.z - e.state.z) ** 2;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestV = rv;
          }
        }
        if (bestV >= 0) {
          e.root.updateMatrixWorld(true);
          const exitW = new THREE.Vector3(0, 0, 1.35).applyMatrix4(e.root.matrixWorld);
          this.stations.push({
            entityId: e.id,
            railV: bestV,
            spot: new THREE.Vector2(e.state.x, e.state.z),
            exitSpot: new THREE.Vector2(exitW.x, exitW.z),
          });
        }
      }
    }

    // 0b. 缓存自由水系中的「秘境温泉」泡汤点（最多 4 处，优先挑临岸边缘格）
    const prevOnsenOcc = new Map<number, number | null>();
    for (const os of this.onsenSpots) prevOnsenOcc.set(os.cellV, os.occupant);
    this.onsenSpots = [];
    for (const [cv, wk] of land.water) {
      if (wk !== 'onsen') continue;
      if (this.onsenSpots.length >= 4) break;
      const c = GRID.cell(cv);
      const dryNbr = c.nbr.find((w) => w >= 0 && !land.water.has(w) && land.cells.has(w) && !this.town.stacks.has(w));
      if (dryNbr === undefined) continue;
      const nc = GRID.cell(dryNbr);
      // 取岸边略往水里探出的浅水泡汤位
      const sx = c.x * 0.45 + nc.x * 0.55;
      const sz = c.z * 0.45 + nc.z * 0.55;
      const wy = waterLevelForElev(land.elev.get(cv) ?? 0);
      this.onsenSpots.push({
        cellV: dryNbr,
        x: sx,
        z: sz,
        waterY: wy,
        approach: new THREE.Vector2(nc.x, nc.z),
        occupant: prevOnsenOcc.get(dryNbr) ?? null,
      });
    }

    // 0c. v1.4 缓存岸边钓鱼点（非温泉溪流/运河 + 池塘岸边，最多 8 处）与树下野餐草地（最多 6 处）
    this.fishingSpots = [];
    for (const [cv, wk] of land.water) {
      if (wk === 'onsen') continue;
      if (this.fishingSpots.length >= 6) break;
      const c = GRID.cell(cv);
      const dryNbr = c.nbr.find((w) => w >= 0 && !land.water.has(w) && land.cells.has(w) && !this.town.stacks.has(w));
      if (dryNbr === undefined) continue;
      const nc = GRID.cell(dryNbr);
      const sx = nc.x * 0.72 + c.x * 0.28;
      const sz = nc.z * 0.72 + c.z * 0.28;
      if (this.fishingSpots.some((f) => Math.hypot(f.spot.x - sx, f.spot.y - sz) < 2.4)) continue;
      this.fishingSpots.push({
        cellV: dryNbr,
        spot: new THREE.Vector2(sx, sz),
        lookAt: new THREE.Vector2(c.x, c.z),
      });
    }
    for (const p of PONDS) {
      if (this.fishingSpots.length >= 8) break;
      const ang = (p.id * 1.7) % (Math.PI * 2);
      const sx = p.x + Math.cos(ang) * (p.rx + 0.65);
      const sz = p.z + Math.sin(ang) * (p.rz + 0.65);
      const cv = GRID.at(sx, sz);
      if (cv >= 0 && land.cells.has(cv) && !land.water.has(cv) && !this.town.stacks.has(cv)) {
        this.fishingSpots.push({
          cellV: cv,
          spot: new THREE.Vector2(sx, sz),
          lookAt: new THREE.Vector2(p.x, p.z),
        });
      }
    }

    this.picnicSpots = [];
    for (const e of ents) {
      if (this.picnicSpots.length >= 6) break;
      if (!e.attached || e.lifted || e.kind !== 'tree') continue;
      const sx = e.state.x + 1.15;
      const sz = e.state.z + 0.95;
      const cv = GRID.at(sx, sz);
      if (cv < 0 || !land.cells.has(cv) || land.water.has(cv) || this.town.stacks.has(cv) || this.roads.cells.has(cv)) continue;
      if (this.picnicSpots.some((ps) => Math.hypot(ps.spot.x - sx, ps.spot.y - sz) < 3.0)) continue;
      this.picnicSpots.push({
        cellV: cv,
        spot: new THREE.Vector2(sx, sz),
        lookAt: new THREE.Vector2(e.state.x, e.state.z),
      });
    }

    // 1. 清理被拆掉的房屋对应的居民与小猫咪
    const validHomes = new Set(houseKeys);
    for (let i = this.villagers.length - 1; i >= 0; i--) {
      if (!validHomes.has(this.villagers[i].homeKey)) {
        this.releaseRide(this.villagers[i]);
        this.releaseSlot(this.villagers[i]);
        this.group.remove(this.villagers[i].root);
        this.villagers.splice(i, 1);
      }
    }
    for (let i = this.cats.length - 1; i >= 0; i--) {
      if (!validHomes.has(this.cats[i].homeKey)) {
        this.group.remove(this.cats[i].root);
        this.cats.splice(i, 1);
      }
    }

    // 2. 居民：有房才有居民；v1.4 上限提升至 18 组，1 栋房即出 2 组活跃居民
    let attractions = 0;
    for (const e of ents) {
      if (e.attached && !e.lifted && e.slots.length > 0 && e.kind !== 'flowers' && e.kind !== 'tree') attractions++;
    }
    const wantVillagers =
      houses.length === 0
        ? 0
        : Math.min(18, Math.max(2, Math.ceil(houses.length * 1.15), Math.min(18, houses.length + 1 + Math.min(7, attractions))));
    while (this.villagers.length > wantVillagers) {
      const v = this.villagers.pop()!;
      this.releaseRide(v);
      this.releaseSlot(v);
      this.group.remove(v.root);
    }
    while (this.villagers.length < wantVillagers) {
      const occupiedHomes = new Set(this.villagers.map((v) => v.homeKey));
      const home = houses.find((h) => !occupiedHomes.has(h.key)) ?? houses[this.villagers.length % houses.length];
      const v = this.spawnVillager(home, this.nextId++);
      this.villagers.push(v);
      this.group.add(v.root);
    }

    // 3. 小猫咪：v1.4 扩容至 2~7 只多花色猫咪（橘猫/白猫/三花/奶牛/银渐层/暹罗）
    const wantCats = houses.length === 0 ? 0 : Math.min(7, Math.max(2, Math.ceil(houses.length * 0.85)));
    while (this.cats.length > wantCats) {
      const c = this.cats.pop()!;
      this.group.remove(c.root);
    }
    while (this.cats.length < wantCats) {
      const home = houses[this.cats.length % houses.length];
      const cat = this.spawnCat(home, this.cats.length);
      this.cats.push(cat);
      this.group.add(cat.root);
    }

    // 4. 小狗：v1.4 扩容至 1~5 只（柴犬 / 短腿柯基 / 蓬松萨摩耶），1 栋房即出第 1 只！
    const wantDogs = houses.length === 0 ? 0 : Math.min(5, Math.max(1, Math.ceil(houses.length * 0.65)));
    while (this.dogs.length > wantDogs) {
      const d = this.dogs.pop()!;
      this.group.remove(d.root);
    }
    while (this.dogs.length < wantDogs) {
      const d = this.spawnDog(this.dogs.length, houses);
      if (!d) break;
      this.dogs.push(d);
      this.group.add(d.root);
    }

    // 5. 池塘 + 自由水系湖泊游水小黄鸭家族（总上限 4 组）
    for (const d of this.ducks) this.group.remove(d.root);
    this.ducks = [];
    for (const p of PONDS) {
      if (this.ducks.length >= 4) break;
      const df = this.spawnDuckFamily(p.id, p.x, p.z, Math.max(0.65, p.rx * 0.52), Math.max(0.65, p.rz * 0.52), p.level);
      this.ducks.push(df);
      this.group.add(df.root);
    }
    if (this.ducks.length < 4 && land.water.size >= 3) {
      const seenW = new Set<number>();
      let lakeId = 900;
      for (const [wv, wk] of land.water) {
        if (this.ducks.length >= 4) break;
        if (wk === 'onsen' || seenW.has(wv)) continue;
        const elev = land.elev.get(wv) ?? 0;
        const comp: number[] = [];
        const q = [wv];
        seenW.add(wv);
        while (q.length) {
          const u = q.shift()!;
          comp.push(u);
          for (const nb of GRID.cell(u).nbr) {
            if (nb < 0 || seenW.has(nb)) continue;
            const nwk = land.water.get(nb);
            if ((nwk === 'lake' || nwk === 'canal') && (land.elev.get(nb) ?? 0) === elev) {
              seenW.add(nb);
              q.push(nb);
            }
          }
        }
        if (comp.length >= 3) {
          let sx = 0, sz = 0;
          for (const cv of comp) {
            const c = GRID.cell(cv);
            sx += c.x;
            sz += c.z;
          }
          sx /= comp.length;
          sz /= comp.length;
          const level = waterLevelForElev(elev) + 0.01;
          const df = this.spawnDuckFamily(lakeId++, sx, sz, 1.05, 0.9, level);
          this.ducks.push(df);
          this.group.add(df.root);
        }
      }
    }

    // 5b. 海边小白海鸥（优先落在金色沙滩、海角与海岸边缘，上限 4 只）
    for (const g of this.gulls) this.group.remove(g.root);
    this.gulls = [];
    const gullAnchors: THREE.Vector2[] = [];
    for (const [cv, surf] of land.surface) {
      if (surf === 'sand' && land.cells.has(cv)) {
        const c = GRID.cell(cv);
        gullAnchors.push(new THREE.Vector2(c.x, c.z));
      }
    }
    if (gullAnchors.length < 3) {
      for (const cv of land.cells) {
        if (gullAnchors.length >= 8) break;
        const c = GRID.cell(cv);
        if (c.nbr.some((nb) => nb >= 0 && !land.cells.has(nb))) {
          gullAnchors.push(new THREE.Vector2(c.x, c.z));
        }
      }
    }
    const wantGulls = Math.min(4, gullAnchors.length >= 2 ? Math.max(2, Math.min(4, Math.ceil(gullAnchors.length / 3))) : gullAnchors.length);
    for (let i = 0; i < wantGulls; i++) {
      const anc = gullAnchors[Math.floor((i * gullAnchors.length) / wantGulls) % gullAnchors.length];
      const gull = this.spawnSeagull(anc, i);
      this.gulls.push(gull);
      this.group.add(gull.root);
    }

    // 5c. 花海软萌垂耳兔（在玩家涂画的漫山花海里蹦跶，上限 4 只）
    for (const rb of this.rabbits) this.group.remove(rb.root);
    this.rabbits = [];
    const meadowSpots: THREE.Vector2[] = [];
    for (const cv of land.meadow.keys()) {
      if (!land.cells.has(cv) || land.water.has(cv) || this.town.stacks.has(cv)) continue;
      const c = GRID.cell(cv);
      meadowSpots.push(new THREE.Vector2(c.x, c.z));
    }
    const wantRabbits = meadowSpots.length === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil(meadowSpots.length / 4)));
    for (let i = 0; i < wantRabbits; i++) {
      const spot = meadowSpots[Math.floor((i * meadowSpots.length) / wantRabbits) % meadowSpots.length];
      const rb = this.spawnRabbit(spot, i);
      this.rabbits.push(rb);
      this.group.add(rb.root);
    }

    // 6. 复古小汽车：>= 4 格现代道路才通车，最多 3 辆（内置司机 + 真实招手载客）
    const wantCars =
      this.modernCells.length < 4
        ? 0
        : Math.min(3, Math.max(1, Math.floor(this.modernCells.length / 4.5)));
    while (this.cars.length > wantCars) {
      const c = this.cars.pop()!;
      if (c.passenger) this.disembarkFromCar(c.passenger, c);
      this.group.remove(c.root);
    }
    while (this.cars.length < wantCars) {
      const c = this.spawnCar(this.cars.length);
      if (!c) break;
      this.cars.push(c);
      this.group.add(c.root);
    }

    // 6b. 日式复古海边小电车：按连通铁轨段智能调度！
    //     - 单线/支线/短闭环(<14格)：每段严格发 1 辆，彻底根绝两车碰头死锁；
    //     - 纯长闭环(>=14格且每格度=2)：允许发 2 辆严格同向跟驰，永不对撞！
    for (const tr of this.trams) {
      for (const p of [...tr.passengers]) this.disembarkFromTram(p, tr);
      this.group.remove(tr.root);
    }
    this.trams = [];
    if (this.railCells.length >= 3) {
      const visited = new Set<number>();
      let compId = 0;
      let styleIdx = 0;
      for (const startV of this.railCells) {
        if (visited.has(startV) || this.trams.length >= 3) continue;
        const comp: number[] = [];
        const q = [startV];
        visited.add(startV);
        while (q.length) {
          const u = q.shift()!;
          comp.push(u);
          for (const nb of GRID.cell(u).nbr) {
            if (nb >= 0 && this.railSet.has(nb) && !visited.has(nb)) {
              visited.add(nb);
              q.push(nb);
            }
          }
        }
        if (comp.length < 3) continue;
        const myCompId = compId++;
        const loopOrder = this.extractPureRailLoop(comp);
        if (loopOrder && loopOrder.length >= 14 && this.trams.length <= 1) {
          // 纯闭环长轨：发 2 辆对角位置、完全同向运行的复古电车
          const tr1 = this.spawnTramOnComponent(styleIdx++, myCompId, comp, loopOrder, 0);
          const tr2 = this.spawnTramOnComponent(styleIdx++, myCompId, comp, loopOrder, Math.floor(loopOrder.length / 2));
          if (tr1) {
            this.trams.push(tr1);
            this.group.add(tr1.root);
          }
          if (tr2) {
            this.trams.push(tr2);
            this.group.add(tr2.root);
          }
        } else {
          const tr = this.spawnTramOnComponent(styleIdx++, myCompId, comp, loopOrder, 0);
          if (tr) {
            this.trams.push(tr);
            this.group.add(tr.root);
          }
        }
      }
    }

    // 7. 居民楼二楼/三楼小阳台与一楼门廊上的居家居民（凭栏喝咖啡、浇花、看书、向街上招手）
    for (const r of this.homeResidents) this.group.remove(r.root);
    this.homeResidents = [];
    const homeSpots: { homeKey: string; kind: 'balcony' | 'porch'; x: number; y: number; z: number; rotY: number }[] = [];
    for (const h of this.town.houses.values()) {
      for (const b of h.built.balconies ?? []) {
        homeSpots.push({ homeKey: h.key, kind: 'balcony', x: b.x, y: b.y, z: b.z, rotY: b.rotY });
      }
      for (const p of h.built.porches ?? []) {
        homeSpots.push({ homeKey: h.key, kind: 'porch', x: p.x, y: p.y, z: p.z, rotY: p.rotY });
      }
    }
    const maxHomeRes = Math.min(10, homeSpots.length);
    for (let i = 0; i < maxHomeRes; i++) {
      const sp = homeSpots[i];
      const hr = this.spawnHomeResident(sp.homeKey, sp.kind, sp.x, sp.y, sp.z, sp.rotY, i);
      this.homeResidents.push(hr);
      this.group.add(hr.root);
    }
  }

  /** 检测铁轨连通分量是否为纯闭环（每格恰好 2 个相邻铁轨），若是则返回顺次闭环数组 */
  private extractPureRailLoop(comp: number[]): number[] | null {
    if (comp.length < 4) return null;
    const set = new Set(comp);
    for (const v of comp) {
      let deg = 0;
      for (const nb of GRID.cell(v).nbr) {
        if (nb >= 0 && set.has(nb)) deg++;
      }
      if (deg !== 2) return null;
    }
    const order: number[] = [comp[0]];
    let prev = -1;
    let curr = comp[0];
    for (let step = 1; step < comp.length; step++) {
      const nbrs = GRID.cell(curr).nbr.filter((nb) => nb >= 0 && set.has(nb) && nb !== prev);
      if (!nbrs.length) return null;
      prev = curr;
      curr = nbrs[0];
      order.push(curr);
    }
    return order.length === comp.length ? order : null;
  }

  /** 按房屋性质与序号分配 7 类多元居民角色：店长、写生小画家、慢邮小信差、拄拐老人、牵手母子、甜蜜情侣、旅拍游客 */
  private pickRoleFor(home: TownHouse, id: number): VillagerRole {
    const roles: VillagerRole[] = ['shopkeeper', 'artist', 'postman', 'couple', 'mother_child', 'traveler', 'elder'];
    if (home.built.shop && id <= 1) return 'shopkeeper';
    return roles[(id - 1) % roles.length];
  }

  private setHeldItem(v: Villager, item: HeldItem): void {
    v.held = item;
    for (const rig of [v.main, v.companion]) {
      if (!rig) continue;
      rig.heldMeshes.baguette.visible = item === 'baguette';
      rig.heldMeshes.bouquet.visible = item === 'bouquet';
      rig.heldMeshes.book.visible = item === 'book';
      rig.heldMeshes.cup.visible = item === 'cup';
      rig.heldMeshes.camera.visible = item === 'camera' && rig === v.main;
      rig.heldMeshes.marshmallow.visible = item === 'marshmallow';
      rig.heldMeshes.palette.visible = item === 'palette' && rig === v.main;
      rig.heldMeshes.letter.visible = item === 'letter' && rig === v.main;
      rig.cameraFlash.visible = false;
    }
  }

  private setMood(v: Villager, icon: string | null): void {
    if (!icon) {
      v.moodSprite.visible = false;
      v.moodIcon = '';
      return;
    }
    if (v.moodIcon !== icon) {
      v.moodIcon = icon;
      v.moodSprite.material = getMoodMat(icon);
    }
    v.moodSprite.visible = true;
  }

  private findEntityById(id: number): Entity | null {
    for (const e of this.getEntities()) {
      if (e.id === id && e.attached && !e.lifted) return e;
    }
    return null;
  }

  private releaseRide(v: Villager): void {
    if (v.ridingCar) {
      if (v.ridingCar.passenger === v) {
        v.ridingCar.passenger = null;
        v.ridingCar.passengerMesh.visible = false;
        v.ridingCar.destV = -1;
      }
      v.ridingCar = null;
    }
    if (v.ridingTram) {
      const idx = v.ridingTram.passengers.indexOf(v);
      if (idx >= 0) v.ridingTram.passengers.splice(idx, 1);
      this.syncTramPassengerMeshes(v.ridingTram);
      v.ridingTram = null;
    }
  }

  private syncTramPassengerMeshes(tr: Tram): void {
    for (let i = 0; i < tr.passengerMeshes.length; i++) {
      tr.passengerMeshes[i].visible = i < tr.passengers.length;
    }
  }

  private releaseSlot(v: Villager): void {
    if (v.activeSlot) {
      if (v.activeSlot.occupant === v.id) {
        v.activeSlot.occupant = null;
        v.activeSlot.onLeave?.();
      }
      v.activeSlot = null;
    }
    if (v.goal?.slot && v.goal.slot.occupant === v.id) {
      v.goal.slot.occupant = null;
    }
    if (v.activeOnsen) {
      if (v.activeOnsen.occupant === v.id) v.activeOnsen.occupant = null;
      v.activeOnsen = null;
    }
    if (v.goal?.onsenSpot && v.goal.onsenSpot.occupant === v.id) {
      v.goal.onsenSpot.occupant = null;
    }
    v.main.towel.visible = false;
    if (v.companion) v.companion.towel.visible = false;
    v.prepareLeaveFired = false;
    v.coinMesh.visible = false;
    v.coinT = -1;
    v.main.group.position.copy(v.mainWalkOffset);
    v.main.group.rotation.set(0, 0, 0);
    if (v.companion) {
      v.companion.group.position.copy(v.compWalkOffset);
      v.companion.group.rotation.set(0, 0, 0);
    }
    v.root.rotation.set(0, v.heading, 0);
  }

  /** 将一个交互槽位转成居民寻路目的地 */
  private slotToGoal(entity: Entity, slot: InteractSlot): GoalTarget {
    entity.root.updateMatrixWorld(true);
    const approachW = slot.approachLocal.clone().applyMatrix4(entity.root.matrixWorld);
    const centerW = new THREE.Vector3(entity.state.x, 0, entity.state.z);
    const cv = GRID.at(approachW.x, approachW.z);
    return {
      kind: 'interact',
      shopKind: null,
      cellV: cv >= 0 ? cv : 0,
      spot: new THREE.Vector2(approachW.x, approachW.z),
      lookAt: new THREE.Vector2(centerW.x, centerW.z),
      slot,
    };
  }

  private personaOf(v: Villager): { author: string; avatar: string } {
    if (v.role === 'shopkeeper') {
      const list = [
        { author: '奶油泡芙', avatar: '👩‍🍳' },
        { author: '薄荷花艺师', avatar: '💐' },
        { author: '海风书店老板', avatar: '📚' },
      ];
      return list[v.id % list.length];
    }
    if (v.role === 'elder') {
      return v.id % 2 === 0 ? { author: '橘子婆婆', avatar: '👵' } : { author: '白发老船长', avatar: '👴' };
    }
    if (v.role === 'mother_child') {
      return v.id % 2 === 0 ? { author: '小草莓和妈妈', avatar: '🍓' } : { author: '布丁小朋友', avatar: '🧒' };
    }
    if (v.role === 'traveler') {
      return v.id % 2 === 0 ? { author: '胶片旅人阿柚', avatar: '📷' } : { author: '海岛环游家', avatar: '🧳' };
    }
    if (v.role === 'artist') {
      return v.id % 2 === 0 ? { author: '拾光小画师', avatar: '🎨' } : { author: '水彩写生手', avatar: '🖌️' };
    }
    if (v.role === 'postman') {
      return v.id % 2 === 0 ? { author: '慢邮小信差', avatar: '📮' } : { author: '海风邮递员', avatar: '✉️' };
    }
    return v.id % 2 === 0 ? { author: '海风与苏打', avatar: '💑' } : { author: '星月恋人', avatar: '💞' };
  }

  /** 玩家刚放下一个新游乐/地标/生活道具时，立刻唤来 1~2 位居民欢快跑来尝鲜打卡！ */
  notifyNewEntity(entity: Entity): void {
    if (!entity.slots.length) return;
    const kind = entity.slots[0].kind;
    const priorityKinds = new Set([
      'carousel',
      'balloon',
      'swing',
      'swan_boat',
      'picnic',
      'campfire',
      'fountain',
      'moon_lamp',
      'beach_chair',
      'vending',
      'station',
      'ema',
      'ferris',
      'windmill',
      'pagoda',
      'observatory',
      'xmas_tree',
      'star_tree',
      'torii',
      'pavilion',
      'lotus',
    ]);
    if (!priorityKinds.has(kind)) return;
    const pos = { x: entity.state.x, y: heightAt(entity.state.x, entity.state.z) + 1.0, z: entity.state.z };
    const announce: Record<string, { author: string; avatar: string; text: string; tag: string }> = {
      carousel: { author: '布丁小朋友', avatar: '🧒', text: '哇塞！镇上建了会转的粉白旋转木马！我要冲过去抢第一匹马卡龙小马！🎠', tag: '#新地标打卡' },
      balloon: { author: '小草莓和妈妈', avatar: '🍓', text: '草地上停了一只马卡龙热气球！听说坐上去能飞到半空俯瞰整座海岛耶🎈', tag: '#热气球升空' },
      swing: { author: '星月恋人', avatar: '💞', text: '好浪漫的紫藤玫瑰花门秋千！微风一吹花瓣都在晃，快一起去荡秋千吧🌸', tag: '#花园秋千' },
      swan_boat: { author: '海风与苏打', avatar: '💑', text: '水面上停着戴金皇冠的白色天鹅船！下午一定要去划船游湖🦢', tag: '#天鹅船约会' },
      picnic: { author: '奶油泡芙', avatar: '👩‍🍳', text: '草地上铺好了草莓野餐垫和双层奶油蛋糕！阳光正好，谁来一起喝下午茶🍰', tag: '#草地野餐' },
      campfire: { author: '白发老船长', avatar: '👴', text: '海风微凉，刚搭好的奶油露营帐和暖呼呼篝火太治愈啦，晚上来烤棉花糖吧🔥', tag: '#篝火露营' },
      fountain: { author: '橘子婆婆', avatar: '👵', text: '白石许愿喷泉的水花亮晶晶的！我这就去投一枚金币为小镇许个愿⛲', tag: '#许愿喷泉' },
      moon_lamp: { author: '薄荷花艺师', avatar: '💐', text: '弯月花灯缠满了小玫瑰，等天黑点亮以后一定美得像童话书封面🌙', tag: '#月亮花灯' },
      beach_chair: { author: '胶片旅人阿柚', avatar: '📷', text: '金色沙滩上支起条纹遮阳伞和躺椅啦！吹着海风喝冷饮太惬意了🏖️', tag: '#海岛度假' },
      vending: { author: '布丁小朋友', avatar: '🧒', text: '街角多了一台会发光的日式汽水贩卖机！我要去按一罐冰镇桃子苏打🥤', tag: '#街角烟火气' },
      station: { author: '海岛环游家', avatar: '🧳', text: '铁道旁建好木质海边候车亭啦！坐下来等一班叮当响的江之电小火车🚉', tag: '#海边小车站' },
      ema: { author: '橘子婆婆', avatar: '👵', text: '新挂上的许愿绘马架风铃叮当响，我要去写一块木牌祈愿全岛平安顺遂🎐', tag: '#绘马祈愿' },
      ferris: { author: '星月恋人', avatar: '💞', text: '天哪！！海岛上立起了马卡龙摩天轮！快一起坐进观景吊厢升上天空看海🎡', tag: '#浪漫摩天轮' },
      windmill: { author: '胶片旅人阿柚', avatar: '📷', text: '荷兰大风车的木格风帆随海风转起来啦！配着花海拍立得随手一拍都是明信片🌬️', tag: '#荷兰大风车' },
      pagoda: { author: '白发老船长', avatar: '👴', text: '五层飞檐古塔落成啦！青黛琉璃瓦配朱红廊柱，远远望去气派又雅致🏯', tag: '#中式古塔' },
      observatory: { author: '海岛环游家', avatar: '🧳', text: '筑梦奇观「星海天文台」竣工啦！！今晚一定要去纯白穹顶下看流星雨🔭✨', tag: '#筑梦奇观' },
      xmas_tree: { author: '小草莓和妈妈', avatar: '🍓', text: '亮晶晶的初雪星愿圣诞树立在广场上啦！树下堆满礼盒，还飘着细雪呢🎄❄️', tag: '#冬天的第一场雪' },
      star_tree: { author: '星月恋人', avatar: '💞', text: '星海月光神树点亮整片海岛啦！银白树冠闪着星尘，许下的愿望一定会实现✨', tag: '#我心中的小岛' },
      torii: { author: '胶片旅人阿柚', avatar: '📷', text: '水面上立起了朱红大鸟居！倒映着水波和暖光提灯，简直像宫岛秘境⛩️', tag: '#水中鸟居' },
      pavilion: { author: '橘子婆婆', avatar: '👵', text: '湖心小亭修好啦，坐在凉亭木凳上喝茶看小鸭子游水最舒服不过了🏮', tag: '#湖心小亭' },
      lotus: { author: '海风与苏打', avatar: '💑', text: '水面漂起一盏盏发光莲花河灯，傍晚来放河灯许愿一定超浪漫🪷', tag: '#许愿河灯' },
    };
    const msg = announce[kind];
    if (msg) this.onChirp?.({ ...msg, pos });
    this.syncNow();
    let assigned = 0;
    const maxInvite = Math.min(2, entity.slots.length);
    for (const slot of entity.slots) {
      if (assigned >= maxInvite || slot.occupant !== null) continue;
      const cand = this.villagers.find(
        (v) =>
          !v.activeSlot &&
          !v.ridingCar &&
          !v.ridingTram &&
          (!v.goal || v.goal.kind !== 'interact') &&
          (v.state === 'indoors' || v.state === 'walking_out' || v.state === 'walking_home'),
      );
      if (!cand) break;
      this.dispatchVillagerToSlot(cand, entity, slot);
      assigned++;
    }
  }

  private dispatchVillagerToSlot(v: Villager, entity: Entity, slot: InteractSlot): boolean {
    if (slot.occupant !== null) return false;
    const home = this.town.houses.get(v.homeKey);
    const goal = this.slotToGoal(entity, slot);
    this.releaseSlot(v);
    slot.occupant = v.id;
    v.goal = goal;
    v.sitting = false;
    this.setHeldItem(v, 'none');
    this.setMood(v, '✨');
    if (v.state === 'indoors' && home && home.built.stoop) {
      const { doorIn, doorOut, cellV } = this.getHomeDoorPoints(home);
      v.waypoints = [doorIn, ...this.buildWaypoints(doorOut, cellV, goal.cellV, goal.spot, v.laneOff)];
      v.doorScale = 0.15;
      v.root.visible = true;
    } else {
      const currPt = new THREE.Vector2(v.pos.x, v.pos.z);
      const startV = GRID.at(currPt.x, currPt.y);
      v.waypoints = this.buildWaypoints(currPt, startV >= 0 ? startV : goal.cellV, goal.cellV, goal.spot, v.laneOff);
      v.root.visible = true;
    }
    v.wpIndex = 0;
    v.segProgress = 0;
    v.segLen = Math.max(0.25, v.waypoints[0].distanceTo(v.waypoints[1] ?? v.waypoints[0]));
    v.speed = Math.max(0.55, v.speed);
    v.state = 'walking_out';
    const dx = (v.waypoints[1]?.x ?? goal.spot.x) - v.waypoints[0].x;
    const dz = (v.waypoints[1]?.y ?? goal.spot.y) - v.waypoints[0].y;
    if (dx * dx + dz * dz > 1e-4) v.heading = Math.atan2(dx, dz);
    return true;
  }

  private collectFreeSlots(): { entity: Entity; slot: InteractSlot }[] {
    const out: { entity: Entity; slot: InteractSlot }[] = [];
    for (const e of this.getEntities()) {
      if (!e.attached || e.lifted || !e.slots.length) continue;
      for (const s of e.slots) {
        if (s.occupant === null) out.push({ entity: e, slot: s });
      }
    }
    return out;
  }

  private getHomeDoorPoints(h: TownHouse): { doorIn: THREE.Vector2; doorOut: THREE.Vector2; cellV: number } {
    const s = h.built.stoop!;
    const doorIn = new THREE.Vector2(s.x - s.nx * 0.25, s.z - s.nz * 0.25);
    const doorOut = new THREE.Vector2(s.x + s.nx * (s.d * 0.5 + 0.55), s.z + s.nz * (s.d * 0.5 + 0.55));
    const cellV = GRID.at(doorOut.x, doorOut.y);
    return { doorIn, doorOut, cellV: cellV >= 0 ? cellV : h.cells[0] };
  }

  /** 判断当前时段该角色是否应该出门（清晨店长/信差/老人早起；午后全员活跃；夕阳画师与情侣最浪漫；月夜老人与母子休息） */
  private shouldGoOutNow(role: VillagerRole): boolean {
    if (this.weather === 'rain') {
      return role === 'shopkeeper' || role === 'postman' || role === 'couple' || (role === 'traveler' && this.rng.chance(0.55));
    }
    if (this.preset === 'morning') {
      return role === 'shopkeeper' || role === 'postman' || role === 'artist' || role === 'elder' || role === 'traveler' || this.rng.chance(0.45);
    }
    if (this.preset === 'night') {
      if (role === 'elder' || role === 'mother_child' || role === 'postman') return false;
      if (role === 'couple' || role === 'traveler') return this.rng.chance(0.82);
      if (role === 'artist') return this.rng.chance(0.45); // 偶有画师夜晚去画星空与天文台
      return this.rng.chance(0.18);
    }
    return true;
  }

  private pickGoalFor(v: Villager, home: TownHouse): GoalTarget | null {
    // 0a. 秘境温泉泡汤（冬天/下雪/黄昏/月夜极受欢迎！）
    if (this.onsenSpots.length > 0 && this.weather !== 'rain') {
      const freeOnsen = this.onsenSpots.filter((o) => o.occupant === null);
      const onsenChance = this.season === 'winter' || this.weather === 'snow' ? 0.34 : this.preset === 'night' || this.preset === 'golden' ? 0.24 : 0.14;
      if (freeOnsen.length > 0 && v.role !== 'shopkeeper' && this.rng.chance(onsenChance)) {
        const os = this.rng.pick(freeOnsen);
        return {
          kind: 'onsen',
          shopKind: null,
          cellV: os.cellV,
          spot: os.approach.clone(),
          lookAt: new THREE.Vector2(os.x, os.z),
          onsenSpot: os,
        };
      }
    }

    // 0b. 商铺店长专属真实日常：白天优先在商铺门口迎客吆喝，或拎着热乎商品去邻居家街巷外送！
    if (v.role === 'shopkeeper' && this.preset !== 'night') {
      const shops: TownHouse[] = [];
      const homes: TownHouse[] = [];
      for (const h of this.town.houses.values()) {
        if (!h.built.stoop) continue;
        if (h.built.shop && h.built.shopKind) shops.push(h);
        else if (h.key !== home.key) homes.push(h);
      }
      if (shops.length > 0) {
        // 35% 概率出发街巷外送，65% 概率在自家/镇上商铺门口吆喝迎客
        if (homes.length > 0 && this.rng.chance(0.35)) {
          const srcShop = this.rng.pick(shops);
          const dstHome = this.rng.pick(homes);
          const ds = dstHome.built.stoop!;
          const outPos = new THREE.Vector2(ds.x + ds.nx * (ds.d * 0.5 + 0.62), ds.z + ds.nz * (ds.d * 0.5 + 0.62));
          const cv = GRID.at(outPos.x, outPos.y);
          return {
            kind: 'delivery',
            shopKind: srcShop.built.shopKind,
            cellV: cv >= 0 ? cv : dstHome.cells[0],
            spot: outPos,
            lookAt: new THREE.Vector2(ds.x - ds.nx * 0.4, ds.z - ds.nz * 0.4),
          };
        }
        const sh = shops.find((x) => x.key === home.key) ?? this.rng.pick(shops);
        const s = sh.built.stoop!;
        const outPos = new THREE.Vector2(s.x + s.nx * (s.d * 0.5 + 0.55), s.z + s.nz * (s.d * 0.5 + 0.55));
        const cv = GRID.at(outPos.x, outPos.y);
        return {
          kind: 'shop',
          shopKind: sh.built.shopKind,
          cellV: cv >= 0 ? cv : sh.cells[0],
          spot: outPos,
          lookAt: new THREE.Vector2(s.x + s.nx * 3.5, s.z + s.nz * 3.5),
        };
      }
    }

    // 0b2. v1.4 会干正事的小小居民日常（岸边钓鱼 / 庭院浇花 / 门前扫地 / 树下野餐）
    if (this.weather !== 'rain' && this.preset !== 'night') {
      const takenCells = new Set<number>();
      for (const other of this.villagers) {
        if (other.id !== v.id && other.goal && (other.state === 'walking_out' || other.state === 'at_goal')) {
          takenCells.add(other.goal.cellV);
        }
      }

      // 🎣 岸边悠闲钓鱼（有溪流/运河/池塘时，老人/旅人/普通居民高概率去垂钓）
      const freeFish = this.fishingSpots.filter((f) => !takenCells.has(f.cellV));
      if (freeFish.length > 0 && v.role !== 'shopkeeper' && this.rng.chance(v.role === 'elder' ? 0.42 : 0.24)) {
        const fs = this.rng.pick(freeFish);
        return {
          kind: 'fishing',
          shopKind: null,
          cellV: fs.cellV,
          spot: fs.spot.clone(),
          lookAt: fs.lookAt.clone(),
        };
      }

      // 🧺 树下野餐下午茶（情侣 / 母子 / 游客在樱花树或大树下铺红白格野餐垫）
      const freePicnic = this.picnicSpots.filter((ps) => !takenCells.has(ps.cellV));
      if (freePicnic.length > 0 && (v.role === 'couple' || v.role === 'mother_child' || v.role === 'traveler') && this.rng.chance(0.28)) {
        const ps = this.rng.pick(freePicnic);
        return {
          kind: 'picnic',
          shopKind: null,
          cellV: ps.cellV,
          spot: ps.spot.clone(),
          lookAt: ps.lookAt.clone(),
        };
      }

      // 🪴 庭院浇花（优先找花丛/花艺实体旁，或自家小院草坪）
      if (this.rng.chance(0.24)) {
        const flowerEnts = this.getEntities().filter((e) => e.attached && !e.lifted && e.kind === 'flowers');
        if (flowerEnts.length > 0) {
          const fe = this.rng.pick(flowerEnts);
          const ang = this.rng.range(0, Math.PI * 2);
          const sx = fe.state.x + Math.cos(ang) * 0.85;
          const sz = fe.state.z + Math.sin(ang) * 0.85;
          const cv = GRID.at(sx, sz);
          if (cv >= 0 && land.cells.has(cv) && !land.water.has(cv) && !this.town.stacks.has(cv)) {
            return {
              kind: 'gardening',
              shopKind: null,
              cellV: cv,
              spot: new THREE.Vector2(sx, sz),
              lookAt: new THREE.Vector2(fe.state.x, fe.state.z),
            };
          }
        }
      }

      // 🧹 门前扫地 / 整理街巷（自家门阶前或附近小路，清晨/午后充满烟火气）
      if (home.built.stoop && this.rng.chance(0.22)) {
        const s = home.built.stoop;
        const sx = s.x + s.nx * (s.d * 0.5 + 0.85);
        const sz = s.z + s.nz * (s.d * 0.5 + 0.85);
        const cv = GRID.at(sx, sz);
        if (cv >= 0 && land.cells.has(cv) && !land.water.has(cv)) {
          return {
            kind: 'sweeping',
            shopKind: null,
            cellV: cv,
            spot: new THREE.Vector2(sx, sz),
            lookAt: new THREE.Vector2(sx + s.nx * 2.0, sz + s.nz * 2.0),
          };
        }
      }
    }

    // 0c. 优先探索全岛地标、生活设施、候车亭与水上奇观
    const freeSlots = this.collectFreeSlots();
    // 下雨天：居民会主动找有顶棚的候车亭躲雨！
    if (freeSlots.length > 0 && this.weather === 'rain' && this.rng.chance(0.45)) {
      const shelters = freeSlots.filter((s) => s.slot.kind === 'station');
      if (shelters.length > 0) {
        const chosen = this.rng.pick(shelters);
        return this.slotToGoal(chosen.entity, chosen.slot);
      }
    }
    if (freeSlots.length > 0 && this.weather !== 'rain') {
      const playChance =
        v.role === 'traveler'
          ? 0.92
          : this.preset === 'night'
            ? 0.86
            : this.preset === 'afternoon' || this.preset === 'golden'
              ? 0.8
              : 0.6;
      if (this.rng.chance(playChance)) {
        let preferred = freeSlots;
        // 冬雪季优先去篝火、热饮贩卖机与初雪圣诞树暖身打卡！
        if ((this.season === 'winter' || this.weather === 'snow') && this.rng.chance(0.55)) {
          const cozyWinter = freeSlots.filter((s) => ['campfire', 'vending', 'xmas_tree', 'observatory', 'station'].includes(s.slot.kind));
          if (cozyWinter.length > 0) preferred = cozyWinter;
        } else if (this.preset === 'night') {
          const nightSpots = freeSlots.filter((s) =>
            ['observatory', 'xmas_tree', 'star_tree', 'ferris', 'campfire', 'moon_lamp', 'fountain', 'ema', 'lotus', 'vending', 'carousel', 'station'].includes(
              s.slot.kind,
            ),
          );
          if (nightSpots.length > 0) preferred = nightSpots;
        } else if (this.preset === 'golden') {
          const goldenSpots = freeSlots.filter((s) =>
            ['ferris', 'balloon', 'windmill', 'pagoda', 'torii', 'swan_boat', 'swing', 'campfire', 'lotus', 'beach_chair', 'station'].includes(s.slot.kind),
          );
          if (goldenSpots.length > 0) preferred = goldenSpots;
        } else {
          const heroSpots = freeSlots.filter((s) => !['flowers', 'sakura'].includes(s.slot.kind));
          if (heroSpots.length > 0 && this.rng.chance(0.86)) preferred = heroSpots;
        }

        // 按 7 类角色鲜明偏好加权
        if (v.role === 'artist') {
          const paintSpots = preferred.filter((s) =>
            ['flowers', 'sakura', 'windmill', 'pagoda', 'torii', 'pavilion', 'ferris', 'observatory', 'beach_chair', 'fountain'].includes(s.slot.kind),
          );
          if (paintSpots.length > 0 && this.rng.chance(0.9)) preferred = paintSpots;
        } else if (v.role === 'postman') {
          const postSpots = preferred.filter((s) => ['station', 'ema', 'fountain', 'windmill'].includes(s.slot.kind));
          if (postSpots.length > 0 && this.rng.chance(0.45)) preferred = postSpots;
        } else if (v.role === 'traveler') {
          const sights = preferred.filter((s) =>
            ['windmill', 'pagoda', 'observatory', 'xmas_tree', 'star_tree', 'ferris', 'torii', 'station', 'balloon'].includes(s.slot.kind),
          );
          if (sights.length > 0 && this.rng.chance(0.88)) preferred = sights;
        } else if (v.role === 'couple') {
          const duo = preferred.filter(
            (s) =>
              s.slot.allowPair ||
              ['ferris', 'observatory', 'star_tree', 'xmas_tree', 'ema', 'lotus', 'beach_chair'].includes(s.slot.kind),
          );
          if (duo.length > 0 && this.rng.chance(0.84)) preferred = duo;
        } else if (v.role === 'mother_child') {
          const kidFav = preferred.filter((s) =>
            ['ferris', 'carousel', 'balloon', 'swing', 'picnic', 'beach_chair', 'vending', 'station', 'swan_boat', 'xmas_tree'].includes(s.slot.kind),
          );
          if (kidFav.length > 0 && this.rng.chance(0.88)) preferred = kidFav;
        } else if (v.role === 'elder') {
          const calm = preferred.filter((s) =>
            ['pagoda', 'windmill', 'pavilion', 'ema', 'fountain', 'station', 'sakura', 'flowers'].includes(s.slot.kind),
          );
          if (calm.length > 0 && this.rng.chance(0.82)) preferred = calm;
        }
        const chosen = this.rng.pick(preferred);
        return this.slotToGoal(chosen.entity, chosen.slot);
      }
    }

    const candidates: GoalTarget[] = [];
    for (const h of this.town.houses.values()) {
      if (!h.built.stoop) continue;
      const s = h.built.stoop;
      const outPos = new THREE.Vector2(s.x + s.nx * (s.d * 0.5 + 0.65), s.z + s.nz * (s.d * 0.5 + 0.65));
      const lookPos = new THREE.Vector2(s.x - s.nx * 0.5, s.z - s.nz * 0.5);
      const cv = GRID.at(outPos.x, outPos.y);
      const cellV = cv >= 0 ? cv : h.cells[0];

      if (h.built.shop && h.built.shopKind) {
        if ((h.built.shopKind === 'cafe' || h.built.shopKind === 'gelato') && h.built.props.length >= 2 && this.rng.chance(0.55)) {
          const [px, pz] = h.built.props[1];
          candidates.push({
            kind: 'cafe_sit',
            shopKind: h.built.shopKind,
            cellV,
            spot: new THREE.Vector2(px + s.nz * 0.42, pz - s.nx * 0.42),
            lookAt: new THREE.Vector2(px, pz),
          });
        } else {
          candidates.push({
            kind: 'shop',
            shopKind: h.built.shopKind,
            cellV,
            spot: outPos,
            lookAt: lookPos,
          });
        }
      } else if (h.key !== home.key) {
        candidates.push({
          kind: 'neighbor',
          shopKind: null,
          cellV,
          spot: outPos,
          lookAt: lookPos,
        });
      }
    }

    // 散步只选木栈道、灯笼街或临海步道，严禁选铁轨格作为散步点！
    for (const [rv, rk] of this.roads.cells) {
      if (rk === 'rail') continue;
      if (rk === 'wood' || rk === 'brick' || heightAt(GRID.cell(rv).x, GRID.cell(rv).z) < 0.85) {
        const rc = GRID.cell(rv);
        candidates.push({
          kind: 'sea',
          shopKind: null,
          cellV: rv,
          spot: new THREE.Vector2(rc.x, rc.z),
          lookAt: new THREE.Vector2(rc.x * 1.3, rc.z * 1.3),
        });
      }
    }

    if (candidates.length > 0) {
      if (v.role === 'mother_child') {
        const sweet = candidates.filter((c) => c.shopKind === 'bakery' || c.shopKind === 'gelato');
        if (sweet.length > 0 && this.rng.chance(0.8)) return this.rng.pick(sweet);
      } else if (v.role === 'couple') {
        const romantic = candidates.filter((c) => c.kind === 'sea' || c.kind === 'cafe_sit' || c.shopKind === 'florist');
        if (romantic.length > 0 && this.rng.chance(0.8)) return this.rng.pick(romantic);
      }
      const shops = candidates.filter((c) => c.kind === 'shop' || c.kind === 'cafe_sit');
      if (shops.length > 0 && this.rng.chance(0.72)) return this.rng.pick(shops);
      return this.rng.pick(candidates);
    }

    const s = home.built.stoop!;
    const walkX = s.x + s.nx * 4.5 + s.nz * this.rng.jitter(2.5);
    const walkZ = s.z + s.nz * 4.5 - s.nx * this.rng.jitter(2.5);
    if (heightAt(walkX, walkZ) >= 0.45) {
      const cv = GRID.at(walkX, walkZ);
      return {
        kind: 'sea',
        shopKind: null,
        cellV: cv >= 0 ? cv : home.cells[0],
        spot: new THREE.Vector2(walkX, walkZ),
        lookAt: new THREE.Vector2(walkX + s.nx * 3, walkZ + s.nz * 3),
      };
    }
    return null;
  }

  private findCellPath(startV: number, goalV: number): number[] {
    if (startV === goalV || startV < 0 || goalV < 0) return [startV];
    const dist = new Map<number, number>([[startV, 0]]);
    const parent = new Map<number, number>();
    const queue: [number, number][] = [[startV, 0]];

    let steps = 0;
    while (queue.length > 0 && steps++ < 190) {
      queue.sort((a, b) => a[1] - b[1]);
      const [u, d] = queue.shift()!;
      if (u === goalV) break;
      if (d > (dist.get(u) ?? Infinity)) continue;
      const cu = GRID.cell(u);
      for (const w of cu.nbr) {
        if (w < 0) continue;
        if (w !== goalV && this.town.stacks.has(w)) continue;
        const cw = GRID.cell(w);
        const h = heightAt(cw.x, cw.z);
        const rk = this.roads.kindOf(w);
        const isRoad = !!rk;
        if (!isRoad && h < 0.42) continue;
        // 铁轨格赋予极高通行惩罚：行人绝不顺着铁轨散步，只在实在无他路时短暂横穿！
        const stepCost = rk === 'rail' ? (w === goalV ? 2.5 : 18.0) : isRoad ? 1.0 : 3.6;
        const nd = d + stepCost;
        if (nd < (dist.get(w) ?? Infinity)) {
          dist.set(w, nd);
          parent.set(w, u);
          queue.push([w, nd]);
        }
      }
    }

    if (!parent.has(goalV)) return [startV, goalV];
    const path: number[] = [];
    let cur: number | undefined = goalV;
    while (cur !== undefined) {
      path.push(cur);
      cur = parent.get(cur);
    }
    return path.reverse();
  }

  private buildWaypoints(fromPt: THREE.Vector2, startV: number, goalV: number, toPt: THREE.Vector2, laneOff: number): THREE.Vector2[] {
    const cells = this.findCellPath(startV, goalV);
    const raw: THREE.Vector2[] = [fromPt.clone()];
    for (let i = 0; i < cells.length; i++) {
      const c = GRID.cell(cells[i]);
      const prev = i > 0 ? GRID.cell(cells[i - 1]) : c;
      const next = i + 1 < cells.length ? GRID.cell(cells[i + 1]) : c;
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      const rx = -tz;
      const rz = tx;
      const rk = this.roads.kindOf(cells[i]);
      const off = rk === 'modern' ? laneOff : rk ? laneOff * 0.28 : 0;
      const pt = new THREE.Vector2(c.x + rx * off, c.z + rz * off);
      if (pt.distanceTo(raw[raw.length - 1]) > 0.7) raw.push(pt);
    }
    if (toPt.distanceTo(raw[raw.length - 1]) > 0.35) raw.push(toPt.clone());
    else raw[raw.length - 1].copy(toPt);
    return raw;
  }

  private spawnVillager(home: TownHouse, id: number): Villager {
    const role = this.pickRoleFor(home, id);
    const root = new THREE.Group();
    root.name = 'villager';

    let main: PersonRig;
    let companion: PersonRig | null = null;
    let baseSpeed = 1.15;
    let usingUmbrella = false;

    if (role === 'elder') {
      // 慈祥白发老人：右手拄木拐杖，步伐慢悠悠
      main = createPersonRig({
        hatColor: id % 2 === 0 ? '#78685a' : null,
        hatStyle: id % 2 === 0 ? 'beret' : 'bun',
        hairColor: '#e8e4dc',
        outfitColor: id % 2 === 0 ? '#8c9b86' : '#b89882',
        accentColor: '#f5efe4',
        hasCane: true,
      });
      root.add(main.group);
      baseSpeed = 0.76;
    } else if (role === 'mother_child') {
      // 温柔年轻妈妈 + 蹦蹦跳跳的小朋友（0.64 倍身高，戴小黄鸭渔夫帽）
      main = createPersonRig({
        hatColor: '#f3d79b',
        hatStyle: 'straw',
        hairColor: '#5c3c28',
        outfitColor: '#f2a6b8',
        accentColor: '#fff8ee',
      });
      companion = createPersonRig({
        hatColor: '#ffe066',
        hatStyle: 'cap',
        hairColor: '#4a3222',
        outfitColor: '#8ec9b0',
        accentColor: '#fffaf0',
        scale: 0.64,
      });
      main.group.position.set(-0.14, 0, 0);
      companion.group.position.set(0.18, 0, -0.06);
      root.add(main.group, companion.group);
      baseSpeed = 1.05;
    } else if (role === 'couple') {
      // 牵手并肩散步的小情侣（下雨天还会一起撑一把樱粉小伞）
      main = createPersonRig({
        hatColor: '#506b8c',
        hatStyle: 'beret',
        hairColor: '#3b2b23',
        outfitColor: '#7b9eb8',
        accentColor: '#f6efe2',
      });
      companion = createPersonRig({
        hatColor: null,
        hatStyle: 'bun',
        hairColor: '#633f2d',
        outfitColor: '#f4a8be',
        accentColor: '#fff8ee',
        scale: 0.94,
        umbrellaColor: '#f49cb8',
      });
      main.group.position.set(-0.16, 0, 0);
      companion.group.position.set(0.16, 0, 0);
      root.add(main.group, companion.group);
      baseSpeed = 1.02;
      usingUmbrella = true;
    } else if (role === 'artist') {
      // 写生小画家：倾斜带鹅毛羽饰的大画家帽 + 沾彩亚麻围裙 + 背着木质画板与卷筒画纸！
      main = createPersonRig({
        hatColor: id % 2 === 0 ? '#a84b44' : '#587860',
        hatStyle: 'painter',
        hairColor: id % 2 === 0 ? '#5c3c2a' : '#3a2c26',
        outfitColor: id % 2 === 0 ? '#d8aa72' : '#7ea28c',
        accentColor: '#f7efe2',
        uniformStyle: 'apron',
        backStyle: 'easel',
        umbrellaColor: '#f4c27c',
      });
      root.add(main.group);
      baseSpeed = 1.08;
      usingUmbrella = true;
    } else if (role === 'postman') {
      // 慢邮小信差：带金色飞翼徽章的海蓝大檐邮差帽 + 双排金扣制服 + 露着明信片的斜挎邮差皮包！
      main = createPersonRig({
        hatColor: '#3f5f86',
        hatStyle: 'postman',
        hairColor: '#483428',
        outfitColor: '#476c96',
        accentColor: '#f6efe2',
        uniformStyle: 'postman',
        backStyle: 'mailbag',
        umbrellaColor: '#6ca0cc',
      });
      root.add(main.group);
      baseSpeed = 1.28;
      usingUmbrella = true;
    } else if (role === 'traveler') {
      // 爱打卡拍照、坐电车打车环岛的旅拍游客！
      main = createPersonRig({
        hatColor: id % 2 === 0 ? '#f4d998' : '#7a9ec2',
        hatStyle: id % 2 === 0 ? 'straw' : 'beret',
        hairColor: '#4e3528',
        outfitColor: id % 2 === 0 ? '#6eb8a8' : '#f29f88',
        accentColor: '#fffaf0',
        umbrellaColor: '#f6d186',
      });
      root.add(main.group);
      baseSpeed = 1.2;
      usingUmbrella = true;
    } else {
      // 早起工作的烘焙师/花艺店长（备有晴雨伞）
      main = createPersonRig({
        hatColor: '#fffaf0',
        hatStyle: 'chef',
        hairColor: '#7a4b32',
        outfitColor: '#f2cf8d',
        accentColor: '#fffaf0',
        umbrellaColor: '#88c5d8',
      });
      root.add(main.group);
      baseSpeed = 1.24;
      usingUmbrella = true;
    }

    const mainWalkOffset = main.group.position.clone();
    const compWalkOffset = companion ? companion.group.position.clone() : new THREE.Vector3();

    const chatBubble = makeHeartMesh(0.95);
    const moodSprite = makeMoodSprite('✨', 1.12);
    // 喷泉许愿抛出的亮晶晶金币
    const coinGeo = cyl(0.032, 0.032, 0.01, 10);
    coinGeo.rotateX(Math.PI / 2);
    const coinMesh = new THREE.Mesh(coinGeo, M.bulb);
    coinMesh.visible = false;
    // v1.4 树下野餐红白格小餐布（默认隐藏，进入 picnic 状态时在脚下展开）
    const pb = new GeoBuilder();
    pb.add(rbox(0.88, 0.014, 0.72, 0.005), { m: T(0, 0.012, 0.06), color: '#fff8ee' });
    pb.add(rbox(0.84, 0.016, 0.14, 0.004), { m: T(0, 0.014, -0.14), color: '#e67168' });
    pb.add(rbox(0.84, 0.016, 0.14, 0.004), { m: T(0, 0.014, 0.24), color: '#e67168' });
    pb.add(rbox(0.16, 0.016, 0.68, 0.004), { m: T(-0.22, 0.014, 0.06), color: '#e67168' });
    pb.add(rbox(0.16, 0.016, 0.68, 0.004), { m: T(0.22, 0.014, 0.06), color: '#e67168' });
    pb.add(cyl(0.055, 0.045, 0.07, 8), { m: T(0.04, 0.055, 0.24), color: '#f6d68a' });
    pb.add(sphere(0.028, 6, 5), { m: T(-0.08, 0.045, 0.22), color: '#e45c6c' });
    const picnicBlanket = new THREE.Mesh(pb.build(), M.plaster);
    picnicBlanket.visible = false;
    root.add(chatBubble, moodSprite, coinMesh, picnicBlanket);

    const { doorIn } = this.getHomeDoorPoints(home);
    const side = id % 2 === 0 ? 1 : -1;
    const v: Villager = {
      id,
      role,
      homeKey: home.key,
      root,
      main,
      companion,
      mainWalkOffset,
      compWalkOffset,
      chatBubble,
      moodSprite,
      moodIcon: '',
      held: 'none',
      state: 'indoors',
      prevState: 'indoors',
      timer: id === 1 ? 0.5 : this.rng.range(1.0, 3.8),
      greetCooldown: 0,
      greetPartner: null,
      sitting: false,
      runningInRain: false,
      usingUmbrella,
      doorScale: 0.01,
      waypoints: [doorIn],
      wpIndex: 0,
      segProgress: 0,
      segLen: 1,
      speed: 0,
      maxSpeed: baseSpeed,
      laneOff: side * this.rng.range(0.76, 0.9),
      avoidOff: 0,
      secondStopDone: false,
      phase: this.rng.range(0, Math.PI * 2),
      heading: 0,
      headYaw: 0,
      headPitch: 0,
      goal: null,
      activeSlot: null,
      activeOnsen: null,
      prepareLeaveFired: false,
      actionTimer: 0,
      coinMesh,
      coinT: -1,
      picnicBlanket,
      ridingCar: null,
      ridingTram: null,
      rideTimer: 0,
      waitBoardTimer: 0,
      rideStopsLeft: 1,
      pos: new THREE.Vector3(doorIn.x, heightAt(doorIn.x, doorIn.y), doorIn.y),
    };
    v.root.visible = false;
    return v;
  }

  /** 查找距离某点最近的现代道路格（用于路边招手打车与下车） */
  private nearestModernCell(x: number, z: number, maxDist: number): number {
    let bestV = -1;
    let bestD2 = maxDist * maxDist;
    for (const mv of this.modernCells) {
      const c = GRID.cell(mv);
      const d2 = (c.x - x) ** 2 + (c.z - z) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestV = mv;
      }
    }
    return bestV;
  }

  private startOuting(v: Villager): void {
    if (!this.shouldGoOutNow(v.role)) {
      v.timer = 3.5;
      return;
    }
    const home = this.town.houses.get(v.homeKey);
    if (!home || !home.built.stoop) {
      v.timer = 2.0;
      return;
    }
    const goal = this.pickGoalFor(v, home);
    if (!goal) {
      v.timer = 2.5;
      return;
    }
    this.releaseRide(v);
    this.releaseSlot(v);
    if (goal.slot) {
      if (goal.slot.occupant !== null) {
        v.timer = 1.5;
        return;
      }
      goal.slot.occupant = v.id;
    }
    if (goal.onsenSpot) {
      if (goal.onsenSpot.occupant !== null) {
        v.timer = 1.5;
        return;
      }
      goal.onsenSpot.occupant = v.id;
    }
    const { doorIn, doorOut, cellV } = this.getHomeDoorPoints(home);
    v.goal = goal;
    v.sitting = false;
    v.picnicBlanket.visible = false;
    v.chatBubble.visible = false;

    // 商铺外送：出发时就拎起商品并挂上外送气泡！
    if (goal.kind === 'delivery') {
      const sk = goal.shopKind;
      this.setHeldItem(v, sk === 'bakery' ? 'baguette' : sk === 'florist' ? 'bouquet' : sk === 'bookshop' ? 'book' : 'cup');
      this.setMood(v, '📦');
    } else if (v.role === 'postman') {
      this.setHeldItem(v, 'letter');
      this.setMood(v, '✉️');
    } else if (v.role === 'artist') {
      this.setHeldItem(v, 'palette');
      this.setMood(v, '🎨');
    } else if (v.role === 'traveler') {
      this.setHeldItem(v, 'camera');
      this.setMood(v, goal.kind === 'interact' ? '📷' : null);
    } else {
      this.setHeldItem(v, 'none');
      this.setMood(v, goal.kind === 'onsen' ? '♨️' : goal.kind === 'interact' ? '✨' : null);
    }

    // 远距离出行且两端临近现代马路时：有概率走到路边招手打车！
    const tripDist = doorOut.distanceTo(goal.spot);
    if (
      this.cars.length > 0 &&
      tripDist >= 10.5 &&
      goal.kind !== 'delivery' &&
      this.rng.chance(v.role === 'traveler' ? 0.55 : 0.34)
    ) {
      const curbStart = this.nearestModernCell(doorOut.x, doorOut.y, 7.5);
      const curbEnd = this.nearestModernCell(goal.spot.x, goal.spot.y, 8.5);
      if (curbStart >= 0 && curbEnd >= 0 && curbStart !== curbEnd) {
        const cc = GRID.cell(curbStart);
        const curbPt = new THREE.Vector2(cc.x + 0.85, cc.z + 0.35);
        v.waypoints = [doorIn, ...this.buildWaypoints(doorOut, cellV, curbStart, curbPt, v.laneOff)];
        v.wpIndex = 0;
        v.segProgress = 0;
        v.segLen = Math.max(0.25, v.waypoints[0].distanceTo(v.waypoints[1] ?? v.waypoints[0]));
        v.doorScale = 0.15;
        v.speed = 0.35;
        v.state = 'waiting_car';
        v.waitBoardTimer = 15.0;
        this.setMood(v, '🚕');
        v.root.visible = true;
        const dx = (v.waypoints[1]?.x ?? doorOut.x) - doorIn.x;
        const dz = (v.waypoints[1]?.y ?? doorOut.y) - doorIn.y;
        v.heading = Math.atan2(dx, dz);
        return;
      }
    }

    v.waypoints = [doorIn, ...this.buildWaypoints(doorOut, cellV, goal.cellV, goal.spot, v.laneOff)];
    v.wpIndex = 0;
    v.segProgress = 0;
    v.segLen = Math.max(0.25, v.waypoints[0].distanceTo(v.waypoints[1] ?? v.waypoints[0]));
    v.doorScale = 0.15;
    v.speed = 0.35;
    v.state = 'walking_out';
    v.root.visible = true;
    const dx = (v.waypoints[1]?.x ?? doorOut.x) - doorIn.x;
    const dz = (v.waypoints[1]?.y ?? doorOut.y) - doorIn.y;
    v.heading = Math.atan2(dx, dz);
  }

  /** 生活因果链第二段：刚买完咖啡/可颂/花束/绘本的居民，捧着道具去附近长椅/花海/湖心亭慢享时光！ */
  private tryStartLeisureCarry(v: Villager): boolean {
    if (v.secondStopDone || this.preset === 'night' || this.weather === 'rain') return false;
    if (v.role === 'shopkeeper') return false;
    const currPt = new THREE.Vector2(v.pos.x, v.pos.z);
    const startV = GRID.at(currPt.x, currPt.y);
    if (startV < 0) return false;

    // 优先寻找附近 24m 内的休闲座椅、湖心亭、野餐垫、沙滩椅、喷泉或花海
    const relaxKinds = new Set(['picnic', 'beach_chair', 'pavilion', 'fountain', 'flowers', 'sakura', 'swing']);
    const cand = this.collectFreeSlots().filter(({ entity, slot }) => {
      if (!relaxKinds.has(slot.kind)) return false;
      return Math.hypot(entity.state.x - v.pos.x, entity.state.z - v.pos.z) < 24;
    });
    if (cand.length > 0) {
      const picked = this.rng.pick(cand);
      const goal = this.slotToGoal(picked.entity, picked.slot);
      if (goal) {
        v.secondStopDone = true;
        v.goal = goal;
        v.waypoints = this.buildWaypoints(currPt, startV, goal.cellV, goal.spot, v.laneOff);
        v.wpIndex = 0;
        v.segProgress = 0;
        v.segLen = Math.max(0.25, v.waypoints[0].distanceTo(v.waypoints[1] ?? v.waypoints[0]));
        v.state = 'walking_out';
        this.setMood(v, v.held === 'cup' ? '☕' : v.held === 'baguette' ? '🥐' : v.held === 'bouquet' ? '🌸' : '📖');
        return true;
      }
    }
    return false;
  }

  private startGoingHome(v: Villager): void {
    this.releaseRide(v);
    // 离开前先安全释放正在占用的游乐设施/摩天轮/温泉，落回安全陆地接近点
    if (v.activeSlot) {
      const ent = this.findEntityById(v.activeSlot.entityId);
      if (ent) {
        ent.root.updateMatrixWorld(true);
        const exitW = v.activeSlot.approachLocal.clone().applyMatrix4(ent.root.matrixWorld);
        v.pos.set(exitW.x, heightAt(exitW.x, exitW.z) + 0.02, exitW.z);
        v.root.position.copy(v.pos);
      }
      this.releaseSlot(v);
    } else if (v.activeOnsen) {
      const ap = v.activeOnsen.approach;
      v.pos.set(ap.x, heightAt(ap.x, ap.y) + 0.02, ap.y);
      v.root.position.copy(v.pos);
      this.releaseSlot(v);
    } else {
      this.releaseSlot(v);
    }
    const home = this.town.houses.get(v.homeKey);
    if (!home || !home.built.stoop) {
      v.state = 'indoors';
      v.root.visible = false;
      v.timer = 3;
      return;
    }
    v.sitting = false;
    v.picnicBlanket.visible = false;
    v.chatBubble.visible = false;
    this.setMood(v, null);
    v.root.visible = true;
    const { doorIn, doorOut, cellV } = this.getHomeDoorPoints(home);
    const currPt = new THREE.Vector2(v.pos.x, v.pos.z);
    const startV = v.goal?.cellV ?? GRID.at(currPt.x, currPt.y);
    const backWps = this.buildWaypoints(currPt, startV >= 0 ? startV : cellV, cellV, doorOut, v.laneOff);
    backWps.push(doorIn);
    v.waypoints = backWps;
    v.wpIndex = 0;
    v.segProgress = 0;
    v.segLen = Math.max(0.25, v.waypoints[0].distanceTo(v.waypoints[1] ?? v.waypoints[0]));
    v.state = 'walking_home';
  }

  private advanceWaypoints(v: Villager, dt: number): boolean {
    if (v.wpIndex >= v.waypoints.length - 1) return true;
    const totalWps = v.waypoints.length - 1;
    const nearEnd = v.wpIndex === totalWps - 1 && v.segLen - v.segProgress < 0.7;
    // 下雨天没带伞的居民：小碎步快跑（速度 1.75x）赶紧回家！
    v.runningInRain = this.weather === 'rain' && !v.usingUmbrella;
    const rainMult = v.runningInRain ? 1.75 : 1.0;
    const targetSpd = (nearEnd ? v.maxSpeed * 0.6 : v.maxSpeed) * rainMult;
    v.speed += (targetSpd - v.speed) * Math.min(1, dt * 6.0);

    v.segProgress += v.speed * dt;
    v.phase += dt * v.speed * (v.runningInRain ? 9.5 : 7.0);

    while (v.segProgress >= v.segLen && v.wpIndex < totalWps) {
      v.segProgress -= v.segLen;
      v.wpIndex++;
      if (v.wpIndex >= totalWps) return true;
      v.segLen = Math.max(0.2, v.waypoints[v.wpIndex].distanceTo(v.waypoints[v.wpIndex + 1]));
    }
    return false;
  }

  private applyRigPose(
    rig: PersonRig,
    state: LifeState,
    sitting: boolean,
    interactPose: InteractPose | null,
    phase: number,
    spdRatio: number,
    dh: number,
    headYaw: number,
    headPitch: number,
    held: HeldItem,
    isChild: boolean,
    isCoupleSide: number,
    runningInRain: boolean,
    showUmbrella: boolean,
  ): number {
    if (rig.umbrella) rig.umbrella.visible = showUmbrella && !interactPose;
    rig.scarf.visible = this.season === 'winter';

    let bob = 0;
    let sway = 0;
    let leanX = 0;
    let legL = 0;
    let legR = 0;
    let legLZ = 0;
    let legRZ = 0;
    let armL = 0;
    let armR = 0;
    let armLZ = 0;
    let armRZ = 0;

    if (state === 'poked' || state === 'greeting') {
      const jumpFreq = state === 'poked' ? 8.5 : 3.4;
      bob = interactPose ? Math.abs(Math.sin(phase * jumpFreq)) * 0.04 : Math.abs(Math.sin(phase * jumpFreq)) * (state === 'poked' ? 0.11 : 0.04);
      if (interactPose === 'ride' || interactPose === 'swing' || interactPose === 'sit' || interactPose === 'boat' || interactPose === 'ferris' || interactPose === 'onsen') {
        legL = -1.3;
        legR = -1.3;
        bob -= 0.09;
      }
      armR = -2.5;
      armRZ = -0.35 + Math.sin(phase * 9.0) * 0.35;
      armL = state === 'poked' ? -2.3 : 0.15;
      armLZ = state === 'poked' ? 0.35 - Math.sin(phase * 9.0) * 0.35 : 0;
    } else if (state === 'waiting_car' && spdRatio < 0.08) {
      // 路边招手打车：右手高高举起晃动拦车！
      bob = Math.sin(phase * 2.2) * 0.015;
      armR = -2.45;
      armRZ = -0.25 + Math.sin(phase * 5.2) * 0.32;
      armL = -0.15;
    } else if (state === 'at_goal' && interactPose) {
      if (interactPose === 'ride') {
        // 骑旋转木马：双腿自然跨坐马背，左手扶黄铜杆，右手欢快挥舞！
        bob = -0.05;
        leanX = 0.08;
        legL = -0.85;
        legR = -0.85;
        legLZ = 0.36;
        legRZ = -0.36;
        armL = -1.25;
        armLZ = -0.22;
        armR = -1.85 + Math.sin(phase * 2.6) * 0.38;
        armRZ = -0.28 + Math.sin(phase * 3.2) * 0.22;
      } else if (interactPose === 'ferris') {
        // 坐摩天轮观景吊厢：稳稳坐着看风景，不时举相机或朝外面挥手
        bob = -0.09;
        legL = -1.35;
        legR = -1.35;
        armL = -0.52;
        if (held === 'camera') {
          armR = -1.32 + Math.sin(phase * 1.1) * 0.1;
          armRZ = 0.2;
        } else {
          armR = -1.95 + Math.sin(phase * 2.4) * 0.32;
          armRZ = -0.22 + Math.sin(phase * 3.0) * 0.22;
        }
      } else if (interactPose === 'onsen') {
        // 秘境温泉泡汤：惬意坐在温泉暖水里，肩膀微微轻晃放松
        bob = -0.14 + Math.sin(phase * 1.1) * 0.012;
        legL = -1.35;
        legR = -1.35;
        armL = -0.45 + Math.sin(phase * 0.9) * 0.1;
        armR = -0.45 - Math.sin(phase * 0.9) * 0.1;
      } else if (interactPose === 'swing') {
        // 荡花藤秋千：双腿伸直随秋千节奏前后轻蹬，双手握紧麻绳！
        bob = -0.09;
        const kick = Math.sin(phase * 1.4) * 0.34;
        legL = -1.28 + kick;
        legR = -1.28 + kick;
        armL = -1.55;
        armR = -1.55;
        armLZ = 0.25;
        armRZ = -0.25;
      } else if (interactPose === 'balloon') {
        // 坐热气球升空观景：站在藤编吊篮里举相机拍风景或朝下方挥手！
        bob = Math.sin(phase * 1.5) * 0.015;
        armL = -0.78;
        if (held === 'camera') {
          armR = -1.35 + Math.sin(phase * 1.1) * 0.1;
          armRZ = 0.2;
        } else {
          armR = -2.25 + Math.sin(phase * 3.8) * 0.25;
          armRZ = -0.3 + Math.sin(phase * 4.5) * 0.28;
        }
      } else if (interactPose === 'boat') {
        // 划天鹅船：坐舱内双腿轻踩踏板，愉悦地随波轻晃
        bob = -0.1;
        legL = -1.25 + Math.sin(phase * 3.2) * 0.22;
        legR = -1.25 - Math.sin(phase * 3.2) * 0.22;
        armL = -0.55;
        armR = -0.55 - Math.max(0, Math.sin(phase * 1.1)) * 0.45;
      } else if (interactPose === 'warm') {
        // 篝火烤棉花糖/取暖：微微前倾，举着烤棉花糖木签轻晃、另一手伸向暖火
        bob = -0.08;
        leanX = 0.14;
        legL = -1.22;
        legR = -1.22;
        armL = -0.95 + Math.sin(phase * 2.2) * 0.12;
        armR = -1.05 + Math.sin(phase * 1.6) * 0.15;
      } else if (interactPose === 'wish') {
        // 许愿喷泉：抛金币 → 双手合十闭眼许愿 → 开心轻跳
        const cycle = phase % (Math.PI * 2);
        if (cycle < 1.2) {
          armR = -1.9 + cycle * 0.9;
          armL = -0.35;
        } else {
          bob = Math.max(0, Math.sin(phase * 3.2)) * 0.04;
          armL = -1.15;
          armR = -1.15;
          armLZ = -0.28;
          armRZ = 0.28;
        }
      } else if (interactPose === 'admire') {
        // 公园赏花 / 写生小画家举调色盘左右挥洒 / 旅拍拍立得打卡
        bob = Math.sin(phase * 1.6) * 0.015;
        if (held === 'palette') {
          leanX = 0.08;
          armR = -1.22 + Math.sin(phase * 3.8) * 0.24;
          armRZ = 0.16 + Math.cos(phase * 2.6) * 0.18;
          armL = -0.95;
          armLZ = -0.18;
        } else if (held === 'camera') {
          armR = -1.38;
          armL = -1.15;
          armRZ = 0.22;
          armLZ = -0.22;
        } else {
          armR = -0.85 + Math.sin(phase * 1.8) * 0.2;
          armL = -0.65 - Math.sin(phase * 1.4) * 0.15;
        }
      } else {
        // 草莓野餐垫坐姿喝茶吃蛋糕
        bob = -0.11;
        legL = -1.35;
        legR = -1.35;
        legLZ = 0.22;
        legRZ = -0.22;
        const sip = Math.max(0, Math.sin(phase * 0.95 - 0.3));
        armR = -0.78 - sip * 0.62;
        armL = -0.45;
      }
    } else if (state === 'at_goal') {
      if (sitting) {
        bob = -0.11;
        legL = -1.35;
        legR = -1.35;
        const sip = Math.max(0, Math.sin(phase * 0.9 - 0.4));
        armR = -0.75 - sip * 0.65;
        armL = -0.45;
      } else {
        bob = Math.max(0, Math.sin(phase * (isChild ? 4.5 : 2.0))) * (isChild ? 0.055 : 0.018);
        if (held === 'palette' && !showUmbrella) {
          // 写生小画家海边/街角驻足作画：微微前倾，右手举画笔左右轻点
          leanX = 0.07;
          armR = -1.18 + Math.sin(phase * 3.6) * 0.22;
          armRZ = 0.14 + Math.cos(phase * 2.5) * 0.16;
          armL = -0.88;
        } else if (held === 'letter' && !showUmbrella) {
          // 慢邮小信差递出火漆信封开心招手
          armR = -1.35 + Math.sin(phase * 3.2) * 0.18;
          armL = -0.2;
        } else {
          armR = showUmbrella ? -1.1 : held !== 'none' ? -0.68 : Math.sin(phase * 1.6) * 0.15;
          armL = isChild ? -1.8 * Math.max(0, Math.sin(phase * 4.5)) : held === 'book' ? -0.58 : -0.1;
        }
      }
    } else {
      const p = isChild ? phase * 1.35 : phase;
      const swing = Math.sin(p) * (runningInRain ? 0.68 : 0.48) * spdRatio;
      bob = Math.abs(Math.sin(p)) * (isChild ? 0.065 : runningInRain ? 0.055 : 0.036) * spdRatio;
      sway = Math.sin(p) * 0.055 * spdRatio - dh * 0.14;
      leanX = runningInRain ? 0.16 : rig.cane ? 0.1 : 0;
      legL = swing;
      legR = -swing;
      armL = runningInRain ? -1.95 : -swing * 0.75 - (rig.lantern.visible ? 0.55 : 0);
      armR = showUmbrella
        ? -1.15
        : rig.cane
          ? -0.45 + swing * 0.35
          : held !== 'none'
            ? -0.62 + swing * 0.15
            : swing * 0.75;
    }

    // 情侣牵手（走路和普通站立时牵手）
    if (isCoupleSide !== 0 && state !== 'poked' && !interactPose) {
      if (isCoupleSide < 0) {
        armR = -0.25;
        armRZ = -0.42;
      } else {
        armL = -0.25;
        armLZ = 0.42;
      }
    }

    rig.bodyPivot.position.y = bob;
    rig.bodyPivot.rotation.z = sway;
    rig.bodyPivot.rotation.x = leanX;
    rig.headPivot.rotation.set(headPitch, headYaw, 0);
    rig.leftLeg.rotation.set(legL, 0, legLZ);
    rig.rightLeg.rotation.set(legR, 0, legRZ);
    rig.leftArm.rotation.set(armL, 0, armLZ);
    rig.rightArm.rotation.set(armR, 0, armRZ);
    return bob;
  }

  private updateVillagerPose(v: Villager, dt: number, camPos?: THREE.Vector3): void {
    const slot = v.activeSlot;
    const isOnsen = !!v.activeOnsen && (v.state === 'at_goal' || v.state === 'poked');
    const isInteracting = !!slot && (v.state === 'at_goal' || v.state === 'poked');
    const interactPose: InteractPose | null = isOnsen ? 'onsen' : isInteracting && slot ? slot.pose : null;
    v.main.towel.visible = isOnsen;
    if (v.companion) v.companion.towel.visible = isOnsen;

    const a = v.waypoints[Math.min(v.wpIndex, v.waypoints.length - 1)];
    const b = v.waypoints[Math.min(v.wpIndex + 1, v.waypoints.length - 1)];
    const t = v.segLen > 1e-4 ? Math.min(1, v.segProgress / v.segLen) : 1;
    let x = a.x + (b.x - a.x) * t;
    let z = a.y + (b.y - a.y) * t;

    // 真实物理软避让：行走中遇到迎面或近距其他居民，柔和向右侧身错开半步（告别身体互穿！）
    let targetAvoid = 0;
    if ((v.state === 'walking_out' || v.state === 'walking_home') && !isInteracting && !isOnsen) {
      const sdx = b.x - a.x;
      const sdz = b.y - a.y;
      const sl = Math.hypot(sdx, sdz);
      if (sl > 1e-3) {
        const fx = sdx / sl;
        const fz = sdz / sl;
        const rx = fz;
        const rz = -fx;
        for (const other of this.villagers) {
          if (other === v || other.state === 'indoors' || other.state === 'riding_car' || other.state === 'riding_tram') continue;
          const ox = other.pos.x - x;
          const oz = other.pos.z - z;
          const d2 = ox * ox + oz * oz;
          if (d2 < 0.72 * 0.72 && d2 > 1e-5) {
            const fwd = ox * fx + oz * fz;
            if (fwd > -0.25) {
              const side = ox * rx + oz * rz;
              const push = (1 - Math.sqrt(d2) / 0.72) * 0.36;
              targetAvoid += side >= 0 ? -push : push;
            }
          }
        }
        targetAvoid = Math.max(-0.38, Math.min(0.38, targetAvoid));
        v.avoidOff += (targetAvoid - v.avoidOff) * Math.min(1, dt * 6.5);
        x += rx * v.avoidOff;
        z += rz * v.avoidOff;
      }
    } else {
      v.avoidOff += (0 - v.avoidOff) * Math.min(1, dt * 5.0);
    }

    const cv = GRID.at(x, z);
    const rk = cv >= 0 ? this.roads.kindOf(cv) : null;
    const gy = roadSurfaceY(x, z);
    const baseY = rk === 'wood' ? Math.max(gy + 0.16, 0.37) : rk === 'rail' ? Math.max(gy + 0.14, 0.32) : rk === 'modern' || rk === 'brick' ? gy + 0.06 : gy + 0.02;

    let targetHeading = v.heading;
    if (v.state === 'poked' && camPos && !isInteracting) {
      targetHeading = Math.atan2(camPos.x - x, camPos.z - z);
    } else if (v.state === 'greeting' && v.greetPartner) {
      targetHeading = Math.atan2(v.greetPartner.pos.x - x, v.greetPartner.pos.z - z);
    } else if (v.state === 'at_goal' && v.goal && !isInteracting) {
      targetHeading = Math.atan2(v.goal.lookAt.x - x, v.goal.lookAt.y - z);
    } else if (b.distanceToSquared(a) > 1e-4) {
      targetHeading = Math.atan2(b.x - a.x, b.y - a.y);
    }

    let dh = targetHeading - v.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    v.heading += dh * Math.min(1, dt * 8.5 || 1);

    const atDoorStep =
      !isInteracting &&
      ((v.state === 'walking_out' && v.wpIndex === 0 && t < 0.65) ||
        (v.state === 'walking_home' && v.wpIndex >= v.waypoints.length - 2 && t > 0.35));
    const wantScale = atDoorStep ? 0.55 : 1.0;
    v.doorScale += (wantScale - v.doorScale) * Math.min(1, dt * 8);
    v.root.scale.setScalar(v.doorScale);

    const spdRatio = Math.min(1.4, v.speed / 1.1);
    const showUmb = this.weather === 'rain' && v.usingUmbrella;

    if (v.state === 'poked' || v.state === 'greeting') {
      v.headYaw = Math.sin(v.phase * 3.0) * 0.18;
      v.headPitch = Math.sin(v.phase * 5.5) * 0.15;
    } else if (interactPose === 'balloon' || interactPose === 'ferris') {
      v.headYaw = Math.sin(v.phase * 0.85) * 0.55;
      v.headPitch = 0.14 + Math.sin(v.phase * 1.4) * 0.1;
    } else if (interactPose === 'admire') {
      v.headYaw = Math.sin(v.phase * 0.8) * 0.32;
      const lookUp = ['sakura', 'moon_lamp', 'windmill', 'pagoda', 'observatory', 'xmas_tree', 'star_tree', 'torii'].includes(slot?.kind ?? '');
      v.headPitch = lookUp ? -0.32 : 0.14;
    } else if (v.state === 'at_goal') {
      v.headYaw = Math.sin(v.phase * 0.9) * 0.34;
      v.headPitch = -0.06 + Math.sin(v.phase * 2.0) * 0.09;
    } else {
      v.headYaw = dh * 0.35 + Math.sin(v.phase * 0.35) * 0.12;
      v.headPitch = this.weather === 'petals' ? -0.18 : 0;
    }

    this.applyRigPose(
      v.main,
      v.state,
      v.sitting,
      interactPose,
      v.phase,
      spdRatio,
      dh,
      v.headYaw,
      v.headPitch,
      v.held,
      false,
      v.role === 'couple' ? -1 : 0,
      v.runningInRain,
      showUmb && v.role !== 'couple',
    );
    if (v.companion) {
      this.applyRigPose(
        v.companion,
        v.state,
        v.sitting,
        interactPose,
        v.phase + 0.8,
        spdRatio,
        dh,
        -v.headYaw * 0.8,
        v.headPitch,
        v.held === 'marshmallow' || v.held === 'cup' ? v.held : 'none',
        v.role === 'mother_child',
        v.role === 'couple' ? 1 : 0,
        v.runningInRain,
        showUmb && v.role === 'couple',
      );
    }

    if (isInteracting && slot) {
      // 实时追踪 3D 动态锚点（旋转木马奔马 / 升空热气球吊篮 / 摆动花藤秋千 / 巡航天鹅船！）
      slot.anchor.updateWorldMatrix(true, false);
      const anchorMat = slot.anchor.matrixWorld;
      const usePair = !!(v.companion && slot.allowPair && slot.mainPairOffset && slot.pairOffset);
      if (usePair) {
        const midLocal = slot.mainPairOffset!.clone().add(slot.pairOffset!).multiplyScalar(0.5);
        const worldPos = midLocal.clone().applyMatrix4(anchorMat);
        v.pos.copy(worldPos);
        v.root.position.copy(worldPos);
        anchorMat.decompose(_xAxis, _quat, _yAxis);
        const rotQ = new THREE.Quaternion().setFromAxisAngle(_zAxis.set(0, 1, 0), slot.localRotY);
        v.root.quaternion.copy(_quat).multiply(rotQ);
        // 把主/副位偏移转回 v.root 局部空间
        const invRot = rotQ.clone().invert();
        v.main.group.position.copy(slot.mainPairOffset!).sub(midLocal).applyQuaternion(invRot);
        v.companion!.group.position.copy(slot.pairOffset!).sub(midLocal).applyQuaternion(invRot);
      } else {
        const worldPos = slot.localOffset.clone().applyMatrix4(anchorMat);
        v.pos.copy(worldPos);
        v.root.position.copy(worldPos);
        anchorMat.decompose(_xAxis, _quat, _yAxis);
        const rotQ = new THREE.Quaternion().setFromAxisAngle(_zAxis.set(0, 1, 0), slot.localRotY);
        v.root.quaternion.copy(_quat).multiply(rotQ);
        if (v.companion && slot.pose === 'ride') {
          // 亲子/情侣共骑一匹小木马：主位在后、小朋友/伴侣坐在马背前方！
          v.main.group.position.set(0, 0, -0.1);
          v.companion.group.position.set(0, 0.02, 0.09);
        } else {
          v.main.group.position.set(0, 0, 0);
          if (v.companion) v.companion.group.position.set(0.32, 0, -0.08);
        }
      }

      // 拍立得相机拍照闪光演出（热气球观景 / 赏花 / 月亮花灯打卡）
      if (v.held === 'camera') {
        v.actionTimer -= dt;
        v.main.cameraFlash.visible = v.actionTimer > 0 && v.actionTimer < 0.16;
        if (v.actionTimer <= 0) v.actionTimer = this.rng.range(2.6, 4.2);
      }

      // 许愿喷泉抛金色许愿币演出（仅喷泉抛金币，绘马架与星海神树安静合掌祈愿！）
      if (slot.pose === 'wish' && slot.kind === 'fountain') {
        v.actionTimer -= dt;
        if (v.actionTimer <= 0 && v.coinT < 0) {
          v.coinT = 0;
          v.actionTimer = this.rng.range(3.2, 4.8);
          v.coinMesh.visible = true;
        }
        if (v.coinT >= 0) {
          v.coinT += dt * 1.25;
          if (v.coinT >= 1) {
            v.coinT = -1;
            v.coinMesh.visible = false;
          } else {
            const ct = v.coinT;
            v.coinMesh.position.set(0.12 * (1 - ct), 0.56 + Math.sin(ct * Math.PI) * 0.72 - ct * 0.18, 0.2 + ct * 1.15);
            v.coinMesh.rotation.x += dt * 16;
          }
        }
      }
    } else if (isOnsen && v.activeOnsen) {
      // 秘境温泉泡汤定位：身子半浸在暖泉水面中，头顶小白毛巾悠然放松
      const os = v.activeOnsen;
      const wy = os.waterY - 0.22;
      v.pos.set(os.x, wy, os.z);
      v.root.position.set(os.x, wy, os.z);
      v.root.rotation.set(0, v.heading, 0);
    } else {
      // 商铺店长在店门口时定期热情招手吆喝！
      if (v.state === 'at_goal' && v.role === 'shopkeeper' && v.goal?.kind === 'shop') {
        const waveOn = Math.sin(v.phase * 0.7) > 0.35;
        if (waveOn) {
          v.main.rightArm.rotation.x = -2.35;
          v.main.rightArm.rotation.z = -0.25 + Math.sin(v.phase * 5.0) * 0.32;
        }
      } else if (v.state === 'at_goal' && v.goal?.kind === 'fishing') {
        // 🎣 岸边垂钓：微抬竹竿，周期性咬钩轻抖提竿
        const tug = Math.sin(v.phase * 0.65) > 0.78 ? Math.sin(v.phase * 14.0) * 0.22 : 0;
        v.main.rightArm.rotation.x = -0.78 - tug;
        v.main.rightArm.rotation.z = -0.06;
        v.main.leftArm.rotation.x = -0.45;
      } else if (v.state === 'at_goal' && v.goal?.kind === 'gardening') {
        // 🪴 庭院浇花：微微弯腰 + 洒水壶前倾左右轻摇
        v.main.bodyPivot.rotation.x = 0.22;
        v.main.rightArm.rotation.x = -0.95 + Math.sin(v.phase * 3.2) * 0.22;
        v.main.rightArm.rotation.z = Math.sin(v.phase * 2.1) * 0.28;
      } else if (v.state === 'at_goal' && v.goal?.kind === 'sweeping') {
        // 🧹 门前扫地：身体微前倾，竹扫把左右规律清扫
        v.main.bodyPivot.rotation.x = 0.16;
        v.main.rightArm.rotation.x = -0.65 + Math.sin(v.phase * 3.6) * 0.12;
        v.main.rightArm.rotation.z = Math.sin(v.phase * 3.6) * 0.48;
        v.main.leftArm.rotation.x = -0.42;
      } else if (v.state === 'at_goal' && v.goal?.kind === 'picnic') {
        // 🧺 树下野餐：悠闲晃身聊天
        v.main.bodyPivot.rotation.z = Math.sin(v.phase * 1.4) * 0.06;
        if (v.companion) v.companion.bodyPivot.rotation.z = -Math.sin(v.phase * 1.4) * 0.06;
      }
      v.pos.set(x, baseY, z);
      v.root.position.set(x, baseY, z);
      v.root.rotation.set(0, v.heading, 0);
    }

    if (v.chatBubble.visible) {
      v.chatBubble.position.y = 0.96 + Math.sin(U.uTime.value * 6 + v.id) * 0.035;
      v.chatBubble.rotation.y += dt * 2.0;
    }
    if (v.moodSprite.visible) {
      v.moodSprite.position.y = 1.12 + Math.sin(U.uTime.value * 3.8 + v.id) * 0.04;
    }
  }

  // ---------------------------------------------------------------------------
  // 治愈小动物生成与更新（小猫咪、小柴犬、池塘鸭妈妈与小黄鸭）
  // ---------------------------------------------------------------------------

  private spawnCat(home: TownHouse, idx: number): TownCat {
    const parts = createCatMesh(idx);
    const s = home.built.stoop!;
    // 猫咪喜欢待在屋檐下门廊旁或露天桌旁边
    const ox = s.x + s.nx * 0.65 + s.nz * (idx % 2 === 0 ? 0.85 : -0.85);
    const oz = s.z + s.nz * 0.65 - s.nx * (idx % 2 === 0 ? 0.85 : -0.85);
    const origin = new THREE.Vector2(ox, oz);
    const cat: TownCat = {
      ...parts,
      homeKey: home.key,
      pos: new THREE.Vector3(ox, heightAt(ox, oz), oz),
      target: origin.clone(),
      origin,
      heading: Math.atan2(s.nx, s.nz),
      state: idx % 2 === 0 ? 'sit' : 'sleep',
      timer: this.rng.range(4, 9),
      phase: this.rng.range(0, Math.PI * 2),
    };
    cat.root.position.copy(cat.pos);
    cat.root.rotation.y = cat.heading;
    return cat;
  }

  private updateCats(dt: number): void {
    for (const c of this.cats) {
      c.phase += dt * 3.2;
      c.timer -= dt;

      if (c.state === 'poked') {
        const jump = Math.max(0, Math.sin(c.phase * 3.5)) * 0.18;
        c.bodyPivot.position.y = jump;
        c.tailPivot.rotation.z = Math.sin(c.phase * 6) * 0.55;
        c.heart.position.y = 0.46 + Math.sin(c.phase * 2) * 0.03;
        c.heart.rotation.y += dt * 2.5;
        if (c.timer <= 0) {
          c.heart.visible = false;
          c.bodyPivot.position.y = 0;
          c.state = 'sit';
          c.timer = 6;
        }
        continue;
      }

      if (c.state === 'walk') {
        const dx = c.target.x - c.pos.x;
        const dz = c.target.y - c.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.08 || c.timer <= 0) {
          c.state = this.rng.chance(0.5) ? 'sit' : 'sleep';
          c.timer = this.rng.range(5, 11);
          c.bodyPivot.position.y = 0;
        } else {
          const spd = 0.55;
          c.pos.x += (dx / d) * spd * dt;
          c.pos.z += (dz / d) * spd * dt;
          c.pos.y = heightAt(c.pos.x, c.pos.z) + 0.02;
          c.heading = Math.atan2(dx, dz);
          c.root.position.copy(c.pos);
          c.root.rotation.y = c.heading;
          c.bodyPivot.position.y = Math.abs(Math.sin(c.phase * 2.4)) * 0.025;
          c.tailPivot.rotation.z = Math.sin(c.phase * 2.4) * 0.35;
        }
      } else {
        // 晒太阳打盹或乖巧蹲坐摇尾巴
        c.bodyPivot.scale.y = c.state === 'sleep' ? 0.72 + Math.sin(c.phase * 0.8) * 0.04 : 1.0;
        c.headPivot.rotation.y = c.state === 'sit' ? Math.sin(c.phase * 0.6) * 0.35 : 0;
        c.tailPivot.rotation.z = Math.sin(c.phase * (c.state === 'sit' ? 1.8 : 0.7)) * 0.4;
        if (c.timer <= 0) {
          if (this.weather === 'rain') {
            // 下雨天猫咪乖乖躲在屋檐下不乱跑
            c.state = 'sleep';
            c.timer = 8;
          } else if (this.rng.chance(0.45)) {
            c.state = 'walk';
            c.timer = 4.5;
            c.bodyPivot.scale.y = 1.0;
            // v1.4 猫咪有 42% 概率主动凑到正在钓鱼或野餐的居民身旁蹭脚陪伴！
            const cozyVillagers = this.villagers.filter(
              (v) => v.state === 'at_goal' && (v.goal?.kind === 'fishing' || v.goal?.kind === 'picnic' || v.goal?.kind === 'gardening'),
            );
            let pickedCozy = false;
            if (cozyVillagers.length > 0 && this.rng.chance(0.42)) {
              const tv = this.rng.pick(cozyVillagers);
              const tx = tv.pos.x + this.rng.range(-0.7, 0.7);
              const tz = tv.pos.z + this.rng.range(-0.7, 0.7);
              if (Math.hypot(tx - c.pos.x, tz - c.pos.z) < 7.5 && heightAt(tx, tz) >= 0.48) {
                c.target.set(tx, tz);
                pickedCozy = true;
              }
            }
            if (!pickedCozy) {
              const a = this.rng.range(0, Math.PI * 2);
              const r = this.rng.range(0.4, 1.35);
              const tx = c.origin.x + Math.cos(a) * r;
              const tz = c.origin.y + Math.sin(a) * r;
              if (heightAt(tx, tz) >= 0.48) c.target.set(tx, tz);
            }
          } else {
            c.state = c.state === 'sit' ? 'sleep' : 'sit';
            c.timer = this.rng.range(5, 10);
          }
        }
      }
    }
  }

  private pickDogCell(currV: number, prevV: number): number {
    const c = GRID.cell(currV);
    const roadNbrs = c.nbr.filter((w) => w >= 0 && this.walkSet.has(w));
    if (roadNbrs.length) {
      const fwd = roadNbrs.filter((w) => w !== prevV);
      return fwd.length ? this.rng.pick(fwd) : roadNbrs[0];
    }
    const grassNbrs = c.nbr.filter((w) => w >= 0 && !this.town.stacks.has(w) && heightAt(GRID.cell(w).x, GRID.cell(w).z) >= 0.5);
    if (grassNbrs.length) {
      const fwd = grassNbrs.filter((w) => w !== prevV);
      return fwd.length ? this.rng.pick(fwd) : grassNbrs[0];
    }
    return currV;
  }

  private setupDogSegment(d: TownDog): void {
    const cCurr = GRID.cell(d.currV);
    const cPrev = d.prevV >= 0 ? GRID.cell(d.prevV) : cCurr;
    const cNext = d.nextV >= 0 ? GRID.cell(d.nextV) : cCurr;
    d.p0.set((cPrev.x + cCurr.x) / 2, (cPrev.z + cCurr.z) / 2);
    d.p1.set(cCurr.x, cCurr.z);
    d.p2.set((cNext.x + cCurr.x) / 2, (cNext.z + cCurr.z) / 2);
    d.segLen = Math.max(0.5, d.p0.distanceTo(d.p1) + d.p1.distanceTo(d.p2));
    d.t = 0;
  }

  private spawnDog(idx: number, houses: TownHouse[]): TownDog | null {
    const h = houses[idx % houses.length];
    const { cellV } = this.getHomeDoorPoints(h);
    const startV = this.walkCells.length ? this.walkCells[idx % this.walkCells.length] : cellV;
    if (startV < 0) return null;
    const parts = createDogMesh(idx);
    const nextV = this.pickDogCell(startV, -1);
    const dog: TownDog = {
      ...parts,
      currV: startV,
      prevV: nextV,
      nextV,
      p0: new THREE.Vector2(),
      p1: new THREE.Vector2(),
      p2: new THREE.Vector2(),
      t: 0,
      segLen: 3,
      speed: 1.45,
      heading: 0,
      phase: this.rng.range(0, Math.PI * 2),
      pokeTimer: 0,
      pos: new THREE.Vector3(),
    };
    dog.nextV = this.pickDogCell(startV, dog.prevV);
    this.setupDogSegment(dog);
    return dog;
  }

  private updateDogs(dt: number): void {
    for (const d of this.dogs) {
      d.phase += dt * 9.5;
      if (d.pokeTimer > 0) {
        d.pokeTimer -= dt;
        d.bodyPivot.position.y = Math.abs(Math.sin(d.phase * 1.4)) * 0.14;
        d.root.rotation.y += dt * 8.5;
        d.tailPivot.rotation.z = Math.sin(d.phase * 3) * 0.6;
        d.heart.position.y = 0.5 + Math.sin(d.phase) * 0.03;
        if (d.pokeTimer <= 0) {
          d.heart.visible = false;
          d.bodyPivot.position.y = 0;
        }
        continue;
      }

      d.t += (d.speed * dt) / d.segLen;
      if (d.t >= 1) {
        d.prevV = d.currV;
        d.currV = d.nextV;
        d.nextV = this.pickDogCell(d.currV, d.prevV);
        this.setupDogSegment(d);
      }
      evalQuadBezier(d.p0, d.p1, d.p2, d.t, _v2A, _v2B);
      const x = _v2A.x;
      const z = _v2A.y;
      const y = heightAt(x, z) + 0.03;
      d.pos.set(x, y, z);
      d.heading = Math.atan2(_v2B.x, _v2B.y);
      d.root.position.set(x, y, z);
      d.root.rotation.y = d.heading;

      const swing = Math.sin(d.phase) * 0.55;
      d.bodyPivot.position.y = Math.abs(Math.sin(d.phase)) * 0.032;
      d.tailPivot.rotation.z = Math.sin(d.phase * 1.8) * 0.45;
      d.legs[0].rotation.x = swing;
      d.legs[1].rotation.x = -swing;
      d.legs[2].rotation.x = -swing;
      d.legs[3].rotation.x = swing;
    }
  }

  private spawnDuckFamily(pondId: number, cx: number, cz: number, rx: number, rz: number, level: number): DuckFamily {
    const root = new THREE.Group();
    root.name = 'duck-family';
    const mama = createDuckUnit(true);
    const ducklings = [createDuckUnit(false), createDuckUnit(false)];
    const heart = makeHeartMesh(0.38);
    mama.add(heart);
    root.add(mama, ...ducklings);
    return {
      pondId,
      root,
      mama,
      ducklings,
      heart,
      cx,
      cz,
      rx,
      rz,
      level,
      angle: this.rng.range(0, Math.PI * 2),
      speed: 0.52,
      pokeTimer: 0,
      trail: [],
      pos: new THREE.Vector3(cx, level, cz),
    };
  }

  private updateDucks(dt: number): void {
    for (const df of this.ducks) {
      const boost = df.pokeTimer > 0 ? 2.4 : 1.0;
      if (df.pokeTimer > 0) {
        df.pokeTimer -= dt;
        if (df.pokeTimer <= 0) df.heart.visible = false;
      }
      df.angle += dt * df.speed * boost;
      const a = df.angle;
      const x = df.cx + Math.cos(a) * df.rx * 0.72;
      const z = df.cz + Math.sin(a * 2) * df.rz * 0.48;
      const dx = -Math.sin(a) * df.rx * 0.72;
      const dz = Math.cos(a * 2) * 2 * df.rz * 0.48;
      const rot = Math.atan2(dx, dz);
      const bob = df.pokeTimer > 0 ? Math.abs(Math.sin(a * 12)) * 0.06 : Math.sin(a * 4) * 0.012;

      df.pos.set(x, df.level + 0.02, z);
      df.mama.position.set(x, df.level + 0.02 + bob, z);
      df.mama.rotation.y = rot;

      df.trail.unshift({ x, z, rot });
      if (df.trail.length > 40) df.trail.pop();

      df.ducklings.forEach((dk, i) => {
        const sample = df.trail[Math.min(df.trail.length - 1, (i + 1) * 12)] ?? { x, z, rot };
        dk.position.set(sample.x, df.level + 0.015 + Math.sin(a * 5 + i) * 0.01, sample.z);
        dk.rotation.y = sample.rot;
      });
    }
  }

  private spawnHomeResident(
    homeKey: string,
    spotKind: 'balcony' | 'porch',
    x: number,
    y: number,
    z: number,
    rotY: number,
    idx: number,
  ): HomeResident {
    const looks: PersonLook[] = [
      { hatColor: '#f5e1b8', hatStyle: 'straw', hairColor: '#6b422b', outfitColor: '#e88b78', accentColor: '#fff8ee' },
      { hatColor: null, hatStyle: 'bun', hairColor: '#4c3226', outfitColor: '#88c2b2', accentColor: '#fffaf0' },
      { hatColor: '#6f8ea8', hatStyle: 'beret', hairColor: '#3d2b22', outfitColor: '#f2c879', accentColor: '#fff6e8' },
      { hatColor: null, hatStyle: 'cap', hairColor: '#d8cfc4', outfitColor: '#7a9ab8', accentColor: '#f6efe2' },
    ];
    const activities: ('coffee' | 'flowers' | 'book' | 'view')[] = ['coffee', 'flowers', 'book', 'view'];
    const activity = activities[idx % activities.length];
    const rig = createPersonRig(looks[idx % looks.length]);
    if (activity === 'coffee') rig.heldMeshes.cup.visible = true;
    else if (activity === 'flowers') rig.heldMeshes.bouquet.visible = true;
    else if (activity === 'book') rig.heldMeshes.book.visible = true;

    const root = new THREE.Group();
    root.name = `home-resident-${idx}`;
    const heart = makeHeartMesh(0.76);
    root.add(rig.group, heart);
    root.position.set(x, y, z);
    root.rotation.y = rotY;

    return {
      homeKey,
      spotKind,
      activity,
      root,
      rig,
      heart,
      pos: new THREE.Vector3(x, y, z),
      baseRotY: rotY,
      phase: idx * 1.7,
      pokeTimer: 0,
      waveTimer: 0,
    };
  }

  private spawnSeagull(anchor: THREE.Vector2, idx: number): TownSeagull {
    const parts = createSeagullMesh();
    const state = idx % 2 === 0 ? 'fly' : 'perch';
    const alt = this.rng.range(3.2, 6.2);
    const radius = this.rng.range(3.0, 6.5);
    const angle = this.rng.range(0, Math.PI * 2);
    const gy = Math.max(0.2, heightAt(anchor.x, anchor.y) + 0.04);
    const pos =
      state === 'fly'
        ? new THREE.Vector3(anchor.x + Math.cos(angle) * radius, gy + alt, anchor.y + Math.sin(angle) * radius)
        : new THREE.Vector3(anchor.x, gy, anchor.y);
    parts.root.position.copy(pos);
    return {
      ...parts,
      anchor: anchor.clone(),
      pos,
      angle,
      radius,
      alt,
      speed: this.rng.range(0.55, 0.82),
      state,
      timer: this.rng.range(7, 15),
      phase: this.rng.range(0, Math.PI * 2),
      pokeTimer: 0,
    };
  }

  private updateSeagulls(dt: number, camPos?: THREE.Vector3): void {
    for (const g of this.gulls) {
      g.phase += dt * 5.2;
      g.timer -= dt;
      if (g.pokeTimer > 0) {
        g.pokeTimer -= dt;
        g.heart.position.y = 0.45 + Math.sin(g.phase * 1.4) * 0.04;
        g.heart.rotation.y += dt * 2.6;
        if (g.pokeTimer <= 0) g.heart.visible = false;
      }
      const far = camPos ? camPos.distanceToSquared(g.pos) > 2100 : false;
      if (g.state === 'fly') {
        g.angle += dt * g.speed * (g.pokeTimer > 0 ? 1.7 : 1.0);
        const x = g.anchor.x + Math.cos(g.angle) * g.radius;
        const z = g.anchor.y + Math.sin(g.angle) * g.radius;
        const y = Math.max(2.6, heightAt(g.anchor.x, g.anchor.y) + g.alt + Math.sin(g.phase * 0.35) * 0.45);
        const dx = -Math.sin(g.angle);
        const dz = Math.cos(g.angle);
        g.pos.set(x, y, z);
        g.root.position.copy(g.pos);
        g.root.rotation.y = Math.atan2(dx, dz);
        if (!far) {
          const flap = Math.sin(g.phase * (g.pokeTimer > 0 ? 2.2 : 1.25)) * 0.48;
          g.leftWing.rotation.z = flap;
          g.rightWing.rotation.z = -flap;
          g.bodyPivot.rotation.z = -0.18;
        }
        if (g.timer <= 0 && this.weather !== 'rain') {
          g.state = 'perch';
          g.timer = this.rng.range(5, 10);
          g.pos.set(g.anchor.x, Math.max(0.2, heightAt(g.anchor.x, g.anchor.y) + 0.03), g.anchor.y);
          g.root.position.copy(g.pos);
        }
      } else {
        if (!far) {
          g.leftWing.rotation.z = g.pokeTimer > 0 ? Math.sin(g.phase * 3.0) * 0.55 : -0.45;
          g.rightWing.rotation.z = g.pokeTimer > 0 ? -Math.sin(g.phase * 3.0) * 0.55 : 0.45;
          g.bodyPivot.rotation.z = 0;
          g.bodyPivot.position.y = g.pokeTimer > 0 ? Math.abs(Math.sin(g.phase * 2.5)) * 0.15 : 0;
          g.bodyPivot.rotation.x = Math.sin(g.phase * 0.5) > 0.7 ? 0.25 : 0;
        }
        if (g.timer <= 0 || this.weather === 'rain') {
          g.state = 'fly';
          g.timer = this.rng.range(9, 18);
          g.bodyPivot.position.y = 0;
          g.bodyPivot.rotation.x = 0;
        }
      }
    }
  }

  private spawnRabbit(origin: THREE.Vector2, idx: number): MeadowRabbit {
    const parts = createRabbitMesh(idx);
    const pos = new THREE.Vector3(origin.x, heightAt(origin.x, origin.y) + 0.02, origin.y);
    parts.root.position.copy(pos);
    return {
      ...parts,
      origin: origin.clone(),
      target: origin.clone(),
      pos,
      heading: this.rng.range(0, Math.PI * 2),
      state: 'idle',
      timer: this.rng.range(2, 6),
      phase: this.rng.range(0, Math.PI * 2),
    };
  }

  private updateRabbits(dt: number, camPos?: THREE.Vector3): void {
    for (const r of this.rabbits) {
      r.phase += dt * 4.2;
      r.timer -= dt;
      const far = camPos ? camPos.distanceToSquared(r.pos) > 2100 : false;
      if (r.state === 'poked') {
        r.bodyPivot.position.y = Math.abs(Math.sin(r.phase * 2.6)) * 0.2;
        r.earL.rotation.z = 0.2 + Math.sin(r.phase * 4) * 0.25;
        r.earR.rotation.z = -0.2 - Math.sin(r.phase * 4) * 0.25;
        r.heart.position.y = 0.48 + Math.sin(r.phase * 1.5) * 0.035;
        r.heart.rotation.y += dt * 2.5;
        if (r.timer <= 0) {
          r.heart.visible = false;
          r.bodyPivot.position.y = 0;
          r.state = 'idle';
          r.timer = 4.5;
        }
        continue;
      }
      if (r.state === 'hop') {
        const dx = r.target.x - r.pos.x;
        const dz = r.target.y - r.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.08 || r.timer <= 0) {
          r.state = 'idle';
          r.timer = this.rng.range(3.5, 8.0);
          r.bodyPivot.position.y = 0;
        } else {
          const spd = 0.85;
          r.pos.x += (dx / d) * spd * dt;
          r.pos.z += (dz / d) * spd * dt;
          r.pos.y = heightAt(r.pos.x, r.pos.z) + 0.02;
          r.heading = Math.atan2(dx, dz);
          r.root.position.copy(r.pos);
          r.root.rotation.y = r.heading;
          if (!far) {
            r.bodyPivot.position.y = Math.abs(Math.sin(r.phase * 2.2)) * 0.14;
            r.earL.rotation.z = 0.42 + Math.sin(r.phase * 2.2) * 0.18;
            r.earR.rotation.z = -0.42 - Math.sin(r.phase * 2.2) * 0.18;
          }
        }
      } else {
        if (!far) {
          r.bodyPivot.position.y = 0;
          r.earL.rotation.z = 0.42 + Math.sin(r.phase * 0.8) * 0.08;
          r.earR.rotation.z = -0.42 - Math.sin(r.phase * 0.8) * 0.08;
        }
        if (r.timer <= 0) {
          const a = this.rng.range(0, Math.PI * 2);
          const rad = this.rng.range(0.5, 1.8);
          const tx = r.origin.x + Math.cos(a) * rad;
          const tz = r.origin.y + Math.sin(a) * rad;
          const tv = GRID.at(tx, tz);
          if (tv >= 0 && !land.water.has(tv) && heightAt(tx, tz) >= 0.48) {
            r.target.set(tx, tz);
            r.state = 'hop';
            r.timer = 3.5;
          } else {
            r.timer = 3.0;
          }
        }
      }
    }
  }

  private updateHomeResidents(dt: number, nightOn: boolean): void {
    // 早出晚归：深夜或雨天，阳台/门廊上的居家居民自动回屋休息，不淋雨不吹冷风！
    const hideHomeRes = this.weather === 'rain' || this.preset === 'night';
    for (const r of this.homeResidents) {
      r.root.visible = !hideHomeRes;
      if (hideHomeRes) continue;
      r.phase += dt * 2.2;
      r.rig.lantern.visible = nightOn;
      r.rig.scarf.visible = this.season === 'winter';

      if (r.pokeTimer > 0) {
        r.pokeTimer -= dt;
        if (r.pokeTimer <= 0) r.heart.visible = false;
      } else if (r.waveTimer > 0) {
        r.waveTimer -= dt;
        if (r.waveTimer <= 0) r.heart.visible = false;
      } else if (r.spotKind === 'balcony' && this.rng.chance(dt * 0.45)) {
        // 街上有散步居民经过阳台下方时，阳台居民主动探身往下挥手打招呼！
        for (const v of this.villagers) {
          if (v.state === 'indoors' || !v.root.visible) continue;
          const dx = v.pos.x - r.pos.x;
          const dz = v.pos.z - r.pos.z;
          if (dx * dx + dz * dz < 22) {
            r.waveTimer = 2.0;
            r.heart.visible = true;
            break;
          }
        }
      }

      const waving = r.pokeTimer > 0 || r.waveTimer > 0;
      const jump = r.pokeTimer > 0 ? Math.abs(Math.sin(r.phase * 5.2)) * 0.08 : Math.sin(r.phase) * 0.012;
      r.rig.bodyPivot.position.y = jump;
      r.rig.bodyPivot.rotation.z = Math.sin(r.phase * 0.7) * 0.03;
      r.rig.headPivot.rotation.y = waving ? Math.sin(r.phase * 3.5) * 0.25 : Math.sin(r.phase * 0.55) * 0.32;
      r.rig.headPivot.rotation.x = r.spotKind === 'balcony' ? 0.14 : 0.04;

      if (waving) {
        r.rig.rightArm.rotation.x = -2.45;
        r.rig.rightArm.rotation.z = -0.35 + Math.sin(r.phase * 6.5) * 0.35;
        r.rig.leftArm.rotation.x = r.pokeTimer > 0 ? -2.2 : -0.4;
      } else if (r.activity === 'coffee') {
        const sip = Math.max(0, Math.sin(r.phase * 0.65 - 0.5));
        r.rig.rightArm.rotation.x = -0.75 - sip * 0.62;
        r.rig.rightArm.rotation.z = 0;
        r.rig.leftArm.rotation.x = -0.25;
      } else if (r.activity === 'flowers') {
        r.rig.rightArm.rotation.x = -0.68 + Math.sin(r.phase * 1.4) * 0.18;
        r.rig.rightArm.rotation.z = 0;
        r.rig.leftArm.rotation.x = -0.35;
      } else if (r.activity === 'book') {
        r.rig.rightArm.rotation.x = -0.62;
        r.rig.rightArm.rotation.z = 0;
        r.rig.leftArm.rotation.x = -0.58;
      } else {
        r.rig.rightArm.rotation.x = -0.35 + Math.sin(r.phase * 0.8) * 0.12;
        r.rig.rightArm.rotation.z = 0;
        r.rig.leftArm.rotation.x = -0.35 - Math.sin(r.phase * 0.8) * 0.12;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 复古小汽车
  // ---------------------------------------------------------------------------

  private pickNextDriveCell(currV: number, prevV: number, destV = -1): number {
    const c = GRID.cell(currV);
    const nbrs = c.nbr.filter((w) => w >= 0 && this.modernSet.has(w));
    if (!nbrs.length) return currV;
    const forward = nbrs.filter((w) => w !== prevV);
    const pool = forward.length ? forward : nbrs;
    // 车上有乘客且有目标格时，优先沿更靠近目的地的路口行驶！
    if (destV >= 0 && pool.length > 1) {
      const dc = GRID.cell(destV);
      let best = pool[0];
      let bestD2 = Infinity;
      for (const w of pool) {
        const wc = GRID.cell(w);
        const d2 = (wc.x - dc.x) ** 2 + (wc.z - dc.z) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = w;
        }
      }
      return best;
    }
    return this.rng.pick(pool);
  }

  private boardCar(v: Villager, c: Car): void {
    v.ridingCar = c;
    v.state = 'riding_car';
    v.root.visible = false;
    v.chatBubble.visible = false;
    this.setMood(v, null);
    c.passenger = v;
    c.passengerMesh.visible = true;
    c.rideTimer = 0;
    c.destV = v.goal ? this.nearestModernCell(v.goal.spot.x, v.goal.spot.y, 9.5) : -1;
    c.targetLaneOff = 0.54;
    c.parkTimer = 1.1;
    c.parkCooldown = 8;
  }

  private disembarkFromCar(v: Villager, c: Car): void {
    if (c.passenger === v) {
      c.passenger = null;
      c.passengerMesh.visible = false;
      c.destV = -1;
      c.targetLaneOff = 0.54;
      c.parkTimer = 1.1;
      c.parkCooldown = 8;
    }
    v.ridingCar = null;
    // 落到车旁路沿安全位置，接着步行最后几步到目的地
    const rx = Math.cos(c.heading);
    const rz = -Math.sin(c.heading);
    const ex = c.pos.x + rx * 0.85;
    const ez = c.pos.z + rz * 0.85;
    v.pos.set(ex, heightAt(ex, ez) + 0.02, ez);
    v.root.position.copy(v.pos);
    v.root.visible = true;
    v.doorScale = 1.0;
    if (v.goal) {
      const currPt = new THREE.Vector2(ex, ez);
      const startV = GRID.at(ex, ez);
      v.waypoints = this.buildWaypoints(currPt, startV >= 0 ? startV : v.goal.cellV, v.goal.cellV, v.goal.spot, v.laneOff);
      v.wpIndex = 0;
      v.segProgress = 0;
      v.segLen = Math.max(0.25, v.waypoints[0].distanceTo(v.waypoints[1] ?? v.waypoints[0]));
      v.speed = 0.55;
      v.state = 'walking_out';
      this.setMood(v, v.goal.kind === 'interact' ? '✨' : null);
    } else {
      this.startGoingHome(v);
    }
  }

  private setupCarSegment(c: Car): void {
    const cCurr = GRID.cell(c.currV);
    const cPrev = c.prevV >= 0 ? GRID.cell(c.prevV) : cCurr;
    const cNext = c.nextV >= 0 ? GRID.cell(c.nextV) : cCurr;

    const ax = c.prevV >= 0 && c.prevV !== c.currV ? (cPrev.x + cCurr.x) / 2 : cCurr.x;
    const az = c.prevV >= 0 && c.prevV !== c.currV ? (cPrev.z + cCurr.z) / 2 : cCurr.z;
    const bx = c.nextV >= 0 && c.nextV !== c.currV ? (cNext.x + cCurr.x) / 2 : cCurr.x;
    const bz = c.nextV >= 0 && c.nextV !== c.currV ? (cNext.z + cCurr.z) / 2 : cCurr.z;

    let tx = bx - ax;
    let tz = bz - az;
    const tl = Math.hypot(tx, tz);
    if (tl < 0.05) {
      tx = 1;
      tz = 0;
    } else {
      tx /= tl;
      tz /= tl;
    }
    const rx = -tz;
    const rz = tx;
    const off = c.laneOff;

    if (c.prevV === c.nextV && c.prevV !== c.currV) {
      const inDx = cCurr.x - cPrev.x;
      const inDz = cCurr.z - cPrev.z;
      const inL = Math.hypot(inDx, inDz) || 1;
      const ux = inDx / inL;
      const uz = inDz / inL;
      const nrx = -uz;
      const nrz = ux;
      c.p0.set(ax + nrx * off, az + nrz * off);
      c.p1.set(cCurr.x + ux * 0.48, cCurr.z + uz * 0.48);
      c.p2.set(ax - nrx * off, az - nrz * off);
    } else {
      c.p0.set(ax + rx * off, az + rz * off);
      c.p1.set(cCurr.x + rx * off, cCurr.z + rz * off);
      c.p2.set(bx + rx * off, bz + rz * off);
    }

    c.segLen = Math.max(0.5, c.p0.distanceTo(c.p1) + c.p1.distanceTo(c.p2));
    c.t = 0;
  }

  private spawnCar(idx: number): Car | null {
    if (this.modernCells.length < 4) return null;
    const startV = this.modernCells[(idx * 5) % this.modernCells.length];
    const nextV = this.pickNextDriveCell(startV, -1);
    const style = CAR_STYLES[idx % CAR_STYLES.length];
    const parts = createCarMesh(style);
    const maxSpeed = this.rng.range(2.8, 3.4);
    const car: Car = {
      styleName: style.name,
      ...parts,
      passenger: null,
      destV: -1,
      rideTimer: 0,
      currV: startV,
      prevV: nextV,
      nextV,
      p0: new THREE.Vector2(),
      p1: new THREE.Vector2(),
      p2: new THREE.Vector2(),
      t: 0,
      segLen: 4,
      speed: maxSpeed * 0.6,
      maxSpeed,
      laneOff: 0.36,
      targetLaneOff: 0.36,
      parkTimer: 0,
      parkCooldown: 4,
      pokeTimer: 0,
      heading: 0,
      pitch: 0,
      pos: new THREE.Vector3(),
      seed: this.rng.range(0, 100),
    };
    car.nextV = this.pickNextDriveCell(startV, car.prevV);
    this.setupCarSegment(car);
    car.t = (idx * 0.41) % 0.85;
    this.placeCar(car, 0, 0);
    return car;
  }

  private placeCar(c: Car, dt: number, accel: number): void {
    evalQuadBezier(c.p0, c.p1, c.p2, c.t, _v2A, _v2B);
    const x = _v2A.x;
    const z = _v2A.y;
    const y = roadSurfaceY(x, z) + 0.065;
    c.pos.set(x, y, z);

    const targetHeading = Math.atan2(_v2B.x, _v2B.y);
    let dh = targetHeading - c.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    c.heading += dh * Math.min(1, dt * 10 || 1);

    normalAt(x, z, _norm);
    _zAxis.set(Math.sin(c.heading), 0, Math.cos(c.heading));
    _xAxis.crossVectors(_norm, _zAxis).normalize();
    _zAxis.crossVectors(_xAxis, _norm).normalize();
    _yAxis.copy(_norm);
    _mat.makeBasis(_xAxis, _yAxis, _zAxis);
    _quat.setFromRotationMatrix(_mat);

    c.root.position.set(x, y, z);
    c.root.quaternion.copy(_quat);

    const steer = THREE.MathUtils.clamp(dh * 2.2, -0.48, 0.48);
    c.frontLeftPivot.rotation.y = steer;
    c.frontRightPivot.rotation.y = steer;

    const wantPitch = THREE.MathUtils.clamp(-accel * 0.025, -0.045, 0.055);
    c.pitch += (wantPitch - c.pitch) * Math.min(1, dt * 10 || 1);
    const pokeBounce = c.pokeTimer > 0 ? Math.abs(Math.sin(c.pokeTimer * 18)) * 0.07 : 0;
    const rumble = c.speed < 0.08 ? 0 : Math.sin(U.uTime.value * 18 + c.seed) * 0.0045;
    c.chassis.position.y = rumble + pokeBounce;
    c.chassis.rotation.x = c.pitch;
    c.chassis.rotation.z = -dh * 0.28;

    const wheelSpin = (dt * c.speed) / 0.105;
    for (const w of c.wheels) w.rotation.x += wheelSpin;
  }

  private pickNextRailCell(currV: number, prevV: number): number {
    const cell = GRID.cell(currV);
    const fwd: number[] = [];
    let back = -1;
    for (const w of cell.nbr) {
      if (w < 0 || !this.railSet.has(w)) continue;
      if (w === prevV) back = w;
      else fwd.push(w);
    }
    if (fwd.length) return this.rng.pick(fwd);
    return back >= 0 ? back : currV;
  }

  private setupTramSegment(tr: Tram): void {
    const c = GRID.cell(tr.currV);
    const p = tr.prevV >= 0 && tr.prevV !== tr.currV ? GRID.cell(tr.prevV) : null;
    const n = tr.nextV >= 0 && tr.nextV !== tr.currV ? GRID.cell(tr.nextV) : null;
    if (p) tr.p0.set((c.x + p.x) * 0.5, (c.z + p.z) * 0.5);
    else tr.p0.set(c.x, c.z);
    tr.p1.set(c.x, c.z);
    if (n) tr.p2.set((c.x + n.x) * 0.5, (c.z + n.z) * 0.5);
    else tr.p2.set(c.x, c.z);
    const len = tr.p0.distanceTo(tr.p1) + tr.p1.distanceTo(tr.p2);
    tr.segLen = Math.max(0.6, len);
    tr.t = 0;
  }

  private spawnTramOnComponent(
    idx: number,
    componentId: number,
    comp: number[],
    loopOrder: number[] | null,
    loopStartIdx: number,
  ): Tram | null {
    if (comp.length < 3) return null;
    const style = TRAM_STYLES[idx % TRAM_STYLES.length];
    const parts = createTramMesh(style);
    const maxSpeed = 2.35;
    let startV: number;
    let prevV: number;
    let nextV: number;
    if (loopOrder && loopOrder.length >= 4) {
      const n = loopOrder.length;
      const i0 = ((loopStartIdx % n) + n) % n;
      startV = loopOrder[i0];
      prevV = loopOrder[(i0 - 1 + n) % n];
      nextV = loopOrder[(i0 + 1) % n];
    } else {
      startV = comp[0];
      const firstNbr = this.pickNextRailCell(startV, -1);
      prevV = firstNbr;
      nextV = this.pickNextRailCell(startV, prevV);
    }
    const tram: Tram = {
      styleName: style.name,
      ...parts,
      passengers: [],
      componentId,
      loopOrder,
      loopIdx: loopOrder ? ((loopStartIdx % loopOrder.length) + loopOrder.length) % loopOrder.length : 0,
      currV: startV,
      prevV,
      nextV,
      p0: new THREE.Vector2(),
      p1: new THREE.Vector2(),
      p2: new THREE.Vector2(),
      t: 0,
      segLen: 4,
      speed: maxSpeed * 0.5,
      maxSpeed,
      waitTimer: 0,
      stationCooldown: 0,
      stuckTimer: 0,
      pokeTimer: 0,
      heading: 0,
      pos: new THREE.Vector3(),
      seed: this.rng.range(0, 100),
    };
    this.setupTramSegment(tram);
    tram.t = 0.25;
    this.placeTram(tram, 0);
    return tram;
  }

  private boardTram(v: Villager, tr: Tram): void {
    if (tr.passengers.length >= 3) return;
    this.releaseSlot(v);
    v.ridingTram = tr;
    v.state = 'riding_tram';
    v.rideTimer = 0;
    v.rideStopsLeft = this.stations.length >= 2 ? 1 : 2;
    v.root.visible = false;
    v.chatBubble.visible = false;
    this.setMood(v, null);
    tr.passengers.push(v);
    this.syncTramPassengerMeshes(tr);
  }

  private disembarkFromTram(v: Villager, tr: Tram, exitSpot?: THREE.Vector2): void {
    const idx = tr.passengers.indexOf(v);
    if (idx >= 0) tr.passengers.splice(idx, 1);
    this.syncTramPassengerMeshes(tr);
    v.ridingTram = null;

    let ex = tr.pos.x;
    let ez = tr.pos.z;
    if (exitSpot && heightAt(exitSpot.x, exitSpot.y) >= 0.42) {
      ex = exitSpot.x;
      ez = exitSpot.y;
    } else {
      // 找铁轨旁最近的陆地安全下车点
      const rx = Math.cos(tr.heading);
      const rz = -Math.sin(tr.heading);
      for (const side of [1, -1]) {
        const tx = tr.pos.x + rx * side * 1.45;
        const tz = tr.pos.z + rz * side * 1.45;
        if (heightAt(tx, tz) >= 0.42) {
          ex = tx;
          ez = tz;
          break;
        }
      }
    }
    v.pos.set(ex, heightAt(ex, ez) + 0.02, ez);
    v.root.position.copy(v.pos);
    v.root.visible = true;
    v.doorScale = 1.0;
    // 下电车后：优先就近逛一座地标/商店，或满足地散步回家
    const home = this.town.houses.get(v.homeKey);
    if (home && this.shouldGoOutNow(v.role) && this.rng.chance(0.55)) {
      const nextGoal = this.pickGoalFor(v, home);
      if (nextGoal && nextGoal.slot?.kind !== 'station') {
        if (nextGoal.slot) nextGoal.slot.occupant = v.id;
        if (nextGoal.onsenSpot) nextGoal.onsenSpot.occupant = v.id;
        v.goal = nextGoal;
        const currPt = new THREE.Vector2(ex, ez);
        const startV = GRID.at(ex, ez);
        v.waypoints = this.buildWaypoints(currPt, startV >= 0 ? startV : nextGoal.cellV, nextGoal.cellV, nextGoal.spot, v.laneOff);
        v.wpIndex = 0;
        v.segProgress = 0;
        v.segLen = Math.max(0.25, v.waypoints[0].distanceTo(v.waypoints[1] ?? v.waypoints[0]));
        v.speed = 0.55;
        v.state = 'walking_out';
        this.setMood(v, '✨');
        return;
      }
    }
    this.startGoingHome(v);
  }

  private placeTram(tr: Tram, dt: number): void {
    evalQuadBezier(tr.p0, tr.p1, tr.p2, tr.t, _v2A, _v2B);
    const x = _v2A.x;
    const z = _v2A.y;
    const y = Math.max(roadSurfaceY(x, z) + 0.145, 0.355);
    tr.pos.set(x, y, z);

    const targetHeading = Math.atan2(_v2B.x, _v2B.y);
    let dh = targetHeading - tr.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    tr.heading += dh * Math.min(1, dt * 8 || 1);

    const fx = Math.sin(tr.heading);
    const fz = Math.cos(tr.heading);
    const yAhead = Math.max(roadSurfaceY(x + fx * 0.65, z + fz * 0.65) + 0.145, 0.355);
    const yBehind = Math.max(roadSurfaceY(x - fx * 0.65, z - fz * 0.65) + 0.145, 0.355);
    const pitch = -Math.atan2(yAhead - yBehind, 1.3);

    tr.root.position.set(x, y, z);
    tr.root.rotation.order = 'YXZ';
    tr.root.rotation.set(pitch, tr.heading, 0);

    const pokeBounce = tr.pokeTimer > 0 ? Math.abs(Math.sin(tr.pokeTimer * 16)) * 0.08 : 0;
    const sway = tr.speed < 0.05 ? 0 : Math.sin(U.uTime.value * 7.5 + tr.seed) * 0.022;
    tr.chassis.position.y = pokeBounce;
    tr.chassis.rotation.z = sway;

    const wheelSpin = (dt * tr.speed) / 0.11;
    for (const w of tr.wheels) w.rotation.x += wheelSpin;
  }

  // ---------------------------------------------------------------------------
  // 「戳一戳」指尖互动检测（返回被戳中时的暖心提示文案，未命中返回 null）
  // ---------------------------------------------------------------------------
  poke(ray: THREE.Ray): string | null {
    let bestDist = Infinity;
    let action: (() => string) | null = null;

    const checkPoint = (p: THREE.Vector3, radius: number, fn: () => string) => {
      const distToRay = ray.distanceToPoint(p);
      if (distToRay <= radius) {
        const d = ray.origin.distanceTo(p);
        if (d < bestDist) {
          bestDist = d;
          action = fn;
        }
      }
    };

    // 1. 居民（店长 / 老人 / 母子 / 情侣 — 含游乐设施与公园互动专属暖心台词！）
    for (const v of this.villagers) {
      if (v.state === 'indoors' || !v.root.visible) continue;
      const center = v.pos.clone().add(new THREE.Vector3(0, 0.42, 0));
      checkPoint(center, 0.62, () => {
        if (v.state !== 'poked') v.prevState = v.state;
        v.state = 'poked';
        v.timer = v.activeSlot ? Math.max(v.timer, 2.2) : 2.2;
        v.chatBubble.visible = true;
        if (v.activeOnsen) {
          sound.playPokeOnsen();
          return '♨️ 泡在秘境温泉里的居民舒舒服服地叹了口气：「顶着热毛巾泡汤看海风，全身都暖呼呼的~」';
        }
        sound.playPokeVillager(v.role === 'mother_child');
        if (v.prevState === 'waiting_car') {
          return '🚕 站在路边招手的居民笑起来：「正准备打辆复古小汽车去岛的另一边逛逛呢！」';
        }
        if (v.activeSlot) {
          const k = v.activeSlot.kind;
          if (k === 'balloon') return '🎈 热气球上的居民朝下方兴奋招手：「哇！从半空俯瞰整座浮岛，简直像会动的童话绘本呀！」';
          if (k === 'carousel') return '🎠 骑在小木马上的居民笑眯眯地挥手：「旋转木马转起来啦～感觉所有烦恼都飞走了！」';
          if (k === 'ferris') return '🎡 坐在摩天轮吊厢里的居民透过窗框朝你招手：「升到最高处时，整片海湾都在脚下闪闪发光呀！」';
          if (k === 'swing') return '🌸 花藤秋千上的居民晃着双脚笑起来：「再荡高一点点～微风里全是玫瑰和紫藤的香气！」';
          if (k === 'swan_boat') return '🦢 天鹅船里的居民开心地拍拍水面：「划着天鹅船在湖里漂着，真想把午后藏进玻璃瓶里~」';
          if (k === 'picnic') return '🧺 野餐垫上的居民举起红茶杯：「草莓奶油蛋糕刚切好，要不要一起坐下来晒晒太阳呀？」';
          if (k === 'beach_chair') return '🏖️ 沙滩遮阳伞下的居民戴着草帽微笑：「听着浪花声喝冰饮，这才是海岛假日呀~」';
          if (k === 'vending') return '🥤 贩卖机前的居民晃了晃手里冰镇汽水：「叮咚！掉出来一罐海盐白桃苏打，超解暑！」';
          if (k === 'station') return '🚉 坐在候车亭长椅上的居民望向铁轨：「正在等下一班海边小电车进站，叮当声快来了吧~」';
          if (k === 'ema') return '🎐 绘马架前的居民双手合十微笑：「刚挂上一块木牌，愿小岛四季常晴，大家永远平安开心~」';
          if (k === 'windmill') return '🌬️ 荷兰大风车下的居民举起拍立得：「咔嚓！木格风帆配海风，这一张肯定超好看！」';
          if (k === 'pagoda') return '🏯 中式古塔前的居民仰头赞叹：「五层青黛琉璃飞檐配红墙宫灯，怎么看都好雅致呀~」';
          if (k === 'observatory') return '🔭 星海天文台前的居民满眼星星：「纯白穹顶正对着银河呢，今晚说不定能看见流星雨✨」';
          if (k === 'xmas_tree') return '🎄 初雪圣诞树下的居民开心转圈：「满树暖金灯串配飘雪，树下的礼盒好想拆开看看呀❄️」';
          if (k === 'star_tree') return '✨ 星海神树下的居民轻声许愿：「星尘顺着银白枝桠飘下来，感觉整个小岛都在发光呢~」';
          if (k === 'torii') return '⛩️ 水中鸟居旁的居民举起相机：「朱红大鸟居倒映在水面上，像走进宫岛童话里一样！」';
          if (k === 'pavilion') return '🏮 湖心小亭里的居民端起热茶：「坐在水亭里吹风赏湖，看小鸭子游来游去太惬意啦~」';
          if (k === 'lotus') return '🪷 许愿河灯旁的居民微微一笑：「每一盏莲花灯里都藏着一个温柔的小心愿呢~」';
          if (k === 'campfire') return '⛺ 篝火旁的居民递过来一串棉花糖：「烤得外脆里嫩的棉花糖，趁热分你一颗！」';
          if (k === 'fountain') return '⛲ 喷泉边的居民双手合十微笑：「刚才投了一枚许愿币，希望这座小岛永远晴朗温柔~」';
          if (k === 'moon_lamp') return '🌙 月亮花灯下的居民按下快门：「咔嚓！弯月灯光洒在身上太梦幻啦！」';
          return '🌸 公园里的居民捧着小相机笑道：「这里的樱花和花丛怎么拍都好好看呀~」';
        }
        if (this.weather === 'rain' && v.runningInRain) {
          return '「呀，忽然下起太阳雨啦，快跑回家收衣服~」';
        }
        if (v.goal?.kind === 'delivery') {
          return '📦 店长抱着刚出炉的招牌好物快步微笑：「正在给街坊邻居家外送上门，趁热送过去最香啦！」';
        }
        if (v.role === 'artist') {
          return '🎨 写生小画家晃了晃手里的水彩调色盘：「我正在把这座浮岛的阳光、红瓦屋和海风画进水彩本里呢！」';
        }
        if (v.role === 'postman') {
          return '📮 慢邮小信差扶了扶海蓝邮差帽微笑：「叮咚！包里装满盖着朱红邮戳的明信片和漂流瓶来信，正逐户派送中✉️」';
        }
        if (v.role === 'traveler') {
          return '📷 旅拍游客举起挂在胸前的复古相机：「这座海上浮岛太宝藏了！我已经拍满两卷胶片啦！」';
        }
        if (v.role === 'elder') {
          return '白发老人朝你慈祥地招招手：「这海风吹着真舒服，小镇越来越美啦。」';
        }
        if (v.role === 'mother_child') {
          return '小朋友开心地蹦起来挥手：「妈妈刚带我去买了最喜欢的甜点，一会儿还想去坐摩天轮！」';
        }
        if (v.role === 'couple') {
          return '牵手散步的恋人害羞地向你问好：「今天的小镇真是太浪漫啦~ ♥」';
        }
        return '店长热情地向你挥手吆喝：「欢迎来小店坐坐，今天刚上了新鲜出炉的招牌好物哦~」';
      });
    }

    // 1b. 居民楼阳台与门廊上的居家居民
    for (const r of this.homeResidents) {
      if (!r.root.visible) continue;
      const center = r.pos.clone().add(new THREE.Vector3(0, 0.36, 0));
      checkPoint(center, 0.58, () => {
        r.pokeTimer = 2.2;
        r.heart.visible = true;
        sound.playPokeVillager(false);
        if (r.activity === 'coffee') {
          return '二楼阳台的住户端着热咖啡朝你举杯：「早安呀！从自家阳台看出去的小镇风景绝美~」';
        }
        if (r.activity === 'flowers') {
          return '阳台上的住户正打理花箱，笑着向你招手：「今天阳光好，刚在栏杆上晒了蓬松的花被子呢！」';
        }
        if (r.activity === 'book') {
          return '捧着绘本的住户抬起头朝你温柔微笑：「海风配好书，住在浮岛上太幸福啦~」';
        }
        return '凭栏吹风的居民开心地探身向你挥手：「嗨！快来看我家的阳光小阳台~」';
      });
    }

    // 2. 小猫咪
    for (const c of this.cats) {
      const center = c.pos.clone().add(new THREE.Vector3(0, 0.16, 0));
      checkPoint(center, 0.45, () => {
        c.state = 'poked';
        c.timer = 1.8;
        c.heart.visible = true;
        sound.playPokeCat();
        return `${c.colorName}开心地拱起背蹭了蹭你的指尖：「喵呜~ 呼噜呼噜~」`;
      });
    }

    // 3. 小柴犬
    for (const d of this.dogs) {
      const center = d.pos.clone().add(new THREE.Vector3(0, 0.2, 0));
      checkPoint(center, 0.48, () => {
        d.pokeTimer = 1.8;
        d.heart.visible = true;
        sound.playPokeDog();
        return '小柴犬开心地原地转圈摇尾巴：「汪汪~ 陪我一起玩呀！」';
      });
    }

    // 4. 池塘小黄鸭家族
    for (const df of this.ducks) {
      const center = df.pos.clone().add(new THREE.Vector3(0, 0.15, 0));
      checkPoint(center, 0.65, () => {
        df.pokeTimer = 2.4;
        df.heart.visible = true;
        sound.playPokeDuck();
        return '鸭妈妈带着两只小黄鸭开心地扑腾起水花：「嘎嘎~ 嘎嘎~」';
      });
    }

    // 4b. 海边小白海鸥
    for (const g of this.gulls) {
      const center = g.pos.clone().add(new THREE.Vector3(0, 0.14, 0));
      checkPoint(center, 0.52, () => {
        g.pokeTimer = 2.0;
        g.heart.visible = true;
        sound.playPokeSeagull();
        return '海边小白海鸥扑棱棱拍拍翅膀朝你歪头：「嘎鸥~ 今天的海风咸咸甜甜的！」';
      });
    }

    // 4c. 花海软萌垂耳兔
    for (const rb of this.rabbits) {
      const center = rb.pos.clone().add(new THREE.Vector3(0, 0.16, 0));
      checkPoint(center, 0.48, () => {
        rb.state = 'poked';
        rb.timer = 2.0;
        rb.heart.visible = true;
        sound.playPokeRabbit();
        return `${rb.colorName}竖起长耳朵在花海里蹦跶两圈：「咕叽咕叽~ 这片花瓣好香呀！」`;
      });
    }

    // 5. 复古小汽车（含真实载客播报）
    for (const c of this.cars) {
      const center = c.pos.clone().add(new THREE.Vector3(0, 0.25, 0));
      checkPoint(center, 0.65, () => {
        c.pokeTimer = 1.2;
        c.beamMesh.visible = true;
        sound.playPokeCar();
        if (c.passenger) {
          return `${c.styleName}轻按喇叭向你致意：「嘀嘀~ 正载着打车出游的小镇居民前往目的地呢！」`;
        }
        return `${c.styleName}里的司机礼貌地闪了闪大灯：「嘀嘀~ 祝海岛旅途愉快！」`;
      });
    }

    // 6. 日式复古海边小电车（含真实载客播报 + 复古黄铜电车铃）
    for (const tr of this.trams) {
      const center = tr.pos.clone().add(new THREE.Vector3(0, 0.58, 0));
      checkPoint(center, 1.05, () => {
        tr.pokeTimer = 1.4;
        tr.beamMesh.visible = true;
        sound.playPokeTram();
        const paxN = tr.passengers.length;
        const paxTxt = paxN > 0 ? `车厢里正坐着 ${paxN} 组看海的乘客，下一站停靠海边候车亭！` : '下一站，月光海岸！欢迎在候车亭乘车看海~';
        this.onChirp?.({
          author: tr.styleName,
          avatar: '',
          text: `叮当叮当~ 乘着海风沿着海边铁轨慢慢出发，${paxTxt}`,
          tag: '#海边小电车',
          pos: { x: tr.pos.x, y: tr.pos.y + 0.6, z: tr.pos.z },
        });
        return `叮当叮当~ 「${tr.styleName}」摇着复古铜铃闪了闪车灯：「${paxTxt}」`;
      });
    }

    return action ? (action as () => string)() : null;
  }

  private updateWeatherParticles(dt: number, focus?: THREE.Vector3): void {
    const fx = focus?.x ?? 0;
    const fz = focus?.z ?? 0;

    // 1. 四季与雨天着色器平滑插值（1.4 秒丝滑渐变）
    const kLerp = 1 - Math.exp(-dt * 2.6);
    const wantSpring = this.season === 'spring' ? 1 : 0;
    const wantAutumn = this.season === 'autumn' ? 1 : 0;
    const wantWinter = this.season === 'winter' ? 1 : 0;
    const wantWet = this.weather === 'rain' ? 1 : 0;
    U.uSeasonSpring.value += (wantSpring - U.uSeasonSpring.value) * kLerp;
    U.uSeasonAutumn.value += (wantAutumn - U.uSeasonAutumn.value) * kLerp;
    U.uSeasonWinter.value += (wantWinter - U.uSeasonWinter.value) * kLerp;
    U.uRainWet.value += (wantWet - U.uRainWet.value) * kLerp;

    // 2. 太阳雨跨海七彩彩虹桥平滑显隐
    if (this.rainbowMesh && this.rainbowMat) {
      const targetOp = this.weather === 'rain' ? (1 - U.uNight.value * 0.72) * 0.36 : 0;
      const curOp = this.rainbowMat.uniforms.uOpacity.value as number;
      const nextOp = curOp + (targetOp - curOp) * (1 - Math.exp(-dt * 1.8));
      this.rainbowMat.uniforms.uOpacity.value = nextOp;
      this.rainbowMesh.visible = nextOp > 0.004;
      if (this.rainbowMesh.visible) {
        this.rainbowMesh.position.set(fx - 12, -2, fz - 28);
      }
    }

    // 3. 月夜晴空流星划过天际
    if (this.shootingStar) {
      const st = this.shootingStar;
      const canShoot = (U.uNight.value > 0.45 || this.preset === 'night') && this.weather !== 'rain';
      if (st.active) {
        st.t += dt * 1.55;
        if (st.t >= 1) {
          st.active = false;
          st.group.visible = false;
          st.timer = this.rng.range(3.2, 6.8);
        } else {
          st.group.position.lerpVectors(st.start, st.end, st.t);
          const s = Math.sin(st.t * Math.PI);
          st.group.scale.setScalar(0.6 + s * 0.7);
        }
      } else if (canShoot) {
        st.timer -= dt;
        if (st.timer <= 0) {
          st.active = true;
          st.t = 0;
          const a = this.rng.range(0, Math.PI * 2);
          const r = this.rng.range(24, 38);
          st.start.set(fx + Math.cos(a) * r, this.rng.range(25, 34), fz + Math.sin(a) * r);
          st.end.set(
            st.start.x + this.rng.range(-26, 26),
            st.start.y - this.rng.range(9, 14),
            st.start.z + this.rng.range(-26, 26),
          );
          st.group.position.copy(st.start);
          st.group.lookAt(st.end);
          st.group.visible = true;
        }
      } else {
        st.group.visible = false;
      }
    }

    if (this.weather === 'clear') return;

    const w = this.weather;
    const mesh =
      w === 'rain'
        ? this.rainMesh
        : w === 'petals'
          ? this.petalMesh
          : w === 'leaves'
            ? this.leafMesh
            : this.snowMesh;
    if (!mesh) return;

    for (let i = 0; i < this.weatherDrops.length; i++) {
      const p = this.weatherDrops[i];
      if (w === 'rain') {
        p.y -= p.vy * dt;
        p.x += dt * 1.2;
      } else if (w === 'snow') {
        p.y -= (1.15 + (i % 4) * 0.25) * dt;
        p.x += Math.sin(U.uTime.value * 1.1 + i) * 0.65 * dt;
        p.z += Math.cos(U.uTime.value * 0.9 + i) * 0.55 * dt;
        p.rot += dt * 1.1;
      } else if (w === 'leaves') {
        p.y -= (1.45 + (i % 5) * 0.3) * dt;
        p.x += Math.sin(U.uTime.value * 1.3 + i * 0.7) * 1.35 * dt;
        p.z += Math.cos(U.uTime.value * 1.1 + i * 0.7) * 1.05 * dt;
        p.rot += dt * 2.6;
      } else {
        p.y -= (1.6 + (i % 4) * 0.35) * dt;
        p.x += Math.sin(U.uTime.value * 1.5 + i) * 1.1 * dt;
        p.z += Math.cos(U.uTime.value * 1.2 + i) * 0.9 * dt;
        p.rot += dt * 2.2;
      }
      if (p.y < 0.1) {
        p.y = 16 + Math.random() * 4;
        p.x = (Math.random() - 0.5) * 42;
        p.z = (Math.random() - 0.5) * 42;
      }
      if (w === 'rain') {
        _mat.makeRotationZ(-0.1);
        _mat.setPosition(fx + p.x, p.y, fz + p.z);
      } else if (w === 'snow') {
        _mat.makeRotationFromEuler(new THREE.Euler(p.rot * 0.5, p.rot, 0));
        _mat.scale(_xAxis.setScalar(p.sc));
        _mat.setPosition(fx + p.x, p.y, fz + p.z);
      } else {
        _mat.makeRotationFromEuler(new THREE.Euler(p.rot, p.rot * 0.7, p.rot * 0.4));
        _mat.setPosition(fx + p.x, p.y, fz + p.z);
      }
      mesh.setMatrixAt(i, _mat);
    }
    mesh.instanceMatrix.needsUpdate = true;

    // 4. 雨天地面与海面涟漪水圈扩散动画
    if (w === 'rain' && this.rippleMesh) {
      for (let i = 0; i < this.ripples.length; i++) {
        const rp = this.ripples[i];
        rp.t += dt * rp.speed;
        if (rp.t >= 1) {
          rp.t = 0;
          rp.x = (Math.random() - 0.5) * 32;
          rp.z = (Math.random() - 0.5) * 32;
        }
        const wx = fx + rp.x;
        const wz = fz + rp.z;
        const wy = Math.max(0.03, heightAt(wx, wz) + 0.03);
        const s = (0.2 + rp.t * 1.05) * Math.sin(rp.t * Math.PI);
        _mat.makeScale(s, 1, s);
        _mat.setPosition(wx, wy, wz);
        this.rippleMesh.setMatrixAt(i, _mat);
      }
      this.rippleMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private emitAmbientChirp(): void {
    if (!this.onChirp) return;
    const pool: { author: string; avatar: string; text: string; tag: string; pos?: { x: number; y: number; z: number } }[] = [];
    const activeArtist = this.villagers.find((v) => v.role === 'artist' && v.state !== 'indoors');
    if (activeArtist) {
      pool.push({
        author: '拾光小画师',
        avatar: '🎨',
        text: '背着画板在岛上找到了绝佳写生机位！海风、红瓦屋和花海怎么调色都像童话绘本呀🎨✨',
        tag: '#浮岛写生',
        pos: { x: activeArtist.pos.x, y: activeArtist.pos.y + 0.5, z: activeArtist.pos.z },
      });
    }
    const activePostman = this.villagers.find((v) => v.role === 'postman' && v.state !== 'indoors');
    if (activePostman) {
      pool.push({
        author: '慢邮小信差',
        avatar: '📮',
        text: '叮咚~ 刚把几封盖着朱红邮戳的漂流瓶明信片挨家挨户派送完，今天也是温暖的一天✉️',
        tag: '#浮岛慢邮',
        pos: { x: activePostman.pos.x, y: activePostman.pos.y + 0.5, z: activePostman.pos.z },
      });
    }
    if (this.cats.length > 0) {
      const c = this.rng.pick(this.cats);
      pool.push({
        author: c.colorName,
        avatar: '🐱',
        text: '喵呜~ 屋檐下今天的阳光晒得肚皮暖烘烘的，打个盹再继续巡视小镇！🐾',
        tag: '#猫咪日常',
        pos: { x: c.pos.x, y: c.pos.y + 0.3, z: c.pos.z },
      });
    }
    if (this.dogs.length > 0) {
      const d = this.rng.pick(this.dogs);
      pool.push({
        author: '巡街小柴犬',
        avatar: '🐶',
        text: '汪！今天在石板街巡逻遇到了好多夸我可爱的小镇居民，尾巴摇不停~',
        tag: '#快乐柴犬',
        pos: { x: d.pos.x, y: d.pos.y + 0.3, z: d.pos.z },
      });
    }
    if (this.ducks.length > 0) {
      const df = this.rng.pick(this.ducks);
      pool.push({
        author: '池塘鸭妈妈',
        avatar: '🦆',
        text: '嘎嘎~ 带着两只小黄鸭绕着水面游了三圈，今天的水温刚刚好！',
        tag: '#池塘小鸭',
        pos: { x: df.pos.x, y: df.pos.y + 0.3, z: df.pos.z },
      });
    }
    if (this.gulls.length > 0) {
      const g = this.rng.pick(this.gulls);
      pool.push({
        author: '海角小白海鸥',
        avatar: '🕊️',
        text: '嘎鸥~ 乘着暖风在海湾和沙滩上空盘旋，俯瞰整座海上浮岛真美呀！',
        tag: '#海边海鸥',
        pos: { x: g.pos.x, y: g.pos.y + 0.3, z: g.pos.z },
      });
    }
    if (this.rabbits.length > 0) {
      const rb = this.rng.pick(this.rabbits);
      pool.push({
        author: rb.colorName,
        avatar: '🐰',
        text: '咕叽~ 漫山花海里藏着好多甜甜的露水，耳朵晃晃真开心！',
        tag: '#花海小兔',
        pos: { x: rb.pos.x, y: rb.pos.y + 0.3, z: rb.pos.z },
      });
    }
    if (this.homeResidents.length > 0 && this.preset !== 'night' && this.weather !== 'rain') {
      const r = this.rng.pick(this.homeResidents);
      pool.push({
        author: '阳台邻居',
        avatar: '🪟',
        text: '站在自家小阳台吹着海风喝热咖啡，看着楼下街巷人来人往真治愈呀~',
        tag: '#阳光小阳台',
        pos: { x: r.pos.x, y: r.pos.y + 0.6, z: r.pos.z },
      });
    }
    if (this.preset === 'night') {
      pool.push({
        author: '星月恋人',
        avatar: '🌠',
        text: '海角灯塔的光束扫过夜空，刚刚好像看到一颗流星划过海面！大家快许愿✨',
        tag: '#月夜流星',
      });
    }
    if (pool.length === 0) return;
    this.chirpCooldown = 6;
    this.onChirp(this.rng.pick(pool));
  }

  private onPresetChanged(): void {
    const p = this.preset;
    for (const v of this.villagers) {
      if (p === 'night') {
        // 入夜：老人、母子与收摊店长立刻结束在外行程陆续回家
        const goHome = v.role === 'elder' || v.role === 'mother_child' || (v.role === 'shopkeeper' && this.rng.chance(0.75));
        if (goHome && (v.state === 'walking_out' || v.state === 'at_goal' || v.state === 'waiting_car')) {
          if (v.activeSlot?.kind !== 'balloon') this.startGoingHome(v);
        }
      } else if (v.state === 'indoors' && this.shouldGoOutNow(v.role)) {
        // 切换清晨/午后/夕阳：屋里的居民很快推门而出，早出晚归观感立竿见影！
        v.timer = Math.min(v.timer, this.rng.range(0.5, 3.2));
      }
    }
  }

  update(dt: number, camera?: THREE.Camera, focus?: THREE.Vector3): void {
    this.syncTimer += dt;
    if (this.syncTimer > 0.6) {
      this.syncTimer = 0;
      this.syncPopulation();
    }

    if (this.preset !== this.lastPreset) {
      this.lastPreset = this.preset;
      this.onPresetChanged();
    }

    this.updateWeatherParticles(dt, focus);
    this.updateCats(dt);
    this.updateDogs(dt);
    this.updateDucks(dt);
    this.updateSeagulls(dt, camera?.position);
    this.updateRabbits(dt, camera?.position);

    const nightOn = U.uNight.value > 0.32 || this.preset === 'night';
    this.updateHomeResidents(dt, nightOn);
    if (this.chirpCooldown > 0) this.chirpCooldown -= dt;
    this.ambientChirpTimer -= dt;
    if (this.ambientChirpTimer <= 0 && this.chirpCooldown <= 0) {
      this.ambientChirpTimer = this.rng.range(18, 28);
      this.emitAmbientChirp();
    }

    // 1. 更新每位居民
    for (const v of this.villagers) {
      const riding = v.state === 'riding_car' || v.state === 'riding_tram';
      const showLantern = (nightOn || this.preset === 'golden') && v.state !== 'indoors' && !riding && !v.activeOnsen;
      v.main.lantern.visible = showLantern;
      if (v.companion) v.companion.lantern.visible = false;
      if (v.greetCooldown > 0) v.greetCooldown -= dt;

      if (riding) {
        v.root.visible = false;
        v.rideTimer += dt;
        if (v.ridingCar) {
          v.pos.copy(v.ridingCar.pos);
        } else if (v.ridingTram) {
          v.pos.copy(v.ridingTram.pos);
        } else {
          this.startGoingHome(v);
        }
        continue;
      }

      // 到了月夜，还在外面的老人与带小孩的妈妈立即收拾回家休息
      if (this.preset === 'night' && (v.role === 'elder' || v.role === 'mother_child') && (v.state === 'walking_out' || v.state === 'waiting_car')) {
        this.startGoingHome(v);
      }

      if (v.state === 'indoors') {
        v.root.visible = false;
        v.timer -= dt;
        if (v.timer <= 0) this.startOuting(v);
        continue;
      }

      if (v.state === 'poked' || v.state === 'greeting') {
        v.timer -= dt;
        v.phase += dt * 3.8;
        this.updateVillagerPose(v, dt, camera?.position);
        if (v.timer <= 0) {
          v.chatBubble.visible = false;
          v.greetPartner = null;
          v.state = v.prevState === 'poked' ? 'walking_out' : v.prevState;
          if (v.state === 'at_goal' && (v.activeSlot || v.activeOnsen)) v.timer = 4.5;
        }
        continue;
      }

      // 路边招手打车：先走到现代道路边，再举手等车；超过 15 秒无车经过则微笑改步行
      if (v.state === 'waiting_car') {
        const arrivedCurb = this.advanceWaypoints(v, dt);
        if (arrivedCurb) {
          v.speed = 0;
          v.phase += dt * 2.8;
          v.waitBoardTimer -= dt;
          if (v.waitBoardTimer <= 0 || this.cars.length === 0) {
            if (v.goal) {
              const currPt = new THREE.Vector2(v.pos.x, v.pos.z);
              const startV = GRID.at(currPt.x, currPt.y);
              v.waypoints = this.buildWaypoints(currPt, startV >= 0 ? startV : v.goal.cellV, v.goal.cellV, v.goal.spot, v.laneOff);
              v.wpIndex = 0;
              v.segProgress = 0;
              v.segLen = Math.max(0.25, v.waypoints[0].distanceTo(v.waypoints[1] ?? v.waypoints[0]));
              v.state = 'walking_out';
              this.setMood(v, v.goal.kind === 'interact' ? '✨' : null);
            } else {
              this.startGoingHome(v);
            }
          }
        }
        this.updateVillagerPose(v, dt, camera?.position);
        continue;
      }

      if (v.state === 'at_goal') {
        if (v.activeSlot && !this.findEntityById(v.activeSlot.entityId)) {
          this.startGoingHome(v);
          continue;
        }
        v.timer -= dt;
        v.phase += dt * 2.6;
        // 商铺店长在门口吆喝 / v1.4 岸边钓鱼咬钩切 🐟 气泡！
        if (v.goal?.kind === 'fishing') {
          v.actionTimer -= dt;
          if (v.actionTimer <= 0) {
            v.actionTimer = this.rng.range(3.2, 5.2);
            this.setMood(v, v.moodIcon === '🐟' ? '🎣' : '🐟');
          }
        } else if (v.role === 'shopkeeper' && v.goal?.kind === 'shop') {
          v.actionTimer -= dt;
          if (v.actionTimer <= 0) {
            v.actionTimer = this.rng.range(3.2, 5.0);
            const sk = v.goal.shopKind;
            const icon =
              sk === 'bakery'
                ? '🥐'
                : sk === 'cafe'
                  ? '☕'
                  : sk === 'florist'
                    ? '💐'
                    : sk === 'bookshop'
                      ? '📚'
                      : sk === 'gelato'
                        ? '🍨'
                        : '✨';
            this.setMood(v, v.moodIcon === icon ? '👋' : icon);
          }
        }
        // 热气球升空体验结束前 4.2 秒发出降落信号，等平稳落回木台再让小人下篮！
        if (v.activeSlot && !v.prepareLeaveFired && v.timer <= 4.2) {
          v.prepareLeaveFired = true;
          v.activeSlot.onPrepareLeave?.();
        }
        // 下雨时如果已经在商铺遮阳篷或候车亭下，就安心躲雨不冒雨乱跑！
        const sheltered = v.goal?.kind === 'shop' || v.activeSlot?.kind === 'station';
        if (this.weather === 'rain' && !v.usingUmbrella && sheltered && v.timer > 0) {
          this.setMood(v, '☔');
        }
        this.updateVillagerPose(v, dt, camera?.position);
        if (v.timer <= 0 || (this.weather === 'rain' && !v.usingUmbrella && !sheltered && v.activeSlot?.kind !== 'balloon')) {
          const sk = v.goal?.shopKind;
          const boughtGoods =
            v.activeSlot?.kind === 'vending' ||
            sk === 'bakery' ||
            sk === 'florist' ||
            sk === 'bookshop' ||
            sk === 'post' ||
            sk === 'cafe' ||
            sk === 'gelato';
          if (v.goal?.kind === 'delivery') {
            this.setHeldItem(v, 'none');
          } else if (v.activeSlot?.kind === 'vending') {
            this.setHeldItem(v, 'cup');
          } else if (sk === 'bakery') this.setHeldItem(v, 'baguette');
          else if (sk === 'florist') this.setHeldItem(v, 'bouquet');
          else if (sk === 'bookshop' || sk === 'post') this.setHeldItem(v, 'book');
          else if (sk === 'cafe' || sk === 'gelato') this.setHeldItem(v, 'cup');
          else if (!v.secondStopDone) this.setHeldItem(v, 'none');

          // 买完咖啡/面包/花束/绘本后，65% 概率捧着去附近长椅/海边/湖心亭慢享第二段行程！
          if (boughtGoods && this.rng.chance(0.65) && this.tryStartLeisureCarry(v)) {
            if (v.activeSlot) {
              v.activeSlot.occupant = null;
              v.activeSlot = null;
            }
            v.sitting = false;
            continue;
          }
          this.startGoingHome(v);
        }
        continue;
      }

      if (v.greetCooldown <= 0 && !v.runningInRain && (v.state === 'walking_out' || v.state === 'walking_home')) {
        for (const other of this.villagers) {
          if (other === v || (other.state !== 'walking_out' && other.state !== 'walking_home')) continue;
          if (other.greetCooldown > 0) continue;
          const d = v.pos.distanceTo(other.pos);
          if (d > 0.58 && d < 1.32 && this.rng.chance(0.48)) {
            v.prevState = v.state;
            other.prevState = other.state;
            v.state = other.state = 'greeting';
            v.greetPartner = other;
            other.greetPartner = v;
            v.timer = other.timer = 2.4;
            v.greetCooldown = other.greetCooldown = 14;
            v.chatBubble.visible = other.chatBubble.visible = true;
            const pairs: [string, string][] = [
              ['👋', '✨'],
              ['☕', '🥐'],
              ['🌸', '♥'],
              ['🎵', '👋'],
            ];
            const [m1, m2] = this.rng.pick(pairs);
            this.setMood(v, m1);
            this.setMood(other, m2);
            break;
          }
        }
      }

      const arrived = this.advanceWaypoints(v, dt);
      this.updateVillagerPose(v, dt, camera?.position);

      if (arrived) {
        if (v.state === 'walking_out') {
          v.state = 'at_goal';
          v.speed = 0;
          if (v.goal?.kind === 'onsen' && v.goal.onsenSpot) {
            const os = v.goal.onsenSpot;
            v.activeOnsen = os;
            os.occupant = v.id;
            v.sitting = true;
            this.setHeldItem(v, 'none');
            this.setMood(v, '♨️');
            v.timer = this.rng.range(12.0, 17.0);
            if (this.chirpCooldown <= 0) {
              this.chirpCooldown = 6.0;
              const p = this.personaOf(v);
              this.onChirp?.({
                author: p.author,
                avatar: p.avatar,
                text: this.season === 'winter' || this.weather === 'snow'
                  ? '下雪天顶着白毛巾泡在秘境温泉里，热气腾腾的简直是神仙日子呀♨️❄️'
                  : '在山间秘境温泉里泡了个暖汤，听着流水声整个人都被治愈了♨️✨',
                tag: '#秘境温泉',
                pos: { x: os.x, y: os.waterY + 0.5, z: os.z },
              });
            }
          } else if (v.goal?.kind === 'fishing') {
            v.sitting = true;
            this.setHeldItem(v, 'rod');
            this.setMood(v, '🎣');
            v.actionTimer = this.rng.range(3.2, 5.0);
            v.timer = this.rng.range(12.0, 18.0);
            if (this.chirpCooldown <= 0) {
              this.chirpCooldown = 7.0;
              const p = this.personaOf(v);
              this.onChirp?.({
                author: p.author,
                avatar: p.avatar,
                text: '搬了根小竹竿在溪水边坐着钓鱼，浮标一晃一晃的，连时间都慢下来啦🎣🐟',
                tag: '#岸边垂钓',
                pos: { x: v.pos.x, y: v.pos.y + 0.6, z: v.pos.z },
              });
            }
          } else if (v.goal?.kind === 'gardening') {
            v.sitting = false;
            this.setHeldItem(v, 'watering_can');
            this.setMood(v, '🌷');
            v.timer = this.rng.range(8.5, 13.0);
            if (this.chirpCooldown <= 0) {
              this.chirpCooldown = 7.0;
              const p = this.personaOf(v);
              this.onChirp?.({
                author: p.author,
                avatar: p.avatar,
                text: '拎着小洒水壶给花丛浇了透透的水，阳光照在花瓣上闪闪发光呀🪴🌷',
                tag: '#庭院打理',
                pos: { x: v.pos.x, y: v.pos.y + 0.6, z: v.pos.z },
              });
            }
          } else if (v.goal?.kind === 'sweeping') {
            v.sitting = false;
            this.setHeldItem(v, 'broom');
            this.setMood(v, '🧹');
            v.timer = this.rng.range(8.0, 12.5);
            if (this.chirpCooldown <= 0) {
              this.chirpCooldown = 7.0;
              const p = this.personaOf(v);
              this.onChirp?.({
                author: p.author,
                avatar: p.avatar,
                text: '把家门口和小路上的落叶扫得干干净净，迎着海风开启元气满满的一天🧹✨',
                tag: '#小镇烟火气',
                pos: { x: v.pos.x, y: v.pos.y + 0.6, z: v.pos.z },
              });
            }
          } else if (v.goal?.kind === 'picnic') {
            v.sitting = true;
            v.picnicBlanket.visible = true;
            this.setHeldItem(v, 'picnic_basket');
            this.setMood(v, '🍓');
            v.timer = this.rng.range(13.0, 18.0);
            if (this.chirpCooldown <= 0) {
              this.chirpCooldown = 7.0;
              const p = this.personaOf(v);
              this.onChirp?.({
                author: p.author,
                avatar: p.avatar,
                text: '在树下铺开了红白格野餐布，晒着太阳喝茶吃草莓小点心太幸福啦🧺🍓',
                tag: '#树下野餐',
                pos: { x: v.pos.x, y: v.pos.y + 0.6, z: v.pos.z },
              });
            }
          } else if (v.goal?.kind === 'delivery') {
            v.sitting = false;
            v.chatBubble.visible = true;
            this.setMood(v, '♥');
            v.timer = this.rng.range(3.2, 4.8);
            if (this.chirpCooldown <= 0) {
              this.chirpCooldown = 6.0;
              const p = this.personaOf(v);
              const itemTxt =
                v.goal.shopKind === 'bakery'
                  ? '刚出炉的法棍和牛角包'
                  : v.goal.shopKind === 'florist'
                    ? '带着晨露的鲜花束'
                    : v.goal.shopKind === 'bookshop'
                      ? '新到的童话绘本'
                      : '香醇的手冲冰美式';
              this.onChirp?.({
                author: p.author,
                avatar: p.avatar,
                text: `刚把${itemTxt}稳稳送到邻居家门口啦！街坊邻居的笑脸最暖心📦♥`,
                tag: '#街巷外送',
                pos: { x: v.pos.x, y: v.pos.y + 0.6, z: v.pos.z },
              });
            }
          } else if (v.goal?.kind === 'interact' && v.goal.slot) {
            const slot = v.goal.slot;
            const ent = this.findEntityById(slot.entityId);
            if (!ent) {
              this.startGoingHome(v);
              continue;
            }
            v.activeSlot = slot;
            v.prepareLeaveFired = false;
            v.actionTimer = 1.2;
            slot.occupant = v.id;
            slot.onEnter?.();
            v.sitting = slot.pose === 'sit' || slot.pose === 'swing' || slot.pose === 'boat' || slot.pose === 'ferris';
            // 按全部 23 种交互设施配发专属手持道具、心情气泡与停留时长
            if (slot.kind === 'balloon') {
              this.setHeldItem(v, 'camera');
              this.setMood(v, '🎈');
              v.timer = this.rng.range(15.5, 19.0);
            } else if (slot.kind === 'ferris') {
              this.setHeldItem(v, 'camera');
              this.setMood(v, '🎡');
              v.timer = this.rng.range(16.0, 22.0);
            } else if (slot.kind === 'carousel') {
              this.setHeldItem(v, 'none');
              this.setMood(v, '🎵');
              v.timer = this.rng.range(12.0, 16.5);
            } else if (slot.kind === 'swing') {
              this.setHeldItem(v, 'none');
              this.setMood(v, '🎵');
              v.timer = this.rng.range(11.0, 15.0);
            } else if (slot.kind === 'swan_boat') {
              this.setHeldItem(v, 'none');
              this.setMood(v, '♥');
              v.timer = this.rng.range(13.0, 17.5);
            } else if (slot.kind === 'picnic' || slot.kind === 'beach_chair' || slot.kind === 'pavilion') {
              this.setHeldItem(v, 'cup');
              this.setMood(v, slot.kind === 'beach_chair' ? '🍹' : slot.kind === 'pavilion' ? '🍵' : '☕');
              v.timer = this.rng.range(10.0, 15.0);
            } else if (slot.kind === 'vending') {
              this.setHeldItem(v, 'cup');
              this.setMood(v, '🥤');
              v.timer = this.rng.range(5.0, 7.5);
            } else if (slot.kind === 'station') {
              this.setHeldItem(v, 'none');
              this.setMood(v, '🚋');
              // 在候车亭耐心等电车进站！
              v.timer = this.trams.length > 0 ? this.rng.range(18.0, 28.0) : this.rng.range(8.0, 12.0);
            } else if (slot.kind === 'campfire') {
              this.setHeldItem(v, 'marshmallow');
              this.setMood(v, '🔥');
              v.timer = this.rng.range(11.0, 16.0);
            } else if (slot.kind === 'fountain' || slot.kind === 'ema' || slot.kind === 'lotus') {
              this.setHeldItem(v, 'none');
              this.setMood(v, slot.kind === 'ema' ? '🎐' : slot.kind === 'lotus' ? '🪷' : '✨');
              v.timer = this.rng.range(8.0, 11.5);
            } else if (['windmill', 'pagoda', 'observatory', 'xmas_tree', 'star_tree', 'torii'].includes(slot.kind)) {
              this.setHeldItem(v, 'camera');
              this.setMood(
                v,
                slot.kind === 'observatory'
                  ? '🔭'
                  : slot.kind === 'xmas_tree'
                    ? '🎄'
                    : slot.kind === 'star_tree'
                      ? '✨'
                      : '📷',
              );
              v.timer = this.rng.range(8.5, 13.0);
            } else {
              this.setHeldItem(v, 'camera');
              this.setMood(v, '📷');
              v.timer = this.rng.range(6.5, 9.5);
            }
            v.chatBubble.visible = false;
            if (this.chirpCooldown <= 0) {
              this.chirpCooldown = 5.5;
              const p = this.personaOf(v);
              const pos = { x: ent.state.x, y: heightAt(ent.state.x, ent.state.z) + (slot.kind === 'balloon' || slot.kind === 'ferris' ? 3.5 : 0.8), z: ent.state.z };
              const lines: Record<string, [string, string]> = {
                balloon: ['坐上马卡龙热气球升空啦！从云端看整个浮岛好治愈呀🎈✨', '#高空观景'],
                ferris: ['坐进浪漫摩天轮的彩色吊厢慢慢升上天空，整个海湾和屋顶都尽收眼底🎡✨', '#摩天轮看海'],
                carousel: ['骑上旋转木马转起来啦~ 音乐和海风都好温柔呀🎠', '#童话旋转木马'],
                swing: ['坐在花藤秋千上吹海风，紫藤花瓣轻轻落到肩膀上了🌸', '#花园秋千'],
                swan_boat: ['划着白色天鹅船在湖里兜风，小鸭子也在旁边跟着游呢🦢', '#天鹅船游湖'],
                picnic: ['切了一块双层草莓奶油蛋糕，和好朋友在草地上晒太阳野餐🍰', '#草地下午茶'],
                beach_chair: ['躺在沙滩遮阳伞下吹海风喝冰饮，听着海浪声不想离开啦🏖️', '#金色沙滩'],
                vending: ['叮咚！在街角发光贩卖机买到一罐冰镇白桃汽水，幸福感爆棚🥤', '#贩卖机奇遇'],
                station: ['坐在木质海边候车亭吹风等小电车进站，很有镰仓夏日电影感🚉', '#海边候车亭'],
                ema: ['在绘马架上挂好了亲手写的小木牌，愿小岛天天晴空万里🎐', '#绘马许愿'],
                windmill: ['站在荷兰大风车下按下拍立得快门！缓缓转动的木格风帆太出片啦🌬️📷', '#风车打卡'],
                pagoda: ['在五层中式飞檐古塔前仰望青黛琉璃瓦，古风韵味拉满🏯✨', '#古塔打卡'],
                observatory: ['在筑梦奇观星海天文台仰望星环与夜空，浪漫到说不出话来🔭✨', '#星海天文台'],
                xmas_tree: ['站在初雪星愿圣诞树下拍照啦！漫天细雪配暖金灯串绝美🎄❄️', '#冬天的第一场雪'],
                star_tree: ['星海月光神树的星尘缓缓飘落，闭上眼许下了关于这座小岛的心愿✨', '#我心中的小岛'],
                torii: ['在水中朱红鸟居前打卡留念，水面倒影美得像浮世绘一样⛩️📷', '#水中鸟居'],
                pavilion: ['坐在湖心小亭的木凳上喝茶赏湖，微风拂面太惬意啦🏮🍵', '#湖心小亭'],
                lotus: ['在发光莲花河灯旁许了个温柔小愿望，水波里全是星光🪷✨', '#许愿河灯'],
                campfire: ['围在篝火帐篷旁烤棉花糖，外脆里糯太幸福啦🔥', '#篝火露营'],
                fountain: ['往许愿喷泉投下了一枚亮晶晶的金币，希望明天也是好天气⛲', '#许愿喷泉'],
                moon_lamp: ['在金色弯月花灯下拍了一张拍立得，星光点点超级出片🌙', '#月亮花灯'],
                sakura: ['站在樱花树下接住了飘落的花瓣，随手拍都是电影画面🌸', '#樱花打卡'],
                flowers: ['这片花丛开得太茂盛了！凑近闻有甜甜的花香💐', '#小镇花园'],
              };
              const line = lines[slot.kind];
              if (line) this.onChirp?.({ author: p.author, avatar: p.avatar, text: line[0], tag: line[1], pos });
            }
          } else {
            v.sitting = v.goal?.kind === 'cafe_sit' && this.weather !== 'rain';
            v.chatBubble.visible = v.goal?.kind === 'shop' || v.role === 'couple';
            if (v.role === 'shopkeeper' && v.goal?.kind === 'shop') {
              const sk = v.goal.shopKind;
              this.setMood(v, sk === 'bakery' ? '🥐' : sk === 'cafe' ? '☕' : sk === 'florist' ? '💐' : sk === 'bookshop' ? '📚' : '👋');
              v.actionTimer = 3.2;
            } else {
              this.setMood(v, v.sitting ? '☕' : null);
            }
            v.timer = v.role === 'shopkeeper' ? this.rng.range(11.0, 16.0) : v.sitting ? this.rng.range(7.0, 11.0) : this.rng.range(4.5, 7.2);
            if (v.sitting) this.setHeldItem(v, 'cup');
          }
        } else if (v.state === 'walking_home') {
          v.state = 'indoors';
          v.secondStopDone = false;
          v.root.visible = false;
          v.chatBubble.visible = false;
          this.setMood(v, null);
          this.setHeldItem(v, 'none');
          v.timer = nightOn ? this.rng.range(8.0, 14.0) : this.rng.range(3.0, 6.8);
        }
      }
    }

    // 2. 更新复古小汽车（含真实路边接载打车居民与到站下车！）
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (c.pokeTimer > 0) c.pokeTimer -= dt;
      c.beamMesh.visible = nightOn || this.weather === 'rain' || c.pokeTimer > 0;
      if (c.parkCooldown > 0) c.parkCooldown -= dt;

      if (!this.modernSet.has(c.currV)) {
        if (c.passenger) this.disembarkFromCar(c.passenger, c);
        c.currV = this.modernCells[i % this.modernCells.length];
        c.prevV = c.currV;
        c.nextV = this.pickNextDriveCell(c.currV, -1);
        this.setupCarSegment(c);
      }

      if (c.passenger) {
        c.rideTimer += dt;
        const g = c.passenger.goal;
        const nearGoal = g ? Math.hypot(c.pos.x - g.spot.x, c.pos.z - g.spot.y) < 5.6 : false;
        if ((nearGoal && c.rideTimer > 2.2) || c.rideTimer > 15.0) {
          this.disembarkFromCar(c.passenger, c);
        }
      } else if (c.parkTimer <= 0) {
        // 空车路过正在路边招手打车的居民：自动靠边停车接客！
        for (const v of this.villagers) {
          if (v.state !== 'waiting_car' || v.speed > 0.15) continue;
          const d2 = (v.pos.x - c.pos.x) ** 2 + (v.pos.z - c.pos.z) ** 2;
          if (d2 < 8.5) {
            this.boardCar(v, c);
            if (camera) sound.playNearCarChirp(camera.position.distanceTo(c.pos));
            break;
          }
        }
      }

      if (c.parkTimer > 0) {
        c.parkTimer -= dt;
        const prevSpd = c.speed;
        c.speed = Math.max(0, c.speed - dt * 5.5);
        this.placeCar(c, dt, (c.speed - prevSpd) / Math.max(dt, 1e-3));
        if (c.parkTimer <= 0) {
          c.targetLaneOff = 0.36;
          c.parkCooldown = 12;
        }
        continue;
      }

      c.laneOff += (c.targetLaneOff - c.laneOff) * Math.min(1, dt * 4);

      const fx = Math.sin(c.heading);
      const fz = Math.cos(c.heading);
      let blocked = false;
      for (let j = 0; j < this.cars.length; j++) {
        if (i === j) continue;
        const o = this.cars[j];
        const dx = o.pos.x - c.pos.x;
        const dz = o.pos.z - c.pos.z;
        const fwd = dx * fx + dz * fz;
        const lat = Math.abs(dx * fz - dz * fx);
        if (fwd > 0.2 && fwd < 2.0 && lat < 0.5) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        // 复古小车礼让行人（前瞻 2.25m 柔和刹停，绝不撞人！）
        for (const v of this.villagers) {
          if (v.state === 'indoors' || v.state === 'riding_car' || v.state === 'riding_tram' || v.state === 'waiting_car') continue;
          const dx = v.pos.x - c.pos.x;
          const dz = v.pos.z - c.pos.z;
          const fwd = dx * fx + dz * fz;
          const lat = Math.abs(dx * fz - dz * fx);
          if (fwd > 0.15 && fwd < 2.25 && lat < 0.68) {
            blocked = true;
            break;
          }
        }
      }
      if (!blocked) {
        // 车让小柴犬与小猫咪：毛孩子过马路也乖乖停下礼让！
        for (const dog of this.dogs) {
          const dx = dog.pos.x - c.pos.x;
          const dz = dog.pos.z - c.pos.z;
          const fwd = dx * fx + dz * fz;
          const lat = Math.abs(dx * fz - dz * fx);
          if (fwd > 0.15 && fwd < 2.0 && lat < 0.62) {
            blocked = true;
            break;
          }
        }
      }
      if (!blocked) {
        for (const cat of this.cats) {
          const dx = cat.pos.x - c.pos.x;
          const dz = cat.pos.z - c.pos.z;
          const fwd = dx * fx + dz * fz;
          const lat = Math.abs(dx * fz - dz * fx);
          if (fwd > 0.15 && fwd < 1.85 && lat < 0.58) {
            blocked = true;
            break;
          }
        }
      }

      const prevSpd = c.speed;
      const targetSpd = blocked ? 0 : c.maxSpeed;
      c.speed += (targetSpd - c.speed) * Math.min(1, dt * (blocked ? 9 : 3.2));
      const accel = (c.speed - prevSpd) / Math.max(dt, 1e-3);

      c.t += (c.speed * dt) / c.segLen;
      if (c.t >= 1) {
        c.prevV = c.currV;
        c.currV = c.nextV;
        c.nextV = this.pickNextDriveCell(c.currV, c.prevV, c.destV);

        if (!c.passenger && c.parkCooldown <= 0 && c.prevV !== c.nextV) {
          const cell = GRID.cell(c.currV);
          const nearShop = cell.nbr.some((nb) => nb >= 0 && this.town.houseAt(nb)?.built.shop);
          if (nearShop && this.rng.chance(0.35)) {
            c.targetLaneOff = 0.54;
            c.laneOff = 0.5;
            c.parkTimer = this.rng.range(4.2, 6.5);
          }
        }
        this.setupCarSegment(c);
      }
      this.placeCar(c, dt, accel);
    }

    // 3. 更新日式复古海边小电车（同向闭环防死锁 + 候车亭停靠真实上下客！）
    for (let i = 0; i < this.trams.length; i++) {
      const tr = this.trams[i];
      if (tr.pokeTimer > 0) tr.pokeTimer -= dt;
      if (tr.stationCooldown > 0) tr.stationCooldown -= dt;
      tr.beamMesh.visible = nightOn || this.weather === 'rain' || tr.pokeTimer > 0;

      if (!this.railSet.has(tr.currV)) {
        for (const p of [...tr.passengers]) this.disembarkFromTram(p, tr);
        tr.loopOrder = null;
        tr.currV = this.railCells[i % this.railCells.length];
        tr.prevV = tr.currV;
        tr.nextV = this.pickNextRailCell(tr.currV, -1);
        this.setupTramSegment(tr);
      }

      if (tr.waitTimer > 0) {
        tr.waitTimer -= dt;
        tr.speed = Math.max(0, tr.speed - dt * 4.5);
        this.placeTram(tr, dt);
        continue;
      }

      let blocked = false;
      const fx = Math.sin(tr.heading);
      const fz = Math.cos(tr.heading);
      for (let j = 0; j < this.trams.length; j++) {
        if (i === j) continue;
        const o = this.trams[j];
        const dx = o.pos.x - tr.pos.x;
        const dz = o.pos.z - tr.pos.z;
        const fwd = dx * fx + dz * fz;
        const lat = Math.abs(dx * fz - dz * fx);
        if (fwd > 0.4 && fwd < 3.6 && lat < 0.9) {
          blocked = true;
          break;
        }
      }

      // 防死锁安全兜底：若因中途编辑铁轨意外阻挡超过 2.5 秒，自动礼貌调头脱离，永不卡死！
      if (blocked) {
        tr.stuckTimer += dt;
        if (tr.stuckTimer > 2.5 && !tr.loopOrder) {
          tr.stuckTimer = 0;
          const oldPrev = tr.prevV;
          tr.prevV = tr.nextV;
          tr.nextV = oldPrev;
          this.setupTramSegment(tr);
          tr.waitTimer = 0.6;
        }
      } else {
        tr.stuckTimer = 0;
      }

      const targetSpd = blocked ? 0 : tr.maxSpeed;
      tr.speed += (targetSpd - tr.speed) * Math.min(1, dt * (blocked ? 7 : 2.2));
      tr.t += (tr.speed * dt) / tr.segLen;
      if (tr.t >= 1) {
        const wasEnd = !tr.loopOrder && tr.nextV === tr.prevV;
        if (tr.loopOrder && tr.loopOrder.length >= 4) {
          const n = tr.loopOrder.length;
          tr.loopIdx = (tr.loopIdx + 1) % n;
          tr.prevV = tr.loopOrder[(tr.loopIdx - 1 + n) % n];
          tr.currV = tr.loopOrder[tr.loopIdx];
          tr.nextV = tr.loopOrder[(tr.loopIdx + 1) % n];
        } else {
          tr.prevV = tr.currV;
          tr.currV = tr.nextV;
          tr.nextV = this.pickNextRailCell(tr.currV, tr.prevV);
        }

        // 检查是否驶抵「海边铁道候车亭」站点：停靠 2.6 秒办理真实上下客！
        const stop = tr.stationCooldown <= 0 ? this.stations.find((st) => st.railV === tr.currV) : undefined;
        if (stop) {
          tr.waitTimer = 2.6;
          tr.stationCooldown = 10.0;
          if (camera) sound.playNearTramBell(camera.position.distanceTo(tr.pos));
          // 1. 先让到站或坐够时间的乘客下车
          for (const pax of [...tr.passengers]) {
            pax.rideStopsLeft--;
            if (pax.rideStopsLeft <= 0 || pax.rideTimer >= 8.5) {
              this.disembarkFromTram(pax, tr, stop.exitSpot);
            }
          }
          // 2. 再让候车亭长椅上等车的居民依次登车！
          for (const v of this.villagers) {
            if (tr.passengers.length >= 3) break;
            if (v.state === 'at_goal' && v.activeSlot?.kind === 'station' && v.activeSlot.entityId === stop.entityId) {
              this.boardTram(v, tr);
            }
          }
        } else if (wasEnd || (!tr.loopOrder && tr.nextV === tr.prevV)) {
          // 抵达海边终点站，温柔停靠片刻再折返，同时让乘车已久的乘客下车观光
          tr.waitTimer = 1.9;
          for (const pax of [...tr.passengers]) {
            if (pax.rideTimer >= 9.0) {
              this.disembarkFromTram(pax, tr);
            }
          }
        }
        this.setupTramSegment(tr);
      }
      this.placeTram(tr, dt);
    }
  }
}
