// ---------------------------------------------------------------------------
// 《浮岛记 · Drift Diary》v1.4 「芝麻出海旅行」系统（旅行青蛙式离线留存玩法）
//   - 零弹窗打扰：绝不主动弹出提示框，只在手账入口悄悄点亮暖色未读标记
//   - 核心循环：收拾行囊（5 样免费小物品）→ 送芝麻坐小木船出海（首次 30 秒，后续 2~4 小时真实离线时间）
//              → 归来寄回手绘水彩明信片 + 远方伴手礼，永久珍藏在浮岛手账中
//   - 若玩家离线超过 4 小时未手动派发，爱自由的芝麻也会自己悄悄出海带回一张明信片！
// ---------------------------------------------------------------------------

import { tr } from '../core/i18n';

export type PackItemId = 'croissant' | 'matcha' | 'lantern' | 'scarf' | 'camera';

export interface PackItemDef {
  id: PackItemId;
  icon: string;
  nameZh: string;
  nameEn: string;
  hintZh: string;
  hintEn: string;
  /** 偏爱的明信片目的地 ID */
  favors: string[];
}

export interface PostcardDef {
  id: string;
  img: string;
  titleZh: string;
  titleEn: string;
  placeZh: string;
  placeEn: string;
  noteZh: string;
  noteEn: string;
  souvenirIcon: string;
  souvenirZh: string;
  souvenirEn: string;
}

export interface CollectedPostcard {
  id: string;
  receivedAt: number;
  packUsed: PackItemId | null;
  unread: boolean;
}

export interface CatTravelState {
  /** 当前状态：在家打盹 / 正在出海 */
  status: 'home' | 'traveling';
  /** 当前行囊选中的小物品 */
  packedItem: PackItemId;
  /** 本次出海开始时间与预计归来时间（Unix ms） */
  departedAt: number;
  returnAt: number;
  /** 累计出海次数（首次仅需 30 秒速达，让玩家立刻体验到拆明信片的快乐） */
  tripsCount: number;
  /** 上次访问时间（用于离线超过 4 小时自动触发芝麻悄悄出海带回明信片） */
  lastSeenAt: number;
  /** 已收到的明信片记录（按最新在前） */
  album: CollectedPostcard[];
  /** 已收集的远方伴手礼 ID 集合（对应 postcard.id） */
  souvenirs: string[];
}

const STORAGE_KEY = 'drift-diary:cat-travel:v1';

export const PACK_ITEMS: PackItemDef[] = [
  {
    id: 'croissant',
    icon: '🥐',
    nameZh: '烤牛角包',
    nameEn: 'Butter Croissant',
    hintZh: '香喷喷的，芝麻容易溜去海港面包房和风车山坡',
    hintEn: 'Draws Sesame toward harbor bakeries & sunny windmills.',
    favors: ['pc_bakery', 'pc_windmill'],
  },
  {
    id: 'matcha',
    icon: '🍵',
    nameZh: '抹茶大福',
    nameEn: 'Matcha Mochi',
    hintZh: '软糯香甜，芝麻爱去樱花电车和红枫古道',
    hintEn: 'Draws Sesame to seaside sakura trams & maple shrines.',
    favors: ['pc_tram', 'pc_torii'],
  },
  {
    id: 'lantern',
    icon: '🏮',
    nameZh: '暖光小马灯',
    nameEn: 'Warm Lantern',
    hintZh: '照亮夜海，适合去海角灯塔与蓝眼泪星海',
    hintEn: 'Guides Sesame to starry lighthouses & glowing night seas.',
    favors: ['pc_lighthouse', 'pc_whale'],
  },
  {
    id: 'scarf',
    icon: '🧣',
    nameZh: '毛绒小红巾',
    nameEn: 'Cozy Scarf',
    hintZh: '暖烘烘的，适合去雪国露天温泉和云端日出',
    hintEn: 'Keeps Sesame warm at snowy hot springs & sunrise clouds.',
    favors: ['pc_onsen', 'pc_balloon'],
  },
  {
    id: 'camera',
    icon: '📷',
    nameZh: '海风拍立得',
    nameEn: 'Sea Camera',
    hintZh: '随风漂流，优先探索还没去过的远方新风景',
    hintEn: 'Explores anywhere, favoring undiscovered postcard spots.',
    favors: [],
  },
];

