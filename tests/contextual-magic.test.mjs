import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as THREE from 'three';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  logLevel: 'error',
});
after(() => vite.close());

const { GRID } = await vite.ssrLoadModule('/src/world/land.ts');
const { cellDistance } = await vite.ssrLoadModule('/src/town/grid.ts');
const { buildTownHouse, hash3 } = await vite.ssrLoadModule('/src/town/building.ts');
const { Town } = await vite.ssrLoadModule('/src/town/town.ts');
const { paths } = await vite.ssrLoadModule('/src/world/layout.ts');
const { groundColor, townGround } = await vite.ssrLoadModule('/src/world/terrain.ts');

function assertOutwardWinding(group) {
  group.traverse((obj) => {
    if (!obj.isMesh) return;
    const geo = obj.geometry;
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    if (!geo.index || !pos || !nor) return;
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
  });
}

function stoopDistance(s, x, z) {
  const dx = x - s.x;
  const dz = z - s.z;
  const lz = dx * s.nx + dz * s.nz;
  const lx = dx * s.nz - dz * s.nx;
  const qx = Math.abs(lx) - s.w / 2;
  const qz = Math.abs(lz) - s.d / 2;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
}

function oppositeCellEdge(cm, e) {
  const n = cm.nbr.length;
  let best = -1;
  let bestDot = -0.52;
  for (let j = 0; j < n; j++) {
    if (j === e || (j + 1) % n === e || (e + 1) % n === j) continue;
    const dot = cm.nx[e] * cm.nx[j] + cm.nz[e] * cm.nz[j];
    if (dot < bestDot) {
      bestDot = dot;
      best = j;
    }
  }
  return best;
}

function findCrossStreetPair(wantArchSeedMod3NonZero = false) {
  const candidates = GRID.near(0, 0, 24);
  for (const mid of candidates) {
    const cm = GRID.cell(mid);
    for (let i = 0; i < cm.nbr.length; i++) {
      const opp = oppositeCellEdge(cm, i);
      if (opp <= i || oppositeCellEdge(cm, opp) !== i) continue;
      const a = cm.nbr[i];
      const b = cm.nbr[opp];
      if (a < 0 || b < 0) continue;
      const v = Math.min(a, b);
      const w = Math.max(a, b);
      const cv = GRID.cell(v);
      const cw = GRID.cell(w);
      if (cv.nbr.includes(w)) continue;
      const d = Math.hypot(cw.x - cv.x, cw.z - cv.z);
      if (d < 4.8 || d > 7.1) continue;
      const iv2 = (i + 1) % cm.cx.length;
      const iw2 = (opp + 1) % cm.cx.length;
      const lv = Math.hypot(cm.cx[iv2] - cm.cx[i], cm.cz[iv2] - cm.cz[i]);
      const lw = Math.hypot(cm.cx[iw2] - cm.cx[opp], cm.cz[iw2] - cm.cz[opp]);
      if (lv < 2.2 || lw < 2.2) continue;
      if (wantArchSeedMod3NonZero && hash3(v, w, 313) % 3 === 0) continue;
      return { v, w, mid, mx: cm.x, mz: cm.z };
    }
  }
  throw new Error('No mutual-opposite cross-street cell pair found');
}

function findMultiPairMidCell() {
  for (const mid of GRID.near(0, 0, 60)) {
    const cm = GRID.cell(mid);
    const pairs = [];
    for (let i = 0; i < cm.nbr.length; i++) {
      const opp = oppositeCellEdge(cm, i);
      if (opp <= i || oppositeCellEdge(cm, opp) !== i) continue;
      const a = cm.nbr[i];
      const b = cm.nbr[opp];
      if (a < 0 || b < 0) continue;
      const v = Math.min(a, b);
      const w = Math.max(a, b);
      if (GRID.cell(v).nbr.includes(w)) continue;
      const d = Math.hypot(GRID.cell(w).x - GRID.cell(v).x, GRID.cell(w).z - GRID.cell(v).z);
      if (d >= 4.4 && d <= 7.4) pairs.push([v, w]);
    }
    if (pairs.length >= 2) {
      // Ensure all 4 cells are mutually non-adjacent so they form 4 separate 1-cell houses!
      const flat = pairs.slice(0, 2).flat();
      let disjoint = true;
      for (let i = 0; i < flat.length; i++) {
        for (let j = i + 1; j < flat.length; j++) {
          if (GRID.cell(flat[i]).nbr.includes(flat[j])) disjoint = false;
        }
      }
      if (disjoint) return { mid, cm, pairs: pairs.slice(0, 2) };
    }
  }
  throw new Error('No multi-pair midCell with 4 separate house neighbors found');
}

