import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Rng } from './core/rng';
import { P } from './core/palette';
import { U } from './render/materials';
import { Kit } from './build/kit';
import {
  dutchWindmill,
  chinesePagoda,
  starlightObservatory,
  firstSnowChristmasTree,
  starryMoonTree,
} from './build/landmarks';
import {
  moonFlowerLamp,
  strawberryPicnic,
  campfireTent,
  flowerSwing,
  wishingFountain,
  fairyCarousel,
  macaronBalloon,
  buildSwanBoatMesh,
  beachLoungerSet,
  vendingMachine,
  seasideStationShelter,
  emaWishRack,
  ferrisWheel,
} from './build/cozy';
import { bench, bistroTable, parasol, lampPost, busStopSign, roadPlanter, crate } from './build/props';
import { pottedPlant, wallLantern } from './build/parts';

interface ShowroomItem {
  id: string;
  name: string;
  cat: 'landmark' | 'prop' | 'street' | 'part';
  catLabel: string;
  file: string;
  fn: string;
  build: () => THREE.Object3D;
}

const wrapKit = (name: string, fn: (kit: Kit, rng: Rng) => void) => () => {
  const kit = new Kit();
  fn(kit, new Rng(202611));
  return kit.build(name);
};

const ITEMS: ShowroomItem[] = [
  // 地标奇观
  { id: 'dutch-windmill', name: '荷兰大风车', cat: 'landmark', catLabel: '地标', file: 'build/landmarks.ts', fn: 'dutchWindmill', build: wrapKit('windmill', (k, r) => { dutchWindmill(k, r); }) },
  { id: 'chinese-pagoda', name: '中式飞檐古塔', cat: 'landmark', catLabel: '地标', file: 'build/landmarks.ts', fn: 'chinesePagoda', build: wrapKit('pagoda', (k, r) => { chinesePagoda(k, r); }) },
  { id: 'starlight-observatory', name: '星海天文台', cat: 'landmark', catLabel: '地标', file: 'build/landmarks.ts', fn: 'starlightObservatory', build: wrapKit('observatory', (k, r) => { starlightObservatory(k, r); }) },
  { id: 'christmas-tree', name: '初雪星愿圣诞树', cat: 'landmark', catLabel: '地标', file: 'build/landmarks.ts', fn: 'firstSnowChristmasTree', build: wrapKit('xmas', (k, r) => { firstSnowChristmasTree(k, r); }) },
  { id: 'starry-moon-tree', name: '星海月光神树', cat: 'landmark', catLabel: '地标', file: 'build/landmarks.ts', fn: 'starryMoonTree', build: wrapKit('moontree', (k, r) => { starryMoonTree(k, r); }) },

  // 游乐与生活小品
  { id: 'ferris-wheel', name: '海边摩天轮', cat: 'prop', catLabel: '游乐小品', file: 'build/cozy.ts', fn: 'ferrisWheel', build: wrapKit('ferris', (k, r) => { ferrisWheel(k, r); }) },
  { id: 'fairy-carousel', name: '童话旋转木马', cat: 'prop', catLabel: '游乐小品', file: 'build/cozy.ts', fn: 'fairyCarousel', build: wrapKit('carousel', (k, r) => { fairyCarousel(k, r); }) },
  { id: 'macaron-balloon', name: '马卡龙热气球', cat: 'prop', catLabel: '游乐小品', file: 'build/cozy.ts', fn: 'macaronBalloon', build: wrapKit('balloon', (k, r) => { macaronBalloon(k, r); }) },
  { id: 'flower-swing', name: '花藤秋千', cat: 'prop', catLabel: '游乐小品', file: 'build/cozy.ts', fn: 'flowerSwing', build: wrapKit('swing', (k, r) => { flowerSwing(k, r); }) },
  { id: 'wishing-fountain', name: '许愿喷泉', cat: 'prop', catLabel: '游乐小品', file: 'build/cozy.ts', fn: 'wishingFountain', build: wrapKit('fountain', (k, r) => { wishingFountain(k, r); }) },
  { id: 'beach-lounger', name: '沙滩遮阳伞与躺椅', cat: 'prop', catLabel: '游乐小品', file: 'build/cozy.ts', fn: 'beachLoungerSet', build: wrapKit('beach', (k, r) => { beachLoungerSet(k, r); }) },
  { id: 'seaside-station', name: '海边候车亭', cat: 'prop', catLabel: '游乐小品', file: 'build/cozy.ts', fn: 'seasideStationShelter', build: wrapKit('station', (k, r) => { seasideStationShelter(k, r); }) },
  { id: 'vending-machine', name: '复古贩卖机', cat: 'prop', catLabel: '游乐小品', file: 'build/cozy.ts', fn: 'vendingMachine', build: wrapKit('vending', (k, r) => { vendingMachine(k, r); }) },
  { id: 'ema-rack', name: '祈愿绘马架', cat: 'prop', catLabel: '游乐小品', file: 'build/cozy.ts', fn: 'emaWishRack', build: wrapKit('ema', (k, r) => { emaWishRack(k, r); }) },
  { id: 'campfire-tent', name: '露营帐篷与篝火', cat: 'prop', catLabel: '游乐小品', file: 'build/cozy.ts', fn: 'campfireTent', build: wrapKit('camp', (k, r) => { campfireTent(k, r); }) },
  { id: 'strawberry-picnic', name: '草莓野餐垫', cat: 'prop', catLabel: '游乐小品', file: 'build/cozy.ts', fn: 'strawberryPicnic', build: wrapKit('picnic', (k, r) => { strawberryPicnic(k, r); }) },
  { id: 'moon-lamp', name: '月光花灯', cat: 'prop', catLabel: '游乐小品', file: 'build/cozy.ts', fn: 'moonFlowerLamp', build: wrapKit('moonlamp', (k, r) => { moonFlowerLamp(k, r); }) },
  { id: 'swan-boat', name: '白天鹅游船', cat: 'prop', catLabel: '游乐小品', file: 'build/cozy.ts', fn: 'buildSwanBoatMesh', build: () => buildSwanBoatMesh(new Rng(202611)) },

  // 街景家具
  { id: 'bench', name: '海边木长椅', cat: 'street', catLabel: '街景', file: 'build/props.ts', fn: 'bench', build: wrapKit('bench', (k, r) => { bench(k, r, 0, 0, 0, 0, 1.6); }) },
  { id: 'bistro-parasol', name: '露天咖啡桌与阳伞', cat: 'street', catLabel: '街景', file: 'build/props.ts', fn: 'bistroTable + parasol', build: wrapKit('bistro', (k, r) => { bistroTable(k, r, 0, 0, 0); parasol(k, r, 0, 0, 0); }) },
  { id: 'lamp-post', name: '复古街灯', cat: 'street', catLabel: '街景', file: 'build/props.ts', fn: 'lampPost', build: wrapKit('lamp', (k, r) => { lampPost(k, r, 0, 0, 0, 2.5); }) },
  { id: 'bus-stop', name: '海风站牌与花槽', cat: 'street', catLabel: '街景', file: 'build/props.ts', fn: 'busStopSign + roadPlanter', build: wrapKit('bus', (k, r) => { busStopSign(k, r, -0.5, 0, 0, 0); roadPlanter(k, r, 0.7, 0, 0, 0); }) },

  // 建筑门前花艺与小品组合示范
  {
    id: 'arch-corner',
    name: '店门花盆 · 黑板牌 · 木箱与壁灯',
    cat: 'part',
    catLabel: '建筑',
    file: 'build/parts.ts + build/props.ts',
    fn: 'pottedPlant + wallLantern + chalkboard + crate',
    build: wrapKit('arch-corner', (k, r) => {
      pottedPlant(k, r, -0.9, 0, 0.4, 1.15, [P.flowerRose, P.flowerYellow]);
      pottedPlant(k, r, 0.9, 0, 0.4, 1.05, [P.flowerPink, P.flowerWhite]);
      crate(k, r, -0.4, 0, -0.45, 0.25);
      wallLantern(k, 0, 1.5, -0.2, 0);
    }),
  },
];

