import * as THREE from 'three';
import { createPost, TILT_DEFAULT_FEATHER, TILT_DEFAULT_FOCUS, type Quality } from './render/post';
import { createWarmStudioIBL } from './render/ibl';
import { installPCSS } from './render/pcss';
import { U } from './render/materials';
import { Terrain, heightAt } from './world/terrain';
import { DepthMap } from './world/depth';
import { land } from './world/land';
import { buildSea } from './world/water';
import { buildSky, buildClouds } from './world/sky';
import { Atmosphere, PRESETS } from './world/atmosphere';
import { buildWorld, type WorldHandles } from './world/world';
import { ISLAND_SEED } from './world/island';
import { setupUI } from './ui/ui';
import { setupToolbar } from './ui/toolbar';
import { setupChirper } from './ui/chirper';
import { setupNameplate } from './ui/nameplate';
import { setupNoticeboard } from './ui/noticeboard';
import { setupGuide } from './ui/guide';
import { setupTitleAndSlots } from './ui/title';
import { ensurePrivacyConsent } from './ui/privacy';
import { evaluateWorldUnlocks } from './game/keepsakes';
import { CameraRig } from './game/camera';
import { Game, type Tool } from './game/game';
import { Input } from './game/input';
import { canLeaveHome } from './game/visitGuard';
import { exportBackup, restoreBackup } from './game/backup';
import {
  readSave,
  readSaveStatus,
  saveBaseline,
  getSlotKey,
  notifyExternalSlotChange,
  writeSave,
  clearSave,
  pickNewSeed,
  getActiveSlot,
  setActiveSlot,
  writeSlotMeta,
  type SaveData,
} from './game/save';
import { buildShareUrl, decodeShareCode, encodeShareCode, readUrlShareSave } from './game/share';
import { applyStaticHtmlI18n, tr } from './core/i18n';
import { sound } from './core/audio';

applyStaticHtmlI18n();

// 移动端竖屏横放引导 + 一键全屏横屏锁向
(() => {
  const overlay = document.getElementById('rotate-overlay');
  if ((window as unknown as { __XHS_MINITOOL__?: boolean }).__XHS_MINITOOL__) {
    document.body.classList.add('is-minitool');
    overlay?.classList.add('is-dismissed');
  }
  const enterBtn = document.getElementById('btn-enter-landscape');
  const dismissBtn = document.getElementById('btn-dismiss-rotate');
  enterBtn?.addEventListener('click', async () => {
    try {
      const root = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (root.requestFullscreen) await root.requestFullscreen();
      else if (root.webkitRequestFullscreen) await root.webkitRequestFullscreen();
    } catch {
      // iOS Safari 等不支持全屏 API 时忽略，继续尝试锁向
    }
    try {
      const ori = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      await ori?.lock?.('landscape');
    } catch {
      // 部分移动端浏览器不支持 JS 锁向，用户手动横拿手机即可自动关闭遮罩
    }
  });
  dismissBtn?.addEventListener('click', () => {
    overlay?.classList.add('is-dismissed');
  });
})();

const NEXT_SEED_KEY = 'moonlight-town:next-seed';
const NEXT_SLOT_KEY = 'moonlight-town:next-slot';
const NEXT_REVISION_KEY = 'moonlight-town:next-revision';
const QUALITY_KEY = 'moonlight-town:quality:v1';
const params = new URLSearchParams(location.search);
const isMobileDevice =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 720);
let savedQuality: Quality | null = null;
try {
  const qv = localStorage.getItem(QUALITY_KEY);
  if (qv === 'low' || qv === 'high' || qv === 'ultra') savedQuality = qv;
} catch {
  // 忽略
}
const quality: Quality =
  params.get('q') === 'low'
    ? 'low'
    : params.get('q') === 'ultra'
      ? 'ultra'
      : params.get('q') === 'high'
        ? 'high'
        : savedQuality ?? (isMobileDevice ? 'low' : 'high');
const maxDpr = quality === 'low' ? 1.15 : quality === 'ultra' ? 2 : 1.5;

const fresh = params.get('fresh') === '1';
const urlSeed = params.get('seed') !== null && !Number.isNaN(Number(params.get('seed'))) ? Math.floor(Number(params.get('seed'))) : null;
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
  // 忽略无存储权限的环境
}
const activeSlot = nextSlot ?? getActiveSlot();
const initialSlot = readSaveStatus(activeSlot);
const seedHandoffConflict = nextSeed !== null && (nextRevision === undefined || saveBaseline(activeSlot) !== nextRevision);
const saved = !fresh && urlSeed === null && nextSeed === null && initialSlot.kind === 'valid' ? initialSlot.data : null;
const previewOnly = fresh || urlSeed !== null || seedHandoffConflict;
const islandSeed = urlSeed ?? nextSeed ?? saved?.islandSeed ?? ISLAND_SEED;
const subEl = document.getElementById('island-sub');
if (subEl && islandSeed !== ISLAND_SEED) subEl.textContent = `Drift Diary · 浮岛 #${islandSeed}`;
const skipTitle = params.get('skipTitle') === '1' || !!params.get('view');
const openSlotsOnStart = !skipTitle && params.get('openSlots') === '1';
if (params.get('skipTitle') === '1' || params.get('openSlots') === '1') {
  params.delete('skipTitle');
  params.delete('openSlots');
  const qs = params.toString();
  history.replaceState(null, '', `${location.pathname}${qs ? '?' + qs : ''}${location.hash}`);
}

// ---------------------------------------------------------------------------
// 渲染器 / 场景 / 镜头
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({
  antialias: false,
  powerPreference: 'high-performance',
  stencil: false,
  depth: true,
});
function calcBasePixelRatio(): number {
  const raw = Math.min(window.devicePixelRatio || 1, maxDpr);
  const maxPixels = quality === 'ultra' ? 6_400_000 : quality === 'low' ? 1_250_000 : 3_600_000;
  const screenPixels = Math.max(1, window.innerWidth * window.innerHeight);
  const capByBudget = Math.sqrt(maxPixels / screenPixels);
  return Math.max(0.75, Math.min(raw, capByBudget));
}
let basePixelRatio = calcBasePixelRatio();
renderer.setPixelRatio(basePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
const usePCSS = quality !== 'low' && installPCSS();
renderer.shadowMap.type = usePCSS ? THREE.BasicShadowMap : THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
document.getElementById('app')!.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xffffff, 105, 420);
const studioIbl = createWarmStudioIBL(renderer);
scene.environment = studioIbl.texture;
scene.environmentIntensity = 0.48;

const camera = new THREE.PerspectiveCamera(30, window.innerWidth / window.innerHeight, 0.5, 1500);

