/**
 * Preserves the home island's live entities and undo/redo history while
 * visiting another island so commands never reference disposed entities.
 */
export interface HomeSnapshot<E, C, S> {
  save: S;
  entities: E[];
  undoStack: C[];
  redoStack: C[];
}

export class VisitHistoryStash<E, C, S> {
  private snapshot: HomeSnapshot<E, C, S> | null = null;

  get active(): boolean {
    return this.snapshot !== null;
  }

  get homeSave(): S | null {
    return this.snapshot?.save ?? null;
  }

  /** Save the home session once; hopping between dream islands keeps the original home. */
  capture(snapshot: HomeSnapshot<E, C, S>): boolean {
    if (this.snapshot !== null) return false;
    this.snapshot = {
      save: snapshot.save,
      entities: [...snapshot.entities],
      undoStack: [...snapshot.undoStack],
      redoStack: [...snapshot.redoStack],
    };
    return true;
  }

  /** Consume and return the stashed home session, or null if not currently visiting. */
  take(): HomeSnapshot<E, C, S> | null {
    const out = this.snapshot;
    this.snapshot = null;
    return out;
  }
}
