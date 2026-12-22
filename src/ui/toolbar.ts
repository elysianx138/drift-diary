import type { GameUI, Tool } from '../game/game';
import { sound } from '../core/audio';
import { IS_EN, tr } from '../core/i18n';
import type { Kind } from '../game/entities';
import type { BlockMode } from '../town/blocks';
import type { LandBrush } from '../game/land';
import type { ForestKind } from '../game/forestbrush';
import type { MeadowKind, WaterKind } from '../world/land';
import { BLOCK_COLORS } from '../town/building';
import { ROAD_STYLES } from '../world/roads';

// ---------------------------------------------------------------------------
// 底部建造工具栏 + 可扩展「分层微缩建造抽屉」：
//   - 大类：选择 | 建筑 | 地标 | 街巷 | 生活 | 乔木 | 花艺 | 水景 | 地块 | 删除
//   - 抽屉支持：顶部二级小标签（按需分组）+ 精巧竖排图文方卡 + 超宽自动亮起 ‹ › 翻页箭头与滚轮横滑
// ---------------------------------------------------------------------------

const ICONS: Record<Tool, string> = {
  select: `<path d="M12 7.5 12 30 17.6 24.8 21.6 33 25.4 31.2 21.4 23.2 28.6 22.6Z" fill="#fffaf2" stroke="#6b5a70" stroke-width="2" stroke-linejoin="round"/><path d="M31 6.5l1.2 2.8 2.8 1.2-2.8 1.2-1.2 2.8-1.2-2.8-2.8-1.2 2.8-1.2z" fill="#f1c27d"/>`,
  block: `<path d="M3.6 21.4 11 13.8 18.4 21.4" fill="#4f8d93" stroke="#3d767d" stroke-width="1.3" stroke-linejoin="round"/><rect x="5.4" y="20.6" width="11.2" height="13" rx="1.2" fill="var(--blk, #f8efe0)" stroke="#d9a090" stroke-width="1"/><path d="M16.2 15.8 27 5.4 37.6 15.8" fill="#d27358" stroke="#a8553f" stroke-width="1.4" stroke-linejoin="round"/><rect x="18.4" y="15" width="17.4" height="18.6" rx="1.4" fill="#f7ecd8" stroke="#cdb795" stroke-width="1.1"/><path d="M19 24.6h16.2" stroke="#b98b62" stroke-width="1"/><rect x="20.6" y="17.6" width="3.6" height="4.2" rx="0.8" fill="#9cc3d9" stroke="#fbf7ef" stroke-width="0.8"/><rect x="30" y="17.6" width="3.6" height="4.2" rx="0.8" fill="#9cc3d9" stroke="#fbf7ef" stroke-width="0.8"/><path d="M25 33.6v-4.8a2.1 2.1 0 0 1 4.2 0v4.8z" fill="#6f93b8"/><rect x="8.6" y="24" width="4.6" height="4" rx="0.8" fill="#9cc3d9" stroke="#fbf7ef" stroke-width="0.8"/><path d="M2.8 34.4h35" stroke="#b9b2a5" stroke-width="1.6" stroke-linecap="round"/>`,
  landmark: `<circle cx="20" cy="11.5" r="7.5" fill="#ffe7a8" opacity="0.55"/><path d="M14.5 34h11l-1.8-17h-7.4z" fill="#fffaf0" stroke="#857468" stroke-width="1.3" stroke-linejoin="round"/><path d="M15.6 25.5h8.8" stroke="#d46c54" stroke-width="3.2"/><path d="M16.2 19.5h7.6" stroke="#d46c54" stroke-width="2.4"/><rect x="16.4" y="12.2" width="7.2" height="4.8" rx="1" fill="#ffe188" stroke="#857468" stroke-width="1.2"/><path d="M14.2 12.6 20 6.8l5.8 5.8z" fill="#d46c54" stroke="#a64b37" stroke-width="1.2" stroke-linejoin="round"/><path d="M10.5 34.4h19" stroke="#7aaeb0" stroke-width="1.8" stroke-linecap="round"/>`,
  road: `<path d="M6.5 33.5C11 25 14 21 17 16.5c2.2-3.2 4.5-6.2 7.5-9.5h8.2c-4.2 4.5-6.5 8-8.2 12-1.8 4.2-3.2 8.4-5.2 14.5z" fill="var(--rd, #cfa97c)" stroke="#8b7359" stroke-width="1.3" stroke-linejoin="round"/><path d="M14.5 30.2c1.4-3.4 2.8-6.4 4.4-9.2M21.2 16.5c1.5-2.6 3.2-5 5.2-7.2" stroke="#fff8ec" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="3.2 3.2"/><ellipse cx="10.2" cy="18.5" rx="3.4" ry="2.2" fill="#78ab55"/><ellipse cx="30.2" cy="28" rx="4" ry="2.6" fill="#78ab55"/><circle cx="30" cy="26.8" r="1.2" fill="#f492b6"/>`,
  lamp: `<path d="M5.5 20.5 20 8.5l14.5 12z" fill="#d4bc84" stroke="#9e824c" stroke-width="1.6" stroke-linejoin="round"/><rect x="9.5" y="19.5" width="21" height="14.5" rx="1.6" fill="#f4ecda" stroke="#c0ae8e" stroke-width="1.3"/><rect x="17" y="25.5" width="6" height="8.5" rx="2.2" fill="#9c7250"/><rect x="11.5" y="22.5" width="4" height="4" rx="0.8" fill="#a6c4d4" stroke="#73523a" stroke-width="0.9"/><path d="M4.5 34.2h31" stroke="#93b47d" stroke-width="2" stroke-linecap="round"/>`,
  tree: `<path d="M18.4 34.5 19.2 23.5h1.8l.8 11z" fill="#9b7656"/><circle cx="20" cy="17" r="10.4" fill="#6aa557"/><circle cx="15.2" cy="13.4" r="5.2" fill="#8cc06a"/><circle cx="25.4" cy="20.6" r="4.8" fill="#548f4b"/><circle cx="13.2" cy="21.4" r="1.3" fill="#e9584f"/><circle cx="24.6" cy="12.6" r="1.3" fill="#e9584f"/>`,
  flowers: `<ellipse cx="20" cy="27.5" rx="13.6" ry="7.6" fill="#5f9a55"/><ellipse cx="17" cy="25" rx="7" ry="4.2" fill="#78b25c"/><g fill="#f492b6"><circle cx="11.5" cy="22.5" r="3.1"/><circle cx="27.5" cy="21.8" r="3.1"/></g><circle cx="19.6" cy="18.2" r="3.4" fill="#9db8f2"/><circle cx="22.8" cy="27.6" r="2.7" fill="#fffaf2"/><g fill="#ffd75e"><circle cx="11.5" cy="22.5" r="1.1"/><circle cx="27.5" cy="21.8" r="1.1"/><circle cx="22.8" cy="27.6" r="1"/><circle cx="19.6" cy="18.2" r="1.1"/></g><circle cx="14.6" cy="29.4" r="2.3" fill="#a78ad9"/>`,
  pond: `<ellipse cx="20" cy="24" rx="15.6" ry="9.4" fill="#cfe8c7"/><ellipse cx="20" cy="24" rx="13.4" ry="7.6" fill="#8fd3bd"/><ellipse cx="21" cy="25" rx="9.6" ry="5" fill="#5fb3a5"/><path d="M13.4 22.6a3.6 2.5 0 1 0 3.5 1.6l-3.5-1.6z" fill="#6aa955"/><path d="M24.6 27.2a3 2 0 1 0 3 1.2l-3-1.2z" fill="#5a9a4a"/><circle cx="26.2" cy="21.6" r="2.2" fill="#f7b6cf"/><circle cx="26.2" cy="21.6" r="0.8" fill="#ffd45e"/><path d="M8.5 19.5c-.3-4 .4-7.5 1.8-10M10.3 9.5l.9 3.6" stroke="#77ad57" stroke-width="1.4" stroke-linecap="round" fill="none"/><ellipse cx="10.3" cy="12.4" rx="1" ry="2.2" fill="#7a4e33"/>`,
  land: `<ellipse cx="18.5" cy="26" rx="15.2" ry="8" fill="#9fdcd2"/><ellipse cx="18.5" cy="24.8" rx="12.2" ry="6" fill="#f1dfb8"/><ellipse cx="17.6" cy="23.2" rx="8.6" ry="4.3" fill="#78ab55"/><ellipse cx="15.6" cy="22.1" rx="4" ry="1.8" fill="#a3c868"/><path d="M31.5 6.5v9M27 11h9" stroke="#e9a46f" stroke-width="2.6" stroke-linecap="round"/><path d="M5.2 31.4c2.4 1 5 1 7.4 0M25 32c2 .8 4.2.8 6.2 0" stroke="#fffaf0" stroke-width="1.3" stroke-linecap="round" fill="none"/>`,
  delete: `<rect x="11.6" y="13.2" width="16.8" height="20.4" rx="2.8" fill="#f6dcd4" stroke="#c98a7c" stroke-width="1.4"/><rect x="8.8" y="9.4" width="22.4" height="4.4" rx="2.2" fill="#e8a091"/><rect x="16.8" y="6.6" width="6.4" height="3.4" rx="1.7" fill="#e8a091"/><path d="M16.4 17.4v12.2M20 17.4v12.2M23.6 17.4v12.2" stroke="#c98a7c" stroke-width="1.5" stroke-linecap="round"/>`,
};

const LABELS: Record<Tool, string> = {
  select: tr('选择', 'Select'),
  block: tr('建筑', 'Build'),
  landmark: tr('地标', 'Wonders'),
  road: tr('街巷', 'Paths'),
  lamp: tr('田园', 'Rural'),
  tree: tr('乔木', 'Trees'),
  flowers: tr('花艺', 'Flora'),
  pond: tr('水景', 'Water'),
  land: tr('地块', 'Terrain'),
  delete: tr('删除', 'Erase'),
};

// 默认主栏隐藏旧欧式城镇建筑（block/landmark），聚焦纯净初级田园（底层与旧存档 100% 兼容）
const ORDER: Tool[] = ['select', 'lamp', 'road', 'tree', 'flowers', 'pond', 'land', 'delete'];

const HINTS: Record<Tool, [string, string]> = {
  select: [
    tr(
      '点选物件拖动或 R 旋转 · 拖动空地平移 · 右键旋转视角 · 滚轮缩放',
      'Click to move · R to rotate · Drag ground to pan · Right-drag or Alt+drag to orbit',
    ),
    tr('点选物件拖动 · 单指平移 · 双指缩放旋转', 'Tap to move · Drag to pan · Pinch to zoom'),
  ],
  block: [
    tr('左键盖一层 · 再点叠高 · 右键拆一层', 'Click to build · Click again to stack · Right-click to remove'),
    tr('轻点盖一层 · 再点叠高 · 长按拆一层', 'Tap to build · Tap again to stack · Hold to remove'),
  ],
  landmark: [tr('点地放置 · R 旋转', 'Click to place · R to rotate'), tr('点地放置', 'Tap to place')],
  road: [tr('左键拖动铺路 · 右键擦除', 'Drag to paint paths · Right-click to erase'), tr('拖动铺路 · 长按擦除', 'Drag to paint · Hold to erase')],
  lamp: [tr('点地放置 · R 旋转', 'Click to place · R to rotate'), tr('点地放置', 'Tap to place')],
  tree: [tr('左键种植或拖动造林 · 右键清除', 'Click or drag to plant · Right-click to clear'), tr('轻点或拖动种植 · 长按清除', 'Tap or drag to plant · Hold to clear')],
  flowers: [tr('左键拖动铺花海或点放花艺 · 右键擦除', 'Drag for meadows or click to place · Right-click to erase'), tr('拖动铺花海或点放花艺 · 长按擦除', 'Drag or tap · Hold to erase')],
  pond: [tr('左键拖动引水或点放水景 · 右键填平', 'Drag to paint water or click to place · Right-click to fill'), tr('拖动引水或点放水景 · 长按填平', 'Drag or tap · Hold to fill')],
  land: [tr('左键拖动铺地或堆山 · 右键还原', 'Drag to sculpt land or hills · Right-click to undo'), tr('拖动铺地或堆山 · 长按还原', 'Drag to sculpt · Hold to undo')],
  delete: [tr('点击拆除物件、道路或一层建筑 · Ctrl+Z 撤销', 'Click anything to remove · Ctrl+Z to undo'), tr('轻点拆除物件或道路', 'Tap to remove')],
};

