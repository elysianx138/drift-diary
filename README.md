<div align="center">
  <img src="./public/ui/logo-drift-diary.png" alt="Drift Diary · 浮岛记" width="260" />

  <h1>浮岛记 · Drift Diary</h1>

  <p>
    <strong>A zero-asset, procedurally generated 3D cozy floating-island builder &amp; diorama diary.</strong><br/>
    100% client-side Three.js + TypeScript — no external 3D models, no backend, pure procedural craft.
  </p>

  <p>
    <a href="https://elysianx138.github.io/drift-diary/"><strong>▶ Play Live (GitHub Pages)</strong></a>
    &nbsp;·&nbsp;
    <a href="https://elysianx1f.itch.io/drift-diary"><strong>itch.io</strong></a>
    &nbsp;·&nbsp;
    <a href="./ARCHITECTURE.md"><strong>Architecture</strong></a>
    &nbsp;·&nbsp;
    <a href="./HANDOFF_DEV.md"><strong>Agent Handoff</strong></a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Three.js-r187-049ef4?style=flat-square" alt="Three.js r187" />
    <img src="https://img.shields.io/badge/TypeScript-7.0-3178c6?style=flat-square" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Vite-8-646cff?style=flat-square" alt="Vite 8" />
    <img src="https://img.shields.io/badge/Capacitor-6-119eff?style=flat-square" alt="Capacitor 6" />
    <img src="https://img.shields.io/badge/Architecture-Modular%20Monolith-2ea043?style=flat-square" alt="Modular Monolith" />
  </p>
</div>

---

## Highlights

- **Order-Independent Dual-Grid Town Engine** (`src/town/`): Relaxed dual-quad island grid with deterministic `stacks -> geometry` building synthesis — $C^1$ bell-cast swept eaves, beveled quoins, louvered openings, terracotta/slate tile kits, narrow-alley rose-vine archways, sloped courtyard stone terraces, and lighthouse/clocktower landmarks.
- **AAA-Inspired Stylized Rendering** (`src/render/`):
  - **Telephoto Nyquist & Triplanar PBR**: Procedural seamless periodic `256x256` linear (`NoColorSpace`) PBR maps (`plaster`, `stone`, `wood`, `roof`) with GPU mipmapping and NaN-safe world-space triplanar projection (`src/render/pbrMaps.ts`, `src/render/materials.ts`).
  - **Contact-Hardening Soft Shadows & Crisp Post-FX**: 12+16-tap Vogel-disk PCSS on `BasicShadowMap` (`src/render/pcss.ts`), studio PMREM IBL (`src/render/ibl.ts`), `0.58m` crevice `N8AO`, split post-ACES FidelityFX CAS sharpening, and photo-mode-only tilt-shift (`src/render/post.ts`).
  - **Branching Botanical Foliage**: 2-level wood skeletons with outward spherical-normal `M.leafCard` sprays (`src/nature/trees.ts`, `src/render/leafTexture.ts`).
- **Living Cozy World** (`src/world/`, `src/game/`): Infinite chunked terrain & two-tier ocean depth map, freeform curved/straight roads, ambient villagers/cats/dogs/ducks/trams/retro cars, multi-slot v1 saves (`localStorage`), Base64 share codes (`#share=...`), Polaroid darkroom, and zero-leak CN/EN i18n.
- **Agent-First Engineering**: Strict layered DAG enforced by zero-dependency `npm run check:arch` (`scripts/check-arch.mjs`), progressive-disclosure domain `AGENTS.md` guides, ADRs, and automated regression + doc-hygiene tests.

---

## Quickstart

```bash
npm install
npm run dev          # Local dev server: http://127.0.0.1:5173
```

### Verification & Build Commands

```bash
npm run check:arch   # Architecture fitness gate (layer DAG, cycles, LOC ratchets)
npm run typecheck    # Strict TypeScript check (tsc --noEmit)
node --test tests/*.test.mjs  # Full automated test suite
npm run build        # Production bundle -> dist/
npm run preview      # Preview production build: http://127.0.0.1:4173
```

