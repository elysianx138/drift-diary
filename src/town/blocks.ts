import * as THREE from 'three';
import { heightAt } from '../world/terrain';
import { townGround } from '../world/terrain';
import { chimneySmoke } from '../world/fx';
import type { WorldHandles } from '../world/world';
import { lightPool, type Entity } from '../game/entities';
import { townConflict, townHooks, checkPlacement } from '../game/rules';
import { GroundRing, RING_COLORS, ease, type Tweens } from '../game/visuals';
import type { Ground } from '../game/ground';
import type { Cmd } from '../game/game';
import type { Pose, Rect } from '../game/shapes';
import { Town, disposeBuilt, FH, MAX_FLOORS, type TownHouse } from './town';
import { BLOCK_COLORS, hash3, PLINTH } from './building';
import { isLighthouseTower } from './magic';
import { sound } from '../core/audio';
import { tr } from '../core/i18n';

// ---------------------------------------------------------------------------
// 房块玩法：左键加一块（点到房子上就往上加一层），右键拆掉最上面一层。
// 不弹红：点到不能盖的地方，预览自动吸附到最近的空格；挡路的树自动挪开一点让位。
// 撤销、重做只是把格子状态换回去，整栋按状态重新生成（生成过的栋会留着备用，换回来不用重算）。
// ---------------------------------------------------------------------------

/** 在房块系统里，一次操作改变的状态 */
interface BlockOp {
  v: number;
  /** 改动前后这一格的层（颜色列表） */
  before: number[];
  after: number[];
  /** 让位的树：从哪儿挪到哪儿 */
  moves: { e: Entity; from: Pose; to: Pose }[];
}

export interface BlockHost {
  scene: THREE.Scene;
  world: WorldHandles;
  ground: Ground;
  tweens: Tweens;
  entities: () => Entity[];
  run(cmd: Cmd): void;
  setPose(e: Entity, p: Pose): void;
  unbatch(e: Entity): void;
  acted(): void;
  toast(msg: string): void;
  /** 摄像机离看点的距离（光环宽度跟着缩放） */
  camDist(): number;
  /** 海上盖房：点到海面时先把这一格周围涂成陆地，返回与盖房合在同一笔撤销里的命令 */
  raiseLandForBlock(v: number): Cmd | null;
}

const SNAP_HINT = tr('这里盖不了，帮你挪到了旁边的空地', 'Snapped to the nearest open spot');

export type BlockMode = 'normal' | 'sunroom' | 'clocktower' | 'lighthouse';

export class BlockSystem {
  readonly town = new Town();
  /** 默认选中「奶油小木屋」纯民居（6） */
  color = 6;
  mode: BlockMode = 'normal';
  private ring = new GroundRing();
  private ghost: THREE.Mesh;
  private ghostMat: THREE.MeshStandardMaterial;
  private hover: { v: number; level: number; snapped: boolean; remove: boolean; sea: boolean } | null = null;
  private hoverColor = -1;
  private hoverMode: BlockMode = 'normal';
  /** 每栋挂在场景里的东西：几何、炊烟、夜里的光圈 */
  private live = new Map<TownHouse, () => void>();
  private snapToastAt = -10;
  private time = 0;
  private recoloring = false;