interface ShelfCardItem {
  id: string;
  group?: string;
  label: string;
  tip: string;
  iconHtml: string;
  onSelect(): void;
}

interface ShelfGroupDef {
  id: string;
  label: string;
}

interface ShelfDrawerHandle {
  el: HTMLElement;
  setActive(itemId: string): void;
  setVisible(on: boolean): void;
  setBadge(itemId: string, text: string | null, tone?: 'normal' | 'locked' | 'done' | 'event'): void;
  hasTabs: boolean;
}

const EN_BADGE_MAP: Record<string, string> = {
  实力解锁: 'Milestone',
  初雪限定: 'Snow Event',
  小岛限定: 'Star Event',
  未解锁: 'Locked',
};

/** 通用「分层微缩建造抽屉」：顶部二级小标签（按需）+ 竖排图文小方卡 + 自动 ‹ › 翻页与滚轮横滑 */
function createShelfDrawer(opts: {
  ariaLabel: string;
  mobTitle?: string;
  groups?: ShelfGroupDef[];
  items: ShelfCardItem[];
  initialId: string;
  onGroupChange?(groupId: string): void;
  onBack?(): void;
}): ShelfDrawerHandle {
  const wrap = document.createElement('div');
  const hasTabs = !!(opts.groups && opts.groups.length > 1);
  wrap.className = `shelf-drawer${hasTabs ? ' has-tabs' : ''} hidden`;
  wrap.setAttribute('aria-label', opts.ariaLabel);

  // 手机横屏专属顶部返回栏（桌面端 display:none，零影响）
  const mobHead = document.createElement('div');
  mobHead.className = 'shelf-mob-head';
  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'shelf-mob-back';
  backBtn.innerHTML = `<span class="arr" aria-hidden="true">‹</span><span>${tr('返回', 'Back')}</span>`;
  backBtn.addEventListener('click', () => {
    sound.playDrawerClick(false);
    opts.onBack?.();
  });
  const mobTitle = document.createElement('span');
  mobTitle.className = 'shelf-mob-title';
  mobTitle.textContent = opts.mobTitle ?? '';
  mobHead.append(backBtn, mobTitle);
  wrap.appendChild(mobHead);

  let activeGroup = opts.groups?.[0]?.id ?? '';
  let activeItemId = opts.initialId;

  const tabBtns = new Map<string, HTMLButtonElement>();
  if (hasTabs && opts.groups) {
    const tabBar = document.createElement('div');
    tabBar.className = 'shelf-tabs';
    for (const g of opts.groups) {
      const cnt = opts.items.filter((x) => x.group === g.id).length;
      const tb = document.createElement('button');
      tb.type = 'button';
      tb.className = `shelf-tab${g.id === activeGroup ? ' active' : ''}`;
      tb.innerHTML = `<span>${g.label}</span><em>${cnt}</em>`;
      tb.addEventListener('click', () => {
        activeGroup = g.id;
        sound.playDrawerClick(true);
        syncGroupView();
        opts.onGroupChange?.(g.id);
      });
      tabBtns.set(g.id, tb);
      tabBar.appendChild(tb);
    }
    wrap.appendChild(tabBar);
  }

  const viewport = document.createElement('div');
  viewport.className = 'shelf-viewport';

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'shelf-nav prev hidden-nav';
  prevBtn.setAttribute('aria-label', '向左翻页');
  prevBtn.textContent = '‹';

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'shelf-nav next hidden-nav';
  nextBtn.setAttribute('aria-label', '向右翻页');
  nextBtn.textContent = '›';

  const track = document.createElement('div');
  track.className = 'shelf-track';

/** 英文模式下的 64 张建造卡片与锁标映射（短词防溢出） */
const EN_CARD_MAP: Record<string, [string, string]> = {
  // Homes & Shops
  奶油小木屋: ['Cottage', 'Cozy home · stackable'],
  海风阳台居: ['Balcony', 'Seaside balcony home · stackable'],
  暖阳阁楼屋: ['Attic', 'Sunny gable cottage · stackable'],
  烘焙坊: ['Bakery', 'Corner bakery · stackable'],
  鲜花铺: ['Florist', 'Flower shop · stackable'],
  咖啡馆: ['Cafe', 'Seaside cafe · stackable'],
  海风邮局: ['Post Office', 'Island post office · stackable'],
  // Landmarks
  阳光花房: ['Sunroom', 'Glass conservatory'],
  四面钟楼: ['Clocktower', 'Four-sided town clocktower'],
  海角灯塔: ['Lighthouse', 'Rotating coastal lighthouse'],
  荷兰大风车: ['Windmill', 'Classic windmill · R to rotate'],
  中式古塔: ['Pagoda', 'Seaside pagoda · R to rotate'],
  星海天文台: ['Observatory', 'Wonder (max 1) · Unlock at 12 floors or 15 paths'],
  初雪圣诞树: ['Snow Tree', 'Event Wonder (max 1) · Unlock via First Snow event'],
  星海神树: ['Star Tree', 'Event Wonder (max 1) · Unlock via My Island event'],
  // Rural starter
  '茅草小棚 Lv.1': ['Thatch Hut', 'Lv.1 starter hut · select to upgrade · R to rotate'],
  '温暖农舍 Lv.2': ['Farmhouse', 'Lv.2 chimney cottage · select to upgrade · R to rotate'],
  '庭院农庄 Lv.3': ['Homestead', 'Lv.3 yard & porch homestead · R to rotate'],
  青菜田畦: ['Veggie Plot', 'Raised countryside veggie beds · R to rotate'],
  金黄麦田: ['Wheat Field', 'Golden wheat plot with scarecrow · R to rotate'],
  // Cozy & Rides
  沙滩遮阳伞: ['Parasol', 'Beach umbrella & loungers · R to rotate'],
  发光贩卖机: ['Vending', 'Glowing vending machine · R to rotate'],
  铁道候车亭: ['Rail Stop', 'Seaside rail shelter · R to rotate'],
  许愿绘马架: ['Wish Rack', 'Wooden wish plaques · R to rotate'],
  复古街灯: ['Lamp', 'Warm street lamp'],
  月亮花灯: ['Moon Lamp', 'Crescent lantern'],
  草莓野餐: ['Picnic', 'Strawberry picnic blanket'],
  篝火露营: ['Campfire', 'Cozy tent & campfire'],
  浪漫摩天轮: ['Ferris', 'Animated Ferris wheel · R to rotate'],
  旋转木马: ['Carousel', 'Spinning carousel'],
  热气球: ['Balloon', 'Pastel hot-air balloon'],
  花藤秋千: ['Swing', 'Floral trellis swing'],
  许愿喷泉: ['Fountain', 'Wishing fountain'],
  // Terrain
  扩岛草地: ['Meadow', 'Drag to expand grass · Right-click to erase'],
  金色沙滩: ['Beach', 'Drag to paint sandy beach · Right-click to erase'],
  海角礁石: ['Cliffs', 'Drag to paint coastal rock · Right-click to erase'],
  堆山造丘: ['Hills', 'Click/drag to raise hills (3 tiers) · Right-click to lower'],
  // Water
  清澈溪湖: ['Pond', 'Drag to paint ponds & streams · Right-click to fill'],
  石砌运河: ['Canal', 'Drag to paint stone canals · Right-click to fill'],
  秘境温泉: ['Onsen', 'Drag to paint steaming hot springs · Right-click to fill'],
  水中鸟居: ['Torii Gate', 'Place on water · R to rotate'],
  湖心小亭: ['Pavilion', 'Lakeside gazebo · R to rotate'],
  游湖天鹅船: ['Swan Boat', 'Place on water · R to rotate'],
  许愿河灯: ['Lantern', 'Floating lotus lantern · R to rotate'],
  // Flora
  薰衣草海: ['Lavender', 'Drag to paint lavender · Right-click to erase'],
  向日葵田: ['Sunflowers', 'Drag to paint sunflowers · Right-click to erase'],
  粉黛花海: ['Pink Grass', 'Drag to paint pink muhly · Right-click to erase'],
  彩虹郁金香: ['Tulips', 'Drag to paint tulips · Right-click to erase'],
  雏菊草甸: ['Daisies', 'Drag to paint daisies · Right-click to erase'],
  蓝白绣球: ['Blue Hydr.', 'Blue hydrangea bush'],
  粉紫绣球: ['Pink Hydr.', 'Pink hydrangea bush'],
  浪漫玫瑰: ['Roses', 'Garden rose bush'],
  鲜花拱门: ['Flower Arch', 'Place over paths · R to rotate'],
  复古花车: ['Flower Cart', 'Vintage flower cart · R to rotate'],
  // Trees
  樱花山林: ['Sakura', 'Drag to plant sakura grove · Right-click to clear'],
  红枫银杏: ['Autumn', 'Drag to plant maple & ginkgo · Right-click to clear'],
  岚山翠竹: ['Bamboo', 'Drag to plant bamboo grove · Right-click to clear'],
  童话森林: ['Woodland', 'Drag to plant pine forest · Right-click to clear'],
  热带椰林: ['Palm Grove', 'Drag to plant palms (sand ok) · Right-click to clear'],
  粉白樱花: ['Sakura', 'Single sakura tree'],
  秋日红枫: ['Maple', 'Single red maple'],
  金黄银杏: ['Ginkgo', 'Single golden ginkgo'],
  垂丝紫藤: ['Wisteria', 'Single wisteria tree'],
  海边椰树: ['Palm', 'Single palm tree (sand ok)'],
  翠绿圆冠: ['Oak', 'Single green oak'],
  红苹果树: ['Apple', 'Single apple tree'],
  蜜柑橘树: ['Citrus', 'Single orange tree'],
  修长松柏: ['Pine', 'Single tall pine'],
};

  const cardEls = new Map<string, HTMLButtonElement>();
  for (const item of opts.items) {
    const mapped = IS_EN ? EN_CARD_MAP[item.label] : undefined;
    const dispLabel = mapped ? mapped[0] : item.label;
    const dispTip = mapped ? mapped[1] : item.tip;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `shelf-card${item.id === activeItemId ? ' active' : ''}`;
    btn.title = dispTip;
    btn.dataset.group = item.group ?? '';
    btn.innerHTML = `<span class="shelf-ico">${item.iconHtml}</span><span class="shelf-lbl">${dispLabel}</span><span class="shelf-badge hidden"></span>`;
    btn.addEventListener('click', () => {
      activeItemId = item.id;
      cardEls.forEach((el, id) => el.classList.toggle('active', id === activeItemId));
      if (!btn.classList.contains('is-locked')) sound.playDrawerClick(false);
      item.onSelect();
    });
    cardEls.set(item.id, btn);
    track.appendChild(btn);
  }

  const updateNavArrows = () => {
    const maxScroll = track.scrollWidth - track.clientWidth;
    const hasOverflow = maxScroll > 4;
    prevBtn.classList.toggle('hidden-nav', !hasOverflow || track.scrollLeft <= 2);
    nextBtn.classList.toggle('hidden-nav', !hasOverflow || track.scrollLeft >= maxScroll - 2);
  };

  prevBtn.addEventListener('click', () => {
    sound.playPageFlip();
    track.scrollBy({ left: -240, behavior: 'smooth' });
  });
  nextBtn.addEventListener('click', () => {
    sound.playPageFlip();
    track.scrollBy({ left: 240, behavior: 'smooth' });
  });
  track.addEventListener('scroll', updateNavArrows, { passive: true });
  track.addEventListener(
    'wheel',
    (e) => {
      if (track.scrollWidth > track.clientWidth + 4 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        e.stopPropagation();
        track.scrollLeft += e.deltaY;
      }
    },
    { passive: false },
  );

  const syncGroupView = () => {
    if (hasTabs) {
      tabBtns.forEach((tb, gid) => tb.classList.toggle('active', gid === activeGroup));
      cardEls.forEach((el) => {
        el.classList.toggle('group-hidden', el.dataset.group !== activeGroup);
      });
    }
    track.scrollLeft = 0;
    requestAnimationFrame(updateNavArrows);
  };

  viewport.append(prevBtn, track, nextBtn);
  wrap.appendChild(viewport);

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => updateNavArrows());
    ro.observe(track);
  }
  syncGroupView();

  return {
    el: wrap,
    hasTabs,
    setActive(itemId: string) {
      activeItemId = itemId;
      const found = opts.items.find((x) => x.id === itemId);
      if (hasTabs && found?.group && found.group !== activeGroup) {
        activeGroup = found.group;
        syncGroupView();
      }
      cardEls.forEach((el, id) => el.classList.toggle('active', id === activeItemId));
    },
    setVisible(on: boolean) {
      wrap.classList.toggle('hidden', !on);
      if (on) requestAnimationFrame(updateNavArrows);
    },
    setBadge(itemId: string, text: string | null, tone: 'normal' | 'locked' | 'done' | 'event' = 'normal') {
      const btn = cardEls.get(itemId);
      if (!btn) return;
      const b = btn.querySelector('.shelf-badge') as HTMLElement | null;
      btn.classList.toggle('is-locked', tone === 'locked');
      if (!b) return;
      if (!text) {
        b.className = 'shelf-badge hidden';
        b.textContent = '';
      } else {
        b.className = `shelf-badge tone-${tone}`;
        b.textContent = text;
      }
    },
  };
}

