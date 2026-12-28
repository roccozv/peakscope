import { getCachedDemTile, setCachedDemTile, tileCacheKey } from './cache';
import {
  clamp,
  cleanElevationSpikes,
  decodeTerrariumRGB,
  degToRad,
  latLonToTile,
  latLonToTileFloat,
  type TileCoord,
} from './geo';

export const TERRARIUM_TILE_SIZE = 256;
export const TERRARIUM_URL =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

export interface RingPlan {
  z: number;
  radiusKm: number;
  tiles: TileCoord[];
}

function collectTilesInRadius(
  lat: number,
  lon: number,
  z: number,
  radiusKm: number,
): TileCoord[] {
  const kmPerDegLat = 111.32;
  const cosLat = Math.max(0.2, Math.cos(degToRad(lat)));
  const kmPerDegLon = 111.32 * cosLat;

  const dLat = radiusKm / kmPerDegLat;
  const dLon = radiusKm / kmPerDegLon;

  const minLat = clamp(lat - dLat, -85, 85);
  const maxLat = clamp(lat + dLat, -85, 85);
  const n = 2 ** z;

  const topLeft = latLonToTile(maxLat, lon - dLon, z);
  const bottomRight = latLonToTile(minLat, lon + dLon, z);

  // Handle wraparound safely if ever crossing antimeridian
  const fMinX = latLonToTileFloat(lat, lon - dLon, z).x;
  const fMaxX = latLonToTileFloat(lat, lon + dLon, z).x;
  const startX = Math.floor(fMinX);
  const endX = Math.floor(fMaxX);

  const tiles: TileCoord[] = [];
  for (let y = topLeft.y; y <= bottomRight.y; y++) {
    for (let x = startX; x <= endX; x++) {
      const wrappedX = ((x % n) + n) % n;
      tiles.push({ z, x: wrappedX, y });
    }
  }
  return tiles;
}

/**
 * Concentric DEM ring plan around observer:
 * - Ring 2 (z=8): ~150 km distant horizon massifs
 * - Ring 1 (z=10): ~45 km mid-range ridges
 * - Ring 0 (z=12): ~12 km crisp foreground silhouettes
 */
export function planConcentricTiles(lat: number, lon: number): {
  coarse: TileCoord[];
  fine: TileCoord[];
} {
  const ringZ8 = collectTilesInRadius(lat, lon, 8, 155);
  const ringZ10 = collectTilesInRadius(lat, lon, 10, 46);
  const ringZ12 = collectTilesInRadius(lat, lon, 12, 12);
  return {
    coarse: [...ringZ8, ...ringZ10],
    fine: ringZ12,
  };
}

/** Decodes a Terrarium PNG ArrayBuffer to a spike-cleaned Float32Array(256*256). */
export async function decodeTerrariumBuffer(
  buffer: ArrayBuffer,
): Promise<Float32Array> {
  const blob = new Blob([buffer], { type: 'image/png' });
  const bitmap = await createImageBitmap(blob);

  let data: Uint8ClampedArray;
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(TERRARIUM_TILE_SIZE, TERRARIUM_TILE_SIZE);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not initialize OffscreenCanvas 2D context');
    ctx.drawImage(bitmap, 0, 0, TERRARIUM_TILE_SIZE, TERRARIUM_TILE_SIZE);
    data = ctx.getImageData(0, 0, TERRARIUM_TILE_SIZE, TERRARIUM_TILE_SIZE).data;
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = TERRARIUM_TILE_SIZE;
    canvas.height = TERRARIUM_TILE_SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not initialize Canvas 2D context');
    ctx.drawImage(bitmap, 0, 0, TERRARIUM_TILE_SIZE, TERRARIUM_TILE_SIZE);
    data = ctx.getImageData(0, 0, TERRARIUM_TILE_SIZE, TERRARIUM_TILE_SIZE).data;
  }
  bitmap.close();

  const elev = new Float32Array(TERRARIUM_TILE_SIZE * TERRARIUM_TILE_SIZE);
  for (let i = 0, p = 0; i < elev.length; i++, p += 4) {
    elev[i] = decodeTerrariumRGB(data[p], data[p + 1], data[p + 2]);
  }
  return cleanElevationSpikes(elev, TERRARIUM_TILE_SIZE, 160);
}

