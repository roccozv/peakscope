export type UnitSystem = 'metric' | 'imperial';

export type AppMode = 'launch' | 'ar' | 'demo';

export interface ObserverLocation {
  lat: number;
  lon: number;
  label?: string;
  defaultYawDeg?: number;
  defaultPitchDeg?: number;
}

export interface Peak {
  id: number;
  name: string;
  lat: number;
  lon: number;
  eleM: number | null;
  type: 'peak' | 'volcano';
  prominenceM: number | null;
  wikipedia?: string;
  wikidata?: string;
}

export interface VisiblePeak extends Peak {
  /** Resolved summit elevation used for LOS & 3D projection (m) */
  resolvedEleM: number;
  /** True horizontal great-circle distance from observer (m) */
  distM: number;
  /** True bearing clockwise from geographic North (0..360 deg) */
  bearingDeg: number;
  /** Apparent vertical elevation angle including curvature & refraction (deg) */
  apparentElevDeg: number;
  /** Local Three.js ENU coordinates (+X East, +Y Up, -Z North) */
  x: number;
  y: number;
  z: number;
  /** Whether line-of-sight clears intervening terrain */
  visible: boolean;
  /** Degrees above max blocking terrain angle (negative if occluded) */
  horizonClearanceDeg: number;
  /** Heuristic display ranking score */
  importance: number;
}

export interface ProjectedPeakLabel {
  peak: VisiblePeak;
  /** Summit screen anchor in CSS px */
  anchorX: number;
  anchorY: number;
  /** Label pill bottom-center position in CSS px */
  labelX: number;
  labelY: number;
  /** Estimated pill dimensions for layout/hit-testing */
  width: number;
  height: number;
  tier: number;
}

export interface TerrainMeshData {
  positions: Float32Array;
  normals: Float32Array;
  elevations: Float32Array;
  dists: Float32Array;
  shades: Float32Array;
  indices: Uint32Array;
  stage: 'coarse' | 'fine';
}

export type LabelDensity = 'minimal' | 'balanced' | 'detailed';
export type DemoTheme = 'alpine' | 'topo';

export interface AppSettings {
  ridgeOpacity: number;
  maxDistanceKm: number;
  elevOffsetM: number;
  showOccluded: boolean;
  showAstro: boolean;
  units: UnitSystem;
  labelDensity: LabelDensity;
  demoTheme: DemoTheme;
  /** User-calibrated 1× rear camera long-edge FOV (deg), persisted per device */
  calibratedBaseFovDeg: number | null;
}

export interface DemoPreset {
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  defaultYawDeg: number;
  defaultPitchDeg: number;
}

export const DEMO_PRESETS: DemoPreset[] = [
  {
    id: 'san-cristobal',
    name: 'Cerro San Cristóbal',
    region: 'Santiago, Chile · Andes',
    lat: -33.4253,
    lon: -70.6334,
    defaultYawDeg: 82,
    defaultPitchDeg: 5,
  },
  {
    id: 'las-torres',
    name: 'Mirador Las Torres',
    region: 'Patagonia, Chile',
    lat: -50.9425,
    lon: -72.959,
    defaultYawDeg: 285,
    defaultPitchDeg: 8,
  },
  {
    id: 'zermatt',
    name: 'Zermatt Valley',
    region: 'Valais Alps, Switzerland',
    lat: 46.0207,
    lon: 7.7491,
    defaultYawDeg: 222,
    defaultPitchDeg: 10,
  },
  {
    id: 'rainier',
    name: 'Paradise Lookout',
    region: 'Mt. Rainier, USA',
    lat: 46.7865,
    lon: -121.7353,
    defaultYawDeg: 348,
    defaultPitchDeg: 9,
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
  ridgeOpacity: 0.9,
  maxDistanceKm: 130,
  elevOffsetM: 0,
  showOccluded: false,
  showAstro: true,
  units: 'metric',
  labelDensity: 'balanced',
  demoTheme: 'alpine',
  calibratedBaseFovDeg: null,
};

export interface WorkerRequestLoad {
  type: 'LOAD_LOCATION';
  requestId: number;
  lat: number;
  lon: number;
  manualElevOffsetM: number;
  maxDistanceKm: number;
}

export interface WorkerRequestRecompute {
  type: 'RECOMPUTE_OFFSET';
  requestId: number;
  manualElevOffsetM: number;
  maxDistanceKm: number;
}

export type WorkerRequest = WorkerRequestLoad | WorkerRequestRecompute;

export type WorkerResponse =
  | {
      type: 'PROGRESS';
      requestId: number;
      stage: 'coarse' | 'fine' | 'peaks';
      loadedTiles: number;
      totalTiles: number;
      message: string;
    }
  | {
      type: 'TERRAIN_READY';
      requestId: number;
      stage: 'coarse' | 'fine';
      observerGroundElevM: number;
      observerElevM: number;
      mesh: TerrainMeshData;
    }
  | {
      type: 'PEAKS_READY';
      requestId: number;
      peaks: VisiblePeak[];
      peakCountTotal: number;
      peakError?: string;
    }
  | {
      type: 'ERROR';
      requestId: number;
      message: string;
    };
