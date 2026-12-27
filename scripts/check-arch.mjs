#!/usr/bin/env node
/**
 * Architectural Fitness Function for Drift Diary (《浮岛记》).
 *
 * Zero-dependency ESM script enforcing:
 *   1. Layer dependency DAG (with shrink-only ratchet for legacy edges)
 *   2. Zero new circular dependencies (with shrink-only ratchet for legacy cycles)
 *   3. Single-file LOC budget (<= MAX_LOC for new files; shrink-only ratchet for legacy files)
 *
 * Usage:
 *   node scripts/check-arch.mjs           # Fail (exit 1) on any architectural regression
 *   node scripts/check-arch.mjs --report  # Print full layer matrix, cycles, and oversized files
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

export const MAX_LOC = 500;

/**
 * Allowed downward/peer layer dependencies.
 * Every `src/<domain>/...` file maps to its `<domain>` layer; root `src/*.ts` maps to `app`.
 */
export const ALLOWED_LAYER_DEPS = {
  core: [],
  render: ['core'],
  nature: ['core', 'render'],
  build: ['core', 'render', 'nature'],
  world: ['core', 'render', 'nature', 'build'],
  town: ['core', 'render', 'nature', 'build', 'world'],
  game: ['core', 'render', 'nature', 'build', 'world', 'town'],
  ui: ['core', 'render', 'nature', 'build', 'world', 'town', 'game'],
  app: ['core', 'render', 'nature', 'build', 'world', 'town', 'game', 'ui'],
};

/**
 * Shrink-only ratchet for legacy cross-layer edges that pre-date this guard.
 * Format: "from/rel.ts -> to/rel.ts"
 * Remove entries as they are refactored; never add new ones.
 */
export const LEGACY_ALLOWED_EDGES = new Set([
  'build/cozy.ts -> world/layout.ts',
  'build/cozy.ts -> world/terrain.ts',
  'build/stones.ts -> world/terrain.ts',
  'core/audio.ts -> world/land.ts',
  'core/audio.ts -> world/layout.ts',
  'game/coupons.ts -> ui/nameplate.ts',
  'game/game.ts -> ui/nameplate.ts',
  'nature/decorate.ts -> world/land.ts',
  'nature/decorate.ts -> world/layout.ts',
  'nature/decorate.ts -> world/terrain.ts',
  'nature/grass.ts -> world/land.ts',
  'nature/grass.ts -> world/layout.ts',
  'nature/grass.ts -> world/terrain.ts',
  'nature/rocks.ts -> world/layout.ts',
  'nature/rocks.ts -> world/terrain.ts',
  'nature/scenery.ts -> world/terrain.ts',
  'town/blocks.ts -> game/entities.ts',
  'town/blocks.ts -> game/game.ts',
  'town/blocks.ts -> game/ground.ts',
  'town/blocks.ts -> game/rules.ts',
  'town/blocks.ts -> game/shapes.ts',
  'town/blocks.ts -> game/visuals.ts',
  'town/town.ts -> game/entities.ts',
  'town/town.ts -> game/shapes.ts',
  'world/island.ts -> game/entities.ts',
  'world/land.ts -> town/grid.ts',
  'world/life.ts -> game/entities.ts',
  'world/life.ts -> town/shops.ts',
  'world/life.ts -> town/town.ts',
  'world/meadows.ts -> game/entities.ts',
  'world/roads.ts -> game/entities.ts',
  'world/roads.ts -> town/magic.ts',
  'world/waterways.ts -> game/entities.ts',
  'world/world.ts -> game/entities.ts',
]);

/**
 * Shrink-only ratchet for legacy import cycles (canonical sorted SCC member lists).
 * Format: "a.ts <-> b.ts"
 */
export const LEGACY_ALLOWED_CYCLES = new Set([
  'game/coupons.ts <-> ui/nameplate.ts',
  'game/entities.ts <-> world/island.ts <-> world/world.ts',
  'game/flowerbrush.ts <-> game/forestbrush.ts <-> game/game.ts <-> game/land.ts <-> game/roads.ts <-> game/waterbrush.ts <-> town/blocks.ts',
  'game/save.ts <-> game/saveValidation.ts',
  'town/building.ts <-> town/magic.ts <-> town/residential.ts <-> town/shops.ts',
]);

