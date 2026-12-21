// ---------------------------------------------------------------------------
// 《浮岛手账》纯前端收藏系统（免后端，localStorage 永久留存）：
//   1. NPC 心意柜：8 件来自小镇居民与小动物的手作纪念小礼物
//   2. 四季与活动邮戳册：登岛纪念章 + 四季天气邮戳 + 小红书活动限定金戳
// ---------------------------------------------------------------------------

import { tr } from '../core/i18n';

export interface KeepsakeDef {
  id: string;
  name: string;
  giver: string;
  note: string;
  hint: string;
  accent: string;
  /** 可选自定义图片路径（放入 public/ui/gifts/<id>.png 即可自动替换为手绘大图） */
  imagePath: string;
  /** 精致手绘风微缩物件矢量插画（默认兜底） */
  svg: string;
}

export interface StampDef {
  id: string;
  serial: string;
  title: string;
  en: string;
  desc: string;
  poem: string;
  hint: string;
  artImage: string;
  color: string;
  tilt: number;
  isEvent?: boolean;
  iconSvg: string;
}

export interface KeepsakeState {
  gifts: Record<string, string>; // id -> unlocked date string (YYYY.MM.DD)
  stamps: Record<string, string>; // id -> unlocked date string (YYYY.MM.DD)
}

const STORAGE_KEY = 'moonlight-town:keepsakes:v1';

