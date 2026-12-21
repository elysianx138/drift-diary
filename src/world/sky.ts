import * as THREE from 'three';
import { U, GLSL_NOISE } from '../render/materials';
import { blob, GeoBuilder, T } from '../core/geo';
import { Rng } from '../core/rng';

// ---------------------------------------------------------------------------
// 天空穹顶：地平线到天顶的柔和渐变 + 太阳光晕 + 夜晚的星星与月亮。
// ---------------------------------------------------------------------------

export const skyUniforms = {
  uZenith: U.uSkyZenith,
  uHorizon: U.uSkyHorizon,
  uBelow: { value: new THREE.Color('#e9efe9') },
  uSunGlow: { value: new THREE.Color('#ffd7a0') },
  uSunDir: U.uSunDir,
  uMoonDir: { value: new THREE.Vector3(-0.4, 0.5, -0.7).normalize() },
  uNight: U.uNight,
  uTime: U.uTime,
  uSunDisk: { value: 1 },
};

const skyVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

const skyFrag = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uBelow;
uniform vec3 uSunGlow;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uNight;
uniform float uTime;
uniform float uSunDisk;
varying vec3 vDir;
${GLSL_NOISE}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(smoothstep(-0.02, 0.62, h), 0.75));
  col = mix(uBelow, col, smoothstep(-0.12, 0.015, h));

  // 太阳光晕（白天）
  float sd = max(dot(d, uSunDir), 0.0);
  float day = 1.0 - uNight;
  col += uSunGlow * (pow(sd, 6.0) * 0.28 + pow(sd, 48.0) * 0.45) * day;
  col += uSunGlow * 3.0 * smoothstep(0.99955, 0.9998, sd) * uSunDisk * day;

  // 夜晚：月亮与星星
  if (uNight > 0.001) {
    float md = max(dot(d, uMoonDir), 0.0);
    vec3 moonCol = vec3(1.0, 0.96, 0.86);
    col += moonCol * (pow(md, 30.0) * 0.18 + pow(md, 300.0) * 0.35) * uNight;
    // 月亮本体（带一点阴影的月牙感）
    float disk = smoothstep(0.99935, 0.99955, md);
    vec3 off = normalize(uMoonDir + normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0))) * 0.018 + vec3(0.0, 0.008, 0.0));
    float shadowDisk = smoothstep(0.99935, 0.99955, max(dot(d, off), 0.0));
    col = mix(col, moonCol * 2.4, disk * (1.0 - shadowDisk * 0.85) * uNight);

    vec3 sp = d * 220.0;
    vec3 cell = floor(sp);
    float rnd = mt_hash13(cell);
    if (rnd > 0.985) {
      vec3 f = fract(sp) - 0.5;
      float star = smoothstep(0.24, 0.0, length(f)) * (0.6 + 0.4 * sin(uTime * (1.5 + rnd * 3.0) + rnd * 40.0));
      col += vec3(1.0, 0.95, 0.85) * star * 1.6 * smoothstep(0.03, 0.3, h) * uNight;
    }
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

export function buildSky(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(900, 48, 24);
  const mat = new THREE.ShaderMaterial({
    vertexShader: skyVert,
    fragmentShader: skyFrag,
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

// ---------------------------------------------------------------------------
// 远处的蓬松云朵：几团扁平底的团块，被雾气柔化
// ---------------------------------------------------------------------------
export function buildClouds(): { group: THREE.Group; material: THREE.MeshStandardMaterial } {
  const rng = new Rng(77);
  const material = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 1,
    metalness: 0,
    emissive: new THREE.Color('#fff4ea'),
    emissiveIntensity: 0.35,
    vertexColors: true,
  });
  const group = new THREE.Group();
  group.name = 'clouds';
  const count = 11;
  for (let i = 0; i < count; i++) {
    const b = new GeoBuilder();
    const puffs = rng.int(4, 7);
    const len = rng.range(10, 22);
    for (let k = 0; k < puffs; k++) {
      const t = puffs === 1 ? 0.5 : k / (puffs - 1);
      const r = rng.range(3.2, 6.0) * (1 - Math.abs(t - 0.5) * 0.9);
      const g = blob(r, { detail: 3, amp: 0.12, freq: 1.2, seed: rng.range(0, 100), flatBottom: -r * 0.25 });
      b.add(g, {
        m: T((t - 0.5) * len, rng.range(-0.4, 1.2) + r * 0.25, rng.jitter(2.0)),
        colorFn: (p) => new THREE.Color().setScalar(THREE.MathUtils.clamp(0.82 + (p.y + 2) * 0.05, 0.8, 1.0)),
      });
    }
    const mesh = new THREE.Mesh(b.build(), material);
    const ang = (i / count) * Math.PI * 2 + rng.jitter(0.25);
    const dist = rng.range(170, 260);
    mesh.position.set(Math.cos(ang) * dist, rng.range(28, 55), Math.sin(ang) * dist);
    mesh.lookAt(0, mesh.position.y, 0);
    mesh.scale.setScalar(rng.range(0.9, 1.5));
    mesh.userData.drift = rng.range(0.4, 1.0);
    group.add(mesh);
  }
  return { group, material };
}
