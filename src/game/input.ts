import * as THREE from 'three';
import { heightAt } from '../world/terrain';
import type { Game, Tool } from './game';
import type { CameraRig } from './camera';
import type { Entity } from './entities';

// ---------------------------------------------------------------------------
// 指针与键盘：一套规则同时照顾鼠标和手指。
//   点一下：放置 / 选中 / 删除 / 扩岛（看当前工具）
//   按住物件拖：搬动（鼠标可直接拖；手指先点选中再拖，免得滑动画面时误碰）
//   拖空地：平移；右键拖：旋转视角；滚轮 / 双指捏合：缩放；双指转动：旋转；双指上下：俯仰
// ---------------------------------------------------------------------------

interface Press {
  id: number;
  button: number;
  touch: boolean;
  x0: number;
  y0: number;
  x: number;
  y: number;
  t0: number;
  tLast: number;
  stillSince: number;
  entity: Entity | null;
  mode: 'press' | 'pan' | 'rotate' | 'drag' | 'land' | 'road' | 'water' | 'flower' | 'forest' | 'block';
}

const PLACE_TOOLS: Tool[] = ['tree', 'flowers', 'pond', 'lamp'];
const TOOL_KEYS: Tool[] = ['select', 'block', 'landmark', 'road', 'lamp', 'tree', 'flowers', 'pond', 'land', 'delete'];
/** 触屏长按多久算「拆」 */
const LONG_PRESS = 0.5;

export class Input {
  private press: Press | null = null;
  private touches = new Map<number, { x: number; y: number }>();
  private gesture: { d: number; a: number; mx: number; my: number } | null = null;
  private ray = new THREE.Raycaster();
  private hover: { x: number; y: number } | null = null;
  private hoverDirty = false;
  /** 触屏上最近一次是否用手指（决定提示文字） */
  usingTouch = false;
  /** 拍照模式：只能动镜头 */
  photo = false;

