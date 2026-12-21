// ---------------------------------------------------------------------------
// 《浮岛记 · Drift Diary》首次启动隐私保护指引弹窗
//   - 符合 TapTap / 安卓应用商店合规要求：明示告知本地存储目的、方式与范围
//   - 本游戏为 100% 纯前端单机应用，无后端服务器、无第三方信息采集 SDK
// ---------------------------------------------------------------------------

import { sound } from '../core/audio';
import { tr } from '../core/i18n';

const PRIVACY_AGREED_KEY = 'drift-diary:privacy-agreed:v1';
const TAPTAP_PRIVACY_URL = 'https://www.taptap.cn/app/1092924/common-privacy';

export function hasAgreedPrivacy(): boolean {
  try {
    return localStorage.getItem(PRIVACY_AGREED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * 若玩家尚未确认过《隐私保护指引》，则在顶层弹出温和的确认框。
 * 点击「同意并继续」后写入本地标记；点击「暂不同意」则给出温和提示并不写入任何存储。
 */
export function ensurePrivacyConsent(): void {
  if (hasAgreedPrivacy()) return;
  if (document.getElementById('privacy-consent-modal')) return;

  const backdrop = document.createElement('div');
  backdrop.id = 'privacy-consent-modal';
  backdrop.className = 'mt-modal-backdrop privacy-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'privacy-modal-title');

  backdrop.innerHTML = `
    <div class="mt-modal privacy-modal">
      <div class="mt-modal-head">
        <h3 id="privacy-modal-title">${tr('隐私保护指引', 'Privacy Notice')}</h3>
      </div>
      <div class="privacy-body">
        <p>${tr(
          '欢迎来到《浮岛记 · Drift Diary》！在您开始体验前，请先阅读并确认我们的本地数据与隐私说明：',
          'Welcome to Drift Diary! Before you begin, please review how your local data is handled:'
        )}</p>
        <ul>
          <li>${tr(
            '<strong>纯单机零上传</strong>：本游戏为纯本地运行应用，无后端服务器，不接入任何第三方广告、统计或信息采集 SDK。',
            '<strong>Offline &amp; Private</strong>: Drift Diary runs entirely locally with no backend server and no third-party analytics or ad SDKs.'
          )}</li>
          <li>${tr(
            '<strong>本地存档与名片</strong>：您在游戏内填写的「小岛名字」「今日独白」及建造存档仅保存在您当前设备的本地存储中，用于本地记录与分享码导出，绝不会收集或上传您的真实姓名、手机号等个人隐私信息。',
            '<strong>Local Storage Only</strong>: Any island name, notes, and builds you create are saved strictly on your device for your own save slots and share codes, and are never uploaded.'
          )}</li>
        </ul>
        <p class="privacy-link-row">
          ${tr('您可随时查阅完整版', 'You can read the full')}&nbsp;
          <a href="${TAPTAP_PRIVACY_URL}" target="_blank" rel="noopener noreferrer">${tr('《浮岛记隐私政策》', 'Privacy Policy')}</a>
        </p>
        <p class="privacy-decline-tip hidden" id="privacy-decline-tip">
          ${tr('需同意《隐私保护指引》后方可保存小岛进度并体验完整内容。', 'Please agree to the Privacy Notice to save your island and continue.')}
        </p>
      </div>
      <div class="mt-modal-actions privacy-actions">
        <button id="btn-privacy-decline" class="mt-btn" type="button">${tr('暂不同意', 'Decline')}</button>
        <button id="btn-privacy-agree" class="mt-btn primary" type="button">${tr('同意并进入小岛', 'Agree & Enter')}</button>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const agreeBtn = document.getElementById('btn-privacy-agree');
  const declineBtn = document.getElementById('btn-privacy-decline');
  const declineTip = document.getElementById('privacy-decline-tip');

  agreeBtn?.addEventListener('click', () => {
    try {
      localStorage.setItem(PRIVACY_AGREED_KEY, '1');
    } catch {
      // 忽略无存储权限环境
    }
    sound.playUiTap(620);
    backdrop.remove();
  });

  declineBtn?.addEventListener('click', () => {
    sound.playUiTap(420);
    declineTip?.classList.remove('hidden');
  });
}
