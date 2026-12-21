import * as THREE from 'three';
import { cyl, rbox, sphere, T } from '../core/geo';
import { Rng } from '../core/rng';
import { noise } from '../core/noise';
import { P } from '../core/palette';
import { M } from '../render/materials';
import { Kit } from '../build/kit';
import { flowerKindGeometry, type FlowerKind } from '../nature/grass';
import { GRID, land } from './land';
import { heightAt } from './terrain';
import { pathDistance } from './layout';
import { lightPool } from '../game/entities';

// ---------------------------------------------------------------------------
// 漫山花海渲染与空间魔法（普罗旺斯薰衣草 / 向阳向日葵 / 粉黛乱子草 / 彩虹郁金香 / 白雏菊草甸）：
//   1. 跨格柔边融合撒播 + 全岛合批 InstancedMesh（随风起伏、零方格接缝、自动避让道路与水面）
//   2. 空间魔法·招蜂引蝶：连片花海（≥ 2 格）自动引来成群翩翩起舞的彩色 3D 小蝴蝶
//   3. 空间魔法·花海风车小景：大花海（≥ 4 格）自动长出随风轻转的童话马卡龙小风车标与夜间柔光
// ---------------------------------------------------------------------------

interface MeadowButterfly {
  root: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  baseY: number;
  phase: number;
  speed: number;
  flapSpeed: number;
}

interface MeadowPinwheel {
  blades: THREE.Group;
  speed: number;
  phase: number;
}

const SHARED_GEO = new Map<FlowerKind, THREE.BufferGeometry>();
function getFlowerGeo(kind: FlowerKind): THREE.BufferGeometry {
  let g = SHARED_GEO.get(kind);
  if (!g) {
    g = flowerKindGeometry(kind);
    SHARED_GEO.set(kind, g);
  }
  return g;
}

function makeButterfly(color: string): { root: THREE.Group; leftWing: THREE.Mesh; rightWing: THREE.Mesh } {
  const root = new THREE.Group();
  const wingGeo = new THREE.CircleGeometry(0.095, 7);
  wingGeo.rotateX(-Math.PI / 2);
  wingGeo.scale(1.15, 1, 0.85);
  const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
  const leftWing = new THREE.Mesh(wingGeo, mat);
  leftWing.position.x = -0.05;
  const rightWing = new THREE.Mesh(wingGeo, mat);
  rightWing.position.x = 0.05;
  root.add(leftWing, rightWing);
  return { root, leftWing, rightWing };
}

function makePinwheel(x: number, y: number, z: number, rng: Rng): { group: THREE.Group; blades: THREE.Group } {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  const kit = new Kit();
  // 白木小花桩 + 小木牌
  kit.wood.add(cyl(0.045, 0.055, 1.45, 7), { m: T(0, 0.72, 0), color: '#f4ece0' });
  kit.wood.add(rbox(0.46, 0.24, 0.05, 0.015), { m: T(0.16, 0.92, 0.04, 0, 0.12, -0.06), color: '#e2c598' });
  const postGroup = kit.build('meadow-post');
  group.add(postGroup);

  // 随风旋转的 4 叶马卡龙彩色风车
  const blades = new THREE.Group();
  blades.position.set(0, 1.44, 0.07);
  const cols = rng.chance(0.5) ? ['#f7a3be', '#ffe282', '#9cd4f5', '#fff8ee'] : ['#c2a6f0', '#ffbe94', '#a4ddb8', '#fff8ee'];
  const bladeGeo = rbox(0.09, 0.28, 0.018, 0.01);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const bm = new THREE.Mesh(bladeGeo, new THREE.MeshLambertMaterial({ color: cols[i] }));
    bm.position.set(Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0);
    bm.rotation.z = a - Math.PI / 2 + 0.18;
    bm.castShadow = true;
    blades.add(bm);
  }
  const hub = new THREE.Mesh(sphere(0.05, 7, 6), new THREE.MeshLambertMaterial({ color: '#ffd468' }));
  hub.position.z = 0.015;
  blades.add(hub);
  group.add(blades);
  return { group, blades };
}

