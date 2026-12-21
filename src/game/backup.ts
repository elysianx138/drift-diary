import { parseSave } from './saveValidation';

export const BACKUP_FORMAT = 'drift-diary-backup';
export const BACKUP_VERSION = 1;
export const BACKUP_PREFIXES = ['moonlight-town:', 'drift-diary:'] as const;

const SLOT_SAVE_KEYS = new Set([
  'moonlight-town:save:v1',
  'moonlight-town:save:slot2:v1',
  'moonlight-town:save:slot3:v1',
]);

const JSON_OBJECT_KEYS = new Set([
  'moonlight-town:slot-meta:v1',
  'moonlight-town:keepsakes:v1',
  'drift-diary:cat-travel:v1',
  'moonlight-town:nameplate:v2',
]);

const JSON_ARRAY_KEYS = new Set([
  'moonlight-town:unlocked-skins:v1',
]);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  entries: Record<string, string>;
}

export type BackupValidationResult =
  | { ok: true; data: BackupFile }
  | { ok: false; error: string };

export type BackupRestoreResult =
  | { ok: true; count: number; exportedAt: string }
  | { ok: false; error: string };

export function isGameStorageKey(key: string): boolean {
  if (!key || FORBIDDEN_KEYS.has(key)) return false;
  return BACKUP_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function collectGameEntries(storage: StorageLike): Record<string, string> {
  const entries: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key || !isGameStorageKey(key)) continue;
    const value = storage.getItem(key);
    if (typeof value === 'string') entries[key] = value;
  }
  return entries;
}

/** Export all game-related localStorage entries into a portable JSON payload. */
export function exportBackup(storage: StorageLike, now = Date.now()): BackupFile {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    entries: collectGameEntries(storage),
  };
}

/** Validate a backup JSON string before modifying any localStorage entry. */
export function validateBackup(raw: string): BackupValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'invalid-json' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'invalid-format' };
  }
  const obj = parsed as Partial<BackupFile>;
  if (obj.format !== BACKUP_FORMAT || obj.version !== BACKUP_VERSION) {
    return { ok: false, error: 'unsupported-version' };
  }
  if (typeof obj.exportedAt !== 'string' || !obj.entries || typeof obj.entries !== 'object' || Array.isArray(obj.entries)) {
    return { ok: false, error: 'invalid-entries' };
  }
  const rawEntries = Object.entries(obj.entries);
  if (rawEntries.length === 0) {
    return { ok: false, error: 'empty-backup' };
  }
  const clean: Record<string, string> = {};
  for (const [key, value] of rawEntries) {
    if (!isGameStorageKey(key) || typeof value !== 'string') {
      return { ok: false, error: 'invalid-entry' };
    }
    if (SLOT_SAVE_KEYS.has(key) && parseSave(value) === null) {
      return { ok: false, error: 'invalid-save-slot' };
    }
    if (key === 'moonlight-town:active-slot:v1' && !['0', '1', '2'].includes(value)) {
      return { ok: false, error: 'invalid-active-slot' };
    }
    if (JSON_OBJECT_KEYS.has(key)) {
      try {
        const inner: unknown = JSON.parse(value);
        if (!inner || typeof inner !== 'object' || Array.isArray(inner)) {
          return { ok: false, error: 'invalid-metadata' };
        }
      } catch {
        return { ok: false, error: 'invalid-metadata' };
      }
    }
    if (JSON_ARRAY_KEYS.has(key)) {
      try {
        const inner: unknown = JSON.parse(value);
        if (!Array.isArray(inner)) {
          return { ok: false, error: 'invalid-metadata' };
        }
      } catch {
        return { ok: false, error: 'invalid-metadata' };
      }
    }
    clean[key] = value;
  }
  return {
    ok: true,
    data: {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: obj.exportedAt,
      entries: clean,
    },
  };
}

/**
 * Validate and restore a backup JSON string.
 * If validation fails, storage is untouched.
 * If writing fails mid-way (e.g. quota exceeded), written keys are rolled back.
 */
export function restoreBackup(storage: StorageLike, raw: string): BackupRestoreResult {
  const checked = validateBackup(raw);
  if (!checked.ok) return checked;

  const next = checked.data.entries;
  let previous: Record<string, string>;
  try {
    previous = collectGameEntries(storage);
  } catch {
    return { ok: false, error: 'storage-unavailable' };
  }

  const touched: string[] = [];
  const removed: string[] = [];
  try {
    for (const [key, value] of Object.entries(next)) {
      touched.push(key);
      storage.setItem(key, value);
    }
    for (const key of Object.keys(previous)) {
      if (!(key in next)) {
        removed.push(key);
        storage.removeItem(key);
      }
    }
  } catch {
    // Best-effort rollback so failed restores do not leave partial state behind.
    for (const key of [...touched, ...removed]) {
      try {
        if (key in previous) storage.setItem(key, previous[key]);
        else storage.removeItem(key);
      } catch {
        // Ignore secondary storage errors during rollback.
      }
    }
    return { ok: false, error: 'write-failed' };
  }

  return {
    ok: true,
    count: Object.keys(next).length,
    exportedAt: checked.data.exportedAt,
  };
}
