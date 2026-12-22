import * as THREE from 'three';
import { cyl, rbox, sphere, stoneBox, T, vary } from '../core/geo';
import { Rng } from '../core/rng';
import { P } from '../core/palette';
import { Kit } from './kit';

/** Entity `lamp` variant IDs for the Rural Starter set (100% compatible with SaveData v1). */
export const RURAL_VARIANTS = {
  hutLv1: 20,
  farmhouseLv2: 21,
  homesteadLv3: 22,
  veggiePlot: 23,
  wheatField: 24,
} as const;

/** Return the next upgrade variant for an upgradable rural building, or null if max/non-upgradable. */
export function nextRuralUpgrade(variant: number): number | null {
  if (variant === RURAL_VARIANTS.hutLv1) return RURAL_VARIANTS.farmhouseLv2;
  if (variant === RURAL_VARIANTS.farmhouseLv2) return RURAL_VARIANTS.homesteadLv3;
  return null;
}

/**
 * Modular additive rural cottage builder:
 * - Lv.1: humble cob/timber hut with layered golden thatch roof
 * - Lv.2: + stone chimney, framed glowing windows, firewood stack & water bucket
 * - Lv.3: + side wooden porch/shed, split-rail yard fence, flower boxes, hay bale & warm lantern
 */
export function buildRuralCottage(kit: Kit, level: 1 | 2 | 3, rng: Rng): void {
  const wallCol = level === 1 ? '#efe5d0' : level === 2 ? '#f4ecda' : '#f5eedc';
  const thatchBase = level === 1 ? '#d4bc84' : '#c9ae74';
  const thatchDark = '#b89a60';
  const timber = P.wood;
  const timberDark = P.woodDark;
  const stone = P.stoneWarm;

  // --- Lv.1 Base: foundation, cob walls, corner timber posts, thatch gable roof, door ---
  const w = 2.3;
  const h = 1.5;
  const d = 1.9;

  // Stone plinth foundation
  kit.stone.add(stoneBox(1, 0.14), {
    m: T(0, 0.13, 0, 0, 0, 0, w + 0.24, 0.26, d + 0.24),
    color: stone,
  });

  // Main warm plaster/cob body
  kit.plaster.add(rbox(w, h, d, 0.05), {
    m: T(0, 0.26 + h / 2, 0),
    color: wallCol,
  });

  // Corner timber posts + horizontal tie beam
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      kit.wood.add(rbox(0.14, h + 0.06, 0.14, 0.02), {
        m: T(sx * (w / 2 - 0.02), 0.26 + h / 2, sz * (d / 2 - 0.02)),
        color: timberDark,
      });
    }
  }
  kit.wood.add(rbox(w + 0.12, 0.12, d + 0.12, 0.02), {
    m: T(0, 0.26 + h - 0.04, 0),
    color: timber,
  });

  // Gable triangle fillers (front & back along X)
  const roofBaseY = 0.26 + h;
  const ridgeH = 1.05;
  for (const sx of [-1, 1]) {
    for (let step = 0; step < 4; step++) {
      const frac = step / 4;
      const sw = d * (1 - frac * 0.86);
      const sh = ridgeH / 4 + 0.03;
      kit.plaster.add(rbox(0.14, sh, sw, 0.02), {
        m: T(sx * (w / 2 - 0.07), roofBaseY + frac * ridgeH + sh / 2 - 0.04, 0),
        color: wallCol,
      });
    }
  }

  // Layered pitched thatch roof (two slopes along Z, ridge along X)
  const pitch = Math.atan2(ridgeH, d / 2 + 0.28);
  const slopeLen = Math.hypot(ridgeH, d / 2 + 0.28) + 0.14;
  const roofW = w + 0.56;
  for (const sz of [-1, 1]) {
    const midZ = sz * ((d / 2 + 0.28) * 0.5);
    const midY = roofBaseY + ridgeH * 0.5 + 0.02;
    kit.roof.add(rbox(roofW, 0.18, slopeLen, 0.05), {
      m: T(0, midY, midZ, sz * pitch, 0, 0),
      color: level === 3 ? P.roofTerracotta : thatchBase,
    });
    // Lower thatch eave layer for cozy thick silhouette
    kit.roof.add(rbox(roofW + 0.08, 0.11, slopeLen * 0.45, 0.04), {
      m: T(0, roofBaseY + 0.18, sz * (d / 2 + 0.12), sz * pitch, 0, 0),
      color: level === 3 ? P.roofCoral : thatchDark,
    });
  }
  // Ridge log / ridge tiles
  kit.wood.add(cyl(0.08, 0.08, roofW + 0.16, 8), {
    m: T(0, roofBaseY + ridgeH + 0.06, 0, 0, 0, Math.PI / 2),
    color: level === 3 ? P.roofTerracotta : timberDark,
  });

  // Rustic wooden front door + doorstep
  kit.wood.add(rbox(0.68, 1.06, 0.1, 0.02), {
    m: T(0, 0.26 + 0.53, d / 2 + 0.02),
    color: timber,
  });
  kit.wood.add(rbox(0.8, 1.14, 0.06, 0.02), {
    m: T(0, 0.26 + 0.57, d / 2 - 0.01),
    color: timberDark,
  });
  kit.stone.add(stoneBox(1, 0.14), {
    m: T(0, 0.12, d / 2 + 0.28, 0, 0, 0, 0.96, 0.16, 0.44),
    color: P.stone,
  });

  if (level < 2) {
    // Simple tiny side window for Lv.1
    kit.glass.add(rbox(0.06, 0.42, 0.42, 0.01), {
      m: T(w / 2 + 0.01, 0.96, 0),
      color: P.glass,
      attrs: { glow: 0.7 },
    });
    kit.wood.add(rbox(0.08, 0.5, 0.5, 0.015), {
      m: T(w / 2 - 0.01, 0.96, 0),
      color: timberDark,
    });
    return;
  }

  // --- Lv.2 Additions: stone chimney, paned windows with shutters, firewood stack, bucket ---
  // Stone chimney + cap
  kit.stone.add(stoneBox(1, 0.1), {
    m: T(-0.68, roofBaseY + 0.72, -0.36, 0, 0, 0, 0.44, 1.25, 0.44),
    color: P.stone,
  });
  kit.stone.add(rbox(0.54, 0.1, 0.54, 0.02), {
    m: T(-0.68, roofBaseY + 1.38, -0.36),
    color: P.stoneDark,
  });

  // Front & side glowing windows + sage shutters
  for (const sx of [-1, 1]) {
    const wx = sx * 0.74;
    kit.glass.add(rbox(0.42, 0.48, 0.06, 0.01), {
      m: T(wx, 0.98, d / 2 + 0.02),
      color: P.glass,
      attrs: { glow: 0.9 },
    });
    kit.wood.add(rbox(0.5, 0.56, 0.04, 0.015), {
      m: T(wx, 0.98, d / 2 + 0.0),
      color: P.trimWhite,
    });
    kit.wood.add(rbox(0.16, 0.5, 0.05, 0.015), {
      m: T(wx + sx * 0.3, 0.98, d / 2 + 0.03),
      color: P.shutterSage,
    });
  }
  for (const sx of [-1, 1]) {
    kit.glass.add(rbox(0.06, 0.5, 0.56, 0.01), {
      m: T(sx * (w / 2 + 0.02), 1.0, 0),
      color: P.glass,
      attrs: { glow: 0.85 },
    });
    kit.wood.add(rbox(0.05, 0.58, 0.64, 0.015), {
      m: T(sx * (w / 2), 1.0, 0),
      color: P.trimWhite,
    });
  }

  // Stacked firewood pile on left side
  for (let row = 0; row < 3; row++) {
    const count = 3 - row;
    for (let i = 0; i < count; i++) {
      const lz = (i - (count - 1) / 2) * 0.16;
      const ly = 0.1 + row * 0.13;
      kit.wood.add(cyl(0.065, 0.065, 0.52, 6), {
        m: T(-w / 2 - 0.34, ly, lz, 0, rng.jitter(0.08), Math.PI / 2),
        color: vary(timber, rng, 0.03, 0.02, 0.005),
      });
    }
  }
  // Wooden water bucket near front doorstep
  kit.wood.add(cyl(0.13, 0.1, 0.24, 8), {
    m: T(0.62, 0.14, d / 2 + 0.32),
    color: P.woodLight,
  });

  if (level < 3) return;

  // --- Lv.3 Additions: side wooden porch/shed, split-rail yard fence, flower boxes, hay bale, lantern ---
  // Cozy side wooden shed / porch on +X side
  const sx0 = w / 2 + 0.68;
  kit.wood.add(rbox(1.25, 0.12, 1.55, 0.02), {
    m: T(sx0, 0.14, 0.05),
    color: timber,
  });
  for (const pz of [-0.62, 0.72]) {
    kit.wood.add(rbox(0.11, 1.28, 0.11, 0.02), {
      m: T(w / 2 + 1.22, 0.78, pz),
      color: timberDark,
    });
  }
  kit.roof.add(rbox(1.48, 0.12, 1.72, 0.03), {
    m: T(sx0, 1.56, 0.05, 0, 0, -0.28),
    color: P.roofTerracotta,
  });

  // Split-rail wooden fence along front-left yard (clear of Lv.2 firewood stack at z = -0.16..+0.16)
  const fencePts: [number, number][] = [
    [-1.65, 1.48],
    [-0.95, 1.48],
    [-1.65, 0.88],
    [-1.65, 0.28],
  ];
  for (const [fx, fz] of fencePts) {
    kit.wood.add(rbox(0.09, 0.68, 0.09, 0.015), {
      m: T(fx, 0.34, fz),
      color: timberDark,
    });
  }
  for (const ry of [0.28, 0.52]) {
    kit.wood.add(rbox(0.76, 0.06, 0.05, 0.01), {
      m: T(-1.3, ry, 1.48),
      color: timber,
    });
    kit.wood.add(rbox(0.05, 0.06, 1.24, 0.01), {
      m: T(-1.65, ry, 0.88),
      color: timber,
    });
  }

  // Pastel window flower boxes on front
  for (const sx of [-1, 1]) {
    const wx = sx * 0.74;
    kit.wood.add(rbox(0.56, 0.13, 0.16, 0.02), {
      m: T(wx, 0.67, d / 2 + 0.11),
      color: timber,
    });
    for (let i = -1; i <= 1; i++) {
      kit.leaves.add(sphere(0.09, 6, 4), {
        m: T(wx + i * 0.14, 0.76, d / 2 + 0.12),
        color: P.leaf2,
      });
      kit.flowers.add(sphere(0.055, 5, 4), {
        m: T(wx + i * 0.14, 0.83, d / 2 + 0.14),
        color: i === 0 ? P.flowerYellow : P.flowerPink,
      });
    }
  }

  // Golden hay bale beside the yard
  kit.roof.add(cyl(0.32, 0.32, 0.56, 10), {
    m: T(w / 2 + 0.78, 0.34, 1.25, 0, 0.35, Math.PI / 2),
    color: '#dec582',
  });

  // Warm hanging porch lantern
  const lx = 0.46;
  const ly = 1.46;
  const lz = d / 2 + 0.22;
  kit.metal.add(rbox(0.04, 0.04, 0.24, 0.008), {
    m: T(lx, ly + 0.1, d / 2 + 0.12),
    color: P.iron,
  });
  kit.bulb.add(sphere(0.09, 8, 6), {
    m: T(lx, ly, lz),
    color: P.lampGlow,
  });
  kit.lights.push({ pos: new THREE.Vector3(lx, ly, lz), color: P.lampGlow, intensity: 1.8, distance: 7.5 });
}

