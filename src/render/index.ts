/** Public API barrel for `src/render/`. */
export { createWarmStudioIBL, type StudioIBL } from './ibl';
export { createLeafClusterTexture } from './leafTexture';
export { M, U, GLSL_NOISE, makeMaterial, makeBulbMaterial, type MatOpts } from './materials';
export { getProceduralPbrMap, type PbrMapSpec, type PbrSurface } from './pbrMaps';
export { installPCSS } from './pcss';
export { GradeEffect, createPost, type Post, type Quality } from './post';