export const POSTCARD_DEFS: PostcardDef[] = [
  {
    id: 'pc_lighthouse',
    img: './ui/stamp-event-star.jpg',
    titleZh: '海角灯塔与星河',
    titleEn: 'Starry Cape Lighthouse',
    placeZh: '北纬星海角',
    placeEn: 'Starlight Cape',
    noteZh: '昨晚爬上了高高的白灯塔，流星一颗接一颗掉进海里，帮你许了个愿喵。',
    noteEn: 'Climbed the white lighthouse last night and wished on a falling star for you.',
    souvenirIcon: '⭐',
    souvenirZh: '星光海玻璃',
    souvenirEn: 'Starlight Sea Glass',
  },
  {
    id: 'pc_tram',
    img: './ui/card-sakura.jpg',
    titleZh: '樱花海边小电车',
    titleEn: 'Sakura Seaside Tram',
    placeZh: '春风海岸线',
    placeEn: 'Spring Breeze Line',
    noteZh: '叮叮当当的复古电车贴着海面开，风把粉色的花瓣吹了我满鼻子！',
    noteEn: 'Rode the red seaside tram while sakura petals drifted right onto my nose!',
    souvenirIcon: '🌸',
    souvenirZh: '樱花车票夹',
    souvenirEn: 'Sakura Tram Ticket',
  },
  {
    id: 'pc_onsen',
    img: './ui/event-snow-banner.jpg',
    titleZh: '雪国露天温泉',
    titleEn: 'Snowy Hot Spring',
    placeZh: '白雪山间汤',
    placeEn: 'Snowpeak Onsen',
    noteZh: '在飘雪的木池边烤着暖气打盹，头顶的小橘子居然一直没掉下来～',
    noteEn: 'Napped beside a steaming snowy spring with a tiny tangerine on my head.',
    souvenirIcon: '🍊',
    souvenirZh: '温泉小橘子',
    souvenirEn: 'Onsen Tangerine',
  },
  {
    id: 'pc_whale',
    img: './ui/card-star.jpg',
    titleZh: '蓝眼泪与夜海鲸鱼',
    titleEn: 'Moonlit Sea Whale',
    placeZh: '微光蓝海湾',
    placeEn: 'Bioluminescent Bay',
    noteZh: '划着小木船在发光的海面漂流，一只温柔的大鲸鱼悄悄浮起来跟我打招呼！',
    noteEn: 'A gentle glowing whale surfaced right beside my little rowboat tonight!',
    souvenirIcon: '🐚',
    souvenirZh: '夜光月牙贝',
    souvenirEn: 'Moonlit Shell',
  },
  {
    id: 'pc_windmill',
    img: './ui/stamp-spring.jpg',
    titleZh: '风车向日葵山坡',
    titleEn: 'Sunflower Windmill Hill',
    placeZh: '向阳风车丘',
    placeEn: 'Sunlit Windmill Hill',
    noteZh: '戴着小草帽在金灿灿的向日葵地里散步，大风车转呀转，全是阳光的味道。',
    noteEn: 'Strolled through golden sunflowers under a lazy wooden windmill.',
    souvenirIcon: '🌻',
    souvenirZh: '向阳干花束',
    souvenirEn: 'Dried Sunflower',
  },
  {
    id: 'pc_bakery',
    img: './ui/stamp-rain.jpg',
    titleZh: '雨夜海港面包房',
    titleEn: 'Rainy Harbor Bakery',
    placeZh: '黄油小渔港',
    placeEn: 'Butter Harbor',
    noteZh: '下小雨啦，撑着小伞趴在暖黄橱窗外闻刚出炉的可颂，老板还分了我一小块！',
    noteEn: 'Peeked into a warm harbor bakery in the rain—the baker shared a warm crumb!',
    souvenirIcon: '🥨',
    souvenirZh: '黄油挂饰铃',
    souvenirEn: 'Bakery Brass Bell',
  },
  {
    id: 'pc_torii',
    img: './ui/card-wood.jpg',
    titleZh: '秋枫古道与红鸟居',
    titleEn: 'Autumn Maple Shrine',
    placeZh: '红叶山阶',
    placeEn: 'Crimson Steps',
    noteZh: '石阶上铺满了沙沙作响的红枫叶，我扑了好半天，带回一片最红的送你。',
    noteEn: 'Chased swirling red maple leaves on mossy steps and saved the brightest one.',
    souvenirIcon: '🍁',
    souvenirZh: '压花红枫书签',
    souvenirEn: 'Pressed Maple Leaf',
  },
  {
    id: 'pc_balloon',
    img: './ui/stamp-island.jpg',
    titleZh: '云端热气球日出',
    titleEn: 'Cloud Balloon Sunrise',
    placeZh: '粉云海天际',
    placeEn: 'Rose Cloud Horizon',
    noteZh: '偷偷搭上了彩色的热气球！从云朵上看下去，咱们的浮岛像一颗绿宝石。',
    noteEn: 'Floated above pink sunrise clouds—our island looks like a tiny emerald below!',
    souvenirIcon: '🎈',
    souvenirZh: '云朵小风铃',
    souvenirEn: 'Cloud Wind Chime',
  },
];

