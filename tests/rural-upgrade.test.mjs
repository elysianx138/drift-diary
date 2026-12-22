import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { RURAL_VARIANTS, nextRuralUpgrade, buildRuralCottage, buildFarmlandPlot } = await vite.ssrLoadModule('/src/build/rural.ts');
const { Kit } = await vite.ssrLoadModule('/src/build/kit.ts');
const { Rng } = await vite.ssrLoadModule('/src/core/rng.ts');

test('rural cottage upgrade chain progresses Lv.1 -> Lv.2 -> Lv.3 and caps cleanly', () => {
  assert.equal(nextRuralUpgrade(RURAL_VARIANTS.hutLv1), RURAL_VARIANTS.farmhouseLv2);
  assert.equal(nextRuralUpgrade(RURAL_VARIANTS.farmhouseLv2), RURAL_VARIANTS.homesteadLv3);
  assert.equal(nextRuralUpgrade(RURAL_VARIANTS.homesteadLv3), null);
});

test('non-upgradable farmland plots and legacy variants return null', () => {
  assert.equal(nextRuralUpgrade(RURAL_VARIANTS.veggiePlot), null);
  assert.equal(nextRuralUpgrade(RURAL_VARIANTS.wheatField), null);
  assert.equal(nextRuralUpgrade(0), null);
  assert.equal(nextRuralUpgrade(15), null);
});

test('buildRuralCottage Lv.1-3 and buildFarmlandPlot generate finite non-empty geometry', () => {
  const countVerts = (group) => {
    let total = 0;
    group.traverse((o) => {
      if (!o.isMesh) return;
      const pos = o.geometry.getAttribute('position');
      assert.ok(pos && pos.count > 0);
      for (let i = 0; i < pos.count; i++) {
        assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)));
      }
      total += pos.count;
    });
    return total;
  };

  const counts = [];
  for (const lvl of [1, 2, 3]) {
    const kit = new Kit();
    buildRuralCottage(kit, lvl, new Rng(100 + lvl));
    counts.push(countVerts(kit.build(`hut-${lvl}`)));
  }
  assert.ok(counts[0] > 0 && counts[1] > counts[0] && counts[2] > counts[1], 'higher cottage levels should add geometry');

  for (const kind of ['veggie', 'wheat']) {
    const kit = new Kit();
    buildFarmlandPlot(kit, kind, new Rng(200));
    assert.ok(countVerts(kit.build(`farm-${kind}`)) > 0);
  }
});
