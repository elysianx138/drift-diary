import * as THREE from 'three';
import { Rng } from '../core/rng';
import { heightAt, type Terrain } from '../world/terrain';
import { unblockOwner, type RoadKind } from '../world/layout';
import { GRID, land, MAX_LAND_ELEV, type LandSurface, type MeadowKind, type WaterKind, type Rect } from '../world/land';
import { sound } from '../core/audio';
import { tr } from '../core/i18n';
import { scatterPlants } from '../world/island';
import { decorate } from '../nature/decorate';
import type { FlowerField } from '../nature/grass';
import type { WorldHandles } from '../world/world';
import { disposeEntity, type Entity, type EntityState } from './entities';
import { GroundRing, RING_COLORS } from './visuals';
import type { Ground } from './ground';
import type { Cmd } from './game';

// ---------------------------------------------------------------------------
// 扩岛与擦地：按格子涂出陆地、右键擦回海里（松手算一次操作，撤销整笔一起撤）。
// 新陆地从海里缓缓升起，落定后沿新海岸自动长出礁石、海滨草、野花，大片新陆地上零星长出灌木与小树。
// 这些装饰和植物都记在这次操作名下，撤销时一起收走。
// ---------------------------------------------------------------------------

interface Decor {
  flowers: FlowerField;
  group: THREE.Group;
}

export type LandBrush = 'grass' | 'sand' | 'rock' | 'hill';

export interface LandStroke {
  id: number;
  add: number[];
  remove: number[];
  elevBefore: [number, number][];
  elevAfter: [number, number][];
  surfBefore: [number, LandSurface][];
  surfAfter: [number, LandSurface][];
  waterBefore: [number, WaterKind][];
  meadowBefore: [number, MeadowKind][];
  seed: number;
  area: Rect;
  /** 本次擦地时沉入海里的树、花丛、池塘（撤销时放回来） */
  swept: Entity[];
  /** 本次擦地时沉入海里的小路格（撤销时放回来） */
  sweptRoads: [number, RoadKind][];
  /** 本次涂地自动长出的树与灌木（撤销时收走，重做时放回来） */
  grown: Entity[];
  decorated: boolean;
}

export interface LandHost {
  terrain: Terrain;
  world: WorldHandles;
  ground: Ground;
  scene: THREE.Scene;
  create(st: EntityState): Entity;
  attach(e: Entity, pop: boolean): void;
  detach(e: Entity, animate: boolean): void;
  entities: () => Entity[];
  hasHouse(v: number): boolean;
  /** 擦地把小路沉入海里时收起；撤销时放回来 */
  sweepRoads(r: Rect): [number, RoadKind][];
  restoreRoads(list: [number, RoadKind][]): void;
  /** 某点附近已有玩家的物件或房块（装饰与新植物要避开） */
  occupied(x: number, z: number, r: number): boolean;
  pushCmd(cmd: Cmd): void;
  toast(msg: string): void;
  camDist(): number;
  onChanged(): void;
}

interface ActiveStroke {
  stroke: LandStroke;
  erase: boolean;
  seen: Set<number>;
  warnedHouse: boolean;
}

function cellsRect(cells: number[], pad = 0): Rect {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const v of cells) {
    const c = GRID.cell(v);
    x0 = Math.min(x0, c.x0);
    z0 = Math.min(z0, c.z0);
    x1 = Math.max(x1, c.x1);
    z1 = Math.max(z1, c.z1);
  }
  return { x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad };
}

function mergeRect(a: Rect, b: Rect): Rect {
  return { x0: Math.min(a.x0, b.x0), z0: Math.min(a.z0, b.z0), x1: Math.max(a.x1, b.x1), z1: Math.max(a.z1, b.z1) };
}

export class LandSystem {
  /** 当前地块笔刷：扩岛草地 / 金色沙滩 / 海角礁石 / 堆山造丘 */
  brush: LandBrush = 'grass';
  private decor = new Map<number, Decor>();
  private pending: LandStroke[] = [];
  private nextId = 1;
  private rng = new Rng(90127);
  private stroke: ActiveStroke | null = null;
  private ring = new GroundRing();
  private fill: THREE.Mesh;
  private hoverCell = -1;
  private hoverMode: 'paint' | 'erase' | 'blocked' | 'none' = 'none';
  private hoverBrush: LandBrush = 'grass';

