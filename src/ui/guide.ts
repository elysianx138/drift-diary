import { sound } from '../core/audio';
import { assetUrl } from '../core/assets';
import { tr } from '../core/i18n';
import type { CameraRig } from '../game/camera';
import type { Entity } from '../game/entities';
import type { Game } from '../game/game';

// ---------------------------------------------------------------------------
// 1. 首次登岛 7 步「实景互动新手引导」（#live-guide）：
//    不遮罩、不锁屏，顶部飘一条轻巧毛玻璃引导条 + 目标按钮呼吸光环（pointer-events: none）
//    玩家真实操作镜头/建造/移动/删除后自动打勾过关：
//      1) 平移视角  2) 缩放海岛  3) 转动视角  4) 放一棵树  5) 移动物件  6) 删除物件  7) 手账礼物 & 天气拍照
// 2. 常驻《登岛图文手册》（#guide-modal，罗盘菜单进入）：随时 2 秒速查
// ---------------------------------------------------------------------------

const SEEN_KEY = 'drift-diary:guide-seen:v2';

export type GuideTab = 'gestures' | 'build' | 'mood';

interface GuideCard {
  svg: string;
  title: string;
  desc: string;
  badge?: string;
}

const ICONS = {
  panTouch: `<svg viewBox="0 0 56 44"><rect x="4" y="6" width="48" height="32" rx="9" fill="#eef6ee" stroke="#c8d9c3" stroke-width="1.4"/><path d="M14 22h28M14 22l5-4M14 22l5 4M42 22l-5-4M42 22l-5 4" stroke="#6aa37a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="28" cy="22" r="5.5" fill="#d97854" opacity="0.22"/><circle cx="28" cy="22" r="3" fill="#d97854"/></svg>`,
  pinchTouch: `<svg viewBox="0 0 56 44"><rect x="4" y="6" width="48" height="32" rx="9" fill="#edf4fa" stroke="#c4d6e6" stroke-width="1.4"/><path d="M18 28 24 22M38 16 32 22" stroke="#5b8db8" stroke-width="2" stroke-linecap="round"/><path d="M17 23v5h5M39 21v-5h-5" stroke="#5b8db8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="17" cy="29" r="3.2" fill="#d97854"/><circle cx="39" cy="15" r="3.2" fill="#d97854"/></svg>`,
  orbitIcon: `<svg viewBox="0 0 56 44"><rect x="4" y="6" width="48" height="32" rx="9" fill="#f7f2e8" stroke="#d8c6ae" stroke-width="1.4"/><path d="M17 22a11 11 0 0 1 20-6.2M39 22a11 11 0 0 1-20 6.2" fill="none" stroke="#c9724a" stroke-width="2" stroke-linecap="round"/><path d="M35 12l2.6 4.2-4.8.6M21 32l-2.6-4.2 4.8-.6" fill="none" stroke="#c9724a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  bubbleMove: `<svg viewBox="0 0 56 44"><rect x="6" y="10" width="44" height="22" rx="11" fill="#fffaf2" stroke="#d5c0a4" stroke-width="1.4"/><circle cx="22" cy="21" r="7" fill="#d97854"/><path d="M22 17v8M18 21h8M20.2 18.8 22 17l1.8 1.8M20.2 23.2 22 25l1.8-1.8" stroke="#fffaf2" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="36.5" cy="21" r="5.5" fill="#f3ebe0" stroke="#c8b69e" stroke-width="1.1"/><path d="M38.5 21a2.4 2.4 0 1 1-1-2" stroke="#6d5c54" stroke-width="1.4" stroke-linecap="round" fill="none"/><path d="M26 32l2 4 2-4z" fill="#fffaf2" stroke="#d5c0a4" stroke-width="1"/></svg>`,
  longPress: `<svg viewBox="0 0 56 44"><rect x="4" y="6" width="48" height="32" rx="9" fill="#fdf1ec" stroke="#e6c3b6" stroke-width="1.4"/><circle cx="28" cy="22" r="11" fill="none" stroke="#d97854" stroke-width="2" stroke-dasharray="4 3"/><circle cx="28" cy="22" r="6.5" fill="#d97854" opacity="0.24"/><circle cx="28" cy="22" r="3.4" fill="#c95c44"/></svg>`,
  mouseOrbit: `<svg viewBox="0 0 56 44"><rect x="19" y="7" width="18" height="28" rx="9" fill="#fffaf2" stroke="#9e8b7a" stroke-width="1.6"/><path d="M28 7v11M19 18h18" stroke="#c2b09c" stroke-width="1.2"/><path d="M28 7a9 9 0 0 1 9 9v2h-9V7z" fill="#d97854" opacity="0.32"/><rect x="26.5" y="11" width="3" height="5" rx="1.5" fill="#d97854"/></svg>`,
  mouseRight: `<svg viewBox="0 0 56 44"><rect x="19" y="7" width="18" height="28" rx="9" fill="#fffaf2" stroke="#9e8b7a" stroke-width="1.6"/><path d="M28 7v11M19 18h18" stroke="#c2b09c" stroke-width="1.2"/><path d="M28 7a9 9 0 0 1 9 9v2h-9V7z" fill="#c95c44" opacity="0.55"/><path d="M41 18l5 5m0-5-5 5" stroke="#c95c44" stroke-width="2" stroke-linecap="round"/></svg>`,
  keys: `<svg viewBox="0 0 56 44"><rect x="21" y="7" width="14" height="12" rx="3" fill="#fffaf2" stroke="#b9a58f" stroke-width="1.3"/><rect x="7" y="22" width="14" height="12" rx="3" fill="#fffaf2" stroke="#b9a58f" stroke-width="1.3"/><rect x="21" y="22" width="14" height="12" rx="3" fill="#fffaf2" stroke="#b9a58f" stroke-width="1.3"/><rect x="35" y="22" width="14" height="12" rx="3" fill="#fffaf2" stroke="#b9a58f" stroke-width="1.3"/><text x="28" y="16" text-anchor="middle" font-size="8" fill="#6b564b" font-family="sans-serif">W</text><text x="14" y="31" text-anchor="middle" font-size="8" fill="#6b564b" font-family="sans-serif">A</text><text x="28" y="31" text-anchor="middle" font-size="8" fill="#6b564b" font-family="sans-serif">S</text><text x="42" y="31" text-anchor="middle" font-size="8" fill="#6b564b" font-family="sans-serif">D</text></svg>`,
  stackHouse: `<svg viewBox="0 0 56 44"><rect x="17" y="25" width="22" height="12" rx="1.5" fill="#f7ead6" stroke="#c4aa8a" stroke-width="1.2"/><rect x="17" y="15" width="22" height="11" rx="1.5" fill="#fbf2e3" stroke="#c4aa8a" stroke-width="1.2"/><path d="M14 16 28 6l14 10z" fill="#d47356" stroke="#a64f38" stroke-width="1.2" stroke-linejoin="round"/><rect x="25" y="29" width="6" height="8" rx="1" fill="#7c9eb8"/><path d="M45 27V13m-3 3 3-3 3 3" stroke="#5b9676" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
  brushTab: `<svg viewBox="0 0 56 44"><rect x="6" y="8" width="44" height="28" rx="8" fill="#f5efe4" stroke="#d0bea4" stroke-width="1.3"/><rect x="10" y="11" width="17" height="8" rx="4" fill="#d97854"/><rect x="29" y="11" width="17" height="8" rx="4" fill="#fffaf2" stroke="#d5c4ac" stroke-width="1"/><circle cx="18" cy="28" r="4" fill="#7cb25e"/><circle cx="28" cy="27" r="4.5" fill="#f29eb9"/><circle cx="38" cy="28" r="4" fill="#76c5c2"/></svg>`,
  terrain: `<svg viewBox="0 0 56 44"><ellipse cx="28" cy="31" rx="21" ry="8" fill="#92d4d2"/><ellipse cx="28" cy="29" rx="17" ry="6.2" fill="#f2dca8"/><path d="M13 28c3-9 8-15 15-15s12 6 15 15z" fill="#7cb25a" stroke="#5a8f40" stroke-width="1.2"/><path d="M28 11V5m-3 3 3-3 3 3" stroke="#d97854" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
  undoRedo: `<svg viewBox="0 0 56 44"><circle cx="20" cy="22" r="11" fill="#fffaf2" stroke="#d0bea4" stroke-width="1.3"/><path d="M18 18l-4 3.5 4 3.5M14.5 21.5h7.2a3.5 3.5 0 0 1 0 7H19" fill="none" stroke="#6b564b" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="38" cy="22" r="9.5" fill="#f7efe3" stroke="#d8c7b0" stroke-width="1.2"/><path d="M39.5 18.5l3.5 3-3.5 3M42.5 21.5h-6a3 3 0 0 0 0 6h2" fill="none" stroke="#9b897e" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  journal: `<svg viewBox="0 0 56 44"><rect x="11" y="7" width="34" height="30" rx="5" fill="#fcf4e4" stroke="#c8a882" stroke-width="1.5"/><path d="M17 7v30" stroke="#d8b995" stroke-width="1.4"/><rect x="22" y="13" width="17" height="10" rx="2.5" fill="#f6c7b6"/><circle cx="26" cy="18" r="2.2" fill="#fffaf2"/><path d="M22 28h16M22 32h11" stroke="#b69878" stroke-width="1.6" stroke-linecap="round"/><circle cx="43" cy="10" r="4" fill="#f06c85" stroke="#fffaf2" stroke-width="1.5"/></svg>`,
  weather: `<svg viewBox="0 0 56 44"><circle cx="21" cy="19" r="7" fill="#f4b86a"/><path d="M21 8v2.5M21 27.5V30M10 19h2.5M29.5 19H32M13.5 11.5l1.8 1.8M26.7 24.7l1.8 1.8M28.5 11.5l-1.8 1.8" stroke="#e49b4a" stroke-width="1.6" stroke-linecap="round"/><path d="M24 31h17a5.5 5.5 0 0 0 .5-11 7.2 7.2 0 0 0-13.8-1.5A5.8 5.8 0 0 0 24 31z" fill="#e6f2fa" stroke="#a6c4db" stroke-width="1.3"/><circle cx="38" cy="35" r="1.4" fill="#f492b6"/><circle cx="31" cy="36" r="1.3" fill="#82b4dc"/></svg>`,
  camera: `<svg viewBox="0 0 56 44"><rect x="10" y="12" width="36" height="24" rx="6" fill="#fffaf2" stroke="#8c7a6b" stroke-width="1.6"/><path d="M20 12l2.5-4h11l2.5 4" fill="#f2e6d4" stroke="#8c7a6b" stroke-width="1.4" stroke-linejoin="round"/><circle cx="28" cy="24" r="7.5" fill="#88b8c8" stroke="#6d5d54" stroke-width="1.6"/><circle cx="28" cy="24" r="3.4" fill="#4f6c78"/><circle cx="39" cy="17" r="1.8" fill="#d97854"/></svg>`,
  bottle: `<svg viewBox="0 0 56 44"><ellipse cx="28" cy="34" rx="18" ry="4.5" fill="#9bd8d8"/><path d="M24 10h8v5l4 5v11a4 4 0 0 1-4 4h-8a4 4 0 0 1-4-4V20l4-5z" fill="#e6f5f2" stroke="#7aaeb0" stroke-width="1.5" stroke-linejoin="round"/><rect x="24.5" y="7" width="7" height="3.5" rx="1" fill="#c99564"/><rect x="24" y="21" width="8" height="9" rx="1.5" fill="#fff5df" stroke="#d5b88c" stroke-width="1"/></svg>`,
  trash: `<svg viewBox="0 0 56 44"><rect x="4" y="6" width="48" height="32" rx="9" fill="#fdf1ec" stroke="#e6c3b6" stroke-width="1.4"/><path d="M20 17h16l-1.2 13a2 2 0 0 1-2 1.8h-9.6a2 2 0 0 1-2-1.8z" fill="#fffaf2" stroke="#c95c44" stroke-width="1.6" stroke-linejoin="round"/><path d="M18 16.5h20M25 13h6M25 21v7M31 21v7" stroke="#c95c44" stroke-width="1.6" stroke-linecap="round"/></svg>`,
};

