import { type ComponentType, useCallback, useEffect, useRef, useState } from 'react';
import { HudOverlay } from './components/HudOverlay';
import { LoadingScreen } from './components/LoadingScreen';
import type { WorldCanvasProps } from './components/WorldCanvas';
import { useGamePreferencesStore } from './state/useGamePreferencesStore';
import type {
  CameraMode,
  CarModelId,
  DriveConditions,
  DriveInput,
  RaceTelemetry,
  RegionId,
  TelemetrySnapshot,
  WorldControlsApi,
} from './types/world';
import { CAR_MODELS } from './world/builders/createCar';

function isTouchCapable(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    (window.matchMedia('(any-pointer: coarse)').matches &&
      window.matchMedia('(hover: none)').matches)
  );
}

function supportsFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  const doc = document as Document & { fullscreenEnabled?: boolean };
  return Boolean(
    (doc.fullscreenEnabled ?? true) && (el.requestFullscreen || el.webkitRequestFullscreen),
  );
}

function isDocumentFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
}

async function enterLandscapeFullscreen(): Promise<void> {
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  try {
    if (el.requestFullscreen) {
      await el.requestFullscreen();
    } else if (el.webkitRequestFullscreen) {
      await el.webkitRequestFullscreen();
    }
  } catch {
    // Fullscreen can be blocked by browser policy; continue gracefully
  }
  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    if (orientation?.lock) {
      await orientation.lock('landscape');
    }
  } catch {
    // Orientation lock is unsupported in many mobile browsers
  }
}

