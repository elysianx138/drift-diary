import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  logLevel: 'error',
});
after(() => vite.close());

const { shingleGeometry, SHINGLE_SIZE } = await vite.ssrLoadModule('/src/build/kit.ts');
const { roofRise, roofSlopeAt, shingleKindForColor, SLOPE } = await vite.ssrLoadModule('/src/town/roof.ts');
const { buildTownHouse } = await vite.ssrLoadModule('/src/town/building.ts');
const { GRID } = await vite.ssrLoadModule('/src/world/land.ts');

test('bell-cast roof profile meets wall eave at zero, flares eaves upward, and increases slope monotonically', () => {
  assert.ok(Math.abs(roofRise(0)) < 1e-9, `roofRise(0) must be 0 at wall line, got ${roofRise(0)}`);
  // At outer overhang (-0.40m), bell-cast flare lifts the eave higher than a straight 50-deg plane
  assert.ok(roofRise(-0.4) > -0.4 * SLOPE + 0.08, 'outer eave should flare gently upward');

  const sEave = roofSlopeAt(-0.4);
  const sWall = roofSlopeAt(0);
  const sMid = roofSlopeAt(0.6);
  const sHigh = roofSlopeAt(1.4);
  assert.ok(sEave > 0.5 && sEave < sWall, 'eave slope should be positive and shallower than wall line');
  assert.ok(sWall < sMid && sMid < sHigh && sHigh < SLOPE, 'slope should increase smoothly toward ridge');

  // Verify C1 derivative consistency across (-inf, +inf), including d < -OVER.eave (-0.4)
  const eps = 1e-5;
  for (const d of [-0.52, -0.4, -0.2, 0, 0.5, 1.2]) {
    const numSlope = (roofRise(d + eps) - roofRise(d - eps)) / (2 * eps);
    assert.ok(Math.abs(numSlope - roofSlopeAt(d)) < 1e-4, `C1 slope mismatch at d=${d}`);
  }
});

test('shingleKindForColor differentiates terracotta barrel tiles from beaver-tail slate shingles', () => {
  assert.equal(shingleKindForColor('#d27358'), 'tileLite');
  assert.equal(shingleKindForColor('#e08a6d'), 'tileLite');
  assert.equal(shingleKindForColor('#4f8d93'), 'scaleLite');
  assert.equal(shingleKindForColor('#6d8394'), 'scaleLite');
  assert.equal(shingleKindForColor('#4b7f6e'), 'scaleLite');

  for (const kind of ['tileLite', 'scaleLite']) {
    assert.ok(SHINGLE_SIZE[kind].w > 0.28 && SHINGLE_SIZE[kind].step > 0.18);
    const geo = shingleGeometry(kind);
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    assert.ok(pos.count > 20);
    assert.equal(pos.count, nor.count);
    for (let i = 0; i < pos.array.length; i++) {
      assert.ok(Number.isFinite(pos.array[i]), `${kind} position NaN at ${i}`);
      assert.ok(Number.isFinite(nor.array[i]), `${kind} normal NaN at ${i}`);
    }
  }
});

test('buildTownHouse assembles beveled quoins, louvers, rafters, barrel ridge caps, and mixed shingle kits cleanly', () => {
  const v0 = GRID.at(0, 0);
  const v1 = GRID.cell(v0).nbr.find((u) => u >= 0);
  assert.ok(v0 >= 0 && v1 !== undefined && v1 >= 0, 'found valid adjacent interior grid cells');

  // v0: 2-story terracotta cottage (index 6), v1: 1-story slate/teal balcony home wing (index 7)
  const stacks = new Map([
    [v0, [6, 6]],
    [v1, [7]],
  ]);
  const ctx = {
    grid: GRID,
    stack: (v) => stacks.get(v) ?? [],
    ground: () => 1.2,
    pathDistance: () => 2.2,
    free: () => true,
  };

  const built = buildTownHouse(ctx, [v0, v1], 1.5, 'test-manor');
  const names = [];
  built.group.traverse((obj) => {
    if (obj.name) names.push(obj.name);
    if (obj.isInstancedMesh) {
      assert.equal(obj.userData.sharedGeo, true, `instanced mesh ${obj.name} must tag sharedGeo`);
    }
    if (obj.isMesh) {
      const geo = obj.geometry;
      const pos = geo.attributes.position;
      const nor = geo.attributes.normal;
      assert.ok(pos && pos.count > 0, `mesh ${obj.name} has vertices`);
      for (let i = 0; i < Math.min(pos.array.length, 300); i++) {
        assert.ok(Number.isFinite(pos.array[i]), `mesh ${obj.name} finite vertex`);
      }
      // Verify right-handed triangle winding agrees with outward vertex normals (guards against det < 0 reflections)
      if (geo.index && nor) {
        const idx = geo.index.array;
        let inverted = 0;
        for (let t = 0; t < idx.length; t += 3) {
          const a = idx[t] * 3;
          const b = idx[t + 1] * 3;
          const c = idx[t + 2] * 3;
          const ux = pos.array[b] - pos.array[a];
          const uy = pos.array[b + 1] - pos.array[a + 1];
          const uz = pos.array[b + 2] - pos.array[a + 2];
          const vx = pos.array[c] - pos.array[a];
          const vy = pos.array[c + 1] - pos.array[a + 1];
          const vz = pos.array[c + 2] - pos.array[a + 2];
          const cx = uy * vz - uz * vy;
          const cy = uz * vx - ux * vz;
          const cz = ux * vy - uy * vx;
          const nx = nor.array[a] + nor.array[b] + nor.array[c];
          const ny = nor.array[a + 1] + nor.array[b + 1] + nor.array[c + 1];
          const nz = nor.array[a + 2] + nor.array[b + 2] + nor.array[c + 2];
          if (cx * nx + cy * ny + cz * nz < -1e-7) inverted++;
        }
        assert.equal(inverted, 0, `mesh ${obj.name} has ${inverted} inverted-winding triangles`);
      }
    }
  });

  assert.ok(names.includes('test-manor-plaster'));
  assert.ok(names.includes('test-manor-wood'));
  assert.ok(names.includes('test-manor-stone'));
  assert.ok(names.includes('test-manor-shingles-tileLite'), 'expected terracotta barrel shingles on main 2F block');
  assert.ok(names.includes('test-manor-shingles-scaleLite'), 'expected beaver-tail slate shingles on teal 1F wing');
  assert.ok(names.includes('test-manor-ridge'), 'expected sculpted barrel ridge cap InstancedMesh');
});