/**
 * Raised countryside farmland plot (`veggie` or `wheat`) with timber border and furrowed soil.
 */
export function buildFarmlandPlot(kit: Kit, kind: 'veggie' | 'wheat', rng: Rng): void {
  const pw = 2.3;
  const pd = 1.85;

  // Timber border frame (side rails inset cleanly to avoid coplanar corner Z-fighting)
  for (const sz of [-1, 1]) {
    kit.wood.add(rbox(pw + 0.12, 0.16, 0.11, 0.02), {
      m: T(0, 0.08, sz * (pd / 2)),
      color: P.wood,
    });
  }
  for (const sx of [-1, 1]) {
    kit.wood.add(rbox(0.11, 0.16, pd - 0.11, 0.02), {
      m: T(sx * (pw / 2), 0.08, 0),
      color: P.woodDark,
    });
  }

  // Furrowed warm soil bed + 4 raised soil ridges
  kit.stone.add(rbox(pw - 0.04, 0.11, pd - 0.04, 0.02), {
    m: T(0, 0.055, 0),
    color: '#826348',
  });
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    const rz = -pd * 0.36 + (r / (rows - 1)) * (pd * 0.72);
    kit.stone.add(rbox(pw - 0.22, 0.09, 0.26, 0.04), {
      m: T(0, 0.11, rz),
      color: r % 2 === 0 ? '#8e6e51' : '#7e6045',
    });

    if (kind === 'veggie') {
      const cols = 5;
      for (let c = 0; c < cols; c++) {
        const cx = -pw * 0.38 + (c / (cols - 1)) * (pw * 0.76) + rng.jitter(0.03);
        const cz = rz + rng.jitter(0.02);
        const isCarrot = r % 2 === 1;
        if (isCarrot) {
          kit.flowers.add(cyl(0.045, 0.015, 0.09, 6), {
            m: T(cx, 0.17, cz),
            color: '#dc905e',
          });
          kit.leaves.add(sphere(0.095, 6, 4), {
            m: T(cx, 0.24, cz, 0, 0, 0, 1.0, 0.85, 1.0),
            color: vary(P.leaf2, rng, 0.025, 0.02, 0),
            attrs: { wind: 0.35 },
          });
        } else {
          // Plump countryside cabbage/lettuce head
          kit.leaves.add(sphere(0.14, 7, 5), {
            m: T(cx, 0.21, cz, 0, rng.range(0, Math.PI), 0, 1.15, 0.78, 1.15),
            color: vary(c % 2 === 0 ? P.leaf2 : P.leaf3, rng, 0.02, 0.02, 0),
            attrs: { wind: 0.2 },
          });
        }
      }
    } else {
      // Golden wheat field rows
      const cols = 7;
      for (let c = 0; c < cols; c++) {
        const cx = -pw * 0.4 + (c / (cols - 1)) * (pw * 0.8) + rng.jitter(0.05);
        const cz = rz + rng.jitter(0.04);
        const h = rng.range(0.42, 0.58);
        kit.leaves.add(cyl(0.032, 0.055, h, 5), {
          m: T(cx, 0.12 + h / 2, cz, rng.jitter(0.12), rng.range(0, Math.PI), rng.jitter(0.12)),
          color: vary('#dec170', rng, 0.025, 0.02, 0.005),
          attrs: { wind: 0.65 },
        });
        kit.flowers.add(sphere(0.068, 5, 4), {
          m: T(cx, 0.12 + h, cz, 0, 0, 0, 0.85, 1.45, 0.85),
          color: vary('#e8cf82', rng, 0.02, 0.02, 0),
        });
      }
    }
  }

  // Cute rustic corner accent: watering stake for veggie, mini scarecrow for wheat
  if (kind === 'wheat') {
    const sx = pw / 2 - 0.28;
    const sz = -pd / 2 + 0.26;
    kit.wood.add(cyl(0.035, 0.04, 1.05, 6), { m: T(sx, 0.55, sz), color: P.woodDark });
    kit.wood.add(cyl(0.026, 0.026, 0.74, 6), { m: T(sx, 0.78, sz, 0, 0.25, Math.PI / 2), color: P.wood });
    kit.plaster.add(sphere(0.11, 7, 6), { m: T(sx, 0.98, sz), color: '#f2e4c8' });
    kit.roof.add(cyl(0.04, 0.22, 0.12, 8), { m: T(sx, 1.1, sz), color: '#d4bc84' });
  } else {
    kit.wood.add(cyl(0.03, 0.035, 0.56, 6), { m: T(-pw / 2 + 0.22, 0.3, -pd / 2 + 0.22), color: P.woodDark });
    kit.wood.add(rbox(0.32, 0.16, 0.04, 0.01), { m: T(-pw / 2 + 0.22, 0.54, -pd / 2 + 0.22, 0, 0.35, 0), color: P.woodLight });
  }
}
