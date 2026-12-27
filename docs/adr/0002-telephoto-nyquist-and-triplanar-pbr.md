# ADR 0002: Telephoto Nyquist Filtering & Seamless Triplanar PBR

- **Status:** Accepted
- **Scope:** `src/render/materials.ts`, `src/render/pbrMaps.ts`, `src/render/ibl.ts`

## Context
Drift Diary uses a 30° telephoto orbit camera (`VIEWS.close ~ 42.5m`, `VIEWS.hero ~ 96.9m`). High-frequency procedural fragment noise without band-limiting shimmers and looks "muddy" at hero distance, while naive triplanar projection with `sign(normal)` U-inversion breaks tangent-space normal perturbation on `-X/-Y/-Z` faces.

## Decision
1. **Analytic Pixel Footprint:** Procedural surface micro-detail uses `length(cameraPosition - vMtWorld) * 0.00072` to attenuate frequencies above the telephoto Nyquist limit smoothly with distance.
2. **Periodic Linear Triplanar PBR Maps:** `src/render/pbrMaps.ts` synthesizes seamless periodic `256x256` RGBA `DataTexture`s (`plaster`, `stone`, `wood`, `roof`) in `THREE.NoColorSpace` with mipmaps enabled (`LinearMipmapLinearFilter`) so GPU hardware trilinear filtering eliminates distant aliasing.
3. **Unflipped World UVs & NaN-Safe Weights:** `MT_PBR_TRIPLANAR` in `src/render/materials.ts` projects unflipped world UVs (no `sign(mtTriN)` U-inversion) and computes blending weights via squared squaring (`n2 = n * n; w = n2 * n2`) to avoid negative-base `pow()` NaNs on WebGL drivers.

## Consequences
- Plaster, stone, wood, and tiled roofs stay crisp up close and smooth at hero distance without shimmer.
- Any new triplanar material must use `NoColorSpace` linear data maps and pass `tests/lookdev.test.mjs`.