export const VIEWS: Record<string, { pos: [number, number, number]; target: [number, number, number] }> = {
  hero: { pos: [54, 42, 72], target: [2, 1.5, 1] },
  close: { pos: [24, 16, 32], target: [0, 1.8, 0] },
  east: { pos: [70, 26, 22], target: [16, 1.2, 4] },
  west: { pos: [-68, 34, 38], target: [-4, 2.0, -4] },
  top: { pos: [0.1, 132, 26], target: [0, 0, 0] },
};

// 镜头：拖动平移、滚轮/双指缩放、右键/双指旋转，全部平滑跟随
const rig = new CameraRig(camera, renderer.domElement);

function setView(name: string): void {
  const v = VIEWS[name] ?? VIEWS.hero;
  const target = new THREE.Vector3(...v.target);
  const pos = new THREE.Vector3(...v.pos);
  // 竖屏（手机）：视野横向很窄，镜头往后退一些，让小岛完整入画（保持微缩感的窄视角）
  const aspect = window.innerWidth / window.innerHeight;
  if (aspect < 1) pos.sub(target).multiplyScalar(Math.min(2.1, Math.pow(1 / aspect, 0.8))).add(target);
  rig.setView(pos, target);
}

// ---------------------------------------------------------------------------
// 光照
// ---------------------------------------------------------------------------
const hemi = new THREE.HemisphereLight('#d2e6ff', '#d7cba6', 1.2);
scene.add(hemi);

const sun = new THREE.DirectionalLight('#fff0d8', 2.9);
sun.castShadow = true;
const shadowMapRes = quality === 'ultra' ? 4096 : quality === 'low' ? 1024 : 2048;
sun.shadow.mapSize.set(shadowMapRes, shadowMapRes);
const sc = sun.shadow.camera;
sc.left = -45;
sc.right = 45;
sc.top = 45;
sc.bottom = -45;
sc.near = 5;
sc.far = 260;
sun.shadow.bias = usePCSS ? -0.00032 : -0.00022;
sun.shadow.normalBias = usePCSS ? 0.022 : 0.016;
sun.shadow.radius = usePCSS ? 1.55 : 1.65;
scene.add(sun, sun.target);

// ---------------------------------------------------------------------------
// 世界
// ---------------------------------------------------------------------------
export const TIMINGS: Record<string, number> = {};
let _t = performance.now();
export function mark(name: string): void {
  const now = performance.now();
  TIMINGS[name] = Math.round(now - _t);
  _t = now;
}

const terrain = new Terrain();
scene.add(terrain.group);

const depth = new DepthMap();
terrain.onDisplay = (r) => depth.update(r);

const sea = buildSea(depth);
scene.add(sea);

const sky = buildSky();
scene.add(sky);

const clouds = buildClouds();
scene.add(clouds.group);

let world: WorldHandles | null = null;
try {
  world = buildWorld(scene, terrain, mark, islandSeed);
} catch (err) {
  console.error('[world] build failed', err);
}

const waterMats = [sea.material as THREE.ShaderMaterial, ...(world?.waterMats ?? [])];

const post = createPost(renderer, scene, camera, quality);

const initialPreset =
  params.get('t') && PRESETS[params.get('t')!]
    ? params.get('t')!
    : saved?.preset && PRESETS[saved.preset]
      ? saved.preset
      : 'afternoon';

const atmos = new Atmosphere(
  {
    scene,
    sun,
    hemi,
    cloudMat: clouds.material,
    waterMats,
    onApply: (s) => {
      post.ao.configuration.color.copy(s.col.aoColor);
      post.ao.configuration.intensity = s.num.aoIntensity;
      post.bloom.intensity = s.num.bloom;
      (post.grade.uniforms.get('uShadowTint')!.value as THREE.Color).copy(s.col.shadowTint);
      (post.grade.uniforms.get('uHighlightTint')!.value as THREE.Color).copy(s.col.highlightTint);
      post.grade.uniforms.get('uSaturation')!.value = s.num.saturation;
      world?.onAtmosphere(s);
    },
  },
  initialPreset,
);

setView(params.get('view') ?? 'hero');

// 开场：镜头从远处缓缓环绕推近到主机位；用户一碰画面就交还控制权
if (!params.get('view') && params.get('intro') !== '0') rig.playIntro(4.2);

/** 陆地变大后：镜头可去的范围与最大拉远距离跟着放宽（四周多留一片海，方便继续往外涂地） */
function onLandChanged(): void {
  const b = land.bounds;
  const pad = 45;
  rig.bounds = { x0: b.x0 - pad, z0: b.z0 - pad, x1: b.x1 + pad, z1: b.z1 + pad };
  const span = Math.max(b.x1 - b.x0, b.z1 - b.z0, 64);
  rig.maxDist = Math.max(150, span * 2.6);
}
onLandChanged();

let lastShadowX = Infinity;
let lastShadowZ = Infinity;
let lastShadowHalf = -1;
const lastSunDir = new THREE.Vector3();

/** 海面、水深贴图、云环、太阳阴影跟着镜头看的地方走：岛扩到几公里外阴影和浪花也依然清楚 */
function syncWorldFocus(): void {
  const fx = rig.target.x;
  const fz = rig.target.z;
  depth.follow(fx, fz);
  sea.position.set(fx, 0, fz);
  clouds.group.position.set(fx, 0, fz);
  U.uFocus.value.set(fx, fz);

  const half = THREE.MathUtils.clamp(rig.dist * 0.5, 22, 76);
  let projChanged = false;
  if (Math.abs(sc.right - half) > 2) {
    sc.left = -half;
    sc.right = half;
    sc.top = half;
    sc.bottom = -half;
    sc.far = half * 4 + 80;
    sc.updateProjectionMatrix();
    projChanged = true;
  }
  const mapSize = sun.shadow.mapSize.x || 2048;
  const texel = (sc.right * 2) / mapSize;
  const sx = Math.round(fx / texel) * texel;
  const sz = Math.round(fz / texel) * texel;
  const sunMoved = lastSunDir.distanceToSquared(U.uSunDir.value) > 1e-6;
  if (projChanged || sunMoved || sx !== lastShadowX || sz !== lastShadowZ || sc.right !== lastShadowHalf) {
    lastShadowX = sx;
    lastShadowZ = sz;
    lastShadowHalf = sc.right;
    lastSunDir.copy(U.uSunDir.value);
    sun.target.position.set(sx, 0, sz);
    sun.position.copy(U.uSunDir.value).multiplyScalar(sc.right * 1.8 + 30).add(sun.target.position);
    sun.target.updateMatrixWorld();
  }
}
syncWorldFocus();

