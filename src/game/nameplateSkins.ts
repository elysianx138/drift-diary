/**
 * Pure domain persistence for unlocked island nameplate skins.
 * Kept in `src/game/` so gameplay/coupon logic never depends upward on `src/ui/`.
 */

export type NameplateStyle = 'live' | 'sakura_sea' | 'warm_wood' | 'event_snow' | 'event_star';

export const UNLOCKED_SKINS_KEY = 'moonlight-town:unlocked-skins:v1';

export function readUnlockedSkins(storage?: Pick<Storage, 'getItem'>): Set<string> {
  try {
    const store = storage ?? globalThis.localStorage;
    if (!store) return new Set();
    const raw = store.getItem(UNLOCKED_SKINS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function saveUnlockedSkins(set: Set<string>, storage?: Pick<Storage, 'setItem'>): void {
  try {
    const store = storage ?? globalThis.localStorage;
    if (!store) return;
    store.setItem(UNLOCKED_SKINS_KEY, JSON.stringify([...set]));
  } catch {
    // ignore storage quota/privacy failures
  }
}