  constructor(private h: LandHost) {
    this.ring.pulse = 1;
    this.fill = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: '#f6e6c2', transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.fill.renderOrder = 7;
    this.fill.visible = false;
    this.fill.frustumCulled = false;
    h.scene.add(this.ring.mesh, this.fill);
    h.ground.onSettled = () => this.flushPending();
  }

  get active(): boolean {
    return this.stroke !== null;
  }

  // ---------------------------------------------------------------------------
  // 悬停预览
  // ---------------------------------------------------------------------------
  hover(point: THREE.Vector3 | null, erase = false): void {
    if (!point) {
      this.hideHover();
      return;
    }
    const v = GRID.at(point.x, point.z);
    if (v < 0) {
      this.hideHover();
      return;
    }
    const isLand = land.has(v);
    let mode: 'paint' | 'erase' | 'blocked' | 'none' = 'none';
    if (this.brush === 'hill') {
      if (!isLand) mode = 'none';
      else if (this.h.hasHouse(v)) mode = 'blocked';
      else if (erase) mode = land.elevOf(v) > 0 ? 'erase' : 'none';
      else mode = land.elevOf(v) < MAX_LAND_ELEV ? 'paint' : 'blocked';
    } else if (erase) {
      if (!isLand) mode = 'none';
      else mode = this.h.hasHouse(v) ? 'blocked' : 'erase';
    } else {
      // 草地 / 沙滩 / 礁石：海上直接扩岛，已有陆地上直接切换地表材质
      if (!isLand) mode = 'paint';
      else mode = land.surfaceOf(v) !== this.brush ? 'paint' : 'none';
    }
    if (mode === 'none') {
      if (isLand && !erase) {
        this.showCell(v, this.h.hasHouse(v) ? 'blocked' : 'erase', true);
      } else {
        this.hideHover();
      }
      return;
    }
    this.showCell(v, mode, false);
  }

