import { getCachedPeaks, peakCellKey, setCachedPeaks } from './cache';
import type { Peak } from './types';

export const OVERPASS_MIRRORS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
] as const;

interface OverpassElement {
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
}

/**
 * Parses OSM `ele` tags like "5424", "5,424 m", "14411 ft", or "3200;3205".
 */
export function parseElevationTag(raw?: string): number | null {
  if (!raw) return null;
  const firstPart = raw.split(';')[0].trim().toLowerCase();
  const isFeet = /\b(ft|feet|foot|')\b/.test(firstPart);
  const cleaned = firstPart.replace(/[^0-9.,-]/g, '');
  if (!cleaned) return null;

  // Handle thousands separators like "5,424" or decimal commas like "1234,5"
  let numericStr = cleaned;
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    numericStr = cleaned.replace(/,/g, '');
  } else if (cleaned.includes(',') && !cleaned.includes('.')) {
    numericStr = cleaned.replace(',', '.');
  } else {
    numericStr = cleaned.replace(/,/g, '');
  }

  const val = Number.parseFloat(numericStr);
  if (!Number.isFinite(val)) return null;
  const meters = isFeet ? val * 0.3048 : val;
  if (meters < -500 || meters > 9000) return null;
  return meters;
}

function buildPeakQuery(lat: number, lon: number, radiusM = 120_000): string {
  const latStr = lat.toFixed(4);
  const lonStr = lon.toFixed(4);
  return `[out:json][timeout:12];(node["natural"="peak"]["name"](around:${radiusM},${latStr},${lonStr});node["natural"="volcano"]["name"](around:${radiusM},${latStr},${lonStr}););out body;`;
}

function mapElementsToPeaks(elements: OverpassElement[]): Peak[] {
  const seen = new Set<number>();
  const peaks: Peak[] = [];

  for (const el of elements) {
    if (seen.has(el.id)) continue;
    const tags = el.tags;
    if (!tags?.name || typeof el.lat !== 'number' || typeof el.lon !== 'number') {
      continue;
    }
    seen.add(el.id);

    const name = (tags['name:en'] && tags.name.length > 36 ? tags['name:en'] : tags.name).trim();
    const eleM = parseElevationTag(tags.ele);
    const prominenceM = parseElevationTag(tags.prominence);
    const type: 'peak' | 'volcano' =
      tags.natural === 'volcano' ? 'volcano' : 'peak';

    peaks.push({
      id: el.id,
      name,
      lat: el.lat,
      lon: el.lon,
      eleM,
      type,
      prominenceM,
      wikipedia: tags.wikipedia,
      wikidata: tags.wikidata,
    });
  }

  return peaks;
}

/**
 * Fetches named peaks & volcanoes within 120 km using IndexedDB cell cache
 * and ordered CORS-friendly Overpass mirrors.
 */
export async function fetchPeaksAround(
  lat: number,
  lon: number,
): Promise<{ peaks: Peak[]; fromCache: boolean; error?: string }> {
  const cellKey = peakCellKey(lat, lon);
  const cached = await getCachedPeaks(cellKey);
  if (cached) {
    return { peaks: cached, fromCache: true };
  }

  const query = buildPeakQuery(lat, lon);
  let lastError = 'All Overpass mirrors timed out';

  for (const mirror of OVERPASS_MIRRORS) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10_000);
      try {
        const resp = await fetch(mirror, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          },
          body: new URLSearchParams({ data: query }),
          signal: controller.signal,
        });
        if (!resp.ok) {
          lastError = `${new URL(mirror).hostname} returned HTTP ${resp.status}`;
          continue;
        }
        const json = (await resp.json()) as OverpassResponse;
        const peaks = mapElementsToPeaks(json.elements ?? []);
        await setCachedPeaks(cellKey, peaks);
        return { peaks, fromCache: false };
      } finally {
        clearTimeout(timeoutId);
      }
    } catch (err) {
      lastError =
        err instanceof Error ? err.message : `Failed fetching ${mirror}`;
    }
  }

  return { peaks: [], fromCache: false, error: lastError };
}

/**
 * Scores peak importance for label collision priority.
 * Higher scores win screen space over nearby minor bumps.
 */
export function scorePeakImportance(
  peak: Peak,
  resolvedEleM: number,
  distM: number,
): number {
  let score = resolvedEleM / 300; // 2563m peak => +8.5, 1543m foothill => +5.1
  if (peak.prominenceM !== null) {
    score += Math.min(peak.prominenceM / 180, 12);
  }
  if (peak.wikipedia) score += 7.5;
  if (peak.wikidata) score += 3.5;
  if (peak.type === 'volcano') score += 2.2;
  if (peak.eleM !== null) score += 1.0;

  // Mild distance decay without boosting low foreground bumps over skyline peaks
  const distKm = distM / 1000;
  score -= Math.min(distKm * 0.035, 4.2);

  return score;
}
