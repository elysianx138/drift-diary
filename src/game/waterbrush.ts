import * as THREE from 'three';
import { heightAt } from '../world/terrain';
import { GRID, land, waterLevelForElev, type Rect, type WaterKind, type MeadowKind } from '../world/land';
import { sound } from '../core/audio';
import { tr } from '../core/i18n';
import { GroundRing, RING_COLORS } from './visuals';
import { isWaterProp, type Entity } from './entities';
import type { Ground } from './ground';
import type { Cmd } from './game';

// ---------------------------------------------------------------------------
// 自由引水画笔：像地块一样拖动扫出人工湖（清澈溪湖）、石砌运河或秘境温泉，
// 右键拖动填平回陆地（一笔 = 一次撤销记录）。
// 经过现有小路时自动触发「逢水架桥」；高地引水毗邻低处水面或海面时自动生出「飞瀑流泉」。
// ---------------------------------------------------------------------------

export interface WaterBrushHost {
  scene: THREE.Scene;
  ground: Ground;
  entities: () => Entity[];
  attach(e: Entity, pop: boolean): void;
  detach(e: Entity, animate: boolean): void;
  hasHouse(v: number): boolean;
  pushCmd(cmd: Cmd): void;
  toast(msg: string): void;
  camDist(): number;
  onWaterChanged(area: Rect | null): void;
}

interface WaterChange {
  v: number;
  before: WaterKind | null;
  after: WaterKind | null;
  meadowBefore: MeadowKind | null;
}

interface WaterStroke {
  changes: WaterChange[];
  swept: Entity[];
}

interface ActiveStroke {
  stroke: WaterStroke;
  erase: boolean;
  seen: Set<number>;
  warned: boolean;
}

const WATER_RING_COLOR = new THREE.Color('#4fb8b0');

export class WaterBrushSystem {
  /** 当前选中的自由水系画笔（null 表示当前切到了「水上奇观」单品摆放模式） */
  brush: WaterKind | null = 'lake';
  private stroke: ActiveStroke | null = null;
  private ring = new GroundRing();
  private fill: THREE.Mesh;
  private hoverCell = -1;
  private hoverState = '';

  constructor(private h: WaterBrushHost) {
    this.ring.pulse = 1;
    this.fill = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: '#7ed6cf', transparent: true, opacity: 0.44, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.fill.renderOrder = 7;
    this.fill.visible = false;
    this.fill.frustumCulled = false;
    h.scene.add(this.ring.mesh, this.fill);
  }

  get active(): boolean {
    return this.stroke !== null;
  }

  hasWaterAt(x: number, z: number): boolean {
    const v = GRID.at(x, z);
    return v >= 0 && land.hasWater(v);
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
    const isLand = land.has(v);
    if (erase) {
      if (!land.hasWater(v)) {
        this.hideHover();
        return;
      }
      this.showCell(v, 'erase');
      return;
    }
    if (!isLand) {
      this.showCell(v, 'blocked');
      return;
    }
    if (this.h.hasHouse(v)) {
      this.showCell(v, 'blocked');
      return;
    }
    if (land.waterOf(v) === this.brush) {
      this.showCell(v, 'same');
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
    const waterY = land.hasWater(v) ? waterLevelForElev(land.elevOf(v)) : -10;
    const yFn = (x: number, z: number) => Math.max(heightAt(x, z), waterY, 0) + 0.08;
    const width = THREE.MathUtils.clamp(this.h.camDist() * 0.0045, 0.1, 0.28);
    this.ring.setLoops([loop], width, yFn);
    this.ring.color = state === 'blocked' ? RING_COLORS.bad : state === 'erase' ? RING_COLORS.land : state === 'same' ? RING_COLORS.select : WATER_RING_COLOR;
    this.ring.opacity = state === 'same' ? 0.45 : state === 'blocked' ? 0.72 : 0.94;
    this.ring.mesh.visible = true;

    if (state === 'same') {
      this.fill.visible = false;
      return;
    }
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
    const col =
      state === 'lake'
        ? '#7ed6cf'
        : state === 'canal'
          ? '#a6cfd6'
          : state === 'onsen'
            ? '#d9f2ee'
            : state === 'erase'
              ? '#e8d7a6'
              : '#ffb3a3';
    mat.color.set(col);
    mat.opacity = state === 'blocked' ? 0.34 : 0.46;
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
    this.stroke = {
      stroke: { changes: [], swept: [] },
      erase,
      seen: new Set(),
      warned: false,
    };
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

    const before = land.waterOf(v);
    const meadowBefore = land.meadowOf(v);
    const after: WaterKind | null = a.erase ? null : this.brush;
    if (before === after) return;

    if (!a.erase) {
      if (!land.has(v)) {
        if (!a.warned) {
          this.h.toast(tr('要先在陆地或山坡上引水成湖哦', 'Paint water on land or hillsides'));
          a.warned = true;
        }
        return;
      }
      if (this.h.hasHouse(v)) {
        if (!a.warned) {
          this.h.toast(tr('这里已经盖了房子，先拆掉或绕开引水吧', 'A building is here — remove it or paint around it'));
          a.warned = true;
        }
        return;
      }
    }

    // 如果把陆地变成水域：温和收起挡在水格上的陆地树/花/灯（保留水上奇观与传统池塘不误伤）
    if (after) {
      const c = GRID.cell(v);
      for (const e of [...this.h.entities()]) {
        if (!e.attached || isWaterProp(e)) continue;
        if (GRID.at(e.state.x, e.state.z) === v || Math.hypot(e.state.x - c.x, e.state.z - c.z) < 1.35) {
          this.h.detach(e, true);
          a.stroke.swept.push(e);
        }
      }
    }

    const r = land.setWater([[v, after]]);
    if (!r) return;
    a.stroke.changes.push({ v, before, after, meadowBefore });
    this.h.ground.commit([r], true);
    this.h.onWaterChanged(r);
    sound.playWaterPaint(after, a.erase);
  }

  end(cancel = false): void {
    const a = this.stroke;
    if (!a) return;
    this.stroke = null;
    const s = a.stroke;
    if (!s.changes.length) return;
    const undo = () => {
      const r = land.setWater(s.changes.map((c) => [c.v, c.before]));
      land.setMeadow(s.changes.map((c) => [c.v, c.meadowBefore]));
      if (r) this.h.ground.commit([r], true);
      for (const e of s.swept) this.h.attach(e, true);
      this.h.onWaterChanged(r);
    };
    if (cancel) { undo(); return; }
    this.h.pushCmd({
      do: () => {
        const r = land.setWater(s.changes.map((c) => [c.v, c.after]));
        for (const e of s.swept) this.h.detach(e, false);
        if (r) this.h.ground.commit([r], true);
        this.h.onWaterChanged(r);
      },
      undo,
    });
  }
}
