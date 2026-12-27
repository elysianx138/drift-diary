import type { RoadKind, WaterKind } from '../core/worldTypes';
import type { LandSurface, MeadowKind } from '../world/land';
import type { EntityState } from './entities';

/**
 * Version-1 island save schema.
 * Extracted from `save.ts` so `saveValidation.ts` can validate saves without a circular import.
 */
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
