import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_LOC,
  analyzeArchitecture,
  extractRelativeImports,
  loadProjectFiles,
} from '../scripts/check-arch.mjs';

test('live repository passes architectural fitness checks with zero new violations', () => {
  const filesMap = loadProjectFiles();
  const result = analyzeArchitecture(filesMap);

  assert.equal(result.ok, true, `Unexpected architecture violations: ${JSON.stringify({
    layerViolations: result.layerViolations,
    cycleViolations: result.cycleViolations,
    locViolations: result.locViolations,
  }, null, 2)}`);
  assert.equal(result.layerViolations.length, 0);
  assert.equal(result.cycleViolations.length, 0);
  assert.equal(result.locViolations.length, 0);
});

test('rejects forbidden upward/cross-layer imports not in ratchet', () => {
  const synthetic = new Map([
    ['core/a.ts', "import { x } from '../render/b';\nexport const a = x;\n"],
    ['render/b.ts', 'export const x = 1;\n'],
  ]);
  const result = analyzeArchitecture(synthetic, {
    legacyAllowedEdges: new Set(),
    legacyAllowedCycles: new Set(),
    legacyLocRatchet: {},
  });

  assert.equal(result.ok, false);
  assert.equal(result.layerViolations.length, 1);
  assert.equal(result.layerViolations[0].edge, 'core/a.ts -> render/b.ts');
});

test('rejects new circular dependencies', () => {
  const synthetic = new Map([
    ['render/a.ts', "import { b } from './b';\nexport const a = b;\n"],
    ['render/b.ts', "import { a } from './a';\nexport const b = a;\n"],
  ]);
  const result = analyzeArchitecture(synthetic, {
    legacyAllowedEdges: new Set(),
    legacyAllowedCycles: new Set(),
    legacyLocRatchet: {},
  });

  assert.equal(result.ok, false);
  assert.equal(result.cycleViolations.length, 1);
  assert.equal(result.cycleViolations[0], 'render/a.ts <-> render/b.ts');
});

test('enforces MAX_LOC on new files and shrink-only ceiling on ratcheted files', () => {
  const overLimit = Array.from({ length: MAX_LOC + 5 }, (_, i) => `export const v${i} = ${i};`).join('\n');
  const legacyGrown = Array.from({ length: 602 }, (_, i) => `export const w${i} = ${i};`).join('\n');
  const synthetic = new Map([
    ['core/newBig.ts', overLimit],
    ['world/legacyBig.ts', legacyGrown],
  ]);

  const result = analyzeArchitecture(synthetic, {
    legacyAllowedEdges: new Set(),
    legacyAllowedCycles: new Set(),
    legacyLocRatchet: { 'world/legacyBig.ts': 600 },
  });

  assert.equal(result.ok, false);
  assert.equal(result.locViolations.length, 2);
  assert.equal(result.locViolations[0].file, 'core/newBig.ts');
  assert.equal(result.locViolations[1].file, 'world/legacyBig.ts');
});

test('ARCHITECTURE.md, nested domain AGENTS.md, and ADRs exist and stay concise', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const archDoc = fs.readFileSync(path.join(root, 'ARCHITECTURE.md'), 'utf8');
  assert.ok(archDoc.split(/\r?\n/).length <= 130, 'ARCHITECTURE.md should stay <= 130 lines');

  const nestedGuides = [
    'src/render/AGENTS.md',
    'src/town/AGENTS.md',
    'src/nature/AGENTS.md',
    'src/world/AGENTS.md',
    'src/game/AGENTS.md',
    'src/ui/AGENTS.md',
  ];
  for (const rel of nestedGuides) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    const lines = content.split(/\r?\n/).length;
    assert.ok(lines <= 45, `${rel} should stay concise (<= 45 lines), got ${lines}`);
  }

  const adrs = [
    'docs/adr/0001-dual-grid-handedness-and-order-independence.md',
    'docs/adr/0002-telephoto-nyquist-and-triplanar-pbr.md',
    'docs/adr/0003-pcss-basic-shadowmap-and-post-aces-cas.md',
    'docs/adr/0004-branching-foliage-cards-and-spherical-normals.md',
  ];
  for (const rel of adrs) {
    assert.ok(fs.existsSync(path.join(root, rel)), `Missing ADR: ${rel}`);
  }
});

test('extractRelativeImports handles side-effect imports, dynamic imports, and avoids string literal false positives', () => {
  const sideEffectSample = [
    'export const a = 1;',
    'import "./side-effect";',
    'import { c } from "./c";',
  ].join('\n');
  assert.deepEqual(extractRelativeImports(sideEffectSample).sort(), ['./c', './side-effect']);

  const stringLiteralSample = [
    'export const x = 1;',
    'const msg = "loaded from \'./fake\'";',
  ].join('\n');
  assert.deepEqual(extractRelativeImports(stringLiteralSample), []);

  const dynamicSynthetic = new Map([
    ['core/loader.ts', "export async function load() { return await import('../render/b'); }\n"],
    ['render/b.ts', 'export const b = 1;\n'],
  ]);
  const result = analyzeArchitecture(dynamicSynthetic, {
    legacyAllowedEdges: new Set(),
    legacyAllowedCycles: new Set(),
    legacyLocRatchet: {},
  });
  assert.equal(result.ok, false);
  assert.equal(result.layerViolations.length, 1);
  assert.equal(result.layerViolations[0].edge, 'core/loader.ts -> render/b.ts');
});

test('deduplicates repeated imports of the same target in layer violation reporting', () => {
  const synthetic = new Map([
    ['core/dup.ts', "import type { T } from '../render/b';\nimport { x } from '../render/b';\nexport const y: T = x;\n"],
    ['render/b.ts', 'export type T = number;\nexport const x: T = 1;\n'],
  ]);
  const result = analyzeArchitecture(synthetic, {
    legacyAllowedEdges: new Set(),
    legacyAllowedCycles: new Set(),
    legacyLocRatchet: {},
  });
  assert.equal(result.ok, false);
  assert.equal(result.layerViolations.length, 1);
});
