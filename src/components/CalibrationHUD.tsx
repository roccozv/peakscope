import { useState, type FormEvent } from 'react';
import { DEMO_PRESETS, type AppSettings, type DemoPreset } from '../core/types';

interface CalibrationHUDProps {
  mode: 'ar' | 'demo';
  vFovDeg: number;
  compassLocked: boolean;
  hasAlignmentOffset: boolean;
  dragYawDeg: number;
  settings: AppSettings;
  activePresetId: string | null;
  onChangeFov: (fov: number) => void;
  onToggleCompassLock: () => void;
  onResetAlignment: () => void;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onSelectPreset: (preset: DemoPreset) => void;
  onApplyCustomCoords: (lat: number, lon: number) => void;
  onSwitchToLiveGPS: () => void;
  showDragHint: boolean;
}

const FOV_PRESETS = [
  { label: '0.5×', fov: 82 },
  { label: '1×', fov: 60 },
  { label: '2×', fov: 32 },
];

export function CalibrationHUD({
  mode,
  vFovDeg,
  compassLocked,
  hasAlignmentOffset,
  dragYawDeg,
  settings,
  activePresetId,
  onChangeFov,
  onToggleCompassLock,
  onResetAlignment,
  onUpdateSettings,
  onSelectPreset,
  onApplyCustomCoords,
  onSwitchToLiveGPS,
  showDragHint,
}: CalibrationHUDProps) {
  const [panel, setPanel] = useState<'none' | 'fov' | 'settings'>('none');
  const [latInput, setLatInput] = useState('-33.4253');
  const [lonInput, setLonInput] = useState('-70.6334');

  const handleCoordSubmit = (e: FormEvent) => {
    e.preventDefault();
    const lat = Number.parseFloat(latInput);
    const lon = Number.parseFloat(lonInput);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -85 &&
      lat <= 85 &&
      lon >= -180 &&
      lon <= 180
    ) {
      onApplyCustomCoords(lat, lon);
      setPanel('none');
    }
  };

  return (
    <div className="hud-bottom">
      {panel === 'fov' && (
        <div className="hud-popover" role="dialog" aria-label="Camera field of view">
          <div className="drawer-header">
            <span className="drawer-title">Camera Field of View (Vertical)</span>
            <span className="control-value">{Math.round(vFovDeg)}°</span>
          </div>
          <div className="control-group">
            <input
              id="input-fov-slider"
              type="range"
              min={20}
              max={95}
              step={1}
              value={Math.round(vFovDeg)}
              onChange={(e) => onChangeFov(Number(e.target.value))}
            />
            <div className="control-label-row">
              <span>Telephoto (20°)</span>
              <span>Ultrawide (95°)</span>
            </div>
          </div>
        </div>
      )}

      {panel === 'settings' && (
        <div className="hud-popover" role="dialog" aria-label="Settings and viewpoints">
          <div className="drawer-header">
            <span className="drawer-title">HUD &amp; Viewpoint Settings</span>
            <button
              type="button"
              className="dock-btn"
              style={{ minWidth: 32, height: 28, padding: '0 8px' }}
              onClick={() => setPanel('none')}
              aria-label="Close settings"
            >
              ✕
            </button>
          </div>

          <div className="control-group">
            <div className="control-label-row">
              <span>Ridge Overlay Opacity</span>
              <span className="control-value">
                {Math.round(settings.ridgeOpacity * 100)}%
              </span>
            </div>
            <input
              id="input-ridge-opacity"
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={settings.ridgeOpacity}
              onChange={(e) =>
                onUpdateSettings({ ridgeOpacity: Number(e.target.value) })
              }
            />
          </div>

          <div className="control-group">
            <div className="control-label-row">
              <span>Peak Range</span>
              <span className="control-value">{settings.maxDistanceKm} km</span>
            </div>
            <input
              id="input-max-distance"
              type="range"
              min={30}
              max={150}
              step={10}
              value={settings.maxDistanceKm}
              onChange={(e) =>
                onUpdateSettings({ maxDistanceKm: Number(e.target.value) })
              }
            />
          </div>

          <div className="control-group">
            <div className="control-label-row">
              <span>Height Offset (tower/ridge)</span>
              <span className="control-value">
                {settings.elevOffsetM >= 0
                  ? `+${settings.elevOffsetM} m`
                  : `${settings.elevOffsetM} m`}
              </span>
            </div>
            <input
              id="input-elev-offset"
              type="range"
              min={-50}
              max={200}
              step={5}
              value={settings.elevOffsetM}
              onChange={(e) =>
                onUpdateSettings({ elevOffsetM: Number(e.target.value) })
              }
            />
          </div>

          <div className="toggle-row">
            <span>Show Hidden Peaks (behind ridges)</span>
            <button
              id="toggle-occluded"
              type="button"
              role="switch"
              aria-checked={settings.showOccluded}
              className={`switch-btn ${settings.showOccluded ? 'on' : ''}`}
              onClick={() =>
                onUpdateSettings({ showOccluded: !settings.showOccluded })
              }
            />
          </div>

          <div className="toggle-row">
            <span>Sun / Moon Calibration Marker</span>
            <button
              id="toggle-astro"
              type="button"
              role="switch"
              aria-checked={settings.showAstro}
              className={`switch-btn ${settings.showAstro ? 'on' : ''}`}
              onClick={() =>
                onUpdateSettings({ showAstro: !settings.showAstro })
              }
            />
          </div>

          <div className="control-group">
            <span className="stat-label">Label Density</span>
            <div className="segmented three">
              {(['minimal', 'balanced', 'detailed'] as const).map((density) => (
                <button
                  key={density}
                  id={`btn-density-${density}`}
                  type="button"
                  className={settings.labelDensity === density ? 'active' : ''}
                  onClick={() => onUpdateSettings({ labelDensity: density })}
                >
                  {density === 'minimal'
                    ? 'Minimal'
                    : density === 'balanced'
                      ? 'Balanced'
                      : 'Detailed'}
                </button>
              ))}
            </div>
          </div>

          <div className="control-group">
            <span className="stat-label">Units</span>
            <div className="segmented">
              <button
                type="button"
                className={settings.units === 'metric' ? 'active' : ''}
                onClick={() => onUpdateSettings({ units: 'metric' })}
              >
                Metric (m / km)
              </button>
              <button
                type="button"
                className={settings.units === 'imperial' ? 'active' : ''}
                onClick={() => onUpdateSettings({ units: 'imperial' })}
              >
                Imperial (ft / mi)
              </button>
            </div>
          </div>

          <div className="control-group">
            <div className="control-label-row">
              <span className="stat-label">Test / Demo Viewpoints</span>
              {mode === 'demo' && (
                <button
                  type="button"
                  className="peak-wiki-link"
                  style={{ fontSize: '0.72rem' }}
                  onClick={() => {
                    onSwitchToLiveGPS();
                    setPanel('none');
                  }}
                >
                  Use Live GPS
                </button>
              )}
            </div>
            <div className="preset-list">
              {DEMO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  id={`preset-${preset.id}`}
                  type="button"
                  className={`preset-btn ${activePresetId === preset.id ? 'active' : ''}`}
                  onClick={() => {
                    onSelectPreset(preset);
                    setLatInput(String(preset.lat));
                    setLonInput(String(preset.lon));
                    setPanel('none');
                  }}
                >
                  <span>{preset.name}</span>
                  <span className="preset-region">{preset.region}</span>
                </button>
              ))}
            </div>
          </div>

          <form className="coord-form" onSubmit={handleCoordSubmit}>
            <input
              aria-label="Latitude"
              className="coord-input"
              placeholder="Lat"
              value={latInput}
              onChange={(e) => setLatInput(e.target.value)}
            />
            <input
              aria-label="Longitude"
              className="coord-input"
              placeholder="Lon"
              value={lonInput}
              onChange={(e) => setLonInput(e.target.value)}
            />
            <button type="submit" className="coord-apply-btn">
              Go
            </button>
          </form>
        </div>
      )}

      {showDragHint && panel === 'none' && (
        <div className="drag-hint">
          {mode === 'ar'
            ? 'Drag silhouette to align · Pinch to zoom'
            : 'Drag to pan · Pinch or scroll for FOV'}
        </div>
      )}

      <nav className="hud-dock" aria-label="AR calibration controls">
        {FOV_PRESETS.map((p) => {
          const isActive = Math.abs(vFovDeg - p.fov) < 3;
          return (
            <button
              key={p.label}
              type="button"
              className={`dock-btn mono ${isActive ? 'active' : ''}`}
              onClick={() => onChangeFov(p.fov)}
              aria-label={`Set lens zoom ${p.label}`}
            >
              {p.label}
            </button>
          );
        })}

        <button
          id="btn-fov-toggle"
          type="button"
          className={`dock-btn mono ${panel === 'fov' ? 'active-soft' : ''}`}
          onClick={() => setPanel(panel === 'fov' ? 'none' : 'fov')}
          aria-label="Adjust field of view"
        >
          {Math.round(vFovDeg)}°
        </button>

        <span className="dock-divider" aria-hidden="true" />

        {mode === 'ar' && (
          <button
            id="btn-compass-lock"
            type="button"
            className={`dock-btn ${compassLocked ? 'active' : ''}`}
            onClick={onToggleCompassLock}
            aria-label={compassLocked ? 'Unlock compass' : 'Lock compass heading'}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {compassLocked ? (
                <>
                  <rect x="3" y="11" width="18" height="11" rx="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </>
              ) : (
                <>
                  <rect x="3" y="11" width="18" height="11" rx="2" />
                  <path d="M7 11V7a5 5 0 0 1 9.9-1" />
                </>
              )}
            </svg>
            <span>{compassLocked ? 'Locked' : 'Lock'}</span>
          </button>
        )}

        {hasAlignmentOffset && mode === 'ar' && (
          <button
            id="btn-reset-align"
            type="button"
            className="dock-btn mono"
            onClick={onResetAlignment}
            aria-label="Reset manual alignment offset"
          >
            {dragYawDeg >= 0 ? `+${Math.round(dragYawDeg)}°` : `${Math.round(dragYawDeg)}°`} ↺
          </button>
        )}

        <button
          id="btn-settings-toggle"
          type="button"
          className={`dock-btn ${panel === 'settings' ? 'active-soft' : ''}`}
          onClick={() => setPanel(panel === 'settings' ? 'none' : 'settings')}
          aria-label="Open settings"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <line x1="4" y1="6" x2="20" y2="6" />
            <circle cx="8" cy="6" r="2" />
            <line x1="4" y1="12" x2="20" y2="12" />
            <circle cx="16" cy="12" r="2" />
            <line x1="4" y1="18" x2="20" y2="18" />
            <circle cx="10" cy="18" r="2" />
          </svg>
          <span>Settings</span>
        </button>
      </nav>
    </div>
  );
}
