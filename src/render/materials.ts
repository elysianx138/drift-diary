import * as THREE from 'three';
import { P } from '../core/palette';

// ---------------------------------------------------------------------------
// 全局共享 uniform：时间、风、昼夜、天空色。所有自定义材质都引用同一份对象。
// ---------------------------------------------------------------------------
export const U = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  uWind: { value: 1 },
  uWaterLevel: { value: 0 },
  uWaterTint: { value: new THREE.Color(P.waterMid) },
  uDeepTint: { value: new THREE.Color(P.waterDeep) },
  uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.3).normalize() },
  /** 水面高光方向（太阳） */
  uSpecDir: { value: new THREE.Vector3(0.5, 0.6, 0.3).normalize() },
  /** 低垂的月亮方向：夜里在海面上拉出一条月光路 */
  uMoonDir: { value: new THREE.Vector3(-0.5, 0.15, -0.8).normalize() },
  uSunColor: { value: new THREE.Color('#ffe2b8') },
  uSkyZenith: { value: new THREE.Color('#8ec5e8') },
  uSkyHorizon: { value: new THREE.Color('#fde6c8') },
  uLampColor: { value: new THREE.Color(P.lampGlow) },
  uCaustics: { value: 1 },
  /** 云影强度：白天有缓慢飘过的云影，夜里关闭 */
  uCloudShadow: { value: 1 },
  /** 镜头看着的地方（水面远近的色调以它为中心） */
  uFocus: { value: new THREE.Vector2() },
  /** 四季与雨雪着色平滑过渡权重（0..1） */
  uSeasonSpring: { value: 0 },
  uSeasonAutumn: { value: 0 },
  uSeasonWinter: { value: 0 },
  uRainWet: { value: 0 },
};

export const GLSL_NOISE = /* glsl */ `
float mt_hash13(vec3 p3){ p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float mt_hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float mt_vnoise(vec3 p){
  vec3 i = floor(p); vec3 f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(mt_hash13(i), mt_hash13(i+vec3(1,0,0)), f.x), mix(mt_hash13(i+vec3(0,1,0)), mt_hash13(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(mt_hash13(i+vec3(0,0,1)), mt_hash13(i+vec3(1,0,1)), f.x), mix(mt_hash13(i+vec3(0,1,1)), mt_hash13(i+vec3(1,1,1)), f.x), f.y), f.z);
}
float mt_vnoise2(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mt_hash12(i), mt_hash12(i+vec2(1,0)), f.x), mix(mt_hash12(i+vec2(0,1)), mt_hash12(i+vec2(1,1)), f.x), f.y);
}
float mt_cloud(vec3 wp, float t){
  vec2 p = wp.xz * 0.03 + vec2(t * 0.011, t * 0.005);
  float n = mt_vnoise2(p) * 0.62 + mt_vnoise2(p * 2.3 + 7.1) * 0.38;
  return smoothstep(0.52, 0.72, n);
}
float mt_caustic(vec2 p, float t){
  vec2 q = p * 1.15;
  float a = sin(q.x * 1.31 + t * 0.9 + sin(q.y * 1.73 + t * 0.63) * 1.4);
  float b = sin(q.y * 1.17 - t * 0.77 + sin(q.x * 1.53 - t * 0.51) * 1.4);
  float c = sin((q.x + q.y) * 0.97 + t * 0.55 + sin(q.x * 0.7 - t * 0.4));
  float v = abs(a + b + c) / 3.0;
  return pow(1.0 - v, 9.0);
}
`;

export interface MatOpts {
  roughness?: number;
  metalness?: number;
  /** 世界空间噪声扰动漫反射色（灰泥、地面的手绘颗粒感） */
  painterly?: number;
  painterlyScale?: number;
  /** 树叶/灌木：带 wind 顶点属性的整体摆动 */
  foliageWind?: boolean;
  /** 树冠与灌木叶片：参与四季色彩变幻（春樱粉、秋枫金红、冬雪覆顶） */
  leafColor?: boolean;
  /** 草叶：实例化 + 根部到叶尖渐变 + 阵风 */
  grass?: boolean;
  /** 花：实例化 + 阵风，只有花头（tint 属性）吃实例色 */
  flower?: boolean;
  /** 地形：水下着色 + 焦散 */
  underwater?: boolean;
  /** 窗玻璃：天空反射 + 夜晚暖光（glow 顶点属性） */
  glass?: boolean;
  /** 背光透射（叶片） */
  translucency?: number;
  side?: THREE.Side;
  flatShading?: boolean;
  /** 向上的柔和天光增益，避免阴影侧发闷 */
  wrap?: number;
  /** 世界空间手绘微肌理与法线浮雕（彻底去除纯色塑料感） */
  grain?: 'wood' | 'plaster' | 'stone' | 'canvas' | 'roof';
}

