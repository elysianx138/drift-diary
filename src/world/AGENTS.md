# `src/world/` — Local Agent Guide

**Layer:** `world` (allowed deps: `core`, `render`, `nature`, `build`). Legacy `world -> town` and `world -> game` edges are ratcheted — never introduce new upward dependencies.

## Responsibilities
- `world.ts`, `island.ts`, `land.ts`, `layout.ts`: Island geometry, land masks, and layout zones.
- `terrain.ts`: Heightfield terrain, vertex coloring, and `1.4m` two-stage building terrain halo.
- `water.ts`, `waterways.ts`, `depth.ts`: Ocean shader, depth buffer, and interior streams/ponds.
- `roads.ts`, `meadows.ts`: Freeform curved/straight road splines and wildflower meadows.
- `sky.ts`, `atmosphere.ts`, `fx.ts`: Time-of-day sky, fog, clouds, and ambient particles.
- `life.ts`: NPC villagers, cats, birds, and ambient island life (**5,626 LOC god-file — primary Strangler Fig split target; do not add new features directly to `life.ts`**).

## Hard Invariants (Do Not Break)
- **Disambiguate duplicate names**: `world/roads.ts` and `world/land.ts` own spatial geometry/rendering; `game/roads.ts` and `game/land.ts` own player brush/tool state.
- **Ratchet discipline**: `life.ts`, `roads.ts`, `terrain.ts`, `waterways.ts`, `land.ts`, and `fx.ts` are LOC-ratcheted. Extract new behavior into focused sibling modules (`<= 500` LOC).

## Verification
Run `npm run typecheck`, `npm run check:arch`, and `node --test tests/*.test.mjs`.