export const KEEPSAKE_DEFS: KeepsakeDef[] = [
  {
    id: 'croissant_pin',
    name: tr('黄油牛角包胸针', 'Butter Croissant Pin'),
    giver: tr('奶油泡芙', 'Baker Puff'),
    note: tr(
      '刚出炉还带着麦香的小小胸针，谢谢你把第一栋小屋建在海风吹得到的地方，以后也请常来烘焙坊坐坐呀！',
      'Warm from the oven! Thanks for building the very first cottage where the sea breeze reaches — drop by the bakery anytime!',
    ),
    hint: tr('在岛上建起第一座海边小屋', 'Build your first seaside cottage'),
    accent: '#d98c54',
    imagePath: './ui/gifts/croissant_pin.png',
    svg: `<svg viewBox="0 0 64 64"><defs><radialGradient id="g-cr" cx="40%" cy="32%" r="68%"><stop offset="0%" stop-color="#ffe5b4"/><stop offset="55%" stop-color="#e39c58"/><stop offset="100%" stop-color="#b56c32"/></radialGradient></defs><ellipse cx="32" cy="48" rx="20" ry="6" fill="rgba(120,75,45,0.16)"/><path d="M12 39c2-11 10-20 20-20s18 9 20 20c-4 4-9 2-11-2-3 4-15 4-18 0-2 4-7 6-11 2z" fill="url(#g-cr)" stroke="#8c5024" stroke-width="2" stroke-linejoin="round"/><path d="M23 22c-2 6-1 13 2 16M41 22c2 6 1 13-2 16M32 19v20" stroke="#9e5d2d" stroke-width="1.8" stroke-linecap="round" opacity="0.65"/><circle cx="27" cy="27" r="2" fill="#fff7e2" opacity="0.8"/><circle cx="36" cy="25" r="1.4" fill="#fff7e2" opacity="0.75"/></svg>`,
  },
  {
    id: 'sakura_pebble',
    name: tr('樱花海滩小石子', 'Sakura Beach Pebble'),
    giver: tr('三花小猫', 'Calico Cat'),
    note: tr(
      '喵呜~ 这是我在海边石头缝里挑了好久才找到的粉白色鹅卵石，摸起来暖呼呼的，送给最温柔的岛主。',
      'Meow~ I searched all morning along the shore for this warm pink-and-white pebble. It is yours now!',
    ),
    hint: tr('摸摸岛上的小猫，或种下一棵树', 'Pet a cat or plant a tree on your island'),
    accent: '#df7e9c',
    imagePath: './ui/gifts/sakura_pebble.png',
    svg: `<svg viewBox="0 0 64 64"><defs><radialGradient id="g-st" cx="38%" cy="32%" r="65%"><stop offset="0%" stop-color="#fff8f2"/><stop offset="60%" stop-color="#f2d6d0"/><stop offset="100%" stop-color="#cfa8a2"/></radialGradient></defs><ellipse cx="32" cy="48" rx="19" ry="5.5" fill="rgba(120,75,85,0.16)"/><path d="M14 38c-1-10 8-19 19-19 12 0 19 8 18 18-1 8-9 11-19 11-10 0-17-3-18-10z" fill="url(#g-st)" stroke="#9e7874" stroke-width="1.8"/><g transform="translate(33 32)" fill="#f49ab6" stroke="#c96a88" stroke-width="0.9"><circle cx="0" cy="-6" r="4.2"/><circle cx="5.7" cy="-1.8" r="4.2"/><circle cx="3.5" cy="4.8" r="4.2"/><circle cx="-3.5" cy="4.8" r="4.2"/><circle cx="-5.7" cy="-1.8" r="4.2"/><circle cx="0" cy="0" r="2.8" fill="#ffe082" stroke="none"/></g></svg>`,
  },
  {
    id: 'carousel_musicbox',
    name: tr('微缩木马八音盒', 'Carousel Music Box'),
    giver: tr('布丁小朋友', 'Little Pudding'),
    note: tr(
      '转一下发条就会叮叮咚咚唱起童话曲子！我最喜欢骑着粉色小木马看大家在广场上散步啦~',
      'Wind the key and it chimes a storybook tune! Riding the pink pony while everyone strolls by is my favorite.',
    ),
    hint: tr('在岛上安放「旋转木马」或 2 处生活设施', 'Place a Carousel or 2 cozy decor items'),
    accent: '#d87f9f',
    imagePath: './ui/gifts/carousel_musicbox.png',
    svg: `<svg viewBox="0 0 64 64"><ellipse cx="32" cy="52" rx="18" ry="5" fill="rgba(120,75,85,0.16)"/><rect x="16" y="42" width="32" height="9" rx="4" fill="#d99a6c" stroke="#8a5634" stroke-width="1.8"/><rect x="20" y="45" width="24" height="3" rx="1.5" fill="#f7deb8"/><path d="M14 25l18-11 18 11z" fill="#f5a5be" stroke="#b86480" stroke-width="1.8" stroke-linejoin="round"/><path d="M22 25l10-11 10 11z" fill="#fff8ec" opacity="0.85"/><line x1="32" y1="25" x2="32" y2="42" stroke="#d9a84e" stroke-width="2.4"/><path d="M24 35c2-4 7-5 11-3 2 1 4 0 5-2 1 3-1 6-4 7l1 5h-3l-1-4h-5l-1 4h-3l1-5z" fill="#fffaf2" stroke="#8a6c5e" stroke-width="1.4" stroke-linejoin="round"/><circle cx="32" cy="12" r="2.6" fill="#f2c45a" stroke="#a67824" stroke-width="1.2"/></svg>`,
  },
  {
    id: 'cloud_crayon',
    name: tr('云朵手绘蜡笔盒', 'Cloud Crayon Box'),
    giver: tr('小草莓和妈妈', 'Berry & Mom'),
    note: tr(
      '我们坐在热气球和野餐垫上，把海岛的天空画进了这盒蜡笔里。你想要什么颜色的下午，都可以画出来哦！',
      'We sketched the island sky from the hot-air balloon and packed every pastel shade into this little box.',
    ),
    hint: tr('安放「马卡龙热气球」或「草莓野餐垫」', 'Place a Hot-Air Balloon or Picnic Blanket'),
    accent: '#7ea8cc',
    imagePath: './ui/gifts/cloud_crayon.png',
    svg: `<svg viewBox="0 0 64 64"><ellipse cx="32" cy="51" rx="19" ry="5" fill="rgba(90,95,120,0.16)"/><rect x="15" y="25" width="34" height="25" rx="5" fill="#fff6e6" stroke="#b38866" stroke-width="1.8"/><rect x="20" y="16" width="5" height="14" rx="2" fill="#f28fa8" stroke="#a6526a" stroke-width="1.3"/><rect x="27" y="13" width="5" height="17" rx="2" fill="#f7cc6b" stroke="#b3842d" stroke-width="1.3"/><rect x="34" y="15" width="5" height="15" rx="2" fill="#85cbb8" stroke="#4c8c7b" stroke-width="1.3"/><rect x="41" y="18" width="5" height="12" rx="2" fill="#8bb9e3" stroke="#537ea6" stroke-width="1.3"/><path d="M23 39a5 5 0 0 1 4-4.8 6 6 0 0 1 11 1.2 4.2 4.2 0 0 1 2 8H24a4.2 4.2 0 0 1-1-4.4z" fill="#ffffff" stroke="#d4b89c" stroke-width="1.3"/></svg>`,
  },
  {
    id: 'swan_snowglobe',
    name: tr('天鹅湖水晶球', 'Swan Lake Snowglobe'),
    giver: tr('白发老船长', 'Old Captain'),
    note: tr(
      '年轻时走过很多港口，还是最喜欢你挖的这片小池塘。轻轻晃一晃，里面的小天鹅就会在星光里转圈圈。',
      'Sailed past a hundred harbors, yet I like your quiet little pond best. Give it a gentle shake to watch the swan glide.',
    ),
    hint: tr('在岛上安放一处水景', 'Paint a pond or place a water prop'),
    accent: '#6fa9b8',
    imagePath: './ui/gifts/swan_snowglobe.png',
    svg: `<svg viewBox="0 0 64 64"><defs><radialGradient id="g-gl" cx="35%" cy="28%" r="65%"><stop offset="0%" stop-color="#ffffff"/><stop offset="55%" stop-color="#d8f0f7"/><stop offset="100%" stop-color="#96c9db"/></radialGradient></defs><ellipse cx="32" cy="53" rx="16" ry="4.5" fill="rgba(70,95,115,0.18)"/><circle cx="32" cy="29" r="18" fill="url(#g-gl)" stroke="#7aa8ba" stroke-width="1.8"/><path d="M18 37c4 4 24 4 28 0-2 5-8 8-14 8s-12-3-14-8z" fill="#82bfd4" opacity="0.65"/><path d="M24 34c0 3 3.5 4.8 8.5 4.8 4.8 0 8.5-2 8.5-5.2 0-2-1.8-3.2-4.2-3.2-1.8 0-2.6.8-3.6 1.5.5-3 3-5.6 3-8.2a3.1 3.1 0 0 0-6-1.2" fill="#fffdf8" stroke="#6f808c" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M36.5 23l2.8 1-2.5 1.2z" fill="#f09248"/><path d="M20 45h24l3 7H17z" fill="#b87e52" stroke="#7d4f2d" stroke-width="1.7" stroke-linejoin="round"/><circle cx="24" cy="21" r="1.5" fill="#ffffff"/><circle cx="40" cy="19" r="1.2" fill="#ffffff"/></svg>`,
  },
  {
    id: 'sea_glass_lantern',
    name: tr('海玻璃小夜灯', 'Sea-Glass Nightlight'),
    giver: tr('海风与苏打', 'Breeze & Soda'),
    note: tr(
      '月夜里我们一起散步时捡到的薄荷色海玻璃，装上暖黄小灯芯以后，整条海岸线都变得温柔起来了。',
      'Mint sea glass we found on a moonlit walk — with a tiny warm bulb inside, it softens the whole coastline.',
    ),
    hint: tr('切换至「月夜」天色，或安放「月亮花灯 / 篝火露营」', 'Switch to Night or place a Moon Lamp / Campfire'),
    accent: '#63a89a',
    imagePath: './ui/gifts/sea_glass_lantern.png',
    svg: `<svg viewBox="0 0 64 64"><defs><radialGradient id="g-lt" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#fff8c4"/><stop offset="65%" stop-color="#9fe0cf" stop-opacity="0.75"/><stop offset="100%" stop-color="#69b5a4" stop-opacity="0.2"/></radialGradient></defs><ellipse cx="32" cy="53" rx="15" ry="4.5" fill="rgba(70,100,95,0.18)"/><circle cx="32" cy="34" r="16" fill="url(#g-lt)"/><path d="M25 18a7 7 0 0 1 14 0" fill="none" stroke="#856348" stroke-width="2" stroke-linecap="round"/><rect x="21" y="21" width="22" height="26" rx="6" fill="rgba(182,235,222,0.55)" stroke="#5b968a" stroke-width="1.8"/><rect x="23" y="18" width="18" height="5" rx="2" fill="#9c7352" stroke="#6e4d34" stroke-width="1.4"/><rect x="22" y="45" width="20" height="6" rx="2.5" fill="#9c7352" stroke="#6e4d34" stroke-width="1.4"/><path d="M32 27c3 4 4 6.5 4 9a4 4 0 1 1-8 0c0-2.5 1-5 4-9z" fill="#ffdf78" stroke="#d99636" stroke-width="1.2"/></svg>`,
  },
  {
    id: 'wisteria_bookmark',
    name: tr('紫藤干花书签', 'Pressed Wisteria Bookmark'),
    giver: tr('薄荷花艺师', 'Mint Florist'),
    note: tr(
      '把花架上最轻盈的一串小花压进绵纸里做成书签，夹在你的海岛手账里，翻开的时候还会有淡淡花香。',
      'Pressed the lightest wisteria sprig into cotton paper — tuck it inside your Island Journal for a faint floral scent.',
    ),
    hint: tr('种下一丛花艺，或安放「花藤秋千」', 'Plant flowers or place a Garden Swing'),
    accent: '#9f82c4',
    imagePath: './ui/gifts/wisteria_bookmark.png',
    svg: `<svg viewBox="0 0 64 64"><ellipse cx="32" cy="54" rx="14" ry="4" fill="rgba(105,85,125,0.16)"/><rect x="20" y="11" width="24" height="40" rx="4" fill="#fffaf0" stroke="#b59e84" stroke-width="1.8"/><circle cx="32" cy="17" r="2.2" fill="#d9c0a3"/><path d="M32 14c-3-4-8-3-6 1M32 14c3-4 8-3 6 1" fill="none" stroke="#d4889e" stroke-width="1.8" stroke-linecap="round"/><path d="M32 23v19" stroke="#7aa67e" stroke-width="1.6" stroke-linecap="round"/><circle cx="29" cy="27" r="3" fill="#c3a4e3"/><circle cx="35" cy="28" r="2.8" fill="#d2b7ed"/><circle cx="30" cy="33" r="2.7" fill="#b492d9"/><circle cx="34" cy="35" r="2.5" fill="#c9ade8"/><circle cx="32" cy="40" r="2.2" fill="#dfcbf5"/></svg>`,
  },
  {
    id: 'wishing_coin',
    name: tr('月光许愿纪念币', 'Moonlight Wishing Coin'),
    giver: tr('橘子婆婆', 'Granny Yuzu'),
    note: tr(
      '孩子们总爱往喷泉里抛硬币许愿，老婆婆也偷偷为你留了一枚亮晶晶的月光金币——愿你的小岛永远没有烦恼。',
      'The kids love tossing coins into the fountain, so I kept a shiny gold one just for you — may your island stay carefree.',
    ),
    hint: tr('安放「许愿喷泉」，或让小镇拥有 3 座小屋', 'Place a Wishing Fountain or build 3 cottages'),
    accent: '#d9a441',
    imagePath: './ui/gifts/wishing_coin.png',
    svg: `<svg viewBox="0 0 64 64"><defs><radialGradient id="g-cn" cx="35%" cy="30%" r="68%"><stop offset="0%" stop-color="#fff4bf"/><stop offset="55%" stop-color="#f0c35b"/><stop offset="100%" stop-color="#c2892c"/></radialGradient></defs><ellipse cx="32" cy="52" rx="16" ry="4.5" fill="rgba(130,95,40,0.18)"/><circle cx="32" cy="31" r="18" fill="url(#g-cn)" stroke="#9e6d24" stroke-width="2"/><circle cx="32" cy="31" r="13.5" fill="none" stroke="#fff2b8" stroke-width="1.3" stroke-dasharray="2.5 2"/><path d="M35.5 22.5a9.2 9.2 0 1 0 5.4 15.6 7.4 7.4 0 1 1-5.4-15.6z" fill="#fff7d6" stroke="#b37b24" stroke-width="1.1"/><circle cx="39" cy="25.5" r="1.7" fill="#fff7d6"/></svg>`,
  },
  {
    id: 'wooden_bird_charm',
    name: tr('蓝羽小鸟木雕', 'Driftwood Bluebird'),
    giver: tr('海风书店老板', 'Harbor Books'),
    note: tr(
      '用海边漂流木慢慢雕出的小蓝鸟，涂了淡淡的天海蓝颜料。放在书桌或窗台上，就像随时能听见海鸥唱歌。',
      'Whittled from driftwood and painted sea-sky blue. Set it on your sill and you can almost hear the gulls.',
    ),
    hint: tr('在岛上建起 2 座小屋，或铺设一条街巷', 'Build 2 cottages or paint a path'),
    accent: '#6e94b2',
    imagePath: './ui/gifts/wooden_bird_charm.png',
    svg: `<svg viewBox="0 0 64 64"><circle cx="32" cy="34" r="18" fill="#e8d4b8" stroke="#967452" stroke-width="2"/></svg>`,
  },
  {
    id: 'cat_bell_charm',
    name: tr('芝麻的樱花铜铃', "Sesame's Sakura Bell"),
    giver: tr('芝麻', 'Sesame'),
    note: tr(
      '叮铃铃~ 这是《浮岛猫报》报童芝麻同款的小铜铃，系着粉丝带和一朵小樱花！以后岛上有新鲜事，我都会第一时间跑来告诉你喵~',
      "Jingle-jingle~ A tiny brass bell tied with a pink ribbon and sakura petal, just like mine! I'll always bring you the freshest island news, meow~",
    ),
    hint: tr('登岛即可收到的报童见面礼', 'Welcome gift upon arriving on your island'),
    accent: '#e08ca2',
    imagePath: './ui/gifts/cat_bell_charm.png',
    svg: `<svg viewBox="0 0 64 64"><circle cx="32" cy="36" r="16" fill="#f0c35b" stroke="#9e6d24" stroke-width="2"/></svg>`,
  },
];

