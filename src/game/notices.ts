// ---------------------------------------------------------------------------
// 《浮岛公告板》配置化数据中心：
//   - 所有「主题活动」「社区共创」「致岛主的一封信」「版本更新手记」「意见反馈」
//     均集中维护在此文件，后续新增活动或发新版只需增改配置即可自动同步顶部号外与公告板。
// ---------------------------------------------------------------------------

import { tr } from '../core/i18n';

export type NoticeCategory = 'events' | 'notes';
export type NoticeKind = 'event' | 'cocreate' | 'letter' | 'changelog' | 'feedback';

export interface NoticeReward {
  label: string;
  sub: string;
  image: string;
}

export interface NoticeStep {
  title: string;
  desc: string;
}

export interface NoticeAction {
  id: 'winter' | 'redeem' | 'copy_tag' | 'open_bottle';
  label: string;
  primary?: boolean;
  payload?: string;
}

export interface ChangelogEntry {
  version: string;
  date: string;
  tag: string;
  title: string;
  items: string[];
}

export interface NoticeItem {
  id: string;
  category: NoticeCategory;
  kind: NoticeKind;
  title: string;
  shortTitle: string;
  pill: string;
  pillTone?: 'hot' | 'soft' | 'new';
  period?: string;
  summary: string;
  banner: string;
  /** 活动打卡直领对应的限定画片 ID（解锁画片 + 对应 SP 邮票 + 限定奇观） */
  unlockSkinId?: 'event_snow' | 'event_star';
  rewards?: NoticeReward[];
  steps?: NoticeStep[];
  paragraphs?: string[];
  signOff?: string;
  changelogs?: ChangelogEntry[];
  actions?: NoticeAction[];
}

/** 官方社交媒体外链配置（填入真实链接后自动在「致岛主的一封信」底部显示） */
export interface SocialLink {
  label: string;
  url: string;
}

export const SOCIAL_LINKS: SocialLink[] = [
  { label: 'itch.io', url: 'https://elysianx1f.itch.io/' },
  { label: 'X (Twitter)', url: 'https://x.com/Elysianx1f' },
  { label: tr('开发者邮箱', 'Email'), url: 'mailto:elysianx139@gmail.com' },
];

/** 意见反馈配置（Web3Forms 每月免费 250 次，全部专留给玩家意见反馈） */
export const FEEDBACK_CONFIG = {
  email: 'elysianx139@gmail.com',
  web3formsKey: '73641c1e-ad9c-436a-a761-da125be4dafa',
  formUrl: '',
  channelHint: tr(
    '点「直接寄给芝麻」会直达作者邮箱，也可复制后在 X / 小红书 @官方',
    'Clicks send straight to the dev inbox, or tag @Elysianx1f on X / itch.io.',
  ),
};

/** 从小红书 / X / Bluesky / Reddit / Instagram / itch.io 分享文案或链接中提取合法帖子 URL */
export function extractXhsUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const domainPat =
    '(?:www\\.)?(?:xiaohongshu\\.com|xhslink\\.com|x\\.com|twitter\\.com|bsky\\.app|reddit\\.com|redd\\.it|instagram\\.com|threads\\.net|tiktok\\.com|[a-z0-9-]+\\.itch\\.io|itch\\.io)';
  const full = text.match(new RegExp(`https?:\\/\\/${domainPat}\\/[^\\s，。！？）】"'<>]+`, 'i'));
  if (full) return full[0];
  const bare = text.match(new RegExp(`${domainPat}\\/[^\\s，。！？）】"'<>]+`, 'i'));
  return bare ? `https://${bare[0]}` : null;
}

/** 通过 Web3Forms 静默投递到作者邮箱（未配 key 或网络异常时安全返回 false，绝不阻塞玩家） */
export async function submitToWeb3Forms(
  subject: string,
  fields: Record<string, string>,
): Promise<boolean> {
  const key = FEEDBACK_CONFIG.web3formsKey.trim();
  if (!key) return false;
  try {
    const res = await fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        access_key: key,
        subject,
        from_name: '浮岛记 · 报童芝麻',
        ...fields,
      }),
      keepalive: true,
    });
    const data = (await res.json().catch(() => null)) as { success?: boolean } | null;
    return !!data?.success;
  } catch {
    return false;
  }
}

