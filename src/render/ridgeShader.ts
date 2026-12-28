/**
 * WebGL shaders for PeakScope AR & Demo Panorama rendering.
 *
 * Pass 1 (Mask): Encodes 16-bit normalized log distance + hillshade offscreen
 *   for crisp skyline & foreground ridge extraction.
 * Pass 2A (Demo Sky): Physically-inspired atmospheric sky, sun halo, and
 *   exact perspectively-projected 0° true horizon hairline.
 * Pass 2B (Demo Terrain): Antialiased 3D alpine relief with latitude-aware
 *   snowlines, slope-exposed granite cliffs, hemisphere sun lighting, subtle
 *   fwidth() topographic contours (100m / 500m), and layered aerial haze.
 *   Supports two themes: `alpine` (0.0) and `topo` (1.0).
 * Pass 2C (Silhouette Overlay): Transparent skyline + internal ridge strokes
 *   composited over live AR camera video (or gently accented over Demo terrain).
 */

export const TERRAIN_MASK_VERTEX = /* glsl */ `
  attribute float aDist;
  attribute float aShade;

  varying float vLogDist;
  varying float vShade;

  void main() {
    float d = max(aDist, 50.0);
    vLogDist = clamp((log(d) - log(50.0)) / (log(160000.0) - log(50.0)), 0.0, 1.0);
    vShade = aShade;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const TERRAIN_MASK_FRAGMENT = /* glsl */ `
  precision highp float;

  varying float vLogDist;
  varying float vShade;

  void main() {
    float scaled = clamp(vLogDist, 0.0, 1.0) * 65535.0;
    float hi = floor(scaled / 256.0) / 255.0;
    float lo = floor(mod(scaled, 256.0)) / 255.0;
    gl_FragColor = vec4(hi, lo, clamp(vShade, 0.0, 1.0), 1.0);
  }
