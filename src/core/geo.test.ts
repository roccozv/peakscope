import { describe, expect, it } from 'vitest';
import {
  cleanElevationSpikes,
  curvatureRefractionDropM,
  decodeTerrariumRGB,
  destinationLatLon,
  formatBearingCardinal,
  formatDistance,
  formatElevation,
  haversineDistanceM,
  initialBearingDeg,
  latLonToTile,
  shortestAngleDeltaDeg,
  tileToLatLon,
  toLocalENU,
} from './geo';

describe('geo math', () => {
  it('computes accurate Santiago to Cerro El Plomo distance and bearing', () => {
    // Cerro San Cristóbal (-33.4253, -70.6334) -> Cerro El Plomo (-33.2328, -70.2122)
    const dist = haversineDistanceM(-33.4253, -70.6334, -33.2328, -70.2122);
    const bearing = initialBearingDeg(-33.4253, -70.6334, -33.2328, -70.2122);

    expect(dist / 1000).toBeGreaterThan(42);
    expect(dist / 1000).toBeLessThan(47);
    expect(bearing).toBeGreaterThan(55);
    expect(bearing).toBeLessThan(68); // ENE of Santiago
  });

  it('maps ENU directions to Three.js right-handed axes (+X East, +Y Up, -Z North)', () => {
    const north = toLocalENU(0, 0, 100, 0.1, 0, 1000);
    expect(north.z).toBeLessThan(-10_000);
    expect(Math.abs(north.x)).toBeLessThan(10);
    expect(north.y).toBeGreaterThan(800);
    expect(north.bearingDeg).toBeCloseTo(0, 1);

    const east = toLocalENU(0, 0, 100, 0, 0.1, 1000);
    expect(east.x).toBeGreaterThan(10_000);
    expect(Math.abs(east.z)).toBeLessThan(10);
    expect(east.bearingDeg).toBeCloseTo(90, 1);
  });

  it('applies Earth curvature plus refraction drop accurately at 50 km and 100 km', () => {
    const drop50 = curvatureRefractionDropM(50_000);
    const drop100 = curvatureRefractionDropM(100_000);
    expect(drop50).toBeCloseTo(170.7, 0);
    expect(drop100).toBeCloseTo(682.8, 0);
    expect(drop100 / drop50).toBeCloseTo(4, 5);
  });

  it('round-trips slippy Web Mercator tile coordinates', () => {
    const lat = -33.4253;
    const lon = -70.6334;
    const tile = latLonToTile(lat, lon, 10);
    const tl = tileToLatLon(tile.x, tile.y, 10);
    const br = tileToLatLon(tile.x + 1, tile.y + 1, 10);
    expect(lat).toBeLessThanOrEqual(tl.lat);
    expect(lat).toBeGreaterThanOrEqual(br.lat);
    expect(lon).toBeGreaterThanOrEqual(tl.lon);
    expect(lon).toBeLessThanOrEqual(br.lon);
  });

  it('round-trips spherical destinationLatLon', () => {
    const dest = destinationLatLon(-33.4253, -70.6334, 82, 25_000);
    expect(haversineDistanceM(-33.4253, -70.6334, dest.lat, dest.lon)).toBeCloseTo(
      25_000,
      0,
    );
    expect(initialBearingDeg(-33.4253, -70.6334, dest.lat, dest.lon)).toBeCloseTo(
      82,
      1,
    );
  });

  it('decodes Terrarium RGB and cleans single-pixel spikes', () => {
    expect(decodeTerrariumRGB(128, 0, 0)).toBeCloseTo(0, 4);
    expect(decodeTerrariumRGB(131, 232, 0)).toBeCloseTo(1000, 4);

    const grid = new Float32Array(25).fill(1000);
    grid[12] = 4500; // artificial single-pixel spike
    const cleaned = cleanElevationSpikes(grid, 5, 150);
    expect(cleaned[12]).toBe(1000);
    expect(cleaned[6]).toBe(1000);
  });

  it('computes shortest angle deltas and formatters cleanly', () => {
    expect(shortestAngleDeltaDeg(10, 350)).toBeCloseTo(20, 5);
    expect(shortestAngleDeltaDeg(350, 10)).toBeCloseTo(-20, 5);
    expect(formatBearingCardinal(0)).toBe('N');
    expect(formatBearingCardinal(88)).toBe('E');
    expect(formatBearingCardinal(359)).toBe('N');
    expect(formatElevation(1000, 'metric')).toBe('1,000 m');
    expect(formatElevation(1000, 'imperial')).toBe('3,281 ft');
    expect(formatDistance(15400, 'metric')).toBe('15 km');
    expect(formatDistance(4200, 'metric')).toBe('4.2 km');
  });
});
