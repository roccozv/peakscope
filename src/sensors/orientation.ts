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
  /** Final world-aligned camera quaternion in Three.js ENU (+X East, +Y Up, -Z North) */
  quaternion: THREE.Quaternion;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  declinationDeg: number;
  compassHeadingDeg: number | null;
  hasAbsolute: boolean;
  /** Whether gyro+accel relative stream is driving smooth motion */
  usingGyroHold: boolean;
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
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/**
 * Computes W3C DeviceOrientation quaternion in PeakScope's Three.js ENU frame
 * (+X East, +Y Up, -Z North) representing the rear camera's orientation.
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

/**
 * Extracts yaw (0..360° clockwise from True North), pitch (-90..90° up positive),
 * and camera roll (matching Three.js YXZ `camera.rotation.z` sign convention).
 */
export function extractYawPitchRoll(q: THREE.Quaternion): {
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
} {
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  const yawDeg = normalizeAngle360(radToDeg(Math.atan2(fwd.x, -fwd.z)));
  const pitchDeg = radToDeg(Math.asin(clamp(fwd.y, -1, 1)));

  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const horizRight = new THREE.Vector3().crossVectors(fwd, WORLD_UP);
  let rollDeg = 0;
  if (horizRight.lengthSq() > 1e-5) {
    const camUp = new THREE.Vector3().crossVectors(right, fwd).normalize();
    rollDeg = radToDeg(Math.atan2(right.y, camUp.y));
  }
  return { yawDeg, pitchDeg, rollDeg };
}

/**
 * Applies world-space yaw offset (clockwise from North, degrees) and horizontal-axis
 * pitch offset (up positive, degrees) directly to a camera quaternion without
 * introducing roll distortion or Euler round-trip bugs.
 */
export function applyCalibrationOffsetsToQuaternion(
  baseQuat: THREE.Quaternion,
  yawOffsetDeg: number,
  pitchOffsetDeg: number,
  out = new THREE.Quaternion(),
): THREE.Quaternion {
  out.copy(baseQuat);

  if (Math.abs(yawOffsetDeg) > 1e-5) {
    const qYaw = new THREE.Quaternion().setFromAxisAngle(
      WORLD_UP,
      degToRad(-yawOffsetDeg),
    );
    out.premultiply(qYaw);
  }

  if (Math.abs(pitchOffsetDeg) > 1e-5) {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(out);
    const horizRight = new THREE.Vector3().crossVectors(fwd, WORLD_UP);
    if (horizRight.lengthSq() > 1e-5) {
      horizRight.normalize();
      const qPitch = new THREE.Quaternion().setFromAxisAngle(
        horizRight,
        degToRad(pitchOffsetDeg),
      );
      out.premultiply(qPitch);
    }
  }

  return out.normalize();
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
  if (
    window.screen?.orientation &&
    typeof window.screen.orientation.angle === 'number'
  ) {
    return window.screen.orientation.angle;
  }
  const legacy = (window as unknown as { orientation?: number }).orientation;
  return typeof legacy === 'number' ? legacy : 0;
}

/**
 * Tracks mobile device orientation with:
 * - True 3D quaternion output (eliminating inverted roll & gimbal artifacts)
 * - Dual-stream fusion on Android Chrome: gyro+accel `deviceorientation` drives
 *   silky-smooth motion while `deviceorientationabsolute` anchors True North
 *   (so magnetometer noise never jerks the overlay, and Compass Lock is true gyro-hold)
 * - Dynamic WMM2025 declination (always reflects latest GPS coordinates)
 * - Upright & low-velocity gated compass anchoring (never latches while looking down
 *   or actively panning)
 * - Frame-rate-independent velocity-adaptive SLERP
 */
export class OrientationTracker {
  private listening = false;
  private hasRelativeStream = false;
  private hasAbsoluteStream = false;
  private hasReading = false;

