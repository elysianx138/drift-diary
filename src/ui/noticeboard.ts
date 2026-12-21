import { sound } from '../core/audio';
import { assetUrl } from '../core/assets';
import { tr } from '../core/i18n';
import {
  extractXhsUrl,
  FEEDBACK_CONFIG,
  NOTICE_ITEMS,
  SOCIAL_LINKS,
  submitToWeb3Forms,
  type NoticeCategory,
  type NoticeItem,
} from '../game/notices';
import { readUnlockedSkins, unlockEventRewardBySkinId } from './nameplate';

// ---------------------------------------------------------------------------
// 《浮岛公告板》：大画幅左右分栏手账杂志风活动与更新详情中心
//   - 左栏：「主题活动」|「浮岛手记」双分类目录
//   - 右栏：活动奖励实图展柜 / 参与步骤 / 致岛主的一封信 / 版本更新手记 / 意见反馈信箱
// ---------------------------------------------------------------------------

export interface NoticeboardOpts {
  onApplyWinter(): void;
  onOpenRedeem(): void;
  onOpenBottle(): void;
  onEventUnlocked?(): void;
  getIslandTitle?(): string;
  toast(msg: string): void;
}

export interface NoticeboardHandle {
  open(noticeId?: string): void;
  close(): void;
}

