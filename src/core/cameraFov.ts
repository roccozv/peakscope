import { clamp, degToRad, radToDeg } from './geo';

/**
 * Typical 1× smartphone rear camera long-edge FOV in 16:9 / 4:3 video mode
 * (~25–26 mm 35 mm equivalent focal length on modern Android/iOS phones).
 */
export const DEFAULT_BASE_LONG_EDGE_FOV_DEG = 67;

export interface FovGeometryInput {
  baseLongEdgeFovDeg: number;
  videoWidth: number;
  videoHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  zoom?: number;
}

/**
 * Computes the vertical fraction of the video frame visible on screen under CSS
 * `object-fit: cover` and the ratio of video height to video long edge.
 */
function getVerticalFovScaleFactor(
  videoWidth: number,
  videoHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): number {
  const vw = Math.max(1, videoWidth);
  const vh = Math.max(1, videoHeight);
  const cw = Math.max(1, viewportWidth);
  const ch = Math.max(1, viewportHeight);

  // Ratio of uncropped video vertical edge to its long edge
  const videoVerticalOverLong = vh >= vw ? 1 : vh / vw;

  // CSS `object-fit: cover` crops top/bottom when viewport is wider than video
  const videoAspect = vw / vh;
  const viewAspect = cw / ch;
  const coverVerticalCrop = videoAspect < viewAspect ? videoAspect / viewAspect : 1;

  return videoVerticalOverLong * coverVerticalCrop;
}

/**
 * Computes the effective Three.js PerspectiveCamera vertical FOV (degrees)
 * matching a `<video class="ar-video">` styled with `object-fit: cover`.
 */
export function computeEffectiveVerticalFovDeg(input: FovGeometryInput): number {
  const zoom = Math.max(0.4, input.zoom ?? 1);
  const scale = getVerticalFovScaleFactor(
    input.videoWidth,
    input.videoHeight,
    input.viewportWidth,
    input.viewportHeight,
  );
  const tanHalfLong = Math.tan(degToRad(clamp(input.baseLongEdgeFovDeg, 25, 115)) * 0.5) / zoom;
  const tanHalfV = tanHalfLong * scale;
  return clamp(radToDeg(2 * Math.atan(tanHalfV)), 16, 105);
}

/**
 * Back-solves the device's 1× base long-edge FOV (degrees) from a user-adjusted
 * effective vertical FOV so calibration persists cleanly across portrait/landscape
 * rotations and Android Chrome address-bar resizes.
 */
export function inferBaseLongEdgeFovDeg(
  effectiveVFovDeg: number,
  videoWidth: number,
  videoHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  zoom = 1,
): number {
  const z = Math.max(0.4, zoom);
  const scale = Math.max(
    0.1,
    getVerticalFovScaleFactor(videoWidth, videoHeight, viewportWidth, viewportHeight),
  );
  const tanHalfV = Math.tan(degToRad(clamp(effectiveVFovDeg, 16, 105)) * 0.5);
  const tanHalfLong = (tanHalfV / scale) * z;
  return clamp(radToDeg(2 * Math.atan(tanHalfLong)), 35, 105);
}