  /**
   * Yaw offset mapping the primary relative quaternion's magnetic/arbitrary frame
   * onto True North. (For absolute-only fallback, this holds 0 and declination is
   * added dynamically.)
   */
  private compassOffsetDeg = 0;
  private compassAnchored = false;
  private declinationDeg = 0;
  private lastCompassHeading: number | null = null;
  private source: OrientationSample['source'] = 'none';

  private relQuat = new THREE.Quaternion();
  private absQuat = new THREE.Quaternion();
  private targetQuat = new THREE.Quaternion();
  private smoothQuat = new THREE.Quaternion();
  private finalQuat = new THREE.Quaternion();
  private prevTargetQuat = new THREE.Quaternion();
  private hasPrevTarget = false;
  private lastEventMs = 0;
  private lastSampleMs = 0;
  private angularSpeedDegPerSec = 0;
  private hasSmooth = false;
  private screenAngleDeg = 0;

  private readonly onAbsolute = (e: Event) =>
    this.handleAbsoluteEvent(e as DeviceOrientationEventExtended);
  private readonly onRelative = (e: Event) =>
    this.handleRelativeEvent(e as DeviceOrientationEventExtended);
  private readonly onScreenChange = () => {
    this.screenAngleDeg = getScreenOrientationDeg();
  };

  compassLocked = false;
  dragYawDeg = 0;
  dragPitchDeg = 0;

