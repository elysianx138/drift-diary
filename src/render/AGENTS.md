# `src/render/` — Local Agent Guide

**Layer:** `render` (may only import `core` and external packages like `three`, `postprocessing`, `n8ao`).

## Responsibilities
- `materials.ts`: Shared `M.*` PBR material library and `onBeforeCompile` shader patches (`MT_PBR_TRIPLANAR`, `MT_LEAF`, plaster/stone/wood/roof micro-detail).
- `pbrMaps.ts`: Procedural seamless periodic `256x256` linear (`NoColorSpace`) RGBA maps (`plaster`, `stone`, `wood`, `roof`).
- `leafTexture.ts`: Procedural `256x256` botanical leaf-cluster alpha-cutout texture for `M.leafCard`.
- `pcss.ts`: 12+16-tap Vogel-disk contact-hardening PCSS shadow shader patch on `BasicShadowMap`.
- `ibl.ts`: Procedural PMREM studio environment lighting.
- `post.ts`: Post-processing composer (`N8AO`, `BloomEffect`, `ToneMappingEffect`, split `GradeEffect` CAS, photo-mode `TiltShiftEffect`).

## Hard Invariants (Do Not Break)
- **No `sign(mtTriN)` U-inversion** in triplanar projection; it flips tangent-space U normals on negative axes. Use NaN-safe squared weights (`n2 = n*n; w = n2*n2`).
- **Keep `M.leafCard` (`MT_LEAF`) back-face normals unflipped** so spherical canopy lighting stays soft across double-sided leaf cards.
- **Keep `GradeEffect` (CAS) in its own `EffectPass`** after `EffectPass(camera, bloom, tone)` so `inputBuffer` is post-ACES LDR (`docs/adr/0003`).
- **PCSS requires `THREE.BasicShadowMap`** (`sampler2D` raw depth) and `searchRadius = maxPenumbra * resScale`.
- **Keep `TiltShiftEffect` off by default**; only toggle via `setTiltEnabled()` in Photo Mode.

## Verification
Run `node --test tests/lookdev.test.mjs tests/foliage-cards.test.mjs` and `npm run check:arch`.