export const NOTICE_ITEMS: NoticeItem[] = [
  {
    id: 'ev-first-snow',
    category: 'events',
    kind: 'event',
    title: tr('冬天的第一场雪 · 主题筑岛征集', 'First Snow of Winter · Island Showcase'),
    shortTitle: tr('冬天的第一场雪', 'First Snow'),
    pill: tr('第一期进行中', 'Live Event'),
    pillTone: 'hot',
    period: tr('2026 冬季限定', 'Winter 2026'),
    summary: tr(
      '搭建你心中的冬日海岛，拍下拍立得明信片并带话题发布笔记，贴入笔记链接即可直接珍藏初雪限定画片、SP.01 邮票与初雪圣诞树。',
      'Build a cozy winter island, snap a Polaroid in Photo Mode, and share it on X, Bluesky, Reddit, itch.io or Xiaohongshu with #DriftDiary. Paste your post link below to unlock the First Snow collection instantly.',
    ),
    banner: './ui/event-snow-banner.jpg',
    unlockSkinId: 'event_snow',
    rewards: [
      { label: tr('冬日初雪画片', 'First Snow Backdrop'), sub: tr('限定名片底图', 'Exclusive card art'), image: './ui/event-snow-banner.jpg' },
      { label: tr('SP.01 珍藏特票', 'SP.01 Foil Stamp'), sub: tr('深蓝烫金邮票', 'Collector stamp'), image: './ui/stamp-event-snow.jpg' },
      { label: tr('初雪圣诞树', 'Snowy Pine Tree'), sub: tr('限定奇观地标', 'Special landmark'), image: './ui/stamp-winter.jpg' },
    ],
    steps: [
      { title: tr('换上冬雪氛围', 'Set the Winter Mood'), desc: tr('点击下方「一键切换初雪氛围」，在你的浮岛上布置冬日小屋、灯塔或篝火。', 'Tap "Switch to First Snow" below and decorate your island with warm roofs, lanterns or a campfire.') },
      { title: tr('拍下明信片并分享', 'Snap & Share'), desc: tr('用右上角相机拍下明信片，带话题 #浮岛记 #冬天的第一场雪 发布笔记。', 'Take a Polaroid or clean print (P) and post it on X, Bluesky, Reddit, itch.io or Xiaohongshu with #DriftDiary.') },
      { title: tr('贴入链接立即领取', 'Paste Link to Unlock'), desc: tr('把帖子链接粘贴到下方打卡框，立刻解锁全套初雪限定收藏。', 'Paste your post URL below to unlock the full First Snow set immediately.') },
    ],
    actions: [
      { id: 'winter', label: tr('一键切换初雪氛围', 'Switch to First Snow') },
      { id: 'copy_tag', label: tr('复制活动话题', 'Copy Hashtag'), payload: tr('#浮岛记 #冬天的第一场雪', '#DriftDiary #CozyGames') },
      { id: 'redeem', label: tr('前往手账兑换', 'Open Journal'), primary: true },
    ],
  },
  {
    id: 'ev-my-island',
    category: 'events',
    kind: 'event',
    title: tr('我心中的浮岛 · 长期筑梦打卡', 'Island of My Dreams · Ongoing Showcase'),
    shortTitle: tr('我心中的浮岛', 'Dream Island'),
    pill: tr('常驻活动', 'Ongoing'),
    pillTone: 'soft',
    period: tr('长期开放', 'Always Open'),
    summary: tr(
      '分享你的小岛实景或浮岛分享码，贴入笔记链接即可直接珍藏星夜画片、SP.02 烫金特票与星海神树，并有机会入选漂流展厅！',
      'Share a screenshot or share code of your dream island on X, Bluesky, Reddit, itch.io or Xiaohongshu to unlock the Starlight collection — standout islands may also be featured in the Message Bottle gallery.',
    ),
    banner: './ui/card-star.jpg',
    unlockSkinId: 'event_star',
    rewards: [
      { label: tr('星海限定画片', 'Starlight Backdrop'), sub: tr('限定名片底图', 'Exclusive card art'), image: './ui/card-star.jpg' },
      { label: tr('SP.02 我心中的小岛', 'SP.02 Dream Stamp'), sub: tr('深蓝烫金特票', 'Collector stamp'), image: './ui/stamp-event-star.jpg' },
      { label: tr('精选漂流展位', 'Featured Gallery Slot'), sub: tr('永久署名展陈', 'Credited showcase'), image: './ui/slot-empty.jpg' },
    ],
    steps: [
      { title: tr('打造你的理想小岛', 'Build Your Dream Spot'), desc: tr('运河、花海、温泉、海边铁轨或森林山丘，风格不限，先去逛逛芝麻的浮岛找找灵感吧~', 'Canals, meadows, hot springs, coastal trams or hilltop windmills — sail over to Sesame\'s Island for inspiration.') },
      { title: tr('分享实景或分享码', 'Share Screenshot or Code'), desc: tr('带话题 #浮岛记 #我心中的小岛 晒出你的实景或 FD-... 分享码。', 'Post your island photo or FD-... share code on X, Bluesky, Reddit, itch.io or Xiaohongshu with #DriftDiary.') },
      { title: tr('贴入链接立即领取', 'Paste Link to Unlock'), desc: tr('贴入帖子链接即可当场解锁星海限定收藏，优秀作品还将受邀入驻「海边漂流瓶」精选展厅。', 'Paste your post link below to claim the Starlight set right away.') },
    ],
    actions: [
      { id: 'open_bottle', label: tr('先逛芝麻的浮岛', 'Visit Sesame\'s Island') },
      { id: 'copy_tag', label: tr('复制活动话题', 'Copy Hashtag'), payload: tr('#浮岛记 #我心中的小岛', '#DriftDiary #IndieGame') },
      { id: 'redeem', label: tr('前往手账兑换', 'Open Journal'), primary: true },
    ],
  },
  {
    id: 'ev-cocreate',
    category: 'events',
    kind: 'cocreate',
    title: tr('社区共创征集规范', 'Community Co-Creation Guidelines'),
    shortTitle: tr('社区共创', 'Co-Creation'),
    pill: tr('长期征集', 'Open Call'),
    pillTone: 'new',
    period: tr('长期开放', 'Ongoing'),
    summary: tr(
      '《浮岛记》长期向社区画师开放共创投稿。不限个人画风，入选作品将实装进游戏并按作者意愿永久署名。为方便对接与保护双方权益，请参考以下投稿规范。',
      'Drift Diary welcomes community artists of any style. Selected artworks are added to the game with permanent credit under your chosen name or handle. Please review the specs and rights below before submitting.',
    ),
    banner: './ui/card-sakura.jpg',
    rewards: [
      { label: tr('岛屿徽章 / NPC 礼物', 'Badges & Keepsakes'), sub: tr('1:1 ≥ 512px · 徽章居中 / 礼物透明底 PNG', '1:1 ≥ 512px · PNG (transparent for gifts)'), image: './ui/cat-mascot.jpg?v=3' },
      { label: tr('四季 / 节日邮票', 'Seasonal Stamps'), sub: tr('3:2 横版 ≥ 840×560px · PNG / JPG', '3:2 landscape ≥ 840×560px · PNG/JPG'), image: './ui/stamp-spring.jpg' },
      { label: tr('名片画片', 'Card Backdrops'), sub: tr('16:9 横幅 ≥ 1280×720px · 无水印', '16:9 wide ≥ 1280×720px · no watermark'), image: './ui/card-wood.jpg' },
    ],
    steps: [
      {
        title: tr('规格与画面要求', 'Technical Specs'),
        desc: tr(
          '格式为 PNG 或高清 JPG，画面无水印及未授权商用字体；徽章请为圆形裁切留出安全边距，NPC 心意礼物需为透明底 PNG。风格不限，内容需健康友善。',
          'Submit PNG or high-res JPG with no watermarks or unlicensed fonts. Leave circular safe margins for badges and use transparent PNG for keepsakes. All cozy, friendly art styles welcome.',
        ),
      },
      {
        title: tr('原创与授权说明', 'Originality & Rights'),
        desc: tr(
          '投稿须为本人原创，不接受搬运或未授权二改。作品著作权永久归作者所有；入选即视为授权在《浮岛记》游戏内免费展示，如需撤稿或修改可随时联系我们处理。',
          'Submissions must be 100% original work. You retain full copyright forever; selection grants non-exclusive permission to display the art free inside Drift Diary, and you may request edits or removal anytime.',
        ),
      },
      {
        title: tr('投稿方式与审核', 'How to Submit'),
        desc: tr(
          '在小红书带话题 #浮岛记 #浮岛记社区共创 发布并 @官方，或将原图发至 elysianx139@gmail.com（邮件请附注作品名与期望署名）。审核通过后将在版本更新中实装。',
          'Post on X tagging @Elysianx1f with #DriftDiary, or email full-res art to elysianx139@gmail.com with the artwork title and your preferred credit name.',
        ),
      },
      {
        title: tr('署名方式', 'Artist Credit'),
        desc: tr(
          '游戏内展示位将按作者指定方式永久署名（如个人昵称或小红书 ID），并在对应版本更新手记中致谢。',
          'Credited permanently in-game under your preferred name or handle, plus a thank-you note in the release changelog.',
        ),
      },
    ],
    actions: [
      { id: 'copy_tag', label: tr('复制共创话题', 'Copy Hashtag'), payload: tr('#浮岛记 #浮岛记社区共创', '#DriftDiary @Elysianx1f'), primary: true },
    ],
  },
  {
    id: 'note-letter',
    category: 'notes',
    kind: 'letter',
    title: tr('致岛主的一封信', 'A Letter from Sesame'),
    shortTitle: tr('致岛主的一封信', 'Dev Letter'),
    pill: tr('开发日记', 'Dev Note'),
    pillTone: 'soft',
    period: tr('来自海风邮局', 'Seabreeze Post'),
    summary: tr('来自报童芝麻的一封慢信。', 'A short note from your tabby mail-cat, Sesame.'),
    banner: './ui/card-wood.jpg',
    paragraphs: [
      tr('岛主你好呀，我是岛上负责跑腿的狸花猫，叫芝麻。', 'Hey there, Islander — I\'m Sesame, the tabby cat in charge of delivering mail around the bay.'),
      tr(
        '这座岛做得其实挺任性的——有时候作者熬一整晚，就为了调出一块看着舒服的红瓦，或者让居民下雨时记得往屋檐底下躲。也没什么宏大的目标，就是希望你忙完一天、或者发呆的两分钟里，点开这里能刚好吹到一阵海风。',
        'This little island was built at its own unhurried pace — sometimes spending a whole evening just getting the terracotta roof tiles warm enough, or teaching villagers to duck under awnings when it rains. No timers, no chores; just a quiet sea breeze whenever you have two spare minutes.',
      ),
      tr(
        '岛还在一点点长大，不少地方还在慢慢磨。玩的时候要是有啥想吐槽的，直接去隔壁信箱写给我，我去催他改。',
        'The island is still growing bit by bit. If you spot a quirky bug or have an idea for a new cozy prop, drop a note in the Feedback Box next door and I\'ll go paw at the developer until it\'s fixed.',
      ),
    ],
    signOff: tr('—— 报童芝麻', '— Sesame, Island Mail-Cat'),
  },
  {
    id: 'note-changelog',
    category: 'notes',
    kind: 'changelog',
    title: tr('版本更新手记', 'Patch Notes'),
    shortTitle: tr('版本更新手记', 'Patch Notes'),
    pill: tr('v1.3 最新', 'v1.3 Latest'),
    pillTone: 'new',
    summary: tr('记录《浮岛记》每一次视觉打磨、性能提速与新伙伴登岛。', 'Recent updates, visual polish, and new arrivals on the island.'),
    banner: './ui/stamp-island.jpg',
    changelogs: [
      {
        version: 'v1.3',
        date: '2026.11',
        tag: tr('当前版本', 'Current'),
        title: tr('移动端横屏焕新 · 通透毛玻璃与 7 步实景引导', 'Mobile Landscape Overhaul, Frosted Glass UI & Interactive Tour'),
        items: [
          tr('手机横屏全新重构：左侧单层竖排手绘工具柱 + 右侧拇指快捷柱（撤销/重做/移动/删除），底部 100% 留白不遮挡海岛。', 'All-new mobile landscape HUD with a left vertical tool rail and right thumb dock, leaving the bottom 100% clear.'),
          tr('PC 与移动端全弹窗统一升级为暖白半透明毛玻璃，手账/公告板顶栏固定、三卷存档一屏展示，告别生硬灰滚动条。', 'Unified warm frosted-glass modals on PC & mobile with pinned headers, single-screen island slots, and hidden scrollbars.'),
          tr('选中物件气泡新增「直接移动 ✥」按钮，免切工具即可一键点地搬家或拖动；猫报官方活动配齐水彩插画，拜访他人浮岛自动避让猫报。', 'Added direct Move (✥) button inside the object bubble for one-tap relocation, watercolor event art, and cleaner visit banners.'),
          tr('全新 7 步实景互动新手引导（平移、缩放、转视角、放置、搬家、删除、手账与拍照），罗盘菜单新增「登岛图文手册」与「重新体验引导」。', 'New 7-step hands-on interactive tutorial plus a concise Illustrated Guide & Replay option in the compass menu.'),
        ],
      },
      {
        version: 'v1.2',
        date: '2026.11',
        tag: tr('重要更新', 'Update'),
        title: tr('报童「芝麻」正式上任 & 电影级首页焕新', 'Meet Sesame, Film Camera & Bilingual Release'),
        items: [
          tr('全新 3D 微缩软陶《浮岛记》Logo 实装，小狸花猫「芝麻」成为海风邮局正式报童。', 'New 3D clay diorama Drift Diary logo featuring Sesame the tabby mail-cat.'),
          tr('首页重构为左下角极简手账电影构图，100% 居中展现实时 3D 浮岛。', 'Minimalist cinematic title screen framing the live 3D rotating island.'),
          tr('8 枚手绘水彩岛屿徽章与 7 枚四季/烫金活动邮票全套实装。', '8 hand-painted watercolor island badges & 7 collector postage stamps.'),
          tr('海边漂流瓶升级为船票 + 明信片画廊，芝麻亲手搭建《芝麻的海风浮岛》首发开放参观，新增乘船渡海转场与纯净观光模式。', 'Redesigned Message Bottle gallery with Sesame\'s Breeze Island, sailboat voyage transitions, and visit-only mode.'),
          tr('升级复古胶片取景器（4 画幅 / 焦段 / 移轴 / 5 滤镜 / 定格）与双栏暗房，支持 Alt + 左键旋转视角与中英双语切换。', 'Upgraded Film Photo Mode (aspect frames, lens FOV, tilt-shift, 5 live presets, freeze frame), two-column Darkroom, Alt+drag orbit, and English/Chinese support.'),
        ],
      },
      {
        version: 'v1.1',
        date: '2026.11',
        tag: tr('重要更新', 'Update'),
        title: tr('性能提速 & 居民真实生活逻辑', 'Performance Boost & Living Villagers'),
        items: [
          tr('新增画质三档切换、移动端轻量模式、共享柔和接触影与音效懒解码，大幅提升流畅度。', '3-tier graphics toggle, mobile Eco mode, shared soft blob shadows, and lazy studio audio decoding.'),
          tr('新增两位小岛新居民：写生小画家与慢邮小信差。', 'Two new villagers: the plein-air Sketch Artist and the coastal Postman.'),
          tr('升级居民避让、车辆礼让、商铺外带野餐/喝咖啡与雨雪避雨行为，修复屋檐细节闪烁。', 'Pedestrian avoidance, car yielding, shop-to-picnic carry chains, rain sheltering, and roof eave polish.'),
        ],
      },
    ],
  },
  {
    id: 'note-feedback',
    category: 'notes',
    kind: 'feedback',
    title: tr('意见信箱', 'Feedback Box'),
    shortTitle: tr('意见反馈', 'Feedback'),
    pill: tr('来信', 'Write'),
    pillTone: 'soft',
    summary: tr('有 Bug、卡顿或者想加的小东西，直接写下来就行。', 'Spotted a bug, lag, or have an idea for a new prop? Drop a quick note below.'),
    banner: './ui/stamp-rain.jpg',
  },
];
