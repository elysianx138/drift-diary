import * as THREE from 'three';
import { P } from '../core/palette';
import { createLeafClusterTexture } from './leafTexture';
import { getProceduralPbrMap, type PbrSurface } from './pbrMaps';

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
  /** 微量次表面/天光暗部漫射补光色（仅防死黑，保持深邃立体的冷暖明暗对比） */
  uShadowFill: { value: new THREE.Color('#8ea8cc') },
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
  envMapIntensity?: number;
  /** 世界空间噪声扰动漫反射色（灰泥、地面的手工微变化，按像素足迹抗锯齿过滤） */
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
  /** 克制的暗部柔光包裹（0..1）：防止背光死黑，同时保留扎实的建筑立体明暗体积 */
  wrap?: number;
  /** 世界空间微距材质肌理与法线浮雕（基于屏幕像素足迹 Nyquist 抗锯齿：近观极致细腻，远观零噪点） */
  grain?: 'wood' | 'plaster' | 'stone' | 'canvas' | 'roof';
  /** 颜色/Alpha 贴图（例如叶片卡片群的叶簇剪影贴图） */
  map?: THREE.Texture;
  /** Alpha 裁切阈值（> 0 时启用硬裁切，自动支持 PCSS 斑驳树影） */
  alphaTest?: number;
}

