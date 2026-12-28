import { describe, expect, it } from 'vitest';
import type { VisiblePeak } from '../core/types';
import { layoutPeakLabels } from './labelLayout';

function makePeak(
  id: number,
  name: string,
  x: number,
  y: number,
  importance: number,
  visible = true,
): VisiblePeak {
  return {
    id,
    name,
    lat: 0,
    lon: 0,
    eleM: 3000,
    resolvedEleM: 3000,
    type: 'peak',
    prominenceM: 500,
    distM: 15_000,
    bearingDeg: 90,
    apparentElevDeg: 8,
    x,
    y,
    z: 0,
    visible,
    horizonClearanceDeg: visible ? 1.5 : -1.0,
    importance,
  };
}

describe('labelLayout', () => {
  it('stacks colliding peak pills vertically without overlap and respects priority', () => {
    const peaks: VisiblePeak[] = [
      makePeak(1, 'Cerro Minor', 400, 320, 4),
      makePeak(2, 'Cerro El Plomo', 405, 320, 18),
      makePeak(3, 'Occluded Peak', 600, 320, 20, false),
    ];

    const layout = layoutPeakLabels(
      peaks,
      (x, y) => ({ x, y, inFront: true }),
      {
        width: 800,
        height: 600,
        maxDistanceKm: 130,
        showOccluded: false,
      },
    );

    expect(layout.length).toBe(2);
    const plomo = layout.find((l) => l.peak.id === 2)!;
    const minor = layout.find((l) => l.peak.id === 1)!;

    // Higher importance peak gets front tier 0; colliding peak lifts to tier 1
    expect(plomo.tier).toBe(0);
    expect(minor.tier).toBeGreaterThan(0);
    expect(minor.labelY).toBeLessThan(plomo.labelY - 36);
  });

  it('includes occluded peaks when showOccluded is enabled', () => {
    const peaks = [makePeak(1, 'Hidden Volcano', 400, 320, 12, false)];
    const layout = layoutPeakLabels(
      peaks,
      (x, y) => ({ x, y, inFront: true }),
      {
        width: 800,
        height: 600,
        maxDistanceKm: 130,
        showOccluded: true,
      },
    );
    expect(layout).toHaveLength(1);
    expect(layout[0].peak.name).toBe('Hidden Volcano');
  });
});
