import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { roadQuadCurve, sampleSmoothPolyline } = await vite.ssrLoadModule('/src/world/roadCurve.ts');

test('nearly collinear road branches snap to strictly collinear subdivided points', () => {
  const pts = roadQuadCurve([0, 0], [2.5, 0.08], [5, 0], 6);
  assert.equal(pts.length, 7);
  assert.deepEqual(pts[0], [0, 0]);
  assert.deepEqual(pts[pts.length - 1], [5, 0]);
  for (const [, z] of pts) {
    assert.ok(Math.abs(z) < 1e-9, `expected strictly collinear point, got z=${z}`);
  }
  const spoke = roadQuadCurve([0, 0], [1.6, 0], [3.2, 0], 3);
  assert.equal(spoke.length, 4);
  for (const [, z] of spoke) {
    assert.ok(Math.abs(z) < 1e-9);
  }
});

test('collinear overshoot control points are not snapped straight', () => {
  const pts = roadQuadCurve([0, 0], [5, 0], [1, 0], 6);
  assert.ok(pts.length > 7, `expected overshoot curve to subdivide, got ${pts.length}`);
  assert.ok(pts.some(([x]) => x > 1.5), 'expected curve to bend outward toward overshoot control point');
});

test('sampleSmoothPolyline handles duplicates and 180-degree reversals without NaN', () => {
  const samples = sampleSmoothPolyline([[0, 0], [0, 0], [1, 0], [0, 0]], 0.4, 0.1);
  assert.ok(samples.length > 0);
  for (const s of samples) {
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z));
    assert.ok(Math.abs(Math.hypot(s.tx, s.tz) - 1) < 1e-6);
  }
});

test('curved road branches subdivide adaptively based on bend deviation', () => {
  const gentle = roadQuadCurve([0, 0], [2.5, 0.6], [5, 0], 6);
  const sharp = roadQuadCurve([0, 0], [2.5, 2.4], [5, 0], 6);
  assert.ok(gentle.length >= 7, `expected gentle curve to subdivide, got ${gentle.length}`);
  assert.ok(sharp.length > gentle.length, `expected sharp curve (${sharp.length}) to subdivide more than gentle (${gentle.length})`);
  assert.ok(sharp.length <= 13, `subdivision should stay bounded, got ${sharp.length}`);
});

test('sampleSmoothPolyline produces unit tangents that change smoothly around bends', () => {
  const curve = roadQuadCurve([0, 0], [0, 4], [4, 4], 6);
  const samples = sampleSmoothPolyline(curve, 0.5, 0.25);
  assert.ok(samples.length > 6);
  let maxTurnDeg = 0;
  for (let i = 0; i < samples.length; i++) {
    const { tx, tz } = samples[i];
    assert.ok(Math.abs(Math.hypot(tx, tz) - 1) < 1e-6, 'tangent must be unit length');
    if (i > 0) {
      const prev = samples[i - 1];
      const dot = Math.max(-1, Math.min(1, prev.tx * tx + prev.tz * tz));
      const deg = (Math.acos(dot) * 180) / Math.PI;
      maxTurnDeg = Math.max(maxTurnDeg, deg);
    }
  }
  assert.ok(maxTurnDeg < 20, `expected smooth tangent turn per step, got ${maxTurnDeg.toFixed(1)}°`);
});
