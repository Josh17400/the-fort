/* The Fort v2.0 — ChaosGL v2 Core & AAA 2.5D PBR WebGL2 World Renderer
 * Exclusive module: js/v2_chaosgl2.js
 *
 * Architecture:
 *  - ZERO GL->2D transferToImageBitmap readbacks in AAA High mode (tier: 2, isAAA()).
 *  - Dedicated main-thread WebGL2 world canvas (#cvGL, iOS 15+ WKWebView compatible —
 *    no OffscreenCanvas required) layered behind transparent #cv (HUD + crisp world UI).
 *  - Persistent VAOs + double-buffered streamed typed-array instanced VBOs.
 *  - Bounded 2048x2048 multi-page PBR Atlas with LRU page eviction, dedicated Terrain/Fort
 *    slots, and GPU-accelerated MRT Sobel Normal + Material (Roughness/Metallic/AO/Emissive)
 *    baking on sub-rect upload.
 *  - Single-pass multi-light 2.5D PBR shader: directional sun/moon lighting (matching G.todT)
 *    + up to 96 simultaneous dynamic point & spot lights via std140 UBO, wet-surface rain
 *    sheen (FORT_V2.weather.wetness), volumetric sweeping searchlights & headlight shafts,
 *    GPU atmospheric Fog-of-War & night starfield.
 *  - GPU-instanced AAA combat spectacle: multi-stage volumetric HDR fireballs, tapered glowing
 *    tracer ribbons, spinning metallic shell casings, heat-glowing gun barrels, corkscrew
 *    missile plumes, refractive blast shockwaves, and fire heat-haze.
 *  - Multi-pass WebGL2 Post-Processing: Dual-Kawase HDR Bloom + Shockwave Refraction +
 *    Heat Haze + Chromatic Punch + ACES Filmic Tonemapping + Vignette + Film Grain +
 *    AQ-integrated adaptive resolution scaling.
 *  - Full webglcontextlost / webglcontextrestored handling with automatic Canvas2D fallback.
 *  - Also enhances Medium (tier: 1) & Low (tier: 0) via tuned ChaosGL batching & light polish.
 */
(function (global) {
  'use strict';

  const V2 = global.FORT_V2;
  if (!V2) return;

  // ==================== CONSTANTS & MATERIAL CLASSES ====================
  const MAX_LIGHTS = 96;
  const MAX_WAVES = 8;
  const MAX_HEAT = 4;
  const ATLAS_SIZE = 2048;
  const STRIDE_FLOATS = 20; // 80 bytes per instance
  const STRIDE_BYTES = STRIDE_FLOATS * 4;
  const FULL_ARC = Math.PI * 2 - 1e-6;
  const AC = [0, 2, 2, 6, 8, 4, 0, 4, 6, 5, 5];

  // Material classes passed to GPU Normal/Material baker & PBR shader
  const MAT_TERRAIN = 0;
  const MAT_FORT = 1;
  const MAT_UNIT = 2;
  const MAT_VEHICLE = 3;
  const MAT_AIRCRAFT = 4;
  const MAT_BOSS = 5;
  const MAT_FX = 6;
  const MAT_METAL = 7;

  // Instance primitive modes
  const MODE_SPRITE = 0;
  const MODE_RECT = 1;
  const MODE_ELLIPSE = 2;
  const MODE_CAPSULE = 3;
  const MODE_RING = 4;
  const MODE_RIBBON = 5;
  const MODE_VOLCONE = 6;
  const MODE_FIREBALL = 7;
  const MODE_RADIAL = 8;
  const MODE_QUADPOLY = 9;

  // Blend / shading roles
  const BLEND_PBR = 0;
  const BLEND_ADD = 1;
  const BLEND_SHADOW = 2;
  const BLEND_UNLIT = 3;

  // Screen-tile light culling grid (8x4 = 32 tiles, 96-bit bitmask per tile in LightBlock UBO)
  const TILE_COLS = 8;
  const TILE_ROWS = 4;
  const TILE_COUNT = TILE_COLS * TILE_ROWS;
  const MAX_BAKES_PER_FRAME = 4;
  const MAX_PENDING_BAKES = 512;
  const MAX_CUSTOM_LIGHTS = 128;

  // Adaptive resolution scale per AQ.lv (0..3):
  // Phones already govern cv.width/cv.height via aqDpr() in index.html, so keep 1.0 to avoid double-downscaling blur!
  // Desktop stays 1:1 native pixel crisp across AQ.lv 0..2.
  const RES_SCALES_MOBILE = [1.0, 1.0, 1.0, 1.0];
  const RES_SCALES_DESKTOP = [1.0, 1.0, 1.0, 0.9];

  // ==================== GLSL ES 3.00 SHADER SUITE ====================

  // 1. GPU Procedural 2.5D Normal + Material Baker (MRT)
  const SH_BAKER_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
uniform vec4 uBounds; // u0, v0, u1, v1 in [0,1]
out vec2 vUV;
void main() {
  vUV = mix(uBounds.xy, uBounds.zw, aPos);
  gl_Position = vec4(aPos * 2.0 - 1.0, 0.0, 1.0);
}`;

  const SH_BAKER_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
uniform sampler2DArray uAlbedo;
uniform float uLayer;
uniform vec4 uBounds;
uniform vec2 uTexel;
uniform int uMatClass;
in vec2 vUV;
layout(location=0) out vec4 oNormal;
layout(location=1) out vec4 oMat;

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec4 sampleClamped(vec2 uv) {
  vec2 lo = uBounds.xy + uTexel * 0.5;
  vec2 hi = max(lo, uBounds.zw - uTexel * 0.5);
  return textureLod(uAlbedo, vec3(clamp(uv, lo, hi), uLayer), 0.0);
}

float heightAt(vec2 uv, float alphaWeight) {
  vec4 s = sampleClamped(uv);
  float a = s.a;
  vec3 rgb = a > 0.002 ? s.rgb / a : vec3(0.0);
  float l = luma(rgb);
  // Alpha dome bevel pushes edges inward so top-down hulls read convex
  float dome = smoothstep(0.0, 0.85, a);
  return mix(l, l * 0.62 + dome * 0.38, alphaWeight) * (a > 0.01 ? 1.0 : 0.0);
}

void main() {
  vec4 c0 = sampleClamped(vUV);
  float a = c0.a;
  vec3 rgb = a > 0.002 ? clamp(c0.rgb / a, 0.0, 1.0) : vec3(0.0);
  float lum = luma(rgb);
  float cMax = max(rgb.r, max(rgb.g, rgb.b));
  float cMin = min(rgb.r, min(rgb.g, rgb.b));
  float sat = cMax > 0.001 ? (cMax - cMin) / cMax : 0.0;

  // Per-class bevel & relief weights
  float alphaW = (uMatClass == 0 || uMatClass == 1) ? 0.15 : (uMatClass == 6 ? 0.0 : 0.55);
  float relief = (uMatClass == 0) ? 2.4 : (uMatClass == 1 ? 3.2 : (uMatClass == 5 ? 3.0 : (uMatClass == 3 || uMatClass == 4 ? 2.6 : 2.1)));
  if (uMatClass == 6) relief = 0.0;

  vec2 t = uTexel;
  float hTL = heightAt(vUV + vec2(-t.x, -t.y), alphaW);
  float hTC = heightAt(vUV + vec2( 0.0, -t.y), alphaW);
  float hTR = heightAt(vUV + vec2( t.x, -t.y), alphaW);
  float hML = heightAt(vUV + vec2(-t.x,  0.0), alphaW);
  float hMC = heightAt(vUV,                    alphaW);
  float hMR = heightAt(vUV + vec2( t.x,  0.0), alphaW);
  float hBL = heightAt(vUV + vec2(-t.x,  t.y), alphaW);
  float hBC = heightAt(vUV + vec2( 0.0,  t.y), alphaW);
  float hBR = heightAt(vUV + vec2( t.x,  t.y), alphaW);

  // Sobel 3x3 gradient (u increases +X right, v increases +Y down)
  float gx = (hTR + 2.0 * hMR + hBR) - (hTL + 2.0 * hML + hBL);
  float gy = (hBL + 2.0 * hBC + hBR) - (hTL + 2.0 * hTC + hTR);

  // Broad alpha edge curvature for smooth rounded hulls
  float aL = sampleClamped(vUV + vec2(-t.x * 2.0, 0.0)).a;
  float aR = sampleClamped(vUV + vec2( t.x * 2.0, 0.0)).a;
  float aT = sampleClamped(vUV + vec2(0.0, -t.y * 2.0)).a;
  float aB = sampleClamped(vUV + vec2(0.0,  t.y * 2.0)).a;
  if (uMatClass >= 2 && uMatClass <= 5) {
    gx += (aR - aL) * 0.75;
    gy += (aB - aT) * 0.75;
  }

  vec3 n = normalize(vec3(-gx * relief, -gy * relief, 1.0));
  oNormal = vec4(n * 0.5 + 0.5, clamp(hMC, 0.0, 1.0));

  // Physically-inspired material heuristics: R=roughness, G=metallic, B=ao, A=emissive
  float rough = 0.75;
  float metal = 0.08;
  float avgNbr = (hTL + hTC + hTR + hML + hMR + hBL + hBC + hBR) * 0.125;
  float cavity = clamp((avgNbr - hMC) * 2.4, 0.0, 0.45);
  float edgeAO = (uMatClass >= 2 && uMatClass <= 5) ? (1.0 - smoothstep(0.15, 0.85, a)) * 0.25 : 0.0;
  float ao = clamp(1.0 - cavity - edgeAO, 0.42, 1.0);
  float emis = 0.0;

  // Detect blue/cyan glass canopies & genuine high-saturation glowing accents (never wash out bright metal/camo)
  bool isGlass = (rgb.b > rgb.r * 1.18 + 0.06) && (lum > 0.12 && lum < 0.78);
  float hotOrange = smoothstep(0.82, 0.98, rgb.r) * smoothstep(0.36, 0.76, rgb.g) * (1.0 - smoothstep(0.45, 0.75, rgb.b)) * smoothstep(0.50, 0.78, sat);
  float hotRed = smoothstep(0.85, 0.98, rgb.r) * (1.0 - smoothstep(0.24, 0.45, rgb.g)) * (1.0 - smoothstep(0.24, 0.45, rgb.b)) * smoothstep(0.55, 0.80, sat);
  float hotCyan = smoothstep(0.65, 0.95, rgb.b) * smoothstep(0.62, 0.94, rgb.g) * (1.0 - smoothstep(0.45, 0.78, rgb.r)) * smoothstep(0.45, 0.75, sat);

  if (uMatClass == 0) { // TERRAIN
    rough = mix(0.94, 0.74, smoothstep(0.25, 0.7, lum));
    metal = 0.02;
    // Water / icy sheen detection for Island/Arctic theaters
    if (rgb.b > rgb.r * 1.15 + 0.05 && rgb.b > 0.25) {
      rough = 0.26;
      metal = 0.12;
    }
  } else if (uMatClass == 1) { // FORT
    rough = mix(0.86, 0.58, smoothstep(0.35, 0.75, lum));
    metal = smoothstep(0.25, 0.12, sat) * smoothstep(0.3, 0.65, lum) * 0.28;
  } else if (uMatClass == 2) { // UNIT / INFANTRY / CRATES
    rough = mix(0.78, 0.42, smoothstep(0.35, 0.8, lum));
    metal = smoothstep(0.28, 0.08, sat) * smoothstep(0.22, 0.7, lum) * 0.45;
    emis = max(hotRed * 0.75, max(hotOrange * 0.65, hotCyan * 0.8));
  } else if (uMatClass == 3) { // VEHICLE / ARMOR
    rough = isGlass ? 0.18 : mix(0.66, 0.34, smoothstep(0.2, 0.75, lum));
    metal = isGlass ? 0.25 : mix(0.22, 0.72, smoothstep(0.38, 0.08, sat) * smoothstep(0.18, 0.7, lum));
    emis = max(hotRed * 0.8, max(hotOrange * 0.7, hotCyan * 0.8));
  } else if (uMatClass == 4) { // AIRCRAFT
    rough = isGlass ? 0.14 : mix(0.48, 0.24, smoothstep(0.25, 0.8, lum));
    metal = isGlass ? 0.3 : mix(0.45, 0.86, smoothstep(0.4, 0.05, sat));
    emis = max(hotOrange * 0.85, max(hotRed * 0.8, hotCyan * 0.85));
  } else if (uMatClass == 5) { // BOSS
    rough = isGlass ? 0.16 : mix(0.56, 0.28, smoothstep(0.22, 0.78, lum));
    metal = isGlass ? 0.3 : mix(0.38, 0.84, smoothstep(0.38, 0.06, sat));
    emis = max(hotRed * 0.9, max(hotOrange * 0.85, hotCyan * 0.9));
  } else if (uMatClass == 7) { // METAL / BASE STRUCTURES / SILO / RADAR / MINES
    rough = isGlass ? 0.2 : mix(0.64, 0.34, smoothstep(0.25, 0.75, lum));
    metal = mix(0.28, 0.76, smoothstep(0.32, 0.06, sat) * smoothstep(0.18, 0.72, lum));
    emis = max(hotRed * 0.85, max(hotOrange * 0.75, hotCyan * 0.85));
  } else { // FX
    rough = 0.8;
    metal = 0.0;
    ao = 1.0;
    emis = clamp(lum * 1.2, 0.0, 1.0);
  }

  oMat = vec4(clamp(rough, 0.08, 0.98), clamp(metal, 0.0, 0.95), ao, clamp(emis, 0.0, 1.0) * step(0.05, a));
}`;

  // 2. Instanced 2.5D PBR World + Ribbon + Volumetric Cone + Fireball Renderer (MRT)
  const SH_WORLD_VS = `#version 300 es
precision highp float;
precision highp int;

layout(location=0) in vec2 aQuad;
layout(location=1) in vec4 aMat;    // m.a, m.b, m.c, m.d
layout(location=2) in vec2 aTrans;  // m.e, m.f
layout(location=3) in vec4 aRect;   // x, y, w, h
layout(location=4) in vec4 aUV;     // u0, v0, u1, v1 (or shape params)
layout(location=5) in vec4 aColor;  // rgba normalized
layout(location=6) in vec4 aFlags;  // mode, blendMode, matClass, emissiveBoost (0..255)
layout(location=7) in vec4 aExtra;  // elevation, param0, param1, param2

uniform vec2 uRes;      // logical cv.width, cv.height
uniform vec2 uCamOff;   // camera pixel offset (VW/2+sx)*dpr, (VH/2+sy)*dpr
uniform float uCamScale; // sc * dpr

out vec2 vUV;
out vec2 vLocal;
out vec4 vParams;
out vec4 vColor;
out vec4 vFlags;
out vec4 vExtra;
out vec2 vWorldPos;
out vec4 vRot;      // normalized 2x2 rotation basis for world normals
out vec2 vScale;

void main() {
  float mode = aFlags.x;

  // Mode 9: Screen-space convex quad / triangle (zero batch breaks for complex Canvas2D polygon fills!)
  if (mode > 8.5) {
    vec2 p;
    if (aQuad.x < 0.5 && aQuad.y < 0.5) p = aMat.xy;
    else if (aQuad.x > 0.5 && aQuad.y < 0.5) p = aMat.zw;
    else if (aQuad.x < 0.5 && aQuad.y > 0.5) p = aTrans.xy;
    else p = aRect.xy;
    gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0);
    vWorldPos = (p - uCamOff) / max(uCamScale, 1e-4);
    vUV = aQuad;
    vLocal = aQuad * 2.0 - 1.0;
    vRot = vec4(1.0, 0.0, 0.0, 1.0);
    vScale = vec2(1.0);
    vParams = vec4(0.0);
    vColor = aColor;
    vFlags = aFlags;
    vExtra = aExtra;
    return;
  }

  vec2 s = vec2(max(length(aMat.xy), 1e-4), max(length(aMat.zw), 1e-4));
  vec2 h = abs(aRect.zw) * 0.5;
  vec2 lp;

  if (mode < 0.5 || mode > 4.5) {
    // Sprite, Ribbon, Volumetric Cone, Fireball, Radial
    lp = aRect.xy + aQuad * aRect.zw;
    vUV = (mode < 0.5) ? mix(aUV.xy, aUV.zw, aQuad) : aQuad;
    vLocal = aQuad * 2.0 - 1.0;
  } else {
    // AA SDF shapes (rect, ellipse, capsule, ring) with 1px AA margin
    vLocal = (aQuad * 2.0 - 1.0) * (h + 1.0 / s);
    lp = aRect.xy + aRect.zw * 0.5 + vLocal;
    vUV = aQuad;
  }

  vec2 p = aMat.xy * lp.x + aMat.zw * lp.y + aTrans;
  gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0);

  vWorldPos = (p - uCamOff) / max(uCamScale, 1e-4);
  vRot = vec4(aMat.xy / s.x, aMat.zw / s.y);
  vScale = s;
  vParams = vec4(h, aUV.xy);
  vColor = aColor;
  vFlags = aFlags;
  vExtra = aExtra;
}`;

  const SH_WORLD_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;

uniform sampler2DArray uAlbedo;
uniform sampler2DArray uNormal;
uniform sampler2DArray uMat;

uniform vec3 uSunDir;      // normalized 3D light direction toward sun/moon (+z up)
uniform vec3 uSunCol;      // linear radiance
uniform vec3 uAmbCol;      // linear hemisphere ambient inside sight
uniform vec3 uFarAmbCol;   // linear ambient beyond sight at night
uniform vec2 uInvTilePx;   // (8.0 / glW, 4.0 / glH) for 8x4 tile light culling
uniform float uSightRad;
uniform float uNightK;
uniform float uWetness;
uniform float uLightning;
uniform float uTime;
uniform float uHdrScale;   // 1.0 for RGBA16F, 0.5 for RGBA8 soft-HDR
uniform int uLightCount;

layout(std140) uniform LightBlock {
  vec4 uLightPosRad[96];   // xy=worldPos, z=radius, w=height
  vec4 uLightColInt[96];   // rgb=linear color, w=intensity
  vec4 uLightDirCone[96];  // xy=spot dir, z=cosOuter (-2 for point), w=cosInner
  uvec4 uTileMasks[32];    // 8x4 tiles x 96-bit bitmask (x:0..31, y:32..63, z:64..95)
};

in vec2 vUV;
in vec2 vLocal;
in vec4 vParams;
in vec4 vColor;
in vec4 vFlags;
in vec4 vExtra;
in vec2 vWorldPos;
in vec4 vRot;
in vec2 vScale;

layout(location=0) out vec4 oScene;
layout(location=1) out vec4 oBloom;

float boxCov(float d, float h) {
  return clamp(min(h, d + 0.5) - max(-h, d - 0.5), 0.0, 1.0);
}

vec3 srgbToLin(vec3 c) {
  vec3 sc = max(c, vec3(0.0));
  return sc * (sc * (sc * 0.305306011 + 0.682171111) + 0.012522878);
}

vec3 safeHdr(vec3 c) {
  return (any(isnan(c)) || any(isinf(c))) ? vec3(0.0) : clamp(c, vec3(0.0), vec3(64.0));
}

int ctz32(uint v) {
  uint lsb = v & (~v + 1u);
  int r = 0;
  if ((lsb & 0xFFFF0000u) != 0u) r += 16;
  if ((lsb & 0xFF00FF00u) != 0u) r += 8;
  if ((lsb & 0xF0F0F0F0u) != 0u) r += 4;
  if ((lsb & 0xCCCCCCCCu) != 0u) r += 2;
  if ((lsb & 0xAAAAAAAAu) != 0u) r += 1;
  return r;
}

void evalLightPBR(
  int i, vec3 N, vec3 V, vec3 diffColor, vec3 F0,
  float specPow, float specNorm, float wet, float metal, float elev,
  inout vec3 totalLit, inout vec3 dynSpecBloom
) {
  vec4 pr = uLightPosRad[i];
  float rad = pr.z;
  if (rad <= 1e-3) return;
  vec2 d2 = pr.xy - vWorldPos;
  float dSq = dot(d2, d2);
  if (dSq >= rad * rad) return;

  float invD = inversesqrt(max(dSq, 1e-4));
  float dist = dSq * invD;

  vec4 dc = uLightDirCone[i];
  float spot = 1.0;
  if (dc.z > -1.5) {
    vec2 fromLight = -d2 * invD;
    float cosA = dot(fromLight, dc.xy);
    spot = smoothstep(dc.z, dc.w, cosA);
    if (spot <= 0.001) return;
  }

  float normD = clamp(dist / rad, 0.0, 1.0);
  float atten = pow(max(1e-4, 1.0 - normD), 1.85) / (1.0 + 0.00045 * dSq);
  vec4 ci = uLightColInt[i];
  float strength = ci.w * atten * spot;

  float dz = max(6.0, pr.w - elev * 18.0);
  vec3 L = normalize(vec3(d2, dz));
  float lNdL = clamp((dot(N, L) + 0.22) / 1.22, 0.0, 1.0);
  vec3 H = normalize(L + V);
  float lSpec = pow(max(dot(N, H), 1e-4), specPow) * specNorm * (0.45 + 0.75 * wet + 0.45 * metal);

  vec3 radCol = ci.rgb * strength;
  totalLit += (diffColor * lNdL + F0 * lSpec) * radCol;
  dynSpecBloom += F0 * lSpec * radCol * 0.22;
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm3(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; ++i) {
    v += a * noise2(p);
    p = p * 2.04 + vec2(13.7, 7.3);
    a *= 0.5;
  }
  return v;
}

void main() {
  float mode = vFlags.x;
  float blendMode = vFlags.y;
  float matClass = vFlags.z;
  float emisBoost = vFlags.w * 0.04; // 0..255 -> 0..10.2 HDR boost

  // --- Mode 5: Motion-blurred glowing HDR tracer / contrail / beam ribbon ---
  if (mode > 4.5 && mode < 5.5) {
    float u = vUV.x; // 0 tail -> 1 head
    float v = abs(vUV.y * 2.0 - 1.0);
    float style = vExtra.y; // 0=tracer, 1=contrail, 2=rail/laser
    float taper = mix(0.22, 1.0, smoothstep(0.0, 0.85, u));
    float core = exp(-pow(v / max(0.08, 0.34 * taper), 2.0));
    float halo = exp(-pow(v / max(0.2, 0.92 * taper), 2.0));
    float along = smoothstep(0.0, 0.55, u) * smoothstep(1.0, 0.92, u);
    if (style > 0.5 && style < 1.5) {
      // Soft smoky contrail / missile smoke ribbon
      float n = noise2(vec2(u * 10.0 - uTime * 3.0, vUV.y * 4.0 + vExtra.z));
      float a = halo * smoothstep(0.0, 0.25, u) * (1.0 - smoothstep(0.75, 1.0, u)) * (0.65 + 0.35 * n) * vColor.a;
      vec3 col = srgbToLin(vColor.rgb) * (uAmbCol + uSunCol * 0.75);
      oScene = vec4(col * a * uHdrScale, a);
      oBloom = vec4(0.0, 0.0, 0.0, a * 0.2);
      return;
    }
    vec3 baseCol = srgbToLin(vColor.rgb);
    float hotTip = smoothstep(0.55, 0.98, u) * core;
    vec3 hdr = safeHdr((baseCol * (halo * 0.9 + core * 1.8) + vec3(1.0, 0.97, 0.88) * hotTip * 2.4) * along * vColor.a * (1.0 + emisBoost));
    oScene = vec4(hdr * uHdrScale, 0.0);
    oBloom = vec4(hdr * (0.75 + 0.45 * uNightK) * uHdrScale, 0.0);
    return;
  }

  // --- Mode 6: Volumetric sweeping searchlight / headlight dust cone ---
  if (mode > 5.5 && mode < 6.5) {
    float u = clamp(vUV.x, 0.0, 1.0); // 0 apex -> 1 far end
    float uc = clamp(u, 1e-4, 1.0 - 1e-4);
    float v = abs(vUV.y * 2.0 - 1.0);
    float spread = max(u, 0.025);
    float coneEdge = v / spread;
    if (coneEdge >= 1.0) discard;
    float radial = smoothstep(1.0, 0.22, coneEdge);
    float isSearch = vExtra.y; // 1.0 = searchlight, 0.0 = headlight
    float longFade = isSearch > 0.5
      ? smoothstep(0.0, 0.14, u) * (0.38 + 0.62 * pow(uc, 0.7)) * smoothstep(1.0, 0.82, u)
      : smoothstep(0.0, 0.08, u) * pow(1.0 - uc, 1.35) * (1.0 + 0.45 * smoothstep(0.32, 0.0, abs(u - 0.18)));
    float dust = 0.78 + 0.34 * noise2(vWorldPos * 0.055 + vec2(uTime * 0.35, -uTime * 0.22));
    float a = radial * longFade * dust * vColor.a;
    vec3 hdr = safeHdr(srgbToLin(vColor.rgb) * a * (1.0 + emisBoost * 0.35));
    oScene = vec4(hdr * uHdrScale, 0.0);
    oBloom = vec4(hdr * 0.34 * uHdrScale, 0.0);
    return;
  }

  // --- Mode 7: Multi-stage procedural HDR volumetric fireball ---
  if (mode > 6.5 && mode < 7.5) {
    float age = clamp(vExtra.y, 0.0, 1.0);
    float seed = vExtra.z;
    vec2 p = vLocal;
    float r = length(p);
    if (r >= 1.0) discard;
    float ang = r > 1e-4 ? atan(p.y, p.x) : 0.0;
    vec2 np = p * (2.8 + age * 1.6) + vec2(seed * 7.1, -age * 2.6 + seed * 3.7);
    float turb = fbm3(np + vec2(cos(ang + age * 2.2), sin(ang - age * 1.6)) * 0.48);
    float warpedR = r * (0.76 + 0.56 * turb);
    float mask = smoothstep(1.0, 0.30, warpedR);
    if (mask <= 0.002) discard;

    // Temperature cools from center outward and over lifetime
    float temp = clamp((1.0 - warpedR * 1.05) * (1.06 - age * 0.88) + (turb - 0.48) * 0.52, 0.0, 1.18);
    vec3 soot = vec3(0.04, 0.035, 0.032);
    vec3 deepRed = vec3(0.75, 0.09, 0.012);
    vec3 orange = vec3(1.45, 0.36, 0.035);
    vec3 gold = vec3(2.2, 1.12, 0.22);
    vec3 whiteCore = vec3(3.1, 2.5, 1.65);

    vec3 col = mix(soot, deepRed, smoothstep(0.10, 0.36, temp));
    col = mix(col, orange, smoothstep(0.34, 0.62, temp));
    col = mix(col, gold, smoothstep(0.60, 0.88, temp));
    col = mix(col, whiteCore, smoothstep(0.88, 1.14, temp));

    // Tight crisp core flash only on very first frames (NaN-free cube)
    float ia = max(0.0, 1.0 - age);
    float coreFlash = exp(-r * r * 11.0) * (ia * ia * ia) * 1.35;
    col += vec3(1.0, 0.88, 0.62) * coreFlash;

    float fadeOut = smoothstep(1.0, 0.54, age) * smoothstep(0.0, 0.08, age + 0.05);
    float alpha = mask * fadeOut * vColor.a;
    // Blend sooty outer edge via normal alpha, hot core radiates HDR
    float fireK = smoothstep(0.24, 0.64, temp);
    vec3 finalCol = safeHdr(col * (1.0 + emisBoost * 0.16));
    float outAlpha = mix(alpha * 0.90, 0.0, fireK * 0.62);
    oScene = vec4(finalCol * alpha * uHdrScale, outAlpha);
    oBloom = vec4(max(finalCol - vec3(0.75), vec3(0.0)) * alpha * (0.28 + 0.16 * uNightK) * uHdrScale, 0.0);
    return;
  }

  // --- Mode 8: Smooth radial light / glow halo ---
  if (mode > 7.5 && mode < 8.5) {
    float r = length(vLocal);
    if (r >= 1.0) discard;
    float fall = pow(max(1e-4, 1.0 - r), 2.6);
    float core = exp(-r * r * 9.5) * 0.45;
    float a = (fall + core) * vColor.a;
    vec3 hdr = safeHdr(srgbToLin(vColor.rgb) * a * (1.0 + emisBoost * 0.32));
    if (blendMode > 0.5 && blendMode < 1.5) {
      oScene = vec4(hdr * uHdrScale, 0.0);
      oBloom = vec4(hdr * (0.30 + 0.16 * uNightK) * uHdrScale, 0.0);
    } else {
      oScene = vec4(hdr * uHdrScale, a);
      oBloom = vec4(0.0, 0.0, 0.0, a * 0.1);
    }
    return;
  }

  // --- Modes 0..4 & 9: Sprites, Anti-Aliased Vector Primitives, and Instanced Polygons ---
  vec3 albedoLin = vec3(1.0);
  float alpha = 1.0;
  vec3 localN = vec3(0.0, 0.0, 1.0);
  float rough = 0.68;
  float metal = 0.15;
  float ao = 1.0;
  float bakedEmis = 0.0;
  bool isFxSmoke = (matClass > 5.5 && matClass < 6.5);

  if (mode < 0.5) {
    vec3 uvw = vec3(vUV, vExtra.w);
    vec4 texC = texture(uAlbedo, uvw);
    alpha = texC.a * vColor.a;
    if (alpha <= 0.002) discard;
    vec3 srgb = texC.a > 0.002 ? clamp(texC.rgb / texC.a, 0.0, 1.0) : vec3(0.0);
    albedoLin = srgbToLin(srgb * vColor.rgb);

    if (blendMode < 0.5 && !isFxSmoke) {
      vec4 nm = texture(uNormal, uvw);
      vec3 rawN = nm.rgb * 2.0 - 1.0;
      localN = dot(rawN, rawN) > 1e-5 ? normalize(rawN) : vec3(0.0, 0.0, 1.0);
      vec4 mt = texture(uMat, uvw);
      rough = clamp(mt.r, 0.08, 0.98);
      metal = clamp(mt.g, 0.0, 0.95);
      ao = clamp(mt.b, 0.3, 1.0);
      bakedEmis = clamp(mt.a, 0.0, 1.0);
    }
  } else if (mode > 8.5) {
    alpha = vColor.a;
    if (alpha <= 0.002) discard;
    albedoLin = srgbToLin(vColor.rgb);
  } else {
    vec2 s = vScale;
    float cov = 1.0;
    if (mode < 1.5) {
      cov = boxCov(abs(vLocal.x) * s.x, vParams.x * s.x) * boxCov(abs(vLocal.y) * s.y, vParams.y * s.y);
    } else if (mode < 2.5) {
      vec2 rr = max(vParams.xy, vec2(1e-5));
      vec2 qq = vLocal / rr;
      float f = length(qq);
      float g = length(qq / rr);
      float sm = sqrt(max(1e-8, abs(s.x * s.y)));
      float hp = min(rr.x, rr.y) * sm;
      float d = f > 1e-5 ? (f - 1.0) * f / max(g, 1e-9) * sm : -hp;
      cov = boxCov(max(0.0, d + hp), hp);
      float z2 = max(0.05, 1.0 - min(0.95, dot(qq, qq)));
      localN = normalize(vec3(qq * 0.65, sqrt(z2)));
    } else if (mode < 3.5) {
      float dx = max(abs(vLocal.x) - vParams.z, 0.0);
      cov = boxCov(length(vec2(dx * s.x, vLocal.y * s.y)), vParams.w * s.y);
    } else {
      float sm = sqrt(max(1e-8, abs(s.x * s.y)));
      cov = boxCov(abs(length(vLocal) - vParams.z) * sm, vParams.w * sm);
    }
    alpha = vColor.a * cov;
    if (alpha <= 0.002) discard;
    albedoLin = srgbToLin(vColor.rgb);
    if (matClass > 2.5 && matClass < 5.5) { rough = 0.42; metal = 0.45; }
  }

  // --- Shadow pass: soft darkening, moderated at night ---
  if (blendMode > 1.5 && blendMode < 2.5) {
    float shA = alpha * mix(1.0, 0.45, uNightK);
    oScene = vec4(0.0, 0.0, 0.0, shA);
    oBloom = vec4(0.0);
    return;
  }

  // --- Additive / Emissive pass (single-batch premultiplied additive!) ---
  if (blendMode > 0.5 && blendMode < 1.5) {
    vec3 hdr = safeHdr(albedoLin * alpha * (1.0 + emisBoost * 0.5));
    oScene = vec4(hdr * uHdrScale, 0.0);
    oBloom = vec4(hdr * (0.35 + 0.20 * uNightK) * uHdrScale, 0.0);
    return;
  }

  // --- Unlit pass (world rings/bars/overlays inside world order) ---
  if (blendMode > 2.5) {
    vec3 hdr = safeHdr(albedoLin * (1.0 + emisBoost * 0.35));
    oScene = vec4(hdr * alpha * uHdrScale, alpha);
    float bLuma = max(dot(hdr, vec3(0.3, 0.6, 0.1)) - 1.25, 0.0);
    oBloom = vec4(hdr * bLuma * 0.4 * alpha * uHdrScale, alpha * 0.4);
    return;
  }

  // --- Fast Diffuse-Only Path for Smoke / MAT_FX (avoids 96-light PBR fill-rate stall on overlapping smoke!) ---
  if (isFxSmoke) {
    float dist0 = length(vWorldPos);
    float farMask = smoothstep(uSightRad * 0.86, uSightRad * 1.06, dist0);
    vec3 amb = mix(uAmbCol, uFarAmbCol, farMask * uNightK);
    vec3 lit = albedoLin * (amb + uSunCol * 0.72 * mix(1.0, 0.35, farMask * uNightK));
    if (uLightning > 0.005) {
      lit += albedoLin * vec3(0.75, 0.88, 1.15) * uLightning * 0.9;
    }
    // Cheap top-6 priority tile lights (fires/explosions/lasers illuminate smoke plumes softly)
    if (uLightCount > 0) {
      int tx = clamp(int(gl_FragCoord.x * uInvTilePx.x), 0, 7);
      int ty = clamp(3 - int(gl_FragCoord.y * uInvTilePx.y), 0, 3);
      uint w0 = uTileMasks[ty * 8 + tx].x;
      for (int k = 0; k < 6; ++k) {
        if (w0 == 0u) break;
        int idx = ctz32(w0);
        w0 &= (w0 - 1u);
        vec4 pr = uLightPosRad[idx];
        vec2 d2 = pr.xy - vWorldPos;
        float dSq = dot(d2, d2);
        float r2 = pr.z * pr.z;
        if (dSq < r2) {
          float att = (1.0 - sqrt(dSq) / max(pr.z, 1.0));
          vec4 ci = uLightColInt[idx];
          lit += albedoLin * ci.rgb * (ci.w * att * att * 0.65);
        }
      }
    }
    lit = safeHdr(lit + albedoLin * (emisBoost * 0.25));
    oScene = vec4(lit * alpha * uHdrScale, alpha);
    oBloom = vec4(0.0, 0.0, 0.0, alpha * 0.15);
    return;
  }

  // ==================== FULL 2.5D PBR LIGHTING PASS ====================
  // Transform local tangent normal to world space via sprite's 2x2 rotation
  vec2 wnXY = vRot.xy * localN.x + vRot.zw * localN.y;
  vec3 N = normalize(vec3(wnXY, max(0.12, localN.z)));

  // Wet-surface rain sheen (Wave 2 Thunderstorm hook: FORT_V2.weather.wetness)
  float wet = clamp(uWetness, 0.0, 1.0);
  if (wet > 0.01) {
    float groundMask = (matClass < 1.5) ? 1.0 : 0.45;
    if (matClass < 1.5) {
      float puddle = smoothstep(0.38, 0.72, noise2(vWorldPos * 0.035));
      vec2 ripCoord = vWorldPos * 0.28 + vec2(uTime * 1.4, uTime * 2.1);
      vec2 rip = vec2(sin(ripCoord.x + cos(ripCoord.y)), cos(ripCoord.y - sin(ripCoord.x))) * 0.08 * wet * puddle;
      N = normalize(vec3(N.xy + rip, N.z));
      albedoLin *= mix(1.0, 0.82, wet * puddle * 0.7);
    }
    rough = mix(rough, max(0.1, rough * 0.35), wet * groundMask);
  }

  vec3 V = vec3(0.0, 0.0, 1.0);
  float NdotV = clamp(N.z, 0.05, 1.0);
  float omNV = max(0.0, 1.0 - NdotV);
  vec3 F0 = mix(vec3(0.04 + 0.04 * wet), albedoLin, metal);
  vec3 diffColor = albedoLin * (1.0 - metal * 0.72);
  float specPow = mix(112.0, 8.0, rough * rough);
  float specNorm = (specPow + 8.0) * 0.038;

  // Distance-based far-night ambient drop beyond sight()
  float dist0 = length(vWorldPos);
  float farMask = smoothstep(uSightRad * 0.86, uSightRad * 1.06, dist0);
  vec3 amb = mix(uAmbCol, uFarAmbCol, farMask * uNightK);

  // Ambient + gentle hemisphere bounce + softened AO (grounded matte-military look, no shadow crush)
  vec3 skyBounce = mix(amb * 0.90, amb * 1.10, N.z * 0.5 + 0.5);
  float softAO = mix(0.74, 1.0, ao);
  vec3 totalLit = diffColor * skyBounce * softAO;
  if (uLightning > 0.005) {
    vec3 lDir = normalize(vec3(-0.35, -0.45, 0.82));
    float lNdL = max(dot(N, lDir), 0.15);
    totalLit += diffColor * vec3(0.78, 0.88, 1.08) * uLightning * (0.75 + 0.65 * lNdL);
    vec3 lH = normalize(lDir + V);
    totalLit += F0 * pow(max(dot(N, lH), 1e-4), specPow) * specNorm * uLightning * 0.85;
  }

  // Directional Sun / Moon lighting
  float NdL = max(dot(N, uSunDir), 0.0);
  float wrapNdL = clamp((dot(N, uSunDir) + 0.30) / 1.30, 0.0, 1.0);
  vec3 Hsun = normalize(uSunDir + V);
  float NdH = max(dot(N, Hsun), 1e-4);
  float fresnel = omNV * omNV * omNV;
  vec3 Fsun = F0 + (vec3(1.0) - F0) * fresnel * (1.0 - rough * 0.78);
  vec3 sunSpec = Fsun * pow(NdH, specPow) * specNorm * NdL * (0.45 + 0.50 * wet);
  totalLit += (diffColor * wrapNdL + sunSpec) * uSunCol * mix(1.0, 0.45, farMask * uNightK);

  // Subtle rim highlight on units/vehicles/aircraft/bosses (natural matte definition, no harsh halo)
  if (matClass >= 1.5 && matClass <= 5.5) {
    float rim = pow(max(1e-4, omNV), 2.4) * (0.24 + 0.30 * (1.0 - rough));
    totalLit += (uSunCol * 0.40 + amb * 0.35) * F0 * rim * 0.55;
  }

  // ==================== 8x4 TILE-CULLED MULTI-LIGHT LOOP (UP TO 96) ====================
  float elev = vExtra.x;
  vec3 dynSpecBloom = vec3(0.0);
  if (uLightCount > 0) {
    int tx = clamp(int(gl_FragCoord.x * uInvTilePx.x), 0, 7);
    int ty = clamp(3 - int(gl_FragCoord.y * uInvTilePx.y), 0, 3);
    uvec4 tmask = uTileMasks[ty * 8 + tx];
    uint w0 = tmask.x;
    for (int k = 0; k < 32; ++k) {
      if (w0 == 0u) break;
      int idx = ctz32(w0);
      w0 &= (w0 - 1u);
      evalLightPBR(idx, N, V, diffColor, F0, specPow, specNorm, wet, metal, elev, totalLit, dynSpecBloom);
    }
    uint w1 = tmask.y;
    for (int k = 0; k < 32; ++k) {
      if (w1 == 0u) break;
      int idx = 32 + ctz32(w1);
      w1 &= (w1 - 1u);
      evalLightPBR(idx, N, V, diffColor, F0, specPow, specNorm, wet, metal, elev, totalLit, dynSpecBloom);
    }
    uint w2 = tmask.z;
    for (int k = 0; k < 32; ++k) {
      if (w2 == 0u) break;
      int idx = 64 + ctz32(w2);
      w2 &= (w2 - 1u);
      evalLightPBR(idx, N, V, diffColor, F0, specPow, specNorm, wet, metal, elev, totalLit, dynSpecBloom);
    }
  }

  // Self-emissive contribution (LEDs, hot cores, glowing vents, barrel heat — natural restrained intensity)
  float emisTotal = clamp(bakedEmis + emisBoost * 0.22, 0.0, 2.6);
  vec3 emisCol = albedoLin * emisTotal * (1.15 + 0.55 * uNightK);
  totalLit = safeHdr(totalLit + emisCol);

  // Write premultiplied HDR scene + high-threshold selective bloom (NEVER blooms normal terrain/walls/hulls!)
  oScene = vec4(totalLit * alpha * uHdrScale, alpha);
  vec3 bright = safeHdr(max(totalLit - vec3(1.75), vec3(0.0)) * 0.42 + emisCol * step(0.32, emisTotal) * 0.38 + dynSpecBloom * 0.36);
  oBloom = vec4(bright * alpha * uHdrScale, alpha * 0.85);
}`;

  // 3. GPU Atmospheric Fog-of-War + Night Starfield + Dusk/Dawn Haze
  const SH_FULLSCREEN_VS = `#version 300 es
precision highp float;
out vec2 vUV;
void main() {
  vec2 p = vec2((gl_VertexID & 1) * 2, (gl_VertexID & 2));
  vUV = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const SH_FOG_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec2 uCamOff;
uniform float uCamScale;
uniform float uVision;
uniform float uNightK;
uniform float uLamp;
uniform float uTime;
uniform float uFogK;      // sandstorm / blizzard intensity (0..1)
uniform float uStormIn;   // sight() * 0.80
uniform float uStormEdge; // sight() * 1.03
uniform vec3 uStormCol0;  // inner translucent haze color (linear)
uniform vec3 uStormCol1;  // mid dust-wall color (linear)
uniform vec3 uStormCol2;  // outer dense dust color (linear)
uniform vec3 uSunCol;     // directional sun/moon radiance (linear)
uniform vec3 uAmbCol;     // hemisphere ambient (linear)
uniform vec3 uHazeCol;
uniform float uHazeStr;
uniform float uHdrScale;
in vec2 vUV;
layout(location=0) out vec4 oScene;
layout(location=1) out vec4 oBloom;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm2(vec2 p) {
  return noise2(p) * 0.66 + noise2(p * 2.03 + vec2(17.1, 9.7)) * 0.34;
}

void main() {
  vec2 px = vec2(vUV.x * uRes.x, (1.0 - vUV.y) * uRes.y);
  vec2 wp = (px - uCamOff) / max(uCamScale, 1e-4);
  float dd = length(wp);

  // Two counter-drifting noisy fog rings around vision radius
  float amp = uVision * 0.055 + 6.0;
  float sn = 1.0 / (uVision * 0.11 + 16.0);
  float ca1 = cos(uTime * 0.008), sa1 = sin(uTime * 0.008);
  float ca2 = cos(-uTime * 0.013 + 1.7), sa2 = sin(-uTime * 0.013 + 1.7);
  vec2 p1 = mat2(ca1, -sa1, sa1, ca1) * wp * sn;
  vec2 p2 = mat2(ca2, -sa2, sa2, ca2) * wp * sn;
  float n1 = fbm2(p1) - 0.5;
  float n2 = fbm2(p2) - 0.5;

  float t1 = smoothstep(uVision * 0.97, uVision * 1.13 + 10.0, dd + n1 * amp * 2.1);
  float t2 = smoothstep(uVision * 0.93, uVision * 1.09 + 8.0, dd - n2 * amp * 2.4) * 0.65;
  float fogA = clamp(max(t1, t2), 0.0, 1.0);

  // Cool navy rim transitioning to deep pitch-slate outside vision
  vec3 rimCol = vec3(0.018, 0.032, 0.058);
  vec3 deepCol = vec3(0.003, 0.004, 0.007);
  vec3 fogCol = mix(rimCol, deepCol, smoothstep(0.15, 0.88, t1));

  // Native GPU Sandstorm / Blizzard Dust Veil (100% circular, organic FBM swirl, zero vertical bands!)
  vec3 stormRgb = vec3(0.0);
  float stormA = 0.0;
  if (uFogK > 0.005) {
    float sIn = max(12.0, uStormIn);
    float sEdge = max(sIn + 14.0, uStormEdge);
    float snS = 1.0 / max(sEdge * 0.24, 20.0);
    // Diagonal wind-blown billowing dust/snow layers anchored to world space
    vec2 w1 = wp * snS + vec2(-uTime * 0.62, uTime * 0.27);
    vec2 w2 = wp * (snS * 2.05) + vec2(-uTime * 1.08 + 5.3, uTime * 0.46 + 11.7);
    float swirl = fbm2(w1) * 0.65 + fbm2(w2) * 0.35;
    float edgeWob = (swirl - 0.5) * (sEdge - sIn) * 0.58;
    float wallT = smoothstep(sIn, sEdge, dd + edgeWob);
    // Inner core stays crisp & readable (0.11*uFogK), rising smoothly to rich swirling dust wall (0.78*uFogK)
    stormA = clamp(mix(0.11, 0.78, wallT) * uFogK * (0.86 + 0.24 * swirl), 0.0, 0.84);
    vec3 stormLit = max(vec3(0.14, 0.15, 0.20), uAmbCol * 1.22 + uSunCol * 0.76);
    vec3 sCol = mix(uStormCol0, mix(uStormCol1, uStormCol2, wallT), smoothstep(0.0, 0.65, wallT));
    stormRgb = sCol * stormLit * (0.86 + 0.28 * swirl);
  }

  // Crisp twinkling starfield beyond the fog at night
  vec3 stars = vec3(0.0);
  if (uLamp > 0.04 && dd > uVision * 1.12) {
    float starMask = smoothstep(uVision * 1.12, uVision * 1.32, dd) * uLamp * (1.0 - uFogK);
    vec2 cell = floor(wp * 0.085);
    vec2 frac = fract(wp * 0.085) - 0.5;
    float h = hash21(cell);
    if (h > 0.968) {
      vec2 off = vec2(hash21(cell + 19.3), hash21(cell + 73.1)) - 0.5;
      float dStar = length(frac - off * 0.65);
      float sz = mix(0.04, 0.11, fract(h * 91.7));
      float tw = 0.5 + 0.5 * sin(uTime * (1.2 + fract(h * 37.3) * 2.2) + h * 100.0);
      float br = smoothstep(sz, 0.0, dStar) * tw * starMask;
      stars = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.94, 0.82), fract(h * 13.7)) * br * 0.95;
    }
  }

  // Subtle dusk/dawn warm or cool atmospheric wash inside vision
  vec3 haze = uHazeCol * uHazeStr * (1.0 - fogA * 0.7);
  // Premultiplied Porter-Duff composite: outer Fog-of-War over Sandstorm/Blizzard veil
  vec3 outRgb = fogCol * fogA + (stormRgb * stormA) * (1.0 - fogA) + stars + haze;
  float outA = clamp(fogA + stormA * (1.0 - fogA), 0.0, 1.0);
  oScene = vec4(outRgb * uHdrScale, outA);
  oBloom = vec4((stars * 0.7 + haze * 0.2) * uHdrScale, clamp(fogA * 0.9 + stormA * 0.35, 0.0, 1.0));
}`;

  // 5. Dual-Filter Kawase HDR Bloom (Downsample & 9-Tap Tent Upsample)
  const SH_KAWASE_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uOffset;
uniform int uPass; // 0 = downsample, 1 = upsample
in vec2 vUV;
out vec4 oColor;

vec3 safeSample(vec2 uv) {
  vec3 c = texture(uSrc, uv).rgb;
  if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);
  c = max(c, vec3(0.0));
  float m = max(c.r, max(c.g, c.b));
  return m > 8.0 ? c * (8.0 / m) : c;
}

void main() {
  vec2 hp = uTexel * uOffset;
  if (uPass == 0) {
    vec3 c0 = safeSample(vUV) * 4.0;
    c0 += safeSample(vUV + vec2(-hp.x, -hp.y));
    c0 += safeSample(vUV + vec2( hp.x, -hp.y));
    c0 += safeSample(vUV + vec2(-hp.x,  hp.y));
    c0 += safeSample(vUV + vec2( hp.x,  hp.y));
    oColor = vec4(c0 * 0.125, 1.0);
  } else {
    vec3 s = safeSample(vUV) * 4.0;
    s += (safeSample(vUV + vec2(-hp.x, 0.0)) + safeSample(vUV + vec2(hp.x, 0.0)) +
          safeSample(vUV + vec2(0.0, -hp.y)) + safeSample(vUV + vec2(0.0, hp.y))) * 2.0;
    s += safeSample(vUV + vec2(-hp.x, -hp.y)) + safeSample(vUV + vec2(hp.x, -hp.y)) +
         safeSample(vUV + vec2(-hp.x,  hp.y)) + safeSample(vUV + vec2(hp.x,  hp.y));
    oColor = vec4(s * (1.0 / 16.0), 1.0);
  }
}`;

  // 6. Final Composite Post-Processing Pass (Shockwaves + Heat Haze + 5-Tap CAS Sharpening + Chroma + Bloom + ACES + Grade + Vignette + Grain)
  const SH_COMPOSITE_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec4 uWaves[8]; // xy=screenUV, z=radiusUV, w=strength
uniform vec4 uHeat[4];  // xy=screenUV, z=radiusUV, w=strength
uniform float uInvHdrScale;
uniform float uBloomStr;
uniform float uSharpness;
uniform float uChroma;
uniform float uVig;
uniform float uGrain;
uniform float uFlash;
uniform float uTime;
uniform float uNightK;
in vec2 vUV;
out vec4 oColor;

// Natural AgX-inspired filmic tonemapper: neutral shadow toe (zero shadow crush),
// smooth highlight rolloff desaturating extreme HDR peaks cleanly toward warm-white,
// and natural military-grounded chroma calibration for wide-gamut OLED displays.
vec3 tonemapNatural(vec3 x, float nightK) {
  x = max(x, vec3(0.0));
  // Subtle AgX-style gamut inset (exact row-sum = 1.0, neutral white preserved)
  const mat3 INSET = mat3(
    0.865, 0.065, 0.045,
    0.085, 0.880, 0.075,
    0.050, 0.055, 0.880
  );
  const mat3 OUTSET = mat3(
     1.1673, -0.0829, -0.0526,
    -0.1077,  1.1501, -0.0925,
    -0.0596, -0.0672,  1.1451
  );
  vec3 v = INSET * x;
  // Smooth neutral-toe rational filmic curve: preserves natural shadows without crushing blacks
  vec3 num = v * (v * 1.35 + 1.05);
  vec3 den = v * (v * 1.35 + 1.32) + 0.68;
  vec3 mapped = num / max(den, vec3(1e-5));
  // Gentle optical highlight desaturation so intense explosions/beams roll smoothly to warm-white
  float peak = max(v.r, max(v.g, v.b));
  float desat = smoothstep(0.90, 4.5, peak) * 0.48;
  float lm = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
  mapped = mix(mapped, vec3(lm), desat);
  vec3 col = max(OUTSET * mapped, vec3(0.0));
  // Natural filmic chroma restraint (~0.90 day / ~0.88 night — realistic earth, foliage, steel & wood)
  float y = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(y), col, mix(0.90, 0.88, nightK));
  return clamp(col, 0.0, 1.0);
}