interface BuildingChoice {
  color: number;
  group: 'home' | 'shop';
  label: string;
  tip: string;
  svg: string;
}

/** 建筑抽屉：温馨民居（3 款）+ 特色商铺（4 款含月光邮局） */
const BUILDING_CHOICES: BuildingChoice[] = [
  {
    color: 6,
    group: 'home',
    label: '奶油小木屋',
    tip: '温馨民居 · 可叠高',
    svg: `<svg viewBox="0 0 28 28"><rect x="19" y="5" width="3" height="6" rx="0.8" fill="#c79573"/><path d="M4 13.5 14 5.5l10 8z" fill="#d27358" stroke="#a6523b" stroke-width="1.2" stroke-linejoin="round"/><rect x="6.5" y="13" width="15" height="11" rx="1.2" fill="#f8efe0" stroke="#c9b496" stroke-width="1.1"/><rect x="12" y="17.5" width="4" height="6.5" rx="1.6" fill="#b37b4c"/><rect x="8.2" y="15.5" width="2.8" height="2.8" rx="0.6" fill="#9bc3d9"/><rect x="17" y="15.5" width="2.8" height="2.8" rx="0.6" fill="#9bc3d9"/></svg>`,
  },
  {
    color: 7,
    group: 'home',
    label: '海风阳台居',
    tip: '温馨民居 · 可叠高',
    svg: `<svg viewBox="0 0 28 28"><path d="M4 13.5 14 5.5l10 8z" fill="#4f8d93" stroke="#3b6e74" stroke-width="1.2" stroke-linejoin="round"/><rect x="6.5" y="13" width="15" height="11" rx="1.2" fill="#f7dcd6" stroke="#d4aba2" stroke-width="1.1"/><rect x="9.5" y="15.2" width="9" height="3.2" rx="0.8" fill="#9bc3d9" stroke="#fffaf2" stroke-width="0.9"/><path d="M8.5 18.8h11" stroke="#fffaf2" stroke-width="1.6" stroke-linecap="round"/><circle cx="11" cy="18.3" r="1.2" fill="#f28ca8"/><circle cx="14" cy="18.2" r="1.2" fill="#ffe17a"/><circle cx="17" cy="18.3" r="1.2" fill="#f28ca8"/><rect x="12.2" y="20" width="3.6" height="4" rx="1" fill="#4f8d93"/></svg>`,
  },
  {
    color: 8,
    group: 'home',
    label: '暖阳阁楼屋',
    tip: '温馨民居 · 可叠高',
    svg: `<svg viewBox="0 0 28 28"><path d="M4 13.8 14 5.2l10 8.6z" fill="#647b94" stroke="#4c6075" stroke-width="1.2" stroke-linejoin="round"/><circle cx="14" cy="10.4" r="2" fill="#ffe79e" stroke="#fffaf2" stroke-width="0.9"/><rect x="6.5" y="13.2" width="15" height="10.8" rx="1.2" fill="#f6e0b3" stroke="#cbb07e" stroke-width="1.1"/><rect x="12" y="18" width="4" height="6" rx="1.5" fill="#6e8ead"/><rect x="8.2" y="15.6" width="2.8" height="3" rx="0.6" fill="#9bc3d9"/><rect x="17" y="15.6" width="2.8" height="3" rx="0.6" fill="#9bc3d9"/></svg>`,
  },
  {
    color: 0,
    group: 'shop',
    label: '烘焙坊',
    tip: '特色商铺 · 可叠高',
    svg: `<svg viewBox="0 0 28 28"><path d="M4 12.5 14 5.5l10 7z" fill="#d27358" stroke="#a6523b" stroke-width="1.1" stroke-linejoin="round"/><rect x="6" y="12" width="16" height="12" rx="1.2" fill="#f7ecd8" stroke="#cdb795" stroke-width="1.1"/><path d="M5 13h18l-1 3.4H6z" fill="#d9826b"/><path d="M9 13v3.4M14 13v3.4M19 13v3.4" stroke="#fffaf0" stroke-width="1.8"/><rect x="8" y="18" width="5.5" height="4" rx="0.8" fill="#ffe19c" stroke="#b98b62" stroke-width="0.9"/><rect x="15.5" y="18.2" width="4" height="5.8" rx="1.2" fill="#6f93b8"/></svg>`,
  },
  {
    color: 2,
    group: 'shop',
    label: '鲜花铺',
    tip: '特色商铺 · 可叠高',
    svg: `<svg viewBox="0 0 28 28"><path d="M4 12.5 14 5.5l10 7z" fill="#e08979" stroke="#b86557" stroke-width="1.1" stroke-linejoin="round"/><rect x="6" y="12" width="16" height="12" rx="1.2" fill="#d8eee4" stroke="#9ec4b2" stroke-width="1.1"/><rect x="6" y="13" width="16" height="3.2" rx="0.8" fill="#e99a8a"/><circle cx="10" cy="21" r="2.2" fill="#f492b6"/><circle cx="13.5" cy="20.4" r="2" fill="#ffe078"/><circle cx="16.8" cy="21.2" r="2.1" fill="#a78ad9"/><path d="M8.5 22.8h10" stroke="#76a868" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  },
  {
    color: 1,
    group: 'shop',
    label: '咖啡馆',
    tip: '特色商铺 · 可叠高',
    svg: `<svg viewBox="0 0 28 28"><path d="M4 12.5 14 5.5l10 7z" fill="#4f8d93" stroke="#3b6e74" stroke-width="1.1" stroke-linejoin="round"/><rect x="6" y="12" width="16" height="12" rx="1.2" fill="#f7dcd5" stroke="#d4aba2" stroke-width="1.1"/><path d="M5 13h18l-1 3.4H6z" fill="#5f9ea3"/><path d="M9 13v3.4M14 13v3.4M19 13v3.4" stroke="#fffaf0" stroke-width="1.8"/><path d="M10.5 18.2h6.5v2.6a3 3 0 0 1-3 3h-.5a3 3 0 0 1-3-3z" fill="#fffaf2" stroke="#7a523c" stroke-width="1.1"/><path d="M17 19h1.3a1.2 1.2 0 0 1 0 2.4H17" fill="none" stroke="#7a523c" stroke-width="1.1"/></svg>`,
  },
  {
    color: 5,
    group: 'shop',
    label: '海风邮局',
    tip: '特色商铺 · 可叠高',
    svg: `<svg viewBox="0 0 28 28"><path d="M3.5 12.5 13 5.5l9.5 7z" fill="#4b7f6e" stroke="#355e50" stroke-width="1.1" stroke-linejoin="round"/><rect x="5.5" y="12" width="15" height="12" rx="1.2" fill="#f5efe0" stroke="#c9bc9e" stroke-width="1.1"/><path d="M5 13h16l-.8 3.2H5.8z" fill="#4b7f6e"/><path d="M8.5 13v3.2M13 13v3.2M17.5 13v3.2" stroke="#fffaf0" stroke-width="1.6"/><rect x="7.5" y="18" width="6.5" height="4.4" rx="0.8" fill="#fffaf0" stroke="#4b7f6e" stroke-width="0.9"/><path d="M7.8 18.4 10.7 20.6l3-2.2" fill="none" stroke="#d46252" stroke-width="1"/><rect x="21.5" y="16.5" width="3.8" height="7.5" rx="1.8" fill="#d45a4c" stroke="#9e3d32" stroke-width="0.9"/><rect x="22.3" y="18.6" width="2.2" height="1" fill="#ffe188"/></svg>`,
  },
];

/** 地标抽屉：海岛经典（5款无上限）+ 筑梦奇观（限1座实力解锁）+ 活动限定（限1座礼券解锁） */
interface LandmarkChoice {
  id: string;
  group: 'classic' | 'wonder' | 'event';
  blockMode?: Exclude<BlockMode, 'normal'>;
  entityVariant?: number;
  label: string;
  tip: string;
  lockedTag?: string;
  svg: string;
}

const LANDMARK_ITEMS: LandmarkChoice[] = [
  {
    id: 'sunroom',
    group: 'classic',
    blockMode: 'sunroom',
    label: '阳光花房',
    tip: '田园经典 · 玻璃温室',
    svg: `<svg viewBox="0 0 28 28"><path d="M5 14a9 9 0 0 1 18 0z" fill="#e6f0e4" stroke="#8aa892" stroke-width="1.3"/><rect x="5" y="14" width="18" height="10" rx="1.2" fill="#eef4ea" stroke="#8aa892" stroke-width="1.3"/><path d="M14 5v19M9.5 6.8v17.2M18.5 6.8v17.2M5 18.5h18" stroke="#ffffff" stroke-width="1.1"/><circle cx="11" cy="21" r="2.2" fill="#82a67a"/><circle cx="16.5" cy="20.5" r="2.5" fill="#99b884"/><circle cx="14" cy="19.5" r="1.4" fill="#e8a8b5"/></svg>`,
  },
  {
    id: 'clocktower',
    group: 'classic',
    blockMode: 'clocktower',
    label: '四面钟楼',
    tip: '田园经典 · 乡间钟楼',
    svg: `<svg viewBox="0 0 28 28"><path d="M9.5 10.5 14 3.5l4.5 7z" fill="#748594" stroke="#566675" stroke-width="1.1" stroke-linejoin="round"/><rect x="9.5" y="10.2" width="9" height="14.3" rx="1" fill="#f4ecda" stroke="#c8b393" stroke-width="1.1"/><circle cx="14" cy="14.5" r="3.1" fill="#f7eed3" stroke="#cca15a" stroke-width="1.2"/><path d="M14 14.5v-1.8M14 14.5l1.3.9" stroke="#5c4a3e" stroke-width="1.1" stroke-linecap="round"/><rect x="12.4" y="20" width="3.2" height="4.5" rx="1.4" fill="#9a704c"/></svg>`,
  },
  {
    id: 'lighthouse',
    group: 'classic',
    blockMode: 'lighthouse',
    label: '海角灯塔',
    tip: '田园经典 · 海岸灯塔',
    svg: `<svg viewBox="0 0 28 28"><circle cx="14" cy="9.5" r="5.5" fill="#f5e3ad" opacity="0.6"/><path d="M10 24.5h8l-1.3-12h-5.4z" fill="#f6efe2" stroke="#8a8c8a" stroke-width="1.1" stroke-linejoin="round"/><path d="M10.8 18.6h6.4" stroke="#c87e64" stroke-width="2.6"/><rect x="11.2" y="9" width="5.6" height="3.5" rx="0.8" fill="#f2d88b" stroke="#8a8c8a" stroke-width="1"/><path d="M9.8 9.2 14 5l4.2 4.2z" fill="#c87e64" stroke="#9e5e49" stroke-width="1" stroke-linejoin="round"/><path d="M6.5 24.8h15" stroke="#88b0af" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  },
  {
    id: 'lm-15',
    group: 'classic',
    entityVariant: 15,
    label: '荷兰大风车',
    tip: '田园经典 · 乡间风车磨坊 · R 旋转',
    svg: `<svg viewBox="0 0 28 28"><path d="M9.5 24.5h9l-1.6-13.5h-5.8z" fill="#f4ecda" stroke="#c5b49b" stroke-width="1.1" stroke-linejoin="round"/><path d="M10.2 11.2 14 6.8l3.8 4.4z" fill="#c47b63" stroke="#965946" stroke-width="1" stroke-linejoin="round"/><rect x="12.6" y="19.5" width="2.8" height="5" rx="1.2" fill="#9c7250"/><path d="M6.2 4.8 21.8 20.4M21.8 4.8 6.2 20.4" stroke="#8a6344" stroke-width="1.8" stroke-linecap="round"/><path d="M7.2 5.8 12.6 11.2M20.8 5.8 15.4 11.2M7.2 19.4 12.6 14M20.8 19.4 15.4 14" stroke="#f6efe0" stroke-width="2.6" stroke-linecap="round" opacity="0.88"/><circle cx="14" cy="12.6" r="1.7" fill="#deb868"/></svg>`,
  },
];