/**
 * Shrink-only LOC ratchet for pre-existing files over MAX_LOC.
 * Values are the frozen ceiling; files may shrink, never grow past their ceiling.
 */
export const LEGACY_LOC_RATCHET = {
  'world/life.ts': 5626,
  'game/entities.ts': 1971,
  'core/audio.ts': 1745,
  'game/game.ts': 1628,
  'build/cozy.ts': 1545,
  'world/roads.ts': 1388,
  'main.ts': 1370,
  'ui/toolbar.ts': 1355,
  'town/shops.ts': 1227,
  'town/magic.ts': 1205,
  'ui/nameplate.ts': 1173,
  'town/building.ts': 945,
  'town/roof.ts': 912,
  'nature/trees.ts': 883,
  'ui/ui.ts': 878,
  'town/residential.ts': 871,
  'build/parts.ts': 848,
  'core/geo.ts': 840,
  'game/share.ts': 768,
  'game/input.ts': 765,
  'town/blocks.ts': 733,
  'world/terrain.ts': 731,
  'world/waterways.ts': 696,
  'render/materials.ts': 653,
  'world/land.ts': 644,
  'game/land.ts': 637,
  'world/fx.ts': 622,
  'town/town.ts': 577,
  'town/grid.ts': 568,
  'ui/chirper.ts': 559,
  'nature/grass.ts': 557,
};

/**
 * Walk a directory recursively and return sorted relative POSIX paths of `.ts` files (excluding `.d.ts`).
 */
export function collectTsFiles(srcDir) {
  const results = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
        results.push(path.relative(srcDir, full).replace(/\\/g, '/'));
      }
    }
  }
  if (fs.existsSync(srcDir)) walk(srcDir);
  return results.sort();
}

/**
 * Map a src-relative POSIX path to its architectural layer.
 */
export function getLayer(relPath) {
  const idx = relPath.indexOf('/');
  if (idx === -1) return 'app';
  return relPath.slice(0, idx);
}

/**
 * Strip block comments and line comments (preserving string literals) so commented-out imports are ignored.
 */
function stripComments(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i++;
      while (i < n) {
        if (source[i] === '\\' && i + 1 < n) {
          out += source[i] + source[i + 1];
          i += 2;
          continue;
        }
        out += source[i];
        if (source[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < n && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Extract relative static, side-effect, and dynamic import/re-export specifiers from TypeScript source.
 */
export function extractRelativeImports(source) {
  const clean = stripComments(source);
  const specifiers = [];
  const patterns = [
    // Static import/export ... from './x' (bounded to a single statement, cannot cross ';' or quotes)
    /(?:^|[\n;])\s*(?:import|export)\s+(?:type\s+)?[^;'"]*?\s+from\s+['"](\.[^'"]+)['"]/g,
    // Side-effect import './x'
    /(?:^|[\n;])\s*import\s+['"](\.[^'"]+)['"]/g,
    // Dynamic import('./x')
    /\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(clean)) !== null) {
      specifiers.push(m[1]);
    }
  }
  return specifiers;
}

/**
 * Resolve a relative specifier from `fromRel` against `knownFiles` (Set of POSIX src-relative paths).
 */
export function resolveRelativeImport(fromRel, specifier, knownFiles) {
  const baseDir = path.posix.dirname(fromRel);
  const raw = path.posix.normalize(path.posix.join(baseDir, specifier));
  const stripped = raw.replace(/\.(?:js|mjs|ts)$/, '');
  const candidates = [
    raw,
    `${stripped}.ts`,
    `${stripped}/index.ts`,
  ];
  for (const c of candidates) {
    if (knownFiles.has(c)) return c;
  }
  return null;
}

/**
 * Find circular dependency clusters using Tarjan SCC, formatted as sorted member lists.
 */
export function findCycles(adjacency) {
  const nodes = Array.from(adjacency.keys()).sort();
  const index = new Map();
  const lowlink = new Map();
  const onStack = new Set();
  const stack = [];
  let currentIndex = 0;
  const sccs = [];

  function strongConnect(v) {
    index.set(v, currentIndex);
    lowlink.set(v, currentIndex);
    currentIndex++;
    stack.push(v);
    onStack.add(v);

    for (const w of adjacency.get(v) || []) {
      if (!index.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v), index.get(w)));
      }
    }

    if (lowlink.get(v) === index.get(v)) {
      const comp = [];
      while (true) {
        const w = stack.pop();
        onStack.delete(w);
        comp.push(w);
        if (w === v) break;
      }
      if (comp.length > 1) {
        sccs.push(comp.sort());
      } else if ((adjacency.get(v) || []).includes(v)) {
        sccs.push([v]);
      }
    }
  }

  for (const v of nodes) {
    if (!index.has(v)) strongConnect(v);
  }

  // Represent each SCC canonically by its sorted member list (stable and deterministic)
  const cycles = [];
  for (const comp of sccs) {
    cycles.push(comp.join(' <-> '));
  }
  return cycles.sort();
}

