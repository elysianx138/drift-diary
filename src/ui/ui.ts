// 极简界面：时间条、音乐/白噪音开关、自动环绕、拍照模式（隐藏界面 + 保存 PNG）。
import { sound } from '../core/audio';
import { assetUrl } from '../core/assets';
import { IS_EN, setLangAndReload, tr } from '../core/i18n';
import {
  BOTTLE_ISLANDS,
  PHOTO_FILTER_CSS,
  renderPolaroidPostcard,
  type BottleLetter,
  type PhotoAspect,
  type PhotoFilter,
  type PhotoFrameMode,
} from '../game/share';
import type { SeasonKind, WeatherKind } from '../world/life';

export interface SanctuaryInfo {
  title: string;
  motto: string;
  seasonLabel: string;
  timeLabel: string;
  shareCode: string;
}

export interface UIOptions {
  presets: { key: string; label: string }[];
  current: string;
  onPreset: (key: string) => void;
  onToggleRotate: (on: boolean) => void;
  onShoot: () => string;
  /** 进入 / 退出拍照模式（收起选中框、预览等） */
  onPhoto?: (on: boolean) => void;
  onPhotoFov?: (fov: number) => void;
  onPhotoTilt?: (strength: number) => void;
  onPhotoFreeze?: (frozen: boolean) => void;
  /** 切换天气（晴朗 / 太阳雨 / 樱花雨 / 枫叶雨 / 飘雪），返回新天气 */
  onToggleWeather?: () => WeatherKind;
  /** 指定具体天气 */
  onSelectWeather?: (w: WeatherKind) => void;
  /** 切换四季氛围（春樱 / 夏风 / 秋枫 / 冬雪），返回联动后的天气 */
  onSelectSeason?: (s: SeasonKind) => WeatherKind;
  /** 获取与保存专属岛名与今日独白 */
  onGetSanctuary?: () => SanctuaryInfo;
  onSaveSanctuary?: (title: string, motto: string) => void;
  /** 复制岛屿分享码或分享链接 */
  onCopyShareCode?: () => void;
  onCopyShareLink?: () => void;
  /** 乘船梦境拜访漂流瓶孤岛或粘贴的分享码，及返回自家小岛 */
  onVisitBottle?: (letter: BottleLetter) => void;
  onVisitShareCode?: (code: string) => boolean;
  onReturnHome?: () => void;
  /** 回到透明实景封面页 / 管理多浮岛存档 */
  onReturnTitle?: () => void;
  /** 切换纯净观光模式（按 H 隐藏全部 UI） */
  onZenMode?: (on: boolean) => void;
  /** 当前画质与切换画质回调 */
  quality?: 'low' | 'high' | 'ultra';
  onCycleQuality?: () => void;
}

const DOTS: Record<string, string> = {
  morning: 'linear-gradient(135deg,#ffd9c7,#bfe0ff)',
  afternoon: 'linear-gradient(135deg,#fff1b8,#8fd0ff)',
  golden: 'linear-gradient(135deg,#ffc27a,#f08a8a)',
  night: 'linear-gradient(135deg,#7d8fe0,#1d2b5a)',
};

const SHORT_PRESET: Record<string, string> = {
  morning: tr('晨', 'AM'),
  afternoon: tr('午', 'Noon'),
  golden: tr('昏', 'Dusk'),
  night: tr('夜', 'Night'),
};