export function makeMaterial(opts: MatOpts = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: opts.roughness ?? 0.86,
    metalness: opts.metalness ?? 0,
    side: opts.side ?? THREE.FrontSide,
    flatShading: opts.flatShading ?? false,
  });
  const defines: string[] = [];
  if (opts.painterly) defines.push('MT_PAINTERLY');
  if (opts.foliageWind) defines.push('MT_FOLIAGE');
  if (opts.foliageWind || opts.leafColor) defines.push('MT_LEAF');
  if (opts.grass) defines.push('MT_GRASS');
  if (opts.flower) defines.push('MT_FLOWER');
  if (opts.underwater) defines.push('MT_UNDERWATER');
  if (opts.glass) defines.push('MT_GLASS');
  if (opts.translucency) defines.push('MT_TRANSLUCENT');
  if (opts.grain) defines.push('MT_GRAIN', `MT_GRAIN_${opts.grain.toUpperCase()}`);
  const key = defines.join('|') + `|${opts.painterly ?? 0}|${opts.painterlyScale ?? 1}|${opts.translucency ?? 0}`;

  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U);
    shader.uniforms.uPainterly = { value: opts.painterly ?? 0 };
    shader.uniforms.uPainterlyScale = { value: opts.painterlyScale ?? 1 };
    shader.uniforms.uTranslucency = { value: opts.translucency ?? 0 };
    const defs = defines.map((d) => `#define ${d}`).join('\n') + '\n';

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `${defs}
#include <common>
uniform float uTime;
uniform float uWind;
varying vec3 vMtWorld;
varying vec3 vMtNormalW;
varying float vMtH;
${GLSL_NOISE}
#ifdef MT_FOLIAGE
attribute float wind;
#endif
#ifdef MT_FLOWER
attribute float tint;
#endif
#ifdef MT_GLASS
attribute float glow;
varying float vMtGlow;
#endif
`,
      )
      .replace(
        '#include <color_vertex>',
        /* glsl */ `
#include <color_vertex>
#if defined(MT_FLOWER) && defined(USE_INSTANCING_COLOR)
  vColor.rgb = color * mix(vec3(1.0), instanceColor.rgb, tint);
#endif
`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
#include <begin_vertex>
vMtH = position.y;
#ifdef MT_FOLIAGE
{
  vec4 wp0 = modelMatrix * vec4(position, 1.0);
  float ph = uTime * 1.3 + wp0.x * 0.31 + wp0.z * 0.23;
  float gust = mt_vnoise(vec3(wp0.x * 0.08 - uTime * 0.35, wp0.z * 0.08, uTime * 0.1));
  vec2 sway = vec2(sin(ph), cos(ph * 0.87 + 1.7)) * (0.035 + gust * 0.06);
  sway += vec2(sin(uTime * 4.1 + wp0.y * 3.0 + wp0.x * 2.0), cos(uTime * 3.7 + wp0.z * 2.6)) * 0.012;
  transformed.xz += sway * wind * uWind;
  transformed.y += sin(ph * 1.3) * 0.01 * wind * uWind;
}
#endif
#if defined(MT_GRASS) || defined(MT_FLOWER)
{
  vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  mat3 im = mat3(instanceMatrix);
  #ifdef MT_FLOWER
    float h = clamp(position.y / 0.42, 0.0, 1.3);
    float hw = length(im[1]) * 0.42;
  #else
    float h = position.y;
    float hw = length(im[1]);
  #endif
  float bend = h * h;
  float gust = mt_vnoise(vec3(ip.x * 0.12 - uTime * 0.8, ip.z * 0.12 - uTime * 0.35, 0.0));
  float flutter = sin(uTime * 2.3 + ip.x * 0.7 + ip.z * 0.5) * 0.3 + sin(uTime * 5.1 + ip.x * 1.9) * 0.08;
  vec3 worldDisp = vec3(0.85, 0.0, 0.45) * (gust * 0.55 + flutter * 0.25) * bend * 0.75 * hw * uWind;
  worldDisp.y = -length(worldDisp.xz) * 0.35 * bend;
  transformed += inverse(im) * worldDisp;
}
#endif
#ifdef MT_GLASS
vMtGlow = glow;
#endif
`,
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
#include <project_vertex>
{
  vec4 mtw = vec4(transformed, 1.0);
  vec3 mtn = objectNormal;
  #ifdef USE_INSTANCING
    mtw = instanceMatrix * mtw;
    mtn = mat3(instanceMatrix) * mtn;
  #endif
  mtw = modelMatrix * mtw;
  vMtWorld = mtw.xyz;
  vMtNormalW = normalize(mat3(modelMatrix) * mtn);
}
`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `${defs}
#include <common>
uniform float uTime;
uniform float uNight;
uniform float uPainterly;
uniform float uPainterlyScale;
uniform float uTranslucency;
uniform float uWaterLevel;
uniform vec3 uWaterTint;
uniform vec3 uDeepTint;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uLampColor;
uniform float uCaustics;
uniform float uCloudShadow;
uniform float uSeasonSpring;
uniform float uSeasonAutumn;
uniform float uSeasonWinter;
uniform float uRainWet;
varying vec3 vMtWorld;
varying vec3 vMtNormalW;
varying float vMtH;
#ifdef MT_GLASS
varying float vMtGlow;
#endif
${GLSL_NOISE}
#ifdef MT_GRAIN
float mt_grainHeight(vec3 p) {
  #if defined(MT_GRAIN_WOOD)
    float ring = mt_vnoise(vec3(p.x * 16.0, p.y * 3.2, p.z * 16.0));
    float fine = mt_vnoise(vec3(p.x * 46.0, p.y * 7.5, p.z * 46.0));
    return ring * 0.65 + fine * 0.35;
  #elif defined(MT_GRAIN_PLASTER)
    return mt_vnoise(p * 6.5) * 0.58 + mt_vnoise(p * 22.0) * 0.42;
  #elif defined(MT_GRAIN_STONE)
    return mt_vnoise(p * 12.0) * 0.52 + mt_vnoise(p * 34.0) * 0.48;
  #elif defined(MT_GRAIN_CANVAS)
    float w1 = sin(p.x * 86.0) * sin(p.z * 86.0);
    float w2 = sin(p.y * 86.0) * sin((p.x + p.z) * 62.0);
    return 0.5 + (w1 + w2) * 0.25 + (mt_vnoise(p * 14.0) - 0.5) * 0.35;
  #else
    // 陶瓦屋顶：细腻手绘瓦陇起伏 + 陶瓷微颗粒
    float tile = 0.5 + 0.5 * sin(p.y * 26.0 + mt_vnoise(p * 3.5) * 1.4);
    return tile * 0.38 + mt_vnoise(p * 10.5) * 0.42 + mt_vnoise(p * 28.0) * 0.2;
  #endif
}
#endif
`,
      )
      .replace(
        '#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin.replace(
          'getDirectionalLightInfo( directionalLight, directLight );',
          'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= 1.0 - mt_cloud( vMtWorld, uTime ) * 0.42 * uCloudShadow;',
        ),
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
#include <color_fragment>
#ifdef MT_PAINTERLY
{
  vec3 q = vMtWorld * uPainterlyScale;
  float mtDist = length(cameraPosition - vMtWorld);
  float mtNear = 1.0 - smoothstep(14.0, 42.0, mtDist);
  float low = mt_vnoise(q * 0.9);
  float mid = mt_vnoise(q * 2.8);
  float hi = mt_vnoise(q * 7.5);
  float n = mix(low, low * 0.65 + mid * 0.27 + hi * 0.08, mtNear);
  diffuseColor.rgb *= 1.0 + (n - 0.5) * uPainterly * (0.55 + 0.45 * mtNear);
}
#endif
#ifdef MT_GRAIN
{
  float mtDist = length(cameraPosition - vMtWorld);
  float mtNear = 1.0 - smoothstep(12.0, 38.0, mtDist);
  float g = mt_grainHeight(vMtWorld);
  #if defined(MT_GRAIN_WOOD)
    diffuseColor.rgb *= 1.0 + (g - 0.5) * 0.10 * mtNear;
  #elif defined(MT_GRAIN_STONE)
    diffuseColor.rgb *= 1.0 + (g - 0.5) * 0.12 * mtNear;
    // 石基与近地石块点缀极轻温润青苔包浆（冬雪季退隐），彻底告别生硬贴地感
    float mossMask = smoothstep(1.35, 0.48, vMtWorld.y) * smoothstep(0.42, 0.78, mt_vnoise(vMtWorld * 2.4)) * (1.0 - uSeasonWinter * 0.85);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.84, 1.02, 0.78), mossMask * (0.24 + uRainWet * 0.12));
  #elif defined(MT_GRAIN_CANVAS)
    diffuseColor.rgb *= 1.0 + (g - 0.5) * 0.06 * mtNear;
  #elif defined(MT_GRAIN_PLASTER)
    diffuseColor.rgb *= 1.0 + (g - 0.5) * 0.045 * mtNear;
    // 灰泥墙脚微暖自然过渡
    float baseWarm = smoothstep(1.15, 0.5, vMtWorld.y) * (1.0 - uSeasonWinter * 0.7);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.96, 0.95, 0.93), baseWarm * 0.36);
  #else
    diffuseColor.rgb *= 1.0 + (g - 0.5) * 0.075 * mtNear;
  #endif
}
#endif
#ifdef MT_GRASS
{
  float t = clamp(vMtH, 0.0, 1.0);
  diffuseColor.rgb *= mix(0.8, 1.1, smoothstep(0.0, 1.0, t));
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.1, 1.07, 0.82), smoothstep(0.6, 1.0, t) * 0.45);
  if (uSeasonSpring > 0.001) {
    float spN = mt_vnoise2(vMtWorld.xz * 0.55);
    vec3 spCol = mix(diffuseColor.rgb * vec3(0.95, 1.12, 0.92), vec3(1.0, 0.78, 0.86), smoothstep(0.72, 0.92, spN) * smoothstep(0.5, 1.0, t) * 0.55);
    diffuseColor.rgb = mix(diffuseColor.rgb, spCol, uSeasonSpring);
  }
  if (uSeasonAutumn > 0.001) {
    float auN = mt_vnoise2(vMtWorld.xz * 0.25);
    vec3 auCol = mix(vec3(0.82, 0.68, 0.34), vec3(0.88, 0.54, 0.28), smoothstep(0.35, 0.78, auN));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, auCol, 0.76), uSeasonAutumn);
  }
  if (uSeasonWinter > 0.001) {
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.96, 1.0), uSeasonWinter * (0.58 + 0.36 * t));
  }
}
#endif
#ifdef MT_LEAF
{
  if (uSeasonSpring > 0.001) {
    float treeId = mt_vnoise(floor(vMtWorld * 0.22 + 0.5) * 3.7);
    float blossom = smoothstep(0.36, 0.56, treeId);
    float petalTone = mt_vnoise(vMtWorld * 1.6);
    vec3 sakura = mix(vec3(0.99, 0.68, 0.79), vec3(1.0, 0.89, 0.94), petalTone);
    vec3 sprout = diffuseColor.rgb * vec3(0.96, 1.12, 0.92);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(sprout, sakura, blossom * 0.92), uSeasonSpring);
  }
  if (uSeasonAutumn > 0.001) {
    float au = clamp(mt_vnoise(vMtWorld * 0.15) * 0.68 + mt_vnoise(vMtWorld * 0.8) * 0.32, 0.0, 1.0);
    vec3 ginkgo = vec3(0.96, 0.76, 0.24);
    vec3 amber = vec3(0.92, 0.46, 0.20);
    vec3 crimson = vec3(0.82, 0.24, 0.19);
    vec3 autLeaf = au < 0.5 ? mix(ginkgo, amber, au * 2.0) : mix(amber, crimson, (au - 0.5) * 2.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, autLeaf, uSeasonAutumn * 0.88);
  }
}
#endif
#ifdef MT_UNDERWATER
if (vMtWorld.y > 0.48) {
  float flatGrass = smoothstep(0.68, 0.88, vMtNormalW.y) * smoothstep(0.52, 0.95, vMtWorld.y);
  if (uSeasonAutumn > 0.001) {
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.65, 0.36), flatGrass * uSeasonAutumn * 0.62);
  }
  if (uSeasonWinter > 0.001) {
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.96, 1.0), flatGrass * uSeasonWinter * 0.82);
  }
}
#endif
#if !defined(MT_GLASS) && !defined(MT_FLOWER) && !defined(MT_GRASS)
if (vMtWorld.y > 0.45) {
  if (uSeasonWinter > 0.001 && vMtNormalW.y > 0.32) {
    float sn = mt_vnoise(vMtWorld * 1.6) * 0.22 + mt_vnoise(vMtWorld * 5.2) * 0.1;
    float snowK = smoothstep(0.50 - uSeasonWinter * 0.16, 0.74, vMtNormalW.y + sn * 0.42) * uSeasonWinter;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.94, 0.97, 1.0), snowK * 0.88);
  }
  if (uRainWet > 0.001) {
    diffuseColor.rgb *= 1.0 - uRainWet * 0.08;
  }
}
#endif
`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        /* glsl */ `
#include <normal_fragment_begin>
#if (defined(MT_GRASS) || defined(MT_FLOWER)) && defined(DOUBLE_SIDED)
  // 草叶法线朝上，双面渲染时不翻转背面法线，避免背光面发黑
  normal = normalize(vNormal);
