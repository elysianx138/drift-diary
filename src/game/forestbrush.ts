import * as THREE from 'three';
import { Rng } from '../core/rng';
import { heightAt } from '../world/terrain';
import { GRID, land } from '../world/land';
import { sound } from '../core/audio';
import { GroundRing, RING_COLORS } from './visuals';
import { disposeEntity, type Entity, type EntityState } from './entities';
import { checkPlacement } from './rules';
import type { Cmd } from './game';

// ---------------------------------------------------------------------------
// 一键造林画笔：左键拖动一笔扫出漫山樱花林 / 秋枫银杏林 / 岚山翠竹林 / 童话松林 / 沙滩椰林，
// 右键拖动扫除区域内树木（一笔 = 一次撤销记录）。
// 每一棵种下的树都是真实独立实体，自动避让道路、房屋、湖泊与岩石，且随时可单独微调/删除。
// ---------------------------------------------------------------------------

export type ForestKind = 'sakura' | 'autumn' | 'bamboo' | 'pine' | 'palm';

export interface ForestBrushHost {
  scene: THREE.Scene;
  entities: () => Entity[];
  create(st: EntityState): Entity;
  attach(e: Entity, pop: boolean, quiet?: boolean): void;
  detach(e: Entity, animate: boolean, quiet?: boolean): void;
  hasHouse(v: number): boolean;
  pushCmd(cmd: Cmd): void;
  toast(msg: string): void;
  camDist(): number;
  onChanged(): void;
}

interface ActiveStroke {
  added: Entity[];
  removed: Entity[];
  erase: boolean;
  seen: Set<number>;
  warned: boolean;
}

const FOREST_VARIANTS: Record<ForestKind, number[]> = {
  sakura: [4],
  autumn: [6, 7],
  bamboo: [10],
  pine: [5, 0, 1],
  palm: [9],
};

const FOREST_COLORS: Record<ForestKind, string> = {
  sakura: '#f7b7cd',
  autumn: '#f08e5a',
  bamboo: '#86cc70',
  pine: '#69ad6d',
  palm: '#f2cf7e',
};

const FOREST_RING_COLOR = new THREE.Color('#68b062');

export class ForestBrushSystem {
  /** 当前选中的一键造林画笔（null 表示切到了「四季名木」单棵精种模式） */
  brush: ForestKind | null = 'pine';
  private stroke: ActiveStroke | null = null;
  private rng = new Rng((Date.now() % 100000) + 7331);
  private ring = new GroundRing();
  private fill: THREE.Mesh;
  private hoverCell = -1;
  private hoverState = '';

  constructor(private h: ForestBrushHost) {
    this.ring.pulse = 1;
    this.fill = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: FOREST_COLORS.pine, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.fill.renderOrder = 7;
    this.fill.visible = false;
    this.fill.frustumCulled = false;
    h.scene.add(this.ring.mesh, this.fill);
  }

  get active(): boolean {
    return this.stroke !== null;
  }

  hasTreeAt(x: number, z: number): boolean {
    const v = GRID.at(x, z);
    if (v < 0) return false;
    const c = GRID.cell(v);
    for (const e of this.h.entities()) {
      if (!e.attached || e.kind !== 'tree') continue;
      if (GRID.at(e.state.x, e.state.z) === v || Math.hypot(e.state.x - c.x, e.state.z - c.z) < 1.6) return true;
    }
    return false;
  }

  hover(point: THREE.Vector3 | null, erase = false): void {
    if (!point || !this.brush) {
      this.hideHover();
      return;
    }
    const v = GRID.at(point.x, point.z);
    if (v < 0) {
      this.hideHover();
      return;
    }
    if (erase) {
      if (!this.hasTreeAt(point.x, point.z)) {
        this.hideHover();
        return;
      }
      this.showCell(v, 'erase');
      return;
    }
    if (!land.has(v) || land.hasWater(v) || this.h.hasHouse(v)) {
      this.showCell(v, 'blocked');
      return;
    }
    this.showCell(v, this.brush);
  }

