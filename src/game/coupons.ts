// ---------------------------------------------------------------------------
// 离线签名「一客一码」礼券校验（零后端、零性能开销、仅点击领取时执行一次）
//   格式：SNOW-XXXX-XX（冬天的第一场雪） / ISLE-XXXX-XX（我心中的浮岛）
//   字符表去掉易混淆的 0 / O / 1 / I，单活动支持 104 万枚互不相同的专属码。
// ---------------------------------------------------------------------------

import type { NameplateStyle } from './nameplateSkins';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars (no 0/O/1/I)
const SALT = 'FD-DRIFT-DIARY-ZHIMA-2026';

const PREFIX_TO_SKIN: Record<string, NameplateStyle> = {
  SNOW: 'event_snow',
  ISLE: 'event_star',
};

function sign2(prefix: string, body: string): string {
  const input = `${prefix}:${body}:${SALT}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // 二次混淆
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  const c1 = ALPHABET[(h >>> 0) % 32];
  const c2 = ALPHABET[(h >>> 5) % 32];
  return c1 + c2;
}

/** 校验离线签名礼券码，合法则返回对应限定画片 ID，否则返回 null */
export function verifyOfflineCoupon(raw: string): NameplateStyle | null {
  const norm = raw
    .trim()
    .toUpperCase()
    .replace(/[－—–_\s]+/g, '-');
  const m = /^(SNOW|ISLE)-([A-HJ-NP-Z2-9]{4})-([A-HJ-NP-Z2-9]{2})$/.exec(norm);
  if (!m) return null;
  const [, prefix, body, sig] = m;
  if (sign2(prefix, body) !== sig) return null;
  return PREFIX_TO_SKIN[prefix] ?? null;
}