vec3 linToSrgb(vec3 x) {
  x = max(x, vec3(0.0));
  return mix(x * 12.92, 1.055 * pow(max(x, vec3(1e-6)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), x));
}

vec3 safeTex(vec3 c) {
  return (any(isnan(c)) || any(isinf(c))) ? vec3(0.0) : max(c, vec3(0.0));
}

// 5-tap FidelityFX-style Contrast-Adaptive Sharpening (zero ringing on HDR spikes)
vec3 casSample(vec2 uv, vec2 texel, vec2 pad, vec2 hi, float sharpness) {
  vec3 c = safeTex(texture(uScene, clamp(uv, pad, hi)).rgb) * uInvHdrScale;
  if (sharpness <= 0.001) return c;
  vec3 n = safeTex(texture(uScene, clamp(uv + vec2(0.0, -texel.y), pad, hi)).rgb) * uInvHdrScale;
  vec3 s = safeTex(texture(uScene, clamp(uv + vec2(0.0,  texel.y), pad, hi)).rgb) * uInvHdrScale;
  vec3 w = safeTex(texture(uScene, clamp(uv + vec2(-texel.x, 0.0), pad, hi)).rgb) * uInvHdrScale;
  vec3 e = safeTex(texture(uScene, clamp(uv + vec2( texel.x, 0.0), pad, hi)).rgb) * uInvHdrScale;

  float lC = dot(c, vec3(0.299, 0.587, 0.114));
  float lN = dot(n, vec3(0.299, 0.587, 0.114));
  float lS = dot(s, vec3(0.299, 0.587, 0.114));
  float lW = dot(w, vec3(0.299, 0.587, 0.114));
  float lE = dot(e, vec3(0.299, 0.587, 0.114));
  // Reinhard-compressed proxy luma prevents HDR sparks/tracers from ringing dark borders
  float rC = lC / (1.0 + lC);
  float rN = lN / (1.0 + lN);
  float rS = lS / (1.0 + lS);
  float rW = lW / (1.0 + lW);
  float rE = lE / (1.0 + lE);
  float mn = min(rC, min(min(rN, rS), min(rW, rE)));
  float mx = max(rC, max(max(rN, rS), max(rW, rE)));
  float amp = clamp(min(mn, 1.0 - mx) / max(mx, 1e-4), 0.0, 1.0);
  float wPeak = -1.0 / mix(8.0, 5.0, clamp(sharpness, 0.0, 1.0));
  float weight = sqrt(amp) * wPeak;
  vec3 sharp = ((n + s + w + e) * weight + c) / max(1.0 + 4.0 * weight, 0.25);
  vec3 loC = min(c, min(min(n, s), min(w, e)));
  vec3 hiC = max(c, max(max(n, s), max(w, e)));
  return clamp(sharp, loC, hiC);
}