function defaultState(): CatTravelState {
  return {
    status: 'home',
    packedItem: 'croissant',
    departedAt: 0,
    returnAt: 0,
    tripsCount: 0,
    lastSeenAt: Date.now(),
    album: [],
    souvenirs: [],
  };
}

export function loadCatTravelState(): CatTravelState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as Partial<CatTravelState>;
    return {
      status: parsed.status === 'traveling' ? 'traveling' : 'home',
      packedItem: PACK_ITEMS.some((i) => i.id === parsed.packedItem) ? (parsed.packedItem as PackItemId) : 'croissant',
      departedAt: typeof parsed.departedAt === 'number' ? parsed.departedAt : 0,
      returnAt: typeof parsed.returnAt === 'number' ? parsed.returnAt : 0,
      tripsCount: typeof parsed.tripsCount === 'number' ? parsed.tripsCount : 0,
      lastSeenAt: typeof parsed.lastSeenAt === 'number' ? parsed.lastSeenAt : Date.now(),
      album: Array.isArray(parsed.album) ? parsed.album : [],
      souvenirs: Array.isArray(parsed.souvenirs) ? parsed.souvenirs : [],
    };
  } catch {
    return defaultState();
  }
}

export function saveCatTravelState(st: CatTravelState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
  } catch {
    // 忽略无存储权限环境
  }
}

function pickPostcardId(st: CatTravelState, itemId: PackItemId | null): string {
  const owned = new Set(st.album.map((a) => a.id));
  const item = PACK_ITEMS.find((p) => p.id === itemId);
  const allIds = POSTCARD_DEFS.map((p) => p.id);

  // 优先抽选该行囊物品偏爱且未收集过的明信片
  if (item && item.favors.length > 0) {
    const favoredNew = item.favors.filter((id) => !owned.has(id));
    if (favoredNew.length > 0 && Math.random() < 0.78) {
      return favoredNew[Math.floor(Math.random() * favoredNew.length)];
    }
  }
  // 其次高概率优先发现尚未收集的新风景（降低重复挫败感）
  const unowned = allIds.filter((id) => !owned.has(id));
  if (unowned.length > 0 && Math.random() < 0.82) {
    return unowned[Math.floor(Math.random() * unowned.length)];
  }
  // 否则若行囊有偏好，60% 落入偏好，40% 全随机
  if (item && item.favors.length > 0 && Math.random() < 0.6) {
    return item.favors[Math.floor(Math.random() * item.favors.length)];
  }
  return allIds[Math.floor(Math.random() * allIds.length)];
}

