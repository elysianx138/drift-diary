import { land, type LandSurface, type MeadowKind, type WaterKind } from '../world/land';
import { initialLand, ISLAND_SEED } from '../world/island';
import { tr } from '../core/i18n';
import type { RoadKind } from '../world/layout';
import type { EntityState } from './entities';
import { SaveStorage, type SlotRead } from './saveStorage';

// ---------------------------------------------------------------------------
// 多浮岛存档与读档（支持 3 个独立浮岛存档槽 + 自动实景缩略图 + 100% 兼容旧版单槽存档）：
//   - 槽位 0 沿用原 SAVE_KEY（moonlight-town:save:v1），老玩家存档零丢失
//   - 槽位 1 / 2 各自拥有独立岛屿种子、地形、建筑与独白，可在封面页「我的浮岛」自由切换
// ---------------------------------------------------------------------------

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'moonlight-town:save:v1';
export const SLOT_COUNT = 3;
const ACTIVE_SLOT_KEY = 'moonlight-town:active-slot:v1';
const SLOT_META_KEY = 'moonlight-town:slot-meta:v1';

const SLOT_KEYS = [
  SAVE_KEY,
  'moonlight-town:save:slot2:v1',
  'moonlight-town:save:slot3:v1',
] as const;

export interface SaveData {
  version: 1;
  islandSeed: number;
  preset: string;
  /** 四季氛围（spring / summer / autumn / winter） */
  season?: string;
  /** 天气（clear / rain / petals / leaves / snow） */
  weather?: string;
  /** 玩家自定义的专属小岛名字 */
  title?: string;
  /** 玩家写下的岛屿今日独白 / 心情寄语 */
  motto?: string;
  /** 相对开局小岛新增的陆地格 */
  landAdd: number[];
  /** 相对开局小岛擦掉的陆地格 */
  landRemove: number[];
  /** 堆山高度层：[格子编号, 层高 1..3] */
  landElev?: [number, number][];
  /** 自定义地貌材质：[格子编号, 'sand' | 'rock'] */
  landSurf?: [number, LandSurface][];
  /** 自由水系：[格子编号, 'lake' | 'canal' | 'onsen'] */
  landWater?: [number, WaterKind][];
  /** 漫山花海：[格子编号, 'lavender' | 'sunflower' | 'muhly' | 'tulip' | 'daisy'] */
  landMeadow?: [number, MeadowKind][];
  /** 房块：[格子编号, 每层颜色列表] */
  blocks: [number, number[]][];
  /** 小路：[格子编号, 路种] */
  roads: [number, RoadKind][];
  /** 岛上与玩家摆放的全部物件（树、花丛、池塘、路灯） */
  entities: EntityState[];
}

export interface SlotMeta {
  thumb?: string;
  updatedAt?: number;
  houses?: number;
  title?: string;
  season?: string;
}

export interface SlotSummary {
  slot: number;
  empty: boolean;
  unavailable?: boolean;
  active: boolean;
  title: string;
  motto: string;
  seed: number;
  season: string;
  houses: number;
  blocksCount: number;
  updatedAt: number;
  thumb: string | null;
}

function clampSlot(slot?: number): number {
  const s = typeof slot === 'number' && !Number.isNaN(slot) ? Math.floor(slot) : getActiveSlot();
  return Math.max(0, Math.min(SLOT_COUNT - 1, s));
}

export function getActiveSlot(): number {
  try {
    const raw = localStorage.getItem(ACTIVE_SLOT_KEY);
    if (raw !== null) {
      const n = Number(raw);
      if (!Number.isNaN(n) && n >= 0 && n < SLOT_COUNT) return Math.floor(n);
    }
  } catch {
    // 忽略
  }
  return 0;
}

export function setActiveSlot(slot: number): boolean {
  const s = Math.max(0, Math.min(SLOT_COUNT - 1, Math.floor(slot)));
  try {
    localStorage.setItem(ACTIVE_SLOT_KEY, String(s));
    return true;
  } catch {
    return false;
  }
}

