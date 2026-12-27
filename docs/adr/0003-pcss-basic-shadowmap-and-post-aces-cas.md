# ADR 0003: PCSS on BasicShadowMap & Split Post-ACES CAS Pass

- **Status:** Accepted
- **Scope:** `src/render/pcss.ts`, `src/render/post.ts`, `src/main.ts`

## Context
Default Three.js shadow maps produced either razor-hard or uniformly blurry shadows, while merging `BloomEffect`, `ToneMappingEffect` (ACES), and `GradeEffect` (FidelityFX CAS sharpening) into a single `EffectPass` caused CAS to sample pre-ACES HDR `inputBuffer` luminance, producing halo artifacts and soft output.

## Decision
1. **PCSS on `THREE.BasicShadowMap`:** Three.js `r187` binds raw `sampler2D` depth textures under `BasicShadowMap` (whereas `PCFSoftShadowMap` binds `sampler2DShadow`). `src/render/pcss.ts` patches the shadow chunk with a 12-tap blocker search + 16-tap Vogel-disk PCF filter, setting `searchRadius = maxPenumbra * resScale` so contact shadows stay sharp and distant penumbras soften physically.
2. **Split Post-Processing Passes:** `src/render/post.ts` separates `EffectPass(camera, bloom, tone)` from `EffectPass(camera, grade, vignette)` so `GradeEffect` CAS always samples post-ACES LDR.
3. **Default-Off Tilt-Shift & Ultra DPR:** `TiltShiftEffect` is disabled by default (`setTiltEnabled` is wired only to Photo Mode) and `ultra` quality locks high DPR in `src/main.ts` to keep gameplay crisp.

## Consequences
- Gameplay views remain razor-sharp with contact-hardening soft shadows.
- Never switch renderer `shadowMap.type` away from `BasicShadowMap` without replacing `pcss.ts`, and never merge `grade` back into the `bloom + tone` `EffectPass`.
