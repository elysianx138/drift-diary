import * as THREE from 'three';
import type { OutlineEffect, EffectPass } from 'postprocessing';
import { Rng } from '../core/rng';
import { heightAt, PONDS, type Terrain } from '../world/terrain';
import type { WorldHandles } from '../world/world';
import type { DepthMap } from '../world/depth';
import { GRID, land, type MeadowKind, type WaterKind } from '../world/land';
import { initialLand } from '../world/island';
import { createEntity, disposeEntity, isWaterProp, pickVariant, CAPPED_LANDMARK_VARIANTS, KIND_LABEL, type Entity, type EntityCtx, type EntityState, type Kind } from './entities';
import { nextRuralUpgrade, RURAL_VARIANTS } from '../build/rural';
import { readUnlockedSkins } from '../ui/nameplate';
import { checkPlacement, pondFor, pondRect, type Verdict } from './rules';
import { Ground } from './ground';
import { LandSystem } from './land';
import { RoadSystem } from './roads';
import { WaterBrushSystem } from './waterbrush';
import { WaterwayRenderer } from '../world/waterways';
import { FlowerBrushSystem } from './flowerbrush';
import { MeadowRenderer } from '../world/meadows';
import { ForestBrushSystem, type ForestKind } from './forestbrush';
import { buildSaveData, type SaveData } from './save';
import { VisitHistoryStash } from './visitHistory';
import { Batcher } from './batch';
import { GroundRing, RING_COLORS, Tweens, applyGhost, clearGhost, ease } from './visuals';
import { contourLoops, footprintSDF, footprintAABB, toWorld, type Pose, type Rect, type Shape } from './shapes';
import type { CameraRig } from './camera';
import { BlockSystem } from '../town/blocks';
import { ellipseDistance } from '../world/layout';
import { TownLife } from '../world/life';
import { sound } from '../core/audio';
import { tr } from '../core/i18n';

// ---------------------------------------------------------------------------
// 玩法层：工具、放置、选中、拖动、旋转、删除、画路、扩岛与撤销。
// 世界只认「状态」：每个物件 = 种类 + 位置 + 朝向 + 种子；地形是这些状态的函数，
// 所以撤销、重做只是把状态换回去，地形、草、花会跟着重新长好。
// ---------------------------------------------------------------------------

export type Tool = 'select' | 'block' | 'landmark' | 'road' | Kind | 'land' | 'delete';

export interface GameUI {
  setTool(t: Tool): void;
  setHistory(canUndo: boolean, canRedo: boolean): void;
  showBubble(x: number, y: number, title: string, canUpgrade?: boolean): void;
  hideBubble(): void;
  setBubbleMoving?(active: boolean): void;
  toast(msg: string): void;
}

export interface Cmd {
  do(): void;
  undo(): void;
  /** 这条记录被丢弃（重做栈被新操作清空、或超出历史上限）时调用 */
  drop?(): void;
}

const LIFT: Record<Kind, number> = { tree: 0.3, flowers: 0.22, pond: 0.12, lamp: 0.24 };
const TOP: Record<Kind, number> = { tree: 5.5, flowers: 1.4, pond: 0.9, lamp: 3.1 };

export interface GameOpts {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  rig: CameraRig;
  world: WorldHandles;
  terrain: Terrain;
  depth: DepthMap;
  outline: OutlineEffect;
  outlinePass: EffectPass;
  ui: GameUI;
  onLandChanged: () => void;
  /** 启动时要恢复的存档（没有则为 null） */
  save?: SaveData | null;
  /** 世界状态变化时通知外部自动存档 */
  onMutated?: () => void;
}

export class Game {
  readonly entities: Entity[] = [];
  readonly tweens = new Tweens();
  readonly ground: Ground;
  readonly land: LandSystem;
  /** 可绘制小路（乡村 / 石板 / 灯笼街 / 汀步花径 / 现代 / 木栈道 / 海边铁轨） */
  readonly roads: RoadSystem;
  /** 自由引水画笔（人工湖 / 石砌运河 / 秘境温泉） */
  readonly waterBrush: WaterBrushSystem;
  /** 自由水系渲染与空间魔法（水面 / 护岸 / 飞瀑流泉 / 温泉热气 / 白天鹅） */
  readonly waterways: WaterwayRenderer;
  /** 漫山花海画笔（薰衣草 / 向日葵 / 粉黛草 / 郁金香 / 白雏菊） */
  readonly flowerBrush: FlowerBrushSystem;
  /** 漫山花海渲染与空间魔法（全岛合批花海 / 招蜂引蝶 / 马卡龙小风车） */
  readonly meadows: MeadowRenderer;
  /** 一键造林画笔（樱花山林 / 红枫银杏林 / 岚山翠竹林 / 童话森林 / 热带椰林） */
  readonly forestBrush: ForestBrushSystem;
  /** 房块（小镇格子） */
  readonly blocks: BlockSystem;
  /** 小镇生命力（散步小人与复古小汽车） */
  readonly life: TownLife;
  /** 玩家自定义的专属小岛名字与今日独白 */
  islandTitle = tr('浮岛记 · 第一座浮岛', 'Drift Diary · My Island');
  islandMotto = tr('在只属于自己的海岛上，听风看海，慢慢生活。', 'Listen to the sea breeze and build at your own pace.');
  tool: Tool = 'select';
  selected: Entity | null = null;
  /** 点击选中气泡里的「移动」后进入点地搬家模式 */
  relocating: Entity | null = null;
  private ctx: EntityCtx;
  private undoStack: Cmd[] = [];
  private redoStack: Cmd[] = [];
  private visitStash = new VisitHistoryStash<Entity, Cmd, SaveData>();
  private rng = new Rng((Date.now() % 100000) + 17);
  /** 预览、拖动用的环（绿 = 可以放，珊瑚红 = 不行） */
  private ring = new GroundRing();
  /** 选中物件脚下的环 */
  private selRing = new GroundRing();
  private hoverRing = new GroundRing();
  private ghost: Entity | null = null;
  private ghostVerdict: Verdict = { ok: false };
  private ghostVisible = false;
  private placeRot = 0;
  /** 各大类当前选中的二级细分款式（-1 表示随机款式） */
  subVariants: Record<Kind, number> = { tree: 0, flowers: 0, pond: 4, lamp: RURAL_VARIANTS.hutLv1 };
  /** 地标工具当前选中的独立 3D 地标实体编号（null 表示使用房块地标 sunroom/clocktower/lighthouse） */
  landmarkEntityVariant: number | null = null;
  private drag: { e: Entity; from: Pose; offX: number; offZ: number; verdict: Verdict; bad: boolean } | null = null;
  private time = 0;
  private hovered: Entity | null = null;
  private batcher: Batcher;
  /** 最近一次操作的时间：安静一会儿后才把植物重新合批 */
  private lastAction = 0;