export function makeMaterial(opts: MatOpts = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: opts.roughness ?? 0.84,
    metalness: opts.metalness ?? 0,
    envMapIntensity: opts.envMapIntensity ?? 1.0,
    side: opts.side ?? THREE.FrontSide,
    flatShading: opts.flatShading ?? false,
    ...(opts.map ? { map: opts.map } : {}),
    ...(opts.alphaTest !== undefined ? { alphaTest: opts.alphaTest } : {}),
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
  if (opts.wrap) defines.push('MT_WRAP');
  const pbrSurface: PbrSurface | null =
    opts.grain === 'plaster' || opts.grain === 'stone' || opts.grain === 'wood' || opts.grain === 'roof' ? opts.grain : null;
  if (opts.grain) defines.push('MT_GRAIN', `MT_GRAIN_${opts.grain.toUpperCase()}`);
  if (pbrSurface) defines.push('MT_PBR_TRIPLANAR');
  const key =
    defines.join('|') +
    `|${opts.painterly ?? 0}|${opts.painterlyScale ?? 1}|${opts.translucency ?? 0}|${opts.wrap ?? 0}|${opts.envMapIntensity ?? 1}|${+!!opts.map}|${opts.alphaTest ?? 0}`;

  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U);
    shader.uniforms.uPainterly = { value: opts.painterly ?? 0 };
    shader.uniforms.uPainterlyScale = { value: opts.painterlyScale ?? 1 };
    shader.uniforms.uTranslucency = { value: opts.translucency ?? 0 };
    shader.uniforms.uWrap = { value: opts.wrap ?? 0 };
    shader.uniforms.uEnvScale = { value: opts.envMapIntensity ?? 1 };
    if (pbrSurface) {
      const pbr = getProceduralPbrMap(pbrSurface);
      shader.uniforms.uPbrMap = { value: pbr.texture };
      shader.uniforms.uPbrScale = { value: pbr.scale };
      shader.uniforms.uPbrNormalScale = { value: pbr.normalScale };
      shader.uniforms.uPbrCavity = { value: pbr.cavityStrength };
      shader.uniforms.uPbrRough = { value: pbr.roughStrength };
    }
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
uniform float uWrap;
uniform float uEnvScale;
uniform float uWaterLevel;
uniform vec3 uWaterTint;
uniform vec3 uDeepTint;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uShadowFill;
uniform vec3 uLampColor;
uniform float uCaustics;
uniform float uCloudShadow;
uniform float uSeasonSpring;
uniform float uSeasonAutumn;
uniform float uSeasonWinter;
uniform float uRainWet;
#ifdef MT_PBR_TRIPLANAR
uniform sampler2D uPbrMap;
uniform float uPbrScale;
uniform float uPbrNormalScale;
uniform float uPbrCavity;
uniform float uPbrRough;
#endif
varying vec3 vMtWorld;
varying vec3 vMtNormalW;
varying float vMtH;
#ifdef MT_GLASS
varying float vMtGlow;
#endif
${GLSL_NOISE}
float mt_band(float px, float freq) {
  return 1.0 - smoothstep(0.16, 0.46, px * freq);
}
#ifdef MT_GRAIN
float mt_grainHeight(vec3 p, float px) {
  #if defined(MT_GRAIN_WOOD)
    float w1 = mt_band(px, 13.5);
    float w2 = mt_band(px, 38.0);
    float ring = (mt_vnoise(vec3(p.x * 13.5, p.y * 2.8, p.z * 13.5)) - 0.5) * w1;
    float fine = (mt_vnoise(vec3(p.x * 38.0, p.y * 6.5, p.z * 38.0)) - 0.5) * w2;
    return 0.5 + ring * 0.66 + fine * 0.34;
  #elif defined(MT_GRAIN_PLASTER)
    // 手工抹刀灰泥起伏（中近景可见真实立体墙面感）+ 细腻矿物微粒（近景精致，远景自动滤除）
    float w1 = mt_band(px, 4.8);
    float w2 = mt_band(px, 18.5);
    return 0.5 + (mt_vnoise(p * 4.8) - 0.5) * 0.62 * w1 + (mt_vnoise(p * 18.5) - 0.5) * 0.38 * w2;
  #elif defined(MT_GRAIN_STONE)
    float w1 = mt_band(px, 8.5);
    float w2 = mt_band(px, 26.0);
    return 0.5 + (mt_vnoise(p * 8.5) - 0.5) * 0.58 * w1 + (mt_vnoise(p * 26.0) - 0.5) * 0.42 * w2;
  #elif defined(MT_GRAIN_CANVAS)
    float wWeave = mt_band(px, 68.0);
    float wFold = mt_band(px, 11.0);
    float w1 = sin(p.x * 68.0) * sin(p.z * 68.0);
    float w2 = sin(p.y * 68.0) * sin((p.x + p.z) * 50.0);
    return 0.5 + (w1 + w2) * 0.24 * wWeave + (mt_vnoise(p * 11.0) - 0.5) * 0.36 * wFold;
  #else
    // 陶瓦/石板屋顶（已有实体 3D 瓦片几何）：仅叠加平滑细腻的矿物釉面微起伏，避免与 3D 瓦棱产生二次高频摩尔噪点
    float wTile = mt_band(px, 6.5);
    float wFine = mt_band(px, 16.0);
    return 0.5 + (mt_vnoise(p * 6.5) - 0.5) * 0.68 * wTile + (mt_vnoise(p * 16.0) - 0.5) * 0.32 * wFine;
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
#if defined(MT_PAINTERLY) || defined(MT_GRAIN)
// 解析式平滑屏幕像素足迹（针对 30° 微距长焦校准）：连续 C∞ 无几何台阶二阶导数尖峰，杜绝 3D 瓦棱/石缝边缘闪烁白点
float mtPxSize = length(cameraPosition - vMtWorld) * 0.00072;
#endif
#ifdef MT_GRAIN
float mtGrainVal = mt_grainHeight(vMtWorld, mtPxSize);
float mtGrainDx = dFdx(mtGrainVal);
float mtGrainDy = dFdy(mtGrainVal);
#endif
#ifdef MT_PBR_TRIPLANAR
vec3 mtTriN = normalize(vMtNormalW);
vec3 mtTriW = mtTriN * mtTriN;
mtTriW *= mtTriW;
mtTriW /= max(mtTriW.x + mtTriW.y + mtTriW.z, 1e-5);
vec4 mtPbrX = texture2D(uPbrMap, vMtWorld.zy * uPbrScale);
vec4 mtPbrY = texture2D(uPbrMap, vMtWorld.xz * uPbrScale);
vec4 mtPbrZ = texture2D(uPbrMap, vMtWorld.xy * uPbrScale);
float mtPbrCavity = mtPbrX.b * mtTriW.x + mtPbrY.b * mtTriW.y + mtPbrZ.b * mtTriW.z;
float mtPbrRough = mtPbrX.a * mtTriW.x + mtPbrY.a * mtTriW.y + mtPbrZ.a * mtTriW.z;
diffuseColor.rgb *= 1.0 + (mtPbrCavity - 0.5) * uPbrCavity;
#endif
#ifdef MT_PAINTERLY
{
  vec3 q = vMtWorld * uPainterlyScale;
  float n =
    (mt_vnoise(q * 1.3) - 0.5) * 0.58 * mt_band(mtPxSize, 1.3 * uPainterlyScale) +
    (mt_vnoise(q * 4.7) - 0.5) * 0.28 * mt_band(mtPxSize, 4.7 * uPainterlyScale) +
    (mt_vnoise(q * 12.0) - 0.5) * 0.14 * mt_band(mtPxSize, 12.0 * uPainterlyScale);
  diffuseColor.rgb *= 1.0 + n * uPainterly;
}
#endif
#ifdef MT_GRAIN
{
  float gDelta = mtGrainVal - 0.5;
  #if defined(MT_GRAIN_WOOD)
    diffuseColor.rgb *= 1.0 + gDelta * 0.13;
  #elif defined(MT_GRAIN_STONE)
    diffuseColor.rgb *= 1.0 + gDelta * 0.15;
    // 石基与近地石块点缀自然温润青苔包浆（冬雪季退隐），增强实体微缩落地感
    float mossMask = smoothstep(1.32, 0.46, vMtWorld.y) * smoothstep(0.44, 0.78, mt_vnoise(vMtWorld * 2.3)) * (1.0 - uSeasonWinter * 0.85);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.84, 1.01, 0.78), mossMask * (0.26 + uRainWet * 0.14));
  #elif defined(MT_GRAIN_CANVAS)
    diffuseColor.rgb *= 1.0 + gDelta * 0.07;
  #elif defined(MT_GRAIN_PLASTER)
    diffuseColor.rgb *= 1.0 + gDelta * 0.065;
    // 灰泥墙根微沉大地包浆过渡，像真实微缩模型一样稳稳扎在石基与草地上
    float baseGround = smoothstep(1.12, 0.46, vMtWorld.y) * (1.0 - uSeasonWinter * 0.7);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.93, 0.91, 0.88), baseGround * 0.48);
  #else
    diffuseColor.rgb *= 1.0 + gDelta * 0.055;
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
#if (defined(MT_GRASS) || defined(MT_FLOWER) || defined(MT_LEAF)) && defined(DOUBLE_SIDED)
  // 草叶、花瓣与叶片卡片群双面渲染时不翻转背面法线，保持球面传递法线的丝滑体积受光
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
  vec3 posDx = dFdx(vViewPosition);
  vec3 posDy = dFdy(vViewPosition);
  vec3 r1 = cross(posDy, normal);
  vec3 r2 = cross(normal, posDx);
  float det = dot(posDx, r1);
  if (abs(det) > 1e-6) {
    #if defined(MT_GRAIN_STONE)
      float bScale = 0.045;
    #elif defined(MT_GRAIN_WOOD)
      float bScale = 0.036;
    #elif defined(MT_GRAIN_CANVAS)
      float bScale = 0.044;
    #elif defined(MT_GRAIN_PLASTER)
      float bScale = 0.028;
    #else
      float bScale = 0.016;
    #endif
    vec3 surfGrad = sign(det) * (mtGrainDx * r1 + mtGrainDy * r2);
    normal = normalize(abs(det) * normal - surfGrad * bScale);
  }
}
#endif
#ifdef MT_PBR_TRIPLANAR
{
  vec2 nX = mtPbrX.rg * 2.0 - 1.0;
  vec2 nY = mtPbrY.rg * 2.0 - 1.0;
  vec2 nZ = mtPbrZ.rg * 2.0 - 1.0;
  vec3 wPerturb =
    vec3(0.0, nX.y, nX.x) * mtTriW.x +
    vec3(nY.x, 0.0, nY.y) * mtTriW.y +
    vec3(nZ.x, nZ.y, 0.0) * mtTriW.z;
  // 严格正交投影到切平面后转至视图空间，确保 length(normal + vPerturb) >= 1.0 绝无 NaN 或法线翻转
  wPerturb -= mtTriN * dot(wPerturb, mtTriN);
  vec3 vPerturb = mat3(viewMatrix) * wPerturb;
  normal = normalize(normal + vPerturb * uPbrNormalScale);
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
  #ifdef MT_PBR_TRIPLANAR
    roughnessFactor = clamp(roughnessFactor + (mtPbrRough - 0.5) * uPbrRough + (mtGrainVal - 0.5) * 0.06 - uRainWet * 0.24, 0.20, 0.98);
  #else
    roughnessFactor = clamp(roughnessFactor + (mtGrainVal - 0.5) * 0.13 - uRainWet * 0.24, 0.20, 0.98);
  #endif
}
#endif
`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        /* glsl */ `
#include <lights_fragment_maps>
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM ) && defined( RE_IndirectDiffuse )
  iblIrradiance *= uEnvScale;
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  radiance *= uEnvScale;
#endif
`,
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
#include <lights_fragment_end>
#ifdef MT_WRAP
{
  // 克制的物理次表面/漫反射微包裹：消除纯黑死影，同时严守雕塑级明暗体积对比
  vec3 wN = normalize(vMtNormalW);
  float ndotl = dot(wN, uSunDir);
  float halfLambert = pow(clamp(ndotl * 0.5 + 0.5, 0.0, 1.0), 1.65);
  float wrapLift = max(halfLambert - max(ndotl, 0.0), 0.0) * uWrap;
  vec3 wrapTint = mix(uShadowFill, uSunColor * 0.92, smoothstep(-0.25, 0.35, ndotl));
  reflectedLight.indirectDiffuse += material.diffuseContribution * wrapTint * (wrapLift * 0.24) * (1.0 - uNight * 0.78);
}
#endif
`,
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
#if defined(MT_GRAIN) && defined(MT_GRAIN_CANVAS)
{
  // 仅对亚麻/棉布遮阳篷与织物保留微弱绒面逆光散射，墙石屋瓦完全交由真实 PBR + PMREM 高光表现
  vec3 N = normalize(vMtNormalW);
  vec3 V = normalize(cameraPosition - vMtWorld);
  float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.2);
  outgoingLight += diffuseColor.rgb * (0.09 * rim) * mix(uSunColor, vec3(0.7, 0.78, 0.95), uNight * 0.65);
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
  vec3 refl = sky * (fres + streak) * 0.85 * (1.0 - uNight * 0.75);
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