export function setupUI(o: UIOptions): {
  show(): void;
  hide(): void;
  openBottle(): void;
  setZenMode(on: boolean): void;
  setRotateState(on: boolean): void;
  setSaved(msg: string): void;
  syncHeader(title: string, motto: string): void;
  setDreamBanner(visitingTitle: string | null): void;
  syncPresetSeasonWeather(preset: string, season: SeasonKind, weather: WeatherKind): void;
} {
  const ui = document.getElementById('ui')!;
  const photo = document.getElementById('photo-ui')!;
  const bar = document.getElementById('time-bar')!;
  const flash = document.getElementById('flash')!;
  const buttons = new Map<string, HTMLButtonElement>();

  const skyPillIco = document.getElementById('sky-pill-ico');
  const skyPillLabel = document.getElementById('sky-pill-label');

  const PRESET_LABEL = new Map<string, string>([
    ['morning', tr('清晨', 'Morning')],
    ['afternoon', tr('午后', 'Noon')],
    ['golden', tr('黄昏', 'Sunset')],
    ['night', tr('星夜', 'Night')],
  ]);
  const SEASON_LABEL: Record<SeasonKind, string> = {
    spring: tr('春樱', 'Spring'),
    summer: tr('夏风', 'Summer'),
    autumn: tr('秋枫', 'Autumn'),
    winter: tr('冬雪', 'Winter'),
  };
  const SKY_SVG: Record<string, string> = {
    clear: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.2" fill="rgba(236,162,92,0.32)"/><path d="M12 3.2v2.1M12 18.7v2.1M3.2 12h2.1M18.7 12h2.1M5.8 5.8l1.5 1.5M16.7 16.7l1.5 1.5M18.2 5.8l-1.5 1.5M7.3 16.7l-1.5 1.5"/></svg>`,
    night: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18.8 14.4A7.2 7.2 0 1 1 9.6 5.2a5.8 5.8 0 0 0 9.2 9.2Z" fill="rgba(128,148,214,0.32)"/></svg>`,
    rain: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6.8 14.5h10.4a3.6 3.6 0 0 0 .4-7.2 4.8 4.8 0 0 0-9.2-1A3.8 3.8 0 0 0 6.8 14.5Z" fill="rgba(146,192,228,0.28)"/><path d="M8.5 17.5l-1 2.4M12.5 17.5l-1 2.4M16.5 17.5l-1 2.4"/></svg>`,
    petals: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2.1" fill="rgba(232,146,162,0.45)"/><path d="M12 4.8c2 2.2 2 4.6 0 5.4-2-.8-2-3.2 0-5.4Zm0 14.4c-2-2.2-2-4.6 0-5.4 2 .8 2 3.2 0 5.4ZM4.8 12c2.2-2 4.6-2 5.4 0-.8 2-3.2 2-5.4 0Zm14.4 0c-2.2 2-4.6 2-5.4 0 .8-2 3.2-2 5.4 0Z" fill="rgba(242,174,186,0.28)"/></svg>`,
    leaves: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M18.5 5.5C11.5 5.5 6 9.8 6 16.2c0 .9.2 1.7.5 2.3 6.2.2 12-4.5 12-13Z" fill="rgba(218,128,76,0.28)"/><path d="M5.5 19c2.8-3 6-5.8 9.8-8.2"/></svg>`,
    snow: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v17M4.6 7.8l14.8 8.4M19.4 7.8 4.6 16.2M10 5.5 12 7.2l2-1.7M10 18.5 12 16.8l2 1.7"/></svg>`,
  };

  let curPreset = o.current;
  let curSeason: SeasonKind = 'summer';
  let curWeather: WeatherKind = 'clear';

  const syncSkyPill = () => {
    const pText = PRESET_LABEL.get(curPreset) ?? '午后';
    const sText = SEASON_LABEL[curSeason] ?? '夏风';
    if (skyPillLabel) skyPillLabel.textContent = `${pText} · ${sText}`;
    if (skyPillIco) {
      const icoKey = curWeather !== 'clear' ? curWeather : curPreset === 'night' ? 'night' : 'clear';
      skyPillIco.innerHTML = SKY_SVG[icoKey] ?? SKY_SVG.clear;
    }
    weatherBtn?.classList.toggle('on', curWeather !== 'clear' || curSeason !== 'summer' || curPreset === 'night');
  };

  for (const p of o.presets) {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `<span class="dot" style="background:${DOTS[p.key] ?? '#ccc'}"></span><span class="t">${SHORT_PRESET[p.key] ?? p.label}</span>`;
    b.title = p.label;
    b.addEventListener('click', () => {
      for (const x of buttons.values()) x.classList.remove('active');
      b.classList.add('active');
      curPreset = p.key;
      syncSkyPill();
      sound.playUiTap(523.25);
      o.onPreset(p.key);
    });
    if (p.key === o.current) b.classList.add('active');
    buttons.set(p.key, b);
    bar.appendChild(b);
  }

  const weatherBtn = document.getElementById('btn-weather');
  const weatherMenu = document.getElementById('weather-menu');
  if (weatherBtn) {
    const syncWeatherUI = (w: WeatherKind, s?: SeasonKind) => {
      curWeather = w;
      if (s) curSeason = s;
      syncSkyPill();
      document.querySelectorAll<HTMLButtonElement>('#weather-list .wx-ico-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.weather === w);
      });
      if (s) {
        document.querySelectorAll<HTMLButtonElement>('#season-grid .wx-pill').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.season === s);
        });
      }
    };
    syncSkyPill();

    weatherBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      sound.playUiTap(580);
      if (!weatherMenu) {
        const next = o.onToggleWeather?.() ?? 'clear';
        syncWeatherUI(next);
        return;
      }
      const hidden = weatherMenu.classList.toggle('hidden');
      weatherBtn.classList.toggle('open', !hidden);
      if (!hidden) {
        document.getElementById('sound-menu')?.classList.add('hidden');
        document.getElementById('world-menu')?.classList.add('hidden');
        document.getElementById('btn-world')?.classList.remove('on');
      }
    });
    weatherMenu?.addEventListener('click', (e) => e.stopPropagation());
    window.addEventListener('pointerdown', (e) => {
      if (
        weatherMenu &&
        !weatherMenu.classList.contains('hidden') &&
        !weatherMenu.contains(e.target as Node) &&
        !weatherBtn.contains(e.target as Node)
      ) {
        weatherMenu.classList.add('hidden');
        weatherBtn.classList.remove('open');
      }
    });

    document.querySelectorAll<HTMLButtonElement>('#season-grid .wx-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = (btn.dataset.season as SeasonKind) ?? 'summer';
        sound.playSeasonChange(s);
        const linkedWeather = o.onSelectSeason?.(s) ?? 'clear';
        syncWeatherUI(linkedWeather, s);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('#weather-list .wx-ico-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = (btn.dataset.weather as WeatherKind) ?? 'clear';
        sound.playWeatherChange(w);
        o.onSelectWeather?.(w);
        syncWeatherUI(w);
      });
    });
  }

  const sndBtn = document.getElementById('btn-sound');
  const sndMenu = document.getElementById('sound-menu');
  const ambSlider = document.getElementById('rng-vol-amb') as HTMLInputElement | null;
  const sfxSlider = document.getElementById('rng-vol-sfx') as HTMLInputElement | null;
  const ambVal = document.getElementById('val-vol-amb');
  const sfxVal = document.getElementById('val-vol-sfx');
  const pianoToggleBtn = document.getElementById('btn-piano-toggle');
  const muteToggleBtn = document.getElementById('btn-mute-toggle');

  if (sndBtn) {
    const syncSoundUI = () => {
      const muted = sound.muted;
      sndBtn.classList.toggle('on', !muted);
      sndBtn.classList.toggle('is-muted', muted);
      const ambPct = Math.round(sound.ambientVol * 100);
      const sfxPct = Math.round(sound.sfxVol * 100);
      if (ambSlider) ambSlider.value = String(ambPct);
      if (sfxSlider) sfxSlider.value = String(sfxPct);
      if (ambVal) ambVal.textContent = muted ? tr('已静音', 'Muted') : `${ambPct}%`;
      if (sfxVal) sfxVal.textContent = muted ? tr('已静音', 'Muted') : `${sfxPct}%`;
      if (pianoToggleBtn) {
        const pOn = sound.sparseMusic && !muted;
        pianoToggleBtn.classList.toggle('on', pOn);
        pianoToggleBtn.textContent = sound.sparseMusic ? tr('海风钢琴 · 开', 'Piano · On') : tr('海风钢琴 · 关', 'Piano · Off');
      }
      if (muteToggleBtn) {
        muteToggleBtn.classList.toggle('danger', muted);
        muteToggleBtn.textContent = muted ? tr('开启声音', 'Unmute') : tr('全部静音', 'Mute All');
      }
    };
    syncSoundUI();

    sndBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      sound.playUiTap(540);
      if (!sndMenu) {
        sound.toggleMute();
        syncSoundUI();
        return;
      }
      const hidden = sndMenu.classList.toggle('hidden');
      if (!hidden) {
        document.getElementById('weather-menu')?.classList.add('hidden');
        document.getElementById('btn-weather')?.classList.remove('open');
        document.getElementById('world-menu')?.classList.add('hidden');
        document.getElementById('btn-world')?.classList.remove('on');
        syncSoundUI();
      }
    });
    sndMenu?.addEventListener('click', (e) => e.stopPropagation());
    window.addEventListener('pointerdown', (e) => {
      if (
        sndMenu &&
        !sndMenu.classList.contains('hidden') &&
        !sndMenu.contains(e.target as Node) &&
        !sndBtn.contains(e.target as Node)
      ) {
        sndMenu.classList.add('hidden');
      }
    });
    ambSlider?.addEventListener('input', () => {
      sound.setAmbientVol(Number(ambSlider.value) / 100);
      syncSoundUI();
    });
    sfxSlider?.addEventListener('input', () => {
      sound.setSfxVol(Number(sfxSlider.value) / 100);
      syncSoundUI();
    });
    sfxSlider?.addEventListener('change', () => {
      sound.playUiTap(523.25);
    });
    pianoToggleBtn?.addEventListener('click', () => {
      sound.setSparseMusic(!sound.sparseMusic);
      sound.playUiTap(sound.sparseMusic ? 580 : 480);
      syncSoundUI();
    });
    muteToggleBtn?.addEventListener('click', () => {
      sound.toggleMute();
      syncSoundUI();
    });
  }

  const rot = document.getElementById('btn-rotate')!;
  const rotState = document.getElementById('rotate-state');
  let rotating = false;
  const setRotateState = (on: boolean) => {
    rotating = on;
    rot.classList.toggle('on', rotating);
    if (rotState) rotState.textContent = rotating ? tr('开', 'On') : tr('关', 'Off');
  };
  rot.addEventListener('click', () => {
    setRotateState(!rotating);
    sound.playUiTap(560);
    o.onToggleRotate(rotating);
  });

  // 🪐 专属岛名与今日独白弹窗（主入口已升级为左上角 DIY 名片工坊）
  const editSanctuaryBtn = document.getElementById('btn-edit-sanctuary');
  const sanctuaryModal = document.getElementById('sanctuary-modal');
  const closeSanctuaryBtn = document.getElementById('btn-close-sanctuary');
  const saveSanctuaryBtn = document.getElementById('btn-save-sanctuary');
  const inpTitle = document.getElementById('inp-island-title') as HTMLInputElement | null;
  const inpMotto = document.getElementById('inp-island-motto') as HTMLTextAreaElement | null;
  const islandSubEl = document.getElementById('island-sub');
  const islandMottoEl = document.getElementById('island-motto-p');

  const syncHeader = (title: string, motto: string) => {
    if (islandSubEl) islandSubEl.textContent = `${title || '浮岛记 · 第一座浮岛'} ✎`;
    if (islandMottoEl) islandMottoEl.textContent = `“${motto || '在只属于自己的海岛上，听风看海，慢慢生活。'}”`;
  };

  const openSanctuaryModal = () => {
    const info = o.onGetSanctuary?.();
    if (info && inpTitle && inpMotto) {
      inpTitle.value = info.title;
      inpMotto.value = info.motto;
    }
    sanctuaryModal?.classList.remove('hidden');
  };
  editSanctuaryBtn?.addEventListener('click', () => {
    document.getElementById('world-menu')?.classList.add('hidden');
    document.getElementById('btn-world')?.classList.remove('on');
    const npBtn = document.getElementById('island-nameplate-btn');
    if (npBtn) npBtn.click();
    else openSanctuaryModal();
  });
  closeSanctuaryBtn?.addEventListener('click', () => sanctuaryModal?.classList.add('hidden'));
  saveSanctuaryBtn?.addEventListener('click', () => {
    const t = inpTitle?.value.trim() || '浮岛记 · 第一座浮岛';
    const m = inpMotto?.value.trim() || '在只属于自己的海岛上，听风看海，慢慢生活。';
    o.onSaveSanctuary?.(t, m);
    syncHeader(t, m);
    sanctuaryModal?.classList.add('hidden');
    sound.playUiTap(659.25);
  });

  // 🍾 海边漂流瓶 & 岛屿分享码梦境拜访弹窗
  const bottleModal = document.getElementById('bottle-modal');
  const closeBottleBtn = document.getElementById('btn-close-bottle');
  const openBottleBtn = document.getElementById('btn-open-bottle');
  const copyCodeBtn = document.getElementById('btn-copy-code');
  const copyLinkBtn = document.getElementById('btn-copy-link');
  const bottleListEl = document.getElementById('bottle-list');
  const inpShareCode = document.getElementById('inp-share-code') as HTMLInputElement | null;
  const visitCodeBtn = document.getElementById('btn-visit-code');
  const dreamBanner = document.getElementById('dream-banner');
  const dreamBannerText = document.getElementById('dream-banner-text');
  const returnHomeBtn = document.getElementById('btn-return-home');

  if (bottleListEl) {
    bottleListEl.innerHTML = '';
    for (const letter of BOTTLE_ISLANDS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'bottle-hero-card';
      const avatarHtml = letter.avatarImage
        ? `<span class="bh-avatar"><img src="${assetUrl(letter.avatarImage)}" alt="${letter.author}" /></span>`
        : '';
      const chipsHtml = (letter.highlights ?? [])
        .map((t) => `<span class="bh-chip">${t}</span>`)
        .join('');
      card.innerHTML = `
        <div class="bh-cover">
          <img src="${assetUrl(letter.coverImage)}" alt="${letter.title}" decoding="async" />
          <div class="bh-cover-scrim" aria-hidden="true"></div>
          ${letter.badge ? `<span class="bh-badge">${letter.badge}</span>` : ''}
          <span class="bh-season">${letter.seasonLabel}</span>
          ${avatarHtml}
        </div>
        <div class="bh-body">
          <div class="bh-top">
            <div class="bh-title-wrap">
              <strong class="bh-title">${letter.title}</strong>
              <span class="bh-author">${tr('作者', 'By')} · ${letter.author}</span>
            </div>
            <span class="bh-cta">${tr('登岛做客 →', 'Visit →')}</span>
          </div>
          <p class="bh-motto">“${letter.motto}”</p>
          ${chipsHtml ? `<div class="bh-chips">${chipsHtml}</div>` : ''}
        </div>
      `;
      card.addEventListener('click', () => {
        sound.playUiTap(659.25);
        bottleModal?.classList.add('hidden');
        o.onVisitBottle?.(letter);
      });
      bottleListEl.appendChild(card);
    }

    // 下方两格诚实展位：虚位以待 · 玩家投稿位（手绘空白海岛水彩图）
    const slotsRow = document.createElement('div');
    slotsRow.className = 'bottle-open-row';
    const openSlots = [
      {
        no: tr('01 号玩家展位', 'Player Slot #01'),
        title: tr('虚位以待 · 等你投稿', 'Open Slot · Submit Yours'),
        sub: tr('带 #浮岛记 #我心中的小岛 分享', 'Share with #DriftDiary to apply'),
      },
      {
        no: tr('02 号玩家展位', 'Player Slot #02'),
        title: tr('虚位以待 · 留给下位岛主', 'Open Slot · Next Islander'),
        sub: tr('入选后永久署名展陈你的浮岛', 'Featured here with your credit'),
      },
    ];
    for (const slot of openSlots) {
      const openCard = document.createElement('button');
      openCard.type = 'button';
      openCard.className = 'bottle-open-card';
      openCard.innerHTML = `
        <div class="bo-thumb">
          <img src="${assetUrl('./ui/slot-empty.jpg')}" alt="${tr('虚位以待', 'Open Slot')}" loading="lazy" decoding="async" />
          <span class="bo-tag">${slot.no}</span>
        </div>
        <div class="bo-body">
          <strong>${slot.title}</strong>
          <span>${slot.sub}</span>
          <em>${tr('点此复制分享码投稿', 'Copy Share Code')}</em>
        </div>
      `;
      openCard.addEventListener('click', () => {
        sound.playUiTap(587.33);
        o.onCopyShareCode?.();
      });
      slotsRow.appendChild(openCard);
    }
    bottleListEl.appendChild(slotsRow);
  }

  copyCodeBtn?.addEventListener('click', () => {
    document.getElementById('world-menu')?.classList.add('hidden');
    document.getElementById('btn-world')?.classList.remove('on');
    o.onCopyShareCode?.();
  });
  copyLinkBtn?.addEventListener('click', () => {
    document.getElementById('world-menu')?.classList.add('hidden');
    document.getElementById('btn-world')?.classList.remove('on');
    o.onCopyShareLink?.();
  });
  const openBottle = () => {
    document.getElementById('world-menu')?.classList.add('hidden');
    document.getElementById('btn-world')?.classList.remove('on');
    sound.playPageFlip();
    bottleModal?.classList.remove('hidden');
  };
  openBottleBtn?.addEventListener('click', openBottle);
  closeBottleBtn?.addEventListener('click', () => {
    sound.playPageFlip();
    bottleModal?.classList.add('hidden');
  });
  bottleModal?.addEventListener('click', (e) => {
    if (e.target === bottleModal) {
      sound.playPageFlip();
      bottleModal.classList.add('hidden');
    }
  });
  visitCodeBtn?.addEventListener('click', () => {
    const code = inpShareCode?.value.trim() ?? '';
    if (!code) return;
    if (o.onVisitShareCode?.(code)) {
      inpShareCode!.value = '';
      bottleModal?.classList.add('hidden');
    }
  });
  returnHomeBtn?.addEventListener('click', () => {
    sound.playUiTap(523.25);
    o.onReturnHome?.();
  });

  // 📸 复古胶片相机系统 + 暗房成片工坊
  let currentFilter: PhotoFilter = 'normal';
  let currentAspect: PhotoAspect = '3:4';
  let currentFrameMode: PhotoFrameMode = 'polaroid';
  let currentFov = 40;
  let currentTilt = 0.4;
  let photoFrozen = false;
  let lastRawDataUrl = '';

  const polaroidModal = document.getElementById('polaroid-modal');
  const closePolaroidBtn = document.getElementById('btn-close-polaroid');
  const continueShootBtn = document.getElementById('btn-continue-shoot');
  const polaroidImg = document.getElementById('polaroid-preview-img') as HTMLImageElement | null;
  const inpPolaroidMotto = document.getElementById('inp-polaroid-motto') as HTMLInputElement | null;
  const refreshPolaroidBtn = document.getElementById('btn-refresh-polaroid');
  const downloadPolaroidBtn = document.getElementById('btn-download-polaroid');
  const polaroidCopyCodeBtn = document.getElementById('btn-polaroid-copy-code');
  const drMottoSec = document.getElementById('dr-motto-sec');

  const camFrameBox = document.getElementById('cam-frame-box');
  const camFrameTag = document.getElementById('cam-frame-tag');
  const camGrid = document.getElementById('cam-grid');
  const camRail = document.getElementById('cam-rail');
  const camRailToggle = document.getElementById('btn-cam-rail-toggle');
  const fovSlider = document.getElementById('cam-fov-slider') as HTMLInputElement | null;
  const fovValEl = document.getElementById('cam-fov-val');
  const tiltSlider = document.getElementById('cam-tilt-slider') as HTMLInputElement | null;
  const tiltValEl = document.getElementById('cam-tilt-val');
  const gridBtn = document.getElementById('btn-cam-grid');
  const freezeBtn = document.getElementById('btn-cam-freeze');

  const fovToMm = (fov: number) => Math.round(24 + ((62 - fov) / (62 - 24)) * 61);

  const applyLiveCanvasFilter = (on: boolean) => {
    const cv = document.querySelector<HTMLCanvasElement>('#app canvas');
    if (cv) cv.style.filter = on ? PHOTO_FILTER_CSS[currentFilter] : '';
  };

  const layoutViewfinder = () => {
    if (!camFrameBox) return;
    const ratio =
      currentAspect === '3:4' ? 3 / 4 : currentAspect === '1:1' ? 1 : currentAspect === '2.35:1' ? 2.35 : 16 / 9;
    const padX = window.innerWidth > 720 ? 280 : 32;
    const padY = 156;
    const maxW = Math.max(200, window.innerWidth - padX);
    const maxH = Math.max(180, window.innerHeight - padY);
    let w = maxW;
    let h = w / ratio;
    if (h > maxH) {
      h = maxH;
      w = h * ratio;
    }
    camFrameBox.style.width = `${Math.round(w)}px`;
    camFrameBox.style.height = `${Math.round(h)}px`;
    if (camFrameTag) {
      const aLbl = currentAspect === '2.35:1' ? '2.35:1 宽银幕' : currentAspect;
      camFrameTag.textContent = `${aLbl} · ${fovToMm(currentFov)}mm`;
    }
  };
  window.addEventListener('resize', () => {
    if (inPhoto) layoutViewfinder();
  });

  const syncFilterButtons = () => {
    document.querySelectorAll<HTMLButtonElement>('#photo-filter-bar .pf-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.filter === currentFilter);
    });
    document.querySelectorAll<HTMLButtonElement>('#dr-filter-row .dr-fpill').forEach((b) => {
      b.classList.toggle('active', b.dataset.drFilter === currentFilter);
    });
  };

  document.querySelectorAll<HTMLButtonElement>('#photo-filter-bar .pf-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentFilter = (btn.dataset.filter as PhotoFilter) ?? 'normal';
      syncFilterButtons();
      applyLiveCanvasFilter(true);
      sound.playUiTap(622.25);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('#cam-aspect-bar .cam-ap-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentAspect = (btn.dataset.aspect as PhotoAspect) ?? '3:4';
      document.querySelectorAll<HTMLButtonElement>('#cam-aspect-bar .cam-ap-btn').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      layoutViewfinder();
      sound.playUiTap(580);
    });
  });

  fovSlider?.addEventListener('input', () => {
    currentFov = Number(fovSlider.value) || 40;
    if (fovValEl) fovValEl.textContent = `${fovToMm(currentFov)}mm`;
    layoutViewfinder();
    o.onPhotoFov?.(currentFov);
  });

  tiltSlider?.addEventListener('input', () => {
    const pct = Number(tiltSlider.value) || 0;
    currentTilt = pct / 100;
    if (tiltValEl) tiltValEl.textContent = `${pct}%`;
    o.onPhotoTilt?.(currentTilt);
  });

  gridBtn?.addEventListener('click', () => {
    const on = !camGrid?.classList.contains('hidden');
    camGrid?.classList.toggle('hidden', on);
    gridBtn.classList.toggle('active', !on);
    sound.playUiTap(540);
  });

  freezeBtn?.addEventListener('click', () => {
    photoFrozen = !photoFrozen;
    freezeBtn.classList.toggle('active', photoFrozen);
    freezeBtn.textContent = photoFrozen ? tr('已定格', 'Frozen') : tr('定格', 'Freeze');
    o.onPhotoFreeze?.(photoFrozen);
    sound.playUiTap(photoFrozen ? 680 : 520);
  });

  camRailToggle?.addEventListener('click', () => {
    const collapsed = camRail?.classList.toggle('collapsed');
    camRailToggle.textContent = collapsed ? tr('展开', 'Show') : tr('收起', 'Hide');
    sound.playUiTap(520);
  });

  document.querySelectorAll<HTMLButtonElement>('#cam-time-row .cam-tbtn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.camPreset;
      if (!key) return;
      document.querySelectorAll<HTMLButtonElement>('#cam-time-row .cam-tbtn').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      o.onPreset(key);
      sound.playUiTap(600);
    });
  });

  const developPolaroid = async (customMotto?: string) => {
    if (!lastRawDataUrl) return;
    const info = o.onGetSanctuary?.() ?? {
      title: '浮岛记 · 第一座浮岛',
      motto: '在只属于自己的海岛上，听风看海，慢慢生活。',
      seasonLabel: '夏风',
      timeLabel: '午后',
      shareCode: 'FD-0000',
    };
    const mottoToUse = customMotto !== undefined ? customMotto : info.motto;
    if (inpPolaroidMotto && customMotto === undefined) inpPolaroidMotto.value = mottoToUse;
    if (drMottoSec) drMottoSec.classList.toggle('hidden', currentFrameMode === 'clean');
    const cardUrl = await renderPolaroidPostcard({
      rawDataUrl: lastRawDataUrl,
      filter: currentFilter,
      aspect: currentAspect,
      frameMode: currentFrameMode,
      tiltStrength: currentTilt,
      title: info.title,
      motto: mottoToUse,
      seasonLabel: info.seasonLabel,
      timeLabel: info.timeLabel,
      shareCode: info.shareCode,
    });
    if (polaroidImg) polaroidImg.src = cardUrl;
  };

  document.querySelectorAll<HTMLButtonElement>('#dr-frame-tabs .dr-tab').forEach((btn) => {
    btn.addEventListener('click', async () => {
      currentFrameMode = (btn.dataset.frame as PhotoFrameMode) ?? 'polaroid';
      document.querySelectorAll<HTMLButtonElement>('#dr-frame-tabs .dr-tab').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      sound.playUiTap(580);
      await developPolaroid(inpPolaroidMotto?.value);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('#dr-filter-row .dr-fpill').forEach((btn) => {
    btn.addEventListener('click', async () => {
      currentFilter = (btn.dataset.drFilter as PhotoFilter) ?? 'normal';
      syncFilterButtons();
      applyLiveCanvasFilter(true);
      sound.playUiTap(620);
      await developPolaroid(inpPolaroidMotto?.value);
    });
  });

  continueShootBtn?.addEventListener('click', () => {
    sound.playPageFlip();
    polaroidModal?.classList.add('hidden');
  });

  let inPhoto = false;
  let zenMode = false;
  const restoreUiBtn = document.getElementById('btn-restore-ui');
  const setZenMode = (on: boolean) => {
    if (inPhoto) return;
    zenMode = on;
    document.body.classList.toggle('zen-mode', on);
    restoreUiBtn?.classList.toggle('hidden', !on);
    o.onZenMode?.(on);
  };
  restoreUiBtn?.addEventListener('click', () => {
    sound.playUiTap(540);
    setZenMode(false);
  });

  const enterPhoto = () => {
    if (inPhoto) return;
    if (zenMode) setZenMode(false);
    inPhoto = true;
    ui.classList.add('hidden');
    photo.classList.remove('hidden');
    syncFilterButtons();
    applyLiveCanvasFilter(true);
    layoutViewfinder();
    o.onPhotoFov?.(currentFov);
    o.onPhotoTilt?.(currentTilt);
    o.onPhoto?.(true);
  };
  const exitPhoto = () => {
    if (!inPhoto) return;
    inPhoto = false;
    photoFrozen = false;
    freezeBtn?.classList.remove('active');
    if (freezeBtn) freezeBtn.textContent = tr('定格', 'Freeze');
    applyLiveCanvasFilter(false);
    o.onPhotoFreeze?.(false);
    photo.classList.add('hidden');
    polaroidModal?.classList.add('hidden');
    ui.classList.remove('hidden');
    o.onPhoto?.(false);
  };
  document.getElementById('btn-photo')!.addEventListener('click', () => {
    sound.playUiTap(560);
    enterPhoto();
  });
  document.getElementById('btn-exit-photo')!.addEventListener('click', () => {
    sound.playUiTap(500);
    exitPhoto();
  });
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.ctrlKey || e.metaKey) return;
    const titleVisible = !document.getElementById('title-screen')?.classList.contains('hidden');
    if (e.key === 'Escape') {
      sanctuaryModal?.classList.add('hidden');
      bottleModal?.classList.add('hidden');
      polaroidModal?.classList.add('hidden');
      if (zenMode) setZenMode(false);
      exitPhoto();
    }
    if (titleVisible) return;
    if (e.key.toLowerCase() === 'p') enterPhoto();
    if (e.key.toLowerCase() === 'h') {
      sound.playUiTap(540);
      setZenMode(!zenMode);
    }
  });

  document.getElementById('btn-shoot')!.addEventListener('click', async () => {
    sound.playShutter();
    lastRawDataUrl = o.onShoot();
    flash.classList.add('on');
    requestAnimationFrame(() => requestAnimationFrame(() => flash.classList.remove('on')));
    await developPolaroid();
    polaroidModal?.classList.remove('hidden');
  });

  closePolaroidBtn?.addEventListener('click', () => polaroidModal?.classList.add('hidden'));
  refreshPolaroidBtn?.addEventListener('click', async () => {
    const newMotto = inpPolaroidMotto?.value.trim() || '在只属于自己的海岛上，听风看海，慢慢生活。';
    await developPolaroid(newMotto);
    sound.playUiTap(587.33);
  });
  downloadPolaroidBtn?.addEventListener('click', () => {
    if (!polaroidImg?.src) return;
    const a = document.createElement('a');
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    a.download = `浮岛记_拍立得明信片_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`;
    a.href = polaroidImg.src;
    a.click();
    sound.playUiTap(659.25);
  });
  polaroidCopyCodeBtn?.addEventListener('click', () => {
    o.onCopyShareCode?.();
  });

  // 浮岛罗盘精简菜单（4 项：环绕 / 纯净观光 / 漂流瓶与分享 / 回到封面）
  const worldBtn = document.getElementById('btn-world')!;
  const worldMenu = document.getElementById('world-menu')!;
  const wmStatus = document.getElementById('wm-status')!;
  const zenBtn = document.getElementById('btn-zen-mode');
  const qualityBtn = document.getElementById('btn-quality-cycle');
  const qualityState = document.getElementById('quality-state');
  const returnTitleBtn = document.getElementById('btn-return-title');
  const Q_LABEL: Record<string, string> = {
    low: tr('流畅', 'Eco'),
    high: tr('均衡', 'High'),
    ultra: tr('极致', 'Ultra'),
  };
  if (qualityState && o.quality) {
    qualityState.textContent = Q_LABEL[o.quality] ?? tr('均衡', 'High');
  }
  const langToggleMenuBtn = document.getElementById('btn-lang-toggle');
  const langStateEl = document.getElementById('lang-state');
  if (langStateEl) langStateEl.textContent = IS_EN ? 'EN' : '中文';
  langToggleMenuBtn?.addEventListener('click', () => {
    sound.playUiTap(560);
    setLangAndReload(IS_EN ? 'zh' : 'en', true);
  });
  qualityBtn?.addEventListener('click', () => {
    closeMenu();
    sound.playUiTap(560);
    o.onCycleQuality?.();
  });

  const closeMenu = () => {
    worldMenu.classList.add('hidden');
    worldBtn.classList.remove('on');
  };
  worldBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    sound.playUiTap(550);
    const hidden = worldMenu.classList.toggle('hidden');
    worldBtn.classList.toggle('on', !hidden);
    if (!hidden) {
      document.getElementById('weather-menu')?.classList.add('hidden');
      document.getElementById('btn-weather')?.classList.remove('open');
      document.getElementById('sound-menu')?.classList.add('hidden');
    }
  });
  worldMenu.addEventListener('click', (e) => e.stopPropagation());
  window.addEventListener('pointerdown', (e) => {
    if (!worldMenu.classList.contains('hidden') && !worldMenu.contains(e.target as Node) && !worldBtn.contains(e.target as Node)) closeMenu();
  });
  zenBtn?.addEventListener('click', () => {
    closeMenu();
    sound.playUiTap(540);
    setZenMode(true);
  });
  returnTitleBtn?.addEventListener('click', () => {
    closeMenu();
    sound.playPageFlip();
    o.onReturnTitle?.();
  });

  const hint = document.getElementById('hint');
  const hideHint = () => hint?.classList.add('gone');
  window.addEventListener('pointerdown', hideHint, { once: true });
  window.addEventListener('wheel', hideHint, { once: true });

  return {
    show() {
      ui.classList.remove('hidden');
      setTimeout(hideHint, 9000);
    },
    hide() {
      closeMenu();
      document.getElementById('weather-menu')?.classList.add('hidden');
      document.getElementById('btn-weather')?.classList.remove('open');
      document.getElementById('sound-menu')?.classList.add('hidden');
      ui.classList.add('hidden');
    },
    openBottle,
    setZenMode,
    setRotateState,
    setSaved(msg: string) {
      wmStatus.textContent = msg;
    },
    syncHeader,
    setDreamBanner(visitingTitle: string | null) {
      if (!dreamBanner || !dreamBannerText) return;
      if (visitingTitle) {
        dreamBannerText.textContent = tr(`正在拜访 · 《${visitingTitle}》`, `Visiting · ${visitingTitle}`);
        dreamBanner.classList.remove('hidden');
      } else {
        dreamBanner.classList.add('hidden');
      }
    },
    syncPresetSeasonWeather(preset: string, season: SeasonKind, weather: WeatherKind) {
      for (const [k, b] of buttons) b.classList.toggle('active', k === preset);
      curPreset = preset;
      curSeason = season;
      curWeather = weather;
      syncSkyPill();
      document.querySelectorAll<HTMLButtonElement>('#weather-list .wx-ico-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.weather === weather);
      });
      document.querySelectorAll<HTMLButtonElement>('#season-grid .wx-pill').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.season === season);
      });
    },
  };
}
