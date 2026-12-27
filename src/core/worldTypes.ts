/**
 * Shared pure value-type unions for world surfaces & road/water kinds.
 * Kept in `src/core/` so low-level subsystems (like `core/audio.ts`) never import upward from `src/world/`.
 */

export type RoadKind = 'dirt' | 'stone' | 'brick' | 'garden' | 'modern' | 'wood' | 'rail';
export type WaterKind = 'lake' | 'canal' | 'onsen';
