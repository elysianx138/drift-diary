import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createServer } from 'vite';

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { harmonizeModel } = await vite.ssrLoadModule('/src/core/modelLoader.ts');

test('harmonizeModel softens non-metallic materials and preserves metallic surfaces', () => {
  const root = new THREE.Group();
  const leafMat = new THREE.MeshStandardMaterial({ color: '#ff0000', roughness: 0.2, metalness: 0.0 });
  const metalMat = new THREE.MeshStandardMaterial({ color: '#8899aa', roughness: 0.3, metalness: 0.8 });
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), leafMat);
  const metal = new THREE.Mesh(new THREE.BoxGeometry(), metalMat);
  root.add(leaf, metal);

  harmonizeModel(root, { minRoughness: 0.78, maxRoughness: 0.96, desaturate: 0.2 });

  const outLeaf = leaf.material;
  const outMetal = metal.material;
  assert.notEqual(outLeaf, leafMat, 'should clone material rather than mutating shared template');
  assert.equal(outLeaf.roughness, 0.78);
  assert.ok(outLeaf.color.g > 0, 'desaturation should pull pure red toward luminance');
  assert.equal(outMetal.roughness, 0.3, 'metallic surface roughness should stay untouched');
  assert.equal(leaf.castShadow, true);
  assert.equal(leaf.receiveShadow, true);
});
