import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { degToRad } from '../core/geo';
import {
  applyCalibrationOffsetsToQuaternion,
  computeDeviceOrientationQuaternion,
  extractYawPitchRoll,
  getMagneticDeclinationDeg,
  OrientationTracker,
} from './orientation';
import { sunCalcAzimuthToTrueNorthDeg } from './sunMoon';

describe('orientation & astronomy', () => {
  it('maps upright portrait device facing North/East/West/Up correctly', () => {
    const qNorth = computeDeviceOrientationQuaternion(0, 90, 0, 0);
    const north = extractYawPitchRoll(qNorth);
    expect(north.yawDeg).toBeCloseTo(0, 1);
    expect(north.pitchDeg).toBeCloseTo(0, 1);
    expect(north.rollDeg).toBeCloseTo(0, 1);

    const qWest = computeDeviceOrientationQuaternion(90, 90, 0, 0);
    const west = extractYawPitchRoll(qWest);
    expect(west.yawDeg).toBeCloseTo(270, 1);

    const qEast = computeDeviceOrientationQuaternion(270, 90, 0, 0);
    const east = extractYawPitchRoll(qEast);
    expect(east.yawDeg).toBeCloseTo(90, 1);

    const qUp = computeDeviceOrientationQuaternion(0, 105, 0, 0);
    const up = extractYawPitchRoll(qUp);
    expect(up.pitchDeg).toBeCloseTo(15, 1);
  });

  it('matches Three.js YXZ camera rotation sign convention including non-zero roll', () => {
    // Upright facing North, rolled 10° clockwise (top of phone leans right/East)
    const qRolled = computeDeviceOrientationQuaternion(270, 80, 90, 0);
    const ypr = extractYawPitchRoll(qRolled);
    expect(ypr.yawDeg).toBeCloseTo(0, 1);
    expect(ypr.pitchDeg).toBeCloseTo(0, 1);
    expect(ypr.rollDeg).toBeCloseTo(-10, 1);

    // Rebuilding via Three.js YXZ Euler with +rollDeg must reproduce the exact quaternion
    const reconstructed = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(
        degToRad(ypr.pitchDeg),
        degToRad(-ypr.yawDeg),
        degToRad(ypr.rollDeg),
        'YXZ',
      ),
    );
    expect(qRolled.angleTo(reconstructed)).toBeLessThan(0.001);

    // Also test a tilted arbitrary pose with yaw, pitch, and roll simultaneously
    const qArbitrary = computeDeviceOrientationQuaternion(137, 78, 24, 0);
    const ypr2 = extractYawPitchRoll(qArbitrary);
    const reconstructed2 = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(
        degToRad(ypr2.pitchDeg),
        degToRad(-ypr2.yawDeg),
        degToRad(ypr2.rollDeg),
        'YXZ',
      ),
    );
    expect(qArbitrary.angleTo(reconstructed2)).toBeLessThan(0.001);
  });

  it('applies yaw and pitch calibration offsets without distorting camera roll', () => {
    const qBase = computeDeviceOrientationQuaternion(270, 80, 90, 0); // North, rolled -10°
    const qCal = applyCalibrationOffsetsToQuaternion(qBase, 45, 12);
    const ypr = extractYawPitchRoll(qCal);
    expect(ypr.yawDeg).toBeCloseTo(45, 1);
    expect(ypr.pitchDeg).toBeCloseTo(12, 1);
    expect(ypr.rollDeg).toBeCloseTo(-10, 1);
  });

  it('fuses Android relative gyro stream with absolute compass anchor and honors Compass Lock', () => {
    const tracker = new OrientationTracker();
    tracker.updateLocation(-33.4253, -70.6334, 800); // declination ~0..2°

    // Relative gyro starts at arbitrary alpha=0 (yaw=0), while absolute says facing East (alpha=270 -> yaw=90)
    tracker.ingestRelativeOrientation(0, 90, 0, { nowMs: 100 });
    tracker.ingestAbsoluteOrientation(270, 90, 0, 0, 110);

    const s1 = tracker.sample(120);
    expect(s1.usingGyroHold).toBe(true);
    expect(s1.yawDeg).toBeCloseTo(90 + s1.declinationDeg, 1);

    // Lock compass: sudden magnetometer jump in absolute stream MUST NOT move the view
    tracker.compassLocked = true;
    tracker.ingestAbsoluteOrientation(180, 90, 0, 0, 200); // bogus 90° magnetic jump
    tracker.ingestRelativeOrientation(350, 90, 0, { nowMs: 220 }); // true +10° CW pan

    // Sample repeatedly to let SLERP settle
    let s2 = tracker.sample(240);
    for (let t = 260; t <= 600; t += 20) {
      s2 = tracker.sample(t);
    }
    expect(s2.yawDeg).toBeCloseTo(100 + s2.declinationDeg, 1);
  });

  it('computes plausible WMM2025 magnetic declination for Santiago, Chile', () => {
    const dec = getMagneticDeclinationDeg(-33.4253, -70.6334, 800);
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