void main() {
  vec2 res = vec2(textureSize(uScene, 0));
  vec2 texel = 1.0 / max(res, vec2(1.0));
  vec2 aspect = vec2(res.x / max(res.y, 1.0), 1.0);
  vec2 offsetUV = vec2(0.0);
  float waveHighlight = 0.0;

  // Refractive blast shockwaves (subtle 3-4px physical derivative-of-Gaussian air lens)
  for (int i = 0; i < 8; ++i) {
    vec4 w = uWaves[i];
    if (w.z <= 0.0 || w.w == 0.0) continue;
    vec2 d = (vUV - w.xy) * aspect;
    float r = length(d);
    float t = (r - w.z) / max(2.0 * texel.y, w.z * 0.055);
    if (abs(t) < 2.8) {
      float env = exp(0.5 - 0.5 * t * t);
      offsetUV += (d / max(r, 1e-5)) * (w.w * t * env);
      waveHighlight += abs(w.w) * exp(-t * t * 2.5) * 3.0;
    }
  }

  // Rising fire & wreck heat haze shimmer
  for (int i = 0; i < 4; ++i) {
    vec4 z = uHeat[i];
    if (z.z <= 0.0 || z.w == 0.0) continue;
    vec2 d = (vUV - z.xy) * aspect;
    float fall = 1.0 - smoothstep(0.0, z.z, length(d));
    if (fall > 0.0) {
      vec2 q = d * vec2(84.0, 146.0) - uTime * vec2(1.7, 5.2);
      vec2 wob = sin(q.yx + 1.8 * sin(q * 0.67)) + 0.4 * sin(q * 2.3 + q.yx);
      offsetUV += z.w * fall * wob * vec2(1.0, 0.55);
    }
  }

  vec2 edge = vUV * 2.0 - 1.0;
  float r2 = dot(edge, edge);
  vec2 uv = vUV + offsetUV / aspect;
  vec2 pad = 0.5 * texel;
  vec2 hi = 1.0 - pad;

  vec3 hdr = casSample(uv, texel, pad, hi, uSharpness);

  // Edge chromatic punch during heavy blasts/screen shake
  if (uChroma > 0.0001) {
    vec2 shift = edge * r2 * uChroma / aspect;
    hdr.r = safeTex(texture(uScene, clamp(uv + shift, pad, hi)).rgb).r * uInvHdrScale;
    hdr.b = safeTex(texture(uScene, clamp(uv - shift, pad, hi)).rgb).b * uInvHdrScale;
  }

  // Subtle pressure-ring air-lens glint
  if (waveHighlight > 0.001) {
    hdr += vec3(0.95, 0.90, 0.80) * min(waveHighlight, 0.025);
  }

  // Multi-octave HDR Bloom (sanitized against NaN/Inf)
  vec2 bp = 0.5 / max(vec2(textureSize(uBloom, 0)), vec2(1.0));
  vec3 bloom = safeTex(texture(uBloom, clamp(uv, bp, 1.0 - bp)).rgb) * uInvHdrScale;
  hdr += bloom * uBloomStr;

  // Blast screen flash (restrained so bright blasts never blind)
  hdr += max(uFlash, 0.0) * vec3(0.95, 0.86, 0.72);

  // Natural AgX-inspired filmic tonemap (neutral shadow toe, smooth highlight rolloff)
  vec3 col = tonemapNatural(hdr * mix(0.98, 1.02, uNightK), uNightK);

  // Whisper-subtle natural warmth (~1% max; no heavy blue/orange split tint!)
  float y = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col *= mix(vec3(0.992, 0.996, 1.008), vec3(1.010, 1.003, 0.992), smoothstep(0.15, 0.85, y));

  // Gentle edge framing vignette (cut ~55% so edges never crush dark)
  col *= 1.0 - clamp(uVig, 0.0, 1.0) * smoothstep(0.32, 2.15, r2);

  // Interleaved gradient noise film grain (zero banding)
  float grain = 0.0;
  if (uGrain > 0.0001) {
    grain = (fract(52.9829189 * fract(dot(gl_FragCoord.xy + mod(floor(uTime * 30.0), 127.0) * 5.59, vec2(0.06711056, 0.00583715)))) - 0.5) * uGrain;
  }

  oColor = vec4(clamp(linToSrgb(col) + grain, 0.0, 1.0), 1.0);
}`;

  // ==================== COLOR PARSER (FAST CACHED) ====================
  const colorCache = new Map();
  let scratch2d = null;

  function parseColorSlow(s) {
    let r, g, b, a = 1;
    const t = s.trim();
    if (t[0] === '#') {
      const h = t.slice(1), l = h.length;
      if (l === 3 || l === 4) {
        r = parseInt(h[0] + h[0], 16);
        g = parseInt(h[1] + h[1], 16);
        b = parseInt(h[2] + h[2], 16);
        if (l === 4) a = parseInt(h[3] + h[3], 16) / 255;
      } else if (l === 6 || l === 8) {
        r = parseInt(h.slice(0, 2), 16);
        g = parseInt(h.slice(2, 4), 16);
        b = parseInt(h.slice(4, 6), 16);
        if (l === 8) a = parseInt(h.slice(6, 8), 16) / 255;
      }
    } else {
      const m = /^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*(?:[,/]\s*([\d.]+)(%?))?\s*\)$/i.exec(t);
      if (m) {
        r = +m[1]; g = +m[2]; b = +m[3];
        if (m[4] !== undefined) a = m[5] ? (+m[4]) / 100 : +m[4];
      }
    }
    if (!(r >= 0 && g >= 0 && b >= 0 && a >= 0)) {
      if (!scratch2d) scratch2d = document.createElement('canvas').getContext('2d');
      scratch2d.fillStyle = '#010203';
      scratch2d.fillStyle = s;
      const q = scratch2d.fillStyle;
      if (q === '#010203' || q === s) return null;
      return parseColorSlow(q);
    }
    r = Math.min(255, Math.round(r));
    g = Math.min(255, Math.round(g));
    b = Math.min(255, Math.round(b));
    return { r, g, b, u: (r | (g << 8) | (b << 16)) >>> 0, a: Math.min(1, a) };
  }

  function parseColor(s) {
    if (typeof s !== 'string') return null;
    let c = colorCache.get(s);
    if (c !== undefined) return c;
    c = parseColorSlow(s);
    if (colorCache.size > 4096) colorCache.clear();
    colorCache.set(s, c);
    return c;
  }

  function packRGBA(c, alpha) {
    return (c.u | (((Math.max(0, Math.min(1, alpha)) * 255 + 0.5) | 0) << 24)) >>> 0;
  }

  function packRGBA4(r, g, b, a) {
    return ((Math.min(255, Math.max(0, r | 0))) |
      (Math.min(255, Math.max(0, g | 0)) << 8) |
      (Math.min(255, Math.max(0, b | 0)) << 16) |
      (Math.min(255, Math.max(0, (a * 255 + 0.5) | 0)) << 24)) >>> 0;
  }

  // Zero-alloc cached RGB CSV parser (avoids 'rgb('+str+')' & .split(',') per frame!)
  const rgbCsvLinCache = new Map();
  const rgbCsvObjCache = new Map();
  const FALLBACK_DEBRIS_COL = { r: 68, g: 60, b: 51, u: 0x333c44, a: 1 };
  const FALLBACK_SMOKE_COL = { r: 96, g: 90, b: 84, u: 0x545a60, a: 1 };
  const FALLBACK_EMBER_COL = { r: 255, g: 154, b: 60, u: 0x3c9aff, a: 1 };
  const FALLBACK_TRACER_COL = { r: 255, g: 215, b: 120, u: 0x78d7ff, a: 1 };
  const FALLBACK_FLASH_COL = { r: 255, g: 240, b: 200, u: 0xc8f0ff, a: 1 };
  const FALLBACK_RING_COL = { r: 255, g: 230, b: 180, u: 0xb4e6ff, a: 1 };
  const FALLBACK_RIG_COL = { r: 255, g: 224, b: 160, u: 0xa0e0ff, a: 1 };

  function parseRgbCsvObj(str, fallback) {
    if (!str || typeof str !== 'string') return fallback;
    let c = rgbCsvObjCache.get(str);
    if (c !== undefined) return c;
    const p1 = str.indexOf(',');
    const p2 = p1 > 0 ? str.indexOf(',', p1 + 1) : -1;
    if (p1 < 0 || p2 < 0) return fallback;
    const r = Math.min(255, Math.max(0, (+str.slice(0, p1) | 0)));
    const g = Math.min(255, Math.max(0, (+str.slice(p1 + 1, p2) | 0)));
    const b = Math.min(255, Math.max(0, (+str.slice(p2 + 1) | 0)));
    c = { r, g, b, u: (r | (g << 8) | (b << 16)) >>> 0, a: 1 };
    if (rgbCsvObjCache.size > 1024) rgbCsvObjCache.clear();
    rgbCsvObjCache.set(str, c);
    return c;
  }

  function parseRgbCsv(str, out) {
    if (!str || typeof str !== 'string') { out[0] = 1; out[1] = 0.85; out[2] = 0.65; return out; }
    let lin = rgbCsvLinCache.get(str);
    if (lin === undefined) {
      const o = parseRgbCsvObj(str, FALLBACK_FLASH_COL);
      lin = [Math.pow(o.r / 255, 2.2), Math.pow(o.g / 255, 2.2), Math.pow(o.b / 255, 2.2)];
      if (rgbCsvLinCache.size > 1024) rgbCsvLinCache.clear();
      rgbCsvLinCache.set(str, lin);
    }
    out[0] = lin[0]; out[1] = lin[1]; out[2] = lin[2];
    return out;
  }

  function hexToLin(hex, out) {
    const c = parseColor(hex);
    if (!c) { out[0] = 1; out[1] = 0.82; out[2] = 0.52; return out; }
    out[0] = c.lr !== undefined ? c.lr : (c.lr = Math.pow(c.r / 255, 2.2));
    out[1] = c.lg !== undefined ? c.lg : (c.lg = Math.pow(c.g / 255, 2.2));
    out[2] = c.lb !== undefined ? c.lb : (c.lb = Math.pow(c.b / 255, 2.2));
    return out;
  }

  function sstep(a, b, v) {
    const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  // Pre-allocated WebGL clear/attachment buffers (zero per-frame allocations)
  const CLEAR_SCENE = new Float32Array([0.008, 0.011, 0.009, 1.0]);
  const CLEAR_ZERO = new Float32Array([0.0, 0.0, 0.0, 0.0]);
  const CLEAR_NORM = new Float32Array([0.5, 0.5, 1.0, 0.5]);
  const CLEAR_MAT = new Float32Array([0.75, 0.05, 1.0, 0.0]);
  const EMPTY_DASH = [];

  // ==================== WEBGL2 ENGINE STATE ====================
  let gl = null;
  let canvas = null;
  let inited = false;
  let ready = false;
  let dead = false;
  let ctxLost = false;
  let failReason = 'idle';
  let hdrFloat = false;
  let nmScale = 0.5;
  let maxPages = 3;
  let totalAtlasLayers = 5; // 0..maxPages-1 sprites, maxPages=terrain, maxPages+1=fort
  let frameNo = 0;
  let drawBufs2 = null;
  let inScenePass = false;

  // Shaders & uniform caches
  let pBaker = null, pWorld = null, pFog = null, pKawase = null, pComp = null;

  // Persistent VAOs & Double-Buffered Streamed VBOs
  let quadVBO = null;
  let instVBO = [null, null];
  let instVAO = [null, null];
  let instCap = 4096;
  let instBufBytes = [0, 0];
  let instIdx = 0;
  let F = new Float32Array(instCap * STRIDE_FLOATS);
  let U = new Uint32Array(F.buffer);
  let instCount = 0;

  // Baker & Fullscreen VAOs
  let bakerVAO = null;
  let fsVAO = null;

  // Dynamic Light + Tile-Culling UBO (std140: 96*3*vec4 = 4608B + 32*uvec4 = 512B = 5120 bytes)
  let lightUBO = null;
  const lightBuf = new ArrayBuffer(MAX_LIGHTS * 48 + TILE_COUNT * 16);
  const lightData = new Float32Array(lightBuf, 0, MAX_LIGHTS * 12);
  const tileMasks = new Uint32Array(lightBuf, MAX_LIGHTS * 48, TILE_COUNT * 4);
  let lightCount = 0;

  // Zero-alloc flat pool for submitLight() (11 floats per light)
  const customLightBuf = new Float32Array(MAX_CUSTOM_LIGHTS * 11);
  let customLightCount = 0;

  // Post-processing distortion arrays (zero-alloc)
  const waveData = new Float32Array(MAX_WAVES * 4);
  let waveCount = 0;
  const heatData = new Float32Array(MAX_HEAT * 4);
  let heatCount = 0;
  const customWaveBuf = new Float32Array(MAX_WAVES * 4);
  let customWaveCount = 0;
  // Pre-allocated top-4 heat haze tracker
  const _heatTopX = new Float32Array(MAX_HEAT);
  const _heatTopY = new Float32Array(MAX_HEAT);
  const _heatTopR = new Float32Array(MAX_HEAT);
  const _heatTopK = new Float32Array(MAX_HEAT);

  // Framebuffers (Scene MRT + Dual-Kawase Bloom pyramid)
  let glW = 1, glH = 1, resScale = 1.0;
  let sceneFBO = null, sceneTex = null, bloomTex = null;
  let bloomFBO = [null, null, null];
  let bloomRT = [null, null, null];
  let bloomW = [1, 1, 1], bloomH = [1, 1, 1];

  // Unified TEXTURE_2D_ARRAY PBR Atlas (ZERO page-switch draw calls + mipmaps + aniso!)
  let albedoArr = null, normalArr = null, matArr = null;
  let bakerFBOs = [];       // 1 FBO per layer attached to normalArr + matArr
  let albedoClearFBOs = []; // 1 FBO per layer attached to albedoArr (instant GPU clear on LRU eviction)
  let pages = [];           // Metadata for sprite layers 0..maxPages-1
  let largeMeta = [null, null]; // Metadata for Terrain (layer maxPages) & Fort (layer maxPages+1)
  let stageCv = null, stageCtx = null;
  let _slotX = 0, _slotY = 0;

  // Budgeted Pre-Frame Normal-Bake Queue (eliminates 70-450ms mid-battle bake hitches!)
  // 7 ints per entry: [layer, gen, x, y, w, h, matClass]
  const pendingBakeBuf = new Int32Array(MAX_PENDING_BAKES * 7);
  let pbHead = 0, pbTail = 0, pbCount = 0;

  // Fallback WeakMap cache for static native Path2D objects
  const path2dCache = new WeakMap();

  // Telemetry & stats (read by FORT_PERF)
  const stats = {
    mode: 'init',
    draws: 0,
    inst: 0,
    lights: 0,
    readbacks: 0,
    atlasPages: 0,
    atlasSprites: 0,
    bakes: 0,
    bakesQueued: 0,
    evictions: 0,
    uploadsFrame: 0,
    hdrFloat: false,
    resScale: 1,
    ctxLost: false,
    active: false,
    vramMB: 0,
    why: 'idle'
  };
  let frDraws = 0, frInst = 0, frBakes = 0, frUploads = 0;

  // Current frame camera & lighting uniforms
  let curResW = 1, curResH = 1;
  let curCamOffX = 0, curCamOffY = 0, curCamScale = 1, curCamX = 0, curCamY = 0;
  let curSunDir = [0.45, 0.45, 0.77];
  let curSunCol = [0.95, 0.92, 0.86];
  let curAmbCol = [0.32, 0.34, 0.38];
  let curFarAmbCol = [0.02, 0.03, 0.055];
  let curSightRad = 400;
  let curVisionRad = 420;
  let curNightK = 0;
  let curLamp = 0;
  let curWetness = 0;
  let curLightning = 0;
  let curTime = 0;
  let curHazeCol = [0.9, 0.55, 0.28];
  let curHazeStr = 0;

  // ==================== WEBGL2 COMPILATION & HELPERS ====================
  function compileShader(type, src, label) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) || 'compile error';
      gl.deleteShader(sh);
      throw new Error(label + ': ' + log);
    }
    return sh;
  }

  function linkProgram(vsSrc, fsSrc, label, uniformNames) {
    const vs = compileShader(gl.VERTEX_SHADER, vsSrc, label + '.vs');
    const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc, label + '.fs');
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(p) || 'link error';
      gl.deleteProgram(p);
      throw new Error(label + ' link: ' + log);
    }
    const u = {};
    for (let i = 0; i < uniformNames.length; i++) {
      u[uniformNames[i]] = gl.getUniformLocation(p, uniformNames[i]);
    }
    return { p, u };
  }

  function createTex2D(w, h, internalFmt, fmt, type, filter) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, w, h, 0, fmt, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  // ==================== UNIFIED TEXTURE_2D_ARRAY PBR ATLAS ====================
  function clearAtlasLayer(layer, clearAlbedo) {
    const nw = Math.max(1, Math.round(ATLAS_SIZE * nmScale));
    const nh = Math.max(1, Math.round(ATLAS_SIZE * nmScale));
    gl.disable(gl.SCISSOR_TEST);
    if (clearAlbedo && albedoClearFBOs[layer]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, albedoClearFBOs[layer]);
      gl.viewport(0, 0, ATLAS_SIZE, ATLAS_SIZE);
      gl.clearBufferfv(gl.COLOR, 0, CLEAR_ZERO);
    }
    if (bakerFBOs[layer]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, bakerFBOs[layer]);
      gl.drawBuffers(drawBufs2);
      gl.viewport(0, 0, nw, nh);
      gl.clearBufferfv(gl.COLOR, 0, CLEAR_NORM);
      gl.clearBufferfv(gl.COLOR, 1, CLEAR_MAT);
    }
    if (inScenePass && sceneFBO) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFBO);
      gl.drawBuffers(drawBufs2);
      gl.viewport(0, 0, glW, glH);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  function createAtlasArray(layers) {
    const nw = Math.max(1, Math.round(ATLAS_SIZE * nmScale));
    const nh = Math.max(1, Math.round(ATLAS_SIZE * nmScale));
    const extAniso = gl.getExtension('EXT_texture_filter_anisotropic') ||
      gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic') ||
      gl.getExtension('MOZ_EXT_texture_filter_anisotropic');

    // Albedo array (levels=1, crisp gl.LINEAR + 5-tap CAS in composite -> ZERO generateMipmap D3D11/Metal stalls & ~25MB lower VRAM!)
    albedoArr = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, albedoArr);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, ATLAS_SIZE, ATLAS_SIZE, layers);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (extAniso) {
      const maxA = gl.getParameter(extAniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1;
      gl.texParameterf(gl.TEXTURE_2D_ARRAY, extAniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, maxA));
    }

    // Normal & Material arrays at 0.5x bilinear (1024x1024 per layer)
    normalArr = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, normalArr);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, nw, nh, layers);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    matArr = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, matArr);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, nw, nh, layers);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    bakerFBOs = new Array(layers);
    albedoClearFBOs = new Array(layers);
    for (let i = 0; i < layers; i++) {
      const bf = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, bf);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, normalArr, 0, i);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, matArr, 0, i);
      gl.drawBuffers(drawBufs2);
      bakerFBOs[i] = bf;

      const af = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, af);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, albedoArr, 0, i);
      albedoClearFBOs[i] = af;

      clearAtlasLayer(i, true);
    }

    pages = new Array(maxPages);
    for (let i = 0; i < maxPages; i++) {
      pages[i] = {
        layer: i, w: ATLAS_SIZE, h: ATLAS_SIZE, nw, nh,
        shelves: [], atop: 0, area: 0, count: 0,
        gen: 1, lastUsed: frameNo
      };
    }
    largeMeta = [
      { layer: maxPages, active: false, srcRef: null, srcW: 0, srcH: 0, lastUsed: 0, entry: { layer: maxPages, isLarge: true, u0: 0, v0: 0, u1: 1, v1: 1 } },
      { layer: maxPages + 1, active: false, srcRef: null, srcW: 0, srcH: 0, lastUsed: 0, entry: { layer: maxPages + 1, isLarge: true, u0: 0, v0: 0, u1: 1, v1: 1 } }
    ];
    pbHead = pbTail = pbCount = 0;
  }

  function enqueueBake(layer, gen, x, y, w, h, matClass) {
    if (matClass === MAT_FX) return;
    if (pbCount >= MAX_PENDING_BAKES) {
      // Drop oldest if queue overflows during extreme synthetic stress
      pbHead = (pbHead + 1) % MAX_PENDING_BAKES;
      pbCount--;
    }
    const o = pbTail * 7;
    pendingBakeBuf[o] = layer;
    pendingBakeBuf[o + 1] = gen;
    pendingBakeBuf[o + 2] = x;
    pendingBakeBuf[o + 3] = y;
    pendingBakeBuf[o + 4] = w;
    pendingBakeBuf[o + 5] = h;
    pendingBakeBuf[o + 6] = matClass;
    pbTail = (pbTail + 1) % MAX_PENDING_BAKES;
    pbCount++;
  }

  function runBakePass(layer, x, y, w, h, matClass) {
    const sx = Math.floor(x * nmScale);
    const sy = Math.floor(y * nmScale);
    const sw = Math.max(1, Math.ceil((x + w) * nmScale) - sx);
    const sh = Math.max(1, Math.ceil((y + h) * nmScale) - sy);
    gl.viewport(sx, sy, sw, sh);
    gl.scissor(sx, sy, sw, sh);
    gl.uniform1f(pBaker.u.uLayer, layer);
    gl.uniform4f(pBaker.u.uBounds, x / ATLAS_SIZE, y / ATLAS_SIZE, (x + w) / ATLAS_SIZE, (y + h) / ATLAS_SIZE);
    gl.uniform2f(pBaker.u.uTexel, 1 / ATLAS_SIZE, 1 / ATLAS_SIZE);
    gl.uniform1i(pBaker.u.uMatClass, matClass | 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    frBakes++;
  }

  // Runs at start of frame BEFORE sceneFBO is bound -> ZERO mid-frame FBO switches & <=4 bakes/frame!
  function drainPendingBakes(budget) {
    if (pbCount <= 0 || !ready || ctxLost) return;
    let done = 0;
    let curLayer = -1;
    gl.disable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST);
    gl.useProgram(pBaker.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, albedoArr);
    gl.uniform1i(pBaker.u.uAlbedo, 0);
    gl.bindVertexArray(bakerVAO);

    while (pbCount > 0 && done < budget) {
      const o = pbHead * 7;
      const layer = pendingBakeBuf[o];
      const gen = pendingBakeBuf[o + 1];
      const x = pendingBakeBuf[o + 2];
      const y = pendingBakeBuf[o + 3];
      const w = pendingBakeBuf[o + 4];
      const h = pendingBakeBuf[o + 5];
      const matClass = pendingBakeBuf[o + 6];
      pbHead = (pbHead + 1) % MAX_PENDING_BAKES;
      pbCount--;

      if (layer < maxPages && (!pages[layer] || pages[layer].gen !== gen)) continue;
      if (layer !== curLayer) {
        curLayer = layer;
        gl.bindFramebuffer(gl.FRAMEBUFFER, bakerFBOs[layer]);
        gl.drawBuffers(drawBufs2);
      }
      runBakePass(layer, x, y, w, h, matClass);
      done++;
    }

    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function bakeImmediateLarge(layer, w, h, matClass) {
    if (matClass === MAT_FX) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, bakerFBOs[layer]);
    gl.drawBuffers(drawBufs2);
    gl.disable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST);
    gl.useProgram(pBaker.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, albedoArr);
    gl.uniform1i(pBaker.u.uAlbedo, 0);
    gl.bindVertexArray(bakerVAO);
    runBakePass(layer, 0, 0, w, h, matClass);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
    if (inScenePass && sceneFBO) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFBO);
      gl.drawBuffers(drawBufs2);
      gl.viewport(0, 0, glW, glH);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  // 4px-aligned packing with >=4px transparent gutter + tight-fit then loose-fit shelf reuse
  function findSlotInPage(pg, w, h) {
    const W4 = (w + 7) & ~3;
    const H4 = (h + 7) & ~3;
    const shelves = pg.shelves;
    // Pass 1: tight height match
    for (let i = 0; i < shelves.length; i++) {
      const q = shelves[i];
      if (q.h >= H4 && q.h <= H4 * 1.35 + 8 && q.x + W4 <= pg.w) {
        _slotX = q.x + 2;
        _slotY = q.y + 2;
        q.x += W4;
        return true;
      }
    }
    // Pass 2: allocate a fresh shelf if space remains
    const sh = Math.min(pg.h, (H4 + 7) & ~7);
    if (pg.atop + sh <= pg.h) {
      shelves.push({ y: pg.atop, h: sh, x: W4 });
      _slotX = 2;
      _slotY = pg.atop + 2;
      pg.atop += sh;
      return true;
    }
    // Pass 3: reclaim unused horizontal tail space on taller shelves before failing
    for (let i = 0; i < shelves.length; i++) {
      const q = shelves[i];
      if (q.h >= H4 && q.x + W4 <= pg.w) {
        _slotX = q.x + 2;
        _slotY = q.y + 2;
        q.x += W4;
        return true;
      }
    }
    return false;
  }

  function resetPage(pg) {
    pg.shelves.length = 0;
    pg.atop = 0;
    pg.area = 0;
    pg.count = 0;
    pg.gen++;
    pg.lastUsed = frameNo;
    stats.evictions++;
    clearAtlasLayer(pg.layer, true);
  }

  function uploadToLargeSlot(slotIdx, img, matClass) {
    const lm = largeMeta[slotIdx];
    const iw = img.width, ih = img.height;
    const tw = Math.min(ATLAS_SIZE, iw);
    const th = Math.min(ATLAS_SIZE, ih);
    if (lm.srcRef === img && lm.srcW === iw && lm.srcH === ih) {
      lm.lastUsed = frameNo;
      return lm.entry;
    }
    // Downscale onto bounded 2048x2048 staging canvas if source exceeds 2048px (e.g. 2560px terrain)
    let uploadSrc = img;
    if (iw > ATLAS_SIZE || ih > ATLAS_SIZE) {
      if (!stageCv) {
        stageCv = document.createElement('canvas');
        stageCtx = stageCv.getContext('2d');
      }
      if (stageCv.width !== tw || stageCv.height !== th) {
        stageCv.width = tw;
        stageCv.height = th;
      }
      stageCtx.setTransform(1, 0, 0, 1, 0, 0);
      stageCtx.clearRect(0, 0, tw, th);
      stageCtx.drawImage(img, 0, 0, iw, ih, 0, 0, tw, th);
      uploadSrc = stageCv;
    }
    flushInst();
    clearAtlasLayer(lm.layer, true);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, albedoArr);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, lm.layer, tw, th, 1, gl.RGBA, gl.UNSIGNED_BYTE, uploadSrc);
    frUploads++;
    bakeImmediateLarge(lm.layer, tw, th, matClass);
    lm.active = true;
    lm.srcRef = img;
    lm.srcW = iw;
    lm.srcH = ih;
    lm.lastUsed = frameNo;
    lm.entry.u1 = tw / ATLAS_SIZE;
    lm.entry.v1 = th / ATLAS_SIZE;
    return lm.entry;
  }

  function getAtlasEntry(img, matClass, isDynamicCanvas) {
    const iw = img.width, ih = img.height;
    if (!(iw > 0 && ih > 0)) return null;

    // Large canvases (terrain, fort, oversized buffers) route to dedicated layers maxPages & maxPages+1
    if (matClass === MAT_TERRAIN && (iw >= 512 || ih >= 512)) {
      return uploadToLargeSlot(0, img, MAT_TERRAIN);
    }
    if (matClass === MAT_FORT && (iw >= 512 || ih >= 512)) {
      return uploadToLargeSlot(1, img, MAT_FORT);
    }
    if (iw > ATLAS_SIZE - 8 || ih > ATLAS_SIZE - 8) {
      return uploadToLargeSlot(1, img, matClass);
    }

    let e = img._cg2;
    if (e && !isDynamicCanvas) {
      const pg = pages[e.layer];
      if (pg && pg.gen === e.gen && e.w === iw && e.h === ih) {
        pg.lastUsed = frameNo;
        e.lastUsed = frameNo;
        return e;
      }
    }

    // Pack tightly across all sprite layers (ZERO draw-call penalty across layers thanks to TEXTURE_2D_ARRAY!)
    let chosenIdx = -1;
    for (let i = 0; i < pages.length; i++) {
      if (findSlotInPage(pages[i], iw, ih)) { chosenIdx = i; break; }
    }

    // LRU page eviction if all bounded sprite layers are full (never evict a page used in the current frame unless every page was!)
    if (chosenIdx < 0) {
      flushInst();
      let lruIdx = -1, oldest = Infinity;
      for (let i = 0; i < pages.length; i++) {
        if (pages[i].lastUsed < frameNo && pages[i].lastUsed < oldest) {
          oldest = pages[i].lastUsed;
          lruIdx = i;
        }
      }
      if (lruIdx < 0) {
        lruIdx = 0;
        oldest = Infinity;
        for (let i = 0; i < pages.length; i++) {
          if (pages[i].lastUsed < oldest) { oldest = pages[i].lastUsed; lruIdx = i; }
        }
      }
      resetPage(pages[lruIdx]);
      chosenIdx = lruIdx;
      if (!findSlotInPage(pages[lruIdx], iw, ih)) return null;
    }

    const pg = pages[chosenIdx];
    const x = _slotX, y = _slotY;
    pg.count++;
    pg.area += (iw + 4) * (ih + 4);
    pg.lastUsed = frameNo;

    gl.bindTexture(gl.TEXTURE_2D_ARRAY, albedoArr);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x, y, pg.layer, iw, ih, 1, gl.RGBA, gl.UNSIGNED_BYTE, img);
    frUploads++;
    // Queue MRT normal+material bake for start of next frame (ZERO mid-frame FBO switches or bake spikes!)
    enqueueBake(pg.layer, pg.gen, x, y, iw, ih, matClass);

    if (!e) e = img._cg2 = { layer: 0, isLarge: false, gen: 0, x: 0, y: 0, w: 0, h: 0, lastUsed: 0 };
    e.layer = pg.layer;
    e.isLarge = false;
    e.gen = pg.gen;
    e.x = x;
    e.y = y;
    e.w = iw;
    e.h = ih;
    e.lastUsed = frameNo;
    return e;
  }

  function bindAtlasTextures() {
    if (!albedoArr) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, albedoArr);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, normalArr);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, matArr);
  }

  // ==================== FRAMEBUFFERS & BLOOM PYRAMID ====================
  function destroyFBOs() {
    if (!gl) return;
    if (sceneFBO) { gl.deleteFramebuffer(sceneFBO); sceneFBO = null; }
    if (sceneTex) { gl.deleteTexture(sceneTex); sceneTex = null; }
    if (bloomTex) { gl.deleteTexture(bloomTex); bloomTex = null; }
    for (let i = 0; i < 3; i++) {
      if (bloomFBO[i]) { gl.deleteFramebuffer(bloomFBO[i]); bloomFBO[i] = null; }
      if (bloomRT[i]) { gl.deleteTexture(bloomRT[i]); bloomRT[i] = null; }
    }
  }

  function ensureFBOs(w, h) {
    w = Math.max(2, w | 0);
    h = Math.max(2, h | 0);
    if (sceneFBO && glW === w && glH === h) return true;
    destroyFBOs();
    glW = w;
    glH = h;

    const tryFmt = (useFloat) => {
      const iFmt = useFloat ? gl.RGBA16F : gl.RGBA8;
      const ty = useFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
      const st = createTex2D(w, h, iFmt, gl.RGBA, ty, gl.LINEAR);
      const bt = createTex2D(w, h, iFmt, gl.RGBA, ty, gl.LINEAR);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, st, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, bt, 0);
      gl.drawBuffers(drawBufs2);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) {
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(st);
        gl.deleteTexture(bt);
        return null;
      }
      return { fbo, st, bt, iFmt, ty };
    };

    let res = hdrFloat ? tryFmt(true) : null;
    if (!res) {
      hdrFloat = false;
      res = tryFmt(false);
    }
    if (!res) return false;

    sceneFBO = res.fbo;
    sceneTex = res.st;
    bloomTex = res.bt;

    // 3-level Dual-Kawase bloom pyramid: half -> quarter -> eighth
    let bw = w, bh = h;
    for (let i = 0; i < 3; i++) {
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
      bloomW[i] = bw;
      bloomH[i] = bh;
      const rt = createTex2D(bw, bh, res.iFmt, gl.RGBA, res.ty, gl.LINEAR);
      const bf = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, bf);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rt, 0);
      bloomRT[i] = rt;
      bloomFBO[i] = bf;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  // ==================== INIT / CLEANUP / CONTEXT LOSS ====================
  function buildGLResources() {
    drawBufs2 = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1];
    const extFloat = gl.getExtension('EXT_color_buffer_float');
    const extHalf = gl.getExtension('EXT_color_buffer_half_float');
    const extLin = gl.getExtension('OES_texture_float_linear') || gl.getExtension('OES_texture_half_float_linear');
    hdrFloat = !!(extFloat || extHalf) && (!!extLin || true);

    const isPhone = !!(V2.api && V2.api.PHONE);
    const maxArrLayers = Math.max(4, gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) || 256);
    nmScale = 0.5;
    // Spacious bounded sprite atlas (8 desktop / 5 mobile layers + 2 large Terrain/Fort layers)
    // comfortably fits the entire 14-module Wave 65 HiDPI working set with ZERO LRU eviction thrash!
    maxPages = Math.min(isPhone ? 5 : 8, Math.max(2, maxArrLayers - 2));
    totalAtlasLayers = maxPages + 2;

    pBaker = linkProgram(SH_BAKER_VS, SH_BAKER_FS, 'baker', ['uAlbedo', 'uLayer', 'uBounds', 'uTexel', 'uMatClass']);
    pWorld = linkProgram(SH_WORLD_VS, SH_WORLD_FS, 'world', [
      'uAlbedo', 'uNormal', 'uMat', 'uRes', 'uCamOff', 'uCamScale',
      'uSunDir', 'uSunCol', 'uAmbCol', 'uFarAmbCol', 'uInvTilePx', 'uSightRad',
      'uNightK', 'uWetness', 'uLightning', 'uTime', 'uHdrScale', 'uLightCount'
    ]);
    pFog = linkProgram(SH_FULLSCREEN_VS, SH_FOG_FS, 'fog', [
      'uRes', 'uCamOff', 'uCamScale', 'uVision', 'uNightK', 'uLamp',
      'uTime', 'uFogK', 'uStormIn', 'uStormEdge',
      'uStormCol0', 'uStormCol1', 'uStormCol2', 'uSunCol', 'uAmbCol',
      'uHazeCol', 'uHazeStr', 'uHdrScale'
    ]);
    pKawase = linkProgram(SH_FULLSCREEN_VS, SH_KAWASE_FS, 'kawase', ['uSrc', 'uTexel', 'uOffset', 'uPass']);
    pComp = linkProgram(SH_FULLSCREEN_VS, SH_COMPOSITE_FS, 'composite', [
      'uScene', 'uBloom', 'uWaves', 'uHeat', 'uInvHdrScale',
      'uBloomStr', 'uSharpness', 'uChroma', 'uVig', 'uGrain', 'uFlash', 'uTime', 'uNightK'
    ]);

    // Bind LightBlock UBO (5120 bytes: 96 lights + 8x4 tile bitmasks) to binding point 0
    const blockIdx = gl.getUniformBlockIndex(pWorld.p, 'LightBlock');
    if (blockIdx !== gl.INVALID_INDEX) {
      gl.uniformBlockBinding(pWorld.p, blockIdx, 0);
    }
    lightUBO = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, lightUBO);
    gl.bufferData(gl.UNIFORM_BUFFER, lightBuf.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, lightUBO);

    // Static unit quad VBO
    quadVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);

    // Baker VAO
    bakerVAO = gl.createVertexArray();
    gl.bindVertexArray(bakerVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Fullscreen triangle VAO (gl_VertexID)
    fsVAO = gl.createVertexArray();

    // Double-buffered persistent Instanced VAOs & VBOs
    for (let i = 0; i < 2; i++) {
      instVBO[i] = gl.createBuffer();
      instBufBytes[i] = instCap * STRIDE_BYTES;
      gl.bindBuffer(gl.ARRAY_BUFFER, instVBO[i]);
      gl.bufferData(gl.ARRAY_BUFFER, instBufBytes[i], gl.STREAM_DRAW);

      instVAO[i] = gl.createVertexArray();
      gl.bindVertexArray(instVAO[i]);

      // Location 0: unit quad
      gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(0, 0);

      // Locations 1..7: per-instance attributes (stride = 80 bytes)
      gl.bindBuffer(gl.ARRAY_BUFFER, instVBO[i]);
      const setupInst = (loc, sz, ty, norm, off) => {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, sz, ty, norm, STRIDE_BYTES, off);
        gl.vertexAttribDivisor(loc, 1);
      };
      setupInst(1, 4, gl.FLOAT, false, 0);          // aMat
      setupInst(2, 2, gl.FLOAT, false, 16);         // aTrans
      setupInst(3, 4, gl.FLOAT, false, 24);         // aRect
      setupInst(4, 4, gl.FLOAT, false, 40);         // aUV
      setupInst(5, 4, gl.UNSIGNED_BYTE, true, 56);  // aColor
      setupInst(6, 4, gl.UNSIGNED_BYTE, false, 60); // aFlags
      setupInst(7, 4, gl.FLOAT, false, 64);         // aExtra
    }
    gl.bindVertexArray(null);

    // Unified TEXTURE_2D_ARRAY PBR atlas (all sprite + Terrain + Fort layers in 1 bind!)
    createAtlasArray(totalAtlasLayers);

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  }

  function disposeResources() {
    if (!gl) return;
    destroyFBOs();
    if (albedoArr) { gl.deleteTexture(albedoArr); albedoArr = null; }
    if (normalArr) { gl.deleteTexture(normalArr); normalArr = null; }
    if (matArr) { gl.deleteTexture(matArr); matArr = null; }
    for (let i = 0; i < bakerFBOs.length; i++) if (bakerFBOs[i]) gl.deleteFramebuffer(bakerFBOs[i]);
    for (let i = 0; i < albedoClearFBOs.length; i++) if (albedoClearFBOs[i]) gl.deleteFramebuffer(albedoClearFBOs[i]);
    bakerFBOs = [];
    albedoClearFBOs = [];
    pages = [];
    largeMeta = [null, null];
    pbHead = pbTail = pbCount = 0;

    const delP = o => { if (o && o.p) gl.deleteProgram(o.p); };
    delP(pBaker); delP(pWorld); delP(pFog); delP(pKawase); delP(pComp);
    pBaker = pWorld = pFog = pKawase = pComp = null;

    if (quadVBO) { gl.deleteBuffer(quadVBO); quadVBO = null; }
    if (lightUBO) { gl.deleteBuffer(lightUBO); lightUBO = null; }
    if (bakerVAO) { gl.deleteVertexArray(bakerVAO); bakerVAO = null; }
    if (fsVAO) { gl.deleteVertexArray(fsVAO); fsVAO = null; }
    for (let i = 0; i < 2; i++) {
      if (instVBO[i]) { gl.deleteBuffer(instVBO[i]); instVBO[i] = null; }
      if (instVAO[i]) { gl.deleteVertexArray(instVAO[i]); instVAO[i] = null; }
    }
    ready = false;
  }

  function initWebGL2() {
    if (inited) return ready && !ctxLost && !dead;
    inited = true;
    canvas = (V2.api && V2.api.cvGL) || document.getElementById('cvGL');
    if (!canvas) {
      dead = true;
      failReason = 'no #cvGL canvas';
      V2.setAAAFallback(true, failReason);
      return false;
    }

    const attrs = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: false
    };

    try {
      gl = canvas.getContext('webgl2', attrs);
    } catch (e) {
      gl = null;
      failReason = 'webgl2-exception: ' + (e && e.message || e);
    }

    if (!gl) {
      dead = true;
      failReason = failReason === 'idle' ? 'no-webgl2' : failReason;
      stats.mode = 'fallback-2d';
      stats.why = failReason;
      V2.setAAAFallback(true, failReason);
      return false;
    }

    // Context loss & seamless restore handlers
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      ctxLost = true;
      ready = false;
      stats.ctxLost = true;
      stats.active = false;
      stats.mode = 'context-lost';
      stats.why = 'webglcontextlost';
      V2.setAAAFallback(true, 'webglcontextlost');
    }, false);

    canvas.addEventListener('webglcontextrestored', () => {
      ctxLost = false;
      stats.ctxLost = false;
      try {
        // Clear stale references (old GPU handles are invalidated by context loss)
        albedoArr = normalArr = matArr = null;
        bakerFBOs = [];
        albedoClearFBOs = [];
        pages = [];
        largeMeta = [null, null];
        pbHead = pbTail = pbCount = 0;
        sceneFBO = sceneTex = bloomTex = null;
        bloomFBO = [null, null, null];
        bloomRT = [null, null, null];
        buildGLResources();
        ready = true;
        stats.mode = 'aaa-webgl2';
        stats.why = 'restored';
        V2.setAAAFallback(false);
      } catch (err) {
        dead = true;
        ready = false;
        failReason = 'restore-failed: ' + (err && err.message || err);
        stats.mode = 'fallback-2d';
        stats.why = failReason;
        V2.setAAAFallback(true, failReason);
      }
    }, false);

    try {
      buildGLResources();
      ready = true;
      failReason = 'ok';
      stats.mode = 'aaa-webgl2';
      stats.hdrFloat = hdrFloat;
      stats.why = 'ok';
      return true;
    } catch (err) {
      dead = true;
      ready = false;
      failReason = 'setup-failed: ' + (err && err.message || err);
      stats.mode = 'fallback-2d';
      stats.why = failReason;
      try { console.warn('[ChaosGL2] setup failed, falling back to Canvas2D:', err); } catch (_) {}
      V2.setAAAFallback(true, failReason);
      return false;
    }
  }

  // ==================== INSTANCED BATCH SUBMISSION ====================
  function growInstBuffer() {
    instCap *= 2;
    const nf = new Float32Array(instCap * STRIDE_FLOATS);
    nf.set(F);
    F = nf;
    U = new Uint32Array(F.buffer);
  }

  function flushInst() {
    if (!instCount || !ready || ctxLost) { instCount = 0; return; }
    const g = gl;
    const idx = instIdx;
    instIdx ^= 1;

    g.useProgram(pWorld.p);
    bindAtlasTextures();
    g.uniform1i(pWorld.u.uAlbedo, 0);
    g.uniform1i(pWorld.u.uNormal, 1);
    g.uniform1i(pWorld.u.uMat, 2);
    g.uniform2f(pWorld.u.uRes, curResW, curResH);
    g.uniform2f(pWorld.u.uCamOff, curCamOffX, curCamOffY);
    g.uniform1f(pWorld.u.uCamScale, curCamScale);
    g.uniform3f(pWorld.u.uSunDir, curSunDir[0], curSunDir[1], curSunDir[2]);
    g.uniform3f(pWorld.u.uSunCol, curSunCol[0], curSunCol[1], curSunCol[2]);
    g.uniform3f(pWorld.u.uAmbCol, curAmbCol[0], curAmbCol[1], curAmbCol[2]);
    g.uniform3f(pWorld.u.uFarAmbCol, curFarAmbCol[0], curFarAmbCol[1], curFarAmbCol[2]);
    g.uniform2f(pWorld.u.uInvTilePx, TILE_COLS / Math.max(glW, 1), TILE_ROWS / Math.max(glH, 1));
    g.uniform1f(pWorld.u.uSightRad, curSightRad);
    g.uniform1f(pWorld.u.uNightK, curNightK);
    g.uniform1f(pWorld.u.uWetness, curWetness);
    g.uniform1f(pWorld.u.uLightning, curLightning);
    g.uniform1f(pWorld.u.uTime, curTime);
    g.uniform1f(pWorld.u.uHdrScale, hdrFloat ? 1.0 : 0.5);
    g.uniform1i(pWorld.u.uLightCount, lightCount);

    g.bindVertexArray(instVAO[idx]);
    g.bindBuffer(gl.ARRAY_BUFFER, instVBO[idx]);
    const bytes = instCount * STRIDE_BYTES;
    if (bytes > instBufBytes[idx]) {
      instBufBytes[idx] = Math.max(bytes, instBufBytes[idx] * 2);
      g.bufferData(g.ARRAY_BUFFER, instBufBytes[idx], g.STREAM_DRAW);
    }
    // WebGL2 srcOffset/length overload: ZERO .subarray() TypedArray view allocation!
    g.bufferSubData(g.ARRAY_BUFFER, 0, F, 0, instCount * STRIDE_FLOATS);
    g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, instCount);

    frInst += instCount;
    frDraws++;
    instCount = 0;
  }

  function pushInst(a, b, c, d, e, f, x, y, w, h, u0, v0, u1, v1, rgba, mode, blend, matClass, emisBoost, elev, p0, p1, p2) {
    if (!(Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c) && Number.isFinite(d) &&
          Number.isFinite(e) && Number.isFinite(f) && Number.isFinite(x) && Number.isFinite(y) &&
          Number.isFinite(w) && Number.isFinite(h))) return;
    // Fast screen frustum cull in logical cv pixel coords
    const hw = (w < 0 ? -w : w) * 0.5, hh = (h < 0 ? -h : h) * 0.5;
    const cx = x + w * 0.5, cy = y + h * 0.5;
    const X = a * cx + c * cy + e, Y = b * cx + d * cy + f;
    const ex = (a < 0 ? -a : a) * hw + (c < 0 ? -c : c) * hh + 3.0;
    const ey = (b < 0 ? -b : b) * hw + (d < 0 ? -d : d) * hh + 3.0;
    if (X + ex < -8 || X - ex > curResW + 8 || Y + ey < -8 || Y - ey > curResH + 8) return;

    if (instCount >= instCap) growInstBuffer();
    const o = instCount * STRIDE_FLOATS;
    F[o] = a; F[o + 1] = b; F[o + 2] = c; F[o + 3] = d;
    F[o + 4] = e; F[o + 5] = f;
    F[o + 6] = x; F[o + 7] = y; F[o + 8] = w; F[o + 9] = h;
    F[o + 10] = Number.isFinite(u0) ? u0 : 0;
    F[o + 11] = Number.isFinite(v0) ? v0 : 0;
    F[o + 12] = Number.isFinite(u1) ? u1 : 0;
    F[o + 13] = Number.isFinite(v1) ? v1 : 0;
    U[o + 14] = rgba >>> 0;
    const ebVal = Number.isFinite(emisBoost) ? emisBoost : 0;
    const eb = Math.min(255, Math.max(0, Math.round(ebVal * 25)));
    U[o + 15] = ((mode & 255) | ((blend & 255) << 8) | ((matClass & 255) << 16) | (eb << 24)) >>> 0;
    F[o + 16] = Number.isFinite(elev) ? elev : 0;
    F[o + 17] = Number.isFinite(p0) ? p0 : 0;
    F[o + 18] = Number.isFinite(p1) ? p1 : 0;
    F[o + 19] = Number.isFinite(p2) ? p2 : 0;
    instCount++;
  }

  // Zero-batch-break instanced convex quad/triangle submission (replaces flushPolys completely!)
  function pushPolyQuad(x0, y0, x1, y1, x2, y2, x3, y3, rgba, blend, matClass, emisBoost, elev) {
    if (!(Number.isFinite(x0) && Number.isFinite(y0) && Number.isFinite(x1) && Number.isFinite(y1) &&
          Number.isFinite(x2) && Number.isFinite(y2) && Number.isFinite(x3) && Number.isFinite(y3))) return;
    const minX = x0 < x1 ? (x0 < x2 ? (x0 < x3 ? x0 : x3) : (x2 < x3 ? x2 : x3)) : (x1 < x2 ? (x1 < x3 ? x1 : x3) : (x2 < x3 ? x2 : x3));
    const maxX = x0 > x1 ? (x0 > x2 ? (x0 > x3 ? x0 : x3) : (x2 > x3 ? x2 : x3)) : (x1 > x2 ? (x1 > x3 ? x1 : x3) : (x2 > x3 ? x2 : x3));
    const minY = y0 < y1 ? (y0 < y2 ? (y0 < y3 ? y0 : y3) : (y2 < y3 ? y2 : y3)) : (y1 < y2 ? (y1 < y3 ? y1 : y3) : (y2 < y3 ? y2 : y3));
    const maxY = y0 > y1 ? (y0 > y2 ? (y0 > y3 ? y0 : y3) : (y2 > y3 ? y2 : y3)) : (y1 > y2 ? (y1 > y3 ? y1 : y3) : (y2 > y3 ? y2 : y3));
    if (maxX < -8 || minX > curResW + 8 || maxY < -8 || minY > curResH + 8) return;

    if (instCount >= instCap) growInstBuffer();
    const o = instCount * STRIDE_FLOATS;
    F[o] = x0; F[o + 1] = y0; F[o + 2] = x1; F[o + 3] = y1;
    F[o + 4] = x2; F[o + 5] = y2;
    F[o + 6] = x3; F[o + 7] = y3; F[o + 8] = 0; F[o + 9] = 0;
    F[o + 10] = 0; F[o + 11] = 0; F[o + 12] = 0; F[o + 13] = 0;
    U[o + 14] = rgba >>> 0;
    const eb = Math.min(255, Math.max(0, Math.round((Number.isFinite(emisBoost) ? emisBoost : 0) * 25)));
    U[o + 15] = ((MODE_QUADPOLY & 255) | ((blend & 255) << 8) | ((matClass & 255) << 16) | (eb << 24)) >>> 0;
    F[o + 16] = Number.isFinite(elev) ? elev : 0;
    F[o + 17] = 0; F[o + 18] = 0; F[o + 19] = 0;
    instCount++;
  }

  // ==================== DIRECT FAST-PATH SUBMISSION API ====================
  function submitSprite(img, a, b, c, d, e, f, dx, dy, dw, dh, rgba, blend, matClass, elev, emisBoost, sx, sy, sw, sh, isDyn) {
    if (!img || !dw || !dh) return;
    const iw = img.width, ih = img.height;
    if (!(iw > 0 && ih > 0)) return;
    if (sx === undefined) { sx = 0; sy = 0; sw = iw; sh = ih; }
    const en = getAtlasEntry(img, matClass, !!isDyn);
    if (!en) return;
    let u0, v0, u1, v1;
    if (en.isLarge) {
      u0 = en.u0 + (sx / iw) * (en.u1 - en.u0);
      v0 = en.v0 + (sy / ih) * (en.v1 - en.v0);
      u1 = en.u0 + ((sx + sw) / iw) * (en.u1 - en.u0);
      v1 = en.v0 + ((sy + sh) / ih) * (en.v1 - en.v0);
    } else {
      u0 = (en.x + sx) / ATLAS_SIZE;
      v0 = (en.y + sy) / ATLAS_SIZE;
      u1 = (en.x + sx + sw) / ATLAS_SIZE;
      v1 = (en.y + sy + sh) / ATLAS_SIZE;
    }
    // Pass atlas layer in p2 (aExtra.w) -> ZERO page-switch flushes!
    pushInst(a, b, c, d, e, f, dx, dy, dw, dh, u0, v0, u1, v1, rgba, MODE_SPRITE, blend, matClass, emisBoost || 0, elev || 0, 0, 0, en.layer);
  }

  function submitQuad(a, b, c, d, e, f, x, y, w, h, rgba, blend, matClass, elev, emisBoost) {
    pushInst(a, b, c, d, e, f, x, y, w, h, 0, 0, 0, 0, rgba, MODE_RECT, blend || BLEND_PBR, matClass || MAT_UNIT, emisBoost || 0, elev || 0, 0, 0, 0);
  }

  function submitRibbon(x0, y0, x1, y1, width, rgba, glow, style) {
    if (!(Number.isFinite(x0) && Number.isFinite(y0) && Number.isFinite(x1) && Number.isFinite(y1) && Number.isFinite(width))) return;
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 0.25) return;
    const co = dx / len, si = dy / len;
    const s = curCamScale;
    const ma = s * co, mb = s * si, mc = -s * si, md = s * co;
    const me = curCamOffX + x0 * s, mf = curCamOffY + y0 * s;
    const hw = Math.max(width * 0.5, 0.7 / Math.max(0.1, s));
    pushInst(ma, mb, mc, md, me, mf, 0, -hw, len, hw * 2, 0, 0, 1, 1, rgba, MODE_RIBBON, BLEND_ADD, MAT_FX, glow || 1.2, 0.4, style || 0, (x0 + y0) * 0.13, 0);
  }

  function submitLight(x, y, radius, r, g, b, intensity, dirX, dirY, cosOuter, height) {
    if (customLightCount >= MAX_CUSTOM_LIGHTS) return;
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(radius) && Number.isFinite(intensity) &&
          Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b))) return;
    if (radius <= 1 || intensity <= 0.01) return;
    const o = customLightCount++ * 11;
    customLightBuf[o] = x;
    customLightBuf[o + 1] = y;
    customLightBuf[o + 2] = radius;
    customLightBuf[o + 3] = r > 0 ? r : 0;
    customLightBuf[o + 4] = g > 0 ? g : 0;
    customLightBuf[o + 5] = b > 0 ? b : 0;
    customLightBuf[o + 6] = intensity > 20 ? 20 : intensity;
    customLightBuf[o + 7] = Number.isFinite(dirX) ? dirX : 0;
    customLightBuf[o + 8] = Number.isFinite(dirY) ? dirY : 0;
    customLightBuf[o + 9] = Number.isFinite(cosOuter) ? cosOuter : -2.0;
    customLightBuf[o + 10] = Number.isFinite(height) && height > 0 ? height : 24;
  }

  function submitParticle(x, y, size, rot, rgba, kind, param0, param1, emisBoost) {
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(size) && size > 0)) return;
    const r0 = Number.isFinite(rot) ? rot : 0;
    const s = curCamScale;
    const co = Math.cos(r0) * s, si = Math.sin(r0) * s;
    const me = curCamOffX + x * s, mf = curCamOffY + y * s;
    if (kind === 'fireball') {
      pushInst(co, si, -si, co, me, mf, -size, -size, size * 2, size * 2, 0, 0, 1, 1, rgba, MODE_FIREBALL, BLEND_ADD, MAT_FX, emisBoost || 1.5, 0.3, param0 || 0.2, param1 || 1, 0);
    } else if (kind === 'glow') {
      pushInst(s, 0, 0, s, me, mf, -size, -size, size * 2, size * 2, 0, 0, 1, 1, rgba, MODE_RADIAL, BLEND_ADD, MAT_FX, emisBoost || 1.0, 0.3, 0, 0, 0);
    } else if (kind === 'casing') {
      pushInst(co, si, -si, co, me, mf, -size, -size * 0.45, size * 2, size * 0.9, 0, 0, 0, 0, rgba, MODE_RECT, BLEND_PBR, MAT_METAL, 0.25, param0 || 0.1, 0, 0, 0);
    } else if (kind === 'ring') {
      const hw = Math.max(0.6, Number.isFinite(param0) ? param0 : 1.2);
      pushInst(s, 0, 0, s, me, mf, -size - hw, -size - hw, 2 * (size + hw), 2 * (size + hw), size, hw, 0, 0, rgba, MODE_RING, BLEND_ADD, MAT_FX, emisBoost || 0.8, 0.2, 0, 0, 0);
    } else {
      pushInst(co, si, -si, co, me, mf, -size, -size, size * 2, size * 2, 0, 0, 0, 0, rgba, MODE_ELLIPSE, BLEND_ADD, MAT_FX, emisBoost || 0.8, 0.2, 0, 0, 0);
    }
  }

  function submitShockwave(wx, wy, radiusWorld, strength) {
    if (customWaveCount >= MAX_WAVES) return;
    if (!(Number.isFinite(wx) && Number.isFinite(wy) && Number.isFinite(radiusWorld) && Number.isFinite(strength))) return;
    if (radiusWorld <= 0 || strength === 0) return;
    const o = customWaveCount++ * 4;
    customWaveBuf[o] = wx;
    customWaveBuf[o + 1] = wy;
    customWaveBuf[o + 2] = radiusWorld;
    customWaveBuf[o + 3] = Math.max(-0.02, Math.min(0.02, strength));
  }

  // ==================== POOLED V2Path & V2Grad (ZERO-ALLOC CANVAS2D RECORDING) ====================
  class V2Path {
    constructor() { this.k = []; }
    moveTo(x, y) { this.k.push(1, x, y); }
    lineTo(x, y) { this.k.push(2, x, y); }
    arc(x, y, r, a, b, ccw) { this.k.push(3, x, y, r, a, b, ccw ? 1 : 0); }
    ellipse(x, y, rx, ry, ro, a, b, ccw) { this.k.push(4, x, y, rx, ry, ro, a, b, ccw ? 1 : 0); }
    rect(x, y, w, h) { this.k.push(5, x, y, w, h); }
    closePath() { this.k.push(6); }
    quadraticCurveTo(a, b, c, d) { this.k.push(7, a, b, c, d); }
    bezierCurveTo(a, b, c, d, e, f) { this.k.push(8, a, b, c, d, e, f); }
    arcTo(a, b, c, d, e) { this.k.push(9, a, b, c, d, e); }
    roundRect(x, y, w, h, r) { this.k.push(10, x, y, w, h, typeof r === 'number' ? r : (r && r.length ? +r[0] || 0 : 0)); }
    addPath() {}
  }

  const _pathPool = [];
  let _pathPoolIdx = 0;
  function acquirePath() {
    let p = _pathPool[_pathPoolIdx];
    if (!p) p = _pathPool[_pathPoolIdx] = new V2Path();
    p.k.length = 0;
    _pathPoolIdx++;
    return p;
  }

  class V2Grad {
    constructor(kind) {
      this.kind = kind; // 'rad' | 'lin'
      this.bestC = null;
      this.bestA = -1;
    }
    reset(kind) {
      this.kind = kind;
      this.bestC = null;
      this.bestA = -1;
      return this;
    }
    addColorStop(o, col) {
      const c = parseColor(col);
      if (c && c.a > this.bestA) {
        this.bestA = c.a;
        this.bestC = c;
      }
    }
    primary() { return this.bestC; }
  }

  const _gradPool = [];
  let _gradPoolIdx = 0;
  function acquireGrad(kind) {
    let g = _gradPool[_gradPoolIdx];
    if (!g) g = _gradPool[_gradPoolIdx] = new V2Grad(kind);
    else g.reset(kind);
    _gradPoolIdx++;
    return g;
  }

  // Reusable transform ring for WREC.getTransform() (zero per-call allocation!)
  const _xformRing = Array.from({ length: 8 }, () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, is2D: true }));
  let _xformIdx = 0;
  const _polyPts = [];

  // ==================== ZERO-READBACK WEBGL2 WORLD RECORDER ====================
  let A = 1, B = 0, C = 0, D = 1, E = 0, Fm = 0;
  let ga = 1, lw = 1, fsS = '#000000', fsC = { r: 0, g: 0, b: 0, u: 0, a: 1 }, fsG = null;
  let ssS = '#000000', ssC = { r: 0, g: 0, b: 0, u: 0, a: 1 };
  let gco = 'source-over', isAdd = false;
  let curMatClass = MAT_UNIT, curElev = 0, curEmisBoost = 0, curForceUnlit = false;
  let dash = [];
  let sp = 0;
  const stk = [];
  const pk = [];
  let pn = 0;
  const PL = [], DX = [], DY = [];
  const fin = v => v === v && v !== Infinity && v !== -Infinity;

  function recReset(mA, mB, mC, mD, mE, mF) {
    A = mA; B = mB; C = mC; D = mD; E = mE; Fm = mF;
    ga = 1; lw = 1;
    fsS = '#000000'; fsC = parseColor('#000000'); fsG = null;
    ssS = '#000000'; ssC = parseColor('#000000');
    gco = 'source-over'; isAdd = false;
    dash = []; sp = 0; pn = 0;
    WREC.lineCap = 'butt'; WREC.lineJoin = 'miter'; WREC.miterLimit = 10;
    WREC.font = '10px sans-serif'; WREC.textAlign = 'start'; WREC.textBaseline = 'alphabetic';
    WREC.imageSmoothingEnabled = true; WREC.shadowBlur = 0;
  }

  function setMaterial(matClass, elev, emisBoost, forceUnlit) {
    curMatClass = matClass;
    curElev = elev || 0;
    curEmisBoost = emisBoost || 0;
    curForceUnlit = !!forceUnlit;
  }

  function isShadowColor(c, a) {
    return !isAdd && c && c.r <= 24 && c.g <= 24 && c.b <= 26 && a < 0.72;
  }

  function chooseBlend(c, a) {
    if (isAdd) return BLEND_ADD;
    if (curForceUnlit) return BLEND_UNLIT;
    if (isShadowColor(c, a)) return BLEND_SHADOW;
    return BLEND_PBR;
  }

  function pushOp(op) {
    pk[pn++] = op;
    pk[pn++] = A; pk[pn++] = B; pk[pn++] = C; pk[pn++] = D; pk[pn++] = E; pk[pn++] = Fm;
  }

  function fadeRgba(rgba, k) {
    return ((rgba & 0xffffff) | ((((rgba >>> 24) * k + 0.5) | 0) << 24)) >>> 0;
  }

  function recSeg(a, b, c, d, e, f, px, py, qx, qy, hw, cap, rgba, blend) {
    const dx = qx - px, dy = qy - py;
    const L = Math.hypot(dx, dy);
    const sc0 = Math.sqrt(Math.abs(a * d - b * c));
    const wp = 2 * hw * sc0;
    if (wp < 1 && sc0 > 0) {
      const Lp = L * sc0;
      const ex = (cap === 'butt' || Lp < 0.4) ? 0 : Math.min(0.6, (Lp - 0.4) * 0.4) * 0.5 / sc0;
      const h = 0.5 / sc0;
      rgba = fadeRgba(rgba, wp);
      if (L < 1e-9 && !ex) return;
      const co = L < 1e-9 ? 1 : dx / L, si = L < 1e-9 ? 0 : dy / L;
      pushInst(a * co + c * si, b * co + d * si, c * co - a * si, d * co - b * si,
        a * px + c * py + e, b * px + d * py + f, -ex, -h, L + 2 * ex, 2 * h,
        0, 0, 0, 0, rgba, MODE_RECT, blend, curMatClass, curEmisBoost, curElev, 0, 0, 0);
      return;
    }
    if (L < 1e-9) {
      if (cap === 'round') {
        pushInst(a, b, c, d, a * px + c * py + e, b * px + d * py + f, -hw, -hw, 2 * hw, 2 * hw,
          0, 0, 0, 0, rgba, MODE_ELLIPSE, blend, curMatClass, curEmisBoost, curElev, 0, 0, 0);
      }
      return;
    }
    const co = dx / L, si = dy / L;
    const na = a * co + c * si, nb = b * co + d * si, nc = c * co - a * si, nd = d * co - b * si;
    const ne = a * px + c * py + e, nf = b * px + d * py + f;
    if (cap === 'round') {
      pushInst(na, nb, nc, nd, ne, nf, -hw, -hw, L + 2 * hw, 2 * hw, L * 0.5, hw, 0, 0, rgba, MODE_CAPSULE, blend, curMatClass, curEmisBoost, curElev, 0, 0, 0);
    } else {
      const x = cap === 'square' ? hw : 0;
      pushInst(na, nb, nc, nd, ne, nf, -x, -hw, L + 2 * x, 2 * hw, 0, 0, 0, 0, rgba, MODE_RECT, blend, curMatClass, curEmisBoost, curElev, 0, 0, 0);
    }
  }

  function recPolyStroke(np, closed, cap, join, hw, rgba, blend) {
    const ns = np - 1;
    if (join === 'round' || (ns === 1 && !closed)) {
      for (let j = 0; j < ns; j++) {
        recSeg(A, B, C, D, E, Fm, PL[2 * j], PL[2 * j + 1], PL[2 * j + 2], PL[2 * j + 3], hw, (ns === 1 && !closed) ? cap : 'round', rgba, blend);
      }
      return;
    }
    for (let j = 0; j < ns; j++) {
      const dx = PL[2 * j + 2] - PL[2 * j], dy = PL[2 * j + 3] - PL[2 * j + 1], L = Math.hypot(dx, dy) || 1;
      DX[j] = dx / L; DY[j] = dy / L;
    }
    const ext = (u, v) => {
      if (join === 'bevel') return 0;
      const cc = DX[u] * DX[v] + DY[u] * DY[v];
      if (1 + cc < 1e-6 || Math.sqrt(2 / (1 + cc)) > WREC.miterLimit) return 0;
      return hw * Math.sqrt(Math.max(0, (1 - cc) / (1 + cc)));
    };
    for (let j = 0; j < ns; j++) {
      const es = j > 0 ? ext(j - 1, j) : (closed ? ext(ns - 1, 0) : (cap === 'square' ? hw : 0));
      const ee = j < ns - 1 ? ext(j, j + 1) : (closed ? ext(ns - 1, 0) : (cap === 'square' ? hw : 0));
      recSeg(A, B, C, D, E, Fm, PL[2 * j] - DX[j] * es, PL[2 * j + 1] - DY[j] * es,
        PL[2 * j + 2] + DX[j] * ee, PL[2 * j + 3] + DY[j] * ee, hw, 'butt', rgba, blend);
      if (cap === 'round' && !closed && (j === 0 || j === ns - 1)) {
        const px = j === 0 ? PL[0] : PL[2 * ns], py = j === 0 ? PL[1] : PL[2 * ns + 1];
        recSeg(A, B, C, D, E, Fm, px, py, px, py, hw, 'round', rgba, blend);
      }
    }
  }

  function recFillPath(k, len, hasM, colObj, alpha) {
    const rgba = packRGBA(colObj, alpha);
    const blend = chooseBlend(colObj, alpha);
    // Fast pass: check if pure circles/ellipses/rects/roundRects
    let simple = true;
    for (let i = 0; i < len;) {
      const op = k[i], o = i + 1 + (hasM ? 6 : 0);
      if (op === 3) { if (!(Math.abs(k[o + 4] - k[o + 3]) >= FULL_ARC)) { simple = false; break; } }
      else if (op === 4) { if (!(Math.abs(k[o + 6] - k[o + 5]) >= FULL_ARC)) { simple = false; break; } }
      else if (op !== 1 && op !== 5 && op !== 6 && op !== 10) { simple = false; break; }
      i = o + AC[op];
    }

    if (simple) {
      const modeRad = fsG && fsG.kind === 'rad';
      for (let i = 0; i < len;) {
        const op = k[i];
        let o = i + 1, a = A, b = B, c = C, d = D, e = E, f = Fm;
        if (hasM) { a = k[o]; b = k[o + 1]; c = k[o + 2]; d = k[o + 3]; e = k[o + 4]; f = k[o + 5]; o += 6; }
        if (op === 3) {
          const x = k[o], y = k[o + 1], r = k[o + 2];
          pushInst(a, b, c, d, a * x + c * y + e, b * x + d * y + f, -r, -r, 2 * r, 2 * r,
            0, 0, 0, 0, rgba, modeRad ? MODE_RADIAL : MODE_ELLIPSE, blend, curMatClass, curEmisBoost, curElev, 0, 0, 0);
        } else if (op === 4) {
          const x = k[o], y = k[o + 1], rx = k[o + 2], ry = k[o + 3], ro = k[o + 4];
          const cr = Math.cos(ro), sr = Math.sin(ro);
          pushInst(a * cr + c * sr, b * cr + d * sr, c * cr - a * sr, d * cr - b * sr,
            a * x + c * y + e, b * x + d * y + f, -rx, -ry, 2 * rx, 2 * ry,
            0, 0, 0, 0, rgba, modeRad ? MODE_RADIAL : MODE_ELLIPSE, blend, curMatClass, curEmisBoost, curElev, 0, 0, 0);
        } else if (op === 5 || op === 10) {
          pushInst(a, b, c, d, e, f, k[o], k[o + 1], k[o + 2], k[o + 3],
            0, 0, 0, 0, rgba, MODE_RECT, blend, curMatClass, curEmisBoost, curElev, 0, 0, 0);
        }
        i = o + AC[op];
      }
      return;
    }

    // Polygon & curve tessellation -> instanced MODE_QUADPOLY (ZERO flushInst/program switches, ZERO allocations!)
    const pts = _polyPts;
    pts.length = 0;
    const emitFan = () => {
      const n = pts.length;
      if (n >= 6) {
        const x0 = pts[0], y0 = pts[1];
        let j = 2;
        // Pack 2 triangles per quad instance: strip (v0,v1,v2,v3) = (p[j], p0, p[j+1], p[j+2])
        for (; j + 4 < n; j += 4) {
          pushPolyQuad(pts[j], pts[j + 1], x0, y0, pts[j + 2], pts[j + 3], pts[j + 4], pts[j + 5], rgba, blend, curMatClass, curEmisBoost, curElev);
        }
        if (j + 2 < n) {
          pushPolyQuad(x0, y0, pts[j], pts[j + 1], pts[j + 2], pts[j + 3], pts[j + 2], pts[j + 3], rgba, blend, curMatClass, curEmisBoost, curElev);
        }
      }
      pts.length = 0;
    };
    const addPt = (a, b, c, d, e, f, lx, ly) => {
      pts.push(a * lx + c * ly + e, b * lx + d * ly + f);
    };
    let lx = 0, ly = 0;
    for (let i = 0; i < len;) {
      const op = k[i];
      let o = i + 1, a = A, b = B, c = C, d = D, e = E, f = Fm;
      if (hasM) { a = k[o]; b = k[o + 1]; c = k[o + 2]; d = k[o + 3]; e = k[o + 4]; f = k[o + 5]; o += 6; }
      if (op === 1) { emitFan(); lx = k[o]; ly = k[o + 1]; addPt(a, b, c, d, e, f, lx, ly); }
      else if (op === 2) { lx = k[o]; ly = k[o + 1]; addPt(a, b, c, d, e, f, lx, ly); }
      else if (op === 6) { emitFan(); }
      else if (op === 3) {
        const cx = k[o], cy = k[o + 1], r = k[o + 2], sa = k[o + 3], ea = k[o + 4], ccw = k[o + 5];
        let da = ea - sa;
        if (ccw && da > 0) da -= Math.PI * 2;
        if (!ccw && da < 0) da += Math.PI * 2;
        const steps = Math.max(6, Math.min(24, Math.ceil(Math.abs(da) * 5)));
        for (let s = 0; s <= steps; s++) {
          const ang = sa + da * (s / steps);
          lx = cx + Math.cos(ang) * r; ly = cy + Math.sin(ang) * r;
          addPt(a, b, c, d, e, f, lx, ly);
        }
      } else if (op === 7) {
        const x1 = k[o], y1 = k[o + 1], x2 = k[o + 2], y2 = k[o + 3];
        for (let s = 1; s <= 5; s++) {
          const t = s / 5, mt = 1 - t;
          addPt(a, b, c, d, e, f, mt * mt * lx + 2 * mt * t * x1 + t * t * x2, mt * mt * ly + 2 * mt * t * y1 + t * t * y2);
        }
        lx = x2; ly = y2;
      } else if (op === 8) {
        const x1 = k[o], y1 = k[o + 1], x2 = k[o + 2], y2 = k[o + 3], x3 = k[o + 4], y3 = k[o + 5];
        for (let s = 1; s <= 6; s++) {
          const t = s / 6, mt = 1 - t;
          addPt(a, b, c, d, e, f,
            mt * mt * mt * lx + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3,
            mt * mt * mt * ly + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3);
        }
        lx = x3; ly = y3;
      } else if (op === 5 || op === 10) {
        emitFan();
        const rx = k[o], ry = k[o + 1], rw = k[o + 2], rh = k[o + 3];
        addPt(a, b, c, d, e, f, rx, ry);
        addPt(a, b, c, d, e, f, rx + rw, ry);
        addPt(a, b, c, d, e, f, rx + rw, ry + rh);
        addPt(a, b, c, d, e, f, rx, ry + rh);
        emitFan();
      }
      i = o + AC[op];
    }
    emitFan();
  }

  function recStrokePath(k, len, hasM, colObj, alpha) {
    const rgba = packRGBA(colObj, alpha);
    const blend = chooseBlend(colObj, alpha);
    const cap = WREC.lineCap, join = WREC.lineJoin, hw = lw * 0.5;
    const ms = hasM ? 6 : 0;
    let i = 0, np = 0, st2 = 0, zl = false;
    const out = closed => {
      if (np > 1) recPolyStroke(np, closed, cap, join, hw, rgba, blend);
      else if (np === 1 && zl) recSeg(A, B, C, D, E, Fm, PL[0], PL[1], PL[0], PL[1], hw, cap, rgba, blend);
    };
    while (i < len) {
      const op = k[i], o = i + 1 + ms;
      if (op === 1) { out(false); PL[0] = k[o]; PL[1] = k[o + 1]; np = 1; st2 = 1; zl = false; }
      else if (op === 2) {
        if (!st2) { PL[0] = k[o]; PL[1] = k[o + 1]; np = 1; st2 = 1; }
        else if (k[o] !== PL[np * 2 - 2] || k[o + 1] !== PL[np * 2 - 1]) { PL[np * 2] = k[o]; PL[np * 2 + 1] = k[o + 1]; np++; }
        else zl = true;
      } else if (op === 6) {
        if (np > 1) {
          if (PL[np * 2 - 2] !== PL[0] || PL[np * 2 - 1] !== PL[1]) { PL[np * 2] = PL[0]; PL[np * 2 + 1] = PL[1]; np++; }
          out(true);
        }
        np = st2 ? 1 : 0;
      } else if (op === 3) {
        out(false); np = 0; st2 = 0;
        const x = k[o], y = k[o + 1], r = k[o + 2], sa = k[o + 3], ea = k[o + 4];
        if (Math.abs(ea - sa) >= FULL_ARC) {
          const sc0 = Math.sqrt(Math.abs(A * D - B * C));
          const wp = 2 * hw * sc0, h = (wp < 1 && sc0 > 0) ? 0.5 / sc0 : hw;
          pushInst(A, B, C, D, A * x + C * y + E, B * x + D * y + Fm, -r - h, -r - h, 2 * (r + h), 2 * (r + h),
            r, h, 0, 0, wp < 1 ? fadeRgba(rgba, wp) : rgba, MODE_RING, blend, curMatClass, curEmisBoost, curElev, 0, 0, 0);
        } else {
          const steps = Math.max(4, Math.min(20, Math.ceil(Math.abs(ea - sa) * 5)));
          for (let s = 0; s <= steps; s++) {
            const ang = sa + (ea - sa) * (s / steps);
            PL[s * 2] = x + Math.cos(ang) * r; PL[s * 2 + 1] = y + Math.sin(ang) * r;
          }
          recPolyStroke(steps + 1, false, cap, 'round', hw, rgba, blend);
        }
      } else if (op === 5 || op === 10) {
        out(false); np = 0; st2 = 0;
        const rx = k[o], ry = k[o + 1], rw = k[o + 2], rh = k[o + 3];
        PL[0] = rx; PL[1] = ry; PL[2] = rx + rw; PL[3] = ry;
        PL[4] = rx + rw; PL[5] = ry + rh; PL[6] = rx; PL[7] = ry + rh; PL[8] = rx; PL[9] = ry;
        recPolyStroke(5, true, cap, join, hw, rgba, blend);
      } else if (op === 7 && np > 0) {
        const px0 = PL[np * 2 - 2], py0 = PL[np * 2 - 1], x1 = k[o], y1 = k[o + 1], x2 = k[o + 2], y2 = k[o + 3];
        for (let s = 1; s <= 4; s++) {
          const t = s / 4, mt = 1 - t;
          PL[np * 2] = mt * mt * px0 + 2 * mt * t * x1 + t * t * x2;
          PL[np * 2 + 1] = mt * mt * py0 + 2 * mt * t * y1 + t * t * y2;
          np++;
        }
      } else if (op === 8 && np > 0) {
        const px0 = PL[np * 2 - 2], py0 = PL[np * 2 - 1];
        const x1 = k[o], y1 = k[o + 1], x2 = k[o + 2], y2 = k[o + 3], x3 = k[o + 4], y3 = k[o + 5];
        for (let s = 1; s <= 5; s++) {
          const t = s / 5, mt = 1 - t;
          PL[np * 2] = mt * mt * mt * px0 + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3;
          PL[np * 2 + 1] = mt * mt * mt * py0 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3;
          np++;
        }
      }
      i = o + AC[op];
    }
    out(false);
  }

  // Static native Path2D rasterizer -> white-mask cached micro-canvas tinted via instance rgba (ZERO color-key thrash, ZERO GL->2D readback)
  function drawNativePath2D(p, isStroke, colObj, lineW) {
    if (!p || !colObj || typeof Path2D !== 'function') return;
    const alpha = colObj.a * ga;
    if (!(alpha > 0)) return;
    let map = path2dCache.get(p);
    if (!map) { map = new Map(); path2dCache.set(p, map); }
    const lwQ = isStroke ? Math.max(1, Math.round(lineW * 2)) : 0;
    const key = (isStroke ? 'S' : 'F') + '|' + lwQ;
    let entry = map.get(key);
    if (!entry) {
      const sc0 = Math.hypot(A, B);
      const isSmall = sc0 > 4; // scaled up glyphs like ARW
      const worldHalf = isSmall ? 16 : Math.max(80, (V2.api && V2.api.fortHalf ? V2.api.fortHalf() + 40 : 120));
      const sz = isSmall ? 64 : 256;
      const cv2 = document.createElement('canvas');
      cv2.width = cv2.height = sz;
      const x2 = cv2.getContext('2d');
      const k = (sz * 0.48) / worldHalf;
      x2.setTransform(k, 0, 0, k, sz * 0.5, sz * 0.5);
      x2.lineCap = WREC.lineCap;
      x2.lineJoin = WREC.lineJoin;
      // Always bake pure white mask once, then tint cleanly via GPU instance aColor
      if (isStroke) { x2.strokeStyle = '#ffffff'; x2.lineWidth = Math.max(0.5, lwQ * 0.5); x2.stroke(p); }
      else { x2.fillStyle = '#ffffff'; x2.fill(p); }
      entry = { c: cv2, half: worldHalf / 0.96 };
      if (map.size > 6) map.clear();
      map.set(key, entry);
    }
    const h = entry.half;
    const blend = isAdd ? BLEND_ADD : (curForceUnlit ? BLEND_UNLIT : BLEND_PBR);
    submitSprite(entry.c, A, B, C, D, E, Fm, -h, -h, h * 2, h * 2,
      packRGBA(colObj, alpha), blend, MAT_FX, curElev, curEmisBoost);
  }

  const WREC_PROTO = {
    get globalAlpha() { return ga; },
    set globalAlpha(v) { if (v >= 0 && v <= 1) ga = +v; },
    get lineWidth() { return lw; },
    set lineWidth(v) { if (v > 0 && v < Infinity) lw = +v; },
    get fillStyle() { return fsS; },
    set fillStyle(v) {
      if (typeof v === 'string') {
        const c = parseColor(v);
        if (c) { fsS = v; fsC = c; fsG = null; }
      } else if (v instanceof V2Grad) {
        fsS = v; fsG = v; fsC = v.primary();
      } else if (v && typeof v === 'object') {
        fsS = v; fsC = null; fsG = null;
      }
    },
    get strokeStyle() { return ssS; },
    set strokeStyle(v) {
      if (typeof v === 'string') {
        const c = parseColor(v);
        if (c) { ssS = v; ssC = c; }
      } else if (v && typeof v === 'object') {
        ssS = v; ssC = null;
      }
    },
    get globalCompositeOperation() { return gco; },
    set globalCompositeOperation(v) {
      if (typeof v === 'string' && v) {
        gco = v;
        isAdd = (v === 'lighter' || v === 'screen');
      }
    },
    get canvas() { return canvas; },
    lineCap: 'butt', lineJoin: 'miter', miterLimit: 10,
    font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic',
    imageSmoothingEnabled: true, imageSmoothingQuality: 'high',
    shadowBlur: 0, shadowColor: 'rgba(0,0,0,0)', shadowOffsetX: 0, shadowOffsetY: 0, lineDashOffset: 0,

    save() {
      let s = stk[sp];
      if (!s) s = stk[sp] = new Array(16);
      s[0] = A; s[1] = B; s[2] = C; s[3] = D; s[4] = E; s[5] = Fm;
      s[6] = ga; s[7] = lw; s[8] = fsS; s[9] = fsC; s[10] = fsG;
      s[11] = ssS; s[12] = ssC; s[13] = gco; s[14] = isAdd; s[15] = dash;
      sp++;
    },
    restore() {
      if (sp <= 0) return;
      const s = stk[--sp];
      A = s[0]; B = s[1]; C = s[2]; D = s[3]; E = s[4]; Fm = s[5];
      ga = s[6]; lw = s[7]; fsS = s[8]; fsC = s[9]; fsG = s[10];
      ssS = s[11]; ssC = s[12]; gco = s[13]; isAdd = s[14]; dash = s[15];
    },
    translate(x, y) { if (fin(x) && fin(y)) { E += A * x + C * y; Fm += B * x + D * y; } },
    scale(x, y) { if (fin(x) && fin(y)) { A *= x; B *= x; C *= y; D *= y; } },
    rotate(r) {
      if (!fin(r)) return;
      const c = Math.cos(r), s = Math.sin(r), na = A * c + C * s, nb = B * c + D * s;
      C = C * c - A * s; D = D * c - B * s; A = na; B = nb;
    },
    transform(a, b, c, d, e, f) {
      if (!(fin(a) && fin(b) && fin(c) && fin(d) && fin(e) && fin(f))) return;
      const na = A * a + C * b, nb = B * a + D * b, nc = A * c + C * d, nd = B * c + D * d;
      E += A * e + C * f; Fm += B * e + D * f; A = na; B = nb; C = nc; D = nd;
    },
    setTransform(a, b, c, d, e, f) {
      if (typeof a === 'object') {
        if (a) { A = a.a; B = a.b; C = a.c; D = a.d; E = a.e; Fm = a.f; }
        else { A = D = 1; B = C = E = Fm = 0; }
      } else if (a === undefined) {
        A = D = 1; B = C = E = Fm = 0;
      } else if (fin(a) && fin(b) && fin(c) && fin(d) && fin(e) && fin(f)) {
        A = a; B = b; C = c; D = d; E = e; Fm = f;
      }
    },
    resetTransform() { A = D = 1; B = C = E = Fm = 0; },
    getTransform() {
      const m = _xformRing[_xformIdx];
      _xformIdx = (_xformIdx + 1) & 7;
      m.a = A; m.b = B; m.c = C; m.d = D; m.e = E; m.f = Fm;
      return m;
    },
    setLineDash(d) { dash = (Array.isArray(d) && d.length > 0) ? d : EMPTY_DASH; },
    getLineDash() { return dash; },

    beginPath() { pn = 0; },
    moveTo(x, y) { pushOp(1); pk[pn++] = x; pk[pn++] = y; },
    lineTo(x, y) { pushOp(2); pk[pn++] = x; pk[pn++] = y; },
    arc(x, y, r, a, b, ccw) { pushOp(3); pk[pn++] = x; pk[pn++] = y; pk[pn++] = r; pk[pn++] = a; pk[pn++] = b; pk[pn++] = ccw ? 1 : 0; },
    ellipse(x, y, rx, ry, ro, a, b, ccw) { pushOp(4); pk[pn++] = x; pk[pn++] = y; pk[pn++] = rx; pk[pn++] = ry; pk[pn++] = ro; pk[pn++] = a; pk[pn++] = b; pk[pn++] = ccw ? 1 : 0; },
    rect(x, y, w, h) { pushOp(5); pk[pn++] = x; pk[pn++] = y; pk[pn++] = w; pk[pn++] = h; },
    closePath() { pushOp(6); },
    quadraticCurveTo(a, b, c, d) { pushOp(7); pk[pn++] = a; pk[pn++] = b; pk[pn++] = c; pk[pn++] = d; },
    bezierCurveTo(a, b, c, d, e, f) { pushOp(8); pk[pn++] = a; pk[pn++] = b; pk[pn++] = c; pk[pn++] = d; pk[pn++] = e; pk[pn++] = f; },
    arcTo(a, b, c, d, e) { pushOp(9); pk[pn++] = a; pk[pn++] = b; pk[pn++] = c; pk[pn++] = d; pk[pn++] = e; },
    roundRect(x, y, w, h, r) { pushOp(10); pk[pn++] = x; pk[pn++] = y; pk[pn++] = w; pk[pn++] = h; pk[pn++] = typeof r === 'number' ? r : (r && r.length ? +r[0] || 0 : 0); },

    fillRect(x, y, w, h) {
      if (!fsC || !w || !h) return;
      const a = fsC.a * ga;
      if (!(a > 0)) return;
      const blend = chooseBlend(fsC, a);
      const mode = (fsG && fsG.kind === 'rad') ? MODE_RADIAL : MODE_RECT;
      pushInst(A, B, C, D, E, Fm, x, y, w, h, 0, 0, 0, 0, packRGBA(fsC, a), mode, blend, curMatClass, curEmisBoost, curElev, 0, 0, 0);
    },
    strokeRect(x, y, w, h) {
      if (!ssC) return;
      const a = ssC.a * ga;
      if (!(a > 0)) return;
      const r = packRGBA(ssC, a), blend = chooseBlend(ssC, a), h2 = lw * 0.5;
      pushInst(A, B, C, D, E, Fm, x - h2, y - h2, w + lw, lw, 0, 0, 0, 0, r, MODE_RECT, blend, curMatClass, curEmisBoost, curElev, 0, 0, 0);
      pushInst(A, B, C, D, E, Fm, x - h2, y + h - h2, w + lw, lw, 0, 0, 0, 0, r, MODE_RECT, blend, curMatClass, curEmisBoost, curElev, 0, 0, 0);
      pushInst(A, B, C, D, E, Fm, x - h2, y + h2, lw, h - lw, 0, 0, 0, 0, r, MODE_RECT, blend, curMatClass, curEmisBoost, curElev, 0, 0, 0);
      pushInst(A, B, C, D, E, Fm, x + w - h2, y + h2, lw, h - lw, 0, 0, 0, 0, r, MODE_RECT, blend, curMatClass, curEmisBoost, curElev, 0, 0, 0);
    },
    fill(p) {
      if (!fsC) return;
      const a = fsC.a * ga;
      if (!(a > 0)) return;
      if (p instanceof V2Path) {
        recFillPath(p.k, p.k.length, false, fsC, a);
      } else if (p !== undefined && typeof p !== 'string') {
        drawNativePath2D(p, false, fsC, 0);
      } else if (pn > 0) {
        recFillPath(pk, pn, true, fsC, a);
      }
    },
    stroke(p) {
      if (!ssC) return;
      const a = ssC.a * ga;
      if (!(a > 0)) return;
      if (p instanceof V2Path) {
        recStrokePath(p.k, p.k.length, false, ssC, a);
      } else if (p !== undefined && typeof p !== 'string') {
        drawNativePath2D(p, true, ssC, lw);
      } else if (pn > 0) {
        recStrokePath(pk, pn, true, ssC, a);
      }
    },
    drawImage(img, a, b, c, d, e, f, g, h) {
      if (!img || !(ga > 0)) return;
      let tn = 0xffffff;
      if (img._tb !== undefined) { tn = img._tr; img = img._tb(); }
      const iw = img.width, ih = img.height;
      if (!(iw > 0 && ih > 0)) return;
      const na = arguments.length;
      let sx = 0, sy = 0, sw = iw, sh = ih, dx, dy, dw, dh;
      if (na === 3) { dx = a; dy = b; dw = sw; dh = sh; }
      else if (na === 5) { dx = a; dy = b; dw = c; dh = d; }
      else {
        sx = a; sy = b; sw = c; sh = d; dx = e; dy = f; dw = g; dh = h;
        if (sw < 0) { sx += sw; sw = -sw; }
        if (sh < 0) { sy += sh; sh = -sh; }
        if (sx < 0 || sy < 0 || sx + sw > iw || sy + sh > ih) {
          const kx = dw / sw, ky = dh / sh;
          const l = Math.max(0, sx), t = Math.max(0, sy), r = Math.min(iw, sx + sw), bt = Math.min(ih, sy + sh);
          if (r <= l || bt <= t) return;
          dx += (l - sx) * kx; dy += (t - sy) * ky; dw = (r - l) * kx; dh = (bt - t) * ky;
          sx = l; sy = t; sw = r - l; sh = bt - t;
        }
      }
      if (!dw || !dh) return;
      // Auto-detect hqShadow silhouette canvases (index.html attaches numeric .u and .k to s.sd)
      const isShadowSpr = (typeof img.u === 'number' && typeof img.k === 'number');
      const blend = isAdd ? BLEND_ADD : (isShadowSpr ? BLEND_SHADOW : (curForceUnlit ? BLEND_UNLIT : BLEND_PBR));
      const mat = isShadowSpr ? MAT_FX : curMatClass;
      const rgba = (tn | (((Math.min(1, ga) * 255 + 0.5) | 0) << 24)) >>> 0;
      submitSprite(img, A, B, C, D, E, Fm, dx, dy, dw, dh, rgba, blend, mat, curElev, curEmisBoost, sx, sy, sw, sh, false);
    },
    clearRect() {},
    clip() {},
    fillText() {},
    strokeText() {},
    measureText(txt) {
      if (!scratch2d) scratch2d = document.createElement('canvas').getContext('2d');
      scratch2d.font = WREC.font;
      return scratch2d.measureText(txt);
    },
    createRadialGradient() { return acquireGrad('rad'); },
    createLinearGradient() { return acquireGrad('lin'); },
    createConicGradient() { return acquireGrad('lin'); },
    createPattern() { return null; }
  };
  const WREC = Object.create(WREC_PROTO);

  // ==================== DYNAMIC LIGHTING HARVEST (UP TO 96 LIGHTS + 8x4 TILE CULLING) ====================
  const _tmpCol = [1, 1, 1];
  let _invTileW = 8 / 1280, _invTileH = 4 / 800;

  function addLightInternal(x, y, rad, r, g, b, intensity, dx, dy, cosOuter, cosInner, height) {
    if (lightCount >= MAX_LIGHTS || rad <= 2 || intensity <= 0.01) return;
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(rad) &&
          Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b) && Number.isFinite(intensity))) return;

    // Exact screen-space frustum cull & 8x4 tile bitmask stamp (10x-24x less GPU fragment light work!)
    const sx = curCamOffX + x * curCamScale;
    const sy = curCamOffY + y * curCamScale;
    const sr = rad * curCamScale;
    if (sx + sr < -8 || sx - sr > curResW + 8 || sy + sr < -8 || sy - sr > curResH + 8) return;

    const i = lightCount++;
    const pOff = i * 4;
    const cOff = MAX_LIGHTS * 4 + i * 4;
    const dOff = MAX_LIGHTS * 8 + i * 4;

    lightData[pOff] = x;
    lightData[pOff + 1] = y;
    lightData[pOff + 2] = rad;
    lightData[pOff + 3] = height || 26;

    lightData[cOff] = r;
    lightData[cOff + 1] = g;
    lightData[cOff + 2] = b;
    lightData[cOff + 3] = intensity;

    lightData[dOff] = dx || 0;
    lightData[dOff + 1] = dy || 0;
    lightData[dOff + 2] = cosOuter !== undefined ? cosOuter : -2.0;
    lightData[dOff + 3] = cosInner !== undefined ? cosInner : -1.0;

    // Stamp light bit into overlapping screen tiles (0..7 x 0..3)
    const tx0 = Math.max(0, Math.min(TILE_COLS - 1, Math.floor((sx - sr) * _invTileW)));
    const tx1 = Math.max(0, Math.min(TILE_COLS - 1, Math.floor((sx + sr) * _invTileW)));
    const ty0 = Math.max(0, Math.min(TILE_ROWS - 1, Math.floor((sy - sr) * _invTileH)));
    const ty1 = Math.max(0, Math.min(TILE_ROWS - 1, Math.floor((sy + sr) * _invTileH)));
    const word = i >>> 5;
    const bit = (1 << (i & 31)) >>> 0;
    for (let ty = ty0; ty <= ty1; ty++) {
      let base = (ty * TILE_COLS + tx0) * 4 + word;
      for (let tx = tx0; tx <= tx1; tx++, base += 4) {
        tileMasks[base] = (tileMasks[base] | bit) >>> 0;
      }
    }
  }

  function computeSunAndAmbient(api, G, DN) {
    const on = !!(DN && DN.on);
    const h = on ? DN.h : 11.5;
    const nk = on ? DN.nk : 0;
    const lamp = on ? DN.lamp : 0;
    curNightK = nk;
    curLamp = lamp;

    // 3D sun/moon vector matching index.html's top-left shadow convention + time-of-day arc
    const day = h >= 5.5 && h < 18.8;
    const elSin = Math.sin(Math.PI * (h - 6) / 12);
    const phase = day ? (h - 12) / 6 : (((h + 12) % 24) - 12) / 6;
    const rot = Math.max(-1.2, Math.min(1.2, phase)) * 0.73;
    const baseX = -0.7071, baseY = -0.7071;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    const sx = baseX * cr - baseY * sr;
    const sy = baseX * sr + baseY * cr;
    const sz = day ? Math.max(0.32, 0.35 + 0.85 * Math.max(0, elSin)) : 0.62;
    const len = Math.hypot(sx, sy, sz) || 1;
    curSunDir[0] = sx / len;
    curSunDir[1] = sy / len;
    curSunDir[2] = sz / len;

    // Natural open-sky day / subtle golden hour / readable moonlit night color curves (linear HDR)
    const golden = Math.max(
      Math.max(0, 1 - Math.abs(h - 6.4) / 2.0),
      Math.max(0, 1 - Math.abs(h - 18.0) / 2.1)
    );
    const dayAmt = 1 - nk;
    const isIslandNight = !!(api.tw && api.tw().night);

    // Directional Sun / Moon radiance (~1.3:1 natural key-to-fill ratio at midday; subtle golden warmth)
    const sunR = (0.68 * dayAmt + 0.13 * golden * dayAmt) + nk * (isIslandNight ? 0.21 : 0.18);
    const sunG = (0.67 * dayAmt + 0.03 * golden * dayAmt) + nk * (isIslandNight ? 0.24 : 0.21);
    const sunB = (0.63 * dayAmt - 0.08 * golden * dayAmt) + nk * (isIslandNight ? 0.30 : 0.27);
    curSunCol[0] = Math.max(0.06, sunR);
    curSunCol[1] = Math.max(0.06, sunG);
    curSunCol[2] = Math.max(0.08, sunB);

    // Open-sky hemisphere ambient (lifts shadows naturally in day; crisp readable moonlit night)
    curAmbCol[0] = (0.52 + 0.035 * golden) * dayAmt + nk * (isIslandNight ? 0.180 : 0.155);
    curAmbCol[1] = (0.54 + 0.010 * golden) * dayAmt + nk * (isIslandNight ? 0.200 : 0.175);
    curAmbCol[2] = (0.56 - 0.025 * golden) * dayAmt + nk * (isIslandNight ? 0.245 : 0.215);

    // Readable far-night ambient beyond sight() (lifted from 0.26x -> 0.50x so night never crushes to black)
    curFarAmbCol[0] = curAmbCol[0] * 0.50;
    curFarAmbCol[1] = curAmbCol[1] * 0.52;
    curFarAmbCol[2] = curAmbCol[2] * 0.56;

    // Gentle dawn / dusk atmospheric haze (never oversaturated)
    curHazeStr = on ? (DN.haze || 0) * 0.045 : 0;
    if (h > 12) { curHazeCol[0] = 0.92; curHazeCol[1] = 0.52; curHazeCol[2] = 0.28; }
    else { curHazeCol[0] = 0.66; curHazeCol[1] = 0.70; curHazeCol[2] = 0.84; }
  }

  function harvestSceneLights(api, G, DN, ph, wlv) {
    lightCount = 0;
    tileMasks.fill(0);
    _invTileW = TILE_COLS / Math.max(curResW, 1);
    _invTileH = TILE_ROWS / Math.max(curResH, 1);
    const nk = curNightK, lamp = curLamp, t = G.time || 0;
    // Calibrated night light boost (prevents blinding neon blowouts on OLED at night!)
    const nightBoost = 1.0 + nk * 0.32;

    // 1. Custom submitted lights (flat typed-array pool, zero object allocations!)
    for (let i = 0; i < customLightCount; i++) {
      const o = i * 11;
      const co = customLightBuf[o + 9];
      addLightInternal(
        customLightBuf[o], customLightBuf[o + 1], customLightBuf[o + 2],
        customLightBuf[o + 3], customLightBuf[o + 4], customLightBuf[o + 5],
        customLightBuf[o + 6], customLightBuf[o + 7], customLightBuf[o + 8],
        co, Math.min(0.999, co + 0.15), customLightBuf[o + 10]
      );
    }
    customLightCount = 0;

    // 2. Priority 1: Space Laser & Rail Shot (ultra-dramatic cyan/white lighting)
    const cm = G.cm;
    if (cm) {
      if (cm.lz) {
        const pulse = 0.85 + 0.25 * Math.sin(t * 32);
        addLightInternal(cm.lz.x, cm.lz.y, 240, 0.45, 0.88, 1.35, 3.8 * pulse * nightBoost, 0, 0, -2, -1, 32);
      }
      if (cm.fx) {
        for (let i = 0; i < cm.fx.length; i++) {
          const f = cm.fx[i];
          if (f.k === 'rail') {
            const k = f.life / (f.max || 0.6);
            const mx = (f.x1 + f.x2) * 0.5, my = (f.y1 + f.y2) * 0.5;
            addLightInternal(f.x1, f.y1, 160, 0.5, 0.85, 1.3, 3.2 * k, 0, 0, -2, -1, 24);
            addLightInternal(mx, my, 200, 0.5, 0.85, 1.3, 2.8 * k, 0, 0, -2, -1, 24);
          }
        }
      }
    }

    // 3. Priority 2: Explosions, fireballs, flashes, muzzle flashes & burning wrecks
    for (let i = 0; i < G.lights.length; i++) {
      const l = G.lights[i];
      const k = Math.max(0, l.life / (l.max || 0.1));
      parseRgbCsv(l.c, _tmpCol);
      addLightInternal(l.x, l.y, l.r * 1.55, _tmpCol[0], _tmpCol[1], _tmpCol[2], 2.2 * k * nightBoost, 0, 0, -2, -1, 24);
    }

    let tracerLights = 0;
    for (let i = 0; i < G.fx.length && lightCount < MAX_LIGHTS - 18; i++) {
      const f = G.fx[i];
      const k = Math.max(0, f.life / (f.max || 0.1));
      if (f.k === 'hfire' || f.k === 'fire' || f.k === 'boom') {
        const flick = 0.85 + 0.25 * Math.sin(t * 27 + f.x);
        addLightInternal(f.x, f.y, Math.max(48, f.r * 3.8), 1.35, 0.52, 0.12, 3.2 * k * flick * nightBoost, 0, 0, -2, -1, 28);
      } else if (f.k === 'flash') {
        parseRgbCsv(f.c || '255,236,195', _tmpCol);
        addLightInternal(f.x, f.y, Math.max(40, f.r * 4.2), _tmpCol[0] * 1.2, _tmpCol[1] * 1.1, _tmpCol[2], 3.4 * k * nightBoost, 0, 0, -2, -1, 22);
      } else if (f.k === 'mf') {
        addLightInternal(f.x, f.y, 58, 1.3, 0.72, 0.24, 2.1 * k * nightBoost, 0, 0, -2, -1, 14);
      } else if (f.k === 'tracer' && tracerLights < 18) {
        tracerLights++;
        hexToLin(f.c || '#ffd27a', _tmpCol);
        const tt = 1 - k, hp = Math.min(1, 0.45 + tt * 1.2);
        const hx2 = f.x + (f.x2 - f.x) * hp, hy2 = f.y + (f.y2 - f.y) * hp;
        addLightInternal(hx2, hy2, 36, _tmpCol[0] * 1.15, _tmpCol[1] * 1.1, _tmpCol[2], 1.15 * k * nightBoost, 0, 0, -2, -1, 12);
      }
    }

    if (G.hx && G.hx.emit) {
      for (let i = 0; i < G.hx.emit.length; i++) {
        const e = G.hx.emit[i];
        const f = Math.min(1, e.life / 4) * (0.78 + 0.26 * Math.sin(t * 14 + e.x));
        addLightInternal(e.x, e.y, 88, 1.25, 0.42, 0.08, 1.85 * f * nightBoost, 0, 0, -2, -1, 18);
      }
    }
    if (G.depot && G.depot.dead) {
      const f = 0.8 + 0.2 * Math.sin(t * 11);
      addLightInternal(G.depot.x, G.depot.y, 125, 1.25, 0.4, 0.08, 2.0 * f * nightBoost, 0, 0, -2, -1, 24);
    }

    // 4. Nuke silos & active missiles
    if (G.nukes) {
      for (let i = 0; i < G.nukes.length; i++) {
        const n = G.nukes[i];
        addLightInternal(n.x, n.y, 110, 1.3, 0.22, 0.12, 1.5 * nightBoost, 0, 0, -2, -1, 20);
      }
    }
    if (G.sams) {
      for (let i = 0; i < G.sams.length && i < 6; i++) {
        const m = G.sams[i];
        addLightInternal(m.x, m.y, 44, 1.3, 0.65, 0.2, 1.4 * nightBoost, 0, 0, -2, -1, 22);
      }
    }

    // 5. Boss wind-up / special glow (reads FORT_V2.anim if loaded!)
    for (let i = 0; i < G.enemies.length && lightCount < MAX_LIGHTS - 14; i++) {
      const e = G.enemies[i];
      if (e.dead) continue;
      if (e.tb || e.boss) {
        const anim = e._anim;
        const windup = anim && anim.windup > 0 ? anim.windup : 0;
        if (windup > 0.05 || lamp > 0.1) {
          addLightInternal(e.x, e.y, 90 + windup * 60, 1.2, 0.35 + windup * 0.4, 0.15, (0.65 * lamp + 2.2 * windup) * nightBoost, 0, 0, -2, -1, 22);
        }
      }
    }

    // 6. Night / Dusk Fort Lights, Sweeping Searchlights, Vehicle Headlights & Soft Crate Puddles
    if (lamp > 0.02) {
      // Natural warm tungsten fort courtyard lamps (never blows out floor planks)
      addLightInternal(0, 0, ph * 1.65 + 48, 1.05, 0.82, 0.52, 0.52 * lamp, 0, 0, -2, -1, 34);
      if (wlv) {
        for (let i = 0; i < 4; i++) {
          const sx = (i & 1) ? 1 : -1, sy = (i & 2) ? 1 : -1;
          addLightInternal(sx * ph * 0.68, sy * ph * 0.68, ph * 0.85 + 24, 1.05, 0.80, 0.50, 0.36 * lamp, 0, 0, -2, -1, 26);
        }
      }
      if (G.depot && !G.depot.dead) {
        addLightInternal(G.depot.x, G.depot.y, 105, 1.04, 0.82, 0.54, 0.48 * lamp, 0, 0, -2, -1, 26);
      }

      // 4 Sweeping Fort Corner Searchlights (crisp, natural directional beams)
      const beams = (typeof global.dnBeams === 'function' && DN) ? global.dnBeams(DN.beams) : [];
      for (let i = 0; i < beams.length; i++) {
        const b = beams[i];
        const ox = b[0], oy = b[1], ang = b[2], len = b[3];
        const dx = Math.cos(ang), dy = Math.sin(ang);
        addLightInternal(ox, oy, len * 1.12, 0.90, 0.94, 1.04, 1.35 * lamp, dx, dy, 0.915, 0.975, 28);
        // Subtle ground bounce pool at searchlight terminus
        addLightInternal(ox + dx * len * 0.88, oy + dy * len * 0.88, len * 0.25, 0.88, 0.92, 1.02, 0.55 * lamp, 0, 0, -2, -1, 16);
      }

      // Vehicle headlight spot cones (enemy armor + friendly trucks/APCs/tanks)
      const rigs = typeof global.dnRigs === 'function' ? global.dnRigs() : [];
      for (let i = 0; i < rigs.length && lightCount < MAX_LIGHTS - 4; i++) {
        const rg = rigs[i];
        const vx = rg[0], vy = rg[1], a = rg[2], fr = rg[3], tint = rg[5], bl = rg[6];
        const dx = Math.cos(a), dy = Math.sin(a);
        parseRgbCsv(tint, _tmpCol);
        addLightInternal(vx + dx * fr, vy + dy * fr, bl * 1.2, _tmpCol[0], _tmpCol[1], _tmpCol[2], 1.18 * lamp, dx, dy, 0.76, 0.92, 14);
      }

      // Helicopter nose spotlights
      for (let i = 0; i < G.units.length && lightCount < MAX_LIGHTS - 2; i++) {
        const u = G.units[i];
        if (u.k === 'heli') {
          const a = u.gun != null ? u.gun : u.ang;
          addLightInternal(u.x + Math.cos(a) * 44, u.y + Math.sin(a) * 44, 58, 0.82, 0.92, 1.05, 0.85 * lamp, 0, 0, -2, -1, 22);
        }
      }

      // Soft local supply crate ground puddle (muted color, zero blinding glare!)
      for (let i = 0; i < G.crates.length && lightCount < MAX_LIGHTS; i++) {
        const c = G.crates[i];
        const pulse = 0.72 + 0.28 * Math.sin(t * 4.5 + c.x);
        let cr = 0.72, cg = 0.62, cb = 0.32;
        if (c.k === 'ammo') { cr = 0.72; cg = 0.30; cb = 0.22; }
        else if (c.k === 'fix') { cr = 0.26; cg = 0.68; cb = 0.34; }
        else if (c.k === 'intel') { cr = 0.28; cg = 0.52; cb = 0.72; }
        else if (c.k === 'strike') { cr = 0.72; cg = 0.44; cb = 0.20; }
        addLightInternal(c.x, c.y, 26, cr, cg, cb, 0.28 * lamp * pulse, 0, 0, -2, -1, 10);
      }
    }

    // Upload packed std140 LightBlock UBO (96 lights + 8x4 tile bitmasks) in a single GPU call
    gl.bindBuffer(gl.UNIFORM_BUFFER, lightUBO);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, lightBuf);
  }

  // ==================== AAA GPU COMBAT & GUNFIRE SPECTACLE PASS ====================
  function renderAAAFx(api, G, DN, V) {
    const t = G.time || 0;
    const h = G.hx;
    const s = curCamScale;
    const vw = curResW * 0.5 / Math.max(s, 1e-4) + 60;
    const vh = curResH * 0.5 / Math.max(s, 1e-4) + 60;
    const heavyLoad = (G.enemies.length > 75 || G.smoke.length > 90);

    // 1. Volumetric lit smoke plumes (4 shared neutral noise sprites tinted via vertex color -> ZERO multi-color canvas bloat!)
    setMaterial(MAT_FX, 0.25, 0, false);
    if (typeof global.smokeSpr === 'function') {
      const smokeStep = G.smoke.length > 120 ? 2 : 1;
      for (let i = 0; i < G.smoke.length; i += smokeStep) {
        const sm = G.smoke[i];
        if (sm.d > 0) continue;
        const k = sm.life / sm.max;
        const al = sm.a * 1.25 * k * Math.min(1, (1 - k) * 8);
        if (al < 0.01) continue;
        const r = sm.r * 1.42;
        if (Math.abs(sm.x - curCamX) - r > vw || Math.abs(sm.y - curCamY) - r > vh) continue;
        const spr = global.smokeSpr('220,220,220', (sm.v || 0) & 3);
        const col = (sm.col && sm.col.indexOf(',') > 0)
          ? parseRgbCsvObj(sm.col, FALLBACK_SMOKE_COL)
          : (parseColor(sm.col) || FALLBACK_SMOKE_COL);
        const co = Math.cos(sm.rot || 0) * s, si = Math.sin(sm.rot || 0) * s;
        submitSprite(spr, co, si, -si, co, curCamOffX + sm.x * s, curCamOffY + sm.y * s,
          -r, -r, r * 2, r * 2, packRGBA(col, Math.min(1, al)), BLEND_PBR, MAT_FX, 0.35, 0);
      }
    }

    // 2. Ballistic debris & spinning metallic brass shell casings with 2.5D altitude shadows
    if (h) {
      const aqLv = (api.AQ && api.AQ.lv) | 0;
      if (aqLv < 2 && !heavyLoad && (h.deb.length + h.cas.length) <= 140) {
        // Altitude-offset shadows
        for (let i = 0; i < h.deb.length; i++) {
          const p = h.deb[i];
          const a = Math.min(1, p.life / 0.8) * 0.32;
          const co = Math.cos(p.rot) * s, si = Math.sin(p.rot) * s;
          pushInst(co, si, -si, co, curCamOffX + (p.x + p.z * 0.5 + 0.6) * s, curCamOffY + (p.y + p.z * 0.6 + 0.8) * s,
            -p.sz, -p.sz * 0.6, p.sz * 2, p.sz * 1.2, 0, 0, 0, 0, packRGBA4(0, 0, 0, a), MODE_RECT, BLEND_SHADOW, MAT_FX, 0, 0, 0, 0, 0);
        }
        for (let i = 0; i < h.cas.length; i++) {
          const p = h.cas[i];
          const a = Math.min(1, p.life / 0.6) * 0.28;
          const co = Math.cos(p.rot) * s, si = Math.sin(p.rot) * s;
          pushInst(co, si, -si, co, curCamOffX + (p.x + p.z * 0.5 + 0.4) * s, curCamOffY + (p.y + p.z * 0.6 + 0.5) * s,
            -1.2, -0.5, 2.4, 1.0, 0, 0, 0, 0, packRGBA4(0, 0, 0, a), MODE_RECT, BLEND_SHADOW, MAT_FX, 0, 0, 0, 0, 0);
        }
      }
      // Solid debris chunks + glowing hot fragments
      for (let i = 0; i < h.deb.length; i++) {
        const p = h.deb[i];
        const a = Math.min(1, p.life / 0.8);
        const scz = (1 + p.z / 60) * s;
        const co = Math.cos(p.rot) * scz, si = Math.sin(p.rot) * scz;
        const col = parseColor(p.c) || FALLBACK_DEBRIS_COL;
        pushInst(co, si, -si, co, curCamOffX + p.x * s, curCamOffY + p.y * s,
          -p.sz, -p.sz * 0.6, p.sz * 2, p.sz * 1.2, 0, 0, 0, 0, packRGBA(col, a), MODE_RECT, BLEND_PBR, MAT_METAL, 0, p.z * 0.02, 0, 0, 0);
        if (p.hot) {
          const heat = 1 - (p.max - p.life) / 1.6;
          if (heat > 0) {
            submitParticle(p.x, p.y, p.sz * (3.2 + p.z / 28), 0, packRGBA4(255, 145, 52, heat * 0.85), 'glow', 0, 0, 1.4);
          }
        }
      }
      // Spinning ejected brass shell casings with specular metallic glint!
      for (let i = 0; i < h.cas.length; i++) {
        const p = h.cas[i];
        const a = Math.min(1, p.life / 0.6);
        const scz = (1 + p.z / 38) * s;
        const co = Math.cos(p.rot) * scz, si = Math.sin(p.rot) * scz;
        const glint = 0.5 + 0.5 * Math.sin(p.rot * 2.0);
        const r = Math.round(196 + glint * 59), g = Math.round(145 + glint * 78), b = Math.round(48 + glint * 95);
        pushInst(co, si, -si, co, curCamOffX + p.x * s, curCamOffY + p.y * s,
          -1.25, -0.52, 2.5, 1.04, 0, 0, 0, 0, packRGBA4(r, g, b, a), MODE_RECT, BLEND_PBR, MAT_METAL, 0.35 + glint * 0.8, p.z * 0.025, 0, 0, 0);
      }
    }

    // 3. Regular non-glow particles & HDR glowing sparks + curling embers
    for (let i = 0; i < G.parts.length; i++) {
      const p = G.parts[i];
      if (p.glow) {
        const k = Math.max(0, p.life / (p.max || 0.5));
        const col = parseColor(p.c);
        if (!col) continue;
        submitRibbon(p.x - p.vx * 0.045, p.y - p.vy * 0.045, p.x, p.y, Math.max(1.1, p.sz * 1.4), packRGBA(col, Math.min(1, k * 1.5)), 1.6, 0);
      } else {
        const a = Math.min(1, p.life / ((p.max || 1) * 0.4));
        const col = parseColor(p.c);
        if (!col) continue;
        const rot = p.rot !== undefined ? p.rot : 0;
        const co = Math.cos(rot) * s, si = Math.sin(rot) * s;
        pushInst(co, si, -si, co, curCamOffX + p.x * s, curCamOffY + p.y * s,
          -p.sz, -p.sz * 0.5, p.sz * 2, p.sz, 0, 0, 0, 0, packRGBA(col, a), MODE_RECT, BLEND_PBR, MAT_UNIT, 0, 0.1, 0, 0, 0);
      }
    }

    if (h && h.emb) {
      for (let i = 0; i < h.emb.length; i++) {
        const p = h.emb[i];
        const a = Math.min(1, p.life * 2.5 / p.max) * (0.65 + 0.35 * Math.sin(p.life * 47 + p.x));
        const col = parseColor(p.c) || FALLBACK_EMBER_COL;
        submitRibbon(p.x - p.vx * 0.052, p.y - p.vy * 0.052, p.x, p.y, Math.max(1.2, p.sz * 1.6), packRGBA(col, a), 1.8, 0);
        submitParticle(p.x, p.y, p.sz * 3.8, 0, packRGBA4(255, 148, 52, a * 0.42), 'glow', 0, 0, 1.0);
      }
    }

    // 4. Heat-glowing gun barrels & rapid-fire muzzle thermal shimmer
    for (let i = 0; i < G.units.length; i++) {
      const u = G.units[i];
      const dtFl = t - (u.fl || -9);
      if (dtFl >= 0 && dtFl < 0.35) {
        const heat = (1 - dtFl / 0.35);
        const ang = u.tur != null ? u.tur : (u.gun != null ? u.gun : u.ang || 0);
        const reach = u.k === 'tank' ? 18 : u.k === 'tesla' ? 15 : u.k === 'apc' ? 12 : 11;
        const bx = u.x + Math.cos(ang) * reach, by = u.y + Math.sin(ang) * reach;
        submitParticle(bx, by, 5.5 + heat * 4, 0, packRGBA4(255, 130, 38, heat * 0.55), 'glow', 0, 0, 1.4);
      }
    }
    if (G.gun && G.gun.recoil > 0.08) {
      const g = G.gun, bx = g.x + Math.cos(g.ang) * 20, by = g.y + Math.sin(g.ang) * 20;
      submitParticle(bx, by, 12 * g.recoil + 5, 0, packRGBA4(255, 155, 58, g.recoil * 0.75), 'glow', 0, 0, 1.8);
    }

    // 5. Corkscrew missile smoke ribbons & thruster flares
    if (G.sams) {
      for (let i = 0; i < G.sams.length; i++) {
        const m = G.sams[i];
        const ang = m.ang || Math.atan2(m.vy || 0, m.vx || 1);
        const bx = m.x - Math.cos(ang) * 16, by = m.y - Math.sin(ang) * 16;
        const wob = Math.sin(t * 28 + i * 3.1) * 2.2;
        const px = -Math.sin(ang) * wob, py = Math.cos(ang) * wob;
        submitRibbon(bx + px, by + py, m.x, m.y, 4.5, packRGBA4(220, 215, 205, 0.55), 0.2, 1);
        submitParticle(m.x - Math.cos(ang) * 4, m.y - Math.sin(ang) * 4, 7, 0, packRGBA4(255, 195, 95, 0.9), 'glow', 0, 0, 2.2);
      }
    }
    if (G.missiles) {
      for (let i = 0; i < G.missiles.length; i++) {
        const m = G.missiles[i];
        const ang = Math.atan2(m.vy || 0, m.vx || 1);
        submitRibbon(m.x - Math.cos(ang) * 20, m.y - Math.sin(ang) * 20, m.x, m.y, 5.2, packRGBA4(215, 210, 200, 0.5), 0.2, 1);
        submitParticle(m.x - Math.cos(ang) * 5, m.y - Math.sin(ang) * 5, 8.5, 0, packRGBA4(255, 175, 70, 0.92), 'glow', 0, 0, 2.4);
      }
    }

    // 6. Main G.fx: Motion-blurred HDR Tracer Ribbons, Multi-Stage Volumetric Fireballs, Muzzle Stars, Shock Rings & Bolts
    for (let i = 0; i < G.fx.length; i++) {
      const f = G.fx[i];
      const k = Math.max(0, f.life / (f.max || 0.1));
      const age = 1 - k;

      if (f.k === 'tracer') {
        const dx = f.x2 - f.x, dy = f.y2 - f.y, len = Math.hypot(dx, dy);
        if (len < 1) continue;
        const hp = Math.min(1, 0.45 + age * 1.2);
        const hx2 = f.x + dx * hp, hy2 = f.y + dy * hp;
        const tl = Math.min(len * hp, Math.max(18, Math.min(130, len * 0.58)));
        const tx0 = hx2 - (dx / len) * tl, ty0 = hy2 - (dy / len) * tl;
        const col = parseColor(f.c) || FALLBACK_TRACER_COL;
        const w = (f.w || 1.2) * 2.5;
        submitRibbon(tx0, ty0, hx2, hy2, w, packRGBA(col, Math.min(1, k * 1.6)), 1.9, 0);
      } else if (f.k === 'hfire' || f.k === 'fire' || f.k === 'boom') {
        const ease = 1 - (1 - age) * (1 - age) * (1 - age);
        const rr = f.r * (0.42 + 0.78 * ease) * (f.k === 'boom' ? 0.85 : 1.0);
        const rot = (f.rot || 0) + age * (f.sp || 1.2);
        submitParticle(f.x, f.y, rr, rot, packRGBA4(255, 212, 130, Math.min(1, k * 1.35)), 'fireball', age, (f.v || 0) + (f.x * 0.013), 1.15);
        // Tight initial detonation core flash (fades fast so orange/red fireball & smoke pop cleanly)
        if (age < 0.22) {
          const fc = (1 - age / 0.22);
          submitParticle(f.x, f.y, rr * (0.36 + age * 0.45), 0, packRGBA4(255, 240, 198, fc * fc * 0.65), 'glow', 0, 0, 1.3);
        }
      } else if (f.k === 'flash') {
        const col = parseRgbCsvObj(f.c, FALLBACK_FLASH_COL);
        const fk = k * k * k;
        submitParticle(f.x, f.y, f.r * (0.38 + 0.35 * age), 0, packRGBA(col, Math.min(0.75, fk * 1.05)), 'glow', 0, 0, 1.15);
        submitParticle(f.x, f.y, f.r * 0.24, 0, packRGBA4(255, 252, 240, fk * 0.85), 'glow', 0, 0, 1.4);
      } else if (f.k === 'mf') {
        if (typeof global.flashSpr === 'function') {
          const spr = global.flashSpr(f.v || 0);
          const scM = (f.s || 0.14) * (1.1 - 0.25 * age) * s;
          const co = Math.cos(f.a || 0) * scM, si = Math.sin(f.a || 0) * scM;
          submitSprite(spr, co, si, -si, co, curCamOffX + f.x * s, curCamOffY + f.y * s,
            -14, -24, 96, 48, packRGBA4(255, 240, 200, Math.min(1, k * 2.0)), BLEND_ADD, MAT_FX, 0.2, 1.8);
        }
        submitParticle(f.x, f.y, 7.5 * (1 - 0.3 * age), 0, packRGBA4(255, 205, 115, k * 0.5), 'glow', 0, 0, 1.1);
      } else if (f.k === 'ring') {
        const col = parseRgbCsvObj(f.c, FALLBACK_RING_COL);
        const rr = f.r * (0.18 + 0.82 * Math.sqrt(age));
        // Subtle crisp expanding shockwave edge
        submitParticle(f.x, f.y, rr, 0, packRGBA(col, k * 0.28), 'ring', Math.max(0.45, (f.w || 1.2) * k * 0.32), 0, 0.15);
      } else if (f.k === 'dust') {
        if (typeof global.dustRing === 'function') {
          const r = f.r * (0.3 + 0.7 * Math.sqrt(age));
          // Earthy non-blooming blast dust wave (darkened at night, never blows out white)
          const dk = Math.round(120 * (1 - 0.55 * curNightK));
          submitSprite(global.dustRing(), s, 0, 0, s, curCamOffX + f.x * s, curCamOffY + f.y * s,
            -r, -r, r * 2, r * 2, packRGBA4(dk, Math.round(dk * 0.86), Math.round(dk * 0.65), k * 0.24), BLEND_UNLIT, MAT_TERRAIN, 0.05, 0);
        }
      } else if (f.k === 'bolt' && f.pts && f.pts.length > 1) {
        for (let j = 1; j < f.pts.length; j++) {
          const p0 = f.pts[j - 1], p1 = f.pts[j];
          submitRibbon(p0[0], p0[1], p1[0], p1[1], 7.5, packRGBA4(120, 200, 255, k * 0.85), 3.0, 0);
          submitRibbon(p0[0], p0[1], p1[0], p1[1], 2.2, packRGBA4(255, 255, 255, k), 3.5, 0);
        }
      }
    }

    // 7. Research signature FX (beams, arcs, cones, drones) through WREC
    setMaterial(MAT_FX, 0.3, 1.8, false);
    if (typeof global.drawSigFx === 'function') global.drawSigFx();
    if (typeof global.drawPlumes === 'function') global.drawPlumes();
    if (typeof global.drawArtyShells === 'function') global.drawArtyShells();
    if (typeof global.drawNades === 'function') global.drawNades();
    if (typeof global.drawEShots === 'function') global.drawEShots();
    if (typeof global.drawMslGlow === 'function') global.drawMslGlow();
    // Clean, non-blinding AAA supply crate locator rings & pinpoint corner LEDs (replaces old 4-way additive drawCrateBeacons!)
    renderAAACrateBeacons(G, DN);

    // 8. Subtle atmospheric glow halos for G.lights (real illumination comes from the tile-culled 96-light PBR UBO!)
    if (G.lights && G.lights.length) {
      const la = 0.11 * (1 + 0.18 * curNightK);
      for (let i = 0; i < G.lights.length; i++) {
        const l = G.lights[i];
        const col = parseRgbCsvObj(l.c, FALLBACK_FLASH_COL);
        const kk = l.life / (l.max || 0.1);
        submitParticle(l.x, l.y, l.r * 0.42, 0, packRGBA(col, la * kk * kk), 'glow', 0, 0, 0.2);
      }
    }
  }

  // Tasteful tactical locator ring (BLEND_UNLIT, zero blinding bloom!) + 2 tiny pinpoint LEDs per supply crate
  function renderAAACrateBeacons(G, DN) {
    if (!G || !G.crates || !G.crates.length) return;
    const s = curCamScale;
    const t = curTime;
    const ringW = Math.max(0.7, 1.05 / Math.max(0.35, s / Math.max(1, (V2.api && V2.api.dpr) || 1)));
    for (let i = 0; i < G.crates.length; i++) {
      const c = G.crates[i];
      if (!c) continue;
      // Skip crates still high in parachute descent if z > 8
      const cz = c.z || 0;
      const pulse = 0.5 + 0.5 * Math.sin(t * 4.2 + c.x * 0.07);
      let r = 235, g = 196, b = 88; // cash (warm amber-gold)
      if (c.k === 'ammo') { r = 236; g = 104; b = 84; }
      else if (c.k === 'fix') { r = 96; g = 216; b = 122; }
      else if (c.k === 'intel') { r = 98; g = 180; b = 238; }
      else if (c.k === 'strike') { r = 242; g = 142; b = 72; }

      const px = curCamOffX + c.x * s;
      const py = curCamOffY + (c.y - cz) * s;
      // Crisp non-additive pulsing locator ring around landed crate
      const ringR = 13.5 + pulse * 3.5;
      const ringAlpha = (0.14 + 0.10 * pulse) * (cz > 12 ? 0.45 : 1.0);
      pushInst(
        s, 0, 0, s, px, py,
        -ringR - ringW, -ringR - ringW, 2 * (ringR + ringW), 2 * (ringR + ringW),
        ringR, ringW, 0, 0,
        packRGBA4(r, g, b, ringAlpha), MODE_RING, BLEND_UNLIT, MAT_FX, 0.0, 0.16, 0, 0, 0
      );
      // 2 tiny crisp pinpoint LED indicator dots on opposite crate housing corners
      const ledAlpha = 0.72 + 0.24 * pulse;
      const ledCol = packRGBA4(r, g, b, ledAlpha);
      const ledR = 1.45;
      pushInst(s, 0, 0, s, px - 5.2 * s, py - 4.2 * s, -ledR, -ledR, ledR * 2, ledR * 2, 0, 0, 0, 0, ledCol, MODE_ELLIPSE, BLEND_UNLIT, MAT_FX, 0.18, 0.18, 0, 0, 0);
      pushInst(s, 0, 0, s, px + 5.2 * s, py + 4.2 * s, -ledR, -ledR, ledR * 2, ledR * 2, 0, 0, 0, 0, ledCol, MODE_ELLIPSE, BLEND_UNLIT, MAT_FX, 0.18, 0.18, 0, 0, 0);
    }
  }

  // ==================== VOLUMETRIC NIGHT SHAFTS & LAMP HEADS ====================
  function renderVolumetricNight(api, G, DN, V) {
    const lamp = curLamp;
    if (lamp < 0.02) return;
    const s = curCamScale;
    const t = G.time || 0;

    // 1. 4 Sweeping Fort Searchlight Volumetric Dust Shafts (natural restrained optical cone)
    const beams = (DN && DN.beams) ? DN.beams : [];
    for (let i = 0; i < beams.length; i++) {
      const b = beams[i];
      const ox = b[0], oy = b[1], ang = b[2], len = b[3];
      const co = Math.cos(ang) * s, si = Math.sin(ang) * s;
      const hw = len * 0.14;
      pushInst(co, si, -si, co, curCamOffX + ox * s, curCamOffY + oy * s,
        0, -hw, len, hw * 2, 0, 0, 1, 1,
        packRGBA4(212, 226, 246, 0.15 * lamp), MODE_VOLCONE, BLEND_ADD, MAT_FX, 0.32, 0.4, 1.0, 0, 0);
      // Natural lamp housing flare at tower corner
      submitParticle(ox, oy, 7.2, 0, packRGBA4(240, 246, 255, 0.48 * lamp), 'glow', 0, 0, 0.7);
    }

    // 2. Vehicle Headlight Volumetric Cones + Crisp Head/Tail Lamp Cores
    const rigs = typeof global.dnRigs === 'function' ? global.dnRigs() : [];
    for (let i = 0; i < rigs.length; i++) {
      const rg = rigs[i];
      const vx = rg[0], vy = rg[1], a = rg[2], fr = rg[3], hw0 = rg[4], tint = rg[5], bl = rg[6], rr = rg[7];
      const far = 1 - sstep(V * 1.05, V * 1.42, Math.hypot(vx, vy));
      if (far <= 0.01) continue;
      const co = Math.cos(a), si = Math.sin(a);
      const fx = vx + co * fr, fy = vy + si * fr;
      const col = parseRgbCsvObj(tint, FALLBACK_RIG_COL);
      const halfW = bl * 0.28;
      pushInst(co * s, si * s, -si * s, co * s, curCamOffX + fx * s, curCamOffY + fy * s,
        0, -halfW, bl, halfW * 2, 0, 0, 1, 1,
        packRGBA(col, 0.13 * lamp * far), MODE_VOLCONE, BLEND_ADD, MAT_FX, 0.25, 0.15, 0.0, 0, 0);
      // Twin headlight + taillight cores (zero array literal allocation)
      for (let sd = -1; sd <= 1; sd += 2) {
        const hx = vx + co * fr - si * hw0 * sd, hy = vy + si * fr + co * hw0 * sd;
        const tx = vx + co * rr - si * hw0 * sd, ty = vy + si * rr + co * hw0 * sd;
        submitParticle(hx, hy, 3.2, 0, packRGBA(col, 0.56 * lamp * far), 'glow', 0, 0, 0.65);
        submitParticle(tx, ty, 2.5, 0, packRGBA4(245, 58, 46, 0.56 * lamp * far), 'glow', 0, 0, 0.75);
      }
    }

    // 3. Aircraft Red/Green Wingtip Nav Lights & White Anti-Collision Strobes
    const navs = typeof global.dnNav === 'function' ? global.dnNav() : [];
    for (let i = 0; i < navs.length; i++) {
      const nv = navs[i];
      const jx = nv[0], jy = nv[1], a = nv[2], span = nv[3], nose = nv[4];
      const co = Math.cos(a), si = Math.sin(a);
      submitParticle(jx + si * span, jy - co * span, 5.2, 0, packRGBA4(255, 62, 50, 0.9 * lamp), 'glow', 0, 0, 2.0);
      submitParticle(jx - si * span, jy + co * span, 5.2, 0, packRGBA4(68, 255, 118, 0.9 * lamp), 'glow', 0, 0, 2.0);
      if ((t * 0.83 + Math.abs(jx) * 0.001) % 1 < 0.08) {
        submitParticle(jx - co * nose * 0.8, jy - si * nose * 0.8, 7.5, 0, packRGBA4(255, 255, 255, lamp), 'glow', 0, 0, 3.2);
      }
    }

    // 4. Fireflies drifting inside the moonlit perimeter
    const ph = api.fortHalf ? api.fortHalf() + (api.wallThick ? api.wallThick() : 0) + 20 : 60;
    const rr = Math.max(ph + 20, curSightRad * 0.9);
    for (let i = 0; i < 28; i++) {
      const u = Math.abs(Math.sin(i * 12.9898 + 7 * 78.233) * 43758.5453) % 1;
      const v = Math.abs(Math.sin(i * 12.9898 + 9 * 78.233) * 43758.5453) % 1;
      const a = u * Math.PI * 2 + Math.sin(t * 0.13 + i) * 0.2;
      const d = ph + (rr - ph) * Math.sqrt(v);
      const b = Math.sin(t * (1.1 + u) + i * 7);
      if (b < 0.18) continue;
      const fx = Math.cos(a) * d + Math.sin(t * 0.7 + i * 3) * 6;
      const fy = Math.sin(a) * d + Math.cos(t * 0.53 + i * 5) * 6;
      submitParticle(fx, fy, 3.2, 0, packRGBA4(206, 255, 126, lamp * b * 0.85), 'glow', 0, 0, 1.5);
    }
  }

  // ==================== GPU ATMOSPHERIC FOG + NATIVE SANDSTORM / BLIZZARD PASS ====================
  const DEFAULT_STORM_PAL = ['210,165,98', '205,160,92', '186,142,82', '240,210,150'];
  const FALLBACK_STORM_STREAK = { r: 240, g: 210, b: 150, u: 0x96d2f0, a: 1 };
  const _stormC0 = [0.65, 0.40, 0.14];
  const _stormC1 = [0.62, 0.37, 0.12];
  const _stormC2 = [0.51, 0.29, 0.09];
  // Precomputed deterministic wind streak seeds (zero per-frame allocations)
  const STORM_STREAK_N = 120;
  const _stormU = new Float32Array(STORM_STREAK_N);
  const _stormV = new Float32Array(STORM_STREAK_N);
  for (let i = 0; i < STORM_STREAK_N; i++) {
    _stormU[i] = Math.abs(Math.sin(i * 12.9898 + 78.233) * 43758.5453) % 1;
    _stormV[i] = Math.abs(Math.sin(i * 39.3468 + 11.135) * 24634.6345) % 1;
  }

  function getStormPalette(api) {
    const lk = (api && typeof api.tLook === 'function') ? api.tLook() : (typeof global.tLook === 'function' ? global.tLook() : null);
    if (lk && lk.storm && lk.storm.length >= 4) return lk.storm;
    if (Array.isArray(global.STORM_DUST) && global.STORM_DUST.length >= 4) return global.STORM_DUST;
    return DEFAULT_STORM_PAL;
  }

  function renderGPUFog(api, G) {
    flushInst();
    const g = gl;
    const fogK = G.fogK || 0;
    const sp = getStormPalette(api);
    parseRgbCsv(sp[0], _stormC0);
    parseRgbCsv(sp[1], _stormC1);
    parseRgbCsv(sp[2], _stormC2);

    g.useProgram(pFog.p);
    g.uniform2f(pFog.u.uRes, curResW, curResH);
    g.uniform2f(pFog.u.uCamOff, curCamOffX, curCamOffY);
    g.uniform1f(pFog.u.uCamScale, curCamScale);
    g.uniform1f(pFog.u.uVision, curVisionRad);
    g.uniform1f(pFog.u.uNightK, curNightK);
    g.uniform1f(pFog.u.uLamp, curLamp);
    g.uniform1f(pFog.u.uTime, curTime);
    g.uniform1f(pFog.u.uFogK, fogK);
    g.uniform1f(pFog.u.uStormIn, curSightRad * 0.80);
    g.uniform1f(pFog.u.uStormEdge, curSightRad * 1.03);
    g.uniform3f(pFog.u.uStormCol0, _stormC0[0], _stormC0[1], _stormC0[2]);
    g.uniform3f(pFog.u.uStormCol1, _stormC1[0], _stormC1[1], _stormC1[2]);
    g.uniform3f(pFog.u.uStormCol2, _stormC2[0], _stormC2[1], _stormC2[2]);
    g.uniform3f(pFog.u.uSunCol, curSunCol[0], curSunCol[1], curSunCol[2]);
    g.uniform3f(pFog.u.uAmbCol, curAmbCol[0], curAmbCol[1], curAmbCol[2]);
    g.uniform3f(pFog.u.uHazeCol, curHazeCol[0], curHazeCol[1], curHazeCol[2]);
    g.uniform1f(pFog.u.uHazeStr, curHazeStr);
    g.uniform1f(pFog.u.uHdrScale, hdrFloat ? 1.0 : 0.5);

    g.bindVertexArray(fsVAO);
    g.drawArrays(g.TRIANGLES, 0, 3);
    frDraws++;
  }

  // GPU-instanced blowing sand / snow wind streaks (zero compound arcs, zero gradients, pan-accurate!)
  function renderStormStreaks(api, G, sc) {
    const k = G.fogK || 0;
    if (!(k > 0.005)) return;
    const sp = getStormPalette(api);
    const col = parseRgbCsvObj(sp[3], FALLBACK_STORM_STREAK);
    const nightMul = 0.45 + 0.55 * (1.0 - curNightK);
    const r = Math.round(col.r * nightMul);
    const g = Math.round(col.g * nightMul);
    const b = Math.round(col.b * nightMul);
    const rgba = packRGBA4(r, g, b, Math.min(0.42, 0.30 * k));
    const s = curCamScale;
    // Tile cleanly across the visible viewport centered on camera pan (curCamX, curCamY)
    const halfW = curResW * 0.5 / Math.max(s, 1e-4) + 50;
    const halfH = curResH * 0.5 / Math.max(s, 1e-4) + 50;
    const spanW = halfW * 2;
    const spanH = halfH * 2;
    const hw = Math.max(0.45, 0.65 / Math.max(0.2, sc || 1));
    // Wind direction (-1, +0.43) normalized
    const invLen = 1 / Math.hypot(1, 0.43);
    const ux = -invLen, uy = 0.43 * invLen;
    const ma = s * ux, mb = s * uy, mc = -s * uy, md = s * ux;
    const t = curTime;
    for (let i = 0; i < STORM_STREAK_N; i++) {
      const u = _stormU[i];
      const v = _stormV[i];
      const spd = 150 + u * 150;
      const len = 12 + v * 30;
      // Seamless world-locked wrap into [curCamX - halfW, curCamX + halfW]
      const rawX = u * spanW + t * spd - (curCamX - halfW);
      const rawY = v * spanH - t * spd * 0.43 - (curCamY - halfH);
      const wx = ((rawX % spanW) + spanW) % spanW + (curCamX - halfW);
      const wy = ((rawY % spanH) + spanH) % spanH + (curCamY - halfH);
      pushInst(
        ma, mb, mc, md,
        curCamOffX + wx * s, curCamOffY + wy * s,
        -hw, -hw, len + 2 * hw, 2 * hw,
        len * 0.5, hw, 0, 0,
        rgba, MODE_CAPSULE, BLEND_UNLIT, MAT_FX, 0, 0.6, 0, 0, 0
      );
    }
  }

  // ==================== POST-PROCESSING (BLOOM + DISTORTION + CAS + ACES) ====================
  function collectDistortions(G) {
    waveCount = 0;
    heatCount = 0;
    const invW = 1 / Math.max(curResW, 1);
    const invH = 1 / Math.max(curResH, 1);

    const pushWave = (wx, wy, radW, str) => {
      if (waveCount >= MAX_WAVES) return;
      const px = curCamOffX + wx * curCamScale;
      const py = curCamOffY + wy * curCamScale;
      const uvx = px * invW;
      const uvy = 1.0 - py * invH;
      const ruv = (radW * curCamScale) * invH;
      if (ruv < 0.004) return;
      const o = waveCount++ * 4;
      waveData[o] = uvx; waveData[o + 1] = uvy; waveData[o + 2] = ruv; waveData[o + 3] = str;
    };

    if (G.hx && G.hx.waves) {
      for (let i = 0; i < G.hx.waves.length; i++) {
        const w = G.hx.waves[i];
        const t = 1 - w.life / (w.max || 0.6);
        const r = w.R * (1 - (1 - t) * (1 - t));
        pushWave(w.x, w.y, r, 0.0042 * (1 - t));
      }
    }
    for (let i = 0; i < customWaveCount; i++) {
      const o = i * 4;
      pushWave(customWaveBuf[o], customWaveBuf[o + 1], customWaveBuf[o + 2], customWaveBuf[o + 3]);
    }
    customWaveCount = 0;

    for (let i = waveCount; i < MAX_WAVES; i++) {
      const o = i * 4;
      waveData[o] = waveData[o + 1] = waveData[o + 2] = waveData[o + 3] = 0;
    }

    // Zero-alloc fixed top-4 hottest fire / burning wreck insertion
    let hFound = 0;
    const considerHeat = (hx, hy, hr, hk) => {
      if (hFound < MAX_HEAT) {
        let pos = hFound++;
        while (pos > 0 && _heatTopR[pos - 1] < hr) {
          _heatTopX[pos] = _heatTopX[pos - 1];
          _heatTopY[pos] = _heatTopY[pos - 1];
          _heatTopR[pos] = _heatTopR[pos - 1];
          _heatTopK[pos] = _heatTopK[pos - 1];
          pos--;
        }
        _heatTopX[pos] = hx; _heatTopY[pos] = hy; _heatTopR[pos] = hr; _heatTopK[pos] = hk;
      } else if (hr > _heatTopR[MAX_HEAT - 1]) {
        let pos = MAX_HEAT - 1;
        while (pos > 0 && _heatTopR[pos - 1] < hr) {
          _heatTopX[pos] = _heatTopX[pos - 1];
          _heatTopY[pos] = _heatTopY[pos - 1];
          _heatTopR[pos] = _heatTopR[pos - 1];
          _heatTopK[pos] = _heatTopK[pos - 1];
          pos--;
        }
        _heatTopX[pos] = hx; _heatTopY[pos] = hy; _heatTopR[pos] = hr; _heatTopK[pos] = hk;
      }
    };

    for (let i = 0; i < G.fx.length; i++) {
      const f = G.fx[i];
      if ((f.k === 'hfire' || f.k === 'fire') && f.r >= 14 && f.life / (f.max || 1) > 0.2) {
        considerHeat(f.x, f.y, f.r, f.life / f.max);
      }
    }
    if (G.hx && G.hx.emit) {
      for (let i = 0; i < G.hx.emit.length; i++) {
        const e = G.hx.emit[i];
        considerHeat(e.x, e.y, 24, Math.min(1, e.life / 4));
      }
    }
    for (let i = 0; i < hFound; i++) {
      const px = curCamOffX + _heatTopX[i] * curCamScale;
      const py = curCamOffY + (_heatTopY[i] - _heatTopR[i] * 0.45) * curCamScale;
      const o = heatCount++ * 4;
      heatData[o] = px * invW;
      heatData[o + 1] = 1.0 - py * invH;
      heatData[o + 2] = (_heatTopR[i] * 1.45 * curCamScale) * invH;
      heatData[o + 3] = 0.0022 * _heatTopK[i];
    }
    for (let i = heatCount; i < MAX_HEAT; i++) {
      const o = i * 4;
      heatData[o] = heatData[o + 1] = heatData[o + 2] = heatData[o + 3] = 0;
    }
  }

  function runPostProcessing(api, G) {
    const g = gl;
    const aqLv = (api.AQ && api.AQ.lv) | 0;
    const doBloom = aqLv < 3;

    g.disable(gl.BLEND);
    g.bindVertexArray(fsVAO);

    // 1. Dual-Kawase HDR Bloom pyramid (half -> quarter -> eighth -> quarter -> half)
    if (doBloom) {
      g.useProgram(pKawase.p);
      g.uniform1i(pKawase.u.uSrc, 0);
      g.activeTexture(g.TEXTURE0);

      // Downsample: bloomTex -> bloomRT[0] -> bloomRT[1] -> bloomRT[2]
      g.uniform1i(pKawase.u.uPass, 0);
      let srcTex = bloomTex, srcW = glW, srcH = glH;
      for (let i = 0; i < 3; i++) {
        g.bindFramebuffer(g.FRAMEBUFFER, bloomFBO[i]);
        g.viewport(0, 0, bloomW[i], bloomH[i]);
        g.bindTexture(g.TEXTURE_2D, srcTex);
        g.uniform2f(pKawase.u.uTexel, 1 / srcW, 1 / srcH);
        g.uniform1f(pKawase.u.uOffset, 1.0 + i * 0.35);
        g.drawArrays(g.TRIANGLES, 0, 3);
        frDraws++;
        srcTex = bloomRT[i]; srcW = bloomW[i]; srcH = bloomH[i];
      }

      // Upsample additive accumulation: bloomRT[2] -> bloomRT[1] -> bloomRT[0]
      g.enable(g.BLEND);
      g.blendFunc(g.ONE, g.ONE);
      g.uniform1i(pKawase.u.uPass, 1);
      for (let i = 2; i >= 1; i--) {
        g.bindFramebuffer(g.FRAMEBUFFER, bloomFBO[i - 1]);
        g.viewport(0, 0, bloomW[i - 1], bloomH[i - 1]);
        g.bindTexture(g.TEXTURE_2D, bloomRT[i]);
        g.uniform2f(pKawase.u.uTexel, 1 / bloomW[i], 1 / bloomH[i]);
        g.uniform1f(pKawase.u.uOffset, 1.15);
        g.drawArrays(g.TRIANGLES, 0, 3);
        frDraws++;
      }
      g.disable(g.BLEND);
    }

    // 2. Final Composite straight to #cvGL default framebuffer (ZERO GL->2D readbacks!)
    collectDistortions(G);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.viewport(0, 0, canvas.width, canvas.height);

    g.useProgram(pComp.p);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, sceneTex);
    g.uniform1i(pComp.u.uScene, 0);
    g.activeTexture(g.TEXTURE1);
    g.bindTexture(g.TEXTURE_2D, doBloom ? bloomRT[0] : bloomTex);
    g.uniform1i(pComp.u.uBloom, 1);

    g.uniform4fv(pComp.u.uWaves, waveData);
    g.uniform4fv(pComp.u.uHeat, heatData);
    g.uniform1f(pComp.u.uInvHdrScale, hdrFloat ? 1.0 : 2.0);
    // Restrained optical HDR bloom: clean halation on bright beams/explosions without midtone washout
    g.uniform1f(pComp.u.uBloomStr, doBloom ? (0.12 + 0.09 * curNightK) : 0.0);
    g.uniform1f(pComp.u.uSharpness, aqLv < 3 ? 0.62 : 0.0);

    // Chroma only on heavy shock shakes (never blurs normal combat edges!)
    const shake = G.shake || 0;
    const chroma = shake > 5.0 ? Math.min(0.006, (shake - 5.0) * 0.0009) : 0.0;
    g.uniform1f(pComp.u.uChroma, aqLv < 2 ? chroma : 0.0);
    // Gentle edge vignette (~55% softer so screen edges never feel crushed/dark)
    g.uniform1f(pComp.u.uVig, (api.GFX && api.GFX.vig) ? (0.16 + 0.08 * curNightK) : 0.0);
    g.uniform1f(pComp.u.uGrain, aqLv < 1 ? 0.014 : 0.0);
    const blastFlash = ((G.hx && G.hx.flash) || 0) + (G.flashT ? Math.min(0.45, G.flashT * 0.85) : 0) + curLightning * 0.04;
    g.uniform1f(pComp.u.uFlash, blastFlash);
    g.uniform1f(pComp.u.uTime, curTime);
    g.uniform1f(pComp.u.uNightK, curNightK);

    g.drawArrays(g.TRIANGLES, 0, 3);
    frDraws++;

    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
  }

  // ==================== PRE-WARM HOT COMBAT SPRITES ON START RUN ====================
  function prewarmHotSprites() {
    if (!ready || ctxLost || !gl) return;
    try {
      // Pre-upload common combat FX & ground sprites into the atlas before Frame 1 of combat
      if (typeof global.dustRing === 'function') {
        const d = global.dustRing();
        if (d) getAtlasEntry(d, MAT_FX, false);
      }
      if (typeof global.flashSpr === 'function') {
        for (let i = 0; i < 4; i++) {
          const f = global.flashSpr(i);
          if (f) getAtlasEntry(f, MAT_FX, false);
        }
      }
      if (typeof global.mineSprite === 'function') {
        const m = global.mineSprite();
        if (m) getAtlasEntry(m, MAT_METAL, false);
      }
      if (typeof global.smokeSpr === 'function') {
        for (let i = 0; i < 4; i++) {
          const sm = global.smokeSpr('220,220,220', i);
          if (sm) getAtlasEntry(sm, MAT_FX, false);
        }
      }
    } catch (_) {}
  }

  // ==================== MAIN AAA WORLD RENDER ENTRY ====================
  function renderWorldAAA(p) {
    if (dead || ctxLost) return false;
    if (!inited && !initWebGL2()) return false;
    if (!ready || !gl || gl.isContextLost()) {
      if (gl && gl.isContextLost() && !ctxLost) {
        ctxLost = true;
        V2.setAAAFallback(true, 'webglcontextlost');
      }
      return false;
    }

    const api = V2.api;
    const G = p.G;
    const DN = api.DN;
    if (!G) return false;

    frameNo++;
    frDraws = 0;
    frInst = 0;
    frBakes = 0;
    frUploads = 0;
    _pathPoolIdx = 0;
    _gradPoolIdx = 0;

    // 1:1 native pixel sharpness (phones already govern cv.width/height via aqDpr in index.html)
    const aqLv = Math.max(0, Math.min(3, (api.AQ && api.AQ.lv) | 0));
    resScale = (api.PHONE ? RES_SCALES_MOBILE : RES_SCALES_DESKTOP)[aqLv] || 1.0;

    curResW = Math.max(2, p.cv.width | 0);
    curResH = Math.max(2, p.cv.height | 0);
    const targetW = Math.max(2, Math.round(curResW * resScale));
    const targetH = Math.max(2, Math.round(curResH * resScale));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    if (!ensureFBOs(targetW, targetH)) {
      dead = true;
      failReason = 'fbo-incomplete';
      V2.setAAAFallback(true, failReason);
      return false;
    }

    // Drain budgeted normal-bakes BEFORE binding sceneFBO -> ZERO mid-frame FBO switches & ZERO bake spikes!
    drainPendingBakes(MAX_BAKES_PER_FRAME);

    curCamScale = p.sc * p.dpr;
    curCamOffX = (p.VW * 0.5 + p.sx) * p.dpr;
    curCamOffY = (p.VH * 0.5 + p.sy) * p.dpr;
    curCamX = Number.isFinite(p.camX) ? p.camX : (Number.isFinite(G.camX) ? G.camX : 0);
    curCamY = Number.isFinite(p.camY) ? p.camY : (Number.isFinite(G.camY) ? G.camY : 0);
    curSightRad = p.sight || 400;
    curVisionRad = p.vision || 420;
    curTime = G.time || 0;
    curWetness = (V2.weather && V2.weather.wetness) || 0;
    curLightning = (V2.weather && V2.weather.lightning) || 0;

    computeSunAndAmbient(api, G, DN);
    harvestSceneLights(api, G, DN, p.ph, p.wlv);

    // Bind Scene HDR MRT FBO and clear (pre-allocated TypedArrays -> zero GC!)
    inScenePass = true;
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFBO);
    gl.drawBuffers(drawBufs2);
    gl.viewport(0, 0, glW, glH);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearBufferfv(gl.COLOR, 0, CLEAR_SCENE);
    gl.clearBufferfv(gl.COLOR, 1, CLEAR_ZERO);

    // Swap global ctx -> zero-readback WebGL2 World Recorder
    const realCtx = api.ctx;
    recReset(curCamScale, 0, 0, curCamScale, curCamOffX, curCamOffY);
    api.ctx = WREC;

    try {
      // 1. Ground & Decals
      setMaterial(MAT_TERRAIN, 0.0, 0, false);
      if (typeof global.drawTerrain === 'function') global.drawTerrain();
      setMaterial(MAT_TERRAIN, 0.02, 0, false);
      if (typeof global.drawDecals === 'function') global.drawDecals();
      if (typeof global.drawWire === 'function') global.drawWire();
      setMaterial(MAT_METAL, 0.05, 0.25, false);
      // Direct GPU-instanced mines (avoids index.html's per-frame new Path2D() LED allocations!)
      if (G.mines && G.mines.length) {
        const mt = api.tierOf ? api.tierOf('mines') : 0;
        const me = api.eraOf ? api.eraOf('mines', mt) : 0;
        const mSpr = typeof global.mineSpriteT === 'function' ? global.mineSpriteT(mt) : (typeof global.mineSprite === 'function' ? global.mineSprite() : null);
        const ledCol = me >= 4 ? packRGBA4(120, 224, 255, 0.92) : packRGBA4(255, 68, 48, 0.92);
        for (let i = 0; i < G.mines.length; i++) {
          const m = G.mines[i];
          if (mSpr) {
            submitSprite(mSpr, curCamScale, 0, 0, curCamScale, curCamOffX + m.x * curCamScale, curCamOffY + m.y * curCamScale,
              -6, -6, 12, 12, 0xffffffff, BLEND_PBR, MAT_METAL, 0.05, 0.15);
          }
          if (Math.floor(curTime * 2 + m.blink) % 2) {
            submitParticle(m.x, m.y, 2.4, 0, ledCol, 'glow', 0, 0, 1.6);
          }
        }
      }

      // 2. Fort Floor, Ramparts & Research Wall Tier
      setMaterial(MAT_FORT, 0.16, 0, false);
      if (typeof global.drawFloor === 'function') global.drawFloor(p.ph, p.wlv);
      if (p.wlv) {
        if (typeof global.drawWalls === 'function') global.drawWalls(p.ph, p.wlv);
        if (typeof global.drawWallTier === 'function') global.drawWallTier(p.ph, p.wlv);
      }

      // 3. Drifting Cloud Shadows
      setMaterial(MAT_FX, 0.08, 0, false);
      if (typeof global.drawAtmos === 'function') global.drawAtmos();

      // 4. Base Structures (Runway, Apron, Helipads, Depot, Repair Yards) & Crates
      setMaterial(MAT_METAL, 0.1, 0.15, false);
      if (typeof global.drawBaseGround === 'function') global.drawBaseGround();
      // Painted Pelican crate housing (subtle 0.04 emissive, not a glowing bulb!)
      setMaterial(MAT_UNIT, 0.14, 0.04, false);
      if (typeof global.drawCrates === 'function') global.drawCrates();

      // 5. Enemies, Vehicle Wrecks, Corpses, Theater Bosses & Chutes
      setMaterial(MAT_VEHICLE, 0.22, 0.15, false);
      if (typeof global.drawEnemies === 'function') global.drawEnemies();
      setMaterial(MAT_UNIT, 0.45, 0, false);
      if (typeof global.drawChutes === 'function') global.drawChutes();

      // 6. Friendly Units, Silos, Launchers, Repair Crews, Artillery, AA & Garrison Soldiers
      setMaterial(MAT_METAL, 0.18, 0.15, false);
      if (typeof global.drawAirGround === 'function') global.drawAirGround();
      setMaterial(MAT_VEHICLE, 0.2, 0.15, false);
      if (typeof global.drawRepairCrews === 'function') global.drawRepairCrews();
      if (typeof global.drawUnits === 'function') global.drawUnits();
      if (typeof global.drawArtyGun === 'function') global.drawArtyGun();
      setMaterial(MAT_METAL, 0.2, 0.15, false);
      if (typeof global.drawSkyGround === 'function') global.drawSkyGround();

      setMaterial(MAT_UNIT, 0.22, 0.1, false);
      if (typeof global.drawSoldier === 'function') {
        for (let i = 0; i < G.sold.length; i++) global.drawSoldier(G.sold[i]);
      }

      // 7. AAA Combat & Gunfire Spectacle (GPU-instanced fireballs, ribbons, brass, embers, barrel heat)
      renderAAAFx(api, G, DN, p.vision);

      // 8. Native GPU Sandstorm / Blizzard Blowing Streaks + Dust Veil + Atmospheric Fog-of-War + Night Starfield
      // (NEVER route index.html's compound-arc Canvas2D drawStorm() through WREC! Streaks run before fog so outer Fog-of-War masks them cleanly.)
      renderStormStreaks(api, G, p.sc);
      renderGPUFog(api, G);

      // 9. High-Altitude Sky, Aircraft, Transports, Strike Jets, Gunships, Helicopters & Precip (above fog)
      setMaterial(MAT_AIRCRAFT, 0.85, 0.25, false);
      if (typeof global.drawSky === 'function') global.drawSky();
      if (typeof global.drawTransports === 'function') global.drawTransports();
      if (!(V2.claim('drawPlanes', G.planes, WREC))) {
        for (let i = 0; i < G.planes.length; i++) {
          const pl = G.planes[i];
          const s0 = -800 + 500 * pl.t;
          const x = pl.x + pl.dx * s0, y = pl.y + pl.dy * s0, a = Math.atan2(pl.dy, pl.dx);
          WREC.save(); WREC.translate(x + 34, y + 34); WREC.rotate(a); WREC.fillStyle = 'rgba(0,0,0,.35)';
          if (typeof global.drawPlane === 'function') global.drawPlane();
          WREC.restore();
          WREC.save(); WREC.translate(x, y); WREC.rotate(a); WREC.fillStyle = '#8a9a7a';
          if (typeof global.drawPlane === 'function') global.drawPlane();
          WREC.restore();
        }
      }
      V2.emit('drawPlanesPost', G.planes, WREC);
      if (typeof global.drawHelisOps === 'function') global.drawHelisOps();
      if (typeof global.drawJetsLow === 'function') global.drawJetsLow(true);
      if (typeof global.drawAirTop === 'function') global.drawAirTop();
      if (typeof global.drawCraftAir === 'function') global.drawCraftAir();
      setMaterial(MAT_FX, 0.9, 0.15, false);
      if (typeof global.drawPrecip === 'function') global.drawPrecip();

      // 10. Volumetric Night Searchlight Shafts, Vehicle Headlight Cones, Nav Strobes & Fireflies
      renderVolumetricNight(api, G, DN, p.vision);

      // Flush final world instances
      flushInst();
    } catch (err) {
      api.ctx = realCtx;
      dead = true;
      failReason = 'render-error: ' + (err && err.message || err);
      stats.mode = 'fallback-2d';
      stats.why = failReason;
      try { console.warn('[ChaosGL2] runtime render error, falling back:', err); } catch (_) {}
      V2.setAAAFallback(true, failReason);
      return false;
    } finally {
      inScenePass = false;
      api.ctx = realCtx;
    }

    // Post-processing directly to #cvGL default framebuffer (ZERO GL->2D readbacks!)
    runPostProcessing(api, G);

    // Update live telemetry for FORT_PERF
    let totSprites = 0;
    for (let i = 0; i < pages.length; i++) totSprites += pages[i].count;
    // TEXTURE_2D_ARRAY: albedo (1.0x) + 0.5x normal (0.25x) + 0.5x mat (0.25x) = 1.5x base 16MB/layer = 24MB/layer
    const layerMB = (ATLAS_SIZE * ATLAS_SIZE * 4 * (1.0 + 2 * nmScale * nmScale)) / (1024 * 1024);
    const fboMB = (glW * glH * (hdrFloat ? 8 : 4) * 2.5) / (1024 * 1024);

    stats.mode = 'aaa-webgl2';
    stats.draws = frDraws;
    stats.inst = frInst;
    stats.lights = lightCount;
    stats.readbacks = 0; // GUARANTEED ZERO GL->2D READBACKS!
    stats.atlasPages = totalAtlasLayers;
    stats.atlasSprites = totSprites;
    stats.bakes += frBakes;
    stats.bakesQueued = pbCount;
    stats.uploadsFrame = frUploads;
    stats.hdrFloat = hdrFloat;
    stats.resScale = resScale;
    stats.ctxLost = false;
    stats.active = true;
    stats.vramMB = Math.round((layerMB * totalAtlasLayers + fboMB) * 10) / 10;
    stats.why = 'ok';

    return true;
  }

  // ==================== MEDIUM & LOW TIER CHAOSGL V2 ENHANCEMENTS ====================
  function tuneLegacyCGL(api) {
    const cgl = api && api.CGL;
    if (!cgl || !cgl.min) return;
    const tier = api.GFX ? api.GFX.tier : 1;
    // Lower thresholds slightly on Medium/Low so ChaosGL batches busy waves faster with fewer transitions
    if (tier === 1) {
      cgl.min.ground = 28;
      cgl.min.fx = 110;
      cgl.min.sky = 28;
      cgl.min.bloom = 90;
    } else if (tier === 0) {
      cgl.min.ground = 32;
      cgl.min.fx = 120;
      cgl.min.sky = 32;
    }
  }

  // Wrap CGL.path() cleanly so worldRecorder receives pooled V2Path during AAA world pass (ZERO per-frame allocs!)
  let origCglPath = null;
  function wrapCglPath(api) {
    if (!api || !api.CGL || origCglPath) return;
    if (typeof api.CGL.path === 'function') {
      origCglPath = api.CGL.path;
      api.CGL.path = function () {
        if (api.ctx === WREC) return acquirePath();
        return origCglPath();
      };
    }
  }

  // ==================== PUBLIC MODULE API & HOOK WIRING ====================
  const chaosgl2 = {
    version: '2.2.0',
    MAT_TERRAIN, MAT_FORT, MAT_UNIT, MAT_VEHICLE, MAT_AIRCRAFT, MAT_BOSS, MAT_FX, MAT_METAL,
    MODE_SPRITE, MODE_RECT, MODE_ELLIPSE, MODE_CAPSULE, MODE_RING, MODE_RIBBON, MODE_VOLCONE, MODE_FIREBALL, MODE_RADIAL, MODE_QUADPOLY,
    BLEND_PBR, BLEND_ADD, BLEND_SHADOW, BLEND_UNLIT,

    // Direct fast-path submission API
    submitSprite,
    submitQuad,
    submitRibbon,
    submitLight,
    submitParticle,
    submitShockwave,

    stats() {
      const api = V2.api;
      const isA = !!(api && api.isAAA && api.isAAA());
      if (!isA) {
        stats.active = false;
        stats.mode = ctxLost ? 'context-lost' : (dead ? 'fallback-2d' : 'tier-' + (api && api.GFX ? api.GFX.tier : '?'));
      }
      return Object.assign({}, stats);
    },

    // QA helper to simulate WebGL2 context loss & automatic recovery
    loseContext(restoreMs) {
      if (!gl) return false;
      const ext = gl.getExtension('WEBGL_lose_context');
      if (!ext) return false;
      ext.loseContext();
      if (restoreMs !== 0) {
        setTimeout(() => { try { ext.restoreContext(); } catch (_) {} }, restoreMs || 600);
      }
      return true;
    },

    dispose() {
      disposeResources();
      inited = false;
      stats.active = false;
      stats.mode = 'disposed';
    }
  };

  V2.chaosgl2 = chaosgl2;
  global.CGL2 = chaosgl2;

  V2.on('boot', (api) => {
    wrapCglPath(api);
    tuneLegacyCGL(api);
    if (api && api.isAAA && api.isAAA()) {
      initWebGL2();
    }
  }, -10);

  V2.on('startRun', () => {
    if (V2.api && V2.api.isAAA && V2.api.isAAA()) {
      if (!inited) initWebGL2();
      prewarmHotSprites();
    }
  });

  V2.on('gfxChange', (GFX) => {
    tuneLegacyCGL(V2.api);
    if (GFX && GFX.tier >= 2 && GFX.aaa && !dead && !ctxLost) {
      initWebGL2();
    } else if (canvas) {
      stats.active = false;
    }
  });

  V2.on('resize', () => {
    // FBOs resize lazily on next AAA frame with AQ adaptive scaling
  });

  V2.on('endRun', () => {
    customLightCount = 0;
    customWaveCount = 0;
  });

  V2.on('renderWorldAAA', renderWorldAAA, 0);

})(typeof window !== 'undefined' ? window : globalThis);
