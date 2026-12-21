import * as THREE from 'three';
import { cyl, rbox, sphere, T, vary } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { U } from '../render/materials';
import { Kit } from '../build/kit';
import { GRID, land, waterLevelForElev } from './land';
import { smoothstep } from '../core/noise';
import { heightAt } from './terrain';
import { makeWaterMaterial } from './water';
import type { DepthMap } from './depth';
import type { WorldHandles } from './world';
import { lightPool } from '../game/entities';

// ---------------------------------------------------------------------------
// 自由水系渲染与空间魔法（人工湖 / 石砌运河 / 秘境温泉）：
//   1. 按山丘层高与水种自动生成贴合地形雕刻的无缝水面（复用海面/池塘动态波纹着色器）
//   2. 按水种自动长出岸边生态：溪湖睡莲芦苇 / 运河奶油石护堤与石灯 / 温泉岩石竹筒引水与木桶
//   3. 空间魔法·飞瀑流泉：高处水系毗邻低处水系或海面时，自动涌出奔腾动画瀑布与飞溅水雾
//   4. 空间魔法·秘境温泉热气：温泉水面持续升起轻柔白色水汽
//   5. 空间魔法·湖大生灵：连片大人工湖自动吸引优雅白天鹅游曳、夜晚浮起暖金莲花河灯
// ---------------------------------------------------------------------------