  constructor(private o: GameOpts) {
    this.ctx = { world: o.world, depth: o.depth };
    this.batcher = new Batcher(o.scene);
    this.ground = new Ground(o.terrain, o.world, () => this.entities);
    this.ground.snapEntity = (e) => this.snap(e);
    this.ground.onFlush = () => this.batcher.flush();
    this.land = new LandSystem({
      terrain: o.terrain,
      world: o.world,
      ground: this.ground,
      scene: o.scene,
      create: (st) => createEntity(this.ctx, st),
      attach: (e: Entity, pop: boolean, quiet?: boolean) => this.attach(e, pop, quiet),
      detach: (e: Entity, anim: boolean, quiet?: boolean) => this.detach(e, anim, quiet),
      entities: () => this.entities,
      hasHouse: (v) => this.blocks.town.floors(v) > 0,
      sweepRoads: (r) => this.roads.sweepSubmerged(r),
      restoreRoads: (list) => this.roads.restore(list),
      occupied: (x, z, r) => this.occupied(x, z, r) || this.blocks.town.covers(x, z, r),
      pushCmd: (c) => this.pushCmd(c),
      toast: (m) => o.ui.toast(m),
      camDist: () => o.rig.dist,
      onChanged: () => {
        this.waterways.rebuild();
        this.meadows.rebuild();
        o.onLandChanged();
      },
    });
    this.waterways = new WaterwayRenderer(o.world, o.depth);
    o.scene.add(this.waterways.group);
    this.waterBrush = new WaterBrushSystem({
      scene: o.scene,
      ground: this.ground,
      entities: () => this.entities,
      attach: (e: Entity, pop: boolean, quiet?: boolean) => this.attach(e, pop, quiet),
      detach: (e: Entity, anim: boolean, quiet?: boolean) => this.detach(e, anim, quiet),
      hasHouse: (v) => this.blocks.town.floors(v) > 0,
      pushCmd: (c) => this.pushCmd(c),
      toast: (m) => o.ui.toast(m),
      camDist: () => o.rig.dist,
      onWaterChanged: (area) => {
        this.waterways.rebuild();
        this.meadows.rebuild();
        if (area) this.roads.net.refreshArea(area, true);
        this.o.onMutated?.();
      },
    });
    this.meadows = new MeadowRenderer((v) => this.blocks.town.floors(v) > 0);
    o.scene.add(this.meadows.group);
    this.flowerBrush = new FlowerBrushSystem({
      scene: o.scene,
      hasHouse: (v) => this.blocks.town.floors(v) > 0,
      pushCmd: (c) => this.pushCmd(c),
      toast: (m) => o.ui.toast(m),
      camDist: () => o.rig.dist,
      onMeadowChanged: () => {
        this.meadows.rebuild();
        this.o.onMutated?.();
      },
    });
    this.forestBrush = new ForestBrushSystem({
      scene: o.scene,
      entities: () => this.entities,
      create: (st) => createEntity(this.ctx, st),
      attach: (e: Entity, pop: boolean, quiet?: boolean) => this.attach(e, pop, quiet),
      detach: (e: Entity, anim: boolean, quiet?: boolean) => this.detach(e, anim, quiet),
      hasHouse: (v) => this.blocks.town.floors(v) > 0,
      pushCmd: (c) => this.pushCmd(c),
      toast: (m) => o.ui.toast(m),
      camDist: () => o.rig.dist,
      onChanged: () => {
        this.acted();
        this.o.onMutated?.();
      },
    });
    this.roads = new RoadSystem({
      scene: o.scene,
      ground: this.ground,
      tweens: this.tweens,
      entities: () => this.entities,
      hasHouse: (v) => this.blocks.town.floors(v) > 0,
      inPond: (x, z) => this.inPond(x, z),
      blocked: (x, z, r) => this.occupied(x, z, r) || this.blocks.town.covers(x, z, r),
      setPose: (e, p) => this.setPose(e, p),
      unbatch: (e) => this.unbatch(e),
      acted: () => this.acted(),
      pushCmd: (c) => this.pushCmd(c),
      run: (c) => this.run(c),
      toast: (m) => o.ui.toast(m),
      camDist: () => o.rig.dist,
    });
    this.ground.onRefreshRoads = (r, heightChanged = true) => {
      this.roads.net.refreshArea(r, heightChanged);
      if (land.meadow.size) this.meadows.rebuild();
    };
    this.blocks = new BlockSystem({
      scene: o.scene,
      world: o.world,
      ground: this.ground,
      tweens: this.tweens,
      entities: () => this.entities,
      run: (c) => this.run(c),
      setPose: (e, p) => this.setPose(e, p),
      unbatch: (e) => this.unbatch(e),
      acted: () => this.acted(),
      toast: (m) => o.ui.toast(m),
      camDist: () => o.rig.dist,
      raiseLandForBlock: (v) => this.land.makeSeaBlockCmd(v),
    });
    this.life = new TownLife(this.roads.net, this.blocks.town, () => this.entities);
    o.scene.add(this.life.group, this.ring.mesh, this.selRing.mesh, this.hoverRing.mesh);
    this.hoverRing.opacity = 0.55;
    this.selRing.pulse = 1;

    if (o.save) {
      this.loadSave(o.save);
    } else {
      // 开局小岛的树与灌木交给玩法层：可以选中、搬动、移除，盖房时会自动让位
      for (const st of o.world.initial) {
        const e = createEntity(this.ctx, st);
        this.attach(e, false);
        this.batcher.add(e);
      }
      this.batcher.flush();
    }
  }

  private inPond(x: number, z: number): boolean {
    for (const e of this.entities) {
      if (!e.attached || e.lifted || !e.pond) continue;
      if (ellipseDistance(e.pond, x, z) < 0.6) return true;
    }
    return false;
  }

  private loadSave(save: SaveData): void {
    if (save.title) this.islandTitle = save.title;
    if (save.motto) this.islandMotto = save.motto;
    if (save.season) this.life.setSeason(save.season as any, false);
    if (save.weather) this.life.setWeather(save.weather as any);
    // 1. 恢复陆地增删、堆山高度、沙滩/礁石材质、自由水系与漫山花海
    const lr = land.set(save.landAdd, save.landRemove);
    const pr = save.landElev?.length || save.landSurf?.length ? land.setProps(save.landElev ?? [], save.landSurf ?? []) : null;
    const wr = save.landWater?.length ? land.setWater(save.landWater) : null;
    if (save.landMeadow?.length) land.setMeadow(save.landMeadow);
    if (lr || pr || wr) {
      const rects = [lr, pr, wr].filter((x): x is Rect => !!x);
      this.ground.commit(rects, false);
      this.waterways.rebuild();
      this.o.onLandChanged();
    }
    // 2. 恢复物件（树、花丛、池塘、路灯）
    for (const st of save.entities) {
      const e = createEntity(this.ctx, st);
      this.attach(e, false);
      if (e.kind === 'tree' || e.kind === 'flowers') this.batcher.add(e);
    }
    this.batcher.flush();
    // 3. 恢复小路（须在房块前恢复，以便临路房子开成咖啡馆并朝路开门）
    this.roads.load(save.roads);
    // 4. 恢复房块
    this.blocks.load(save.blocks);
    // 5. 刷新小路区域的地表颜色、草花与路边点缀（避开房块与树）
    if (save.roads.length) {
      const b = land.bounds;
      const area = { x0: b.x0 - 6, z0: b.z0 - 6, x1: b.x1 + 6, z1: b.z1 + 6 };
      this.ground.recolor([area]);
      this.roads.net.refreshArea(area);
    }
    // 6. 给存档里扩出来的新海岸补上礁石、海滨草与野花
    if (save.landAdd.length) this.land.decorateLoaded(save.landAdd, save.islandSeed);
    this.meadows.rebuild();
    this.o.world.grass.flush();
  }

  /** 运行时无刷新切换至另一座岛（用于漂流瓶梦境拜访、输入岛屿分享码、以及一键返回自家小岛） */
  loadSaveRuntime(save: SaveData): void {
    this.applyRuntimeSave(save, { disposeCurrentEntities: true, clearHistory: true });
  }

  /** 进入梦境拜访：保留自家岛的实体与撤销/重做历史，避免返回后命令引用已释放实体 */
  enterDreamVisit(dreamSave: SaveData, islandSeed: number, preset: string): void {
    if (!this.visitStash.active) {
      if (this.drag) this.endDrag(true);
      this.select(null);
      const snapshot = this.exportSave(islandSeed, preset);
      this.visitStash.capture({
        save: snapshot,
        entities: this.entities.filter((e) => e.attached),
        undoStack: this.undoStack,
        redoStack: this.redoStack,
      });
      this.applyRuntimeSave(dreamSave, { disposeCurrentEntities: false, clearHistory: true });
      return;
    }
    // 已在梦境岛之间跳转：直接释放上一座梦境岛的实体，不覆盖原始家园备份
    this.applyRuntimeSave(dreamSave, { disposeCurrentEntities: true, clearHistory: true });
  }

  /** 从梦境拜访返回自家岛：释放梦境实体并恢复原实体与撤销/重做历史 */
  returnFromDreamVisit(): SaveData | null {
    const home = this.visitStash.take();
    if (!home) return null;
    this.applyRuntimeSave(home.save, {
      disposeCurrentEntities: true,
      clearHistory: false,
      restoreEntities: home.entities,
    });
    this.undoStack = home.undoStack;
    this.redoStack = home.redoStack;
    this.syncHistory();
    return home.save;
  }

