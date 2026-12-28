import { describe, expect, it } from 'vitest';
import { haversineDistanceM } from './geo';
import type { Peak } from './types';
import { computePeakVisibility } from './visibility';

describe('visibility ray-marching', () => {
  it('marks clear peaks visible and peaks hidden behind a taller ridge occluded', () => {
    const obsLat = 0;
    const obsLon = 0;
    const obsElevM = 1000;

    // Two peaks due North: one clear at 5 km (2000m), one behind a tall ridge at 12 km (1500m)
    const ridgeLat = 0.06; // ~6.67 km North
    const peaks: Peak[] = [
      {
        id: 1,
        name: 'Clear Peak',
        lat: 0.045,
        lon: 0,
        eleM: 2000,
        type: 'peak',
        prominenceM: 500,
      },
      {
        id: 2,
        name: 'Hidden Peak',
        lat: 0.11,
        lon: 0,
        eleM: 1800,
        type: 'peak',
        prominenceM: 300,
      },
      {
        id: 3,
        name: 'Tall Distant Peak',
        lat: 0.14,
        lon: 0,
        eleM: 5000,
        type: 'volcano',
        prominenceM: 1200,
      },
    ];

    const sampleElevation = (lat: number, _lon: number) => {
      const distFromRidge = haversineDistanceM(lat, 0, ridgeLat, 0);
      if (distFromRidge < 450) {
        return 2600; // blocking wall at ~6.67 km (nearest edge ~6.22 km => ~14.4 deg)
      }
      if (haversineDistanceM(lat, 0, 0.045, 0) < 200) return 2000;
      if (haversineDistanceM(lat, 0, 0.11, 0) < 200) return 1800;
      if (haversineDistanceM(lat, 0, 0.14, 0) < 200) return 5200; // ~15.1 deg clears ridge
      return 1000;
    };

    const results = computePeakVisibility(
      obsLat,
      obsLon,
      obsElevM,
      peaks,
      sampleElevation,
      150,
    );

    const byName = new Map(results.map((p) => [p.name, p]));
    expect(byName.get('Clear Peak')?.visible).toBe(true);
    expect(byName.get('Hidden Peak')?.visible).toBe(false);
    expect(byName.get('Hidden Peak')!.horizonClearanceDeg).toBeLessThan(-1);
    expect(byName.get('Tall Distant Peak')?.visible).toBe(true);
  });
});
