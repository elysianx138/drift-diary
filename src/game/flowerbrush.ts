import * as THREE from 'three';
import { heightAt } from '../world/terrain';
import { GRID, land, type MeadowKind, type Rect } from '../world/land';
import { sound } from '../core/audio';
import { tr } from '../core/i18n';
import { GroundRing, RING_COLORS } from './visuals';
import type { Cmd } from './game';

// ---------------------------------------------------------------------------
// 漫山花海画笔：像地块与水系一样左键拖动一笔扫出连绵花海（薰衣草 / 向日葵 / 粉黛草 / 郁金香 / 白雏菊），
// 右键拖动擦回草坪（一笔 = 一次撤销记录），自动避让道路、房屋与水域。
// ---------------------------------------------------------------------------

export interface FlowerBrushHost {
  scene: THREE.Scene;
  hasHouse(v: number): boolean;
  pushCmd(cmd: Cmd): void;
  toast(msg: string): void;
  camDist(): number;
  onMeadowChanged(area: Rect | null): void;
}

interface MeadowChange {
  v: number;
  before: MeadowKind | null;
  after: MeadowKind | null;
}

interface ActiveStroke {
  changes: MeadowChange[];
  erase: boolean;
  seen: Set<number>;
  warned: boolean;
}

const MEADOW_COLORS: Record<MeadowKind, string> = {
  lavender: '#b395e8',
  sunflower: '#ffd24d',
  muhly: '#f6a8c6',
  tulip: '#ff96a8',
  daisy: '#eef5e1',
};

const MEADOW_RING_COLOR = new THREE.Color('#e88fb0');

export class FlowerBrushSystem {
  /** 当前选中的漫山花海画笔（null 表示切到了「庭院花艺」单品摆放模式） */
  brush: MeadowKind | null = 'lavender';
  private stroke: ActiveStroke | null = null;
  private ring = new GroundRing();
  private fill: THREE.Mesh;
  private hoverCell = -1;
  private hoverState = '';

  constructor(private h: FlowerBrushHost) {
    this.ring.pulse = 1;
    this.fill = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: '#b395e8', transparent: true, opacity: 0.44, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.fill.renderOrder = 7;
    this.fill.visible = false;
    this.fill.frustumCulled = false;
    h.scene.add(this.ring.mesh, this.fill);
  }

  get active(): boolean {
    return this.stroke !== null;
  }

  hasMeadowAt(x: number, z: number): boolean {
    const v = GRID.at(x, z);
    return v >= 0 && land.hasMeadow(v);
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
      if (!land.hasMeadow(v)) {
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
    if (land.meadowOf(v) === this.brush) {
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
    const yFn = (x: number, z: number) => Math.max(heightAt(x, z), 0) + 0.08;
    const width = THREE.MathUtils.clamp(this.h.camDist() * 0.0045, 0.1, 0.28);
    this.ring.setLoops([loop], width, yFn);
    this.ring.color = state === 'blocked' ? RING_COLORS.bad : state === 'erase' ? RING_COLORS.land : state === 'same' ? RING_COLORS.select : MEADOW_RING_COLOR;
    this.ring.opacity = state === 'same' ? 0.45 : state === 'blocked' ? 0.7 : 0.94;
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
    const col = state in MEADOW_COLORS ? MEADOW_COLORS[state as MeadowKind] : state === 'erase' ? '#c8e4a8' : '#ffb3a3';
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
    this.stroke = { changes: [], erase, seen: new Set(), warned: false };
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

    const before = land.meadowOf(v);
    const after: MeadowKind | null = a.erase ? null : this.brush;
    if (before === after) return;

    if (!a.erase) {
      if (!land.has(v) || land.hasWater(v)) {
        if (!a.warned) {
          this.h.toast(tr('花海要种在陆地或山坡上哦', 'Paint flower meadows on dry land'));
          a.warned = true;
        }
        return;
      }
      if (this.h.hasHouse(v)) {
        if (!a.warned) {
          this.h.toast(tr('这里已经盖了房子啦', 'A building is already here'));
          a.warned = true;
        }
        return;
      }
    }

    const r = land.setMeadow([[v, after]]);
    if (!r) return;
    a.changes.push({ v, before, after });
    this.h.onMeadowChanged(r);
    sound.playMeadowPaint(a.erase);
  }

  end(cancel = false): void {
    const a = this.stroke;
    if (!a) return;
    this.stroke = null;
    if (!a.changes.length) return;
    const changes = a.changes;
    const undo = () => {
      const r = land.setMeadow(changes.map((c) => [c.v, c.before]));
      this.h.onMeadowChanged(r);
    };
    if (cancel) { undo(); return; }
    this.h.pushCmd({
      do: () => {
        const r = land.setMeadow(changes.map((c) => [c.v, c.after]));
        this.h.onMeadowChanged(r);
      },
      undo,
    });
  }
}
