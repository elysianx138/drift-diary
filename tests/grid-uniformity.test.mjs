import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { Grid } = await vite.ssrLoadModule('/src/town/grid.ts');

function stats(arr) {
  const mean = arr.reduce((s, x) => s + x, 0) / arr.length;
  const std = Math.sqrt(arr.reduce((s, x) => s + (x - mean) ** 2, 0) / arr.length);
  const sorted = [...arr].sort((a, b) => a - b);
  return {
    min: sorted[0],
    max: sorted[sorted.length - 1],
    mean,
    cv: std / mean,
    ratio: sorted[sorted.length - 1] / sorted[0],
  };
}

test('sizing-field relaxation keeps all quads non-inverted and improves area/edge uniformity', () => {
  const g = new Grid(42);
  const ids = g.inRect(-30, -30, 30, 30);
  const v4Areas = [];
  const edges = [];

  for (const id of ids) {
    const c = g.cell(id);
    const n = c.cx.length;
    assert.ok(n >= 3, `cell ${id} should have at least 3 corners`);
    let signed = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      signed += c.cx[i] * c.cz[j] - c.cx[j] * c.cz[i];
      edges.push(Math.hypot(c.cx[j] - c.cx[i], c.cz[j] - c.cz[i]));
    }
    assert.ok(signed > 0, `cell ${id} should preserve CCW winding, got signed=${signed}`);
    const area = signed * 0.5;
    assert.ok(area > 1.5, `cell ${id} collapsed to area ${area}`);
    if (n === 4) v4Areas.push(area);
  }

  const v4Stats = stats(v4Areas);
  const edgeStats = stats(edges);
  assert.ok(v4Stats.cv < 0.19, `4-valent area CV too high: ${v4Stats.cv.toFixed(3)}`);
  assert.ok(v4Stats.ratio < 2.6, `4-valent area max/min ratio too high: ${v4Stats.ratio.toFixed(2)}`);
  assert.ok(edgeStats.cv < 0.13, `edge CV too high: ${edgeStats.cv.toFixed(3)}`);
  assert.ok(edgeStats.ratio < 2.1, `edge max/min ratio too high: ${edgeStats.ratio.toFixed(2)}`);
});

test('grid cell IDs and positions remain deterministic across repeated instances', () => {
  const a = new Grid(1001);
  const b = new Grid(1001);
  const idsA = a.inRect(-20, -20, 20, 20).sort((x, y) => x - y);
  const idsB = b.inRect(-20, -20, 20, 20).sort((x, y) => x - y);
  assert.deepEqual(idsA, idsB);
  for (const id of idsA) {
    assert.deepEqual(a.pos(id), b.pos(id));
  }
});
