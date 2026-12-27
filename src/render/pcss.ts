import * as THREE from 'three';

// ---------------------------------------------------------------------------
// 物理接触硬化软阴影（PCSS — Percentage-Closer Soft Shadows）
//   在 Three.js r187 中，THREE.BasicShadowMap 绑定原始深度 sampler2D（而非硬件比较
//   sampler2DShadow），因此可在片元着色器中先做 12 点旋转 Vogel 盘遮挡物深度搜索，
//   再按「遮挡物到受光面距离」动态计算物理半影宽度：
//     - 贴近墙根、窗台、檐口、石基接缝处：半影收缩至 ~0.65 texel，接触影如刀刻般锐利；
//     - 远离钟楼尖顶或高大树冠的地面：半影自然柔和发散，呈现真实阳光摄影质感。
//   低画质档继续走 THREE.PCFShadowMap，不受本补丁影响。
// ---------------------------------------------------------------------------

let installed = false;

const BASIC_GET_SHADOW_ANCHOR = `#else
\t\tfloat getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
\t\t\tfloat shadow = 1.0;
\t\t\tshadowCoord.xyz /= shadowCoord.w;
\t\t\t#ifdef USE_REVERSED_DEPTH_BUFFER
\t\t\t\tshadowCoord.z -= shadowBias;
\t\t\t#else
\t\t\t\tshadowCoord.z += shadowBias;
\t\t\t#endif
\t\t\tbool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
\t\t\tbool frustumTest = inFrustum && shadowCoord.z <= 1.0;
\t\t\tif ( frustumTest ) {
\t\t\t\tfloat depth = texture2D( shadowMap, shadowCoord.xy ).r;
\t\t\t\t#ifdef USE_REVERSED_DEPTH_BUFFER
\t\t\t\t\tshadow = step( depth, shadowCoord.z );
\t\t\t\t#else
\t\t\t\t\tshadow = step( shadowCoord.z, depth );
\t\t\t\t#endif
\t\t\t}
\t\t\treturn mix( 1.0, shadow, shadowIntensity );
\t\t}
\t#endif`;

const PCSS_GET_SHADOW_REPLACEMENT = `#else
\t\tfloat pcss_ign( vec2 p ) {
\t\t\treturn fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) );
\t\t}
\t\tvec2 pcss_vogel( int idx, int count, float phi ) {
\t\t\tfloat r = sqrt( ( float( idx ) + 0.5 ) / float( count ) );
\t\t\tfloat theta = float( idx ) * 2.399963229728653 + phi;
\t\t\treturn vec2( cos( theta ), sin( theta ) ) * r;
\t\t}
\t\tfloat getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
\t\t\tfloat shadow = 1.0;
\t\t\tshadowCoord.xyz /= shadowCoord.w;
\t\t\t#ifdef USE_REVERSED_DEPTH_BUFFER
\t\t\t\tshadowCoord.z -= shadowBias;
\t\t\t#else
\t\t\t\tshadowCoord.z += shadowBias;
\t\t\t#endif
\t\t\tbool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
\t\t\tbool frustumTest = inFrustum && shadowCoord.z <= 1.0;
\t\t\tif ( frustumTest ) {
\t\t\t\tvec2 texelSize = vec2( 1.0 ) / shadowMapSize;
\t\t\t\t// 按 2048 基准归一化分辨率，使高/极高画质（2048/4096）保持一致的物理世界半影宽度；搜索半径始终 >= 最大半影避免外缘硬截断
\t\t\t\tfloat resScale = shadowMapSize.x * 0.00048828125;
\t\t\t\tfloat phi = pcss_ign( gl_FragCoord.xy ) * 6.28318530718;
\t\t\t\tfloat maxPenumbra = max( shadowRadius * 3.0, 3.2 );
\t\t\t\tfloat searchRadius = maxPenumbra * resScale;

\t\t\t\t// Step 1: 12 点旋转 Vogel 盘遮挡物搜索（无遮挡像素提前返回 1.0，零冗余滤波开销）
\t\t\t\tfloat blockerSum = 0.0;
\t\t\t\tfloat blockerCount = 0.0;
\t\t\t\tfor ( int i = 0; i < 12; i ++ ) {
\t\t\t\t\tvec2 uv = shadowCoord.xy + pcss_vogel( i, 12, phi ) * searchRadius * texelSize;
\t\t\t\t\tfloat d = texture2D( shadowMap, uv ).r;
\t\t\t\t\t#ifdef USE_REVERSED_DEPTH_BUFFER
\t\t\t\t\t\tif ( d > shadowCoord.z ) { blockerSum += d; blockerCount += 1.0; }
\t\t\t\t\t#else
\t\t\t\t\t\tif ( d < shadowCoord.z ) { blockerSum += d; blockerCount += 1.0; }
\t\t\t\t\t#endif
\t\t\t\t}
\t\t\t\tif ( blockerCount < 0.5 ) {
\t\t\t\t\treturn 1.0;
\t\t\t\t}

\t\t\t\t// Step 2: 物理接触硬化半影宽度（紧贴物体极锐利，离地越高越柔和发散）
\t\t\t\tfloat avgBlocker = blockerSum / blockerCount;
\t\t\t\tfloat receiverGap = abs( shadowCoord.z - avgBlocker );
\t\t\t\tfloat penumbraTexels = clamp( 0.55 + receiverGap * 82.0 * shadowRadius, 0.55, maxPenumbra ) * resScale;

\t\t\t\t// Step 3: 16 点解相关旋转 Vogel 盘 PCF 软阴影滤波
\t\t\t\tfloat pcfPhi = phi + 1.04719755;
\t\t\t\tfloat lit = 0.0;
\t\t\t\tfor ( int i = 0; i < 16; i ++ ) {
\t\t\t\t\tvec2 uv = shadowCoord.xy + pcss_vogel( i, 16, pcfPhi ) * penumbraTexels * texelSize;
\t\t\t\t\tfloat d = texture2D( shadowMap, uv ).r;
\t\t\t\t\t#ifdef USE_REVERSED_DEPTH_BUFFER
\t\t\t\t\t\tlit += step( d, shadowCoord.z );
\t\t\t\t\t#else
\t\t\t\t\t\tlit += step( shadowCoord.z, d );
\t\t\t\t\t#endif
\t\t\t\t}
\t\t\t\tshadow = lit * 0.0625;
\t\t\t}
\t\t\treturn mix( 1.0, shadow, shadowIntensity );
\t\t}
\t#endif`;

/** 为 Three.js BasicShadowMap 分支安装 PCSS 物理接触硬化软阴影（幂等，仅执行一次） */
export function installPCSS(): boolean {
  if (installed) return true;
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (!chunk.includes(BASIC_GET_SHADOW_ANCHOR)) {
    return false;
  }
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(BASIC_GET_SHADOW_ANCHOR, PCSS_GET_SHADOW_REPLACEMENT);
  installed = true;
  return true;
}