// ---------------------------------------------------------------------------
// 建造玩法
// ---------------------------------------------------------------------------
let input: Input | null = null;
const toolbar = setupToolbar({
  onTool: (t) => selectTool(t),
  onUndo: () => game?.undo(),
  onRedo: () => game?.redo(),
  onMove: () => game?.startMoveSelected(),
  onRotate: () => game?.rotateSelected(1),
  onDelete: () => game?.deleteEntity(),
  onDeselect: () => game?.select(null),
  onColor: (i) => {
    if (!game) return;
    game.blocks.mode = 'normal';
    game.blocks.color = i;
    input?.touchHover();
  },
  onBlockMode: (mode) => {
    if (!game) return;
    game.setLandmarkEntity(null);
    game.blocks.mode = mode;
    input?.touchHover();
  },
  onLandmarkEntity: (variant) => {
    if (!game) return;
    game.setLandmarkEntity(variant);
    input?.touchHover();
  },
  getLandmarkStatus: (variant) =>
    game?.landmarkStatus(variant) ?? { unlocked: false, count: 0, limit: 1 },
  onOpenRedeem: () => nameplate.open(true),
  onRoadStyle: (i) => {
    if (!game) return;
    game.roads.styleIndex = i;
    input?.touchHover();
  },
  onLandBrush: (b) => {
    if (!game) return;
    game.land.brush = b;
    input?.touchHover();
  },
  onWaterBrush: (b) => {
    if (!game) return;
    game.setWaterBrush(b);
    input?.touchHover();
  },
  onFlowerBrush: (b) => {
    if (!game) return;
    game.setFlowerBrush(b);
    input?.touchHover();
  },
  onForestBrush: (b) => {
    if (!game) return;
    game.setForestBrush(b);
    input?.touchHover();
  },
  onSubVariant: (kind, variant) => {
    if (!game) return;
    game.setSubVariant(kind, variant);
    input?.touchHover();
  },
  touch: () => input?.usingTouch ?? matchMedia('(pointer: coarse)').matches,
});

// 自动存档：改动后短暂防抖写入 localStorage，离开页面前再兜底存一次
let saveTimer = 0;
let dirty = false;
let savingSuspended = false;
function saveNow(): boolean {
  if (!game || savingSuspended || previewOnly) return false;
  clearTimeout(saveTimer);
  saveTimer = 0;
  const ok = writeSave(game.exportSave(islandSeed, atmos.name), activeSlot);
  if (ok) {
    dirty = false;
    ui.setSaved(tr(`第 ${activeSlot + 1} 卷 · 已自动保存`, `Slot ${activeSlot + 1} · Auto-saved`));
  } else {
    dirty = true;
    const status = readSaveStatus(activeSlot);
    if (status.kind === 'conflict') {
      ui.setSaved(tr('检测到其他标签页已修改存档，已停止自动覆盖', 'Save changed in another tab; auto-save paused'));
      toolbar.toast(tr('检测到其他标签页已修改本卷存档，为避免覆盖已停止保存。请勿关闭本页面或先备份当前内容。', 'Another tab modified this slot; saving paused to avoid overwriting.'));
    } else if (status.kind === 'invalid' || status.kind === 'unavailable') {
      ui.setSaved(tr('存档无法读取，原始数据已保留', 'Save unavailable; original data preserved'));
      toolbar.toast(tr('当前存档无法读取，为避免覆盖原始数据已暂停保存。', 'Save cannot be read; saving paused to preserve original data.'));
    } else {
      ui.setSaved(tr('保存失败：请检查浏览器存储或其他标签页', 'Save failed: check browser storage or other tabs'));
      toolbar.toast(tr('保存失败，请检查浏览器存储或其他标签页。请勿关闭本页面。', 'Save failed. Check browser storage or other tabs; keep this page open.'));
    }
  }
  return ok;
}
function scheduleSave(): void {
  if (savingSuspended || previewOnly) return;
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    if (game && !game.dragging && !game.land.active && !game.roads.active &&
        !game.waterBrush.active && !game.flowerBrush.active && !game.forestBrush.active) {
      saveNow();
      checkWorldCollections(true);
    } else {
      scheduleSave();
    }
  }, 450);
}
window.addEventListener('storage', (e) => {
  if (previewOnly || (e.key !== null && e.key !== getSlotKey(activeSlot))) return;
  if (notifyExternalSlotChange(activeSlot, e.key === null ? null : e.newValue)) {
    clearTimeout(saveTimer);
    saveTimer = 0;
    ui.setSaved(tr('检测到其他标签页已修改存档，已停止自动覆盖', 'Save changed in another tab; auto-save paused'));
    toolbar.toast(tr('检测到其他标签页已修改本卷存档，本页已暂停自动覆盖，请重新打开或备份后再继续。', 'Another tab modified this slot. Auto-save is paused to prevent data loss.'));
  }
});
window.addEventListener('pagehide', () => {
  if (dirty) saveNow();
});
window.addEventListener('beforeunload', () => {
  if (dirty) saveNow();
});

const game: Game | null = world
  ? new Game({
      scene,
      camera,
      rig,
      world,
      terrain,
      depth,
      outline: post.outline,
      outlinePass: post.outlinePass,
      ui: toolbar,
      onLandChanged,
      save: saved,
      onMutated: () => {
        scheduleSave();
        toolbar.refreshLandmarks();
      },
    })
  : null;
const nameplate = setupNameplate({
  getTitle: () => game?.islandTitle ?? '浮岛记 · 第一座浮岛',
  getMotto: () => game?.islandMotto ?? '在只属于自己的海岛上，听风看海，慢慢生活。',
  isVisiting: () => homeBackupSave !== null,
  getStats: () => ({
    seed: islandSeed,
    houses: game?.blocks.town.houses.size ?? 0,
    residents: Math.max(2, (game?.blocks.town.houses.size ?? 0) * 2),
    seasonLabel: SEASON_NAME[game?.life.season ?? 'summer'] ?? '夏风',
  }),
  captureSnapshot: () => {
    try {
      post.render(0);
      return renderer.domElement.toDataURL('image/png');
    } catch {
      return null;
    }
  },
  onApply: (title, motto) => {
    if (!game) return;
    game.islandTitle = title;
    game.islandMotto = motto;
    scheduleSave();
    toolbar.toast(tr(`已佩戴专属小岛名片「${title}」`, `Calling card updated: "${title}"`));
  },
  onRedeem: () => toolbar.refreshLandmarks(),
  toast: (m) => toolbar.toast(m),
});
const applyWinterEventMood = () => {
  if (!game) return;
  game.life.setSeason('winter', true);
  ui.syncPresetSeasonWeather(atmos.name, 'winter', 'snow');
  checkWorldCollections(true);
  scheduleSave();
  toolbar.toast(
    tr(
      '已切换到「冬天的第一场雪」初雪氛围，快去搭建并拍照打卡吧~',
      'Switched to First Snow winter mood — build and snap a postcard!',
    ),
  );
};