const TOUCH_CARDS: GuideCard[] = [
  { svg: ICONS.panTouch, title: tr('单指平移', 'One-Finger Pan'), desc: tr('空地拖动漫游', 'Drag open ground') },
  { svg: ICONS.pinchTouch, title: tr('双指缩放 · 旋转', 'Pinch & Orbit'), desc: tr('捏合缩放 · 转动旋转 · 上下俯仰', 'Pinch zoom · Twist orbit · Tilt') },
  { svg: ICONS.bubbleMove, title: tr('气泡一键搬家', 'Quick Move'), desc: tr('点选 → 点 ✥ 搬家 · ↻ 旋转', 'Tap → ✥ move · ↻ rotate') },
  { svg: ICONS.longPress, title: tr('长按 0.5 秒拆除', 'Hold to Erase'), badge: tr('常用', 'Tip'), desc: tr('长按拆一层 / 擦除画笔', 'Hold 0.5s to remove / erase') },
];

const DESKTOP_CARDS: GuideCard[] = [
  { svg: ICONS.mouseOrbit, title: tr('镜头移动', 'Camera'), desc: tr('左键平移 · 右键旋转 · 滚轮缩放', 'Left pan · Right orbit · Scroll zoom') },
  { svg: ICONS.bubbleMove, title: tr('搬家与旋转', 'Move & Rotate'), desc: tr('拖动或点 ✥ 搬家 · R 旋转 · Del 删', 'Drag or ✥ move · R rotate · Del') },
  { svg: ICONS.mouseRight, title: tr('右键快捷拆除', 'Right-Click Erase'), badge: tr('常用', 'Tip'), desc: tr('右键拆一层 / 擦除路水花林', 'Right-click to remove / erase') },
  { svg: ICONS.keys, title: tr('快捷键', 'Shortcuts'), desc: tr('WASD · Ctrl+Z · 1~9 · P 拍照 · H 观光', 'WASD · Ctrl+Z · 1–9 · P Photo · H Zen') },
];

