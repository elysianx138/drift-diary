import * as THREE from 'three';
import { Rng } from '../core/rng';
import { noise } from '../core/noise';
import { U } from '../render/materials';
import { heightAt } from './terrain';

// ---------------------------------------------------------------------------
// 让小岛活起来的小东西：烟囱的炊烟、飘落的樱花瓣、白天的蝴蝶、夜里的萤火虫。
// ---------------------------------------------------------------------------

export interface FX {
  object: THREE.Object3D;
  update(dt: number, t: number): void;
}

// ---------------- 炊烟 ----------------
const smokeVert = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uLife;
uniform vec3 uWindDir;
varying float vAlpha;
#include <fog_pars_vertex>
void main() {
  float age = fract(uTime / uLife + aSeed);
  vec3 p = position;
  p.y += age * 3.0 + age * age * 0.6;
  p.xz += uWindDir.xz * age * age * 1.7;
  p.x += sin(uTime * 0.6 + aSeed * 30.0) * 0.22 * age;
  p.z += cos(uTime * 0.5 + aSeed * 21.0) * 0.22 * age;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float size = mix(0.55, 2.4, sqrt(age));
  gl_PointSize = size * 300.0 / -mvPosition.z;
  vAlpha = smoothstep(0.0, 0.1, age) * (1.0 - smoothstep(0.35, 1.0, age));
  #include <fog_vertex>
}
`;
const smokeFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uNight;
varying float vAlpha;
#include <fog_pars_fragment>
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.0, d) * vAlpha * 0.2;
  if (a < 0.003) discard;
  vec3 col = mix(uColor, uColor * vec3(0.35, 0.42, 0.6), uNight);
  gl_FragColor = vec4(col, a);
  #include <fog_fragment>
}
`;

export function chimneySmoke(points: THREE.Vector3[]): FX {
  const per = 40;
  const rng = new Rng(55);
  const pos = new Float32Array(points.length * per * 3);
  const seed = new Float32Array(points.length * per);
  let k = 0;
  for (const p of points) {
    for (let i = 0; i < per; i++) {
      pos[k * 3] = p.x + rng.jitter(0.12);
      pos[k * 3 + 1] = p.y + rng.jitter(0.05);
      pos[k * 3 + 2] = p.z + rng.jitter(0.12);
      seed[k] = rng.next();
      k++;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    vertexShader: smokeVert,
    fragmentShader: smokeFrag,
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uLife: { value: 7 },
        uWindDir: { value: new THREE.Vector3(0.75, 0, 0.35) },
        uColor: { value: new THREE.Color('#f4f1ec') },
      },
    ]),
  });
  m.uniforms.uTime = U.uTime;
  m.uniforms.uNight = U.uNight;
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  pts.name = 'smoke';
  return { object: pts, update() {} };
}