const noticeboard = setupNoticeboard({
  onApplyWinter: applyWinterEventMood,
  onOpenRedeem: () => nameplate.open(true),
  onOpenBottle: () => ui.openBottle(),
  onEventUnlocked: () => {
    toolbar.refreshLandmarks();
    nameplate.notifyNewCollection();
  },
  getIslandTitle: () => game?.islandTitle ?? '浮岛记',
  toast: (msg) => toolbar.toast(msg),
});

const chirper = setupChirper({
  onFocus: (x, y, z) => rig.focusAt(x, y, z, 15),
  onOpenRedeem: () => nameplate.open(true),
  onApplyWinter: applyWinterEventMood,
  onOpenNotice: (noticeId) => noticeboard.open(noticeId),
});

const guide = setupGuide({
  isTouch: () => input?.usingTouch ?? matchMedia('(pointer: coarse)').matches,
  getRig: () => rig,
  getGame: () => game,
});
document.getElementById('btn-open-guide')?.addEventListener('click', () => {
  document.getElementById('world-menu')?.classList.add('hidden');
  document.getElementById('btn-world')?.classList.remove('on');
  guide.open('gestures');
});
document.getElementById('btn-replay-guide')?.addEventListener('click', () => {
  document.getElementById('world-menu')?.classList.add('hidden');
  document.getElementById('btn-world')?.classList.remove('on');
  guide.startTour();
});

function checkWorldCollections(announce: boolean): void {
  if (!game || savingSuspended) return;
  const res = evaluateWorldUnlocks(
    {
      houseCount: game.blocks.town.houses.size,
      entities: game.entities.filter((e) => e.attached).map((e) => ({ kind: e.kind, variant: e.state.variant })),
      season: game.life.season,
      weather: game.life.weather,
      preset: atmos.name,
    },
    !announce,
  );
  if (!announce) return;
  for (const g of res.newGifts) {
    nameplate.notifyNewCollection();
    sound.playUnlockFanfare();
    toolbar.toast(
      tr(
        `收到来自 @${g.giver} 的心意「${g.name}」，已摆进小岛手账~`,
        `Received "${g.name}" from @${g.giver} — saved to your Island Journal!`,
      ),
    );
    chirper.push({
      author: g.giver,
      avatar: '',
      text: tr(
        `悄悄往你的小岛手账里放了一份「${g.name}」，打开左上角名片里的 NPC 心意柜就能看到哦~`,
        `Left "${g.name}" in your Island Journal — open the top-left card to see it!`,
      ),
      tag: tr('#心意礼物', '#Keepsake'),
    });
  }
  for (const st of res.newStamps) {
    nameplate.notifyNewCollection();
    sound.playStampThump();
    toolbar.toast(tr(`小岛手账新盖邮戳「${st.title}」~`, `New stamp unlocked: "${st.title}"!`));
  }
}
if (game) {
  game.life.preset = atmos.name;
  game.life.onChirp = (c) => chirper.push(c);
  input = new Input(
    game,
    rig,
    renderer.domElement,
    camera,
    (t) => selectTool(t),
    (i) => toolbar.setColor(i),
    (i) => toolbar.setRoadStyle(i),
  );
}

function selectTool(t: Tool): void {
  if (!game) return;
  // 再点一次当前工具：收起它
  game.setTool(game.tool === t && t !== 'select' ? 'select' : t);
}
game?.setTool('select');
toolbar.refreshLandmarks();

// ---------------------------------------------------------------------------
// UI 与梦境拜访状态
// ---------------------------------------------------------------------------
let homeBackupSave: SaveData | null = null;
const SEASON_NAME: Record<string, string> = {
  spring: tr('春樱', 'Spring'),
  summer: tr('夏风', 'Summer'),
  autumn: tr('秋枫', 'Autumn'),
  winter: tr('冬雪', 'Winter'),
};

let voyageBusy = false;
function playVoyageTransition(message: string, onMidpoint: () => void): void {
  const curtain = document.getElementById('voyage-curtain');
  const textEl = document.getElementById('voyage-text');
  if (!curtain) {
    onMidpoint();
    return;
  }
  if (voyageBusy) return;
  voyageBusy = true;
  sound.playWelcomeChord();
  if (textEl) textEl.textContent = message;
  curtain.classList.remove('hidden');
  requestAnimationFrame(() => curtain.classList.add('is-in'));
  window.setTimeout(() => {
    try {
      onMidpoint();
      setView('hero');
    } finally {
      window.setTimeout(() => {
        curtain.classList.remove('is-in');
        window.setTimeout(() => {
          curtain.classList.add('hidden');
          voyageBusy = false;
        }, 420);
      }, 150);
    }
  }, 280);
}

function enterDreamIsland(dreamSave: SaveData, bannerLabel: string): void {
  if (!game) return;
  const readyToLeave = (): boolean => {
    if (!game) return false;
    const status = canLeaveHome({
      alreadyVisiting: homeBackupSave !== null,
      editing: game.dragging || game.land.active || game.roads.active || game.waterBrush.active || game.flowerBrush.active || game.forestBrush.active,
      dirty,
      save: saveNow,
    });
    if (status !== 'ok') {
      if (status === 'editing') toolbar.toast(tr('请先完成当前操作，再前往其他浮岛。', 'Finish the current action before visiting another island.'));
      return false;
    }
    return true;
  };
  if (!readyToLeave()) return;
  playVoyageTransition(tr(`正乘船前往《${bannerLabel}》…`, `Sailing to "${bannerLabel}"…`), () => {
    if (!game || !readyToLeave()) return;
    if (!homeBackupSave) {
      homeBackupSave = game.exportSave(islandSeed, atmos.name);
    }
    savingSuspended = true;
    clearTimeout(saveTimer);
    document.body.classList.add('in-dream');
    game.select(null);
    game.setTool('select');
    if (input) input.photo = true;
    game.enterDreamVisit(dreamSave, islandSeed, atmos.name);
    if (dreamSave.preset && PRESETS[dreamSave.preset]) {
      atmos.set(dreamSave.preset);
      game.life.preset = dreamSave.preset;
    }
    ui.syncHeader(game.islandTitle, game.islandMotto);
    nameplate.syncHeader(game.islandTitle, game.islandMotto);
    ui.syncPresetSeasonWeather(atmos.name, game.life.season, game.life.weather);
    ui.setDreamBanner(bannerLabel);
    toolbar.refreshLandmarks();
    toolbar.toast(tr(`已乘船抵达《${bannerLabel}》`, `Arrived at ${bannerLabel}`));
  });
}

