import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcBasePixelRatio,
  maxDprForQuality,
  resolveQuality,
} from '../src/app/bootConfig.ts';
import { VIEWS, computeResponsiveView } from '../src/app/views.ts';

test('resolveQuality prioritizes URL query param, then saved quality, then mobile/desktop default', () => {
  assert.equal(resolveQuality(new URLSearchParams('q=ultra'), 'low', true), 'ultra');
  assert.equal(resolveQuality(new URLSearchParams('q=low'), 'ultra', false), 'low');
  assert.equal(resolveQuality(new URLSearchParams(''), 'ultra', true), 'ultra');
  assert.equal(resolveQuality(new URLSearchParams(''), null, true), 'low');
  assert.equal(resolveQuality(new URLSearchParams(''), null, false), 'high');
});

test('calcBasePixelRatio enforces ultra/high/low DPR caps and pixel budgets', () => {
  assert.equal(maxDprForQuality('ultra'), 2);
  assert.equal(maxDprForQuality('high'), 1.5);
  assert.equal(maxDprForQuality('low'), 1.15);

  // 1280x720 at DPR 2 on ultra: 2^2 * 921,600 = 3.68M <= 6.4M -> stays 2
  assert.equal(calcBasePixelRatio('ultra', 2, 1280, 720), 2);
  // 1280x720 at DPR 2 on low: sqrt(1.25M / 921.6k) ≈ 1.164 > 1.15 -> capped by maxDpr at 1.15
  assert.equal(calcBasePixelRatio('low', 2, 1280, 720), 1.15);
  // 2560x1440 at DPR 2 on high: sqrt(3.6M / 3.686M) ≈ 0.988 < 1.5 -> capped by pixel budget
  const budgeted = calcBasePixelRatio('high', 2, 2560, 1440);
  assert.ok(budgeted > 0.95 && budgeted < 1.0, `Expected pixel-budgeted DPR ~0.988, got ${budgeted}`);
  // Huge 4K screen on low stays >= 0.75 floor
  assert.ok(calcBasePixelRatio('low', 2, 3840, 2160) >= 0.75);
});

test('computeResponsiveView preserves preset on landscape and pulls back on portrait', () => {
  const land = computeResponsiveView('hero', 1440, 900);
  assert.deepEqual(land.pos.toArray(), VIEWS.hero.pos);
  assert.deepEqual(land.target.toArray(), VIEWS.hero.target);

  const port = computeResponsiveView('hero', 390, 844);
  const landDist = land.pos.distanceTo(land.target);
  const portDist = port.pos.distanceTo(port.target);
  assert.ok(portDist > landDist * 1.5, 'Portrait view should zoom back to keep island framed');
});
