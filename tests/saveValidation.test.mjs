import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { GRID } = await vite.ssrLoadModule('/src/world/land.ts');
const { parseSave } = await vite.ssrLoadModule('/src/game/saveValidation.ts');
const { SaveStorage } = await vite.ssrLoadModule('/src/game/saveStorage.ts');
const realCell = GRID.at(0, 0);
const realOther = GRID.at(10, 0);

const legacy = {
  version: 1, islandSeed: 2025, landAdd: [realCell], landRemove: [],
  blocks: [[realCell, [0, 2]]], roads: [[realCell, 'dirt']],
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
    { blocks: [null] }, { blocks: [[realCell, null]] }, { blocks: [[realCell, [99]]] },
    { roads: [[realCell, null]] }, { entities: [null] }, { entities: [{ kind: 'tree', x: 'bad', z: 1 }] },
    { landAdd: [null] }, { landWater: [[realCell, 'unknown']] }, { landElev: [null] },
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
  const save = { ...legacy, landElev: [[realCell, 2]], landSurf: [[realCell, 'sand']],
    landWater: [[realCell, 'canal']], landMeadow: [[realOther, 'sunflower']] };
  const parsed = parseSave(JSON.stringify(save));
  assert.ok(parsed);
  for (const field of ['landElev', 'landSurf', 'landWater', 'landMeadow']) {
    assert.deepEqual(parsed[field], save[field]);
  }
});

test('structurally invalid vertex encodings are preserved as invalid', () => {
  const pack = (kind, q, r, sub) => ((kind * 65536 + q + 32768) * 65536 + r + 32768) * 4 + sub;
  for (const value of [pack(0, 0, 0, 1), pack(1, 0, 0, 3), pack(2, 0, 0, 2)]) {
    assert.equal(parseSave(JSON.stringify({ ...legacy, landAdd: [value] })), null, String(value));
  }
});

test('real grid IDs of all vertex kinds remain readable', () => {
  const sample = GRID.inRect(-35, -35, 35, 35);
  const kinds = new Set(sample.map((id) => Math.floor(id / (4 * 65536 * 65536))));
  assert.deepEqual([...kinds].sort(), [0, 1, 2]);
  assert.ok(parseSave(JSON.stringify({ ...legacy, landAdd: sample })));
  // A real vertex near the encoding edge must not be rejected by an arbitrary distance limit.
  assert.ok(parseSave(JSON.stringify({ ...legacy, landAdd: [34343092221] })));
});