test('narrow-alley rose archway spawns clear of front-door stoops, skips open meadow, and suppresses modern/rail roads', () => {
  const { v, w, mid, mx, mz } = findCrossStreetPair();
  const prevKind = paths.kindAt;
  try {
    paths.kindAt = () => 'stone';
    const stacks = new Map([
      [v, [6]],
      [w, [7]],
    ]);
    const probedWithRoad = new Set();
    const withRoadCtx = {
      grid: GRID,
      stack: (u) => stacks.get(u) ?? [],
      ground: () => 1.25,
      pathDistance: (x, z) => Math.hypot(x - mx, z - mz) - 1.55,
      free: () => true,
      probe: (u) => probedWithRoad.add(u),
    };

    const withArch = buildTownHouse(withRoadCtx, [v], 1.55, 'alley-house-v');
    const oppHouse = buildTownHouse(withRoadCtx, [w], 1.55, 'alley-house-w');
    assert.ok(probedWithRoad.has(w) && probedWithRoad.has(mid), 'must probe cross-lane neighbor w and lane cell mid');
    assertOutwardWinding(withArch.group);

    // Compare against identical house when no road runs between v and w
    const probedNoRoad = new Set();
    const withoutArch = buildTownHouse(
      { ...withRoadCtx, pathDistance: () => 8.0, probe: (u) => probedNoRoad.add(u) },
      [v],
      1.55,
      'open-house-v',
    );
    assert.ok(!probedNoRoad.has(w), 'must not probe distant cells across open meadow without a road');
    assert.equal(withArch.lights.length, withoutArch.lights.length + 1, 'expected exactly 1 archway keystone lantern light');

    // Verify archway piers (spanHalf along iron arch from keystone lantern center) keep strict clearance from both stoops
    const archLight = withArch.lights[withArch.lights.length - 1];
    const metalMesh = withArch.group.children.find((m) => m.name.endsWith('-metal'));
    assert.ok(metalMesh, 'archway wrought-iron mesh exists');
    const pos = metalMesh.geometry.attributes.position;
    for (const s of [withArch.stoop, oppHouse.stoop]) {
      assert.ok(s, 'house has a front-door stoop');
      // Check every low iron post vertex near ground (1.35..1.95m, above stone pedestal, exclusively belonging to archway posts if near midCell)
      let minPostStoopDist = Infinity;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        if (vy >= 1.75 && vy <= 2.15 && Math.hypot(vx - archLight.pos.x, vz - archLight.pos.z) < 1.65) {
          minPostStoopDist = Math.min(minPostStoopDist, stoopDistance(s, vx, vz));
        }
      }
      assert.ok(minPostStoopDist >= 0.24, `archway iron posts must stay >= 0.24m outside front-door stoop (got ${minPostStoopDist.toFixed(3)}m)`);
    }

    // Verify 'modern' and 'rail' road styles suppress cottage garden rose archways
    for (const blockedKind of ['modern', 'rail']) {
      paths.kindAt = () => blockedKind;
      const suppressed = buildTownHouse(withRoadCtx, [v], 1.55, `alley-${blockedKind}`);
      assert.equal(suppressed.lights.length, withoutArch.lights.length, `${blockedKind} road must suppress cottage rose archway`);
    }
  } finally {
    paths.kindAt = prevKind;
  }
});

test('multi-pair road cell bordered by 4 separate cottages elects at most 1 archway regardless of build order', () => {
  const { mid, cm, pairs } = findMultiPairMidCell();
  const [[v1, w1], [v2, w2]] = pairs;
  const prevDist = paths.distance;
  const prevKind = paths.kindAt;
  const prevHas = paths.hasCell;
  try {
    paths.distance = (x, z) => Math.hypot(x - cm.x, z - cm.z) - 1.65;
    paths.kindAt = () => 'stone';
    paths.hasCell = (u) => u === mid;

    const countArchLights = (town) => {
      let total = 0;
      for (const u of [v1, w1, v2, w2]) {
        const h = town.houseAt(u);
        if (!h) continue;
        for (const l of h.built.lights) {
          if (l.intensity === 1.35 && l.distance === 7.5 && Math.hypot(l.pos.x - cm.x, l.pos.z - cm.z) < 2.6) total++;
        }
      }
      return total;
    };

    // Order A: build pair 2 first, then pair 1
    const townA = new Town();
    townA.ctx.ground = () => 1.25;
    townA.stacks.set(v2, [6]);
    townA.stacks.set(w2, [7]);
    townA.rebuild([v2, w2]);
    const countAfterPair2 = countArchLights(townA);
    assert.ok(countAfterPair2 <= 1, 'at most 1 archway after first pair');

    townA.stacks.set(v1, [6]);
    townA.stacks.set(w1, [7]);
    townA.rebuild([v1, w1]);
    const countOrderA = countArchLights(townA);
    assert.equal(countOrderA, 1, 'exactly 1 archway across 4 separate cottages on multi-pair midCell (no X-crossing duplicate)');

    // Order B: build pair 1 first, then pair 2
    const townB = new Town();
    townB.ctx.ground = () => 1.25;
    townB.stacks.set(v1, [6]);
    townB.stacks.set(w1, [7]);
    townB.rebuild([v1, w1]);
    townB.stacks.set(v2, [6]);
    townB.stacks.set(w2, [7]);
    townB.rebuild([v2, w2]);
    assert.equal(countArchLights(townB), countOrderA, 'archway count is strictly order-independent');
  } finally {
    paths.distance = prevDist;
    paths.kindAt = prevKind;
    paths.hasCell = prevHas;
  }
});