function returnHomeIsland(): void {
  if (!game || !homeBackupSave) return;
  const back = homeBackupSave;
  playVoyageTransition(tr('正扬帆返回我的浮岛…', 'Sailing back to your island…'), () => {
    if (!game) return;
    homeBackupSave = null;
    const restored = game.returnFromDreamVisit() ?? back;
    if (restored.preset && PRESETS[restored.preset]) {
      atmos.set(restored.preset);
      game.life.preset = restored.preset;
    }
    savingSuspended = false;
    document.body.classList.remove('in-dream');
    if (input) input.photo = false;
    ui.syncHeader(game.islandTitle, game.islandMotto);
    nameplate.syncHeader(game.islandTitle, game.islandMotto);
    ui.syncPresetSeasonWeather(atmos.name, game.life.season, game.life.weather);
    ui.setDreamBanner(null);
    toolbar.refreshLandmarks();
    if (location.hash.includes('share=')) {
      history.replaceState(null, '', location.pathname + location.search);
    }
    toolbar.toast(tr('已回到属于你自己的浮岛', 'Welcome back to your own island'));
  });
}

function captureSlotThumb(): void {
  if (!game || savingSuspended || previewOnly) return;
  if (readSaveStatus(activeSlot).kind !== 'valid') return;
  try {
    post.render(0);
    const srcCanvas = renderer.domElement;
    const tw = 360;
    const th = 202;
    const off = document.createElement('canvas');
    off.width = tw;
    off.height = th;
    const ctx2d = off.getContext('2d');
    if (!ctx2d) return;
    const sAspect = srcCanvas.width / Math.max(1, srcCanvas.height);
    const tAspect = tw / th;
    let sx = 0,
      sy = 0,
      sw = srcCanvas.width,
      sh = srcCanvas.height;
    if (sAspect > tAspect) {
      sw = srcCanvas.height * tAspect;
      sx = (srcCanvas.width - sw) / 2;
    } else {
      sh = srcCanvas.width / tAspect;
      sy = (srcCanvas.height - sh) / 2;
    }
    ctx2d.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, tw, th);
    const thumb = off.toDataURL('image/jpeg', 0.72);
    writeSlotMeta(activeSlot, {
      thumb,
      houses: game.blocks.town.houses.size,
      title: game.islandTitle,
      season: game.life.season,
    });
  } catch {
    // 忽略抓拍异常
  }
}

let userRotatePref = false;

function enterIslandFromTitle(): void {
  document.body.classList.remove('on-title');
  if (input) input.photo = false;
  rig.autoRotate = userRotatePref;
  ui.setRotateState(userRotatePref);
  rig.playIntro(2.0);
  ui.show();
  toolbar.show();
  checkWorldCollections(false);
  if (!skipTitle && !homeBackupSave) {
    setTimeout(() => guide.maybeShowFirstTime(), 2150);
  }
  setTimeout(() => {
    nameplate.refreshSnapshot(true);
    captureSlotThumb();
  }, 1300);
}

function showTitleOverlay(): void {
  if (dirty && !saveNow()) return;
  captureSlotThumb();
  ui.setZenMode(false);
  ui.hide();
  document.body.classList.add('on-title');
  if (input) input.photo = true;
  if (game) {
    game.select(null);
    game.setTool('select');
  }
  setView('hero');
  rig.autoRotate = true;
  titleScreen.show({
    islandTitle: game?.islandTitle ?? '浮岛记 · 第一座浮岛',
    islandMotto: game?.islandMotto ?? '在只属于自己的海岛上，听风看海，慢慢生活。',
    dreamTitle: homeBackupSave ? game?.islandTitle : null,
    dreamMotto: homeBackupSave ? game?.islandMotto : null,
  });
}

function reloadWithSlot(slot: number, nextSeedVal?: number, mode: 'enter' | 'slots' = 'enter'): boolean {
  const revision = nextSeedVal === undefined ? undefined : saveBaseline(slot);
  if (nextSeedVal !== undefined && (revision === undefined || readSaveStatus(slot).kind === 'conflict')) {
    toolbar.toast(tr('存档已更改或无法读取，请重新打开游戏。', 'Save changed or unavailable. Reopen the game.'));
    return false;
  }
  try {
    sessionStorage.setItem(NEXT_SLOT_KEY, String(slot));
    if (nextSeedVal !== undefined) {
      sessionStorage.setItem(NEXT_REVISION_KEY, JSON.stringify(revision));
      sessionStorage.setItem(NEXT_SEED_KEY, String(nextSeedVal));
    }
  } catch {
    try { sessionStorage.removeItem(NEXT_SLOT_KEY); sessionStorage.removeItem(NEXT_SEED_KEY); sessionStorage.removeItem(NEXT_REVISION_KEY); } catch { /* storage unavailable */ }
    toolbar.toast(tr('无法切换存档，请检查浏览器存储。', 'Cannot switch slots. Check browser storage.'));
    return false;
  }
  if (!setActiveSlot(slot)) {
    try { sessionStorage.removeItem(NEXT_SLOT_KEY); sessionStorage.removeItem(NEXT_SEED_KEY); sessionStorage.removeItem(NEXT_REVISION_KEY); } catch { /* storage unavailable */ }
    toolbar.toast(tr('无法切换存档，请检查浏览器存储。', 'Cannot switch slots. Check browser storage.'));
    return false;
  }
  savingSuspended = true;
  clearTimeout(saveTimer);
  const nextParams = new URLSearchParams(location.search);
  nextParams.delete('seed');
  nextParams.delete('fresh');
  if (mode === 'slots') {
    nextParams.delete('skipTitle');
    nextParams.set('openSlots', '1');
  } else {
    nextParams.delete('openSlots');
    nextParams.set('skipTitle', '1');
  }
  location.href = `${location.pathname}?${nextParams.toString()}`;
  return true;
}

