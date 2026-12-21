import test from 'node:test';
import assert from 'node:assert/strict';
import { canLeaveHome } from '../src/game/visitGuard.ts';

test('edits during the voyage transition are saved at the actual departure', () => {
  let dirty = false;
  let saved = 0;
  const check = (editing = false) => canLeaveHome({ alreadyVisiting: false, editing, dirty, save: () => { saved++; dirty = false; return true; } });
  assert.equal(check(), 'ok');
  dirty = true; // A keyboard edit occurs while the transition animation runs.
  assert.equal(check(), 'ok');
  assert.equal(saved, 1);
  assert.equal(dirty, false);
});

test('departure is blocked on an active stroke or a failed save', () => {
  let saved = 0;
  const save = () => { saved++; return false; };
  assert.equal(canLeaveHome({ alreadyVisiting: false, editing: true, dirty: true, save }), 'editing');
  assert.equal(saved, 0);
  assert.equal(canLeaveHome({ alreadyVisiting: false, editing: false, dirty: true, save }), 'save-failed');
  assert.equal(saved, 1);
  assert.equal(canLeaveHome({ alreadyVisiting: true, editing: false, dirty: true, save }), 'ok');
});
