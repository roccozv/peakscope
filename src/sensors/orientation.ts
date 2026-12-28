import * as THREE from 'three';
import { magvar } from 'magvar';
import {
  clamp,
  degToRad,
  normalizeAngle360,
  radToDeg,
  shortestAngleDeltaDeg,
} from '../core/geo';

export interface OrientationSample {
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  declinationDeg: number;
  compassHeadingDeg: number | null;
  hasAbsolute: boolean;
  source: 'absolute' | 'compass' | 'relative' | 'none';
}

export type PermissionResult = 'granted' | 'denied' | 'unsupported';

interface DeviceOrientationEventExtended extends DeviceOrientationEvent {
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
}

interface DeviceOrientationEventConstructorExtended {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

const Q_MINUS_90_X = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/**
 * Computes W3C DeviceOrientation quaternion in PeakScope's Three.js ENU frame
 * (+X East, +Y Up, -Z North) and extracts true-frame yaw, pitch, and roll.
 */
export function computeDeviceOrientationQuaternion(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  screenOrientationDeg = 0,
): THREE.Quaternion {
  const euler = new THREE.Euler(
    degToRad(betaDeg),
    degToRad(alphaDeg),
    degToRad(-gammaDeg),
    'YXZ',
  );
  const q = new THREE.Quaternion().setFromEuler(euler);
  q.multiply(Q_MINUS_90_X);
  if (screenOrientationDeg !== 0) {
    const qScreen = new THREE.Quaternion().setFromAxisAngle(
      Z_AXIS,
      degToRad(-screenOrientationDeg),
    );
    q.multiply(qScreen);
  }
  return q;
}

export function extractYawPitchRoll(q: THREE.Quaternion): {
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
} {
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  const yawDeg = normalizeAngle360(radToDeg(Math.atan2(fwd.x, -fwd.z)));
  const pitchDeg = radToDeg(Math.asin(clamp(fwd.y, -1, 1)));

  // Extract camera roll around forward viewing axis relative to world +Y up
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const worldUp = new THREE.Vector3(0, 1, 0);
  const horizRight = new THREE.Vector3()
    .crossVectors(fwd, worldUp)
    .normalize();
  let rollDeg = 0;
  if (horizRight.lengthSq() > 0.001) {
    const camUp = new THREE.Vector3().crossVectors(right, fwd).normalize();
    const sinRoll = right.y;
    const cosRoll = camUp.y;
    rollDeg = radToDeg(Math.atan2(sinRoll, cosRoll));
  }
  return { yawDeg, pitchDeg, rollDeg };
}

/**
 * Returns magnetic declination (degrees, East positive) via WMM2025-2030.
 */
export function getMagneticDeclinationDeg(
  lat: number,
  lon: number,
  elevM = 0,
): number {
  try {
    const dec = magvar(lat, lon, Math.max(0, elevM) / 1000);
    return Number.isFinite(dec) ? dec : 0;
  } catch {
    return 0;
  }
}

/**
 * Requests iOS DeviceOrientation permission inside a user gesture when required.
 */
export async function requestSensorPermissions(): Promise<PermissionResult> {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
    return 'unsupported';
  }
  const doe =
    DeviceOrientationEvent as unknown as DeviceOrientationEventConstructorExtended;
  if (typeof doe.requestPermission === 'function') {
    try {
      const result = await doe.requestPermission();
      return result === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }
  return 'granted';
}

function getScreenOrientationDeg(): number {
  if (typeof window === 'undefined') return 0;
  if (window.screen?.orientation && typeof window.screen.orientation.angle === 'number') {
    return window.screen.orientation.angle;
  }
  const legacy = (window as unknown as { orientation?: number }).orientation;
  return typeof legacy === 'number' ? legacy : 0;
}

/**
 * Tracks mobile device orientation with WMM2025 declination, iOS compass anchoring,
 * SLERP jitter smoothing, Compass Lock (gyro-hold), and drag calibration offsets.
 */
export class OrientationTracker {
  private listening = false;
  private hasReading = false;
  private hasAbsoluteStream = false;
  private compassOffsetDeg = 0;
  private compassAnchored = false;
  private declinationDeg = 0;
  private lastCompassHeading: number | null = null;
  private source: OrientationSample['source'] = 'none';

  private targetQuat = new THREE.Quaternion();
  private smoothQuat = new THREE.Quaternion();
  private hasSmooth = false;
  private screenAngleDeg = 0;

