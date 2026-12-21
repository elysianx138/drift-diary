import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as THREE from 'three';

const vite = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { GRID, land } = await vite.ssrLoadModule('/src/world/land.ts');
const { LandSystem } = await vite.ssrLoadModule('/src/game/land.ts');
const noop = () => {};
const ground = { commit: noop, flush: noop, extraFlowers: [] };
const world = { grass: { invalidate: noop }, rocks: { removeOwner: noop }, planter: { woodLayer: { removeOwner: noop }, leafLayer: { removeOwner: noop } } };
const cmds = [];
const base = { scene: new THREE.Scene(), ground, entities: () => [], attach: noop, detach: noop, hasHouse: () => false, pushCmd: (cmd) => cmds.push(cmd), toast: noop, camDist: () => 20 };
const terrain = new LandSystem({ ...base, terrain: {}, world, sweepRoads: () => [], restoreRoads: noop, occupied: () => false, onChanged: noop });
const cell = (x) => GRID.at(x, 0);
const point = (v) => { const c = GRID.cell(v); return new THREE.Vector3(c.x, 0, c.z); };

test('erasing and undoing terrain restores water, meadow and land properties on every redo', () => {
  const a = cell(20), b = cell(30); land.set([a,b]);
  land.setProps([[a, 2]], [[a, 'sand']]); land.setWater([[a, 'canal']]); land.setMeadow([[b, 'sunflower']]);
  assert.equal(terrain.debugCells([a,b], true, false), true);
  assert.equal(land.has(a), false); assert.equal(land.has(b), false);
  const cmd = cmds.pop();
  for (let i = 0; i < 2; i++) {
    cmd.undo();
    assert.equal(land.waterOf(a), 'canal'); assert.equal(land.elevOf(a), 2); assert.equal(land.surfaceOf(a), 'sand');
    assert.equal(land.meadowOf(b), 'sunflower');
    cmd.do(); assert.equal(land.waterOf(a), null); assert.equal(land.meadowOf(b), null);
  }
});

test('interactive terrain stroke cancellation restores erased meadow', () => {
  const v = cell(40); land.set([v]); land.setMeadow([[v, 'tulip']]);
  terrain.begin(point(v), true);
  assert.equal(land.has(v), false);
  terrain.end(true);
  assert.equal(land.has(v), true); assert.equal(land.meadowOf(v), 'tulip'); assert.equal(cmds.length, 0);
});
