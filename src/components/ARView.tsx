import type { Quaternion } from 'three';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  computeEffectiveVerticalFovDeg,
  DEFAULT_BASE_LONG_EDGE_FOV_DEG,
  inferBaseLongEdgeFovDeg,
} from '../core/cameraFov';
import { clamp, haversineDistanceM, normalizeAngle360 } from '../core/geo';
import {
  DEMO_PRESETS,
  type AppSettings,
  type DemoPreset,
  type ObserverLocation,
  type ProjectedPeakLabel,
  type VisiblePeak,
  type WorkerResponse,
} from '../core/types';
import { layoutPeakLabels } from '../render/labelLayout';
import { SilhouetteRenderer } from '../render/SilhouetteRenderer';
import { OrientationTracker } from '../sensors/orientation';
import { getAstroMarkers } from '../sensors/sunMoon';
import TerrainWorker from '../workers/terrain.worker?worker';
import { CalibrationHUD } from './CalibrationHUD';
import { CompassTape } from './CompassTape';
import {
  PeakOverlay,
  type PeakOverlayHandle,
  type ProjectedAstro,
} from './PeakOverlay';
import { PeakSheet } from './PeakSheet';

interface ARViewProps {
  mode: 'ar' | 'demo';
  initialLocation: ObserverLocation;
  cameraStream: MediaStream | null;
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onBack: () => void;
  onRequestLiveAR: () => void;
}

interface MediaTrackCapabilitiesWithZoom extends MediaTrackCapabilities {
  zoom?: { min: number; max: number; step?: number };
}

interface MediaTrackSettingsWithZoom extends MediaTrackSettings {
  zoom?: number;
}

