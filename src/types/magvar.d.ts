declare module 'magvar' {
  export interface MagneticFieldComponents {
    declination: number;
    inclination: number;
    x: number;
    y: number;
    z: number;
    h: number;
    f: number;
    decimalYear: number;
  }

  /**
   * Computes magnetic declination (degrees, east positive) using WMM2025-2030.
   * @param latitude WGS84 latitude in degrees
   * @param longitude WGS84 longitude in degrees
   * @param altitude Height above MSL in kilometers (default 0)
   * @param when Decimal year or Date (default current UTC time)
   */
  export function magvar(
    latitude: number,
    longitude: number,
    altitude?: number,
    when?: number | Date,
  ): number;

  export function magneticField(
    latitude: number,
    longitude: number,
    altitude?: number,
    when?: number | Date,
  ): MagneticFieldComponents;

  export const MODEL_EPOCH: number;
  export const MODEL_VALID_UNTIL: number;
}