export function setupNoticeboard(opts: NoticeboardOpts): NoticeboardHandle {
  const modal = document.createElement('div');
  modal.id = 'noticeboard-modal';
  modal.className = 'mt-modal-backdrop hidden';
  modal.innerHTML = `
    <div class="nb-dialog" role="dialog" aria-label="${tr('浮岛公告板', 'Island Bulletin')}">
      <div class="nb-head">
        <div class="nb-brand">
          <h3>${tr('浮岛公告板', 'Island Bulletin')}</h3>
        </div>
        <div class="nb-cat-tabs" role="tablist">
          <button class="nb-cat-btn active" data-cat="events" type="button" role="tab">${tr('主题活动', 'Events')}</button>
          <button class="nb-cat-btn" data-cat="notes" type="button" role="tab">${tr('浮岛手记', 'Notes')}</button>
        </div>
        <button class="mt-modal-close" id="btn-close-nb" type="button" aria-label="${tr('关闭', 'Close')}">✕</button>
      </div>
      <div class="nb-body">
        <aside class="nb-sidebar" id="nb-sidebar"></aside>
        <main class="nb-detail" id="nb-detail"></main>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const sidebar = modal.querySelector('#nb-sidebar') as HTMLElement;
  const detail = modal.querySelector('#nb-detail') as HTMLElement;
  const catBtns = [...modal.querySelectorAll<HTMLButtonElement>('.nb-cat-btn')];

  let activeCat: NoticeCategory = 'events';
  let activeId: string = NOTICE_ITEMS[0].id;
  let feedbackTag = tr('体验建议', 'Suggestion');

  const copyText = async (text: string, okMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      sound.playUiTap(659.25);
      opts.toast(okMsg);
    } catch {
      opts.toast(text);
    }
  };

  const renderSidebar = () => {
    catBtns.forEach((b) => b.classList.toggle('active', b.dataset.cat === activeCat));
    const list = NOTICE_ITEMS.filter((n) => n.category === activeCat);
    if (!list.some((n) => n.id === activeId) && list[0]) {
      activeId = list[0].id;
    }
    sidebar.innerHTML = '';
    for (const item of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `nb-nav-item${item.id === activeId ? ' active' : ''}`;
      btn.innerHTML = `
        <span class="nb-nav-title">${item.shortTitle}</span>
        <span class="nb-nav-pill tone-${item.pillTone ?? 'soft'}">${item.pill}</span>
      `;
      btn.addEventListener('click', () => {
        sound.playDrawerClick(false);
        activeId = item.id;
        renderSidebar();
        renderDetail();
      });
      sidebar.appendChild(btn);
    }
  };

  const bindActionButtons = (item: NoticeItem) => {
    detail.querySelectorAll<HTMLButtonElement>('[data-nb-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const actId = btn.dataset.nbAct;
        const payload = btn.dataset.nbPayload ?? '';
        if (actId === 'winter') {
          sound.playUiTap(587.33);
          close();
          opts.onApplyWinter();
        } else if (actId === 'redeem') {
          sound.playPageFlip();
          close();
          opts.onOpenRedeem();
        } else if (actId === 'open_bottle') {
          sound.playPageFlip();
          close();
          opts.onOpenBottle();
        } else if (actId === 'copy_tag') {
          void copyText(payload, tr(`已复制话题：${payload}`, `Copied hashtags: ${payload}`));
        }
      });
    });
    void item;
  };

  const renderDetail = () => {
    const item = NOTICE_ITEMS.find((n) => n.id === activeId) ?? NOTICE_ITEMS[0];
    detail.scrollTop = 0;

    const bannerHtml = `
      <div class="nb-banner">
        <img src="${assetUrl(item.banner)}" alt="${item.title}" decoding="async" />
        <div class="nb-banner-scrim" aria-hidden="true"></div>
        <div class="nb-banner-meta">
          <span class="nb-pill-lg tone-${item.pillTone ?? 'soft'}">${item.pill}</span>
          ${item.period ? `<span class="nb-period">${item.period}</span>` : ''}
        </div>
        <h4 class="nb-banner-title">${item.title}</h4>
      </div>
    `;

    if (item.kind === 'letter') {
      const paras = (item.paragraphs ?? []).map((p) => `<p>${p}</p>`).join('');
      const socialsHtml = SOCIAL_LINKS.length
        ? `
          <div class="nb-social-row">
            <span class="nb-social-lbl">${tr('找到我们', 'Find Us')}</span>
            <div class="nb-social-links">
              ${SOCIAL_LINKS.map(
                (s) =>
                  `<a class="nb-social-pill" href="${s.url}" target="${s.url.startsWith('mailto:') ? '_self' : '_blank'}" rel="noopener noreferrer">${s.label} ↗</a>`,
              ).join('')}
            </div>
          </div>
        `
        : '';
      detail.innerHTML = `
        ${bannerHtml}
        <article class="nb-letter-paper">
          <div class="nb-letter-body">${paras}</div>
          <div class="nb-letter-foot">
            <span class="nb-letter-avatar"><img src="${assetUrl('./ui/cat-mascot.jpg')}?v=3" alt="${tr('芝麻', 'Sesame')}" /></span>
            <span class="nb-letter-sign">${item.signOff ?? tr('—— 报童芝麻 敬上', '— Sesame the Paperboy')}</span>
          </div>
          ${socialsHtml}
        </article>
      `;
      return;
    }

    if (item.kind === 'changelog') {
      const logsHtml = (item.changelogs ?? [])
        .map(
          (log) => `
          <section class="nb-log-card">
            <div class="nb-log-head">
              <span class="nb-log-ver">${log.version}</span>
              <strong class="nb-log-title">${log.title}</strong>
              <span class="nb-log-date">${log.date}</span>
            </div>
            <ul class="nb-log-list">
              ${log.items.map((li) => `<li>${li}</li>`).join('')}
            </ul>
          </section>
        `,
        )
        .join('');
      detail.innerHTML = `${bannerHtml}<div class="nb-log-stack">${logsHtml}</div>`;
      return;
    }

    if (item.kind === 'feedback') {
      const tags = [
        tr('体验建议', 'Suggestion'),
        tr('Bug 反馈', 'Bug Report'),
        tr('想要新建筑', 'New Prop Idea'),
        tr('社区共创', 'Co-Creation'),
      ];
      const hasKey = !!FEEDBACK_CONFIG.web3formsKey.trim();
      const hasEmail = !!FEEDBACK_CONFIG.email.trim();
      const hasForm = !!FEEDBACK_CONFIG.formUrl.trim();
      detail.innerHTML = `
        ${bannerHtml}
        <div class="nb-feedback-box">
          <p class="nb-summary">${item.summary}</p>
          <div class="nb-fb-tags" id="nb-fb-tags">
            ${tags
              .map(
                (t) =>
                  `<button type="button" class="nb-fb-tag${t === feedbackTag ? ' active' : ''}" data-tag="${t}">${t}</button>`,
              )
              .join('')}
          </div>
          <textarea id="nb-fb-text" class="nb-fb-textarea" rows="4" maxlength="400" placeholder="${tr('说说你的想法…', 'Share your thoughts, ideas, or bug notes…')}"></textarea>
          <input id="nb-fb-contact" class="nb-fb-input" type="text" maxlength="60" placeholder="${tr('称呼或社交账号（选填）', 'Your name, X handle, or itch.io username (optional)')}" />
          <div class="nb-actions">
            ${hasKey ? `<button type="button" class="mt-btn primary" id="nb-fb-send">${tr('直接寄给芝麻', 'Send to Sesame')}</button>` : ''}
            <button type="button" class="mt-btn${hasKey ? '' : ' primary'}" id="nb-fb-copy">${tr('复制内容', 'Copy Text')}</button>
            ${hasEmail && !hasKey ? `<button type="button" class="mt-btn" id="nb-fb-mail">${tr('发邮件', 'Email')}</button>` : ''}
            ${hasForm ? `<button type="button" class="mt-btn" id="nb-fb-form">${tr('打开问卷', 'Open Form')}</button>` : ''}
          </div>
          <div id="nb-fb-status" class="nb-fb-status hidden" role="status" aria-live="polite"></div>
          <p class="nb-fb-hint">${FEEDBACK_CONFIG.channelHint}</p>
        </div>
      `;
      const tagRow = detail.querySelector('#nb-fb-tags');
      tagRow?.querySelectorAll<HTMLButtonElement>('.nb-fb-tag').forEach((b) => {
        b.addEventListener('click', () => {
          sound.playUiTap(560);
          feedbackTag = b.dataset.tag || tags[0];
          tagRow.querySelectorAll('.nb-fb-tag').forEach((x) => x.classList.toggle('active', x === b));
        });
      });
      const buildFeedbackBody = () => {
        const text = (detail.querySelector('#nb-fb-text') as HTMLTextAreaElement | null)?.value.trim() ?? '';
        const contact = (detail.querySelector('#nb-fb-contact') as HTMLInputElement | null)?.value.trim() ?? '';
        if (!text) {
          sound.playBlocked();
          opts.toast(tr('先写几句想对芝麻说的话吧~', 'Write a quick note for Sesame first!'));
          return null;
        }
        return `[Drift Diary · ${feedbackTag}]\n${text}${contact ? `\n\nFrom: ${contact}` : ''}`;
      };
      const sendBtn = detail.querySelector('#nb-fb-send') as HTMLButtonElement | null;
      const statusEl = detail.querySelector('#nb-fb-status') as HTMLElement | null;
      const showStatus = (msg: string, tone: 'ok' | 'warn') => {
        if (!statusEl) return;
        statusEl.textContent = msg;
        statusEl.className = `nb-fb-status tone-${tone}`;
      };
      sendBtn?.addEventListener('click', async () => {
        const body = buildFeedbackBody();
        if (!body) return;
        sendBtn.disabled = true;
        sendBtn.textContent = tr('寄出中…', 'Sending…');
        if (statusEl) statusEl.className = 'nb-fb-status hidden';
        const ok = await submitToWeb3Forms(`Drift Diary Feedback · ${feedbackTag}`, {
          Category: feedbackTag,
          Message: body,
          Island: opts.getIslandTitle?.() ?? 'Drift Diary',
        });
        sendBtn.disabled = false;
        if (ok) {
          sound.playUnlockFanfare();
          const ta = detail.querySelector('#nb-fb-text') as HTMLTextAreaElement | null;
          if (ta) ta.value = '';
          sendBtn.textContent = tr('已寄出 ✓', 'Sent ✓');
          showStatus(
            tr(
              '发送成功！芝麻已经把你的信送进制作人邮箱啦，谢谢你~',
              "Delivered! Sesame dropped your note right into the dev's inbox. Thank you!",
            ),
            'ok',
          );
          opts.toast(tr('发送成功，芝麻收到你的来信啦~', 'Sent! Sesame got your note.'));
          window.setTimeout(() => {
            if (sendBtn.isConnected) sendBtn.textContent = tr('直接寄给芝麻', 'Send to Sesame');
          }, 2600);
        } else {
          sendBtn.textContent = tr('直接寄给芝麻', 'Send to Sesame');
          showStatus(
            tr(
              '刚才网络有点慢，已帮你复制好内容，也可以发 X / 小红书 @官方~',
              'Network hiccup — we copied your note to clipboard so you can also reach us on X or itch.io.',
            ),
            'warn',
          );
          void copyText(body, tr('网络有点慢，已帮你复制好内容~', 'Copied to clipboard!'));
        }
      });
      detail.querySelector('#nb-fb-copy')?.addEventListener('click', () => {
        const body = buildFeedbackBody();
        if (body) void copyText(body, tr('已复制反馈内容，可直接发送给作者~', 'Feedback copied to clipboard!'));
      });
      detail.querySelector('#nb-fb-mail')?.addEventListener('click', () => {
        const body = buildFeedbackBody();
        if (!body || !FEEDBACK_CONFIG.email) return;
        const subject = encodeURIComponent(`浮岛记反馈 · ${feedbackTag}`);
        window.location.href = `mailto:${FEEDBACK_CONFIG.email}?subject=${subject}&body=${encodeURIComponent(body)}`;
      });
      detail.querySelector('#nb-fb-form')?.addEventListener('click', () => {
        if (FEEDBACK_CONFIG.formUrl) window.open(FEEDBACK_CONFIG.formUrl, '_blank', 'noopener');
      });
      return;
    }

    // 默认：主题活动 / 社区共创详情页
    const rewardsHtml = item.rewards?.length
      ? `
        <div class="nb-sec">
          <div class="nb-sec-head">${item.kind === 'cocreate' ? tr('征集方向与画风参考', 'Themes & Art Style') : tr('活动限定收藏预览', 'Event Rewards Preview')}</div>
          <div class="nb-reward-grid">
            ${item.rewards
              .map(
                (r) => `
              <div class="nb-reward-card">
                <div class="nb-rw-thumb"><img src="${assetUrl(r.image)}" alt="${r.label}" loading="lazy" decoding="async" /></div>
                <strong>${r.label}</strong>
                <span>${r.sub}</span>
              </div>
            `,
              )
              .join('')}
          </div>
        </div>
      `
      : '';

    const stepsHtml = item.steps?.length
      ? `
        <div class="nb-sec">
          <div class="nb-sec-head">${item.kind === 'cocreate' ? tr('共创参与方式', 'How to Submit') : tr('参与步骤', 'How to Join')}</div>
          <ol class="nb-step-list">
            ${item.steps
              .map(
                (s, idx) => `
              <li>
                <span class="nb-step-num">${idx + 1}</span>
                <div>
                  <strong>${s.title}</strong>
                  <p>${s.desc}</p>
                </div>
              </li>
            `,
              )
              .join('')}
          </ol>
        </div>
      `
      : '';

    const actsHtml = item.actions?.length
      ? `
        <div class="nb-actions">
          ${item.actions
            .map(
              (a) =>
                `<button type="button" class="mt-btn${a.primary ? ' primary' : ''}" data-nb-act="${a.id}" data-nb-payload="${a.payload ?? ''}">${a.label}</button>`,
            )
            .join('')}
        </div>
      `
      : '';

    const unlockedSet = readUnlockedSkins();
    const alreadyUnlocked = !!(item.unlockSkinId && unlockedSet.has(item.unlockSkinId));
    const checkinHtml = item.unlockSkinId
      ? alreadyUnlocked
        ? `
          <div class="nb-checkin-box is-done">
            <div class="nb-ci-done-text">
              <strong>${tr('已珍藏本期限定收藏', 'Event Rewards Unlocked')}</strong>
              <span>${tr('画片、限定邮票与限定奇观均已入库，可随时在手账与地标栏佩戴摆放。', 'Your card art, stamp, and seasonal landmark are ready in your Journal & Landmarks.')}</span>
            </div>
            <button type="button" class="mt-btn primary" data-nb-act="redeem">${tr('去手账查看', 'Open Journal')}</button>
          </div>
        `
        : `
          <div class="nb-checkin-box">
            <div class="nb-sec-head">${tr('提交打卡链接 · 立即领奖', 'Submit Post Link · Instant Unlock')}</div>
            <div class="nb-ci-row">
              <input id="nb-xhs-input" type="text" maxlength="360" placeholder="${tr('粘贴小红书 / X / Bluesky / itch.io 分享链接', 'Paste your X, Bluesky, Reddit, itch.io, or Instagram post URL')}" />
              <button type="button" class="mt-btn primary" id="nb-xhs-submit">${tr('提交并领取', 'Claim')}</button>
            </div>
          </div>
        `
      : '';

    detail.innerHTML = `
      ${bannerHtml}
      <p class="nb-summary">${item.summary}</p>
      ${rewardsHtml}
      ${stepsHtml}
      ${checkinHtml}
      ${actsHtml}
    `;
    bindActionButtons(item);

    const xhsSubmit = detail.querySelector('#nb-xhs-submit') as HTMLButtonElement | null;
    if (xhsSubmit && item.unlockSkinId) {
      const targetSkin = item.unlockSkinId;
      xhsSubmit.addEventListener('click', () => {
        const input = detail.querySelector('#nb-xhs-input') as HTMLInputElement | null;
        const url = extractXhsUrl(input?.value ?? '');
        if (!url) {
          sound.playBlocked();
          opts.toast(
            tr(
              '请粘贴小红书、X、Bluesky、Reddit 或 itch.io 的分享链接~',
              'Please paste a valid post link from X, Bluesky, Reddit, Instagram, TikTok, or itch.io.',
            ),
          );
          return;
        }
        const res = unlockEventRewardBySkinId(targetSkin);
        if (res.ok && res.skin) {
          sound.playUnlockFanfare();
          opts.onEventUnlocked?.();
          opts.toast(
            tr(
              `打卡成功！已为你解锁「${res.skin.name}」与限定收藏~`,
              `Unlocked! "${res.skin.name}" and event collectibles are now yours.`,
            ),
          );
          renderDetail();
        }
      });
    }
  };

  const open = (noticeId?: string) => {
    if (noticeId) {
      const found = NOTICE_ITEMS.find((n) => n.id === noticeId);
      if (found) {
        activeCat = found.category;
        activeId = found.id;
      }
    }
    renderSidebar();
    renderDetail();
    modal.classList.remove('hidden');
    sound.playPageFlip();
  };

  const close = () => {
    if (!modal.classList.contains('hidden')) {
      sound.playPageFlip();
      modal.classList.add('hidden');
    }
  };

  catBtns.forEach((b) => {
    b.addEventListener('click', () => {
      sound.playPageFlip();
      activeCat = (b.dataset.cat as NoticeCategory) || 'events';
      renderSidebar();
      renderDetail();
    });
  });

  modal.querySelector('#btn-close-nb')?.addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  return { open, close };
}
