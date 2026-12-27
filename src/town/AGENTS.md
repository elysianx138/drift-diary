# `src/town/` — Local Agent Guide

**Layer:** `town` (allowed deps: `core`, `render`, `nature`, `build`, `world`). Note: `blocks.ts` is a legacy game-controller bridge with ratcheted edges to `game/` — do not add new `town -> game` imports.

## Responsibilities
- `grid.ts`: Relaxed dual-quad organic island grid & cell topology.
- `town.ts`: Pure procedural town builder (`stacks -> geometry`), `Town.env` external floor-count cache, ground height delegation (`this.ctx.ground`).
- `building.ts`, `roof.ts`, `residential.ts`, `shops.ts`, `acc.ts`: Architectural kits (bevels, $C^1$ bell-cast eaves, rafters, scalloped bargeboards, quoins, louvered openings, tile kits).
- `magic.ts`: Contextual adjacency magic (narrow-alley rose-vine archways, sloped circular stone courtyard terraces, plinth moss/clover grounding).
- `blocks.ts`: Interactive block placement/removal bridge and terrain halo updates.

## Hard Invariants (Do Not Break)
- **Order independence (`docs/adr/0001`)**: `Town` geometry must depend solely on current `stacks` and probed `Town.env` floor counts — never on build order, unprobed cells, or external block colors.
- **Right-handed frames**: Always build local wall/cell bases with `_X = _up × _N` (`det = +1`) so face winding is outward.
- **Single-arch election**: Use `electArchForMidCell` for multi-pair alley cells and purely geometric `pierClearsWallDoors` for stoop/canopy clearance.
- **Plinth grounding order**: Call `buildPlinthGrounding` *after* `ctx.clearProbes()` so diagonal plinth probes are not wiped.
- **Ground sampling**: Route `Town.floorY` through `this.ctx.ground` (never bypass to raw terrain).

## Verification
Run `node --test tests/architecture-kit.test.mjs tests/contextual-magic.test.mjs` and `npm run check:arch`.
