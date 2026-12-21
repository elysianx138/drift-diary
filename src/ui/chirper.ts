import { sound } from '../core/audio';
import { assetUrl } from '../core/assets';
import { IS_EN, tr } from '../core/i18n';

// ---------------------------------------------------------------------------
// 《浮岛猫报》（位于顶部正中，手绘水彩小狸花猫吉祥物「芝麻」）：
//   清晰分离两大频道：
//     1. 「浮岛动态」（游戏信息）：居民坐热气球/木马/秋千/烤棉花糖/抛许愿币/小动物日常
//     2. 「浮岛号外」（官方信息）：小红书主题活动征集、限定名片皮肤兑换指引与版本小记
// ---------------------------------------------------------------------------

export interface ChirpInput {
  author: string;
  avatar: string;
  text: string;
  tag?: string;
  pos?: { x: number; y: number; z: number };
}

export interface ChirpPost extends ChirpInput {
  id: number;
  time: string;
  likes: number;
  liked: boolean;
}

export interface ChirperOpts {
  onFocus(x: number, y: number, z: number): void;
  onOpenRedeem(): void;
  onApplyWinter(): void;
  onOpenNotice?(noticeId?: string): void;
}

export interface ChirperHandle {
  push(input: ChirpInput): void;
  close(): void;
}

const PIN_SVG = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 17.5s5.2-4.6 5.2-8.7a5.2 5.2 0 1 0-10.4 0c0 4.1 5.2 8.7 5.2 8.7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="10" cy="8.8" r="1.9" fill="currentColor"/></svg>`;
const HEART_OUTLINE_SVG = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16.5s-6-3.8-6-8.1A3.4 3.4 0 0 1 10 6.2a3.4 3.4 0 0 1 6 2.2c0 4.3-6 8.1-6 8.1z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
const HEART_FILL_SVG = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16.5s-6-3.8-6-8.1A3.4 3.4 0 0 1 10 6.2a3.4 3.4 0 0 1 6 2.2c0 4.3-6 8.1-6 8.1z" fill="currentColor" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
const CHEVRON_SVG = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 7.8 10 12.2l4.5-4.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function avatarSvg(author: string): string {
  if (author.includes('猫') || author.includes('芝麻')) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fce8d5"/><path d="M7 11.5 7.5 6.8l3 2.4h3l3-2.4.5 4.7a5.5 5.5 0 0 1-10 0z" fill="#f0a868"/><circle cx="10" cy="12.5" r="0.9" fill="#46363c"/><circle cx="14" cy="12.5" r="0.9" fill="#46363c"/></svg>`;
  }
  if (author.includes('柴犬')) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#faebd2"/><path d="M6.8 11.5 7.4 6.5l3.2 2.7h2.8l3.2-2.7.6 5a5.5 5.5 0 0 1-10.4 0z" fill="#d99a5b"/><ellipse cx="12" cy="14.2" rx="3.4" ry="2.4" fill="#fffaf0"/><circle cx="10" cy="12" r="0.9" fill="#3c2f2d"/><circle cx="14" cy="12" r="0.9" fill="#3c2f2d"/><circle cx="12" cy="13.6" r="1" fill="#4a3832"/></svg>`;
  }
  if (author.includes('鸭')) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#ddf2ee"/><circle cx="11.5" cy="12.5" r="4.8" fill="#ffe17a"/><ellipse cx="16.2" cy="13.4" rx="2.3" ry="1.2" fill="#f09248"/><circle cx="12.8" cy="11.4" r="0.9" fill="#3c2f2d"/></svg>`;
  }
  if (author.includes('泡芙') || author.includes('烘焙')) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#f9e8d2"/><path d="M7.5 13.5a3 3 0 0 1 .5-5.6 3.5 3.5 0 0 1 8 0 3 3 0 0 1 .5 5.6z" fill="#fffaf2" stroke="#c49a6c" stroke-width="1.2"/><rect x="8.2" y="13.2" width="7.6" height="3.2" rx="1" fill="#fffaf2" stroke="#c49a6c" stroke-width="1.1"/></svg>`;
  }
  if (author.includes('花艺') || author.includes('草莓') || author.includes('布丁')) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fce4ec"/><circle cx="12" cy="8.5" r="2.6" fill="#f49ab5"/><circle cx="15.2" cy="11.2" r="2.6" fill="#f49ab5"/><circle cx="14" cy="14.8" r="2.6" fill="#f49ab5"/><circle cx="10" cy="14.8" r="2.6" fill="#f49ab5"/><circle cx="8.8" cy="11.2" r="2.6" fill="#f49ab5"/><circle cx="12" cy="12" r="2.2" fill="#ffe07a"/></svg>`;
  }
  if (author.includes('恋') || author.includes('苏打')) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fbe4ea"/><path d="M12 17s-4.8-3-4.8-6.4A2.7 2.7 0 0 1 12 8.8a2.7 2.7 0 0 1 4.8 1.8C16.8 14 12 17 12 17z" fill="#ee86a0"/></svg>`;
  }
  if (author.includes('书店')) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#e1ecf4"/><path d="M6.5 8.5c2 0 4 .7 5.5 2 1.5-1.3 3.5-2 5.5-2v8c-2 0-4 .6-5.5 1.8-1.5-1.2-3.5-1.8-5.5-1.8z" fill="#fffaf2" stroke="#6d92b0" stroke-width="1.3" stroke-linejoin="round"/><path d="M12 10.5v7.8" stroke="#6d92b0" stroke-width="1.2"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#efe7f4"/><path d="M14.2 7.2a5.2 5.2 0 1 0 3 8.8 4.2 4.2 0 1 1-3-8.8z" fill="#e8b85a"/></svg>`;
}

