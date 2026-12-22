import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createServer } from 'vite';

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { harmonizeModel, cloneCozyModel } = await vite.ssrLoadModule('/src/core/modelLoader.ts');

test('harmonizeModel softens non-metallic materials, clamps roughness/envMap, and deduplicates shared materials', () => {
  const root = new THREE.Group();
  const leafMat = new THREE.MeshStandardMaterial({ color: '#ff0000', roughness: 0.2, metalness: 0.0, envMapIntensity: 1.5 });
  const chalkMat = new THREE.MeshStandardMaterial({ color: '#dddddd', roughness: 1.0, metalness: 0.0 });
  const metalMat = new THREE.MeshStandardMaterial({ color: '#8899aa', roughness: 0.3, metalness: 0.8 });
  const leafA = new THREE.Mesh(new THREE.BoxGeometry(), leafMat);
  const leafB = new THREE.Mesh(new THREE.BoxGeometry(), leafMat);
  const multi = new THREE.Mesh(new THREE.BoxGeometry(), [chalkMat, metalMat]);
  root.add(leafA, leafB, multi);

  harmonizeModel(root, { minRoughness: 0.78, maxRoughness: 0.96, desaturate: 0.2 });

  assert.notEqual(leafA.material, leafMat, 'should clone material rather than mutating shared template');
  assert.equal(leafA.material, leafB.material, 'shared template materials should clone once per instance');
  assert.equal(leafA.material.roughness, 0.78);
  assert.equal(leafA.material.envMapIntensity, 0.75);
  assert.ok(leafA.material.color.g > 0, 'desaturation should pull pure red toward luminance');
  assert.equal(multi.material[0].roughness, 0.96, 'maxRoughness upper clamp should apply');
  assert.equal(multi.material[1].roughness, 0.3, 'metallic surface roughness should stay untouched');
  assert.equal(leafA.castShadow, true);
  assert.equal(leafA.receiveShadow, true);
});

test('cloneCozyModel rebinds SkinnedMesh bones to the cloned hierarchy', () => {
  const template = new THREE.Group();
  const rootBone = new THREE.Bone();
  const childBone = new THREE.Bone();
  rootBone.add(childBone);
  const skeleton = new THREE.Skeleton([rootBone, childBone]);
  const mesh = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.3 }));
  mesh.add(rootBone);
  mesh.bind(skeleton);
  template.add(mesh);

  const cloned = cloneCozyModel(template);
  let clonedMesh = null;
  cloned.traverse((obj) => {
    if (obj.isSkinnedMesh) clonedMesh = obj;
  });
  assert.ok(clonedMesh);
  assert.notEqual(clonedMesh.skeleton.bones[0], rootBone, 'cloned SkinnedMesh must bind to cloned bones');
  assert.equal(clonedMesh.skeleton.bones[0].parent, clonedMesh);
});