const titleScreen = setupTitleAndSlots({
  onEnter: () => {
    enterIslandFromTitle();
  },
  onOpenBottle: () => {
    ui.openBottle();
  },
  onSelectSlot: (slot, isEmpty) => {
    const restoreTitle = () => titleScreen.show({ islandTitle: game?.islandTitle ?? '', islandMotto: game?.islandMotto ?? '' });
    if (slot === activeSlot && !isEmpty && !previewOnly) {
      enterIslandFromTitle();
      return;
    }
    if (dirty && !saveNow()) {
      restoreTitle();
      return;
    }
    captureSlotThumb();
    if (isEmpty) {
      if (readSaveStatus(slot).kind !== 'empty') {
        toolbar.toast(tr('存档已更改，请重新打开游戏。', 'Save changed. Reopen the game.'));
        restoreTitle();
        return;
      }
      if (!reloadWithSlot(slot, pickNewSeed(islandSeed))) restoreTitle();
    } else {
      if (!reloadWithSlot(slot)) restoreTitle();
    }
  },
  onClearSlot: (slot) => {
    if (slot === activeSlot && game) {
      game.clearWorld();
      saveNow();
      enterIslandFromTitle();
      toolbar.toast(
        tr(
          '已清空本岛建筑与小路，留下一座空浮岛（可 Ctrl+Z 撤销）',
          'Island cleared — press Ctrl+Z anytime to undo',
        ),
      );
      return;
    }
    const other = readSave(slot);
    if (other) {
      if (!writeSave({ ...other, blocks: [], roads: [], entities: [] }, slot)) {
        toolbar.toast(tr('存档已更改或无法写入，请重新打开游戏。', 'Save changed or unavailable. Reopen the game.'));
        return;
      }
    }
    reloadWithSlot(slot);
  },
  onResetSlot: (slot) => {
    if (!clearSave(slot)) {
      toolbar.toast(tr('存档已更改或无法读取，请重新打开游戏。', 'Save changed or unavailable. Reopen the game.'));
      return;
    }
    if (slot === activeSlot) {
      const stayInSlots = titleScreen.isVisible() ? 'slots' : 'enter';
      if (slot !== 0) {
        reloadWithSlot(0, undefined, stayInSlots);
      } else {
        reloadWithSlot(0, ISLAND_SEED, stayInSlots);
      }
    }
  },
  onNewSeedSlot: (slot) => {
    if (readSaveStatus(slot).kind !== 'valid') {
      toolbar.toast(tr('存档已更改或无法读取，请重新打开游戏。', 'Save changed or unavailable. Reopen the game.'));
      return;
    }
    reloadWithSlot(slot, pickNewSeed(islandSeed), titleScreen.isVisible() ? 'slots' : 'enter');
  },
  onExportBackup: () => {
    if (dirty && !savingSuspended && !previewOnly) saveNow();
    try {
      const backup = exportBackup(localStorage);
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `drift-diary-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toolbar.toast(
        tr(
          `已导出 ${Object.keys(backup.entries).length} 项本地数据，请妥善保存在本机。`,
          `Exported ${Object.keys(backup.entries).length} local entries. Store the file safely.`,
        ),
      );
    } catch {
      toolbar.toast(tr('导出失败，请检查浏览器存储权限。', 'Export failed. Check browser storage permissions.'));
    }
  },
  onImportBackup: (raw) => {
    const res = restoreBackup(localStorage, raw);
    if (!res.ok) {
      toolbar.toast(
        tr(
          '备份校验或恢复失败，原有本地数据未受影响。',
          'Backup validation or restore failed. Existing local data was left untouched.',
        ),
      );
      return;
    }
    savingSuspended = true;
    clearTimeout(saveTimer);
    toolbar.toast(tr(`已恢复 ${res.count} 项本地数据，正在重新载入…`, `Restored ${res.count} local entries. Reloading…`));
    window.setTimeout(() => location.reload(), 600);
  },
});

const ui = setupUI({
  presets: Object.entries(PRESETS).map(([key, p]) => ({ key, label: p.label })),
  current: atmos.name,
  onPreset: (key) => {
    atmos.set(key);
    if (game) game.life.preset = key;
    checkWorldCollections(true);
    scheduleSave();
  },
  onToggleWeather: () => {
    if (!game) return 'clear';
    const next = game.life.cycleWeather();
    const labels = {
      clear: tr('天气已切换为：晴空微风（月夜将有流星划过）', 'Weather: Clear skies & gentle breeze'),
      rain: tr('下起温柔的太阳雨，天边浮现跨海七彩彩虹', 'Weather: Sunshower & coastal rainbow'),
      petals: tr('漫天樱花雨飘落浮岛', 'Weather: Drifting sakura petals'),
      leaves: tr('金秋枫叶随风翩跹飘落', 'Weather: Falling autumn maple leaves'),
      snow: tr('静谧的童话雪花缓缓飘落', 'Weather: Soft winter snowfall'),
    };
    toolbar.toast(labels[next]);
    checkWorldCollections(true);
    scheduleSave();
    return next;
  },
  onSelectWeather: (w) => {
    if (!game) return;
    game.life.setWeather(w);
    const labels = {
      clear: tr('晴空微风 · 月夜可见璀璨流星', 'Clear skies · Shooting stars at night'),
      rain: tr('温柔太阳雨 · 天边挂起跨海彩虹', 'Gentle sunshower · Rainbow over the sea'),
      petals: tr('浪漫樱花雨 · 粉白花瓣漫天飞舞', 'Sakura petals drifting across the island'),
      leaves: tr('金秋落叶雨 · 红橙枫叶轻盈飘落', 'Golden maple leaves dancing in the breeze'),
      snow: tr('童话飘雪夜 · 静谧雪花缓缓降落', 'Soft snowflakes drifting down'),
    };
    toolbar.toast(labels[w]);
    checkWorldCollections(true);
    scheduleSave();
  },
  onSelectSeason: (s) => {
    if (!game) return 'clear';
    game.life.setSeason(s, true);
    const labels = {
      spring: tr('春樱时节：树梢染上粉樱，漫天樱花瓣随风飞舞', 'Spring: Sakura blossoms & drifting petals'),
      summer: tr('盛夏海风：翠绿草甸与清澈海浪微风', 'Summer: Lush green meadows & bright sea breeze'),
      autumn: tr('金秋枫林：全岛层林尽染，红枫与银杏落叶纷纷', 'Autumn: Red maples & golden ginkgo leaves'),
      winter: tr('童话冬雪：屋顶、树冠与草甸渐渐覆上皑皑白雪', 'Winter: Soft snow blankets roofs & pines'),
    };
    toolbar.toast(labels[s]);
    checkWorldCollections(true);
    scheduleSave();
    return game.life.weather;
  },
  onToggleRotate: (on) => {
    userRotatePref = on;
    rig.autoRotate = on;
  },
  onGetSanctuary: () => {
    const curSave = game ? game.exportSave(islandSeed, atmos.name) : null;
    const code = curSave ? encodeShareCode(curSave) : 'FD-0000';
    return {
      title: game?.islandTitle ?? '浮岛记 · 第一座浮岛',
      motto: game?.islandMotto ?? '在只属于自己的海岛上，听风看海，慢慢生活。',
      seasonLabel: SEASON_NAME[game?.life.season ?? 'summer'] ?? '夏风',
      timeLabel: PRESETS[atmos.name]?.label ?? '午后',
      shareCode: code,
    };
  },
  onSaveSanctuary: (title, motto) => {
    if (!game) return;
    game.islandTitle = title;
    game.islandMotto = motto;
    nameplate.syncHeader(title, motto);
    scheduleSave();
    toolbar.toast(tr(`已保存浮岛印记：《${title}》`, `Saved island card: "${title}"`));
  },
  onCopyShareCode: () => {
    if (!game) return;
    const code = encodeShareCode(game.exportSave(islandSeed, atmos.name));
    navigator.clipboard?.writeText(code).then(
      () => toolbar.toast(tr('已复制本岛「浮岛分享码」，快去分享给朋友吧！', 'Island Share Code copied — send it to a friend!')),
      () => toolbar.toast(tr(`本岛分享码：${code.slice(0, 24)}…`, `Share Code: ${code.slice(0, 24)}…`)),
    );
  },
  onCopyShareLink: () => {
    if (!game) return;
    const code = encodeShareCode(game.exportSave(islandSeed, atmos.name));
    const url = buildShareUrl(code);
    navigator.clipboard?.writeText(url).then(
      () => toolbar.toast(tr('已复制本岛「直达分享链接」，点开链接即可乘船登岛！', 'Direct Island Link copied — anyone can sail right over!')),
      () => toolbar.toast(tr('已生成本岛分享链接', 'Island share link ready')),
    );
  },
  onVisitBottle: (letter) => {
    if (titleScreen.isVisible()) {
      titleScreen.hide();
      enterIslandFromTitle();
    }
    const dream = letter.buildSave();
    enterDreamIsland(dream, tr(`${letter.title}（${letter.author}）`, `${letter.title} (${letter.author})`));
  },
  onVisitShareCode: (code) => {
    const dream = decodeShareCode(code);
    if (!dream) {
      toolbar.toast(
        tr(
          '未能识别该分享码，请确认格式为 FD-... / MT-... 或完整分享链接',
          'Could not read that share code — paste an FD-... / MT-... code or full link.',
        ),
      );
      return false;
    }
    if (titleScreen.isVisible()) {
      titleScreen.hide();
      enterIslandFromTitle();
    }
    enterDreamIsland(dream, dream.title || tr('远方旅人的浮岛', 'A Distant Island'));
    return true;
  },
  onReturnHome: () => {
    returnHomeIsland();
  },
  onShoot: () => {
    post.render(0);
    return renderer.domElement.toDataURL('image/png');
  },
  onPhoto: (on) => {
    if (!game || !input) return;
    input.photo = on || homeBackupSave !== null;
    if (on) {
      game.select(null);
      game.setTool('select');
    } else {
      photoFrozen = false;
      if (camera.fov !== DEFAULT_FOV) {
        camera.fov = DEFAULT_FOV;
        camera.updateProjectionMatrix();
      }
      post.setTiltEnabled(false);
      if (post.tilt) {
        post.tilt.uniforms.get('focusArea')!.value = TILT_DEFAULT_FOCUS;
        post.tilt.uniforms.get('feather')!.value = TILT_DEFAULT_FEATHER;
      }
    }
  },
  onPhotoFov: (fov) => {
    camera.fov = THREE.MathUtils.clamp(fov, 22, 66);
    camera.updateProjectionMatrix();
  },
  onPhotoTilt: (strength) => {
    if (!post.tilt) return;
    // strength <= 0.02 → 关闭移轴 pass 保持全屏刀锋锐利；> 0.02 → 启用拍照移轴微缩景深
    post.setTiltEnabled(strength > 0.02);
    const fa = post.tilt.uniforms.get('focusArea');
    const fe = post.tilt.uniforms.get('feather');
    if (fa) fa.value = strength <= 0.02 ? 4.0 : 1.45 - strength * 1.05;
    if (fe) fe.value = strength <= 0.02 ? 0.01 : 0.28 + strength * 0.68;
  },
  onPhotoFreeze: (frozen) => {
    photoFrozen = frozen;
  },
  onReturnTitle: () => {
    showTitleOverlay();
  },
  quality,
  onCycleQuality: () => {
    const order: Quality[] = ['low', 'high', 'ultra'];
    const nextQ = order[(order.indexOf(quality) + 1) % order.length];
    try {
      localStorage.setItem(QUALITY_KEY, nextQ);
    } catch {
      // 忽略
    }
    if (dirty && !saveNow()) return;
    captureSlotThumb();
    const nextParams = new URLSearchParams(location.search);
    nextParams.delete('q');
    nextParams.set('skipTitle', '1');
    location.href = `${location.pathname}?${nextParams.toString()}`;
  },
  onZenMode: (on) => {
    if (!game) return;
    if (on) {
      game.select(null);
      game.setTool('select');
      toolbar.toast(tr('已进入纯净观光模式，按 H 恢复界面', 'Zen View enabled — press H to show UI'));
    }
  },
});
if (game) {
  ui.syncHeader(game.islandTitle, game.islandMotto);
  ui.syncPresetSeasonWeather(atmos.name, game.life.season, game.life.weather);
}
if (seedHandoffConflict) ui.setSaved(tr('存档已更改，新岛为预览模式', 'Save changed; new island is in preview mode'));
else if (previewOnly) ui.setSaved(tr('预览模式 · 不会覆盖存档', 'Preview mode · saves are protected'));
else if (initialSlot.kind !== 'valid' && initialSlot.kind !== 'empty') ui.setSaved(tr('存档无法读取，原始数据已保留', 'Save unavailable; original data preserved'));
else if (saved) ui.setSaved(tr(`第 ${activeSlot + 1} 卷 · 已恢复存档`, `Slot ${activeSlot + 1} · Restored`));
else ui.setSaved(tr(`第 ${activeSlot + 1} 卷 · 自动保存中`, `Slot ${activeSlot + 1} · Auto-saving`));
// 如果是刚生成的全新种子岛，立即写一份初始存档，下次刷新仍回到这座岛
if (nextSeed !== null && game) saveNow();
// 如果网址带有 #share=FD-... 或 MT-... 分享链接，自动进入梦境拜访模式（不覆盖玩家本地存档）
const urlSharedSave = readUrlShareSave();
if (urlSharedSave && game) {
  enterDreamIsland(urlSharedSave, urlSharedSave.title || tr('远方旅人的分享浮岛', 'Shared Island'));
}

// ---------------------------------------------------------------------------
// 尺寸 / 循环
// ---------------------------------------------------------------------------
function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  basePixelRatio = calcBasePixelRatio();
  renderer.setPixelRatio(basePixelRatio * dynScale);
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  post.setSize(w, h);
}
window.addEventListener('resize', resize);

const clock = new THREE.Timer();
let frames = 0;
let fpsTime = 0;
let fps = 0;

// 自适应分辨率：极高画质（ultra）始终锁死原生锐度绝不偷降分辨率；其余档位仅在严重掉帧时温和降载
let dynScale = 1;
let perfTime = 0;
let perfFrames = 0;
const adaptive = params.get('adaptive') !== '0' && quality !== 'ultra';
function adaptResolution(dt: number): void {
  if (!adaptive || document.hidden) return;
  perfTime += dt;
  perfFrames++;
  if (perfTime < 1.5) return;
  const avg = perfFrames / perfTime;
  perfTime = 0;
  perfFrames = 0;
  const minScale = quality === 'high' ? 0.84 : 0.65;
  let next = dynScale;
  if (avg < 26 && dynScale > minScale) next = Math.max(minScale, dynScale - 0.08);
  else if (avg < 36 && dynScale > minScale) next = Math.max(minScale, dynScale - 0.05);
  else if (avg > 50 && dynScale < 1) next = Math.min(1, dynScale + 0.06);
  if (next !== dynScale) {
    dynScale = next;
    renderer.setPixelRatio(basePixelRatio * dynScale);
    post.setSize(window.innerWidth, window.innerHeight);
  }
}

const lastCam = new THREE.Matrix4();
function camMoved(a: THREE.Matrix4, b: THREE.Matrix4): boolean {
  const ae = a.elements;
  const be = b.elements;
  for (let i = 0; i < 16; i++) if (Math.abs(ae[i] - be[i]) > 1e-4) return true;
  return false;
}
const Y_AXIS = new THREE.Vector3(0, 1, 0);
function frame(ts: number): void {
  requestAnimationFrame(frame);
  clock.update(ts);
  const dt = Math.min(clock.getDelta(), 0.1);
  adaptResolution(dt);
  try {
    tick(dt);
  } catch (err) {
    console.error('[MoonlightTown] frame error:', err);
  }
}

const DEFAULT_FOV = camera.fov;
let photoFrozen = false;

function tick(dt: number): void {
  const simDt = photoFrozen ? 0 : dt;
  U.uTime.value += simDt;
  atmos.update(dt);
  rig.update(dt);
  terrain.update(simDt);
  syncWorldFocus();
  // 镜头实质移动时：悬停预览才按新的视线重新落点（避免阻尼尾段每帧射线步进）
  if (camMoved(lastCam, camera.matrixWorld)) {
    lastCam.copy(camera.matrixWorld);
    input?.touchHover();
  }
  input?.update();
  sky.position.copy(camera.position);
  if (!photoFrozen) {
    for (const c of clouds.group.children) {
      c.position.applyAxisAngle(Y_AXIS, dt * 0.002 * (c.userData.drift as number));
    }
  }
  world?.update(simDt, camera, rig.target);
  game?.update(simDt, camera, window.innerWidth, window.innerHeight);
  sound.update(
    dt,
    U.uTime.value,
    U.uNight.value,
    rig.dist,
    game?.blocks.town.houses.size ?? 0,
    game?.life.weather === 'rain',
    game?.life.season ?? 'summer',
    land.water.size,
  );
  post.render(dt);
  frames++;
  fpsTime += dt;
  if (fpsTime > 1) {
    fps = Math.round(frames / fpsTime);
    frames = 0;
    fpsTime = 0;
  }
}

// 小程序 / WebView 横屏旋转初期视口尺寸可能延迟稳定，首秒内补两次校准
const syncViewportSize = () => {
  const w = Math.max(1, window.innerWidth || document.documentElement.clientWidth);
  const h = Math.max(1, window.innerHeight || document.documentElement.clientHeight);
  basePixelRatio = calcBasePixelRatio();
  renderer.setPixelRatio(basePixelRatio);
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  post.setSize(w, h);
};
setTimeout(syncViewportSize, 250);
setTimeout(syncViewportSize, 900);
window.visualViewport?.addEventListener('resize', syncViewportSize);

requestAnimationFrame((ts) => {
  clock.update(ts);
  frame(ts);
  setTimeout(() => {
    const loading = document.getElementById('loading');
    loading?.classList.add('done');
    setTimeout(() => loading?.remove(), 1400);
    if (skipTitle) {
      ui.show();
      toolbar.show();
      checkWorldCollections(false);
      setTimeout(() => {
        nameplate.refreshSnapshot(true);
        captureSlotThumb();
      }, 1200);
    } else {
      // 默认进入 Tiny Glade 式透明实景环绕封面页：实时 3D 浮岛作为动态封面巡航！
      document.body.classList.add('on-title');
      if (input) input.photo = true;
      rig.stopIntro();
      setView('hero');
      rig.autoRotate = true;
      titleScreen.show({
        islandTitle: game?.islandTitle ?? '浮岛记 · 第一座浮岛',
        islandMotto: game?.islandMotto ?? '在只属于自己的海岛上，听风看海，慢慢生活。',
        dreamTitle: urlSharedSave ? urlSharedSave.title || '远方旅人的分享浮岛' : null,
        dreamMotto: urlSharedSave ? urlSharedSave.motto || '愿路过这里的你，也能收获片刻宁静。' : null,
      });
      if (openSlotsOnStart) titleScreen.openSlots();
      ensurePrivacyConsent();
    }
  }, 350);
});

// 调试与截图辅助
(window as unknown as Record<string, unknown>).__mt = {
  setPreset: (k: string, instant = true) => atmos.set(k, instant),
  setView,
  camera,
  rig,
  game,
  input,
  world,
  terrain,
  land,
  depth,
  renderer,
  get fps() {
    return fps;
  },
  get dynScale() {
    return dynScale;
  },
  info: () => renderer.info,
  post,
  timings: TIMINGS,
  islandSeed,
  saveNow,
  clearSave,
  fingerprint: () => ({
    terrain: terrain.fingerprint(),
    grass: world?.grass.fingerprint() ?? '',
    land: land.cells.size,
    entities: game?.entities.length ?? 0,
    blocks: game?.blocks.town.stacks.size ?? 0,
    roads: game?.roads.net.cells.size ?? 0,
  }),
  /** 测试用：不依赖 requestAnimationFrame，手动推进 n 帧 */
  step: (n = 1, dt = 1 / 60) => {
    for (let i = 0; i < n; i++) tick(dt);
  },
  heightAt,
  /** 测试用：世界坐标 → 屏幕像素 */
  project: (x: number, y: number, z: number) => {
    const v = new THREE.Vector3(x, y, z).project(camera);
    return { x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight };
  },
};
