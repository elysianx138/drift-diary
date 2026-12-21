/**
 * Protect each slot against unreadable data and changes made by another tab.
 *
 * Remaining race: Web `localStorage` has no cross-tab atomic compare-and-swap
 * (CAS) or lock primitive, so a narrow TOCTOU window remains between `getItem`
 * in `read()` and `setItem` / `removeItem` in `write()` / `clear()` if two tabs
 * write within the same turn. Once a conflict is detected in this tab, it stays
 * sticky until the page reloads so later writes cannot silently overwrite the
 * other tab's session.
 */
export type SlotRead<T> =
  | { kind: 'empty' }
  | { kind: 'valid'; data: T }
  | { kind: 'invalid' | 'unavailable' | 'conflict' };

export class SaveStorage<T> {
  private readonly observed = new Map<string, string | null>();
  private readonly unavailable = new Set<string>();
  private readonly conflicted = new Set<string>();
  private readonly storage: () => Storage;
  private readonly parse: (raw: string) => T | null;

  constructor(storage: () => Storage, parse: (raw: string) => T | null) {
    this.storage = storage;
    this.parse = parse;
  }

  read(key: string): SlotRead<T> {
    if (this.unavailable.has(key)) return { kind: 'unavailable' };
    if (this.conflicted.has(key)) return { kind: 'conflict' };
    try {
      const raw = this.storage().getItem(key);
      if (this.observed.has(key) && this.observed.get(key) !== raw) {
        this.conflicted.add(key);
        return { kind: 'conflict' };
      }
      if (!this.observed.has(key)) this.observed.set(key, raw);
      if (raw === null) return { kind: 'empty' };
      const data = this.parse(raw);
      return data === null ? { kind: 'invalid' } : { kind: 'valid', data };
    } catch {
      // A failed initial read cannot safely establish a baseline later: the
      // world in memory may already have been initialized without its save.
      this.unavailable.add(key);
      return { kind: 'unavailable' };
    }
  }

  /** Record a cross-tab modification observed via the `storage` event. */
  notifyExternalChange(key: string, newValue: string | null): boolean {
    if (this.unavailable.has(key)) return false;
    if (this.observed.has(key) && this.observed.get(key) !== newValue) {
      this.conflicted.add(key);
      return true;
    }
    return this.conflicted.has(key);
  }

  write(key: string, data: T): boolean {
    const state = this.read(key);
    if (state.kind !== 'empty' && state.kind !== 'valid') return false;
    try {
      const raw = JSON.stringify(data);
      this.storage().setItem(key, raw);
      this.observed.set(key, raw);
      return true;
    } catch {
      return false;
    }
  }

  clear(key: string): boolean {
    const state = this.read(key);
    if (state.kind !== 'empty' && state.kind !== 'valid') return false;
    try {
      this.storage().removeItem(key);
      this.observed.set(key, null);
      return true;
    } catch {
      return false;
    }
  }

  /** The last value observed in this tab, or undefined if reading failed. */
  baseline(key: string): string | null | undefined {
    if (this.unavailable.has(key)) return undefined;
    return this.observed.get(key);
  }
}
