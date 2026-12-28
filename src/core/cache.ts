import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Peak } from './types';

interface PeakScopeDB extends DBSchema {
  demTiles: {
    key: string;
    value: {
      buffer: ArrayBuffer;
      cachedAt: number;
    };
  };
  peakCells: {
    key: string;
    value: {
      peaks: Peak[];
      cachedAt: number;
    };
  };
}

const DB_NAME = 'peakscope-cache-v1';
const DB_VERSION = 1;
const PEAK_CELL_TTL_MS = 14 * 24 * 60 * 60 * 1000;

const memDem = new Map<string, ArrayBuffer>();
const memPeaks = new Map<string, { peaks: Peak[]; cachedAt: number }>();

let dbPromise: Promise<IDBPDatabase<PeakScopeDB> | null> | null = null;

function getDB(): Promise<IDBPDatabase<PeakScopeDB> | null> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    dbPromise = Promise.resolve(null);
    return dbPromise;
  }
  dbPromise = openDB<PeakScopeDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('demTiles')) {
        db.createObjectStore('demTiles');
      }
      if (!db.objectStoreNames.contains('peakCells')) {
        db.createObjectStore('peakCells');
      }
    },
  }).catch(() => null);
  return dbPromise;
}

export function tileCacheKey(z: number, x: number, y: number): string {
  return `${z}/${x}/${y}`;
}

export function peakCellKey(lat: number, lon: number): string {
  const latCell = (Math.round(lat * 2) / 2).toFixed(1);
  const lonCell = (Math.round(lon * 2) / 2).toFixed(1);
  return `${latCell},${lonCell}`;
}

export async function getCachedDemTile(
  key: string,
): Promise<ArrayBuffer | null> {
  const memHit = memDem.get(key);
  if (memHit) return memHit;
  const db = await getDB();
  if (!db) return null;
  try {
    const rec = await db.get('demTiles', key);
    if (rec?.buffer) {
      return rec.buffer;
    }
  } catch {
    return null;
  }
  return null;
}

export async function setCachedDemTile(
  key: string,
  buffer: ArrayBuffer,
): Promise<void> {
  if (memDem.size > 240) {
    const firstKey = memDem.keys().next().value;
    if (firstKey) memDem.delete(firstKey);
  }
  memDem.set(key, buffer);
  const db = await getDB();
  if (!db) return;
  try {
    await db.put('demTiles', { buffer, cachedAt: Date.now() }, key);
  } catch {
    // Ignore quota errors gracefully
  }
}

export async function getCachedPeaks(key: string): Promise<Peak[] | null> {
  const now = Date.now();
  const memHit = memPeaks.get(key);
  if (memHit && now - memHit.cachedAt < PEAK_CELL_TTL_MS) {
    return memHit.peaks;
  }
  const db = await getDB();
  if (!db) return null;
  try {
    const rec = await db.get('peakCells', key);
    if (rec && now - rec.cachedAt < PEAK_CELL_TTL_MS) {
      memPeaks.set(key, rec);
      return rec.peaks;
    }
  } catch {
    return null;
  }
  return null;
}

export async function setCachedPeaks(key: string, peaks: Peak[]): Promise<void> {
  const record = { peaks, cachedAt: Date.now() };
  memPeaks.set(key, record);
  const db = await getDB();
  if (!db) return;
  try {
    await db.put('peakCells', record, key);
  } catch {
    // Ignore quota errors gracefully
  }
}