test('L-shaped house on sloped terrain embeds courtyard stone terrace below downhill ground with outward winding', () => {
  let houseCells = null;
  let courtyardCell = -1;
  for (const w of GRID.near(0, 0, 14)) {
    const cw = GRID.cell(w);
    const nbrs = cw.nbr.filter((u) => u >= 0);
    for (let i = 0; i < nbrs.length; i++) {
      const a = nbrs[i];
      const b = nbrs[(i + 1) % nbrs.length];
      if (GRID.cell(a).nbr.includes(b)) {
        houseCells = [a, b].sort((x, y) => x - y);
        courtyardCell = w;
        break;
      }
      const c = GRID.cell(a).nbr.find((u) => u >= 0 && u !== w && GRID.cell(u).nbr.includes(b));
      if (c !== undefined) {
        houseCells = [a, c, b].sort((x, y) => x - y);
        courtyardCell = w;
        break;
      }
    }
    if (houseCells) break;
  }
  assert.ok(houseCells && courtyardCell >= 0, 'found L-wing cells enclosing a courtyard alcove');

  const cw = GRID.cell(courtyardCell);
  const slopedGround = (x, z) => 1.35 + 0.2 * (x - cw.x) + 0.14 * (z - cw.z);
  const stacks = new Map(houseCells.map((u) => [u, [6]]));
  const probed = new Set();
  const built = buildTownHouse(
    {
      grid: GRID,
      stack: (u) => stacks.get(u) ?? [],
      ground: slopedGround,
      pathDistance: () => 4.0,
      free: () => true,
      probe: (u) => probed.add(u),
    },
    houseCells,
    1.85,
    'courtyard-sloped-manor',
  );

  assert.ok(probed.has(courtyardCell), 'courtyard cell must be probed for rebuild when filled');
  assert.ok(built.props.some(([px, pz]) => Math.hypot(px - cw.x, pz - cw.z) < 0.1), 'courtyard terrace registered on sloped ground');
  assertOutwardWinding(built.group);

  // Verify the stone terrace mesh reaches strictly below the lowest downhill terrain elevation on the patio perimeter
  let minPerimGround = Infinity;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    minPerimGround = Math.min(minPerimGround, slopedGround(cw.x + Math.cos(a) * 1.24, cw.z + Math.sin(a) * 1.24));
  }
  const stoneMesh = built.group.children.find((m) => m.name.endsWith('-stone'));
  const pos = stoneMesh.geometry.attributes.position;
  let minPatioStoneY = Infinity;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    if (Math.hypot(vx - cw.x, vz - cw.z) <= 1.35) {
      minPatioStoneY = Math.min(minPatioStoneY, vy);
    }
  }
  assert.ok(
    minPatioStoneY <= minPerimGround - 0.1,
    `terrace skirt bottom (${minPatioStoneY.toFixed(3)}) must embed below downhill ground (${minPerimGround.toFixed(3)})`,
  );
});

test('two-stage terrain plinth halo and Town.trodden AABB smoothly cover the full 1.4m garden verge', () => {
  const prevDist = townGround.distance;
  try {
    const town = new Town();
    const v0 = GRID.at(0, 0);
    town.stacks.set(v0, [6]);
    town.rebuild([v0]);
    const c0 = GRID.cell(v0);
    // Point ~1.2m outside cell c0's bounding box must not be culled to Infinity by Town.trodden
    const td12 = town.trodden(c0.x1 + 1.2, c0.z);
    assert.ok(Number.isFinite(td12) && td12 < 1.5, `Town.trodden must not AABB-clip at 1.2m outside cell (got ${td12})`);

    let dVal = 2.5;
    townGround.distance = () => dVal;
    const far = groundColor(4.0, 4.0, 1.25, 1.0, new THREE.Color()).clone();
    dVal = 0.65;
    const mid = groundColor(4.0, 4.0, 1.25, 1.0, new THREE.Color()).clone();
    dVal = 0.05;
    const inner = groundColor(4.0, 4.0, 1.25, 1.0, new THREE.Color()).clone();

    const diffMidFar = Math.hypot(mid.r - far.r, mid.g - far.g, mid.b - far.b);
    const diffInnerMid = Math.hypot(inner.r - mid.r, inner.g - mid.g, inner.b - mid.b);
    assert.ok(diffMidFar > 0.005, 'outer garden verge differs subtly from far meadow');
    assert.ok(diffInnerMid > 0.01, 'inner plinth contact zone deepens further than outer verge');
  } finally {
    townGround.distance = prevDist;
  }
});