/**
 * Pure architectural analysis function (testable on synthetic graphs without touching disk).
 *
 * @param {Map<string, string>} filesMap - Map of src-relative POSIX path -> source text
 * @param {object} [options]
 */
export function analyzeArchitecture(filesMap, options = {}) {
  const allowedLayerDeps = options.allowedLayerDeps ?? ALLOWED_LAYER_DEPS;
  const legacyAllowedEdges = options.legacyAllowedEdges ?? LEGACY_ALLOWED_EDGES;
  const legacyAllowedCycles = options.legacyAllowedCycles ?? LEGACY_ALLOWED_CYCLES;
  const legacyLocRatchet = options.legacyLocRatchet ?? LEGACY_LOC_RATCHET;
  const maxLoc = options.maxLoc ?? MAX_LOC;

  const knownFiles = new Set(filesMap.keys());
  const adjacency = new Map();
  const layerMatrix = new Map();
  const layerViolations = [];
  const legacyEdgesPresent = [];
  const locViolations = [];
  const oversizedFiles = [];

  for (const [relPath, source] of [...filesMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const fromLayer = getLayer(relPath);
    const lines = source.length === 0 ? 0 : source.split(/\r?\n/).length;
    if (lines > maxLoc) {
      oversizedFiles.push({ file: relPath, lines });
      const ceiling = legacyLocRatchet[relPath];
      if (ceiling === undefined) {
        locViolations.push({
          file: relPath,
          lines,
          limit: maxLoc,
          reason: `exceeds MAX_LOC (${maxLoc})`,
        });
      } else if (lines > ceiling) {
        locViolations.push({
          file: relPath,
          lines,
          limit: ceiling,
          reason: `grew past legacy ratchet ceiling (${ceiling})`,
        });
      }
    }

    const uniqueTargets = new Set();
    for (const spec of extractRelativeImports(source)) {
      const target = resolveRelativeImport(relPath, spec, knownFiles);
      if (target) uniqueTargets.add(target);
    }
    const sortedTargets = [...uniqueTargets].sort();
    for (const target of sortedTargets) {
      const toLayer = getLayer(target);
      const pairKey = `${fromLayer} -> ${toLayer}`;
      layerMatrix.set(pairKey, (layerMatrix.get(pairKey) || 0) + 1);

      if (fromLayer !== toLayer) {
        const allowed = allowedLayerDeps[fromLayer];
        if (!allowed || !allowed.includes(toLayer)) {
          const edgeKey = `${relPath} -> ${target}`;
          if (legacyAllowedEdges.has(edgeKey)) {
            legacyEdgesPresent.push(edgeKey);
          } else {
            layerViolations.push({
              edge: edgeKey,
              fromLayer,
              toLayer,
            });
          }
        }
      }
    }
    adjacency.set(relPath, sortedTargets);
  }

  const allCycles = findCycles(adjacency);
  const cycleViolations = allCycles.filter((c) => !legacyAllowedCycles.has(c));

  const staleLegacyEdges = [...legacyAllowedEdges].filter((e) => !legacyEdgesPresent.includes(e));
  const staleLegacyCycles = [...legacyAllowedCycles].filter((c) => !allCycles.includes(c));

  return {
    fileCount: filesMap.size,
    layerMatrix,
    layerViolations,
    legacyEdgesPresent,
    staleLegacyEdges,
    allCycles,
    cycleViolations,
    staleLegacyCycles,
    oversizedFiles: oversizedFiles.sort((a, b) => b.lines - a.lines),
    locViolations,
    ok: layerViolations.length === 0 && cycleViolations.length === 0 && locViolations.length === 0,
  };
}

/**
 * Load all TypeScript files under `src/` from disk into a Map<relPath, content>.
 */
export function loadProjectFiles(rootDir = DEFAULT_ROOT) {
  const srcDir = path.join(rootDir, 'src');
  const files = collectTsFiles(srcDir);
  const map = new Map();
  for (const rel of files) {
    map.set(rel, fs.readFileSync(path.join(srcDir, rel), 'utf8'));
  }
  return map;
}

function main() {
  const reportMode = process.argv.includes('--report');
  const filesMap = loadProjectFiles(DEFAULT_ROOT);
  const result = analyzeArchitecture(filesMap);

  if (reportMode) {
    console.log(`=== Drift Diary Architecture Report (${result.fileCount} TS files) ===\n`);

    console.log('--- Cross-Layer Edge Counts ---');
    const pairs = [...result.layerMatrix.entries()]
      .filter(([k]) => {
        const [a, b] = k.split(' -> ');
        return a !== b;
      })
      .sort((a, b) => a[0].localeCompare(b[0]));
    for (const [pair, count] of pairs) {
      const [from, to] = pair.split(' -> ');
      const ok = (ALLOWED_LAYER_DEPS[from] || []).includes(to);
      console.log(`  ${ok ? 'OK ' : 'BAD'} ${pair} (${count})`);
    }

    console.log('\n--- Forbidden Layer Edges (not in ratchet) ---');
    if (result.layerViolations.length === 0) console.log('  (none)');
    for (const v of result.layerViolations) {
      console.log(`  ${v.edge}  [${v.fromLayer} -> ${v.toLayer}]`);
    }

    console.log('\n--- Strongly Connected Components (Cycles) ---');
    if (result.allCycles.length === 0) console.log('  (none)');
    for (const c of result.allCycles) {
      console.log(`  ${c}`);
    }

    console.log(`\n--- Files Exceeding MAX_LOC (${MAX_LOC}) ---`);
    if (result.oversizedFiles.length === 0) console.log('  (none)');
    for (const f of result.oversizedFiles) {
      console.log(`  ${String(f.lines).padStart(5)}  ${f.file}`);
    }
    return;
  }

  if (!result.ok) {
    console.error('[check:arch] FAILED architectural fitness checks:\n');
    if (result.layerViolations.length > 0) {
      console.error('Forbidden cross-layer imports:');
      for (const v of result.layerViolations) {
        console.error(`  - ${v.edge} (${v.fromLayer} cannot import ${v.toLayer})`);
      }
      console.error('');
    }
    if (result.cycleViolations.length > 0) {
      console.error('New circular dependency SCCs:');
      for (const c of result.cycleViolations) {
        console.error(`  - ${c}`);
      }
      console.error('');
    }
    if (result.locViolations.length > 0) {
      console.error('Single-file LOC budget violations:');
      for (const v of result.locViolations) {
        console.error(`  - ${v.file}: ${v.lines} lines (${v.reason})`);
      }
      console.error('');
    }
    process.exit(1);
  }

  console.log(
    `[check:arch] OK (${result.fileCount} files checked; ` +
      `${result.legacyEdgesPresent.length} ratcheted legacy edges, ` +
      `${result.allCycles.length} ratcheted cycles, ` +
      `${result.oversizedFiles.length} ratcheted oversized files)`
  );
  if (result.staleLegacyEdges.length > 0 || result.staleLegacyCycles.length > 0) {
    console.log(
      `[check:arch] Tip: ${result.staleLegacyEdges.length} legacy edge(s) and ` +
        `${result.staleLegacyCycles.length} legacy cycle(s) can be removed from the ratchet!`
    );
  }
}

const isMainEntry = (() => {
  if (!process.argv[1]) return false;
  const resolved = path.resolve(process.argv[1]);
  return process.platform === 'win32'
    ? resolved.toLowerCase() === __filename.toLowerCase()
    : resolved === __filename;
})();

if (isMainEntry) {
  main();
}
