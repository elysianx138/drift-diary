import { sound } from '../core/audio';
import { assetUrl } from '../core/assets';
import { IS_EN, tr } from '../core/i18n';
import {
  formatRemainingTime,
  getPostcardDef,
  hasUnreadPostcards,
  markAllPostcardsRead,
  PACK_ITEMS,
  POSTCARD_DEFS,
  sendCatToSea,
  setCatPackItem,
  tickCatTravel,
  type PackItemId,
} from '../game/catTravel';
import { verifyOfflineCoupon } from '../game/coupons';
import {
  KEEPSAKE_DEFS,
  STAMP_DEFS,
  readKeepsakeState,
  unlockStamp,
  type KeepsakeDef,
} from '../game/keepsakes';

// ---------------------------------------------------------------------------
// 《浮岛手账》：
//   - 左上角常驻「插画横幅小岛名片」（真实实景/手绘水彩底图 + 徽章 + 岛名 + 今日独白）
//   - 横向翻页手账本弹窗（无竖向长表单、无技术黑话）：
//       1. 登岛名片（实景抓拍底图 / 手绘水彩皮肤 / 导出高清名片图 / 活动礼券）
//       2. NPC 心意柜（双层木质微缩展示架 + 8 件居民手作心意礼物与手写纸条）
//       3. 四季邮戳册（牛皮纸护照页 + 登岛/四季/天气/小红书活动纪念邮戳）
// ---------------------------------------------------------------------------

export type NameplateStyle = 'live' | 'sakura_sea' | 'warm_wood' | 'event_snow' | 'event_star';
export type NameplateEmblem = 'cat_art' | 'moon' | 'sakura' | 'lighthouse' | 'balloon' | 'swan' | 'coffee' | 'shell';
export type NameplateFont = 'wenkai' | 'serif' | 'round';

export interface NameplateConfig {
  style: NameplateStyle;
  emblem: NameplateEmblem;
  font: NameplateFont;
}

export const DEFAULT_NAMEPLATE: NameplateConfig = {
  style: 'live',
  emblem: 'cat_art',
  font: 'wenkai',
};

export const FONT_STYLES: { id: NameplateFont; label: string; canvasFont: string }[] = [
  { id: 'wenkai', label: tr('手账文楷', 'Script'), canvasFont: '"LXGW WenKai Screen", "STKaiti", "KaiTi", serif' },
  { id: 'serif', label: tr('童话衬线', 'Serif'), canvasFont: '"Noto Serif SC", "Songti SC", Georgia, serif' },
  { id: 'round', label: tr('元气圆体', 'Rounded'), canvasFont: '"YouYuan", "PingFang SC", "LXGW WenKai Screen", sans-serif' },
];

const UNLOCK_KEY = 'moonlight-town:unlocked-skins:v1';
const CONFIG_KEY = 'moonlight-town:nameplate:v2';
const SNAP_KEY = 'moonlight-town:card-snap:v1';

export interface CardSkinDef {
  id: NameplateStyle;
  name: string;
  subtitle: string;
  image?: string;
  isLive?: boolean;
  eventTag?: string;
  codes?: string[];
  stampId?: string;
  darkText?: boolean;
}

export const CARD_SKINS: CardSkinDef[] = [
  {
    id: 'live',
    name: tr('此刻小岛实景', 'Live Island'),
    subtitle: tr('以你亲手搭建的岛屿实景作名片画片', 'Uses a live snapshot of your own island'),
    isLive: true,
    image: './ui/card-sakura.jpg',
  },
  {
    id: 'sakura_sea',
    name: tr('春樱海风笺', 'Sakura Coast'),
    subtitle: tr('手绘粉樱与蔚蓝海岸水彩画片', 'Watercolor cherry blossoms & sea breeze'),
    image: './ui/card-sakura.jpg',
  },
  {
    id: 'warm_wood',
    name: tr('日落海港木牌', 'Sunset Harbor'),
    subtitle: tr('暖金夕阳、木栈道与热气球水彩画片', 'Golden pier & drifting hot-air balloon'),
    image: './ui/card-wood.jpg',
  },
  {
    id: 'event_snow',
    name: tr('冬日初雪画片', 'First Snow'),
    subtitle: tr('第一期 · 冬天的第一场雪限定水彩画片', 'Event 01 · First Snow watercolor edition'),
    image: './ui/event-snow-banner.jpg',
    eventTag: tr('初雪限定', 'Snow Event'),
    codes: ['SNOW2026', '初雪', '冬天的第一场雪'],
    stampId: 'stamp_event_snow',
  },
  {
    id: 'event_star',
    name: tr('星海月光猫', 'Starry Sea'),
    subtitle: tr('第二期 · 我心中的小岛限定星夜水彩画片', 'Event 02 · Starry Night watercolor edition'),
    image: './ui/card-star.jpg',
    eventTag: tr('星海限定', 'Star Event'),
    codes: ['MYISLAND', '我心中的小岛', '浮岛记', '月光小镇'],
    stampId: 'stamp_event_star',
  },
];

export const EMBLEMS: { id: NameplateEmblem; label: string; author?: string; img?: string; svg?: string }[] = [
  { id: 'cat_art', label: tr('芝麻', 'Sesame'), img: './ui/cat-mascot.jpg?v=3' },
  { id: 'moon', label: tr('弯月', 'Moon'), img: './ui/emblem-moon.jpg' },
  { id: 'sakura', label: tr('樱花', 'Sakura'), img: './ui/emblem-sakura.jpg' },
  { id: 'lighthouse', label: tr('灯塔', 'Lighthouse'), img: './ui/emblem-lighthouse.jpg' },
  { id: 'balloon', label: tr('热气球', 'Balloon'), img: './ui/emblem-balloon.jpg' },
  { id: 'swan', label: tr('天鹅', 'Swan'), img: './ui/emblem-swan.jpg' },
  { id: 'coffee', label: tr('咖啡', 'Coffee'), img: './ui/emblem-coffee.jpg' },
  { id: 'shell', label: tr('海螺', 'Shell'), img: './ui/emblem-shell.jpg' },
];

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function readUnlockedSkins(): Set<string> {
  try {
    const raw = localStorage.getItem(UNLOCK_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x) => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function saveUnlockedSkins(set: Set<string>): void {
  try {
    localStorage.setItem(UNLOCK_KEY, JSON.stringify([...set]));
  } catch {
    // ignore
  }
}

export function readNameplateConfig(): NameplateConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return { ...DEFAULT_NAMEPLATE };
    const d = JSON.parse(raw) as Partial<NameplateConfig>;
    const validStyle = CARD_SKINS.some((s) => s.id === d.style) ? (d.style as NameplateStyle) : 'live';
    const validEmblem = EMBLEMS.some((e) => e.id === d.emblem) ? (d.emblem as NameplateEmblem) : 'cat_art';
    const validFont = FONT_STYLES.some((f) => f.id === d.font) ? (d.font as NameplateFont) : 'wenkai';
    return { style: validStyle, emblem: validEmblem, font: validFont };
  } catch {
    return { ...DEFAULT_NAMEPLATE };
  }
}

