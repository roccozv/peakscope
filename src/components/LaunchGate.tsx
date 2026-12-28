interface LaunchGateProps {
  onStartAR: () => void;
  onStartDemo: () => void;
  starting: boolean;
  notice: string | null;
}

export function LaunchGate({
  onStartAR,
  onStartDemo,
  starting,
  notice,
}: LaunchGateProps) {
  return (
    <main className="launch-gate" aria-label="PeakScope AR Launcher">
      <div className="launch-top">
        <div className="brand-mark">
          <img src="./icon.svg" alt="" width={30} height={30} />
          <span>PeakScope AR</span>
        </div>
        <span className="version-tag">OPEN DEM · OSM</span>
      </div>

      <section className="launch-center">
        <h1 className="launch-title">Point at any ridge. Name the summit.</h1>
        <p className="launch-subtitle">
          Real-time terrain silhouette overlays and line-of-sight peak labels
          layered directly onto your camera — free, zero API keys, and cached
          as you hike.
        </p>

        {notice && (
          <div className="launch-alert" role="status">
            {notice}
          </div>
        )}

        <div className="launch-actions">
          <button
            id="btn-start-ar"
            type="button"
            className="btn-primary"
            onClick={onStartAR}
            disabled={starting}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
              <circle cx="12" cy="13" r="3" />
            </svg>
            {starting ? 'Requesting sensors...' : 'Start Live AR'}
          </button>

          <button
            id="btn-start-demo"
            type="button"
            className="btn-secondary"
            onClick={onStartDemo}
            disabled={starting}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m8 3 4 8 5-5 5 15H2L8 3z" />
            </svg>
            Explore Demo View
          </button>
        </div>
      </section>

      <footer className="launch-footer">
        <span>AWS Terrarium Elevation</span>
        <span>OpenStreetMap Peaks</span>
        <span>Drag silhouette to calibrate compass</span>
      </footer>

      <svg
        className="launch-skyline-art"
        viewBox="0 0 1440 420"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="mtnFar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(130,164,196,0.16)" />
            <stop offset="100%" stopColor="rgba(11,15,20,0)" />
          </linearGradient>
          <linearGradient id="mtnNear" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(22,32,44,0.68)" />
            <stop offset="100%" stopColor="rgba(7,10,13,0.92)" />
          </linearGradient>
        </defs>
        {/* Distant range silhouette */}
        <path
          d="M0 320 L110 264 L188 286 L292 184 L388 242 L478 168 L576 238 L668 124 L768 214 L848 162 L960 226 L1060 112 L1178 210 L1278 176 L1366 238 L1440 206 L1440 420 L0 420 Z"
          fill="url(#mtnFar)"
        />
        <path
          d="M0 320 L110 264 L188 286 L292 184 L388 242 L478 168 L576 238 L668 124 L768 214 L848 162 L960 226 L1060 112 L1178 210 L1278 176 L1366 238 L1440 206"
          fill="none"
          stroke="rgba(244,249,255,0.28)"
          strokeWidth="1.5"
        />
        {/* Summit reticle ticks on Cerro graphic */}
        <line
          x1="1060"
          y1="66"
          x2="1060"
          y2="104"
          stroke="rgba(242,169,59,0.58)"
          strokeWidth="1.2"
        />
        <circle cx="1060" cy="112" r="4" fill="#F2A93B" opacity="0.88" />
        {/* Foreground ridge */}
        <path
          d="M0 368 L180 318 L340 342 L512 268 L692 326 L868 256 L1042 332 L1238 284 L1440 346 L1440 420 L0 420 Z"
          fill="url(#mtnNear)"
        />
        <path
          d="M0 368 L180 318 L340 342 L512 268 L692 326 L868 256 L1042 332 L1238 284 L1440 346"
          fill="none"
          stroke="rgba(164,196,226,0.22)"
          strokeWidth="1"
        />
      </svg>
    </main>
  );
}