const BUILD_CARDS: GuideCard[] = [
  { svg: ICONS.stackHouse, title: tr('连点叠高', 'Tap to Stack'), desc: tr('连点同一栋房自动长高', 'Click same house to stack') },
  { svg: ICONS.brushTab, title: tr('画笔 / 单品切换', 'Brush vs. Prop'), desc: tr('抽屉顶部二级标签切换', 'Use sub-tabs inside drawers') },
  { svg: ICONS.terrain, title: tr('扩岛与堆山', 'Land & Hills'), desc: tr('地块刷沙滩礁石 · 逐层堆山', 'Expand coasts & raise hills') },
  { svg: ICONS.undoRedo, title: tr('撤销与重做', 'Undo / Redo'), desc: tr('随时 ↶ / ↷ 多步回退', 'Undo & redo anytime') },
];

const MOOD_CARDS: GuideCard[] = [
  { svg: ICONS.journal, title: tr('手账 & NPC 礼物', 'Journal & Gifts'), badge: tr('左上角', 'Top-Left'), desc: tr('名片 · 心意柜礼物 · 四季邮戳', 'Card · NPC gifts · Stamps') },
  { svg: ICONS.weather, title: tr('昼夜 · 四季 · 天气', 'Sky & Weather'), badge: tr('右上角', 'Top-Right'), desc: tr('晨午昏夜 · 雨 / 樱 / 枫 / 雪', 'Day/Night · Rain/Petals/Snow') },
  { svg: ICONS.camera, title: tr('拍立得暗房', 'Photo Studio'), badge: tr('相机 / P', 'Camera'), desc: tr('滤镜 · 景深 · 导出明信片', 'Filters · Tilt-shift · Postcard') },
  { svg: ICONS.bottle, title: tr('漂流瓶拜访', 'Bottles'), badge: tr('罗盘', 'Compass'), desc: tr('分享码 · 拜访他人浮岛', 'Share code · Visit islands') },
];

