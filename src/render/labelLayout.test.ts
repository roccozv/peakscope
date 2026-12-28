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
  eleM = 3000,
  distM = 15_000,
): VisiblePeak {
  return {
    id,
    name,
    lat: 0,
    lon: 0,
    eleM,
    resolvedEleM: eleM,
    type: 'peak',
    prominenceM: 500,
    distM,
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
  it('keeps non-colliding priority peak and respects maxTiers with clean spacing', () => {
    const peaks: VisiblePeak[] = [
      makePeak(1, 'Cerro Minor', 460, 340, 4, true, 1800, 8000),
      makePeak(2, 'Cerro El Plomo', 400, 320, 18, true, 5426, 44_000),
      makePeak(3, 'Occluded Peak', 650, 320, 20, false, 4000, 25_000),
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

    const plomo = layout.find((l) => l.peak.id === 2)!;
    expect(plomo).toBeDefined();
    expect(plomo.tier).toBe(0);
    expect(layout.find((l) => l.peak.id === 3)).toBeUndefined();
    // Adjacent shorter peak either stays below/clear or is omitted rather than floating above El Plomo
    const minor = layout.find((l) => l.peak.id === 1);
    if (minor) {
      expect(minor.labelY).toBeGreaterThanOrEqual(plomo.labelY - 4);
    }
  });

  it('never places a shorter/lower peak above a taller neighbor or covers its summit dot', () => {
    // Regression modeled on user screenshot at -33.452, -70.540
    const peaks: VisiblePeak[] = [
      makePeak(10, 'Cerro La Cruz', 225, 455, 10, true, 2563, 7000),
      makePeak(11, 'Morro La Reina', 155, 470, 8, true, 2110, 5300),
      makePeak(12, 'Cumbre de las Antenas', 180, 466, 9, true, 2295, 6000),
      makePeak(13, 'Alto Cantalao', 238, 520, 6, true, 1543, 4900),
    ];

    const layout = layoutPeakLabels(
      peaks,
      (x, y) => ({ x, y, inFront: true }),
      {
        width: 390,
        height: 844,
        maxDistanceKm: 130,
        showOccluded: false,
        labelDensity: 'balanced',
      },
    );

    const laCruz = layout.find((l) => l.peak.id === 10);
    expect(laCruz).toBeDefined();

    for (const other of layout) {
      if (other.peak.id === laCruz!.peak.id) continue;
      // Shorter/lower peak must NEVER be placed higher (smaller Y) than Cerro La Cruz
      expect(other.labelY).toBeGreaterThanOrEqual(laCruz!.labelY - 4);
      // No other pill may cover Cerro La Cruz's summit dot
      const halfW = other.width * 0.5 + 6;
      const coversDot =
        laCruz!.anchorX >= other.labelX - halfW &&
        laCruz!.anchorX <= other.labelX + halfW &&
        laCruz!.anchorY >= other.labelY - other.height - 6 &&
        laCruz!.anchorY <= other.labelY + 6;
      expect(coversDot).toBe(false);
    }
  });

  it('caps label density cleanly on narrow 390px mobile portrait screens', () => {
    const peaks = Array.from({ length: 16 }, (_, i) =>
      makePeak(i + 1, `Peak ${i + 1}`, 40 + i * 22, 420 + (i % 3) * 18, 20 - i, true, 3000 - i * 80),
    );

    const balanced = layoutPeakLabels(peaks, (x, y) => ({ x, y, inFront: true }), {
      width: 390,
      height: 844,
      maxDistanceKm: 130,
      showOccluded: false,
      labelDensity: 'balanced',
    });
    expect(balanced.length).toBeLessThanOrEqual(6);

    const minimal = layoutPeakLabels(peaks, (x, y) => ({ x, y, inFront: true }), {
      width: 390,
      height: 844,
      maxDistanceKm: 130,
      showOccluded: false,
      labelDensity: 'minimal',
    });
    expect(minimal.length).toBeLessThanOrEqual(3);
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
