import { useCallback, useEffect, useState } from 'react';
import { ARView } from './components/ARView';
import { LaunchGate } from './components/LaunchGate';
import {
  DEFAULT_SETTINGS,
  DEMO_PRESETS,
  type AppMode,
  type AppSettings,
  type ObserverLocation,
} from './core/types';
import { requestSensorPermissions } from './sensors/orientation';

const SETTINGS_STORAGE_KEY = 'peakscope-settings-v1';

function loadSavedSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function App() {
  const [mode, setMode] = useState<AppMode>('launch');
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [settings, setSettings] = useState<AppSettings>(loadSavedSettings);
  const [initialLocation, setInitialLocation] = useState<ObserverLocation>(() => {
    const preset = DEMO_PRESETS[0];
    return {
      lat: preset.lat,
      lon: preset.lon,
      label: preset.name,
      defaultYawDeg: preset.defaultYawDeg,
      defaultPitchDeg: preset.defaultPitchDeg,
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage failures in restricted browsing modes
    }
  }, [settings]);

  // Clean up camera tracks on exit/unmount
  useEffect(() => {
    return () => {
      cameraStream?.getTracks().forEach((t) => t.stop());
    };
  }, [cameraStream]);

  const handleUpdateSettings = useCallback((partial: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
  }, []);

  const handleStartAR = useCallback(async () => {
    setStarting(true);
    setNotice(null);

    if (!window.isSecureContext) {
      setStarting(false);
      setNotice(
        'Camera and compass sensors require HTTPS. Open PeakScope over HTTPS (or localhost) — or try Explore Demo View.',
      );
      return;
    }

    // Request iOS orientation permission inside the user tap gesture
    const sensorPerm = await requestSensorPermissions();

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
    } catch {
      setStarting(false);
      setNotice(
        'Camera access was denied or unavailable on this device. You can still inspect real skylines in Demo View.',
      );
      return;
    }

    let startLoc: ObserverLocation = {
      lat: DEMO_PRESETS[0].lat,
      lon: DEMO_PRESETS[0].lon,
      label: DEMO_PRESETS[0].name,
      defaultYawDeg: DEMO_PRESETS[0].defaultYawDeg,
      defaultPitchDeg: DEMO_PRESETS[0].defaultPitchDeg,
    };

    if ('geolocation' in navigator) {
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 8000,
            maximumAge: 30_000,
          });
        });
        startLoc = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          label: `${pos.coords.latitude.toFixed(3)}°, ${pos.coords.longitude.toFixed(3)}°`,
        };
      } catch {
        // Proceed with camera + preset coords while GPS watch keeps retrying
      }
    }

    if (sensorPerm === 'denied') {
      setNotice(
        'Motion & compass permission was denied — drag the silhouette manually to align peaks.',
      );
    }

    setCameraStream(stream);
    setInitialLocation(startLoc);
    setMode('ar');
    setStarting(false);
  }, []);

  const handleStartDemo = useCallback(() => {
    setNotice(null);
    const preset = DEMO_PRESETS[0];
    setInitialLocation({
      lat: preset.lat,
      lon: preset.lon,
      label: preset.name,
      defaultYawDeg: preset.defaultYawDeg,
      defaultPitchDeg: preset.defaultPitchDeg,
    });
    setMode('demo');
  }, []);

  const handleBack = useCallback(() => {
    cameraStream?.getTracks().forEach((t) => t.stop());
    setCameraStream(null);
    setMode('launch');
  }, [cameraStream]);

  if (mode === 'launch') {
    return (
      <LaunchGate
        onStartAR={handleStartAR}
        onStartDemo={handleStartDemo}
        starting={starting}
        notice={notice}
      />
    );
  }

  return (
    <ARView
      mode={mode}
      initialLocation={initialLocation}
      cameraStream={cameraStream}
      settings={settings}
      onUpdateSettings={handleUpdateSettings}
      onBack={handleBack}
      onRequestLiveAR={handleStartAR}
    />
  );
}