// 共享材质实例：微缩建筑模型级 PBR 材质分级（矿物灰泥、微釉陶瓦、缎面木作、雕凿石基、黄铜铁艺）
export const M = {
  solid: makeMaterial({ painterly: 0.08, painterlyScale: 1.4, roughness: 0.82, envMapIntensity: 0.9, wrap: 0.10 }),
  plaster: makeMaterial({ painterly: 0.10, painterlyScale: 2.0, roughness: 0.88, envMapIntensity: 0.82, wrap: 0.14, grain: 'plaster' }),
  wood: makeMaterial({ painterly: 0.10, painterlyScale: 2.6, roughness: 0.64, envMapIntensity: 0.95, wrap: 0.10, grain: 'wood' }),
  stone: makeMaterial({ painterly: 0.14, painterlyScale: 2.3, roughness: 0.82, envMapIntensity: 0.85, wrap: 0.08, grain: 'stone' }),
  roof: (() => {
    const r = makeMaterial({ painterly: 0.07, painterlyScale: 1.9, roughness: 0.48, envMapIntensity: 1.15, wrap: 0.10, grain: 'roof' });
    r.polygonOffset = true;
    r.polygonOffsetFactor = -0.6;
    r.polygonOffsetUnits = -0.6;
    return r;
  })(),
  metal: makeMaterial({ roughness: 0.28, metalness: 0.68, envMapIntensity: 1.35 }),
  canvas: makeMaterial({ painterly: 0.05, painterlyScale: 4.5, roughness: 0.92, envMapIntensity: 0.75, side: THREE.DoubleSide, translucency: 0.32, wrap: 0.16, grain: 'canvas' }),
  glass: makeMaterial({ glass: true, roughness: 0.12, envMapIntensity: 0.55 }),
  foliage: makeMaterial({ foliageWind: true, leafColor: true, translucency: 0.85, painterly: 0.11, painterlyScale: 1.7, roughness: 0.88, envMapIntensity: 0.72, wrap: 0.22 }),
  leafCard: makeMaterial({
    foliageWind: true,
    leafColor: true,
    translucency: 1.08,
    painterly: 0.08,
    painterlyScale: 1.8,
    roughness: 0.82,
    envMapIntensity: 0.74,
    wrap: 0.24,
    side: THREE.DoubleSide,
    map: createLeafClusterTexture(),
    alphaTest: 0.42,
  }),
  foliageStatic: makeMaterial({ leafColor: true, translucency: 0.68, painterly: 0.10, painterlyScale: 1.9, roughness: 0.88, envMapIntensity: 0.72, wrap: 0.18 }),
  grass: makeMaterial({ grass: true, translucency: 0.55, roughness: 0.92, envMapIntensity: 0.70, side: THREE.DoubleSide, wrap: 0.14 }),
  flower: makeMaterial({ flower: true, translucency: 0.5, roughness: 0.76, envMapIntensity: 0.85, side: THREE.DoubleSide, wrap: 0.18 }),
  flowerStatic: makeMaterial({ translucency: 0.5, roughness: 0.76, envMapIntensity: 0.85, wrap: 0.18 }),
  bulb: makeBulbMaterial(0.55, 10.0),
  lantern: makeBulbMaterial(0.42, 6.0),
};