/**
 * 推进离线旅行时钟：
 *  1. 若正在出海且已过 returnAt → 结算归来，生成 1 张新明信片与伴手礼（标记 unread: true）
 *  2. 若在家且离线超过 4 小时（且此前至少出过 1 次海或已建岛）→ 爱自由的芝麻悄悄溜出去玩了一趟并带回明信片！
 */
export function tickCatTravel(now = Date.now()): { state: CatTravelState; arrivedNew: boolean } {
  const st = loadCatTravelState();
  let arrivedNew = false;

  if (st.status === 'traveling' && st.returnAt > 0 && now >= st.returnAt) {
    const pickedId = pickPostcardId(st, st.packedItem);
    st.album.unshift({
      id: pickedId,
      receivedAt: st.returnAt,
      packUsed: st.packedItem,
      unread: true,
    });
    // 最多保留最近 40 张旅行记忆，避免 localStorage 膨胀
    if (st.album.length > 40) st.album.length = 40;
    if (!st.souvenirs.includes(pickedId)) st.souvenirs.push(pickedId);
    st.status = 'home';
    st.departedAt = 0;
    st.returnAt = 0;
    st.tripsCount += 1;
    arrivedNew = true;
  } else if (st.status === 'home' && st.tripsCount > 0 && now - st.lastSeenAt >= 4 * 3600 * 1000) {
    // 离线超过 4 小时：芝麻自己划船出去兜了风，悄悄寄回一张明信片
    const pickedId = pickPostcardId(st, st.packedItem);
    st.album.unshift({
      id: pickedId,
      receivedAt: now,
      packUsed: st.packedItem,
      unread: true,
    });
    if (st.album.length > 40) st.album.length = 40;
    if (!st.souvenirs.includes(pickedId)) st.souvenirs.push(pickedId);
    st.tripsCount += 1;
    arrivedNew = true;
  }

  st.lastSeenAt = now;
  saveCatTravelState(st);
  return { state: st, arrivedNew };
}

export function setCatPackItem(itemId: PackItemId): CatTravelState {
  const st = loadCatTravelState();
  st.packedItem = itemId;
  saveCatTravelState(st);
  return st;
}

/**
 * 送芝麻坐小木船出海：
 *  - 第 1 次出海：仅需 30 秒（让玩家立刻体验到收明信片的治愈瞬间）
 *  - 第 2 次起：真实离线时间 2~3.5 小时（旅行青蛙式慢期待）
 */
export function sendCatToSea(now = Date.now()): CatTravelState {
  const st = loadCatTravelState();
  if (st.status === 'traveling') return st;
  const durationMs =
    st.tripsCount === 0
      ? 30 * 1000
      : Math.round((2 + Math.random() * 1.5) * 3600 * 1000);
  st.status = 'traveling';
  st.departedAt = now;
  st.returnAt = now + durationMs;
  st.lastSeenAt = now;
  saveCatTravelState(st);
  return st;
}

export function markAllPostcardsRead(): CatTravelState {
  const st = loadCatTravelState();
  let changed = false;
  for (const card of st.album) {
    if (card.unread) {
      card.unread = false;
      changed = true;
    }
  }
  if (changed) saveCatTravelState(st);
  return st;
}

export function hasUnreadPostcards(): boolean {
  const st = loadCatTravelState();
  return st.album.some((c) => c.unread);
}

export function getPostcardDef(id: string): PostcardDef | undefined {
  return POSTCARD_DEFS.find((p) => p.id === id);
}

export function formatRemainingTime(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec < 60) return tr(`${sec} 秒后归来`, `Back in ${sec}s`);
  const min = Math.floor(sec / 60);
  const h = Math.floor(min / 60);
  const remMin = min % 60;
  if (h > 0) return tr(`约 ${h} 小时 ${remMin} 分后归来`, `Back in ~${h}h ${remMin}m`);
  return tr(`约 ${min} 分钟后归来`, `Back in ~${min}m`);
}