// --- Three.js Stage ---
const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#dcebf2');

const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.autoRotate = true;
controls.autoRotateSpeed = 1.6;

const sun = new THREE.DirectionalLight('#fff0d8', 2.6);
sun.position.set(10, 16, 11);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 50;
sun.shadow.camera.left = sun.shadow.camera.bottom = -12;
sun.shadow.camera.right = sun.shadow.camera.top = 12;
scene.add(sun);

const hemi = new THREE.HemisphereLight('#d2e6ff', '#d7cba6', 1.25);
scene.add(hemi);

// Cozy circular grass/sand pedestal
const pedestal = new THREE.Group();
const grassTop = new THREE.Mesh(
  new THREE.CylinderGeometry(5.2, 5.4, 0.36, 48),
  new THREE.MeshStandardMaterial({ color: '#8ab864', roughness: 0.9 }),
);
grassTop.position.y = -0.18;
grassTop.receiveShadow = true;
const sandRim = new THREE.Mesh(
  new THREE.CylinderGeometry(5.5, 5.7, 0.22, 48),
  new THREE.MeshStandardMaterial({ color: '#edd9b0', roughness: 0.92 }),
);
sandRim.position.y = -0.34;
sandRim.receiveShadow = true;
pedestal.add(grassTop, sandRim);
scene.add(pedestal);

