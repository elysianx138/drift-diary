import * as THREE from 'three';
import { U, GLSL_NOISE } from '../render/materials';
import { P } from '../core/palette';
import type { DepthMap } from './depth';

// ---------------------------------------------------------------------------
// 风格化海水：按地形深度着色（浅滩透明青绿 → 深海蓝），岸边一圈泡沫、向岸推进的浪线、阳光碎金。
// 池塘复用同一个着色器，只是更安静。
// ---------------------------------------------------------------------------

const vert = /* glsl */ `
uniform float uTime;
uniform float uSwell;
attribute float aOnsen;
varying vec3 vWorld;
varying float vOnsen;
#include <fog_pars_vertex>
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.y += (sin(wp.x * 0.21 + uTime * 0.7) * 0.5 + sin(wp.z * 0.27 - uTime * 0.55) * 0.5) * 0.045 * uSwell;
  vWorld = wp.xyz;
  vOnsen = aOnsen;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const frag = /* glsl */ `
uniform float uTime;
uniform float uNight;
uniform sampler2D uHeight;
uniform vec2 uHeightMin;
uniform float uHeightSize;
uniform sampler2D uHeight2;
uniform vec2 uHeightMin2;
uniform float uHeightSize2;
uniform vec2 uFocus;
uniform float uLevel;
uniform float uCalm;
uniform vec3 uShallow;
uniform vec3 uMid;
uniform vec3 uDeep;
uniform vec3 uOnsenShallow;
uniform vec3 uOnsenMid;
uniform vec3 uOnsenDeep;
uniform vec3 uFoam;
uniform vec3 uSunDir;
uniform vec3 uSpecDir;
uniform vec3 uMoonDir;
uniform vec3 uSunColor;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform float uAlphaShallow;
uniform float uCloudShadow;
varying vec3 vWorld;
varying float vOnsen;
#include <fog_pars_fragment>
${GLSL_NOISE}

// 近处用精细的水深贴图，外面用粗的，再外面是远海海床
float terrainH(vec2 xz) {
  vec2 uv = (xz - uHeightMin) / uHeightSize;
  if (uv.x > 0.002 && uv.y > 0.002 && uv.x < 0.998 && uv.y < 0.998) return texture2D(uHeight, uv).r;
  vec2 uv2 = (xz - uHeightMin2) / uHeightSize2;
  if (uv2.x > 0.002 && uv2.y > 0.002 && uv2.x < 0.998 && uv2.y < 0.998) return texture2D(uHeight2, uv2).r;
  return -5.0;
}

float waveH(vec2 p, float t) {
  float h = 0.0;
  h += (mt_vnoise2(p * 0.55 + vec2(t * 0.18, -t * 0.12)) - 0.5) * 1.2;
  h += (mt_vnoise2(p * 1.3 - vec2(t * 0.3, t * 0.21)) - 0.5) * 0.6;
  h += (mt_vnoise2(p * 3.1 + vec2(-t * 0.42, t * 0.37)) - 0.5) * 0.22;
  h += sin(dot(p, vec2(0.83, 0.56)) * 0.9 + t * 1.1) * 0.12;
  return h;
}

