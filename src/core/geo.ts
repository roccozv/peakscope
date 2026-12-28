import type { UnitSystem } from './types';

export const EARTH_RADIUS_M = 6_371_008.8;
/** Standard terrestrial atmospheric refraction coefficient */
export const REFRACTION_K = 0.13;
/** Effective Earth radius accounting for refraction */
export const EFFECTIVE_EARTH_RADIUS_M = EARTH_RADIUS_M / (1 - REFRACTION_K);

export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

export function degToRad(deg: number): number {
  return deg * DEG_TO_RAD;
}

export function radToDeg(rad: number): number {
  return rad * RAD_TO_DEG;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function normalizeAngle360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Shortest signed angular difference a - b in [-180, 180] */
export function shortestAngleDeltaDeg(a: number, b: number): number {
  let d = ((a - b) % 360 + 540) % 360 - 180;
  if (d === -180) d = 180;
  return d;
}

export interface TileCoord {
  z: number;
  x: number;
  y: number;
}

/** Converts WGS84 lat/lon to fractional Web Mercator slippy tile coordinates. */
export function latLonToTileFloat(
  lat: number,
  lon: number,
  z: number,
): { x: number; y: number } {
  const n = 2 ** z;
  const clampedLat = clamp(lat, -85.05112878, 85.05112878);
  const latRad = degToRad(clampedLat);
  const x = ((lon + 180) / 360) * n;
  const y =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

export function latLonToTile(lat: number, lon: number, z: number): TileCoord {
  const n = 2 ** z;
  const f = latLonToTileFloat(lat, lon, z);
  return {
    z,
    x: ((Math.floor(f.x) % n) + n) % n,
    y: clamp(Math.floor(f.y), 0, n - 1),
  };
}

/** Converts fractional or integer Web Mercator tile coordinates to WGS84 lat/lon. */
export function tileToLatLon(
  x: number,
  y: number,
  z: number,
): { lat: number; lon: number } {
  const n = 2 ** z;
  const lon = (x / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  return { lat: radToDeg(latRad), lon };
}

export function haversineDistanceM(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const phi1 = degToRad(lat1);
  const phi2 = degToRad(lat2);
  const dPhi = degToRad(lat2 - lat1);
  const dLam = degToRad(lon2 - lon1);
  const s1 = Math.sin(dPhi / 2);
  const s2 = Math.sin(dLam / 2);
  const a = s1 * s1 + Math.cos(phi1) * Math.cos(phi2) * s2 * s2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_M * c;
}

/** Initial true bearing clockwise from geographic North in [0, 360). */
export function initialBearingDeg(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const phi1 = degToRad(lat1);
  const phi2 = degToRad(lat2);
  const dLam = degToRad(lon2 - lon1);
  const y = Math.sin(dLam) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
  return normalizeAngle360(radToDeg(Math.atan2(y, x)));
}

/** Fast spherical forward destination point. */
export function destinationLatLon(
  lat: number,
  lon: number,
  bearingDeg: number,
  distM: number,
): { lat: number; lon: number } {
  const angularDist = distM / EARTH_RADIUS_M;
  const bearing = degToRad(bearingDeg);
  const phi1 = degToRad(lat);
  const lam1 = degToRad(lon);

  const sinPhi1 = Math.sin(phi1);
  const cosPhi1 = Math.cos(phi1);
  const sinAd = Math.sin(angularDist);
  const cosAd = Math.cos(angularDist);

  const sinPhi2 = sinPhi1 * cosAd + cosPhi1 * sinAd * Math.cos(bearing);
  const phi2 = Math.asin(clamp(sinPhi2, -1, 1));
  const lam2 =
    lam1 +
    Math.atan2(
      Math.sin(bearing) * sinAd * cosPhi1,
      cosAd - sinPhi1 * sinPhi2,
    );

  let outLon = radToDeg(lam2);
  if (outLon > 180) outLon -= 360;
  if (outLon < -180) outLon += 360;
  return { lat: radToDeg(phi2), lon: outLon };
}

/** Downward apparent elevation drop caused by Earth curvature minus atmospheric refraction. */
export function curvatureRefractionDropM(horizDistM: number): number {
  return (horizDistM * horizDistM) / (2 * EFFECTIVE_EARTH_RADIUS_M);
}

export interface LocalENUResult {
  x: number;
  y: number;
  z: number;
  distM: number;
  bearingDeg: number;
  apparentElevDeg: number;
}

/**
 * Converts target WGS84 + elevation into the observer's right-handed Three.js ENU frame:
 * +X = East (90°), +Y = Up, -Z = North (0°), +Z = South (180°).
 */
export function toLocalENU(
  obsLat: number,
  obsLon: number,
  obsElevM: number,
  targetLat: number,
  targetLon: number,
  targetElevM: number,
): LocalENUResult {
  const distM = haversineDistanceM(obsLat, obsLon, targetLat, targetLon);
  const bearingDeg = initialBearingDeg(obsLat, obsLon, targetLat, targetLon);
  const azRad = degToRad(bearingDeg);
  const curvDrop = curvatureRefractionDropM(distM);
  const x = distM * Math.sin(azRad);
  const z = -distM * Math.cos(azRad);
  const y = targetElevM - obsElevM - curvDrop;
  const apparentElevDeg = distM > 0.01 ? radToDeg(Math.atan2(y, distM)) : 0;
  return { x, y, z, distM, bearingDeg, apparentElevDeg };
}

/** Converts polar bearing/distance + elevation directly to local ENU (fast path for meshes). */
export function polarToLocalENU(
  bearingDeg: number,
  distM: number,
  obsElevM: number,
  targetElevM: number,
): { x: number; y: number; z: number } {
  const azRad = degToRad(bearingDeg);
  const curvDrop = curvatureRefractionDropM(distM);
  return {
    x: distM * Math.sin(azRad),
    y: targetElevM - obsElevM - curvDrop,
    z: -distM * Math.cos(azRad),
  };
}

/** Decodes AWS/Mapzen Terrarium RGB elevation pixel to meters. */
export function decodeTerrariumRGB(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/**
 * Replaces isolated single-pixel Terrarium spikes where a sample deviates from
 * the median of its 8 neighbors by more than `thresholdM`.
 */
export function cleanElevationSpikes(
  data: Float32Array,
  size: number,
  thresholdM = 150,
): Float32Array {
  const neighbors = new Float32Array(8);
  const out = new Float32Array(data);
  for (let y = 1; y < size - 1; y++) {
    const rowOffset = y * size;
    for (let x = 1; x < size - 1; x++) {
      const idx = rowOffset + x;
      const val = data[idx];
      neighbors[0] = data[idx - size - 1];
      neighbors[1] = data[idx - size];
      neighbors[2] = data[idx - size + 1];
      neighbors[3] = data[idx - 1];
      neighbors[4] = data[idx + 1];
      neighbors[5] = data[idx + size - 1];
      neighbors[6] = data[idx + size];
      neighbors[7] = data[idx + size + 1];
      neighbors.sort();
      const median = (neighbors[3] + neighbors[4]) * 0.5;
      if (Math.abs(val - median) > thresholdM) {
        out[idx] = median;
      }
    }
  }
  return out;
}

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function formatBearingCardinal(deg: number): string {
  const norm = normalizeAngle360(deg);
  return CARDINALS[Math.round(norm / 45) % 8];
}

export function formatElevation(meters: number, units: UnitSystem): string {
  if (units === 'imperial') {
    return `${Math.round(meters * 3.28084).toLocaleString('en-US')} ft`;
  }
  return `${Math.round(meters).toLocaleString('en-US')} m`;
}

export function formatDistance(meters: number, units: UnitSystem): string {
  if (units === 'imperial') {
    const mi = meters / 1609.344;
    return mi < 10 ? `${mi.toFixed(1)} mi` : `${Math.round(mi)} mi`;
  }
  const km = meters / 1000;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}