// ---------------- 樱花瓣 / 枫叶 / 银杏叶 / 紫藤花雨 ----------------
export function petals(center: THREE.Vector3, radius: number, top: number, count = 70, color = '#f7c3d2', emissive = '#f2a9bf'): FX {
  const rng = new Rng(404);
  const geo = new THREE.CircleGeometry(0.055, 7);
  geo.scale(1, 0.62, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    // 轻微卷曲
    const x = pos.getX(i);
    pos.setZ(i, x * x * 3.0);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide, emissive, emissiveIntensity: 0.16 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  mesh.name = 'petals';
  interface Petal {
    p: THREE.Vector3;
    v: THREE.Vector3;
    spin: THREE.Vector3;
    rot: THREE.Euler;
    rest: number;
    ground: number;
  }
  const items: Petal[] = [];
  const spawn = (pt: Petal, initial: boolean) => {
    const a = rng.range(0, Math.PI * 2);
    const r = Math.sqrt(rng.next()) * radius;
    pt.p.set(center.x + Math.cos(a) * r, initial ? rng.range(0.2, top) + heightAt(center.x, center.z) : top + heightAt(center.x, center.z) - rng.range(0, 1.2), center.z + Math.sin(a) * r);
    pt.v.set(0, -rng.range(0.25, 0.45), 0);
    pt.spin.set(rng.range(1, 3), rng.range(1, 3), rng.range(0.5, 2));
    pt.rest = 0;
    pt.ground = heightAt(pt.p.x, pt.p.z) + 0.02;
  };
  for (let i = 0; i < count; i++) {
    const pt: Petal = { p: new THREE.Vector3(), v: new THREE.Vector3(), spin: new THREE.Vector3(), rot: new THREE.Euler(rng.range(0, 6), rng.range(0, 6), 0), rest: 0, ground: 0 };
    spawn(pt, true);
    items.push(pt);
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  return {
    object: mesh,
    update(dt, t) {
      for (let i = 0; i < items.length; i++) {
        const pt = items[i];
        if (pt.rest > 0) {
          pt.rest -= dt;
          if (pt.rest <= 0) spawn(pt, false);
        } else {
          const gust = noise.noise3(pt.p.x * 0.2, pt.p.z * 0.2, t * 0.3);
          pt.p.x += (0.55 + gust * 0.5) * dt * 0.8;
          pt.p.z += (0.25 + Math.sin(t * 0.7 + i) * 0.3) * dt * 0.8;
          pt.p.y += pt.v.y * dt * (0.8 + 0.4 * Math.sin(t * 3 + i));
          pt.rot.x += pt.spin.x * dt;
          pt.rot.y += pt.spin.y * dt;
          pt.rot.z += pt.spin.z * dt;
          const g = heightAt(pt.p.x, pt.p.z) + 0.03;
          if (pt.p.y <= g) {
            pt.p.y = Math.max(g, 0.02);
            pt.rot.x = -Math.PI / 2 + rng.jitter(0.2);
            pt.rest = rng.range(3, 7);
          }
        }
        q.setFromEuler(pt.rot);
        m.compose(pt.p, q, one);
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------------- 蝴蝶 ----------------
export function butterflies(spots: THREE.Vector3[], count = 7): FX {
  const rng = new Rng(77);
  const wing = new THREE.CircleGeometry(0.07, 10);
  wing.translate(0.07, 0, 0);
  wing.scale(1, 0.75, 1);
  wing.rotateX(-Math.PI / 2);
  const cols = ['#fff6e8', '#ffd36e', '#a9c8ff', '#ffb0c8', '#ffffff', '#ffd9a8', '#c7b3ff'];
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 });
  const mesh = new THREE.InstancedMesh(wing, mat, count * 2);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.name = 'butterflies';
  interface Fly {
    home: THREE.Vector3;
    p: THREE.Vector3;
    phase: number;
    speed: number;
  }
  const flies: Fly[] = [];
  for (let i = 0; i < count; i++) {
    const home = rng.pick(spots).clone();
    flies.push({ home, p: home.clone(), phase: rng.range(0, 100), speed: rng.range(0.6, 1.0) });
    const c = new THREE.Color(cols[i % cols.length]);
    mesh.setColorAt(i * 2, c);
    mesh.setColorAt(i * 2 + 1, c);
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3(1, 1, 1);
  const prev = new THREE.Vector3();
  return {
    object: mesh,
    update(dt, t) {
      const vis = 1 - U.uNight.value;
      mesh.visible = vis > 0.3;
      for (let i = 0; i < flies.length; i++) {
        const f = flies[i];
        prev.copy(f.p);
        const tt = t * 0.35 * f.speed + f.phase;
        f.p.set(
          f.home.x + noise.noise2(tt, f.phase) * 1.8,
          f.home.y + 0.45 + (noise.noise2(tt * 1.7, f.phase + 9) * 0.5 + 0.5) * 0.9,
          f.home.z + noise.noise2(f.phase + 3, tt) * 1.8,
        );
        const dir = f.p.clone().sub(prev);
        const yaw = Math.atan2(dir.x, dir.z);
        const flap = Math.sin(t * 22 * f.speed + f.phase) * 0.9 + 0.2;
        for (const side of [-1, 1]) {
          e.set(0, yaw + (side < 0 ? Math.PI : 0), flap, 'YXZ');
          q.setFromEuler(e);
          m.compose(f.p, q, s);
          mesh.setMatrixAt(i * 2 + (side < 0 ? 0 : 1), m);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------------- 海鸥 ----------------
/** 海鸥绕着岛盘旋（半径 rMin–rMax 米） */
export function gulls(count = 4, rMin = 14, rMax = 26): FX {
  const rng = new Rng(31);
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0.06);
  wingShape.quadraticCurveTo(0.25, 0.12, 0.55, 0.02);
  wingShape.quadraticCurveTo(0.3, -0.02, 0, -0.06);
  wingShape.lineTo(0, 0.06);
  const wing = new THREE.ShapeGeometry(wingShape, 6);
  wing.rotateX(-Math.PI / 2);
  const body = new THREE.SphereGeometry(0.07, 10, 8);
  body.scale(0.8, 0.7, 2.4);
  const mat = new THREE.MeshStandardMaterial({ color: '#fbfaf6', roughness: 0.8, side: THREE.DoubleSide });
  const wings = new THREE.InstancedMesh(wing, mat, count * 2);
  const bodies = new THREE.InstancedMesh(body, mat, count);
  for (const m of [wings, bodies]) {
    m.frustumCulled = false;
    m.castShadow = true;
  }
  const group = new THREE.Group();
  group.name = 'gulls';
  group.add(wings, bodies);
  const birds = Array.from({ length: count }, (_, i) => ({
    r: rng.range(rMin, rMax),
    h: rng.range(11, 17),
    speed: rng.range(0.16, 0.24) * (i % 2 ? 1 : -1),
    phase: rng.range(0, Math.PI * 2),
    flap: rng.range(0, 10),
  }));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();
  return {
    object: group,
    update(_dt, t) {
      group.visible = U.uNight.value < 0.6;
      birds.forEach((b, i) => {
        const a = b.phase + t * b.speed;
        p.set(Math.cos(a) * b.r, b.h + Math.sin(t * 0.5 + b.phase) * 1.2, Math.sin(a) * b.r);
        const yaw = Math.atan2(-Math.sin(a) * Math.sign(b.speed), Math.cos(a) * Math.sign(b.speed));
        const bank = 0.25 * Math.sign(b.speed);
        // 大部分时间滑翔，偶尔扇几下翅膀
        const cycle = (t * 0.6 + b.flap) % 4;
        const flap = cycle < 1.2 ? Math.sin(cycle * 14) * 0.55 : 0.12 + Math.sin(t * 2 + b.flap) * 0.05;
        e.set(0, yaw, bank, 'YXZ');
        q.setFromEuler(e);
        m.compose(p, q, one);
        bodies.setMatrixAt(i, m);
        for (const side of [-1, 1]) {
          e.set(0, yaw + (side < 0 ? Math.PI : 0), bank * side + flap, 'YXZ');
          q.setFromEuler(e);
          m.compose(p, q, one);
          wings.setMatrixAt(i * 2 + (side < 0 ? 0 : 1), m);
        }
      });
      wings.instanceMatrix.needsUpdate = true;
      bodies.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------------- 远海的小帆船 ----------------
/** 远海的小帆船；hidden(x, z)：这里太浅（有陆地）时先不出现 */
export function sailboats(hidden: (x: number, z: number) => boolean = () => false): FX {
  const group = new THREE.Group();
  group.name = 'sailboats';
  const hullMat = new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.7 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#4f8d93', roughness: 0.7 });
  const sailMat = new THREE.MeshStandardMaterial({ color: '#fffaf1', roughness: 0.9, side: THREE.DoubleSide, emissive: '#fff3e0', emissiveIntensity: 0.12 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: '#e99a8a', roughness: 0.9, side: THREE.DoubleSide });
  const boats: { g: THREE.Group; r: number; a: number; speed: number }[] = [];
  const make = (scale: number) => {
    const g = new THREE.Group();
    const hull = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    hull.scale(0.7, 0.45, 2.0);
    const hm = new THREE.Mesh(hull, hullMat);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 6, 24), trimMat);
    rim.scale.set(0.7, 2.0, 1);
    rim.rotation.x = Math.PI / 2;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 3.6, 6), trimMat);
    mast.position.set(0, 1.8, 0.2);
    const sail = new THREE.Shape();
    sail.moveTo(0, 0);
    sail.lineTo(0, 3.2);
    sail.quadraticCurveTo(0.9, 1.4, 1.6, 0.1);
    sail.lineTo(0, 0);
    const sg = new THREE.ShapeGeometry(sail, 8);
    const sm = new THREE.Mesh(sg, sailMat);
    sm.rotation.y = -Math.PI / 2;
    sm.position.set(0, 0.35, 0.25);
    const stripe = new THREE.Shape();
    stripe.moveTo(0, 0.55);
    stripe.lineTo(0, 0.85);
    stripe.lineTo(1.12, 0.6);
    stripe.lineTo(1.25, 0.32);
    stripe.lineTo(0, 0.55);
    const st = new THREE.Mesh(new THREE.ShapeGeometry(stripe), stripeMat);
    st.rotation.y = -Math.PI / 2;
    st.position.set(0.01, 0.35, 0.25);
    const jib = new THREE.Shape();
    jib.moveTo(0, 0);
    jib.lineTo(0, 2.6);
    jib.lineTo(-1.2, 0.05);
    jib.lineTo(0, 0);
    const jm = new THREE.Mesh(new THREE.ShapeGeometry(jib), sailMat);
    jm.rotation.y = -Math.PI / 2;
    jm.position.set(0, 0.4, 0.15);
    g.add(hm, rim, mast, sm, st, jm);
    g.scale.setScalar(scale);
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = false;
    });
    return g;
  };
  const defs = [
    { r: 78, a: 2.6, speed: 0.004, s: 1.0 },
    { r: 105, a: -2.2, speed: -0.003, s: 1.15 },
  ];
  for (const d of defs) {
    const g = make(d.s);
    group.add(g);
    boats.push({ g, r: d.r, a: d.a, speed: d.speed });
  }
  return {
    object: group,
    update(dt, t) {
      for (const b of boats) {
        b.a += b.speed * dt * 10;
        b.g.position.set(Math.cos(b.a) * b.r, Math.sin(t * 0.8 + b.r) * 0.08, Math.sin(b.a) * b.r);
        b.g.visible = !hidden(b.g.position.x, b.g.position.z);
        b.g.rotation.y = -b.a + (b.speed > 0 ? 0 : Math.PI);
        b.g.rotation.z = Math.sin(t * 0.7 + b.r) * 0.05 + 0.08;
      }
    },
  };
}

// ---------------- 萤火虫 ----------------
const flyVert = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uNight;
varying float vA;
void main() {
  vec3 p = position;
  float t = uTime * 0.35 + aSeed * 50.0;
  p.x += sin(t * 1.3) * 0.6 + sin(t * 2.9) * 0.2;
  p.y += sin(t * 1.7 + 1.0) * 0.35;
  p.z += cos(t * 1.1) * 0.6 + cos(t * 3.1) * 0.2;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float blink = smoothstep(0.2, 1.0, sin(uTime * (1.5 + fract(aSeed * 7.0)) + aSeed * 40.0));
  vA = blink * uNight;
  gl_PointSize = max(2.0, (0.2 * 300.0 / -mv.z) * (0.6 + blink * 0.6));
}
`;
const flyFrag = /* glsl */ `
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  if (a * vA < 0.01) discard;
  gl_FragColor = vec4(vec3(1.0, 0.92, 0.45) * 6.0 * a, a * vA);
}
`;

export function fireflies(spots: THREE.Vector3[], count = 90): FX {
  const rng = new Rng(9);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const s = rng.pick(spots);
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0, 2.5);
    const x = s.x + Math.cos(a) * r;
    const z = s.z + Math.sin(a) * r;
    pos[i * 3] = x;
    pos[i * 3 + 1] = heightAt(x, z) + rng.range(0.3, 1.6);
    pos[i * 3 + 2] = z;
    seed[i] = rng.next();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    vertexShader: flyVert,
    fragmentShader: flyFrag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: U.uTime, uNight: U.uNight },
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  pts.name = 'fireflies';
  return {
    object: pts,
    update() {
      pts.visible = U.uNight.value > 0.05;
    },
  };
}

// ---------------- 喷泉晶莹水花粒子 ----------------
const sprayVert = /* glsl */ `
attribute float aSeed;
attribute float aAngle;
attribute float aTier;
uniform float uTime;
uniform vec3 uOrigin;
varying float vAlpha;
void main() {
  float life = fract(uTime * (0.68 + fract(aSeed * 5.3) * 0.28) + aSeed);
  float r0 = aTier < 0.5 ? 0.04 : 0.42;
  float y0 = aTier < 0.5 ? 1.68 : 1.12;
  float spread = aTier < 0.5 ? (0.38 + fract(aSeed * 11.7) * 0.22) : (0.34 + fract(aSeed * 9.1) * 0.26);
  float vy = aTier < 0.5 ? (1.28 + fract(aSeed * 7.3) * 0.35) : (0.48 + fract(aSeed * 6.7) * 0.24);
  float r = r0 + life * spread;
  float y = y0 + vy * life - 1.95 * life * life;
  vec3 p = uOrigin + vec3(cos(aAngle) * r, max(0.35, y), sin(aAngle) * r);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  vAlpha = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.76, 1.0, life));
  gl_PointSize = max(2.2, (0.14 * 280.0 / -mv.z) * (0.75 + 0.5 * (1.0 - life)));
}
`;
const sprayFrag = /* glsl */ `
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.08, d);
  if (a * vAlpha < 0.02) discard;
  vec3 col = mix(vec3(0.76, 0.96, 1.0), vec3(1.0, 1.0, 1.0), smoothstep(0.35, 0.0, d));
  gl_FragColor = vec4(col, a * vAlpha * 0.78);
}
`;

export function fountainSpray(origin: THREE.Vector3, count = 56): FX {
  const rng = new Rng(31);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const angle = new Float32Array(count);
  const tier = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    seed[i] = rng.next();
    angle[i] = (i / count) * Math.PI * 2 + rng.jitter(0.18);
    tier[i] = i % 3 === 0 ? 1 : 0;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  g.setAttribute('aAngle', new THREE.BufferAttribute(angle, 1));
  g.setAttribute('aTier', new THREE.BufferAttribute(tier, 1));
  const m = new THREE.ShaderMaterial({
    vertexShader: sprayVert,
    fragmentShader: sprayFrag,
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: U.uTime, uOrigin: { value: origin } },
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  pts.name = 'fountain-spray';
  return { object: pts, update() {} };
}

// ---------------- 篝火跃动火星 ----------------
const emberVert = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform vec3 uOrigin;
varying float vAlpha;
varying float vHeat;
void main() {
  float life = fract(uTime * (0.38 + fract(aSeed * 4.7) * 0.25) + aSeed);
  float ang = aSeed * 6.28318 + life * 4.2;
  float rad = 0.05 + life * (0.22 + fract(aSeed * 9.3) * 0.2);
  vec3 p = uOrigin + vec3(cos(ang) * rad, 0.14 + life * 1.65, sin(ang) * rad);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  vAlpha = smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.65, 1.0, life));
  vHeat = 1.0 - life;
  gl_PointSize = max(2.0, (0.11 * 270.0 / -mv.z) * (0.55 + 0.75 * vHeat));
}
`;
const emberFrag = /* glsl */ `
varying float vAlpha;
varying float vHeat;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  if (a * vAlpha < 0.01) discard;
  vec3 col = mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.92, 0.48), vHeat) * 3.8;
  gl_FragColor = vec4(col, a * vAlpha * 0.9);
}
`;

export function campfireEmbers(origin: THREE.Vector3, count = 30): FX {
  const rng = new Rng(53);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) seed[i] = rng.next();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    vertexShader: emberVert,
    fragmentShader: emberFrag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: U.uTime, uOrigin: { value: origin } },
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  pts.name = 'campfire-embers';
  return { object: pts, update() {} };
}