  private applyRuntimeSave(
    save: SaveData,
    opts: { disposeCurrentEntities: boolean; clearHistory: boolean; restoreEntities?: Entity[] },
  ): void {
    if (this.drag) this.endDrag(true);
    this.select(null);
    if (opts.clearHistory) {
      this.undoStack = [];
      this.redoStack = [];
      this.syncHistory();
    }
    for (const e of [...this.entities]) {
      this.detach(e, false);
      if (opts.disposeCurrentEntities) disposeEntity(e);
    }
    this.blocks.clearAll();
    this.roads.clearAll();

    const baseSet = new Set(initialLand(save.islandSeed));
    for (const v of save.landAdd) baseSet.add(v);
    for (const v of save.landRemove) baseSet.delete(v);
    const toAdd: number[] = [];
    const toRem: number[] = [];
    for (const v of baseSet) if (!land.has(v)) toAdd.push(v);
    for (const v of land.cells) if (!baseSet.has(v)) toRem.push(v);
    const cr = land.clearProps();
    const lr = toAdd.length || toRem.length ? land.set(toAdd, toRem) : null;
    const pr = save.landElev?.length || save.landSurf?.length ? land.setProps(save.landElev ?? [], save.landSurf ?? []) : null;
    const wr = save.landWater?.length ? land.setWater(save.landWater) : null;
    if (save.landMeadow?.length) land.setMeadow(save.landMeadow);
    const landRects = [cr, lr, pr, wr].filter((x): x is Rect => !!x);
    if (landRects.length) {
      this.ground.commit(landRects, false);
      this.o.onLandChanged();
    }
    this.waterways.rebuild();
    this.meadows.rebuild();

    const rawTitle = save.title?.trim();
    this.islandTitle =
      !rawTitle || rawTitle === '月光小镇' || rawTitle === '月光小镇 · 第一座小岛'
        ? '浮岛记 · 第一座浮岛'
        : rawTitle;
    this.islandMotto = save.motto || '在只属于自己的海岛上，听风看海，慢慢生活。';
    this.life.setSeason((save.season as any) || 'summer', false);
    this.life.setWeather((save.weather as any) || 'clear');

    if (opts.restoreEntities) {
      for (const e of opts.restoreEntities) {
        this.attach(e, false);
        if (e.kind === 'tree' || e.kind === 'flowers') this.batcher.add(e);
      }
    } else {
      for (const st of save.entities) {
        const e = createEntity(this.ctx, st);
        this.attach(e, false);
        if (e.kind === 'tree' || e.kind === 'flowers') this.batcher.add(e);
      }
    }
    this.batcher.flush();
    this.roads.load(save.roads);
    this.blocks.load(save.blocks);
    const b = land.bounds;
    const area = { x0: b.x0 - 8, z0: b.z0 - 8, x1: b.x1 + 8, z1: b.z1 + 8 };
    this.ground.recolor([area]);
    this.roads.net.refreshArea(area);
    this.o.world.grass.flush();
    this.life.syncNow();
  }

  /** 为「1.6米街头漫步视角」挑选一处最舒服的落脚点（优先站在房子门前街道，朝向房屋与街景） */
  findStrollSpot(): { x: number; z: number; yaw: number } {
    for (const h of this.blocks.town.houses.values()) {
      const s = h.built.stoop;
      if (s) {
        const x = s.x + s.nx * 3.8;
        const z = s.z + s.nz * 3.8;
        return { x, z, yaw: Math.atan2(s.nx, s.nz) };
      }
    }
    if (this.roads.net.cells.size > 0) {
      const v = this.roads.net.cells.keys().next().value!;
      const c = GRID.cell(v);
      return { x: c.x, z: c.z, yaw: 0 };
    }
    return { x: 0, z: 4.5, yaw: 0 };
  }

  exportSave(islandSeed: number, preset: string): SaveData {
    return buildSaveData({
      islandSeed,
      preset,
      season: this.life.season,
      weather: this.life.weather,
      title: this.islandTitle,
      motto: this.islandMotto,
      blocks: this.blocks.exportStacks(),
      roads: this.roads.exportCells(),
      entities: this.entities.filter((e) => e.attached).map((e) => ({ ...e.state })),
    });
  }

  /** 要单独操作某一株植物：先从合批里拿出来 */
  unbatch(e: Entity): void {
    if (!this.batcher.has(e)) return;
    this.batcher.remove(e);
    this.batcher.flush();
  }

  acted(): void {
    this.lastAction = this.time;
  }

