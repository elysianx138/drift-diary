import type { Quality } from '../render/post';

export const NEXT_SEED_KEY = 'moonlight-town:next-seed';
export const NEXT_SLOT_KEY = 'moonlight-town:next-slot';
export const NEXT_REVISION_KEY = 'moonlight-town:next-revision';
export const QUALITY_KEY = 'moonlight-town:quality:v1';

export interface BootConfig {
  isMobileDevice: boolean;
  quality: Quality;
  maxDpr: number;
  fresh: boolean;
  urlSeed: number | null;
  nextSeed: number | null;
  nextSlot: number | null;
  nextRevision: string | null | undefined;
  skipTitle: boolean;
  openSlotsOnStart: boolean;
}

export function resolveQuality(
  params: URLSearchParams,
  savedQuality: Quality | null,
  isMobileDevice: boolean,
): Quality {
  const q = params.get('q');
  if (q === 'low' || q === 'high' || q === 'ultra') return q;
  return savedQuality ?? (isMobileDevice ? 'low' : 'high');
}

export function maxDprForQuality(quality: Quality): number {
  return quality === 'low' ? 1.15 : quality === 'ultra' ? 2 : 1.5;
}

export function calcBasePixelRatio(
  quality: Quality,
  devicePixelRatio: number,
  width: number,
  height: number,
): number {
  const maxDpr = maxDprForQuality(quality);
  const raw = Math.min(devicePixelRatio || 1, maxDpr);
  const maxPixels = quality === 'ultra' ? 6_400_000 : quality === 'low' ? 1_250_000 : 3_600_000;
  const screenPixels = Math.max(1, width * height);
  const capByBudget = Math.sqrt(maxPixels / screenPixels);
  return Math.max(0.75, Math.min(raw, capByBudget));
}

export function resolveBootConfig(params: URLSearchParams): BootConfig {
  const isMobileDevice =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 720);

  let savedQuality: Quality | null = null;
  try {
    const qv = localStorage.getItem(QUALITY_KEY);
    if (qv === 'low' || qv === 'high' || qv === 'ultra') savedQuality = qv;
  } catch {
    // ignore storage-restricted contexts
  }

  const quality = resolveQuality(params, savedQuality, isMobileDevice);
  const maxDpr = maxDprForQuality(quality);
  const fresh = params.get('fresh') === '1';
  const urlSeed =
    params.get('seed') !== null && !Number.isNaN(Number(params.get('seed')))
      ? Math.floor(Number(params.get('seed')))
      : null;

  let nextSeed: number | null = null;
  let nextSlot: number | null = null;
  let nextRevision: string | null | undefined;
  try {
    const ns = sessionStorage.getItem(NEXT_SEED_KEY);
    if (ns !== null) {
      sessionStorage.removeItem(NEXT_SEED_KEY);
      if (!Number.isNaN(Number(ns))) nextSeed = Math.floor(Number(ns));
    }
    const slot = sessionStorage.getItem(NEXT_SLOT_KEY);
    if (slot !== null) {
      sessionStorage.removeItem(NEXT_SLOT_KEY);
      const parsed = Number(slot);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed < 3) nextSlot = parsed;
    }
    const revision = sessionStorage.getItem(NEXT_REVISION_KEY);
    if (revision !== null) {
      sessionStorage.removeItem(NEXT_REVISION_KEY);
      const parsed: unknown = JSON.parse(revision);
      if (parsed === null || typeof parsed === 'string') nextRevision = parsed;
    }
  } catch {
    // ignore storage-restricted contexts
  }

  const skipTitle = params.get('skipTitle') === '1' || !!params.get('view');
  const openSlotsOnStart = !skipTitle && params.get('openSlots') === '1';
  if (params.get('skipTitle') === '1' || params.get('openSlots') === '1') {
    params.delete('skipTitle');
    params.delete('openSlots');
    const qs = params.toString();
    history.replaceState(null, '', `${location.pathname}${qs ? '?' + qs : ''}${location.hash}`);
  }

  return {
    isMobileDevice,
    quality,
    maxDpr,
    fresh,
    urlSeed,
    nextSeed,
    nextSlot,
    nextRevision,
    skipTitle,
    openSlotsOnStart,
  };
}
