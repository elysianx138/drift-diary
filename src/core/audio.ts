// ---------------------------------------------------------------------------
// 100% 真实声学录音 + VSCO-2-CE (CC0) 录音棚级真实乐器采样引擎（零电子合成振荡器！）：
//   - 7 轨真实自然与小镇环境录音（public/audio/*.mp3）接入 Web Audio GainNode + 柔和压缩器，
//     支持 0%~200% 硬件级增益放大，并随昼夜/镜头远近/四季/天气/水系规模实时混音。
//   - 14 条 Versilian Studios (VSCO-2-CE, CC0) 录音棚多音区真实乐器单音：
//       * 柔触立式钢琴（piano-c4 / g4 / c5）
//       * 音乐会竖琴（harp-d4 / c5 / g5）
//       * 演奏级马林巴木琴（marimba-c4 / g4 / f5）
//       * 晶莹钢片钟琴（glock-c5 / g5）
//       * 交响星光铃树（bell-tree）
//       * 温润空心圆木鼓（logdrum-hi / lo）
//   - 39+ 条真实声学 Foley / CC0 实录采样，配合黄金高能切点表（告别切到静音哑火），
//     通过「绘本通透暖感母带（3.3kHz 温柔去刺耳 + 9.2kHz 丝绸空气感）」呈现顶级治愈声景。
// ---------------------------------------------------------------------------

import type { RoadKind } from '../world/layout';
import type { WaterKind } from '../world/land';
import { assetUrl } from './assets';

const MUTE_KEY = 'moonlight-town:muted';
const AMB_VOL_KEY = 'moonlight-town:vol-ambient';
const SFX_VOL_KEY = 'moonlight-town:vol-sfx';
const SPARSE_MUSIC_KEY = 'moonlight-town:sparse-music';

type AmbientTrackKey = 'waves' | 'birds' | 'seagulls' | 'crickets' | 'cafe' | 'chimes' | 'rain';
type InstrumentKind = 'piano' | 'harp' | 'marimba' | 'glock';

type SampleKey =
  | 'bubbles'
  | 'droplets'
  | 'leaves'
  | 'gravel'
  | 'crunch'
  | 'bowl'
  | 'chimes'
  | 'clock'
  | 'paper'
  | 'cat'
  | 'seagulls'
  | 'woodMove'
  | 'woodSnap'
  | 'woodPop'
  | 'woodThock'
  | 'drop1'
  | 'drop2'
  | 'drop3'
  | 'drop4'
  | 'click1'
  | 'click2'
  | 'click3'
  | 'tick1'
  | 'tick2'
  | 'pluck1'
  | 'tsPlace1'
  | 'tsPlace2'
  | 'tsPlace3'
  | 'tsSpecial'
  | 'tsRemove'
  | 'tramBell'
  | 'sleighBells'
  | 'carHorn'
  | 'musicBox'
  | 'pianoC4'
  | 'pianoG4'
  | 'pianoC5'
  | 'harpD4'
  | 'harpC5'
  | 'harpG5'
  | 'marimbaC4'
  | 'marimbaG4'
  | 'marimbaF5'
  | 'glockC5'
  | 'glockG5'
  | 'bellTree'
  | 'logdrumHi'
  | 'logdrumLo';

const AMBIENT_FILES: Record<AmbientTrackKey, string> = {
  waves: './audio/waves.mp3',
  birds: './audio/birds.mp3',
  seagulls: './audio/seagulls.mp3',
  crickets: './audio/crickets.mp3',
  cafe: './audio/cafe.mp3',
  chimes: './audio/wind-chimes.mp3',
  rain: './audio/rain.mp3',
};

const SAMPLE_FILES: Record<SampleKey, string> = {
  bubbles: './audio/bubbles.mp3',
  droplets: './audio/droplets.mp3',
  leaves: './audio/leaves.mp3',
  gravel: './audio/gravel.mp3',
  crunch: './audio/crunch.mp3',
  bowl: './audio/singing-bowl.mp3',
  chimes: './audio/wind-chimes.mp3',
  clock: './audio/clock.mp3',
  paper: './audio/paper.mp3',
  cat: './audio/cat.mp3',
  seagulls: './audio/seagulls.mp3',
  woodMove: './audio/wood-move.mp3',
  woodSnap: './audio/wood-snap.mp3',
  woodPop: './audio/wood-pop.mp3',
  woodThock: './audio/wood-thock.mp3',
  drop1: './audio/drop1.wav',
  drop2: './audio/drop2.wav',
  drop3: './audio/drop3.wav',
  drop4: './audio/drop4.wav',
  click1: './audio/click1.wav',
  click2: './audio/click2.wav',
  click3: './audio/click3.wav',
  tick1: './audio/tick1.wav',
  tick2: './audio/tick2.wav',
  pluck1: './audio/pluck1.wav',
  tsPlace1: './audio/ts-place-1.wav',
  tsPlace2: './audio/ts-place-2.wav',
  tsPlace3: './audio/ts-place-3.wav',
  tsSpecial: './audio/ts-special.wav',
  tsRemove: './audio/ts-remove.wav',
  tramBell: './audio/tram-bell.mp3',
  sleighBells: './audio/sleigh-bells.mp3',
  carHorn: './audio/car-horn.mp3',
  musicBox: './audio/music-box.mp3',
  // VSCO-2-CE (CC0) 录音棚级多音区真实乐器单音
  pianoC4: './audio/piano-c4.mp3',
  pianoG4: './audio/piano-g4.mp3',
  pianoC5: './audio/piano-c5.mp3',
  harpD4: './audio/harp-d4.mp3',
  harpC5: './audio/harp-c5.mp3',
  harpG5: './audio/harp-g5.mp3',
  marimbaC4: './audio/marimba-c4.mp3',
  marimbaG4: './audio/marimba-g4.mp3',
  marimbaF5: './audio/marimba-f5.mp3',
  glockC5: './audio/glock-c5.mp3',
  glockG5: './audio/glock-g5.mp3',
  bellTree: './audio/bell-tree.mp3',
  logdrumHi: './audio/logdrum-hi.mp3',
  logdrumLo: './audio/logdrum-lo.mp3',
};

/** 多音区真实乐器基准音高表（Hz）：播放任意频率时自动匹配最近原生采样，变调跨度极小、零失真！ */
const INSTRUMENT_BANKS: Record<InstrumentKind, { key: SampleKey; freq: number }[]> = {
  piano: [
    { key: 'pianoC4', freq: 261.63 },
    { key: 'pianoG4', freq: 392.0 },
    { key: 'pianoC5', freq: 523.25 },
  ],
  harp: [
    { key: 'harpD4', freq: 293.66 },
    { key: 'harpC5', freq: 523.25 },
    { key: 'harpG5', freq: 783.99 },
  ],
  marimba: [
    { key: 'marimbaC4', freq: 261.63 },
    { key: 'marimbaG4', freq: 392.0 },
    { key: 'marimbaF5', freq: 698.46 },
  ],
  glock: [
    { key: 'glockC5', freq: 523.25 },
    { key: 'glockG5', freq: 783.99 },
  ],
};

/** 长音频的实测高能有效起播点（秒）：避开录音里的静音空隙，保证每一次点击都 100% 扎实有声！ */
const SAMPLE_HOTSPOTS: Partial<Record<SampleKey, number[]>> = {
  paper: [0.85, 2.43, 4.06, 5.4, 6.84],
  bowl: [0.55, 3.2, 7.5, 13.4, 21.0, 28.5],
  chimes: [2.6, 7.2, 14.0, 17.5, 26.0, 31.2, 42.0, 51.0],
  cat: [0.4, 2.2, 5.8, 7.8, 11.0, 13.0],
  droplets: [0.3, 1.8, 3.5, 6.2, 9.4, 13.0, 18.4, 21.0],
};

interface AmbientTrack {
  el: HTMLAudioElement | null;
  gainNode: GainNode | null;
  vol: number;
  playing: boolean;
}

function isMinitoolEnv(): boolean {
  return typeof window !== 'undefined' && Boolean((window as unknown as { __XHS_MINITOOL__?: boolean }).__XHS_MINITOOL__);
}