/** Fetches a single Terrarium tile with IndexedDB read-through caching. */
export async function fetchAndDecodeTile(
  coord: TileCoord,
): Promise<Float32Array | null> {
  const key = tileCacheKey(coord.z, coord.x, coord.y);
  let buffer = await getCachedDemTile(key);
  if (!buffer) {
    const url = TERRARIUM_URL.replace('{z}', String(coord.z))
      .replace('{x}', String(coord.x))
      .replace('{y}', String(coord.y));
    const resp = await fetch(url, { mode: 'cors' });
    if (!resp.ok) return null;
    buffer = await resp.arrayBuffer();
    await setCachedDemTile(key, buffer.slice(0));
  }
  return decodeTerrariumBuffer(buffer);
}

/** Multi-resolution elevation grid supporting bilinear sampling across z12 -> z10 -> z8. */
export class ElevationGrid {
  private readonly tiles = new Map<string, Float32Array>();
  private readonly zoomsDesc = [12, 10, 8];

  setTile(z: number, x: number, y: number, data: Float32Array): void {
    this.tiles.set(tileCacheKey(z, x, y), data);
  }

  hasTile(z: number, x: number, y: number): boolean {
    return this.tiles.has(tileCacheKey(z, x, y));
  }

  get tileCount(): number {
    return this.tiles.size;
  }

  /** Samples elevation in meters at (lat, lon) using highest-resolution cached zoom. */
  sampleElevation = (lat: number, lon: number): number => {
    for (const z of this.zoomsDesc) {
      const val = this.sampleAtZoom(lat, lon, z);
      if (val !== null) return val;
    }
    return 0;
  };

  private sampleAtZoom(lat: number, lon: number, z: number): number | null {
    const n = 2 ** z;
    const f = latLonToTileFloat(lat, lon, z);
    const tx = ((Math.floor(f.x) % n) + n) % n;
    const ty = clamp(Math.floor(f.y), 0, n - 1);
    const tile = this.tiles.get(tileCacheKey(z, tx, ty));
    if (!tile) return null;

    const px = clamp((f.x - Math.floor(f.x)) * (TERRARIUM_TILE_SIZE - 1), 0, TERRARIUM_TILE_SIZE - 1);
    const py = clamp((f.y - Math.floor(f.y)) * (TERRARIUM_TILE_SIZE - 1), 0, TERRARIUM_TILE_SIZE - 1);

    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const x1 = Math.min(x0 + 1, TERRARIUM_TILE_SIZE - 1);
    const y1 = Math.min(y0 + 1, TERRARIUM_TILE_SIZE - 1);
    const dx = px - x0;
    const dy = py - y0;

    const s00 = tile[y0 * TERRARIUM_TILE_SIZE + x0];
    const s10 = tile[y0 * TERRARIUM_TILE_SIZE + x1];
    const s01 = tile[y1 * TERRARIUM_TILE_SIZE + x0];
    const s11 = tile[y1 * TERRARIUM_TILE_SIZE + x1];

    const top = s00 + (s10 - s00) * dx;
    const bot = s01 + (s11 - s01) * dx;
    return top + (bot - top) * dy;
  }
}

/** Downloads tiles concurrently with a progress callback. */
export async function loadTilesIntoGrid(
  coords: TileCoord[],
  grid: ElevationGrid,
  concurrency = 8,
  onProgress?: (loaded: number, total: number) => void,
): Promise<void> {
  const needed = coords.filter((c) => !grid.hasTile(c.z, c.x, c.y));
  const total = needed.length;
  if (total === 0) {
    onProgress?.(0, 0);
    return;
  }

  let nextIdx = 0;
  let loaded = 0;

  async function worker() {
    while (nextIdx < needed.length) {
      const idx = nextIdx++;
      const coord = needed[idx];
      try {
        const data = await fetchAndDecodeTile(coord);
        if (data) {
          grid.setTile(coord.z, coord.x, coord.y, data);
        }
      } catch {
        // Leave missing tile holes to fallback zooms
      } finally {
        loaded++;
        onProgress?.(loaded, total);
      }
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, needed.length) },
    () => worker(),
  );
  await Promise.all(workers);
}
