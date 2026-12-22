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
  // 分离色调：阴影偏冷紫，亮部偏暖
  float sh = 1.0 - smoothstep(0.0, 0.45, l);
  float hi = smoothstep(0.45, 1.0, l);
  c = mix(c, c * uShadowTint * 1.6, sh * 0.18);
  c = mix(c, c * uHighlightTint * 1.15, hi * 0.14);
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
        ['uShadowTint', new THREE.Uniform(new THREE.Color('#6f86d0'))],
        ['uHighlightTint', new THREE.Uniform(new THREE.Color('#ffe3b0'))],
        ['uSaturation', new THREE.Uniform(1.06)],
        ['uContrast', new THREE.Uniform(0.12)],
        ['uGrain', new THREE.Uniform(0.0025)],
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
    ao.configuration.aoRadius = 1.2;
    ao.configuration.distanceFalloff = 1.0;
    ao.configuration.intensity = 1.75;
    ao.configuration.color = new THREE.Color('#3c3a56');
    // 半分辨率 + 适中采样数：与全分辨率高采样肉眼几乎无差，但 GPU 开销低一半以上
    ao.configuration.halfRes = quality !== 'ultra';
    ao.setQualityMode(quality === 'ultra' ? 'High' : 'Low');
    if (quality === 'high') {
      ao.configuration.aoSamples = 8;
      ao.configuration.denoiseSamples = 6;
      ao.configuration.denoiseRadius = 12;
    }
    ao.configuration.gammaCorrection = false;
    composer.addPass(ao);
    aoProxy = ao;
  } else {
    aoProxy = { configuration: { color: new THREE.Color('#3c3a56'), intensity: 0 } };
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

    // 移轴：画面中部约 45% 完全清晰，上下边缘（远海与前景）渐虚
    tilt = new TiltShiftEffect({
      focusArea: 1.05,
      feather: 0.62,
      offset: -0.06,
      kernelSize: KernelSize.SMALL,
    });
    composer.addPass(new EffectPass(camera, tilt));
  }

  const bloom = new BloomEffect({
    mipmapBlur: true,
    luminanceThreshold: isEco ? 0.9 : 0.85,
    luminanceSmoothing: 0.25,
    intensity: isEco ? 0.42 : 0.55,
    radius: isEco ? 0.58 : 0.72,
    levels: isEco ? 4 : 6,
  });
  const tmName = new URLSearchParams(location.search).get('tm') ?? 'aces';
  const tmMode =
    tmName === 'agx' ? ToneMappingMode.AGX : tmName === 'neutral' ? ToneMappingMode.NEUTRAL : ToneMappingMode.ACES_FILMIC;
  const tone = new ToneMappingEffect({ mode: tmMode });
  const grade = new GradeEffect();
  const vignette = new VignetteEffect({ offset: 0.3, darkness: 0.42 });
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
