# Architecture — Drift Diary (《浮岛记》)

> Codemap-first architecture guide for human and AI contributors. Keep this document concise, structural, and free of line numbers so it never rots. For domain-specific rules, read the nested `AGENTS.md` inside the target directory before editing.

## 1. System Overview & Layer DAG

Drift Diary is a procedural 3D cozy floating-island builder built with TypeScript, Three.js (`r187`), `postprocessing`, `n8ao`, Vite, and Capacitor. The codebase follows a **Modular Monolith** layered DAG enforced by `npm run check:arch` (`scripts/check-arch.mjs`):

```mermaid
flowchart TD
  app["app (src/main.ts, src/app/, src/gallery.ts)<br/>Composition Root & Bootstrap"]
  ui["ui (src/ui/)<br/>HUD, Toolbar, Nameplates, Modals"]
  game["game (src/game/)<br/>Interaction, Brushes, Saves, Batching"]
  town["town (src/town/)<br/>Dual-Grid Town Engine & Adjacency Magic"]
  world["world (src/world/)<br/>Island Terrain, Water, Roads, NPC Life"]
  build["build (src/build/)<br/>Architectural Parts, Cozy Props, Landmarks"]
  nature["nature (src/nature/)<br/>Branching Trees, Foliage, Rocks, Scenery"]
  render["render (src/render/)<br/>PBR Materials, IBL, PCSS Shadows, Post-FX"]
  core["core (src/core/)<br/>GeoBuilder, Palette, RNG, Noise, Audio, i18n"]

  app --> ui & game & world & render
  ui --> game & town & world
  game --> town & world & build & nature & render
  town --> world & build & render
  world --> build & nature & render
  build --> nature & render
  nature --> render
  render --> core
```

**Direction rule:** Dependencies flow strictly downward (`core/` and `render/` are 100% DAG-pure with 0 upward edges; `game/` has 0 `ui/` edges). Remaining legacy cross-layer edges (30 edges, 3 cycles) and oversized files (>500 LOC) are frozen in shrink-only ratchets in `scripts/check-arch.mjs` — new code must never violate the DAG or exceed 500 LOC per file.

## 2. Domain Codemap

| Directory | Responsibility | Key Entry Files | Local Guide |
|---|---|---|---|
| `src/core/` | Pure shared primitives (0 upward deps): `GeoBuilder`, typed `EventBus`, `worldTypes`, palette, deterministic RNG, noise, i18n, WebAudio synth. | `geo.ts`, `events.ts`, `worldTypes.ts`, `palette.ts`, `rng.ts`, `audio.ts` | — |
| `src/render/` | Pure rendering infrastructure (`index.ts` barrel): triplanar PBR & `MT_*` shaders, studio PMREM IBL, PCSS soft shadows, leaf-cluster atlas, post-processing pipeline (N8AO + Bloom + ACES + CAS). | `index.ts`, `materials.ts`, `pbrMaps.ts`, `pcss.ts`, `post.ts`, `ibl.ts`, `leafTexture.ts` | `src/render/AGENTS.md` |
| `src/nature/` | Procedural botanicals & natural props (`index.ts` barrel): 2-level branching trees + leaf-card sprays, grass blades, boulders, wildflower/shoreline decoration. | `index.ts`, `trees.ts`, `grass.ts`, `rocks.ts`, `decorate.ts` | `src/nature/AGENTS.md` |
| `src/build/` | Reusable architectural sub-assemblies, cozy furniture/props, cafes, stone pieces, and hero landmarks (e.g., starry moon tree). | `kit.ts`, `parts.ts`, `cozy.ts`, `landmarks.ts` | — |
| `src/world/` | Spatial island substrate & ambient simulation (`index.ts` barrel): heightfield terrain, shoreline/water, road splines, waterways, sky/atmosphere, and NPC/animal/vehicle life (`life.ts` + `life/*`). | `index.ts`, `world.ts`, `terrain.ts`, `roads.ts`, `water.ts`, `life.ts`, `life/*` | `src/world/AGENTS.md` |
| `src/town/` | Pure procedural town generator on a relaxed dual-quad grid (`index.ts` barrel): buildings, swept bell-cast roofs, shops, residential kits, and contextual adjacency magic. | `index.ts`, `town.ts`, `grid.ts`, `building.ts`, `roof.ts`, `magic.ts`, `blocks.ts` | `src/town/AGENTS.md` |
| `src/game/` | Player state, tools, brushes, entity registry (`entities.ts`), `Batcher`, camera/input, v1 save schema/validation & skin persistence (`index.ts` barrel, 0 `ui/` deps). | `index.ts`, `game.ts`, `entities.ts`, `batch.ts`, `save.ts`, `saveSchema.ts`, `nameplateSkins.ts` | `src/game/AGENTS.md` |
| `src/ui/` | DOM HUD, build toolbar, island/town nameplates, notices, title/guide overlays (`index.ts` barrel). | `index.ts`, `ui.ts`, `toolbar.ts`, `nameplate.ts`, `chirper.ts` | `src/ui/AGENTS.md` |
| `src/app/`, `src/main.ts` | Application composition root: boot config & responsive camera presets (`src/app/`), WebGLRenderer setup, scene/world/game/UI wiring, frame loop. | `main.ts`, `app/bootConfig.ts`, `app/views.ts`, `gallery.ts` | — |