  constructor(
    private game: Game,
    private rig: CameraRig,
    private dom: HTMLElement,
    private camera: THREE.PerspectiveCamera,
    private onTool: (t: Tool) => void,
    private onColor: (i: number) => void = () => {},
    private onRoadStyle: (i: number) => void = () => {},
  ) {
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    dom.addEventListener('pointerleave', () => {
      if (!this.press) this.clearHover();
    });
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    // Capture before modal handlers close themselves on Escape.
    window.addEventListener('keydown', this.onKey, { capture: true });
    window.addEventListener('blur', () => this.cancelPress());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.cancelPress();
    });
  }

  // ---------------------------------------------------------------------------
  private rayAt(cx: number, cy: number): THREE.Ray {
    const r = this.dom.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera);
    return this.ray.ray;
  }

  /** 视线与地面（可选：海面）的交点：沿视线步进再二分 */
  groundAt(cx: number, cy: number, sea = false): THREE.Vector3 | null {
    const ray = this.rayAt(cx, cy);
    const o = ray.origin;
    const d = ray.direction;
    const tSea = sea && d.y < -1e-4 ? -o.y / d.y : Infinity;
    let t = 0;
    let prev = 0;
    for (let i = 0; i < 800 && t < 700; i++) {
      const y = o.y + d.y * t;
      if (t >= tSea) return o.clone().addScaledVector(d, tSea);
      const h = heightAt(o.x + d.x * t, o.z + d.z * t);
      if (y <= h) {
        let a = prev;
        let b = t;
        for (let k = 0; k < 14; k++) {
          const m = (a + b) / 2;
          if (o.y + d.y * m <= heightAt(o.x + d.x * m, o.z + d.z * m)) b = m;
          else a = m;
        }
        return o.clone().addScaledVector(d, b);
      }
      prev = t;
      t += Math.max(0.04, (y - h) * 0.45);
      if (d.y >= 0 && y > 40) break;
    }
    return null;
  }

  private pick(cx: number, cy: number): Entity | null {
    const ray = this.rayAt(cx, cy);
    const e = this.game.pickEntity(ray);
    // 房块挡在前面时，后面的物件点不到
    if (e) {
      const b = this.game.blocks.pick(ray);
      if (b && b.dist < this.game.lastPickDist) return null;
    }
    return e;
  }

  /** 视线指着的房块格子（-1 = 没有；前面挡着物件也算没有） */
  private pickBlock(cx: number, cy: number): number {
    const ray = this.rayAt(cx, cy);
    const b = this.game.blocks.pick(ray);
    if (!b) return -1;
    if (this.game.pickEntity(ray) && this.game.lastPickDist < b.dist) return -1;
    return b.v;
  }

  // ---------------------------------------------------------------------------
  private onDown = (e: PointerEvent): void => {
    this.rig.stopIntro();
    if (e.pointerType === 'touch') {
      this.usingTouch = true;
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2) {
        this.cancelPress();
        this.startGesture();
        return;
      }
      if (this.touches.size > 2) return;
    } else this.usingTouch = false;
    if (this.press) {
      if (e.pointerType === 'touch') return;
      this.cancelPress();
    }
    try {
      this.dom.setPointerCapture?.(e.pointerId);
    } catch {
      // 合成的指针（测试、部分浏览器扩展）没有可捕获的 id，忽略即可
    }
    const now = performance.now() / 1000;
    const p: Press = {
      id: e.pointerId,
      button: e.button,
      touch: e.pointerType === 'touch',
      x0: e.clientX,
      y0: e.clientY,
      x: e.clientX,
      y: e.clientY,
      t0: now,
      tLast: now,
      stillSince: now,
      entity: null,
      mode: 'press',
    };
    if (e.altKey && e.button === 0) {
      p.mode = 'rotate';
    } else if (e.button === 1) {
      p.mode = 'pan';
      this.rig.beginPan(e.clientX, e.clientY);
    } else if (this.game.tool === 'land' && !this.photo) {
      if (e.button === 2) {
        const g = this.groundAt(e.clientX, e.clientY, true);
        if (g && this.game.isLandAt(g.x, g.z)) {
          p.mode = 'land';
          this.game.beginLand(g, true);
          this.clearHover();
        } else {
          p.mode = 'rotate';
        }
      } else if (e.button === 0 && !p.touch) {
        const g = this.groundAt(e.clientX, e.clientY, true);
        if (g) {
          p.mode = 'land';
          this.game.beginLand(g, false);
          this.clearHover();
        }
      }
    } else if (this.game.tool === 'road' && !this.photo) {
      if (e.button === 2) {
        const g = this.groundAt(e.clientX, e.clientY, true);
        if (g && this.game.hasRoadAt(g.x, g.z)) {
          p.mode = 'road';
          this.game.beginRoad(g, true);
          this.clearHover();
        } else {
          p.mode = 'rotate';
        }
      } else if (e.button === 0 && !p.touch) {
        const g = this.groundAt(e.clientX, e.clientY, true);
        if (g) {
          p.mode = 'road';
          this.game.beginRoad(g, false);
          this.clearHover();
        }
      }
    } else if (this.game.waterBrushActive && !this.photo) {
      if (e.button === 2) {
        const g = this.groundAt(e.clientX, e.clientY, true);
        if (g && this.game.hasWaterAt(g.x, g.z)) {
          p.mode = 'water';
          this.game.beginWater(g, true);
          this.clearHover();
        } else {
          p.mode = 'rotate';
        }
      } else if (e.button === 0 && !p.touch) {
        const g = this.groundAt(e.clientX, e.clientY, true);
        if (g) {
          p.mode = 'water';
          this.game.beginWater(g, false);
          this.clearHover();
        }
      }
    } else if (this.game.flowerBrushActive && !this.photo) {
      if (e.button === 2) {
        const g = this.groundAt(e.clientX, e.clientY, true);
        if (g && this.game.hasMeadowAt(g.x, g.z)) {
          p.mode = 'flower';
          this.game.beginFlowerBrush(g, true);
          this.clearHover();
        } else {
          p.mode = 'rotate';
        }
      } else if (e.button === 0 && !p.touch) {
        const g = this.groundAt(e.clientX, e.clientY, true);
        if (g) {
          p.mode = 'flower';
          this.game.beginFlowerBrush(g, false);
          this.clearHover();
        }
      }
    } else if (this.game.forestBrushActive && !this.photo) {
      if (e.button === 2) {
        const g = this.groundAt(e.clientX, e.clientY, true);
        if (g && this.game.hasForestTreeAt(g.x, g.z)) {
          p.mode = 'forest';
          this.game.beginForestBrush(g, true);
          this.clearHover();
        } else {
          p.mode = 'rotate';
        }
      } else if (e.button === 0 && !p.touch) {
        const g = this.groundAt(e.clientX, e.clientY, true);
        if (g) {
          p.mode = 'forest';
          this.game.beginForestBrush(g, false);
          this.clearHover();
        }
      }
    } else if (e.button === 2) {
      p.mode = 'rotate';
    } else if (!this.photo) {
      p.entity = this.pick(e.clientX, e.clientY);
    }
    this.press = p;
  };

  private onMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.gesture) {
        this.updateGesture();
        return;
      }
    }
    const p = this.press;
    if (!p || p.id !== e.pointerId) {
      // 鼠标悬停：只在画布上才更新预览
      if (e.pointerType === 'mouse' && e.target === this.dom) {
        this.hover = { x: e.clientX, y: e.clientY };
        this.hoverDirty = true;
      }
      return;
    }
    // 防卡死：若鼠标按键已在窗口外松开，自动结束残留的按住状态
    if (!p.touch && e.buttons === 0) {
      this.cancelPress();
      return;
    }
    const now = performance.now() / 1000;
    const dt = now - p.tLast;
    const fx = e.clientX - p.x;
    const fy = e.clientY - p.y;
    if (Math.abs(fx) + Math.abs(fy) > 0.5) p.stillSince = now;
    p.x = e.clientX;
    p.y = e.clientY;
    p.tLast = now;
    if (p.mode === 'press') {
      const moved = Math.hypot(p.x - p.x0, p.y - p.y0);
      if (moved < (p.touch ? 10 : 5)) return;
      const tool = this.game.tool;
      if (tool === 'land' && !this.photo) {
        const g0 = this.groundAt(p.x0, p.y0, true);
        if (g0) {
          p.mode = 'land';
          this.game.beginLand(g0, p.touch && now - p.t0 > 0.35);
          this.clearHover();
        }
      } else if (tool === 'road' && !this.photo) {
        const g0 = this.groundAt(p.x0, p.y0, true);
        if (g0) {
          p.mode = 'road';
          this.game.beginRoad(g0, p.touch && now - p.t0 > 0.35);
          this.clearHover();
        }
      } else if (this.game.waterBrushActive && !this.photo) {
        const g0 = this.groundAt(p.x0, p.y0, true);
        if (g0) {
          p.mode = 'water';
          this.game.beginWater(g0, p.touch && now - p.t0 > 0.35);
          this.clearHover();
        }
      } else if (this.game.flowerBrushActive && !this.photo) {
        const g0 = this.groundAt(p.x0, p.y0, true);
        if (g0) {
          p.mode = 'flower';
          this.game.beginFlowerBrush(g0, p.touch && now - p.t0 > 0.35);
          this.clearHover();
        }
      } else if (this.game.forestBrushActive && !this.photo) {
        const g0 = this.groundAt(p.x0, p.y0, true);
        if (g0) {
          p.mode = 'forest';
          this.game.beginForestBrush(g0, p.touch && now - p.t0 > 0.35);
          this.clearHover();
        }
      } else if (tool === 'block' && !this.photo && p.button === 0 && !p.touch) {
        const v0 = this.pickBlock(p.x0, p.y0);
        const g0 = this.groundAt(p.x0, p.y0, true);
        if (v0 >= 0 || (g0 && this.game.isLandAt(g0.x, g0.z))) {
          p.mode = 'block';
          this.game.blocks.beginSweep(g0, v0);
          this.clearHover();
        } else {
          p.mode = 'pan';
          this.rig.beginPan(p.x0, p.y0);
          this.clearHover();
        }
      } else {
        const canDrag =
          p.entity &&
          tool !== 'delete' &&
          tool !== 'land' &&
          tool !== 'road' &&
          tool !== 'block' &&
          tool !== 'landmark' &&
          !this.game.waterBrushActive &&
          !this.game.flowerBrushActive &&
          !this.game.forestBrushActive &&
          (!p.touch || p.entity === this.game.selected);
        if (canDrag && p.entity) {
          const grab = this.groundAt(p.x0, p.y0, p.entity.kind === 'pond') ?? new THREE.Vector3(p.entity.state.x, 0, p.entity.state.z);
          p.mode = 'drag';
          this.game.beginDrag(p.entity, grab);
          this.dom.style.cursor = 'grabbing';
          this.clearHover();
        } else {
          p.mode = 'pan';
          this.rig.beginPan(p.x0, p.y0);
          this.clearHover();
        }
      }
    }
    if (p.mode === 'land') {
      const g = this.groundAt(p.x, p.y, true);
      if (g) this.game.dragLand(g);
    } else if (p.mode === 'road') {
      const g = this.groundAt(p.x, p.y, true);
      if (g) this.game.dragRoad(g);
    } else if (p.mode === 'water') {
      const g = this.groundAt(p.x, p.y, true);
      if (g) this.game.dragWater(g);
    } else if (p.mode === 'flower') {
      const g = this.groundAt(p.x, p.y, true);
      if (g) this.game.dragFlowerBrush(g);
    } else if (p.mode === 'forest') {
      const g = this.groundAt(p.x, p.y, true);
      if (g) this.game.dragForestBrush(g);
    } else if (p.mode === 'block') {
      const v = this.pickBlock(p.x, p.y);
      const g = this.groundAt(p.x, p.y, true);
      this.game.blocks.dragSweep(g, v);
    } else if (p.mode === 'drag') {
      const g = this.groundAt(p.x, p.y, p.entity?.kind === 'pond');
      if (g) this.game.dragTo(g);
    } else if (p.mode === 'pan') {
      this.rig.dragPan(p.x, p.y, dt);
    } else if (p.mode === 'rotate') {
      this.rig.rotate(-fx * 0.0065, fy * 0.0045);
    }
  };

  private onUp = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      this.touches.delete(e.pointerId);
      if (this.gesture) {
        if (this.touches.size < 2) this.gesture = null;
        return;
      }
    }
    const p = this.press;
    if (!p || p.id !== e.pointerId) return;
    this.press = null;
    try {
      this.dom.releasePointerCapture?.(e.pointerId);
    } catch {
      // 同上
    }
    const now = performance.now() / 1000;
    if (p.mode === 'land') {
      this.game.endLand(e.type === 'pointercancel');
    } else if (p.mode === 'road') {
      this.game.endRoad(e.type === 'pointercancel');
    } else if (p.mode === 'water') {
      this.game.endWater(e.type === 'pointercancel');
    } else if (p.mode === 'flower') {
      this.game.endFlowerBrush(e.type === 'pointercancel');
    } else if (p.mode === 'forest') {
      this.game.endForestBrush(e.type === 'pointercancel');
    } else if (p.mode === 'block') {
      this.game.blocks.endSweep();
    } else if (p.mode === 'drag') {
      this.game.endDrag(e.type === 'pointercancel');
      this.dom.style.cursor = '';
    } else if (p.mode === 'pan') {
      this.rig.endPan(now - p.stillSince);
    } else if (p.mode === 'rotate') {
      // 右键单击：房块工具下拆掉一层；其它时候放下工具 / 取消选中
      if (Math.hypot(p.x - p.x0, p.y - p.y0) < 4) {
        if ((this.game.tool === 'block' || this.game.tool === 'landmark') && !this.photo) {
          const v = this.pickBlock(p.x, p.y);
          if (v >= 0) this.game.blocks.remove(v);
          else this.back();
          this.hoverDirty = true;
        } else this.back();
      }
    } else if (e.type !== 'pointercancel') {
      this.click(p);
    }
    if (e.pointerType === 'mouse') {
      this.hover = { x: e.clientX, y: e.clientY };
      this.hoverDirty = true;
    }
  };

  private cancelPress(): void {
    const p = this.press;
    if (!p) return;
    if (p.mode === 'land') this.game.endLand(true);
    if (p.mode === 'road') this.game.endRoad(true);
    if (p.mode === 'water') this.game.endWater(true);
    if (p.mode === 'flower') this.game.endFlowerBrush(true);
    if (p.mode === 'forest') this.game.endForestBrush(true);
    if (p.mode === 'block') this.game.blocks.endSweep();
    if (p.mode === 'drag') this.game.endDrag(true);
    if (p.mode === 'pan') this.rig.endPan(1);
    this.press = null;
  }

  private click(p: Press): void {
    if (this.photo) return;
    const tool = this.game.tool;
    if (tool === 'block' || (tool === 'landmark' && !this.game.landmarkEntityActive)) {
      // 触屏长按 = 拆；点一下 = 加（建筑可逐层叠高，地标一键落成）
      const v = this.pickBlock(p.x, p.y);
      if (p.touch && performance.now() / 1000 - p.t0 > LONG_PRESS) {
        if (v >= 0) this.game.blocks.remove(v);
        return;
      }
      this.game.blocks.add(v >= 0 ? null : this.groundAt(p.x, p.y, true), v);
      // 鼠标没动也要马上显示下一层的预览
      this.hoverDirty = true;
      return;
    }
    const ent = this.pick(p.x, p.y);
    if (tool === 'delete') {
      if (ent) this.game.deleteEntity(ent);
      else {
        const v = this.pickBlock(p.x, p.y);
        if (v >= 0) this.game.blocks.remove(v);
        else {
          const g = this.groundAt(p.x, p.y, true);
          if (!g || !this.game.roads.removeAt(g)) this.game.select(null);
        }
      }
      return;
    }
    if (tool === 'land') {
      const g = this.groundAt(p.x, p.y, true);
      if (g) {
        this.game.beginLand(g, p.touch && performance.now() / 1000 - p.t0 > LONG_PRESS);
        this.game.endLand();
      }
      return;
    }
    if (tool === 'road') {
      const g = this.groundAt(p.x, p.y, true);
      if (g) {
        this.game.beginRoad(g, p.touch && performance.now() / 1000 - p.t0 > LONG_PRESS);
        this.game.endRoad();
      }
      return;
    }
    if (this.game.waterBrushActive) {
      const g = this.groundAt(p.x, p.y, true);
      if (g) {
        this.game.beginWater(g, p.touch && performance.now() / 1000 - p.t0 > LONG_PRESS);
        this.game.endWater();
      }
      return;
    }
    if (this.game.flowerBrushActive) {
      const g = this.groundAt(p.x, p.y, true);
      if (g) {
        this.game.beginFlowerBrush(g, p.touch && performance.now() / 1000 - p.t0 > LONG_PRESS);
        this.game.endFlowerBrush();
      }
      return;
    }
    if (this.game.forestBrushActive) {
      const g = this.groundAt(p.x, p.y, true);
      if (g) {
        this.game.beginForestBrush(g, p.touch && performance.now() / 1000 - p.t0 > LONG_PRESS);
        this.game.endForestBrush();
      }
      return;
    }
    if (this.game.relocating) {
      const g = this.groundAt(p.x, p.y, this.game.relocating.kind === 'pond');
      if (g) this.game.relocateSelectedTo(g);
      return;
    }
    if (tool === 'select' && this.game.pokeLife(this.rayAt(p.x, p.y))) {
      return;
    }
    if (ent) {
      this.game.select(ent);
      return;
    }
    if (PLACE_TOOLS.includes(tool) || this.game.landmarkEntityActive) {
      const g = this.groundAt(p.x, p.y, tool === 'pond');
      if (g) this.game.place(g);
      return;
    }
    this.game.select(null);
  }

  /** Esc / 右键：先放下拖着的，再取消选中，再收起工具 */
  back(): void {
    if (this.game.land.active) return this.game.endLand(true);
    if (this.game.roads.active) return this.game.endRoad(true);
    if (this.game.waterBrush.active) return this.game.endWater(true);
    if (this.game.flowerBrush.active) return this.game.endFlowerBrush(true);
    if (this.game.forestBrush.active) return this.game.endForestBrush(true);
    if (this.game.relocating) return this.game.cancelRelocate();
    if (this.game.dragging) return this.game.endDrag(true);
    if (this.game.selected) return this.game.select(null);
    if (this.game.tool !== 'select') this.onTool('select');
  }

  // ---------------------------------------------------------------------------
  // 双指
  // ---------------------------------------------------------------------------
  private twoFingers(): { d: number; a: number; mx: number; my: number } {
    const [a, b] = [...this.touches.values()];
    return { d: Math.hypot(b.x - a.x, b.y - a.y), a: Math.atan2(b.y - a.y, b.x - a.x), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }

  private startGesture(): void {
    this.gesture = this.twoFingers();
    this.clearHover();
  }

  private updateGesture(): void {
    const g = this.gesture!;
    const n = this.twoFingers();
    if (n.d > 1 && g.d > 1) this.rig.zoomAt(n.mx, n.my, g.d / n.d);
    let da = n.a - g.a;
    if (da > Math.PI) da -= Math.PI * 2;
    if (da < -Math.PI) da += Math.PI * 2;
    this.rig.rotate(-da, (n.my - g.my) * 0.004);
    this.gesture = n;
  }

  // ---------------------------------------------------------------------------
  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.rig.stopIntro();
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    const dy = THREE.MathUtils.clamp(e.deltaY * unit, -240, 240);
    this.rig.zoomAt(e.clientX, e.clientY, Math.exp(dy * 0.0011));
  };

  private onKey = (e: KeyboardEvent): void => {
    const target = e.target;
    if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, [contenteditable="true"]'))) return;
    if ([...document.querySelectorAll<HTMLElement>('.mt-modal-backdrop:not(.hidden)')].some((modal) => modal.getClientRects().length > 0)) return;
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) {
      // 镜头浏览控制（拍照模式与拜访他人浮岛时依然可用）
      const pan: Record<string, [number, number]> = {
        w: [0, -1],
        arrowup: [0, -1],
        s: [0, 1],
        arrowdown: [0, 1],
        a: [-1, 0],
        arrowleft: [-1, 0],
        d: [1, 0],
        arrowright: [1, 0],
      };
      if (pan[k]) {
        e.preventDefault();
        this.rig.stopIntro();
        this.rig.nudge(pan[k][0] * 2.2, pan[k][1] * 2.2);
        return;
      }
      if (k === 'q') {
        this.rig.stopIntro();
        this.rig.rotate(0.12, 0);
        return;
      }
      if (k === 'e') {
        this.rig.stopIntro();
        this.rig.rotate(-0.12, 0);
        return;
      }
      if (k === '=' || k === '+') {
        this.rig.stopIntro();
        this.rig.zoomAt(innerWidth / 2, innerHeight / 2, 0.85);
        return;
      }
      if (k === '-' || k === '_') {
        this.rig.stopIntro();
        this.rig.zoomAt(innerWidth / 2, innerHeight / 2, 1.18);
        return;
      }
    }
    if (this.photo) return;
    if (mod && k === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.game.redo();
      else this.game.undo();
      return;
    }
    if (mod && k === 'y') {
      e.preventDefault();
      this.game.redo();
      return;
    }
    if (mod) return;
    if (k === 'escape') return this.back();
    if (k === 'r') return this.game.rotateKey(e.shiftKey ? -1 : 1);
    if (k === 'delete' || k === 'backspace') return this.game.deleteEntity();
    // Shift + 数字：小路工具下切路种，其余情况切房块颜色（按键码判断，不受 Shift 改变字符的影响）
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (e.shiftKey && digit) {
      const i = Number(digit[1]) - 1;
      if (this.game.tool === 'road') {
        if (i < 7) this.onRoadStyle(i);
      } else if (i < 7) {
        if (this.game.tool !== 'block') this.onTool('block');
        this.onColor(i);
      }
      return;
    }
    const n = Number(e.key);
    if (n >= 1 && n <= TOOL_KEYS.length) return this.onTool(TOOL_KEYS[n - 1]);
  };

  // ---------------------------------------------------------------------------
  private clearHover(): void {
    this.hover = null;
    this.hoverDirty = false;
    this.game.hoverPlace(null);
    this.game.hoverEntity(null);
    this.game.blocks.hideHover();
    this.game.hoverRoad(null);
    this.game.hoverWater(null);
    this.game.hoverFlowerBrush(null);
    this.game.hoverForestBrush(null);
    if (this.game.tool === 'land') this.game.hoverLand(null);
  }

  /** 每帧最多处理一次悬停（预览物件、提示环） */
  update(): void {
    if (!this.hoverDirty || !this.hover || this.press || this.photo) return;
    this.hoverDirty = false;
    const { x, y } = this.hover;
    const tool = this.game.tool;
    if (tool === 'block' || (tool === 'landmark' && !this.game.landmarkEntityActive)) {
      const v = this.pickBlock(x, y);
      this.game.blocks.hoverAt(v >= 0 ? null : this.groundAt(x, y, true), v);
      this.dom.style.cursor = '';
      return;
    }
    if (tool === 'road') {
      this.game.hoverRoad(this.groundAt(x, y, true));
      this.dom.style.cursor = '';
      return;
    }
    if (this.game.waterBrushActive) {
      this.game.hoverWater(this.groundAt(x, y, true));
      this.dom.style.cursor = '';
      return;
    }
    if (this.game.flowerBrushActive) {
      this.game.hoverFlowerBrush(this.groundAt(x, y, true));
      this.dom.style.cursor = '';
      return;
    }
    if (this.game.forestBrushActive) {
      this.game.hoverForestBrush(this.groundAt(x, y, true));
      this.dom.style.cursor = '';
      return;
    }
    if (tool === 'delete') {
      const ent = this.pick(x, y);
      const v = ent ? -1 : this.pickBlock(x, y);
      this.game.hoverEntity(ent);
      let onRoad = false;
      if (v >= 0) {
        this.game.blocks.hoverAt(null, v, true);
        this.game.hoverRoad(null);
      } else {
        this.game.blocks.hideHover();
        const g = ent ? null : this.groundAt(x, y, true);
        onRoad = !!g && this.game.hasRoadAt(g.x, g.z);
        this.game.hoverRoad(onRoad ? g : null, true);
      }
      this.dom.style.cursor = ent || v >= 0 || onRoad ? 'pointer' : '';
      return;
    }
    const ent = tool === 'land' ? null : this.pick(x, y);
    if (tool === 'land') {
      this.game.hoverLand(this.groundAt(x, y, true));
      this.dom.style.cursor = '';
      return;
    }
    this.game.hoverEntity(ent);
    if (PLACE_TOOLS.includes(tool) || this.game.landmarkEntityActive) {
      this.game.hoverPlace(ent ? null : this.groundAt(x, y, tool === 'pond'));
      this.dom.style.cursor = ent ? 'pointer' : '';
    } else {
      this.dom.style.cursor = ent ? 'grab' : '';
    }
  }

  /** 镜头移动后，悬停预览也要跟着更新 */
  touchHover(): void {
    if (this.hover) this.hoverDirty = true;
  }
}
