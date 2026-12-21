import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as THREE from 'three';

const vite = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { GRID, land } = await vite.ssrLoadModule('/src/world/land.ts');
const { WaterBrushSystem } = await vite.ssrLoadModule('/src/game/waterbrush.ts');
const { FlowerBrushSystem } = await vite.ssrLoadModule('/src/game/flowerbrush.ts');
const { ForestBrushSystem } = await vite.ssrLoadModule('/src/game/forestbrush.ts');
const { Input } = await vite.ssrLoadModule('/src/game/input.ts');
const noop = () => {};
const ground = { commit: noop, flush: noop, extraFlowers: [] };
const cmds = [];
const base = { scene: new THREE.Scene(), ground, entities: () => [], attach: noop, detach: noop, hasHouse: () => false, pushCmd: (cmd) => cmds.push(cmd), toast: noop, camDist: () => 20 };
const water = new WaterBrushSystem({ ...base, onWaterChanged: noop });
const flower = new FlowerBrushSystem({ ...base, onMeadowChanged: noop });
const cell = (x) => GRID.at(x, 0);
const point = (v) => { const c = GRID.cell(v); return new THREE.Vector3(c.x, 0, c.z); };

test('water undo and cancelled stroke restore the covered meadow', () => {
  const v = cell(0); land.set([v]); land.setMeadow([[v, 'lavender']]);
  water.begin(point(v), false);
  assert.equal(land.waterOf(v), 'lake'); assert.equal(land.meadowOf(v), null);
  water.end(true);
  assert.equal(land.waterOf(v), null); assert.equal(land.meadowOf(v), 'lavender'); assert.equal(cmds.length, 0);
  water.begin(point(v), false); water.end();
  const cmd = cmds.pop(); cmd.undo();
  assert.equal(land.waterOf(v), null); assert.equal(land.meadowOf(v), 'lavender');
  cmd.do(); assert.equal(land.waterOf(v), 'lake'); assert.equal(land.meadowOf(v), null);
  cmd.undo(); assert.equal(land.meadowOf(v), 'lavender');
});

test('cancelling flower and forest strokes restores their prior state without history', () => {
  const v = cell(10); land.set([v]); land.setMeadow([[v, 'daisy']]);
  flower.begin(point(v), false); assert.equal(land.meadowOf(v), 'lavender');
  flower.end(true); assert.equal(land.meadowOf(v), 'daisy'); assert.equal(cmds.length, 0);
  const removed = { attached: false }; let attached = 0;
  const forest = new ForestBrushSystem({ ...base, attach: () => { attached++; }, onChanged: noop });
  forest.stroke = { added: [], removed: [removed], erase: true, seen: new Set(), warned: false };
  forest.end(true); assert.equal(attached, 1); assert.equal(cmds.length, 0);
});

test('open modal blocks global game shortcuts; closing it restores them', () => {
  class Element extends EventTarget { constructor() { super(); this.style = {}; } closest() { return null; } }
  globalThis.HTMLElement = Element;
  const win = new EventTarget(); const doc = new EventTarget();
  let open = true; doc.querySelectorAll = () => open ? [{ getClientRects: () => [1] }] : [];
  globalThis.window = win; globalThis.document = doc;
  const dom = new Element(); let deleted = 0;
  new Input({ deleteEntity: () => deleted++ }, {}, dom, {}, noop);
  const key = () => { const e = new Event('keydown'); Object.defineProperties(e, { key: { value: 'Delete' }, code: { value: 'Delete' }, ctrlKey: { value: false }, metaKey: { value: false } }); win.dispatchEvent(e); };
  key(); assert.equal(deleted, 0);
  open = false; key(); assert.equal(deleted, 1);
  delete globalThis.window; delete globalThis.document; delete globalThis.HTMLElement;
});

test('pointer cancellation and a second touch cancel active brush strokes', () => {
  class Element extends EventTarget { constructor() { super(); this.style = {}; } closest() { return null; } releasePointerCapture() {} }
  globalThis.HTMLElement = Element;
  const win = new EventTarget(); const doc = new EventTarget(); globalThis.window = win; globalThis.document = doc;
  const dom = new Element(); const calls = [];
  const game = { endWater: (cancel) => calls.push(['water', cancel]), endFlowerBrush: (cancel) => calls.push(['flower', cancel]), endForestBrush: (cancel) => calls.push(['forest', cancel]) };
  const input = new Input(game, { stopIntro: noop }, dom, {}, noop);
  for (const mode of ['water','flower','forest']) {
    input.press = { id: 1, mode, t0: 0 };
    input.onUp({ pointerType: 'touch', pointerId: 1, type: 'pointercancel' });
  }
  assert.deepEqual(calls, [['water', true], ['flower', true], ['forest', true]]);
  input.press = { id: 1, mode: 'water' };
  input.touches.set(1, { x: 10, y: 10 });
  input.clearHover = noop;
  input.onDown({ pointerType: 'touch', pointerId: 2, clientX: 20, clientY: 20 });
  assert.deepEqual(calls.at(-1), ['water', true]);
  delete globalThis.window; delete globalThis.document; delete globalThis.HTMLElement;
});
