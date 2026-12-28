import {
  formatBearingCardinal,
  formatElevation,
  normalizeAngle360,
  shortestAngleDeltaDeg,
} from '../core/geo';
import type { UnitSystem } from '../core/types';

interface CompassTapeProps {
  yawDeg: number;
  pitchDeg: number;
  observerElevM: number | null;
  units: UnitSystem;
  statusText: string;
  statusState: 'loading' | 'ready' | 'error';
  locationLabel: string;
  peakCount: number;
  mode: 'ar' | 'demo';
  onBack: () => void;
}

const TAPE_RANGE_DEG = 56;
const CARDINAL_LABELS: Record<number, string> = {
  0: 'N',
  45: 'NE',
  90: 'E',
  135: 'SE',
  180: 'S',
  225: 'SW',
  270: 'W',
  315: 'NW',
};

export function CompassTape({
  yawDeg,
  pitchDeg,
  observerElevM,
  units,
  statusText,
  statusState,
  locationLabel,
  peakCount,
  mode,
  onBack,
}: CompassTapeProps) {
  const normYaw = normalizeAngle360(yawDeg);
  const cardinal = formatBearingCardinal(normYaw);
  const ticks: Array<{ deg: number; pct: number; label: string; kind: string }> = [];

  for (let d = 0; d < 360; d += 15) {
    const delta = shortestAngleDeltaDeg(d, normYaw);
    if (Math.abs(delta) > TAPE_RANGE_DEG) continue;
    const pct = 50 + (delta / (TAPE_RANGE_DEG * 2)) * 100;
    const isCardinal = d % 90 === 0;
    const isInterCardinal = d % 45 === 0;
    const label = CARDINAL_LABELS[d] ?? String(d).padStart(3, '0');
    const kind = isCardinal ? 'cardinal' : isInterCardinal ? 'major' : 'minor';
    ticks.push({ deg: d, pct, label, kind });
  }

  return (
    <header className="compass-bar">
      <div className="compass-row">
        <button
          id="btn-back-home"
          type="button"
          className="icon-chip"
          onClick={onBack}
          aria-label="Back to start screen"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>

        <div className="compass-tape-wrap" aria-label={`Heading ${Math.round(normYaw)} degrees ${cardinal}`}>
          <div className="compass-tape-ticks">
            {ticks.map((t) => (
              <div
                key={t.deg}
                className={`compass-tick ${t.kind}`}
                style={{ left: `${t.pct}%` }}
              >
                <span className="compass-tick-mark" />
                <span className="compass-tick-label">{t.label}</span>
              </div>
            ))}
          </div>
          <div className="compass-center-indicator">
            <span className="compass-center-caret" />
          </div>
        </div>

        <div className="icon-chip mono" aria-label="Numeric heading">
          <span>{String(Math.round(normYaw) % 360).padStart(3, '0')}°</span>
          <span style={{ color: 'var(--accent-amber)' }}>{cardinal}</span>
        </div>
      </div>

      <div className="compass-readout-row">
        <div className={`telemetry-pill ${mode === 'demo' ? 'accent' : ''}`}>
          <span className={`status-dot ${statusState}`} />
          <strong>{mode === 'demo' ? 'DEMO' : 'LIVE AR'}</strong>
          {mode === 'demo' && (
            <>
              <span>·</span>
              <span className="telemetry-loc">{locationLabel}</span>
            </>
          )}
          {observerElevM !== null && (
            <>
              <span>·</span>
              <span>{formatElevation(observerElevM, units)}</span>
            </>
          )}
          {mode === 'ar' && observerElevM !== null && (
            <>
              <span>·</span>
              <span>{pitchDeg >= 0 ? `+${Math.round(pitchDeg)}°` : `${Math.round(pitchDeg)}°`}</span>
            </>
          )}
          <span>·</span>
          <span>
            {statusState === 'loading' || statusState === 'error'
              ? statusText
              : `${peakCount} peaks`}
          </span>
        </div>
      </div>
    </header>
  );
}
