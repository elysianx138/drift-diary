# ADR 0001: Dual-Grid Handedness & Order-Independent Town Generation

- **Status:** Accepted
- **Scope:** `src/town/town.ts`, `src/town/grid.ts`, `src/town/building.ts`, `src/town/magic.ts`

## Context
Drift Diary places procedural buildings on a relaxed dual-quad grid where players can add, remove, and restyle blocks in any order. Early prototypes suffered from inside-out faces on irregular quads, non-deterministic archway crossings on 4/5/6-sided alley cells, and plinth moss disappearing when `ctx.clearProbes()` ran.

## Decision
1. **Pure Order-Independent Function:** `Town` computes geometry strictly as a deterministic function of `stacks -> geometry`. External cell queries are recorded in `Town.env: Map<number, number>` (floor counts only). Generators must never branch on unprobed cells or external block colors.
2. **Right-Handed Local Frames (`det = +1`):** Wall and quad bases must construct `_X = _up × _N` so local-to-world transforms preserve outward triangle winding across arbitrary relaxed dual quads.
3. **Deterministic Adjacency Election:** Multi-pair alley cells elect at most one archway via `electArchForMidCell`, and pier placement checks stoop/canopy clearance purely geometrically via `pierClearsWallDoors`.
4. **Probe & Ground Ordering:** `Town.floorY` always routes through `this.ctx.ground`, and `buildPlinthGrounding` runs *after* `ctx.clearProbes()` so diagonal plinth probes survive.

## Consequences
- Save/load and undo/redo produce bit-for-bit consistent town geometry regardless of placement order.
- New contextual magic rules in `src/town/magic.ts` must respect `Town.env` and be verified by `tests/contextual-magic.test.mjs`.
