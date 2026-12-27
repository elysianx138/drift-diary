import * as THREE from 'three';

export interface ViewPreset {
  pos: [number, number, number];
  target: [number, number, number];
}

export const VIEWS: Record<string, ViewPreset> = {
  hero: { pos: [54, 42, 72], target: [2, 1.5, 1] },
  close: { pos: [24, 16, 32], target: [0, 1.8, 0] },
  east: { pos: [70, 26, 22], target: [16, 1.2, 4] },
  west: { pos: [-68, 34, 38], target: [-4, 2.0, -4] },
  top: { pos: [0.1, 132, 26], target: [0, 0, 0] },
};

/**
 * Compute camera position and look target for a named view preset.
 * On portrait viewports (`aspect < 1`), pulls the telephoto camera back smoothly
 * so the whole floating island stays framed.
 */
export function computeResponsiveView(
  name: string,
  width: number,
  height: number,
): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const v = VIEWS[name] ?? VIEWS.hero;
  const target = new THREE.Vector3(...v.target);
  const pos = new THREE.Vector3(...v.pos);
  const aspect = width / Math.max(1, height);
  if (aspect < 1) {
    pos.sub(target).multiplyScalar(Math.min(2.1, Math.pow(1 / aspect, 0.8))).add(target);
  }
  return { pos, target };
}