  // ---------------------------------------------------------------------------
  // 状态
  // ---------------------------------------------------------------------------
  get dragging(): boolean {
    return this.drag !== null;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  run(cmd: Cmd): void {
    cmd.do();
    this.pushCmd(cmd);
  }

  /** 把已经实时执行完的一笔操作（如拖动涂地、画路）记进撤销栈 */
  pushCmd(cmd: Cmd): void {
    this.undoStack.push(cmd);
    if (this.undoStack.length > 200) this.undoStack.shift()!.drop?.();
    for (const c of this.redoStack) c.drop?.();
    this.redoStack.length = 0;
    this.syncHistory();
    this.o.onMutated?.();
  }

  /** 放下 / 移除一个物件的历史记录；记录被丢弃且物件不在世界里时释放它 */
  private placeCmd(e: Entity): Cmd {
    return { do: () => this.attach(e, true), undo: () => this.detach(e, true), drop: () => !e.attached && disposeEntity(e) };
  }

  private removeCmd(e: Entity): Cmd {
    return { do: () => this.detach(e, true), undo: () => this.attach(e, true), drop: () => !e.attached && disposeEntity(e) };
  }

  undo(): void {
    if (this.drag) this.endDrag(true);
    if (this.land.active) this.land.end();
    if (this.roads.active) this.roads.end();
    const cmd = this.undoStack.pop();
    if (!cmd) return;
    cmd.undo();
    this.redoStack.push(cmd);
    this.syncHistory();
    sound.playUndo(false);
    this.o.onMutated?.();
  }

  redo(): void {
    if (this.drag) this.endDrag(true);
    if (this.land.active) this.land.end();
    if (this.roads.active) this.roads.end();
    const cmd = this.redoStack.pop();
    if (!cmd) return;
    cmd.do();
    this.undoStack.push(cmd);
    this.syncHistory();
    sound.playUndo(true);
    this.o.onMutated?.();
  }

  private syncHistory(): void {
    this.o.ui.setHistory(this.canUndo, this.canRedo);
    if (this.selected && !this.selected.attached) this.select(null);
    this.refreshSelection();
  }

  // ---------------------------------------------------------------------------
  // 物件进出世界（不记历史）
  // ---------------------------------------------------------------------------
  /** 传统池塘挖地：登记进地形，返回需要重烘的范围（水上奇观浮件不挖地） */
  private addMods(e: Entity): Rect | null {
    if (e.kind === 'pond' && !isWaterProp(e)) {
      e.pond = pondFor(e, e.state);
      PONDS.push(e.pond);
      return pondRect(e.pond);
    }
    return null;
  }

  private removeMods(e: Entity): Rect | null {
    if (e.pond) {
      const r = pondRect(e.pond);
      const i = PONDS.indexOf(e.pond);
      if (i >= 0) PONDS.splice(i, 1);
      e.pond = null;
      return r;
    }
    return null;
  }

  /** 按当前地形或自由水面把物件落到地上/水面上 */
  private snap(e: Entity): void {
    const { x, z, rot } = e.state;
    e.baseY = e.pond ? e.pond.level : isWaterProp(e) ? (land.waterLevelAt(x, z) ?? Math.max(0, heightAt(x, z))) : heightAt(x, z);
    e.root.position.set(x, e.baseY, z);
    e.root.rotation.y = rot;
    e.root.updateMatrixWorld(true);
    e.onPose?.();
    e.resnap?.();
    this.batcher.touch(e);
  }

  attach(e: Entity, pop: boolean, quiet = false): void {
    if (e.attached) return;
    this.tweens.cancel(e);
    e.body.scale.setScalar(1);
    e.body.position.y = 0;
    e.body.rotation.set(0, 0, 0);
    clearGhost(e.body);
    e.preview?.(false);
    this.o.scene.add(e.root);
    this.entities.push(e);
    e.attached = true;
    e.lifted = false;
    const r = this.addMods(e);
    if (r) this.ground.commit([r]);
    this.snap(e);
    e.activate();
    if (pop && e.kind === 'flowers') this.blocks.refreshNear(e.state.x, e.state.z, 6);
    if (pop) {
      this.popIn(e);
      if (!quiet) sound.playEntityPlace(e.kind, e.state.variant);
      if (e.slots.length > 0) this.life.notifyNewEntity(e);
    }
  }

  detach(e: Entity, animate: boolean, quiet = false): void {
    if (!e.attached) return;
    this.unbatch(e);
    e.attached = false;
    e.lifted = false;
    const i = this.entities.indexOf(e);
    if (i >= 0) this.entities.splice(i, 1);
    const r = this.removeMods(e);
    if (r) this.ground.commit([r]);
    e.deactivate();
    if (animate && e.kind === 'flowers') this.blocks.refreshNear(e.state.x, e.state.z, 6);
    if (this.selected === e) this.select(null);
    if (this.hovered === e) this.hovered = null;
    if (!animate) {
      this.o.scene.remove(e.root);
      return;
    }
    if (!quiet) sound.playBlockRemove(0);
    // 轻轻一缩，像被收进口袋
    const y0 = e.body.position.y;
    this.tweens.add(
      0.26,
      (k) => {
        const s = 1 - ease.inBack(k, 1.4);
        e.body.scale.setScalar(Math.max(0.001, s));
        e.body.position.y = y0 + k * 0.25;
      },
      () => {
        if (!e.attached) this.o.scene.remove(e.root);
        e.body.scale.setScalar(1);
        e.body.position.y = 0;
      },
      e,
    );
  }

  /** 改变位置/朝向（建筑、池塘会先复原旧地形再塑形新地形） */
  setPose(e: Entity, p: Pose): void {
    this.acted();
    const r1 = this.removeMods(e);
    if (r1) this.ground.commit([r1]);
    e.state.x = p.x;
    e.state.z = p.z;
    e.state.rot = p.rot;
    if (e.attached) {
      const r2 = this.addMods(e);
      if (r2) this.ground.commit([r2]);
    }
    this.snap(e);
    this.batcher.flush();
  }

  private popIn(e: Entity): void {
    this.tweens.add(
      0.42,
      (k) => {
        const s = 0.8 + 0.2 * ease.outBack(k, 2.2);
        e.body.scale.set(s, s, s);
        e.body.position.y = ease.settle(k) * 0.4;
      },
      () => {
        e.body.scale.setScalar(1);
        e.body.position.y = 0;
      },
      e,
    );
  }

  private settle(e: Entity, fromY: number): void {
    this.tweens.add(
      0.36,
      (k) => {
        e.body.position.y = fromY * (1 - ease.outCubic(Math.min(1, k * 1.6))) + (k > 0.62 ? Math.sin(((k - 0.62) / 0.38) * Math.PI) * 0.05 : 0);
        e.body.rotation.x *= 0.8;
        e.body.rotation.z *= 0.8;
      },
      () => {
        e.body.position.y = 0;
        e.body.rotation.set(0, 0, 0);
      },
      e,
    );
  }

  /** 某点附近是否已经有玩家摆的东西（扩岛装饰避让用） */
  occupied(x: number, z: number, r: number): boolean {
    for (const e of this.entities) {
      if (!e.attached) continue;
      if (footprintSDF(e.state, e.shapes, x, z) < r + 0.3) return true;
      if (e.canopy && Math.hypot(x - e.state.x, z - e.state.z) < e.canopy * 0.6 + r) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // 工具
  // ---------------------------------------------------------------------------
  setTool(t: Tool): void {
    if (this.relocating) this.cancelRelocate();
    if (this.drag) this.endDrag(true);
    if (this.land.active) this.land.end();
    if (this.roads.active) this.roads.end();
    if (this.waterBrush.active) this.waterBrush.end();
    if (this.flowerBrush.active) this.flowerBrush.end();
    if (this.forestBrush.active) this.forestBrush.end();
    this.tool = t;
    this.disposeGhost();
    this.land.hideHover();
    this.roads.hideHover();
    this.waterBrush.hideHover();
    this.flowerBrush.hideHover();
    this.forestBrush.hideHover();
    this.ring.mesh.visible = false;
    this.hoverRing.mesh.visible = false;
    this.hovered = null;
    this.blocks.hideHover();
    if (t === 'block') {
      this.blocks.mode = 'normal';
    } else if (t === 'landmark') {
      if (this.landmarkEntityVariant === null && this.blocks.mode === 'normal') this.blocks.mode = 'sunroom';
    }
    if (
      t === 'block' ||
      (t === 'landmark' && this.landmarkEntityVariant === null) ||
      t === 'land' ||
      t === 'road' ||
      (t === 'pond' && this.waterBrush.brush !== null) ||
      (t === 'flowers' && this.flowerBrush.brush !== null) ||
      (t === 'tree' && this.forestBrush.brush !== null)
    ) {
      this.select(null);
    }
    if (
      t === 'lamp' ||
      (t === 'landmark' && this.landmarkEntityVariant !== null) ||
      (t === 'pond' && this.waterBrush.brush === null) ||
      (t === 'flowers' && this.flowerBrush.brush === null) ||
      (t === 'tree' && this.forestBrush.brush === null)
    ) {
      this.placeRot = this.o.rig.yaw - 0.35;
      this.makeGhost(t === 'landmark' ? 'lamp' : t, t === 'landmark' ? (this.landmarkEntityVariant ?? undefined) : undefined);
    }
    this.o.ui.setTool(t);
    this.refreshSelection();
  }

  /** 是否正处于「地标 · 独立 3D 地标实体摆放」模式（荷兰大风车 / 中式古塔 / 星海天文台 / 初雪圣诞树 / 星海神树） */
  get landmarkEntityActive(): boolean {
    return this.tool === 'landmark' && this.landmarkEntityVariant !== null;
  }

  /** 查询某座独立 3D 地标的解锁与全岛限量状态 */
  landmarkStatus(variant: number): { unlocked: boolean; count: number; limit: number | null; reason?: string; needRedeem?: boolean } {
    const count = this.entities.filter((e) => e.attached && e.kind === 'lamp' && e.state.variant === variant).length;
    const limit = CAPPED_LANDMARK_VARIANTS.has(variant) ? 1 : null;
    if (variant === 17) {
      // 筑梦奇观 · 星海天文台：建成 12 层建筑或铺满 15 格街巷自动解锁（代表「我心中的小岛」繁荣实力）
      let floors = 0;
      for (const st of this.blocks.town.stacks.values()) floors += st.length;
      const roads = this.roads.net.cells.size;
      const unlocked = floors >= 12 || roads >= 15 || count > 0;
      return {
        unlocked,
        count,
        limit,
        reason: unlocked
          ? undefined
          : tr(
              `建成 12 层建筑或 15 格街巷自动解锁（当前 ${floors}/12 层 · ${roads}/15 格路）`,
              `Unlock at 12 building floors or 15 path tiles (${floors}/12 floors · ${roads}/15 paths)`,
            ),
      };
    }
    if (variant === 18) {
      const unlocked = readUnlockedSkins().has('event_snow') || count > 0;
      return {
        unlocked,
        count,
        limit,
        needRedeem: !unlocked,
        reason: unlocked
          ? undefined
          : tr(
              '「冬天的第一场雪」活动限定 · 在左上角手账输入礼券码 SNOW2026 即可解锁',
              'First Snow Event exclusive · Claim in Bulletin or redeem code SNOW2026',
            ),
      };
    }
    if (variant === 19) {
      const unlocked = readUnlockedSkins().has('event_star') || count > 0;
      return {
        unlocked,
        count,
        limit,
        needRedeem: !unlocked,
        reason: unlocked
          ? undefined
          : tr(
              '「我心中的小岛」活动限定 · 在左上角手账输入礼券码 MYISLAND 即可解锁',
              'My Drift Island exclusive · Claim in Bulletin or redeem code MYISLAND',
            ),
      };
    }
    return { unlocked: true, count, limit };
  }

  /** 切换地标抽屉中的独立 3D 地标（传 null 切回房块地标模式） */
  setLandmarkEntity(variant: number | null): void {
    this.landmarkEntityVariant = variant;
    if (this.tool === 'landmark') {
      this.disposeGhost();
      this.blocks.hideHover();
      if (variant !== null) {
        this.placeRot = this.o.rig.yaw - 0.35;
        this.makeGhost('lamp', variant);
      } else {
        this.select(null);
      }
    }
  }

  /** 是否正处于「水景 · 自由引水画笔」模式 */
  get waterBrushActive(): boolean {
    return this.tool === 'pond' && this.waterBrush.brush !== null;
  }

  /** 是否正处于「花艺 · 漫山花海画笔」模式 */
  get flowerBrushActive(): boolean {
    return this.tool === 'flowers' && this.flowerBrush.brush !== null;
  }

  /** 是否正处于「乔木 · 一键造林画笔」模式 */
  get forestBrushActive(): boolean {
    return this.tool === 'tree' && this.forestBrush.brush !== null;
  }

  /** 切换乔木的「一键造林画笔」（传 null 切回「四季名木」单棵精种模式） */
  setForestBrush(b: ForestKind | null): void {
    if (this.forestBrush.active) this.forestBrush.end();
    this.forestBrush.brush = b;
    if (this.tool === 'tree') {
      this.disposeGhost();
      this.forestBrush.hideHover();
      if (b === null) {
        this.placeRot = this.o.rig.yaw - 0.35;
        this.makeGhost('tree');
      } else {
        this.select(null);
      }
    }
  }

  /** 切换水景的「自由水系画笔」（传 null 切回「水上奇观」单品摆放模式） */
  setWaterBrush(b: WaterKind | null): void {
    if (this.waterBrush.active) this.waterBrush.end();
    this.waterBrush.brush = b;
    if (this.tool === 'pond') {
      this.disposeGhost();
      this.waterBrush.hideHover();
      if (b === null) {
        this.placeRot = this.o.rig.yaw - 0.35;
        this.makeGhost('pond');
      } else {
        this.select(null);
      }
    }
  }

  /** 切换花艺的「漫山花海画笔」（传 null 切回「庭院花艺」单品摆放模式） */
  setFlowerBrush(b: MeadowKind | null): void {
    if (this.flowerBrush.active) this.flowerBrush.end();
    this.flowerBrush.brush = b;
    if (this.tool === 'flowers') {
      this.disposeGhost();
      this.flowerBrush.hideHover();
      if (b === null) {
        this.placeRot = this.o.rig.yaw - 0.35;
        this.makeGhost('flowers');
      } else {
        this.select(null);
      }
    }
  }

  /** 切换某个大类下的二级细分款式（variant = -1 为随机），并立刻刷新手头预览 */
  setSubVariant(kind: Kind, variant: number): void {
    this.subVariants[kind] = variant;
    if (kind === 'pond') this.waterBrush.brush = null;
    if (kind === 'flowers') this.flowerBrush.brush = null;
    if (kind === 'tree') this.forestBrush.brush = null;
    if (this.tool === kind) {
      const prevPos = this.ghost && this.ghostVisible ? new THREE.Vector3(this.ghost.state.x, 0, this.ghost.state.z) : null;
      this.disposeGhost();
      this.waterBrush.hideHover();
      this.flowerBrush.hideHover();
      this.forestBrush.hideHover();
      this.makeGhost(kind);
      if (prevPos) this.hoverPlace(prevPos);
    }
  }

  private nextState(kind: Kind, x = 0, z = 0, overrideVariant?: number): EntityState {
    const seed = Math.floor(this.rng.next() * 1e9);
    const chosen = overrideVariant !== undefined ? overrideVariant : this.subVariants[kind];
    const variant = chosen >= 0 ? chosen : pickVariant(kind, new Rng(seed ^ 0x5bd1));
    const randomRot = kind === 'tree' || (kind === 'flowers' && variant < 6);
    const rot = randomRot ? new Rng(seed).range(0, Math.PI * 2) : this.placeRot;
    return { kind, x, z, rot, seed, variant };
  }

  private makeGhost(kind: Kind, overrideVariant?: number): void {
    const e = createEntity(this.ctx, this.nextState(kind, 0, 0, overrideVariant));
    applyGhost(e.body, false);
    e.preview?.(true);
    e.root.visible = false;
    this.o.scene.add(e.root);
    this.ghost = e;
    this.ghostVisible = false;
  }

  private disposeGhost(): void {
    if (!this.ghost) return;
    this.o.scene.remove(this.ghost.root);
    disposeEntity(this.ghost);
    this.ghost = null;
    this.ghostVisible = false;
    this.ring.mesh.visible = false;
  }

  /** 鼠标悬停：预览将要放下的物件 */
  hoverPlace(point: THREE.Vector3 | null): void {
    const g = this.ghost;
    if (!g) return;
    if (!point) {
      g.root.visible = false;
      this.ghostVisible = false;
      this.ring.mesh.visible = false;
      return;
    }
    if (g.kind === 'pond' || g.kind === 'lamp' || (g.kind === 'flowers' && g.state.variant >= 6)) g.state.rot = this.placeRot;
    g.state.x = point.x;
    g.state.z = point.z;
    this.ghostVerdict = checkPlacement(g, g.state, this.entities);
    applyGhost(g.body, !this.ghostVerdict.ok);
    this.positionFloating(g, LIFT[g.kind] * 0.5);
    g.root.visible = true;
    this.ghostVisible = true;
    this.showRing(this.ring, g, this.ghostVerdict.ok ? RING_COLORS.ok : RING_COLORS.bad);
  }

  /** 物件悬在地面上方：取占地范围里最高的地面 */
  private positionFloating(e: Entity, lift: number): void {
    let top = -Infinity;
    for (const [x, z] of this.samplePoints(e)) top = Math.max(top, heightAt(x, z));
    if (e.kind === 'pond') {
      top = isWaterProp(e) ? (land.waterLevelAt(e.state.x, e.state.z) ?? Math.max(0, heightAt(e.state.x, e.state.z))) : heightAt(e.state.x, e.state.z);
    }
    e.baseY = top;
    e.root.position.set(e.state.x, top + lift, e.state.z);
    e.root.rotation.y = e.state.rot;
    e.root.updateMatrixWorld(true);
    e.onPose?.();
  }

  private samplePoints(e: Entity): [number, number][] {
    const out: [number, number][] = [[e.state.x, e.state.z]];
    for (const sh of e.shapes) {
      if (sh.t === 'rect') {
        for (const [lx, lz] of [
          [sh.x0, sh.z0],
          [sh.x1, sh.z0],
          [sh.x0, sh.z1],
          [sh.x1, sh.z1],
          [(sh.x0 + sh.x1) / 2, (sh.z0 + sh.z1) / 2],
        ])
          out.push(toWorld(e.state, lx, lz));
      } else if (sh.t === 'circle') out.push(toWorld(e.state, sh.x, sh.z));
    }
    return out;
  }

  /** 点击放置。返回是否成功 */
  place(point: THREE.Vector3): boolean {
    const g = this.ghost;
    if (!g) return false;
    if (g.kind === 'lamp' && CAPPED_LANDMARK_VARIANTS.has(g.state.variant)) {
      const st = this.landmarkStatus(g.state.variant);
      if (!st.unlocked) {
        sound.playBlocked();
        this.o.ui.toast(st.reason ?? '该奇观尚未解锁');
        return false;
      }
      if (st.limit !== null && st.count >= st.limit) {
        sound.playBlocked();
        this.o.ui.toast(`全岛限量 ${st.limit} 座的稀世地标已经落成啦（可选中搬家或拆除后再摆）`);
        return false;
      }
    }
    if (g.kind === 'pond' || g.kind === 'lamp' || (g.kind === 'flowers' && g.state.variant >= 6)) g.state.rot = this.placeRot;
    g.state.x = point.x;
    g.state.z = point.z;
    const v = checkPlacement(g, g.state, this.entities);
    if (!v.ok) {
      // 触屏没有悬停预览：在点到的地方把预览显示一会儿，告诉玩家为什么不行
      sound.playBlocked();
      this.hoverPlace(point);
      this.shake(g);
      this.o.ui.toast(v.reason ?? tr('这里放不下', "Can't place here"));
      return false;
    }
    this.ghost = null;
    this.ghostVisible = false;
    this.ring.mesh.visible = false;
    const e = g;
    e.root.visible = true;
    this.run(this.placeCmd(e));
    this.select(e);
    if (this.tool === 'landmark' && this.landmarkEntityVariant !== null) {
      this.makeGhost('lamp', this.landmarkEntityVariant);
    } else {
      this.makeGhost(e.kind);
    }
    return true;
  }

  private shake(e: Entity): void {
    this.tweens.add(
      0.32,
      (k) => {
        e.body.position.x = Math.sin(k * Math.PI * 6) * 0.12 * (1 - k);
      },
      () => {
        e.body.position.x = 0;
      },
      'shake',
    );
  }

  // ---------------------------------------------------------------------------
  // 选中
  // ---------------------------------------------------------------------------
  select(e: Entity | null, showRing = true): void {
    const prev = this.selected;
    if (this.relocating && this.relocating !== e) this.cancelRelocate();
    this.acted();
    if (e) this.unbatch(e);
    this.selected = e;
    if (e && e !== prev && showRing) sound.playSelect();
    const meshes: THREE.Object3D[] = [];
    if (e) {
      e.body.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && o.visible && !o.userData.noOutline) meshes.push(o);
      });
    }
    this.o.outline.selection.set(meshes);
    this.o.outlinePass.enabled = meshes.length > 0;
    if (this.hovered === e) this.hoverRing.mesh.visible = false;
    if (!e) {
      this.selRing.mesh.visible = false;
      this.o.ui.hideBubble();
    } else if (showRing) this.refreshSelection();
  }