export class MeadowRenderer {
  readonly group = new THREE.Group();
  private butterflies: MeadowButterfly[] = [];
  private pinwheels: MeadowPinwheel[] = [];

  constructor(private hasHouse: (v: number) => boolean) {
    this.group.name = 'flower-meadows';
  }

  private clear(): void {
    this.butterflies = [];
    this.pinwheels = [];
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const isSharedFlower = [...SHARED_GEO.values()].includes(m.geometry);
      if (!isSharedFlower && !m.userData.sharedGeo) m.geometry.dispose();
      if (m.material !== M.flower && m.name === 'light-pool') (m.material as THREE.Material).dispose();
    });
    this.group.clear();
  }

  rebuild(): void {
    this.clear();
    if (!land.meadow.size) return;

    const buckets = new Map<FlowerKind, { mats: number[]; cols: number[] }>();
    const pushStem = (kind: FlowerKind, x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy: number, sz: number, col: THREE.Color) => {
      let b = buckets.get(kind);
      if (!b) {
        b = { mats: [], cols: [] };
        buckets.set(kind, b);
      }
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        new THREE.Vector3(sx, sy, sz),
      );
      b.mats.push(...m.elements);
      b.cols.push(col.r, col.g, col.b);
    };

    const tmpC = new THREE.Color();
    const tulipRibbonCols = ['#ff8fab', '#ffcf5c', '#ff6e76', '#ffb48a', '#fff6e8'];
    const lavenderCols = ['#9472d4', '#a98be3', '#7e5ec2', '#b99cf0', '#8b68cc'];
    const muhlyCols = ['#f4a1bc', '#f8bed2', '#e78cb0', '#ffd2e2', '#efa9c6'];
    const sunflowerCols = ['#ffd238', '#ffbd26', '#ffe05c', '#ffc930'];
    const daisyCols = ['#ffffff', '#fffaf0', '#fff1f5', '#f4f8ff'];

    for (const [v, kind] of land.meadow) {
      if (!land.has(v) || land.hasWater(v) || this.hasHouse(v)) continue;
      const c = GRID.cell(v);
      const rng = new Rng(((v * 2654435761) ^ 0x61c88647) >>> 0);
      const count = kind === 'sunflower' ? 30 : kind === 'muhly' ? 54 : kind === 'lavender' ? 58 : kind === 'tulip' ? 52 : 56;
      // 略大于单格半径（2.28m），与相邻花海格自然重叠晕染，彻底消除分块感！
      const maxR = 2.28;

      for (let i = 0; i < count; i++) {
        // 黄金角分布 + 柔和抖动，均匀又自然
        const u = Math.sqrt((i + rng.next()) / count);
        const ang = i * 2.399963 + rng.jitter(0.32);
        const r = u * maxR;
        const x = c.x + Math.cos(ang) * r;
        const z = c.z + Math.sin(ang) * r;

        const pv = GRID.at(x, z);
        if (pv < 0 || !land.has(pv) || land.hasWater(pv) || this.hasHouse(pv)) continue;
        // 若超出本格落在非花海格边缘：按距离柔和衰减，形成自然羽化花海边缘
        if (pv !== v && !land.hasMeadow(pv)) {
          if (r > 1.75 && rng.chance(0.55)) continue;
        }
        if (land.waterWeight(x, z) > 0.22) continue;
        if (pathDistance(x, z) < 0.16) continue;
        const y = heightAt(x, z);
        if (y < 0.45) continue;

        const leanX = rng.jitter(0.14);
        const leanZ = rng.jitter(0.14);
        const yaw = rng.range(0, Math.PI * 2);

        if (kind === 'lavender') {
          const sc = rng.range(1.25, 1.72);
          tmpC.set(rng.pick(lavenderCols)).offsetHSL(rng.jitter(0.015), rng.jitter(0.03), rng.jitter(0.03));
          pushStem('lavender', x, y - 0.02, z, leanX, yaw, leanZ, sc, sc * rng.range(0.9, 1.18), sc, tmpC);
          if (i % 7 === 0) {
            tmpC.set(rng.chance(0.5) ? '#fff9f2' : '#d5c0f7');
            pushStem('daisy', x + rng.jitter(0.14), y - 0.01, z + rng.jitter(0.14), leanX, yaw, leanZ, 0.9, 0.95, 0.9, tmpC);
          }
        } else if (kind === 'sunflower') {
          const sc = rng.range(1.08, 1.48);
          // 向日葵整体略朝向东南暖阳，自带轻微自然摆头
          const sunYaw = 0.65 + rng.jitter(0.45);
          tmpC.set(rng.pick(sunflowerCols)).offsetHSL(rng.jitter(0.01), 0, rng.jitter(0.025));
          pushStem('sunflower', x, y - 0.02, z, rng.jitter(0.08), sunYaw, rng.jitter(0.08), sc, sc * rng.range(0.88, 1.16), sc, tmpC);
          if (i % 2 === 0) {
            tmpC.set(rng.chance(0.65) ? '#ffe47a' : '#fff8e6');
            pushStem('cosmos', x + rng.jitter(0.24), y - 0.01, z + rng.jitter(0.24), leanX, yaw, leanZ, 0.95, 0.95, 0.95, tmpC);
          }
        } else if (kind === 'muhly') {
          const sc = rng.range(1.22, 1.68);
          tmpC.set(rng.pick(muhlyCols)).offsetHSL(rng.jitter(0.012), rng.jitter(0.02), rng.jitter(0.03));
          pushStem('muhly', x, y - 0.02, z, leanX * 1.2, yaw, leanZ * 1.2, sc, sc * rng.range(0.86, 1.18), sc, tmpC);
        } else if (kind === 'tulip') {
          // 彩虹郁金香：用世界空间平滑噪声织出莫奈/四季彩之丘色带花浪！
          const wave = noise.noise2(x * 0.16 + 4.2, z * 0.16 - 2.7) * 0.5 + 0.5;
          const ci = Math.min(tulipRibbonCols.length - 1, Math.floor(wave * tulipRibbonCols.length));
          const sc = rng.range(1.22, 1.62);
          tmpC.set(rng.chance(0.16) ? rng.pick(tulipRibbonCols) : tulipRibbonCols[ci]).offsetHSL(rng.jitter(0.01), 0, rng.jitter(0.025));
          pushStem('tulip', x, y - 0.015, z, leanX, yaw, leanZ, sc, sc * rng.range(0.9, 1.15), sc, tmpC);
        } else {
          // 白雏菊草甸：纯白雏菊 + 零星天空蓝波斯菊与奶黄花点
          const sc = rng.range(1.1, 1.48);
          const accent = rng.chance(0.14) ? '#98c4f6' : rng.chance(0.1) ? '#ffe278' : rng.pick(daisyCols);
          tmpC.set(accent).offsetHSL(rng.jitter(0.008), 0, rng.jitter(0.02));
          pushStem(i % 3 === 0 ? 'cosmos' : 'daisy', x, y - 0.015, z, leanX, yaw, leanZ, sc, sc * rng.range(0.9, 1.15), sc, tmpC);
        }
      }
    }

    // 合批提交每种花型的 InstancedMesh（性能极高！）
    for (const [fKind, b] of buckets) {
      const count = b.mats.length / 16;
      if (!count) continue;
      const mesh = new THREE.InstancedMesh(getFlowerGeo(fKind), M.flower, count);
      mesh.instanceMatrix.array.set(b.mats);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(b.cols), 3);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.name = `meadow-${fKind}`;
      this.group.add(mesh);
    }

    // 2. 空间魔法：连通花海招蜂引蝶 + 大花海自动生出马卡龙小风车标与夜间柔光
    this.spawnMeadowMagic();
  }

  private spawnMeadowMagic(): void {
    const visited = new Set<number>();
    const bCols = ['#fff8e6', '#ffd666', '#ffadc8', '#a5d8ff', '#d6b8ff'];

    for (const [startV] of land.meadow) {
      if (visited.has(startV) || !land.has(startV) || land.hasWater(startV)) continue;
      const comp: number[] = [];
      const queue = [startV];
      visited.add(startV);
      while (queue.length) {
        const u = queue.shift()!;
        comp.push(u);
        for (const w of GRID.cell(u).nbr) {
          if (w < 0 || visited.has(w) || !land.has(w) || !land.hasMeadow(w) || land.hasWater(w)) continue;
          visited.add(w);
          queue.push(w);
        }
      }

      if (comp.length < 2) continue;
      const rng = new Rng(startV ^ 0x3a9f);

      // 🦋 招蜂引蝶：每 2 格招来 1~2 只翩翩飞舞的小蝴蝶（每片最多 8 只）
      const bfCount = Math.min(8, Math.max(2, Math.floor(comp.length * 0.85)));
      for (let i = 0; i < bfCount; i++) {
        const u = comp[Math.floor((i / bfCount) * comp.length)];
        const c = GRID.cell(u);
        const bf = makeButterfly(rng.pick(bCols));
        this.group.add(bf.root);
        this.butterflies.push({
          root: bf.root,
          leftWing: bf.leftWing,
          rightWing: bf.rightWing,
          cx: c.x + rng.jitter(0.8),
          cz: c.z + rng.jitter(0.8),
          rx: rng.range(0.85, 1.75),
          rz: rng.range(0.85, 1.75),
          baseY: heightAt(c.x, c.z) + rng.range(0.75, 1.35),
          phase: rng.range(0, Math.PI * 2),
          speed: rng.range(0.45, 0.85),
          flapSpeed: rng.range(9.5, 14.5),
        });
      }

      // 🎐 大花海（≥ 4 格）自动长出童话马卡龙小风车标 + 夜间萤火柔光圈
      if (comp.length >= 4) {
        const centerV = comp[Math.floor(comp.length / 2)];
        const c = GRID.cell(centerV);
        if (pathDistance(c.x, c.z) > 0.6 && !this.hasHouse(centerV)) {
          const y = heightAt(c.x, c.z);
          const pw = makePinwheel(c.x, y, c.z, rng);
          this.group.add(pw.group);
          this.pinwheels.push({
            blades: pw.blades,
            speed: rng.range(1.6, 2.5),
            phase: rng.range(0, 6.28),
          });
          const lp = lightPool(P.flowerYellow, 0.95, 4.6);
          lp.position.set(c.x, y + 0.08, c.z);
          this.group.add(lp);
        }
      }
    }
  }

  update(_dt: number, time: number): void {
    for (const b of this.butterflies) {
      const t = time * b.speed + b.phase;
      const x = b.cx + Math.sin(t) * b.rx;
      const z = b.cz + Math.sin(t * 2) * 0.5 * b.rz;
      const dx = Math.cos(t) * b.rx;
      const dz = Math.cos(t * 2) * b.rz;
      const y = b.baseY + Math.sin(time * 2.2 + b.phase) * 0.18;
      b.root.position.set(x, y, z);
      b.root.rotation.y = Math.atan2(dx, dz);
      const flap = Math.sin(time * b.flapSpeed + b.phase) * 0.78;
      b.leftWing.rotation.z = flap;
      b.rightWing.rotation.z = -flap;
    }
    for (const pw of this.pinwheels) {
      pw.blades.rotation.z = -(time * pw.speed + pw.phase);
    }
  }
}