// ---------------- 庭院星尘萤火（月亮花灯 / 花藤秋千 / 旋转木马） ----------------
const dustVert = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uNight;
uniform vec3 uOrigin;
uniform float uRadius;
uniform float uHeight;
varying float vAlpha;
varying float vTone;
void main() {
  float t = uTime * (0.28 + fract(aSeed * 3.7) * 0.22) + aSeed * 30.0;
  float ang = aSeed * 6.28318 + t * 0.7;
  float r = uRadius * (0.45 + 0.55 * fract(aSeed * 7.1));
  float y = 0.35 + fract(aSeed * 11.3) * uHeight + sin(t * 1.4) * 0.22;
  vec3 p = uOrigin + vec3(cos(ang) * r, y, sin(ang) * r);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float blink = 0.35 + 0.65 * smoothstep(0.1, 1.0, sin(uTime * (1.8 + fract(aSeed * 5.9)) + aSeed * 25.0));
  vAlpha = blink * mix(0.28, 0.95, uNight);
  vTone = fract(aSeed * 17.0);
  gl_PointSize = max(2.0, (0.14 * 260.0 / -mv.z) * (0.65 + 0.55 * blink));
}
`;
const dustFrag = /* glsl */ `
varying float vAlpha;
varying float vTone;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  if (a * vAlpha < 0.01) discard;
  vec3 col = mix(vec3(1.0, 0.92, 0.62), vec3(1.0, 0.78, 0.90), vTone) * 3.2;
  gl_FragColor = vec4(col, a * vAlpha);
}
`;

export function fairyDust(origin: THREE.Vector3, radius = 1.2, height = 2.2, count = 24): FX {
  const rng = new Rng(79);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) seed[i] = rng.next();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    vertexShader: dustVert,
    fragmentShader: dustFrag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: U.uTime,
      uNight: U.uNight,
      uOrigin: { value: origin },
      uRadius: { value: radius },
      uHeight: { value: height },
    },
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  pts.name = 'fairy-dust';
  return { object: pts, update() {} };
}
