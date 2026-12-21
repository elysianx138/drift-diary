/** Check again at the actual transition, because edits can occur during its animation. */
export function canLeaveHome(options: {
  alreadyVisiting: boolean;
  editing: boolean;
  dirty: boolean;
  save: () => boolean;
}): 'ok' | 'editing' | 'save-failed' {
  if (options.alreadyVisiting) return 'ok';
  if (options.editing) return 'editing';
  if (options.dirty && !options.save()) return 'save-failed';
  return 'ok';
}
