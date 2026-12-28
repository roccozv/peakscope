/**
 * Two-pass WebGL shaders for crisp alpine ridge & skyline extraction.
 *
 * Pass 1 encodes:
 *   R,G -> 16-bit normalized log distance from observer (50m..160km)
 *   B   -> Directional terrain hillshade (0..1)
 *   A   -> 1.0 (sky remains 0.0)
 *
 * Pass 2 detects sky/terrain silhouette edges and internal foreground ridge jumps.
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
    // Pack normalized log distance into 16-bit across R (high byte) and G (low byte)
    float scaled = clamp(vLogDist, 0.0, 1.0) * 65535.0;
    float hi = floor(scaled / 256.0) / 255.0;
    float lo = floor(mod(scaled, 256.0)) / 255.0;
    gl_FragColor = vec4(hi, lo, clamp(vShade, 0.0, 1.0), 1.0);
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
  uniform float uDragVeil;
  uniform float uCameraPitchRad;
  uniform float uVFovRad;

  varying vec2 vUv;

  float unpackDist(vec4 texel) {
    return (texel.r * 255.0 * 256.0 + texel.g * 255.0) / 65535.0;
  }

  void main() {
    vec4 center = texture2D(tMask, vUv);
    float cAlpha = center.a;
    float cDist = unpackDist(center);
    float cShade = center.b;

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
    float maxNeighborAlpha = max(
      max(max(n0.a, n1.a), max(n2.a, n3.a)),
      max(max(n4.a, n5.a), max(n6.a, n7.a))
    );

    // Outer skyline edge (terrain-to-sky transition above or beside terrain,
    // excluding downward neighbors so bottom mesh edges never draw false skylines)
    float skyAboveOrSide = min(
      min(n0.a, n1.a),
      min(n3.a, min(n6.a, n7.a))
    );
    // Sky-side soft edge only checks below/sideways neighbors so sky pixels
    // beneath a near-clip edge never draw a stray white line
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

      // Subtle atmospheric perspective fade on distant internal ridges,
      // and suppress flat city/valley-floor lines within ~250-500 m of observer
      float threshold = mix(0.026, 0.044, cDist);
      float strength = smoothstep(threshold, threshold * 2.2, maxJump);
      float nearFade = smoothstep(0.18, 0.28, cDist);
      ridgeEdge = strength * nearFade * mix(0.88, 0.42, cDist);
    }

    // Subtle dark backing directly under skyline so white line reads cleanly against bright snow/sky
    float edgeMask = max(skylineEdge, ridgeEdge);
    vec3 skylineColor = vec3(0.957, 0.976, 1.0); // #F4F9FF alpine ice
    vec3 ridgeColor = vec3(0.70, 0.82, 0.94);

    if (uDemoBackdrop > 0.5) {
      // Desktop / Demo mode: twilight alpine sky + softly shaded relief terrain
      float elevAngle = (vUv.y - 0.5) * uVFovRad + uCameraPitchRad;
      float skyT = smoothstep(-0.08, 0.46, elevAngle);
      vec3 horizonCol = vec3(0.18, 0.27, 0.36);
      vec3 zenithCol = vec3(0.04, 0.07, 0.12);
      vec3 skyCol = mix(horizonCol, zenithCol, skyT);

      // Subtle warm alpine glow band right at horizon
      float glow = exp(-abs(elevAngle) * 14.0) * 0.16;
      skyCol += vec3(0.95, 0.66, 0.28) * glow;

      vec3 bgCol = mix(vec3(0.08, 0.11, 0.15), skyCol, smoothstep(-0.08, 0.01, elevAngle));

      // Very subtle elevation haze cue on terrain body
      if (cAlpha > 0.5) {
        vec3 nearRock = vec3(0.09, 0.13, 0.17);
        vec3 farPeak = vec3(0.20, 0.28, 0.37);
        vec3 reliefBase = mix(nearRock, farPeak, pow(cDist, 0.82));
        float lit = mix(0.62, 1.18, cShade);
        bgCol = reliefBase * lit;
      }

      vec3 lineCol = mix(ridgeColor, skylineColor, clamp(skylineEdge * 1.4, 0.0, 1.0));
      vec3 finalCol = mix(bgCol, lineCol, clamp(edgeMask * uRidgeOpacity, 0.0, 1.0));
      gl_FragColor = vec4(finalCol, 1.0);
    } else {
      // Live AR mode: transparent off-ridge with crisp alpine silhouette strokes
      vec3 lineCol = mix(ridgeColor, skylineColor, clamp(skylineEdge * 1.35, 0.0, 1.0));
      float lineAlpha = clamp(edgeMask * uRidgeOpacity, 0.0, 1.0);

      float baseAlpha = uDragVeil * (cAlpha > 0.5 ? 0.22 : 0.06);
      vec3 baseCol = vec3(0.03, 0.05, 0.08);

      float outAlpha = lineAlpha + baseAlpha * (1.0 - lineAlpha);
      vec3 outCol = outAlpha > 0.001
        ? (lineCol * lineAlpha + baseCol * baseAlpha * (1.0 - lineAlpha)) / outAlpha
        : vec3(0.0);
      gl_FragColor = vec4(outCol, outAlpha);
    }
  }
`;