#endif
`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
#include <normal_fragment_maps>
#ifdef MT_GRAIN
{
  float mtDist = length(cameraPosition - vMtWorld);
  float mtNear = 1.0 - smoothstep(12.0, 36.0, mtDist);
  if (mtNear > 0.002) {
    float h0 = mt_grainHeight(vMtWorld);
    vec3 posDx = dFdx(vViewPosition);
    vec3 posDy = dFdy(vViewPosition);
    vec3 r1 = cross(posDy, normal);
    vec3 r2 = cross(normal, posDx);
    float det = dot(posDx, r1);
    if (abs(det) > 1e-6) {
      float dhx = dFdx(h0);
      float dhy = dFdy(h0);
      #if defined(MT_GRAIN_STONE)
        float bScale = 0.058;
      #elif defined(MT_GRAIN_WOOD)
        float bScale = 0.048;
      #elif defined(MT_GRAIN_CANVAS)
        float bScale = 0.032;
      #elif defined(MT_GRAIN_PLASTER)
        float bScale = 0.030;
      #else
        float bScale = 0.034;
      #endif
      vec3 surfGrad = sign(det) * (dhx * r1 + dhy * r2);
      normal = normalize(abs(det) * normal - surfGrad * (bScale * mtNear));
    }
  }
}
#endif
`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
#include <roughnessmap_fragment>
#ifdef MT_GRAIN
{
  float mtDist = length(cameraPosition - vMtWorld);
  float mtNear = 1.0 - smoothstep(12.0, 36.0, mtDist);
  float rg = mt_grainHeight(vMtWorld);
  roughnessFactor = clamp(roughnessFactor + (rg - 0.5) * 0.09 * mtNear - uRainWet * 0.24, 0.24, 0.96);
}
#endif
`,
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
#ifdef MT_GRAIN
{
  vec3 N = normalize(vMtNormalW);
  vec3 V = normalize(cameraPosition - vMtWorld);
  float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.8);
  #if defined(MT_GRAIN_CANVAS)
    // 亚麻/棉布织物柔和绒面边缘泛光
    outgoingLight += diffuseColor.rgb * (0.14 * rim) * mix(uSunColor, vec3(0.7, 0.78, 0.95), uNight * 0.65);
  #else
    // 手绘微缩模型温润边缘微高光（让倒角与雕塑轮廓更立体）
    outgoingLight += diffuseColor.rgb * (0.075 * rim) * mix(uSunColor, vec3(0.65, 0.74, 0.92), uNight * 0.7);
  #endif
}
#endif
#ifdef MT_TRANSLUCENT
{
  vec3 V = normalize(cameraPosition - vMtWorld);
  float back = pow(clamp(dot(-V, uSunDir), 0.0, 1.0), 3.0);
  float rim = pow(1.0 - clamp(dot(normalize(vMtNormalW), V), 0.0, 1.0), 2.0);
  outgoingLight += diffuseColor.rgb * uSunColor * (back * 0.55 + rim * 0.12) * uTranslucency * (1.0 - uNight * 0.85);
}
#endif
#ifdef MT_UNDERWATER
{
  float depth = uWaterLevel - vMtWorld.y;
  if (depth > 0.0) {
    float k = 1.0 - exp(-depth * 0.75);
    vec3 tint = mix(uWaterTint, uDeepTint, smoothstep(0.4, 3.5, depth));
    outgoingLight = mix(outgoingLight, outgoingLight * tint * 1.25 + tint * 0.06, k);
    float c = mt_caustic(vMtWorld.xz, uTime * 0.9);
    float fade = (1.0 - smoothstep(0.0, 2.8, depth)) * smoothstep(0.0, 0.25, depth);
    outgoingLight += c * fade * 0.55 * uSunColor * uCaustics * (1.0 - uNight * 0.9);
  }
}
#endif
#ifdef MT_GLASS
{
  vec3 N = normalize(vMtNormalW);
  vec3 V = normalize(cameraPosition - vMtWorld);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uSkyHorizon, uSkyZenith, smoothstep(-0.05, 0.7, R.y));
  sky = mix(vec3(0.16, 0.22, 0.17), sky, smoothstep(-0.25, 0.02, R.y));
  float fres = 0.18 + 0.82 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
  // 一道斜向高光条，让窗户看起来像真的玻璃
  float streak = smoothstep(0.92, 1.0, sin(dot(vMtWorld, vec3(1.3, 1.9, 1.1)) * 1.7)) * 0.35;
  vec3 refl = sky * (fres + streak) * (1.0 - uNight * 0.75);
  float lit = vMtGlow * uNight;
  // 每扇窗拥有微微错落的室内暖色温（蜜糖黄 / 壁炉暖橘 / 奶油台灯白）与下半窗台微亮层次
  float winSeed = mt_hash13(floor(vMtWorld * 1.15));
  vec3 warmTone = mix(vec3(1.06, 0.88, 0.68), vec3(1.0, 0.96, 0.86), winSeed);
  float verticalGrad = 0.88 + 0.24 * (1.0 - fract(vMtWorld.y * 0.9));
  vec3 inside = uLampColor * warmTone * verticalGrad * (1.55 + 0.35 * sin(uTime * 1.2 + winSeed * 18.0)) * lit;
  outgoingLight = outgoingLight * (1.0 - lit * 0.7) + refl + inside;
}
#endif
#include <opaque_fragment>
`,
      );
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/** 自发光小灯泡：白天微亮，夜晚很亮（触发泛光） */
export function makeBulbMaterial(day = 1.1, night = 9.0): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = U.uNight;
    shader.uniforms.uDay = { value: day };
    shader.uniforms.uNightK = { value: night };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nuniform float uDay;\nuniform float uNightK;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(uDay, uNightK, uNight);');
  };
  m.customProgramCacheKey = () => `bulb${day}_${night}`;
  return m;
}

