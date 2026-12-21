// ---------------------------------------------------------------------------
// 《浮岛记 · Drift Diary》透明实景环绕封面页 + 「我的浮岛」三卷多存档管理器
//   - 借鉴 Tiny Glade：背景为 100% 实时 3D 浮岛缓慢巡航，零遮挡、零黑屏
//   - 点击「登上浮岛」瞬间解锁 Web Audio 并奏响真实立式钢琴与竖琴序曲，丝滑推镜入岛
//   - 凡涉及「切换存档 / 开辟新浮岛 / 清空建筑 / 重塑新地形 / 重置」均收纳在三卷手账中，
//     彻底解放游戏内右上角罗盘菜单！
// ---------------------------------------------------------------------------

import { assetUrl } from '../core/assets';
import { sound } from '../core/audio';
import { IS_EN, setLangAndReload, tr } from '../core/i18n';
import { listSlotSummaries, type SlotSummary } from '../game/save';

export interface TitleShowInfo {
  islandTitle: string;
  islandMotto: string;
  dreamTitle?: string | null;
  dreamMotto?: string | null;
}

export interface TitleOptions {
  /** 点击主按钮进入当前岛屿（或梦境拜访岛） */
  onEnter: () => void;
  /** 从封面页打开海边漂流瓶弹窗 */
  onOpenBottle: () => void;
  /** 切换到指定存档槽并登岛（如果该槽为空，则以新种子开辟新浮岛） */
  onSelectSlot: (slot: number, isEmpty: boolean) => void;
  /** 清空指定存档槽上的全部建筑与道路（保留岛屿地形） */
  onClearSlot: (slot: number) => void;
  /** 将指定存档槽重置为初始带树林小岛（槽 1/2 可彻底清空恢复空卷） */
  onResetSlot: (slot: number) => void;
  /** 用全新随机种子重塑指定存档槽 */
  onNewSeedSlot: (slot: number) => void;
  /** 导出当前浏览器中的全部游戏本地进度备份 */
  onExportBackup?: () => void;
  /** 从备份 JSON 文件验证并恢复本地进度 */
  onImportBackup?: (raw: string) => void;
}

const SEASON_TAG: Record<string, string> = {
  spring: tr('春樱', 'Spring'),
  summer: tr('夏风', 'Summer'),
  autumn: tr('秋枫', 'Autumn'),
  winter: tr('冬雪', 'Winter'),
};

function fmtTime(ts: number): string {
  if (!ts) return tr('刚铺开', 'Just started');
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
}