let audioPackPromise: Promise<Record<string, string> | null> | null = null;
function loadAudioPack(): Promise<Record<string, string> | null> {
  if (typeof window !== 'undefined') {
    const inline = (window as unknown as { __AUDIO_PACK__?: Record<string, string> }).__AUDIO_PACK__;
    if (inline) return Promise.resolve(inline);
  }
  if (!audioPackPromise) {
    audioPackPromise = fetch('./assets/audio-pack.json')
      .then((r) => (r.ok ? (r.json() as Promise<Record<string, string>>) : null))
      .catch(() => null);
  }
  return audioPackPromise;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambientBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private reverbBus: GainNode | null = null;
  private ambientTracks = new Map<AmbientTrackKey, AmbientTrack>();
  private samples = new Map<SampleKey, AudioBuffer>();
  private loadingSamples = false;

  private _muted = false;
  /** 环境白噪音音量倍率（0 .. 2.0，默认 1.0 即 100%） */
  private _ambientVol = 1.0;
  /** 建造 ASMR 音效音量倍率（0 .. 2.0，默认 1.0 即 100%） */
  private _sfxVol = 1.0;
  /** Tiny Glade 式海风钢琴/竖琴留白散音独立开关（默认开启） */
  private _sparseMusic = true;

  private unlocked = false;
  private lastRoadSoundAt = 0;
  private lastLandSoundAt = 0;
  private lastWaterSoundAt = 0;
  private lastMeadowSoundAt = 0;
  private lastForestSoundAt = 0;
  private lastNearTrafficAt = 0;
  /** 连续建造五声音阶连击状态（Townscaper / Dorfromantik 式自动编织真实乐器旋律） */
  private comboStep = 0;
  private lastComboAt = 0;
  /** Tiny Glade 式极简留白散音计时器（每隔 8~14 秒轻飘 2~4 个真实钢琴/竖琴音符） */
  private sparseMusicTimer = 4.5;

  constructor() {
    try {
      this._muted = localStorage.getItem(MUTE_KEY) === '1';
      const av = Number(localStorage.getItem(AMB_VOL_KEY));
      if (!Number.isNaN(av) && localStorage.getItem(AMB_VOL_KEY) !== null) {
        this._ambientVol = Math.max(0, Math.min(2, av));
      }
      const sv = Number(localStorage.getItem(SFX_VOL_KEY));
      if (!Number.isNaN(sv) && localStorage.getItem(SFX_VOL_KEY) !== null) {
        this._sfxVol = Math.max(0, Math.min(2, sv));
      }
      if (localStorage.getItem(SPARSE_MUSIC_KEY) === '0') {
        this._sparseMusic = false;
      }
    } catch {
      this._muted = false;
    }
    if (typeof window !== 'undefined') {
      const unlock = () => {
        this.ensureContext();
        this.startAmbientLoops();
      };
      window.addEventListener('touchstart', unlock, { passive: true });
      window.addEventListener('pointerdown', unlock, { passive: true });
      window.addEventListener('click', unlock, { passive: true });
      window.addEventListener('touchend', unlock, { passive: true });
      window.addEventListener('keydown', unlock, { passive: true });
    }
  }

  get muted(): boolean {
    return this._muted;
  }

  get ambientVol(): number {
    return this._ambientVol;
  }

  get sfxVol(): number {
    return this._sfxVol;
  }

  get sparseMusic(): boolean {
    return this._sparseMusic;
  }

  setSparseMusic(on: boolean): void {
    this._sparseMusic = on;
    try {
      localStorage.setItem(SPARSE_MUSIC_KEY, on ? '1' : '0');
    } catch {
      // 忽略
    }
    if (on) {
      this.sparseMusicTimer = Math.min(this.sparseMusicTimer, 2.2);
    }
  }

  setAmbientVol(v: number): void {
    this._ambientVol = Math.max(0, Math.min(2, v));
    try {
      localStorage.setItem(AMB_VOL_KEY, this._ambientVol.toFixed(2));
    } catch {
      // 忽略
    }
    if (this._ambientVol > 0 && this._muted) this.setMuted(false);
    else this.ensureContext();
    this.startAmbientLoops();
    if (this.ambientBus && this.ctx) {
      this.ambientBus.gain.setTargetAtTime(this._ambientVol * 2.4, this.ctx.currentTime, 0.05);
    }
  }

  setSfxVol(v: number): void {
    this._sfxVol = Math.max(0, Math.min(2, v));
    try {
      localStorage.setItem(SFX_VOL_KEY, this._sfxVol.toFixed(2));
    } catch {
      // 忽略
    }
    if (this._sfxVol > 0 && this._muted) this.setMuted(false);
    else this.ensureContext();
    if (this.sfxBus && this.reverbBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this._sfxVol * 2.1, this.ctx.currentTime, 0.04);
      this.reverbBus.gain.setTargetAtTime(this._sfxVol * 0.68, this.ctx.currentTime, 0.04);
    }
  }

  setMuted(m: boolean): void {
    this._muted = m;
    try {
      localStorage.setItem(MUTE_KEY, m ? '1' : '0');
    } catch {
      // 忽略
    }
    if (!m) {
      this.ensureContext();
      this.startAmbientLoops();
    }
    if (this.master && this.ctx) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(m ? 0 : 1.0, now, 0.05);
    }
    for (const tr of this.ambientTracks.values()) {
      if (tr.el) {
        tr.el.muted = m;
        if (!m && !tr.playing) {
          tr.el.play().then(() => {
            tr.playing = true;
          }).catch(() => {});
        }
      }
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this._muted);
    if (!this._muted) this.playUiTap(587.33);
    return this._muted;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.setupGraph(this.ctx);
      this.preloadSamples(this.ctx);
    }
    if (this.ctx.state === 'suspended' && !this._muted) {
      this.ctx.resume().catch(() => {});
      try {
        const silent = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.ctx.destination);
        src.start(0);
      } catch {
        // ignore
      }
    }
    this.unlocked = true;
    return this._muted ? null : this.ctx;
  }

  private setupGraph(ctx: AudioContext): void {
    // 终端柔和动态压缩防爆音
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 18;
    comp.ratio.value = 3.2;
    comp.attack.value = 0.006;
    comp.release.value = 0.18;
    comp.connect(ctx.destination);

    const master = ctx.createGain();
    master.gain.value = this._muted ? 0 : 1.0;
    master.connect(comp);
    this.master = master;

    // 环境白噪音总线（基础放大 2.4 倍）
    const ambientBus = ctx.createGain();
    ambientBus.gain.value = this._ambientVol * 2.4;
    ambientBus.connect(master);
    this.ambientBus = ambientBus;

    // 标杆级「通透绘本暖感」母带 EQ（告别 5.6kHz 一刀切闷感！）：
    //   1. 220Hz +1.5dB：保留木头与琴箱的温润厚度
    //   2. 3300Hz -3.5dB (Q=1.1)：精准抚平人耳最敏感发尖刺耳区（De-harsh）
    //   3. 9200Hz +1.5dB：打开竖琴、风铃、钢片琴与水珠的丝绸晶莹空气感！
    const sfxWarmEq = ctx.createBiquadFilter();
    sfxWarmEq.type = 'lowshelf';
    sfxWarmEq.frequency.value = 220;
    sfxWarmEq.gain.value = 1.5;

    const sfxDeHarsh = ctx.createBiquadFilter();
    sfxDeHarsh.type = 'peaking';
    sfxDeHarsh.frequency.value = 3300;
    sfxDeHarsh.Q.value = 1.1;
    sfxDeHarsh.gain.value = -3.5;

    const sfxAirShelf = ctx.createBiquadFilter();
    sfxAirShelf.type = 'highshelf';
    sfxAirShelf.frequency.value = 9200;
    sfxAirShelf.gain.value = 1.5;

    sfxWarmEq.connect(sfxDeHarsh);
    sfxDeHarsh.connect(sfxAirShelf);
    sfxAirShelf.connect(master);

    // 建造 ASMR & 真实乐器干声总线
    const sfxBus = ctx.createGain();
    sfxBus.gain.value = this._sfxVol * 2.1;
    sfxBus.connect(sfxWarmEq);
    this.sfxBus = sfxBus;

    // 音乐厅温暖空间混响总线（混响保留至 7.8kHz，既温润又空灵通透）
    const convolver = ctx.createConvolver();
    convolver.buffer = this.createReverbImpulse(ctx, 1.55, 2.55);
    const revLp = ctx.createBiquadFilter();
    revLp.type = 'lowpass';
    revLp.frequency.value = 7800;
    const reverbBus = ctx.createGain();
    reverbBus.gain.value = this._sfxVol * 0.68;
    reverbBus.connect(convolver);
    convolver.connect(revLp);
    revLp.connect(master);
    this.reverbBus = reverbBus;

    // Tiny Glade 式留白散音真实乐器总线（直通柔和混响与环境总线，音量饱满克制、清晰可闻！）
    const musicBus = ctx.createGain();
    musicBus.gain.value = 0.56;
    musicBus.connect(ambientBus);
    musicBus.connect(convolver);
    this.musicBus = musicBus;
  }

  /**
   * 分级流式解码音频采样（手机秒开核心优化！）：
   *   - P0 热启动包（14 条高频短采样，约 ~220KB）立即解码，确保登岛序曲、按钮点击与前几笔建造 0 延迟
   *   - P1 完整乐器与 Foley 采样在 800ms 后按每批 5 条错峰后台静默解码，彻底不卡主线程
   */
  private preloadSamples(ctx: AudioContext): void {
    if (this.loadingSamples) return;
    this.loadingSamples = true;
    const p0Keys = new Set<SampleKey>([
      'drop2',
      'drop3',
      'drop4',
      'logdrumLo',
      'woodPop',
      'woodMove',
      'woodSnap',
      'tsPlace1',
      'tsPlace2',
      'tsPlace3',
      'tsRemove',
      'pianoC4',
      'harpC5',
      'glockC5',
    ]);
    const decodeOne = async (key: SampleKey, url: string) => {
      if (this.samples.has(key)) return;
      try {
        let arr: ArrayBuffer | null = null;
        if (isMinitoolEnv()) {
          const pack = await loadAudioPack();
          const b64 = pack?.[url];
          if (b64) arr = base64ToArrayBuffer(b64);
        }
        if (!arr) {
          const res = await fetch(assetUrl(url));
          if (!res.ok) return;
          arr = await res.arrayBuffer();
        }
        const buf = await ctx.decodeAudioData(arr);
        this.samples.set(key, buf);
      } catch {
        // 忽略单条网络波动
      }
    };
    const entries = Object.entries(SAMPLE_FILES) as [SampleKey, string][];
    const p0 = entries.filter(([k]) => p0Keys.has(k));
    const p1 = entries.filter(([k]) => !p0Keys.has(k));
    p0.forEach(([k, u]) => void decodeOne(k, u));
    // P1 分批错峰解码（每 220ms 解 5 条），丝滑无卡顿
    const batchSize = 5;
    for (let i = 0; i < p1.length; i += batchSize) {
      const slice = p1.slice(i, i + batchSize);
      const delayMs = 700 + Math.floor(i / batchSize) * 220;
      window.setTimeout(() => {
        slice.forEach(([k, u]) => void decodeOne(k, u));
      }, delayMs);
    }
  }

  /** 启动 7 轨真实自然与小镇环境白噪音循环（直驱 HTMLAudioElement，小工具离线模式自动切为 Web Audio 解码循环） */
  private startAmbientLoops(): void {
    if (typeof window === 'undefined') return;
    if (isMinitoolEnv()) {
      const ctx = this.ensureContext();
      if (!ctx || !this.ambientBus) return;
      if (!this.ambientTracks.size) {
        const bus = this.ambientBus;
        void loadAudioPack().then(async (pack) => {
          if (!pack) return;
          for (const [key, url] of Object.entries(AMBIENT_FILES) as [AmbientTrackKey, string][]) {
            if (this.ambientTracks.has(key)) continue;
            const gainNode = ctx.createGain();
            gainNode.gain.value = 0;
            gainNode.connect(bus);
            const tr: AmbientTrack = { el: null, gainNode, vol: 0, playing: false };
            this.ambientTracks.set(key, tr);
            const b64 = pack[url];
            if (!b64) continue;
            try {
              const buf = await ctx.decodeAudioData(base64ToArrayBuffer(b64));
              const src = ctx.createBufferSource();
              src.buffer = buf;
              src.loop = true;
              src.connect(gainNode);
              src.start();
              tr.playing = true;
            } catch {
              // 忽略单条解码失败
            }
          }
        });
      }
      return;
    }
    if (typeof Audio === 'undefined') return;
    if (!this.ambientTracks.size) {
      for (const [key, url] of Object.entries(AMBIENT_FILES) as [AmbientTrackKey, string][]) {
        const el = new Audio(assetUrl(url));
        el.loop = true;
        el.preload = 'auto';
        el.volume = 0;
        el.muted = this._muted;
        this.ambientTracks.set(key, { el, gainNode: null, vol: 0, playing: false });
      }
    }
    if (this._muted) return;
    for (const tr of this.ambientTracks.values()) {
      if (tr.el && (!tr.playing || tr.el.paused)) {
        tr.el.play().then(() => {
          tr.playing = true;
        }).catch(() => {});
      }
    }
  }

  private createReverbImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        const w = Math.random() * 2 - 1;
        lp = lp * 0.64 + w * 0.36;
        d[i] = lp * env * 0.56;
      }
    }
    return buf;
  }

  /**
   * 每帧根据昼夜时段、镜头远近、小镇规模、天气、四季与水系规模平滑混音 7 轨自然环境声，
   * 并按 Tiny Glade 留白节奏触发真实立式钢琴 / 竖琴 / 钢片琴散音小乐句。
   */
  update(
    dt: number,
    _time: number,
    nightLevel: number,
    camDist: number,
    houseCount = 0,
    raining = false,
    season: 'spring' | 'summer' | 'autumn' | 'winter' = 'summer',
    waterCells = 0,
  ): void {
    if (!this.unlocked || this._muted || !this.ambientTracks.size) return;

    const dayLevel = Math.max(0, 1 - nightLevel * 1.25);
    const closeFactor = Math.max(0, Math.min(1, (68 - camDist) / 42));
    const townFactor = Math.min(1, houseCount / 3);
    const waterBoost = 1 + Math.min(0.28, waterCells * 0.015);
    const rainDuck = raining ? 0.52 : 1.0;

    const birdSeason = season === 'winter' ? 0.24 : season === 'spring' ? 1.15 : season === 'autumn' ? 0.78 : 1.0;
    const cricketSeason = season === 'winter' ? 0.06 : season === 'spring' ? 0.65 : season === 'autumn' ? 0.85 : 1.0;
    const chimeSeason = season === 'winter' ? 1.18 : season === 'autumn' ? 1.15 : season === 'spring' ? 1.12 : 1.0;
    const gullSeason = season === 'winter' ? 0.65 : 1.0;

    const targets: Record<AmbientTrackKey, number> = {
      waves: (0.26 + 0.15 * closeFactor) * (1 - nightLevel * 0.22) * waterBoost,
      birds: 0.38 * dayLevel * (0.55 + 0.45 * closeFactor) * rainDuck * birdSeason,
      seagulls: 0.16 * dayLevel * rainDuck * gullSeason,
      crickets: 0.42 * Math.max(0, (nightLevel - 0.18) / 0.82) * rainDuck * cricketSeason,
      cafe: 0.32 * townFactor * closeFactor * (1 - nightLevel * 0.45),
      chimes: 0.13 * Math.max(townFactor, 0.25) * (0.5 + 0.5 * closeFactor) * chimeSeason,
      rain: raining ? 0.46 : 0,
    };

    const k = Math.min(1, dt * 3.5);
    for (const [key, tr] of this.ambientTracks) {
      const target = targets[key];
      tr.vol += (target - tr.vol) * k;
      if (tr.gainNode && this.ctx) {
        tr.gainNode.gain.setTargetAtTime(Math.max(0, tr.vol), this.ctx.currentTime, 0.06);
      } else if (tr.el) {
        const v = Math.max(0, Math.min(1, tr.vol * this._ambientVol * 1.45));
        if (Math.abs(tr.el.volume - v) > 0.002) tr.el.volume = v;
      }
    }

    // Tiny Glade 风格极简留白散音：100% 真实立式暖钢琴 + 音乐会竖琴 + 钟琴 / 八音盒，每 8~14 秒轻飘一句
    if (this._sparseMusic && this._ambientVol > 0.04 && this.musicBus) {
      this.sparseMusicTimer -= dt;
      if (this.sparseMusicTimer <= 0) {
        this.sparseMusicTimer = 8.0 + Math.random() * 6.5;
        this.emitSparseAmbientPhrase(season, nightLevel, raining);
      }
    }
  }

  /**
   * 100% 真实多音区录音棚乐器播放原语（piano / harp / marimba / glock）：
   * 自动挑选距离目标频率最近的原生录音，保持最纯粹的原声木箱与琴弦泛音，彻底零电子味！
   */
  private playInstrumentNote(
    inst: InstrumentKind,
    freq: number,
    opts: {
      delay?: number;
      gain?: number;
      dur?: number;
      wet?: boolean;
      toMusicBus?: boolean;
      detuneJitter?: boolean;
    } = {},
  ): boolean {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    const bank = INSTRUMENT_BANKS[inst];
    let best: { key: SampleKey; freq: number; buf: AudioBuffer } | null = null;
    let bestDist = Infinity;
    for (const entry of bank) {
      const buf = this.samples.get(entry.key);
      if (!buf) continue;
      const dist = Math.abs(Math.log2(freq / entry.freq));
      if (dist < bestDist) {
        bestDist = dist;
        best = { ...entry, buf };
      }
    }
    if (!best) return false;

    const delay = opts.delay ?? 0;
    const gain = opts.gain ?? 0.34;
    const wet = opts.wet ?? true;
    const jitter = opts.detuneJitter === false ? 1.0 : 0.994 + Math.random() * 0.012;
    const rate = Math.max(0.45, Math.min(2.2, (freq / best.freq) * jitter));

    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = best.buf;
    src.playbackRate.setValueAtTime(rate, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.006);
    if (opts.dur && opts.dur > 0.08) {
      g.gain.setValueAtTime(gain, t0 + opts.dur * 0.55);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
    }

    src.connect(g);
    if (opts.toMusicBus && this.musicBus) {
      g.connect(this.musicBus);
    } else {
      this.connectOut(g, wet);
    }
    src.start(t0);
    if (opts.dur && opts.dur > 0.08) {
      src.stop(t0 + opts.dur + 0.04);
    }
    return true;
  }

  /** Tiny Glade 式留白散音：100% 真实立式暖钢琴 / 音乐会竖琴 / 钢片琴 / 八音盒随四季昼夜缓缓落音 */
  private emitSparseAmbientPhrase(season: 'spring' | 'summer' | 'autumn' | 'winter', nightLevel: number, raining: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus || this._muted) return;

    const scales: Record<string, number[]> = {
      spring: [293.66, 329.63, 392.0, 440.0, 493.88, 587.33, 659.25], // G 大调明媚春风
      summer: [261.63, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25], // C 大调海岛晴空
      autumn: [261.63, 293.66, 329.63, 392.0, 440.0, 523.25], // 暖金秋日
      winter: [392.0, 493.88, 523.25, 587.33, 659.25, 783.99], // 晶莹冬雪
      night: [261.63, 329.63, 392.0, 493.88, 587.33, 659.25], // Cmaj9 温柔月夜
    };
    const pool = nightLevel > 0.48 ? scales.night : scales[season] ?? scales.summer;
    const duck = raining ? 0.78 : 1.0;

    // 冬雪或月夜偶尔点缀一段遥远的真实 CC0 八音盒
    if ((season === 'winter' || nightLevel > 0.5) && Math.random() < 0.28 && this.samples.has('musicBox')) {
      const buf = this.samples.get('musicBox')!;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = season === 'winter' ? 1.05 : 0.94;
      const g = ctx.createGain();
      const t0 = ctx.currentTime + 0.1;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.24 * duck, t0 + 0.15);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.1);
      src.connect(g);
      g.connect(this.musicBus);
      src.start(t0, 0, 2.2);
      return;
    }

    // 真实立式钢琴温柔低音和声托底 + 2~3 颗竖琴/钢琴散落旋律音
    const rootFreq = pool[0];
    this.playInstrumentNote('piano', rootFreq, { delay: 0, gain: 0.24 * duck, toMusicBus: true });

    const count = 2 + Math.floor(Math.random() * 2); // 2~3 音轻盈留白
    const leadInst: InstrumentKind =
      season === 'winter' ? 'glock' : nightLevel > 0.48 ? 'piano' : Math.random() < 0.55 ? 'harp' : 'piano';
    let offset = 0.45 + Math.random() * 0.25;
    let lastIdx = 1 + Math.floor(Math.random() * (pool.length - 1));
    for (let i = 0; i < count; i++) {
      const step = Math.random() < 0.65 ? 1 : -1;
      lastIdx = Math.max(1, Math.min(pool.length - 1, lastIdx + step));
      const freq = pool[lastIdx];
      const noteGain = (leadInst === 'glock' ? 0.14 : 0.22) * duck;
      this.playInstrumentNote(leadInst, freq, { delay: offset, gain: noteGain, toMusicBus: true });
      offset += 0.58 + Math.random() * 0.62;
    }
  }

  /** Townscaper / Dorfromantik 式连续建造五声音阶连击倍率（2.2 秒内连续操作自动编织真实乐器旋律） */
  private nextComboRatio(): number {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastComboAt > 2200) {
      this.comboStep = 0;
    } else {
      this.comboStep = (this.comboStep + 1) % 8;
    }
    this.lastComboAt = now;
    const LADDER = [1.0, 1.122, 1.26, 1.498, 1.682, 2.0, 1.682, 1.498];
    return LADDER[this.comboStep];
  }

  /**
   * 实体温润圆木触感（用于盖章、受阻低音、抬起落位等中低频木质交互；普通高频 UI 按钮请用 playSoftUiClick）
   */
  private playTactileWood(high = true, rate = 1.0, gain = 0.24, delay = 0, wet = false, dur = 0.14): void {
    const ok = this.playSampleSlice(high ? 'logdrumHi' : 'logdrumLo', {
      dur,
      gain,
      rate: rate * (0.985 + Math.random() * 0.03),
      offset: 0,
      randomOffset: false,
      attack: 0.004,
      delay,
      filterFreq: high ? 1500 : 950,
      wet,
    });
    if (!ok) {
      this.playOneShot('woodPop', { gain: gain * 0.85, rate, delay, wet });
    }
  }

  /**
   * 护耳柔和 UI 点击（借鉴动森 / Unpacking / Tiny Glade 的高频交互声学铁律）：
   *   - 使用实测高频比低频低 17dB 的圆润真实软水珠（drop2/3/4）+ 1350Hz 丝绒低通 + 纯干声短收尾；
   *   - 零高频刺耳、零拖尾疲劳，连续点 200 次都像按在温润软木/鹅卵石键帽上一样舒服！
   */
  private playSoftUiClick(opts: { rate?: number; gain?: number; softWood?: boolean } = {}): void {
    const softDrops: SampleKey[] = ['drop2', 'drop3', 'drop4'];
    const key = softDrops[Math.floor(Math.random() * softDrops.length)];
    const jitter = 0.96 + Math.random() * 0.08;
    const rate = (opts.rate ?? 0.92) * jitter;
    const gain = opts.gain ?? 0.24;

    this.playSampleSlice(key, {
      dur: 0.11,
      gain,
      rate,
      offset: 0,
      randomOffset: false,
      attack: 0.005,
      filterFreq: 1350,
      wet: false,
    });

    if (opts.softWood) {
      this.playSampleSlice('logdrumLo', {
        dur: 0.075,
        gain: gain * 0.42,
        rate: 0.95 * jitter,
        offset: 0,
        randomOffset: false,
        attack: 0.004,
        filterFreq: 900,
        wet: false,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 真实声学采样切片播放器（带黄金高能切点，零静音哑火）
  // ---------------------------------------------------------------------------

  private connectOut(node: AudioNode, wet = true): void {
    if (this.sfxBus) node.connect(this.sfxBus);
    if (wet && this.reverbBus) node.connect(this.reverbBus);
  }

  private playSampleSlice(
    key: SampleKey,
    opts: {
      dur?: number;
      gain?: number;
      rate?: number;
      delay?: number;
      offset?: number;
      randomOffset?: boolean;
      attack?: number;
      wet?: boolean;
      filterFreq?: number;
    } = {},
  ): boolean {
    const ctx = this.ensureContext();
    const buf = this.samples.get(key);
    if (!ctx || !buf) return false;

    const dur = opts.dur ?? 0.25;
    const gain = opts.gain ?? 0.32;
    const rate = opts.rate ?? 1.0;
    const delay = opts.delay ?? 0;
    const attack = opts.attack ?? 0.01;
    const wet = opts.wet ?? true;

    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(rate, t0);

    const maxStart = Math.max(0, buf.duration - dur * rate - 0.12);
    let offset = opts.offset ?? 0;
    if (opts.randomOffset !== false && opts.offset === undefined) {
      const hotspots = SAMPLE_HOTSPOTS[key];
      if (hotspots && hotspots.length > 0) {
        const valid = hotspots.filter((s) => s <= maxStart);
        offset = valid.length > 0 ? valid[Math.floor(Math.random() * valid.length)] : 0;
      } else {
        const minStart = Math.min(0.25, maxStart * 0.2);
        offset = minStart + Math.random() * Math.max(0, maxStart - minStart);
      }
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    if (opts.filterFreq) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(opts.filterFreq, t0);
      src.connect(f);
      f.connect(g);
    } else {
      src.connect(g);
    }
    this.connectOut(g, wet);

    src.start(t0, offset, dur * rate + 0.04);
    return true;
  }

  /**
   * 直接播放完整单次真实音效采样（保留 0ms 原始录音声学瞬态，不切头去尾）
   */
  private playOneShot(
    key: SampleKey,
    opts: {
      gain?: number;
      rate?: number;
      delay?: number;
      wet?: boolean;
    } = {},
  ): boolean {
    const ctx = this.ensureContext();
    const buf = this.samples.get(key);
    if (!ctx || !buf) return false;

    const gain = opts.gain ?? 0.5;
    const rate = opts.rate ?? 1.0;
    const delay = opts.delay ?? 0;
    const wet = opts.wet ?? false;

    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(rate, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    src.connect(g);
    this.connectOut(g, wet);
    src.start(t0);
    return true;
  }

  // ---------------------------------------------------------------------------
  // 玩法事件 ASMR 接口（全部真实录音 + 多音区真实乐器）
  // ---------------------------------------------------------------------------

  private placeVariant = 0;

  /**
   * 盖房块：复刻《Townscaper》标志性的「圆润空腔啵啪 + 陶瓦连跳 + 屋脊锁扣」
   * 并按 1F→2F→3F→4F 和谐五声音阶逐层上扬！
   */
  playBlockPlace(
    level: number,
    _colorIdx = 0,
    special?: 'shop' | 'clocktower' | 'lighthouse' | 'sunroom' | null,
  ): void {
    const LEVEL_SCALE = [0.96, 1.078, 1.21, 1.438];
    const scalePitch = LEVEL_SCALE[Math.max(0, Math.min(LEVEL_SCALE.length - 1, level))] ?? 1.0;
    const rate = scalePitch * (0.988 + Math.random() * 0.024);

    const keys: SampleKey[] = ['tsPlace1', 'tsPlace2', 'tsPlace3'];
    const key = keys[this.placeVariant % keys.length];
    this.placeVariant++;

    this.playOneShot(key, {
      gain: 0.9,
      rate,
      delay: 0,
      wet: false,
    });

    if (special) {
      this.playOneShot('tsSpecial', {
        gain: 0.72,
        rate: rate * 1.06,
        delay: 0.125,
        wet: true,
      });
      // 特殊冠顶追加一颗轻柔真实钢片琴星光
      this.playInstrumentNote('glock', 523.25 * scalePitch, { delay: 0.14, gain: 0.18, wet: true });
    }
  }

  /** 拆房块：Townscaper 风格的向下空腔抽离「啵噜↘ · 咔嗒」 */
  playBlockRemove(level = 0): void {
    const LEVEL_SCALE = [0.96, 1.06, 1.16, 1.28];
    const scalePitch = LEVEL_SCALE[Math.max(0, Math.min(LEVEL_SCALE.length - 1, level))] ?? 1.0;
    const rate = scalePitch * (0.985 + Math.random() * 0.03);
    this.playOneShot('tsRemove', {
      gain: 0.84,
      rate,
      delay: 0,
      wet: false,
    });
  }

  playRoadPaint(kind: RoadKind | null, erase = false): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastRoadSoundAt < 62) return;
    this.lastRoadSoundAt = now;

    if (erase || !kind) {
      this.playSampleSlice('paper', { dur: 0.16, gain: 0.36, rate: 0.94 + Math.random() * 0.12, wet: false });
      this.playTactileWood(false, 0.95, 0.18, 0, false);
      return;
    }
    const combo = this.nextComboRatio();
    if (kind === 'dirt') {
      this.playSampleSlice('crunch', { dur: 0.19, gain: 0.44, rate: 0.92 + Math.random() * 0.16, attack: 0.01, wet: false });
      this.playInstrumentNote('marimba', 293.66 * combo, { delay: 0.005, gain: 0.2, dur: 0.35 });
    } else if (kind === 'stone' || kind === 'brick') {
      this.playSampleSlice('gravel', { dur: 0.17, gain: 0.46, rate: (kind === 'brick' ? 0.96 : 1.05) + Math.random() * 0.16, attack: 0.008, wet: true });
      if (kind === 'brick') {
        this.playSampleSlice('chimes', { dur: 0.24, gain: 0.2, rate: 1.12, delay: 0.015, wet: true });
      }
      this.playInstrumentNote('marimba', 392.0 * combo, { delay: 0.005, gain: 0.24, dur: 0.36 });
    } else if (kind === 'garden') {
      this.playSampleSlice('leaves', { dur: 0.18, gain: 0.38, rate: 1.0 + Math.random() * 0.16, attack: 0.01, wet: true });
      this.playInstrumentNote('harp', 440.0 * combo, { delay: 0.005, gain: 0.22, dur: 0.55 });
    } else if (kind === 'modern') {
      this.playSampleSlice('paper', { dur: 0.16, gain: 0.34, rate: 0.88 + Math.random() * 0.1, wet: false });
      this.playTactileWood(false, 0.9, 0.22, 0, false);
      this.playInstrumentNote('marimba', 329.63 * combo, { delay: 0.005, gain: 0.2, dur: 0.3 });
    } else if (kind === 'rail') {
      this.playSampleSlice('clock', { dur: 0.12, gain: 0.38, rate: 1.12 + Math.random() * 0.1, attack: 0.004, wet: true });
      this.playOneShot('woodSnap', { gain: 0.38, rate: 1.02 + Math.random() * 0.08, wet: false });
      this.playInstrumentNote('marimba', 523.25 * combo, { delay: 0.004, gain: 0.18, dur: 0.28 });
    } else {
      this.playOneShot('woodThock', { gain: 0.4, rate: 0.9 + Math.random() * 0.1, wet: true });
      this.playInstrumentNote('marimba', 293.66 * combo, { delay: 0.005, gain: 0.24, dur: 0.38 });
    }
  }

  playLandPaint(erase = false, brush: 'grass' | 'sand' | 'rock' | 'hill' = 'grass', elev = 0): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastLandSoundAt < 68) return;
    this.lastLandSoundAt = now;

    if (brush === 'hill') {
      const scale = [0.88, 1.0, 1.14, 1.32][Math.max(0, Math.min(3, elev))] ?? 1.0;
      this.playTactileWood(!erase, scale, 0.32, 0, true);
      this.playSampleSlice('crunch', { dur: 0.16, gain: 0.3, rate: scale, delay: 0.015, wet: false });
      this.playInstrumentNote('marimba', (erase ? 261.63 : 329.63) * scale, { delay: 0.01, gain: 0.24, dur: 0.45 });
      return;
    }

    if (!erase) {
      const combo = this.nextComboRatio();
      if (brush === 'sand') {
        this.playSampleSlice('crunch', { dur: 0.22, gain: 0.46, rate: 1.12 + Math.random() * 0.14, attack: 0.012, wet: true });
        this.playInstrumentNote('marimba', 392.0 * combo, { delay: 0.01, gain: 0.18, dur: 0.34 });
      } else if (brush === 'rock') {
        this.playSampleSlice('gravel', { dur: 0.22, gain: 0.48, rate: 0.86 + Math.random() * 0.14, attack: 0.008, wet: true });
        this.playTactileWood(false, 0.85, 0.26, 0, false);
      } else {
        this.playSampleSlice('bubbles', {
          dur: 0.24,
          gain: 0.46,
          rate: 0.96 + Math.random() * 0.16,
          attack: 0.01,
          wet: true,
        });
        this.playSampleSlice('crunch', { dur: 0.16, gain: 0.22, rate: 1.15, delay: 0.03, wet: false });
        this.playInstrumentNote('marimba', 329.63 * combo, { delay: 0.01, gain: 0.2, dur: 0.36 });
      }
    } else {
      this.playSampleSlice('droplets', {
        dur: 0.26,
        gain: 0.48,
        rate: 0.9 + Math.random() * 0.16,
        attack: 0.01,
        wet: true,
      });
    }
  }

  /** 自由水系画笔专属 ASMR（真实水珠 + 真实马林巴/钢片琴五声音阶水韵连击） */
  playWaterPaint(kind: WaterKind | null, erase = false): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastWaterSoundAt < 72) return;
    this.lastWaterSoundAt = now;

    if (erase || !kind) {
      this.playSampleSlice('crunch', { dur: 0.18, gain: 0.4, rate: 0.96 + Math.random() * 0.12, wet: false });
      this.playTactileWood(false, 0.92, 0.22, 0, false);
      return;
    }
    const combo = this.nextComboRatio();
    const drops: SampleKey[] = ['drop1', 'drop2', 'drop3', 'drop4'];
    const dropKey = drops[Math.floor(Math.random() * drops.length)];
    if (kind === 'onsen') {
      this.playSampleSlice('bubbles', { dur: 0.36, gain: 0.56, rate: 0.84 + Math.random() * 0.1, attack: 0.015, wet: true });
      this.playOneShot(dropKey, { gain: 0.36, rate: 0.8 * Math.min(1.4, combo), delay: 0.03, wet: true });
      this.playInstrumentNote('marimba', 293.66 * combo, { delay: 0.015, gain: 0.22, dur: 0.48 });
    } else if (kind === 'canal') {
      this.playSampleSlice('gravel', { dur: 0.18, gain: 0.4, rate: 0.95 + Math.random() * 0.12, wet: false });
      this.playSampleSlice('droplets', { dur: 0.26, gain: 0.44, rate: 1.0 + Math.random() * 0.14, delay: 0.025, wet: true });
      this.playInstrumentNote('harp', 349.23 * combo, { delay: 0.015, gain: 0.22, dur: 0.55 });
    } else {
      this.playOneShot(dropKey, { gain: 0.5, rate: 0.92 * Math.min(1.45, combo), wet: true });
      this.playSampleSlice('droplets', { dur: 0.28, gain: 0.4, rate: 1.04 + Math.random() * 0.12, delay: 0.02, wet: true });
      this.playInstrumentNote('glock', 523.25 * Math.min(1.5, combo), { delay: 0.01, gain: 0.12, dur: 0.5 });
    }
  }

  /** 漫山花海画笔专属 ASMR（柔叶沙沙 + 真实音乐会竖琴五声音阶连击，拖涂像轻拂竖琴！） */
  playMeadowPaint(erase = false): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastMeadowSoundAt < 78) return;
    this.lastMeadowSoundAt = now;

    if (erase) {
      this.playSampleSlice('leaves', { dur: 0.16, gain: 0.34, rate: 0.84 + Math.random() * 0.1, wet: false });
      return;
    }
    const combo = this.nextComboRatio();
    this.playSampleSlice('leaves', { dur: 0.2, gain: 0.34, rate: 1.12 + Math.random() * 0.14, attack: 0.01, wet: true });
    this.playInstrumentNote('harp', 392.0 * combo, { delay: 0.008, gain: 0.28, dur: 0.72 });
  }

  /** 一键造林画笔专属 ASMR（真实树叶 / 竹节 + 真实马林巴/竖琴五声音阶） */
  playForestPaint(kind: 'sakura' | 'autumn' | 'bamboo' | 'pine' | 'palm', erase = false): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastForestSoundAt < 80) return;
    this.lastForestSoundAt = now;

    if (erase) {
      this.playOneShot('tsRemove', { gain: 0.46, rate: 1.08 + Math.random() * 0.08, wet: false });
      this.playSampleSlice('leaves', { dur: 0.18, gain: 0.28, rate: 0.88, wet: false });
      return;
    }
    const combo = this.nextComboRatio();
    if (kind === 'bamboo') {
      this.playOneShot('woodSnap', { gain: 0.5, rate: 0.96 * Math.min(1.45, combo), wet: true });
      this.playSampleSlice('leaves', { dur: 0.24, gain: 0.38, rate: 1.18, delay: 0.015, wet: true });
      this.playInstrumentNote('marimba', 440.0 * combo, { delay: 0.01, gain: 0.22, dur: 0.38 });
    } else if (kind === 'sakura') {
      this.playSampleSlice('leaves', { dur: 0.26, gain: 0.4, rate: 1.1 + Math.random() * 0.12, wet: true });
      this.playSampleSlice('chimes', { dur: 0.34, gain: 0.22, rate: 1.16, delay: 0.02, wet: true });
      this.playInstrumentNote('harp', 493.88 * combo, { delay: 0.01, gain: 0.24, dur: 0.65 });
    } else if (kind === 'palm') {
      this.playSampleSlice('crunch', { dur: 0.18, gain: 0.34, rate: 1.12, wet: false });
      this.playSampleSlice('leaves', { dur: 0.28, gain: 0.44, rate: 0.92 + Math.random() * 0.12, delay: 0.015, wet: true });
      this.playInstrumentNote('marimba', 349.23 * combo, { delay: 0.01, gain: 0.22, dur: 0.4 });
    } else {
      this.playTactileWood(true, 0.92 + Math.random() * 0.1, 0.24, 0, false);
      this.playSampleSlice('leaves', { dur: 0.28, gain: 0.44, rate: 0.96 + Math.random() * 0.14, delay: 0.01, wet: true });
      this.playInstrumentNote('marimba', 329.63 * combo, { delay: 0.01, gain: 0.22, dur: 0.42 });
    }
  }

  /**
   * 黄金三层「天文台级成就乐句」内部组合器：
   *   ① 实体触感锚点（由调用方提供）
   *   ② 空间共振光晕（真实颂钵 bowl + 真实星光铃树 bellTree / 风铃 chimes）
   *   ③ 真实音乐会竖琴 + 真实钢片琴 / 马林巴 4 音大调上行成就和弦！
   */
  private playTriumphHalo(opts: {
    notes: number[];
    leadInst: InstrumentKind;
    sparkleGlock?: boolean;
    bellTree?: boolean;
    bowlRate?: number;
    chimesRate?: number;
    baseDelay?: number;
    gainScale?: number;
  }): void {
    const d0 = opts.baseDelay ?? 0.04;
    const gs = opts.gainScale ?? 1.0;

    // 第 2 层：空间共振光晕（颂钵 + 风铃 / 星光铃树）
    if (opts.bowlRate) {
      this.playSampleSlice('bowl', { dur: 1.45, gain: 0.36 * gs, rate: opts.bowlRate, delay: d0, attack: 0.03, wet: true });
    }
    if (opts.bellTree) {
      this.playOneShot('bellTree', { gain: 0.34 * gs, rate: 1.04, delay: d0 + 0.03, wet: true });
    }
    if (opts.chimesRate) {
      this.playSampleSlice('chimes', { dur: 0.9, gain: 0.34 * gs, rate: opts.chimesRate, delay: d0 + 0.05, wet: true });
    }

    // 第 3 层：真实乐器上行成就琶音 + 顶音晶莹钢片琴星光
    opts.notes.forEach((f, idx) => {
      const nd = d0 + 0.02 + idx * 0.078;
      this.playInstrumentNote(opts.leadInst, f, { delay: nd, gain: (0.28 + idx * 0.025) * gs, wet: true });
      if (opts.sparkleGlock && idx === opts.notes.length - 1) {
        this.playInstrumentNote('glock', f, { delay: nd + 0.015, gain: 0.24 * gs, wet: true });
      }
    });
  }

  /** 按物件大类 + 细分款式播放定制声学 Foley（5 座新地标、5 个新生活建筑、水上奇观、四季名木全对齐！） */
  playEntityPlace(kind: 'tree' | 'flowers' | 'pond' | 'lamp', variant = 0): void {
    const drops: SampleKey[] = ['drop1', 'drop2', 'drop3', 'drop4'];
    const randDrop = drops[Math.floor(Math.random() * drops.length)];

    if (kind === 'tree') {
      if (variant === 10) {
        // 岚山翠竹：清脆竹节声 + 轻叶沙沙 + 真实马林巴
        this.playOneShot('woodSnap', { gain: 0.6, rate: 1.15, wet: true });
        this.playSampleSlice('leaves', { dur: 0.32, gain: 0.44, rate: 1.18, delay: 0.02, wet: true });
        this.playInstrumentNote('marimba', 587.33, { delay: 0.02, gain: 0.24 });
      } else if (variant === 4 || variant === 8) {
        // 粉白樱花 / 垂丝紫藤：花叶沙沙 + 真实竖琴 + 风铃
        this.playTactileWood(true, 1.0, 0.26, 0, false);
        this.playSampleSlice('leaves', { dur: 0.34, gain: 0.48, rate: 1.08, wet: true });
        this.playSampleSlice('chimes', { dur: 0.48, gain: 0.28, rate: 1.2, delay: 0.03, wet: true });
        this.playInstrumentNote('harp', 659.25, { delay: 0.025, gain: 0.24 });
      } else if (variant === 9) {
        // 海边椰树
        this.playSampleSlice('crunch', { dur: 0.22, gain: 0.44, rate: 1.08, wet: false });
        this.playSampleSlice('leaves', { dur: 0.38, gain: 0.54, rate: 0.88, delay: 0.02, wet: true });
        this.playInstrumentNote('marimba', 329.63, { delay: 0.02, gain: 0.22 });
      } else {
        this.playTactileWood(true, 0.94 + Math.random() * 0.1, 0.28, 0, false);
        this.playSampleSlice('leaves', { dur: 0.36, gain: 0.54, rate: 0.96 + Math.random() * 0.14, attack: 0.012, wet: true });
        this.playInstrumentNote('marimba', 349.23, { delay: 0.02, gain: 0.24 });
      }
      return;
    }

    if (kind === 'flowers') {
      if (variant >= 6) {
        // 鲜花拱门 / 复古花车
        this.playTactileWood(true, 1.04, 0.28, 0, false);
        this.playOneShot('woodSnap', { gain: 0.44, rate: 1.12, delay: 0.035, wet: true });
        this.playInstrumentNote('harp', 523.25, { delay: 0.03, gain: 0.25 });
        this.playInstrumentNote('harp', 659.25, { delay: 0.095, gain: 0.25 });
        this.playSampleSlice('chimes', { dur: 0.48, gain: 0.28, rate: 1.18, delay: 0.04, wet: true });
      } else {
        this.playSampleSlice('leaves', { dur: 0.25, gain: 0.44, rate: 1.2 + Math.random() * 0.14, attack: 0.01, wet: true });
        this.playInstrumentNote('harp', 523.25 * (0.96 + Math.random() * 0.12), { delay: 0.015, gain: 0.28 });
        this.playSampleSlice('chimes', { dur: 0.42, gain: 0.24, rate: 1.2, delay: 0.03, wet: true });
      }
      return;
    }

    if (kind === 'pond') {
      if (variant === 3) {
        // 水中鸟居：厚重木柱入水 + 神社颂钵 + 庄严竖琴
        this.playOneShot('woodThock', { gain: 0.62, rate: 0.85, wet: true });
        this.playSampleSlice('bubbles', { dur: 0.36, gain: 0.48, rate: 0.9, delay: 0.03, wet: true });
        this.playTriumphHalo({
          notes: [392.0, 493.88, 587.33],
          leadInst: 'harp',
          bowlRate: 1.0,
          baseDelay: 0.05,
          gainScale: 0.85,
        });
      } else if (variant === 4) {
        // 湖心小亭
        this.playOneShot('woodThock', { gain: 0.54, rate: 0.98, wet: true });
        this.playOneShot('woodSnap', { gain: 0.4, rate: 1.08, delay: 0.04, wet: true });
        this.playSampleSlice('droplets', { dur: 0.34, gain: 0.46, rate: 1.02, delay: 0.05, wet: true });
        this.playInstrumentNote('harp', 523.25, { delay: 0.04, gain: 0.22 });
      } else if (variant === 5 || variant === 6) {
        // 游湖天鹅船 / 许愿河灯
        this.playOneShot(randDrop, { gain: 0.54, rate: 1.05, wet: true });
        this.playSampleSlice('bubbles', { dur: 0.28, gain: 0.42, rate: 1.08, delay: 0.03, wet: true });
        if (variant === 6) {
          this.playInstrumentNote('glock', 783.99, { delay: 0.04, gain: 0.2 });
          this.playSampleSlice('chimes', { dur: 0.5, gain: 0.3, rate: 1.24, delay: 0.05, wet: true });
        }
      } else {
        this.playSampleSlice('bubbles', { dur: 0.34, gain: 0.54, rate: 0.92, attack: 0.01, wet: true });
        this.playSampleSlice('droplets', { dur: 0.36, gain: 0.52, rate: 1.05, delay: 0.07, attack: 0.01, wet: true });
        this.playOneShot(randDrop, { gain: 0.42, rate: 0.98, delay: 0.04, wet: true });
      }
      return;
    }

    // lamp 大类：按 5 座新地标、5 个生活新建筑与经典童话游乐分别配音！
    if (variant === 15) {
      // 荷兰大风车：厚实木石落位 + 风帆拂风 + 真实马林巴欢快双音
      this.playOneShot('woodThock', { gain: 0.66, rate: 0.84, wet: true });
      this.playOneShot('woodSnap', { gain: 0.46, rate: 0.96, delay: 0.05, wet: true });
      this.playSampleSlice('paper', { dur: 0.32, gain: 0.32, rate: 0.82, delay: 0.07, attack: 0.03, wet: true });
      this.playInstrumentNote('marimba', 392.0, { delay: 0.04, gain: 0.28 });
      this.playInstrumentNote('marimba', 523.25, { delay: 0.12, gain: 0.3 });
      this.playInstrumentNote('harp', 659.25, { delay: 0.2, gain: 0.24 });
    } else if (variant === 16) {
      // 中式飞檐古塔：厚重石座 + 古钟颂钵 + 东方五声竖琴余韵
      this.playOneShot('woodThock', { gain: 0.64, rate: 0.82, wet: true });
      this.playSampleSlice('gravel', { dur: 0.22, gain: 0.36, rate: 0.95, delay: 0.03, wet: true });
      this.playTriumphHalo({
        notes: [293.66, 392.0, 440.0, 587.33],
        leadInst: 'harp',
        bowlRate: 0.95,
        baseDelay: 0.05,
        gainScale: 0.92,
      });
    } else if (variant === 17) {
      // 星海天文台（筑梦奇观 0/1）：完整升级版黄金三层！真实木石落位 + 颂钵/风铃/星光铃树 + 真实马林巴&钢片琴星海大调和弦！
      this.playOneShot('woodThock', { gain: 0.62, rate: 0.88, wet: true });
      this.playInstrumentNote('piano', 261.63, { delay: 0.03, gain: 0.28, wet: true });
      this.playTriumphHalo({
        notes: [523.25, 659.25, 783.99, 1046.5],
        leadInst: 'marimba',
        sparkleGlock: true,
        bellTree: true,
        bowlRate: 1.08,
        chimesRate: 1.15,
        baseDelay: 0.04,
        gainScale: 1.0,
      });
    } else if (variant === 18 || variant === 19) {
      // 初雪圣诞树（真实 CC0 雪橇铃 + 钟琴星光！） / 星海神树（星光铃树 + 颂钵 + 竖琴四音和弦！）
      this.playTactileWood(true, 0.95, 0.32, 0, true);
      if (variant === 18) {
        this.playSampleSlice('sleighBells', { dur: 1.25, gain: 0.46, rate: 1.05, offset: 0, randomOffset: false, attack: 0.02, wet: true });
      }
      this.playInstrumentNote('piano', variant === 18 ? 392.0 : 261.63, { delay: 0.03, gain: 0.26, wet: true });
      this.playTriumphHalo({
        notes: variant === 18 ? [587.33, 739.99, 880.0, 1174.66] : [523.25, 659.25, 783.99, 1046.5],
        leadInst: 'harp',
        sparkleGlock: true,
        bellTree: true,
        bowlRate: variant === 19 ? 1.14 : undefined,
        chimesRate: variant === 18 ? 1.24 : 1.12,
        baseDelay: 0.04,
        gainScale: 1.0,
      });
    } else if (variant === 14) {
      // 浪漫摩天轮：厚实支架落位 + 真实 CC0 八音盒旋律 + 柔光竖琴
      this.playTactileWood(false, 0.96, 0.34, 0, true);
      const ok = this.playSampleSlice('musicBox', { dur: 1.45, gain: 0.52, rate: 1.0, offset: 0, randomOffset: false, attack: 0.02, wet: true });
      this.playInstrumentNote('harp', 587.33, { delay: 0.05, gain: 0.24 });
      if (!ok) {
        this.playTriumphHalo({ notes: [587.33, 739.99, 880.0], leadInst: 'glock', chimesRate: 1.18, gainScale: 0.85 });
      }
    } else if (variant === 10) {
      // 沙滩遮阳伞
      this.playSampleSlice('crunch', { dur: 0.22, gain: 0.46, rate: 1.15, wet: false });
      this.playSampleSlice('paper', { dur: 0.24, gain: 0.42, rate: 1.05, delay: 0.04, wet: true });
    } else if (variant === 11) {
      // 发光贩卖机：真实清脆按键 + 易拉罐落出咕咚
      this.playOneShot('tick2', { gain: 0.4, rate: 1.15, wet: false });
      this.playTactileWood(true, 1.22, 0.24, 0.02, false);
      this.playOneShot('drop2', { gain: 0.48, rate: 1.16, delay: 0.09, wet: true });
    } else if (variant === 12) {
      // 铁道候车亭：木亭落位 + 真实 CC0 电车铜铃轻响
      this.playTactileWood(false, 0.94, 0.32, 0, true);
      this.playOneShot('woodSnap', { gain: 0.4, rate: 1.04, delay: 0.04, wet: true });
      this.playSampleSlice('tramBell', { dur: 0.65, gain: 0.36, rate: 1.05, offset: 0, randomOffset: false, delay: 0.08, wet: true });
    } else if (variant === 13) {
      // 许愿绘马架：真实木牌轻碰 + 日式风铃 + 钟琴一响
      this.playOneShot('woodSnap', { gain: 0.48, rate: 1.12, wet: true });
      this.playOneShot('woodSnap', { gain: 0.34, rate: 1.28, delay: 0.06, wet: true });
      this.playSampleSlice('chimes', { dur: 0.58, gain: 0.36, rate: 1.24, delay: 0.04, wet: true });
      this.playInstrumentNote('glock', 880.0, { delay: 0.08, gain: 0.16 });
    } else if (variant === 7) {
      // 许愿喷泉
      this.playSampleSlice('droplets', { dur: 0.42, gain: 0.54, rate: 1.05, wet: true });
      this.playSampleSlice('bubbles', { dur: 0.32, gain: 0.44, rate: 1.0, delay: 0.05, wet: true });
      this.playInstrumentNote('glock', 659.25, { delay: 0.06, gain: 0.18 });
    } else if (variant === 8 || variant === 9) {
      // 旋转木马（真实 CC0 八音盒！） / 热气球
      this.playTactileWood(true, 0.98, 0.3, 0, true);
      if (variant === 9) this.playSampleSlice('paper', { dur: 0.28, gain: 0.36, rate: 0.88, delay: 0.04, wet: true });
      const ok = variant === 8 && this.playSampleSlice('musicBox', { dur: 1.35, gain: 0.5, rate: 1.08, offset: 0, randomOffset: false, delay: 0.03, wet: true });
      if (!ok) {
        this.playTriumphHalo({ notes: [523.25, 659.25, 783.99], leadInst: 'harp', chimesRate: 1.2, gainScale: 0.85 });
      }
    } else if (variant === 5) {
      // 篝火露营
      this.playSampleSlice('paper', { dur: 0.22, gain: 0.36, rate: 0.96, wet: false });
      this.playSampleSlice('crunch', { dur: 0.26, gain: 0.42, rate: 1.18, delay: 0.04, wet: true });
    } else {
      // 经典路灯 / 月亮花灯 / 野餐 / 秋千（真实马林巴五声音阶连击！）
      const combo = this.nextComboRatio();
      this.playOneShot('woodSnap', { gain: 0.38, rate: 1.06, wet: true });
      this.playInstrumentNote('marimba', 440.0 * combo, { delay: 0, gain: 0.24, dur: 0.45 });
      this.playInstrumentNote('harp', 659.25 * combo, { delay: 0.045, gain: 0.18, dur: 0.55 });
    }
  }

  /** 旋转预览/物件（R 键或旋转按钮）：柔和木旋钮轻转，无高频刺耳 */
  playRotate(): void {
    this.playSampleSlice('woodMove', {
      dur: 0.14,
      gain: 0.24,
      rate: 0.96 + Math.random() * 0.08,
      offset: 0,
      randomOffset: false,
      attack: 0.005,
      filterFreq: 1650,
      wet: false,
    });
    this.playSoftUiClick({ rate: 0.88, gain: 0.16 });
  }

  /** 轻点选中岛上物件：柔和软圆一触，久点不累耳 */
  playSelect(): void {
    this.playSoftUiClick({ rate: 0.96, gain: 0.24 });
  }

  /** 拖拽抬起物件 */
  playLift(): void {
    this.playSampleSlice('woodMove', {
      dur: 0.14,
      gain: 0.26,
      rate: 1.04,
      offset: 0,
      randomOffset: false,
      attack: 0.005,
      filterFreq: 1700,
      wet: false,
    });
    this.playSoftUiClick({ rate: 1.02, gain: 0.2 });
  }

  /** 拖拽稳稳放回地面 */
  playDrop(): void {
    this.playTactileWood(false, 0.94, 0.24, 0, false, 0.12);
    this.playSoftUiClick({ rate: 0.84, gain: 0.18 });
  }

  /** 放不下 / 未解锁 / 已达限量上限时的温和低音双轻敲（护耳不刺耳） */
  playBlocked(): void {
    this.playTactileWood(false, 0.86, 0.2, 0, false, 0.09);
    this.playTactileWood(false, 0.74, 0.18, 0.085, false, 0.1);
  }

  /** 抽屉卡片、子分栏、底部工具按钮：柔和温润护耳触感（彻底消除高频听觉疲劳！） */
  playDrawerClick(isTab = false): void {
    if (isTab) {
      this.playSoftUiClick({ rate: 0.94, gain: 0.25, softWood: true });
    } else {
      this.playSoftUiClick({ rate: 0.9, gain: 0.22 });
    }
  }

  /** 手账本/猫报翻页：精准命中 paper.mp3 黄金高能切点，每次必响！ */
  playPageFlip(): void {
    this.playSampleSlice('paper', { dur: 0.24, gain: 0.56, rate: 1.02 + Math.random() * 0.12, attack: 0.006, wet: false });
  }

  /**
   * 四季邮戳「天文台级」仪式感盖章音（获得新邮戳 / 展开珍藏明信片 / 保存岛屿名片）：
   *   ① 扎实温润的真实空心木章落纸「噗咚」+ 真实纸张微振
   *   ② 真实颂钵与星光铃树空间光晕
   *   ③ 真实音乐会竖琴 + 钢片琴 4 音大调上行成就和弦，盖下的瞬间满满成就感！
   */
  playStampThump(celebrate = true): void {
    // ① 实体落印触感：真实圆木低音落纸 + 轻木回弹 + 必响真实纸声
    this.playTactileWood(false, 0.86, 0.44, 0, true);
    this.playOneShot('woodPop', { gain: 0.42, rate: 0.84, delay: 0.012, wet: true });
    this.playSampleSlice('paper', { dur: 0.22, gain: 0.48, rate: 0.94, delay: 0.025, attack: 0.006, wet: false });

    if (!celebrate) {
      // 轻量化保存名片盖章：落印后给一串简洁温暖的双音竖琴回应
      this.playInstrumentNote('harp', 523.25, { delay: 0.04, gain: 0.26 });
      this.playInstrumentNote('glock', 783.99, { delay: 0.11, gain: 0.2 });
      return;
    }

    // ② + ③ 完整天文台级珍藏成就光晕（颂钵 + 星光铃树 + 钢琴暖底 + 竖琴/钢片琴 4 音上行和弦）
    this.playInstrumentNote('piano', 261.63, { delay: 0.05, gain: 0.24, wet: true });
    this.playTriumphHalo({
      notes: [523.25, 659.25, 783.99, 1046.5],
      leadInst: 'harp',
      sparkleGlock: true,
      bellTree: true,
      bowlRate: 1.04,
      chimesRate: 1.18,
      baseDelay: 0.06,
      gainScale: 0.92,
    });
  }

  /**
   * 细细欣赏「NPC 心意柜」里的已收藏宝贝：
   *   ① 温润木盒轻启（logdrumHi + 纸签）
   *   ② 珍藏微光（真实风铃）
   *   ③ 真实钢琴暖底 + 真实竖琴 & 钢片琴 3 音温柔珍藏乐句，每一次点开都有捧在手心的成就感！
   */
  playKeepsakeInspect(): void {
    this.playTactileWood(true, 1.06, 0.24, 0, true);
    this.playSampleSlice('paper', { dur: 0.16, gain: 0.26, rate: 1.12, delay: 0.015, wet: false });
    this.playInstrumentNote('piano', 392.0, { delay: 0.02, gain: 0.22, wet: true });
    this.playTriumphHalo({
      notes: [523.25, 659.25, 783.99],
      leadInst: 'harp',
      sparkleGlock: true,
      chimesRate: 1.22,
      baseDelay: 0.03,
      gainScale: 0.78,
    });
  }

  /** 封面页点击「登上浮岛」那一瞬间的温柔解锁序曲（立即唤醒海浪林鸟 + 真实立式钢琴与竖琴轻拂） */
  playWelcomeChord(): void {
    this.ensureContext();
    this.startAmbientLoops();
    if (this._muted) return;
    this.playSampleSlice('chimes', { dur: 0.9, gain: 0.24, rate: 1.15, delay: 0.04, wet: true });
    this.playInstrumentNote('piano', 261.63, { delay: 0.02, gain: 0.28, wet: true });
    this.playInstrumentNote('harp', 392.0, { delay: 0.09, gain: 0.24, wet: true });
    this.playInstrumentNote('harp', 523.25, { delay: 0.18, gain: 0.26, wet: true });
    this.playInstrumentNote('harp', 659.25, { delay: 0.28, gain: 0.24, wet: true });
    this.playInstrumentNote('glock', 783.99, { delay: 0.36, gain: 0.16, wet: true });
  }

  /**
   * 收到新 NPC 心意收藏 / 兑换活动礼券 / 解锁筑梦奇观：
   *   最饱满的「天文台级」黄金三层庆贺乐句！
   */
  playUnlockFanfare(): void {
    this.playTactileWood(false, 0.95, 0.36, 0, true);
    this.playInstrumentNote('piano', 261.63, { delay: 0.02, gain: 0.3, wet: true });
    this.playInstrumentNote('piano', 392.0, { delay: 0.05, gain: 0.24, wet: true });
    this.playTriumphHalo({
      notes: [523.25, 659.25, 783.99, 1046.5],
      leadInst: 'harp',
      sparkleGlock: true,
      bellTree: true,
      bowlRate: 1.08,
      chimesRate: 1.2,
      baseDelay: 0.04,
      gainScale: 1.0,
    });
  }

  /** 给《月光猫报》点赞时的清甜水珠 + 真实钢片琴星光 */
  playHeartPop(): void {
    this.playOneShot('drop1', { gain: 0.44, rate: 1.22, wet: true });
    this.playInstrumentNote('harp', 659.25, { delay: 0.015, gain: 0.24, dur: 0.48 });
    this.playInstrumentNote('glock', 987.77, { delay: 0.065, gain: 0.18, dur: 0.55 });
  }

  /** 切换四季时的专属真实乐器与自然氛围音 */
  playSeasonChange(season: 'spring' | 'summer' | 'autumn' | 'winter'): void {
    if (season === 'spring') {
      this.playSampleSlice('chimes', { dur: 0.58, gain: 0.28, rate: 1.22, wet: true });
      this.playInstrumentNote('harp', 587.33, { delay: 0, gain: 0.24 });
      this.playInstrumentNote('harp', 739.99, { delay: 0.075, gain: 0.24 });
      this.playInstrumentNote('glock', 880.0, { delay: 0.15, gain: 0.16 });
    } else if (season === 'summer') {
      this.playOneShot('drop1', { gain: 0.32, rate: 1.15, wet: true });
      this.playInstrumentNote('marimba', 523.25, { delay: 0, gain: 0.26 });
      this.playInstrumentNote('marimba', 659.25, { delay: 0.07, gain: 0.26 });
      this.playInstrumentNote('harp', 783.99, { delay: 0.14, gain: 0.22 });
    } else if (season === 'autumn') {
      this.playSampleSlice('leaves', { dur: 0.38, gain: 0.36, rate: 1.0, wet: true });
      this.playInstrumentNote('piano', 293.66, { delay: 0, gain: 0.24 });
      this.playInstrumentNote('harp', 440.0, { delay: 0.04, gain: 0.24 });
      this.playInstrumentNote('harp', 523.25, { delay: 0.12, gain: 0.24 });
    } else {
      // 冬雪：真实 CC0 雪橇铃 + 晶莹钟琴星光！
      this.playSampleSlice('sleighBells', { dur: 0.9, gain: 0.38, rate: 1.06, offset: 0, randomOffset: false, attack: 0.02, wet: true });
      this.playSampleSlice('chimes', { dur: 0.65, gain: 0.26, rate: 1.32, wet: true });
      this.playInstrumentNote('glock', 783.99, { delay: 0.03, gain: 0.2 });
      this.playInstrumentNote('glock', 1046.5, { delay: 0.11, gain: 0.18 });
    }
  }

  /** 切换天气时的专属真实声景音 */
  playWeatherChange(weather: 'clear' | 'rain' | 'petals' | 'leaves' | 'snow'): void {
    if (weather === 'rain') {
      this.playOneShot('drop2', { gain: 0.38, rate: 1.05, wet: true });
      this.playSampleSlice('droplets', { dur: 0.42, gain: 0.42, rate: 1.06, delay: 0.03, wet: true });
      this.playInstrumentNote('piano', 329.63, { delay: 0.02, gain: 0.2 });
    } else if (weather === 'petals') {
      this.playSampleSlice('chimes', { dur: 0.52, gain: 0.26, rate: 1.24, wet: true });
      this.playInstrumentNote('harp', 659.25, { delay: 0.01, gain: 0.24 });
      this.playInstrumentNote('harp', 783.99, { delay: 0.085, gain: 0.22 });
    } else if (weather === 'leaves') {
      this.playSampleSlice('leaves', { dur: 0.38, gain: 0.38, rate: 0.96, wet: true });
      this.playInstrumentNote('marimba', 440.0, { delay: 0.02, gain: 0.22 });
      this.playInstrumentNote('marimba', 523.25, { delay: 0.09, gain: 0.22 });
    } else if (weather === 'snow') {
      this.playSampleSlice('sleighBells', { dur: 0.78, gain: 0.34, rate: 1.08, offset: 0, randomOffset: false, attack: 0.02, wet: true });
      this.playInstrumentNote('glock', 880.0, { delay: 0.03, gain: 0.2 });
    } else {
      this.playInstrumentNote('harp', 523.25, { delay: 0, gain: 0.22 });
      this.playInstrumentNote('glock', 783.99, { delay: 0.06, gain: 0.18 });
    }
  }

  /** 顶部小功能按钮轻点：极致柔和的护耳圆润触感（无高频刺耳、不抢耳） */
  playUiTap(freq = 523.25): void {
    // 将传入的按钮区分频段温和映射到 0.86 ~ 1.00 的极窄舒适区间，既有微妙辨识度又绝不发尖
    const norm = Math.max(0.86, Math.min(1.0, 0.86 + ((freq - 440) / 260) * 0.14));
    this.playSoftUiClick({ rate: norm, gain: 0.23 });
  }

  playUndo(isRedo = false): void {
    this.playSampleSlice('paper', { dur: 0.18, gain: 0.38, rate: isRedo ? 1.14 : 0.92, wet: false });
    if (isRedo) {
      this.playInstrumentNote('marimba', 392.0, { delay: 0, gain: 0.24, dur: 0.32 });
      this.playInstrumentNote('marimba', 523.25, { delay: 0.06, gain: 0.26, dur: 0.38 });
    } else {
      this.playInstrumentNote('marimba', 523.25, { delay: 0, gain: 0.24, dur: 0.32 });
      this.playInstrumentNote('marimba', 392.0, { delay: 0.06, gain: 0.26, dur: 0.38 });
    }
  }

  playShutter(): void {
    this.playSampleSlice('clock', { dur: 0.09, gain: 0.55, rate: 1.35, offset: 0.02, randomOffset: false, attack: 0.003, wet: false });
    this.playSampleSlice('paper', { dur: 0.16, gain: 0.46, rate: 1.22, delay: 0.045, attack: 0.005, wet: false });
  }

  // ---------------------------------------------------------------------------
  // 「戳一戳」指尖互动彩蛋音效（100% 真实录音 + 真实乐器演绎，零合成波！）
  // ---------------------------------------------------------------------------

  /** 戳一戳小人：欢快灵动的真实马林巴三音问候 + 风铃闪烁 */
  playPokeVillager(isChild = false): void {
    const k = isChild ? 1.25 : 1.0;
    this.playInstrumentNote('marimba', 523.25 * k, { delay: 0, gain: 0.28, dur: 0.35 });
    this.playInstrumentNote('marimba', 659.25 * k, { delay: 0.065, gain: 0.28, dur: 0.38 });
    this.playInstrumentNote('harp', 783.99 * k, { delay: 0.13, gain: 0.28, dur: 0.55 });
    this.playSampleSlice('chimes', { dur: 0.45, gain: 0.26, rate: 1.15 * k, delay: 0.05, wet: true });
  }

  /** 戳一戳正在泡秘境温泉的居民：暖呼呼气泡声 + 舒缓真实钢琴/竖琴问候 */
  playPokeOnsen(): void {
    this.playSampleSlice('bubbles', { dur: 0.42, gain: 0.5, rate: 0.88, wet: true });
    this.playInstrumentNote('piano', 392.0, { delay: 0.03, gain: 0.24 });
    this.playInstrumentNote('harp', 587.33, { delay: 0.1, gain: 0.24 });
  }

  /** 戳一戳小猫咪：真实猫咪呼噜录音（黄金切点必响！）+ 温柔竖琴轻拨 */
  playPokeCat(): void {
    this.playSampleSlice('cat', { dur: 1.05, gain: 0.72, rate: 1.04, attack: 0.03, wet: true });
    this.playInstrumentNote('harp', 587.33, { delay: 0.03, gain: 0.22, dur: 0.55 });
    this.playInstrumentNote('harp', 739.99, { delay: 0.12, gain: 0.2, dur: 0.55 });
  }

  /** 戳一戳小柴犬：活泼双跳真实圆木鼓 + 项圈真实铃铛 + 钢片琴清响 */
  playPokeDog(): void {
    this.playTactileWood(false, 1.18, 0.32, 0, true);
    this.playTactileWood(true, 1.24, 0.32, 0.12, true);
    this.playSampleSlice('chimes', { dur: 0.34, gain: 0.3, rate: 1.4, delay: 0.05, wet: true });
    this.playInstrumentNote('glock', 880.0, { delay: 0.11, gain: 0.16, dur: 0.42 });
  }

  /** 戳一戳池塘小黄鸭：真实水花扑腾 + 水泡 + 俏皮马林巴双跳（彻底告别刺耳锯齿波！） */
  playPokeDuck(): void {
    this.playSampleSlice('droplets', { dur: 0.3, gain: 0.5, rate: 1.15, wet: true });
    this.playSampleSlice('bubbles', { dur: 0.26, gain: 0.44, rate: 1.12, delay: 0.05, wet: true });
    this.playOneShot('drop3', { gain: 0.38, rate: 1.18, delay: 0.02, wet: true });
    this.playInstrumentNote('marimba', 523.25, { delay: 0.03, gain: 0.24, dur: 0.25 });
    this.playInstrumentNote('marimba', 659.25, { delay: 0.14, gain: 0.26, dur: 0.3 });
  }

  /** 戳一戳海边小白海鸥：真实海鸥鸣叫录音切片（seagulls.mp3）+ 扑棱翅音！ */
  playPokeSeagull(): void {
    const ok = this.playSampleSlice('seagulls', { dur: 0.78, gain: 0.68, rate: 1.02 + Math.random() * 0.08, attack: 0.03, wet: true });
    this.playSampleSlice('paper', { dur: 0.18, gain: 0.32, rate: 1.25, delay: 0.02, wet: false });
    if (!ok) {
      this.playInstrumentNote('harp', 783.99, { delay: 0, gain: 0.24 });
    }
  }

  /** 戳一戳花海垂耳兔：蓬松轻跳 + 嫩叶沙沙 + 灵动真实竖琴双拨弦（彻底告别电子滑音！） */
  playPokeRabbit(): void {
    this.playTactileWood(true, 1.32, 0.24, 0, false);
    this.playSampleSlice('leaves', { dur: 0.22, gain: 0.34, rate: 1.28, delay: 0.02, wet: true });
    this.playInstrumentNote('harp', 659.25, { delay: 0.02, gain: 0.24, dur: 0.42 });
    this.playInstrumentNote('harp', 880.0, { delay: 0.12, gain: 0.24, dur: 0.5 });
  }

  /** 戳一戳日式海边小电车：真实 CC0 机械铜铃录音（tram-bell.mp3）双响「叮当~叮当~」！ */
  playPokeTram(volumeScale = 1.0): void {
    const s = Math.max(0.14, Math.min(1, volumeScale));
    const ok = this.playSampleSlice('tramBell', {
      dur: 0.72,
      gain: 0.56 * s,
      rate: 0.94,
      offset: 0,
      randomOffset: false,
      attack: 0.005,
      wet: true,
    });
    if (ok) {
      if (s > 0.4) {
        this.playSampleSlice('tramBell', {
          dur: 0.72,
          gain: 0.48 * s,
          rate: 1.04,
          offset: 0,
          randomOffset: false,
          delay: 0.24,
          attack: 0.005,
          wet: true,
        });
      }
      return;
    }
    this.playInstrumentNote('glock', 1046.5, { delay: 0, gain: 0.24 * s });
    if (s > 0.4) this.playInstrumentNote('glock', 1174.66, { delay: 0.22, gain: 0.2 * s });
  }

  /** 戳一戳复古小汽车：真实 CC0 汽车喇叭录音（car-horn.mp3，轻快复古双短按！） */
  playPokeCar(volumeScale = 1.0): void {
    const s = Math.max(0.14, Math.min(1, volumeScale));
    const ok = this.playSampleSlice('carHorn', {
      dur: 0.14,
      gain: 0.42 * s,
      rate: 1.18,
      offset: 0.03,
      randomOffset: false,
      attack: 0.008,
      filterFreq: 2600,
      wet: true,
    });
    if (ok) {
      if (s >= 0.55) {
        this.playSampleSlice('carHorn', {
          dur: 0.16,
          gain: 0.4 * s,
          rate: 1.24,
          offset: 0.03,
          randomOffset: false,
          delay: 0.17,
          attack: 0.008,
          filterFreq: 2600,
          wet: true,
        });
      }
      return;
    }
    this.playTactileWood(true, 1.05, 0.28 * s, 0, true);
  }

  /** 拉近镜头（< 25m）时，电车进候车亭停靠自动轻响一声远距真实铜铃（8s 全局冷却） */
  playNearTramBell(distToCam: number): void {
    if (distToCam > 25) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastNearTrafficAt < 8000) return;
    this.lastNearTrafficAt = now;
    const atten = Math.max(0.16, Math.min(0.62, (1 - distToCam / 26) * 0.65));
    this.playPokeTram(atten);
  }

  /** 拉近镜头（< 22m）时，小车靠边接客自动轻响一声极温和的短喇叭（8s 全局冷却） */
  playNearCarChirp(distToCam: number): void {
    if (distToCam > 22) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastNearTrafficAt < 8000) return;
    this.lastNearTrafficAt = now;
    const atten = Math.max(0.15, Math.min(0.48, (1 - distToCam / 23) * 0.52));
    this.playPokeCar(atten);
  }
}

export const sound = new SoundEngine();
