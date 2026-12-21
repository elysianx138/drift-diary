import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSave } from '../src/game/saveValidation.ts';
import { SaveStorage } from '../src/game/saveStorage.ts';

const legacy = {
  version: 1, islandSeed: 2025, landAdd: [100], landRemove: [],
  blocks: [[100, [0, 2]]], roads: [[100, 'dirt']],
  entities: [{ kind: 'tree', x: 2, z: -5, rot: 0, seed: 1, variant: 0 }],
};

test('old version-one saves remain readable without newer optional fields', () => {
  const parsed = parseSave(JSON.stringify(legacy));
  assert.ok(parsed);
  assert.equal(parsed.preset, 'afternoon');
  assert.deepEqual(parsed.blocks, legacy.blocks);
  assert.deepEqual(parsed.entities, legacy.entities);
});

test('malformed nested structures remain untouched and cannot be overwritten', () => {
  const broken = [
    { blocks: [null] }, { blocks: [[100, null]] }, { blocks: [[100, [99]]] },
    { roads: [[100, null]] }, { entities: [null] }, { entities: [{ kind: 'tree', x: 'bad', z: 1 }] },
    { landAdd: [null] }, { landWater: [[100, 'unknown']] }, { landElev: [null] },
    { landMeadow: 'bad' }, { landSurf: [[-1, 'sand']] },
  ];
  for (const patch of broken) {
    const raw = JSON.stringify({ ...legacy, ...patch });
    let stored = raw;
    const storage = {
      getItem: () => stored,
      setItem: (_key, value) => { stored = value; },
      removeItem: () => { stored = null; },
    };
    const saves = new SaveStorage(() => storage, parseSave);
    assert.equal(saves.read('slot').kind, 'invalid', raw);
    assert.equal(saves.write('slot', legacy), false, raw);
    assert.equal(saves.clear('slot'), false, raw);
    assert.equal(stored, raw);
  }
});

test('current optional terrain features are retained', () => {
  const save = { ...legacy, landElev: [[100, 2]], landSurf: [[100, 'sand']],
    landWater: [[100, 'canal']], landMeadow: [[101, 'sunflower']] };
  const parsed = parseSave(JSON.stringify(save));
  assert.ok(parsed);
  for (const field of ['landElev', 'landSurf', 'landWater', 'landMeadow']) {
    assert.deepEqual(parsed[field], save[field]);
  }
});
