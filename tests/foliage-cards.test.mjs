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

const { Rng } = await vite.ssrLoadModule('/src/core/rng.ts');
const { createLeafClusterTexture } = await vite.ssrLoadModule('/src/render/leafTexture.ts');
const { M } = await vite.ssrLoadModule('/src/render/materials.ts');
const { roundTree, blossomTree, fruitTree, bush, hydrangea, roseBush, mapleTree, ginkgoTree, wisteriaTree, bambooGrove } =
  await vite.ssrLoadModule('/src/nature/trees.ts');
const { Kit } = await vite.ssrLoadModule('/src/build/kit.ts');
const { starryMoonTree } = await vite.ssrLoadModule('/src/build/landmarks.ts');

function assertValidLeafCards(geo, label) {
  assert.ok(geo, `${label} must emit leaf card geometry`);
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const wind = geo.attributes.wind;
  const col = geo.attributes.color;
  assert.ok(pos && pos.count >= 40, `${label} must have >= 40 leaf card vertices (got ${pos?.count})`);
  assert.ok(nor && nor.count === pos.count, `${label} must have matching normals`);
  assert.ok(uv && uv.count === pos.count, `${label} must preserve UV coordinates for alpha-cutout leaf texture`);
  assert.ok(wind && wind.count === pos.count, `${label} must preserve wind attribute for foliage sway`);
  assert.ok(col && col.count === pos.count, `${label} must preserve vertex colors`);
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1, `${label} UV out of [0,1] bounds`);
  }
}

test('createLeafClusterTexture and M.leafCard configure alpha-cutout foliage material cleanly', () => {
  const tex = createLeafClusterTexture();
  assert.ok(tex instanceof THREE.Texture, 'returns THREE.Texture');
  assert.equal(tex.colorSpace, THREE.SRGBColorSpace, 'leaf texture uses sRGB color space');
  assert.equal(M.leafCard.map, tex, 'M.leafCard binds shared leaf cluster texture');
  assert.ok(M.leafCard.alphaTest > 0.3 && M.leafCard.alphaTest < 0.6, 'alphaTest in crisp cutout range');
  assert.equal(M.leafCard.side, THREE.DoubleSide, 'leaf cards render double-sided');
  assert.notEqual(M.leafCard.customProgramCacheKey(), M.foliage.customProgramCacheKey(), 'leafCard has distinct shader cache key');
  const leafShader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  M.leafCard.onBeforeCompile(leafShader, {});
  assert.ok(
    leafShader.fragmentShader.includes('defined(MT_LEAF)) && defined(DOUBLE_SIDED)'),
    'M.leafCard must disable double-sided back-face normal flip to preserve spherical normal shading',
  );
});

test('all broadleaf trees, bamboo groves, and bushes emit UV-mapped stylized leaf-card canopies and flared roots', () => {
  const specs = [
    ['roundTree', () => roundTree(new Rng(11), 1.0)],
    ['blossomTree', () => blossomTree(new Rng(22), 1.0)],
    ['fruitTree', () => fruitTree(new Rng(33), 1.0)],
    ['bush', () => bush(new Rng(44), 1.0)],
    ['hydrangea', () => hydrangea(new Rng(45), 1.0)],
    ['roseBush', () => roseBush(new Rng(46), 1.0)],
    ['mapleTree', () => mapleTree(new Rng(55), 1.0)],
    ['ginkgoTree', () => ginkgoTree(new Rng(66), 1.0)],
    ['wisteriaTree', () => wisteriaTree(new Rng(77), 1.0)],
    ['bambooGrove', () => bambooGrove(new Rng(88), 1.0)],
  ];
  for (const [name, fn] of specs) {
    const plant = fn();
    assertValidLeafCards(plant.cards, name);
    assert.ok(plant.leaves.attributes.position.count > 0, `${name} retains inner shadow core`);
  }
});

test('starryMoonTree builds dressed-stone moon basin and stylized leaf-card canopy via Kit.leafCards', () => {
  const kit = new Kit();
  starryMoonTree(kit, new Rng(101));
  const grp = kit.build('moon-tree');
  const cardMesh = grp.children.find((m) => m.name === 'moon-tree-leafCards');
  assert.ok(cardMesh && cardMesh.isMesh, 'starryMoonTree emits leafCards mesh');
  assert.equal(cardMesh.material, M.leafCard, 'starryMoonTree uses M.leafCard material');
  assertValidLeafCards(cardMesh.geometry, 'starryMoonTree');
});