// 共享材质实例
export const M = {
  solid: makeMaterial({ painterly: 0.06, painterlyScale: 1.0 }),
  plaster: makeMaterial({ painterly: 0.07, painterlyScale: 1.4, roughness: 0.9, grain: 'plaster' }),
  wood: makeMaterial({ painterly: 0.08, painterlyScale: 2.0, roughness: 0.78, grain: 'wood' }),
  stone: makeMaterial({ painterly: 0.10, painterlyScale: 1.8, roughness: 0.88, grain: 'stone' }),
  roof: (() => {
    const r = makeMaterial({ painterly: 0.05, painterlyScale: 1.3, roughness: 0.70, grain: 'roof' });
    r.polygonOffset = true;
    r.polygonOffsetFactor = -0.6;
    r.polygonOffsetUnits = -0.6;
    return r;
  })(),
  metal: makeMaterial({ roughness: 0.38, metalness: 0.42 }),
  canvas: makeMaterial({ painterly: 0.04, painterlyScale: 3.2, roughness: 0.94, side: THREE.DoubleSide, translucency: 0.35, grain: 'canvas' }),
  glass: makeMaterial({ glass: true, roughness: 0.15 }),
  foliage: makeMaterial({ foliageWind: true, leafColor: true, translucency: 0.9, painterly: 0.08, painterlyScale: 1.1, roughness: 0.93 }),
  foliageStatic: makeMaterial({ leafColor: true, translucency: 0.7, painterly: 0.07, painterlyScale: 1.2, roughness: 0.93 }),
  grass: makeMaterial({ grass: true, translucency: 0.6, roughness: 0.95, side: THREE.DoubleSide }),
  flower: makeMaterial({ flower: true, translucency: 0.5, roughness: 0.8, side: THREE.DoubleSide }),
  flowerStatic: makeMaterial({ translucency: 0.5, roughness: 0.8 }),
  bulb: makeBulbMaterial(0.55, 10.0),
  lantern: makeBulbMaterial(0.42, 6.0),
};