test('Town.env tracks cross-street floor counts and retains plinth grounding probes across clearProbes', () => {
  const { v, w, mid, mx, mz } = findCrossStreetPair(true);
  const prevDist = paths.distance;
  const prevKind = paths.kindAt;
  const prevHas = paths.hasCell;
  try {
    paths.distance = (x, z) => Math.hypot(x - mx, z - mz) - 1.55;
    paths.kindAt = () => 'stone';
    paths.hasCell = (u) => u === mid;

    const makeStubbedTown = () => {
      const t = new Town();
      t.ctx.ground = () => 1.25;
      t.ctx.free = (x, z) => {
        let covered = false;
        for (const u of GRID.near(x, z, 4)) {
          if (cellDistance(GRID.cell(u), x, z) >= 0.1) continue;
          t.ctx.probe(u);
          if (t.floors(u) > 0) covered = true;
        }
        return !covered;
      };
      return t;
    };

    const hasArchLantern = (house) =>
      house.built.lights.some((l) => l.intensity === 1.35 && l.distance === 7.5 && Math.hypot(l.pos.x - mx, l.pos.z - mz) < 2.6);

    const town = makeStubbedTown();
    town.stacks.set(v, [6]);
    town.stacks.set(w, [7]);
    town.rebuild([v, w]);

    const h1 = town.houseAt(v);
    assert.ok(h1, 'house v built at 1F');
    assert.equal(h1.env.get(w), 1, 'Town.env records exact floor count (1) for cross-street neighbor w');
    assert.equal(h1.env.get(mid), 0, 'Town.env records 0 floors for intermediate lane cell');
    assert.ok(hasArchLantern(h1), '1F+1F alley spawns archway keystone lantern on dry ground');
    // Plinth grounding runs AFTER clearProbes, so at least one exterior non-lane neighbor of v is probed into h1.env
    const nonMidNbrs = GRID.cell(v).nbr.filter((u) => u >= 0 && u !== mid);
    assert.ok(
      nonMidNbrs.some((u) => h1.env.has(u)),
      'plinth grounding probes after clearProbes are retained in TownHouse.env',
    );

    // Stack v -> 2F (arch still present because w is 1F), then w -> 2F (arch replaced by 2F string lights!)
    town.stacks.set(v, [6, 6]);
    town.rebuild([v]);
    const hV2W1 = town.houseAt(v);
    assert.ok(hasArchLantern(hV2W1), '2F+1F alley retains archway keystone lantern');

    town.stacks.set(w, [7, 7]);
    const res = town.rebuild([w]);
    assert.ok(res.added.some((h) => h.key === hV2W1.key), 'stacking cross-street neighbor w from 1F -> 2F must rebuild house v');
    const hV2W2 = town.houseAt(v);
    assert.equal(hV2W2.env.get(w), 2, 'rebuilt house v updates env floor count of w to 2');
    assert.ok(!hasArchLantern(hV2W2), '2F+2F non-seed alley replaces 1F rose archway with 2F cross-street string lights');

    // Fresh Town built directly in final 2F+2F state must match light count identically
    const fresh = makeStubbedTown();
    fresh.stacks.set(v, [6, 6]);
    fresh.stacks.set(w, [7, 7]);
    fresh.rebuild([v, w]);
    assert.equal(
      hV2W2.built.lights.length,
      fresh.houseAt(v).built.lights.length,
      'incremental stacking produces identical cross-street magic as order-independent fresh build',
    );

    // Mutating w at constant floor count (1F Bakery [0] -> 1F Sunroom [9]) must also remain strictly order-independent
    const townColorMut = makeStubbedTown();
    townColorMut.stacks.set(v, [6]);
    townColorMut.stacks.set(w, [0]);
    townColorMut.rebuild([v, w]);
    townColorMut.stacks.set(w, [9]);
    townColorMut.rebuild([w]);

    const freshSunroom = makeStubbedTown();
    freshSunroom.stacks.set(v, [6]);
    freshSunroom.stacks.set(w, [9]);
    freshSunroom.rebuild([v, w]);
    assert.equal(
      hasArchLantern(townColorMut.houseAt(v)),
      hasArchLantern(freshSunroom.houseAt(v)),
      'constant-floor-count 1F Bakery [0] -> 1F Sunroom [9] mutation preserves identical archway output',
    );
  } finally {
    paths.distance = prevDist;
    paths.kindAt = prevKind;
    paths.hasCell = prevHas;
  }
});
