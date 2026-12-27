import test from 'node:test';
import assert from 'node:assert/strict';
import { createEventBus } from '../src/core/events.ts';
import {
  UNLOCKED_SKINS_KEY,
  readUnlockedSkins,
  saveUnlockedSkins,
} from '../src/game/nameplateSkins.ts';

test('EventBus delivers typed payloads, supports once/off/unsubscribe, and handles unsubscribe during dispatch', () => {
  const bus = createEventBus();
  const seen = [];

  const unsub1 = bus.on('ping', (n) => {
    seen.push(`a:${n}`);
    unsub1();
  });
  bus.on('ping', (n) => {
    seen.push(`b:${n}`);
  });
  bus.once('ping', (n) => {
    seen.push(`once:${n}`);
  });

  assert.equal(bus.listenerCount('ping'), 3);
  bus.emit('ping', 1);
  assert.deepEqual(seen, ['a:1', 'b:1', 'once:1']);
  assert.equal(bus.listenerCount('ping'), 1);

  bus.emit('ping', 2);
  assert.deepEqual(seen, ['a:1', 'b:1', 'once:1', 'b:2']);

  bus.clear();
  assert.equal(bus.listenerCount('ping'), 0);
});

test('nameplateSkins persists and reads unlocked skin IDs cleanly without DOM', () => {
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      store.set(k, String(v));
    },
  };

  assert.equal(readUnlockedSkins(mockStorage).size, 0);

  saveUnlockedSkins(new Set(['event_snow', 'event_star']), mockStorage);
  assert.ok(store.has(UNLOCKED_SKINS_KEY));

  const loaded = readUnlockedSkins(mockStorage);
  assert.equal(loaded.has('event_snow'), true);
  assert.equal(loaded.has('event_star'), true);
  assert.equal(loaded.size, 2);

  // Corrupt JSON fails gracefully to empty set
  mockStorage.setItem(UNLOCKED_SKINS_KEY, '{not-json');
  assert.equal(readUnlockedSkins(mockStorage).size, 0);
});