### Useful URL Flags (Debug & Capture)

| Flag | Values | Effect |
| --- | --- | --- |
| `?q=` | `low` \| `high` \| `ultra` | Quality preset (`ultra` locks high DPR & 4096 shadows) |
| `?t=` | `morning` \| `afternoon` \| `golden` \| `night` | Initial time-of-day atmosphere |
| `?view=` | `hero` \| `close` \| `east` \| `west` \| `top` | Initial camera preset (skips intro) |
| `?fresh=1` | `1` | Start clean without reading `localStorage` |
| `?seed=` | integer | Deterministic island seed override |

---

## Controls

| Action | Mouse / Keyboard | Touch |
| --- | --- | --- |
| Pan / Zoom / Orbit | Drag / Wheel (`+`/`-`) / Right-drag (`Q`/`E`) | 1-finger drag / Pinch / 2-finger rotate |
| Place / Stack / Erase | Left-click / Right-click (`1`–`9` tools, `Shift+1`–`7` colors/roads) | Tap / Long-press |
| Rotate / Delete Entity | `R` (`Shift+R`) / `Delete` | Selection bubble |
| Undo / Redo / Photo Mode | `Ctrl+Z` / `Ctrl+Shift+Z` / `P` | HUD buttons |

---

## Architecture & Rendering Pipeline

```text
RenderPass -> N8AO (0.58m crevice) -> [Selection Outline] -> EffectPass(Bloom, ACES) -> EffectPass(CAS Grade, Vignette) -> [Photo TiltShift]
```

The codebase is organized as a **Modular Monolith** with strict downward layer dependencies (`app -> ui -> game -> town -> world -> build -> nature -> render -> core`). See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full Mermaid DAG, domain codemap, and global invariants.

---

## Agent Quick Index (`llms.txt`-style)

> Start here when onboarding as a human contributor or AI coding agent. Do not scan the whole repository—follow the progressive-disclosure links below.

### Required Context (Read First)
- [HANDOFF_DEV.md](./HANDOFF_DEV.md): Current state snapshot, `Intent -> Target Files -> Guard Test` routing table, and release playbook.
- [ARCHITECTURE.md](./ARCHITECTURE.md): System layer DAG, domain codemap, and 6 global invariants (SSOT).
- [docs/DOCS_STANDARD.md](./docs/DOCS_STANDARD.md): Binding documentation quality & sync contract for all future PRs.

### Domain Guides (Read Only When Editing That Domain)
- [src/render/AGENTS.md](./src/render/AGENTS.md): Triplanar PBR, PCSS, IBL, leaf cards, split post-ACES CAS.
- [src/town/AGENTS.md](./src/town/AGENTS.md): Dual-grid handedness, `Town.env`, roofs, contextual magic.
- [src/nature/AGENTS.md](./src/nature/AGENTS.md): 2-level branching trees, `M.leafCard`, grass, rocks.
- [src/world/AGENTS.md](./src/world/AGENTS.md): Terrain, water, roads, and `src/world/life/` Strangler split.
- [src/game/AGENTS.md](./src/game/AGENTS.md): Gameplay tools, `Batcher`, v1 save schema, `EventBus` boundaries.
- [src/ui/AGENTS.md](./src/ui/AGENTS.md): HUD, toolbar, nameplates, CN/EN i18n rules.

### Architecture Decision Records (Explanation)
- [docs/adr/0001-dual-grid-handedness-and-order-independence.md](./docs/adr/0001-dual-grid-handedness-and-order-independence.md)
- [docs/adr/0002-telephoto-nyquist-and-triplanar-pbr.md](./docs/adr/0002-telephoto-nyquist-and-triplanar-pbr.md)
- [docs/adr/0003-pcss-basic-shadowmap-and-post-aces-cas.md](./docs/adr/0003-pcss-basic-shadowmap-and-post-aces-cas.md)
- [docs/adr/0004-branching-foliage-cards-and-spherical-normals.md](./docs/adr/0004-branching-foliage-cards-and-spherical-normals.md)