## 3. Global Architectural Invariants

1. **Order-Independent Dual-Grid Town (`docs/adr/0001-dual-grid-handedness-and-order-independence.md`)**: `Town` (`src/town/town.ts`) is a pure function `stacks -> geometry`. External probes record floor counts in `Town.env: Map<number, number>`; never branch on unprobed cells or external block colors. Dual-quad cell winding requires right-handed `det = +1` frames (`_X = _up × _N`).
2. **Telephoto Nyquist & Triplanar PBR (`docs/adr/0002-telephoto-nyquist-and-triplanar-pbr.md`)**: The 30° telephoto camera (`42m–97m`) causes severe aliasing on unband-limited procedural noise. All surface detail uses analytic pixel footprints (`length(cameraPosition - vMtWorld) * 0.00072`) or mipmapped linear `NoColorSpace` triplanar textures (`pbrMaps.ts`) with NaN-safe squared weights and unflipped world UVs.
3. **PCSS Shadows & Split Post-Processing (`docs/adr/0003-pcss-basic-shadowmap-and-post-aces-cas.md`)**: Three.js r187 `BasicShadowMap` exposes raw `sampler2D` required for 12+16-tap Vogel-disk PCSS (`pcss.ts`). `GradeEffect` CAS sharpening must run in a separate `EffectPass` *after* `EffectPass(camera, bloom, tone)` so it samples post-ACES LDR.
4. **Branching Foliage Cards & Spherical Normals (`docs/adr/0004-branching-foliage-cards-and-spherical-normals.md`)**: Canopy cards (`M.leafCard` / `MT_LEAF`) preserve outward spherical normals on back faces (no `DOUBLE_SIDED` normal flip) and are batched explicitly by `Batcher`.
5. **Save v1 Compatibility**: Never renumber `BLOCK_COLORS` or `TREE_KINDS` indices or break `saveValidation.ts` / `save.ts` v1 schema decoding.
6. **Landmark vs. Lite Geometry**: `createEntity` wraps `makeLamp` in `lite()` which clamps `cyl()` to `<= 10` segments; smooth landmark cylinders must construct `THREE.CylinderGeometry` directly.

## 4. Architecture Decision Records (`docs/adr/`)

- `0001-dual-grid-handedness-and-order-independence.md` — Dual-quad right-handed basis, `Town.env`, and deterministic adjacency election.
- `0002-telephoto-nyquist-and-triplanar-pbr.md` — Telephoto anti-aliasing and world-space seamless triplanar PBR maps.
- `0003-pcss-basic-shadowmap-and-post-aces-cas.md` — PCSS on `BasicShadowMap`, shadow search radius, and split post-ACES CAS pass.
- `0004-branching-foliage-cards-and-spherical-normals.md` — 2-level branching skeletons, botanical leaf-card atlas, and spherical normal preservation.

## 5. Verification & Fitness Checks

- `npm run check:arch` — Enforces layer DAG, zero new cycles, and 500 LOC file budget (ratcheted).
- `npm run typecheck` — Strict TypeScript check (`tsc --noEmit`).
- `node --test tests/*.test.mjs` — Regression suite covering look-dev, architecture kits, contextual magic, foliage cards, and architecture rules.
- `npm run build` — Production Vite bundle (clean `dist/` afterward if only verifying).