export function App() {
  const controlsRef = useRef<WorldControlsApi | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>({
    speedKmh: 0,
    gear: 'N',
    surface: 'road',
    region: 'meadows',
    x: 55.43,
    z: 32,
    heading: -Math.PI / 6,
  });
  const [raceTelemetry, setRaceTelemetry] = useState<RaceTelemetry>({
    active: false,
    lap: 0,
    currentLapMs: 0,
    lastLapMs: null,
    bestLapMs: null,
    currentSectorsMs: [null, null, null],
    lastSectorsMs: [null, null, null],
    bestSectorsMs: [null, null, null],
    currentSector: 1,
    offTrack: false,
  });

  const cameraMode = useGamePreferencesStore((s) => s.cameraMode);
  const setCameraMode = useGamePreferencesStore((s) => s.setCameraMode);
  const carModel = useGamePreferencesStore((s) => s.carModel);
  const setCarModel = useGamePreferencesStore((s) => s.setCarModel);
  const audioMuted = useGamePreferencesStore((s) => s.audioMuted);
  const setAudioMuted = useGamePreferencesStore((s) => s.setAudioMuted);
  const conditions = useGamePreferencesStore((s) => s.conditions);

  const [isTouchDevice, setIsTouchDevice] = useState(isTouchCapable);
  const [isFullscreen, setIsFullscreen] = useState(isDocumentFullscreen);
  const [canFullscreen] = useState(supportsFullscreen);

  const [WorldCanvasComp, setWorldCanvasComp] = useState<ComponentType<WorldCanvasProps> | null>(
    null,
  );
  const [retryCount, setRetryCount] = useState(0);
  const [loadProgress, setLoadProgress] = useState(5);
  const [loadStatus, setLoadStatus] = useState('Loading 3D engine...');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [engineReady, setEngineReady] = useState(false);
  const [tapStarted, setTapStarted] = useState(false);
  const [showLoader, setShowLoader] = useState(true);

  useEffect(() => {
    const coarseQuery = window.matchMedia('(pointer: coarse)');
    const hoverQuery = window.matchMedia('(hover: none)');
    const update = () => setIsTouchDevice(isTouchCapable());
    update();
    coarseQuery.addEventListener('change', update);
    hoverQuery.addEventListener('change', update);
    window.addEventListener('resize', update);
    return () => {
      coarseQuery.removeEventListener('change', update);
      hoverQuery.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  useEffect(() => {
    const update = () => setIsFullscreen(isDocumentFullscreen());
    document.addEventListener('fullscreenchange', update);
    document.addEventListener('webkitfullscreenchange', update);
    return () => {
      document.removeEventListener('fullscreenchange', update);
      document.removeEventListener('webkitfullscreenchange', update);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void retryCount;
    setWorldCanvasComp(null);
    setEngineReady(false);
    setTapStarted(false);
    setShowLoader(true);
    setLoadError(null);
    setLoadProgress(5);
    setLoadStatus('Loading 3D engine...');

    import('./components/WorldCanvas')
      .then((mod) => {
        if (cancelled) return;
        setLoadProgress((prev) => Math.max(prev, 14));
        setLoadStatus('Preparing 3D world...');
        setWorldCanvasComp(() => mod.WorldCanvas);
      })
      .catch((err) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Unable to load the 3D engine files.';
        setLoadError(message);
      });

    return () => {
      cancelled = true;
    };
  }, [retryCount]);

  const worldReady = engineReady && (!isTouchDevice || tapStarted);

  const handleReady = useCallback((api: WorldControlsApi | null) => {
    controlsRef.current = api;
  }, []);

  const handleLoadProgress = useCallback((progress: number, statusText: string) => {
    setLoadProgress(progress);
    setLoadStatus(statusText);
  }, []);

  const handleLoadError = useCallback((message: string) => {
    setLoadError(message);
  }, []);

  const handleFirstFrame = useCallback(() => {
    setLoadProgress(100);
    setLoadStatus('Ready');
    setEngineReady(true);
  }, []);

  const handleTapToPlay = useCallback(() => {
    setTapStarted(true);
    void enterLandscapeFullscreen();
  }, []);

  const handleRetry = useCallback(() => {
    setRetryCount((count) => count + 1);
  }, []);

  const handleLoaderExited = useCallback(() => {
    setShowLoader(false);
  }, []);

  const handleSelectCamera = useCallback((mode: CameraMode) => {
    controlsRef.current?.setCameraMode(mode);
  }, []);

  const handleCycleCamera = useCallback(() => {
    controlsRef.current?.toggleCamera();
  }, []);

  const handleToggleMute = useCallback(() => {
    controlsRef.current?.toggleMute();
  }, []);

  const handleResetCar = useCallback(() => {
    controlsRef.current?.resetCar();
  }, []);

  const handleTeleportRegion = useCallback((region: RegionId) => {
    controlsRef.current?.teleportToRegion(region);
  }, []);

  const handleSelectCar = useCallback((model: CarModelId) => {
    controlsRef.current?.setCarModel(model);
  }, []);

  const handleSetConditions = useCallback((nextConditions: DriveConditions) => {
    controlsRef.current?.setConditions(nextConditions);
  }, []);

  const handleTouchControl = useCallback(
    (control: keyof Omit<DriveInput, 'steerAxis'>, active: boolean) => {
      controlsRef.current?.setTouchControl(control, active);
    },
    [],
  );

  const handleTouchSteer = useCallback((axis: number) => {
    controlsRef.current?.setTouchSteer(axis);
  }, []);

  const activeCar = CAR_MODELS.find((m) => m.id === carModel) ?? CAR_MODELS[0];

  return (
    <main className="app-shell" data-input={isTouchDevice ? 'touch' : 'desktop'}>
      {WorldCanvasComp ? (
        <WorldCanvasComp
          key={retryCount}
          onTelemetry={setTelemetry}
          onRaceTelemetry={setRaceTelemetry}
          onCameraModeChange={setCameraMode}
          onMuteChange={setAudioMuted}
          onCarModelChange={setCarModel}
          onReady={handleReady}
          onLoadProgress={handleLoadProgress}
          onLoadError={handleLoadError}
          onFirstFrame={handleFirstFrame}
        />
      ) : null}

      <div className="hud-wrapper" inert={!worldReady}>
        <HudOverlay
          speedKmh={telemetry.speedKmh}
          gear={telemetry.gear}
          surface={telemetry.surface}
          region={telemetry.region}
          race={raceTelemetry}
          carX={telemetry.x}
          carZ={telemetry.z}
          carHeading={telemetry.heading}
          cameraMode={cameraMode}
          carModel={carModel}
          audioMuted={audioMuted}
          conditions={conditions}
          isTouchDevice={isTouchDevice}
          isFullscreen={isFullscreen}
          canFullscreen={canFullscreen}
          worldReady={worldReady}
          onSelectCamera={handleSelectCamera}
          onCycleCamera={handleCycleCamera}
          onToggleMute={handleToggleMute}
          onResetCar={handleResetCar}
          onTeleportRegion={handleTeleportRegion}
          onSelectCar={handleSelectCar}
          onSetConditions={handleSetConditions}
          onRequestFullscreen={() => void enterLandscapeFullscreen()}
          onTouchControl={handleTouchControl}
          onTouchSteer={handleTouchSteer}
        />
      </div>

      {showLoader && (
        <LoadingScreen
          visible={!worldReady}
          progress={loadProgress}
          statusText={loadStatus}
          carName={activeCar?.name ?? 'Apex GT'}
          locationName="Sunny Meadows"
          isTouchDevice={isTouchDevice}
          readyToEnter={engineReady}
          errorMessage={loadError}
          onTapToPlay={handleTapToPlay}
          onRetry={handleRetry}
          onExited={handleLoaderExited}
        />
      )}
    </main>
  );
}
