import * as THREE from 'three';
import type { AtmosState } from './atmosphere';
import { Rng } from '../core/rng';
import { M, U } from '../render/materials';
import { Planter } from '../nature/vegetation';
import { GrassField, FlowerField } from '../nature/grass';
import { SceneryLayer } from '../nature/scenery';
import { decorate } from '../nature/decorate';
import type { EntityState } from '../game/entities';
import { butterflies, fireflies, gulls, sailboats, type FX } from './fx';
import { heightAt, type Terrain } from './terrain';
import { block, unblockOwner } from './layout';
import { land } from './land';
import { initialLand, scatterPlants, ISLAND_R, ISLAND_SEED } from './island';

// ---------------------------------------------------------------------------
// 世界装配：开局小岛的陆地、地形、岩石、海滨草、花、草、树与灌木（交给玩法层），以及生命感特效。
// ---------------------------------------------------------------------------

export interface WorldHandles {
  waterMats: THREE.ShaderMaterial[];
  update(dt: number, camera: THREE.Camera, focus: THREE.Vector3): void;
  onAtmosphere(s: AtmosState): void;
  grass: GrassField;
  /** 开局小岛上的野花 */
  flowers: FlowerField;
  planter: Planter;
  rocks: SceneryLayer;
  /** 开局小岛上的树与灌木（玩法层把它们变成可以选中、搬动的物件） */
  initial: EntityState[];
  /** 玩家挖的池塘：注册后跟随昼夜换色 */
  addPondMaterial(m: THREE.ShaderMaterial): void;
  removePondMaterial(m: THREE.ShaderMaterial): void;
  /** 挂上一个随时间更新的小特效，返回移除函数 */
  addFx(fx: FX, parent?: THREE.Object3D): () => void;
}

/** 生成时临时给树、灌木占位（花、石头会避开它们），生成完就交给玩法层 */
const PLANT_OWNER = 99999;

export function buildWorld(scene: THREE.Scene, terrain: Terrain, mark: (name: string) => void = () => {}, seed = ISLAND_SEED): WorldHandles {
  const rng = new Rng(seed === ISLAND_SEED ? 1118 : 1118 + seed * 97);
  const updaters: ((dt: number, camera: THREE.Camera, focus: THREE.Vector3) => void)[] = [];
  const atmosHooks: ((s: AtmosState) => void)[] = [];

  // 陆地与地形
  const r = land.set(initialLand(seed));
  mark('land');
  if (r) terrain.rebake(r, false);
  mark('terrain');
  const b = land.bounds;
  const area = { x0: b.x0 - 6, z0: b.z0 - 6, x1: b.x1 + 6, z1: b.z1 + 6 };

  // 树与灌木（先定下来，花和石头会避开它们）
  const initial = scatterPlants(area, { rng: rng.fork(30) });
  for (const p of initial) block(p.x, p.z, p.kind === 'tree' ? 1.6 : 0.9, false, PLANT_OWNER);
  mark('plants');

  // 岩石、海滨草、花
  const rocks = new SceneryLayer(M.stone, 'rocks');
  const planter = new Planter();
  const field = decorate({ rocks, planter }, area, { rng: rng.fork(10), owner: 0 });
  rocks.flush();
  planter.woodLayer.flush();
  planter.leafLayer.flush();
  scene.add(rocks.group, planter.woodLayer.group, planter.leafLayer.group, field.build());
  unblockOwner(PLANT_OWNER);
  mark('decor');

  // 草
  const grass = new GrassField();
  grass.invalidate(area.x0, area.z0, area.x1, area.z1);
  grass.flush();
  scene.add(grass.group);
  updaters.push((_dt, _cam, focus) => grass.update(5, focus));
  mark('grass');

  // ---------------- 生命感 ----------------
  const spots: THREE.Vector3[] = [];
  const flowerSpots: THREE.Vector3[] = [];
  for (const p of initial) {
    const v = new THREE.Vector3(p.x, heightAt(p.x, p.z), p.z);
    spots.push(v);
    if (p.kind === 'flowers') flowerSpots.push(v);
  }
  const fx: FX[] = [gulls(5, ISLAND_R * 0.6, ISLAND_R * 1.2), sailboats((x, z) => heightAt(x, z) > -2.5)];
  if (flowerSpots.length) fx.push(butterflies(flowerSpots, 9));
  if (spots.length) fx.push(fireflies(spots, 150));
  const fxList: FX[] = [];
  for (const f of fx) {
    scene.add(f.object);
    fxList.push(f);
  }
  updaters.push((dt) => {
    for (const f of fxList) f.update(dt, U.uTime.value);
  });

  // 玩家挖的池塘与自由水系：昼夜换色（支持普通淡水与乳青温泉色）
  const pondDay = {
    shallow: new THREE.Color('#8fd3bd'),
    mid: new THREE.Color('#4f9f93'),
    deep: new THREE.Color('#2f6f73'),
  };
  const onsenDay = {
    shallow: new THREE.Color('#e4f7f3'),
    mid: new THREE.Color('#9fd8d6'),
    deep: new THREE.Color('#6db3bc'),
  };
  const pondMats = new Set<THREE.ShaderMaterial>();
  let lastAtmos: AtmosState | null = null;
  const tintPond = (m: THREE.ShaderMaterial, s: AtmosState) => {
    const k = 0.72;
    const ko = 0.52;
    const u = m.uniforms;
    (u.uShallow.value as THREE.Color).copy(pondDay.shallow).lerp(s.col.waterShallow, 0.25).multiplyScalar(1 - s.num.night * k);
    (u.uMid.value as THREE.Color).copy(pondDay.mid).lerp(s.col.waterMid, 0.25).multiplyScalar(1 - s.num.night * k);
    (u.uDeep.value as THREE.Color).copy(pondDay.deep).lerp(s.col.waterDeep, 0.25).multiplyScalar(1 - s.num.night * k);
    if (u.uOnsenShallow) {
      (u.uOnsenShallow.value as THREE.Color).copy(onsenDay.shallow).lerp(s.col.waterShallow, 0.14).multiplyScalar(1 - s.num.night * ko);
      (u.uOnsenMid.value as THREE.Color).copy(onsenDay.mid).lerp(s.col.waterMid, 0.14).multiplyScalar(1 - s.num.night * ko);
      (u.uOnsenDeep.value as THREE.Color).copy(onsenDay.deep).lerp(s.col.waterDeep, 0.14).multiplyScalar(1 - s.num.night * ko);
    }
  };
  atmosHooks.push((s) => {
    lastAtmos = s;
    for (const m of pondMats) tintPond(m, s);
  });
  mark('fx');

  return {
    waterMats: [],
    update(dt, camera, focus) {
      for (const u of updaters) u(dt, camera, focus);
    },
    onAtmosphere(s) {
      for (const h of atmosHooks) h(s);
    },
    grass,
    flowers: field,
    planter,
    rocks,
    initial,
    addPondMaterial(m) {
      pondMats.add(m);
      if (lastAtmos) tintPond(m, lastAtmos);
    },
    removePondMaterial(m) {
      pondMats.delete(m);
    },
    addFx(f, parent = scene) {
      parent.add(f.object);
      fxList.push(f);
      return () => {
        f.object.parent?.remove(f.object);
        const i = fxList.indexOf(f);
        if (i >= 0) fxList.splice(i, 1);
      };
    },
  };
}