export interface GuideOpts {
  isTouch(): boolean;
  getRig(): CameraRig;
  getGame(): Game | null;
}

export interface GuideHandle {
  open(tab?: GuideTab): void;
  startTour(): void;
  maybeShowFirstTime(): void;
}

export function setupGuide(o: GuideOpts): GuideHandle {
  const isTouchNow = () => o.isTouch() || window.innerHeight <= 540 || matchMedia('(pointer: coarse)').matches;

  // -------------------------------------------------------------------------
  // 1. 常驻精简《登岛图文手册》（罗盘菜单打开）
  // -------------------------------------------------------------------------
  const modal = document.createElement('div');
  modal.id = 'guide-modal';
  modal.className = 'mt-modal-backdrop hidden';
  modal.innerHTML = `
    <div class="guide-dialog" role="dialog" aria-label="${tr('登岛图文手册', 'Island Guide')}">
      <div class="guide-head">
        <div class="guide-brand">
          <img class="guide-mascot" src="${assetUrl('./ui/cat-mascot.jpg?v=3')}" alt="" />
          <h3>${tr('登岛图文手册', 'Island Guide')}</h3>
        </div>
        <div class="guide-tabs" role="tablist">
          <button class="guide-tab active" data-tab="gestures" type="button">${tr('基础手势', 'Controls')}</button>
          <button class="guide-tab" data-tab="build" type="button">${tr('建造技巧', 'Building')}</button>
          <button class="guide-tab" data-tab="mood" type="button">${tr('手账 · 氛围 · 拍照', 'Journal & Photo')}</button>
        </div>
        <button class="mt-modal-close" id="guide-close" type="button" aria-label="${tr('关闭', 'Close')}">✕</button>
      </div>
      <div class="guide-body" id="guide-body"></div>
    </div>
  `;
  document.body.appendChild(modal);

  const bodyEl = modal.querySelector('#guide-body') as HTMLElement;
  const tabBtns = [...modal.querySelectorAll<HTMLButtonElement>('.guide-tab')];
  let activeTab: GuideTab = 'gestures';
  let deviceMode: 'touch' | 'desktop' = isTouchNow() ? 'touch' : 'desktop';

  const renderCards = (cards: GuideCard[]) =>
    `<div class="guide-grid">${cards
      .map(
        (c) => `
      <div class="guide-card">
        <div class="guide-illu">${c.svg}</div>
        <div class="guide-info">
          <div class="guide-ctitle">
            <span>${c.title}</span>
            ${c.badge ? `<em class="guide-badge">${c.badge}</em>` : ''}
          </div>
          <p class="guide-cdesc">${c.desc}</p>
        </div>
      </div>`,
      )
      .join('')}</div>`;

  const renderGuide = () => {
    for (const b of tabBtns) b.classList.toggle('active', b.dataset.tab === activeTab);
    if (activeTab === 'gestures') {
      const switchBar = `
        <div class="guide-dev-bar">
          <span class="guide-dev-lbl">${tr('操作方式', 'Input')}</span>
          <div class="guide-dev-pills">
            <button type="button" class="guide-dev-btn ${deviceMode === 'touch' ? 'active' : ''}" data-dev="touch">${tr('手机触控', 'Touch')}</button>
            <button type="button" class="guide-dev-btn ${deviceMode === 'desktop' ? 'active' : ''}" data-dev="desktop">${tr('电脑键鼠', 'Mouse')}</button>
          </div>
        </div>
      `;
      bodyEl.innerHTML = switchBar + renderCards(deviceMode === 'touch' ? TOUCH_CARDS : DESKTOP_CARDS);
      bodyEl.querySelectorAll<HTMLButtonElement>('.guide-dev-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          sound.playUiTap(620);
          deviceMode = btn.dataset.dev === 'touch' ? 'touch' : 'desktop';
          renderGuide();
        });
      });
    } else if (activeTab === 'build') {
      bodyEl.innerHTML = renderCards(BUILD_CARDS);
    } else {
      bodyEl.innerHTML = renderCards(MOOD_CARDS);
    }
    bodyEl.scrollTop = 0;
  };

  tabBtns.forEach((b) =>
    b.addEventListener('click', () => {
      sound.playUiTap(587.33);
      activeTab = (b.dataset.tab as GuideTab) || 'gestures';
      renderGuide();
    }),
  );

  const closeGuide = () => modal.classList.add('hidden');
  modal.querySelector('#guide-close')?.addEventListener('click', closeGuide);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeGuide();
  });

  const open = (tab: GuideTab = 'gestures') => {
    deviceMode = isTouchNow() ? 'touch' : 'desktop';
    activeTab = tab;
    renderGuide();
    modal.classList.remove('hidden');
    sound.playUiTap(659.25);
  };

  // -------------------------------------------------------------------------
  // 2. 首次登岛 7 步实景互动新手引导（#live-guide）：
  //    绝不遮罩锁屏！玩家直接操作真实游戏画面，完成动作自动打勾跳下一步
  // -------------------------------------------------------------------------
  const liveRoot = document.createElement('div');
  liveRoot.id = 'live-guide';
  liveRoot.className = 'live-guide hidden';
  liveRoot.innerHTML = `
    <div class="lg-ring hidden" id="lg-ring-1"></div>
    <div class="lg-ring hidden" id="lg-ring-2"></div>
    <div class="lg-bar" id="lg-bar" role="status" aria-live="polite">
      <div class="lg-ico" id="lg-ico"></div>
      <div class="lg-mid">
        <span class="lg-badge" id="lg-step">1/7</span>
        <span class="lg-msg" id="lg-msg"></span>
      </div>
      <div class="lg-acts">
        <button class="lg-btn-skip" id="lg-skip-step" type="button">${tr('跳过', 'Skip')}</button>
        <button class="lg-btn-done hidden" id="lg-finish" type="button">${tr('开始建岛 ✓', 'Start ✓')}</button>
        <button class="lg-btn-x" id="lg-close" type="button" title="${tr('退出引导', 'Close Guide')}" aria-label="${tr('退出引导', 'Close Guide')}">✕</button>
      </div>
    </div>
  `;
  document.body.appendChild(liveRoot);

  const ring1 = liveRoot.querySelector('#lg-ring-1') as HTMLElement;
  const ring2 = liveRoot.querySelector('#lg-ring-2') as HTMLElement;
  const barEl = liveRoot.querySelector('#lg-bar') as HTMLElement;
  const icoEl = liveRoot.querySelector('#lg-ico') as HTMLElement;
  const stepEl = liveRoot.querySelector('#lg-step') as HTMLElement;
  const msgEl = liveRoot.querySelector('#lg-msg') as HTMLElement;
  const skipStepBtn = liveRoot.querySelector('#lg-skip-step') as HTMLButtonElement;
  const finishBtn = liveRoot.querySelector('#lg-finish') as HTMLButtonElement;

  let active = false;
  let stepIdx = 0;
  let completing = false;
  let rafId = 0;
  let completeTimer = 0;

  // Baseline snapshots for real action detection
  let baseX = 0;
  let baseZ = 0;
  let baseDist = 0;
  let baseYaw = 0;
  let basePitch = 0;
  let baseEntIds = new Set<number>();
  let baseEntCount = 0;
  let trackedEnt: Entity | null = null;
  let trackedX = 0;
  let trackedZ = 0;

  const markSeen = () => {
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch {
      // ignore
    }
  };

  const placeRing = (ring: HTMLElement, selectors: string[] | null) => {
    if (!selectors || !selectors.length) {
      ring.classList.add('hidden');
      return;
    }
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const sel of selectors) {
      const el = document.querySelector<HTMLElement>(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      x0 = Math.min(x0, r.left);
      y0 = Math.min(y0, r.top);
      x1 = Math.max(x1, r.right);
      y1 = Math.max(y1, r.bottom);
    }
    if (!Number.isFinite(x0)) {
      ring.classList.add('hidden');
      return;
    }
    const pad = 5;
    ring.classList.remove('hidden');
    ring.style.left = `${x0 - pad}px`;
    ring.style.top = `${y0 - pad}px`;
    ring.style.width = `${x1 - x0 + pad * 2}px`;
    ring.style.height = `${y1 - y0 + pad * 2}px`;
    ring.style.borderRadius = `${Math.min(24, Math.max(12, (y1 - y0 + pad * 2) / 2))}px`;
  };

  const stopTour = () => {
    active = false;
    completing = false;
    cancelAnimationFrame(rafId);
    clearTimeout(completeTimer);
    markSeen();
    liveRoot.classList.add('hidden');
    ring1.classList.add('hidden');
    ring2.classList.add('hidden');
    barEl.classList.remove('is-done');
  };

  const initStep = (idx: number) => {
    stepIdx = idx;
    completing = false;
    barEl.classList.remove('is-done');
    const rig = o.getRig();
    const g = o.getGame();
    const touch = isTouchNow();

    baseX = rig.target.x;
    baseZ = rig.target.z;
    baseDist = rig.dist;
    baseYaw = rig.yaw;
    basePitch = rig.pitch;
    baseEntIds = new Set(g ? g.entities.filter((e) => e.attached).map((e) => e.id) : []);
    baseEntCount = baseEntIds.size;

    stepEl.textContent = `${idx + 1}/7`;
    const isLast = idx === 6;
    skipStepBtn.classList.toggle('hidden', isLast);
    finishBtn.classList.toggle('hidden', !isLast);

    if (idx === 0) {
      icoEl.innerHTML = touch ? ICONS.panTouch : ICONS.mouseOrbit;
      msgEl.textContent = touch
        ? tr('单指拖动空地，平移视角', 'Drag open ground to pan')
        : tr('左键拖空地（或 WASD）平移视角', 'Left-drag ground (or WASD) to pan');
    } else if (idx === 1) {
      icoEl.innerHTML = touch ? ICONS.pinchTouch : ICONS.mouseOrbit;
      msgEl.textContent = touch
        ? tr('双指捏合 / 张开，缩放海岛', 'Pinch with two fingers to zoom')
        : tr('滚动鼠标滚轮，缩放海岛', 'Scroll mouse wheel to zoom');
    } else if (idx === 2) {
      icoEl.innerHTML = ICONS.orbitIcon;
      msgEl.textContent = touch
        ? tr('双指转动，旋转海岛视角', 'Twist with two fingers to orbit')
        : tr('右键拖动（或按 Q / E）旋转视角', 'Right-drag (or Q / E) to orbit');
    } else if (idx === 3) {
      icoEl.innerHTML = ICONS.stackHouse;
      msgEl.textContent = tr('点「乔木」在岛上种一棵树（建筑可连点叠高）', 'Pick Trees and tap the island to plant one');
    } else if (idx === 4) {
      // 确保有选中物件以弹出气泡，方便体验 ✥ 搬家
      if (g) {
        if (!trackedEnt || !trackedEnt.attached) {
          trackedEnt = g.selected ?? g.entities.find((e) => e.attached) ?? null;
        }
        if (trackedEnt && g.selected !== trackedEnt) {
          g.select(trackedEnt);
        }
        if (trackedEnt) {
          trackedX = trackedEnt.state.x;
          trackedZ = trackedEnt.state.z;
        }
      }
      icoEl.innerHTML = ICONS.bubbleMove;
      msgEl.textContent = touch
        ? tr('点气泡 ✥ 点地搬家，或按住拖动它', 'Tap ✥ in the bubble or drag to move it')
        : tr('拖动它，或点气泡 ✥ 点地搬家（R 旋转）', 'Drag it or click ✥ to relocate (R rotates)');
    } else if (idx === 5) {
      if (g && trackedEnt && trackedEnt.attached && g.selected !== trackedEnt) {
        g.select(trackedEnt);
      }
      icoEl.innerHTML = ICONS.trash;
      msgEl.textContent = touch
        ? tr('点气泡 🗑 或右侧删除键拆掉它（建房/画笔长按可拆）', 'Tap 🗑 to delete (hold 0.5s to erase builds)')
        : tr('点气泡 🗑 或按 Delete 删掉它（建房/画笔右键可拆）', 'Click 🗑 or press Del (right-click erases builds)');
    } else {
      g?.select(null);
      icoEl.innerHTML = ICONS.journal;
      msgEl.textContent = tr('左上角看 NPC 礼物 · 右上角换天气/拍照', 'Top-left: NPC gifts · Top-right: Weather & Photo');
    }
  };

  const triggerStepComplete = () => {
    if (completing) return;
    completing = true;
    barEl.classList.add('is-done');
    sound.playUiTap(880);
    ring1.classList.add('hidden');
    ring2.classList.add('hidden');
    completeTimer = window.setTimeout(() => {
      if (!active) return;
      if (stepIdx < 6) initStep(stepIdx + 1);
      else stopTour();
    }, 520);
  };

  const tick = () => {
    if (!active) return;
    const rig = o.getRig();
    const g = o.getGame();

    if (!completing) {
      if (stepIdx === 0) {
        placeRing(ring1, null);
        placeRing(ring2, null);
        if (Math.hypot(rig.target.x - baseX, rig.target.z - baseZ) > 1.1) {
          triggerStepComplete();
        }
      } else if (stepIdx === 1) {
        placeRing(ring1, null);
        placeRing(ring2, null);
        if (Math.abs(rig.dist - baseDist) > 1.8) {
          triggerStepComplete();
        }
      } else if (stepIdx === 2) {
        placeRing(ring1, null);
        placeRing(ring2, null);
        const dYaw = Math.abs(rig.yaw - baseYaw);
        const dPitch = Math.abs(rig.pitch - basePitch);
        if (dYaw > 0.07 || dPitch > 0.05) {
          triggerStepComplete();
        }
      } else if (stepIdx === 3) {
        // 未打开乔木工具前高亮「乔木」按钮；打开后取消高亮让玩家自由点地
        if (g && g.tool === 'select') {
          placeRing(ring1, ['.tool-tree']);
        } else {
          placeRing(ring1, null);
        }
        placeRing(ring2, null);
        if (g) {
          const added = g.entities.find((e) => e.attached && !baseEntIds.has(e.id));
          if (added) {
            trackedEnt = added;
            triggerStepComplete();
          }
        }
      } else if (stepIdx === 4) {
        const bubbleMoveVis = document.querySelector<HTMLElement>('.bubble:not(.hidden) .b-move');
        if (bubbleMoveVis) placeRing(ring1, ['.bubble .b-move']);
        else placeRing(ring1, isTouchNow() ? ['#mob-btn-move'] : ['.tool-select']);
        placeRing(ring2, null);
        if (trackedEnt && trackedEnt.attached) {
          if (Math.hypot(trackedEnt.state.x - trackedX, trackedEnt.state.z - trackedZ) > 0.45) {
            triggerStepComplete();
          }
        } else if (g?.selected) {
          trackedEnt = g.selected;
          trackedX = trackedEnt.state.x;
          trackedZ = trackedEnt.state.z;
        }
      } else if (stepIdx === 5) {
        const bubbleDelVis = document.querySelector<HTMLElement>('.bubble:not(.hidden) .b-del');
        if (bubbleDelVis) placeRing(ring1, ['.bubble .b-del']);
        else placeRing(ring1, isTouchNow() ? ['#mob-btn-delete'] : ['.tool-delete']);
        placeRing(ring2, null);
        if (g) {
          const curCount = g.entities.filter((e) => e.attached).length;
          if ((trackedEnt && !trackedEnt.attached) || curCount < baseEntCount) {
            triggerStepComplete();
          }
        }
      } else if (stepIdx === 6) {
        placeRing(ring1, ['#island-nameplate-btn']);
        placeRing(ring2, ['#btn-weather', '#btn-photo']);
      }
    }

    rafId = requestAnimationFrame(tick);
  };

  const startTour = () => {
    clearTimeout(completeTimer);
    cancelAnimationFrame(rafId);
    trackedEnt = null;
    active = true;
    liveRoot.classList.remove('hidden');
    initStep(0);
    rafId = requestAnimationFrame(tick);
  };

  skipStepBtn.addEventListener('click', () => {
    sound.playUiTap(560);
    if (stepIdx < 6) initStep(stepIdx + 1);
    else stopTour();
  });
  finishBtn.addEventListener('click', () => {
    sound.playUiTap(784);
    stopTour();
  });
  liveRoot.querySelector('#lg-close')?.addEventListener('click', () => {
    sound.playUiTap(500);
    stopTour();
  });

  const maybeShowFirstTime = () => {
    try {
      if (localStorage.getItem(SEEN_KEY) === '1') return;
    } catch {
      return;
    }
    startTour();
  };

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!modal.classList.contains('hidden')) closeGuide();
    }
  });

  return { open, startTour, maybeShowFirstTime };
}