  private refreshSelection(): void {
    const e = this.selected;
    if (!e || !e.attached || this.drag) {
      this.selRing.mesh.visible = false;
      return;
    }
    this.showRing(this.selRing, e, RING_COLORS.select);
  }

  /** 把一个物件的占地轮廓画成地面光环 */
  private showRing(ring: GroundRing, e: Entity, color: THREE.Color): void {
    let shapes: Shape[] = e.shapes;
    if (e.kind === 'tree') shapes = [{ t: 'circle', x: 0, z: 0, r: Math.max(0.95, e.canopy * 0.55) }];
    else if (e.kind === 'flowers' && e.state.variant < 6) shapes = [{ t: 'circle', x: 0, z: 0, r: 1.05 }];
    else if (e.kind === 'lamp') {
      const baseR = e.shapes[0]?.t === 'circle' ? e.shapes[0].r : 0.3;
      shapes = [{ t: 'circle', x: 0, z: 0, r: Math.max(0.65, baseR + 0.14) }];
    }
    const pose = e.state;
    const box = footprintAABB(pose, shapes, 0.9);
    const loops = contourLoops((x, z) => footprintSDF(pose, shapes, x, z), box, 0.14, 0.22);
    const width = THREE.MathUtils.clamp(this.o.rig.dist * 0.0042, 0.09, 0.28);
    const yFn = isWaterProp(e)
      ? (x: number, z: number) => (land.waterLevelAt(x, z) ?? Math.max(0, heightAt(x, z))) + 0.08
      : undefined;
    ring.setLoops(loops, width, yFn);
    ring.color = color;
    ring.mesh.visible = true;
  }

