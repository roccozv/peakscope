import { describe, expect, it } from 'vitest';
import {
  computeDeviceOrientationQuaternion,
  extractYawPitchRoll,
  getMagneticDeclinationDeg,
} from './orientation';
import { sunCalcAzimuthToTrueNorthDeg } from './sunMoon';

describe('orientation & astronomy', () => {
  it('maps upright portrait device facing North/East/West/Up correctly', () => {
    // Portrait upright facing North: alpha=0, beta=90, gamma=0
    const qNorth = computeDeviceOrientationQuaternion(0, 90, 0, 0);
    const north = extractYawPitchRoll(qNorth);
    expect(north.yawDeg).toBeCloseTo(0, 1);
    expect(north.pitchDeg).toBeCloseTo(0, 1);

    // Turned 90° left (counter-clockwise): alpha=90 => West (270°)
    const qWest = computeDeviceOrientationQuaternion(90, 90, 0, 0);
    const west = extractYawPitchRoll(qWest);
    expect(west.yawDeg).toBeCloseTo(270, 1);

    // Turned 90° right (clockwise): alpha=270 => East (90°)
    const qEast = computeDeviceOrientationQuaternion(270, 90, 0, 0);
    const east = extractYawPitchRoll(qEast);
    expect(east.yawDeg).toBeCloseTo(90, 1);

    // Tilted 15° up above horizon: beta=105 => pitch +15°
    const qUp = computeDeviceOrientationQuaternion(0, 105, 0, 0);
    const up = extractYawPitchRoll(qUp);
    expect(up.pitchDeg).toBeCloseTo(15, 1);
  });

  it('computes plausible WMM2025 magnetic declination for Santiago, Chile', () => {
    const dec = getMagneticDeclinationDeg(-33.4253, -70.6334, 800);
    // Santiago declination in 2025-2027 is around -1° to +2° (near agonic line)
    expect(dec).toBeGreaterThan(-5);
    expect(dec).toBeLessThan(5);
  });

  it('converts suncalc South-based radians to true North degrees', () => {
    expect(sunCalcAzimuthToTrueNorthDeg(0)).toBeCloseTo(180, 4); // South
    expect(sunCalcAzimuthToTrueNorthDeg(Math.PI / 2)).toBeCloseTo(270, 4); // West
    expect(sunCalcAzimuthToTrueNorthDeg(-Math.PI / 2)).toBeCloseTo(90, 4); // East
    expect(sunCalcAzimuthToTrueNorthDeg(Math.PI)).toBeCloseTo(0, 4); // North
  });
});
