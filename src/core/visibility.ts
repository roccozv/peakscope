import {
  clamp,
  curvatureRefractionDropM,
  destinationLatLon,
  radToDeg,
  toLocalENU,
} from './geo';
import { scorePeakImportance } from './peaks';
import type { Peak, VisiblePeak } from './types';

export type ElevationSampler = (lat: number, lon: number) => number;

/**
 * Resolves a peak's true summit height by blending OSM `ele` and DEM height.
 * Guards against typo elevations while ensuring 30m DEM smoothing doesn't lower sharp spires.
 */
export function resolvePeakElevationM(
  osmEleM: number | null,
  demEleM: number,
): number {
  if (osmEleM === null) return demEleM;
  const clamped = clamp(osmEleM, demEleM - 400, demEleM + 800);
  return Math.max(clamped, demEleM);
}

/**
 * Evaluates line-of-sight visibility and local ENU coordinates for candidate peaks
 * via adaptive ray-marching across the multi-zoom elevation grid.
 */
export function computePeakVisibility(
  obsLat: number,
  obsLon: number,
  obsElevM: number,
  peaks: Peak[],
  sampleElevation: ElevationSampler,
  maxDistanceKm = 150,
): VisiblePeak[] {
  const maxDistM = maxDistanceKm * 1000;
  const results: VisiblePeak[] = [];

  for (const peak of peaks) {
    const demEleM = sampleElevation(peak.lat, peak.lon);
    const resolvedEleM = resolvePeakElevationM(peak.eleM, demEleM);
    const enu = toLocalENU(
      obsLat,
      obsLon,
      obsElevM,
      peak.lat,
      peak.lon,
      resolvedEleM,
    );

    if (enu.distM < 180 || enu.distM > maxDistM) continue;

    const peakAngleRad = Math.atan2(enu.y, enu.distM);
    let maxBlockingAngleRad = -Infinity;

    // Skip immediate observer foreground and summit apron
    const endDistM = Math.max(120, enu.distM - 300);
    let t = 120;
    while (t < endDistM) {
      const samplePos = destinationLatLon(obsLat, obsLon, enu.bearingDeg, t);
      const terrainH = sampleElevation(samplePos.lat, samplePos.lon);
      const apparentH = terrainH - obsElevM - curvatureRefractionDropM(t);
      const angleRad = Math.atan2(apparentH, t);
      if (angleRad > maxBlockingAngleRad) {
        maxBlockingAngleRad = angleRad;
      }
      t += clamp(t * 0.012, 40, 600);
    }

    const clearanceDeg =
      maxBlockingAngleRad === -Infinity
        ? 5.0
        : radToDeg(peakAngleRad - maxBlockingAngleRad);
    // Allow 0.18° tolerance for DEM grid quantization on sharp peaks/ridges
    const visible = clearanceDeg >= -0.18;

    results.push({
      ...peak,
      resolvedEleM,
      distM: enu.distM,
      bearingDeg: enu.bearingDeg,
      apparentElevDeg: enu.apparentElevDeg,
      x: enu.x,
      y: enu.y,
      z: enu.z,
      visible,
      horizonClearanceDeg: clearanceDeg,
      importance: scorePeakImportance(peak, resolvedEleM, enu.distM),
    });
  }

  results.sort((a, b) => b.importance - a.importance);
  return results;
}