function readAllMeta(): Record<number, SlotMeta> {
  try {
    const raw = localStorage.getItem(SLOT_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, SlotMeta>;
    const out: Record<number, SlotMeta> = {};
    for (let i = 0; i < SLOT_COUNT; i++) {
      if (parsed[String(i)]) out[i] = parsed[String(i)];
    }
    return out;
  } catch {
    return {};
  }
}

function writeAllMeta(meta: Record<number, SlotMeta>): void {
  try {
    localStorage.setItem(SLOT_META_KEY, JSON.stringify(meta));
  } catch {
    // 存储空间不足时去掉最旧缩略图再试
    try {
      const slim: Record<number, SlotMeta> = {};
      for (const [k, v] of Object.entries(meta)) {
        slim[Number(k)] = { updatedAt: v.updatedAt, houses: v.houses, title: v.title, season: v.season };
      }
      localStorage.setItem(SLOT_META_KEY, JSON.stringify(slim));
    } catch {
      // 忽略
    }
  }
}

export function writeSlotMeta(slot: number, patch: Partial<SlotMeta>): void {
  const s = clampSlot(slot);
  const all = readAllMeta();
  all[s] = { ...(all[s] ?? {}), ...patch, updatedAt: Date.now() };
  writeAllMeta(all);
}

function parseSave(raw: string): SaveData | null {
  try {
    const d = JSON.parse(raw) as Partial<SaveData>;
    if (!d || d.version !== SAVE_VERSION) return null;
    if (typeof d.islandSeed !== 'number' || !Array.isArray(d.landAdd) || !Array.isArray(d.landRemove)) return null;
    if (!Array.isArray(d.blocks) || !Array.isArray(d.roads) || !Array.isArray(d.entities)) return null;
    return {
      version: 1,
      islandSeed: d.islandSeed,
      preset: typeof d.preset === 'string' ? d.preset : 'afternoon',
      season: typeof d.season === 'string' ? d.season : undefined,
      weather: typeof d.weather === 'string' ? d.weather : undefined,
      title: typeof d.title === 'string' ? d.title : undefined,
      motto: typeof d.motto === 'string' ? d.motto : undefined,
      landAdd: d.landAdd,
      landRemove: d.landRemove,
      landElev: Array.isArray(d.landElev) ? d.landElev : undefined,
      landSurf: Array.isArray(d.landSurf) ? d.landSurf : undefined,
      landWater: Array.isArray(d.landWater) ? d.landWater : undefined,
      landMeadow: Array.isArray(d.landMeadow) ? d.landMeadow : undefined,
      blocks: d.blocks,
      roads: d.roads,
      entities: d.entities,
    };
  } catch {
    return null;
  }
}

const saveStorage = new SaveStorage<SaveData>(() => localStorage, parseSave);

export function readSaveStatus(slot?: number): SlotRead<SaveData> {
  return saveStorage.read(SLOT_KEYS[clampSlot(slot)]);
}

export function saveBaseline(slot?: number): string | null | undefined {
  return saveStorage.baseline(SLOT_KEYS[clampSlot(slot)]);
}

export function readSave(slot?: number): SaveData | null {
  const state = readSaveStatus(slot);
  return state.kind === 'valid' ? state.data : null;
}

export function writeSave(data: SaveData, slot?: number): boolean {
  const s = clampSlot(slot);
  if (saveStorage.write(SLOT_KEYS[s], data)) {
    writeSlotMeta(s, {
      title: data.title,
      season: data.season ?? 'summer',
    });
    return true;
  }
  return false;
}

export function clearSave(slot?: number): boolean {
  const s = clampSlot(slot);
  if (!saveStorage.clear(SLOT_KEYS[s])) return false;
  try {
    const all = readAllMeta();
    delete all[s];
    writeAllMeta(all);
  } catch {
    // 忽略无存储权限的环境
  }
  return true;
}

export function listSlotSummaries(): SlotSummary[] {
  const active = getActiveSlot();
  const metaAll = readAllMeta();
  const out: SlotSummary[] = [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    const state = readSaveStatus(i);
    const save = state.kind === 'valid' ? state.data : null;
    const meta = metaAll[i];
    if (!save) {
      out.push({
        slot: i,
        empty: true,
        unavailable: state.kind !== 'empty',
        active: i === active,
        title: tr(`浮岛手账 · 第 ${i + 1} 卷`, `Island Journal · Slot ${i + 1}`),
        motto: tr('一片尚未落笔的蔚蓝海域，等待新的故事。', 'An uncharted blue bay waiting for a new story.'),
        seed: ISLAND_SEED,
        season: 'summer',
        houses: 0,
        blocksCount: 0,
        updatedAt: 0,
        thumb: null,
      });
    } else {
      const rawTitle = save.title?.trim();
      const title =
        !rawTitle || rawTitle === '月光小镇' || rawTitle === '月光小镇 · 第一座小岛' || rawTitle === '浮岛记 · 第一座浮岛'
          ? i === 0
            ? tr('浮岛记 · 第一座浮岛', 'Drift Diary · My Island')
            : tr(`浮岛记 · 第 ${i + 1} 座浮岛`, `Drift Diary · Island #${i + 1}`)
          : rawTitle;
      out.push({
        slot: i,
        empty: false,
        active: i === active,
        title,
        motto:
          !save.motto || save.motto === '在只属于自己的海岛上，听风看海，慢慢生活。'
            ? tr('在只属于自己的海岛上，听风看海，慢慢生活。', 'Listen to the sea breeze and build at your own pace.')
            : save.motto,
        seed: save.islandSeed,
        season: save.season ?? meta?.season ?? 'summer',
        houses: meta?.houses ?? Math.max(0, Math.round(save.blocks.length / 2)),
        blocksCount: save.blocks.length,
        updatedAt: meta?.updatedAt ?? 0,
        thumb: meta?.thumb ?? null,
      });
    }
  }
  return out;
}

export function buildSaveData(o: {
  islandSeed: number;
  preset: string;
  season?: string;
  weather?: string;
  title?: string;
  motto?: string;
  blocks: [number, number[]][];
  roads: [number, RoadKind][];
  entities: EntityState[];
}): SaveData {
  const base = new Set(initialLand(o.islandSeed));
  const landAdd: number[] = [];
  const landRemove: number[] = [];
  for (const v of land.cells) if (!base.has(v)) landAdd.push(v);
  for (const v of base) if (!land.cells.has(v)) landRemove.push(v);
  const landElev: [number, number][] = [];
  for (const [v, e] of land.elev) if (land.cells.has(v) && e > 0) landElev.push([v, e]);
  const landSurf: [number, LandSurface][] = [];
  for (const [v, s] of land.surface) if (land.cells.has(v) && s !== 'grass') landSurf.push([v, s]);
  const landWater: [number, WaterKind][] = [];
  for (const [v, w] of land.water) if (land.cells.has(v)) landWater.push([v, w]);
  const landMeadow: [number, MeadowKind][] = [];
  for (const [v, m] of land.meadow) if (land.cells.has(v) && !land.water.has(v)) landMeadow.push([v, m]);
  return {
    version: SAVE_VERSION,
    islandSeed: o.islandSeed,
    preset: o.preset,
    season: o.season ?? 'summer',
    weather: o.weather ?? 'clear',
    title: o.title,
    motto: o.motto,
    landAdd,
    landRemove,
    landElev: landElev.length ? landElev : undefined,
    landSurf: landSurf.length ? landSurf : undefined,
    landWater: landWater.length ? landWater : undefined,
    landMeadow: landMeadow.length ? landMeadow : undefined,
    blocks: o.blocks,
    roads: o.roads,
    entities: o.entities,
  };
}

/** 挑一个和当前不同的新种子（给「生成新小岛」用） */
export function pickNewSeed(avoid = ISLAND_SEED): number {
  let s = avoid;
  while (s === avoid) s = 1000 + Math.floor(Math.random() * 8999);
  return s;
}
