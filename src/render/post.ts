import * as THREE from 'three';
import {
  EffectComposer,
  RenderPass,
  EffectPass,
  BloomEffect,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
  TiltShiftEffect,
  KernelSize,
  Effect,
  OutlineEffect,
  BlendFunction,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';

// ---------------------------------------------------------------------------
// 后期：AO（体积感）→ SMAA → 移轴（微缩感）→ 泛光 → 色调映射 → 调色 / 暗角 / 颗粒
// ---------------------------------------------------------------------------

const gradeFrag = /* glsl */ `
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform float uSaturation;
uniform float uContrast;
uniform float uGrain;
uniform float uTime;
float g_hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = max(inputColor.rgb, 0.0);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSaturation);
  // 分离色调：暗部保持深邃清澈的空气冷蓝，亮部赋予自然阳光暖金
  float sh = 1.0 - smoothstep(0.0, 0.42, l);
  float hi = smoothstep(0.52, 1.0, l);
  c = mix(c, c * uShadowTint * 1.55, sh * 0.16);
  c = mix(c, c * uHighlightTint * 1.14, hi * 0.13);
  // 柔和 S 曲线
  vec3 s = c * c * (3.0 - 2.0 * c);
  c = mix(c, s, uContrast);
  // 细微纸张颗粒，顺便消除天空渐变的色带
  float n = g_hash(uv * vec2(1931.0, 1173.0) + fract(uTime) * 61.0) - 0.5;
  c += n * uGrain;
  outputColor = vec4(c, inputColor.a);
}
`;

export class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', gradeFrag, {
      uniforms: new Map<string, THREE.Uniform>([
        ['uShadowTint', new THREE.Uniform(new THREE.Color('#6c84cf'))],
        ['uHighlightTint', new THREE.Uniform(new THREE.Color('#ffe4b5'))],
        ['uSaturation', new THREE.Uniform(1.03)],
        ['uContrast', new THREE.Uniform(0.13)],
        ['uGrain', new THREE.Uniform(0.0035)],
        ['uTime', new THREE.Uniform(0)],
      ]),
    });
  }
}

export interface Post {
  composer: EffectComposer;
  ao: { configuration: { color: THREE.Color; intensity: number } };
  bloom: BloomEffect;
  tilt: TiltShiftEffect | null;
  grade: GradeEffect;
  vignette: VignetteEffect;
  tone: ToneMappingEffect;
  /** 选中物件的柔和描边（只在有选中时启用，不影响平时的画面） */
  outline: OutlineEffect;
  outlinePass: EffectPass;
  setSize(w: number, h: number): void;
  render(dt: number): void;
}

export type Quality = 'low' | 'high' | 'ultra';

export const TILT_DEFAULT_FOCUS = 1.18;
export const TILT_DEFAULT_FEATHER = 0.68;

export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, quality: Quality): Post {
  const isEco = quality === 'low';
  const composer = new EffectComposer(renderer, {
    frameBufferType: isEco ? THREE.UnsignedByteType : THREE.HalfFloatType,
    multisampling: 0,
  });
  composer.addPass(new RenderPass(scene, camera));

  // 流畅档（手机/轻薄本）：跳过重型全屏 N8AO（由零开销的顶点色烘焙 AO 补回立体层次），帧率翻倍且不发烫！
  let aoProxy: { configuration: { color: THREE.Color; intensity: number } };
  if (!isEco) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const ao = new N8AOPostPass(scene, camera, size.x, size.y);
    // 微缩建筑模型级「精细缝隙接触 AO」：紧凑 0.58m 半径压深瓦缝、窗框、檐口与石基接缝，绝不污染大面草地与墙身
    ao.configuration.aoRadius = 0.58;
    ao.configuration.distanceFalloff = 1.35;
    ao.configuration.intensity = 2.05;
    ao.configuration.color = new THREE.Color('#2b2638');
    // 半分辨率 + 充足采样降噪：保证精细接触影边缘利落无斑点
    ao.configuration.halfRes = quality !== 'ultra';
    ao.setQualityMode(quality === 'ultra' ? 'High' : 'Low');
    if (quality === 'high') {
      ao.configuration.aoSamples = 12;
      ao.configuration.denoiseSamples = 6;
      ao.configuration.denoiseRadius = 8;
    }
    ao.configuration.gammaCorrection = false;
    composer.addPass(ao);
    aoProxy = ao;
  } else {
    aoProxy = { configuration: { color: new THREE.Color('#2f2a42'), intensity: 0 } };
  }

  // 选中描边：暖白色、微微发光，被遮住的部分只留一点淡淡的影子
  const outline = new OutlineEffect(scene, camera, {
    blendFunction: BlendFunction.SCREEN,
    edgeStrength: 3.2,
    pulseSpeed: 0.0,
    visibleEdgeColor: 0xfff1d2,
    hiddenEdgeColor: 0x6d5a52,
    blur: !isEco,
    kernelSize: KernelSize.VERY_SMALL,
    xRay: true,
    resolutionScale: isEco ? 0.5 : 0.75,
  });
  const outlinePass = new EffectPass(camera, outline);
  outlinePass.enabled = false;
  composer.addPass(outlinePass);

  let tilt: TiltShiftEffect | null = null;
  if (!isEco) {
    const smaa = new SMAAEffect({ preset: quality === 'ultra' ? SMAAPreset.HIGH : SMAAPreset.MEDIUM });
    composer.addPass(new EffectPass(camera, smaa));

    // 移轴微距景深：扩大中部锐利焦点区（如 f/8 微距镜头），仅柔化远海天际与极前景
    tilt = new TiltShiftEffect({
      focusArea: TILT_DEFAULT_FOCUS,
      feather: TILT_DEFAULT_FEATHER,
      offset: -0.05,
      kernelSize: KernelSize.SMALL,
    });
    composer.addPass(new EffectPass(camera, tilt));
  }

  const bloom = new BloomEffect({
    mipmapBlur: true,
    luminanceThreshold: isEco ? 0.92 : 0.88,
    luminanceSmoothing: 0.32,
    intensity: isEco ? 0.38 : 0.48,
    radius: isEco ? 0.56 : 0.68,
    levels: isEco ? 4 : 6,
  });
  const tmName = new URLSearchParams(location.search).get('tm') ?? 'aces';
  const tmMode =
    tmName === 'agx' ? ToneMappingMode.AGX : tmName === 'neutral' ? ToneMappingMode.NEUTRAL : ToneMappingMode.ACES_FILMIC;
  const tone = new ToneMappingEffect({ mode: tmMode });
  const grade = new GradeEffect();
  const vignette = new VignetteEffect({ offset: 0.36, darkness: 0.32 });
  composer.addPass(new EffectPass(camera, bloom, tone, grade, vignette));

  return {
    composer,
    ao: aoProxy,
    bloom,
    tilt,
    grade,
    vignette,
    tone,
    outline,
    outlinePass,
    setSize(w: number, h: number) {
      composer.setSize(w, h);
    },
    render(dt: number) {
      (grade.uniforms.get('uTime') as THREE.Uniform).value += dt;
      composer.render(dt);
    },
  };
}