export function ARView({
  mode,
  initialLocation,
  cameraStream,
  settings,
  onUpdateSettings,
  onBack,
  onRequestLiveAR,
}: ARViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const peakOverlayRef = useRef<PeakOverlayHandle | null>(null);
  const rendererRef = useRef<SilhouetteRenderer | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const trackerRef = useRef<OrientationTracker>(new OrientationTracker());
  const requestIdRef = useRef(0);
  const peaksRef = useRef<VisiblePeak[]>([]);
  const settingsRef = useRef<AppSettings>(settings);
  const modeRef = useRef(mode);
  const locationRef = useRef<ObserverLocation>(initialLocation);
  const selectedPeakIdRef = useRef<number | null>(null);

  // Camera state refs for smooth 60-120fps loop without triggering React re-renders per frame
  const demoYawRef = useRef(initialLocation.defaultYawDeg ?? 82);
  const demoPitchRef = useRef(initialLocation.defaultPitchDeg ?? 5);
  const vFovRef = useRef(mode === 'ar' ? DEFAULT_BASE_LONG_EDGE_FOV_DEG : 58);
  const zoomRef = useRef(1);
  const hardwareZoomRef = useRef<{ min: number; max: number } | null>(null);
  const videoDimsRef = useRef<{ w: number; h: number }>({ w: 1080, h: 1920 });
  const isDraggingRef = useRef(false);
  const dragVeilRef = useRef(0);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const lastPinchDistRef = useRef<number | null>(null);
  const lastLoadedCoordsRef = useRef<{ lat: number; lon: number } | null>(null);
  const lastLabelKeyRef = useRef<string>('');
  const lastAstroKeyRef = useRef<string>('');
  const fovSaveTimerRef = useRef<number | null>(null);

  const [location, setLocation] = useState<ObserverLocation>(initialLocation);
  const [activePresetId, setActivePresetId] = useState<string | null>(() => {
    const match = DEMO_PRESETS.find(
      (p) =>
        Math.abs(p.lat - initialLocation.lat) < 0.001 &&
        Math.abs(p.lon - initialLocation.lon) < 0.001,
    );
    return match?.id ?? null;
  });

  const [observerElevM, setObserverElevM] = useState<number | null>(null);
  const [allPeaks, setAllPeaks] = useState<VisiblePeak[]>([]);
  const [visibleCount, setVisibleCount] = useState(0);
  const [statusState, setStatusState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [statusText, setStatusText] = useState('Initializing...');
  const [vFovDeg, setVFovDeg] = useState(
    mode === 'ar' ? DEFAULT_BASE_LONG_EDGE_FOV_DEG : 58,
  );
  const [zoomLevel, setZoomLevel] = useState(1);
  const [digitalVideoScale, setDigitalVideoScale] = useState(1);
  const [minZoom, setMinZoom] = useState(1);
  const [compassLocked, setCompassLocked] = useState(false);
  const [selectedPeakId, setSelectedPeakId] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showDragHint, setShowDragHint] = useState(true);
  const [calibrationToast, setCalibrationToast] = useState<string | null>(null);

  const [hudPose, setHudPose] = useState({
    yawDeg: initialLocation.defaultYawDeg ?? 82,
    pitchDeg: initialLocation.defaultPitchDeg ?? 5,
    dragYawDeg: 0,
    dragPitchDeg: 0,
  });
  const [projectedLabels, setProjectedLabels] = useState<ProjectedPeakLabel[]>([]);
  const [projectedAstro, setProjectedAstro] = useState<ProjectedAstro[]>([]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    locationRef.current = location;
    trackerRef.current.updateLocation(
      location.lat,
      location.lon,
      observerElevM ?? 0,
    );
  }, [location, observerElevM]);

  useEffect(() => {
    selectedPeakIdRef.current = selectedPeakId;
  }, [selectedPeakId]);

  useEffect(() => {
    vFovRef.current = vFovDeg;
  }, [vFovDeg]);

  useEffect(() => {
    trackerRef.current.compassLocked = compassLocked;
  }, [compassLocked]);

  useEffect(() => {
    if (!calibrationToast) return;
    const t = window.setTimeout(() => setCalibrationToast(null), 2400);
    return () => window.clearTimeout(t);
  }, [calibrationToast]);

  useEffect(() => {
    return () => {
      if (fovSaveTimerRef.current !== null) {
        window.clearTimeout(fovSaveTimerRef.current);
      }
    };
  }, []);

  /** Computes effective vertical FOV from base camera sensor FOV, video dims, viewport crop & zoom. */
  const recomputeAutoFov = useCallback(
    (overrideBaseFov?: number | null, overrideZoom?: number) => {
      if (modeRef.current !== 'ar') return;
      const baseFov =
        overrideBaseFov !== undefined
          ? (overrideBaseFov ?? DEFAULT_BASE_LONG_EDGE_FOV_DEG)
          : (settingsRef.current.calibratedBaseFovDeg ??
            DEFAULT_BASE_LONG_EDGE_FOV_DEG);
      const z = overrideZoom ?? zoomRef.current;
      const { w: vw, h: vh } = videoDimsRef.current;
      const eff = computeEffectiveVerticalFovDeg({
        baseLongEdgeFovDeg: baseFov,
        videoWidth: vw,
        videoHeight: vh,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        zoom: z,
      });
      vFovRef.current = eff;
      setVFovDeg(eff);
    },
    [],
  );

  /** Persists a manually fine-tuned FOV as the device's base 1× long-edge FOV (debounced). */
  const persistManualFov = useCallback(
    (nextEffectiveVFov: number) => {
      if (modeRef.current !== 'ar') return;
      const { w: vw, h: vh } = videoDimsRef.current;
      const inferredBase = inferBaseLongEdgeFovDeg(
        nextEffectiveVFov,
        vw,
        vh,
        window.innerWidth,
        window.innerHeight,
        zoomRef.current,
      );
      if (fovSaveTimerRef.current !== null) {
        window.clearTimeout(fovSaveTimerRef.current);
      }
      fovSaveTimerRef.current = window.setTimeout(() => {
        onUpdateSettings({
          calibratedBaseFovDeg: Math.round(inferredBase * 10) / 10,
        });
      }, 280);
    },
    [onUpdateSettings],
  );

  /** Applies zoom in lockstep across both the real camera video and virtual WebGL FOV. */
  const applyARZoom = useCallback(
    async (targetZoom: number) => {
      const hw = hardwareZoomRef.current;
      const track = cameraStream?.getVideoTracks()?.[0];

      if (hw && track && targetZoom >= hw.min && targetZoom <= hw.max) {
        try {
          await track.applyConstraints({
            advanced: [{ zoom: targetZoom } as MediaTrackConstraintSet],
          });
          zoomRef.current = targetZoom;
          setZoomLevel(targetZoom);
          setDigitalVideoScale(1);
          recomputeAutoFov(undefined, targetZoom);
          return;
        } catch {
          // Fall through to digital scale fallback below
        }
      }

      // Digital fallback for >=1× zoom so camera video and WebGL overlay NEVER desync
      const clampedZoom = Math.max(1, targetZoom);
      zoomRef.current = clampedZoom;
      setZoomLevel(clampedZoom);
      setDigitalVideoScale(clampedZoom);
      recomputeAutoFov(undefined, clampedZoom);
    },
    [cameraStream, recomputeAutoFov],
  );

  /** 1-tap Auto-Calibrate: resets camera zoom to 1×, auto-computes FOV, and re-anchors compass. */
  const handleAutoCalibrate = useCallback(() => {
    trackerRef.current.reanchorCompass();
    onUpdateSettings({ calibratedBaseFovDeg: null });
    void applyARZoom(1).then(() => {
      recomputeAutoFov(null, 1);
      setCalibrationToast('Auto-calibrated compass & camera FOV');
    });
  }, [applyARZoom, onUpdateSettings, recomputeAutoFov]);

  // Attach live camera stream to rear video element & inspect real video/zoom capabilities
  useEffect(() => {
    const video = videoRef.current;
    if (!video || mode !== 'ar' || !cameraStream) return;
    video.srcObject = cameraStream;

    const track = cameraStream.getVideoTracks()?.[0];
    if (track) {
      try {
        const caps = track.getCapabilities?.() as
          | MediaTrackCapabilitiesWithZoom
          | undefined;
        if (
          caps?.zoom &&
          typeof caps.zoom.min === 'number' &&
          typeof caps.zoom.max === 'number'
        ) {
          hardwareZoomRef.current = { min: caps.zoom.min, max: caps.zoom.max };
          setMinZoom(caps.zoom.min <= 0.65 ? 0.5 : 1);
        } else {
          hardwareZoomRef.current = null;
          setMinZoom(1);
        }

        const trackSettings = track.getSettings?.() as
          | MediaTrackSettingsWithZoom
          | undefined;
        if (
          trackSettings?.width &&
          trackSettings?.height &&
          trackSettings.width > 0 &&
          trackSettings.height > 0
        ) {
          videoDimsRef.current = {
            w: trackSettings.width,
            h: trackSettings.height,
          };
        }
        if (typeof trackSettings?.zoom === 'number' && trackSettings.zoom > 0) {
          zoomRef.current = trackSettings.zoom;
          setZoomLevel(trackSettings.zoom);
        } else {
          zoomRef.current = 1;
          setZoomLevel(1);
        }
      } catch {
        hardwareZoomRef.current = null;
        setMinZoom(1);
      }
    }

    const syncVideoDims = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        videoDimsRef.current = { w: video.videoWidth, h: video.videoHeight };
        recomputeAutoFov();
      }
    };

    video.addEventListener('loadedmetadata', syncVideoDims);
    video.addEventListener('resize', syncVideoDims);
    video.play().catch(() => {
      // Autoplay handled silently on browsers allowing playsInline muted
    });
    recomputeAutoFov();

    return () => {
      video.removeEventListener('loadedmetadata', syncVideoDims);
      video.removeEventListener('resize', syncVideoDims);
      video.srcObject = null;
    };
  }, [cameraStream, mode, recomputeAutoFov]);

  // Trigger terrain + peak fetch in Web Worker
  const dispatchLoadLocation = useCallback(
    (loc: ObserverLocation, force = false) => {
      const worker = workerRef.current;
      if (!worker) return;
      const last = lastLoadedCoordsRef.current;
      if (
        !force &&
        last &&
        haversineDistanceM(last.lat, last.lon, loc.lat, loc.lon) < 120
      ) {
        return;
      }
      lastLoadedCoordsRef.current = { lat: loc.lat, lon: loc.lon };
      const reqId = ++requestIdRef.current;
      setStatusState('loading');
      setStatusText('Loading terrain...');
      worker.postMessage({
        type: 'LOAD_LOCATION',
        requestId: reqId,
        lat: loc.lat,
        lon: loc.lon,
        manualElevOffsetM: settingsRef.current.elevOffsetM,
        maxDistanceKm: Math.max(150, settingsRef.current.maxDistanceKm),
      });
    },
    [],
  );

  // Start terrain worker lifecycle
  useEffect(() => {
    const worker = new TerrainWorker();
    workerRef.current = worker;

    let terrainStage: 'none' | 'coarse' | 'fine' = 'none';
    let peaksDone = false;

    worker.onerror = (err) => {
      console.error('PeakScope terrain worker error:', err);
      setStatusState('error');
      setStatusText(err.message || 'Terrain worker error');
    };

    worker.onmessageerror = (err) => {
      console.error('PeakScope terrain worker message error:', err);
      setStatusState('error');
      setStatusText('Worker message error');
    };

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.requestId !== requestIdRef.current) return;

      if (msg.type === 'PROGRESS') {
        if (msg.stage === 'coarse' && msg.loadedTiles === 0) {
          terrainStage = 'none';
          peaksDone = false;
        }
        if (!peaksDone || terrainStage === 'none') {
          setStatusState('loading');
          if (msg.totalTiles > 0) {
            setStatusText(
              `${msg.stage === 'coarse' ? 'Horizon' : 'Ridges'} ${msg.loadedTiles}/${msg.totalTiles}`,
            );
          } else {
            setStatusText(msg.message);
          }
        }
      } else if (msg.type === 'TERRAIN_READY') {
        terrainStage = msg.stage;
        rendererRef.current?.setTerrainMesh(msg.mesh, locationRef.current.lat);
        setObserverElevM(msg.observerElevM);
        if (peaksDone) {
          setStatusState('ready');
          setStatusText('Ready');
        } else {
          setStatusState('loading');
          setStatusText('Loading peaks...');
        }
      } else if (msg.type === 'PEAKS_READY') {
        peaksDone = true;
        peaksRef.current = msg.peaks;
        lastLabelKeyRef.current = '';
        setAllPeaks(msg.peaks);
        setVisibleCount(msg.peaks.filter((p) => p.visible).length);

        if (msg.peakError && msg.peaks.length === 0) {
          setStatusState('error');
          setStatusText('Peaks unavailable');
        } else if (terrainStage === 'fine') {
          setStatusState('ready');
          setStatusText('Ready');
        } else {
          setStatusState('loading');
          setStatusText('Refining ridges...');
        }
      } else if (msg.type === 'ERROR') {
        setStatusState('error');
        setStatusText(msg.message);
      }
    };

    // Defer initial fetch by one macrotask so React 19 StrictMode's throwaway mount
    // cancels before firing duplicate Overpass/DEM network requests.
    const startTimer = window.setTimeout(() => {
      dispatchLoadLocation(initialLocation, true);
    }, 0);

    return () => {
      window.clearTimeout(startTimer);
      worker.terminate();
      workerRef.current = null;
    };
    // Run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recompute observer elevation offset & visibility without refetching DEM tiles
  const prevElevOffsetRef = useRef(settings.elevOffsetM);
  useEffect(() => {
    if (prevElevOffsetRef.current === settings.elevOffsetM) return;
    prevElevOffsetRef.current = settings.elevOffsetM;
    const worker = workerRef.current;
    if (!worker || !lastLoadedCoordsRef.current) return;
    const reqId = ++requestIdRef.current;
    worker.postMessage({
      type: 'RECOMPUTE_OFFSET',
      requestId: reqId,
      manualElevOffsetM: settings.elevOffsetM,
      maxDistanceKm: Math.max(150, settings.maxDistanceKm),
    });
  }, [settings.elevOffsetM, settings.maxDistanceKm]);

  // Live GPS watcher when in AR mode
  useEffect(() => {
    if (mode !== 'ar' || !('geolocation' in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const nextLoc: ObserverLocation = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          label: `${pos.coords.latitude.toFixed(3)}°, ${pos.coords.longitude.toFixed(3)}°`,
        };
        setLocation(nextLoc);
        dispatchLoadLocation(nextLoc);
      },
      () => {
        // Keep current fallback coords if GPS momentarily drops on trail
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [mode, dispatchLoadLocation]);

  // Start / stop IMU orientation tracker
  useEffect(() => {
    const tracker = trackerRef.current;
    if (mode === 'ar') {
      tracker.start();
    } else {
      tracker.stop();
    }
    return () => tracker.stop();
  }, [mode]);

  // Three.js WebGL renderer & synchronized 60-120fps render + label-sync loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new SilhouetteRenderer(canvas);
    rendererRef.current = renderer;

    const handleResize = () => {
      renderer.resize(window.innerWidth, window.innerHeight);
      if (modeRef.current === 'ar') {
        recomputeAutoFov();
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    window.screen?.orientation?.addEventListener?.('change', handleResize);

    let rafId = 0;
    let lastHudUpdate = 0;
    let lastAstroCompute = 0;
    let cachedAstro = getAstroMarkers(
      locationRef.current.lat,
      locationRef.current.lon,
    );

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);

      const isAR = modeRef.current === 'ar';
      const tracker = trackerRef.current;

      let yawDeg = demoYawRef.current;
      let pitchDeg = demoPitchRef.current;
      let rollDeg = 0;
      let arQuat: Quaternion | undefined;

      if (isAR) {
        const sample = tracker.sample(now);
        yawDeg = sample.yawDeg;
        pitchDeg = sample.pitchDeg;
        rollDeg = sample.rollDeg;
        arQuat = sample.quaternion;
      }

      // Smoothly animate slight veil + 0° horizon guide when dragging AR overlay
      const veilTarget = isAR && isDraggingRef.current ? 1 : 0;
      dragVeilRef.current += (veilTarget - dragVeilRef.current) * 0.22;

      if (now - lastAstroCompute > 15_000) {
        lastAstroCompute = now;
        cachedAstro = getAstroMarkers(
          locationRef.current.lat,
          locationRef.current.lon,
        );
      }
      const sunMarker = cachedAstro.find((m) => m.kind === 'sun') ?? null;

      renderer.updateCamera({
        quaternion: arQuat,
        yawDeg,
        pitchDeg,
        rollDeg,
        vFovDeg: vFovRef.current,
      });
      renderer.setStyle({
        ridgeOpacity: settingsRef.current.ridgeOpacity,
        demoBackdrop: !isAR,
        demoTheme: settingsRef.current.demoTheme,
        dragVeil: dragVeilRef.current,
        sunDir: sunMarker,
      });
      renderer.render();

      // Project & sync peak labels on EVERY WebGL frame (zero frame lag vs ridges!)
      const w = window.innerWidth;
      const h = window.innerHeight;
      const layout = layoutPeakLabels(
        peaksRef.current,
        (x, y, z) => renderer.projectPoint(x, y, z),
        {
          width: w,
          height: h,
          maxDistanceKm: settingsRef.current.maxDistanceKm,
          showOccluded: settingsRef.current.showOccluded,
          labelDensity: settingsRef.current.labelDensity,
          units: settingsRef.current.units,
          selectedPeakId: selectedPeakIdRef.current,
        },
      );

      const projAstro: ProjectedAstro[] = [];
      if (settingsRef.current.showAstro) {
        for (const marker of cachedAstro) {
          const p = renderer.projectPoint(marker.x, marker.y, marker.z);
          if (
            p.inFront &&
            p.x > 20 &&
            p.x < w - 20 &&
            p.y > 70 &&
            p.y < h - 80
          ) {
            projAstro.push({ marker, x: p.x, y: p.y });
          }
        }
      }

      // Imperatively sync DOM transforms & SVG stems/dots immediately on this frame
      peakOverlayRef.current?.syncPositions(layout, projAstro);

      // Only trigger React state updates for PeakOverlay when the visible set or tier changes
      const labelKey = layout
        .map((l) => `${l.peak.id}:${l.tier}:${l.peak.visible ? 1 : 0}`)
        .join(',');
      if (labelKey !== lastLabelKeyRef.current) {
        lastLabelKeyRef.current = labelKey;
        setProjectedLabels(layout);
      }
      const astroKey = projAstro
        .map((a) => `${a.marker.kind}:${Math.round(a.marker.azimuthDeg)}`)
        .join(',');
      if (astroKey !== lastAstroKeyRef.current) {
        lastAstroKeyRef.current = astroKey;
        setProjectedAstro(projAstro);
      }

      // Throttle compass tape & telemetry text updates to ~25 Hz
      if (now - lastHudUpdate > 40) {
        lastHudUpdate = now;
        setHudPose({
          yawDeg,
          pitchDeg,
          dragYawDeg: tracker.dragYawDeg,
          dragPitchDeg: tracker.dragPitchDeg,
        });
      }
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.screen?.orientation?.removeEventListener?.('change', handleResize);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [recomputeAutoFov]);

  // Auto-fade drag hint after 4.5s or immediately on first interaction
  useEffect(() => {
    const timer = window.setTimeout(() => setShowDragHint(false), 4500);
    return () => window.clearTimeout(timer);
  }, []);

  const dismissHint = useCallback(() => {
    setShowDragHint(false);
  }, []);

  // Pointer drag (pan/align) and 2-finger pinch (FOV calibration)
  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 1) {
      isDraggingRef.current = true;
      setIsDragging(true);
      dismissHint();
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      lastPinchDistRef.current = Math.hypot(
        pts[1].x - pts[0].x,
        pts[1].y - pts[0].y,
      );
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const prev = pointersRef.current.get(e.pointerId);
    if (!prev) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (lastPinchDistRef.current && dist > 10) {
        const ratio = lastPinchDistRef.current / dist;
        const nextFov = clamp(vFovRef.current * ratio, 18, 95);
        vFovRef.current = nextFov;
        setVFovDeg(nextFov);
        persistManualFov(nextFov);
      }
      lastPinchDistRef.current = dist;
      return;
    }

    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    const degPerPx = vFovRef.current / Math.max(window.innerHeight, 320);

    if (mode === 'ar') {
      // Dragging the virtual skyline right aligns ridges that appear to the left
      trackerRef.current.dragYawDeg -= dx * degPerPx;
      trackerRef.current.dragPitchDeg = clamp(
        trackerRef.current.dragPitchDeg + dy * degPerPx,
        -35,
        35,
      );
    } else {
      demoYawRef.current = normalizeAngle360(demoYawRef.current - dx * degPerPx);
      demoPitchRef.current = clamp(
        demoPitchRef.current + dy * degPerPx,
        -45,
        60,
      );
    }
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      lastPinchDistRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      isDraggingRef.current = false;
      setIsDragging(false);
    }
  };

  const handleWheel = (e: ReactWheelEvent<HTMLCanvasElement>) => {
    const nextFov = clamp(vFovRef.current + e.deltaY * 0.04, 18, 95);
    vFovRef.current = nextFov;
    setVFovDeg(nextFov);
    persistManualFov(nextFov);
  };

  const handleSelectPreset = (preset: DemoPreset) => {
    setActivePresetId(preset.id);
    setSelectedPeakId(null);
    const nextLoc: ObserverLocation = {
      lat: preset.lat,
      lon: preset.lon,
      label: preset.name,
      defaultYawDeg: preset.defaultYawDeg,
      defaultPitchDeg: preset.defaultPitchDeg,
    };
    setLocation(nextLoc);
    demoYawRef.current = preset.defaultYawDeg;
    demoPitchRef.current = preset.defaultPitchDeg;
    dispatchLoadLocation(nextLoc, true);
  };

  const handleApplyCustomCoords = (lat: number, lon: number) => {
    setActivePresetId(null);
    setSelectedPeakId(null);
    const nextLoc: ObserverLocation = {
      lat,
      lon,
      label: `${lat.toFixed(3)}°, ${lon.toFixed(3)}°`,
    };
    setLocation(nextLoc);
    dispatchLoadLocation(nextLoc, true);
  };

  const selectedPeak = useMemo(
    () => allPeaks.find((p) => p.id === selectedPeakId) ?? null,
    [allPeaks, selectedPeakId],
  );

  const hasAlignmentOffset =
    Math.abs(hudPose.dragYawDeg) >= 1 || Math.abs(hudPose.dragPitchDeg) >= 1;

  return (
    <main className="ar-viewport">
      {mode === 'ar' && (
        <video
          ref={videoRef}
          className="ar-video"
          style={
            digitalVideoScale > 1.01
              ? { transform: `scale(${digitalVideoScale})` }
              : undefined
          }
          autoPlay
          playsInline
          muted
        />
      )}

      <canvas
        ref={canvasRef}
        className={`ar-webgl-canvas ${isDragging ? 'dragging' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onWheel={handleWheel}
        onClick={() => {
          if (selectedPeakId !== null) setSelectedPeakId(null);
        }}
      />

      {/* Subtle center crosshair reticle */}
      <svg className="ar-reticle" viewBox="0 0 24 24" aria-hidden="true">
        <line x1="12" y1="2" x2="12" y2="7" stroke="#F4F9FF" strokeWidth="1.2" />
        <line x1="12" y1="17" x2="12" y2="22" stroke="#F4F9FF" strokeWidth="1.2" />
        <line x1="2" y1="12" x2="7" y2="12" stroke="#F4F9FF" strokeWidth="1.2" />
        <line x1="17" y1="12" x2="22" y2="12" stroke="#F4F9FF" strokeWidth="1.2" />
      </svg>

      <PeakOverlay
        ref={peakOverlayRef}
        labels={projectedLabels}
        astroMarkers={projectedAstro}
        selectedPeakId={selectedPeakId}
        units={settings.units}
        onSelectPeak={(id) =>
          setSelectedPeakId((prev) => (prev === id ? null : id))
        }
      />

      <CompassTape
        yawDeg={hudPose.yawDeg}
        pitchDeg={hudPose.pitchDeg}
        observerElevM={observerElevM}
        units={settings.units}
        statusText={statusText}
        statusState={statusState}
        locationLabel={
          location.label ?? `${location.lat.toFixed(2)}°, ${location.lon.toFixed(2)}°`
        }
        peakCount={visibleCount}
        mode={mode}
        onBack={onBack}
      />

      {calibrationToast && (
        <div className="calibration-toast" role="status" aria-live="polite">
          {calibrationToast}
        </div>
      )}

      {selectedPeak && (
        <PeakSheet
          peak={selectedPeak}
          units={settings.units}
          onClose={() => setSelectedPeakId(null)}
        />
      )}

      <CalibrationHUD
        mode={mode}
        vFovDeg={vFovDeg}
        zoomLevel={zoomLevel}
        minZoom={minZoom}
        compassLocked={compassLocked}
        hasAlignmentOffset={hasAlignmentOffset}
        dragYawDeg={hudPose.dragYawDeg}
        isFovCustomSaved={settings.calibratedBaseFovDeg !== null}
        settings={settings}
        activePresetId={activePresetId}
        onChangeFov={(fov) => {
          vFovRef.current = fov;
          setVFovDeg(fov);
          persistManualFov(fov);
        }}
        onSelectZoomPreset={(z) => {
          void applyARZoom(z);
        }}
        onAutoCalibrate={handleAutoCalibrate}
        onToggleCompassLock={() => setCompassLocked((prev) => !prev)}
        onResetAlignment={() => trackerRef.current.resetCalibration()}
        onUpdateSettings={onUpdateSettings}
        onSelectPreset={handleSelectPreset}
        onApplyCustomCoords={handleApplyCustomCoords}
        onSwitchToLiveGPS={onRequestLiveAR}
        showDragHint={showDragHint}
      />
    </main>
  );
}