export function setupTitleAndSlots(o: TitleOptions): {
  show(info: TitleShowInfo): void;
  hide(): void;
  openSlots(): void;
  closeSlots(): void;
  isVisible(): boolean;
} {
  const screen = document.getElementById('title-screen')!;
  const dreamTag = document.getElementById('ts-dream-tag');
  const subEl = document.getElementById('ts-sub');
  const enterBtn = document.getElementById('ts-btn-enter')!;
  const enterLabel = document.getElementById('ts-enter-label');
  const slotsBtn = document.getElementById('ts-btn-slots')!;
  const slotCountEl = document.getElementById('ts-slot-count');
  const bottleBtn = document.getElementById('ts-btn-bottle')!;
  const langToggleBtn = document.getElementById('ts-lang-toggle');
  if (langToggleBtn) {
    langToggleBtn.textContent = IS_EN ? '中文 / EN' : 'EN / 中文';
    langToggleBtn.addEventListener('click', () => {
      sound.playUiTap(560);
      setLangAndReload(IS_EN ? 'zh' : 'en', false);
    });
  }

  const slotsModal = document.getElementById('slots-modal')!;
  const closeSlotsBtn = document.getElementById('btn-close-slots');
  const slotsGrid = document.getElementById('slots-grid')!;
  const exportBackupBtn = document.getElementById('btn-export-backup');
  const importBackupBtn = document.getElementById('btn-import-backup');
  const importBackupInput = document.getElementById('input-import-backup') as HTMLInputElement | null;
  const backupNoteEl = document.getElementById('slots-backup-note');
  if (exportBackupBtn) exportBackupBtn.textContent = tr('导出本地备份', 'Export Backup');
  if (importBackupBtn) importBackupBtn.textContent = tr('恢复本地备份', 'Restore Backup');
  if (backupNoteEl) {
    backupNoteEl.textContent = tr(
      '备份为本机 JSON 文件，不会自动云同步；清理浏览器数据或换设备需手动重新导入，恢复会替换当前本地进度。',
      'Backups are local JSON files with no cloud sync. Re-import manually after clearing site data or switching devices; restoring replaces current local progress.',
    );
  }
  exportBackupBtn?.addEventListener('click', () => {
    sound.playUiTap(540);
    o.onExportBackup?.();
  });
  importBackupBtn?.addEventListener('click', () => {
    sound.playUiTap(540);
    importBackupInput?.click();
  });
  importBackupInput?.addEventListener('change', async () => {
    const file = importBackupInput.files?.[0];
    importBackupInput.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      o.onImportBackup?.(raw);
    } catch {
      o.onImportBackup?.('');
    }
  });

  // 修正封面 Logo 与加载页插画路径以兼容子路径与 file:// 部署
  const logoImg = screen.querySelector<HTMLImageElement>('.ts-logo-img');
  if (logoImg) logoImg.src = `${assetUrl('./ui/logo-drift-diary.png')}?v=3`;
  const loadingImg = document.querySelector<HTMLImageElement>('.loading-emblem img');
  if (loadingImg) loadingImg.src = assetUrl('./ui/emblem-drift.jpg');

  // 监听「我的浮岛 / 海边漂流瓶」弹窗显隐：弹窗打开时首页文字轻柔隐去，绝不重叠打架
  const bottleModal = document.getElementById('bottle-modal');
  const syncModalDim = () => {
    const anyOpen =
      !slotsModal.classList.contains('hidden') ||
      (bottleModal != null && !bottleModal.classList.contains('hidden'));
    screen.classList.toggle('is-modal-open', anyOpen);
  };
  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver(syncModalDim);
    mo.observe(slotsModal, { attributes: true, attributeFilter: ['class'] });
    if (bottleModal) mo.observe(bottleModal, { attributes: true, attributeFilter: ['class'] });
  }

  let visible = false;
  let armedAction: { slot: number; kind: 'clear' | 'reset' | 'new' } | null = null;

  const refreshSlotCount = () => {
    const list = listSlotSummaries();
    const used = Math.max(1, list.filter((s) => !s.empty).length);
    if (slotCountEl) slotCountEl.textContent = `${used}/${list.length}`;
  };

  const renderSlots = () => {
    const list: SlotSummary[] = listSlotSummaries();
    slotsGrid.innerHTML = '';

    for (const s of list) {
      const card = document.createElement('div');
      card.className = `slot-card${s.active ? ' is-active' : ''}${s.empty ? ' is-empty' : ''}`;
      const artUrl = s.empty
        ? assetUrl('./ui/slot-empty.jpg')
        : s.thumb || assetUrl(s.season === 'winter' ? './ui/event-snow-banner.jpg' : './ui/card-sakura.jpg');

      const isArmed = (kind: 'clear' | 'reset' | 'new') =>
        armedAction && armedAction.slot === s.slot && armedAction.kind === kind;

      if (s.unavailable) {
        card.innerHTML = `<div class="slot-body"><h4>${tr(`第 ${s.slot + 1} 卷暂不可用`, `Slot ${s.slot + 1} unavailable`)}</h4><p class="slot-motto">${tr('存档无法读取，或已在其他页面更改。原数据已保留，请检查浏览器存储并重新打开游戏。', 'The save cannot be read or was changed in another tab. Its data is preserved. Check browser storage and reopen the game.')}</p></div>`;
      } else if (s.empty) {
        card.innerHTML = `
          <div class="slot-cover">
            <img src="${artUrl}" alt="${tr('空白浮岛', 'Uncharted Island')}" />
            <span class="slot-vol">${tr(`第 ${s.slot + 1} 卷`, `Vol. ${s.slot + 1}`)}</span>
          </div>
          <div class="slot-body">
            <h4>${IS_EN ? `Island Journal · Vol. ${s.slot + 1}` : escapeHtml(s.title)}</h4>
            <p class="slot-motto">${IS_EN ? 'An uncharted blue bay waiting for a new story.' : escapeHtml(s.motto)}</p>
            <div class="slot-actions">
              <button class="mt-btn primary slot-enter-btn" type="button">${tr('开辟新浮岛', 'Start New Island')}</button>
            </div>
          </div>
        `;
        card.querySelector('.slot-enter-btn')?.addEventListener('click', () => {
          sound.playWelcomeChord();
          closeSlots();
          hide();
          o.onSelectSlot(s.slot, true);
        });
      } else {
        const sTag = SEASON_TAG[s.season] ?? tr('夏风', 'Summer');
        card.innerHTML = `
          <div class="slot-cover">
            <img src="${artUrl}" alt="${escapeHtml(s.title)}" />
            <span class="slot-vol">${tr(`第 ${s.slot + 1} 卷 · ${sTag}`, `Vol. ${s.slot + 1} · ${sTag}`)}</span>
            ${s.active ? `<span class="slot-now-badge">${tr('当前停留', 'Current')}</span>` : ''}
          </div>
          <div class="slot-body">
            <h4>${escapeHtml(s.title)}</h4>
            <p class="slot-motto">“${escapeHtml(s.motto)}”</p>
            <div class="slot-meta">
              <span>${tr(`小屋 ${s.houses} 座`, `${s.houses} Houses`)}</span>
              <span>${tr(`保存于 ${fmtTime(s.updatedAt)}`, `Saved ${fmtTime(s.updatedAt)}`)}</span>
            </div>
            <div class="slot-actions">
              <button class="mt-btn primary slot-enter-btn" type="button">${s.active ? tr('登上此岛', 'Enter Island') : tr('切换登岛', 'Switch Island')}</button>
              <div class="slot-mini-row">
                <button class="slot-mini${isArmed('clear') ? ' danger' : ''}" data-act="clear" type="button">${isArmed('clear') ? tr('确认清空', 'Confirm?') : tr('清空建筑', 'Clear')}</button>
                <button class="slot-mini${isArmed('new') ? ' danger' : ''}" data-act="new" type="button">${isArmed('new') ? tr('确认换岛', 'Confirm?') : tr('重塑地形', 'Reshape')}</button>
                <button class="slot-mini${isArmed('reset') ? ' danger' : ''}" data-act="reset" type="button">${isArmed('reset') ? tr('确认重置', 'Confirm?') : s.slot === 0 ? tr('重置初始', 'Reset') : tr('删除此卷', 'Delete')}</button>
              </div>
            </div>
          </div>
        `;

        card.querySelector('.slot-enter-btn')?.addEventListener('click', () => {
          sound.playWelcomeChord();
          closeSlots();
          hide();
          o.onSelectSlot(s.slot, false);
        });

        card.querySelectorAll<HTMLButtonElement>('.slot-mini').forEach((btn) => {
          btn.addEventListener('click', () => {
            const kind = btn.dataset.act as 'clear' | 'reset' | 'new';
            if (!isArmed(kind)) {
              sound.playUiTap(500);
              armedAction = { slot: s.slot, kind };
              renderSlots();
              return;
            }
            armedAction = null;
            sound.playPageFlip();
            if (kind === 'clear') {
              o.onClearSlot(s.slot);
              closeSlots();
              hide();
            } else if (kind === 'new') {
              o.onNewSeedSlot(s.slot);
            } else {
              o.onResetSlot(s.slot);
              renderSlots();
              refreshSlotCount();
            }
          });
        });
      }

      slotsGrid.appendChild(card);
    }
  };

  const openSlots = () => {
    armedAction = null;
    sound.playPageFlip();
    renderSlots();
    slotsModal.classList.remove('hidden');
  };

  const closeSlots = () => {
    armedAction = null;
    if (!slotsModal.classList.contains('hidden')) {
      sound.playPageFlip();
      slotsModal.classList.add('hidden');
    }
  };

  const show = (info: TitleShowInfo) => {
    visible = true;
    refreshSlotCount();
    const isDream = !!info.dreamTitle;
    if (dreamTag) dreamTag.classList.toggle('hidden', !isDream);
    if (subEl) {
      const raw = isDream ? `${info.dreamTitle}` : `${info.islandTitle}`;
      subEl.textContent =
        IS_EN && (!raw || raw === '浮岛记 · 第一座浮岛' || raw === '浮岛记')
          ? 'Drift Diary · My Island'
          : raw;
    }
    if (enterLabel) {
      if (isDream) {
        enterLabel.textContent = tr('立即登岛观光', 'Visit Island');
      } else {
        const hasAnySave = listSlotSummaries().some((s) => !s.empty);
        enterLabel.textContent = hasAnySave
          ? tr('继续我的浮岛', 'Continue Island')
          : tr('开启浮岛慢生活', 'Start New Island');
      }
    }
    screen.classList.remove('hidden');
    requestAnimationFrame(() => screen.classList.add('is-shown'));
  };

  const hide = () => {
    visible = false;
    screen.classList.remove('is-shown');
    window.setTimeout(() => {
      if (!visible) screen.classList.add('hidden');
    }, 480);
  };

  enterBtn.addEventListener('click', () => {
    sound.playWelcomeChord();
    hide();
    o.onEnter();
  });

  slotsBtn.addEventListener('click', () => {
    openSlots();
  });

  bottleBtn.addEventListener('click', () => {
    sound.playUiTap(550);
    o.onOpenBottle();
  });

  closeSlotsBtn?.addEventListener('click', closeSlots);
  slotsModal.addEventListener('click', (e) => {
    if (e.target === slotsModal) closeSlots();
  });

  return {
    show,
    hide,
    openSlots,
    closeSlots,
    isVisible: () => visible,
  };
}
