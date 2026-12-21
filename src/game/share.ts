import { GRID, type LandSurface, type MeadowKind, type WaterKind } from '../world/land';
import { initialLand, ISLAND_SEED } from '../world/island';
import { tr } from '../core/i18n';
import type { RoadKind } from '../world/layout';
import type { EntityState } from './entities';
import type { SaveData } from './save';

// ---------------------------------------------------------------------------
// 月光咒语 · 岛屿分享码、海边漂流瓶与拍立得明信片暗房工坊：
//   1. 岛屿分享码（MT-...）：将整座岛的地块、道路、房屋、植物、季节、天气、岛名与独白压缩为可复制短码与 #share= 链接
//   2. 海边漂流瓶：内置 4 座远方旅人的疗愈孤岛（冬夜灯塔、春樱烘焙街、秋枫彩虹钟楼、B612日落海角），支持梦境拜访
//   3. 拍立得明信片暗房：支持 4 种镜头滤镜（原画/微距移轴/复古暖胶片/清冷月光）+ 相纸装裱 + 手写独白 + 纪念邮戳
// ---------------------------------------------------------------------------

export type PhotoFilter = 'normal' | 'fuji' | 'kodak' | 'moonlight' | 'sakura';
export type PhotoAspect = '16:9' | '3:4' | '1:1' | '2.35:1';
export type PhotoFrameMode = 'polaroid' | 'clean';

export const PHOTO_FILTER_CSS: Record<PhotoFilter, string> = {
  normal: 'none',
  fuji: 'saturate(1.16) contrast(1.06) brightness(1.03) hue-rotate(-4deg)',
  kodak: 'sepia(0.22) saturate(1.2) contrast(1.06) brightness(1.02)',
  moonlight: 'hue-rotate(-10deg) saturate(1.1) contrast(1.08) brightness(0.97)',
  sakura: 'sepia(0.1) saturate(1.14) contrast(1.02) brightness(1.05) hue-rotate(-6deg)',
};

