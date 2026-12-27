# `src/ui/` — Local Agent Guide

**Layer:** `ui` (allowed deps: `core`, `render`, `nature`, `build`, `world`, `town`, `game`). UI is a pure presentation/input shell over `game` and `world`.

## Responsibilities
- `ui.ts`: Top-level HUD orchestration, photo mode toggle, quality/time-of-day controls.
- `toolbar.ts`: Build palette, brush/color/species selectors, and mobile-friendly drawer (**1,355 LOC ratcheted**).
- `nameplate.ts`: Town/island naming, badges, and share UI (**1,173 LOC ratcheted**).
- `chirper.ts`, `noticeboard.ts`, `guide.ts`, `title.ts`, `privacy.ts`: Ambient town feed, notices, onboarding guide, and title screen.

## Hard Invariants (Do Not Break)
- **No geometry or simulation logic in `ui/`**: Keep Three.js mesh construction in `build/`, `nature/`, `town/`, or `world/`; UI should only invoke `game` actions or read view-model state.
- **No reverse coupling**: Do not let `game/` import new symbols from `ui/`; pass callbacks or events from `main.ts` / `ui/`.
- **Localization**: Route user-facing strings through `src/core/i18n.ts`.

## Verification
Run `npm run typecheck` and `npm run check:arch`.