export const STAMP_DEFS: StampDef[] = [
  {
    id: 'stamp_island',
    serial: 'NO.01',
    title: tr('浮岛初登岸', 'First Landfall'),
    en: 'DRIFT DIARY · ARRIVAL',
    desc: tr('第一次乘船踏上属于自己的海岛，海风与灯塔签发了这份登岛纪念邮票。', 'Issued by the lighthouse on your very first landing.'),
    poem: tr(
      '风从南边的海面吹来，把第一缕落日铺在木栈道上。从今天起，这座孤岛有了你的名字，也有了慢慢亮起来的万家灯火。',
      'A southern breeze rolls across the pier as golden hour settles in. From today on, this quiet island carries your name and warm window lights.',
    ),
    hint: tr('开启你的浮岛记慢生活之旅', 'Begin your Drift Diary journey'),
    artImage: './ui/stamp-island.jpg',
    color: '#b8684b',
    tilt: -6,
    iconSvg: `<svg viewBox="0 0 24 24"><path d="M14.5 5a7 7 0 1 0 4.2 12 5.6 5.6 0 1 1-4.2-12z" fill="currentColor"/></svg>`,
  },
  {
    id: 'stamp_spring',
    serial: 'NO.02',
    title: tr('落樱初见', 'First Sakura'),
    en: 'SPRING · SAKURA',
    desc: tr('在满岛粉樱纷飞的午后盖下的春日邮戳。', 'Stamped on a breezy afternoon of drifting blossoms.'),
    poem: tr(
      '四月的海风总是带着一点甜味。粉白色的樱花瓣落在石板路、屋檐和小船上，连海浪拍岸的声音都变得轻柔起来。',
      'April winds taste a little sweet. Pale petals settle on cobblestones, eaves, and little wooden boats until even the tide sounds softer.',
    ),
    hint: tr('在天气面板体验一次「春樱」或「樱花雨」', 'Try Spring or Sakura Petals in the Sky menu'),
    artImage: './ui/stamp-spring.jpg',
    color: '#cc6888',
    tilt: 5,
    iconSvg: `<svg viewBox="0 0 24 24"><g fill="currentColor"><circle cx="12" cy="7" r="3"/><circle cx="16.5" cy="10.5" r="3"/><circle cx="14.8" cy="15.8" r="3"/><circle cx="9.2" cy="15.8" r="3"/><circle cx="7.5" cy="10.5" r="3"/></g><circle cx="12" cy="12" r="2" fill="#fffaf0"/></svg>`,
  },
  {
    id: 'stamp_rain',
    serial: 'NO.03',
    title: tr('跨海长虹', 'Sea Rainbow'),
    en: 'SUNSHOWER · RAINBOW',
    desc: tr('温柔的太阳雨停歇之前，海天之间悄悄升起一道七彩长虹。', 'A gentle sunshower bends sunlight into a rainbow over the sea.'),
    poem: tr(
      '午后突如其来的阵雨打湿了窗台上的小花，却没有淋湿好心情。抬头望向灯塔外的大海，阳光正悄悄把雨雾折成一道彩虹。',
      'A brief afternoon shower mists the windowboxes without dampening spirits. Beyond the lighthouse, sunlight quietly folds the mist into a rainbow.',
    ),
    hint: tr('在天气面板体验一次「太阳雨」', 'Try Rain in the Sky menu'),
    artImage: './ui/stamp-rain.jpg',
    color: '#5a8fb8',
    tilt: -4,
    iconSvg: `<svg viewBox="0 0 24 24"><path d="M4 16a8 8 0 0 1 16 0M7 16a5 5 0 0 1 10 0M10 16a2 2 0 0 1 4 0" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`,
  },
  {
    id: 'stamp_winter',
    serial: 'NO.04',
    title: tr('初雪降临', 'First Snowfall'),
    en: 'FIRST SNOW · WINTER',
    desc: tr('细雪轻轻落在红瓦屋顶和松树梢上，小岛变成了温暖的雪国童话。', 'Soft snow dusts the red roofs and pine tips.'),
    poem: tr(
      '当第一片雪花落在烘焙坊温暖的屋檐上，整座海岛忽然安静了下来。壁炉升起袅袅白烟，冬天原来也可以这样柔软。',
      'When the first snowflake lands on the warm bakery eaves, the whole island hushes. Hearth smoke curls upward — winter can be gentle too.',
    ),
    hint: tr('在天气面板切换至「冬雪」时节', 'Switch to Winter in the Sky menu'),
    artImage: './ui/stamp-winter.jpg',
    color: '#5c93b8',
    tilt: 6,
    iconSvg: `<svg viewBox="0 0 24 24"><path d="M12 4v16M5 8l14 8M19 8L5 16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/></svg>`,
  },
  {
    id: 'stamp_night',
    serial: 'NO.05',
    title: tr('星夜许愿', 'Starlight Wish'),
    en: 'STARLIGHT · NIGHT',
    desc: tr('屋檐亮起暖黄灯火，抬头就能看见悄悄划过海面的流星。', 'Warm eaves glow below as shooting stars streak across the bay.'),
    poem: tr(
      '夜色温柔地包裹住海岛，灯塔的光束扫过浪花，天上的星星排成了小猫的轮廓。此刻许下的愿望，一定会被月光听见。',
      'Night wraps the island in velvet while the lighthouse sweeps the waves. Make a quiet wish — the moonlight is listening.',
    ),
    hint: tr('切换至「月夜」天色', 'Switch to Night in the Sky menu'),
    artImage: './ui/stamp-night.jpg',
    color: '#4e5f96',
    tilt: -5,
    iconSvg: `<svg viewBox="0 0 24 24"><path d="M12 4l2.1 5.4L19.5 11l-5.4 1.6L12 18l-2.1-5.4L4.5 11l5.4-1.6z" fill="currentColor"/></svg>`,
  },
  {
    id: 'stamp_event_snow',
    serial: 'SP.01',
    title: tr('冬天的第一场雪', 'First Snow of Winter'),
    en: 'EVENT · 2026',
    desc: tr('第一期冬雪筑岛征集专属珍藏邮票。', 'Special edition stamp from Event 01: First Snow.'),
    poem: tr(
      '感谢你在这个冬天，亲手搭起一座下着初雪的童话海岛，并把它分享给远方的旅人。这枚冰蓝雪花邮戳，只属于参与过这场冬日之约的你。',
      'Thank you for building a snowy storybook island and sharing it with fellow travelers. This frost-blue stamp marks our winter gathering.',
    ),
    hint: tr('参与初雪活动或领取礼券即可珍藏', 'Join the First Snow event in the Bulletin'),
    artImage: './ui/stamp-event-snow.jpg',
    color: '#3f7ea8',
    tilt: 4,
    isEvent: true,
    iconSvg: `<svg viewBox="0 0 24 24"><path d="M12 3.5l2.4 5 5.4.8-3.9 3.8.9 5.4-4.8-2.6-4.8 2.6.9-5.4-3.9-3.8 5.4-.8z" fill="currentColor"/></svg>`,
  },
  {
    id: 'stamp_event_star',
    serial: 'SP.02',
    title: tr('我心中的小岛', 'My Drift Island'),
    en: 'DREAM ISLAND · GOLD',
    desc: tr('长期筑梦打卡专属珍藏金票。', 'Gold-foil keepsake stamp from the Open Showcase.'),
    poem: tr(
      '每个人心里都藏着一座没有烦恼的海岛。谢谢你把心底最柔软的风景画成了现实，愿这座星海小岛永远为你留一盏温暖的灯。',
      'Everyone carries a carefree island in their heart. Thank you for bringing yours to life — may its harbor light stay warm for you.',
    ),
    hint: tr('参与长期筑梦打卡或领取礼券即可珍藏', 'Join the My Drift Island showcase in the Bulletin'),
    artImage: './ui/stamp-event-star.jpg?v=2',
    color: '#b8822c',
    tilt: -7,
    isEvent: true,
    iconSvg: `<svg viewBox="0 0 24 24"><path d="M12 19s-6.5-4.1-6.5-8.8A3.8 3.8 0 0 1 12 7.7a3.8 3.8 0 0 1 6.5 2.5C18.5 14.9 12 19 12 19z" fill="currentColor"/></svg>`,
  },
];

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

