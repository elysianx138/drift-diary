# Agent Handoff — 《浮岛记 · Drift Diary》

> **Purpose:** Minimum-token shift handoff for any AI agent or developer taking over this repository.
> **Single Source of Truth:** Architecture DAG & global invariants live in [ARCHITECTURE.md](./ARCHITECTURE.md). Doc quality & sync rules live in [docs/DOCS_STANDARD.md](./docs/DOCS_STANDARD.md). Never duplicate them here.

## 1. Current State Snapshot

- **Repo & Default Branch:** `elysianx138/drift-diary` (`main`, auto-deployed to GitHub Pages via `.github/workflows/pages.yml`).
- **Stack:** TypeScript 7, Three.js `r187`, `postprocessing`, `n8ao`, Vite 8, Capacitor 6 (`com.driftdiary.island`).
- **Architecture Status:** Modular Monolith enforced by `npm run check:arch` (`scripts/check-arch.mjs`). `src/core/` and `src/render/` have **0 upward deps**; `src/game/` has **0 `ui/` deps**; `src/world/life/` and `src/app/` hold extracted sub-modules (`<= 500` LOC each).
- **Protected Local Files (Never Modify/Stage/Delete):** `android/*.keystore`, `android/local.properties`, and any pre-existing unstaged edits in root `AGENTS.md`. Never bump `package.json` `"version"` on feature/chore/docs branches.

## 2. Intent → Target Files Routing Table

Use this table to jump straight to the right files without grepping the whole codebase. Always read the domain's nested `AGENTS.md` before editing.

| If Your Task Is About... | Primary Files | Domain Guide | Guard Test |
| --- | --- | --- | --- |
| Materials, triplanar PBR, IBL, PCSS shadows, post-FX / CAS | `src/render/materials.ts`, `src/render/pbrMaps.ts`, `src/render/pcss.ts`, `src/render/post.ts`, `src/render/ibl.ts` | [src/render/AGENTS.md](./src/render/AGENTS.md) | `tests/lookdev.test.mjs` |
| Trees, foliage cards, bushes, grass, rocks | `src/nature/trees.ts`, `src/render/leafTexture.ts`, `src/nature/grass.ts`, `src/nature/rocks.ts` | [src/nature/AGENTS.md](./src/nature/AGENTS.md) | `tests/foliage-cards.test.mjs` |
| Buildings, roofs, shops, alley arches, terraces, plinths | `src/town/town.ts`, `src/town/building.ts`, `src/town/roof.ts`, `src/town/magic.ts`, `src/town/grid.ts` | [src/town/AGENTS.md](./src/town/AGENTS.md) | `tests/architecture-kit.test.mjs`, `tests/contextual-magic.test.mjs` |
| Terrain, water, roads, sky, NPC/animal/vehicle life | `src/world/terrain.ts`, `src/world/water.ts`, `src/world/roads.ts`, `src/world/life.ts`, `src/world/life/` | [src/world/AGENTS.md](./src/world/AGENTS.md) | `tests/terrain-undo.test.mjs`, `tests/editing-integrity.test.mjs` |
| Brushes, entities, mesh batching, saves, share codes | `src/game/game.ts`, `src/game/entities.ts`, `src/game/batch.ts`, `src/game/save.ts`, `src/game/saveSchema.ts` | [src/game/AGENTS.md](./src/game/AGENTS.md) | `tests/saveValidation.test.mjs`, `tests/saveStorage.test.mjs`, `tests/backup.test.mjs` |
| Cross-domain events & unlocked nameplate skins | `src/core/events.ts`, `src/game/nameplateSkins.ts`, `src/core/worldTypes.ts` | [src/game/AGENTS.md](./src/game/AGENTS.md) | `tests/events-and-skins.test.mjs` |
| Boot config, quality/DPR budgets, camera `VIEWS` | `src/app/bootConfig.ts`, `src/app/views.ts`, `src/main.ts` | [ARCHITECTURE.md](./ARCHITECTURE.md) | `tests/boot-and-views.test.mjs` |
| HUD, toolbar, nameplates, notices, CN/EN i18n | `src/ui/ui.ts`, `src/ui/toolbar.ts`, `src/ui/nameplate.ts`, `src/core/i18n.ts`, `src/style.css` | [src/ui/AGENTS.md](./src/ui/AGENTS.md) | `npm run typecheck` |
| Architecture rules, doc standards, PR hygiene | `scripts/check-arch.mjs`, `docs/DOCS_STANDARD.md`, `.github/pull_request_template.md` | [docs/DOCS_STANDARD.md](./docs/DOCS_STANDARD.md) | `tests/architecture-rules.test.mjs`, `tests/docs-hygiene.test.mjs` |

## 3. Mandatory Verification Gate (Before Every PR)

```powershell
npm run check:arch               # Layer DAG, cycle check, <= 500 LOC budget
npm run typecheck                # Strict tsc --noEmit
node --test tests/*.test.mjs     # Full regression + architecture + doc-hygiene suite
npm run build                    # Verify Vite bundle, then clean temporary dist/
```

## 4. Release & Packaging Playbook (Gotchas Only)

- **GitHub Pages (Auto):** Merging to `main` triggers `.github/workflows/pages.yml` (`npm run build` → deploy `./dist`).
- **itch.io Web ZIP:** Never use PowerShell `Compress-Archive` (writes Windows `\` separators that 404 on Linux CDN). Package `dist/` using Python `zipfile` with POSIX `/` relative paths.
- **Capacitor 6 Android APK:** Run `npm run build` then `npx cap copy android`, and build release in `android/` with `gradlew.bat assembleRelease` using the existing release keystore (`android/drift-diary-release.keystore` — **never delete or commit**). Verify with `apksigner verify`.
- **i18n Rule:** Wrap all user-facing strings in `tr('中文', 'English')` (`src/core/i18n.ts`) to keep English mode at 0 CJK leaks.

## 5. Handoff Maintenance Contract

Every PR that adds/removes a domain module, changes rendering/town/save invariants, or alters build/release commands **must** update the affected SSOT doc in the same PR and pass `tests/docs-hygiene.test.mjs`. See [docs/DOCS_STANDARD.md](./docs/DOCS_STANDARD.md) for the full binding checklist.
