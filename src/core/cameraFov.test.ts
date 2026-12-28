import { describe, expect, it } from 'vitest';
import {
  computeEffectiveVerticalFovDeg,
  DEFAULT_BASE_LONG_EDGE_FOV_DEG,
  inferBaseLongEdgeFovDeg,
} from './cameraFov';

describe('cameraFov auto-calibration', () => {
  it('keeps full long-edge vertical FOV on tall portrait phone screens (9:16 video on 9:20 screen)', () => {
    const vFov = computeEffectiveVerticalFovDeg({
      baseLongEdgeFovDeg: 67,
      videoWidth: 1080,
      videoHeight: 1920,
      viewportWidth: 390,
      viewportHeight: 844,
      zoom: 1,
    });
    expect(vFov).toBeCloseTo(67, 2);
  });

  it('reduces vertical FOV accurately in landscape (16:9 video on 20:9 screen)', () => {
    const vFov = computeEffectiveVerticalFovDeg({
      baseLongEdgeFovDeg: 67,
      videoWidth: 1920,
      videoHeight: 1080,
      viewportWidth: 844,
      viewportHeight: 390,
      zoom: 1,
    });
    // Landscape short-edge + top/bottom object-fit:cover crop => ~34–38°
    expect(vFov).toBeGreaterThan(30);
    expect(vFov).toBeLessThan(42);
  });

  it('scales FOV with zoom and round-trips base long-edge calibration cleanly', () => {
    const vFov2x = computeEffectiveVerticalFovDeg({
      baseLongEdgeFovDeg: DEFAULT_BASE_LONG_EDGE_FOV_DEG,
      videoWidth: 1080,
      videoHeight: 1920,
      viewportWidth: 390,
      viewportHeight: 844,
      zoom: 2,
    });
    expect(vFov2x).toBeCloseTo(36.62, 1);

    const inferred = inferBaseLongEdgeFovDeg(vFov2x, 1080, 1920, 390, 844, 2);
    expect(inferred).toBeCloseTo(DEFAULT_BASE_LONG_EDGE_FOV_DEG, 2);
  });
});