export function saveNameplateConfig(cfg: NameplateConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

function readCachedSnapshot(): string | null {
  try {
    return localStorage.getItem(SNAP_KEY);
  } catch {
    return null;
  }
}

function saveCachedSnapshot(dataUrl: string): void {
  try {
    localStorage.setItem(SNAP_KEY, dataUrl);
  } catch {
    // quota full: keep in memory only
  }
}

export function unlockEventRewardBySkinId(
  skinId: NameplateStyle,
): { ok: boolean; skin?: CardSkinDef; already?: boolean } {
  const skin = CARD_SKINS.find((s) => s.id === skinId);
  if (!skin) return { ok: false };
  const unlocked = readUnlockedSkins();
  const already = unlocked.has(skin.id);
  unlocked.add(skin.id);
  saveUnlockedSkins(unlocked);
  if (skin.stampId) unlockStamp(skin.stampId);
  return { ok: true, skin, already };
}

export function tryRedeemCode(rawCode: string): { ok: boolean; skin?: CardSkinDef; already?: boolean } {
  const code = rawCode.trim().toUpperCase();
  if (!code) return { ok: false };
  const unlocked = readUnlockedSkins();

  // 1. 优先校验「一客一码」离线签名礼券（SNOW-XXXX-XX / ISLE-XXXX-XX）
  const signedSkinId = verifyOfflineCoupon(code);
  if (signedSkinId) {
    const skin = CARD_SKINS.find((s) => s.id === signedSkinId);
    if (skin) {
      const already = unlocked.has(skin.id);
      unlocked.add(skin.id);
      saveUnlockedSkins(unlocked);
      if (skin.stampId) unlockStamp(skin.stampId);
      return { ok: true, skin, already };
    }
  }

  // 2. 兼容通用活动口令码
  for (const skin of CARD_SKINS) {
    if (!skin.codes) continue;
    if (skin.codes.some((c) => c.toUpperCase() === code)) {
      const already = unlocked.has(skin.id);
      unlocked.add(skin.id);
      saveUnlockedSkins(unlocked);
      if (skin.stampId) unlockStamp(skin.stampId);
      return { ok: true, skin, already };
    }
  }
  return { ok: false };
}

function emblemHtml(id: NameplateEmblem): string {
  const em = EMBLEMS.find((e) => e.id === id) ?? EMBLEMS[0];
  if (em.img) return `<img src="${assetUrl(em.img)}" alt="${em.label}" class="np-em-photo" />`;
  return em.svg ?? '';
}

function bgUrlFor(style: NameplateStyle, liveSnap: string | null): string | null {
  if (style === 'live') return assetUrl(liveSnap || './ui/card-sakura.jpg');
  const def = CARD_SKINS.find((s) => s.id === style);
  return def?.image ? assetUrl(def.image) : null;
}

export interface IslandStats {
  seed: number;
  houses: number;
  residents: number;
  seasonLabel: string;
}

export interface NameplateWorkshopOpts {
  getTitle(): string;
  getMotto(): string;
  getStats(): IslandStats;
  isVisiting?: () => boolean;
  captureSnapshot(): string | null;
  onApply(title: string, motto: string, cfg: NameplateConfig): void;
  onRedeem?: () => void;
  toast(msg: string): void;
}

export interface NameplateWorkshopHandle {
  open(tabOrFocus?: 'card' | 'gifts' | 'stamps' | boolean): void;
  syncHeader(title: string, motto: string): void;
  refreshSnapshot(silent?: boolean): void;
  notifyNewCollection(): void;
  getConfig(): NameplateConfig;
}

export function setupNameplate(o: NameplateWorkshopOpts): NameplateWorkshopHandle {
  let cfg = readNameplateConfig();
  let liveSnap: string | null = readCachedSnapshot();
  let activeTab: 'card' | 'gifts' | 'stamps' | 'travel' = 'card';
  let selectedTravelCardId: string | null = null;
  let travelTimerId = 0;
  let selectedGiftId: string = KEEPSAKE_DEFS[0].id;
  let cabinetPage = 0;
  let openedStampId: string | null = null;
  let hasUnreadCollection = false;

  const header = document.getElementById('brand-header');
  const badgeBtn = document.createElement('button');
  badgeBtn.type = 'button';
  badgeBtn.id = 'island-nameplate-btn';
  if (header) {
    header.innerHTML = '';
    header.className = 'brand-np-wrap';
    header.appendChild(badgeBtn);
  }

  const dispTitle = (raw: string) => {
    const s = raw.trim();
    if (IS_EN && (!s || s === '浮岛记 · 第一座浮岛' || s === '浮岛记')) return 'Drift Diary · My Island';
    return s || tr('浮岛记', 'Drift Diary');
  };
  const dispMotto = (raw: string) => {
    const s = raw.trim();
    if (IS_EN && (!s || s === '在只属于自己的海岛上，听风看海，慢慢生活。')) {
      return 'Listen to the sea breeze and build at your own pace.';
    }
    return s || tr('在只属于自己的海岛上，听风看海，慢慢生活。', 'Listen to the sea breeze and build at your own pace.');
  };

  /** 渲染左上角常驻「插画横幅小岛名片」（含岛名 + 今日独白！） */
  const renderMiniCard = (title: string, motto: string) => {
    const skin = CARD_SKINS.find((s) => s.id === cfg.style) ?? CARD_SKINS[0];
    const bg = bgUrlFor(cfg.style, liveSnap);
    badgeBtn.className = `np-mini-card np-skin-${cfg.style} np-font-${cfg.font}${skin.darkText ? ' is-light' : ''}`;
    badgeBtn.style.setProperty('--np-bg-img', bg ? `url("${bg}")` : 'none');
    badgeBtn.title = tr('打开《浮岛手账》（登岛名片 · NPC 心意柜 · 四季邮戳册）', 'Open Island Journal (Calling Card · Keepsakes · Stamps)');
    const cleanTitle = escapeHtml(dispTitle(title));
    const cleanMotto = escapeHtml(dispMotto(motto));
    badgeBtn.innerHTML = `
      <span class="np-mini-art" aria-hidden="true"></span>
      <span class="np-mini-scrim" aria-hidden="true"></span>
      <span class="np-mini-emblem">${emblemHtml(cfg.emblem)}</span>
      <span class="np-mini-meta">
        <span class="np-mini-title">${cleanTitle}</span>
        <span class="np-mini-motto">${cleanMotto}</span>
      </span>
      ${hasUnreadCollection || hasUnreadPostcards() ? `<span class="np-mini-dot" title="${tr('手账有新收藏', 'New collectible!')}"></span>` : ''}
    `;
  };

  renderMiniCard(o.getTitle(), o.getMotto());

  // 创建横向翻页手账本弹窗：《浮岛手账》
  const modal = document.createElement('div');
  modal.id = 'nameplate-modal';
  modal.className = 'mt-modal-backdrop hidden';
  modal.innerHTML = `
    <div class="np-book" role="dialog" aria-label="${tr('浮岛手账', 'Island Journal')}">
      <div class="np-book-head">
        <div class="np-book-brand">
          <div>
            <h3>${tr('浮岛手账', 'Island Journal')}</h3>
          </div>
        </div>
        <div class="np-book-tabs" role="tablist">
          <button class="np-tab active" data-tab="card" type="button" role="tab">${tr('登岛名片', 'Calling Card')}</button>
          <button class="np-tab" data-tab="gifts" type="button" role="tab">${tr('NPC 心意柜', 'Keepsakes')} <em id="np-gift-cnt">0/8</em></button>
          <button class="np-tab" data-tab="stamps" type="button" role="tab">${tr('四季邮戳册', 'Stamps')} <em id="np-stamp-cnt">1/7</em></button>
          <button class="np-tab" data-tab="travel" type="button" role="tab">${tr('芝麻旅行', 'Cat Travel')} <em id="np-travel-cnt">0/8</em></button>
        </div>
        <button class="mt-close" id="btn-close-np" type="button" aria-label="${tr('关闭', 'Close')}">✕</button>
      </div>

      <!-- 书签 1：登岛名片（左右分栏，零滚屏） -->
      <div class="np-pane" id="np-pane-card">
        <div class="np-card-left">
          <div class="np-showcase-card" id="np-showcase-card"></div>
          <div class="np-card-quick-acts">
            <button id="np-snap-btn" class="mt-btn" type="button">${tr('拍下当前小岛作底图', 'Snapshot Island')}</button>
            <button id="np-export-btn" class="mt-btn primary" type="button">${tr('保存名片图', 'Save Card PNG')}</button>
          </div>
        </div>
        <div class="np-card-right">
          <div class="np-field-group">
            <div class="np-sec-title">${tr('选择名片画片', 'Card Backdrop')}</div>
            <div class="np-skin-strip" id="np-skin-strip"></div>
          </div>
          <div class="np-field-group">
            <div class="np-sec-row">
              <div class="np-sec-title">${tr('岛屿徽章', 'Island Emblem')}</div>
              <div class="np-font-pills" id="np-font-pills"></div>
            </div>
            <div class="np-emblem-row" id="np-emblem-row"></div>
          </div>
          <div class="np-inputs-grid">
            <label class="mt-field">
              <span>${tr('小岛名字', 'Island Name')}</span>
              <input id="np-input-title" type="text" maxlength="24" placeholder="${tr('浮岛记 · 第一座浮岛', 'Drift Diary · My First Island')}" />
            </label>
            <label class="mt-field">
              <span>${tr('今日独白', "Today's Note")}</span>
              <input id="np-input-motto" type="text" maxlength="48" placeholder="${tr('在只属于自己的海岛上，听风看海，慢慢生活。', 'Listen to the sea breeze and build at your own pace.')}" />
            </label>
          </div>
          <div class="np-local-hint">${tr('小岛名字与独白仅保存在当前设备本地，不会上传至服务器。', 'Island name & notes are stored locally on your device only.')}</div>
          <div class="np-voucher-bar">
            <input id="np-redeem-input" type="text" maxlength="24" placeholder="${tr('输入活动礼券码', 'Enter gift code')}" />
            <button id="np-redeem-btn" class="mt-btn" type="button">${tr('领取', 'Redeem')}</button>
            <button id="np-save-btn" class="mt-btn primary" type="button">${tr('保存佩戴', 'Save')}</button>
          </div>
        </div>
      </div>

      <!-- 书签 2：NPC 心意柜（真实手绘双层木质展示柜 + 无白框直接陈列） -->
      <div class="np-pane hidden" id="np-pane-gifts">
        <div class="np-cabinet-layout">
          <div class="np-cabinet-col">
            <div class="np-cabinet-stage">
              <img class="np-cabinet-bg" src="${assetUrl('./ui/cabinet-shelf.png')}" alt="木质双层展示柜" />
              <div class="np-shelf-row row-top" id="np-shelf-top"></div>
              <div class="np-shelf-row row-bot" id="np-shelf-bot"></div>
            </div>
            <div class="np-cabinet-pager" id="np-cabinet-pager"></div>
          </div>
          <div class="np-gift-letter" id="np-gift-letter"></div>
        </div>
      </div>

      <!-- 书签 3：四季与活动邮戳册（成就邮票集 + 点开展开精美明信片与盖章动画） -->
      <div class="np-pane hidden" id="np-pane-stamps">
        <div class="np-passport-page" id="np-passport-page"></div>
      </div>

      <!-- 书签 4：芝麻出海旅行（旅行青蛙式零打扰明信片与伴手礼收藏） -->
      <div class="np-pane hidden" id="np-pane-travel">
        <div class="ct-layout" id="np-travel-page"></div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const tabBtns = [...modal.querySelectorAll('.np-tab')] as HTMLButtonElement[];
  const paneCard = modal.querySelector('#np-pane-card') as HTMLElement;
  const paneGifts = modal.querySelector('#np-pane-gifts') as HTMLElement;
  const paneStamps = modal.querySelector('#np-pane-stamps') as HTMLElement;
  const paneTravel = modal.querySelector('#np-pane-travel') as HTMLElement;
  const giftCntEl = modal.querySelector('#np-gift-cnt') as HTMLElement;
  const stampCntEl = modal.querySelector('#np-stamp-cnt') as HTMLElement;
  const travelCntEl = modal.querySelector('#np-travel-cnt') as HTMLElement;

  const showcaseEl = modal.querySelector('#np-showcase-card') as HTMLElement;
  const skinStrip = modal.querySelector('#np-skin-strip') as HTMLElement;
  const emblemRow = modal.querySelector('#np-emblem-row') as HTMLElement;
  const fontPills = modal.querySelector('#np-font-pills') as HTMLElement;
  const titleIn = modal.querySelector('#np-input-title') as HTMLInputElement;
  const mottoIn = modal.querySelector('#np-input-motto') as HTMLInputElement;
  const redeemIn = modal.querySelector('#np-redeem-input') as HTMLInputElement;
  const shelfTop = modal.querySelector('#np-shelf-top') as HTMLElement;
  const shelfBot = modal.querySelector('#np-shelf-bot') as HTMLElement;
  const cabinetPager = modal.querySelector('#np-cabinet-pager') as HTMLElement;
  const giftLetter = modal.querySelector('#np-gift-letter') as HTMLElement;
  const passportPage = modal.querySelector('#np-passport-page') as HTMLElement;
  const travelPage = modal.querySelector('#np-travel-page') as HTMLElement;

  let draft: NameplateConfig = { ...cfg };

  const updateCounters = () => {
    const ks = readKeepsakeState();
    const ct = tickCatTravel().state;
    const uniquePostcards = new Set(ct.album.map((a) => a.id)).size;
    giftCntEl.textContent = `${Object.keys(ks.gifts).length}/${KEEPSAKE_DEFS.length}`;
    stampCntEl.textContent = `${Object.keys(ks.stamps).length}/${STAMP_DEFS.length}`;
    travelCntEl.textContent = `${uniquePostcards}/${POSTCARD_DEFS.length}`;
  };

  const renderShowcaseCard = () => {
    const skin = CARD_SKINS.find((s) => s.id === draft.style) ?? CARD_SKINS[0];
    const bg = bgUrlFor(draft.style, liveSnap);
    const stats = o.getStats();
    const ks = readKeepsakeState();
    const title = escapeHtml(dispTitle(titleIn.value || o.getTitle()));
    const motto = escapeHtml(dispMotto(mottoIn.value || o.getMotto()));

    showcaseEl.className = `np-showcase-card np-skin-${draft.style} np-font-${draft.font}${skin.darkText ? ' is-light' : ''}`;
    showcaseEl.style.setProperty('--np-bg-img', bg ? `url("${bg}")` : 'none');
    showcaseEl.innerHTML = `
      <div class="np-sc-art"></div>
      <div class="np-sc-scrim"></div>
      <div class="np-sc-top">
        <span class="np-sc-id">NO.${String(stats.seed).padStart(4, '0')} · ${stats.seasonLabel}</span>
        ${skin.eventTag ? `<span class="np-sc-tag">${skin.eventTag}</span>` : `<span class="np-sc-tag soft">${tr('浮岛护照', 'PASSPORT')}</span>`}
      </div>
      <div class="np-sc-mid">
        <div class="np-sc-emblem">${emblemHtml(draft.emblem)}</div>
        <div class="np-sc-info">
          <div class="np-sc-title">${title}</div>
          <div class="np-sc-motto">“${motto}”</div>
        </div>
      </div>
      <div class="np-sc-foot">
        <span>${tr('小屋', 'Homes')} ${stats.houses}</span>
        <span>${tr('居民', 'Folk')} ${stats.residents}</span>
        <span>${tr('心意', 'Gifts')} ${Object.keys(ks.gifts).length}/${KEEPSAKE_DEFS.length}</span>
        <span class="np-sc-seal">DRIFT DIARY</span>
      </div>
    `;
  };

  const renderCardEditor = () => {
    const unlocked = readUnlockedSkins();
    renderShowcaseCard();

    skinStrip.innerHTML = '';
    for (const skin of CARD_SKINS) {
      const locked = !!skin.codes && !unlocked.has(skin.id);
      const bg = bgUrlFor(skin.id, liveSnap);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `np-skin-thumb np-skin-${skin.id}${draft.style === skin.id ? ' active' : ''}${locked ? ' locked' : ''}`;
      b.style.setProperty('--np-bg-img', bg ? `url("${bg}")` : 'none');
      b.title = skin.subtitle;
      b.innerHTML = `
        <span class="np-thumb-art"></span>
        <span class="np-thumb-lbl">${skin.name}</span>
        ${locked ? `<span class="np-thumb-lock">${tr('活动礼券', 'Event Gift')}</span>` : skin.eventTag ? `<span class="np-thumb-tag">${skin.eventTag}</span>` : ''}
      `;
      b.addEventListener('click', () => {
        if (locked) {
          sound.playBlocked();
          o.toast(tr(`「${skin.name}」可在下方输入活动礼券领取~`, `Unlock "${skin.name}" with an event gift code below.`));
          redeemIn.focus();
          return;
        }
        sound.playDrawerClick(false);
        draft.style = skin.id;
        renderCardEditor();
      });
      skinStrip.appendChild(b);
    }

    emblemRow.innerHTML = '';
    for (const em of EMBLEMS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `np-em-pill${draft.emblem === em.id ? ' active' : ''}`;
      b.title = em.author ? `${em.label} · 画师 ${em.author}` : em.label;
      b.innerHTML = em.img ? `<img src="${assetUrl(em.img)}" alt="${em.label}" />` : em.svg ?? '';
      b.addEventListener('click', () => {
        sound.playDrawerClick(false);
        draft.emblem = em.id;
        renderCardEditor();
      });
      emblemRow.appendChild(b);
    }

    fontPills.innerHTML = '';
    for (const f of FONT_STYLES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `np-fp-btn${draft.font === f.id ? ' active' : ''}`;
      b.textContent = f.label;
      b.addEventListener('click', () => {
        sound.playDrawerClick(false);
        draft.font = f.id;
        renderCardEditor();
      });
      fontPills.appendChild(b);
    }
  };

  const renderGiftDetail = (def: KeepsakeDef, dateStr: string | undefined) => {
    if (dateStr) {
      giftLetter.innerHTML = `
        <div class="np-letter-card unlocked">
          <div class="np-letter-art" style="--gift-accent:${def.accent}">
            <img src="${assetUrl(def.imagePath)}" alt="${def.name}" class="np-gift-photo" />
          </div>
          <div class="np-letter-head">
            <h4>${def.name}</h4>
            <span class="np-letter-date">${dateStr}</span>
          </div>
          <div class="np-letter-giver">${tr(`来自 @${def.giver} 的心意`, `Gift from @${def.giver}`)}</div>
          <p class="np-letter-note">${tr(`「${def.note}」`, `“${def.note}”`)}</p>
        </div>
      `;
    } else {
      giftLetter.innerHTML = `
        <div class="np-letter-card locked">
          <div class="np-letter-art locked-art">
            <img src="${assetUrl(def.imagePath)}" alt="${def.name}" class="np-gift-photo" />
          </div>
          <div class="np-letter-head">
            <h4>${tr('尚未收到的心意', 'Undiscovered Keepsake')}</h4>
          </div>
          <div class="np-letter-giver">${tr(`来自 @${def.giver}`, `From @${def.giver}`)}</div>
          <p class="np-letter-hint">${tr(`相遇线索：${def.hint}`, `Hint: ${def.hint}`)}</p>
        </div>
      `;
    }
  };

  const renderGiftsPane = () => {
    const ks = readKeepsakeState();
    const pageSize = 10;
    const totalPages = Math.max(1, Math.ceil(KEEPSAKE_DEFS.length / pageSize));
    if (cabinetPage >= totalPages) cabinetPage = totalPages - 1;
    const slice = KEEPSAKE_DEFS.slice(cabinetPage * pageSize, (cabinetPage + 1) * pageSize);

    shelfTop.innerHTML = '';
    shelfBot.innerHTML = '';
    slice.forEach((def, idx) => {
      const dateStr = ks.gifts[def.id];
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `np-shelf-item${dateStr ? ' unlocked' : ' locked'}${selectedGiftId === def.id ? ' active' : ''}`;
      item.title = dateStr ? tr(`${def.name} · 来自 @${def.giver}`, `${def.name} · from @${def.giver}`) : tr(`尚未收集 · ${def.hint}`, `Undiscovered · ${def.hint}`);
      item.innerHTML = `
        <img src="${assetUrl(def.imagePath)}" alt="${def.name}" class="np-gift-photo" />
        ${!dateStr ? '<span class="np-slot-q">?</span>' : ''}
      `;
      item.addEventListener('click', () => {
        selectedGiftId = def.id;
        if (dateStr) sound.playKeepsakeInspect();
        else sound.playDrawerClick(false);
        renderGiftsPane();
      });
      (idx < 5 ? shelfTop : shelfBot).appendChild(item);
    });

    // 多柜翻页条：超过 10 件时自动亮起翻页按钮，10 件以内优雅展示当前柜号
    cabinetPager.innerHTML = `
      <button type="button" class="np-pg-btn" id="np-cab-prev" ${cabinetPage <= 0 ? 'disabled' : ''}>${tr('‹ 上一柜', '‹ Prev')}</button>
      <span class="np-pg-info">${tr(`第 ${cabinetPage + 1} / ${totalPages} 柜 · 已收藏 ${Object.keys(ks.gifts).length}/${KEEPSAKE_DEFS.length}`, `Shelf ${cabinetPage + 1}/${totalPages} · ${Object.keys(ks.gifts).length}/${KEEPSAKE_DEFS.length} collected`)}</span>
      <button type="button" class="np-pg-btn" id="np-cab-next" ${cabinetPage >= totalPages - 1 ? 'disabled' : ''}>${tr('下一柜 ›', 'Next ›')}</button>
    `;
    cabinetPager.querySelector('#np-cab-prev')?.addEventListener('click', () => {
      if (cabinetPage > 0) {
        sound.playPageFlip();
        cabinetPage--;
        renderGiftsPane();
      }
    });
    cabinetPager.querySelector('#np-cab-next')?.addEventListener('click', () => {
      if (cabinetPage < totalPages - 1) {
        sound.playPageFlip();
        cabinetPage++;
        renderGiftsPane();
      }
    });

    const curDef = KEEPSAKE_DEFS.find((g) => g.id === selectedGiftId) ?? slice[0] ?? KEEPSAKE_DEFS[0];
    renderGiftDetail(curDef, ks.gifts[curDef.id]);
  };

  const renderStampsPane = () => {
    const ks = readKeepsakeState();
    passportPage.innerHTML = '';

    // 详情视图：点开邮票后的精美珍藏明信片 + 复古盖章动画 + 诗意汉字描述
    if (openedStampId) {
      const st = STAMP_DEFS.find((s) => s.id === openedStampId);
      const dateStr = st ? ks.stamps[st.id] : undefined;
      if (st && dateStr) {
        passportPage.className = 'np-passport-page is-detail';
        passportPage.innerHTML = `
          <div class="np-postcard-reveal">
            <div class="np-pc-art-wrap">
              <img src="${assetUrl(st.artImage)}" alt="${st.title}" class="np-pc-art" decoding="async" />
            </div>
            <div class="np-pc-right">
              <div class="np-pc-stamp-cluster">
                <div class="np-pc-mini-stamp">
                  <img src="${assetUrl(st.artImage)}" alt="" />
                </div>
                <div class="np-stamp-ring animate-thump${st.isEvent ? ' is-event' : ''}" style="--stamp-col:${st.color};--stamp-tilt:${st.tilt}deg">
                  <span class="np-stamp-en">${st.en}</span>
                  <span class="np-stamp-ico">${st.iconSvg}</span>
                  <span class="np-stamp-cn">${st.title}</span>
                  <span class="np-stamp-dt">${dateStr}</span>
                </div>
              </div>
              <div class="np-pc-copy">
                <h4>${st.title}</h4>
                <p class="np-pc-poem">${st.poem}</p>
                <div class="np-pc-meta">
                  <span>${tr(`达成日期 · ${dateStr}`, `Stamped · ${dateStr}`)}</span>
                  <button class="mt-btn" id="np-stamp-back" type="button">${tr('返回邮票册', 'Back to Album')}</button>
                </div>
              </div>
            </div>
          </div>
        `;
        passportPage.querySelector('#np-stamp-back')?.addEventListener('click', () => {
          sound.playPageFlip();
          openedStampId = null;
          renderStampsPane();
        });
        return;
      }
      openedStampId = null;
    }

    // 邮票集总览视图：带齿孔边的复古收藏邮票网格
    passportPage.className = 'np-passport-page is-album';
    for (const st of STAMP_DEFS) {
      const dateStr = ks.stamps[st.id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `np-postage-stamp${dateStr ? ' unlocked' : ' locked'}${st.isEvent ? ' is-event' : ''}`;
      btn.style.setProperty('--stamp-col', st.color);
      btn.style.setProperty('--stamp-tilt', `${st.tilt * 0.45}deg`);
      btn.innerHTML = `
        <span class="np-ps-frame">
          <img src="${assetUrl(st.artImage)}" alt="${st.title}" class="np-ps-img" loading="lazy" decoding="async" />
          ${dateStr ? '' : `<span class="np-ps-lock">${tr('未集齐', 'Locked')}</span>`}
        </span>
        <span class="np-ps-title">${st.title}</span>
        <span class="np-ps-sub">${dateStr ? tr('点击展开明信片', 'Click to view postcard') : st.hint}</span>
      `;
      btn.addEventListener('click', () => {
        if (!dateStr) {
          sound.playBlocked();
          o.toast(tr(`「${st.title}」成就线索：${st.hint}`, `Hint for "${st.title}": ${st.hint}`));
          return;
        }
        sound.playStampThump();
        openedStampId = st.id;
        renderStampsPane();
      });
      passportPage.appendChild(btn);
    }
  };

  const renderTravelPane = () => {
    const { state } = tickCatTravel();
    const ownedSet = new Set(state.album.map((a) => a.id));
    if (!selectedTravelCardId || !ownedSet.has(selectedTravelCardId)) {
      selectedTravelCardId = state.album[0]?.id ?? null;
    }
    const selDef = selectedTravelCardId ? getPostcardDef(selectedTravelCardId) : undefined;
    const selRec = selectedTravelCardId ? state.album.find((a) => a.id === selectedTravelCardId) : undefined;
    const activePack = PACK_ITEMS.find((p) => p.id === state.packedItem) ?? PACK_ITEMS[0];
    const isOut = state.status === 'traveling';
    const remMs = isOut ? Math.max(0, state.returnAt - Date.now()) : 0;

    const fmtDate = (ts: number) => {
      const d = new Date(ts);
      return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    };

    const packBtnsHtml = PACK_ITEMS.map((item) => {
      const active = item.id === state.packedItem;
      return `<button class="ct-pack-btn${active ? ' active' : ''}" data-pack="${item.id}" type="button" ${isOut ? 'disabled' : ''}>
        <span class="ct-pack-ico">${item.icon}</span>
        <span class="ct-pack-lbl">${tr(item.nameZh, item.nameEn)}</span>
      </button>`;
    }).join('');

    const souvenirHtml = POSTCARD_DEFS.map((p) => {
      const has = state.souvenirs.includes(p.id);
      return `<span class="ct-souvenir${has ? ' is-owned' : ''}" title="${has ? tr(p.souvenirZh, p.souvenirEn) : tr('尚未带回的伴手礼', 'Undiscovered souvenir')}">${has ? p.souvenirIcon : '?'}</span>`;
    }).join('');

    const stageHtml = selDef
      ? `
        <div class="ct-postcard-view">
          <div class="ct-pc-photo-wrap">
            <img class="ct-pc-photo" src="${assetUrl(selDef.img)}" alt="${tr(selDef.titleZh, selDef.titleEn)}" />
            <span class="ct-pc-stamp">${tr(selDef.placeZh, selDef.placeEn)} · ${selRec ? fmtDate(selRec.receivedAt) : ''}</span>
          </div>
          <div class="ct-pc-meta">
            <div class="ct-pc-head">
              <strong>${tr(selDef.titleZh, selDef.titleEn)}</strong>
              <span class="ct-pc-gift-tag">${selDef.souvenirIcon} ${tr(selDef.souvenirZh, selDef.souvenirEn)}</span>
            </div>
            <p class="ct-pc-note">“${tr(selDef.noteZh, selDef.noteEn)}”</p>
          </div>
        </div>
      `
      : `
        <div class="ct-postcard-empty">
          <div class="ct-empty-ico">⛵</div>
          <p>${tr('芝麻还没寄回明信片呢。给它装好小行囊，送它坐小木船去远方看看海吧～', 'Sesame has not sent a postcard yet. Pack a snack and send Sesame sailing!')}</p>
        </div>
      `;

    const gridHtml = POSTCARD_DEFS.map((p) => {
      const has = ownedSet.has(p.id);
      const selected = has && p.id === selectedTravelCardId;
      return `<button class="ct-thumb${has ? ' is-owned' : ''}${selected ? ' active' : ''}" data-pc="${p.id}" type="button" ${has ? '' : 'disabled'}>
        ${has ? `<img src="${assetUrl(p.img)}" alt="${tr(p.titleZh, p.titleEn)}" />` : `<span class="ct-thumb-q">?</span>`}
      </button>`;
    }).join('');

    travelPage.innerHTML = `
      <div class="ct-left">
        <div class="ct-cat-card">
          <img class="ct-cat-ava" src="${assetUrl('./ui/cat-mascot.jpg')}" alt="Sesame" />
          <div class="ct-cat-info">
            <div class="ct-cat-name">${tr('小橘猫 · 芝麻', 'Sesame the Cat')}</div>
            <div class="ct-cat-status" id="ct-status-txt">${
              isOut
                ? tr(`正划着小木船出海 · ${formatRemainingTime(remMs)}`, `Sailing at sea · ${formatRemainingTime(remMs)}`)
                : tr('正在小岛屋檐下打盹，随时可以出海', 'Napping at home, ready to sail')
            }</div>
          </div>
        </div>

        <div class="ct-sec-title">${tr('收拾出海小行囊（免费挑选）', 'Pack Travel Bag (Free)')}</div>
        <div class="ct-pack-grid">${packBtnsHtml}</div>
        <div class="ct-pack-hint">${tr(activePack.hintZh, activePack.hintEn)}</div>

        <button class="mt-btn primary ct-sail-btn" id="ct-btn-sail" type="button" ${isOut ? 'disabled' : ''}>
          ${
            isOut
              ? tr(`⛵ 航行中 · ${formatRemainingTime(remMs)}`, `⛵ Sailing · ${formatRemainingTime(remMs)}`)
              : state.tripsCount === 0
                ? tr('⛵ 送芝麻出海（首次 30 秒归来）', '⛵ Send Sesame Sailing (First trip: 30s)')
                : tr('⛵ 送芝麻坐小木船出海', '⛵ Send Sesame Sailing')
          }
        </button>

        <div class="ct-sec-title">${tr('远方伴手礼', 'Souvenirs')} (${state.souvenirs.length}/${POSTCARD_DEFS.length})</div>
        <div class="ct-souvenir-row">${souvenirHtml}</div>
      </div>

      <div class="ct-right">
        ${stageHtml}
        <div class="ct-album-grid">${gridHtml}</div>
      </div>
    `;

    travelPage.querySelectorAll<HTMLButtonElement>('.ct-pack-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.pack as PackItemId;
        if (!pid) return;
        sound.playUiTap(600);
        setCatPackItem(pid);
        renderTravelPane();
      });
    });

    travelPage.querySelector('#ct-btn-sail')?.addEventListener('click', () => {
      sound.playStampThump(false);
      sendCatToSea();
      updateCounters();
      renderTravelPane();
    });

    travelPage.querySelectorAll<HTMLButtonElement>('.ct-thumb.is-owned').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.pc;
        if (!id) return;
        sound.playPageFlip();
        selectedTravelCardId = id;
        renderTravelPane();
      });
    });

    // 航行中每秒刷新倒计时，归来时自动结算并展示新明信片
    if (travelTimerId) {
      window.clearInterval(travelTimerId);
      travelTimerId = 0;
    }
    if (isOut && !modal.classList.contains('hidden') && activeTab === 'travel') {
      travelTimerId = window.setInterval(() => {
        if (modal.classList.contains('hidden') || activeTab !== 'travel') {
          window.clearInterval(travelTimerId);
          travelTimerId = 0;
          return;
        }
        const res = tickCatTravel();
        if (res.arrivedNew || res.state.status === 'home') {
          markAllPostcardsRead();
          updateCounters();
          renderMiniCard(o.getTitle(), o.getMotto());
          renderTravelPane();
        } else {
          const left = Math.max(0, res.state.returnAt - Date.now());
          const stEl = travelPage.querySelector('#ct-status-txt');
          const btnEl = travelPage.querySelector('#ct-btn-sail');
          if (stEl) stEl.textContent = tr(`正划着小木船出海 · ${formatRemainingTime(left)}`, `Sailing at sea · ${formatRemainingTime(left)}`);
          if (btnEl) btnEl.textContent = tr(`⛵ 航行中 · ${formatRemainingTime(left)}`, `⛵ Sailing · ${formatRemainingTime(left)}`);
        }
      }, 1000);
    }
  };

  // 后台静默检查离线航行是否归来（不弹任何提醒，仅悄悄亮起手账小圆点）
  window.setInterval(() => {
    const res = tickCatTravel();
    if (res.arrivedNew) {
      renderMiniCard(o.getTitle(), o.getMotto());
    }
  }, 15000);

  const switchTab = (tab: 'card' | 'gifts' | 'stamps' | 'travel') => {
    activeTab = tab;
    if (tab !== 'stamps') openedStampId = null;
    if (tab !== 'travel' && travelTimerId) {
      window.clearInterval(travelTimerId);
      travelTimerId = 0;
    }
    tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    paneCard.classList.toggle('hidden', tab !== 'card');
    paneGifts.classList.toggle('hidden', tab !== 'gifts');
    paneStamps.classList.toggle('hidden', tab !== 'stamps');
    paneTravel.classList.toggle('hidden', tab !== 'travel');
    if (tab === 'travel') {
      tickCatTravel();
      markAllPostcardsRead();
      renderMiniCard(o.getTitle(), o.getMotto());
    }
    updateCounters();
    if (tab === 'card') renderCardEditor();
    else if (tab === 'gifts') renderGiftsPane();
    else if (tab === 'stamps') renderStampsPane();
    else renderTravelPane();
  };

  const captureLiveArt = (silent = false) => {
    const raw = o.captureSnapshot();
    if (!raw) return;
    // 压缩到 640×360 作为名片底图，既清晰又极省空间
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 360;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      const srcAspect = img.width / img.height;
      const dstAspect = c.width / c.height;
      let sx = 0, sy = 0, sw = img.width, sh = img.height;
      if (srcAspect > dstAspect) {
        sw = img.height * dstAspect;
        sx = (img.width - sw) / 2;
      } else {
        sh = img.width / dstAspect;
        sy = (img.height - sh) / 2;
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
      const compact = c.toDataURL('image/jpeg', 0.84);
      liveSnap = compact;
      saveCachedSnapshot(compact);
      if (cfg.style === 'live') renderMiniCard(o.getTitle(), o.getMotto());
      if (!modal.classList.contains('hidden') && activeTab === 'card') renderCardEditor();
      if (!silent) o.toast(tr('已拍下此刻小岛实景作为名片底图~', 'Captured your live island as card backdrop!'));
    };
    img.src = raw;
  };

  /** 导出高清物理名片 PNG（适合直接发小红书打卡） */
  const exportCallingCardPng = () => {
    const W = 960;
    const H = 560;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const skin = CARD_SKINS.find((s) => s.id === draft.style) ?? CARD_SKINS[0];
    const stats = o.getStats();
    const ks = readKeepsakeState();
    const title = dispTitle(titleIn.value || o.getTitle());
    const motto = dispMotto(mottoIn.value || o.getMotto());
    const bgSrc = bgUrlFor(draft.style, liveSnap);

    const drawForeground = () => {
      // 柔和渐变遮罩，保证字迹通透可读
      const grad = ctx.createLinearGradient(0, 0, W, H);
      if (skin.darkText) {
        grad.addColorStop(0, 'rgba(255,250,244,0.75)');
        grad.addColorStop(1, 'rgba(253,234,242,0.55)');
      } else {
        grad.addColorStop(0, 'rgba(26,34,48,0.68)');
        grad.addColorStop(0.55, 'rgba(30,38,52,0.36)');
        grad.addColorStop(1, 'rgba(22,28,42,0.72)');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // 内嵌手账细金边
      ctx.strokeStyle = skin.darkText ? 'rgba(176,120,96,0.38)' : 'rgba(255,244,224,0.45)';
      ctx.lineWidth = 3;
      ctx.strokeRect(24, 24, W - 48, H - 48);

      const fg = skin.darkText ? '#46353b' : '#fffaf2';
      const fgSoft = skin.darkText ? 'rgba(70,53,59,0.78)' : 'rgba(255,246,232,0.88)';
      const fontFam = FONT_STYLES.find((f) => f.id === draft.font)?.canvasFont ?? FONT_STYLES[0].canvasFont;

      // 顶部编号与标签
      ctx.fillStyle = fgSoft;
      ctx.font = `600 22px ${fontFam}`;
      ctx.fillText(`NO.${String(stats.seed).padStart(4, '0')}  ·  ${stats.seasonLabel}`, 58, 82);
      ctx.textAlign = 'right';
      ctx.fillText(skin.eventTag ? `✦ ${skin.eventTag}` : tr('✦ 浮岛护照', '✦ ISLAND PASSPORT'), W - 58, 82);
      ctx.textAlign = 'left';

      // 主标题与独白（带柔和暗影防撞底图亮灯）
      ctx.save();
      ctx.shadowColor = 'rgba(18, 24, 38, 0.55)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = fg;
      ctx.font = `700 54px ${fontFam}`;
      ctx.fillText(title, 58, 290);

      ctx.fillStyle = fgSoft;
      ctx.font = `400 26px ${fontFam}`;
      ctx.fillText(`“${motto}”`, 58, 348);
      ctx.restore();

      // 底部统计条
      ctx.fillStyle = fgSoft;
      ctx.font = `500 22px ${fontFam}`;
      ctx.fillText(
        tr(
          `小屋 ${stats.houses}   ·   居民 ${stats.residents}   ·   心意礼物 ${Object.keys(ks.gifts).length}/${KEEPSAKE_DEFS.length}`,
          `Homes ${stats.houses}   ·   Folk ${stats.residents}   ·   Keepsakes ${Object.keys(ks.gifts).length}/${KEEPSAKE_DEFS.length}`,
        ),
        58,
        H - 64,
      );
      ctx.textAlign = 'right';
      ctx.fillText(tr('DRIFT DIARY · 浮岛记', 'DRIFT DIARY'), W - 58, H - 64);
      ctx.textAlign = 'left';

      const a = document.createElement('a');
      a.download = tr(`浮岛记名片-${title}.png`, `drift-diary-card-${title}.png`);
      a.href = canvas.toDataURL('image/png');
      a.click();
      o.toast(tr('已保存高清小岛名片图，快去分享吧~', 'High-res calling card PNG saved!'));
    };

    if (bgSrc) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const sA = img.width / img.height;
        const dA = W / H;
        let sx = 0, sy = 0, sw = img.width, sh = img.height;
        if (sA > dA) {
          sw = img.height * dA;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / dA;
          sy = (img.height - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
        drawForeground();
      };
      img.onerror = () => {
        ctx.fillStyle = '#3d5873';
        ctx.fillRect(0, 0, W, H);
        drawForeground();
      };
      img.src = bgSrc;
    } else {
      const g = ctx.createLinearGradient(0, 0, W, H);
      if (draft.style === 'sakura_sea') {
        g.addColorStop(0, '#fdeaf0');
        g.addColorStop(0.55, '#fdf5ea');
        g.addColorStop(1, '#dceff5');
      } else {
        g.addColorStop(0, '#a87046');
        g.addColorStop(1, '#6f462a');
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      drawForeground();
    }
  };

  const snapBtn = modal.querySelector('#np-snap-btn') as HTMLButtonElement | null;

  const open = (tabOrFocus: 'card' | 'gifts' | 'stamps' | 'travel' | boolean = 'card') => {
    draft = { ...cfg };
    const visiting = !!o.isVisiting?.();
    titleIn.value = dispTitle(o.getTitle());
    mottoIn.value = dispMotto(o.getMotto());
    titleIn.disabled = visiting;
    mottoIn.disabled = visiting;
    titleIn.title = visiting ? '拜访他人浮岛中，不可修改对方岛名' : '';
    mottoIn.title = visiting ? '拜访他人浮岛中，不可修改对方独白' : '';
    if (snapBtn) {
      snapBtn.disabled = visiting;
      snapBtn.title = visiting ? '拜访中不可覆盖自己浮岛的实景底图' : '';
    }
    redeemIn.value = '';
    hasUnreadCollection = false;
    renderMiniCard(o.getTitle(), o.getMotto());
    const focusRedeem = tabOrFocus === true;
    const targetTab = typeof tabOrFocus === 'string' ? tabOrFocus : 'card';
    switchTab(targetTab);
    modal.classList.remove('hidden');
    sound.playPageFlip();
    if (focusRedeem) setTimeout(() => redeemIn.focus(), 120);
  };

  const close = () => {
    if (travelTimerId) {
      window.clearInterval(travelTimerId);
      travelTimerId = 0;
    }
    sound.playPageFlip();
    modal.classList.add('hidden');
  };

  badgeBtn.addEventListener('click', () => {
    if (o.isVisiting?.()) {
      sound.playUiTap(520);
      o.toast(tr('正在观光他人浮岛 · 返回自己的浮岛后可打开《浮岛手账》', 'Return to your own island to open your Island Journal.'));
      return;
    }
    open('card');
  });
  modal.querySelector('#btn-close-np')?.addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });
  tabBtns.forEach((b) => {
    b.addEventListener('click', () => {
      sound.playPageFlip();
      switchTab((b.dataset.tab as 'card' | 'gifts' | 'stamps' | 'travel') || 'card');
    });
  });
  titleIn.addEventListener('input', renderShowcaseCard);
  mottoIn.addEventListener('input', renderShowcaseCard);

  modal.querySelector('#np-snap-btn')?.addEventListener('click', () => {
    sound.playShutter();
    draft.style = 'live';
    captureLiveArt(false);
  });
  modal.querySelector('#np-export-btn')?.addEventListener('click', () => {
    sound.playStampThump();
    exportCallingCardPng();
  });

  modal.querySelector('#np-redeem-btn')?.addEventListener('click', () => {
    const res = tryRedeemCode(redeemIn.value);
    if (!res.ok || !res.skin) {
      sound.playBlocked();
      o.toast(tr('未识别的礼券码，请检查是否输入有误~', 'Unrecognized gift code — please double-check it.'));
      return;
    }
    draft.style = res.skin.id;
    sound.playUnlockFanfare();
    const landmarkGift =
      res.skin.id === 'event_snow'
        ? tr('「初雪圣诞树」', 'First Snow Tree')
        : res.skin.id === 'event_star'
          ? tr('「星海神树」', 'Starlight Tree')
          : '';
    o.toast(
      res.already
        ? tr(`已换上限定画片「${res.skin.name}」~`, `Switched to "${res.skin.name}" backdrop!`)
        : tr(
            `领取成功！已解锁「${res.skin.name}」${landmarkGift ? `与限定地标${landmarkGift}` : ''}~`,
            `Unlocked "${res.skin.name}"${landmarkGift ? ` & ${landmarkGift}` : ''}!`,
          ),
    );
    redeemIn.value = '';
    updateCounters();
    renderCardEditor();
    o.onRedeem?.();
  });

  modal.querySelector('#np-save-btn')?.addEventListener('click', () => {
    sound.playStampThump(false);
    cfg = { ...draft };
    saveNameplateConfig(cfg);
    const visiting = !!o.isVisiting?.();
    const nextTitle = visiting ? o.getTitle() : titleIn.value.trim() || '浮岛记';
    const nextMotto = visiting ? o.getMotto() : mottoIn.value.trim() || '在只属于自己的海岛上，听风看海，慢慢生活。';
    renderMiniCard(nextTitle, nextMotto);
    if (!visiting) {
      o.onApply(nextTitle, nextMotto, cfg);
    } else {
      o.toast(tr('已保存名片外观（拜访中不改动对方岛名与独白）', 'Card style saved.'));
    }
    modal.classList.add('hidden');
  });

  return {
    open,
    syncHeader(title, motto) {
      renderMiniCard(title, motto);
    },
    refreshSnapshot(silent = true) {
      captureLiveArt(silent);
    },
    notifyNewCollection() {
      hasUnreadCollection = true;
      renderMiniCard(o.getTitle(), o.getMotto());
    },
    getConfig: () => ({ ...cfg }),
  };
}