/** 田园抽屉：初级农舍与田地（支持 Lv.1 → Lv.2 → Lv.3 点选升级） | 田园小品 */
const LIFE_ITEMS: { variant: number; group: 'farm' | 'cozy'; label: string; tip: string; svg: string }[] = [
  {
    variant: 20,
    group: 'farm',
    label: '茅草小棚 Lv.1',
    tip: '初级农舍 · 选中可升级 · R 旋转',
    svg: `<svg viewBox="0 0 28 28"><path d="M4.5 14.5 14 7l9.5 7.5z" fill="#d4bc84" stroke="#a38750" stroke-width="1.1" stroke-linejoin="round"/><rect x="7" y="14" width="14" height="10" rx="1.2" fill="#efe5d0" stroke="#bfb092" stroke-width="1.1"/><rect x="12" y="18" width="4" height="6" rx="1.4" fill="#9c7250"/><path d="M5 24.2h18" stroke="#93b47d" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  },
  {
    variant: 21,
    group: 'farm',
    label: '温暖农舍 Lv.2',
    tip: '进阶农舍 · 带石烟囱与柴火 · 选中可升级',
    svg: `<svg viewBox="0 0 28 28"><rect x="7.5" y="5.5" width="3" height="6.5" rx="0.6" fill="#b8afa2" stroke="#8e8679" stroke-width="0.9"/><path d="M4 14 14 6.2 24 14z" fill="#c9ae74" stroke="#9a7f4a" stroke-width="1.1" stroke-linejoin="round"/><rect x="6.5" y="13.5" width="15" height="10.5" rx="1.2" fill="#f4ecda" stroke="#bfb092" stroke-width="1.1"/><rect x="12" y="18" width="4" height="6" rx="1.4" fill="#9c7250"/><rect x="8.2" y="15.8" width="2.8" height="2.8" rx="0.6" fill="#a6c4d4"/><rect x="17" y="15.8" width="2.8" height="2.8" rx="0.6" fill="#a6c4d4"/></svg>`,
  },
  {
    variant: 22,
    group: 'farm',
    label: '庭院农庄 Lv.3',
    tip: '满级农庄 · 带侧棚、木篱笆与暖灯',
    svg: `<svg viewBox="0 0 28 28"><rect x="6.5" y="5.5" width="2.8" height="6" rx="0.6" fill="#b8afa2"/><path d="M3.5 13.8 12.5 6.4 21.5 13.8z" fill="#c87e64" stroke="#965a44" stroke-width="1.1" stroke-linejoin="round"/><rect x="5.5" y="13.4" width="14" height="10.6" rx="1.2" fill="#f5eedc" stroke="#bfb092" stroke-width="1.1"/><path d="M19.5 15.2 25 17v7h-5.5z" fill="#efe4cf" stroke="#b59d7a" stroke-width="1"/><path d="M19.2 15.2 25.4 17.2" stroke="#c87e64" stroke-width="2" stroke-linecap="round"/><rect x="10.8" y="18" width="3.6" height="6" rx="1.3" fill="#9c7250"/><circle cx="16.2" cy="17.2" r="1.4" fill="#f2ca78"/></svg>`,
  },
  {
    variant: 23,
    group: 'farm',
    label: '青菜田畦',
    tip: '田园农地 · 菜畦与胡萝卜 · R 旋转',
    svg: `<svg viewBox="0 0 28 28"><rect x="4" y="8" width="20" height="14" rx="2" fill="#826348" stroke="#9c7250" stroke-width="1.4"/><path d="M6.5 12h15M6.5 16h15M6.5 19.5h15" stroke="#6f523a" stroke-width="1.3" stroke-linecap="round"/><circle cx="9.5" cy="11.5" r="2.2" fill="#97b881"/><circle cx="14.5" cy="11.5" r="2.2" fill="#b7cc94"/><circle cx="19" cy="11.5" r="2.1" fill="#97b881"/><circle cx="11" cy="16" r="1.6" fill="#dc905e"/><circle cx="16.5" cy="16" r="1.6" fill="#dc905e"/></svg>`,
  },
  {
    variant: 24,
    group: 'farm',
    label: '金黄麦田',
    tip: '田园农地 · 麦浪与稻草人 · R 旋转',
    svg: `<svg viewBox="0 0 28 28"><rect x="4" y="10" width="20" height="13" rx="2" fill="#826348" stroke="#9c7250" stroke-width="1.4"/><path d="M7.5 20V11M11 20V10M14.5 20V11M18 20V10.5M21 20V12" stroke="#dfc170" stroke-width="2" stroke-linecap="round"/><circle cx="7.5" cy="10" r="1.4" fill="#ead28a"/><circle cx="11" cy="9.2" r="1.5" fill="#ead28a"/><circle cx="14.5" cy="10" r="1.4" fill="#ead28a"/><circle cx="18" cy="9.6" r="1.5" fill="#ead28a"/></svg>`,
  },
  {
    variant: 0,
    group: 'cozy',
    label: '复古街灯',
    tip: '田园小品',
    svg: `<svg viewBox="0 0 28 28"><circle cx="14" cy="10" r="6" fill="#f5df9f" opacity="0.5"/><rect x="13" y="13.5" width="2" height="10.5" fill="#524d52"/><rect x="11" y="23" width="6" height="1.8" rx="0.9" fill="#a29789"/><path d="M10.8 13.5h6.4l.8-4.8h-8z" fill="#f2ca78" stroke="#524d52" stroke-width="1.1" stroke-linejoin="round"/><path d="M9.4 8.8 14 5.2l4.6 3.6z" fill="#524d52"/></svg>`,
  },
  {
    variant: 4,
    group: 'cozy',
    label: '草莓野餐',
    tip: '田园小品',
    svg: `<svg viewBox="0 0 28 28"><path d="M4.5 21.5 9.5 14h9l5 7.5z" fill="#f0d9d2" stroke="#cfa99e" stroke-width="1" stroke-linejoin="round"/><path d="M9.5 14l-1.5 7.5M14 14v7.5M18.5 14l1.5 7.5M6.8 17.8h14.4" stroke="#faf3e8" stroke-width="1.1"/><rect x="10.5" y="13.5" width="7" height="4.4" rx="1" fill="#cfa272" stroke="#9e7246" stroke-width="0.9"/><path d="M11.6 13.5a2.4 2.8 0 0 1 4.8 0" fill="none" stroke="#9e7246" stroke-width="1.2"/><circle cx="18.8" cy="17" r="1.7" fill="#faf4e8"/><circle cx="18.8" cy="15.8" r="0.9" fill="#d97682"/></svg>`,
  },
  {
    variant: 5,
    group: 'cozy',
    label: '篝火露营',
    tip: '田园小品',
    svg: `<svg viewBox="0 0 28 28"><path d="M5 21.5 12 8.2l7 13.3z" fill="#f2eadb" stroke="#c0b098" stroke-width="1.1" stroke-linejoin="round"/><path d="M12 13.5 9.4 21.5h5.2z" fill="#6b5e54"/><path d="M21 21.8c-1.8 0-2.6-1.4-2.2-3.2.4-1.5 1.8-2.4 2.2-3.8.5 1.3 1.9 2.2 2.2 3.8.4 1.8-.4 3.2-2.2 3.2z" fill="#eb9852"/><path d="M21 21.2c-.8 0-1.2-.7-1-1.6.2-.8.8-1.2 1-1.9.3.7.8 1.1 1 1.9.2.9-.2 1.6-1 1.6z" fill="#f5dc82"/><circle cx="18.8" cy="22.4" r="1.2" fill="#8f877b"/><circle cx="23.2" cy="22.4" r="1.2" fill="#8f877b"/></svg>`,
  },
  {
    variant: 6,
    group: 'cozy',
    label: '花藤秋千',
    tip: '田园小品',
    svg: `<svg viewBox="0 0 28 28"><path d="M7 23.5V9.2h14v14.3" fill="none" stroke="#f5eee2" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 23.5V9.2h14v14.3" fill="none" stroke="#c8bcab" stroke-width="0.8"/><path d="M11.2 9.4v9.2M16.8 9.4v9.2" stroke="#c29e6e" stroke-width="1.1"/><rect x="10" y="18.2" width="8" height="2.2" rx="0.8" fill="#f5eee2" stroke="#b9a892" stroke-width="0.8"/><circle cx="8.5" cy="9" r="2.2" fill="#84a678"/><circle cx="14" cy="8.2" r="2.4" fill="#c2b0de"/><circle cx="19.5" cy="9" r="2.2" fill="#e8a8b5"/><path d="M11 10v3.2M17 10v3.2" stroke="#c2b0de" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  },
];

/** 地块抽屉：扩岛草地 / 金色沙滩 / 海角礁石 / 堆山造丘 */
const LAND_BRUSHES: { brush: LandBrush; label: string; tip: string; svg: string }[] = [
  {
    brush: 'grass',
    label: '扩岛草地',
    tip: '拖动扩岛或刷绿草 · 右键擦回海里',
    svg: `<svg viewBox="0 0 28 28"><ellipse cx="14" cy="18.5" rx="11" ry="5.5" fill="#9fdcd2"/><ellipse cx="14" cy="17.2" rx="9" ry="4.4" fill="#f1dfb8"/><ellipse cx="14" cy="15.8" rx="6.8" ry="3.3" fill="#76ac54"/><path d="M11 14.8c0-2 .8-3.2 1.4-4M14 14.6c0-2.4.4-3.8.9-4.6M16.8 15c.3-1.8 1-2.8 1.6-3.4" stroke="#5c9140" stroke-width="1.4" stroke-linecap="round" fill="none"/></svg>`,
  },
  {
    brush: 'sand',
    label: '金色沙滩',
    tip: '拖动刷出沙滩 · 右键擦回海里',
    svg: `<svg viewBox="0 0 28 28"><ellipse cx="14" cy="19" rx="11" ry="5.2" fill="#8fd2d8"/><ellipse cx="14" cy="17" rx="9.4" ry="4.6" fill="#f2d9a0" stroke="#d9b773" stroke-width="1"/><path d="M8.5 16.6c2.5-.8 5-.8 7.5 0M11.5 18.8c2.2-.6 4.4-.6 6.6 0" stroke="#fff4d6" stroke-width="1.2" stroke-linecap="round" fill="none"/><circle cx="18.5" cy="14.5" r="1.8" fill="#f4b6a4"/><circle cx="9.8" cy="14.2" r="1.1" fill="#fff7e2"/></svg>`,
  },
  {
    brush: 'rock',
    label: '海角礁石',
    tip: '拖动刷出岩台 · 右键擦回海里',
    svg: `<svg viewBox="0 0 28 28"><ellipse cx="14" cy="20.2" rx="10.5" ry="4.4" fill="#9fdcd2"/><path d="M5.5 19.2 8 12.2l6.2-2.2 6.4 2.4 2 6.8-4.5 2.4h-8.2z" fill="#c7bfb2" stroke="#8c8376" stroke-width="1.1" stroke-linejoin="round"/><path d="M8 12.2 14.2 14.2l6.4-1.8M14.2 14.2v7.4" stroke="#a69d90" stroke-width="1.1"/><path d="M8.5 12l5.6-1.9 5.5 2-5.4 1.7z" fill="#ded7ca"/></svg>`,
  },
  {
    brush: 'hill',
    label: '堆山造丘',
    tip: '左键逐层隆起（最高 3 层）· 右键削低',
    svg: `<svg viewBox="0 0 28 28"><path d="M3.5 21.5c2.2-6.5 6-11.5 10.5-11.5s8.3 5 10.5 11.5z" fill="#7cb25a" stroke="#5b8c40" stroke-width="1.1" stroke-linejoin="round"/><path d="M7.5 21.5c1.5-3.6 3.8-6.2 6.5-6.2s5 2.6 6.5 6.2z" fill="#c9b498" opacity="0.65"/><path d="M9.8 13.6c1.5-2.2 2.8-3.4 4.2-3.4s2.7 1.2 4.2 3.4c-2 .8-6.4.8-8.4 0z" fill="#94c66a"/><path d="M14 8.5V3.5M11.5 5.8 14 3.3l2.5 2.5" stroke="#e58c4e" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
  },
];

const svg = (inner: string) => `<svg viewBox="0 0 40 40" aria-hidden="true">${inner}</svg>`;
const UNDO = `<path d="M15 12 8.5 18.2 15 24.4" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M9.5 18.2h13.2a8 8 0 0 1 0 16H18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`;
const MOVE = `<path d="M20 8.5v23M8.5 20h23M15.8 12.7 20 8.5l4.2 4.2M15.8 27.3 20 31.5l4.2-4.2M12.7 15.8 8.5 20l4.2 4.2M27.3 15.8 31.5 20l-4.2 4.2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
const ROTATE = `<path d="M29.5 20a9.5 9.5 0 1 1-3-6.9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M27.6 8.2v6h-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
const TRASH = `<path d="M12 14h16l-1.4 17.2a2.4 2.4 0 0 1-2.4 2.2h-8.4a2.4 2.4 0 0 1-2.4-2.2z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><path d="M9.5 13.5h21M17 9.6h6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`;
const UPGRADE = `<path d="M20 9v22M12.5 16.5 20 9l7.5 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
const CLOSE = `<path d="M13 13l14 14M27 13 13 27" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`;

/** 水景抽屉：Tab 1 自由水系画笔（3款）+ Tab 2 水上奇观魔法件（4款），全套手绘微缩 SVG 图标 */
const WATER_BRUSH_ITEMS: { brush: WaterKind; label: string; tip: string; svg: string }[] = [
  {
    brush: 'lake',
    label: '清澈溪湖',
    tip: '左键拖动引出溪湖 · 右键填平',
    svg: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#92c26d"/><path d="M5.5 16.5c1-5 5-8.5 10.5-7.5 4.2.8 6.8 3.6 6.2 7.2-.6 3.8-4.5 5.6-9.5 5.4-4.8-.2-8-1.4-7.2-5.1z" fill="#7ad1c4" stroke="#e4dcb8" stroke-width="1.2"/><path d="M9.5 15.5c2.2-1.2 4.8-1.2 7 0" fill="none" stroke="#c8f6ee" stroke-width="1.1" stroke-linecap="round"/><circle cx="17.8" cy="17.2" r="2.3" fill="#5da04f"/><circle cx="17.8" cy="17" r="1.2" fill="#f7a8c4"/><circle cx="10.2" cy="18.2" r="1.6" fill="#5da04f"/></svg>`,
  },
  {
    brush: 'canal',
    label: '石砌运河',
    tip: '左键拖动引出石堤运河 · 右键填平',
    svg: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#ded6c6"/><rect x="5" y="4.5" width="3.4" height="19" rx="1" fill="#efe8da" stroke="#b9b09f" stroke-width="0.9"/><rect x="19.6" y="4.5" width="3.4" height="19" rx="1" fill="#efe8da" stroke="#b9b09f" stroke-width="0.9"/><rect x="8.6" y="4.5" width="10.8" height="19" fill="#64b8b4"/><path d="M11 9.5c1.6-.7 3.2-.7 4.8 0M12 15.5c1.8-.7 3.4-.7 5.2 0M10.5 20.5c1.5-.6 3-.6 4.5 0" fill="none" stroke="#c4f4f0" stroke-width="1.1" stroke-linecap="round"/><circle cx="6.7" cy="9" r="1.1" fill="#c7beb0"/><circle cx="21.3" cy="19" r="1.1" fill="#c7beb0"/></svg>`,
  },
];

const WATER_PROP_ITEMS: { variant: number; label: string; tip: string; svg: string }[] = [
  {
    variant: 4,
    label: '湖心小亭',
    tip: '可放水面 · R 旋转',
    svg: `<svg viewBox="0 0 28 28"><ellipse cx="14" cy="23.2" rx="10.5" ry="3" fill="#86d2cf"/><path d="M5.5 13 14 6.2 22.5 13z" fill="#c87e64" stroke="#9e5a42" stroke-width="1.1" stroke-linejoin="round"/><circle cx="14" cy="5.6" r="1.2" fill="#e5c372"/><rect x="8" y="13" width="12" height="1.4" fill="#f3ead9"/><rect x="9" y="14.2" width="1.5" height="6.2" fill="#9c7250"/><rect x="17.5" y="14.2" width="1.5" height="6.2" fill="#9c7250"/><circle cx="14" cy="15.8" r="1.6" fill="#f2d288"/><rect x="7" y="19.6" width="14" height="2.2" rx="0.8" fill="#c79765" stroke="#8c5e3a" stroke-width="0.8"/><path d="M9.5 21.8v2.2M18.5 21.8v2.2" stroke="#784f30" stroke-width="1.5"/></svg>`,
  },
  {
    variant: 5,
    label: '游湖天鹅船',
    tip: '可放水面 · R 旋转',
    svg: `<svg viewBox="0 0 28 28"><ellipse cx="14" cy="22" rx="10.5" ry="3.5" fill="#86d2cf"/><path d="M6.5 19.8c0-3.2 3-5.2 7.5-5.2 3.2 0 5.6 1.5 6.4 4.2-1.8 1.8-4.5 2.4-7.2 2.4-3.2 0-5.4-.4-6.7-1.4z" fill="#fffcf7" stroke="#c8c2b8" stroke-width="1"/><path d="M18.6 16.5c1.2-2.6 1.2-5.6-.4-7.2-1.2-1.1-2.8-.6-2.8.8 0 1 .9 1.6 1.7 1.3" fill="none" stroke="#fffcf7" stroke-width="2.5" stroke-linecap="round"/><circle cx="17.4" cy="9.2" r="1.8" fill="#fffcf7"/><path d="M19 9.2l2.4.7-2.2 1z" fill="#f2954e"/><path d="M16.2 7.2l.8-1.4.7 1 .8-1 .5 1.4z" fill="#f2c75c"/></svg>`,
  },
  {
    variant: 6,
    label: '许愿河灯',
    tip: '可放水面 · R 旋转',
    svg: `<svg viewBox="0 0 28 28"><ellipse cx="14" cy="21" rx="10.5" ry="4.2" fill="#5da6a8"/><ellipse cx="14" cy="19.5" rx="7.6" ry="3.2" fill="#58944c"/><path d="M14 9.5c-2 2.2-2.4 5.5 0 8 2.4-2.5 2-5.8 0-8z" fill="#ffbfd4" stroke="#e48ea8" stroke-width="0.8"/><path d="M9.5 12c-.2 2.8 1.5 5 4.5 5.5-1.2-2.5-2.2-4.4-4.5-5.5z" fill="#ffd2e0" stroke="#e48ea8" stroke-width="0.8"/><path d="M18.5 12c.2 2.8-1.5 5-4.5 5.5 1.2-2.5 2.2-4.4 4.5-5.5z" fill="#ffd2e0" stroke="#e48ea8" stroke-width="0.8"/><circle cx="14" cy="15.2" r="2.2" fill="#ffe282"/><circle cx="14" cy="15.2" r="3.6" fill="#ffe282" opacity="0.32"/></svg>`,
  },
];

/** 花艺抽屉：Tab 1 漫山花海画笔（5款）+ Tab 2 庭院花艺单品（5款），全套手绘微缩 SVG 图标 */
const FLOWER_BRUSH_ITEMS: { brush: MeadowKind; label: string; tip: string; svg: string }[] = [
  {
    brush: 'lavender',
    label: '薰衣草海',
    tip: '左键拖动铺薰衣草 · 右键擦除',
    svg: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#9bc774"/><path d="M8.5 22V11M14 22V9M19.5 22V11.5" stroke="#5d8f46" stroke-width="1.4" stroke-linecap="round"/><g fill="#9d7fe0"><ellipse cx="8.5" cy="10.2" rx="2.1" ry="3.8"/><ellipse cx="14" cy="8.6" rx="2.4" ry="4.4"/><ellipse cx="19.5" cy="10.8" rx="2.1" ry="3.6"/></g><g fill="#cbb6f6"><circle cx="8.2" cy="9.2" r="1"/><circle cx="13.8" cy="7.6" r="1.2"/><circle cx="19.2" cy="9.8" r="1"/></g></svg>`,
  },
  {
    brush: 'sunflower',
    label: '向日葵田',
    tip: '左键拖动铺向日葵 · 右键擦除',
    svg: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#96c46c"/><path d="M10.5 22v-6M18 22v-7.5" stroke="#578c3f" stroke-width="1.6" stroke-linecap="round"/><circle cx="10.5" cy="13.5" r="4.2" fill="#ffd23c"/><circle cx="10.5" cy="13.5" r="2.1" fill="#704626"/><circle cx="18" cy="11.2" r="4.6" fill="#ffc62c"/><circle cx="18" cy="11.2" r="2.3" fill="#6b4223"/><circle cx="17.2" cy="10.4" r="0.6" fill="#a8764c"/></svg>`,
  },
  {
    brush: 'muhly',
    label: '粉黛花海',
    tip: '左键拖动铺粉黛草 · 右键擦除',
    svg: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#a2c978"/><circle cx="9.2" cy="15.2" r="4.5" fill="#f5a2be"/><circle cx="14.2" cy="12.6" r="5.2" fill="#f9bed3"/><circle cx="19.2" cy="15.4" r="4.3" fill="#f195b6"/><circle cx="12.5" cy="16.8" r="4" fill="#ffd6e5" opacity="0.85"/><path d="M8 21.5l1.2-3.5M14 21.5v-4M19.5 21.5l-1-3.5" stroke="#64964c" stroke-width="1.2" stroke-linecap="round"/></svg>`,
  },
  {
    brush: 'tulip',
    label: '彩虹郁金香',
    tip: '左键拖动铺郁金香 · 右键擦除',
    svg: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#94c26e"/><path d="M8.5 22v-7M14 22v-8.5M19.5 22v-7" stroke="#588e42" stroke-width="1.4" stroke-linecap="round"/><path d="M6.2 12.2c0 3 1 4.2 2.3 4.2s2.3-1.2 2.3-4.2l-1.1 1.4-1.2-1.8-1.2 1.8z" fill="#ff7d8e"/><path d="M11.5 10.4c0 3.2 1.1 4.5 2.5 4.5s2.5-1.3 2.5-4.5l-1.2 1.5-1.3-2-1.3 2z" fill="#ffd454"/><path d="M17.2 12.4c0 3 1 4.2 2.3 4.2s2.3-1.2 2.3-4.2l-1.1 1.4-1.2-1.8-1.2 1.8z" fill="#ffb0c8"/></svg>`,
  },
  {
    brush: 'daisy',
    label: '雏菊草甸',
    tip: '左键拖动铺雏菊草甸 · 右键擦除',
    svg: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#8ec269"/><g fill="#fffdf8"><circle cx="10" cy="12" r="3.4"/><circle cx="18.2" cy="14.5" r="3.6"/><circle cx="12.5" cy="19" r="2.8"/></g><circle cx="18.8" cy="8.5" r="2.2" fill="#9ec6f7"/><g fill="#ffd44f"><circle cx="10" cy="12" r="1.4"/><circle cx="18.2" cy="14.5" r="1.5"/><circle cx="12.5" cy="19" r="1.1"/></g></svg>`,
  },
];

const FLOWER_PROP_ITEMS: { variant: number; label: string; tip: string; svg: string }[] = [
  {
    variant: 0,
    label: '蓝白绣球',
    tip: '庭院花艺',
    svg: `<svg viewBox="0 0 28 28"><ellipse cx="14" cy="20.5" rx="9.5" ry="4.5" fill="#5e9a52"/><circle cx="10.2" cy="15" r="4.2" fill="#89b8ee"/><circle cx="17.8" cy="15.2" r="4" fill="#a8cdf6"/><circle cx="14" cy="11.2" r="4.4" fill="#c6e0fa"/><circle cx="13.8" cy="16.8" r="3.4" fill="#9bc2f2"/></svg>`,
  },
  {
    variant: 1,
    label: '粉紫绣球',
    tip: '庭院花艺',
    svg: `<svg viewBox="0 0 28 28"><ellipse cx="14" cy="20.5" rx="9.5" ry="4.5" fill="#5e9a52"/><circle cx="10.2" cy="15" r="4.2" fill="#f39ec0"/><circle cx="17.8" cy="15.2" r="4" fill="#cfa8ef"/><circle cx="14" cy="11.2" r="4.4" fill="#fad0e2"/><circle cx="13.8" cy="16.8" r="3.4" fill="#e8b2dc"/></svg>`,
  },
  {
    variant: 2,
    label: '浪漫玫瑰',
    tip: '庭院花艺',
    svg: `<svg viewBox="0 0 28 28"><ellipse cx="14" cy="20.2" rx="9.5" ry="4.6" fill="#538f4c"/><circle cx="10" cy="15.6" r="2.8" fill="#e85f78"/><circle cx="17.8" cy="15.8" r="2.7" fill="#f27a92"/><circle cx="14" cy="11.8" r="3.1" fill="#df4e68"/><circle cx="14" cy="11.8" r="1.3" fill="#ff9eb0"/><circle cx="13.5" cy="18" r="2.3" fill="#ff9fb6"/></svg>`,
  },
  {
    variant: 6,
    label: '鲜花拱门',
    tip: '可跨小路放置 · R 旋转',
    svg: `<svg viewBox="0 0 28 28"><path d="M7.5 23.5V13a6.5 6.5 0 0 1 13 0v10.5" fill="none" stroke="#faf4e8" stroke-width="2.6" stroke-linecap="round"/><path d="M7.5 23.5V13a6.5 6.5 0 0 1 13 0v10.5" fill="none" stroke="#c8beac" stroke-width="0.9"/><circle cx="8" cy="12" r="2.4" fill="#6aa557"/><circle cx="14" cy="6.6" r="2.6" fill="#6aa557"/><circle cx="20" cy="12" r="2.4" fill="#6aa557"/><circle cx="9.6" cy="9" r="2" fill="#f48fb1"/><circle cx="14" cy="6.4" r="2.1" fill="#ffccd8"/><circle cx="18.4" cy="9" r="2" fill="#c7a2ee"/><circle cx="7.4" cy="15.2" r="1.6" fill="#f48fb1"/><circle cx="20.6" cy="15.2" r="1.6" fill="#ffd978"/></svg>`,
  },
  {
    variant: 7,
    label: '复古花车',
    tip: '庭院花艺 · R 旋转',
    svg: `<svg viewBox="0 0 28 28"><path d="M6.5 9.5 14 6.5l7.5 3z" fill="#f094a8" stroke="#c96e82" stroke-width="0.9" stroke-linejoin="round"/><path d="M11 8v1.6M14 6.8v2.8M17 8v1.6" stroke="#fffaf0" stroke-width="1.3"/><path d="M8.5 9.8v6.2M19.5 9.8v6.2" stroke="#d5c6b0" stroke-width="1.1"/><circle cx="10.8" cy="14.8" r="2.2" fill="#9bc2f2"/><circle cx="14" cy="14.2" r="2.3" fill="#ffe078"/><circle cx="17.2" cy="14.8" r="2.2" fill="#f48fb1"/><rect x="7.5" y="16" width="13" height="3.2" rx="1" fill="#faf3e6" stroke="#c7a278" stroke-width="1"/><path d="M20.5 17.2 23.5 16" stroke="#9c6b43" stroke-width="1.4" stroke-linecap="round"/><circle cx="11.2" cy="21" r="2.8" fill="#faf3e6" stroke="#a57249" stroke-width="1.4"/><path d="M18.2 19.2v4" stroke="#a57249" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  },
];

/** 乔木抽屉：Tab 1 一键造林画笔（5款）+ Tab 2 四季名木单棵精种（10款），全套手绘微缩 SVG 图标 */
const FOREST_BRUSH_ITEMS: { brush: ForestKind; label: string; tip: string; svg: string }[] = [
  {
    brush: 'pine',
    label: '童话森林',
    tip: '左键拖动造松柏绿林 · 右键清林',
    svg: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#9bb885"/><path d="M9.5 22v-3.5M18 22v-4" stroke="#7d5c42" stroke-width="1.6" stroke-linecap="round"/><path d="M9.5 7 5.5 18.5h8z" fill="#5d846c"/><path d="M9.5 10.5 6.5 18.5h6z" fill="#739c7b"/><circle cx="18" cy="13.5" r="4.6" fill="#7ca473"/><circle cx="16.5" cy="12" r="2.2" fill="#97b881"/></svg>`,
  },
  {
    brush: 'sakura',
    label: '樱花山林',
    tip: '左键拖动造樱花林 · 右键清林',
    svg: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#a2bc89"/><path d="M9.5 22v-5.5M18 22v-6.5" stroke="#7c5b48" stroke-width="1.6" stroke-linecap="round"/><circle cx="9.5" cy="14" r="4.2" fill="#efb4c8"/><circle cx="18" cy="12.5" r="4.8" fill="#f5c8d8"/><circle cx="14" cy="10.2" r="3.6" fill="#fae2eb"/><circle cx="7.2" cy="19.5" r="0.9" fill="#f9d8e4"/><circle cx="21" cy="19" r="0.9" fill="#f9d8e4"/></svg>`,
  },
  {
    brush: 'autumn',
    label: '红枫银杏',
    tip: '左键拖动造红枫银杏林 · 右键清林',
    svg: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#b8bf82"/><path d="M9.5 22v-5.5M18 22v-6.5" stroke="#6c5244" stroke-width="1.6" stroke-linecap="round"/><circle cx="9.5" cy="13.8" r="4.4" fill="#d4725a"/><circle cx="7.8" cy="12.5" r="2.2" fill="#e59e65"/><circle cx="18" cy="12.2" r="4.6" fill="#e5c15c"/><circle cx="19.5" cy="10.8" r="2.2" fill="#f2dc8c"/></svg>`,
  },
];

const TREE_SINGLE_ITEMS: { variant: number; label: string; tip: string; svg: string }[] = [
  {
    variant: 0,
    label: '翠绿圆冠',
    tip: '单棵种植',
    svg: `<svg viewBox="0 0 28 28"><path d="M13 24.5 13.6 16h1.2l.6 8.5z" fill="#926f50"/><circle cx="14" cy="12" r="7.2" fill="#7ca473"/><circle cx="10.8" cy="9.6" r="3.6" fill="#97b881"/><circle cx="17.5" cy="14.2" r="3.4" fill="#5f8864"/></svg>`,
  },
  {
    variant: 2,
    label: '红苹果树',
    tip: '单棵种植',
    svg: `<svg viewBox="0 0 28 28"><path d="M13 24.5 13.6 16h1.2l.6 8.5z" fill="#926f50"/><circle cx="14" cy="12" r="7" fill="#7ca473"/><circle cx="11.2" cy="9.8" r="3.2" fill="#97b881"/><circle cx="10.5" cy="13.8" r="1.4" fill="#d97268"/><circle cx="15.8" cy="10.2" r="1.4" fill="#d97268"/><circle cx="17.2" cy="14.8" r="1.3" fill="#d97268"/></svg>`,
  },
  {
    variant: 4,
    label: '粉白樱花',
    tip: '单棵种植',
    svg: `<svg viewBox="0 0 28 28"><path d="M13 24.5 13.6 16h1.2l.6 8.5z" fill="#7e5b49"/><circle cx="14" cy="11.5" r="6.8" fill="#efb4c8"/><circle cx="10" cy="13" r="4.2" fill="#f5c8d8"/><circle cx="18.2" cy="12.8" r="4.2" fill="#f5c8d8"/><circle cx="13.8" cy="8.8" r="3.8" fill="#fae2eb"/></svg>`,
  },
  {
    variant: 6,
    label: '秋日红枫',
    tip: '单棵种植',
    svg: `<svg viewBox="0 0 28 28"><path d="M13 24.5 13.6 16h1.2l.6 8.5z" fill="#634b40"/><ellipse cx="14" cy="13.2" rx="8.2" ry="4.4" fill="#c25e4c"/><ellipse cx="14" cy="10.2" rx="6.6" ry="3.8" fill="#d87a5c"/><ellipse cx="14" cy="8.2" rx="4.2" ry="2.4" fill="#e8a46b"/></svg>`,
  },
  {
    variant: 7,
    label: '金黄银杏',
    tip: '单棵种植',
    svg: `<svg viewBox="0 0 28 28"><path d="M13.1 24.5 13.6 16.5h1l.5 8z" fill="#8a7966"/><ellipse cx="14" cy="11.8" rx="6.2" ry="7.4" fill="#dfb754"/><circle cx="11.8" cy="9.5" r="3.4" fill="#f2d67c"/><circle cx="16.4" cy="13.4" r="3" fill="#caa044"/></svg>`,
  },
  {
    variant: 3,
    label: '蜜柑橘树',
    tip: '单棵种植',
    svg: `<svg viewBox="0 0 28 28"><path d="M13 24.5 13.6 16h1.2l.6 8.5z" fill="#926f50"/><circle cx="14" cy="12" r="7" fill="#68a652"/><circle cx="11.2" cy="9.8" r="3.2" fill="#8ec26a"/><circle cx="10.5" cy="13.8" r="1.4" fill="#f5a23c"/><circle cx="15.8" cy="10.2" r="1.4" fill="#f5a23c"/><circle cx="17.2" cy="14.8" r="1.3" fill="#f5a23c"/></svg>`,
  },
  {
    variant: 5,
    label: '修长松柏',
    tip: '单棵种植',
    svg: `<svg viewBox="0 0 28 28"><path d="M13.2 24.5h1.6v-4h-1.6z" fill="#7d5c42"/><path d="M14 4.5 8.5 21h11z" fill="#3a6e4c"/><path d="M14 7.5 9.8 21h8.4z" fill="#4f8856"/><path d="M14 4.5 11.4 13h5.2z" fill="#68a062"/></svg>`,
  },
];

export interface ToolbarOpts {
  onTool(t: Tool): void;
  onUndo(): void;
  onRedo(): void;
  onMove?(): void;
  onRotate(): void;
  onUpgrade?(): void;
  onDelete(): void;
  onDeselect(): void;
  onColor(i: number): void;
  onBlockMode?(mode: BlockMode): void;
  onLandmarkEntity?(variant: number | null): void;
  getLandmarkStatus?(variant: number): { unlocked: boolean; count: number; limit: number | null; reason?: string; needRedeem?: boolean };
  onOpenRedeem?(): void;
  onRoadStyle(i: number): void;
  onLandBrush?(b: LandBrush): void;
  onWaterBrush?(b: WaterKind | null): void;
  onFlowerBrush?(b: MeadowKind | null): void;
  onForestBrush?(b: ForestKind | null): void;
  onSubVariant?(kind: Kind, variant: number): void;
  touch(): boolean;
}

export interface Toolbar extends GameUI {
  show(): void;
  refreshHint(): void;
  refreshLandmarks(): void;
  setColor(i: number): void;
  setRoadStyle(i: number): void;
}

export function setupToolbar(o: ToolbarOpts): Toolbar {
  const ui = document.getElementById('ui')!;
  const bar = document.createElement('nav');
  bar.className = 'build-bar';
  bar.setAttribute('aria-label', '建造工具');

  const mkRound = (cls: string, title: string, icon: string, fn: () => void) => {
    const b = document.createElement('button');
    b.className = `round ${cls}`;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = svg(icon);
    b.addEventListener('click', fn);
    return b;
  };
  const undo = mkRound('undo', tr('撤销（Ctrl+Z）', 'Undo (Ctrl+Z)'), UNDO, o.onUndo);
  const redo = mkRound('redo', tr('重做（Ctrl+Shift+Z）', 'Redo (Ctrl+Shift+Z)'), UNDO, o.onRedo);
  undo.disabled = true;
  redo.disabled = true;

  const tray = document.createElement('div');
  tray.className = 'tray';
  const buttons = new Map<Tool, HTMLButtonElement>();
  ORDER.forEach((t, i) => {
    const b = document.createElement('button');
    b.className = `tool-btn tool-${t}`;
    b.dataset.tool = t;
    b.title = `${LABELS[t]}（${i + 1}）`;
    b.innerHTML = `<span class="ico">${svg(ICONS[t])}</span><span class="lbl">${LABELS[t]}</span>`;
    b.addEventListener('click', () => {
      sound.playDrawerClick(true);
      o.onTool(t);
    });
    buttons.set(t, b);
    tray.appendChild(b);
  });
  bar.append(undo, tray, redo);
  ui.appendChild(bar);

  const drawers = new Map<Tool, ShelfDrawerHandle>();
  const blockIcon = (buttons.get('block')?.querySelector('svg') as SVGElement | null) ?? null;
  const roadIcon = (buttons.get('road')?.querySelector('svg') as SVGElement | null) ?? null;

  const applyColorIcon = (colorIdx: number) => {
    const bc = BLOCK_COLORS[colorIdx] ?? BLOCK_COLORS[6];
    blockIcon?.style.setProperty('--blk', bc.wall);
  };

  const onDrawerBack = () => o.onTool('select');

  // 1. 建筑分层抽屉（顶部小标签：温馨民居 | 特色商铺）
  const blockDrawer = createShelfDrawer({
    ariaLabel: tr('温馨民居与特色商铺', 'Homes & Shops'),
    mobTitle: LABELS.block,
    onBack: onDrawerBack,
    groups: [
      { id: 'home', label: tr('温馨民居', 'Homes') },
      { id: 'shop', label: tr('特色商铺', 'Shops') },
    ],
    initialId: 'c6',
    items: BUILDING_CHOICES.map((item) => ({
      id: `c${item.color}`,
      group: item.group,
      label: item.label,
      tip: item.tip,
      iconHtml: item.svg,
      onSelect: () => {
        applyColorIcon(item.color);
        o.onColor(item.color);
      },
    })),
  });
  ui.appendChild(blockDrawer.el);
  drawers.set('block', blockDrawer);
  applyColorIcon(6);

  // 2. 地标三标签抽屉：海岛经典（5款无上限） | 筑梦奇观（限 1 座实力解锁） | 活动限定（限 1 座礼券解锁）
  let activeLandmarkBlock: Exclude<BlockMode, 'normal'> = 'sunroom';
  let activeLandmarkEntity: number | null = null;
  const refreshLandmarks = () => {
    for (const item of LANDMARK_ITEMS) {
      if (item.entityVariant === undefined) continue;
      const st = o.getLandmarkStatus?.(item.entityVariant);
      if (!st) continue;
      if (!st.unlocked) {
        const rawTag = item.lockedTag ?? '未解锁';
        landmarkDrawer.setBadge(item.id, IS_EN ? (EN_BADGE_MAP[rawTag] ?? 'Locked') : rawTag, 'locked');
      } else if (st.limit !== null) {
        landmarkDrawer.setBadge(item.id, `${st.count}/${st.limit}`, st.count >= st.limit ? 'done' : 'event');
      } else {
        landmarkDrawer.setBadge(item.id, null);
      }
    }
  };
  const landmarkDrawer = createShelfDrawer({
    ariaLabel: tr('田园地标', 'Village Landmarks'),
    mobTitle: LABELS.landmark,
    onBack: onDrawerBack,
    initialId: 'sunroom',
    items: LANDMARK_ITEMS.map((m) => ({
      id: m.id,
      group: m.group,
      label: m.label,
      tip: m.tip,
      iconHtml: m.svg,
      onSelect: () => {
        if (m.blockMode) {
          activeLandmarkBlock = m.blockMode;
          activeLandmarkEntity = null;
          o.onLandmarkEntity?.(null);
          o.onBlockMode?.(m.blockMode);
        } else if (m.entityVariant !== undefined) {
          const st = o.getLandmarkStatus?.(m.entityVariant);
          if (st && !st.unlocked) {
            sound.playBlocked();
            toastEl.textContent = st.reason ?? '该奇观尚未解锁';
            toastEl.classList.add('on');
            clearTimeout(toastTimer);
            toastTimer = window.setTimeout(() => toastEl.classList.remove('on'), 3200);
            if (st.needRedeem) o.onOpenRedeem?.();
            return;
          }
          activeLandmarkEntity = m.entityVariant;
          o.onLandmarkEntity?.(m.entityVariant);
        }
      },
    })),
  });
  ui.appendChild(landmarkDrawer.el);
  drawers.set('landmark', landmarkDrawer);

/** 7 种街巷的手绘微缩路面图标（告别抽象双色圆点） */
const ROAD_ICONS: Record<string, string> = {
  dirt: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#9bc478"/><path d="M9.5 24c1.2-6 3.5-10 6.5-20h4.8c-2.8 9-4.5 14-5.2 20z" fill="#d9b282" stroke="#a67c52" stroke-width="1"/><ellipse cx="14.5" cy="17.5" rx="2.2" ry="1.3" fill="#e6d9c3"/><ellipse cx="16.4" cy="11.2" rx="1.6" ry="1" fill="#e6d9c3"/><circle cx="7.2" cy="12" r="1.5" fill="#f49ab6"/><circle cx="21.5" cy="18.5" r="1.4" fill="#ffe27a"/></svg>`,
  stone: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#b8ae9e"/><rect x="5.2" y="6.2" width="7.8" height="5" rx="1.6" fill="#e6ded0" stroke="#9e9588" stroke-width="0.9"/><rect x="14.4" y="6.2" width="8.4" height="5" rx="1.6" fill="#dcd3c4" stroke="#9e9588" stroke-width="0.9"/><rect x="5.2" y="12.4" width="5.4" height="4.8" rx="1.5" fill="#dcd3c4" stroke="#9e9588" stroke-width="0.9"/><rect x="11.8" y="12.4" width="11" height="4.8" rx="1.6" fill="#ece5d8" stroke="#9e9588" stroke-width="0.9"/><rect x="5.2" y="18.2" width="9.8" height="4" rx="1.4" fill="#e6ded0" stroke="#9e9588" stroke-width="0.9"/><rect x="16.2" y="18.2" width="6.6" height="4" rx="1.4" fill="#d7cebe" stroke="#9e9588" stroke-width="0.9"/></svg>`,
  brick: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#dfd4c0"/><rect x="5.5" y="13" width="17" height="11" rx="1.5" fill="#f3ebdc"/><path d="M5.5 18.5h17M14 13v11" stroke="#dcd0bc" stroke-width="1"/><path d="M5.5 6.5v16M22.5 6.5v16" stroke="#6b4e3d" stroke-width="1.6" stroke-linecap="round"/><path d="M5.5 8.2Q14 13.8 22.5 8.2" fill="none" stroke="#4f4038" stroke-width="1.1"/><circle cx="9.2" cy="11.2" r="2.2" fill="#ff9e70" stroke="#c96548" stroke-width="0.7"/><circle cx="14" cy="12.6" r="2.5" fill="#ffcf70" stroke="#cf9636" stroke-width="0.7"/><circle cx="18.8" cy="11.2" r="2.2" fill="#f27260" stroke="#bf4d3e" stroke-width="0.7"/></svg>`,
  garden: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#89be68"/><ellipse cx="11.5" cy="19.5" rx="4.2" ry="2.7" fill="#f3ece0" stroke="#c8bda8" stroke-width="1"/><ellipse cx="16.5" cy="13.8" rx="4" ry="2.5" fill="#efe6d6" stroke="#c8bda8" stroke-width="1"/><ellipse cx="12.5" cy="8.4" rx="3.5" ry="2.2" fill="#f5efe3" stroke="#c8bda8" stroke-width="1"/><circle cx="7.4" cy="13.8" r="2" fill="#f59ab8"/><circle cx="20.6" cy="19.2" r="1.9" fill="#ffe17a"/><circle cx="20.2" cy="8.8" r="1.8" fill="#c5aaf2"/><circle cx="7.4" cy="13.8" r="0.7" fill="#ffe17a"/></svg>`,
  modern: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#dfd8ca"/><rect x="6" y="4" width="16" height="20" fill="#535863"/><path d="M14 6.5v3.8M14 12.6v3.8M14 18.7v3.4" stroke="#f7f0e2" stroke-width="1.8" stroke-linecap="round"/><path d="M6.2 4v20M21.8 4v20" stroke="#cbc3b4" stroke-width="1.2"/></svg>`,
  wood: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#92d4d8"/><g fill="#cfa06e" stroke="#8a5e38" stroke-width="0.95"><rect x="6.5" y="5.6" width="15" height="3.4" rx="1"/><rect x="6.5" y="10" width="15" height="3.4" rx="1"/><rect x="6.5" y="14.4" width="15" height="3.4" rx="1"/><rect x="6.5" y="18.8" width="15" height="3.4" rx="1"/></g><circle cx="6.2" cy="7.2" r="1.3" fill="#7c5230"/><circle cx="21.8" cy="7.2" r="1.3" fill="#7c5230"/><circle cx="6.2" cy="20.5" r="1.3" fill="#7c5230"/><circle cx="21.8" cy="20.5" r="1.3" fill="#7c5230"/></svg>`,
  rail: `<svg viewBox="0 0 28 28"><rect x="3" y="4" width="22" height="20" rx="5" fill="#8fd2d8"/><rect x="6" y="6.2" width="16" height="2.4" rx="0.8" fill="#7c583c"/><rect x="6" y="10.8" width="16" height="2.4" rx="0.8" fill="#7c583c"/><rect x="6" y="15.4" width="16" height="2.4" rx="0.8" fill="#7c583c"/><rect x="6" y="20" width="16" height="2.4" rx="0.8" fill="#7c583c"/><path d="M9.6 4.5v19M18.4 4.5v19" stroke="#687482" stroke-width="2.2" stroke-linecap="round"/><path d="M9.3 4.5v19M18.1 4.5v19" stroke="#dce4ec" stroke-width="0.8" stroke-linecap="round"/></svg>`,
};

/** 3. 街巷抽屉 */
  const visibleRoads = ROAD_STYLES.map((st, idx) => ({ st, idx })).filter(({ st }) => st.kind !== 'modern');
  const roadDrawer = createShelfDrawer({
    ariaLabel: '街巷样式',
    mobTitle: LABELS.road,
    onBack: onDrawerBack,
    initialId: `r${visibleRoads[0].idx}`,
    items: visibleRoads.map(({ st, idx }, slot) => ({
      id: `r${idx}`,
      label: st.label,
      tip: tr(`${st.label}（Shift+${slot + 1}）`, `${st.label} (Shift+${slot + 1})`),
      iconHtml: ROAD_ICONS[st.kind] ?? `<span class="shelf-road-swatch" style="--c1:${st.color};--c2:${st.accent}"></span>`,
      onSelect: () => {
        roadIcon?.style.setProperty('--rd', st.color);
        o.onRoadStyle(idx);
      },
    })),
  });
  ui.appendChild(roadDrawer.el);
  drawers.set('road', roadDrawer);
  roadIcon?.style.setProperty('--rd', ROAD_STYLES[0].color);

  // 4. 田园双层抽屉：初级农舍与田地 | 田园小品
  let lastFarmItem = 20;
  let lastCozyItem = 0;
  const lampDrawer = createShelfDrawer({
    ariaLabel: tr('初级农舍与田园小品', 'Rural Farm & Cozy Decor'),
    mobTitle: LABELS.lamp,
    onBack: onDrawerBack,
    groups: [
      { id: 'farm', label: tr('农舍与田地', 'Farm') },
      { id: 'cozy', label: tr('田园小品', 'Cozy') },
    ],
    initialId: 'v20',
    onGroupChange: (gid) => {
      const target = gid === 'farm' ? lastFarmItem : lastCozyItem;
      lampDrawer.setActive(`v${target}`);
      o.onSubVariant?.('lamp', target);
    },
    items: LIFE_ITEMS.map((item) => ({
      id: `v${item.variant}`,
      group: item.group,
      label: item.label,
      tip: item.tip,
      iconHtml: item.svg,
      onSelect: () => {
        if (item.group === 'farm') lastFarmItem = item.variant;
        else lastCozyItem = item.variant;
        o.onSubVariant?.('lamp', item.variant);
      },
    })),
  });
  ui.appendChild(lampDrawer.el);
  drawers.set('lamp', lampDrawer);

  // 4t. 乔木双层抽屉：一键造林 | 四季名木
  let lastForestBrush: ForestKind = 'pine';
  let lastTreeSingle = 0;
  const treeDrawer = createShelfDrawer({
    ariaLabel: tr('一键造林与四季名木', 'Forest Brush & Single Trees'),
    mobTitle: LABELS.tree,
    onBack: onDrawerBack,
    groups: [
      { id: 'forest', label: tr('一键造林', 'Forests') },
      { id: 'single', label: tr('四季名木', 'Single') },
    ],
    initialId: 'tb-pine',
    onGroupChange: (gid) => {
      if (gid === 'forest') {
        treeDrawer.setActive(`tb-${lastForestBrush}`);
        o.onForestBrush?.(lastForestBrush);
      } else {
        treeDrawer.setActive(`ts-${lastTreeSingle}`);
        o.onForestBrush?.(null);
        o.onSubVariant?.('tree', lastTreeSingle);
      }
    },
    items: [
      ...FOREST_BRUSH_ITEMS.map((item) => ({
        id: `tb-${item.brush}`,
        group: 'forest',
        label: item.label,
        tip: item.tip,
        iconHtml: item.svg,
        onSelect: () => {
          lastForestBrush = item.brush;
          o.onForestBrush?.(item.brush);
        },
      })),
      ...TREE_SINGLE_ITEMS.map((item) => ({
        id: `ts-${item.variant}`,
        group: 'single',
        label: item.label,
        tip: item.tip,
        iconHtml: item.svg,
        onSelect: () => {
          lastTreeSingle = item.variant;
          o.onForestBrush?.(null);
          o.onSubVariant?.('tree', item.variant);
        },
      })),
    ],
  });
  ui.appendChild(treeDrawer.el);
  drawers.set('tree', treeDrawer);

  // 4a. 花艺双层抽屉：顶部二级小标签「漫山花海（拖动画笔） | 庭院花艺（立体单品）」，全套手绘 SVG 图标
  let lastFlowerBrush: MeadowKind = 'lavender';
  let lastFlowerProp = 0;
  const flowerDrawer = createShelfDrawer({
    ariaLabel: tr('漫山花海与庭院花艺', 'Meadows & Garden'),
    mobTitle: LABELS.flowers,
    onBack: onDrawerBack,
    groups: [
      { id: 'meadow', label: tr('漫山花海', 'Meadows') },
      { id: 'garden', label: tr('庭院花艺', 'Garden') },
    ],
    initialId: 'fb-lavender',
    onGroupChange: (gid) => {
      if (gid === 'meadow') {
        flowerDrawer.setActive(`fb-${lastFlowerBrush}`);
        o.onFlowerBrush?.(lastFlowerBrush);
      } else {
        flowerDrawer.setActive(`fp-${lastFlowerProp}`);
        o.onFlowerBrush?.(null);
        o.onSubVariant?.('flowers', lastFlowerProp);
      }
    },
    items: [
      ...FLOWER_BRUSH_ITEMS.map((item) => ({
        id: `fb-${item.brush}`,
        group: 'meadow',
        label: item.label,
        tip: item.tip,
        iconHtml: item.svg,
        onSelect: () => {
          lastFlowerBrush = item.brush;
          o.onFlowerBrush?.(item.brush);
        },
      })),
      ...FLOWER_PROP_ITEMS.map((item) => ({
        id: `fp-${item.variant}`,
        group: 'garden',
        label: item.label,
        tip: item.tip,
        iconHtml: item.svg,
        onSelect: () => {
          lastFlowerProp = item.variant;
          o.onFlowerBrush?.(null);
          o.onSubVariant?.('flowers', item.variant);
        },
      })),
    ],
  });
  ui.appendChild(flowerDrawer.el);
  drawers.set('flowers', flowerDrawer);

  // 4b. 水景双层抽屉：自由水系 | 水上雅件
  let lastWaterBrush: WaterKind = 'lake';
  let lastWaterProp = 4;
  const pondDrawer = createShelfDrawer({
    ariaLabel: tr('自由水系与水上奇观', 'Waterways & Water Props'),
    mobTitle: LABELS.pond,
    onBack: onDrawerBack,
    groups: [
      { id: 'brush', label: tr('自由水系', 'Streams') },
      { id: 'prop', label: tr('水上奇观', 'Props') },
    ],
    initialId: 'wb-lake',
    onGroupChange: (gid) => {
      if (gid === 'brush') {
        pondDrawer.setActive(`wb-${lastWaterBrush}`);
        o.onWaterBrush?.(lastWaterBrush);
      } else {
        pondDrawer.setActive(`wp-${lastWaterProp}`);
        o.onWaterBrush?.(null);
        o.onSubVariant?.('pond', lastWaterProp);
      }
    },
    items: [
      ...WATER_BRUSH_ITEMS.map((item) => ({
        id: `wb-${item.brush}`,
        group: 'brush',
        label: item.label,
        tip: item.tip,
        iconHtml: item.svg,
        onSelect: () => {
          lastWaterBrush = item.brush;
          o.onWaterBrush?.(item.brush);
        },
      })),
      ...WATER_PROP_ITEMS.map((item) => ({
        id: `wp-${item.variant}`,
        group: 'prop',
        label: item.label,
        tip: item.tip,
        iconHtml: item.svg,
        onSelect: () => {
          lastWaterProp = item.variant;
          o.onWaterBrush?.(null);
          o.onSubVariant?.('pond', item.variant);
        },
      })),
    ],
  });
  ui.appendChild(pondDrawer.el);
  drawers.set('pond', pondDrawer);

  // 5. 地块抽屉（扩岛草地 / 金色沙滩 / 海角礁石 / 堆山造丘）
  const landDrawer = createShelfDrawer({
    ariaLabel: '地块与造山工具',
    mobTitle: LABELS.land,
    onBack: onDrawerBack,
    initialId: 'grass',
    items: LAND_BRUSHES.map((item) => ({
      id: item.brush,
      label: item.label,
      tip: item.tip,
      iconHtml: item.svg,
      onSelect: () => o.onLandBrush?.(item.brush),
    })),
  });
  ui.appendChild(landDrawer.el);
  drawers.set('land', landDrawer);

  // 选中气泡
  const bubble = document.createElement('div');
  bubble.className = 'bubble hidden';
  bubble.innerHTML = `<span class="title"></span>`;
  const bTitle = bubble.querySelector('.title') as HTMLElement;
  const bMove = mkRound('b-move', tr('移动物件（轻点目标空地放置）', 'Move (tap ground to place)'), MOVE, () => o.onMove?.());
  const bUp = mkRound('b-up', tr('升级农舍', 'Upgrade Cottage'), UPGRADE, () => o.onUpgrade?.());
  bUp.style.display = 'none';
  bubble.append(
    bUp,
    bMove,
    mkRound('b-rot', tr('旋转（R）', 'Rotate (R)'), ROTATE, o.onRotate),
    mkRound('b-del', tr('删除（Delete）', 'Delete (Del)'), TRASH, o.onDelete),
    mkRound('b-close', tr('取消选中（Esc）', 'Deselect (Esc)'), CLOSE, o.onDeselect),
  );
  ui.appendChild(bubble);

  const toastEl = document.createElement('div');
  toastEl.className = 'toast';
  ui.appendChild(toastEl);
  let toastTimer = 0;

  const hint = document.getElementById('hint')!;
  let hintTimer = 0;
  let tool: Tool = 'select';
  const setHint = () => {
    hint.textContent = HINTS[tool][o.touch() ? 1 : 0];
    hint.classList.remove('gone');
    clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => hint.classList.add('gone'), tool === 'select' ? 9000 : 7000);
  };

  // 手机横屏右侧拇指快捷柱（桌面端隐藏，零影响）
  const mobUndoBtn = document.getElementById('mob-btn-undo') as HTMLButtonElement | null;
  const mobRedoBtn = document.getElementById('mob-btn-redo') as HTMLButtonElement | null;
  const mobMoveBtn = document.getElementById('mob-btn-move') as HTMLButtonElement | null;
  const mobDelBtn = document.getElementById('mob-btn-delete') as HTMLButtonElement | null;

  mobUndoBtn?.addEventListener('click', () => o.onUndo());
  mobRedoBtn?.addEventListener('click', () => o.onRedo());
  mobMoveBtn?.addEventListener('click', () => {
    sound.playDrawerClick(true);
    o.onTool('select');
  });
  mobDelBtn?.addEventListener('click', () => {
    sound.playDrawerClick(true);
    o.onTool(tool === 'delete' ? 'select' : 'delete');
  });

  return {
    setTool(t) {
      tool = t;
      for (const [k, b] of buttons) b.classList.toggle('active', k === t);
      mobMoveBtn?.classList.toggle('active', t === 'select');
      mobDelBtn?.classList.toggle('active', t === 'delete');
      let activeDrawer: ShelfDrawerHandle | null = null;
      for (const [k, d] of drawers) {
        const show = k === t;
        d.setVisible(show);
        if (show) activeDrawer = d;
      }
      if (t === 'landmark') {
        refreshLandmarks();
        if (activeLandmarkEntity !== null) o.onLandmarkEntity?.(activeLandmarkEntity);
        else o.onBlockMode?.(activeLandmarkBlock);
      }
      document.body.classList.toggle('palette-on', !!activeDrawer);
      document.body.classList.toggle('palette-tall', !!activeDrawer?.hasTabs);
      setHint();
    },
    setColor(i) {
      const choice = BUILDING_CHOICES[i];
      const colorIdx = choice ? choice.color : i;
      blockDrawer.setActive(`c${colorIdx}`);
      applyColorIcon(colorIdx);
      o.onColor(colorIdx);
    },
    setRoadStyle(i) {
      const entry = visibleRoads[i];
      if (!entry) return;
      roadDrawer.setActive(`r${entry.idx}`);
      roadIcon?.style.setProperty('--rd', entry.st.color);
      o.onRoadStyle(entry.idx);
    },
    setHistory(canUndo, canRedo) {
      undo.disabled = !canUndo;
      redo.disabled = !canRedo;
      if (mobUndoBtn) mobUndoBtn.disabled = !canUndo;
      if (mobRedoBtn) mobRedoBtn.disabled = !canRedo;
    },
    showBubble(x, y, title, canUpgrade = false) {
      if (bTitle.textContent !== title) bTitle.textContent = title;
      bUp.style.display = canUpgrade ? '' : 'none';
      bubble.classList.remove('hidden');
      const w = bubble.offsetWidth;
      const h = bubble.offsetHeight;
      const cx = Math.min(Math.max(x, w / 2 + 8), window.innerWidth - w / 2 - 8);
      const cy = Math.max(y, h + 24);
      bubble.style.setProperty('--tail', `${Math.round(Math.max(-w / 2 + 18, Math.min(w / 2 - 18, x - cx)))}px`);
      bubble.style.transform = `translate(${Math.round(cx)}px, ${Math.round(cy)}px) translate(-50%, -100%)`;
    },
    hideBubble() {
      bubble.classList.add('hidden');
      bMove.classList.remove('active');
    },
    setBubbleMoving(active) {
      bMove.classList.toggle('active', active);
    },
    toast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.add('on');
      clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => toastEl.classList.remove('on'), 2200);
    },
    show() {
      setHint();
    },
    refreshHint() {
      if (!hint.classList.contains('gone')) setHint();
    },
    refreshLandmarks,
  };
}