`;

export const DEMO_SKY_VERTEX = /* glsl */ `
  varying vec2 vNdc;

  void main() {
    vNdc = position.xy;
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`;

export const DEMO_SKY_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform vec3 uCamForward;
  uniform vec3 uCamRight;
  uniform vec3 uCamUp;
  uniform float uTanHalfVFov;
  uniform float uAspect;
  uniform vec3 uSunDir;
  uniform float uTheme; // 0.0 = Alpine Daylight, 1.0 = Twilight Topo

  varying vec2 vNdc;

  void main() {
    vec3 ray = normalize(
      uCamForward
      + vNdc.x * uAspect * uTanHalfVFov * uCamRight
      + vNdc.y * uTanHalfVFov * uCamUp
    );
    float elev = asin(clamp(ray.y, -1.0, 1.0));
    float az = atan(ray.x, -ray.z);

    // ---- Theme 0: Alpine Daylight / Crisp Golden Hour ----
    float dayT = smoothstep(-0.04, 0.62, elev);
    vec3 dayHorizon = vec3(0.75, 0.85, 0.94);
    vec3 dayMid = vec3(0.36, 0.57, 0.80);
    vec3 dayZenith = vec3(0.11, 0.25, 0.48);
    vec3 daySky = mix(dayHorizon, dayMid, smoothstep(0.0, 0.28, dayT));
    daySky = mix(daySky, dayZenith, smoothstep(0.24, 1.0, dayT));

    // Warm golden horizon haze + directional sun glow
    float sunDot = max(dot(ray, normalize(uSunDir)), 0.0001);
    float dayBand = exp(-abs(elev) * 16.0);
    daySky += vec3(0.24, 0.16, 0.08) * dayBand * (0.45 + 0.55 * sunDot * sunDot);
    daySky += vec3(1.0, 0.88, 0.68) * pow(sunDot, 16.0) * 0.34;
    daySky += vec3(1.0, 0.96, 0.86) * pow(sunDot, 220.0) * 0.55;

    // Ground fill below horizon (for any unmeshed valley gaps)
    vec3 dayGround = vec3(0.20, 0.26, 0.31);
    vec3 alpineCol = mix(dayGround, daySky, smoothstep(-0.04, 0.005, elev));

    // ---- Theme 1: Twilight Topo / Night Blueprint ----
    float topoT = smoothstep(-0.05, 0.52, elev);
    vec3 topoHorizon = vec3(0.16, 0.25, 0.36);
    vec3 topoMid = vec3(0.07, 0.12, 0.20);
    vec3 topoZenith = vec3(0.025, 0.045, 0.085);
    vec3 topoSky = mix(topoHorizon, topoMid, smoothstep(0.0, 0.35, topoT));
    topoSky = mix(topoSky, topoZenith, smoothstep(0.3, 1.0, topoT));

    float alpenglow = exp(-abs(elev - 0.01) * 18.0) * 0.24;
    topoSky += vec3(0.95, 0.58, 0.24) * alpenglow * (0.55 + 0.45 * sunDot * sunDot);
    vec3 topoGround = vec3(0.045, 0.068, 0.095);
    vec3 topoCol = mix(topoGround, topoSky, smoothstep(-0.04, 0.005, elev));

    vec3 col = mix(alpineCol, topoCol, uTheme);

    // Subtle dashed 0° true horizon hairline (helps read pitch & peak elevation immediately)
    float horizonDist = abs(elev);
    float horizonPixel = smoothstep(0.0022, 0.0005, horizonDist);
    float dash = step(0.45, fract(az * 24.0));
    vec3 horizonLineCol = mix(vec3(0.98, 0.99, 1.0), vec3(0.56, 0.80, 0.98), uTheme);
    col = mix(col, horizonLineCol, horizonPixel * dash * 0.26);

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const DEMO_TERRAIN_VERTEX = /* glsl */ `
  attribute vec3 aNormal;
  attribute float aElev;
  attribute float aDist;

  varying vec3 vNormal;
  varying float vElev;
  varying float vDist;
  varying vec3 vViewDir;

  void main() {
    vNormal = aNormal;
    vElev = aElev;
    vDist = aDist;
    vViewDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const DEMO_TERRAIN_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform vec3 uSunDir;
  uniform float uSnowlineM;
  uniform float uMinElevM;
  uniform float uMaxElevM;
  uniform float uTheme; // 0.0 = Alpine Daylight, 1.0 = Twilight Topo

  varying vec3 vNormal;
  varying float vElev;
  varying float vDist;
  varying vec3 vViewDir;

  float contourLine(float elev, float interval, float widthPx) {
    float coord = elev / interval;
    float deriv = max(fwidth(coord), 0.0001);
    float grid = abs(fract(coord - 0.5) - 0.5) / deriv;
    return 1.0 - smoothstep(widthPx * 0.45, widthPx * 1.35, grid);
  }

  void main() {
    vec3 N = normalize(vNormal);
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(-vViewDir);

    float ndotl = max(dot(N, L), 0.0);
    // Soft wrapped diffuse so shadowed alpine faces keep clear 3D form
    float wrapLight = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);
    float slopeY = clamp(N.y, 0.0, 1.0);
    float elevRange = max(uMaxElevM - uMinElevM, 400.0);
    float normElev = clamp((vElev - uMinElevM) / elevRange, 0.0, 1.0);

    // Distance normalization for atmospheric perspective
    float distKm = vDist * 0.001;
    float nearFade = smoothstep(0.12, 0.55, distKm);

    // Anti-aliased topographic contour lines (100m minor, 500m major)
    float contourDistFade = (1.0 - smoothstep(22.0, 80.0, distKm)) * nearFade;
    float minorC = contourLine(vElev, 100.0, 1.0) * contourDistFade;
    float majorC = contourLine(vElev, 500.0, 1.35) * (1.0 - smoothstep(45.0, 135.0, distKm)) * nearFade;

    // ===================== THEME 0: ALPINE DAYLIGHT =====================
    // Elevation & slope-driven alpine biomes
    float treelineM = max(uMinElevM + 150.0, uSnowlineM - 950.0);
    float alpineM = uSnowlineM - 250.0;

    vec3 valleyPine = vec3(0.20, 0.31, 0.22);
    vec3 alpineMeadow = vec3(0.36, 0.42, 0.30);
    vec3 graniteRock = vec3(0.45, 0.44, 0.43);
    vec3 cliffRock = vec3(0.30, 0.31, 0.34);
    vec3 snowAlbedo = vec3(0.93, 0.96, 0.99);

    vec3 albedo = mix(valleyPine, alpineMeadow, smoothstep(treelineM - 450.0, treelineM + 250.0, vElev));
    albedo = mix(albedo, graniteRock, smoothstep(treelineM, alpineM, vElev));

    // Steep cliff faces expose dark granite even in valley or snow zones
    float cliffMask = 1.0 - smoothstep(0.54, 0.80, slopeY);
    albedo = mix(albedo, cliffRock, cliffMask * 0.78);

    // Snow accumulates above snowline on slopes that aren't sheer vertical rock
    float elevSnow = smoothstep(uSnowlineM - 320.0, uSnowlineM + 420.0, vElev);
    float slopeSnow = smoothstep(0.58, 0.84, slopeY);
    float snowMask = clamp(elevSnow * slopeSnow, 0.0, 1.0);
    albedo = mix(albedo, snowAlbedo, snowMask);

    // Warm golden directional sun + crisp cool sky ambient hemisphere
    vec3 sunCol = vec3(1.12, 0.99, 0.84);
    vec3 skyAmb = vec3(0.34, 0.47, 0.64);
    vec3 groundAmb = vec3(0.18, 0.19, 0.21);
    vec3 ambCol = mix(groundAmb, skyAmb, 0.5 + 0.5 * slopeY);

    // Cool glacial blue tint in snow shadows
    vec3 shadowTint = mix(ambCol, vec3(0.44, 0.60, 0.80), snowMask * 0.65);
    vec3 alpineLit = albedo * (shadowTint * 0.78 + sunCol * (ndotl * 0.78 + wrapLight * 0.22));

    // Subtle sunlit rim sheen on high snowy ridges
    float rimBase = max(1.0 - max(dot(N, V), 0.0), 0.0001);
    float rim = rimBase * rimBase * rimBase * ndotl * snowMask;
    alpineLit += vec3(0.20, 0.22, 0.26) * rim;

    // Gentle topo contours on daylight terrain for effortless elevation reading
    vec3 dayContourCol = mix(vec3(0.12, 0.16, 0.20), vec3(0.32, 0.44, 0.58), snowMask);
    alpineLit = mix(alpineLit, dayContourCol, clamp(minorC * 0.13 + majorC * 0.26, 0.0, 0.34));

    // Layered atmospheric aerial perspective (separates foreground vs distant massifs)
    float fogT = 1.0 - exp(-pow(max(distKm / 78.0, 0.0001), 1.08));
    float sunScatterDot = max(dot(vViewDir, L), 0.0001);
    float sunScatter = pow(sunScatterDot, 4.0);
    vec3 hazeNear = vec3(0.49, 0.64, 0.80);
    vec3 hazeFar = vec3(0.69, 0.80, 0.91) + vec3(0.12, 0.08, 0.03) * sunScatter;
    vec3 hazeCol = mix(hazeNear, hazeFar, clamp(fogT, 0.0, 1.0));
    vec3 alpineFinal = mix(alpineLit, hazeCol, clamp(fogT * 0.86, 0.0, 0.88));

    // ===================== THEME 1: TWILIGHT TOPO =====================
    vec3 topoLow = vec3(0.06, 0.10, 0.14);
    vec3 topoMid = vec3(0.12, 0.20, 0.29);
    vec3 topoHigh = vec3(0.24, 0.36, 0.48);
    vec3 topoPeak = vec3(0.46, 0.60, 0.74);

    vec3 topoBase = mix(topoLow, topoMid, smoothstep(0.0, 0.42, normElev));
    topoBase = mix(topoBase, topoHigh, smoothstep(0.40, 0.78, normElev));
    topoBase = mix(topoBase, topoPeak, smoothstep(0.75, 1.0, normElev) * (0.4 + 0.6 * slopeY));

    float topoLight = mix(0.55, 1.32, wrapLight * 0.65 + ndotl * 0.35);
    vec3 topoLit = topoBase * topoLight;
    // Warm subtle alpenglow kiss on sunlit high faces
    topoLit += vec3(0.22, 0.12, 0.05) * ndotl * smoothstep(0.55, 1.0, normElev) * 0.45;

    // Crisp luminous cyan/ice contour lines (100m minor, 500m major)
    vec3 minorTopoCol = vec3(0.42, 0.68, 0.88);
    vec3 majorTopoCol = vec3(0.84, 0.94, 1.0);
    topoLit = mix(topoLit, minorTopoCol, minorC * 0.28);
    topoLit = mix(topoLit, majorTopoCol, majorC * 0.54);

    float topoFog = 1.0 - exp(-pow(max(distKm / 88.0, 0.0001), 1.05));
    vec3 topoHaze = vec3(0.13, 0.21, 0.30);
    vec3 topoFinal = mix(topoLit, topoHaze, clamp(topoFog * 0.80, 0.0, 0.84));

    vec3 finalCol = mix(alpineFinal, topoFinal, uTheme);
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

export const SILHOUETTE_VERTEX = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const SILHOUETTE_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D tMask;
  uniform vec2 uTexelSize;
  uniform float uRidgeOpacity;
  uniform float uDemoBackdrop;
  uniform float uTheme;
  uniform float uDragVeil;
  uniform vec3 uCamForward;
  uniform vec3 uCamRight;
  uniform vec3 uCamUp;
  uniform float uTanHalfVFov;
  uniform float uAspect;

  varying vec2 vUv;

  float unpackDist(vec4 texel) {
    return (texel.r * 255.0 * 256.0 + texel.g * 255.0) / 65535.0;
  }

  void main() {
    vec4 center = texture2D(tMask, vUv);
    float cAlpha = center.a;
    float cDist = unpackDist(center);

    vec2 stepUv = uTexelSize * 1.25;

    vec4 n0 = texture2D(tMask, vUv + vec2(-stepUv.x, 0.0));
    vec4 n1 = texture2D(tMask, vUv + vec2( stepUv.x, 0.0));
    vec4 n2 = texture2D(tMask, vUv + vec2(0.0, -stepUv.y));
    vec4 n3 = texture2D(tMask, vUv + vec2(0.0,  stepUv.y));
    vec4 n4 = texture2D(tMask, vUv + vec2(-stepUv.x, -stepUv.y));
    vec4 n5 = texture2D(tMask, vUv + vec2( stepUv.x, -stepUv.y));
    vec4 n6 = texture2D(tMask, vUv + vec2(-stepUv.x,  stepUv.y));
    vec4 n7 = texture2D(tMask, vUv + vec2( stepUv.x,  stepUv.y));

    float minNeighborAlpha = min(
      min(min(n0.a, n1.a), min(n2.a, n3.a)),
      min(min(n4.a, n5.a), min(n6.a, n7.a))
    );

    // Outer skyline edge (exclude downward neighbors so bottom near-clip never draws false skylines)
    float skyAboveOrSide = min(
      min(n0.a, n1.a),
      min(n3.a, min(n6.a, n7.a))
    );
    float terrainBelowOrSide = max(
      max(n0.a, n1.a),
      max(n2.a, max(n4.a, n5.a))
    );
    float skylineEdge = 0.0;
    if (cAlpha > 0.5 && skyAboveOrSide < 0.5) {
      skylineEdge = 1.0;
    } else if (cAlpha < 0.5 && terrainBelowOrSide > 0.5) {
      skylineEdge = 0.42;
    }
    float refDist = cAlpha > 0.5
      ? cDist
      : max(
          max(n0.a * unpackDist(n0), n1.a * unpackDist(n1)),
          max(n2.a * unpackDist(n2), max(n4.a * unpackDist(n4), n5.a * unpackDist(n5)))
        );
    skylineEdge *= smoothstep(0.08, 0.13, refDist);

    // Internal foreground ridge discontinuity (drawn on the closer ridge side)
    float ridgeEdge = 0.0;
    if (cAlpha > 0.5 && minNeighborAlpha > 0.5) {
      float maxJump = 0.0;
      maxJump = max(maxJump, unpackDist(n0) - cDist);
      maxJump = max(maxJump, unpackDist(n1) - cDist);
      maxJump = max(maxJump, unpackDist(n2) - cDist);
      maxJump = max(maxJump, unpackDist(n3) - cDist);
      maxJump = max(maxJump, unpackDist(n4) - cDist);
      maxJump = max(maxJump, unpackDist(n5) - cDist);
      maxJump = max(maxJump, unpackDist(n6) - cDist);
      maxJump = max(maxJump, unpackDist(n7) - cDist);

      float threshold = mix(0.026, 0.044, cDist);
      float strength = smoothstep(threshold, threshold * 2.2, maxJump);
      float nearFade = smoothstep(0.18, 0.28, cDist);
      ridgeEdge = strength * nearFade * mix(0.88, 0.42, cDist);
    }

    float edgeMask = max(skylineEdge, ridgeEdge);

    if (uDemoBackdrop > 0.5) {
      // Demo mode: composite clean skyline & ridge accents over antialiased 3D terrain
      vec3 alpineSkyline = vec3(0.98, 0.99, 1.0);
      vec3 alpineRidge = vec3(0.16, 0.26, 0.38);
      vec3 topoSkyline = vec3(0.94, 0.98, 1.0);
      vec3 topoRidge = vec3(0.62, 0.84, 0.98);

      vec3 sCol = mix(alpineSkyline, topoSkyline, uTheme);
      vec3 rCol = mix(alpineRidge, topoRidge, uTheme);
      vec3 lineCol = mix(rCol, sCol, clamp(skylineEdge * 1.4, 0.0, 1.0));

      // Keep daylight terrain natural & crisp; stronger luminous lines in Topo theme
      float themeStrength = mix(0.46, 0.92, uTheme);
      float lineAlpha = clamp(edgeMask * uRidgeOpacity * themeStrength, 0.0, 0.95);
      gl_FragColor = vec4(lineCol, lineAlpha);
    } else {
      // Live AR mode: transparent off-ridge with crisp alpine silhouette strokes
      vec3 skylineColor = vec3(0.957, 0.976, 1.0);
      vec3 ridgeColor = vec3(0.70, 0.82, 0.94);
      vec3 lineCol = mix(ridgeColor, skylineColor, clamp(skylineEdge * 1.35, 0.0, 1.0));
      float lineAlpha = clamp(edgeMask * uRidgeOpacity, 0.0, 1.0);

      // Subtle dashed 0° true horizon reference line while dragging to align pitch/roll
      float horizonAlpha = 0.0;
      if (uDragVeil > 0.02) {
        vec2 ndc = vUv * 2.0 - 1.0;
        vec3 ray = normalize(
          uCamForward
          + ndc.x * uAspect * uTanHalfVFov * uCamRight
          + ndc.y * uTanHalfVFov * uCamUp
        );
        float elev = asin(clamp(ray.y, -1.0, 1.0));
        float az = atan(ray.x, -ray.z);
        float dash = step(0.45, fract(az * 24.0));
        horizonAlpha = smoothstep(0.0024, 0.0006, abs(elev)) * dash * uDragVeil * 0.55;
      }

      float baseAlpha = uDragVeil * (cAlpha > 0.5 ? 0.20 : 0.05);
      vec3 baseCol = vec3(0.03, 0.05, 0.08);
      vec3 horizonCol = vec3(0.95, 0.66, 0.23); // amber horizon guide while aligning

      float strokeAlpha = max(lineAlpha, horizonAlpha);
      vec3 strokeCol = horizonAlpha > lineAlpha ? horizonCol : lineCol;

      float outAlpha = strokeAlpha + baseAlpha * (1.0 - strokeAlpha);
      vec3 outCol = outAlpha > 0.001
        ? (strokeCol * strokeAlpha + baseCol * baseAlpha * (1.0 - strokeAlpha)) / outAlpha
        : vec3(0.0);
      gl_FragColor = vec4(outCol, outAlpha);
    }
  }
`;
