import {
  formatBearingCardinal,
  formatDistance,
  formatElevation,
} from '../core/geo';
import type { UnitSystem, VisiblePeak } from '../core/types';

interface PeakSheetProps {
  peak: VisiblePeak;
  units: UnitSystem;
  onClose: () => void;
}

function getWikipediaUrl(wikipediaTag?: string): string | null {
  if (!wikipediaTag) return null;
  const idx = wikipediaTag.indexOf(':');
  if (idx === -1) return null;
  const lang = wikipediaTag.slice(0, idx);
  const title = wikipediaTag.slice(idx + 1).replace(/ /g, '_');
  return `https://${encodeURIComponent(lang)}.wikipedia.org/wiki/${encodeURIComponent(title)}`;
}

export function PeakSheet({ peak, units, onClose }: PeakSheetProps) {
  const wikiUrl = getWikipediaUrl(peak.wikipedia);
  const cardinal = formatBearingCardinal(peak.bearingDeg);

  return (
    <aside className="peak-sheet" role="dialog" aria-label={peak.name}>
      <div className="peak-sheet-top">
        <div>
          <h2 className="peak-sheet-title">{peak.name}</h2>
          <div className="peak-sheet-badges">
            <span className={`mini-badge ${peak.type === 'volcano' ? 'volcano' : ''}`}>
              {peak.type}
            </span>
            <span className={`mini-badge ${peak.visible ? '' : 'hidden-peak'}`}>
              {peak.visible ? 'Line of sight' : 'Occluded by ridge'}
            </span>
          </div>
        </div>
        <button
          id="btn-close-peak-sheet"
          type="button"
          className="icon-chip"
          style={{ minWidth: 32, height: 32, padding: 0 }}
          onClick={onClose}
          aria-label="Close peak details"
        >
          ✕
        </button>
      </div>

      <div className="peak-stats-grid">
        <div className="stat-cell">
          <span className="stat-label">Elevation</span>
          <span className="stat-value">
            {formatElevation(peak.resolvedEleM, units)}
          </span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Distance</span>
          <span className="stat-value">{formatDistance(peak.distM, units)}</span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Bearing</span>
          <span className="stat-value">
            {Math.round(peak.bearingDeg)}° {cardinal}
          </span>
        </div>
      </div>

      <div className="peak-sheet-footer">
        <span className="mono">
          {peak.lat.toFixed(4)}°, {peak.lon.toFixed(4)}°
          {peak.prominenceM !== null
            ? ` · Prom ${formatElevation(peak.prominenceM, units)}`
            : ''}
        </span>
        {wikiUrl && (
          <a
            href={wikiUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="peak-wiki-link"
          >
            Wikipedia ↗
          </a>
        )}
      </div>
    </aside>
  );
}
