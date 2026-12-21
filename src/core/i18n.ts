// ---------------------------------------------------------------------------
// 《浮岛记 · Drift Diary》轻量中英双语核心（零依赖）
//   - 自动识别浏览器语言（中文环境默认 zh，海外默认 en），支持 ?lang=en|zh 强制预览
//   - 切换语言写入 localStorage 并同步 html[lang] 与 body.lang-en（防英文溢出微调）
// ---------------------------------------------------------------------------

export type Lang = 'zh' | 'en';

const LANG_KEY = 'drift-diary:lang:v1';

function detectInitialLang(): Lang {
  try {
    if (typeof location !== 'undefined') {
      const p = new URLSearchParams(location.search).get('lang')?.toLowerCase();
      if (p === 'en' || p === 'zh') {
        localStorage.setItem(LANG_KEY, p);
        return p;
      }
    }
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'en' || saved === 'zh') return saved;
    // On itch.io / itch.zone, default to English unless the player explicitly switches to Chinese
    if (typeof location !== 'undefined' && /itch\.(io|zone)$/i.test(location.hostname)) {
      return 'en';
    }
  } catch {
    // ignore
  }
  if (typeof navigator !== 'undefined') {
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }
  return 'zh';
}

export const LANG: Lang = detectInitialLang();
export const IS_EN = LANG === 'en';

if (typeof document !== 'undefined') {
  document.documentElement.lang = IS_EN ? 'en' : 'zh-CN';
  document.body?.classList.toggle('lang-en', IS_EN);
  if (IS_EN) document.title = 'Drift Diary · Cozy Island Builder';
}

/** 根据当前语言二选一（母语级文案直出） */
export function tr(zh: string, en: string): string {
  return IS_EN ? en : zh;
}

export function setLangAndReload(next: Lang, skipTitle = true): void {
  try {
    localStorage.setItem(LANG_KEY, next);
  } catch {
    // ignore
  }
  const params = new URLSearchParams(location.search);
  params.delete('lang');
  if (skipTitle) params.set('skipTitle', '1');
  else params.delete('skipTitle');
  const qs = params.toString();
  location.href = `${location.pathname}${qs ? '?' + qs : ''}${location.hash}`;
}