const waterfallVert = /* glsl */ `
varying vec2 vUv;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const waterfallFrag = /* glsl */ `
uniform float uTime;
uniform float uNight;
varying vec2 vUv;
#include <fog_pars_fragment>

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  float t = uTime;
  // vUv.y: 0 = 顶缘, 1 = 池底
  vec2 flow1 = vec2(vUv.x * 7.0, vUv.y * 3.8 - t * 2.6);
  vec2 flow2 = vec2(vUv.x * 13.0 + 3.1, vUv.y * 6.5 - t * 3.9);
  float s1 = vnoise(flow1);
  float s2 = vnoise(flow2);
  float streak = smoothstep(0.36, 0.82, s1 * 0.65 + s2 * 0.35);

  // 顶部翻涌浪花与底部拍击白沫
  float topFoam = 1.0 - smoothstep(0.0, 0.16, vUv.y);
  float botFoam = smoothstep(0.76, 0.99, vUv.y);
  float edgeFade = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x));

  vec3 waterCol = vec3(0.56, 0.86, 0.88);
  vec3 foamCol = vec3(0.96, 0.99, 1.0);
  float foam = clamp(streak * 0.72 + topFoam * 0.85 + botFoam * 0.95, 0.0, 1.0);
  vec3 col = mix(waterCol, foamCol, foam);
  col *= mix(1.0, 0.42, uNight);

  float alpha = (0.68 + foam * 0.28) * edgeFade;
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(col, alpha);
  #include <fog_fragment>
}
`;

interface SteamPuff {
  mesh: THREE.Mesh;
  bx: number;
  by: number;
  bz: number;
  phase: number;
  speed: number;
  rise: number;
  baseScale: number;
  driftX: number;
  driftZ: number;
}

interface LakeSwan {
  group: THREE.Group;
  loop: [number, number][];
  y: number;
  t: number;
  speed: number;
  phase: number;
}

function buildMiniSwan(): THREE.Group {
  const g = new THREE.Group();
  const white = new THREE.MeshLambertMaterial({ color: '#fffcf7' });
  const beak = new THREE.MeshLambertMaterial({ color: '#f2954e' });
  const body = new THREE.Mesh(sphere(0.18, 9, 7), white);
  body.scale.set(0.85, 0.68, 1.25);
  body.position.set(0, 0.08, 0);
  const neck = new THREE.Mesh(cyl(0.042, 0.056, 0.24, 7), white);
  neck.position.set(0, 0.22, 0.14);
  neck.rotation.x = 0.22;
  const head = new THREE.Mesh(sphere(0.068, 8, 6), white);
  head.position.set(0, 0.34, 0.18);
  const bill = new THREE.Mesh(cyl(0.012, 0.032, 0.07, 6), beak);
  bill.rotation.x = Math.PI / 2;
  bill.position.set(0, 0.33, 0.24);
  const wingL = new THREE.Mesh(sphere(0.13, 8, 6), white);
  wingL.scale.set(0.32, 0.65, 1.15);
  wingL.position.set(-0.13, 0.12, -0.02);
  const wingR = wingL.clone();
  wingR.position.x = 0.13;
  g.add(body, neck, head, bill, wingL, wingR);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return g;
}

export class WaterwayRenderer {
  readonly group = new THREE.Group();
  private waterMats: THREE.ShaderMaterial[] = [];
  private waterfallMat: THREE.ShaderMaterial;
  private steamGeo = sphere(0.28, 7, 5);
  private steamMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.32, depthWrite: false });
  private puffs: SteamPuff[] = [];
  private swans: LakeSwan[] = [];

  constructor(
    private world: WorldHandles,
    private depth: DepthMap,
  ) {
    this.group.name = 'waterways';
    this.waterfallMat = new THREE.ShaderMaterial({
      vertexShader: waterfallVert,
      fragmentShader: waterfallFrag,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: U.uTime,
          uNight: U.uNight,
        },
      ]),
    });
    this.waterfallMat.uniforms.uTime = U.uTime;
    this.waterfallMat.uniforms.uNight = U.uNight;
  }

  private clear(): void {
    for (const m of this.waterMats) {
      this.world.removePondMaterial(m);
      m.dispose();
    }
    this.waterMats = [];
    this.puffs = [];
    this.swans = [];
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.geometry !== this.steamGeo && !m.userData.sharedGeo) m.geometry.dispose();
      if (m.material !== this.waterfallMat && m.material !== this.steamMat && m.name === 'light-pool') {
        (m.material as THREE.Material).dispose();
      }
    });
    this.group.clear();
  }

  /** 根据 land.water 重建全部自由水面、护岸细节、飞瀑流泉、温泉热气与游湖白天鹅 */
  rebuild(): void {
    this.clear();
    if (!land.water.size) return;

    // 1. 按山丘层高合并为「一整张无缝连续网格」（0.5m 规则共享顶点，彻底杜绝格边重叠亮线与温泉硬方界！）
    const tiers = new Map<number, { cells: number[]; x0: number; z0: number; x1: number; z1: number }>();
    for (const [v] of land.water) {
      if (!land.has(v)) continue;
      const elev = land.elevOf(v);
      const c = GRID.cell(v);
      let b = tiers.get(elev);
      if (!b) {
        b = { cells: [], x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
        tiers.set(elev, b);
      }
      b.cells.push(v);
      b.x0 = Math.min(b.x0, c.x0);
      b.z0 = Math.min(b.z0, c.z0);
      b.x1 = Math.max(b.x1, c.x1);
      b.z1 = Math.max(b.z1, c.z1);
    }

    const STEP = 0.5;
    for (const [elev, b] of tiers) {
      const level = waterLevelForElev(elev);
      const ix0 = Math.floor((b.x0 - 2.0) / STEP);
      const ix1 = Math.ceil((b.x1 + 2.0) / STEP);
      const iz0 = Math.floor((b.z0 - 2.0) / STEP);
      const iz1 = Math.ceil((b.z1 + 2.0) / STEP);
      const nxGrid = ix1 - ix0 + 1;
      const nzGrid = iz1 - iz0 + 1;

      // 标记每个网格点的状态：0 = 不可盖水（更低层或海面），1 = 同层/更高层干岸边缘，2 = 本层水域内
      const state = new Uint8Array(nxGrid * nzGrid);
      const vMap = new Int32Array(nxGrid * nzGrid).fill(-1);
      const pos: number[] = [];
      const onsenAttr: number[] = [];
      const idx: number[] = [];

      for (let j = 0; j < nzGrid; j++) {
        const gz = (iz0 + j) * STEP;
        for (let i = 0; i < nxGrid; i++) {
          const gx = (ix0 + i) * STEP;
          const v = GRID.at(gx, gz);
          if (v < 0 || !land.has(v)) continue;
          const ev = land.elevOf(v);
          const k = j * nxGrid + i;
          if (land.hasWater(v) && ev === elev) {
            state[k] = 2;
          } else if (!land.hasWater(v) && ev >= elev && land.waterWeight(gx, gz) > 0.08) {
            state[k] = 1;
          }
        }
      }

      const ensureVert = (i: number, j: number): number => {
        const k = j * nxGrid + i;
        let vi = vMap[k];
        if (vi >= 0) return vi;
        const gx = (ix0 + i) * STEP;
        const gz = (iz0 + j) * STEP;
        vi = pos.length / 3;
        vMap[k] = vi;
        pos.push(gx, level, gz);
        onsenAttr.push(smoothstep(0.16, 0.78, land.onsenWeight(gx, gz)));
        return vi;
      };

      for (let j = 0; j < nzGrid - 1; j++) {
        for (let i = 0; i < nxGrid - 1; i++) {
          const k00 = j * nxGrid + i;
          const k10 = k00 + 1;
          const k01 = k00 + nxGrid;
          const k11 = k01 + 1;
          const s00 = state[k00];
          const s10 = state[k10];
          const s01 = state[k01];
          const s11 = state[k11];
          // 四个角都在本层有效范围内（绝不伸出山崖外），且至少有一角在本层水域内或紧贴水域
          if (!s00 || !s10 || !s01 || !s11) continue;
          if (s00 < 2 && s10 < 2 && s01 < 2 && s11 < 2) {
            const mx = (ix0 + i + 0.5) * STEP;
            const mz = (iz0 + j + 0.5) * STEP;
            if (land.waterWeight(mx, mz) < 0.2) continue;
          }
          const v00 = ensureVert(i, j);
          const v10 = ensureVert(i + 1, j);
          const v01 = ensureVert(i, j + 1);
          const v11 = ensureVert(i + 1, j + 1);
          // CCW 朝向 +Y（+X 右，+Z 下）
          idx.push(v00, v01, v10, v10, v01, v11);
        }
      }

      if (!idx.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('aOnsen', new THREE.Float32BufferAttribute(onsenAttr, 1));
      geo.setIndex(idx);
      geo.computeVertexNormals();

      const mat = makeWaterMaterial({
        level,
        depth: this.depth,
        calm: 1,
        shallow: '#8fd3bd',
        mid: '#4f9f93',
        deep: '#2f6f73',
        alphaShallow: 0.48,
        swell: 0,
      });
      mat.userData.isPond = true;
      this.world.addPondMaterial(mat);
      this.waterMats.push(mat);

      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 3;
      mesh.userData.treatAsOpaque = true;
      mesh.name = `waterway-tier-${elev}`;
      this.group.add(mesh);
    }

    // 2. 岸边风格建筑细节（石砌运河护堤 / 温泉大汤石与竹筒引水 / 溪湖睡莲芦苇）+ 飞瀑流泉
    const kit = new Kit();
    const wfPos: number[] = [];
    const wfUv: number[] = [];
    const wfIdx: number[] = [];
    let wfCursor = 0;

    for (const [v, kind] of land.water) {
      if (!land.has(v)) continue;
      const c = GRID.cell(v);
      const elev = land.elevOf(v);
      const waterY = waterLevelForElev(elev);
      const rng = new Rng(((v * 2654435761) ^ 0x45d9f3b) >>> 0);
      const n = c.cx.length;

      // 温泉热气粒子（每格温泉升起 4 缕轻柔白雾）
      if (kind === 'onsen') {
        for (let k = 0; k < 4; k++) {
          const pm = new THREE.Mesh(this.steamGeo, this.steamMat);
          pm.renderOrder = 6;
          this.group.add(pm);
          this.puffs.push({
            mesh: pm,
            bx: c.x + rng.jitter(0.85),
            by: waterY + 0.08,
            bz: c.z + rng.jitter(0.85),
            phase: rng.range(0, 1),
            speed: rng.range(0.18, 0.3),
            rise: rng.range(1.3, 2.2),
            baseScale: rng.range(0.75, 1.35),
            driftX: rng.jitter(0.32),
            driftZ: rng.jitter(0.32),
          });
        }
      }

      // 逐边检查：干岸细节 or 跌落瀑布
      let placedSpout = false;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const w = c.nbr[i];
        const ax = c.cx[i];
        const az = c.cz[i];
        const bx = c.cx[j];
        const bz = c.cz[j];
        const mx = (ax + bx) * 0.5;
        const mz = (az + bz) * 0.5;
        const ex = bx - ax;
        const ez = bz - az;
        const edgeLen = Math.hypot(ex, ez);
        if (edgeLen < 0.25) continue;
        // 指向格子外侧的单位法线
        let nx = ez / edgeLen;
        let nz = -ex / edgeLen;
        if (nx * (mx - c.x) + nz * (mz - c.z) < 0) {
          nx = -nx;
          nz = -nz;
        }

        const nbrIsLand = w >= 0 && land.has(w);
        const nbrElev = nbrIsLand ? land.elevOf(w) : -1;
        const nbrIsWater = nbrIsLand && land.hasWater(w);

        // 🌊 空间魔法·飞瀑流泉：高格水面紧贴低格水面或海面时，自动生成动画瀑布幕 + 池底飞溅水雾！
        const isWaterfall = (!nbrIsLand && elev >= 0) || (nbrIsWater && nbrElev < elev);
        if (isWaterfall) {
          const botY = !nbrIsLand ? 0.02 : waterLevelForElev(nbrElev);
          const drop = waterY - botY;
          if (drop > 0.45) {
            const inset = 0.08;
            const p0x = ax + ex * inset;
            const p0z = az + ez * inset;
            const p1x = bx - ex * inset;
            const p1z = bz - ez * inset;
            const outReach = Math.min(1.55, 0.55 + drop * 0.24);
            const rows = 7;
            const startV = wfCursor;
            for (let r = 0; r <= rows; r++) {
              const t = r / rows;
              const archOut = Math.sin(t * Math.PI * 0.5) * outReach;
              const y = waterY - drop * (t * t * 0.72 + t * 0.28);
              wfPos.push(p0x + nx * archOut, y, p0z + nz * archOut);
              wfUv.push(0, t);
              wfPos.push(p1x + nx * archOut, y, p1z + nz * archOut);
              wfUv.push(1, t);
              wfCursor += 2;
            }
            for (let r = 0; r < rows; r++) {
              const a0 = startV + r * 2;
              const a1 = a0 + 1;
              const b0 = a0 + 2;
              const b1 = a0 + 3;
              wfIdx.push(a0, b0, a1, a1, b0, b1);
            }
            // 瀑布底部的翻涌白雾团
            const splashX = mx + nx * outReach;
            const splashZ = mz + nz * outReach;
            for (let m = 0; m < 3; m++) {
              const pm = new THREE.Mesh(this.steamGeo, this.steamMat);
              pm.renderOrder = 6;
              this.group.add(pm);
              this.puffs.push({
                mesh: pm,
                bx: splashX + (ex / edgeLen) * rng.jitter(edgeLen * 0.34),
                by: botY + 0.14,
                bz: splashZ + (ez / edgeLen) * rng.jitter(edgeLen * 0.34),
                phase: rng.range(0, 1),
                speed: rng.range(0.55, 0.82),
                rise: rng.range(0.65, 1.1),
                baseScale: rng.range(0.85, 1.45),
                driftX: nx * 0.45 + rng.jitter(0.2),
                driftZ: nz * 0.45 + rng.jitter(0.2),
              });
            }
            // 瀑布口两侧点缀导流礁石
            for (const end of [
              [p0x, p0z],
              [p1x, p1z],
            ]) {
              kit.stone.add(sphere(rng.range(0.22, 0.32), 7, 5), {
                m: T(end[0], waterY + 0.04, end[1], 0, rng.range(0, 6.2), 0, 1.15, 0.75, 1.1),
                color: vary('#8d877d', rng, 0.05, 0.03, 0),
              });
            }
            continue;
          }
        }

        // 只在「面向干陆地」的岸边长岸饰
        if (nbrIsWater || !nbrIsLand) continue;

        const yaw = Math.atan2(ex, ez);
        if (kind === 'canal') {
          // 🏛️ 石砌运河：紧贴岸缘扎实扎入水下的温润奶油石护堤 + 系船石墩 + 偶发和风石灯笼
          const wx = mx + nx * 0.36;
          const wz = mz + nz * 0.36;
          const wy = Math.max(heightAt(wx, wz), waterY + 0.22);
          kit.stone.add(rbox(0.34, 0.68, Math.max(0.24, edgeLen - 0.02), 0.03), {
            m: T(wx, wy - 0.22, wz, 0, yaw, 0),
            color: vary('#e6decb', rng, 0.03, 0.02, 0),
          });
          // 顶部浅石盖板
          kit.stone.add(rbox(0.4, 0.09, Math.max(0.26, edgeLen + 0.04), 0.02), {
            m: T(wx, wy + 0.14, wz, 0, yaw, 0),
            color: vary('#f0e9da', rng, 0.02, 0.015, 0),
          });
          // 角落圆石墩（仅在干岸一侧稳稳落脚）
          const cx0 = ax + nx * 0.36;
          const cz0 = az + nz * 0.36;
          kit.stone.add(cyl(0.085, 0.1, 0.34, 8), {
            m: T(cx0, wy + 0.24, cz0),
            color: '#d8cfc0',
          });
          // 偶发临水小石灯笼（夜晚暖光）
          if (rng.chance(0.18)) {
            const lx = mx + nx * 0.42;
            const lz = mz + nz * 0.42;
            const ly = Math.max(heightAt(lx, lz), waterY + 0.2);
            kit.stone.add(cyl(0.11, 0.14, 0.56, 6), { m: T(lx, ly + 0.28, lz), color: '#c8c0b2' });
            kit.bulb.add(rbox(0.16, 0.18, 0.16, 0.02), { m: T(lx, ly + 0.64, lz), color: '#ffd98a' });
            kit.stone.add(cyl(0.03, 0.22, 0.14, 6), { m: T(lx, ly + 0.78, lz), color: '#9e978a' });
            const lp = lightPool('#ffd784', 1.15, 4.2);
            lp.position.set(lx, ly + 0.05, lz);
            this.group.add(lp);
          }
        } else if (kind === 'onsen') {
          // ♨️ 秘境温泉：圆润火山汤石围边 + 竹筒流水（惊鹿）+ 桧木小汤桶
          const rocks = Math.max(2, Math.round(edgeLen / 0.72));
          for (let r = 0; r < rocks; r++) {
            const u = (r + 0.5) / rocks + rng.jitter(0.12);
            const rx = ax + ex * u + nx * rng.range(0.08, 0.36);
            const rz = az + ez * u + nz * rng.range(0.08, 0.36);
            const ry = Math.max(heightAt(rx, rz), waterY + 0.02);
            const sc = rng.range(0.24, 0.42);
            kit.stone.add(sphere(sc, 8, 6), {
              m: T(rx, ry + sc * 0.28, rz, rng.jitter(0.25), rng.range(0, 6.2), rng.jitter(0.25), 1.25, 0.68, 1.05),
              color: vary(r % 2 === 0 ? '#78746d' : '#8d887e', rng, 0.05, 0.03, 0),
            });
          }
          // 每格最多装一套竹筒流水或桧木小汤桶
          if (!placedSpout && rng.chance(0.45)) {
            placedSpout = true;
            const sx = mx + nx * 0.28;
            const sz = mz + nz * 0.28;
            const sy = waterY + 0.34;
            const inYaw = Math.atan2(-nx, -nz);
            // 竖向竹柱 + 倾斜引水竹筒
            kit.wood.add(cyl(0.048, 0.055, 0.64, 7), { m: T(sx, sy - 0.1, sz), color: '#7ea65e' });
            kit.wood.add(cyl(0.036, 0.042, 0.52, 7), { m: T(sx - nx * 0.18, sy + 0.08, sz - nz * 0.18, 1.32, inYaw, 0), color: '#94ba6e' });
            // 桧木小浴桶
            const bx2 = mx + nx * 0.42 + (ex / edgeLen) * 0.38;
            const bz2 = mz + nz * 0.42 + (ez / edgeLen) * 0.38;
            const by2 = Math.max(heightAt(bx2, bz2), waterY + 0.18);
            kit.wood.add(cyl(0.14, 0.12, 0.16, 10), { m: T(bx2, by2 + 0.08, bz2), color: '#e2bd89' });
            kit.metal.add(cyl(0.145, 0.145, 0.024, 10), { m: T(bx2, by2 + 0.08, bz2), color: '#b58d52' });
          }
        } else {
          // 💧 清澈溪湖：岸边鹅卵石、随风摇曳芦苇香蒲与漂浮睡莲荷花
          if (rng.chance(0.55)) {
            const rx = mx + nx * rng.range(0.05, 0.32) + (ex / edgeLen) * rng.jitter(0.35);
            const rz = mz + nz * rng.range(0.05, 0.32) + (ez / edgeLen) * rng.jitter(0.35);
            const sc = rng.range(0.14, 0.25);
            kit.stone.add(sphere(sc, 7, 5), {
              m: T(rx, Math.max(heightAt(rx, rz), waterY + 0.02) + sc * 0.2, rz, 0, rng.range(0, 6.2), 0, 1.3, 0.58, 1.05),
              color: vary('#a8a296', rng, 0.05, 0.03, 0),
            });
          }
          // 岸边芦苇香蒲
          if (rng.chance(0.42)) {
            const rx = mx + nx * 0.14 + (ex / edgeLen) * rng.jitter(0.4);
            const rz = mz + nz * 0.14 + (ez / edgeLen) * rng.jitter(0.4);
            for (let s = 0; s < 3; s++) {
              const h = rng.range(0.45, 0.72);
              const ox = rx + rng.jitter(0.12);
              const oz = rz + rng.jitter(0.12);
              kit.leaves.add(cyl(0.012, 0.02, h, 5), {
                m: T(ox, waterY + h * 0.45, oz, rng.jitter(0.12), 0, rng.jitter(0.12)),
                color: vary('#6ca052', rng, 0.04, 0.04, 0),
                attrs: { wind: 0.22 },
              });
              if (s === 0) {
                kit.wood.add(cyl(0.028, 0.028, 0.14, 6), {
                  m: T(ox, waterY + h * 0.84, oz),
                  color: '#7c5338',
                });
              }
            }
          }
          // 水面睡莲与荷花
          if (rng.chance(0.58)) {
            const lx = mx - nx * rng.range(0.35, 0.85) + (ex / edgeLen) * rng.jitter(0.3);
            const lz = mz - nz * rng.range(0.35, 0.85) + (ez / edgeLen) * rng.jitter(0.3);
            const r = rng.range(0.17, 0.27);
            kit.leaves.add(cyl(r, r, 0.024, 9), {
              m: T(lx, waterY + 0.022, lz, 0, rng.range(0, 6.2), 0),
              color: vary('#62a052', rng, 0.04, 0.04, 0),
            });
            if (rng.chance(0.45)) {
              const fCol = rng.chance(0.6) ? P.flowerPink : '#fff8ee';
              kit.flowers.add(sphere(0.075, 7, 5), {
                m: T(lx + 0.03, waterY + 0.068, lz, 0, 0, 0, 1.25, 0.65, 1.25),
                color: fCol,
              });
            }
          }
        }
      }
    }

    // 提交岸饰 Kit
    const kitGroup = kit.build('waterway-kit');
    this.group.add(kitGroup);

    // 提交飞瀑流泉网格
    if (wfIdx.length) {
      const wfGeo = new THREE.BufferGeometry();
      wfGeo.setAttribute('position', new THREE.Float32BufferAttribute(wfPos, 3));
      wfGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wfUv, 2));
      wfGeo.setIndex(wfIdx);
      wfGeo.computeVertexNormals();
      const wfMesh = new THREE.Mesh(wfGeo, this.waterfallMat);
      wfMesh.renderOrder = 4;
      wfMesh.name = 'waterfalls';
      this.group.add(wfMesh);
    }

    // 3. 🦆 空间魔法·湖大生灵：连通 ≥ 3 格的溪湖/运河自动游来白天鹅并点缀夜间河灯
    this.spawnLakeLife();
  }

  private spawnLakeLife(): void {
    const visited = new Set<number>();
    const lanternKit = new Kit();
    let hasLanterns = false;

    for (const [startV, startKind] of land.water) {
      if (visited.has(startV) || startKind === 'onsen' || !land.has(startV)) continue;
      const elev = land.elevOf(startV);
      const comp: number[] = [];
      const queue = [startV];
      visited.add(startV);
      while (queue.length) {
        const u = queue.shift()!;
        comp.push(u);
        for (const w of GRID.cell(u).nbr) {
          if (w < 0 || visited.has(w) || !land.has(w)) continue;
          const wk = land.waterOf(w);
          if (!wk || wk === 'onsen' || land.elevOf(w) !== elev) continue;
          visited.add(w);
          queue.push(w);
        }
      }

      if (comp.length < 3) continue;
      const waterY = waterLevelForElev(elev);
      // 按围绕湖心的极角排序构成平滑巡游闭环
      let cx = 0;
      let cz = 0;
      for (const u of comp) {
        const c = GRID.cell(u);
        cx += c.x;
        cz += c.z;
      }
      cx /= comp.length;
      cz /= comp.length;

      const pts: [number, number][] = comp
        .map((u) => {
          const c = GRID.cell(u);
          // 稍微向湖心收拢避免蹭岸
          return [c.x * 0.72 + cx * 0.28, c.z * 0.72 + cz * 0.28] as [number, number];
        })
        .sort((a, b) => Math.atan2(a[1] - cz, a[0] - cx) - Math.atan2(b[1] - cz, b[0] - cx));

      const swanCount = comp.length >= 6 ? 2 : 1;
      for (let s = 0; s < swanCount; s++) {
        const swan = buildMiniSwan();
        this.group.add(swan);
        this.swans.push({
          group: swan,
          loop: pts,
          y: waterY + 0.02,
          t: s * 0.5,
          speed: (0.045 + s * 0.008) / Math.max(1, pts.length * 0.28),
          phase: s * 2.4 + startV * 0.13,
        });
      }

      // 大湖夜间自动漂浮几盏许愿莲花河灯
      const rng = new Rng(startV ^ 0x99ab);
      const lanternCount = Math.min(5, Math.floor(comp.length / 2));
      for (let i = 0; i < lanternCount; i++) {
        const u = comp[(i * 2 + 1) % comp.length];
        const c = GRID.cell(u);
        const lx = c.x + rng.jitter(0.65);
        const lz = c.z + rng.jitter(0.65);
        lanternKit.leaves.add(cyl(0.18, 0.18, 0.022, 8), { m: T(lx, waterY + 0.02, lz), color: '#58934b' });
        lanternKit.flowers.add(sphere(0.11, 7, 5), { m: T(lx, waterY + 0.06, lz, 0, 0, 0, 1.15, 0.65, 1.15), color: i % 2 === 0 ? '#ffbad2' : '#fff4dd' });
        lanternKit.bulb.add(sphere(0.052, 6, 5), { m: T(lx, waterY + 0.1, lz), color: '#ffe18c' });
        const lp = lightPool('#ffd980', 1.1, 3.8);
        lp.position.set(lx, waterY + 0.05, lz);
        this.group.add(lp);
        hasLanterns = true;
      }
    }

    if (hasLanterns) {
      const lg = lanternKit.build('lake-lanterns');
      this.group.add(lg);
    }
  }

  /** 每帧更新温泉热气、瀑布飞雾与人工湖游弋白天鹅 */
  update(dt: number, time: number): void {
    // 1. 热气与瀑布飞雾循环上飘
    for (const p of this.puffs) {
      p.phase = (p.phase + dt * p.speed) % 1;
      const t = p.phase;
      const sway = Math.sin(time * 1.4 + p.bx) * 0.16 * t;
      p.mesh.position.set(p.bx + p.driftX * t + sway, p.by + p.rise * t, p.bz + p.driftZ * t);
      const env = Math.sin(t * Math.PI);
      const sc = p.baseScale * (0.45 + 0.85 * t) * Math.max(0.01, env);
      p.mesh.scale.set(sc, sc * 0.72, sc);
    }
    // 2. 人工湖游弋白天鹅
    for (const s of this.swans) {
      const n = s.loop.length;
      if (n < 2) continue;
      s.t = (s.t + dt * s.speed) % 1;
      const f = s.t * n;
      const i0 = Math.floor(f) % n;
      const i1 = (i0 + 1) % n;
      const k = f - Math.floor(f);
      const [x0, z0] = s.loop[i0];
      const [x1, z1] = s.loop[i1];
      const x = x0 + (x1 - x0) * k;
      const z = z0 + (z1 - z0) * k;
      s.group.position.set(x, s.y + Math.sin(time * 2.1 + s.phase) * 0.022, z);
      const targetYaw = Math.atan2(x1 - x0, z1 - z0);
      let dy = targetYaw - s.group.rotation.y;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      s.group.rotation.y += dy * Math.min(1, dt * 3.2);
      s.group.rotation.z = Math.sin(time * 1.8 + s.phase) * 0.06;
    }
  }
}
