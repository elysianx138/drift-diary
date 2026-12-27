/**
 * Zero-dependency strongly-typed EventBus for decoupled cross-domain communication.
 * Higher layers (e.g., `ui/`, `main.ts`) subscribe to lower-layer domain events
 * without forcing lower layers (`game/`, `world/`, `town/`) to import upward.
 */

export type EventHandler<Payload> = (payload: Payload) => void;
export type Unsubscribe = () => void;

export interface EventBus<Events extends object> {
  on<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): Unsubscribe;
  /** Subscribe for a single emission; detach early via the returned `Unsubscribe` handle. */
  once<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): Unsubscribe;
  off<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): void;
  emit<K extends keyof Events>(event: K, payload: Events[K]): void;
  listenerCount<K extends keyof Events>(event: K): number;
  clear(): void;
}

export function createEventBus<Events extends object>(): EventBus<Events> {
  const listeners = new Map<keyof Events, Set<EventHandler<unknown>>>();

  function on<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): Unsubscribe {
    let set = listeners.get(event);
    if (!set) {
      set = new Set();
      listeners.set(event, set);
    }
    set.add(handler as EventHandler<unknown>);
    return () => off(event, handler);
  }

  function once<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): Unsubscribe {
    const wrapper: EventHandler<Events[K]> = (payload) => {
      off(event, wrapper);
      handler(payload);
    };
    return on(event, wrapper);
  }

  function off<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): void {
    const set = listeners.get(event);
    if (!set) return;
    set.delete(handler as EventHandler<unknown>);
    if (set.size === 0) listeners.delete(event);
  }

  function emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const set = listeners.get(event);
    if (!set) return;
    // Snapshot so handlers that unsubscribe during dispatch do not skip peers
    for (const handler of [...set]) {
      (handler as EventHandler<Events[K]>)(payload);
    }
  }

  function listenerCount<K extends keyof Events>(event: K): number {
    return listeners.get(event)?.size ?? 0;
  }

  function clear(): void {
    listeners.clear();
  }

  return { on, once, off, emit, listenerCount, clear };
}
