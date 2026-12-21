import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { BACKUP_FORMAT, BACKUP_VERSION, exportBackup, restoreBackup, validateBackup } = await vite.ssrLoadModule('/src/game/backup.ts');

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key: (i) => Array.from(map.keys())[i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
    snapshot: () => Object.fromEntries(map.entries()),
  };
}

function validSave(seed = 1001, title = 'My Island') {
  return JSON.stringify({
    version: 1,
    islandSeed: seed,
    preset: 'afternoon',
    title,
    landAdd: [],
    landRemove: [],
    blocks: [],
    roads: [],
    entities: [],
  });
}

test('exportBackup includes all game keys and skips unrelated keys', () => {
  const storage = memoryStorage({
    'moonlight-town:save:v1': validSave(1001, 'Home'),
    'moonlight-town:keepsakes:v1': JSON.stringify({ gifts: ['bell'] }),
    'drift-diary:cat-travel:v1': JSON.stringify({ entries: [] }),
    'drift-diary:lang:v1': 'zh',
    'other-app:token': 'secret',
  });
  const backup = exportBackup(storage, Date.UTC(2026, 11, 21, 12, 0, 0));
  assert.equal(backup.format, BACKUP_FORMAT);
  assert.equal(backup.version, BACKUP_VERSION);
  assert.equal(backup.exportedAt, '2026-12-21T12:00:00.000Z');
  assert.equal('other-app:token' in backup.entries, false);
  assert.equal(Object.keys(backup.entries).length, 4);
});

test('validateBackup rejects malformed files and corrupted slot saves', () => {
  assert.equal(validateBackup('{broken').ok, false);
  assert.equal(validateBackup(JSON.stringify({ format: 'wrong', version: 1, exportedAt: '', entries: {} })).ok, false);
  assert.equal(validateBackup(JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-21T00:00:00.000Z',
    entries: { 'evil-key': '1' },
  })).ok, false);
  assert.equal(validateBackup(JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-21T00:00:00.000Z',
    entries: { 'moonlight-town:save:v1': '{corrupt' },
  })).ok, false);
  assert.equal(validateBackup(JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-21T00:00:00.000Z',
    entries: { 'moonlight-town:active-slot:v1': '9' },
  })).ok, false);
  const emptyRes = validateBackup(JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-21T00:00:00.000Z',
    entries: {},
  }));
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.error, 'empty-backup');
});

test('failed validation leaves existing local data completely untouched', () => {
  const original = validSave(1001, 'Keep Me');
  const storage = memoryStorage({
    'moonlight-town:save:v1': original,
    'moonlight-town:keepsakes:v1': JSON.stringify({ gifts: ['shell'] }),
  });
  const res = restoreBackup(storage, JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-21T00:00:00.000Z',
    entries: { 'moonlight-town:save:v1': JSON.stringify({ version: 99 }) },
  }));
  assert.equal(res.ok, false);
  assert.equal(storage.getItem('moonlight-town:save:v1'), original);
  assert.equal(storage.getItem('moonlight-town:keepsakes:v1'), JSON.stringify({ gifts: ['shell'] }));
});

test('mid-restore write failure rolls back every modified key', () => {
  const originalSave = validSave(1001, 'Original');
  const originalMeta = JSON.stringify({ '0': { title: 'Original' } });
  const backing = memoryStorage({
    'moonlight-town:save:v1': originalSave,
    'moonlight-town:slot-meta:v1': originalMeta,
  });
  let writes = 0;
  const flakyStorage = {
    get length() { return backing.length; },
    key: (i) => backing.key(i),
    getItem: (k) => backing.getItem(k),
    removeItem: (k) => backing.removeItem(k),
    setItem: (k, v) => {
      writes++;
      if (writes === 2) throw new Error('QuotaExceededError');
      backing.setItem(k, v);
    },
  };
  const backupRaw = JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-21T00:00:00.000Z',
    entries: {
      'moonlight-town:save:v1': validSave(2002, 'New'),
      'moonlight-town:slot-meta:v1': JSON.stringify({ '0': { title: 'New' } }),
      'drift-diary:lang:v1': 'en',
    },
  });
  const res = restoreBackup(flakyStorage, backupRaw);
  assert.equal(res.ok, false);
  assert.equal(res.error, 'write-failed');
  assert.equal(backing.getItem('moonlight-town:save:v1'), originalSave);
  assert.equal(backing.getItem('moonlight-town:slot-meta:v1'), originalMeta);
  assert.equal(backing.getItem('drift-diary:lang:v1'), null);
});

test('valid restore replaces game keys and removes stale ones while preserving unrelated keys', () => {
  const target = memoryStorage({
    'moonlight-town:save:v1': validSave(1001, 'Old'),
    'moonlight-town:save:slot2:v1': validSave(1002, 'Stale Slot'),
    'other-app:pref': 'stay',
  });
  const raw = JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-21T12:00:00.000Z',
    entries: {
      'moonlight-town:save:v1': validSave(3003, 'Restored'),
      'moonlight-town:keepsakes:v1': JSON.stringify({ gifts: ['lantern'] }),
    },
  });
  const res = restoreBackup(target, raw);
  assert.equal(res.ok, true);
  assert.equal(res.count, 2);
  assert.equal(target.getItem('moonlight-town:save:v1'), validSave(3003, 'Restored'));
  assert.equal(target.getItem('moonlight-town:save:slot2:v1'), null);
  assert.equal(target.getItem('moonlight-town:keepsakes:v1'), JSON.stringify({ gifts: ['lantern'] }));
  assert.equal(target.getItem('other-app:pref'), 'stay');
});
