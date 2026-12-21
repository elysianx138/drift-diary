import test from 'node:test';
import assert from 'node:assert/strict';
import { SaveStorage } from '../src/game/saveStorage.ts';

function memoryStorage() {
  const entries = new Map();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
}

const parse = (raw) => {
  try {
    const data = JSON.parse(raw);
    return data?.version === 1 ? data : null;
  } catch { return null; }
};

test('unreadable and future-version saves are never overwritten or cleared', () => {
  for (const raw of ['{broken', JSON.stringify({ version: 2 })]) {
    const storage = memoryStorage();
    storage.setItem('slot', raw);
    const saves = new SaveStorage(() => storage, parse);
    assert.equal(saves.read('slot').kind, 'invalid');
    assert.equal(saves.write('slot', { version: 1 }), false);
    assert.equal(saves.clear('slot'), false);
    assert.equal(storage.getItem('slot'), raw);
  }
});

test('another tab cannot silently overwrite or delete a newer save', () => {
  const storage = memoryStorage();
  const a = new SaveStorage(() => storage, parse);
  const b = new SaveStorage(() => storage, parse);
  assert.equal(a.read('slot').kind, 'empty');
  assert.equal(b.read('slot').kind, 'empty');
  assert.equal(a.write('slot', { version: 1, houses: 2 }), true);
  assert.equal(b.read('slot').kind, 'conflict');
  assert.equal(b.write('slot', { version: 1, houses: 1 }), false);
  assert.equal(b.clear('slot'), false);
  assert.equal(JSON.parse(storage.getItem('slot')).houses, 2);
  assert.equal(a.write('slot', { version: 1, houses: 3 }), true);
});

test('failed writes remain retryable and inaccessible storage is not treated as empty', () => {
  const storage = memoryStorage();
  let blocked = true;
  const wrapper = {
    getItem: (key) => storage.getItem(key),
    removeItem: (key) => storage.removeItem(key),
    setItem: (key, value) => { if (blocked) throw new Error('quota'); storage.setItem(key, value); },
  };
  const saves = new SaveStorage(() => wrapper, parse);
  assert.equal(saves.write('slot', { version: 1 }), false);
  blocked = false;
  assert.equal(saves.write('slot', { version: 1 }), true);
  assert.equal(new SaveStorage(() => { throw new Error('denied'); }, parse).read('slot').kind, 'unavailable');
});

test('an initially unreadable slot stays protected even if storage later recovers', () => {
  const storage = memoryStorage();
  const raw = JSON.stringify({ version: 1, houses: 8 });
  storage.setItem('slot', raw);
  let denied = true;
  const saves = new SaveStorage(() => {
    if (denied) throw new Error('denied');
    return storage;
  }, parse);
  assert.equal(saves.read('slot').kind, 'unavailable');
  denied = false;
  assert.equal(saves.write('slot', { version: 1, houses: 0 }), false);
  assert.equal(storage.getItem('slot'), raw);
});

test('conflict stays sticky even if another tab later reverts the raw value', () => {
  const storage = memoryStorage();
  const initial = JSON.stringify({ version: 1, houses: 1 });
  const other = JSON.stringify({ version: 1, houses: 4 });
  storage.setItem('slot', initial);
  const a = new SaveStorage(() => storage, parse);
  assert.equal(a.read('slot').kind, 'valid');
  assert.equal(a.notifyExternalChange('slot', other), true);
  assert.equal(a.read('slot').kind, 'conflict');
  assert.equal(a.write('slot', { version: 1, houses: 2 }), false);
  assert.equal(a.clear('slot'), false);
  assert.equal(storage.getItem('slot'), initial);
});

test('external deletion observed through storage event blocks subsequent writes', () => {
  const storage = memoryStorage();
  storage.setItem('slot', JSON.stringify({ version: 1, houses: 3 }));
  const a = new SaveStorage(() => storage, parse);
  assert.equal(a.read('slot').kind, 'valid');
  storage.removeItem('slot');
  assert.equal(a.notifyExternalChange('slot', null), true);
  assert.equal(a.read('slot').kind, 'conflict');
  assert.equal(a.write('slot', { version: 1, houses: 9 }), false);
  assert.equal(storage.getItem('slot'), null);
});