  private showCell(v: number, mode: 'paint' | 'erase' | 'blocked', subtle: boolean): void {
    const same =
      this.hoverCell === v &&
      this.hoverMode === mode &&
      this.hoverBrush === this.brush &&
      this.ring.mesh.visible &&
      this.fill.visible === !subtle;
    this.hoverCell = v;
    this.hoverMode = mode;
    this.hoverBrush = this.brush;
    if (same) return;
    const c = GRID.cell(v);
    const loop: [number, number][] = c.cx.map((x, i) => [x, c.cz[i]]);
    const yFn = (x: number, z: number) => Math.max(heightAt(x, z), 0) + 0.07;
    const width = THREE.MathUtils.clamp(this.h.camDist() * 0.0046, 0.1, 0.3);
    this.ring.setLoops([loop], width, yFn);
    this.ring.color = mode === 'paint' ? RING_COLORS.land : mode === 'blocked' ? RING_COLORS.bad : RING_COLORS.select;
    this.ring.opacity = subtle ? 0.45 : 0.95;
    this.ring.mesh.visible = true;

    if (subtle) {
      this.fill.visible = false;
      return;
    }
    const shape = new THREE.Shape();
    loop.forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, Math.max(heightAt(pos.getX(i), pos.getZ(i)), 0) + 0.05);
    pos.needsUpdate = true;
    this.fill.geometry.dispose();
    this.fill.geometry = g;
    const mat = this.fill.material as THREE.MeshBasicMaterial;
    const paintCol =
      this.brush === 'sand'
        ? '#f5dc9c'
        : this.brush === 'rock'
          ? '#c5beb2'
          : this.brush === 'hill'
            ? '#f0b86e'
            : '#cde8b5';
    mat.color.set(mode === 'paint' ? paintCol : mode === 'blocked' ? '#ffb3a3' : '#9ed9e8');
    mat.opacity = mode === 'paint' ? 0.44 : 0.34;
    this.fill.visible = true;
  }

  hideHover(): void {
    this.hoverCell = -1;
    this.hoverMode = 'none';
    this.ring.mesh.visible = false;
    this.fill.visible = false;
  }

  // ---------------------------------------------------------------------------
  // 拖动涂地 / 擦地（一笔 = 一次撤销记录）
  // ---------------------------------------------------------------------------
  begin(point: THREE.Vector3, erase: boolean): void {
    if (this.stroke) this.end();
    const s: LandStroke = {
      id: 10000 + this.nextId++,
      add: [],
      remove: [],
      elevBefore: [],
      elevAfter: [],
      surfBefore: [],
      surfAfter: [],
      waterBefore: [],
      meadowBefore: [],
      seed: Math.floor(this.rng.next() * 1e9),
      area: { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity },
      swept: [],
      sweptRoads: [],
      grown: [],
      decorated: false,
    };
    this.stroke = { stroke: s, erase, seen: new Set(), warnedHouse: false };
    this.paintAt(point);
  }

  drag(point: THREE.Vector3): void {
    if (!this.stroke) return;
    this.paintAt(point);
  }

  private paintAt(point: THREE.Vector3): void {
    const a = this.stroke!;
    const v = GRID.at(point.x, point.z);
    if (v < 0) return;
    this.showCell(v, a.erase ? (this.h.hasHouse(v) ? 'blocked' : 'erase') : 'paint', false);
    if (a.seen.has(v)) return;
    a.seen.add(v);
    const s = a.stroke;
    const c = GRID.cell(v);

    // 1. 「堆山造丘」笔刷：左键抬高 1 层（最高 3 层），右键削低 1 层（不会把陆地擦成海）
    if (this.brush === 'hill') {
      if (!land.has(v)) return;
      if (this.h.hasHouse(v)) {
        if (!a.warnedHouse) {
          a.warnedHouse = true;
          this.h.toast(tr('有房子的格子先拆房再造山哦~', 'Remove the building before raising hills here'));
        }
        return;
      }
      const curE = land.elevOf(v);
      const nextE = a.erase ? Math.max(0, curE - 1) : Math.min(MAX_LAND_ELEV, curE + 1);
      if (nextE === curE) {
        if (!a.erase && curE >= MAX_LAND_ELEV && !a.warnedHouse) {
          a.warnedHouse = true;
          this.h.toast(tr('已经堆到最高山峰啦，可以在山顶盖灯塔或钟楼哦~', 'Max hill height reached — great spot for a lighthouse!'));
        }
        return;
      }
      const r = land.setProps([[v, nextE]]);
      if (!r) return;
      s.elevBefore.push([v, curE]);
      s.elevAfter.push([v, nextE]);
      s.area = mergeRect(s.area, r);
      this.h.ground.commit([r], true);
      this.h.world.grass.invalidate(c.x0 - 4.5, c.z0 - 4.5, c.x1 + 4.5, c.z1 + 4.5);
      sound.playLandPaint(a.erase, 'hill', nextE);
      this.h.onChanged();
      return;
    }

    // 2. 「扩岛草地 / 金色沙滩 / 海角礁石」笔刷
    const targetSurf: LandSurface = this.brush;
    if (!a.erase) {
      if (!land.has(v)) {
        const r1 = land.set([v]);
        const r2 = targetSurf !== 'grass' ? land.setProps([], [[v, targetSurf]]) : null;
        const r = r1 && r2 ? mergeRect(r1, r2) : r1 ?? r2;
        if (!r) return;
        s.add.push(v);
        if (targetSurf !== 'grass') {
          s.surfBefore.push([v, 'grass']);
          s.surfAfter.push([v, targetSurf]);
        }
        s.area = mergeRect(s.area, r);
        this.h.ground.commit([r], true);
        if (targetSurf !== 'grass') {
          this.h.world.grass.invalidate(c.x0 - 4.5, c.z0 - 4.5, c.x1 + 4.5, c.z1 + 4.5);
        }
        sound.playLandPaint(false, targetSurf);
        this.h.onChanged();
      } else {
        // 已有陆地：原地刷新为草地 / 沙滩 / 礁石
        const curSurf = land.surfaceOf(v);
        if (curSurf === targetSurf) return;
        const r = land.setProps([], [[v, targetSurf]]);
        if (!r) return;
        s.surfBefore.push([v, curSurf]);
        s.surfAfter.push([v, targetSurf]);
        s.area = mergeRect(s.area, r);
        this.h.ground.commit([r], true);
        this.h.world.grass.invalidate(c.x0 - 4.5, c.z0 - 4.5, c.x1 + 4.5, c.z1 + 4.5);
        sound.playLandPaint(false, targetSurf);
        this.h.onChanged();
      }
    } else {
      if (!land.has(v)) return;
      if (this.h.hasHouse(v)) {
        if (!a.warnedHouse) {
          a.warnedHouse = true;
          this.h.toast(tr('有房子的格子不能擦掉', 'Remove the building before erasing land'));
        }
        return;
      }
      const prevE = land.elevOf(v);
      const prevS = land.surfaceOf(v);
      const prevW = land.waterOf(v);
      const prevM = land.meadowOf(v);
      const r = land.set([], [v]);
      if (!r) return;
      s.remove.push(v);
      if (prevW) s.waterBefore.push([v, prevW]);
      if (prevM) s.meadowBefore.push([v, prevM]);
      if (prevE > 0) {
        s.elevBefore.push([v, prevE]);
        s.elevAfter.push([v, 0]);
      }
      if (prevS !== 'grass') {
        s.surfBefore.push([v, prevS]);
        s.surfAfter.push([v, 'grass']);
      }
      s.area = mergeRect(s.area, r);
      this.h.ground.commit([r], true);
      this.h.world.grass.invalidate(c.x0 - 3.5, c.z0 - 3.5, c.x1 + 3.5, c.z1 + 3.5);
      sound.playLandPaint(true);
      this.sweepSubmerged(r, s.swept, true);
      s.sweptRoads.push(...this.h.sweepRoads(r));
      this.h.onChanged();
    }
  }

  end(cancel = false): void {
    const a = this.stroke;
    if (!a) return;
    this.stroke = null;
    this.hideHover();
    const s = a.stroke;
    if (!s.add.length && !s.remove.length && !s.elevAfter.length && !s.surfAfter.length) return;
    if (cancel) {
      this.revertStroke(s, true);
      return;
    }
    if (s.add.length) this.scheduleDecor(s);
    this.h.pushCmd({
      do: () => this.applyStroke(s, true),
      undo: () => this.revertStroke(s, true),
      drop: () => this.dropStroke(s),
    });
  }

  /** 把 r 里已经落到水边的树、花丛、池塘收起来 */
  private sweepSubmerged(r: Rect, out: Entity[], animate: boolean): void {
    for (const e of [...this.h.entities()]) {
      if (!e.attached || e.lifted) continue;
      const { x, z } = e.state;
      if (x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) continue;
      if (heightAt(x, z) >= 0.42) continue;
      this.h.detach(e, animate);
      out.push(e);
    }
  }

  // ---------------------------------------------------------------------------
  // 海上盖房：点到海面时先长出一小块陆地，和盖房合成同一次操作
  // ---------------------------------------------------------------------------
  makeSeaBlockCmd(v: number): Cmd | null {
    const want = new Set<number>([v]);
    for (const q of GRID.quadsAround(v)) for (const u of GRID.quadVerts(q)) want.add(u);
    const add = [...want].filter((w) => w >= 0 && !land.has(w));
    if (!add.length) return null;
    const s: LandStroke = {
      id: 10000 + this.nextId++,
      add,
      remove: [],
      elevBefore: [],
      elevAfter: [],
      surfBefore: [],
      surfAfter: [],
      waterBefore: [],
      meadowBefore: [],
      seed: Math.floor(this.rng.next() * 1e9),
      area: cellsRect(add, 17),
      swept: [],
      sweptRoads: [],
      grown: [],
      decorated: false,
    };
    return {
      do: () => this.applyStroke(s, true),
      undo: () => this.revertStroke(s, true),
      drop: () => this.dropStroke(s),
    };
  }

  /** 测试辅助：直接涂 / 擦一批格子（走与真实拖动相同的命令） */
  debugCells(cells: number[], erase = false, animate = false): boolean {
    const list = cells.filter((v) => v >= 0 && (erase ? land.has(v) && !this.h.hasHouse(v) : !land.has(v)));
    if (!list.length) return false;
    const s: LandStroke = {
      id: 10000 + this.nextId++,
      add: erase ? [] : list,
      remove: erase ? list : [],
      elevBefore: [],
      elevAfter: [],
      surfBefore: [],
      surfAfter: [],
      waterBefore: [],
      meadowBefore: [],
      seed: Math.floor(this.rng.next() * 1e9),
      area: cellsRect(list, 17),
      swept: [],
      sweptRoads: [],
      grown: [],
      decorated: false,
    };
    if (erase) {
      for (const v of list) {
        const e = land.elevOf(v), surface = land.surfaceOf(v);
        const water = land.waterOf(v), meadow = land.meadowOf(v);
        if (e) s.elevBefore.push([v, e]);
        if (surface !== 'grass') s.surfBefore.push([v, surface]);
        if (water) s.waterBefore.push([v, water]);
        if (meadow) s.meadowBefore.push([v, meadow]);
      }
    }
    this.applyStroke(s, animate);
    this.h.pushCmd({
      do: () => this.applyStroke(s, animate),
      undo: () => this.revertStroke(s, animate),
      drop: () => this.dropStroke(s),
    });
    return true;
  }

  // ---------------------------------------------------------------------------
  // 执行 / 撤销 / 重做
  // ---------------------------------------------------------------------------
  private applyStroke(s: LandStroke, animate: boolean): void {
    const r1 = land.set(s.add, s.remove);
    const r2 = s.elevAfter.length || s.surfAfter.length ? land.setProps(s.elevAfter, s.surfAfter) : null;
    const r = r1 && r2 ? mergeRect(r1, r2) : r1 ?? r2;
    if (r) {
      s.area = r;
      this.h.ground.commit([r], animate);
      if (s.elevAfter.length || s.surfAfter.length) {
        this.h.world.grass.invalidate(r.x0, r.z0, r.x1, r.z1);
      }
      if (s.remove.length && !s.swept.length) this.sweepSubmerged(r, s.swept, animate);
      else for (const e of s.swept) this.h.detach(e, animate);
      if (s.remove.length) {
        const sr = this.h.sweepRoads(r);
        if (!s.sweptRoads.length) s.sweptRoads.push(...sr);
      }
    }
    if (s.add.length) {
      if (animate) this.scheduleDecor(s);
      else this.decorateStroke(s, false);
    }
    this.h.onChanged();
  }

  private revertStroke(s: LandStroke, animate: boolean): void {
    const pi = this.pending.indexOf(s);
    if (pi >= 0) this.pending.splice(pi, 1);
    this.undecorateStroke(s, animate);
    const r1 = land.set(s.remove, s.add);
    const r2 = s.elevBefore.length || s.surfBefore.length ? land.setProps(s.elevBefore, s.surfBefore) : null;
    if (s.waterBefore.length) land.setWater(s.waterBefore);
    if (s.meadowBefore.length) land.setMeadow(s.meadowBefore);
    const r = r1 && r2 ? mergeRect(r1, r2) : r1 ?? r2;
    if (r) {
      this.h.ground.commit([r], animate);
      if (s.elevBefore.length || s.surfBefore.length) {
        this.h.world.grass.invalidate(r.x0, r.z0, r.x1, r.z1);
      }
    }
    for (const e of s.swept) this.h.attach(e, animate);
    if (s.sweptRoads.length) this.h.restoreRoads(s.sweptRoads);
    this.h.onChanged();
  }

  /** 读档后给存档里新增的海岸补上礁石、海滨草与野花（植物本身已存在存档的 entities 里） */
  decorateLoaded(added: number[], seed: number): void {
    if (!added.length) return;
    const area = cellsRect(added, 6);
    const set = new Set(added);
    const freshCoast = (x: number, z: number) => {
      const v = GRID.at(x, z);
      if (v >= 0 && land.has(v)) return set.has(v);
      for (const w of GRID.near(x, z, 5)) if (land.has(w)) return set.has(w);
      return false;
    };
    const id = 10000 + this.nextId++;
    const field = decorate({ rocks: this.h.world.rocks, planter: this.h.world.planter }, area, {
      rng: new Rng(seed).fork(10),
      owner: id,
      fresh: freshCoast,
      occupied: (x, z, rad) => this.h.occupied(x, z, rad),
    });
    const group = field.build();
    group.name = `land-flowers-${id}`;
    this.h.scene.add(group);
    this.h.ground.extraFlowers.push(field);
    this.decor.set(id, { flowers: field, group });
    this.h.ground.flush();
  }

  private dropStroke(s: LandStroke): void {
    for (const e of s.grown) if (!e.attached) disposeEntity(e);
    for (const e of s.swept) if (!e.attached) disposeEntity(e);
  }

  // ---------------------------------------------------------------------------
  // 装饰：新陆地落定后自动长出礁石、海滨草、野花与零星灌木/小树
  // ---------------------------------------------------------------------------
  private scheduleDecor(s: LandStroke): void {
    if (!this.pending.includes(s)) this.pending.push(s);
    this.flushPending();
  }

  private flushPending(): void {
    if (!this.pending.length) return;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const s = this.pending[i];
      if (this.h.terrain.animatingIn(s.area)) continue;
      this.pending.splice(i, 1);
      // 只有这些格子现在仍是陆地才长（防止中途被撤销）
      if (s.add.some((v) => land.has(v))) this.decorateStroke(s, true);
    }
  }

  private decorateStroke(s: LandStroke, pop: boolean): void {
    if (this.decor.has(s.id)) return;
    const area = cellsRect(s.add, 6);
    const addedPts = s.add.map((v) => {
      const c = GRID.cell(v);
      return [c.x, c.z] as [number, number];
    });
    // 用预计算的格心距离快速判断是否是新涂出的陆地或海岸（避免数百次 GRID.at / GRID.near 空间桶排序）
    const nearAdded = (x: number, z: number, r2: number): boolean => {
      for (let i = 0; i < addedPts.length; i++) {
        const dx = addedPts[i][0] - x;
        const dz = addedPts[i][1] - z;
        if (dx * dx + dz * dz <= r2) return true;
      }
      return false;
    };
    const freshLand = (x: number, z: number) => nearAdded(x, z, 3.6 * 3.6);
    const freshCoast = (x: number, z: number) => nearAdded(x, z, 6.2 * 6.2);

    // 新的大片陆地上零星长出小树与灌木（离房子远一点）
    if (s.decorated) {
      for (const e of s.grown) this.h.attach(e, pop);
    } else {
      const rng = new Rng(s.seed);
      const plants = scatterPlants(area, {
        rng: rng.fork(30),
        density: 0.45,
        fresh: freshLand,
        occupied: (x, z, rad) => this.h.occupied(x, z, rad + 1.8),
      });
      for (const st of plants) {
        const e = this.h.create(st);
        this.h.attach(e, pop);
        s.grown.push(e);
      }
      s.decorated = true;
    }

    const field = decorate({ rocks: this.h.world.rocks, planter: this.h.world.planter }, area, {
      rng: new Rng(s.seed).fork(10),
      owner: s.id,
      fresh: freshCoast,
      occupied: (x, z, rad) => this.h.occupied(x, z, rad),
    });
    const group = field.build();
    group.name = `land-flowers-${s.id}`;
    this.h.scene.add(group);
    this.h.ground.extraFlowers.push(field);
    this.decor.set(s.id, { flowers: field, group });
    this.h.ground.flush();
  }

  private undecorateStroke(s: LandStroke, animate: boolean): void {
    const d = this.decor.get(s.id);
    if (d) {
      this.h.scene.remove(d.group);
      d.flowers.dispose();
      const i = this.h.ground.extraFlowers.indexOf(d.flowers);
      if (i >= 0) this.h.ground.extraFlowers.splice(i, 1);
      this.decor.delete(s.id);
    }
    for (const e of s.grown) this.h.detach(e, animate);
    this.h.world.rocks.removeOwner(s.id);
    this.h.world.planter.woodLayer.removeOwner(s.id);
    this.h.world.planter.leafLayer.removeOwner(s.id);
    unblockOwner(s.id);
    this.h.ground.flush();
  }

  update(t: number): void {
    this.ring.update(t);
  }
}
