import * as THREE from 'three';
import { Rng } from '../core/rng';
import { buildRuralCottage, buildFarmlandPlot, RURAL_VARIANTS } from '../build/rural';
import { tr } from '../core/i18n';
import { GeoBuilder, T, cyl, extrude, lite, rbox, sphere, taperTube, vary } from '../core/geo';
import { P } from '../core/palette';
import { M, U } from '../render/materials';
import { roundTree, fruitTree, blossomTree, cypress, mapleTree, ginkgoTree, wisteriaTree, palmTree, bambooGrove, bush, hydrangea, roseBush, type PlantGeo } from '../nature/trees';
import { flowerKindGeometry, type FlowerKind } from '../nature/grass';
import { rockGeometry } from '../nature/rocks';
import { petals, fountainSpray, campfireEmbers, fairyDust, type FX } from '../world/fx';
import { makeWaterMaterial } from '../world/water';
import { heightAt, type PondDef } from '../world/terrain';
import { ellipseDistance } from '../world/layout';
import type { WorldHandles } from '../world/world';
import type { DepthMap } from '../world/depth';
import { Kit } from '../build/kit';
import { lampPost, rusticLampPost, modernLampPost } from '../build/props';
import {
  moonFlowerLamp,
  strawberryPicnic,
  campfireTent,
  flowerSwing,
  wishingFountain,
  fairyCarousel,
  macaronBalloon,
  beachLoungerSet,
  vendingMachine,
  seasideStationShelter,
  emaWishRack,
  ferrisWheel,
  buildSwanBoatMesh,
  buildPondLotusLanterns,
} from '../build/cozy';
import { dutchWindmill, chinesePagoda, starlightObservatory, firstSnowChristmasTree, starryMoonTree } from '../build/landmarks';
import type { Shape } from './shapes';

// ---------------------------------------------------------------------------
// 玩家可以摆放的物件：树、花丛、池塘、路灯，全部复用小岛原有的程序化生成器。
// 房子不在这里：房子由房块（src/town）按格子生成，咖啡馆从临小路或海边的房块里自动长出来。
// ---------------------------------------------------------------------------

export type Kind = 'tree' | 'flowers' | 'pond' | 'lamp';

export type InteractKind =
  | 'carousel'
  | 'balloon'
  | 'swing'
  | 'picnic'
  | 'campfire'
  | 'fountain'
  | 'swan_boat'
  | 'moon_lamp'
  | 'flowers'
  | 'sakura'
  | 'beach_chair'
  | 'vending'
  | 'station'
  | 'ema'
  | 'ferris'
  | 'windmill'
  | 'pagoda'
  | 'observatory'
  | 'xmas_tree'
  | 'star_tree'
  | 'torii'
  | 'pavilion'
  | 'lotus';

export type InteractPose = 'ride' | 'swing' | 'balloon' | 'sit' | 'warm' | 'wish' | 'admire' | 'boat' | 'ferris' | 'onsen';

export interface InteractSlot {
  id: string;
  entityId: number;
  kind: InteractKind;
  /** 3D 挂点锚点（旋转木马的小马、热气球吊篮、秋千座椅、天鹅船座舱或静物本身） */
  anchor: THREE.Object3D;
  /** 主角相对锚点的局部位置偏移 */
  localOffset: THREE.Vector3;
  /** 主角相对锚点的局部朝向 */
  localRotY: number;
  /** 小人走近上车/坐下的局部接近点（相对 entity.root） */
  approachLocal: THREE.Vector3;
  /** 交互姿态 */
  pose: InteractPose;
  /** 是否支持情侣/母子同乘 */
  allowPair?: boolean;
  /** 同乘时主位偏移（覆盖 localOffset）与副位偏移 */
  mainPairOffset?: THREE.Vector3;
  pairOffset?: THREE.Vector3;
  /** 当前占用的居民 ID（null 表示空闲） */
  occupant: number | null;
  /** 进入、准备结束（如热气球提前平稳降落）、离开时的道具联动回调 */
  onEnter?: () => void;
  onPrepareLeave?: () => void;
  onLeave?: () => void;
}

export interface EntityState {
  kind: Kind;
  x: number;
  z: number;
  rot: number;
  seed: number;
  variant: number;
}

export interface EntityCtx {
  world: WorldHandles;
  depth: DepthMap;
}

let nextId = 1;

export class Entity {
  readonly id = nextId++;
  /** 根节点：世界位置与朝向 */
  readonly root = new THREE.Group();
  /** 视觉节点：抬起、落下、弹跳只动它 */
  readonly body = new THREE.Group();
  /** 贴地占地（局部坐标） */
  shapes: Shape[] = [];
  /** 树冠半径 */
  canopy = 0;
  /** 拾取用的局部包围盒 */
  pick: THREE.Box3[] = [];
  /** 池塘（放到岛上时登记进地形） */
  pond: PondDef | null = null;
  /** 该物件对外暴露的可交互槽位（供小镇居民骑木马、坐热气球、荡秋千、划天鹅船、野餐烤火、许愿赏花） */
  slots: InteractSlot[] = [];
  attached = false;
  /** 正被拖着：不占地、地形已复原 */
  lifted = false;
  /** 选中气泡上显示的名字 */
  label = '';
  baseY = 0;
  /** 摆好或挪动后，再按地形细调子部件（花丛里的每朵花） */
  resnap: (() => void) | null = null;
  /** 位置改变后更新附属特效 */
  onPose: (() => void) | null = null;
  /** 预览 / 拖动状态的显示切换（池塘换成一片淡淡的水色） */
  preview: ((on: boolean) => void) | null = null;
  /** 放进世界时挂上的东西（特效、池塘材质），各自返回摘下的函数 */
  private cleanups: (() => () => void)[] = [];
  private live: (() => void)[] = [];

  constructor(public state: EntityState) {
    this.root.add(this.body);
    this.root.name = `${state.kind}-${this.id}`;
  }

  get kind(): Kind {
    return this.state.kind;
  }

  /** 进入/离开世界时要挂上、摘下的东西（特效等） */
  onAttach(fn: () => () => void): void {
    this.cleanups.push(fn);
  }

  activate(): void {
    this.deactivate();
    this.live = this.cleanups.map((f) => f());
  }

  deactivate(): void {
    for (const off of this.live) off();
    this.live = [];
  }

  /** 预览/拖动时用：所有网格都不投射阴影（避免半透明体的硬阴影） */
  meshes(): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    this.body.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
    });
    return out;
  }
}