  private showCell(v: number, state: string): void {
    const same = this.hoverCell === v && this.hoverState === state && this.ring.mesh.visible;
    this.hoverCell = v;
    this.hoverState = state;
    if (same) return;
    const c = GRID.cell(v);
    const loop: [number, number][] = c.cx.map((x, i) => [x, c.cz[i]]);
    const yFn = (x: number, z: number) => Math.max(heightAt(x, z), 0) + 0.08;
    const width = THREE.MathUtils.clamp(this.h.camDist() * 0.0045, 0.1, 0.28);
    this.ring.setLoops([loop], width, yFn);
    this.ring.color = state === 'blocked' ? RING_COLORS.bad : state === 'erase' ? RING_COLORS.select : FOREST_RING_COLOR;
    this.ring.opacity = state === 'blocked' ? 0.7 : 0.94;
    this.ring.mesh.visible = true;

    const shape = new THREE.Shape();
    loop.forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, yFn(pos.getX(i), pos.getZ(i)) - 0.02);
    pos.needsUpdate = true;
    this.fill.geometry.dispose();
    this.fill.geometry = g;
    const mat = this.fill.material as THREE.MeshBasicMaterial;
    const col = state in FOREST_COLORS ? FOREST_COLORS[state as ForestKind] : state === 'erase' ? '#ffd5c2' : '#ffb3a3';
    mat.color.set(col);
    mat.opacity = state === 'blocked' ? 0.34 : 0.44;
    this.fill.visible = true;
  }

  hideHover(): void {
    this.hoverCell = -1;
    this.hoverState = '';
    this.ring.mesh.visible = false;
    this.fill.visible = false;
  }

  begin(point: THREE.Vector3, erase: boolean): void {
    if (!this.brush) return;
    if (this.stroke) this.end();
    this.stroke = { added: [], removed: [], erase, seen: new Set(), warned: false };
    this.paintAt(point);
  }

  drag(point: THREE.Vector3): void {
    if (!this.stroke) return;
    this.paintAt(point);
  }

  private paintAt(point: THREE.Vector3): void {
    const a = this.stroke!;
    const v = GRID.at(point.x, point.z);
    if (v < 0 || a.seen.has(v)) return;
    a.seen.add(v);
    const c = GRID.cell(v);

    if (a.erase) {
      let removedAny = false;
      for (const e of [...this.h.entities()]) {
        if (!e.attached || e.kind !== 'tree') continue;
        if (GRID.at(e.state.x, e.state.z) === v || Math.hypot(e.state.x - c.x, e.state.z - c.z) < 1.55) {
          this.h.detach(e, true, true);
          a.removed.push(e);
          removedAny = true;
        }
      }
      if (removedAny) {
        sound.playForestPaint(this.brush!, true);
        this.h.onChanged();
      }
      return;
    }

    if (!land.has(v) || land.hasWater(v)) {
      if (!a.warned) {
        this.h.toast(this.brush === 'palm' ? '椰林要种在金色沙滩或陆地上哦' : '树林要种在草地或山坡上哦');
        a.warned = true;
      }
      return;
    }
    if (this.h.hasHouse(v)) return;

    const variants = FOREST_VARIANTS[this.brush!];
    // 竹林和松柏略密一些，樱花/红枫/椰林留出呼吸感
    const attempts = this.brush === 'bamboo' ? 4 : this.brush === 'pine' ? 3 : 2;
    const maxPerCell = this.brush === 'bamboo' ? 2 : 1;
    let planted = 0;

    for (let i = 0; i < attempts && planted < maxPerCell; i++) {
      const ang = this.rng.range(0, Math.PI * 2);
      const rad = i === 0 ? this.rng.range(0.05, 0.72) : this.rng.range(0.65, 1.35);
      const px = c.x + Math.cos(ang) * rad;
      const pz = c.z + Math.sin(ang) * rad;
      const seed = Math.floor(this.rng.next() * 1e9);
      const variant = variants[Math.floor(this.rng.next() * variants.length)];
      const st: EntityState = {
        kind: 'tree',
        x: px,
        z: pz,
        rot: this.rng.range(0, Math.PI * 2),
        seed,
        variant,
      };
      const ent = this.h.create(st);
      const verdict = checkPlacement(ent, st, this.h.entities());
      if (verdict.ok) {
        this.h.attach(ent, true, true);
        a.added.push(ent);
        planted++;
      } else {
        disposeEntity(ent);
      }
    }
    if (planted > 0) {
      sound.playForestPaint(this.brush!, false);
      this.h.onChanged();
    }
  }

  end(cancel = false): void {
    const a = this.stroke;
    if (!a) return;
    this.stroke = null;
    if (!a.added.length && !a.removed.length) return;
    const added = a.added;
    const removed = a.removed;
    if (cancel) {
      for (const e of added) { this.h.detach(e, false); disposeEntity(e); }
      for (const e of removed) this.h.attach(e, true);
      this.h.onChanged();
      return;
    }
    let state: 'done' | 'undone' = 'done';
    this.h.pushCmd({
      do: () => {
        for (const e of removed) this.h.detach(e, false);
        for (const e of added) this.h.attach(e, true);
        state = 'done';
        this.h.onChanged();
      },
      undo: () => {
        for (const e of added) this.h.detach(e, true);
        for (const e of removed) this.h.attach(e, true);
        state = 'undone';
        this.h.onChanged();
      },
      drop: () => {
        const unused = state === 'done' ? removed : added;
        for (const e of unused) disposeEntity(e);
      },
    });
  }
}
