# `src/game/` — Local Agent Guide

**Layer:** `game` (allowed deps: `core`, `render`, `nature`, `build`, `world`, `town`). Never import `ui/` — use `src/core/events.ts` (`EventBus`) or pure domain state modules like `src/game/nameplateSkins.ts`.

## Responsibilities
- `game.ts`: Core gameplay controller, tool dispatch, undo/redo, and world mutation coordination.
- `entities.ts`: Entity factory registry (`createEntity`, props, trees, landmarks — **1,971 LOC ratcheted god-file**).
- `batch.ts`: Spatial chunked mesh `Batcher` (must handle `M.leafCard` alongside standard opaque/cutout materials).
- `save.ts`, `saveStorage.ts`, `saveValidation.ts`, `backup.ts`, `share.ts`: v1 island persistence, validation, local backup, and share codes.
- `*brush.ts`, `roads.ts`, `land.ts`, `ground.ts`, `rules.ts`, `shapes.ts`, `visuals.ts`: Interactive editing tools and placement rules.
- `camera.ts`, `input.ts`: Telephoto orbit camera (view presets `VIEWS.close` / `VIEWS.hero` live in `src/app/views.ts`) and pointer/touch controls.

## Hard Invariants (Do Not Break)
- **Save v1 backwards compatibility**: Existing saved islands must always load cleanly; validate defensively in `saveValidation.ts`.
- **`lite()` clamp gotcha**: `createEntity` wraps `makeLamp` in `lite()` which clamps `cyl()` to `<= 10` segments; smooth landmark cylinders must use `new THREE.CylinderGeometry(...)` directly.
- **`Batcher` material coverage**: Any new shared material used by placed entities (like `M.leafCard`) must be registered in `batch.ts`.

## Verification
Run `npm run typecheck`, `npm run check:arch`, and `node --test tests/*.test.mjs`.
