import * as THREE from 'three';
import { heightAt } from '../world/terrain';

// ---------------------------------------------------------------------------
// 镜头：像看一张桌上的微缩模型。拖动地面平移（手指按住的那一点跟着手走）、
// 滚轮/双指朝着指向的地方缩放、右键或双指旋转。所有变化都平滑跟随，松手还有一点惯性。
// ---------------------------------------------------------------------------

const D2R = Math.PI / 180;

export class CameraRig {
  readonly target = new THREE.Vector3(0.5, 1.4, 0.5);
  yaw = 0;
  pitch = 0.4;
  dist = 56;
  private goal = { target: new THREE.Vector3(0.5, 1.4, 0.5), yaw: 0, pitch: 0.4, dist: 56 };
  private vel = new THREE.Vector2();
  private anchor = new THREE.Vector3();
  private panning = false;
  private probe = new THREE.PerspectiveCamera();
  private ray = new THREE.Raycaster();
  private intro: { t: number; dur: number; from: { yaw: number; pitch: number; dist: number }; to: { yaw: number; pitch: number; dist: number } } | null = null;
  minDist = 7;
  maxDist = 120;
  minPitch = 6 * D2R;
  maxPitch = 82 * D2R;
  /** 镜头看点允许去的范围（陆地范围外加一圈海） */
  bounds = { x0: -40, z0: -40, x1: 40, z1: 40 };
  autoRotate = false;
  autoRotateSpeed = 0.0367;
  /** 用户一碰就打断开场 */
  onUserInput: () => void = () => {};

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    readonly dom: HTMLElement,
  ) {
    this.probe.copy(camera);
  }

  /** 由机位与看点设定（瞬间） */
  setView(pos: THREE.Vector3Like, target: THREE.Vector3Like): void {
    this.intro = null;
    this.goal.target.set(target.x, target.y, target.z);
    const off = new THREE.Vector3(pos.x - target.x, pos.y - target.y, pos.z - target.z);
    const d = off.length();
    this.goal.dist = d;
    this.goal.yaw = Math.atan2(off.x, off.z);
    this.goal.pitch = Math.asin(THREE.MathUtils.clamp(off.y / d, -1, 1));
    this.snap();
  }

  /** 平滑飞到某个看点并拉近特写（啾啾动态定位用） */
  focusAt(x: number, y: number, z: number, dist = 16): void {
    this.stopIntro();
    this.vel.set(0, 0);
    this.goal.target.set(
      THREE.MathUtils.clamp(x, this.bounds.x0, this.bounds.x1),
      Math.max(0.6, y),
      THREE.MathUtils.clamp(z, this.bounds.z0, this.bounds.z1),
    );
    this.goal.dist = THREE.MathUtils.clamp(Math.min(this.goal.dist, dist), this.minDist + 2, this.maxDist);
  }

  /** 当前状态直接对齐目标（没有缓动） */
  snap(): void {
    this.target.copy(this.goal.target);
    this.yaw = this.goal.yaw;
    this.pitch = this.goal.pitch;
    this.dist = this.goal.dist;
    this.vel.set(0, 0);
    this.apply(this.camera, this.target, this.yaw, this.pitch, this.dist);
  }

  /** 开场：从远处绕半圈缓缓推近 */
  playIntro(dur = 4.2): void {
    const to = { yaw: this.goal.yaw, pitch: this.goal.pitch, dist: this.goal.dist };
    const from = { yaw: to.yaw - 0.55, pitch: Math.min(this.maxPitch, to.pitch * 1.12 + 0.04), dist: to.dist * 1.35 };
    this.intro = { t: 0, dur, from, to };
    this.yaw = from.yaw;
    this.pitch = from.pitch;
    this.dist = from.dist;
    this.goal.yaw = from.yaw;
    this.goal.pitch = from.pitch;
    this.goal.dist = from.dist;
  }

  get introActive(): boolean {
    return this.intro !== null;
  }

  stopIntro(): void {
    if (!this.intro) return;
    this.intro = null;
    this.goal.yaw = this.yaw;
    this.goal.pitch = this.pitch;
    this.goal.dist = this.dist;
  }

  private apply(cam: THREE.PerspectiveCamera, target: THREE.Vector3, yaw: number, pitch: number, dist: number): void {
    const cp = Math.cos(pitch);
    cam.position.set(target.x + Math.sin(yaw) * cp * dist, target.y + Math.sin(pitch) * dist, target.z + Math.cos(yaw) * cp * dist);
    cam.lookAt(target);
    cam.updateMatrixWorld();
  }

  /** 以目标状态摆一台探测镜头：平移、缩放的锚点都用它算，手感是 1:1 的 */
  private goalCamera(): THREE.PerspectiveCamera {
    const p = this.probe;
    p.fov = this.camera.fov;
    p.aspect = this.camera.aspect;
    p.near = this.camera.near;
    p.far = this.camera.far;
    p.updateProjectionMatrix();
    this.apply(p, this.goal.target, this.goal.yaw, this.goal.pitch, this.goal.dist);
    return p;
  }

  private ndc(cx: number, cy: number): THREE.Vector2 {
    const r = this.dom.getBoundingClientRect();
    return new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  }

  /** 屏幕点射到水平面 y=h 上 */
  private planeHit(cam: THREE.Camera, cx: number, cy: number, h: number): THREE.Vector3 | null {
    this.ray.setFromCamera(this.ndc(cx, cy), cam);
    const o = this.ray.ray.origin;
    const d = this.ray.ray.direction;
    if (Math.abs(d.y) < 1e-4) return null;
    const t = (h - o.y) / d.y;
    if (t < 0) return null;
    return o.clone().addScaledVector(d, Math.min(t, 600));
  }

  beginPan(cx: number, cy: number): void {
    this.interrupt();
    const hit = this.planeHit(this.goalCamera(), cx, cy, this.goal.target.y);
    this.panning = !!hit;
    if (hit) this.anchor.copy(hit);
    this.vel.set(0, 0);
  }

  dragPan(cx: number, cy: number, dt: number): void {
    if (!this.panning) return;
    const hit = this.planeHit(this.goalCamera(), cx, cy, this.goal.target.y);
    if (!hit) return;
    const dx = this.anchor.x - hit.x;
    const dz = this.anchor.z - hit.z;
    this.goal.target.x += dx;
    this.goal.target.z += dz;
    this.clampTarget();
    if (dt > 0) {
      const k = Math.min(1, dt * 18);
      this.vel.x += (dx / dt - this.vel.x) * k;
      this.vel.y += (dz / dt - this.vel.y) * k;
    }
  }

  endPan(stillFor = 0): void {
    this.panning = false;
    // 停住一会儿再松手就不滑了
    if (stillFor > 0.08) this.vel.set(0, 0);
    const sp = this.vel.length();
    const cap = this.goal.dist * 1.6;
    if (sp > cap) this.vel.multiplyScalar(cap / sp);
  }

  /** 平移一段世界距离（键盘） */
  nudge(dx: number, dz: number): void {
    this.interrupt();
    const c = Math.cos(this.goal.yaw);
    const s = Math.sin(this.goal.yaw);
    const k = this.goal.dist * 0.02;
    this.goal.target.x += (dx * c + dz * s) * k;
    this.goal.target.z += (-dx * s + dz * c) * k;
    this.clampTarget();
  }

  rotate(dYaw: number, dPitch: number): void {
    this.interrupt();
    this.goal.yaw += dYaw;
    this.goal.pitch = THREE.MathUtils.clamp(this.goal.pitch + dPitch, this.minPitch, this.maxPitch);
  }

  /** 朝屏幕上某一点缩放：那一点保持在手指/光标下 */
  zoomAt(cx: number, cy: number, factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    this.interrupt();
    const cam = this.goalCamera();
    const before = this.planeHit(cam, cx, cy, this.goal.target.y);
    const cur = Number.isFinite(this.goal.dist) && this.goal.dist > 0 ? this.goal.dist : 32;
    const nd = THREE.MathUtils.clamp(cur * factor, this.minDist, this.maxDist);
    const k = nd / cur;
    this.goal.dist = nd;
    if (before && Number.isFinite(before.x) && Number.isFinite(before.z)) {
      this.goal.target.x = before.x + (this.goal.target.x - before.x) * k;
      this.goal.target.z = before.z + (this.goal.target.z - before.z) * k;
      this.clampTarget();
    }
  }

  private clampTarget(): void {
    const t = this.goal.target;
    const b = this.bounds;
    t.x = THREE.MathUtils.clamp(t.x, b.x0, b.x1);
    t.z = THREE.MathUtils.clamp(t.z, b.z0, b.z1);
  }

  private interrupt(): void {
    if (this.intro) this.stopIntro();
    this.onUserInput();
  }

  update(dt: number): void {
    if (this.intro) {
      const it = this.intro;
      it.t = Math.min(1, it.t + dt / it.dur);
      const k = it.t < 0.5 ? 4 * it.t ** 3 : 1 - (-2 * it.t + 2) ** 3 / 2;
      this.yaw = this.goal.yaw = it.from.yaw + (it.to.yaw - it.from.yaw) * k;
      this.pitch = this.goal.pitch = it.from.pitch + (it.to.pitch - it.from.pitch) * k;
      this.dist = this.goal.dist = it.from.dist + (it.to.dist - it.from.dist) * k;
      if (it.t >= 1) this.intro = null;
    } else {
      if (this.autoRotate) this.goal.yaw += this.autoRotateSpeed * dt;
      // 惯性滑行
      if (!this.panning && this.vel.lengthSq() > 1e-4) {
        this.goal.target.x += this.vel.x * dt;
        this.goal.target.z += this.vel.y * dt;
        this.vel.multiplyScalar(Math.exp(-dt * 4.5));
        this.clampTarget();
      }
      const kp = 1 - Math.exp(-dt * 16);
      const kr = 1 - Math.exp(-dt * 12);
      const kz = 1 - Math.exp(-dt * 11);
      this.target.lerp(this.goal.target, kp);
      this.yaw += (this.goal.yaw - this.yaw) * kr;
      this.pitch += (this.goal.pitch - this.pitch) * kr;
      this.dist = Math.exp(Math.log(this.dist) + (Math.log(this.goal.dist) - Math.log(this.dist)) * kz);
    }
    this.apply(this.camera, this.target, this.yaw, this.pitch, this.dist);
    // 低机位时别钻进山坡里
    const p = this.camera.position;
    const ground = heightAt(p.x, p.z) + 0.7;
    if (p.y < ground) {
      p.y = ground;
      this.camera.lookAt(this.target);
      this.camera.updateMatrixWorld();
    }
  }
}
