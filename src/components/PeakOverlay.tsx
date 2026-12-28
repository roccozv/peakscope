import { forwardRef, useImperativeHandle, useRef } from 'react';
import { formatDistance, formatElevation } from '../core/geo';
import type { ProjectedPeakLabel, UnitSystem } from '../core/types';
import type { AstroMarker } from '../sensors/sunMoon';

export interface ProjectedAstro {
  marker: AstroMarker;
  x: number;
  y: number;
}

export interface PeakOverlayHandle {
  /** Synchronously updates pill transforms & SVG summit stems/dots on the WebGL render frame (60-120 Hz) */
  syncPositions: (
    labels: ProjectedPeakLabel[],
    astroMarkers: ProjectedAstro[],
  ) => void;
}

interface PeakOverlayProps {
  labels: ProjectedPeakLabel[];
  astroMarkers: ProjectedAstro[];
  selectedPeakId: number | null;
  units: UnitSystem;
  onSelectPeak: (peakId: number) => void;
}

export const PeakOverlay = forwardRef<PeakOverlayHandle, PeakOverlayProps>(
  function PeakOverlay(
    { labels, astroMarkers, selectedPeakId, units, onSelectPeak },
    ref,
  ) {
    const pillRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
    const lineRefs = useRef<Map<number, SVGLineElement>>(new Map());
    const dotRefs = useRef<Map<number, SVGCircleElement>>(new Map());
    const astroRefs = useRef<Map<string, HTMLDivElement>>(new Map());

    useImperativeHandle(
      ref,
      () => ({
        syncPositions(nextLabels, nextAstro) {
          for (const lbl of nextLabels) {
            const id = lbl.peak.id;
            const pill = pillRefs.current.get(id);
            if (pill) {
              pill.style.transform = `translate3d(${lbl.labelX.toFixed(1)}px, ${lbl.labelY.toFixed(1)}px, 0) translate(-50%, -100%)`;
            }
            const line = lineRefs.current.get(id);
            if (line) {
              line.setAttribute('x1', lbl.anchorX.toFixed(1));
              line.setAttribute('y1', lbl.anchorY.toFixed(1));
              line.setAttribute('x2', lbl.labelX.toFixed(1));
              line.setAttribute('y2', lbl.labelY.toFixed(1));
            }
            const dot = dotRefs.current.get(id);
            if (dot) {
              dot.setAttribute('cx', lbl.anchorX.toFixed(1));
              dot.setAttribute('cy', lbl.anchorY.toFixed(1));
            }
          }

          for (const item of nextAstro) {
            const el = astroRefs.current.get(item.marker.kind);
            if (el) {
              el.style.transform = `translate3d(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
            }
          }
        },
      }),
      [],
    );

    return (
      <div className="peak-overlay" aria-label="Peak labels">
        <svg className="peak-overlay-svg" aria-hidden="true">
          {labels.map((lbl) => {
            const isSelected = lbl.peak.id === selectedPeakId;
            const stroke = isSelected
              ? '#F2A93B'
              : lbl.peak.visible
                ? 'rgba(244,249,255,0.85)'
                : 'rgba(186,203,220,0.45)';
            const dotFill = isSelected
              ? '#F2A93B'
              : lbl.peak.visible
                ? '#F4F9FF'
                : 'rgba(186,203,220,0.6)';
            return (
              <g key={lbl.peak.id}>
                <line
                  ref={(el) => {
                    if (el) lineRefs.current.set(lbl.peak.id, el);
                    else lineRefs.current.delete(lbl.peak.id);
                  }}
                  x1={lbl.anchorX}
                  y1={lbl.anchorY}
                  x2={lbl.labelX}
                  y2={lbl.labelY}
                  stroke={stroke}
                  strokeWidth={isSelected ? 1.8 : 1.2}
                  strokeDasharray={lbl.peak.visible ? undefined : '3 3'}
                />
                <circle
                  ref={(el) => {
                    if (el) dotRefs.current.set(lbl.peak.id, el);
                    else dotRefs.current.delete(lbl.peak.id);
                  }}
                  cx={lbl.anchorX}
                  cy={lbl.anchorY}
                  r={isSelected ? 4.2 : 2.9}
                  fill={dotFill}
                  stroke="rgba(11,16,22,0.85)"
                  strokeWidth="1.1"
                />
              </g>
            );
          })}
        </svg>

        {astroMarkers.map((item) => (
          <div
            key={item.marker.kind}
            ref={(el) => {
              if (el) astroRefs.current.set(item.marker.kind, el);
              else astroRefs.current.delete(item.marker.kind);
            }}
            className={`astro-badge ${item.marker.kind === 'moon' ? 'moon' : ''}`}
            style={{
              transform: `translate3d(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px, 0) translate(-50%, -50%)`,
            }}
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
              ref={(el) => {
                if (el) pillRefs.current.set(lbl.peak.id, el);
                else pillRefs.current.delete(lbl.peak.id);
              }}
              id={`peak-pill-${lbl.peak.id}`}
              type="button"
              className={`peak-pill${isSelected ? ' selected' : ''}${
                lbl.peak.visible ? '' : ' occluded'
              }`}
              style={{
                transform: `translate3d(${lbl.labelX.toFixed(1)}px, ${lbl.labelY.toFixed(1)}px, 0) translate(-50%, -100%)`,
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
  },
);