  updateLocation(lat: number, lon: number, elevM: number): void {
    const nextDecl = getMagneticDeclinationDeg(lat, lon, elevM);
    const deltaDecl = nextDecl - this.declinationDeg;
    this.declinationDeg = nextDecl;
    // Keep already-anchored relative stream synced with updated GPS declination
    if (this.compassAnchored && this.hasRelativeStream) {
      this.compassOffsetDeg += deltaDecl;
    }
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

  /**
   * Re-anchors the gyro heading to the latest absolute/compass reading and clears
   * manual drag offsets. Best triggered when holding the phone upright.
   */
  reanchorCompass(): void {
    this.compassAnchored = false;
    this.dragYawDeg = 0;
    this.dragPitchDeg = 0;
    if (this.hasAbsoluteStream && this.hasRelativeStream) {
      this.syncRelativeToAbsolute(true);
    }
  }

  get active(): boolean {
    return this.hasReading;
  }

  private updateMotionRate(q: THREE.Quaternion, nowMs: number): void {
    if (this.hasPrevTarget && nowMs > this.lastEventMs) {
      const dt = (nowMs - this.lastEventMs) / 1000;
      if (dt > 0.002 && dt < 0.5) {
        const angleDeg = radToDeg(this.prevTargetQuat.angleTo(q));
        const instSpeed = angleDeg / dt;
        this.angularSpeedDegPerSec =
          this.angularSpeedDegPerSec * 0.7 + instSpeed * 0.3;
      }
    }
    this.prevTargetQuat.copy(q);
    this.hasPrevTarget = true;
    this.lastEventMs = nowMs;
  }

  /**
   * Anchors or gently nudges the smooth gyro-only `relQuat` yaw toward `absQuat`
   * (True North = magnetic absolute + WMM declination), only when upright & steady.
   */
  private syncRelativeToAbsolute(forceAnchor = false): void {
    const absYpr = extractYawPitchRoll(this.absQuat);
    const relYpr = extractYawPitchRoll(this.relQuat);

    const trueHeading = normalizeAngle360(absYpr.yawDeg + this.declinationDeg);
    this.lastCompassHeading = trueHeading;

    const upright =
      Math.abs(relYpr.pitchDeg) < 55 && Math.abs(relYpr.rollDeg) < 55;
    if (!upright && !forceAnchor) return;

    const desiredOffset = shortestAngleDeltaDeg(trueHeading, relYpr.yawDeg);

    if (!this.compassAnchored || forceAnchor) {
      this.compassOffsetDeg = desiredOffset;
      this.compassAnchored = true;
      return;
    }

    if (this.compassLocked) return;

    // Only softly nudge compass drift when holding relatively steady so panning
    // never triggers magnetometer rubber-banding.
    if (this.angularSpeedDegPerSec < 18) {
      const diff = shortestAngleDeltaDeg(desiredOffset, this.compassOffsetDeg);
      // Reject huge sudden magnetic spikes (>40° jump while still)
      if (Math.abs(diff) < 40) {
        this.compassOffsetDeg += clamp(diff * 0.015, -0.35, 0.35);
      }
    }
  }

  /** Exposed for unit testing and internal event handling */
  ingestAbsoluteOrientation(
    alpha: number,
    beta: number,
    gamma: number,
    screenOrientationDeg = this.screenAngleDeg,
    nowMs = performance.now(),
  ): void {
    const q = computeDeviceOrientationQuaternion(
      alpha,
      beta,
      gamma,
      screenOrientationDeg,
    );
    this.absQuat.copy(q);
    this.hasAbsoluteStream = true;
    this.source = 'absolute';

    if (this.hasRelativeStream) {
      // Android dual-stream: keep relative gyro as primary motion driver, use
      // absolute solely to anchor True North heading.
      this.syncRelativeToAbsolute(false);
    } else {
      // Absolute-only fallback (devices that don't emit non-absolute events)
      this.targetQuat.copy(q);
      this.updateMotionRate(q, nowMs);
      const ypr = extractYawPitchRoll(q);
      this.lastCompassHeading = normalizeAngle360(
        ypr.yawDeg + this.declinationDeg,
      );
      this.hasReading = true;
    }
  }

  /** Exposed for unit testing and internal event handling */
  ingestRelativeOrientation(
    alpha: number,
    beta: number,
    gamma: number,
    opts?: {
      screenOrientationDeg?: number;
      webkitCompassHeading?: number;
      webkitCompassAccuracy?: number;
      absolute?: boolean;
      nowMs?: number;
    },
  ): void {
    const screenDeg = opts?.screenOrientationDeg ?? this.screenAngleDeg;
    const nowMs = opts?.nowMs ?? performance.now();

    // Some browsers fire `deviceorientation` with `absolute: true` when no separate
    // relative gyro stream exists; treat that as absolute unless webkitCompassHeading exists.
    const hasWebkitCompass =
      typeof opts?.webkitCompassHeading === 'number' &&
      Number.isFinite(opts.webkitCompassHeading);

    if (opts?.absolute === true && !hasWebkitCompass) {
      this.ingestAbsoluteOrientation(alpha, beta, gamma, screenDeg, nowMs);
      return;
    }

    const q = computeDeviceOrientationQuaternion(alpha, beta, gamma, screenDeg);
    const wasRelative = this.hasRelativeStream;
    this.relQuat.copy(q);
    this.hasRelativeStream = true;
    this.targetQuat.copy(q);
    if (!wasRelative) {
      // Switching from uninitialized or absolute-only into relative gyro stream:
      // snap smoothQuat immediately so changing reference frames never causes a spin.
      this.smoothQuat.copy(q);
      this.hasSmooth = true;
      this.hasPrevTarget = false;
    }
    this.updateMotionRate(q, nowMs);
    this.hasReading = true;

    if (hasWebkitCompass) {
      const acc = opts?.webkitCompassAccuracy;
      const accuracyOk = acc === undefined || (acc >= 0 && acc <= 35);
      const raw = extractYawPitchRoll(q);
      const upright =
        Math.abs(raw.pitchDeg) < 55 && Math.abs(raw.rollDeg) < 55;
      const trueHeading = normalizeAngle360(
        opts!.webkitCompassHeading! + this.declinationDeg,
      );
      this.lastCompassHeading = trueHeading;
      this.source = 'compass';

      if (accuracyOk && upright) {
        const desiredOffset = shortestAngleDeltaDeg(trueHeading, raw.yawDeg);
        if (!this.compassAnchored) {
          this.compassOffsetDeg = desiredOffset;
          this.compassAnchored = true;
        } else if (!this.compassLocked && this.angularSpeedDegPerSec < 18) {
          const diff = shortestAngleDeltaDeg(
            desiredOffset,
            this.compassOffsetDeg,
          );
          if (Math.abs(diff) < 40) {
            this.compassOffsetDeg += clamp(diff * 0.015, -0.35, 0.35);
          }
        }
      }
    } else if (this.hasAbsoluteStream) {
      this.source = 'absolute';
      if (!this.compassAnchored) {
        this.syncRelativeToAbsolute(false);
      }
    } else {
      this.source = 'relative';
    }
  }

  private handleAbsoluteEvent(e: DeviceOrientationEventExtended): void {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    if (e.absolute === false) return;
    this.ingestAbsoluteOrientation(
      e.alpha,
      e.beta,
      e.gamma,
      this.screenAngleDeg,
      performance.now(),
    );
  }

  private handleRelativeEvent(e: DeviceOrientationEventExtended): void {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    this.ingestRelativeOrientation(e.alpha, e.beta, e.gamma, {
      screenOrientationDeg: this.screenAngleDeg,
      webkitCompassHeading: e.webkitCompassHeading,
      webkitCompassAccuracy: e.webkitCompassAccuracy,
      absolute: e.absolute,
      nowMs: performance.now(),
    });
  }

  sample(nowMs = typeof performance !== 'undefined' ? performance.now() : 0): OrientationSample {
    if (!this.hasReading) {
      const yawDeg = normalizeAngle360(this.dragYawDeg);
      const pitchDeg = clamp(this.dragPitchDeg, -70, 75);
      const fallbackQ = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(degToRad(pitchDeg), degToRad(-yawDeg), 0, 'YXZ'),
      );
      return {
        quaternion: fallbackQ,
        yawDeg,
        pitchDeg,
        rollDeg: 0,
        declinationDeg: this.declinationDeg,
        compassHeadingDeg: null,
        hasAbsolute: false,
        usingGyroHold: false,
        source: 'none',
      };
    }

    if (!this.hasSmooth) {
      this.smoothQuat.copy(this.targetQuat);
      this.hasSmooth = true;
      this.lastSampleMs = nowMs;
    } else {
      const dtSec = clamp(
        this.lastSampleMs > 0 ? (nowMs - this.lastSampleMs) / 1000 : 1 / 60,
        0.004,
        0.05,
      );
      this.lastSampleMs = nowMs;

      // Velocity-adaptive exponential smoothing: steady when still, snappy when panning
      const gapDeg = radToDeg(this.smoothQuat.angleTo(this.targetQuat));
      const tau =
        gapDeg > 2.5 ? 0.018 : gapDeg > 0.8 ? 0.035 : 0.062;
      const t = 1 - Math.exp(-dtSec / tau);
      this.smoothQuat.slerp(this.targetQuat, t);
    }

    // For relative-driven tracking (Android dual-stream & iOS), compassOffsetDeg
    // already includes declination. For absolute-only fallback, add declination dynamically.
    const baseYawOffset = this.hasRelativeStream
      ? this.compassOffsetDeg
      : this.declinationDeg;
    const totalYawOffset = baseYawOffset + this.dragYawDeg;

    applyCalibrationOffsetsToQuaternion(
      this.smoothQuat,
      totalYawOffset,
      this.dragPitchDeg,
      this.finalQuat,
    );

    const finalYpr = extractYawPitchRoll(this.finalQuat);

    return {
      quaternion: this.finalQuat.clone(),
      yawDeg: finalYpr.yawDeg,
      pitchDeg: clamp(finalYpr.pitchDeg, -85, 85),
      rollDeg: finalYpr.rollDeg,
      declinationDeg: this.declinationDeg,
      compassHeadingDeg: this.lastCompassHeading,
      hasAbsolute: this.source === 'absolute' || this.source === 'compass',
      usingGyroHold: this.hasRelativeStream && this.compassAnchored,
      source: this.source,
    };
  }
}
