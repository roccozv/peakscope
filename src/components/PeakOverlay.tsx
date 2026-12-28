import { formatDistance, formatElevation } from '../core/geo';
import type { ProjectedPeakLabel, UnitSystem } from '../core/types';
import type { AstroMarker } from '../sensors/sunMoon';

export interface ProjectedAstro {
  marker: AstroMarker;
  x: number;
  y: number;
}

interface PeakOverlayProps {
  labels: ProjectedPeakLabel[];
  astroMarkers: ProjectedAstro[];
  selectedPeakId: number | null;
  units: UnitSystem;
  onSelectPeak: (peakId: number) => void;
}

export function PeakOverlay({
  labels,
  astroMarkers,
  selectedPeakId,
  units,
  onSelectPeak,
}: PeakOverlayProps) {
  return (
    <div className="peak-overlay" aria-label="Peak labels">
      <svg className="peak-overlay-svg" aria-hidden="true">
        {labels.map((lbl) => {
          const isSelected = lbl.peak.id === selectedPeakId;
          const stroke = isSelected
            ? '#F2A93B'
            : lbl.peak.visible
              ? 'rgba(244,249,255,0.78)'
              : 'rgba(186,203,220,0.45)';
          const dotFill = isSelected
            ? '#F2A93B'
            : lbl.peak.visible
              ? '#F4F9FF'
              : 'rgba(186,203,220,0.6)';
          return (
            <g key={lbl.peak.id}>
              <line
                x1={lbl.anchorX}
                y1={lbl.anchorY}
                x2={lbl.labelX}
                y2={lbl.labelY}
                stroke={stroke}
                strokeWidth={isSelected ? 1.8 : 1.15}
                strokeDasharray={lbl.peak.visible ? undefined : '3 3'}
              />
              <circle
                cx={lbl.anchorX}
                cy={lbl.anchorY}
                r={isSelected ? 4.2 : 2.8}
                fill={dotFill}
                stroke="rgba(11,16,22,0.8)"
                strokeWidth="1"
              />
            </g>
          );
        })}
      </svg>

      {astroMarkers.map((item) => (
        <div
          key={item.marker.kind}
          className={`astro-badge ${item.marker.kind === 'moon' ? 'moon' : ''}`}
          style={{ left: item.x, top: item.y }}
          aria-label={`${item.marker.label} at ${Math.round(item.marker.azimuthDeg)} degrees`}
        >
          <span>{item.marker.kind === 'sun' ? '☀' : '☾'}</span>
          <span>
            {item.marker.label} · {Math.round(item.marker.azimuthDeg)}°
          </span>
        </div>
      ))}

      {labels.map((lbl) => {
        const isSelected = lbl.peak.id === selectedPeakId;
        const elevText = formatElevation(lbl.peak.resolvedEleM, units);
        const distText = formatDistance(lbl.peak.distM, units);
        return (
          <button
            key={lbl.peak.id}
            id={`peak-pill-${lbl.peak.id}`}
            type="button"
            className={`peak-pill${isSelected ? ' selected' : ''}${
              lbl.peak.visible ? '' : ' occluded'
            }`}
            style={{
              left: lbl.labelX,
              top: lbl.labelY,
              zIndex: isSelected ? 20 : 10 - lbl.tier,
            }}
            onClick={(e) => {
              e.stopPropagation();
              onSelectPeak(lbl.peak.id);
            }}
          >
            <span className="peak-pill-name">{lbl.peak.name}</span>
            <span className="peak-pill-meta">
              {elevText} · {distText}
            </span>
          </button>
        );
      })}
    </div>
  );
}
