#!/usr/bin/env node
// ---------------------------------------------------------------------------
// 《浮岛记》本地离线一客一码批量生成器（零依赖，Node 18+ 直接运行）
//
// 用法：
//   node scripts/gen-codes.mjs snow 50
//   node scripts/gen-codes.mjs isle 50
//   node scripts/gen-codes.mjs snow 100 --out snow-codes.txt
// ---------------------------------------------------------------------------

import { randomInt } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SALT = 'FD-DRIFT-DIARY-ZHIMA-2026';

function sign2(prefix, body) {
  const input = `${prefix}:${body}:${SALT}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return ALPHABET[(h >>> 0) % 32] + ALPHABET[(h >>> 5) % 32];
}

function makeBody() {
  let s = '';
  for (let i = 0; i < 4; i++) s += ALPHABET[randomInt(0, ALPHABET.length)];
  return s;
}

const args = process.argv.slice(2);
const kindArg = (args[0] || 'snow').toLowerCase();
const count = Math.max(1, Math.min(5000, Number(args[1] || 20)));
const outIdx = args.indexOf('--out');
const outPath = outIdx >= 0 ? args[outIdx + 1] : null;

const prefix = kindArg === 'isle' || kindArg === 'star' || kindArg === 'island' ? 'ISLE' : 'SNOW';

const set = new Set();
while (set.size < count) {
  const body = makeBody();
  set.add(`${prefix}-${body}-${sign2(prefix, body)}`);
}

const list = [...set];
if (outPath) {
  writeFileSync(outPath, list.join('\n') + '\n', 'utf8');
  console.log(`已生成 ${list.length} 枚 ${prefix} 专属礼券码 -> ${outPath}`);
} else {
  console.log(`# ${prefix} 专属礼券码（共 ${list.length} 枚，每枚互不相同）：`);
  for (const code of list) console.log(code);
}
