import type { SaveData } from './saveSchema';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const cell = (value: unknown): value is number => {
  if (!finite(value) || !Number.isSafeInteger(value) || value < 0 || value >= 3 * 65536 * 65536 * 4) return false;
  const sub = value % 4;
  const packed = (value - sub) / 4;
  const kind = Math.floor(packed / (65536 * 65536));
  if ((kind === 0 && sub !== 0) || (kind === 1 && sub > 2) || (kind === 2 && sub > 1)) return false;
  // Do not generate distant chunks during validation or reject valid far-away islands.
  // Some syntactically valid IDs may not correspond to generated vertices; see #3.
  return true;
};
const oneOf = (values: readonly string[]) => (value: unknown): boolean => typeof value === 'string' && values.includes(value);
const pairList = (value: unknown, check: (value: unknown) => boolean): boolean =>
  Array.isArray(value) && value.every((pair: unknown) =>
    Array.isArray(pair) && pair.length === 2 && cell(pair[0]) && check(pair[1]));
const optionalPairs = (value: unknown, check: (value: unknown) => boolean): boolean =>
  value === undefined || pairList(value, check);

/** Reject malformed nested data as a whole so an unreadable save is never silently overwritten. */
export function parseSave(raw: string): SaveData | null {
  try {
    const d = JSON.parse(raw) as Partial<SaveData> | null;
    if (!d || typeof d !== 'object' || d.version !== 1 || !finite(d.islandSeed)) return null;
    if ([d.preset, d.title, d.motto].some((value) => value !== undefined && typeof value !== 'string') ||
        (d.season !== undefined && !oneOf(['spring', 'summer', 'autumn', 'winter'])(d.season)) ||
        (d.weather !== undefined && !oneOf(['clear', 'rain', 'petals', 'leaves', 'snow'])(d.weather))) return null;
    if (!Array.isArray(d.landAdd) || !d.landAdd.every(cell) ||
        !Array.isArray(d.landRemove) || !d.landRemove.every(cell)) return null;
    if (!pairList(d.blocks, (stack) => Array.isArray(stack) && stack.every((color: unknown) =>
          finite(color) && Number.isInteger(color) && color >= 0 && color <= 9)) ||
        !pairList(d.roads, oneOf(['dirt', 'stone', 'brick', 'garden', 'modern', 'wood', 'rail'])) ||
        !optionalPairs(d.landElev, finite) ||
        !optionalPairs(d.landSurf, oneOf(['grass', 'sand', 'rock'])) ||
        !optionalPairs(d.landWater, oneOf(['lake', 'canal', 'onsen'])) ||
        !optionalPairs(d.landMeadow, oneOf(['lavender', 'sunflower', 'muhly', 'tulip', 'daisy']))) return null;
    if (!Array.isArray(d.entities) || !d.entities.every((entity) =>
      entity !== null && typeof entity === 'object' &&
      oneOf(['tree', 'flowers', 'pond', 'lamp'])(entity.kind) && finite(entity.x) && finite(entity.z) &&
      (entity.rot === undefined || finite(entity.rot)) &&
      (entity.seed === undefined || finite(entity.seed)) &&
      (entity.variant === undefined || finite(entity.variant)))) return null;
    return {
      version: 1, islandSeed: d.islandSeed,
      preset: typeof d.preset === 'string' ? d.preset : 'afternoon',
      season: typeof d.season === 'string' ? d.season : undefined,
      weather: typeof d.weather === 'string' ? d.weather : undefined,
      title: typeof d.title === 'string' ? d.title : undefined,
      motto: typeof d.motto === 'string' ? d.motto : undefined,
      landAdd: d.landAdd, landRemove: d.landRemove,
      landElev: d.landElev, landSurf: d.landSurf, landWater: d.landWater, landMeadow: d.landMeadow,
      blocks: d.blocks!, roads: d.roads!,
      entities: d.entities.map((entity) => ({ ...entity, rot: entity.rot ?? 0, seed: entity.seed ?? 1, variant: entity.variant ?? 0 })),
    };
  } catch {
    return null;
  }
}
