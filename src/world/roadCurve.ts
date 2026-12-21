/**
 * Pure 2D curve helpers for road branches.
 * - Straight runs snap cleanly to a 2-point line (no Bézier wobble).
 * - Curved runs adaptively subdivide based on bend deviation.
 * - Arc-length sampling interpolates vertex tangents for twist-free prop placement.
 */

export type Pt2 = [number, number];

export interface CurveSample {
  x: number;
  z: number;
  tx: number;
  tz: number;
  s: number;
}

/** Perpendicular distance from point `c` to the infinite line through `a` and `b`. */
function perpDist(a: Pt2, c: Pt2, b: Pt2): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return Math.hypot(c[0] - a[0], c[1] - a[1]);
  return Math.abs((c[0] - a[0]) * dz - (c[1] - a[1]) * dx) / len;
}

/**
 * Sample a quadratic Bézier curve from `a` to `b` via control point `c`.
 * When `c` lies within `straightTol` of the straight line `a–b`, emits a
 * true 2-point straight segment; otherwise adaptively chooses segment count.
 */
export function roadQuadCurve(
  a: Pt2,
  c: Pt2,
  b: Pt2,
  minSegs = 6,
  straightTol = 0.14,
): Pt2[] {
  const dev = perpDist(a, c, b);
  if (dev <= straightTol) {
    return [
      [a[0], a[1]],
      [b[0], b[1]],
    ];
  }
  const segs = Math.max(minSegs, Math.min(12, Math.ceil(minSegs + dev * 3)));
  const out: Pt2[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const u = 1 - t;
    out.push([
      u * u * a[0] + 2 * u * t * c[0] + t * t * b[0],
      u * u * a[1] + 2 * u * t * c[1] + t * t * b[1],
    ]);
  }
  return out;
}

/** Smooth per-vertex unit tangents along a polyline (parallel-transport friendly in 2D). */
function smoothTangents(pts: Pt2[]): Pt2[] {
  const n = pts.length;
  const tangents: Pt2[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[Math.min(n - 1, i + 1)];
    const dx = p1[0] - p0[0];
    const dz = p1[1] - p0[1];
    const len = Math.hypot(dx, dz) || 1;
    tangents[i] = [dx / len, dz / len];
  }
  return tangents;
}

/** Sample a polyline at uniform arc-length intervals with continuously interpolated tangents. */
export function sampleSmoothPolyline(pts: Pt2[], step: number, startOff = 0): CurveSample[] {
  if (pts.length < 2) return [];
  const tangents = smoothTangents(pts);
  const out: CurveSample[] = [];
  let acc = 0;
  let next = startOff;

  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;
    const ux = dx / len;
    const uz = dz / len;
    const t0 = tangents[i];
    const t1 = tangents[i + 1];

    while (next <= acc + len + 1e-5) {
      const d = Math.max(0, next - acc);
      const frac = Math.max(0, Math.min(1, d / len));
      let tx = t0[0] + (t1[0] - t0[0]) * frac;
      let tz = t0[1] + (t1[1] - t0[1]) * frac;
      const tl = Math.hypot(tx, tz);
      if (tl > 1e-4) {
        tx /= tl;
        tz /= tl;
      } else {
        tx = ux;
        tz = uz;
      }
      out.push({ x: ax + ux * d, z: az + uz * d, tx, tz, s: next });
      next += step;
    }
    acc += len;
  }
  return out;
}
