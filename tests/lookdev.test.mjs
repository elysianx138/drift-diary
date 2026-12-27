import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'vite';
import * as THREE from 'three';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  logLevel: 'error',
});
after(() => vite.close());

const { makeMaterial, M, U } = await vite.ssrLoadModule('/src/render/materials.ts');
const { getProceduralPbrMap } = await vite.ssrLoadModule('/src/render/pbrMaps.ts');
const { installPCSS } = await vite.ssrLoadModule('/src/render/pcss.ts');
const { GradeEffect } = await vite.ssrLoadModule('/src/render/post.ts');
const { Atmosphere, PRESETS } = await vite.ssrLoadModule('/src/world/atmosphere.ts');

test('materials compile NaN-safe wrap, analytic band-limited grain, and GPU uEnvScale IBL hierarchy cleanly', () => {
  const compile = (mat) => {
    const shader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    mat.onBeforeCompile(shader, {});
    return shader;
  };

  const roofShader = compile(M.roof);
  const roofFrag = roofShader.fragmentShader;
  assert.ok(roofFrag.includes('#define MT_WRAP'));
  assert.ok(roofFrag.includes('#define MT_GRAIN'));
  assert.ok(roofFrag.includes('mt_band('));
  assert.ok(roofFrag.includes('clamp(ndotl * 0.5 + 0.5, 0.0, 1.0)'), 'pow base must be clamped against NaN');
  assert.ok(roofFrag.includes('material.diffuseContribution'), 'MT_WRAP must conserve metallic energy');
  assert.ok(roofFrag.includes('iblIrradiance *= uEnvScale;'), 'per-material IBL diffuse scale must execute on GPU');
  assert.ok(roofFrag.includes('radiance *= uEnvScale;'), 'per-material IBL specular scale must execute on GPU');
  assert.equal(roofShader.uniforms.uEnvScale.value, M.roof.envMapIntensity);

  // Grain height should be hoisted once per fragment (1 definition + 1 call)
  const grainCalls = roofFrag.match(/mt_grainHeight\(/g) ?? [];
  assert.equal(grainCalls.length, 2, `expected 1 declaration + 1 hoisted call, got ${grainCalls.length}`);

  // Derivatives must be hoisted unconditionally outside if (abs(det) > 1e-6)
  assert.ok(roofFrag.includes('float mtGrainDx = dFdx(mtGrainVal);'));
  assert.ok(roofFrag.includes('float mtGrainDy = dFdy(mtGrainVal);'));
  const detBlock = roofFrag.split('if (abs(det) > 1e-6)')[1]?.split('}')[0] ?? '';
  assert.ok(!detBlock.includes('dFdx') && !detBlock.includes('dFdy'), 'no derivatives inside divergent det branch');

  // Glass and metal should omit diffuse wrap and bind their own uEnvScale uniforms
  const glassShader = compile(M.glass);
  const metalShader = compile(M.metal);
  assert.ok(!glassShader.fragmentShader.includes('#define MT_WRAP'));
  assert.ok(!metalShader.fragmentShader.includes('#define MT_WRAP'));
  assert.equal(glassShader.uniforms.uEnvScale.value, M.glass.envMapIntensity);
  assert.equal(metalShader.uniforms.uEnvScale.value, M.metal.envMapIntensity);

  // Miniature PBR roughness & IBL hierarchy: metal > glazed roof > matte plaster
  assert.ok(M.metal.roughness < M.roof.roughness);
  assert.ok(M.roof.roughness < M.plaster.roughness);
  assert.ok(M.metal.envMapIntensity > M.roof.envMapIntensity);
  assert.ok(M.roof.envMapIntensity > M.plaster.envMapIntensity);
  assert.ok(M.glass.envMapIntensity < M.roof.envMapIntensity);
});

test('makeMaterial produces distinct cache keys for wrap and envMapIntensity options', () => {
  const a = makeMaterial({ wrap: 0.08, envMapIntensity: 0.8 });
  const b = makeMaterial({ wrap: 0.22, envMapIntensity: 0.8 });
  const c = makeMaterial({ wrap: 0.08, envMapIntensity: 1.25 });
  assert.notEqual(a.customProgramCacheKey(), b.customProgramCacheKey());
  assert.notEqual(a.customProgramCacheKey(), c.customProgramCacheKey());
});

test('atmosphere presets configure sculptural sun-to-fill contrast, fine contact AO, and smooth IBL transitions', () => {
  for (const [name, p] of Object.entries(PRESETS)) {
    assert.ok(p.aoIntensity >= 1.8 && p.aoIntensity <= 2.3, `${name} aoIntensity out of contact range (${p.aoIntensity})`);
    assert.ok(p.envIntensity > 0 && p.envIntensity <= 0.6, `${name} envIntensity should stay restrained (${p.envIntensity})`);
    assert.match(p.shadowFill, /^#[0-9a-f]{6}$/i, `${name} shadowFill must be hex color`);
  }

  // Daytime key-to-hemisphere ratio should stay strongly directional (>= 3.5x) for crisp miniature sculpting
  assert.ok(PRESETS.afternoon.sunIntensity / PRESETS.afternoon.hemiIntensity >= 3.5);

  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight();
  const hemi = new THREE.HemisphereLight();
  const cloudMat = new THREE.MeshStandardMaterial();
  const atmos = new Atmosphere({ scene, sun, hemi, cloudMat, waterMats: [] }, 'afternoon');

  assert.equal(scene.environmentIntensity, PRESETS.afternoon.envIntensity);
  assert.equal(`#${U.uShadowFill.value.getHexString()}`, PRESETS.afternoon.shadowFill.toLowerCase());

  // Non-instant transition smoothly interpolates envIntensity and uShadowFill
  atmos.set('night', false);
  atmos.update(1.2); // halfway through 2.4s transition
  assert.ok(
    scene.environmentIntensity < PRESETS.afternoon.envIntensity &&
      scene.environmentIntensity > PRESETS.night.envIntensity,
  );
  atmos.update(2.0);
  assert.equal(scene.environmentIntensity, PRESETS.night.envIntensity);
  // Daytime bloom stays restrained so sunlit cream walls stay crisp; night preserves warm lantern glow
  assert.ok(PRESETS.afternoon.bloom <= 0.25, 'afternoon bloom must not fog sunlit plaster');
  assert.ok(PRESETS.night.bloom >= 0.8, 'night bloom preserves warm lantern glow');
});

test('installPCSS patches Three.js BasicShadowMap chunk idempotently with contact-hardening penumbra and GradeEffect exposes CAS sharpening', () => {
  assert.equal(installPCSS(), true, 'first installPCSS call succeeds');
  const chunkOnce = THREE.ShaderChunk.shadowmap_pars_fragment;
  assert.ok(chunkOnce.includes('pcss_vogel('), 'PCSS Vogel disk sampler injected');
  assert.ok(chunkOnce.includes('blockerCount'), 'PCSS blocker search injected');
  assert.ok(chunkOnce.includes('penumbraTexels'), 'PCSS dynamic contact-hardening penumbra injected');
  assert.ok(chunkOnce.includes('float searchRadius = maxPenumbra * resScale;'), 'PCSS searchRadius matches maxPenumbra');
  assert.equal(installPCSS(), true, 'second installPCSS call is idempotent');
  assert.equal(THREE.ShaderChunk.shadowmap_pars_fragment, chunkOnce, 'repeated installPCSS does not double-patch');

  const grade = new GradeEffect(0.5);
  assert.equal(grade.uniforms.get('uSharpness').value, 0.5, 'CAS sharpness uniform bound cleanly');

  const postSrc = fs.readFileSync(new URL('../src/render/post.ts', import.meta.url), 'utf8');
  assert.ok(
    postSrc.includes('new EffectPass(camera, bloom, tone)') && postSrc.includes('new EffectPass(camera, grade, vignette)'),
    'GradeEffect (CAS) must run in its own EffectPass after bloom+tone so inputBuffer matches post-ACES LDR space',
  );
});

test('procedural triplanar PBR maps bake mipmapped linear RGBA textures and inject normal/cavity/roughness into plaster, stone, wood, and roof', () => {
  for (const kind of ['plaster', 'stone', 'wood', 'roof']) {
    const spec = getProceduralPbrMap(kind);
    assert.equal(spec.texture.colorSpace, THREE.NoColorSpace, `${kind} PBR map must use linear NoColorSpace`);
    assert.equal(spec.texture.generateMipmaps, true, `${kind} PBR map must generate mipmaps`);
    assert.equal(spec.texture.wrapS, THREE.RepeatWrapping);
    assert.equal(spec.texture.wrapT, THREE.RepeatWrapping);
    const data = spec.texture.image.data;
    let minNx = 255, maxNx = 0, minR = 255, maxR = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < minNx) minNx = data[i];
      if (data[i] > maxNx) maxNx = data[i];
      if (data[i + 3] < minR) minR = data[i + 3];
      if (data[i + 3] > maxR) maxR = data[i + 3];
    }
    assert.ok(maxNx - minNx >= 35, `${kind} normal map must have genuine surface relief`);
    assert.ok(maxR - minR >= 25, `${kind} roughness channel must have genuine micro-roughness variation`);
    assert.equal(getProceduralPbrMap(kind), spec, `${kind} PBR map is cached`);

    // Verify seamless periodic tileability at u=0/1 and v=0/1 across all 4 RGBA channels
    const W = spec.texture.image.width;
    const H = spec.texture.image.height;
    let maxSeamX = 0, maxIntX = 0, maxSeamY = 0, maxIntY = 0;
    for (let y = 0; y < H; y++) {
      for (let c = 0; c < 4; c++) {
        const sX = Math.abs(data[(y * W + 0) * 4 + c] - data[(y * W + (W - 1)) * 4 + c]);
        if (sX > maxSeamX) maxSeamX = sX;
        const iX = Math.abs(data[(y * W + 1) * 4 + c] - data[(y * W + 0) * 4 + c]);
        if (iX > maxIntX) maxIntX = iX;
      }
    }
    for (let x = 0; x < W; x++) {
      for (let c = 0; c < 4; c++) {
        const sY = Math.abs(data[(0 * W + x) * 4 + c] - data[((H - 1) * W + x) * 4 + c]);
        if (sY > maxSeamY) maxSeamY = sY;
        const iY = Math.abs(data[(1 * W + x) * 4 + c] - data[(0 * W + x) * 4 + c]);
        if (iY > maxIntY) maxIntY = iY;
      }
    }
    assert.ok(maxSeamX <= maxIntX + 4, `${kind} X wrap seam (${maxSeamX}) must stay continuous vs interior (${maxIntX})`);
    assert.ok(maxSeamY <= maxIntY + 4, `${kind} Y wrap seam (${maxSeamY}) must stay continuous vs interior (${maxIntY})`);

    const shader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    M[kind].onBeforeCompile(shader, {});
    assert.ok(shader.fragmentShader.includes('#define MT_PBR_TRIPLANAR'), `M.${kind} enables triplanar PBR`);
    assert.ok(!shader.fragmentShader.includes('sign(mtTriN)'), `M.${kind} must not invert U normal via sign(mtTriN) with unflipped UVs`);
    assert.ok(!shader.fragmentShader.includes('pow(abs(mtTriN)'), `M.${kind} uses NaN-safe squared triplanar weights`);
    assert.equal(shader.uniforms.uPbrMap.value, spec.texture, `M.${kind} binds uPbrMap`);
  }
});
