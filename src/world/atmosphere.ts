import * as THREE from 'three';
import { U } from '../render/materials';
import { tr } from '../core/i18n';
import { skyUniforms } from './sky';

// ---------------------------------------------------------------------------
// 时间与光照预设：清晨 / 午后 / 黄昏 / 月夜。切换时所有参数平滑插值。
// ---------------------------------------------------------------------------

export interface Preset {
  label: string;
  sunElev: number; // 度
  sunAzim: number; // 度，从 +z（南）向 +x（东）
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  zenith: string;
  horizon: string;
  below: string;
  sunGlow: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  waterShallow: string;
  waterMid: string;
  waterDeep: string;
  night: number;
  exposure: number;
  aoColor: string;
  aoIntensity: number;
  bloom: number;
  cloud: string;
  cloudEmissive: string;
  shadowTint: string;
  highlightTint: string;
  saturation: number;
  lampIntensity: number;
  cloudShadow: number;
  /** 预过滤微缩晴空环境光（PMREM IBL）全局强度 */
  envIntensity: number;
  /** 克制的次表面/天光暗部漫射补光色（仅防死黑，保持雕塑级明暗对比） */
  shadowFill: string;
}

export const PRESETS: Record<string, Preset> = {
  morning: {
    label: tr('清晨', 'Morning'),
    sunElev: 17,
    sunAzim: 105,
    sunColor: '#ffe3cc',
    sunIntensity: 2.55,
    hemiSky: '#ccdfff',
    hemiGround: '#bfa98d',
    hemiIntensity: 0.72,
    zenith: '#8fbfe8',
    horizon: '#fce0da',
    below: '#e4eaec',
    sunGlow: '#ffd0bc',
    fog: '#f0e2df',
    fogNear: 85,
    fogFar: 340,
    waterShallow: '#8ce2d8',
    waterMid: '#58bcca',
    waterDeep: '#3582b0',
    night: 0,
    exposure: 1.0,
    aoColor: '#332c42',
    aoIntensity: 1.95,
    bloom: 0.46,
    cloud: '#ffffff',
    cloudEmissive: '#ffe8e2',
    shadowTint: '#788bd4',
    highlightTint: '#ffdcc8',
    saturation: 1.02,
    lampIntensity: 0,
    cloudShadow: 0.72,
    envIntensity: 0.46,
    shadowFill: '#9ba2cf',
  },
  afternoon: {
    label: tr('午后', 'Noon'),
    sunElev: 35,
    sunAzim: -48,
    sunColor: '#fff2dc',
    sunIntensity: 3.05,
    hemiSky: '#c4dcff',
    hemiGround: '#b8a686',
    hemiIntensity: 0.68,
    zenith: '#62a8e5',
    horizon: '#d8eaf2',
    below: '#d2e4ec',
    sunGlow: '#ffefc4',
    fog: '#d6e6ee',
    fogNear: 105,
    fogFar: 420,
    waterShallow: '#82e1d2',
    waterMid: '#44b2c4',
    waterDeep: '#2777a8',
    night: 0,
    exposure: 1.0,
    aoColor: '#2b2638',
    aoIntensity: 2.05,
    bloom: 0.42,
    cloud: '#ffffff',
    cloudEmissive: '#fff5e8',
    shadowTint: '#6c84cf',
    highlightTint: '#ffe4b5',
    saturation: 1.03,
    lampIntensity: 0,
    cloudShadow: 0.88,
    envIntensity: 0.48,
    shadowFill: '#8ea8cc',
  },
  golden: {
    label: tr('黄昏', 'Sunset'),
    sunElev: 10,
    sunAzim: -78,
    sunColor: '#ffb774',
    sunIntensity: 2.85,
    hemiSky: '#b9b4e4',
    hemiGround: '#ba8e6e',
    hemiIntensity: 0.64,
    zenith: '#7898d0',
    horizon: '#ffc498',
    below: '#eccfc0',
    sunGlow: '#ffb074',
    fog: '#f3c8ac',
    fogNear: 80,
    fogFar: 350,
    waterShallow: '#8cd9cd',
    waterMid: '#56a6be',
    waterDeep: '#336d9c',
    night: 0.18,
    exposure: 1.0,
    aoColor: '#36243d',
    aoIntensity: 2.1,
    bloom: 0.66,
    cloud: '#ffe5d4',
    cloudEmissive: '#ffb78c',
    shadowTint: '#8675d4',
    highlightTint: '#ffc68e',
    saturation: 1.05,
    lampIntensity: 0.38,
    cloudShadow: 0.52,
    envIntensity: 0.44,
    shadowFill: '#9f8ec4',
  },
  night: {
    label: tr('月夜', 'Night'),
    sunElev: 34,
    sunAzim: -148,
    sunColor: '#a9c0ff',
    sunIntensity: 0.92,
    hemiSky: '#445894',
    hemiGround: '#1e2538',
    hemiIntensity: 0.78,
    zenith: '#0d183b',
    horizon: '#304778',
    below: '#1b2a49',
    sunGlow: '#9fb8ff',
    fog: '#21335c',
    fogNear: 65,
    fogFar: 270,
    waterShallow: '#3d8fa6',
    waterMid: '#245f86',
    waterDeep: '#132f57',
    night: 1,
    exposure: 1.0,
    aoColor: '#0c1024',
    aoIntensity: 1.85,
    bloom: 1.08,
    cloud: '#34477a',
    cloudEmissive: '#18234a',
    shadowTint: '#4162cf',
    highlightTint: '#ffd39c',
    saturation: 0.99,
    lampIntensity: 1,
    cloudShadow: 0,
    envIntensity: 0.20,
    shadowFill: '#455c92',
  },
};

