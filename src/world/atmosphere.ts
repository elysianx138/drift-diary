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
}

export const PRESETS: Record<string, Preset> = {
  morning: {
    label: tr('清晨', 'Morning'),
    sunElev: 16,
    sunAzim: 105,
    sunColor: '#ffe0cc',
    sunIntensity: 2.3,
    hemiSky: '#dbe8ff',
    hemiGround: '#e2d5c0',
    hemiIntensity: 1.25,
    zenith: '#9fc9ec',
    horizon: '#fde3df',
    below: '#eaeef0',
    sunGlow: '#ffd2bf',
    fog: '#f3e6e4',
    fogNear: 70,
    fogFar: 300,
    waterShallow: '#8fe6dc',
    waterMid: '#5dbfcf',
    waterDeep: '#3a87b4',
    night: 0,
    exposure: 1.0,
    aoColor: '#3b3550',
    aoIntensity: 2.6,
    bloom: 0.55,
    cloud: '#ffffff',
    cloudEmissive: '#ffe9e4',
    shadowTint: '#7d8fd6',
    highlightTint: '#ffd9c7',
    saturation: 1.05,
    lampIntensity: 0,
    cloudShadow: 0.75,
  },
  afternoon: {
    label: tr('午后', 'Noon'),
    sunElev: 34,
    sunAzim: -48,
    sunColor: '#fff0d8',
    sunIntensity: 2.9,
    hemiSky: '#d2e6ff',
    hemiGround: '#d7cba6',
    hemiIntensity: 1.2,
    zenith: '#6aaee6',
    horizon: '#dcebf2',
    below: '#d7e8ee',
    sunGlow: '#fff0c8',
    fog: '#d9e8ee',
    fogNear: 90,
    fogFar: 380,
    waterShallow: '#86e4d4',
    waterMid: '#47b5c6',
    waterDeep: '#2a7aaa',
    night: 0,
    exposure: 1.0,
    aoColor: '#2f2a42',
    aoIntensity: 2.8,
    bloom: 0.5,
    cloud: '#ffffff',
    cloudEmissive: '#fff6ea',
    shadowTint: '#6f86d0',
    highlightTint: '#ffe3b0',
    saturation: 1.06,
    lampIntensity: 0,
    cloudShadow: 1,
  },
  golden: {
    label: tr('黄昏', 'Sunset'),
    sunElev: 9,
    sunAzim: -78,
    sunColor: '#ffb978',
    sunIntensity: 2.7,
    hemiSky: '#c9c6ec',
    hemiGround: '#d9ae8e',
    hemiIntensity: 1.05,
    zenith: '#7f9fd4',
    horizon: '#ffc79e',
    below: '#f1d7c8',
    sunGlow: '#ffb27a',
    fog: '#f6cdb2',
    fogNear: 70,
    fogFar: 320,
    waterShallow: '#8fdcd0',
    waterMid: '#5aa9c0',
    waterDeep: '#36709e',
    night: 0.18,
    exposure: 1.0,
    aoColor: '#3d2a44',
    aoIntensity: 2.8,
    bloom: 0.75,
    cloud: '#ffe6d6',
    cloudEmissive: '#ffb98f',
    shadowTint: '#8a77d6',
    highlightTint: '#ffc690',
    saturation: 1.08,
    lampIntensity: 0.35,
    cloudShadow: 0.55,
  },
  night: {
    label: tr('月夜', 'Night'),
    sunElev: 34,
    sunAzim: -148,
    sunColor: '#a9c0ff',
    sunIntensity: 0.9,
    hemiSky: '#4a5f9c',
    hemiGround: '#232b40',
    hemiIntensity: 1.0,
    zenith: '#0e1a3e',
    horizon: '#334a7c',
    below: '#1d2c4c',
    sunGlow: '#9fb8ff',
    fog: '#22355e',
    fogNear: 60,
    fogFar: 260,
    waterShallow: '#3d8fa6',
    waterMid: '#245f86',
    waterDeep: '#132f57',
    night: 1,
    exposure: 1.0,
    aoColor: '#0b0f22',
    aoIntensity: 2.4,
    bloom: 1.15,
    cloud: '#34477a',
    cloudEmissive: '#18234a',
    shadowTint: '#3d5fd0',
    highlightTint: '#ffd29a',
    saturation: 1.0,
    lampIntensity: 1,
    cloudShadow: 0,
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
    cloudMat.color.copy(s.col.cloud);
    cloudMat.emissive.copy(s.col.cloudEmissive);

    this.targets.onApply?.(s);
  }
}
