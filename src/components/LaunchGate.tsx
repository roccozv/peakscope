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
      {/* Subtle optical viewfinder corner registration marks */}
      <div className="vf-corners" aria-hidden="true">
        <span className="vf-corner tl" />
        <span className="vf-corner tr" />
        <span className="vf-corner bl" />
        <span className="vf-corner br" />
      </div>

      <header className="launch-top">
        <div className="brand-mark">
          <img src="./icon.svg" alt="" width={28} height={28} />
          <div className="brand-wordmark">
            <span className="brand-title">PEAKSCOPE</span>
            <span className="brand-sub mono">OPTICAL AR // REV 02</span>
          </div>
        </div>
        <span className="version-tag">TERRARIUM · OSM</span>
      </header>

      <section className="launch-center">
        <div className="launch-kicker mono">
          <span className="kicker-dot" aria-hidden="true" />
          <span>TRUE NORTH · LINE-OF-SIGHT · 150 KM RANGE</span>
        </div>

        <h1 className="launch-title">
          POINT AT ANY RIDGE.
          <span className="launch-title-accent">NAME THE SUMMIT.</span>
        </h1>

        <p className="launch-subtitle">
          Precision terrain silhouette overlays and horizon-cleared peak markers
          aligned directly onto your rear camera — open elevation data, offline
          tile caching, zero API keys.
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
              width="17"
              height="17"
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
            <span>{starting ? 'Requesting Sensors...' : 'Launch Live AR'}</span>
          </button>

          <button
            id="btn-start-demo"
            type="button"
            className="btn-secondary"
            onClick={onStartDemo}
            disabled={starting}
          >
            <svg
              width="17"
              height="17"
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
            <span>Explore Panorama Demo</span>
          </button>
        </div>
      </section>

      <footer className="launch-footer mono">
        <div className="launch-specs">
          <span>DEM: AWS TERRARIUM Z8–Z12</span>
          <span className="spec-sep" aria-hidden="true">/</span>
          <span>PEAKS: OPENSTREETMAP</span>
          <span className="spec-sep" aria-hidden="true">/</span>
          <span>GYRO-LOCK + AUTO FOV</span>
        </div>
      </footer>

      <svg
        className="launch-skyline-art"
        viewBox="0 0 1440 420"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="mtnFar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(104,179,224,0.16)" />
            <stop offset="100%" stopColor="rgba(8,11,15,0)" />
          </linearGradient>
          <linearGradient id="mtnNear" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(19,27,38,0.82)" />
            <stop offset="100%" stopColor="rgba(6,8,11,0.96)" />
          </linearGradient>
        </defs>
        {/* Subtle elevation datum grid */}
        <line
          x1="0"
          y1="210"
          x2="1440"
          y2="210"
          stroke="rgba(242,246,250,0.06)"
          strokeDasharray="6 10"
          strokeWidth="1"
        />
        {/* Distant range silhouette */}
        <path
          d="M0 320 L110 264 L188 286 L292 184 L388 242 L478 168 L576 238 L668 124 L768 214 L848 162 L960 226 L1060 112 L1178 210 L1278 176 L1366 238 L1440 206 L1440 420 L0 420 Z"
          fill="url(#mtnFar)"
        />
        <path
          d="M0 320 L110 264 L188 286 L292 184 L388 242 L478 168 L576 238 L668 124 L768 214 L848 162 L960 226 L1060 112 L1178 210 L1278 176 L1366 238 L1440 206"
          fill="none"
          stroke="rgba(242,246,250,0.34)"
          strokeWidth="1.4"
        />
        {/* Summit reticle ticks on distant peak */}
        <line
          x1="1060"
          y1="62"
          x2="1060"
          y2="104"
          stroke="rgba(242,168,50,0.72)"
          strokeWidth="1.2"
        />
        <circle cx="1060" cy="112" r="3.5" fill="#F2A832" />
        <circle
          cx="1060"
          cy="112"
          r="9"
          fill="none"
          stroke="rgba(242,168,50,0.36)"
          strokeWidth="1"
        />
        <line
          x1="668"
          y1="88"
          x2="668"
          y2="118"
          stroke="rgba(242,246,250,0.4)"
          strokeWidth="1"
        />
        <circle cx="668" cy="124" r="2.5" fill="#F2F6FA" opacity="0.72" />
        {/* Foreground ridge */}
        <path
          d="M0 368 L180 318 L340 342 L512 268 L692 326 L868 256 L1042 332 L1238 284 L1440 346 L1440 420 L0 420 Z"
          fill="url(#mtnNear)"
        />
        <path
          d="M0 368 L180 318 L340 342 L512 268 L692 326 L868 256 L1042 332 L1238 284 L1440 346"
          fill="none"
          stroke="rgba(104,179,224,0.28)"
          strokeWidth="1"
        />
      </svg>
    </main>
  );
}