  /** 悬停在物件上（选择 / 删除工具）：淡淡的提示环 */
  hoverEntity(e: Entity | null): void {
    if (e === this.hovered) return;
    this.hovered = e;
    if (!e || e === this.selected || this.drag) {
      this.hoverRing.mesh.visible = false;
      return;
    }
    this.showRing(this.hoverRing, e, this.tool === 'delete' ? RING_COLORS.bad : RING_COLORS.select);
  }

  // ---------------------------------------------------------------------------
  // 拖动
  // ---------------------------------------------------------------------------
  beginDrag(e: Entity, grab: THREE.Vector3): void {
    if (this.drag || !e.attached) return;
    if (this.relocating) {
      this.relocating = null;
      this.o.ui.setBubbleMoving?.(false);
    }
    this.unbatch(e);
    this.select(e, false);
    this.hoverRing.mesh.visible = false;
    this.selRing.mesh.visible = false;
    if (this.ghost) {
      this.ghost.root.visible = false;
      this.ghostVisible = false;
    }
    this.o.ui.hideBubble();
    const from = { x: e.state.x, z: e.state.z, rot: e.state.rot };
    this.tweens.cancel(e, true);
    const worldY = e.root.position.y + e.body.position.y;
    // 拿起来：地台、池塘先复原，草会重新长回来
    const r = this.removeMods(e);
    e.lifted = true;
    if (r) this.ground.commit([r]);
    e.preview?.(true);
    this.drag = { e, from, offX: e.state.x - grab.x, offZ: e.state.z - grab.z, verdict: { ok: true }, bad: false };
    this.positionFloating(e, 0);
    e.body.position.y = worldY - e.root.position.y;
    const y0 = e.body.position.y;
    sound.playLift();
    this.tweens.add(0.18, (k) => (e.body.position.y = y0 + (LIFT[e.kind] - y0) * ease.outCubic(k)), undefined, e);
    this.updateDragVerdict();
  }

  dragTo(point: THREE.Vector3): void {
    const d = this.drag;
    if (!d) return;
    const e = d.e;
    const px = e.state.x;
    const pz = e.state.z;
    e.state.x = point.x + d.offX;
    e.state.z = point.z + d.offZ;
    const bodyY = e.body.position.y;
    this.positionFloating(e, 0);
    e.body.position.y = bodyY;
    // 跟着拖动方向轻轻倾斜
    const vx = e.state.x - px;
    const vz = e.state.z - pz;
    const c = Math.cos(e.state.rot);
    const s = Math.sin(e.state.rot);
    const lx = vx * c - vz * s;
    const lz = vx * s + vz * c;
    const tilt = 0.12;
    e.body.rotation.z += (THREE.MathUtils.clamp(-lx * 0.6, -1, 1) * tilt - e.body.rotation.z) * 0.35;
    e.body.rotation.x += (THREE.MathUtils.clamp(lz * 0.6, -1, 1) * tilt - e.body.rotation.x) * 0.35;
    this.updateDragVerdict();
  }

  private updateDragVerdict(): void {
    const d = this.drag!;
    d.verdict = checkPlacement(d.e, d.e.state, this.entities);
    const bad = !d.verdict.ok;
    if (bad !== d.bad) {
      d.bad = bad;
      if (bad) applyGhost(d.e.body, true);
      else clearGhost(d.e.body);
    }
    this.showRing(this.ring, d.e, bad ? RING_COLORS.bad : RING_COLORS.ok);
  }

  /** 拖动中旋转 */
  rotateDrag(dir = 1): void {
    const d = this.drag;
    if (!d) return;
    d.e.state.rot += (dir * Math.PI) / 4;
    sound.playRotate();
    const bodyY = d.e.body.position.y;
    this.positionFloating(d.e, 0);
    d.e.body.position.y = bodyY;
    this.updateDragVerdict();
  }

