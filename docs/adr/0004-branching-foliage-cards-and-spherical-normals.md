# ADR 0004: Branching Foliage Cards & Spherical Normal Preservation

- **Status:** Accepted
- **Scope:** `src/nature/trees.ts`, `src/render/leafTexture.ts`, `src/render/materials.ts`, `src/core/geo.ts`, `src/game/batch.ts`

## Context
Wrapping solid low-poly spheres in foliage cards made trees read as fuzzy balls rather than botanical trees, and Three.js's default `DOUBLE_SIDED` normal flip darkened the back faces of alpha-cutout leaf cards into harsh dark speckles.

## Decision
1. **Real 2-Level Branching Skeletons:** `src/nature/trees.ts` builds exposed multi-level wood trunks and limbs (`buildBranchFoliage`), pagoda-tiered `ginkgoTree`, and 3D double-faced feathered `palmTree` fronds, clustering alpha-cutout leaf cards at branch tips so negative space reveals branch structure.
2. **Procedural Botanical Leaf-Cluster Atlas:** `src/render/leafTexture.ts` generates a `256x256` alpha-cutout leaf cluster texture bound to `M.leafCard`, with `GeoBuilder` (`keepUv`) preserving card UVs during geometry merging.
3. **Spherical Normal Preservation (`MT_LEAF`):** `src/render/materials.ts` disables back-face normal inversion for `MT_LEAF` so double-sided cards retain smooth outward-facing canopy normals.
4. **Explicit Batching:** `src/game/batch.ts` batches `M.leafCard` alongside opaque materials to keep draw calls low.

## Consequences
- Trees exhibit organic silhouettes and soft backlit canopy shading at low draw-call cost.
- Verified by `tests/foliage-cards.test.mjs`; any new foliage species must preserve `TREE_KINDS` save indices.
