import { getMoonPosition, getPosition } from 'suncalc';
import { degToRad, normalizeAngle360, radToDeg } from '../core/geo';

export interface AstroMarker {
  kind: 'sun' | 'moon';
  azimuthDeg: number;
  altitudeDeg: number;
  /** Direction vector in local Three.js ENU frame (100 km radius for projection) */
  x: number;
  y: number;
  z: number;
  label: string;
}

/**
 * Converts suncalc azimuth (radians clockwise from South) to true bearing from North.
 */
export function sunCalcAzimuthToTrueNorthDeg(azimuthRad: number): number {
  return normalizeAngle360(radToDeg(azimuthRad) + 180);
}

function sphericalToENU(azimuthDeg: number, altitudeDeg: number, radiusM = 100_000) {
  const az = degToRad(azimuthDeg);
  const alt = degToRad(altitudeDeg);
  const cosAlt = Math.cos(alt);
  return {
    x: radiusM * cosAlt * Math.sin(az),
    y: radiusM * Math.sin(alt),
    z: -radiusM * cosAlt * Math.cos(az),
  };
}

/**
 * Returns visible Sun and Moon markers (above -2° horizon) for visual calibration checks.
 */
export function getAstroMarkers(
  lat: number,
  lon: number,
  date = new Date(),
): AstroMarker[] {
  const markers: AstroMarker[] = [];

  const sun = getPosition(date, lat, lon);
  const sunAltDeg = radToDeg(sun.altitude);
  if (sunAltDeg > -2) {
    const sunAzDeg = sunCalcAzimuthToTrueNorthDeg(sun.azimuth);
    const pos = sphericalToENU(sunAzDeg, sunAltDeg);
    markers.push({
      kind: 'sun',
      azimuthDeg: sunAzDeg,
      altitudeDeg: sunAltDeg,
      ...pos,
      label: 'Sun',
    });
  }

  const moon = getMoonPosition(date, lat, lon);
  const moonAltDeg = radToDeg(moon.altitude);
  if (moonAltDeg > -2) {
    const moonAzDeg = sunCalcAzimuthToTrueNorthDeg(moon.azimuth);
    const pos = sphericalToENU(moonAzDeg, moonAltDeg);
    markers.push({
      kind: 'moon',
      azimuthDeg: moonAzDeg,
      altitudeDeg: moonAltDeg,
      ...pos,
      label: 'Moon',
    });
  }

  return markers;
}