function stripEmoji(s: string): string {
  return s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, '').replace(/\s{2,}/g, ' ').trim();
}

function nowClock(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const EN_AUTHORS: Record<string, string> = {
  芝麻: 'Sesame',
  奶油泡芙: 'Baker Puff',
  薄荷花艺师: 'Mint Florist',
  海风书店老板: 'Harbor Books',
  橘子婆婆: 'Granny Yuzu',
  白发老船长: 'Old Captain',
  小草莓和妈妈: 'Berry & Mom',
  布丁小朋友: 'Little Pudding',
  胶片旅人阿柚: 'Yuzu (Film)',
  海岛环游家: 'Isle Drifter',
  拾光小画师: 'Sketcher Mei',
  水彩写生手: 'Watercolorist',
  慢邮小信差: 'Slow Post',
  海风邮递员: 'Breeze Mail',
  海风与苏打: 'Breeze & Soda',
  星月恋人: 'Starlight Duo',
  巡街小柴犬: 'Patrol Shiba',
  池塘鸭妈妈: 'Mama Duck',
  海角小白海鸥: 'Cape Seagull',
  阳台邻居: 'Balcony Neighbor',
  小橘猫: 'Ginger Cat',
  三花小猫: 'Calico Cat',
  奶牛小猫: 'Tuxedo Cat',
  银渐层小猫: 'Silver Cat',
  小白兔: 'Snow Bunny',
  垂耳小兔: 'Lop Bunny',
  海风小电车: 'Seaside Tram',
  江之电绿皮车: 'Coastal Tram',
  樱花小电车: 'Sakura Tram',
};

const EN_TAGS: Record<string, string> = {
  '#浮岛记早安': '#GoodMorning',
  '#海风烘焙坊': '#IslandBakery',
  '#心意礼物': '#Keepsake',
  '#浮岛写生': '#IslandSketch',
  '#浮岛慢邮': '#SlowMail',
  '#猫咪日常': '#CatLife',
  '#快乐柴犬': '#HappyShiba',
  '#池塘小鸭': '#PondDucks',
  '#海边海鸥': '#Seabirds',
  '#花海小兔': '#MeadowBunny',
  '#阳光小阳台': '#BalconyView',
  '#月夜流星': '#ShootingStar',
  '#秘境温泉': '#HotSpring',
  '#街巷外送': '#LocalDelivery',
  '#高空观景': '#BalloonRide',
  '#摩天轮看海': '#FerrisView',
  '#童话旋转木马': '#Carousel',
  '#花园秋千': '#GardenSwing',
  '#天鹅船游湖': '#SwanBoat',
  '#草地下午茶': '#PicnicTime',
  '#金色沙滩': '#GoldenBeach',
  '#贩卖机奇遇': '#VendingStop',
  '#海边候车亭': '#SeaStation',
  '#绘马许愿': '#WishRack',
  '#风车打卡': '#Windmill',
  '#古塔打卡': '#Pagoda',
  '#星海天文台': '#Observatory',
  '#冬天的第一场雪': '#FirstSnow',
  '#我心中的小岛': '#MyIsland',
  '#水中鸟居': '#WaterTorii',
  '#湖心小亭': '#LakePavilion',
  '#许愿河灯': '#LotusLantern',
  '#篝火露营': '#Campfire',
  '#许愿喷泉': '#WishingWell',
  '#月亮花灯': '#MoonLantern',
  '#樱花打卡': '#Sakura',
  '#小镇花园': '#TownGarden',
  '#海边小电车': '#SeaTram',
  '#旋转木马': '#Carousel',
  '#热气球': '#Balloon',
  '#花藤秋千': '#GardenSwing',
  '#天鹅船': '#SwanBoat',
  '#草莓野餐': '#PicnicTime',
  '#月光花灯': '#MoonLantern',
};

const EN_LINE_RULES: [string, string][] = [
  ['清晨的海风带着淡淡海盐味', 'A hint of sea salt in the morning breeze — another unhurried day on the island.'],
  ['刚出炉的黄油牛角包香飘整条街', 'Fresh butter croissants just out of the oven! Open the Bulletin tab for community events.'],
  ['屋檐下今天的阳光晒得肚皮暖烘烘的', 'Meow~ Sunbathing under the eaves feels so warm. Quick nap before my town patrol!'],
  ['背着画板在岛上找到了绝佳写生机位', 'Found the sweetest sketching spot on the island — red roofs, flowers, and sea breeze!'],
  ['刚把几封盖着朱红邮戳的漂流瓶明信片', 'Ding-dong! Just delivered a bundle of bottle postcards stamped in crimson ink.'],
  ['今天在石板街巡逻遇到了好多夸我可爱', 'Woof! Got so many head pats patrolling the cobblestones today — tail will not stop wagging!'],
  ['带着两只小黄鸭绕着水面游了三圈', 'Quack~ Took the ducklings for three laps around the pond. Water feels just right!'],
  ['乘着暖风在海湾和沙滩上空盘旋', 'Gliding on warm thermals over the bay — the whole floating island looks like a postcard!'],
  ['漫山花海里藏着好多甜甜的露水', 'Hop hop~ Sweet morning dew hiding in the flower meadow!'],
  ['站在自家小阳台吹着海风喝热咖啡', 'Sipping warm coffee on the balcony while watching everyone stroll by below.'],
  ['海角灯塔的光束扫过夜空', 'The lighthouse beam swept the bay — and a shooting star just streaked past! Make a wish!'],
  ['下雪天顶着白毛巾泡在秘境温泉里', 'Steaming hot spring with snow falling softly overhead — pure island bliss.'],
  ['在山间秘境温泉里泡了个暖汤', 'Soaking in the hillside hot spring, listening to the water trickle by.'],
  ['刚把', 'Just dropped off a fresh local delivery at the doorstep — nothing beats a neighborly smile!'],
  ['坐上马卡龙热气球升空啦', 'Lifted off in the pastel hot-air balloon! The whole island looks magical from up here.'],
  ['坐进浪漫摩天轮的彩色吊厢', 'Rising slowly in a pastel Ferris wheel cabin — you can see every roof and the whole bay!'],
  ['骑上旋转木马转起来啦', 'Spinning on the carousel! The music and sea breeze feel straight out of a storybook.'],
  ['坐在花藤秋千上吹海风', 'Swaying on the floral swing as wisteria petals drift onto my shoulders.'],
  ['划着白色天鹅船在湖里兜风', 'Paddling the white swan boat across the lake with little ducks trailing behind!'],
  ['切了一块双层草莓奶油蛋糕', 'Sliced into a strawberry shortcake on the picnic blanket — sunshine and sweet tea.'],
  ['躺在沙滩遮阳伞下吹海风', 'Lounging under the beach parasol with a cold drink and the sound of waves.'],
  ['在街角发光贩卖机买到一罐', 'Clunk! Grabbed an ice-cold white peach soda from the glowing corner vending machine.'],
  ['坐在木质海边候车亭吹风等小电车', 'Waiting at the wooden seaside shelter for the tram — total summer movie vibes.'],
  ['在绘马架上挂好了亲手写的小木牌', 'Hung my wooden wish plaque on the rack — wishing for clear skies over the island.'],
  ['站在荷兰大风车下按下拍立得快门', 'Snapped a Polaroid under the turning wooden sails of the windmill!'],
  ['在五层中式飞檐古塔前仰望', 'Looking up at the glazed eaves of the seaside pagoda — timeless beauty.'],
  ['在筑梦奇观星海天文台仰望', 'Stargazing from the Island Observatory — the night sky feels close enough to touch.'],
  ['站在初雪星愿圣诞树下拍照', 'Snapping photos under the First Snow Christmas Tree — falling snow and warm fairy lights!'],
  ['星海月光神树的星尘缓缓飘落', 'Stardust drifting down from the Starlight Tree — closed my eyes and made a wish.'],
  ['在水中朱红鸟居前打卡留念', 'Stopped by the vermilion water torii — the reflection looks like a woodblock print.'],
  ['坐在湖心小亭的木凳上喝茶', 'Sipping tea in the lakeside pavilion as a gentle breeze ripples the water.'],
  ['在发光莲花河灯旁许了个温柔小愿望', 'Made a quiet wish by the glowing lotus lanterns floating on the water.'],
  ['围在篝火帐篷旁烤棉花糖', 'Toasting marshmallows by the campfire tent — crispy outside, gooey inside!'],
  ['往许愿喷泉投下了一枚亮晶晶的金币', 'Tossed a shiny coin into the wishing fountain — hoping for another sunny day tomorrow.'],
  ['在金色弯月花灯下拍了一张拍立得', 'Took a Polaroid beneath the golden crescent lantern — glowing like a dream.'],
  ['站在樱花树下接住了飘落的花瓣', 'Caught a falling sakura petal under the blossoms — every angle looks like a film still.'],
  ['这片花丛开得太茂盛了', 'These flowers are in full bloom — such a sweet scent in the air!'],
  ['旋转木马', 'A spinning carousel just opened in town! Racing over to claim the first pastel pony!'],
  ['热气球', 'A pastel hot-air balloon landed on the meadow — heard it floats right over the bay!'],
  ['花门秋千', 'A wisteria-wrapped garden swing! Come sway in the sea breeze together.'],
  ['天鹅船', 'A crowned white swan boat is waiting on the lake — afternoon paddle, anyone?'],
  ['草莓野餐垫', 'Strawberry picnic blanket and cream cake are ready on the grass — come join for tea!'],
  ['篝火', 'Cozy camp tent and crackling fire are lit — roasting marshmallows tonight!'],
  ['许愿喷泉', 'The marble wishing fountain is sparkling! Heading over to toss a lucky coin.'],
  ['弯月花灯', 'The crescent moon lantern is wrapped in roses — cannot wait to see it glow at dusk.'],
  ['摩天轮', 'A pastel Ferris wheel just went up! Catching the sunset from the top cabin tonight.'],
  ['小电车', 'Clang-clang! The seaside tram is gliding along the coastal tracks!'],
  ['悄悄往你的小岛手账里放了一份', 'Left a little handmade keepsake in your Island Journal — open the top-left card to see it!'],
];

function translateChirpToEn(input: ChirpInput): { author: string; text: string; tag?: string } {
  const author =
    EN_AUTHORS[input.author] ??
    (input.author.includes('猫')
      ? 'Island Cat'
      : input.author.includes('兔')
        ? 'Meadow Bunny'
        : input.author.includes('电车')
          ? 'Seaside Tram'
          : input.author);
  const tag = input.tag ? EN_TAGS[input.tag] ?? '#DriftDiary' : undefined;
  const raw = stripEmoji(input.text);
  // If already English (no CJK characters), keep as-is
  if (!/[\u4e00-\u9fff]/.test(raw)) return { author, text: raw, tag };
  for (const [needle, en] of EN_LINE_RULES) {
    if (raw.includes(needle)) return { author, text: en, tag };
  }
  return {
    author,
    text: 'Enjoying the gentle sea breeze and cozy sights around the island today!',
    tag,
  };
}

export function setupChirper(opts: ChirperOpts): ChirperHandle {
  const ui = document.getElementById('ui');
  if (!ui) return { push() {}, close() {} };

  const wrap = document.createElement('div');
  wrap.className = 'chirper-wrap';
  wrap.id = 'chirper-wrap';

  const bar = document.createElement('div');
  bar.className = 'chirper-bar';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', tr('浮岛猫报', 'Cat Gazette'));

  const catBtn = document.createElement('button');
  catBtn.className = 'chirper-bird';
  catBtn.type = 'button';
  catBtn.title = tr('展开 / 收起《浮岛猫报》', 'Toggle Cat Gazette');
  catBtn.innerHTML = `<span class="cat-avatar-frame"><img class="cat-avatar-img" src="${assetUrl('./ui/cat-mascot.jpg')}?v=3" alt="" /></span><span class="chirper-badge hidden" id="chirper-badge">0</span>`;
  const catImg = catBtn.querySelector('.cat-avatar-img') as HTMLImageElement | null;
  if (catImg) {
    catImg.addEventListener('error', () => {
      const frame = catBtn.querySelector('.cat-avatar-frame');
      if (frame) frame.innerHTML = avatarSvg('芝麻');
    });
  }

  const ticker = document.createElement('button');
  ticker.className = 'chirper-ticker';
  ticker.type = 'button';
  ticker.title = tr('点击展开《浮岛猫报》（浮岛动态 & 官方活动）', 'Open Cat Gazette (Island Feed & Events)');
  ticker.innerHTML = `
    <span class="chirper-author">${tr('@芝麻', '@Sesame')}</span>
    <span class="chirper-msg">${tr('欢迎来到浮岛记，建几座小屋或游乐设施，听听居民们怎么说吧~', 'Welcome to Drift Diary! Build a few cottages or rides and see what the islanders say.')}</span>
  `;

  const locBtn = document.createElement('button');
  locBtn.className = 'chirper-act hidden';
  locBtn.type = 'button';
  locBtn.title = tr('镜头飞去围观现场', 'Fly camera here');
  locBtn.innerHTML = PIN_SVG;

  const likeBtn = document.createElement('button');
  likeBtn.className = 'chirper-act';
  likeBtn.type = 'button';
  likeBtn.title = tr('给这条动态点赞', 'Like this post');
  likeBtn.innerHTML = HEART_OUTLINE_SVG;

  const moreBtn = document.createElement('button');
  moreBtn.className = 'chirper-act chirper-chev';
  moreBtn.type = 'button';
  moreBtn.title = tr('展开小镇动态与官方活动', 'Expand Island Feed & Bulletin');
  moreBtn.innerHTML = CHEVRON_SVG;

  const mobLbl = document.createElement('span');
  mobLbl.className = 'chirper-mob-lbl';
  mobLbl.textContent = tr('猫报', 'News');
  mobLbl.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(!open);
  });

  bar.append(catBtn, mobLbl, ticker, locBtn, likeBtn, moreBtn);

  const panel = document.createElement('div');
  panel.className = 'chirper-panel hidden';
  panel.innerHTML = `
    <div class="chirper-tabs" role="tablist">
      <button class="chirper-tab active" data-tab="game" type="button" role="tab">${tr('浮岛动态', 'Island Feed')} <span class="tab-tag">${tr('游戏', 'Live')}</span></button>
      <button class="chirper-tab" data-tab="official" type="button" role="tab">${tr('浮岛号外', 'Bulletin')} <span class="tab-tag official">${tr('官方活动', 'Events')}</span></button>
    </div>
    <div class="chirper-list" id="chirper-list-game"></div>
    <div class="chirper-list hidden" id="chirper-list-official">
      <div class="chirp-quick-strip">
        <button class="chirp-qbtn" data-open-notice="note-letter" type="button">${tr('致岛主的一封信', 'Dev Letter')}</button>
        <button class="chirp-qbtn" data-open-notice="note-changelog" type="button">${tr('版本更新 v1.3', 'Patch v1.3')}</button>
        <button class="chirp-qbtn" data-open-notice="note-feedback" type="button">${tr('意见反馈', 'Feedback')}</button>
      </div>
      <div class="official-cards-row">
      <div class="official-card">
        <div class="official-banner">
          <img src="${assetUrl('./ui/event-snow-banner.jpg')}" alt="${tr('冬天的第一场雪', 'First Snow of Winter')}" />
          <span class="official-pill">${tr('第一期征集进行中', 'Event 01 · Live')}</span>
        </div>
        <div class="official-body">
          <h4>${tr('冬天的第一场雪 · 社区主题活动', 'First Snow of Winter · Community Event')}</h4>
          <p>${tr('搭建冬日海岛并带话题 <strong>#浮岛记 #冬天的第一场雪</strong> 发布笔记，珍藏初雪限定画片、SP.01 邮票与初雪圣诞树。', 'Build a snowy island and post with <strong>#DriftDiary #FirstSnow</strong> to unlock the First Snow card art, Stamp SP.01 & Winter Tree.')}</p>
          <div class="official-actions">
            <button class="chirp-mini" data-open-notice="ev-first-snow" type="button">${tr('查看详情', 'Details')}</button>
            <button class="chirp-mini" id="btn-ev-winter" type="button">${tr('切初雪氛围', 'Try Snow')}</button>
            <button class="chirp-mini primary" id="btn-ev-redeem-1" type="button">${tr('领礼券', 'Claim')}</button>
          </div>
        </div>
      </div>
      <div class="official-card compact">
        <div class="official-banner">
          <img src="${assetUrl('./ui/card-star.jpg')}" alt="${tr('我心中的浮岛', 'My Drift Island')}" />
          <span class="official-pill">${tr('常驻活动', 'Ongoing')}</span>
        </div>
        <div class="official-body">
          <h4>${tr('我心中的浮岛 · 长期筑梦打卡', 'My Drift Island · Open Showcase')}</h4>
          <p>${tr('分享小岛实景或分享码，珍藏星海限定画片与 SP.02 烫金特票，并有机会入选漂流展厅。', 'Share a postcard or code of your island to unlock the Starry Sea card art, Stamp SP.02 & a shot at the Harbor Gallery.')}</p>
          <div class="official-actions">
            <button class="chirp-mini" data-open-notice="ev-my-island" type="button">${tr('查看详情', 'Details')}</button>
            <button class="chirp-mini primary" id="btn-ev-redeem-2" type="button">${tr('前往手账领取', 'Open Journal')}</button>
          </div>
        </div>
      </div>
      <div class="official-card compact">
        <div class="official-banner">
          <img src="${assetUrl('./ui/stamp-spring.jpg')}" alt="${tr('社区共创计划', 'Community Art Call')}" />
          <span class="official-pill">${tr('社区共创', 'Co-Create')}</span>
        </div>
        <div class="official-body">
          <h4>${tr('社区共创计划 · 徽章与邮票征集', 'Community Art Call · Emblems & Stamps')}</h4>
          <p>${tr('欢迎投稿手绘「岛屿徽章」「四季邮票」与「名片画片」，入选作品将实装并永久署名原作者。', 'Submit hand-drawn emblems, stamps, or card backdrops — selected art ships in-game with permanent artist credit.')}</p>
          <div class="official-actions">
            <button class="chirp-mini" data-open-notice="ev-cocreate" type="button">${tr('查看共创详情', 'Guidelines')}</button>
          </div>
        </div>
      </div>
      </div>
    </div>
  `;

  wrap.append(bar, panel);
  ui.appendChild(wrap);

  const badgeEl = catBtn.querySelector('#chirper-badge') as HTMLElement;
  const authorEl = ticker.querySelector('.chirper-author') as HTMLElement;
  const msgEl = ticker.querySelector('.chirper-msg') as HTMLElement;
  const gameListEl = panel.querySelector('#chirper-list-game') as HTMLElement;
  const officialListEl = panel.querySelector('#chirper-list-official') as HTMLElement;
  const tabBtns = [...panel.querySelectorAll('.chirper-tab')] as HTMLButtonElement[];

  const posts: ChirpPost[] = [];
  let nextId = 1;
  let open = false;
  let activeTab: 'game' | 'official' = 'game';
  let unread = 0;

  const updateBadge = () => {
    badgeEl.textContent = unread > 9 ? '9+' : String(unread);
    badgeEl.classList.toggle('hidden', unread <= 0 || open);
  };

  const renderTop = () => {
    const top = posts[0];
    if (!top) return;
    authorEl.textContent = `@${top.author}`;
    msgEl.textContent = top.tag ? `${top.text}  ${top.tag}` : top.text;
    locBtn.classList.toggle('hidden', !top.pos);
    likeBtn.innerHTML = top.liked ? HEART_FILL_SVG : HEART_OUTLINE_SVG;
    likeBtn.classList.toggle('liked', top.liked);
  };

  const renderFeed = () => {
    gameListEl.innerHTML = '';
    for (const p of posts) {
      const card = document.createElement('div');
      card.className = 'chirp-card';
      card.innerHTML = `
        <div class="chirp-row">
          <span class="chirp-av">${avatarSvg(p.avatar || p.author)}</span>
          <span class="chirp-name">@${p.author}</span>
          <span class="chirp-time">${p.time}</span>
        </div>
        <div class="chirp-body">${p.text}${p.tag ? ` <span class="chirp-tag">${p.tag}</span>` : ''}</div>
        <div class="chirp-foot">
          ${p.pos ? `<button class="chirp-mini loc" type="button">${PIN_SVG}<span>${tr('飞去看看', 'Visit')}</span></button>` : '<span></span>'}
          <button class="chirp-mini like${p.liked ? ' liked' : ''}" type="button">${p.liked ? HEART_FILL_SVG : HEART_OUTLINE_SVG}<span>${p.likes}</span></button>
        </div>
      `;
      const cLoc = card.querySelector('.loc');
      if (cLoc && p.pos) {
        cLoc.addEventListener('click', (e) => {
          e.stopPropagation();
          sound.playDrawerClick(true);
          opts.onFocus(p.pos!.x, p.pos!.y, p.pos!.z);
          setOpen(false);
        });
      }
      const cLike = card.querySelector('.like')!;
      cLike.addEventListener('click', (e) => {
        e.stopPropagation();
        p.liked = !p.liked;
        p.likes += p.liked ? 1 : -1;
        if (p.liked) sound.playHeartPop();
        renderTop();
        renderFeed();
      });
      gameListEl.appendChild(card);
    }
  };

  const switchTab = (tab: 'game' | 'official') => {
    activeTab = tab;
    tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    gameListEl.classList.toggle('hidden', tab !== 'game');
    officialListEl.classList.toggle('hidden', tab !== 'official');
  };

  const setOpen = (on: boolean) => {
    if (open !== on) sound.playPageFlip();
    open = on;
    panel.classList.toggle('hidden', !on);
    moreBtn.classList.toggle('open', on);
    if (on) {
      unread = 0;
      updateBadge();
      if (activeTab === 'game') renderFeed();
    }
  };

  tabBtns.forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      sound.playPageFlip();
      switchTab((b.dataset.tab as 'game' | 'official') || 'game');
    });
  });

  panel.querySelector('#btn-ev-winter')?.addEventListener('click', (e) => {
    e.stopPropagation();
    sound.playUnlockFanfare();
    opts.onApplyWinter();
    setOpen(false);
  });
  panel.querySelector('#btn-ev-redeem-1')?.addEventListener('click', (e) => {
    e.stopPropagation();
    sound.playDrawerClick(true);
    setOpen(false);
    opts.onOpenRedeem();
  });
  panel.querySelector('#btn-ev-redeem-2')?.addEventListener('click', (e) => {
    e.stopPropagation();
    sound.playDrawerClick(true);
    setOpen(false);
    opts.onOpenRedeem();
  });

  const toggle = (e: Event) => {
    e.stopPropagation();
    setOpen(!open);
  };
  catBtn.addEventListener('click', toggle);
  ticker.addEventListener('click', toggle);
  moreBtn.addEventListener('click', toggle);

  locBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    sound.playDrawerClick(true);
    const top = posts[0];
    if (top?.pos) opts.onFocus(top.pos.x, top.pos.y, top.pos.z);
  });
  likeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const top = posts[0];
    if (!top) return;
    top.liked = !top.liked;
    top.likes += top.liked ? 1 : -1;
    if (top.liked) sound.playHeartPop();
    renderTop();
    if (open && activeTab === 'game') renderFeed();
  });

  panel.querySelectorAll<HTMLButtonElement>('[data-open-notice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nid = btn.dataset.openNotice;
      setOpen(false);
      opts.onOpenNotice?.(nid);
    });
  });

  window.addEventListener('pointerdown', (e) => {
    if (open && !wrap.contains(e.target as Node)) setOpen(false);
  });

  const push = (input: ChirpInput) => {
    const rawAuthor = input.author;
    const localized = IS_EN ? translateChirpToEn(input) : { author: input.author, text: stripEmoji(input.text), tag: input.tag };
    const cleanText = localized.text;
    if (!cleanText || (posts[0] && posts[0].text === cleanText)) return;
    const post: ChirpPost = {
      ...input,
      author: localized.author,
      avatar: rawAuthor,
      text: cleanText,
      tag: localized.tag,
      id: nextId++,
      time: nowClock(),
      likes: Math.floor(Math.random() * 5) + 1,
      liked: false,
    };
    posts.unshift(post);
    if (posts.length > 18) posts.pop();
    renderTop();
    if (open && activeTab === 'game') {
      renderFeed();
    } else if (!open) {
      unread = Math.min(99, unread + 1);
      updateBadge();
    }
    bar.classList.remove('pop');
    void bar.offsetWidth;
    bar.classList.add('pop');
  };

  push({
    author: '橘子婆婆',
    avatar: '',
    text: '清晨的海风带着淡淡海盐味，今天又是适合在浮岛上慢慢生活的一天呀~',
    tag: '#浮岛记早安',
  });
  push({
    author: '奶油泡芙',
    avatar: '',
    text: '刚出炉的黄油牛角包香飘整条街！点开顶部浮岛猫报还能查看「浮岛号外」官方活动哦~',
    tag: '#海风烘焙坊',
  });
  unread = 0;
  updateBadge();

  return {
    push,
    close: () => setOpen(false),
  };
}