export function readKeepsakeState(): KeepsakeState {
  const fallback: KeepsakeState = {
    gifts: {},
    stamps: { stamp_island: todayStr() },
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      saveKeepsakeState(fallback);
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<KeepsakeState>;
    const state: KeepsakeState = {
      gifts: parsed.gifts && typeof parsed.gifts === 'object' ? { ...parsed.gifts } : {},
      stamps: parsed.stamps && typeof parsed.stamps === 'object' ? { ...parsed.stamps } : {},
    };
    if (!state.stamps.stamp_island) {
      state.stamps.stamp_island = todayStr();
      saveKeepsakeState(state);
    }
    return state;
  } catch {
    return fallback;
  }
}

export function saveKeepsakeState(state: KeepsakeState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function unlockKeepsake(id: string): KeepsakeDef | null {
  const def = KEEPSAKE_DEFS.find((g) => g.id === id);
  if (!def) return null;
  const state = readKeepsakeState();
  if (state.gifts[id]) return null;
  state.gifts[id] = todayStr();
  saveKeepsakeState(state);
  return def;
}

export function unlockStamp(id: string): StampDef | null {
  const def = STAMP_DEFS.find((s) => s.id === id);
  if (!def) return null;
  const state = readKeepsakeState();
  if (state.stamps[id]) return null;
  state.stamps[id] = todayStr();
  saveKeepsakeState(state);
  return def;
}

export interface WorldUnlockProbe {
  houseCount: number;
  entities: { kind: string; variant?: number }[];
  season: string;
  weather: string;
  preset: string;
}

/** 扫描当前岛屿状态，自动发放玩家已达成条件的心意小礼物与四季邮戳 */
export function evaluateWorldUnlocks(
  probe: WorldUnlockProbe,
  isInitialScan = false,
): {
  newGifts: KeepsakeDef[];
  newStamps: StampDef[];
} {
  const newGifts: KeepsakeDef[] = [];
  const newStamps: StampDef[] = [];
  const tryGift = (id: string) => {
    const g = unlockKeepsake(id);
    if (g) newGifts.push(g);
  };
  const tryStamp = (id: string) => {
    const s = unlockStamp(id);
    if (s) newStamps.push(s);
  };

  // 初次登岛只赠 2 件见面礼，留出 8 个空位让玩家在亲手建设和体验四季时慢慢填满，更有收藏期待感
  tryGift('cat_bell_charm');
  if (probe.houseCount >= 1) tryGift('croissant_pin');
  if (isInitialScan) {
    return { newGifts, newStamps };
  }

  let treeCount = 0;
  let flowerCount = 0;
  let pondCount = 0;
  let lampCount = 0;
  let hasCarousel = false;
  let hasBalloonOrPicnic = false;
  let hasLanternOrCamp = false;
  let hasSwing = false;
  let hasFountain = false;

  for (const e of probe.entities) {
    if (e.kind === 'tree') treeCount++;
    else if (e.kind === 'flowers') flowerCount++;
    else if (e.kind === 'pond') pondCount++;
    else if (e.kind === 'lamp') {
      lampCount++;
      const v = e.variant ?? 0;
      if (v === 5) hasCarousel = true;
      if (v === 1 || v === 6) hasBalloonOrPicnic = true;
      if (v === 0 || v === 2) hasLanternOrCamp = true;
      if (v === 3) hasSwing = true;
      if (v === 4) hasFountain = true;
    }
  }

  if (treeCount >= 1) tryGift('sakura_pebble');
  if (hasCarousel || lampCount >= 2) tryGift('carousel_musicbox');
  if (hasBalloonOrPicnic) tryGift('cloud_crayon');
  if (pondCount >= 1) tryGift('swan_snowglobe');
  if (probe.preset === 'night' || hasLanternOrCamp) tryGift('sea_glass_lantern');
  if (flowerCount >= 1 || hasSwing) tryGift('wisteria_bookmark');
  if (hasFountain || probe.houseCount >= 3) tryGift('wishing_coin');
  if (probe.houseCount >= 2) tryGift('wooden_bird_charm');

  if (probe.season === 'spring' || probe.weather === 'petals') tryStamp('stamp_spring');
  if (probe.weather === 'rain') tryStamp('stamp_rain');
  if (probe.season === 'winter' || probe.weather === 'snow') tryStamp('stamp_winter');
  if (probe.preset === 'night') tryStamp('stamp_night');

  return { newGifts, newStamps };
}