  endDrag(cancel = false): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    const e = d.e;
    const to = { x: e.state.x, z: e.state.z, rot: e.state.rot };
    const visualY = e.root.position.y + e.body.position.y;
    clearGhost(e.body);
    e.preview?.(false);
    e.lifted = false;
    const moved = Math.hypot(to.x - d.from.x, to.z - d.from.z) > 0.05 || Math.abs(to.rot - d.from.rot) > 1e-3;
    if (cancel || !d.verdict.ok || !moved) {
      if (!cancel && !d.verdict.ok && moved) {
        sound.playBlocked();
        this.o.ui.toast(d.verdict.reason ?? tr('这里放不下', "Can't place here"));
      } else if (!cancel) {
        sound.playDrop();
      }
      this.setPose(e, d.from);
    } else {
      const from = d.from;
      sound.playDrop();
      this.run({ do: () => this.setPose(e, to), undo: () => this.setPose(e, from) });
    }
    e.body.position.y = visualY - e.root.position.y;
    this.settle(e, e.body.position.y);
    this.ring.mesh.visible = false;
    this.refreshSelection();
  }

  // ---------------------------------------------------------------------------
  // 选中物件的操作
  // ---------------------------------------------------------------------------
  /** R 键：拖动中转拖着的，悬停预览时转预览，否则转选中的 */
  rotateKey(dir = 1): void {
    if (this.drag) return this.rotateDrag(dir);
    if (this.ghost && (this.ghostVisible || !this.selected)) {
      this.placeRot += (dir * Math.PI) / 4;
      sound.playRotate();
      if (this.ghostVisible) {
        const g = this.ghost;
        this.hoverPlace(new THREE.Vector3(g.state.x, 0, g.state.z));
      }
      return;
    }
    this.rotateSelected(dir);
  }

  rotateSelected(dir = 1): void {
    if (this.drag) return this.rotateDrag(dir);
    const e = this.selected;
    if (!e) return;
    const from = { x: e.state.x, z: e.state.z, rot: e.state.rot };
    const to = { ...from, rot: from.rot + (dir * Math.PI) / 4 };
    // 先把自己的地台拿掉再判断，判断完再按结果放回去
    const r = this.removeMods(e);
    e.lifted = true;
    if (r) this.ground.commit([r]);
    const v = checkPlacement(e, to, this.entities);
    e.lifted = false;
    if (!v.ok) {
      sound.playBlocked();
      this.setPose(e, from);
      this.shake(e);
      this.o.ui.toast(v.reason ?? tr('转不过来', "Can't rotate here"));
      return;
    }
    sound.playRotate();
    this.run({ do: () => this.setPose(e, to), undo: () => this.setPose(e, from) });
    // 转身时轻轻一跳
    this.tweens.add(
      0.3,
      (k) => {
        e.body.position.y = Math.sin(k * Math.PI) * 0.18;
        e.body.rotation.y = -((dir * Math.PI) / 4) * (1 - ease.outBack(k, 1.6));
      },
      () => {
        e.body.position.y = 0;
        e.body.rotation.y = 0;
      },
      e,
    );
    this.refreshSelection();
  }

  /** 点击气泡「移动」按钮：免退出当前页面，直接进入一键搬家模式（轻点空地或拖动即可移动） */
  startMoveSelected(): void {
    const e = this.selected;
    if (!e || !e.attached) return;
    if (this.relocating === e) {
      this.cancelRelocate();
      return;
    }
    if (this.drag) this.endDrag(true);
    if (this.tool !== 'select') this.setTool('select');
    this.relocating = e;
    this.o.ui.setBubbleMoving?.(true);
    sound.playLift();
    const y0 = e.body.position.y;
    const liftY = LIFT[e.kind] * 0.72;
    this.tweens.add(0.18, (k) => (e.body.position.y = y0 + (liftY - y0) * ease.outCubic(k)), undefined, e);
    this.o.ui.toast(tr('轻点目标空地，或按住直接拖动移动', 'Tap target ground or drag to move'));
  }

  cancelRelocate(): void {
    const e = this.relocating;
    if (!e) return;
    this.relocating = null;
    this.o.ui.setBubbleMoving?.(false);
    if (e.attached && !this.drag && e.body.position.y > 0.001) {
      this.settle(e, e.body.position.y);
    }
  }

  /** 点地搬家：把当前正在移动的物件一键挪到点击的地面/水面位置（支持撤销） */
  relocateSelectedTo(point: THREE.Vector3): boolean {
    const e = this.relocating;
    if (!e || !e.attached) {
      this.cancelRelocate();
      return false;
    }
    const from = { x: e.state.x, z: e.state.z, rot: e.state.rot };
    const to = { x: point.x, z: point.z, rot: e.state.rot };
    const r = this.removeMods(e);
    e.lifted = true;
    if (r) this.ground.commit([r]);
    const v = checkPlacement(e, to, this.entities);
    e.lifted = false;
    if (!v.ok) {
      const rBack = this.addMods(e);
      if (rBack) this.ground.commit([rBack]);
      sound.playBlocked();
      this.shake(e);
      this.o.ui.toast(v.reason ?? tr('这里放不下', "Can't place here"));
      return false;
    }
    this.relocating = null;
    this.o.ui.setBubbleMoving?.(false);
    const liftY = Math.max(e.body.position.y, LIFT[e.kind] * 0.72);
    sound.playDrop();
    this.run({ do: () => this.setPose(e, to), undo: () => this.setPose(e, from) });
    e.body.position.y = liftY;
    this.settle(e, liftY);
    this.refreshSelection();
    return true;
  }

  deleteEntity(e: Entity | null = this.selected): void {
    if (!e || !e.attached) return;
    if (this.relocating) this.cancelRelocate();
    if (this.drag) this.endDrag(true);
    this.run(this.removeCmd(e));
  }

  /** 升级选中的初级田园建筑（Lv.1 茅草小棚 → Lv.2 温暖农舍 → Lv.3 庭院农庄，支持 Ctrl+Z 撤销） */
  upgradeSelected(): boolean {
    const cur = this.selected;
    if (!cur || !cur.attached || cur.kind !== 'lamp') return false;
    const nextVariant = nextRuralUpgrade(cur.state.variant);
    if (nextVariant === null) return false;
    if (this.relocating) this.cancelRelocate();
    if (this.drag) this.endDrag(true);
    const nextEntity = createEntity(this.ctx, { ...cur.state, variant: nextVariant });
    cur.lifted = true;
    const verdict = checkPlacement(nextEntity, nextEntity.state, this.entities);
    cur.lifted = false;
    if (!verdict.ok) {
      disposeEntity(nextEntity);
      sound.playBlocked();
      this.shake(cur);
      this.o.ui.toast(verdict.reason ?? tr('周围空间不足，无法扩建升级', 'Not enough space to upgrade here'));
      return false;
    }
    let applied = false;
    this.run({
      do: () => {
        applied = true;
        this.detach(cur, false, true);
        this.attach(nextEntity, true, true);
        this.select(nextEntity);
      },
      undo: () => {
        applied = false;
        this.detach(nextEntity, false, true);
        this.attach(cur, true, true);
        this.select(cur);
      },
      drop: () => {
        if (applied) {
          if (!cur.attached) disposeEntity(cur);
        } else {
          if (!nextEntity.attached) disposeEntity(nextEntity);
        }
      },
    });
    sound.playUnlockFanfare();
    this.o.ui.toast(tr(`已升级为「${nextEntity.label}」`, `Upgraded to "${nextEntity.label}"`));
    return true;
  }

  /** 一键清空世界：清空岛上所有房块、小路、树木、花丛、池塘与路灯，保留纯草地空岛，且支持一键撤销恢复 */
  clearWorld(): boolean {
    if (this.drag) this.endDrag(true);
    const prevBlocks = this.blocks.exportStacks();
    const prevRoads = this.roads.exportCells();
    const prevWater: [number, WaterKind][] = [...land.water.entries()];
    const prevMeadow: [number, MeadowKind][] = [...land.meadow.entries()];
    const prevEntities = [...this.entities];
    if (!prevBlocks.length && !prevRoads.length && !prevEntities.length && !prevWater.length && !prevMeadow.length) {
      this.o.ui.toast(tr('小岛上已经是空空的啦', 'Your island is already clear'));
      return false;
    }
    const b = land.bounds;
    const area: Rect = { x0: b.x0 - 8, z0: b.z0 - 8, x1: b.x1 + 8, z1: b.z1 + 8 };
    let ownedByCmd = false;
    this.run({
      do: () => {
        this.select(null);
        for (const e of [...prevEntities]) this.detach(e, false);
        this.blocks.clearAll();
        this.roads.clearAll();
        if (prevWater.length) land.setWater(prevWater.map(([v]) => [v, null]));
        if (prevMeadow.length) land.setMeadow(prevMeadow.map(([v]) => [v, null]));
        this.ground.commit([area], false);
        this.waterways.rebuild();
        this.meadows.rebuild();
        this.batcher.flush();
        this.life.syncNow();
        ownedByCmd = true;
      },
      undo: () => {
        if (prevWater.length) land.setWater(prevWater);
        if (prevMeadow.length) land.setMeadow(prevMeadow);
        for (const e of prevEntities) {
          this.attach(e, false);
          if (e.kind === 'tree' || e.kind === 'flowers') this.batcher.add(e);
        }
        this.roads.load(prevRoads);
        this.blocks.load(prevBlocks);
        this.ground.commit([area], false);
        this.waterways.rebuild();
        this.meadows.rebuild();
        this.roads.net.refreshArea(area);
        this.batcher.flush();
        this.life.syncNow();
        ownedByCmd = false;
      },
      drop: () => {
        if (ownedByCmd) {
          for (const e of prevEntities) disposeEntity(e);
        }
      },
    });
    this.o.ui.toast(tr('已一键清空世界（可点左下角 ↶ 撤销恢复）', 'Island cleared — tap Undo anytime to restore'));
    return true;
  }

  // ---------------------------------------------------------------------------
  // 扩岛与擦地
  // ---------------------------------------------------------------------------
  hoverLand(point: THREE.Vector3 | null, erase = false): void {
    this.land.hover(point, erase);
  }

  isLandAt(x: number, z: number): boolean {
    return land.isLandAt(x, z);
  }

  beginLand(point: THREE.Vector3, erase: boolean): void {
    this.land.begin(point, erase);
  }

  dragLand(point: THREE.Vector3): void {
    this.land.drag(point);
  }

  endLand(cancel = false): void {
    this.land.end(cancel);
  }

  // ---------------------------------------------------------------------------
  // 画小路与擦路
  // ---------------------------------------------------------------------------
  hoverRoad(point: THREE.Vector3 | null, erase = false): void {
    this.roads.hover(point, erase);
  }

  hasRoadAt(x: number, z: number): boolean {
    return this.roads.hasAt(x, z);
  }

  beginRoad(point: THREE.Vector3, erase: boolean): void {
    this.roads.begin(point, erase);
  }

  dragRoad(point: THREE.Vector3): void {
    this.roads.drag(point);
  }

  endRoad(cancel = false): void {
    this.roads.end(cancel);
  }

  // ---------------------------------------------------------------------------
  // 自由引水与填平
  // ---------------------------------------------------------------------------
  hoverWater(point: THREE.Vector3 | null, erase = false): void {
    this.waterBrush.hover(point, erase);
  }

  hasWaterAt(x: number, z: number): boolean {
    return this.waterBrush.hasWaterAt(x, z);
  }

  beginWater(point: THREE.Vector3, erase: boolean): void {
    this.waterBrush.begin(point, erase);
  }

  dragWater(point: THREE.Vector3): void {
    this.waterBrush.drag(point);
  }

  endWater(cancel = false): void {
    this.waterBrush.end(cancel);
  }

  // ---------------------------------------------------------------------------
  // 漫山花海画笔与擦除
  // ---------------------------------------------------------------------------
  hoverFlowerBrush(point: THREE.Vector3 | null, erase = false): void {
    this.flowerBrush.hover(point, erase);
  }

  hasMeadowAt(x: number, z: number): boolean {
    return this.flowerBrush.hasMeadowAt(x, z);
  }

  beginFlowerBrush(point: THREE.Vector3, erase: boolean): void {
    this.flowerBrush.begin(point, erase);
  }

  dragFlowerBrush(point: THREE.Vector3): void {
    this.flowerBrush.drag(point);
  }

  endFlowerBrush(cancel = false): void {
    this.flowerBrush.end(cancel);
  }

  // ---------------------------------------------------------------------------
  // 一键造林画笔与清林
  // ---------------------------------------------------------------------------
  hoverForestBrush(point: THREE.Vector3 | null, erase = false): void {
    this.forestBrush.hover(point, erase);
  }

  hasForestTreeAt(x: number, z: number): boolean {
    return this.forestBrush.hasTreeAt(x, z);
  }

  beginForestBrush(point: THREE.Vector3, erase: boolean): void {
    this.forestBrush.begin(point, erase);
  }

  dragForestBrush(point: THREE.Vector3): void {
    this.forestBrush.drag(point);
  }

  endForestBrush(cancel = false): void {
    this.forestBrush.end(cancel);
  }

  /** 当前陆地的最远半径（调试、测试用） */
  islandRadius(): number {
    const b = land.bounds;
    return Math.max(Math.hypot(b.x0, b.z0), Math.hypot(b.x1, b.z0), Math.hypot(b.x0, b.z1), Math.hypot(b.x1, b.z1));
  }

  // ---------------------------------------------------------------------------
  // 拾取
  // ---------------------------------------------------------------------------
  /** 最近一次 pickEntity 命中点到视点的距离 */
  lastPickDist = Infinity;

  /** 「戳一戳」指尖互动：点中小人、小猫、小柴犬、池塘小鸭或复古小汽车时触发反应与暖心提示 */
  pokeLife(ray: THREE.Ray): boolean {
    const msg = this.life.poke(ray);
    if (!msg) return false;
    this.o.ui.toast(msg);
    return true;
  }

  pickEntity(ray: THREE.Ray): Entity | null {
    let best: Entity | null = null;
    let bestD = Infinity;
    this.lastPickDist = Infinity;
    const inv = new THREE.Matrix4();
    const local = new THREE.Ray();
    const hit = new THREE.Vector3();
    for (const e of this.entities) {
      if (!e.attached) continue;
      inv.copy(e.root.matrixWorld).invert();
      local.copy(ray).applyMatrix4(inv);
      for (const box of e.pick) {
        if (!local.intersectBox(box, hit)) continue;
        hit.applyMatrix4(e.root.matrixWorld);
        const d = hit.distanceTo(ray.origin);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      }
    }
    this.lastPickDist = bestD;
    return best;
  }

  // ---------------------------------------------------------------------------
  update(dt: number, camera: THREE.Camera, viewW: number, viewH: number): void {
    this.time += dt;
    this.tweens.update(dt);
    if (this.drag) this.acted();
    // 安静下来以后：没被选中、没在动的植物重新合批
    if (this.time - this.lastAction > 1.2) {
      let added = false;
      for (const e of this.entities) {
        if ((e.kind !== 'tree' && e.kind !== 'flowers') || this.batcher.has(e) || e === this.selected || e.lifted || this.tweens.has(e)) continue;
        this.batcher.add(e);
        added = true;
      }
      if (added) this.batcher.flush();
      this.lastAction = this.time;
    }
    this.ring.update(this.time);
    this.selRing.update(this.time);
    this.hoverRing.update(this.time);
    this.land.update(this.time);
    this.roads.update(this.time);
    this.waterways.update(dt, this.time);
    this.meadows.update(dt, this.time);
    this.blocks.update(dt, this.time);
    this.life.update(dt, camera, this.o.rig.target);
    // 预览物件轻轻浮动
    if (this.ghost && this.ghostVisible) {
      this.ghost.body.position.y = Math.sin(this.time * 2.4) * 0.06;
    }
    // 选中气泡跟随物件
    const e = this.selected;
    if (e && e.attached && !this.drag) {
      const p = new THREE.Vector3(e.state.x, e.baseY + TOP[e.kind] * (e.kind === 'tree' ? Math.max(0.6, e.canopy / 2.2) : 1), e.state.z);
      p.project(camera);
      const canUpgrade = e.kind === 'lamp' && nextRuralUpgrade(e.state.variant) !== null;
      if (p.z < 1) this.o.ui.showBubble(((p.x + 1) / 2) * viewW, ((1 - p.y) / 2) * viewH, e.label || KIND_LABEL[e.kind], canUpgrade);
      else this.o.ui.hideBubble();
    }
  }

  /** 调试与测试 */
  debugState(): unknown {
    return {
      tool: this.tool,
      entities: this.entities.map((e) => ({ id: e.id, ...e.state, y: +e.baseY.toFixed(3) })),
      selected: this.selected?.id ?? null,
      undo: this.undoStack.length,
      redo: this.redoStack.length,
      ponds: PONDS.length,
      landCells: land.cells.size,
      terrainTiles: this.o.terrain.tileCount,
      ghost: this.ghost ? { ...this.ghost.state, ok: this.ghostVerdict.ok, reason: this.ghostVerdict.reason } : null,
      dragging: !!this.drag,
      blocks: this.blocks.debugState(),
      roads: this.roads.debugState(),
    };
  }

  /** 拍照、测试辅助：不经过指针直接按状态放一个物件 */
  debugPlace(kind: Kind, x: number, z: number, rot?: number): { ok: boolean; reason?: string; id?: number } {
    const st = this.nextState(kind, x, z);
    if (rot !== undefined) st.rot = rot;
    const e = createEntity(this.ctx, st);
    const v = checkPlacement(e, e.state, this.entities);
    if (!v.ok) {
      disposeEntity(e);
      return { ok: false, reason: v.reason };
    }
    this.run(this.placeCmd(e));
    return { ok: true, id: e.id };
  }

  entityById(id: number): Entity | null {
    return this.entities.find((e) => e.id === id) ?? null;
  }

  /** 测试辅助：某个已有物件能否挪到这里（不改变任何状态） */
  debugCheck(id: number, x: number, z: number, rot?: number): Verdict {
    const e = this.entityById(id);
    if (!e) return { ok: false, reason: 'no entity' };
    if (e.pond) return { ok: false, reason: 'terrain entity: drag to test' };
    return checkPlacement(e, { x, z, rot: rot ?? e.state.rot }, this.entities);
  }
}