  constructor(private h: BlockHost) {
    const t = this.town;
    t.entities = h.entities;
    h.ground.town = t;
    townHooks.covers = (x, z, m, flat) => t.covers(x, z, m, flat);
    townHooks.samples = (area) => t.samples(area);
    townGround.distance = (x, z) => (t.empty ? Infinity : t.trodden(x, z));
    // 地形变了（扩岛、池塘、建筑）：哪些格子能盖要重新判断，经过那里的踏脚石重铺
    h.ground.onRefresh = (r) => {
      t.invalidateLocks();
      if (this.recoloring || t.empty) return;
      const keys = t.stale(r);
      if (!keys.length) return;
      const { added, removed } = t.regenerate(keys);
      for (const hs of removed) this.unmount(hs, false);
      for (const hs of added) this.mount(hs, 'none', hs.cells[0], 0);
    };
    t.onEvict = (b) => {
      if (!b.group.parent) disposeBuilt(b);
      else b.group.userData.evicted = true;
    };

    this.ring.opacity = 0.95;
    h.scene.add(this.ring.mesh);
    this.ghostMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      transparent: true,
      opacity: 0.5,
      roughness: 0.9,
      emissive: new THREE.Color('#fff1d8'),
      emissiveIntensity: 0.12,
      depthWrite: false,
    });
    this.ghost = new THREE.Mesh(new THREE.BufferGeometry(), this.ghostMat);
    this.ghost.renderOrder = 7;
    this.ghost.visible = false;
    this.ghost.frustumCulled = false;
    h.scene.add(this.ghost);
  }

  // ---------------------------------------------------------------------------
  // 预览
  // ---------------------------------------------------------------------------

  /** 鼠标悬停：point 是地面或海面上的点，onBlock 是指着的房块格子（-1 = 没指着房子） */
  hoverAt(point: THREE.Vector3 | null, onBlock: number, remove = false): void {
    const t = this.town;
    let target: { v: number; level: number; snapped: boolean; sea: boolean } | null = null;
    if (remove) {
      if (onBlock >= 0) target = { v: onBlock, level: t.floors(onBlock) - 1, snapped: false, sea: false };
    } else if (onBlock >= 0 && t.floors(onBlock) < MAX_FLOORS) {
      target = { v: onBlock, level: t.floors(onBlock), snapped: false, sea: false };
    } else if (point) {
      const v0 = t.at(point.x, point.z);
      if (t.free(v0)) target = { v: v0, level: 0, snapped: false, sea: false };
      else if (v0 >= 0 && t.floors(v0) === 0 && t.lockOf(v0) === 'sea') target = { v: v0, level: 0, snapped: false, sea: true };
      else {
        const tg = t.target(point.x, point.z);
        if (tg) target = { ...tg, sea: false };
      }
    }
    if (!target) {
      this.hideHover();
      return;
    }
    const same =
      this.hover &&
      this.hover.v === target.v &&
      this.hover.level === target.level &&
      this.hover.remove === remove &&
      this.hover.sea === target.sea &&
      this.hoverColor === this.color &&
      this.hoverMode === this.mode &&
      this.ghost.visible;
    this.hover = { ...target, remove };
    this.hoverColor = this.color;
    this.hoverMode = this.mode;
    if (same) return;
    this.showGhost(target.v, target.level, remove, target.sea);
  }

  hideHover(): void {
    this.hover = null;
    this.ghost.visible = false;
    this.ring.mesh.visible = false;
  }

  /** 一块半透明的柱子：要加的那一层（拆的时候是要拆的那一层，泛一点珊瑚色） */
  private showGhost(v: number, level: number, remove: boolean, sea: boolean): void {
    const t = this.town;
    const y0 = sea ? Math.max(t.previewY(v), 1.0 + PLINTH) : (t.houseAt(v)?.y0 ?? t.previewY(v));
    const base = level === 0 ? y0 - PLINTH - 0.05 : y0 + level * FH;
    // 要拆的那一层：比墙略大一圈，裹住这一层和它上面的屋顶；钟楼/灯塔模式预览整座 4 层塔身
    const isTowerMode = !remove && (this.mode === 'clocktower' || this.mode === 'lighthouse');
    const top = remove
      ? Math.max(y0 + (level + 1) * FH, t.topAt(v) - 1.15) + 0.1
      : isTowerMode
        ? y0 + MAX_FLOORS * FH
        : y0 + (level + 1) * FH;
    const ring = t.outline(v, remove ? -0.45 : 0.12);
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const effColor = this.mode === 'sunroom' ? 9 : this.mode === 'lighthouse' ? 4 : this.mode === 'clocktower' ? 6 : this.color;
    const bc = BLOCK_COLORS[effColor] ?? BLOCK_COLORS[0];
    const wallC = new THREE.Color(remove ? '#ffd2c6' : bc.wall);
    const roofC = new THREE.Color(remove ? '#ffb9a8' : bc.roof).lerp(new THREE.Color('#ffffff'), 0.25);
    const n = ring.length;
    const cx = t.grid.cell(v).x;
    const cz = t.grid.cell(v).z;
    for (let i = 0; i < n; i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[(i + 1) % n];
      let nx = bz - az;
      let nz = -(bx - ax);
      const l = Math.hypot(nx, nz) || 1;
      nx /= l;
      nz /= l;
      if (nx * (ax - cx) + nz * (az - cz) < 0) {
        nx = -nx;
        nz = -nz;
      }
      pos.push(ax, base, az, bx, base, bz, bx, top, bz, ax, base, az, bx, top, bz, ax, top, az);
      for (let k = 0; k < 6; k++) {
        nor.push(nx, 0, nz);
        col.push(wallC.r, wallC.g, wallC.b);
      }
      // 一顶小小的四坡帽子：一眼看出是「一间房」
      const apex = top + 1.15;
      const ox = 0.25;
      const ex = (x: number, z: number): [number, number] => {
        const d = Math.hypot(x - cx, z - cz) || 1;
        return [x + ((x - cx) / d) * ox, z + ((z - cz) / d) * ox];
      };
      const [px, pz] = ex(ax, az);
      const [qx, qz] = ex(bx, bz);
      pos.push(px, top, pz, qx, top, qz, cx, apex, cz);
      const ux = qx - px;
      const uz = qz - pz;
      const wx = cx - px;
      const wy = apex - top;
      const wz = cz - pz;
      let rx = uz * wy;
      let ry = -(ux * wz - uz * wx);
      let rz = -ux * wy;
      if (ry < 0) {
        rx = -rx;
        ry = -ry;
        rz = -rz;
      }
      const rl = Math.hypot(rx, ry, rz) || 1;
      for (let k = 0; k < 3; k++) {
        nor.push(rx / rl, ry / rl, rz / rl);
        col.push(roofC.r, roofC.g, roofC.b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.ghost.geometry.dispose();
    this.ghost.geometry = g;
    this.ghostMat.side = THREE.DoubleSide;
    this.ghostMat.emissive.set(remove ? '#ff8f7a' : '#fff1d8');
    this.ghostMat.opacity = remove ? 0.42 : 0.5;
    this.ghost.visible = true;
    const outline = t.outline(v, remove ? -0.6 : 0.04);
    this.ring.setLoops([outline], THREE.MathUtils.clamp(this.h.camDist() * 0.0042, 0.09, 0.28), sea ? (x, z) => Math.max(heightAt(x, z), 0) + 0.07 : undefined);
    this.ring.color = remove ? RING_COLORS.bad : sea ? RING_COLORS.land : RING_COLORS.ok;
    this.ring.mesh.visible = true;
  }

  // ---------------------------------------------------------------------------
  // 加、拆
  // ---------------------------------------------------------------------------

  /** 左键：在 point 处（或指着的房块上）加一块；点在海上会先长出一块陆地再盖房。返回是否成功 */
  add(point: THREE.Vector3 | null, onBlock: number, extraColors: number[] = []): boolean {
    const t = this.town;
    let v: number;
    let snapped = false;
    let landCmd: Cmd | null = null;
    if (onBlock >= 0 && t.floors(onBlock) > 0) {
      if (t.floors(onBlock) >= MAX_FLOORS) {
        this.h.toast(tr('已经盖到最高啦', 'Maximum building height reached'));
        return false;
      }
      v = onBlock;
    } else {
      if (!point) return false;
      const v0 = t.at(point.x, point.z);
      if (t.free(v0)) {
        v = v0;
      } else if (v0 >= 0 && t.floors(v0) === 0 && t.lockOf(v0) === 'sea') {
        v = v0;
        landCmd = this.h.raiseLandForBlock(v0);
      } else {
        const target = t.target(point.x, point.z);
        if (!target) {
          this.h.toast(tr('附近没有能盖房子的空地，先用「地块」涂一块陆地吧', 'No open ground nearby — paint some land with Terrain first'));
          return false;
        }
        v = target.v;
        snapped = target.snapped;
      }
    }
    const before = [...(t.stacks.get(v) ?? [])];
    let after: number[];
    if (this.mode === 'sunroom') {
      after = [9];
    } else if (this.mode === 'clocktower') {
      after = [6, 6, 6, 8];
    } else if (this.mode === 'lighthouse') {
      after = [4, 4, 4, 4];
    } else {
      after = [...before, this.color, ...extraColors].slice(0, MAX_FLOORS);
    }
    const op: BlockOp = { v, before, after, moves: [] };
    const cmd: Cmd = landCmd
      ? {
          do: () => {
            landCmd.do();
            this.apply(op, false);
          },
          undo: () => {
            this.apply(op, true);
            landCmd.undo();
          },
          drop: () => landCmd.drop?.(),
        }
      : { do: () => this.apply(op, false), undo: () => this.apply(op, true) };
    this.h.run(cmd);
    if (snapped && this.time - this.snapToastAt > 6) {
      this.snapToastAt = this.time;
      this.h.toast(SNAP_HINT);
    }
    this.hideHover();
    return true;
  }

  /** 右键（或删除工具）：拆掉这一格最上面的一层 */
  remove(v: number): boolean {
    const t = this.town;
    if (v < 0 || !t.floors(v)) return false;
    const before = [...t.stacks.get(v)!];
    const op: BlockOp = { v, before, after: before.slice(0, -1), moves: [] };
    this.h.run({ do: () => this.apply(op, false), undo: () => this.apply(op, true) });
    this.hideHover();
    return true;
  }

  private sweep: { seen: Set<number>; lastAt: number } | null = null;

  /** 按住鼠标随便一扫：连续铺出富有高低错落生活感的童话居民楼街区 */
  beginSweep(point: THREE.Vector3 | null, onBlock: number): void {
    this.sweep = { seen: new Set(), lastAt: 0 };
    this.dragSweep(point, onBlock);
  }

  dragSweep(point: THREE.Vector3 | null, onBlock: number): void {
    if (!this.sweep) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.sweep.lastAt < 58) return;
    const t = this.town;
    let v = -1;
    if (onBlock >= 0 && t.floors(onBlock) > 0 && t.floors(onBlock) < MAX_FLOORS) {
      v = onBlock;
    } else if (point) {
      const v0 = t.at(point.x, point.z);
      if (v0 >= 0 && (t.free(v0) || (t.floors(v0) > 0 && t.floors(v0) < MAX_FLOORS))) {
        v = v0;
      }
    }
    if (v < 0 || this.sweep.seen.has(v)) return;
    this.sweep.seen.add(v);
    this.sweep.lastAt = now;

    if (t.floors(v) > 0) {
      this.add(null, v);
    } else {
      const c = t.grid.cell(v);
      const extra: number[] = [];
      // 连续横扫成片空地时，一次到位让约一半的格子错落长成 2~3 层带阳台/飘窗/外挂木梯的童话居民小楼（只触发一次重建）
      if (this.mode === 'normal' && this.sweep.seen.size >= 2) {
        const h = hash3(v, this.sweep.seen.size, 73) % 10;
        if (h < 5) {
          const isRes = this.color >= 6 && this.color <= 8;
          const altColor = isRes ? 6 + ((this.color - 6 + 1) % 3) : this.color;
          extra.push(h === 0 ? altColor : this.color);
          if (h === 1 && this.sweep.seen.size >= 4) extra.push(this.color);
        }
      }
      this.add(new THREE.Vector3(c.x, 0, c.z), -1, extra);
    }
  }

  endSweep(): void {
    this.sweep = null;
  }

  /** 把一格设成目标状态，受影响的栋重建；加房子时挡路的树让位（撤销时回到原位） */
  private apply(op: BlockOp, undo: boolean): void {
    const t = this.town;
    const want = undo ? op.before : op.after;
    const cur = t.stacks.get(op.v) ?? [];
    if (cur.length === want.length && cur.every((c, i) => c === want[i])) return;
    this.h.acted();
    const oldRects = this.rectsNear(op.v);
    if (want.length) t.stacks.set(op.v, [...want]);
    else t.stacks.delete(op.v);
    const { added, removed } = t.rebuild([op.v]);
    const grew = want.length > cur.length;
    // 整栋拆光（没有接替它的新栋）才缩走；否则新的一栋直接接上。
    // 只有改动的那一栋有动画；别的栋只是重铺了门口的石板，悄悄换上
    const mine = (hs: TownHouse) => hs.cells.includes(op.v);
    const replaced = added.some(mine);
    for (const hs of removed) this.unmount(hs, mine(hs) && !grew && !replaced);
    for (const hs of added) this.mount(hs, !mine(hs) ? 'none' : grew ? 'pop' : 'settle', op.v, Math.max(0, want.length - 1));
    if (grew) {
      const hs = t.houseAt(op.v);
      const lvl = want.length - 1;
      const colIdx = want[lvl] ?? 0;
      const special =
        want.length === MAX_FLOORS && hs && hs.cells.length === 1
          ? isLighthouseTower(op.v, t.ctx)
            ? 'lighthouse'
            : 'clocktower'
          : want.length === 1 && (colIdx === 9 || (colIdx === 2 && !hs?.built.shop))
            ? 'sunroom'
            : hs?.built.shop && cur.length === 0
              ? 'shop'
              : null;
      sound.playBlockPlace(lvl, colIdx, special);
    } else {
      sound.playBlockRemove(want.length);
    }
    // 地表：仅当一楼占地或门前外摆发生变化时才重刷地表与草花（单纯往 2/3/4 层加高或拆高层且外摆未变时，零地表开销！）
    const groundFootprintChanged =
      cur.length === 0 ||
      want.length === 0 ||
      removed.length !== added.length ||
      removed.some((r, idx) => r.built.props.length !== added[idx]?.built.props.length || r.built.stones.length !== added[idx]?.built.stones.length);

    if (groundFootprintChanged) {
      this.recoloring = true;
      try {
        const c = t.grid.cell(op.v);
        const cellRect: Rect = { x0: c.x0 - 1.5, z0: c.z0 - 1.5, x1: c.x1 + 1.5, z1: c.z1 + 1.5 };
        this.h.ground.recolor([cellRect, ...oldRects, ...this.rectsNear(op.v)]);
      } finally {
        this.recoloring = false;
      }
    }
    if (undo) {
      for (const m of op.moves) this.h.setPose(m.e, m.from);
    } else if (grew && cur.length === 0) {
      if (op.moves.length) for (const m of op.moves) this.h.setPose(m.e, m.to);
      else op.moves = this.giveWay(op.v);
    }
  }

  /** 这一格及所在那栋门口台阶/外摆影响到的紧凑地面范围 */
  private rectsNear(v: number): Rect[] {
    const t = this.town;
    const h = t.houseAt(v);
    const c = t.grid.cell(v);
    const own: Rect = { x0: c.x0 - 1.5, z0: c.z0 - 1.5, x1: c.x1 + 1.5, z1: c.z1 + 1.5 };
    if (!h) return [own];
    const out: Rect[] = [own];
    const s = h.built.stoop;
    if (s) out.push({ x0: s.x - 2.6, z0: s.z - 2.6, x1: s.x + 2.6, z1: s.z + 2.6 });
    for (const [px, pz, pr] of h.built.props) {
      const pad = pr + 1.5;
      out.push({ x0: px - pad, z0: pz - pad, x1: px + pad, z1: pz + pad });
    }
    return out;
  }

  /**
   * 树和花丛给房子让位：沿离开房子的方向挪到最近能放的地方（最多挪 4 米）。
   * 挪不开的就留在原地（玩家放的东西不会被删掉）。
   */
  private giveWay(v: number): { e: Entity; from: Pose; to: Pose }[] {
    const moves: { e: Entity; from: Pose; to: Pose }[] = [];
    const t = this.town;
    const h = t.houseAt(v);
    if (!h) return moves;
    const area = t.houseRect(h, 3);
    const cx = t.grid.cell(v).x;
    const cz = t.grid.cell(v).z;
    for (const e of this.h.entities()) {
      if (!e.attached || e.lifted) continue;
      if (e.kind !== 'tree' && e.kind !== 'flowers') continue;
      const { x, z, rot } = e.state;
      if (x < area.x0 || x > area.x1 || z < area.z0 || z > area.z1) continue;
      if (townConflict(e, e.state).ok) continue;
      const to = this.findSpot(e, cx, cz);
      if (!to) continue;
      const from = { x, z, rot };
      this.h.unbatch(e);
      this.h.setPose(e, to);
      this.hop(e, from);
      moves.push({ e, from, to });
    }
    return moves;
  }

  private findSpot(e: Entity, cx: number, cz: number): Pose | null {
    const { x, z, rot } = e.state;
    let dx = x - cx;
    let dz = z - cz;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const others = this.h.entities().filter((o) => o !== e);
    for (let r = 0.4; r <= 4.01; r += 0.4) {
      for (const a of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
        const c = Math.cos(a);
        const s = Math.sin(a);
        const p = { x: x + (dx * c - dz * s) * r, z: z + (dx * s + dz * c) * r, rot };
        if (checkPlacement(e, p, others).ok) return p;
      }
    }
    return null;
  }

  /** 让位的树：轻轻跳一下挪过去 */
  private hop(e: Entity, from: Pose): void {
    const ox = from.x - e.state.x;
    const oz = from.z - e.state.z;
    const c = Math.cos(e.state.rot);
    const s = Math.sin(e.state.rot);
    // 视觉节点在根节点的局部坐标里：把世界位移转回去
    const lx = ox * c - oz * s;
    const lz = ox * s + oz * c;
    this.h.tweens.add(
      0.42,
      (k) => {
        const q = ease.outCubic(k);
        e.body.position.set(lx * (1 - q), Math.sin(k * Math.PI) * 0.45, lz * (1 - q));
      },
      () => e.body.position.set(0, 0, 0),
      e,
    );
  }

  // ---------------------------------------------------------------------------
  // 挂进 / 拿出场景
  // ---------------------------------------------------------------------------

  private mount(hs: TownHouse, anim: 'pop' | 'settle' | 'none', v: number, level: number): void {
    const g = hs.built.group;
    this.h.tweens.cancel(g, true);
    g.userData.evicted = false;
    g.scale.setScalar(1);
    g.position.set(0, 0, 0);
    this.h.scene.add(g);
    const offs: (() => void)[] = [];
    if (hs.built.smoke.length) {
      if (!g.userData.smoke) g.userData.smoke = chimneySmoke(hs.built.smoke);
      offs.push(this.h.world.addFx(g.userData.smoke, g));
    }
    if (!g.userData.pools) {
      const pools = new THREE.Group();
      pools.name = 'light-pools';
      for (const l of hs.built.lights) {
        const m = lightPool(l.color, l.intensity, l.distance);
        m.position.set(l.pos.x, heightAt(l.pos.x, l.pos.z) + 0.06, l.pos.z);
        pools.add(m);
      }
      g.userData.pools = pools;
      g.add(pools);
    }
    this.live.set(hs, () => offs.forEach((f) => f()));
    const cx = this.town.grid.cell(v).x;
    const cz = this.town.grid.cell(v).z;
    if (anim === 'pop') {
      // 新的一层从上面落下来，整栋被轻轻按一下再弹回（以新加那一格的底为中心）
      const by = hs.y0 + level * FH;
      this.squash(g, cx, by, cz, 0.5, (k) => {
        const s = 1 + 0.05 * Math.sin(Math.min(1, k / 0.75) * Math.PI) * (1 - k);
        const sy = k < 0.35 ? 0.92 + 0.08 * ease.outCubic(k / 0.35) : 1 + 0.035 * Math.sin(((k - 0.35) / 0.65) * Math.PI) * (1 - k);
        return [s, sy, ease.settle(k) * 0.35];
      });
    } else if (anim === 'settle') {
      // 拆掉一层后：剩下的房子轻轻一沉
      this.squash(g, cx, hs.y0, cz, 0.3, (k) => [1, 1 - 0.03 * Math.sin(k * Math.PI), 0]);
    }
  }

  /** 以 (cx, by, cz) 为中心缩放的小动画；f 返回 [水平缩放, 竖直缩放, 抬升] */
  private squash(g: THREE.Group, cx: number, by: number, cz: number, dur: number, f: (k: number) => [number, number, number]): void {
    this.h.tweens.add(
      dur,
      (k) => {
        const [s, sy, lift] = f(k);
        g.scale.set(s, sy, s);
        g.position.set(cx * (1 - s), by * (1 - sy) + lift, cz * (1 - s));
      },
      () => {
        g.scale.setScalar(1);
        g.position.set(0, 0, 0);
      },
      g,
    );
  }

  private unmount(hs: TownHouse, shrink: boolean): void {
    const g = hs.built.group;
    this.live.get(hs)?.();
    this.live.delete(hs);
    this.h.tweens.cancel(g, true);
    const done = () => {
      this.h.scene.remove(g);
      g.scale.setScalar(1);
      g.position.set(0, 0, 0);
      if (g.userData.evicted) disposeBuilt(hs.built);
    };
    if (!shrink) return done();
    // 整栋拆光：像被收进口袋，往脚下一缩
    let cx = 0;
    let cz = 0;
    for (const v of hs.cells) {
      cx += this.town.grid.cell(v).x;
      cz += this.town.grid.cell(v).z;
    }
    cx /= hs.cells.length;
    cz /= hs.cells.length;
    this.h.tweens.add(
      0.26,
      (k) => {
        const s = Math.max(0.001, 1 - ease.inBack(k, 1.4));
        g.scale.setScalar(s);
        g.position.set(cx * (1 - s), hs.y0 * (1 - s) + k * 0.25, cz * (1 - s));
      },
      done,
      g,
    );
  }

  // ---------------------------------------------------------------------------
  // 拾取
  // ---------------------------------------------------------------------------

  /** 视线指着哪一格房块（-1 = 没有）。沿视线步进，落进某格的柱体（地板到屋顶）就算命中 */
  pick(ray: THREE.Ray): { v: number; dist: number } | null {
    const t = this.town;
    if (t.empty) return null;
    const o = ray.origin;
    const d = ray.direction;
    let best: { v: number; dist: number } | null = null;
    for (const hs of t.houses.values()) {
      const r = t.houseRect(hs, 0.3);
      const top = hs.y0 + MAX_FLOORS * FH + 3;
      const box = new THREE.Box3(new THREE.Vector3(r.x0, hs.y0 - 1.5, r.z0), new THREE.Vector3(r.x1, top, r.z1));
      const hit = ray.intersectBox(box, new THREE.Vector3());
      if (!hit) continue;
      let s = Math.max(0, hit.distanceTo(o) - 0.1);
      for (let i = 0; i < 400; i++) {
        const x = o.x + d.x * s;
        const y = o.y + d.y * s;
        const z = o.z + d.z * s;
        if (x < r.x0 - 1 || x > r.x1 + 1 || z < r.z0 - 1 || z > r.z1 + 1 || y < hs.y0 - 2) break;
        for (const v of hs.cells) {
          if (!t.inCell(v, x, z)) continue;
          if (y >= hs.y0 - PLINTH - 0.2 && y <= t.topAt(v) + 0.05) {
            if (!best || s < best.dist) best = { v, dist: s };
          }
        }
        if (best && best.dist <= s) break;
        s += 0.08;
      }
    }
    return best;
  }

  /** 一格屋顶的最高点（选中气泡位置） */
  topOf(v: number): THREE.Vector3 {
    return new THREE.Vector3(this.town.grid.cell(v).x, this.town.topAt(v), this.town.grid.cell(v).z);
  }

  update(dt: number, t: number): void {
    this.time += dt;
    this.ring.update(t);
    if (this.ghost.visible) {
      this.ghostMat.opacity = (this.hover?.remove ? 0.4 : 0.58) + Math.sin(t * 3.2) * 0.06;
    }
  }

  /** 附近种/移了花丛：让周边的咖啡馆立刻重算是否撑起露天阳伞 */
  refreshNear(x: number, z: number, r = 6): void {
    const t = this.town;
    if (t.empty) return;
    const keys = t.stale({ x0: x - r, z0: z - r, x1: x + r, z1: z + r });
    if (!keys.length) return;
    const { added, removed } = t.regenerate(keys);
    for (const hs of removed) this.unmount(hs, false);
    for (const hs of added) this.mount(hs, 'none', hs.cells[0], 0);
  }

  /** 调试与测试 */
  debugState(): unknown {
    const t = this.town;
    return {
      cells: [...t.stacks.entries()].map(([v, s]) => [v, s.join('')]),
      houses: [...t.houses.values()].map((h) => ({
        cells: h.cells,
        y0: +h.y0.toFixed(3),
        door: !!h.built.stoop,
        stones: h.built.stones.length,
        cafe: h.built.shop,
        shopKind: h.built.shopKind,
        props: h.built.props.length,
      })),
      hover: this.hover,
      color: this.color,
    };
  }

  /** 读档：一次性还原所有房块 */
  load(entries: [number, number[]][]): void {
    const t = this.town;
    const touched: number[] = [];
    for (const [v, stack] of entries) {
      if (!stack.length) continue;
      t.stacks.set(v, [...stack]);
      touched.push(v);
    }
    if (!touched.length) return;
    const { added } = t.rebuild(touched);
    for (const hs of added) this.mount(hs, 'none', hs.cells[0], 0);
    this.recoloring = true;
    try {
      this.h.ground.recolor(added.map((hs) => t.houseRect(hs, 1.5)));
    } finally {
      this.recoloring = false;
    }
  }

  exportStacks(): [number, number[]][] {
    return [...this.town.stacks.entries()].map(([v, s]) => [v, [...s]]);
  }

  /** 一键清空所有房块 */
  clearAll(): void {
    const t = this.town;
    const touched = [...t.stacks.keys()];
    if (!touched.length) return;
    t.stacks.clear();
    const { removed } = t.rebuild(touched);
    for (const hs of removed) this.unmount(hs, false);
    this.hideHover();
  }

  /** 测试辅助：在格子 v 上加一层（有房子就往上加；走同一套命令） */
  debugAdd(v: number): boolean {
    if (this.town.floors(v) > 0) return this.add(null, v);
    return this.add(new THREE.Vector3(this.town.grid.cell(v).x, 0, this.town.grid.cell(v).z), -1);
  }
}