void main() {
  float t = uTime;
  vec2 p = vWorld.xz;
  float hT = terrainH(p);
  float depth = uLevel - hT;
  float dist = length(cameraPosition - vWorld);
  // 远处的波纹逐渐抹平，避免成片的条纹
  float ripple = mix(1.0, 0.25, uCalm) * mix(1.0, 0.25, smoothstep(25.0, 160.0, dist));

  // 法线：数值求导
  float e = 0.1;
  float h0 = waveH(p, t);
  float hx = waveH(p + vec2(e, 0.0), t);
  float hz = waveH(p + vec2(0.0, e), t);
  vec3 n = normalize(vec3(-(hx - h0) / e * 0.045 * ripple, 1.0, -(hz - h0) / e * 0.045 * ripple));

  vec3 V = normalize(cameraPosition - vWorld);
  float ndv = clamp(dot(n, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 5.0);

  // 深浅颜色（淡水与温泉按顶点权重自然柔边过渡，绝无方格接缝）
  vec3 shCol = mix(uShallow, uOnsenShallow, vOnsen);
  vec3 mdCol = mix(uMid, uOnsenMid, vOnsen);
  vec3 dpCol = mix(uDeep, uOnsenDeep, vOnsen);
  vec3 col = mix(shCol, mdCol, smoothstep(0.05, 1.4, depth));
  col = mix(col, dpCol, smoothstep(1.0, 4.5, depth));
  // 远处更蓝更深一些，增加层次
  float far = smoothstep(30.0, 160.0, length(vWorld.xz - uFocus));
  col = mix(col, dpCol * 0.85, far * 0.4);

  float alpha = mix(mix(uAlphaShallow, 0.76, vOnsen), 1.0, smoothstep(0.0, 3.0, depth));

  // 天空反射（克制一些，保持水色饱和）
  vec3 R = reflect(-V, n);
  vec3 sky = mix(uSkyHorizon, uSkyZenith, smoothstep(0.0, 0.6, R.y));
  col = mix(col, sky, clamp(fres * 0.55 + 0.03, 0.0, 1.0));

  // 漫反射：水面也受一点阳光；飘过的云在海面投下大片柔和的影子
  float diff = clamp(dot(n, uSunDir), 0.0, 1.0);
  col *= 0.82 + 0.25 * diff;
  col *= 1.0 - mt_cloud(vWorld, t) * 0.22 * uCloudShadow;

  // 白天：太阳碎金
  float dayK = 1.0 - smoothstep(0.3, 0.9, uNight);
  vec3 H = normalize(uSpecDir + V);
  float ndh = clamp(dot(n, H), 0.0, 1.0);
  float spec = pow(ndh, 360.0) * 9.0 * dayK;
  float glint = step(0.86, mt_vnoise2(p * 8.0 + t * 1.6)) * pow(ndh, 70.0) * 2.2 * dayK;
  col += uSunColor * (spec + glint);
  alpha = clamp(alpha + spec * 0.5 + glint * 0.3, 0.0, 1.0);

  // 夜里：一条窄而长、碎成粼粼波光的月光路
  float nightK = smoothstep(0.3, 0.9, uNight);
  if (nightK > 0.0) {
    vec3 Rm = reflect(-V, n);
    float azR = atan(Rm.z, Rm.x);
    float azM = atan(uMoonDir.z, uMoonDir.x);
    float dAz = abs(mod(azR - azM + 3.14159265, 6.2831853) - 3.14159265);
    float dEl = asin(clamp(Rm.y, -1.0, 1.0)) - asin(clamp(uMoonDir.y, -1.0, 1.0));
    float path = exp(-pow(dAz / 0.07, 2.0)) * exp(-pow(dEl / 0.2, 2.0));
    float shimmer = 0.18 + 1.5 * step(0.62, mt_vnoise2(p * vec2(3.5, 9.0) + vec2(t * 0.9, -t * 1.4)));
    vec3 moonCol = vec3(0.86, 0.91, 1.0);
    col += moonCol * path * shimmer * 0.95 * nightK;
    // 零星的冷色微光
    float far = step(0.93, mt_vnoise2(p * 7.0 + t * 1.2)) * pow(ndh, 30.0) * 0.5;
    col += moonCol * far * nightK;
  }

  // 泡沫：岸线一圈实心 + 推向岸边的浪线（被噪声打断）
  float foam = 0.0;
  if (depth > -0.5) {
    float br = mt_vnoise2(p * 0.7 + vec2(t * 0.12, 0.0));
    float br2 = mt_vnoise2(p * 1.9 - vec2(0.0, t * 0.15));
    float lineW = mix(1.0, 0.0, uCalm);
    // 一条随浪进退的岸线
    float swash = 0.03 + 0.035 * sin(t * 0.9 + br * 5.0);
    float edge = 1.0 - smoothstep(swash, swash + 0.035 + br2 * 0.04, depth);
    // 岸边一圈柔和的浅白
    float wash = (1.0 - smoothstep(0.0, 0.22, depth)) * 0.16 * lineW;
    // 向岸推进的柔和浪线
    float phase = depth * 6.0 + t * 1.0 + br * 2.6;
    float band = smoothstep(0.7, 0.96, sin(phase)) * (1.0 - smoothstep(0.08, 0.55, depth));
    band *= smoothstep(0.35, 0.7, br2) * 0.55 * lineW;
    foam = clamp(max(edge, max(band, wash)), 0.0, 1.0);
  }
  col = mix(col, uFoam * mix(1.0, 0.22, uNight), foam * mix(0.9, 0.6, uNight));
  alpha = max(alpha, foam * 0.9);

  gl_FragColor = vec4(col, alpha);
  #include <fog_fragment>
}
`;

export interface WaterOpts {
  level: number;
  depth: DepthMap;
  calm?: number;
  shallow?: THREE.ColorRepresentation;
  mid?: THREE.ColorRepresentation;
  deep?: THREE.ColorRepresentation;
  alphaShallow?: number;
  swell?: number;
}

export function makeWaterMaterial(o: WaterOpts): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    transparent: true,
    depthWrite: true,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uLevel: { value: 0 },
        uCalm: { value: 0 },
        uSwell: { value: 1 },
        uShallow: { value: new THREE.Color() },
        uMid: { value: new THREE.Color() },
        uDeep: { value: new THREE.Color() },
        uOnsenShallow: { value: new THREE.Color('#e4f7f3') },
        uOnsenMid: { value: new THREE.Color('#9fd8d6') },
        uOnsenDeep: { value: new THREE.Color('#6db3bc') },
        uFoam: { value: new THREE.Color(P.foam) },
        uAlphaShallow: { value: 0.3 },
      },
    ]),
  });
  // 共享 uniform 直接引用同一对象（merge 会克隆，这里重新指回去）
  m.uniforms.uTime = U.uTime;
  m.uniforms.uNight = U.uNight;
  m.uniforms.uSunDir = U.uSunDir;
  m.uniforms.uSpecDir = U.uSpecDir;
  m.uniforms.uMoonDir = U.uMoonDir;
  m.uniforms.uCloudShadow = U.uCloudShadow;
  m.uniforms.uSunColor = U.uSunColor;
  m.uniforms.uSkyZenith = U.uSkyZenith;
  m.uniforms.uSkyHorizon = U.uSkyHorizon;
  // 水深贴图的 uniform 直接共用（贴图跟着镜头挪动时所有水面一起更新）
  Object.assign(m.uniforms, o.depth.uniforms);
  m.uniforms.uFocus = U.uFocus;
  m.uniforms.uLevel.value = o.level;
  m.uniforms.uCalm.value = o.calm ?? 0;
  m.uniforms.uSwell.value = o.swell ?? 1;
  m.uniforms.uAlphaShallow.value = o.alphaShallow ?? 0.3;
  (m.uniforms.uShallow.value as THREE.Color).set(o.shallow ?? P.waterShallow);
  (m.uniforms.uMid.value as THREE.Color).set(o.mid ?? P.waterMid);
  (m.uniforms.uDeep.value as THREE.Color).set(o.deep ?? P.waterDeep);
  return m;
}

/** 圆形海面：跟着镜头走（着色按世界坐标算，挪动看不出来） */
export function buildSea(depth: DepthMap): THREE.Mesh {
  const geo = new THREE.CircleGeometry(900, 160, 0, Math.PI * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = makeWaterMaterial({ level: 0, depth });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sea';
  mesh.renderOrder = 2;
  mesh.userData.treatAsOpaque = true;
  return mesh;
}