type NumKeys = { [K in keyof Preset]: Preset[K] extends number ? K : never }[keyof Preset];
type ColKeys = { [K in keyof Preset]: Preset[K] extends string ? (K extends 'label' ? never : K) : never }[keyof Preset];

export interface AtmosState {
  num: Record<NumKeys, number>;
  col: Record<ColKeys, THREE.Color>;
}

function toState(p: Preset): AtmosState {
  const num = {} as Record<NumKeys, number>;
  const col = {} as Record<ColKeys, THREE.Color>;
  for (const [k, v] of Object.entries(p)) {
    if (k === 'label') continue;
    if (typeof v === 'number') (num as Record<string, number>)[k] = v;
    else (col as Record<string, THREE.Color>)[k] = new THREE.Color(v);
  }
  return { num, col };
}

function lerpState(a: AtmosState, b: AtmosState, t: number, out: AtmosState): void {
  for (const k of Object.keys(a.num) as NumKeys[]) out.num[k] = a.num[k] + (b.num[k] - a.num[k]) * t;
  for (const k of Object.keys(a.col) as ColKeys[]) out.col[k].copy(a.col[k]).lerp(b.col[k], t);
}

function cloneState(s: AtmosState): AtmosState {
  const num = { ...s.num };
  const col = {} as Record<ColKeys, THREE.Color>;
  for (const k of Object.keys(s.col) as ColKeys[]) col[k] = s.col[k].clone();
  return { num, col };
}

export interface AtmosTargets {
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  cloudMat: THREE.MeshStandardMaterial;
  waterMats: THREE.ShaderMaterial[];
  onApply?: (s: AtmosState) => void;
}

export class Atmosphere {
  current: AtmosState;
  private from: AtmosState;
  private to: AtmosState;
  private t = 1;
  private duration = 2.4;
  name: string;

  constructor(
    private targets: AtmosTargets,
    initial: string,
  ) {
    this.name = initial;
    this.current = toState(PRESETS[initial]);
    this.from = cloneState(this.current);
    this.to = cloneState(this.current);
    this.apply();
  }

  set(name: string, instant = false): void {
    if (!PRESETS[name]) return;
    this.name = name;
    this.from = cloneState(this.current);
    this.to = toState(PRESETS[name]);
    this.t = instant ? 1 : 0;
    if (instant) {
      this.current = cloneState(this.to);
      this.apply();
    }
  }

  update(dt: number): void {
    if (this.t >= 1) return;
    this.t = Math.min(1, this.t + dt / this.duration);
    const k = this.t * this.t * (3 - 2 * this.t);
    lerpState(this.from, this.to, k, this.current);
    this.apply();
  }

  get transitioning(): boolean {
    return this.t < 1;
  }

  private apply(): void {
    const s = this.current;
    const { scene, sun, hemi, cloudMat, waterMats } = this.targets;
    const el = THREE.MathUtils.degToRad(s.num.sunElev);
    const az = THREE.MathUtils.degToRad(s.num.sunAzim);
    const dir = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
    // 太阳的位置跟着镜头看的地方走（见 main.ts），这里只定方向
    U.uSunDir.value.copy(dir);
    sun.color.copy(s.col.sunColor);
    sun.intensity = s.num.sunIntensity;
    U.uSunColor.value.copy(s.col.sunColor).multiplyScalar(Math.min(1.0, s.num.sunIntensity / 2.5));

    hemi.color.copy(s.col.hemiSky);
    hemi.groundColor.copy(s.col.hemiGround);
    hemi.intensity = s.num.hemiIntensity;

    U.uSkyZenith.value.copy(s.col.zenith);
    U.uSkyHorizon.value.copy(s.col.horizon);
    skyUniforms.uBelow.value.copy(s.col.below);
    skyUniforms.uSunGlow.value.copy(s.col.sunGlow);
    // 月亮固定挂在西北方的海面上空，压低到地平线上方，平视时就能入画；
    // 昼夜过渡时月光路只淡入淡出，不会在海面上扫过
    const moonEl = THREE.MathUtils.degToRad(8.5);
    const moonAz = THREE.MathUtils.degToRad(PRESETS.night.sunAzim);
    skyUniforms.uMoonDir.value.set(Math.cos(moonEl) * Math.sin(moonAz), Math.sin(moonEl), Math.cos(moonEl) * Math.cos(moonAz)).normalize();
    U.uSpecDir.value.copy(dir);
    U.uMoonDir.value.copy(skyUniforms.uMoonDir.value);

    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(s.col.fog);
      scene.fog.near = s.num.fogNear;
      scene.fog.far = s.num.fogFar;
    }

    for (const m of waterMats) {
      if (m.userData.isPond) continue;
      (m.uniforms.uShallow.value as THREE.Color).copy(s.col.waterShallow);
      (m.uniforms.uMid.value as THREE.Color).copy(s.col.waterMid);
      (m.uniforms.uDeep.value as THREE.Color).copy(s.col.waterDeep);
    }
    U.uWaterTint.value.copy(s.col.waterMid);
    U.uDeepTint.value.copy(s.col.waterDeep);

    U.uNight.value = s.num.night;
    U.uCloudShadow.value = s.num.cloudShadow;
    U.uShadowFill.value.copy(s.col.shadowFill);
    scene.environmentIntensity = s.num.envIntensity;
    cloudMat.color.copy(s.col.cloud);
    cloudMat.emissive.copy(s.col.cloudEmissive);

    this.targets.onApply?.(s);
  }
}