/** 批量翻译 index.html 里的静态界面文案（仅英文模式触发，中文零开销） */
export function applyStaticHtmlI18n(): void {
  if (typeof document === 'undefined') return;
  document.body.classList.toggle('lang-en', IS_EN);
  if (!IS_EN) return;

  const setText = (sel: string, text: string) => {
    const el = document.querySelector(sel);
    if (el) el.textContent = text;
  };
  const setAttr = (sel: string, attr: string, val: string) => {
    const el = document.querySelector(sel);
    if (el) el.setAttribute(attr, val);
  };

  setText('.loading-text', 'Catching the sea breeze, unfolding your island…');
  setText('#ts-dream-tag', 'Guest Ferry Ticket · Dream Visit');
  setText('#ts-enter-label', 'Continue Island');
  setText('#ts-btn-slots .ts-menu-text', 'My Islands');
  setText('#ts-btn-bottle .ts-menu-text', 'Message Bottles');
  setText('.ts-foot-note', 'A slow-living island diorama');
  const logoImg = document.querySelector<HTMLImageElement>('.ts-logo-img');
  if (logoImg) {
    logoImg.src = './ui/logo-drift-diary-en.png';
    logoImg.alt = 'Drift Diary';
  }
  setText('#rot-title', 'Rotate to Landscape');
  setText('#rot-desc', 'Drift Diary is designed for widescreen — turn your phone sideways for the best view.');
  setText('#btn-enter-landscape', 'Enter Fullscreen Landscape');
  setText('#btn-dismiss-rotate', 'Continue in Portrait');
  setAttr('#mob-btn-undo', 'title', 'Undo');
  setAttr('#mob-btn-undo', 'aria-label', 'Undo');
  setAttr('#mob-btn-redo', 'title', 'Redo');
  setAttr('#mob-btn-redo', 'aria-label', 'Redo');
  setAttr('#mob-btn-move', 'title', 'Move / Select');
  setAttr('#mob-btn-move', 'aria-label', 'Move / Select');
  setAttr('#mob-btn-delete', 'title', 'Erase');
  setAttr('#mob-btn-delete', 'aria-label', 'Erase');

  setText('#voyage-text', 'Sailing across the bay…');
  setText('#btn-restore-ui', 'Show UI · H');
  setText('#btn-return-home', 'Return Home');

  // Top-right sky/sound/compass menus
  setAttr('#btn-weather', 'title', 'Time, seasons & weather');
  setAttr('#btn-sound', 'title', 'Music & ambient sound');
  setAttr('#btn-photo', 'title', 'Photo Mode (P)');
  setAttr('#btn-world', 'title', 'Island menu');

  const skySecLbls = document.querySelectorAll('#weather-menu .sky-sec-lbl');
  if (skySecLbls[0]) skySecLbls[0].textContent = 'Time';
  if (skySecLbls[1]) skySecLbls[1].textContent = 'Season';
  if (skySecLbls[2]) skySecLbls[2].textContent = 'Weather';

  const seasonMap: Record<string, string> = { spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' };
  const seasonTips: Record<string, string> = { spring: 'Spring Sakura', summer: 'Summer Breeze', autumn: 'Autumn Maple', winter: 'Winter Snow' };
  document.querySelectorAll<HTMLElement>('#season-grid .wx-pill').forEach((el) => {
    const k = el.dataset.season ?? '';
    if (seasonMap[k]) el.textContent = seasonMap[k];
    if (seasonTips[k]) el.title = seasonTips[k];
  });
  const weatherMap: Record<string, string> = { clear: 'Clear', rain: 'Rain', petals: 'Petals', leaves: 'Leaves', snow: 'Snow' };
  const weatherTips: Record<string, string> = {
    clear: 'Clear Skies & Starry Nights',
    rain: 'Sunshower & Rainbow',
    petals: 'Drifting Sakura Petals',
    leaves: 'Golden Autumn Leaves',
    snow: 'Soft Winter Snowfall',
  };
  document.querySelectorAll<HTMLElement>('#weather-list .wx-ico-btn').forEach((el) => {
    const k = el.dataset.weather ?? '';
    const sp = el.querySelector('span');
    if (sp && weatherMap[k]) sp.textContent = weatherMap[k];
    if (weatherTips[k]) el.title = weatherTips[k];
  });

  // Sound menu
  setText('#sound-menu .wm-status', 'Sound Mixer');
  const volLbls = document.querySelectorAll('#sound-menu .vol-lbl > span:first-child');
  if (volLbls[0]) volLbls[0].textContent = 'Ambience';
  if (volLbls[1]) volLbls[1].textContent = 'Build SFX';
  setAttr('#btn-piano-toggle', 'title', 'Toggle gentle sea-breeze piano & harp');

  // World compass menu
  setText('#btn-open-guide', 'Island Guide');
  setText('#btn-replay-guide', 'Replay Tutorial');
  setText('#btn-rotate > span:first-child', 'Auto-Orbit');
  setText('#btn-zen-mode > span:first-child', 'Zen View');
  setText('#btn-quality-cycle > span:first-child', 'Graphics');
  setText('#btn-open-bottle', 'Message Bottles');
  setText('#btn-return-title', 'Title & Islands');

  // Camera & Darkroom
  setText('.cam-rail-head > span', 'Camera');
  setText('#btn-cam-rail-toggle', 'Hide');
  const camRows = document.querySelectorAll('.cam-sec-row > span');
  if (camRows[0]) camRows[0].textContent = 'Lens';
  if (camRows[1]) camRows[1].textContent = 'Tilt-Shift';
  const camLbls = document.querySelectorAll('.cam-sec-lbl');
  if (camLbls[0]) camLbls[0].textContent = 'Film Preset';
  if (camLbls[1]) camLbls[1].textContent = 'Lighting';

  const filterNames: Record<string, string> = {
    normal: 'Natural',
    fuji: 'Fuji',
    kodak: 'Kodak',
    moonlight: 'Moonlit',
    sakura: 'Sakura',
  };
  document.querySelectorAll<HTMLElement>('#photo-filter-bar .pf-pill').forEach((el) => {
    const k = el.dataset.filter ?? '';
    if (filterNames[k]) el.textContent = filterNames[k];
  });
  document.querySelectorAll<HTMLElement>('#dr-filter-row .dr-fpill').forEach((el) => {
    const k = el.dataset.drFilter ?? '';
    if (filterNames[k]) el.textContent = filterNames[k];
  });
  const timeShort: Record<string, string> = { morning: 'AM', afternoon: 'Day', golden: 'Dusk', night: 'Night' };
  document.querySelectorAll<HTMLElement>('#cam-time-row .cam-tbtn').forEach((el) => {
    const k = el.dataset.camPreset ?? '';
    if (timeShort[k]) el.textContent = timeShort[k];
  });
  const cinBtn = document.querySelector('#cam-aspect-bar [data-aspect="2.35:1"]');
  if (cinBtn) cinBtn.textContent = 'Cinema';
  setText('#btn-cam-grid', 'Grid');
  setText('#btn-cam-freeze', 'Freeze');
  setText('#btn-exit-photo', 'Exit · ESC');

  // Darkroom modal
  setText('.darkroom-head h3', 'Darkroom');
  const drLbls = document.querySelectorAll('.darkroom-controls .dr-lbl');
  if (drLbls[0]) drLbls[0].textContent = 'Output Style';
  if (drLbls[1]) drLbls[1].textContent = 'Film Grade';
  if (drLbls[2]) drLbls[2].textContent = 'Card Caption';
  setText('#dr-frame-tabs [data-frame="polaroid"]', 'Polaroid Card');
  setText('#dr-frame-tabs [data-frame="clean"]', 'Clean Print');
  setAttr('#inp-polaroid-motto', 'placeholder', 'Write a short note on the card…');
  setText('#btn-refresh-polaroid', 'Apply');
  setText('#btn-download-polaroid', 'Save High-Res PNG');
  setText('#btn-polaroid-copy-code', 'Copy Share Code');
  setText('#btn-continue-shoot', 'Keep Shooting');

  // Bottle modal
  setText('.bottle-head h3', 'Message Bottles & Sharing');
  const btK = document.querySelectorAll('.bottle-ticket .bt-kicker');
  if (btK[0]) btK[0].textContent = 'SHIP OUT';
  if (btK[1]) btK[1].textContent = 'BOARDING';
  const btT = document.querySelectorAll('.bottle-ticket .bt-title');
  if (btT[0]) btT[0].textContent = 'Send Your Island';
  if (btT[1]) btT[1].textContent = 'Visit a Friend';
  setText('.bottle-ticket .bt-desc', 'Share a direct link or code so friends can sail over for a stroll.');
  setText('#btn-copy-link', 'Copy Link');
  setText('#btn-copy-code', 'Copy Code');
  setAttr('#inp-share-code', 'placeholder', 'Paste share code (FD-...) or link');
  setText('#btn-visit-code', 'Set Sail');
  const submitTip = document.querySelector('.bottle-submit-tip');
  if (submitTip) submitTip.innerHTML = 'Post with <strong>#DriftDiary</strong> on X, Bluesky or itch.io to be featured here.';
  setText('.bg-title', 'Featured Gallery');
  setText('.bg-issue', 'Issue 01 · Dream Islands');

  // Slots modal
  setText('#slots-modal .mt-modal-head h3', 'My Islands · 3 Journals');
  setText('#slots-modal .mt-modal-desc', 'Keep up to three separate floating islands.');
}
