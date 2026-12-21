import * as THREE from 'three';
import { heightAt, normalAt } from '../world/terrain';
import { pathDistance, type RoadKind } from '../world/layout';
import { GRID, land, type Rect } from '../world/land';
import { RoadNetwork, ROAD_STYLES } from '../world/roads';
import { checkPlacement } from './rules';
import { sound } from '../core/audio';
import { tr } from '../core/i18n';
import { GroundRing, RING_COLORS, ease, type Tweens } from './visuals';
import type { Entity } from './entities';
import type { Ground } from './ground';
import type { Cmd } from './game';
import type { Pose } from './shapes';

// ---------------------------------------------------------------------------
// 小路玩法：按住拖动沿格子画出乡村小路 / 石板路 / 现代道路 / 木栈道，
// 右键拖动擦掉（一笔算一次撤销）；挡路的树与花丛轻轻跳开让位；
// 路经过房子旁边时，房子会自动朝小路开门、铺踏脚石，两层或两格以上大房还会开成咖啡馆。
// ---------------------------------------------------------------------------

export interface RoadHost {
  scene: THREE.Scene;
  ground: Ground;
  tweens: Tweens;
  entities: () => Entity[];
  hasHouse(v: number): boolean;
  inPond(x: number, z: number): boolean;
  blocked(x: number, z: number, r: number): boolean;
  setPose(e: Entity, p: Pose): void;
  unbatch(e: Entity): void;
  acted(): void;
  pushCmd(cmd: Cmd): void;
  run(cmd: Cmd): void;
  toast(msg: string): void;
  camDist(): number;
}

interface RoadChange {
  v: number;
  before: RoadKind | null;
  after: RoadKind | null;
}

interface RoadStroke {
  changes: RoadChange[];
  moves: { e: Entity; from: Pose; to: Pose }[];
}

interface ActiveStroke {
  stroke: RoadStroke;
  erase: boolean;
  seen: Set<number>;
  warned: boolean;
}

export class RoadSystem {
  readonly net = new RoadNetwork();
  styleIndex = 0;
  private stroke: ActiveStroke | null = null;
  private ring = new GroundRing();
  private fill: THREE.Mesh;
  private hoverCell = -1;
  private hoverState = '';

  constructor(private h: RoadHost) {
    this.net.blocked = (x, z, r) => h.blocked(x, z, r);
    h.scene.add(this.net.group);
    this.ring.pulse = 1;
    this.fill = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: '#cfa97c', transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.fill.renderOrder = 7;
    this.fill.visible = false;
    this.fill.frustumCulled = false;
    h.scene.add(this.ring.mesh, this.fill);
  }

  get kind(): RoadKind {
    return ROAD_STYLES[this.styleIndex]?.kind ?? 'dirt';
  }

  get active(): boolean {
    return this.stroke !== null;
  }

  hasAt(x: number, z: number): boolean {
    const v = GRID.at(x, z);
    return v >= 0 && this.net.has(v);
  }

  private minHeight(k: RoadKind): number {
    return k === 'wood' || k === 'rail' ? -1.8 : 0.42;
  }

  canPaint(v: number, k: RoadKind): { ok: boolean; reason?: string } {
    if (v < 0) return { ok: false };
    if (this.h.hasHouse(v)) return { ok: false, reason: tr('这里已经盖了房子', 'A building is already here') };
    const c = GRID.cell(v);
    // 🌉 空间魔法：允许任何道路跨过玩家扫出来的人工湖/运河/温泉，自动架起风格拱桥！
    if (land.has(v) && land.hasWater(v)) return { ok: true };
    const h = heightAt(c.x, c.z);
    const waterOk = k === 'wood' || k === 'rail';
    if (h < this.minHeight(k))
      return {
        ok: false,
        reason: waterOk
          ? tr('木栈道与小铁轨要铺在陆地或浅滩上', 'Boardwalks & rails go on land or shallows')
          : tr('小路要画在陆地上', 'Paths must be painted on land'),
      };
    if (!waterOk && !land.has(v)) return { ok: false, reason: tr('小路要画在陆地上', 'Paths must be painted on land') };
    // 允许道路沿玩家堆出的山坡爬升（陡坡会自动长成实体台阶与观海栏杆！）
    if ((!waterOk || h >= 0.72) && normalAt(c.x, c.z).y < 0.36) return { ok: false, reason: tr('这里接近垂直峭壁，修不了路', 'Too steep for a path') };
    if (this.h.inPond(c.x, c.z)) return { ok: false, reason: tr('这里有池塘', 'There is a pond here') };
    return { ok: true };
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
    const k = this.kind;
    if (erase) {
      if (!this.net.has(v)) {
        this.hideHover();
        return;
      }
      this.showCell(v, 'erase');
      return;
    }
    const check = this.canPaint(v, k);
    this.showCell(v, check.ok ? k : 'blocked');
  }