let currentRoot: THREE.Object3D | null = null;
let currentItem: ShowroomItem = ITEMS[0];
let wireframe = false;
let moodIdx = 0;

const MOODS = [
  { label: '午后暖阳', bg: '#dcebf2', sun: '#fff0d8', sunInt: 2.6, hemiSky: '#d2e6ff', hemiInt: 1.25, night: 0 },
  { label: '柔金黄昏', bg: '#f5ccb0', sun: '#ffb978', sunInt: 2.5, hemiSky: '#c9c6ec', hemiInt: 1.05, night: 0.25 },
  { label: '星夜暖灯', bg: '#1e2842', sun: '#7d9bd6', sunInt: 0.8, hemiSky: '#3b4e7a', hemiInt: 0.55, night: 1 },
];

function applyMood() {
  const m = MOODS[moodIdx];
  scene.background = new THREE.Color(m.bg);
  sun.color.set(m.sun);
  sun.intensity = m.sunInt;
  hemi.color.set(m.hemiSky);
  hemi.intensity = m.hemiInt;
  U.uNight.value = m.night;
  (document.getElementById('btn-mood') as HTMLElement).textContent = m.label;
}

function showItem(item: ShowroomItem) {
  currentItem = item;
  if (currentRoot) {
    scene.remove(currentRoot);
    currentRoot = null;
  }
  const obj = item.build();
  let tris = 0;
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      const g = mesh.geometry;
      const count = g.index ? g.index.count / 3 : (g.attributes.position?.count ?? 0) / 3;
      const inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).count : 1;
      tris += Math.round(count * inst);
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m) => {
        if ('wireframe' in m) (m as THREE.MeshStandardMaterial).wireframe = wireframe;
      });
    }
  });
  scene.add(obj);
  currentRoot = obj;

  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(1.2, box.getBoundingSphere(new THREE.Sphere()).radius);
  const scalePed = Math.max(0.6, Math.min(2.2, (Math.max(size.x, size.z) * 0.72) / 5.2));
  pedestal.scale.set(scalePed, 1, scalePed);

  controls.target.set(center.x, center.y, center.z);
  camera.position.set(center.x + radius * 1.9, center.y + radius * 1.15, center.z + radius * 2.1);
  controls.update();

  (document.getElementById('cur-name') as HTMLElement).textContent = item.name;
  (document.getElementById('cur-path') as HTMLElement).textContent = `  ${item.file} · ${item.fn}`;
  (document.getElementById('cur-stats') as HTMLElement).textContent =
    `${tris.toLocaleString()} 三角面 · 尺寸 ${size.x.toFixed(1)}×${size.y.toFixed(1)}×${size.z.toFixed(1)}m`;

  document.querySelectorAll('.item').forEach((el) => {
    el.classList.toggle('active', (el as HTMLElement).dataset.id === item.id);
  });
}