export interface BottleLetter {
  id: string;
  title: string;
  author: string;
  badge?: string;
  badgeTone?: 'ai' | 'official' | 'player';
  accent?: string;
  coverImage: string;
  avatarImage?: string;
  highlights?: string[];
  seasonLabel: string;
  motto: string;
  buildSave(): SaveData;
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * 将当前岛屿存档压缩为「浮岛分享码」（FD-...）
 */
export function encodeShareCode(save: SaveData): string {
  const compactEntities = save.entities.map((e) => [
    e.kind[0], // 't' | 'f' | 'p' | 'l'
    Math.round(e.x * 10) / 10,
    Math.round(e.z * 10) / 10,
    Math.round((e.rot ?? 0) * 100) / 100,
    e.seed ?? 1,
    e.variant ?? 0,
  ]);
  const payload = [
    1,
    save.islandSeed,
    save.preset,
    save.season ?? 'summer',
    save.weather ?? 'clear',
    save.title ?? '浮岛记 · 第一座浮岛',
    save.motto ?? '在只属于自己的海岛上，听风看海，慢慢生活。',
    save.landAdd,
    save.landRemove,
    save.blocks,
    save.roads,
    compactEntities,
    save.landElev ?? [],
    save.landSurf ?? [],
    save.landWater ?? [],
    save.landMeadow ?? [],
  ];
  return 'FD-' + toBase64Url(JSON.stringify(payload));
}

/**
 * 解析「浮岛分享码」（支持 FD-... 与旧版 MT-... 向下兼容，及包含 #share=... 的完整网址）
 */
export function decodeShareCode(input: string): SaveData | null {
  try {
    let raw = input.trim();
    const hashIdx = raw.indexOf('share=');
    if (hashIdx >= 0) {
      raw = raw.slice(hashIdx + 6).split(/[&#\s]/)[0];
    }
    const fdIdx = raw.indexOf('FD-');
    const mtIdx = raw.indexOf('MT-');
    if (fdIdx >= 0) raw = raw.slice(fdIdx + 3);
    else if (mtIdx >= 0) raw = raw.slice(mtIdx + 3);
    if (!raw) return null;

    const json = fromBase64Url(raw);
    const arr = JSON.parse(json);
    if (!Array.isArray(arr) || arr[0] !== 1) return null;

    const kindMap: Record<string, EntityState['kind']> = {
      t: 'tree',
      f: 'flowers',
      p: 'pond',
      l: 'lamp',
    };
    const entities: EntityState[] = Array.isArray(arr[11])
      ? arr[11].map((item: [string, number, number, number, number, number]) => ({
          kind: kindMap[item[0]] ?? 'tree',
          x: Number(item[1]) || 0,
          z: Number(item[2]) || 0,
          rot: Number(item[3]) || 0,
          seed: Number(item[4]) || 1,
          variant: Number(item[5]) || 0,
        }))
      : [];

    return {
      version: 1,
      islandSeed: Number(arr[1]) || ISLAND_SEED,
      preset: typeof arr[2] === 'string' ? arr[2] : 'afternoon',
      season: typeof arr[3] === 'string' ? arr[3] : 'summer',
      weather: typeof arr[4] === 'string' ? arr[4] : 'clear',
      title: typeof arr[5] === 'string' ? arr[5] : '远方旅人的小岛',
      motto: typeof arr[6] === 'string' ? arr[6] : '愿路过这里的你，也能收获片刻宁静。',
      landAdd: Array.isArray(arr[7]) ? arr[7] : [],
      landRemove: Array.isArray(arr[8]) ? arr[8] : [],
      landElev: Array.isArray(arr[12]) && arr[12].length ? arr[12] : undefined,
      landSurf: Array.isArray(arr[13]) && arr[13].length ? arr[13] : undefined,
      landWater: Array.isArray(arr[14]) && arr[14].length ? arr[14] : undefined,
      landMeadow: Array.isArray(arr[15]) && arr[15].length ? arr[15] : undefined,
      blocks: Array.isArray(arr[9]) ? arr[9] : [],
      roads: Array.isArray(arr[10]) ? arr[10] : [],
      entities,
    };
  } catch {
    return null;
  }
}

/** 生成用于印在拍立得邮戳上的 6 位简短岛屿编号（如 #FD-9A4F） */
export function shortCodeBadge(code: string): string {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < code.length; i++) {
    h ^= code.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return 'FD-' + (h & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

export function buildShareUrl(code: string): string {
  const base = `${location.origin}${location.pathname}`;
  return `${base}#share=${code}`;
}

export function readUrlShareSave(): SaveData | null {
  if (typeof location === 'undefined') return null;
  if (location.hash.includes('share=')) {
    return decodeShareCode(location.hash);
  }
  const params = new URLSearchParams(location.search);
  const s = params.get('share');
  return s ? decodeShareCode(s) : null;
}

// ---------------------------------------------------------------------------
// 精选漂流展厅：第一期《我心中的小岛》—— 报童「芝麻」亲手搭建的旗舰示范浮岛
// ---------------------------------------------------------------------------

function makeShowcaseSave(spec: {
  seed?: number;
  preset: string;
  season: string;
  weather: string;
  title: string;
  motto: string;
  elev?: [number, number, number][];
  surf?: [number, number, LandSurface][];
  water?: [number, number, WaterKind][];
  meadow?: [number, number, MeadowKind][];
  roads: [number, number, RoadKind][];
  blocks: [number, number, number[]][];
  entities: [EntityState['kind'], number, number, number?, number?][];
}): SaveData {
  const seed = spec.seed ?? ISLAND_SEED;
  const baseLand = new Set(initialLand(seed));
  const landAddSet = new Set<number>();
  const ensureLand = (v: number) => {
    if (v >= 0 && !baseLand.has(v)) landAddSet.add(v);
  };

  const elevMap = new Map<number, number>();
  for (const [x, z, lv] of spec.elev ?? []) {
    const v = GRID.at(x, z);
    if (v >= 0) {
      ensureLand(v);
      elevMap.set(v, lv);
    }
  }
  const surfMap = new Map<number, LandSurface>();
  for (const [x, z, s] of spec.surf ?? []) {
    const v = GRID.at(x, z);
    if (v >= 0) {
      ensureLand(v);
      surfMap.set(v, s);
    }
  }
  const waterMap = new Map<number, WaterKind>();
  for (const [x, z, w] of spec.water ?? []) {
    const v = GRID.at(x, z);
    if (v >= 0) {
      ensureLand(v);
      waterMap.set(v, w);
    }
  }
  const meadowMap = new Map<number, MeadowKind>();
  for (const [x, z, m] of spec.meadow ?? []) {
    const v = GRID.at(x, z);
    if (v >= 0 && !waterMap.has(v)) {
      ensureLand(v);
      meadowMap.set(v, m);
    }
  }
  const roadMap = new Map<number, RoadKind>();
  for (const [x, z, kind] of spec.roads) {
    const v = GRID.at(x, z);
    if (v >= 0) {
      if (kind !== 'wood') ensureLand(v);
      roadMap.set(v, kind);
    }
  }
  const blockMap = new Map<number, number[]>();
  for (const [x, z, cols] of spec.blocks) {
    const v = GRID.at(x, z);
    if (v >= 0 && !roadMap.has(v) && !waterMap.has(v)) {
      ensureLand(v);
      blockMap.set(v, cols);
    }
  }
  const entities: EntityState[] = spec.entities.map(([kind, x, z, variant, rot], idx) => ({
    kind,
    x,
    z,
    rot: rot ?? (idx * 0.9) % (Math.PI * 2),
    seed: 2026 + idx * 79,
    variant: variant ?? 0,
  }));

  return {
    version: 1,
    islandSeed: seed,
    preset: spec.preset,
    season: spec.season,
    weather: spec.weather,
    title: spec.title,
    motto: spec.motto,
    landAdd: [...landAddSet],
    landRemove: [],
    landElev: [...elevMap.entries()],
    landSurf: [...surfMap.entries()],
    landWater: [...waterMap.entries()],
    landMeadow: [...meadowMap.entries()],
    blocks: [...blockMap.entries()],
    roads: [...roadMap.entries()],
    entities,
  };
}

export const BOTTLE_ISLANDS: BottleLetter[] = [
  {
    id: 'zhima-breeze-island',
    title: tr('芝麻的海风浮岛', "Sesame's Breeze Island"),
    author: tr('报童芝麻', 'Sesame'),
    badge: tr('芝麻出战 · 01', 'Sesame · #01'),
    badgeTone: 'ai',
    accent: '#df8aa6',
    coverImage: './ui/card-sakura.jpg',
    avatarImage: './ui/cat-mascot.jpg?v=3',
    highlights: [
      tr('石砌运河拱桥', 'Canal & Bridges'),
      tr('樱花风车丘', 'Sakura Windmill'),
      tr('海边铁道电车', 'Coastal Tram'),
      tr('海角灯塔', 'Cape Lighthouse'),
    ],
    seasonLabel: tr('春樱 · 樱花雨 · 午后', 'Spring · Petals · Afternoon'),
    motto: tr(
      '趁第一位真人岛主投稿之前，芝麻先把自己梦里的小岛搭出来了喵！运河边有邮局和面包房，山坡上有风车、樱花和热腾腾的温泉，欢迎登岛挑刺~',
      'Before our first player island arrives, I built my own little dream bay! Canal bridges, bakery street, sakura hill, hot spring and a seaside tram — hop on over!',
    ),
    buildSave: () =>
      makeShowcaseSave({
        preset: 'afternoon',
        season: 'spring',
        weather: 'petals',
        title: tr('芝麻的海风浮岛', "Sesame's Breeze Island"),
        motto: tr(
          '运河边有海风邮局和面包房，山坡上有风车、樱花和热腾腾的温泉，欢迎来芝麻的浮岛晒太阳喵~',
          'Post office & bakery by the canal, windmill & hot springs on the hill — come soak up the sun!',
        ),
        // 东北风车花海缓丘（1→2→3 阶梯层叠）+ 西北温泉竹林小坡
        elev: [
          [4, -14, 1], [6, -14, 1], [8, -14, 1], [10, -14, 2], [12, -14, 2], [14, -14, 1],
          [4, -12, 1], [6, -12, 2], [8, -12, 2], [10, -12, 2], [12, -12, 3], [14, -12, 2], [16, -12, 1],
          [4, -10, 1], [6, -10, 1], [8, -10, 2], [10, -10, 2], [12, -10, 2], [14, -10, 1],
          [6, -8, 1], [8, -8, 1], [10, -8, 1], [12, -8, 1],
          [-14, -14, 1], [-12, -14, 1], [-10, -14, 1],
          [-14, -12, 1], [-12, -12, 2], [-10, -12, 1],
        ],
        // 南岸绵长金色沙滩 + 东海角灯塔礁石崖
        surf: [
          [-14, 12, 'sand'], [-12, 12, 'sand'], [-10, 12, 'sand'], [-8, 12, 'sand'], [-6, 12, 'sand'],
          [-4, 12, 'sand'], [-2, 12, 'sand'], [0, 12, 'sand'], [2, 12, 'sand'], [4, 12, 'sand'],
          [6, 12, 'sand'], [8, 12, 'sand'], [10, 12, 'sand'], [12, 12, 'sand'],
          [-12, 14, 'sand'], [-10, 14, 'sand'], [-8, 14, 'sand'], [-6, 14, 'sand'], [-4, 14, 'sand'],
          [-2, 14, 'sand'], [0, 14, 'sand'], [2, 14, 'sand'], [4, 14, 'sand'], [6, 14, 'sand'], [8, 14, 'sand'],
          [-8, 16, 'sand'], [-6, 16, 'sand'], [-4, 16, 'sand'], [-2, 16, 'sand'], [0, 16, 'sand'], [2, 16, 'sand'],
          [16, -4, 'rock'], [18, -4, 'rock'], [20, -4, 'rock'],
          [16, -2, 'rock'], [18, -2, 'rock'], [20, -2, 'rock'],
          [16, 0, 'rock'], [18, 0, 'rock'], [20, 0, 'rock'],
        ],
        // 贯通全岛的石砌运河 + 中心小湖 + 西北秘境温泉
        water: [
          [-2, -16, 'canal'], [-2, -14, 'canal'], [-2, -12, 'canal'], [-2, -10, 'canal'],
          [-2, -8, 'canal'], [-2, -6, 'canal'], [-2, -4, 'canal'], [-2, -2, 'canal'],
          [-2, 0, 'canal'], [-2, 2, 'canal'], [-2, 4, 'canal'], [-2, 6, 'canal'],
          [-4, 6, 'lake'], [0, 6, 'lake'], [-2, 8, 'lake'], [0, 8, 'lake'],
          [-14, -8, 'onsen'], [-12, -8, 'onsen'], [-14, -6, 'onsen'],
        ],
        // 四大分区浪漫花海（薰衣草山坡 / 粉黛花丘 / 郁金香庭院 / 雏菊向日葵原野）
        meadow: [
          [2, -14, 'lavender'], [4, -14, 'lavender'], [6, -14, 'lavender'], [8, -14, 'lavender'],
          [2, -12, 'lavender'], [4, -12, 'lavender'], [6, -12, 'muhly'], [8, -12, 'muhly'],
          [2, -10, 'muhly'], [4, -10, 'muhly'], [14, -10, 'lavender'], [16, -10, 'muhly'],
          [14, -8, 'daisy'], [16, -8, 'daisy'], [14, -6, 'daisy'],
          [-18, -4, 'tulip'], [-16, -4, 'tulip'], [-18, -2, 'tulip'], [-16, -2, 'daisy'],
          [-18, 2, 'sunflower'], [-16, 2, 'sunflower'], [-18, 4, 'sunflower'], [-16, 4, 'daisy'],
          [-14, 6, 'muhly'], [-12, 6, 'muhly'], [-10, 6, 'daisy'],
          [12, 8, 'daisy'], [14, 8, 'sunflower'], [14, 6, 'muhly'],
        ],
        // 完整路网：主石板商业街 + 运河北灯笼步行街 + 花园小径 + 东海角木栈道 + 南岸海景电车铁道
        roads: [
          // 主石板大街 (z = 0)
          [-18, 0, 'stone'], [-16, 0, 'stone'], [-14, 0, 'stone'], [-12, 0, 'stone'],
          [-10, 0, 'stone'], [-8, 0, 'stone'], [-6, 0, 'stone'], [-4, 0, 'stone'],
          [-2, 0, 'stone'], [0, 0, 'stone'], [2, 0, 'stone'], [4, 0, 'stone'],
          [6, 0, 'stone'], [8, 0, 'stone'], [10, 0, 'stone'], [12, 0, 'stone'], [14, 0, 'stone'],
          // 东海角延伸入海木栈道
          [16, 2, 'wood'], [18, 2, 'wood'], [20, 2, 'wood'], [22, 2, 'wood'], [24, 2, 'wood'],
          // 北区灯笼美食街 (z = -6)
          [-10, -6, 'brick'], [-8, -6, 'brick'], [-6, -6, 'brick'], [-4, -6, 'brick'],
          [-2, -6, 'brick'], [0, -6, 'brick'], [2, -6, 'brick'], [4, -6, 'brick'], [6, -6, 'brick'],
          // 南岸花园散步道 (z = 4)
          [-14, 4, 'garden'], [-12, 4, 'garden'], [-10, 4, 'garden'], [-8, 4, 'garden'],
          [-6, 4, 'garden'], [-4, 4, 'garden'], [-2, 4, 'garden'], [0, 4, 'garden'],
          [2, 4, 'garden'], [4, 4, 'garden'], [6, 4, 'garden'], [8, 4, 'garden'], [10, 4, 'garden'],
          // 纵向连街小巷
          [-10, -4, 'garden'], [-10, -2, 'garden'], [-10, 2, 'garden'],
          [6, -4, 'garden'], [6, -2, 'garden'], [6, 2, 'garden'],
          // 海边观光电车铁道 (z = 10)
          [-16, 10, 'rail'], [-14, 10, 'rail'], [-12, 10, 'rail'], [-10, 10, 'rail'],
          [-8, 10, 'rail'], [-6, 10, 'rail'], [-4, 10, 'rail'], [-2, 10, 'rail'],
          [0, 10, 'rail'], [2, 10, 'rail'], [4, 10, 'rail'], [6, 10, 'rail'],
          [8, 10, 'rail'], [10, 10, 'rail'], [12, 10, 'rail'],
        ],
        // 错落有致的吉卜力海滨建筑群（分区疏密有度，高低天际线层次分明）
        blocks: [
          // 运河西岸·主街北排（海风邮局 + 烘焙坊 + 咖啡馆 + 奶油阁楼）
          [-14, -2.5, [6, 6]],
          [-12, -2.5, [8]],
          [-8, -2.5, [5, 6]],
          [-5.5, -2.5, [0, 6]],
          [-3.8, -2.5, [1, 7]],
          // 运河东岸·主街北排（鲜花铺 + 海风阳台居 + 阳光花房）
          [0.8, -2.5, [2, 6]],
          [3.2, -2.5, [7, 7]],
          [8.5, -2.5, [6, 8]],
          [11.0, -2.5, [9]],
          // 运河西岸·主街南排（临水民居与街角小店）
          [-14, 2.2, [7]],
          [-12, 2.2, [6, 6]],
          [-8, 2.2, [6, 7]],
          [-5.5, 2.2, [4, 6]],
          // 运河东岸·主街南排（晴空冰屋 + 奶油小屋）
          [0.8, 2.2, [3, 6]],
          [3.2, 2.2, [6, 6]],
          // 北区灯笼街北侧（半山错落别墅 + 小镇四面钟楼）
          [-8, -8.5, [6, 6]],
          [-5.5, -8.5, [7, 8]],
          [0.8, -8.5, [6, 6, 6]],
          [3.5, -8.5, [8, 6]],
          [8.5, -8.5, [6, 7]],
          // 东海角灯塔与守塔人小屋（高耸天际线焦点）
          [16.5, -2.2, [6, 6]],
          [19.0, -2.2, [4, 4, 4, 4]],
        ],
        entities: [
          // 标志性地标（合理分散在四大视觉焦点，绝不扎堆重叠）
          ['lamp', 12.0, -12.2, 15, 0.35],   // 东北山顶荷兰大风车
          ['lamp', -12.0, -12.2, 16, 0.2],   // 西北温泉山坡中式古塔
          ['lamp', 11.8, 5.2, 14, -0.45],    // 东岸海滨浪漫摩天轮
          ['lamp', 6.8, 6.2, 8, 0.25],       // 河畔广场旋转木马
          ['lamp', -15.5, -9.5, 9, 0.4],     // 西北花海上空马卡龙热气球

          // 庭院广场与海滨生活小品
          ['lamp', -10.0, 5.8, 7, 0],        // 许愿喷泉广场
          ['lamp', -13.2, 6.2, 4, 0.3],      // 草莓野餐垫
          ['lamp', -7.2, 6.6, 6, 0.1],       // 花藤秋千
          ['lamp', -4.0, 11.4, 12, 0],       // 海边铁道候车亭
          ['lamp', -8.8, 11.2, 11, 0.15],    // 发光贩卖机
          ['lamp', -10.8, -7.8, 13, 0.5],    // 温泉旁许愿绘马架
          ['lamp', -10.5, 13.8, 5, 0.3],     // 沙滩篝火露营帐篷
          ['lamp', -2.5, 13.8, 10, 0.15],    // 沙滩遮阳伞 1
          ['lamp', 3.5, 13.6, 10, -0.25],    // 沙滩遮阳伞 2
          ['lamp', 8.5, 13.2, 10, 0.2],      // 沙滩遮阳伞 3

          // 温暖街灯与月亮花灯（沿主街、运河、海角均匀排布，冬夜亮灯绝美！）
          ['lamp', -15.5, -1.1, 0, 0],
          ['lamp', -10.2, -1.1, 0, 0],
          ['lamp', -4.2, -1.1, 0, 0],
          ['lamp', 2.2, -1.1, 0, 0],
          ['lamp', 7.4, -1.1, 0, 0],
          ['lamp', 13.4, -1.1, 0, 0],
          ['lamp', 15.2, 1.0, 0, 0],
          ['lamp', -6.8, -5.0, 3, 0],
          ['lamp', 1.8, -5.0, 3, 0],
          ['lamp', 7.2, -5.0, 3, 0],
          ['lamp', -8.2, 4.9, 0, 0],
          ['lamp', 2.4, 4.9, 0, 0],
          ['lamp', 9.2, 4.9, 0, 0],
          ['lamp', 10.2, -9.8, 3, 0],

          // 水景魔法（运河天鹅船 + 河灯 + 湖心亭）
          ['pond', -2.0, -3.4, 5, 0.3],      // 游湖天鹅船
          ['pond', -2.0, 2.2, 6, 0.7],       // 许愿河灯 1
          ['pond', -0.8, 7.2, 6, 1.4],       // 许愿河灯 2
          ['pond', -3.6, 6.8, 4, 0.2],       // 湖心小亭

          // 庭院花艺（鲜花拱门 + 复古花车 + 绣球与玫瑰丛）
          ['flowers', -3.6, -1.1, 7, 0.05],  // 鲜花拱门
          ['flowers', 4.6, 3.8, 6, -0.2],    // 复古花车
          ['flowers', -11.6, 4.8, 0, 0.4],
          ['flowers', -6.2, 4.8, 1, 1.1],
          ['flowers', 1.6, 5.2, 2, 0.6],
          ['flowers', 13.6, -4.2, 0, 1.8],
          ['flowers', 15.2, -5.0, 1, 0.9],

          // 丰富立体林带（樱花林 + 温泉竹林 + 沙滩椰林 + 秋枫银杏 + 松柏，彻底告别光秃草地！）
          // 温泉翠竹林
          ['tree', -16.2, -8.5, 10, 0.2],
          ['tree', -15.8, -6.0, 10, 1.3],
          ['tree', -11.2, -9.5, 10, 2.1],
          ['tree', -14.8, -10.8, 10, 0.8],
          // 东北樱花风车丘
          ['tree', 5.2, -13.5, 4, 0.4],
          ['tree', 8.8, -14.2, 4, 1.5],
          ['tree', 14.8, -12.6, 4, 2.2],
          ['tree', 15.6, -9.2, 4, 0.9],
          ['tree', 11.2, -7.2, 4, 1.7],
          ['tree', 13.8, -5.8, 8, 0.6],      // 垂丝紫藤
          // 运河与街区樱花/枫叶/银杏点缀
          ['tree', -5.4, -12.2, 4, 1.1],
          ['tree', -8.8, -12.8, 6, 0.5],     // 红枫
          ['tree', -16.8, -2.5, 4, 2.4],
          ['tree', -18.2, 1.5, 7, 1.2],      // 银杏
          ['tree', -16.4, 6.2, 4, 0.7],
          ['tree', -12.8, 8.2, 6, 1.9],
          ['tree', 14.5, 3.2, 4, 2.6],
          ['tree', 15.8, 6.8, 7, 0.3],
          ['tree', 17.8, -6.5, 5, 1.0],      // 海角松柏
          ['tree', 20.2, -5.2, 5, 2.1],
          ['tree', -18.8, -6.8, 5, 0.4],
          ['tree', -18.5, -11.2, 5, 1.6],
          ['tree', 1.8, -16.2, 5, 2.3],
          ['tree', 6.5, -16.8, 0, 0.8],
          // 南岸黄金沙滩椰林
          ['tree', -13.5, 12.6, 9, 0.4],
          ['tree', -6.8, 13.4, 9, 1.8],
          ['tree', 0.8, 14.2, 9, 2.5],
          ['tree', 6.4, 13.8, 9, 0.9],
          ['tree', 11.8, 12.4, 9, 1.4],
        ],
      }),
  },
];

// ---------------------------------------------------------------------------
// 拍立得明信片暗房渲染引擎（Canvas 2D 高清合成）
// ---------------------------------------------------------------------------

export interface PolaroidOptions {
  rawDataUrl: string;
  filter: PhotoFilter;
  aspect?: PhotoAspect;
  frameMode?: PhotoFrameMode;
  tiltStrength?: number;
  title: string;
  motto: string;
  seasonLabel: string;
  timeLabel: string;
  shareCode: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function aspectRatioValue(aspect: PhotoAspect): number {
  if (aspect === '3:4') return 3 / 4;
  if (aspect === '1:1') return 1;
  if (aspect === '2.35:1') return 2.35;
  return 16 / 9;
}

export async function renderPolaroidPostcard(opts: PolaroidOptions): Promise<string> {
  const img = await loadImage(opts.rawDataUrl);
  const aspect: PhotoAspect = opts.aspect ?? '3:4';
  const frameMode: PhotoFrameMode = opts.frameMode ?? 'polaroid';
  const tiltStrength = Math.max(0, Math.min(1, opts.tiltStrength ?? 0.35));
  const dstRatio = aspectRatioValue(aspect);

  // 计算源图居中裁剪区域（严格对齐取景框比例）
  const srcRatio = img.width / img.height;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;
  if (srcRatio > dstRatio) {
    sw = img.height * dstRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / dstRatio;
    sy = (img.height - sh) / 2;
  }

  // 决定照片画面分辨率
  let PHOTO_W = 1440;
  let PHOTO_H = Math.round(PHOTO_W / dstRatio);
  if (aspect === '3:4') {
    PHOTO_W = 1200;
    PHOTO_H = 1600;
  } else if (aspect === '1:1') {
    PHOTO_W = 1280;
    PHOTO_H = 1280;
  } else if (aspect === '2.35:1') {
    PHOTO_W = 1680;
    PHOTO_H = Math.round(1680 / 2.35);
  } else {
    PHOTO_W = 1600;
    PHOTO_H = 900;
  }

  const drawFilteredPhoto = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
    ctx.filter = PHOTO_FILTER_CSS[opts.filter] ?? 'none';
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
    ctx.filter = 'none';

    // 可调移轴景深（确保流畅档移动端成片也有精致微缩虚化）
    if (tiltStrength > 0.08) {
      const blurPx = Math.round(3 + tiltStrength * 9);
      const band = 0.16 + tiltStrength * 0.16;
      const blurCanvas = document.createElement('canvas');
      blurCanvas.width = w;
      blurCanvas.height = h;
      const bctx = blurCanvas.getContext('2d')!;
      bctx.filter = `blur(${blurPx}px) ${PHOTO_FILTER_CSS[opts.filter] === 'none' ? '' : PHOTO_FILTER_CSS[opts.filter]}`.trim();
      bctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);

      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = w;
      maskCanvas.height = h;
      const mctx = maskCanvas.getContext('2d')!;
      mctx.drawImage(blurCanvas, 0, 0);
      mctx.globalCompositeOperation = 'destination-in';
      const maskGrad = mctx.createLinearGradient(0, 0, 0, h);
      maskGrad.addColorStop(0, `rgba(0,0,0,${0.45 + tiltStrength * 0.48})`);
      maskGrad.addColorStop(band, 'rgba(0,0,0,0)');
      maskGrad.addColorStop(1 - band, 'rgba(0,0,0,0)');
      maskGrad.addColorStop(1, `rgba(0,0,0,${0.45 + tiltStrength * 0.48})`);
      mctx.fillStyle = maskGrad;
      mctx.fillRect(0, 0, w, h);
      ctx.drawImage(maskCanvas, x, y);
    }

    // 胶片氛围色罩
    if (opts.filter === 'kodak') {
      ctx.fillStyle = 'rgba(255, 202, 130, 0.09)';
      ctx.fillRect(x, y, w, h);
    } else if (opts.filter === 'moonlight') {
      ctx.fillStyle = 'rgba(126, 172, 255, 0.09)';
      ctx.fillRect(x, y, w, h);
    } else if (opts.filter === 'sakura') {
      ctx.fillStyle = 'rgba(255, 192, 214, 0.08)';
      ctx.fillRect(x, y, w, h);
    } else if (opts.filter === 'fuji') {
      ctx.fillStyle = 'rgba(176, 232, 224, 0.05)';
      ctx.fillRect(x, y, w, h);
    }

    const vig = ctx.createRadialGradient(
      x + w / 2,
      y + h / 2,
      Math.min(w, h) * 0.34,
      x + w / 2,
      y + h / 2,
      Math.max(w, h) * 0.72,
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(34, 24, 28, 0.22)');
    ctx.fillStyle = vig;
    ctx.fillRect(x, y, w, h);
  };

  // 模式 A：纯净无框原图直出（发小红书配图 / 桌面壁纸零边框）
  if (frameMode === 'clean') {
    const canvas = document.createElement('canvas');
    canvas.width = PHOTO_W;
    canvas.height = PHOTO_H;
    const ctx = canvas.getContext('2d')!;
    drawFilteredPhoto(ctx, 0, 0, PHOTO_W, PHOTO_H);
    return canvas.toDataURL('image/png');
  }

  // 模式 B：奶油拍立得明信片装裱（自适应任意画幅比例）
  const PAD = Math.round(Math.min(PHOTO_W, PHOTO_H) * 0.055);
  const FOOT_H = Math.round(Math.max(300, PHOTO_W * 0.27));
  const W = PHOTO_W + PAD * 2;
  const H = PHOTO_H + PAD + FOOT_H;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#fdfaf3');
  bgGrad.addColorStop(0.5, '#faf4e8');
  bgGrad.addColorStop(1, '#f4ebd9');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(130, 105, 85, 0.18)';
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, W - 36, H - 36);

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(PAD, PAD, PHOTO_W, PHOTO_H, 14);
  ctx.clip();
  drawFilteredPhoto(ctx, PAD, PAD, PHOTO_W, PHOTO_H);

  // 照片内边框微阴影
  ctx.strokeStyle = 'rgba(60, 45, 38, 0.16)';
  ctx.lineWidth = 4;
  ctx.strokeRect(PAD, PAD, PHOTO_W, PHOTO_H);
  ctx.restore();

  // 3. 相纸下方左侧：专属岛名 + 手写独白寄语
  const textTop = PAD + PHOTO_H + 74;
  ctx.fillStyle = '#4a3b38';
  ctx.font = '600 40px "Noto Serif SC", "Songti SC", "STSong", Georgia, serif';
  const rawT = opts.title.trim();
  const cleanTitle =
    !rawT || rawT === '浮岛记 · 第一座浮岛'
      ? tr('浮岛记 · 第一座浮岛', 'Drift Diary · My Island')
      : rawT;
  ctx.fillText(tr(`《${cleanTitle}》`, cleanTitle), PAD + 8, textTop);

  // 手写心情独白（支持自动折行，最多 2 行）
  ctx.fillStyle = '#6e5a54';
  ctx.font = 'italic 27px "Kaiti SC", "STKaiti", "Noto Serif SC", Georgia, serif';
  const rawM = (opts.motto || '').trim();
  const dispM =
    !rawM || rawM === '在只属于自己的海岛上，听风看海，慢慢生活。'
      ? tr('在只属于自己的海岛上，听风看海，慢慢生活。', 'Listen to the sea breeze and build at your own pace.')
      : rawM;
  const mottoText = `“${dispM}”`;
  const maxTextW = PHOTO_W - 320;
  let line1 = mottoText;
  let line2 = '';
  if (ctx.measureText(mottoText).width > maxTextW) {
    let cut = mottoText.length;
    while (cut > 1 && ctx.measureText(mottoText.slice(0, cut)).width > maxTextW) cut--;
    line1 = mottoText.slice(0, cut);
    line2 = mottoText.slice(cut);
  }
  ctx.fillText(line1, PAD + 14, textTop + 56);
  if (line2) ctx.fillText(line2, PAD + 14, textTop + 96);

  // 底部极简署名与岛屿分享短码提示
  const badge = shortCodeBadge(opts.shareCode);
  ctx.fillStyle = 'rgba(120, 98, 90, 0.72)';
  ctx.font = '500 20px "Noto Serif SC", Georgia, serif';
  const d = new Date();
  const dateStr = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  ctx.fillText(
    `${tr('DRIFT DIARY · 浮岛记', 'DRIFT DIARY')}  ·  ${opts.seasonLabel} · ${opts.timeLabel}  ·  ${dateStr}`,
    PAD + 14,
    H - 54,
  );

  // 4. 相纸右下角：复古朱红双圈纪念邮戳（Drift Diary Postmark）
  const stampX = W - PAD - 128;
  const stampY = textTop + 68;
  ctx.save();
  ctx.translate(stampX, stampY);
  ctx.rotate(-0.13);
  const stampCol = 'rgba(196, 88, 70, 0.78)';
  ctx.strokeStyle = stampCol;
  ctx.fillStyle = stampCol;

  // 外双圆环
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(0, 0, 86, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 76, 0, Math.PI * 2);
  ctx.stroke();

  // 邮戳左侧波浪消印线
  for (const dy of [-24, -8, 8, 24]) {
    ctx.beginPath();
    for (let x = -185; x <= -92; x += 4) {
      const y = dy + Math.sin(x * 0.16) * 4.5;
      if (x === -185) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // 邮戳内文字
  ctx.textAlign = 'center';
  ctx.font = '700 16px Georgia, serif';
  ctx.fillText('DRIFT POST', 0, -34);

  ctx.beginPath();
  ctx.moveTo(-54, -18);
  ctx.lineTo(54, -18);
  ctx.moveTo(-54, 22);
  ctx.lineTo(54, 22);
  ctx.stroke();

  ctx.font = '700 22px "Noto Serif SC", Georgia, serif';
  ctx.fillText(`${opts.seasonLabel} · ${opts.timeLabel}`, 0, 9);

  ctx.font = '700 17px monospace';
  ctx.fillText(`#${badge}`, 0, 46);
  ctx.restore();

  return canvas.toDataURL('image/png');
}