  private showCell(v: number, state: string): void {
    const same = this.hoverCell === v && this.hoverState === state && this.ring.mesh.visible;
    this.hoverCell = v;
    this.hoverState = state;
    if (same) return;
    const c = GRID.cell(v);
    const loop: [number, number][] = c.cx.map((x, i) => [x, c.cz[i]]);
    const yFn = (x: number, z: number) => Math.max(heightAt(x, z), 0) + 0.08;
    const width = THREE.MathUtils.clamp(this.h.camDist() * 0.0044, 0.1, 0.28);
    this.ring.setLoops([loop], width, yFn);
    this.ring.color = state === 'blocked' ? RING_COLORS.bad : state === 'erase' ? RING_COLORS.select : RING_COLORS.ok;
    this.ring.opacity = state === 'blocked' ? 0.65 : 0.92;
    this.ring.mesh.visible = true;

    const shape = new THREE.Shape();
    loop.forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, Math.max(heightAt(pos.getX(i), pos.getZ(i)), 0) + 0.06);
    pos.needsUpdate = true;
    this.fill.geometry.dispose();
    this.fill.geometry = g;
    const mat = this.fill.material as THREE.MeshBasicMaterial;
    const st = ROAD_STYLES.find((s) => s.kind === state);
    mat.color.set(st ? st.color : state === 'erase' ? '#9ed9e8' : '#ffb3a3');
    mat.opacity = state === 'blocked' ? 0.28 : 0.42;
    this.fill.visible = true;
  }

  hideHover(): void {
    this.hoverCell = -1;
    this.hoverState = '';
    this.ring.mesh.visible = false;
    this.fill.visible = false;
  }

  // ---------------------------------------------------------------------------
  // 拖动涂路 / 擦路
  // ---------------------------------------------------------------------------
  begin(point: THREE.Vector3, erase: boolean): void {
    if (this.stroke) this.end();
    this.stroke = { stroke: { changes: [], moves: [] }, erase, seen: new Set(), warned: false };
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
    if (a.seen.has(v)) return;
    a.seen.add(v);
    const prev = this.net.kindOf(v);
    if (a.erase) {
      if (!prev) return;
      this.showCell(v, 'erase');
      a.stroke.changes.push({ v, before: prev, after: null });
      const r = this.net.apply([{ v, kind: null }], false);
      sound.playRoadPaint(null, true);
      if (r) this.afterNetChange(r);
    } else {
      const k = this.kind;
      if (prev === k) return;
      const check = this.canPaint(v, k);
      if (!check.ok) {
        this.showCell(v, 'blocked');
        if (!a.warned && check.reason) {
          a.warned = true;
          this.h.toast(check.reason);
        }
        return;
      }
      this.showCell(v, k);
      a.stroke.changes.push({ v, before: prev, after: k });
      const r = this.net.apply([{ v, kind: k }], false);
      sound.playRoadPaint(k, false);
      if (r) {
        this.giveWay(r, a.stroke.moves);
        this.afterNetChange(r);
      }
    }
  }

  end(cancel = false): void {
    const a = this.stroke;
    if (!a) return;
    this.stroke = null;
    this.hideHover();
    const s = a.stroke;
    if (!s.changes.length) return;
    if (cancel) {
      this.applyStroke(s, true);
      return;
    }
    this.h.pushCmd({
      do: () => this.applyStroke(s, false),
      undo: () => this.applyStroke(s, true),
    });
  }

  /** 删除工具点击某一点：如果该格是小路则删掉 */
  removeAt(point: THREE.Vector3): boolean {
    const v = GRID.at(point.x, point.z);
    if (v < 0) return false;
    const prev = this.net.kindOf(v);
    if (!prev) return false;
    const s: RoadStroke = { changes: [{ v, before: prev, after: null }], moves: [] };
    this.h.run({
      do: () => this.applyStroke(s, false),
      undo: () => this.applyStroke(s, true),
    });
    return true;
  }

  /** 测试辅助：直接画 / 擦一批格子（走与真实拖动相同的命令） */
  debugCells(cells: number[], kind: RoadKind | null = this.kind): boolean {
    const changes: RoadChange[] = [];
    for (const v of cells) {
      const prev = this.net.kindOf(v);
      if (prev === kind) continue;
      if (kind && !this.canPaint(v, kind).ok) continue;
      changes.push({ v, before: prev, after: kind });
    }
    if (!changes.length) return false;
    const s: RoadStroke = { changes, moves: [] };
    this.h.run({
      do: () => this.applyStroke(s, false),
      undo: () => this.applyStroke(s, true),
    });
    return true;
  }

  private applyStroke(s: RoadStroke, undo: boolean): void {
    this.h.acted();
    const list = undo ? [...s.changes].reverse().map((c) => ({ v: c.v, kind: c.before })) : s.changes.map((c) => ({ v: c.v, kind: c.after }));
    const r = this.net.apply(list, false);
    if (undo) {
      for (const m of [...s.moves].reverse()) this.h.setPose(m.e, m.from);
    } else if (s.moves.length) {
      for (const m of s.moves) this.h.setPose(m.e, m.to);
    } else if (r) {
      this.giveWay(r, s.moves);
    }
    if (r) this.afterNetChange(r);
  }

  private afterNetChange(r: Rect): void {
    this.h.acted();
    // 地表改色、草与野花让位/长回、临路房子自动重判朝向与临街店铺，并由 onRefreshRoads 一次性重建路块
    this.h.ground.recolor([r]);
  }

  /** 挡路的树与花丛轻轻跳开让位 */
  private giveWay(area: Rect, moves: { e: Entity; from: Pose; to: Pose }[]): void {
    for (const e of this.h.entities()) {
      if (!e.attached || e.lifted) continue;
      if (e.kind !== 'tree' && e.kind !== 'flowers') continue;
      const { x, z, rot } = e.state;
      if (x < area.x0 || x > area.x1 || z < area.z0 || z > area.z1) continue;
      if (pathDistance(x, z) >= 0.15) continue;
      const to = this.findSpot(e);
      if (!to) continue;
      const from = { x, z, rot };
      this.h.unbatch(e);
      this.h.setPose(e, to);
      this.hop(e, from);
      moves.push({ e, from, to });
    }
  }

  private findSpot(e: Entity): Pose | null {
    const { x, z, rot } = e.state;
    const others = this.h.entities().filter((o) => o !== e);
    for (let r = 0.6; r <= 4.21; r += 0.45) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const p = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, rot };
        if (checkPlacement(e, p, others).ok) return p;
      }
    }
    return null;
  }

  private hop(e: Entity, from: Pose): void {
    const ox = from.x - e.state.x;
    const oz = from.z - e.state.z;
    const c = Math.cos(e.state.rot);
    const s = Math.sin(e.state.rot);
    const lx = ox * c - oz * s;
    const lz = ox * s + oz * c;
    this.h.tweens.add(
      0.4,
      (k) => {
        const q = ease.outCubic(k);
        e.body.position.set(lx * (1 - q), Math.sin(k * Math.PI) * 0.4, lz * (1 - q));
      },
      () => e.body.position.set(0, 0, 0),
      e,
    );
  }

  /** 擦地把路面沉进海里时，顺带收起这些路格（撤销时放回来） */
  sweepSubmerged(r: Rect): [number, RoadKind][] {
    const removed: [number, RoadKind][] = [];
    for (const [v, k] of this.net.cells) {
      const c = GRID.cell(v);
      if (c.x < r.x0 || c.x > r.x1 || c.z < r.z0 || c.z > r.z1) continue;
      if (heightAt(c.x, c.z) >= this.minHeight(k) && (k === 'wood' || k === 'rail' || land.has(v))) continue;
      removed.push([v, k]);
    }
    if (removed.length) this.net.apply(removed.map(([v]) => ({ v, kind: null })));
    return removed;
  }

  restore(entries: [number, RoadKind][]): void {
    if (!entries.length) return;
    const r = this.net.apply(entries.map(([v, kind]) => ({ v, kind })));
    if (r) this.h.ground.recolor([r]);
  }

  /** 读档：一次性铺回所有路格 */
  load(entries: [number, RoadKind][]): void {
    if (!entries.length) return;
    this.net.apply(entries.map(([v, kind]) => ({ v, kind })));
  }

  exportCells(): [number, RoadKind][] {
    return [...this.net.cells.entries()];
  }

  /** 一键清空所有小路 */
  clearAll(): void {
    if (this.net.empty) return;
    const list = [...this.net.cells.keys()].map((v) => ({ v, kind: null as RoadKind | null }));
    this.net.apply(list, true);
    this.hideHover();
  }

  update(t: number): void {
    this.ring.update(t);
  }

  debugState(): unknown {
    return {
      count: this.net.cells.size,
      style: this.kind,
      cells: [...this.net.cells.entries()],
    };
  }
}
