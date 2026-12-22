import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { RURAL_VARIANTS, nextRuralUpgrade } = await vite.ssrLoadModule('/src/build/rural.ts');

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