  private readonly onAbsolute = (e: Event) =>
    this.handleEvent(e as DeviceOrientationEventExtended, true);
  private readonly onRelative = (e: Event) => {
    if (this.hasAbsoluteStream) return;
    this.handleEvent(e as DeviceOrientationEventExtended, false);
  };
  private readonly onScreenChange = () => {
    this.screenAngleDeg = getScreenOrientationDeg();
  };

  compassLocked = false;
  dragYawDeg = 0;
  dragPitchDeg = 0;

  updateLocation(lat: number, lon: number, elevM: number): void {
    this.declinationDeg = getMagneticDeclinationDeg(lat, lon, elevM);
  }

  start(): void {
    if (this.listening || typeof window === 'undefined') return;
    this.listening = true;
    this.screenAngleDeg = getScreenOrientationDeg();
    window.addEventListener('deviceorientationabsolute', this.onAbsolute, true);
    window.addEventListener('deviceorientation', this.onRelative, true);
    window.screen?.orientation?.addEventListener?.(
      'change',
      this.onScreenChange,
    );
    window.addEventListener('orientationchange', this.onScreenChange);
  }

  stop(): void {
    if (!this.listening || typeof window === 'undefined') return;
    this.listening = false;
    window.removeEventListener(
      'deviceorientationabsolute',
      this.onAbsolute,
      true,
    );
    window.removeEventListener('deviceorientation', this.onRelative, true);
    window.screen?.orientation?.removeEventListener?.(
      'change',
      this.onScreenChange,
    );
    window.removeEventListener('orientationchange', this.onScreenChange);
  }

  resetCalibration(): void {
    this.dragYawDeg = 0;
    this.dragPitchDeg = 0;
  }

  get active(): boolean {
    return this.hasReading;
  }

  private handleEvent(
    e: DeviceOrientationEventExtended,
    isAbsoluteEvent: boolean,
  ): void {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    if (isAbsoluteEvent && e.absolute !== false) {
      this.hasAbsoluteStream = true;
    }

    const q = computeDeviceOrientationQuaternion(
      e.alpha,
      e.beta,
      e.gamma,
      this.screenAngleDeg,
    );

    const raw = extractYawPitchRoll(q);

    // Handle iOS webkitCompassHeading (magnetic north clockwise)
    if (
      typeof e.webkitCompassHeading === 'number' &&
      Number.isFinite(e.webkitCompassHeading)
    ) {
      const trueHeading = normalizeAngle360(
        e.webkitCompassHeading + this.declinationDeg,
      );
      this.lastCompassHeading = trueHeading;
      const desiredOffset = shortestAngleDeltaDeg(trueHeading, raw.yawDeg);
      if (!this.compassAnchored) {
        this.compassOffsetDeg = desiredOffset;
        this.compassAnchored = true;
      } else if (!this.compassLocked) {
        const diff = shortestAngleDeltaDeg(
          desiredOffset,
          this.compassOffsetDeg,
        );
        this.compassOffsetDeg += diff * 0.02;
      }
      this.source = 'compass';
    } else if (isAbsoluteEvent && e.absolute !== false) {
      // Android absolute orientation is referenced to magnetic north on most devices
      // Apply WMM2025 declination when absolute event fires.
      if (!this.compassAnchored) {
        this.compassOffsetDeg = this.declinationDeg;
        this.compassAnchored = true;
      }
      this.lastCompassHeading = normalizeAngle360(
        raw.yawDeg + this.compassOffsetDeg,
      );
      this.source = 'absolute';
    } else {
      this.source = 'relative';
    }

    this.targetQuat.copy(q);
    this.hasReading = true;
  }

  sample(): OrientationSample {
    if (!this.hasReading) {
      return {
        yawDeg: normalizeAngle360(this.dragYawDeg),
        pitchDeg: clamp(this.dragPitchDeg, -70, 75),
        rollDeg: 0,
        declinationDeg: this.declinationDeg,
        compassHeadingDeg: null,
        hasAbsolute: false,
        source: 'none',
      };
    }

    if (!this.hasSmooth) {
      this.smoothQuat.copy(this.targetQuat);
      this.hasSmooth = true;
    } else {
      this.smoothQuat.slerp(this.targetQuat, 0.28);
    }

    const base = extractYawPitchRoll(this.smoothQuat);
    const totalYawOffset = this.compassOffsetDeg + this.dragYawDeg;

    return {
      yawDeg: normalizeAngle360(base.yawDeg + totalYawOffset),
      pitchDeg: clamp(base.pitchDeg + this.dragPitchDeg, -75, 80),
      rollDeg: base.rollDeg,
      declinationDeg: this.declinationDeg,
      compassHeadingDeg: this.lastCompassHeading,
      hasAbsolute: this.source === 'absolute' || this.source === 'compass',
      source: this.source,
    };
  }
}