// 夜里灯下的一圈暖光：原有建筑用真的点光源；房块用贴地的柔光圈代替，
// 不增加光源数量（否则所有材质都要重新编译，每个像素也更贵）。
const poolVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const poolFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uNight;
uniform float uStrength;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = pow(1.0 - smoothstep(0.0, 1.0, d), 1.6) * uNight * uStrength;
  if (a < 0.002) discard;
  gl_FragColor = vec4(uColor * a, 1.0);
}
`;

/** 一盏灯下贴地的柔光圈（平放，中心在原点） */
export function lightPool(color: THREE.ColorRepresentation, intensity: number, distance: number): THREE.Mesh {
  const r = distance * 0.42;
  const mat = new THREE.ShaderMaterial({
    vertexShader: poolVert,
    fragmentShader: poolFrag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uNight: U.uNight, uStrength: { value: 0.32 * intensity } },
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), mat);
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 6;
  m.userData.noGhost = true;
  m.userData.noOutline = true;
  m.name = 'light-pool';
  return m;
}

const aoFrag = /* glsl */ `
uniform float uStrength;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = pow(1.0 - smoothstep(0.0, 1.0, d), 1.9) * uStrength;
  if (a < 0.004) discard;
  gl_FragColor = vec4(0.16, 0.13, 0.11, a);
}
`;

/** 独立物件脚下的柔和接地接触阴影（Contact AO），让摆件稳稳扎根在草地上、告别发飘感 */
export function contactShadow(rx: number, rz = rx, strength = 0.28): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    vertexShader: poolVert,
    fragmentShader: aoFrag,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    uniforms: { uStrength: { value: strength } },
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(rx * 2, rz * 2), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.014;
  m.renderOrder = 2;
  m.userData.noGhost = true;
  m.userData.noOutline = true;
  m.name = 'contact-ao';
  return m;
}

// ---------------------------------------------------------------------------
// 树：圆冠树、果树、樱花、柏树
// ---------------------------------------------------------------------------
interface TreeKind {
  weight: number;
  trunk: number;
  label: string;
  make: (rng: Rng) => PlantGeo;
  sakura?: boolean;
  /** 专属慢飘花瓣/落叶特效配色 [主色, 自发光色] */
  fallFX?: [string, string];
  /** 是否允许直接种在金色沙滩与低矮海滩（海边椰子树专属！） */
  beachOk?: boolean;
  /** 夜晚树下淡光圈颜色（垂丝紫藤树专属浪漫氛围） */
  glowCol?: string;
}

export const TREE_KINDS: TreeKind[] = [
  { weight: 3, trunk: 0.42, label: tr('翠绿圆冠', 'Oak Tree'), make: (rng) => roundTree(rng, rng.range(0.78, 1.02)) },
  { weight: 1.5, trunk: 0.38, label: tr('小树', 'Sapling'), make: (rng) => roundTree(rng, rng.range(0.7, 0.88), [P.leafDark, P.leaf1, P.leaf3]) },
  { weight: 1.6, trunk: 0.36, label: tr('红苹果树', 'Apple Tree'), make: (rng) => fruitTree(rng, rng.range(0.88, 1.05)) },
  { weight: 1.1, trunk: 0.36, label: tr('蜜柑橘树', 'Citrus Tree'), make: (rng) => fruitTree(rng, rng.range(0.85, 1.0), '#f2a03c') },
  { weight: 1.3, trunk: 0.48, label: tr('粉白樱花', 'Sakura Tree'), make: (rng) => blossomTree(rng, rng.range(0.85, 1.02)), sakura: true, fallFX: ['#f7c3d2', '#f2a9bf'] },
  { weight: 1.4, trunk: 0.32, label: tr('修长松柏', 'Tall Pine'), make: (rng) => cypress(rng, rng.range(0.8, 1.0)) },
  { weight: 0, trunk: 0.45, label: tr('秋日红枫', 'Red Maple'), make: (rng) => mapleTree(rng, rng.range(0.86, 1.04)), fallFX: ['#e65c3e', '#d6452c'] },
  { weight: 0, trunk: 0.4, label: tr('金黄银杏', 'Golden Ginkgo'), make: (rng) => ginkgoTree(rng, rng.range(0.86, 1.05)), fallFX: ['#ffd652', '#f2b829'] },
  { weight: 0, trunk: 0.46, label: tr('垂丝紫藤', 'Wisteria Tree'), make: (rng) => wisteriaTree(rng, rng.range(0.86, 1.02)), fallFX: ['#d2b2fa', '#b788f2'], glowCol: '#d9b8ff' },
  { weight: 0, trunk: 0.36, label: tr('海边椰树', 'Palm Tree'), make: (rng) => palmTree(rng, rng.range(0.88, 1.08)), beachOk: true },
  { weight: 0, trunk: 0.44, label: tr('岚山翠竹', 'Bamboo Grove'), make: (rng) => bambooGrove(rng, rng.range(0.88, 1.06)) },
];

export function isBeachTree(e: Entity): boolean {
  return e.kind === 'tree' && !!TREE_KINDS[e.state.variant]?.beachOk;
}

const FLOWER_LABELS = [
  tr('蓝白绣球', 'Blue Hydrangea'),
  tr('粉紫绣球', 'Pink Hydrangea'),
  tr('浪漫玫瑰', 'Garden Roses'),
  tr('薰衣草丛', 'Lavender'),
  tr('郁金香丛', 'Tulips'),
  tr('灌木', 'Bush'),
  tr('鲜花拱门', 'Flower Arch'),
  tr('复古花车', 'Flower Cart'),
];

/** 玩家「花丛」工具随机的种类数（第 6 种「灌木」只在自然里长） */
export const FLOWER_KINDS = 5;
/** 自然生长的绿灌木 */
export const BUSH_VARIANT = 5;

export function pickVariant(kind: Kind, rng: Rng): number {
  if (kind === 'tree') {
    const total = TREE_KINDS.reduce((s, k) => s + k.weight, 0);
    let r = rng.next() * total;
    for (let i = 0; i < TREE_KINDS.length; i++) {
      r -= TREE_KINDS[i].weight;
      if (r <= 0) return i;
    }
    return 0;
  }
  if (kind === 'flowers') return rng.int(0, FLOWER_KINDS - 1);
  if (kind === 'lamp') return rng.int(0, 2);
  return 0;
}

function plantMeshes(parent: THREE.Object3D, g: PlantGeo): void {
  if (g.wood) {
    const wood = new THREE.Mesh(g.wood, M.wood);
    wood.castShadow = wood.receiveShadow = true;
    parent.add(wood);
  }
  const leaves = new THREE.Mesh(g.leaves, M.foliage);
  leaves.castShadow = leaves.receiveShadow = true;
  parent.add(leaves);
}

function makeTree(ctx: EntityCtx, e: Entity): void {
  const rng = new Rng(e.state.seed);
  const tk = TREE_KINDS[e.state.variant] ?? TREE_KINDS[0];
  const g = tk.make(rng);
  // 和小岛上的树一样，根部略微埋进土里
  const holder = new THREE.Group();
  holder.position.y = -0.05;
  e.body.add(holder);
  plantMeshes(holder, g);
  e.label = tk.label;
  e.shapes = [{ t: 'circle', x: 0, z: 0, r: tk.trunk }];
  e.canopy = g.radius * 0.85;
  g.leaves.computeBoundingBox();
  const bb = g.leaves.boundingBox!.clone();
  bb.min.y = 0;
  e.pick = [bb];
  if (tk.glowCol) {
    const lp = lightPool(tk.glowCol, 0.95, 5.2);
    lp.position.set(0, 0.08, 0);
    e.body.add(lp);
  }
  if (tk.fallFX) {
    const [pCol, pEm] = tk.fallFX;
    const center = new THREE.Vector3(e.state.x, heightAt(e.state.x, e.state.z), e.state.z);
    const fx: FX = petals(center, 3.0, 5.0, tk.sakura ? 46 : 36, pCol, pEm);
    e.onPose = () => {
      center.set(e.state.x, heightAt(e.state.x, e.state.z), e.state.z);
    };
    e.onAttach(() => ctx.world.addFx(fx));
  }
  if (tk.sakura) {
    e.slots.push({
      id: `sakura-${e.id}-0`,
      entityId: e.id,
      kind: 'sakura',
      anchor: e.body,
      localOffset: new THREE.Vector3(0, 0.02, 1.35),
      localRotY: Math.PI,
      approachLocal: new THREE.Vector3(0, 0, 1.45),
      pose: 'admire',
      allowPair: true,
      mainPairOffset: new THREE.Vector3(-0.22, 0.02, 1.35),
      pairOffset: new THREE.Vector3(0.22, 0.02, 1.35),
      occupant: null,
    });
  }
}

// ---------------------------------------------------------------------------
// 花丛：绣球、玫瑰、薰衣草、郁金香花圃
// ---------------------------------------------------------------------------
const flowerGeo = new Map<FlowerKind, THREE.BufferGeometry>();
function flowerGeometry(kind: FlowerKind): THREE.BufferGeometry {
  let g = flowerGeo.get(kind);
  if (!g) flowerGeo.set(kind, (g = flowerKindGeometry(kind)));
  return g;
}

interface Bloom {
  kind: FlowerKind;
  x: number;
  z: number;
  color: string;
  s: number;
}

function ringOf(rng: Rng, out: Bloom[], kind: FlowerKind, colors: string[], n: number, r0: number, r1: number, s: [number, number]): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.jitter(0.3);
    const r = rng.range(r0, r1);
    out.push({ kind, x: Math.cos(a) * r, z: Math.sin(a) * r, color: rng.pick(colors), s: rng.range(s[0], s[1]) });
  }
}

function clusterOf(rng: Rng, out: Bloom[], kind: FlowerKind, colors: string[], n: number, radius: number, s: [number, number]): void {
  const main = rng.pick(colors);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = Math.min(radius, Math.abs(rng.gauss()) * radius * 0.5);
    out.push({ kind, x: Math.cos(a) * r, z: Math.sin(a) * r, color: rng.chance(0.15) ? rng.pick(colors) : main, s: rng.range(s[0], s[1]) });
  }
}

function makeFloralProp(e: Entity): void {
  const rng = new Rng(e.state.seed ^ 0x4f91);
  const kit = new Kit();
  const v = e.state.variant;
  e.label = FLOWER_LABELS[v] ?? '庭院花艺';

  if (v === 6) {
    // 🌸 鲜花拱门（白木格栅拱门 + 玫瑰紫藤花瀑 + 暖光小串灯；双柱占地，可直接跨在小路与汀步花径上！）
    const span = 1.06;
    const h = 1.88;
    const white = '#f9f4ea';
    const whiteTrim = '#e9e0d0';
    // 左右双侧白木格栅柱
    for (const s of [-1, 1]) {
      for (const dz of [-0.22, 0.22]) {
        kit.wood.add(rbox(0.085, h, 0.085, 0.014), { m: T(s * span, h * 0.5, dz), color: white });
      }
      kit.wood.add(rbox(0.16, 0.09, 0.58, 0.016), { m: T(s * span, 0.05, 0), color: whiteTrim });
      for (let r = 1; r <= 4; r++) {
        kit.wood.add(rbox(0.05, 0.045, 0.44, 0.01), { m: T(s * span, r * 0.36, 0), color: whiteTrim });
      }
    }
    // 半圆形白木拱顶
    const segs = 12;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI;
      const a1 = ((i + 1) / segs) * Math.PI;
      const am = (a0 + a1) * 0.5;
      const len = (Math.PI / segs) * span + 0.04;
      const ax = Math.cos(am) * span;
      const ay = h + Math.sin(am) * (span * 0.92);
      for (const dz of [-0.2, 0.2]) {
        kit.wood.add(rbox(len, 0.08, 0.075, 0.014), { m: T(ax, ay, dz, 0, 0, am - Math.PI / 2), color: white });
      }
      if (i % 2 === 0) {
        kit.wood.add(rbox(0.05, 0.05, 0.42, 0.01), { m: T(ax, ay, 0, 0, 0, am - Math.PI / 2), color: whiteTrim });
      }
    }
    // 缠绕全拱门的丰茂绿藤与玫瑰粉紫花瀑
    const flowerCols = [P.flowerPink, P.flowerRose, '#fff7ec', P.flowerLavender, '#ffb8cf'];
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * Math.PI;
      const px = Math.cos(a) * (span + 0.06);
      const py = h + Math.sin(a) * (span * 0.96);
      const pz = rng.jitter(0.24);
      kit.leaves.add(sphere(rng.range(0.16, 0.24), 7, 5), {
        m: T(px, py, pz, 0, 0, 0, 1.15, 0.9, 1.15),
        color: vary(P.leaf2, rng, 0.05, 0.04, 0.01),
        attrs: { wind: 0.14 },
      });
      for (let f = 0; f < 2; f++) {
        kit.flowers.add(sphere(rng.range(0.08, 0.13), 7, 5), {
          m: T(px + rng.jitter(0.16), py + rng.jitter(0.14), pz + rng.jitter(0.16)),
          color: rng.pick(flowerCols),
          attrs: { wind: 0.18 },
        });
      }
    }
    // 两侧立柱下垂花藤
    for (const s of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        const py = 0.55 + k * 0.24;
        const px = s * (span + rng.range(-0.08, 0.14));
        const pz = rng.jitter(0.24);
        kit.leaves.add(sphere(rng.range(0.13, 0.19), 7, 5), { m: T(px, py, pz), color: vary(P.leaf1, rng, 0.05, 0.04, 0) });
        if (k % 2 === 0) {
          kit.flowers.add(sphere(rng.range(0.075, 0.11), 6, 5), { m: T(px + s * 0.08, py + 0.05, pz + 0.1), color: rng.pick(flowerCols) });
        }
      }
    }
    // 拱顶内侧两盏小暖光星灯
    for (const ang of [Math.PI * 0.32, Math.PI * 0.68]) {
      const lx = Math.cos(ang) * (span - 0.12);
      const ly = h + Math.sin(ang) * (span * 0.84) - 0.12;
      kit.bulb.add(sphere(0.072, 7, 5), { m: T(lx, ly, 0), color: '#ffe18c' });
    }
    const group = kit.build(`floral-arch-${e.id}`);
    e.body.add(group);
    const lp = lightPool('#ffd994', 1.3, 5.2);
    lp.position.set(0, 0.07, 0);
    e.body.add(lp);
    // 仅双侧柱脚占地，允许完美跨在小路与汀步花径正上方！
    e.shapes = [
      { t: 'circle', x: -span, z: 0, r: 0.28 },
      { t: 'circle', x: span, z: 0, r: 0.28 },
    ];
    e.pick = [new THREE.Box3(new THREE.Vector3(-span - 0.3, -0.05, -0.45), new THREE.Vector3(span + 0.3, h + span + 0.2, 0.45))];
  } else {
    // 🛒 复古花车（法式奶油木轮鲜花手推车 + 粉白条纹遮阳篷 + 满满缤纷花篮）
    const cream = '#faf3e6';
    const wood = '#cfa171';
    const bedY = 0.56;
    // 车厢底座与木围栏
    kit.wood.add(rbox(1.36, 0.18, 0.82, 0.022), { m: T(0, bedY, 0), color: cream });
    kit.wood.add(rbox(1.4, 0.09, 0.06, 0.012), { m: T(0, bedY + 0.18, 0.38), color: wood });
    kit.wood.add(rbox(1.4, 0.09, 0.06, 0.012), { m: T(0, bedY + 0.18, -0.38), color: wood });
    // 双侧复古辐条大木轮
    for (const sz of [-0.46, 0.46]) {
      kit.wood.add(cyl(0.32, 0.32, 0.06, 14), { m: T(-0.18, 0.32, sz, Math.PI / 2, 0, 0), color: '#a57249' });
      kit.wood.add(cyl(0.24, 0.24, 0.07, 12), { m: T(-0.18, 0.32, sz, Math.PI / 2, 0, 0), color: cream });
      kit.metal.add(cyl(0.06, 0.06, 0.09, 8), { m: T(-0.18, 0.32, sz, Math.PI / 2, 0, 0), color: '#6b5a4e' });
    }
    // 前支撑腿与推车双把手
    for (const sz of [-0.28, 0.28]) {
      kit.wood.add(cyl(0.036, 0.042, bedY, 7), { m: T(0.48, bedY * 0.5, sz), color: wood });
      kit.wood.add(rbox(0.46, 0.055, 0.055, 0.015), { m: T(0.84, bedY + 0.08, sz, 0, 0, 0.22), color: '#9c6b43' });
    }
    // 四角细木撑杆 + 粉白条纹遮阳小顶篷
    const canopyY = 1.66;
    for (const sx of [-0.62, 0.62]) {
      for (const sz of [-0.36, 0.36]) {
        kit.wood.add(cyl(0.028, 0.032, canopyY - bedY, 7), { m: T(sx, (canopyY + bedY) * 0.5, sz), color: cream });
      }
    }
    const stripes = 5;
    const sw = 1.56 / stripes;
    for (let i = 0; i < stripes; i++) {
      const sx = -0.78 + (i + 0.5) * sw;
      const col = i % 2 === 0 ? '#f094a8' : '#fffaf0';
      kit.roof.add(rbox(sw + 0.005, 0.055, 0.56, 0.01), { m: T(sx, canopyY + 0.08, 0.24, 0.32, 0, 0), color: col });
      kit.roof.add(rbox(sw + 0.005, 0.055, 0.56, 0.01), { m: T(sx, canopyY + 0.08, -0.24, -0.32, 0, 0), color: col });
    }
    // 车厢内满满的陶土花盆与缤纷鲜花簇
    const potSpots: [number, number, string][] = [
      [-0.42, -0.14, P.flowerPink],
      [-0.42, 0.16, '#9fc4f2'],
      [0, -0.14, '#ffe178'],
      [0, 0.16, P.flowerRose],
      [0.42, -0.14, P.flowerLavender],
      [0.42, 0.16, '#ffb896'],
    ];
    for (const [px, pz, fCol] of potSpots) {
      kit.roof.add(cyl(0.13, 0.095, 0.22, 8), { m: T(px, bedY + 0.18, pz), color: '#cf7c5b' });
      kit.leaves.add(sphere(0.16, 7, 5), { m: T(px, bedY + 0.34, pz, 0, 0, 0, 1.1, 0.78, 1.1), color: vary(P.leaf2, rng, 0.04, 0.04, 0) });
      for (let b = 0; b < 3; b++) {
        kit.flowers.add(sphere(rng.range(0.068, 0.095), 7, 5), {
          m: T(px + rng.jitter(0.1), bedY + 0.42 + rng.range(0, 0.07), pz + rng.jitter(0.1)),
          color: fCol,
        });
      }
    }
    kit.bulb.add(sphere(0.075, 7, 5), { m: T(0, canopyY - 0.1, 0), color: '#ffe28e' });
    const group = kit.build(`flower-cart-${e.id}`);
    e.body.add(group);
    e.body.add(contactShadow(0.95, 0.65, 0.28));
    const lp = lightPool('#ffd98a', 1.2, 4.6);
    lp.position.set(0, 0.07, 0);
    e.body.add(lp);
    e.shapes = [{ t: 'rect', x0: -0.78, z0: -0.52, x1: 0.88, z1: 0.52 }];
    e.pick = [new THREE.Box3(new THREE.Vector3(-0.85, -0.05, -0.6), new THREE.Vector3(1.05, 1.9, 0.6))];
  }
}

function makeFlowers(_ctx: EntityCtx, e: Entity): void {
  if (e.state.variant >= 6) {
    makeFloralProp(e);
    return;
  }
  const rng = new Rng(e.state.seed);
  const blooms: Bloom[] = [];
  let shrub: PlantGeo | null = null;
  switch (e.state.variant) {
    case 0:
      shrub = hydrangea(rng, rng.range(0.78, 0.92));
      ringOf(rng, blooms, 'daisy', ['#ffffff', '#fff7ec', '#ffe9f0'], 12, 0.62, 0.95, [0.85, 1.1]);
      break;
    case 1:
      shrub = hydrangea(rng, rng.range(0.74, 0.86), [P.hydrangeaPink, '#f6c6dc', P.hydrangeaViolet]);
      ringOf(rng, blooms, 'cosmos', [P.flowerPink, '#ff9ec4', '#ffffff'], 10, 0.6, 0.95, [0.85, 1.15]);
      break;
    case 2:
      shrub = roseBush(rng, rng.range(0.74, 0.86));
      ringOf(rng, blooms, 'tulip', [P.flowerRose, P.flowerPink, '#fff1e6'], 11, 0.58, 0.92, [0.95, 1.2]);
      break;
    case 3:
      clusterOf(rng, blooms, 'lavender', [P.flowerLavender, '#9d7fd6', '#b7a0e8'], 46, 0.95, [0.95, 1.3]);
      clusterOf(rng, blooms, 'pom', [P.flowerPink, '#f7a8c9', '#ffd1e3'], 8, 0.7, [0.85, 1.05]);
      shrub = bush(rng, 0.42);
      break;
    case 4:
      clusterOf(rng, blooms, 'tulip', [P.flowerYellow, P.flowerCoral, P.flowerPink, '#fff1e6'], 30, 0.9, [0.95, 1.25]);
      clusterOf(rng, blooms, 'daisy', ['#ffffff', '#fff7ec'], 10, 1.0, [0.8, 1.0]);
      shrub = bush(rng, 0.46, [P.leafDark, P.leaf1, P.leaf3]);
      break;
    default:
      // 一团绿灌木，脚边几朵小雏菊
      shrub = bush(rng, rng.range(0.62, 1.0));
      ringOf(rng, blooms, 'daisy', ['#ffffff', '#fff7ec'], rng.int(0, 5), 0.6, 0.95, [0.75, 0.95]);
      break;
  }
  if (shrub) {
    const leaves = new THREE.Mesh(shrub.leaves, M.foliage);
    leaves.position.y = -0.05;
    leaves.castShadow = leaves.receiveShadow = true;
    e.body.add(leaves);
  }
  // 每种花一组实例；记下每朵的局部落点，落地后逐朵贴地
  const byKind = new Map<FlowerKind, Bloom[]>();
  for (const b of blooms) {
    if (!byKind.has(b.kind)) byKind.set(b.kind, []);
    byKind.get(b.kind)!.push(b);
  }
  const groups: { mesh: THREE.InstancedMesh; list: Bloom[]; base: THREE.Matrix4[] }[] = [];
  const q = new THREE.Quaternion();
  const c = new THREE.Color();
  for (const [kind, list] of byKind) {
    const mesh = new THREE.InstancedMesh(flowerGeometry(kind), M.flower, list.length);
    const base: THREE.Matrix4[] = [];
    list.forEach((b, i) => {
      q.setFromEuler(new THREE.Euler(rng.jitter(0.12), rng.range(0, Math.PI * 2), rng.jitter(0.12)));
      const m = new THREE.Matrix4().compose(new THREE.Vector3(b.x, 0, b.z), q, new THREE.Vector3(b.s, b.s * rng.range(0.85, 1.15), b.s));
      base.push(m);
      mesh.setMatrixAt(i, m);
      c.set(b.color).offsetHSL(rng.jitter(0.01), 0, rng.jitter(0.03));
      mesh.setColorAt(i, c);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    e.body.add(mesh);
    groups.push({ mesh, list, base });
  }
  const tmp = new THREE.Matrix4();
  const v = new THREE.Vector3();
  e.resnap = () => {
    // 每朵花按自己脚下的地面高度微调（局部坐标里的 y）
    e.root.updateMatrixWorld(true);
    for (const g of groups) {
      g.list.forEach((b, i) => {
        v.set(b.x, 0, b.z).applyMatrix4(e.root.matrixWorld);
        const dy = heightAt(v.x, v.z) - e.baseY - 0.01;
        tmp.copy(g.base[i]);
        tmp.elements[13] = dy;
        g.mesh.setMatrixAt(i, tmp);
      });
      g.mesh.instanceMatrix.needsUpdate = true;
    }
  };
  e.label = FLOWER_LABELS[e.state.variant] ?? '花丛';
  e.shapes = [{ t: 'circle', x: 0, z: 0, r: 0.85 }];
  e.pick = [new THREE.Box3(new THREE.Vector3(-0.95, -0.1, -0.95), new THREE.Vector3(0.95, 1.1, 0.95))];
  if (e.state.variant < FLOWER_KINDS) {
    e.slots.push({
      id: `flowers-${e.id}-0`,
      entityId: e.id,
      kind: 'flowers',
      anchor: e.body,
      localOffset: new THREE.Vector3(0, 0.02, 1.15),
      localRotY: Math.PI,
      approachLocal: new THREE.Vector3(0, 0, 1.25),
      pose: 'admire',
      allowPair: true,
      mainPairOffset: new THREE.Vector3(-0.2, 0.02, 1.15),
      pairOffset: new THREE.Vector3(0.2, 0.02, 1.15),
      occupant: null,
    });
  }
}

// ---------------------------------------------------------------------------
// 池塘：安静的绿水、岸石、睡莲、香蒲。水面先放好，地形挖好后再长出岸边细节。
// ---------------------------------------------------------------------------
export const POND_SIZE = { rx: 2.3, rz: 1.65 };
const POND_LABELS = [
  tr('睡莲池塘', 'Lily Pond'),
  tr('天鹅船池塘', 'Swan Pond'),
  tr('许愿河灯池', 'Lantern Pond'),
  tr('水中鸟居', 'Water Torii'),
  tr('湖心小亭', 'Lake Pavilion'),
  tr('游湖天鹅船', 'Swan Boat'),
  tr('许愿河灯群', 'Lotus Lanterns'),
];

/** 是否为可放在自由水系或浅海上的水上奇观物件（不挖地形） */
export function isWaterProp(e: { kind: Kind; state?: { variant: number }; variant?: number }): boolean {
  const v = e.state ? e.state.variant : (e.variant ?? 0);
  return e.kind === 'pond' && v >= 3;
}

function makeWaterProp(ctx: EntityCtx, e: Entity): void {
  const pv = e.state.variant;
  const rng = new Rng(e.state.seed ^ 0x71e3);
  e.label = POND_LABELS[pv] ?? '水上奇观';
  const kit = new Kit();

  if (pv === 3) {
    // ⛩️ 水中鸟居（宫岛/严岛神社同款朱红大鸟居，带两侧稚儿柱、黑顶笠木、金匾与暖光提灯）
    const red = '#d84737';
    const redDark = '#b83528';
    const cap = '#2f3138';
    const gold = '#f2c75c';
    const span = 1.15;
    const h = 3.25;
    // 主柱（伸入水底 1.8m 确保深浅水都稳稳立住）
    for (const s of [-1, 1]) {
      kit.wood.add(cyl(0.145, 0.17, h + 1.8, 12), { m: T(s * span, (h - 1.8) * 0.5, 0), color: red });
      // 水面附近黑石基座箍
      kit.stone.add(cyl(0.21, 0.24, 0.65, 10), { m: T(s * span, 0.08, 0), color: '#3b3c42' });
      // 严岛风格前后辅助稚儿柱（双侧四脚撑）
      for (const zSign of [-1, 1]) {
        kit.wood.add(cyl(0.085, 0.1, 1.9, 9), { m: T(s * span, 0.35, zSign * 0.46), color: redDark });
        kit.wood.add(rbox(0.12, 0.12, 0.58, 0.015), { m: T(s * span, 1.15, zSign * 0.23), color: redDark });
        kit.stone.add(rbox(0.22, 0.08, 0.24, 0.015), { m: T(s * span, 1.32, zSign * 0.46), color: cap });
      }
      // 柱顶岛木托
      kit.wood.add(cyl(0.19, 0.16, 0.12, 10), { m: T(s * span, h - 0.16, 0), color: cap });
    }
    // 下横梁（贯）
    kit.wood.add(rbox(span * 2.85, 0.18, 0.14, 0.02), { m: T(0, h - 0.72, 0), color: red });
    // 上横梁（岛木）与微微上翘的笠木黑顶
    kit.wood.add(rbox(span * 3.1, 0.2, 0.24, 0.025), { m: T(0, h - 0.06, 0), color: red });
    kit.wood.add(rbox(span * 2.2, 0.14, 0.32, 0.02), { m: T(0, h + 0.12, 0), color: cap });
    // 两侧上翘飞檐端头
    for (const s of [-1, 1]) {
      kit.wood.add(rbox(0.95, 0.15, 0.32, 0.02), { m: T(s * (span + 0.38), h + 0.18, 0, 0, 0, s * 0.16), color: cap });
      kit.wood.add(rbox(0.86, 0.14, 0.22, 0.02), { m: T(s * (span + 0.34), h + 0.03, 0, 0, 0, s * 0.14), color: red });
    }
    // 中央神额牌匾（黑漆金框）
    kit.wood.add(rbox(0.46, 0.56, 0.09, 0.018), { m: T(0, h - 0.38, 0), color: '#27252a' });
    kit.metal.add(rbox(0.52, 0.62, 0.05, 0.015), { m: T(0, h - 0.38, 0), color: gold });
    // 挂在贯梁下的两盏暖光祈愿提灯
    for (const s of [-0.62, 0.62]) {
      kit.wood.add(cyl(0.012, 0.012, 0.24, 5), { m: T(s, h - 0.9, 0), color: '#3b332d' });
      kit.bulb.add(sphere(0.14, 8, 6), { m: T(s, h - 1.12, 0, 0, 0, 0, 0.85, 1.22, 0.85), color: '#ffcb72' });
      kit.wood.add(cyl(0.09, 0.09, 0.04, 8), { m: T(s, h - 0.96, 0), color: '#3b332d' });
      kit.wood.add(cyl(0.08, 0.08, 0.04, 8), { m: T(s, h - 1.28, 0), color: '#3b332d' });
    }
    const lp = lightPool('#ffbc70', 1.65, 6.5);
    lp.position.set(0, 0.08, 0);
    e.body.add(lp);
    e.shapes = [{ t: 'rect', x0: -1.45, z0: -0.65, x1: 1.45, z1: 0.65 }];
    e.pick = [new THREE.Box3(new THREE.Vector3(-1.85, -0.2, -0.7), new THREE.Vector3(1.85, 3.65, 0.7))];
    e.slots.push({
      id: `torii-${e.id}-0`,
      entityId: e.id,
      kind: 'torii',
      anchor: e.body,
      localOffset: new THREE.Vector3(0, 0.04, 1.95),
      localRotY: Math.PI,
      approachLocal: new THREE.Vector3(0, 0, 2.05),
      pose: 'admire',
      allowPair: true,
      mainPairOffset: new THREE.Vector3(-0.24, 0.04, 1.95),
      pairOffset: new THREE.Vector3(0.24, 0.04, 1.95),
      occupant: null,
    });
  } else if (pv === 4) {
    // 🏮 湖心小亭（水上架空亲水观景木亭 + 四角翘檐 + 暖光吊灯 + 休闲木凳）
    const deckY = 0.42;
    const hw = 1.18;
    // 4 根深扎水底的木桥桩 + 十字托梁
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        kit.wood.add(cyl(0.1, 0.115, 2.2, 8), { m: T(sx * (hw - 0.14), deckY - 1.1, sz * (hw - 0.14)), color: P.woodDark });
      }
    }
    // 木甲板平台
    kit.wood.add(rbox(hw * 2.15, 0.14, hw * 2.15, 0.025), { m: T(0, deckY, 0), color: '#c79765' });
    // 三面亲水护栏（正面留入口）
    for (const side of ['back', 'left', 'right'] as const) {
      const rx = side === 'left' ? -hw : side === 'right' ? hw : 0;
      const rz = side === 'back' ? -hw : 0;
      const rot = side === 'back' ? 0 : Math.PI / 2;
      kit.wood.add(rbox(hw * 2.0, 0.075, 0.075, 0.015), { m: T(rx, deckY + 0.68, rz, 0, rot, 0), color: '#9c6c45' });
      kit.wood.add(rbox(hw * 2.0, 0.055, 0.055, 0.012), { m: T(rx, deckY + 0.36, rz, 0, rot, 0), color: '#b07f55' });
    }
    // 亭内长凳
    kit.wood.add(rbox(1.35, 0.08, 0.36, 0.015), { m: T(0, deckY + 0.34, -0.68), color: '#d7aa78' });
    for (const sx of [-0.48, 0.48]) {
      kit.wood.add(rbox(0.08, 0.32, 0.3, 0.012), { m: T(sx, deckY + 0.16, -0.68), color: '#8a5d3b' });
    }
    // 4 根朱红/暖木亭柱
    const postH = 2.05;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        kit.wood.add(cyl(0.078, 0.088, postH, 9), { m: T(sx * (hw - 0.12), deckY + postH * 0.5, sz * (hw - 0.12)), color: '#b8503e' });
      }
    }
    // 屋檐桁架与童话歇山四角屋顶
    const roofY = deckY + postH;
    kit.wood.add(rbox(hw * 2.45, 0.12, hw * 2.45, 0.02), { m: T(0, roofY, 0), color: '#f3ead9' });
    kit.roof.add(cyl(0.14, hw * 1.92, 1.08, 4), { m: T(0, roofY + 0.56, 0, 0, Math.PI / 4, 0), color: '#c86a51' });
    kit.metal.add(sphere(0.14, 8, 6), { m: T(0, roofY + 1.15, 0), color: '#f2c75c' });
    // 檐下中央暖光吊灯
    kit.wood.add(cyl(0.015, 0.015, 0.32, 5), { m: T(0, roofY - 0.18, 0), color: '#453b34' });
    kit.bulb.add(sphere(0.17, 9, 7), { m: T(0, roofY - 0.42, 0, 0, 0, 0, 0.9, 1.2, 0.9), color: '#ffd47e' });
    const lp = lightPool('#ffd07c', 1.7, 6.8);
    lp.position.set(0, deckY + 0.12, 0);
    e.body.add(lp);
    e.shapes = [{ t: 'rect', x0: -1.35, z0: -1.35, x1: 1.35, z1: 1.35 }];
    e.pick = [new THREE.Box3(new THREE.Vector3(-1.5, -0.2, -1.5), new THREE.Vector3(1.5, 3.7, 1.5))];
    e.slots.push({
      id: `pavilion-${e.id}-0`,
      entityId: e.id,
      kind: 'pavilion',
      anchor: e.body,
      localOffset: new THREE.Vector3(0, deckY + 0.36, -0.62),
      localRotY: 0,
      approachLocal: new THREE.Vector3(0, 0, 1.55),
      pose: 'sit',
      allowPair: true,
      mainPairOffset: new THREE.Vector3(-0.32, deckY + 0.36, -0.62),
      pairOffset: new THREE.Vector3(0.32, deckY + 0.36, -0.62),
      occupant: null,
    });
  } else if (pv === 5) {
    // 🦢 游湖天鹅船（直接漂浮在人工湖、运河或浅海上，随水波轻盈晃动！）
    const swanBoat = buildSwanBoatMesh(new Rng(e.state.seed ^ 0x41));
    swanBoat.scale.setScalar(1.12);
    swanBoat.position.set(0, 0.03, 0);
    e.body.add(swanBoat);
    const phase = (e.state.seed % 1000) * 0.01;
    const dummy = new THREE.Object3D();
    e.onAttach(() =>
      ctx.world.addFx({
        object: dummy,
        update(_dt, time) {
          swanBoat.position.y = 0.03 + Math.sin(time * 1.5 + phase) * 0.032;
          swanBoat.rotation.z = Math.sin(time * 1.15 + phase) * 0.06;
          swanBoat.rotation.x = Math.cos(time * 0.95 + phase) * 0.035;
          swanBoat.rotation.y = Math.sin(time * 0.45 + phase) * 0.18;
        },
      }),
    );
    const lp = lightPool('#ffe2a0', 1.15, 4.4);
    lp.position.set(0, 0.08, 0);
    e.body.add(lp);
    e.shapes = [{ t: 'circle', x: 0, z: 0, r: 0.95 }];
    e.pick = [new THREE.Box3(new THREE.Vector3(-0.95, -0.1, -1.1), new THREE.Vector3(0.95, 1.3, 1.1))];
    e.slots.push({
      id: `water-swan-${e.id}-0`,
      entityId: e.id,
      kind: 'swan_boat',
      anchor: swanBoat,
      localOffset: new THREE.Vector3(0, 0.24, -0.06),
      localRotY: 0,
      approachLocal: new THREE.Vector3(0, 0, 1.45),
      pose: 'boat',
      allowPair: true,
      mainPairOffset: new THREE.Vector3(-0.14, 0.24, -0.06),
      pairOffset: new THREE.Vector3(0.14, 0.24, -0.06),
      occupant: null,
    });
  } else {
    // 🪷 许愿河灯群（6 盏发光莲花河灯漂浮簇，夜间水波流光）
    const cluster = new THREE.Group();
    const coords: [number, number, number][] = [
      [0, 0, 1.15],
      [0.62, 0.34, 0.95],
      [-0.58, 0.28, 1.0],
      [0.24, -0.64, 0.9],
      [-0.42, -0.54, 0.85],
      [0.78, -0.32, 0.82],
    ];
    const petalCols = ['#ffb7cf', '#fff4df', '#ffd0a6', '#f7a6c8', '#fff8eb', '#ffc4d6'];
    const lanternMeshes: { mesh: THREE.Object3D; ph: number }[] = [];
    for (let i = 0; i < coords.length; i++) {
      const [lx, lz, sc] = coords[i];
      const lk = new Kit();
      lk.leaves.add(cyl(0.24 * sc, 0.24 * sc, 0.022, 9), { m: T(0, 0.02, 0), color: vary('#58944c', rng, 0.04, 0.04, 0) });
      for (let p = 0; p < 6; p++) {
        const a = (p / 6) * Math.PI * 2;
        lk.flowers.add(sphere(0.088 * sc, 7, 5), {
          m: T(Math.cos(a) * 0.095 * sc, 0.075 * sc, Math.sin(a) * 0.095 * sc, 0, a, 0, 1.25, 0.72, 0.75),
          color: petalCols[i % petalCols.length],
        });
      }
      lk.bulb.add(sphere(0.068 * sc, 7, 5), { m: T(0, 0.115 * sc, 0), color: '#ffe38d' });
      const lg = lk.build(`lotus-${i}`);
      lg.position.set(lx, 0, lz);
      cluster.add(lg);
      lanternMeshes.push({ mesh: lg, ph: i * 1.17 + (e.state.seed % 100) * 0.1 });
    }
    e.body.add(cluster);
    const dummy = new THREE.Object3D();
    e.onAttach(() =>
      ctx.world.addFx({
        object: dummy,
        update(_dt, time) {
          for (const item of lanternMeshes) {
            item.mesh.position.y = Math.sin(time * 1.65 + item.ph) * 0.024;
            item.mesh.rotation.y = Math.sin(time * 0.55 + item.ph) * 0.22;
          }
        },
      }),
    );
    const lp = lightPool('#ffd780', 1.9, 6.4);
    lp.position.set(0, 0.08, 0);
    e.body.add(lp);
    e.shapes = [{ t: 'circle', x: 0, z: 0, r: 0.95 }];
    e.pick = [new THREE.Box3(new THREE.Vector3(-1.05, -0.1, -1.05), new THREE.Vector3(1.05, 0.65, 1.05))];
    e.slots.push({
      id: `lotus-${e.id}-0`,
      entityId: e.id,
      kind: 'lotus',
      anchor: e.body,
      localOffset: new THREE.Vector3(0, 0.02, 1.5),
      localRotY: Math.PI,
      approachLocal: new THREE.Vector3(0, 0, 1.62),
      pose: 'wish',
      allowPair: true,
      mainPairOffset: new THREE.Vector3(-0.24, 0.02, 1.5),
      pairOffset: new THREE.Vector3(0.24, 0.02, 1.5),
      occupant: null,
    });
  }

  if (pv === 3 || pv === 4) {
    const group = kit.build(`waterprop-${e.id}`);
    e.body.add(group);
  }
}

function makePond(ctx: EntityCtx, e: Entity): void {
  if (isWaterProp(e)) {
    makeWaterProp(ctx, e);
    return;
  }
  const { rx, rz } = POND_SIZE;
  const pv = Math.max(0, Math.min(2, e.state.variant || 0));
  e.label = POND_LABELS[pv] ?? '池塘';
  const material = makeWaterMaterial({
    level: 0,
    depth: ctx.depth,
    calm: 1,
    shallow: '#8fd3bd',
    mid: '#4f9f93',
    deep: '#2f6f73',
    alphaShallow: 0.5,
    swell: 0,
  });
  material.userData.isPond = true;
  const geo = new THREE.CircleGeometry(Math.max(rx, rz) + 0.8, 64);
  geo.rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(geo, material);
  water.renderOrder = 3;
  water.userData.treatAsOpaque = true;
  water.userData.noGhost = true;
  water.name = 'pond-water';
  e.body.add(water);
  const decor = new THREE.Group();
  decor.name = 'pond-decor';
  e.body.add(decor);
  let swanBoat: THREE.Group | null = null;
  if (pv === 1) {
    swanBoat = buildSwanBoatMesh(new Rng(e.state.seed ^ 0x41));
    swanBoat.position.set(-rx * 0.14, 0.02, rz * 0.06);
    e.body.add(swanBoat);
    const phase = (e.state.seed % 1000) * 0.01;
    const baseYaw = swanBoat.rotation.y;
    let swanOccupied = false;
    let cruiseAngle = 0;
    let cruiseBlend = 0;
    const dummy = new THREE.Object3D();
    e.onAttach(() =>
      ctx.world.addFx({
        object: dummy,
        update(dt, time) {
          if (!swanBoat) return;
          cruiseBlend += ((swanOccupied ? 1 : 0) - cruiseBlend) * Math.min(1, dt * 1.8);
          if (cruiseBlend > 0.01) {
            cruiseAngle += dt * 0.42 * cruiseBlend;
            const orbitRx = rx * 0.42;
            const orbitRz = rz * 0.36;
            const cx = Math.cos(cruiseAngle) * orbitRx;
            const cz = Math.sin(cruiseAngle) * orbitRz;
            const vx = -Math.sin(cruiseAngle) * orbitRx;
            const vz = Math.cos(cruiseAngle) * orbitRz;
            swanBoat.position.x = THREE.MathUtils.lerp(-rx * 0.14, cx, cruiseBlend);
            swanBoat.position.z = THREE.MathUtils.lerp(rz * 0.06, cz, cruiseBlend);
            const targetYaw = Math.atan2(vx, vz);
            let dy = targetYaw - swanBoat.rotation.y;
            while (dy > Math.PI) dy -= Math.PI * 2;
            while (dy < -Math.PI) dy += Math.PI * 2;
            swanBoat.rotation.y += dy * Math.min(1, dt * 3.5);
          } else {
            swanBoat.position.x += (-rx * 0.14 - swanBoat.position.x) * Math.min(1, dt * 2.0);
            swanBoat.position.z += (rz * 0.06 - swanBoat.position.z) * Math.min(1, dt * 2.0);
            swanBoat.rotation.y = baseYaw + Math.sin(time * 0.4 + phase) * 0.14;
          }
          swanBoat.position.y = 0.02 + Math.sin(time * 1.45 + phase) * (0.028 + cruiseBlend * 0.015);
          swanBoat.rotation.z = Math.sin(time * 1.1 + phase) * 0.055;
          swanBoat.rotation.x = Math.cos(time * 0.9 + phase) * 0.035;
        },
      }),
    );
    e.slots.push({
      id: `swan-${e.id}-0`,
      entityId: e.id,
      kind: 'swan_boat',
      anchor: swanBoat,
      localOffset: new THREE.Vector3(0, 0.24, -0.06),
      localRotY: 0,
      approachLocal: new THREE.Vector3(-rx * 0.92, 0, rz * 0.48),
      pose: 'boat',
      allowPair: true,
      mainPairOffset: new THREE.Vector3(-0.14, 0.24, -0.06),
      pairOffset: new THREE.Vector3(0.14, 0.24, -0.06),
      occupant: null,
      onEnter: () => {
        swanOccupied = true;
      },
      onLeave: () => {
        swanOccupied = false;
      },
    });
  }
  if (pv === 1 || pv === 2) {
    const pool = lightPool('#ffd78c', pv === 2 ? 1.85 : 1.45, 6.2);
    pool.position.set(0, 0.08, 0);
    e.body.add(pool);
  }
  // 预览与拖动时：一片淡淡的水色椭圆（还没挖地，真的水面会全是泡沫）
  const diskGeo = new THREE.CircleGeometry(1, 48);
  diskGeo.rotateX(-Math.PI / 2);
  diskGeo.scale(rx, 1, rz);
  const disk = new THREE.Mesh(
    diskGeo,
    new THREE.MeshBasicMaterial({ color: '#7fcfc0', transparent: true, opacity: 0.55, depthWrite: false }),
  );
  disk.position.y = 0.06;
  disk.renderOrder = 4;
  disk.visible = false;
  disk.userData.noGhost = true;
  e.body.add(disk);
  e.preview = (on) => {
    water.visible = !on;
    decor.visible = !on;
    if (swanBoat) swanBoat.visible = !on;
    disk.visible = on;
  };
  e.onAttach(() => {
    ctx.world.addPondMaterial(material);
    return () => ctx.world.removePondMaterial(material);
  });
  e.onPose = () => {
    material.uniforms.uLevel.value = e.pond ? e.pond.level : e.baseY;
  };
  e.resnap = () => {
    // 岸边细节依赖挖好的地形：每次落定后重新长
    for (const ch of [...decor.children]) {
      decor.remove(ch);
      (ch as THREE.Mesh).geometry.dispose();
    }
    if (!e.pond) return;
    e.root.updateMatrixWorld(true);
    const inv = e.root.matrixWorld.clone().invert();
    const parts = pondDecor(new Rng(e.state.seed), e.pond, pv);
    for (const [geo2, mat] of parts) {
      geo2.applyMatrix4(inv);
      const m = new THREE.Mesh(geo2, mat);
      m.castShadow = m.receiveShadow = true;
      decor.add(m);
    }
  };
  e.shapes = [{ t: 'ellipse', rx: rx + 0.35, rz: rz + 0.35 }];
  e.pick = [new THREE.Box3(new THREE.Vector3(-rx - 0.3, -0.6, -rz - 0.3), new THREE.Vector3(rx + 0.3, pv === 1 ? 1.05 : 0.5, rz + 0.3))];
}

/** 与小岛原有池塘相同的岸边细节，按任意椭圆池塘生成（世界坐标），支持天鹅船与许愿河灯变体 */
function pondDecor(rng: Rng, q: PondDef, variant = 0): [THREE.BufferGeometry, THREE.Material][] {
  const stones = new GeoBuilder();
  const solids = new GeoBuilder();
  const foliage = new GeoBuilder(['wind']);
  const bulbs = new GeoBuilder();
  const shore = (a: number, inside: number) => {
    let r = 0.3;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    while (r < 8 && ellipseDistance(q, q.x + dx * r, q.z + dz * r) < inside) r += 0.04;
    return r;
  };
  const perim = 2 * Math.PI * Math.sqrt((q.rx * q.rx + q.rz * q.rz) / 2);
  const n = Math.floor(perim / 0.55);
  for (let i = 0; i < n; i++) {
    if (rng.chance(0.22)) continue;
    const a = (i / n) * Math.PI * 2 + rng.jitter(0.05);
    const r = shore(a, 0.05);
    const x = q.x + Math.cos(a) * (r + rng.range(-0.05, 0.25));
    const z = q.z + Math.sin(a) * (r + rng.range(-0.05, 0.25));
    const size = rng.range(0.16, 0.32);
    const g = rockGeometry(rng, size, 0.45, rng.range(0.45, 0.6));
    stones.add(g, { m: T(x, heightAt(x, z) - size * 0.18, z, rng.jitter(0.2), rng.range(0, 6.3), rng.jitter(0.2)), keep: true });
  }
  // 睡莲叶与睡莲花
  const padShape = new THREE.Shape();
  padShape.absarc(0, 0, 1, 0.28, Math.PI * 2 - 0.02, false);
  padShape.lineTo(0, 0);
  const padGeo = extrude(padShape, 0.012, 0.006, 1, 18);
  padGeo.rotateX(-Math.PI / 2);
  const padCols = ['#5a9a4a', '#6aa955', '#4f8c46', '#78b25c'];
  let pads = 0;
  for (let i = 0; i < 60 && pads < 9; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0.2, 1.0);
    const x = q.x + Math.cos(a) * r * q.rx * 0.85;
    const z = q.z + Math.sin(a) * r * q.rz * 0.85;
    if (ellipseDistance(q, x, z) > -0.4) continue;
    const s = rng.range(0.15, 0.27);
    solids.add(padGeo, { m: T(x, q.level + 0.012, z, 0, rng.range(0, 6.3), 0, s, 1, s), color: new THREE.Color(rng.pick(padCols)) });
    pads++;
    if (rng.chance(0.4)) {
      const pink = rng.chance(0.7) ? '#f7b6cf' : '#fff6f2';
      const cy = q.level + 0.04;
      for (let layer = 0; layer < 2; layer++) {
        const petalsN = layer === 0 ? 8 : 6;
        for (let k = 0; k < petalsN; k++) {
          const pa = (k / petalsN) * Math.PI * 2 + layer * 0.3;
          const pr = layer === 0 ? 0.055 : 0.032;
          solids.add(sphere(1, 6, 4), {
            m: T(x + Math.cos(pa) * pr, cy + layer * 0.02, z + Math.sin(pa) * pr, 0, -pa, layer === 0 ? 0.55 : 0.95, 0.05, 0.012, 0.022),
            color: pink,
          });
        }
      }
      solids.add(sphere(0.018, 8, 6), { m: T(x, cy + 0.03, z), color: '#ffd45e' });
    }
  }
  // 芦苇与香蒲
  for (let i = 0; i < 4; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = shore(a, -0.15);
    const cx = q.x + Math.cos(a) * r;
    const cz = q.z + Math.sin(a) * r;
    const blades = rng.int(6, 10);
    for (let k = 0; k < blades; k++) {
      const x = cx + rng.jitter(0.2);
      const z = cz + rng.jitter(0.2);
      const y = Math.max(heightAt(x, z), q.level) - 0.05;
      const h = rng.range(0.5, 0.95);
      const la = rng.range(0, Math.PI * 2);
      const lean = rng.range(0.05, 0.2);
      const top = new THREE.Vector3(x + Math.cos(la) * lean, y + h, z + Math.sin(la) * lean);
      const mid = new THREE.Vector3(x + Math.cos(la) * lean * 0.3, y + h * 0.5, z + Math.sin(la) * lean * 0.3);
      foliage.add(taperTube([new THREE.Vector3(x, y, z), mid, top], (t) => 0.018 * (1 - t) + 0.002, 4, 5), {
        color: vary(rng.pick(['#5f9a4a', '#77ad57', '#8bb862']), rng, 0.02, 0.02, 0),
        attrs: { wind: (p) => Math.max(0, (p.y - y) / h) * 0.9 },
      });
      if (rng.chance(0.3)) {
        foliage.add(sphere(1, 8, 6), {
          m: T(mid.x * 0.15 + top.x * 0.85, y + h * 0.82, mid.z * 0.15 + top.z * 0.85, 0, 0, 0, 0.028, 0.09, 0.028),
          color: '#7a4e33',
          attrs: { wind: 0.75 },
        });
      }
    }
  }
  if (variant === 1) {
    buildPondLotusLanterns(solids, bulbs, q, rng, 5);
  } else if (variant === 2) {
    buildPondLotusLanterns(solids, bulbs, q, rng, 9);
  }
  const out: [THREE.BufferGeometry, THREE.Material][] = [];
  if (stones.count) out.push([stones.build(), M.stone]);
  if (solids.count) out.push([solids.build(), M.foliageStatic]);
  if (foliage.count) out.push([foliage.build(), M.foliage]);
  if (bulbs.count) out.push([bulbs.build(), M.lantern]);
  return out;
}

/**
 * 释放一个不会再回到世界里的物件（预览、被丢弃的历史记录）。
 * 花型几何有缓存，这些都不能释放；只释放它自己独有的部分。
 */
export function disposeEntity(e: Entity): void {
  e.deactivate();
  const ownGeometry = e.state.seed >= 0;
  e.body.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if ((m as THREE.InstancedMesh).isInstancedMesh) {
      // 实例矩阵是每个物件自己的
      (m as THREE.InstancedMesh).dispose();
      return;
    }
    if (!ownGeometry) return;
    m.geometry.dispose();
    const mat = m.material as THREE.Material;
    if ((mat as THREE.ShaderMaterial).isShaderMaterial || m.userData.noGhost) mat.dispose();
  });
}

// ---------------------------------------------------------------------------
// 生活与庭院奇观（lamp 大类 variants 0..9）：
//   0: 铁艺路灯 | 1: 乡村木灯 | 2: 现代路灯 | 3: 月亮花灯
//   4: 草莓野餐 | 5: 篝火露营 | 6: 花藤秋千 | 7: 许愿喷泉
//   8: 旋转木马（带动态旋转与起伏动画） | 9: 热气球（带轻盈悬浮呼吸动画）
// ---------------------------------------------------------------------------
export const LAMP_LABELS = [
  tr('铁艺路灯', 'Street Lamp'),
  tr('乡村木灯', 'Wooden Lamp'),
  tr('现代路灯', 'Modern Lamp'),
  tr('月亮花灯', 'Moon Lantern'),
  tr('草莓野餐', 'Strawberry Picnic'),
  tr('篝火露营', 'Campfire Tent'),
  tr('花藤秋千', 'Floral Swing'),
  tr('许愿喷泉', 'Wishing Fountain'),
  tr('旋转木马', 'Carousel'),
  tr('马卡龙热气球', 'Hot-Air Balloon'),
  tr('沙滩遮阳伞', 'Beach Parasol'),
  tr('发光贩卖机', 'Vending Machine'),
  tr('铁道候车亭', 'Rail Shelter'),
  tr('许愿绘马架', 'Wish Plaque Rack'),
  tr('浪漫摩天轮', 'Ferris Wheel'),
  tr('荷兰大风车', 'Windmill'),
  tr('中式飞檐古塔', 'Seaside Pagoda'),
  tr('星海天文台', 'Observatory'),
  tr('初雪星愿圣诞树', 'First Snow Tree'),
  tr('星海月光神树', 'Starlight Tree'),
  tr('茅草小棚 Lv.1', 'Thatch Hut Lv.1'),
  tr('温暖农舍 Lv.2', 'Farmhouse Lv.2'),
  tr('庭院农庄 Lv.3', 'Homestead Lv.3'),
  tr('青菜田畦', 'Veggie Plot'),
  tr('金黄麦田', 'Wheat Field'),
];

/** 全岛限量 1 座的稀世奇观 / 活动限定地标编号 */
export const CAPPED_LANDMARK_VARIANTS = new Set<number>([17, 18, 19]);

/** 是否允许直接摆在金色沙滩上的海滨生活摆件 */
export function isBeachLamp(e: Entity): boolean {
  return e.kind === 'lamp' && e.state.variant === 10;
}

function makeLamp(ctx: EntityCtx, e: Entity): void {
  const rng = new Rng(e.state.seed);
  const kit = new Kit();
  const v = Math.max(0, Math.min(24, e.state.variant ?? 0));
  let r = 0.28;
  let aoRx = 0.55;
  let aoRz = 0.55;
  let aoStrength = 0.24;
  let pickBox = new THREE.Box3(new THREE.Vector3(-0.4, 0, -0.4), new THREE.Vector3(0.4, v === 2 ? 3.1 : 2.8, 0.85));

  const fxOrigin = new THREE.Vector3(e.state.x, heightAt(e.state.x, e.state.z), e.state.z);
  const fireOffset = new THREE.Vector3();
  let useFireOffset = false;
  const syncFxOrigin = () => {
    const gy = e.baseY || heightAt(e.state.x, e.state.z);
    if (useFireOffset) {
      const c = Math.cos(e.state.rot);
      const s = Math.sin(e.state.rot);
      const wx = e.state.x + fireOffset.x * c + fireOffset.z * s;
      const wz = e.state.z - fireOffset.x * s + fireOffset.z * c;
      fxOrigin.set(wx, gy + fireOffset.y, wz);
    } else {
      fxOrigin.set(e.state.x, gy, e.state.z);
    }
  };
  e.onPose = syncFxOrigin;

  if (v === 0) {
    lampPost(kit, rng, 0, 0, 0);
  } else if (v === 1) {
    rusticLampPost(kit, rng, 0, 0, 0, 0);
  } else if (v === 2) {
    modernLampPost(kit, rng, 0, 0, 0, 0);
  } else if (v === 3) {
    moonFlowerLamp(kit, rng);
    r = 0.36;
    aoRx = 0.66;
    aoRz = 0.66;
    aoStrength = 0.28;
    pickBox = new THREE.Box3(new THREE.Vector3(-0.45, 0, -0.45), new THREE.Vector3(0.45, 2.8, 0.96));
    const dustFx = fairyDust(fxOrigin, 0.95, 2.35, 18);
    e.onAttach(() => {
      syncFxOrigin();
      return ctx.world.addFx(dustFx);
    });
    e.slots.push({
      id: `moonlamp-${e.id}-0`,
      entityId: e.id,
      kind: 'moon_lamp',
      anchor: e.body,
      localOffset: new THREE.Vector3(0, 0.02, 0.95),
      localRotY: Math.PI,
      approachLocal: new THREE.Vector3(0, 0, 1.05),
      pose: 'admire',
      allowPair: true,
      mainPairOffset: new THREE.Vector3(-0.22, 0.02, 0.95),
      pairOffset: new THREE.Vector3(0.22, 0.02, 0.95),
      occupant: null,
    });
  } else if (v === 4) {
    strawberryPicnic(kit, rng);
    r = 0.98;
    aoRx = 1.24;
    aoRz = 1.12;
    aoStrength = 0.22;
    pickBox = new THREE.Box3(new THREE.Vector3(-1.05, 0, -1.0), new THREE.Vector3(1.05, 2.4, 1.0));
    e.slots.push(
      {
        id: `picnic-${e.id}-0`,
        entityId: e.id,
        kind: 'picnic',
        anchor: e.body,
        localOffset: new THREE.Vector3(-0.48, 0.12, 0.42),
        localRotY: Math.atan2(0.6, -0.36),
        approachLocal: new THREE.Vector3(-0.62, 0, 1.1),
        pose: 'sit',
        allowPair: true,
        mainPairOffset: new THREE.Vector3(-0.48, 0.12, 0.42),
        pairOffset: new THREE.Vector3(0.54, 0.12, 0.36),
        occupant: null,
      },
      {
        id: `picnic-${e.id}-1`,
        entityId: e.id,
        kind: 'picnic',
        anchor: e.body,
        localOffset: new THREE.Vector3(0.54, 0.12, 0.36),
        localRotY: Math.atan2(-0.42, -0.3),
        approachLocal: new THREE.Vector3(0.75, 0, 1.05),
        pose: 'sit',
        occupant: null,
      },
    );
  } else if (v === 5) {
    const anim = campfireTent(kit, rng);
    r = 0.98;
    aoRx = 1.26;
    aoRz = 1.32;
    aoStrength = 0.3;
    pickBox = new THREE.Box3(new THREE.Vector3(-1.05, 0, -1.15), new THREE.Vector3(1.05, 1.68, 1.08));
    fireOffset.copy(anim.fireLocal);
    useFireOffset = true;
    const embersFx = campfireEmbers(fxOrigin, 28);
    const phase = (e.state.seed % 1000) * 0.01;
    const dummy = new THREE.Object3D();
    e.onAttach(() => {
      syncFxOrigin();
      const offEmbers = ctx.world.addFx(embersFx);
      const offFlame = ctx.world.addFx({
        object: dummy,
        update(_dt, time) {
          const pulse = 0.92 + Math.sin(time * 9.5 + phase) * 0.08 + Math.sin(time * 16.3 + phase) * 0.05;
          anim.flames.scale.set(0.95 + (1 - pulse) * 0.3, pulse * 1.08, 0.95 + (1 - pulse) * 0.3);
          anim.flames.rotation.y = time * 1.4 + phase;
        },
      });
      return () => {
        offEmbers();
        offFlame();
      };
    });
    e.slots.push(
      {
        id: `camp-${e.id}-0`,
        entityId: e.id,
        kind: 'campfire',
        anchor: e.body,
        localOffset: new THREE.Vector3(0.56, 0.2, 0.56),
        localRotY: Math.atan2(-0.7, 0.08),
        approachLocal: new THREE.Vector3(1.15, 0, 0.8),
        pose: 'warm',
        allowPair: true,
        mainPairOffset: new THREE.Vector3(0.52, 0.2, 0.64),
        pairOffset: new THREE.Vector3(0.66, 0.2, 0.42),
        occupant: null,
      },
      {
        id: `camp-${e.id}-1`,
        entityId: e.id,
        kind: 'campfire',
        anchor: e.body,
        localOffset: new THREE.Vector3(-0.74, 0.04, 0.82),
        localRotY: Math.atan2(0.6, -0.18),
        approachLocal: new THREE.Vector3(-1.12, 0, 1.0),
        pose: 'warm',
        occupant: null,
      },
    );
  } else if (v === 6) {
    const anim = flowerSwing(kit, rng);
    r = 0.92;
    aoRx = 1.25;
    aoRz = 0.82;
    aoStrength = 0.28;
    pickBox = new THREE.Box3(new THREE.Vector3(-1.1, 0, -0.68), new THREE.Vector3(1.1, 2.35, 0.68));
    const phase = (e.state.seed % 1000) * 0.01;
    let swingOccupied = false;
    let swingAmp = 0.1;
    const dustFx = fairyDust(fxOrigin, 1.25, 2.2, 20);
    const dummy = new THREE.Object3D();
    e.onAttach(() => {
      syncFxOrigin();
      const offDust = ctx.world.addFx(dustFx);
      const offSwing = ctx.world.addFx({
        object: dummy,
        update(dt, time) {
          const targetAmp = swingOccupied ? 0.34 : 0.095;
          swingAmp += (targetAmp - swingAmp) * Math.min(1, dt * 2.2);
          anim.seatPivot.rotation.x = Math.sin(time * (swingOccupied ? 1.85 : 1.35) + phase) * swingAmp;
        },
      });
      return () => {
        offDust();
        offSwing();
      };
    });
    e.slots.push({
      id: `swing-${e.id}-0`,
      entityId: e.id,
      kind: 'swing',
      anchor: anim.seatPivot,
      localOffset: new THREE.Vector3(0, -1.46, 0.04),
      localRotY: 0,
      approachLocal: new THREE.Vector3(0, 0, 0.98),
      pose: 'swing',
      allowPair: true,
      mainPairOffset: new THREE.Vector3(-0.24, -1.46, 0.04),
      pairOffset: new THREE.Vector3(0.24, -1.46, 0.04),
      occupant: null,
      onEnter: () => {
        swingOccupied = true;
      },
      onLeave: () => {
        swingOccupied = false;
      },
    });
  } else if (v === 7) {
    wishingFountain(kit, rng);
    r = 1.12;
    aoRx = 1.46;
    aoRz = 1.46;
    aoStrength = 0.32;
    pickBox = new THREE.Box3(new THREE.Vector3(-1.25, 0, -1.25), new THREE.Vector3(1.25, 2.0, 1.25));
    const sprayFx = fountainSpray(fxOrigin, 56);
    e.onAttach(() => {
      syncFxOrigin();
      return ctx.world.addFx(sprayFx);
    });
    e.slots.push(
      {
        id: `fountain-${e.id}-0`,
        entityId: e.id,
        kind: 'fountain',
        anchor: e.body,
        localOffset: new THREE.Vector3(0, 0.02, 1.44),
        localRotY: Math.PI,
        approachLocal: new THREE.Vector3(0, 0, 1.54),
        pose: 'wish',
        allowPair: true,
        mainPairOffset: new THREE.Vector3(-0.22, 0.02, 1.44),
        pairOffset: new THREE.Vector3(0.22, 0.02, 1.44),
        occupant: null,
      },
      {
        id: `fountain-${e.id}-1`,
        entityId: e.id,
        kind: 'fountain',
        anchor: e.body,
        localOffset: new THREE.Vector3(1.44, 0.02, 0),
        localRotY: -Math.PI / 2,
        approachLocal: new THREE.Vector3(1.54, 0, 0),
        pose: 'wish',
        occupant: null,
      },
    );
  } else if (v === 8) {
    const anim = fairyCarousel(kit, rng);
    r = 1.26;
    aoRx = 1.65;
    aoRz = 1.65;
    aoStrength = 0.34;
    pickBox = new THREE.Box3(new THREE.Vector3(-1.42, 0, -1.42), new THREE.Vector3(1.42, 3.3, 1.42));
    let riders = 0;
    let spinRate = 0.45;
    const dustFx = fairyDust(fxOrigin, 1.55, 2.8, 26);
    const dummy = new THREE.Object3D();
    e.onAttach(() => {
      syncFxOrigin();
      const offDust = ctx.world.addFx(dustFx);
      const offSpin = ctx.world.addFx({
        object: dummy,
        update(dt, time) {
          const targetSpd = riders > 0 ? 0.72 : 0.42;
          spinRate += (targetSpd - spinRate) * Math.min(1, dt * 2.0);
          anim.rotor.rotation.y += dt * spinRate;
          for (let i = 0; i < anim.horses.length; i++) {
            anim.horses[i].position.y = 0.88 + Math.sin(time * 2.5 + i * (Math.PI / 2)) * 0.11;
          }
        },
      });
      return () => {
        offDust();
        offSpin();
      };
    });
    for (let i = 0; i < anim.horses.length; i++) {
      const ang = (i / anim.horses.length) * Math.PI * 2;
      e.slots.push({
        id: `carousel-${e.id}-${i}`,
        entityId: e.id,
        kind: 'carousel',
        anchor: anim.horses[i],
        localOffset: new THREE.Vector3(0, 0.03, -0.02),
        localRotY: 0,
        approachLocal: new THREE.Vector3(Math.cos(ang) * 1.62, 0, Math.sin(ang) * 1.62),
        pose: 'ride',
        occupant: null,
        onEnter: () => {
          riders++;
        },
        onLeave: () => {
          riders = Math.max(0, riders - 1);
        },
      });
    }
  } else if (v === 9) {
    const anim = macaronBalloon(kit, rng);
    r = 1.05;
    aoRx = 1.38;
    aoRz = 1.38;
    aoStrength = 0.3;
    pickBox = new THREE.Box3(new THREE.Vector3(-1.3, 0, -1.3), new THREE.Vector3(1.3, 4.4, 1.3));
    const phase = (e.state.seed % 1000) * 0.01;
    let targetLift = 0;
    let curLift = 0;
    const dummy = new THREE.Object3D();
    e.onAttach(() =>
      ctx.world.addFx({
        object: dummy,
        update(dt, time) {
          // 有人乘热气球时缓缓升上 6.2 米高空俯瞰全岛，快结束时平稳降落回木台！
          const speed = targetLift > curLift ? 1.55 : 1.95;
          const diff = targetLift - curLift;
          curLift += Math.sign(diff) * Math.min(Math.abs(diff), speed * dt);
          const swayBoost = 1 + (curLift / 6.2) * 1.4;
          anim.floater.position.y = curLift + Math.sin(time * 1.35 + phase) * (0.12 + (curLift > 0.5 ? 0.08 : 0));
          anim.floater.position.x = Math.sin(time * 0.52 + phase) * 0.45 * (curLift / 6.2);
          anim.floater.position.z = Math.cos(time * 0.44 + phase) * 0.38 * (curLift / 6.2);
          anim.floater.rotation.z = Math.sin(time * 0.85 + phase) * 0.035 * swayBoost;
          anim.floater.rotation.x = Math.cos(time * 0.7 + phase) * 0.025 * swayBoost;
          anim.floater.rotation.y = Math.sin(time * 0.32 + phase) * 0.16 * swayBoost;
        },
      }),
    );
    e.slots.push({
      id: `balloon-${e.id}-0`,
      entityId: e.id,
      kind: 'balloon',
      anchor: anim.floater,
      localOffset: new THREE.Vector3(0, 0.62, 0.04),
      localRotY: 0,
      approachLocal: new THREE.Vector3(0, 0, 1.38),
      pose: 'balloon',
      allowPair: true,
      mainPairOffset: new THREE.Vector3(-0.14, 0.62, 0.04),
      pairOffset: new THREE.Vector3(0.14, 0.62, 0.04),
      occupant: null,
      onEnter: () => {
        targetLift = 6.2;
      },
      onPrepareLeave: () => {
        targetLift = 0;
      },
      onLeave: () => {
        targetLift = 0;
      },
    });
  } else if (v === 10) {
    // 🏖️ 沙滩遮阳伞躺椅（支持直接摆在金色沙滩上，居民可来晒太阳！）
    beachLoungerSet(kit, rng);
    r = 1.05;
    aoRx = 1.35;
    aoRz = 1.15;
    aoStrength = 0.24;
    pickBox = new THREE.Box3(new THREE.Vector3(-1.15, 0, -1.0), new THREE.Vector3(1.15, 2.2, 1.0));
    e.slots.push({
      id: `beach-${e.id}-0`,
      entityId: e.id,
      kind: 'beach_chair',
      anchor: e.body,
      localOffset: new THREE.Vector3(-0.68, 0.28, -0.05),
      localRotY: 0.1,
      approachLocal: new THREE.Vector3(-0.68, 0, 1.15),
      pose: 'sit',
      allowPair: true,
      mainPairOffset: new THREE.Vector3(-0.68, 0.28, -0.05),
      pairOffset: new THREE.Vector3(0.68, 0.28, -0.05),
      occupant: null,
    });
  } else if (v === 11) {
    // 🥤 日式发光贩卖机
    vendingMachine(kit, rng);
    r = 0.56;
    aoRx = 0.85;
    aoRz = 0.55;
    aoStrength = 0.28;
    pickBox = new THREE.Box3(new THREE.Vector3(-0.65, 0, -0.45), new THREE.Vector3(0.75, 1.75, 0.45));
    e.slots.push({
      id: `vending-${e.id}-0`,
      entityId: e.id,
      kind: 'vending',
      anchor: e.body,
      localOffset: new THREE.Vector3(-0.14, 0.02, 0.88),
      localRotY: Math.PI,
      approachLocal: new THREE.Vector3(-0.14, 0, 1.02),
      pose: 'admire',
      occupant: null,
    });
  } else if (v === 12) {
    // 🚉 海边铁道候车亭（坐凳等电车 + 电车进站真实登车！）
    seasideStationShelter(kit, rng);
    r = 1.28;
    aoRx = 1.65;
    aoRz = 1.05;
    aoStrength = 0.28;
    pickBox = new THREE.Box3(new THREE.Vector3(-1.45, 0, -0.9), new THREE.Vector3(1.8, 2.55, 0.9));
    e.slots.push(
      {
        id: `station-${e.id}-0`,
        entityId: e.id,
        kind: 'station',
        anchor: e.body,
        localOffset: new THREE.Vector3(-0.38, 0.42, -0.08),
        localRotY: 0,
        approachLocal: new THREE.Vector3(-0.25, 0, 1.15),
        pose: 'sit',
        allowPair: true,
        mainPairOffset: new THREE.Vector3(-0.46, 0.42, -0.08),
        pairOffset: new THREE.Vector3(-0.08, 0.42, -0.08),
        occupant: null,
      },
      {
        id: `station-${e.id}-1`,
        entityId: e.id,
        kind: 'station',
        anchor: e.body,
        localOffset: new THREE.Vector3(0.45, 0.42, -0.08),
        localRotY: 0,
        approachLocal: new THREE.Vector3(0.45, 0, 1.15),
        pose: 'sit',
        occupant: null,
      },
    );
  } else if (v === 13) {
    // 🎐 日式许愿绘马架
    emaWishRack(kit, rng);
    r = 0.78;
    aoRx = 1.15;
    aoRz = 0.65;
    aoStrength = 0.26;
    pickBox = new THREE.Box3(new THREE.Vector3(-1.15, 0, -0.55), new THREE.Vector3(1.15, 2.4, 0.55));
    e.slots.push({
      id: `ema-${e.id}-0`,
      entityId: e.id,
      kind: 'ema',
      anchor: e.body,
      localOffset: new THREE.Vector3(0, 0.02, 0.92),
      localRotY: Math.PI,
      approachLocal: new THREE.Vector3(0, 0, 1.08),
      pose: 'wish',
      allowPair: true,
      mainPairOffset: new THREE.Vector3(-0.28, 0.02, 0.92),
      pairOffset: new THREE.Vector3(0.28, 0.02, 0.92),
      occupant: null,
    });
  } else if (v === 14) {
    // 🎡 浪漫海边摩天轮（匀速旋转 + 8 座马卡龙半敞开观景吊厢 + 居民真实乘厢升空！）
    const anim = ferrisWheel(kit, rng);
    r = 2.15;
    aoRx = 2.45;
    aoRz = 2.45;
    aoStrength = 0.34;
    pickBox = new THREE.Box3(new THREE.Vector3(-3.1, 0, -1.6), new THREE.Vector3(3.1, 7.8, 1.6));
    const phase = (e.state.seed % 1000) * 0.01;
    const dummy = new THREE.Object3D();
    e.onAttach(() =>
      ctx.world.addFx({
        object: dummy,
        update(_dt, time) {
          const ang = time * 0.22 + phase;
          anim.wheelPivot.rotation.z = ang;
          for (let i = 0; i < anim.cabins.length; i++) {
            anim.cabins[i].rotation.z = -ang + Math.sin(time * 1.3 + i) * 0.035;
          }
        },
      }),
    );
    for (const ci of [0, 2, 4, 6]) {
      e.slots.push({
        id: `ferris-${e.id}-${ci}`,
        entityId: e.id,
        kind: 'ferris',
        anchor: anim.cabins[ci],
        localOffset: new THREE.Vector3(0, -0.78, 0),
        localRotY: 0,
        approachLocal: new THREE.Vector3(0, 0, 2.55),
        pose: 'ferris',
        allowPair: true,
        mainPairOffset: new THREE.Vector3(-0.13, -0.78, 0),
        pairOffset: new THREE.Vector3(0.13, -0.78, 0),
        occupant: null,
      });
    }
  } else if (v === 15) {
    // 🌬️ 荷兰大风车（海岛经典 · 四叶木格风帆悠闲旋转）
    const anim = dutchWindmill(kit, rng);
    r = 1.95;
    aoRx = 2.3;
    aoRz = 2.3;
    aoStrength = 0.34;
    pickBox = new THREE.Box3(new THREE.Vector3(-2.3, 0, -2.3), new THREE.Vector3(2.3, 8.2, 2.3));
    const phase = (e.state.seed % 1000) * 0.01;
    const dummy = new THREE.Object3D();
    e.onAttach(() =>
      ctx.world.addFx({
        object: dummy,
        update(_dt, time) {
          anim.sailsPivot.rotation.z = -(time * 0.42 + phase);
        },
      }),
    );
    e.slots.push(
      {
        id: `windmill-${e.id}-0`,
        entityId: e.id,
        kind: 'windmill',
        anchor: e.body,
        localOffset: new THREE.Vector3(0, 0.02, 2.55),
        localRotY: Math.PI,
        approachLocal: new THREE.Vector3(0, 0, 2.75),
        pose: 'admire',
        allowPair: true,
        mainPairOffset: new THREE.Vector3(-0.28, 0.02, 2.55),
        pairOffset: new THREE.Vector3(0.28, 0.02, 2.55),
        occupant: null,
      },
      {
        id: `windmill-${e.id}-1`,
        entityId: e.id,
        kind: 'windmill',
        anchor: e.body,
        localOffset: new THREE.Vector3(2.45, 0.02, 0.8),
        localRotY: -Math.PI * 0.62,
        approachLocal: new THREE.Vector3(2.65, 0, 0.9),
        pose: 'admire',
        occupant: null,
      },
    );
  } else if (v === 16) {
    // 🏯 中式飞檐古塔（海岛经典 · 五层八角琉璃飞檐）
    chinesePagoda(kit, rng);
    r = 2.25;
    aoRx = 2.65;
    aoRz = 2.65;
    aoStrength = 0.36;
    pickBox = new THREE.Box3(new THREE.Vector3(-2.5, 0, -2.5), new THREE.Vector3(2.5, 9.4, 2.5));
    e.slots.push(
      {
        id: `pagoda-${e.id}-0`,
        entityId: e.id,
        kind: 'pagoda',
        anchor: e.body,
        localOffset: new THREE.Vector3(0, 0.02, 2.85),
        localRotY: Math.PI,
        approachLocal: new THREE.Vector3(0, 0, 3.05),
        pose: 'admire',
        allowPair: true,
        mainPairOffset: new THREE.Vector3(-0.3, 0.02, 2.85),
        pairOffset: new THREE.Vector3(0.3, 0.02, 2.85),
        occupant: null,
      },
      {
        id: `pagoda-${e.id}-1`,
        entityId: e.id,
        kind: 'pagoda',
        anchor: e.body,
        localOffset: new THREE.Vector3(-2.65, 0.02, 0.95),
        localRotY: Math.PI * 0.62,
        approachLocal: new THREE.Vector3(-2.85, 0, 1.05),
        pose: 'admire',
        occupant: null,
      },
    );
  } else if (v === 17) {
    // 🔭 星海天文台（筑梦奇观 · 全岛限 1 座 · 旋转纯白穹顶 + 星环）
    const anim = starlightObservatory(kit, rng);
    r = 2.35;
    aoRx = 2.75;
    aoRz = 2.75;
    aoStrength = 0.36;
    pickBox = new THREE.Box3(new THREE.Vector3(-2.6, 0, -2.6), new THREE.Vector3(2.6, 7.6, 2.6));
    const phase = (e.state.seed % 1000) * 0.01;
    const dummy = new THREE.Object3D();
    e.onAttach(() =>
      ctx.world.addFx({
        object: dummy,
        update(_dt, time) {
          anim.domePivot.rotation.y = Math.sin(time * 0.14 + phase) * 0.85;
          anim.starRing.rotation.y = time * 0.24 + phase;
        },
      }),
    );
    const dustFx = fairyDust(fxOrigin, 2.6, 6.2, 24);
    e.onAttach(() => {
      syncFxOrigin();
      return ctx.world.addFx(dustFx);
    });
    e.slots.push(
      {
        id: `observatory-${e.id}-0`,
        entityId: e.id,
        kind: 'observatory',
        anchor: e.body,
        localOffset: new THREE.Vector3(0, 0.02, 2.95),
        localRotY: Math.PI,
        approachLocal: new THREE.Vector3(0, 0, 3.15),
        pose: 'admire',
        allowPair: true,
        mainPairOffset: new THREE.Vector3(-0.3, 0.02, 2.95),
        pairOffset: new THREE.Vector3(0.3, 0.02, 2.95),
        occupant: null,
      },
      {
        id: `observatory-${e.id}-1`,
        entityId: e.id,
        kind: 'observatory',
        anchor: e.body,
        localOffset: new THREE.Vector3(2.75, 0.02, 0.9),
        localRotY: -Math.PI * 0.62,
        approachLocal: new THREE.Vector3(2.95, 0, 1.0),
        pose: 'admire',
        occupant: null,
      },
    );
  } else if (v === 18) {
    // 🎄 初雪星愿圣诞树（冬天的第一场雪 SNOW2026 限定 · 全岛限 1 座）
    firstSnowChristmasTree(kit, rng);
    r = 2.25;
    aoRx = 2.65;
    aoRz = 2.65;
    aoStrength = 0.34;
    pickBox = new THREE.Box3(new THREE.Vector3(-2.4, 0, -2.4), new THREE.Vector3(2.4, 7.4, 2.4));
    const snowFx = petals(fxOrigin, 3.2, 7.2, 42, '#ffffff', '#dff2ff');
    e.onAttach(() => {
      syncFxOrigin();
      return ctx.world.addFx(snowFx);
    });
    e.slots.push(
      {
        id: `xmas-${e.id}-0`,
        entityId: e.id,
        kind: 'xmas_tree',
        anchor: e.body,
        localOffset: new THREE.Vector3(0, 0.02, 2.75),
        localRotY: Math.PI,
        approachLocal: new THREE.Vector3(0, 0, 2.95),
        pose: 'admire',
        allowPair: true,
        mainPairOffset: new THREE.Vector3(-0.28, 0.02, 2.75),
        pairOffset: new THREE.Vector3(0.28, 0.02, 2.75),
        occupant: null,
      },
      {
        id: `xmas-${e.id}-1`,
        entityId: e.id,
        kind: 'xmas_tree',
        anchor: e.body,
        localOffset: new THREE.Vector3(-2.55, 0.02, 1.0),
        localRotY: Math.PI * 0.65,
        approachLocal: new THREE.Vector3(-2.75, 0, 1.1),
        pose: 'admire',
        occupant: null,
      },
    );
  } else if (v === 19) {
    // ✨ 星海月光神树（我心中的小岛 MYISLAND 限定 · 全岛限 1 座）
    starryMoonTree(kit, rng);
    r = 2.3;
    aoRx = 2.7;
    aoRz = 2.7;
    aoStrength = 0.34;
    pickBox = new THREE.Box3(new THREE.Vector3(-2.8, 0, -2.8), new THREE.Vector3(2.8, 7.8, 2.8));
    const dustFx = fairyDust(fxOrigin, 3.1, 7.0, 34);
    e.onAttach(() => {
      syncFxOrigin();
      return ctx.world.addFx(dustFx);
    });
    e.slots.push(
      {
        id: `star-tree-${e.id}-0`,
        entityId: e.id,
        kind: 'star_tree',
        anchor: e.body,
        localOffset: new THREE.Vector3(0, 0.02, 2.85),
        localRotY: Math.PI,
        approachLocal: new THREE.Vector3(0, 0, 3.05),
        pose: 'wish',
        allowPair: true,
        mainPairOffset: new THREE.Vector3(-0.28, 0.02, 2.85),
        pairOffset: new THREE.Vector3(0.28, 0.02, 2.85),
        occupant: null,
      },
      {
        id: `star-tree-${e.id}-1`,
        entityId: e.id,
        kind: 'star_tree',
        anchor: e.body,
        localOffset: new THREE.Vector3(2.65, 0.02, 0.85),
        localRotY: -Math.PI * 0.65,
        approachLocal: new THREE.Vector3(2.85, 0, 0.95),
        pose: 'admire',
        occupant: null,
      },
    );
  } else if (v === RURAL_VARIANTS.hutLv1 || v === RURAL_VARIANTS.farmhouseLv2 || v === RURAL_VARIANTS.homesteadLv3) {
    const level: 1 | 2 | 3 = v === RURAL_VARIANTS.hutLv1 ? 1 : v === RURAL_VARIANTS.farmhouseLv2 ? 2 : 3;
    buildRuralCottage(kit, level, rng);
    r = level === 3 ? 2.0 : 1.55;
    aoRx = level === 3 ? 2.25 : 1.75;
    aoRz = level === 3 ? 1.85 : 1.45;
    aoStrength = 0.28;
    pickBox = new THREE.Box3(
      new THREE.Vector3(level === 3 ? -1.85 : -1.4, 0, -1.25),
      new THREE.Vector3(level === 3 ? 2.55 : 1.45, level >= 2 ? 3.2 : 2.8, 1.6),
    );
  } else if (v === RURAL_VARIANTS.veggiePlot || v === RURAL_VARIANTS.wheatField) {
    buildFarmlandPlot(kit, v === RURAL_VARIANTS.veggiePlot ? 'veggie' : 'wheat', rng);
    r = 1.4;
    aoRx = 1.55;
    aoRz = 1.3;
    aoStrength = 0.2;
    pickBox = new THREE.Box3(new THREE.Vector3(-1.3, 0, -1.05), new THREE.Vector3(1.3, 1.15, 1.05));
  }

  const group = kit.build(`lamp-${e.id}`);
  for (const ex of kit.extras) group.add(ex);
  e.body.add(group);
  e.body.add(contactShadow(aoRx, aoRz, aoStrength));
  for (const l of kit.lights) {
    const pool = lightPool(l.color, l.intensity, l.distance);
    pool.position.set(l.pos.x, 0.06, l.pos.z);
    e.body.add(pool);
  }
  e.label = LAMP_LABELS[v] ?? tr('庭院小品', 'Decor');
  e.shapes = [{ t: 'circle', x: 0, z: 0, r }];
  e.pick = [pickBox];
}

// ---------------------------------------------------------------------------
export function createEntity(ctx: EntityCtx, state: EntityState): Entity {
  const e = new Entity({ ...state });
  if (state.kind === 'tree') makeTree(ctx, e);
  else if (state.kind === 'flowers') makeFlowers(ctx, e);
  else if (state.kind === 'lamp') lite(() => makeLamp(ctx, e));
  else makePond(ctx, e);
  e.root.position.set(state.x, 0, state.z);
  e.root.rotation.y = state.rot;
  return e;
}

export const KIND_LABEL: Record<Kind, string> = {
  tree: tr('乔木', 'Tree'),
  flowers: tr('花艺', 'Flora'),
  pond: tr('水景', 'Water'),
  lamp: tr('生活', 'Decor'),
};

/** 传统椭圆池塘会改动地形（水上奇观浮件不挖地形） */
export function shapesTerrain(e: Entity | Kind): boolean {
  if (typeof e === 'string') return e === 'pond';
  return e.kind === 'pond' && !isWaterProp(e);
}
