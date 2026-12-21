import test from 'node:test';
import assert from 'node:assert/strict';
import { VisitHistoryStash } from '../src/game/visitHistory.ts';

function makeWorld() {
  const entities = [];
  const terrain = new Set([1, 2]);
  const roads = new Map([[1, 'stone']]);
  let undoStack = [];
  let redoStack = [];
  const disposed = new Set();

  const placeEntity = (id) => {
    const entity = { id, attached: false };
    const cmd = {
      do: () => {
        assert.equal(disposed.has(entity), false, 'command must not reference a disposed entity');
        if (!entity.attached) {
          entity.attached = true;
          entities.push(entity);
        }
      },
      undo: () => {
        assert.equal(disposed.has(entity), false, 'command must not reference a disposed entity');
        entity.attached = false;
        const i = entities.indexOf(entity);
        if (i >= 0) entities.splice(i, 1);
      },
    };
    cmd.do();
    undoStack.push(cmd);
    redoStack = [];
    return entity;
  };

  const editTerrainAndRoad = () => {
    const cmd = {
      do: () => { terrain.add(3); roads.set(3, 'wood'); },
      undo: () => { terrain.delete(3); roads.delete(3); },
    };
    cmd.do();
    undoStack.push(cmd);
    redoStack = [];
  };

  return {
    entities,
    terrain,
    roads,
    disposed,
    placeEntity,
    editTerrainAndRoad,
    get undoStack() { return undoStack; },
    set undoStack(v) { undoStack = v; },
    get redoStack() { return redoStack; },
    set redoStack(v) { redoStack = v; },
    undo() {
      const cmd = undoStack.pop();
      if (!cmd) return;
      cmd.undo();
      redoStack.push(cmd);
    },
    redo() {
      const cmd = redoStack.pop();
      if (!cmd) return;
      cmd.do();
      undoStack.push(cmd);
    },
    dispose(entity) {
      disposed.add(entity);
    },
  };
}

test('home undo/redo history and entity references survive dream island hops', () => {
  const world = makeWorld();
  const stash = new VisitHistoryStash();

  const lamp = world.placeEntity('lamp-1');
  world.editTerrainAndRoad();
  world.undo(); // redo stack now contains terrain+road command

  const captured = stash.capture({
    save: { name: 'home' },
    entities: [...world.entities],
    undoStack: world.undoStack,
    redoStack: world.redoStack,
  });
  assert.equal(captured, true);
  assert.equal(stash.active, true);

  // Hop into dream island A, then B: original home snapshot must stay untouched
  world.undoStack = [];
  world.redoStack = [];
  world.entities.length = 0;
  const dreamA = { id: 'dream-a', attached: true };
  assert.equal(
    stash.capture({
      save: { name: 'dream-a' },
      entities: [dreamA],
      undoStack: [],
      redoStack: [],
    }),
    false,
  );
  world.dispose(dreamA);

  // Return home and restore live entities & history
  const home = stash.take();
  assert.ok(home);
  assert.equal(home.save.name, 'home');
  assert.equal(stash.active, false);
  assert.equal(stash.take(), null);

  world.entities.push(...home.entities);
  world.undoStack = home.undoStack;
  world.redoStack = home.redoStack;

  // Redo terrain+road, then undo both terrain+road and lamp placement safely
  world.redo();
  assert.equal(world.terrain.has(3), true);
  assert.equal(world.roads.get(3), 'wood');

  world.undo();
  assert.equal(world.terrain.has(3), false);
  assert.equal(world.roads.has(3), false);

  world.undo();
  assert.equal(world.entities.includes(lamp), false);
  assert.equal(world.disposed.has(lamp), false);

  world.redo();
  assert.equal(world.entities.includes(lamp), true);
});
