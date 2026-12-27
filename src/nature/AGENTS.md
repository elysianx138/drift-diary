# `src/nature/` — Local Agent Guide

**Layer:** `nature` (allowed deps: `core`, `render`). Note: existing `nature -> world` terrain-sampling edges are ratcheted as legacy debt — prefer passing terrain/height callbacks in new code.

## Responsibilities
- `trees.ts`: Procedural 2-level branching tree skeletons (`buildBranchFoliage`), pagoda-tiered `ginkgoTree`, 3D double-faced feathered `palmTree` fronds, and shrub/flower card sprays.
- `grass.ts`: Instanced meadow grass blades and distribution.
- `rocks.ts`: Procedural faceted boulders and coastal stones.
- `decorate.ts`, `scenery.ts`, `vegetation.ts`: Biome scattering, shoreline props, and vegetation placement.

## Hard Invariants (Do Not Break)
- **Branching trees, never leaf-wrapped spheres (`docs/adr/0004`)**: Tree silhouettes must expose real 2-level wood branch structure with outward-facing `M.leafCard` sprays clustered at branch tips.
- **Preserve UVs on foliage cards**: Pass `keepUv` when merging leaf cards through `GeoBuilder` (`src/core/geo.ts`), and emit `M.leafCard` geometry so `Batcher` (`src/game/batch.ts`) batches it cleanly.
- **Save v1 index stability**: Never reorder or remove existing `TREE_KINDS` indices; append new species only.
- **Keep `shrub.cards` wired for flowers**: `makeFlowers()` in `src/game/entities.ts` consumes `shrub.cards` alongside flower petals.

## Verification
Run `node --test tests/foliage-cards.test.mjs` and `npm run check:arch`.