// --- Sidebar UI ---
const CATS = [
  { id: 'all', label: '全部' },
  { id: 'landmark', label: '地标' },
  { id: 'prop', label: '游乐小品' },
  { id: 'street', label: '街景' },
  { id: 'part', label: '建筑' },
];
let activeCat = 'all';
const qInput = document.getElementById('q') as HTMLInputElement;
const catsEl = document.getElementById('cats')!;
const listEl = document.getElementById('list')!;

function renderList() {
  const q = qInput.value.trim().toLowerCase();
  const filtered = ITEMS.filter((it) => {
    if (activeCat !== 'all' && it.cat !== activeCat) return false;
    if (q && !`${it.name} ${it.fn} ${it.file} ${it.catLabel}`.toLowerCase().includes(q)) return false;
    return true;
  });
  listEl.innerHTML = filtered
    .map(
      (it) => `<button class="item ${it.id === currentItem.id ? 'active' : ''}" data-id="${it.id}" type="button">
        <div class="it-top"><span class="it-name">${it.name}</span><span class="it-tag">${it.catLabel}</span></div>
        <div class="it-fn">${it.fn}</div>
      </button>`,
    )
    .join('');
  listEl.querySelectorAll<HTMLButtonElement>('.item').forEach((b) => {
    b.addEventListener('click', () => {
      const found = ITEMS.find((x) => x.id === b.dataset.id);
      if (found) showItem(found);
    });
  });
}

catsEl.innerHTML = CATS.map(
  (c) => `<button class="cat-btn ${c.id === 'all' ? 'active' : ''}" data-c="${c.id}" type="button">${c.label}</button>`,
).join('');
catsEl.querySelectorAll<HTMLButtonElement>('.cat-btn').forEach((b) => {
  b.addEventListener('click', () => {
    activeCat = b.dataset.c || 'all';
    catsEl.querySelectorAll('.cat-btn').forEach((x) => x.classList.toggle('active', x === b));
    renderList();
  });
});
qInput.addEventListener('input', renderList);

document.getElementById('btn-mood')!.addEventListener('click', () => {
  moodIdx = (moodIdx + 1) % MOODS.length;
  applyMood();
});
document.getElementById('btn-spin')!.addEventListener('click', (e) => {
  controls.autoRotate = !controls.autoRotate;
  (e.currentTarget as HTMLElement).classList.toggle('on', controls.autoRotate);
});
document.getElementById('btn-wire')!.addEventListener('click', (e) => {
  wireframe = !wireframe;
  (e.currentTarget as HTMLElement).classList.toggle('on', wireframe);
  showItem(currentItem);
});
document.getElementById('btn-copy')!.addEventListener('click', async (e) => {
  const btn = e.currentTarget as HTMLElement;
  await navigator.clipboard?.writeText(`${currentItem.file} -> ${currentItem.fn}`).catch(() => {});
  btn.textContent = '已复制 ✓';
  setTimeout(() => (btn.textContent = '复制函数路径'), 1200);
});

function resize() {
  const w = canvas.parentElement!.clientWidth;
  const h = canvas.parentElement!.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();
renderList();
applyMood();
showItem(ITEMS[0]);

const clock = new THREE.Clock();
(function loop() {
  requestAnimationFrame(loop);
  U.uTime.value += clock.getDelta();
  controls.update();
  renderer.render(scene, camera);
})();
