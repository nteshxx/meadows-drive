import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { HudOverlay } from './components/HudOverlay';
import { LoadingScreen } from './components/LoadingScreen';
import { useGamePreferencesStore } from './state/useGamePreferencesStore';
import type {
  CameraMode,
  CarModelId,
  DriveInput,
  RegionId,
  TelemetrySnapshot,
  WorldControlsApi,
} from './types/world';

const LazyWorldCanvas = lazy(() =>
  import('./components/WorldCanvas').then((mod) => ({ default: mod.WorldCanvas })),
);

export function App() {
  const controlsRef = useRef<WorldControlsApi | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>({
    speedKmh: 0,
    surface: 'road',
    region: 'meadows',
    x: 18,
    z: 24,
    heading: 0,
  });
  const cameraMode = useGamePreferencesStore((s) => s.cameraMode);
  const setCameraMode = useGamePreferencesStore((s) => s.setCameraMode);
  const carModel = useGamePreferencesStore((s) => s.carModel);
  const setCarModel = useGamePreferencesStore((s) => s.setCarModel);
  const audioMuted = useGamePreferencesStore((s) => s.audioMuted);
  const setAudioMuted = useGamePreferencesStore((s) => s.setAudioMuted);
  const [worldReady, setWorldReady] = useState(false);
  const [showLoader, setShowLoader] = useState(true);

  const handleReady = useCallback((api: WorldControlsApi | null) => {
    controlsRef.current = api;
  }, []);

  const handleFirstFrame = useCallback(() => {
    setWorldReady(true);
  }, []);

  const handleLoaderExited = useCallback(() => {
    setShowLoader(false);
  }, []);

  const handleSelectCamera = useCallback((mode: CameraMode) => {
    controlsRef.current?.setCameraMode(mode);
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

  const handleTouchControl = useCallback(
    (control: keyof Omit<DriveInput, 'steerAxis'>, active: boolean) => {
      controlsRef.current?.setTouchControl(control, active);
    },
    [],
  );

  const handleTouchSteer = useCallback((axis: number) => {
    controlsRef.current?.setTouchSteer(axis);
  }, []);

  return (
    <main className="app-shell">
      <Suspense fallback={null}>
        <LazyWorldCanvas
          onTelemetry={setTelemetry}
          onCameraModeChange={setCameraMode}
          onMuteChange={setAudioMuted}
          onCarModelChange={setCarModel}
          onReady={handleReady}
          onFirstFrame={handleFirstFrame}
        />
      </Suspense>
      <div className="hud-wrapper" inert={!worldReady}>
        <HudOverlay
          speedKmh={telemetry.speedKmh}
          surface={telemetry.surface}
          region={telemetry.region}
          carX={telemetry.x}
          carZ={telemetry.z}
          carHeading={telemetry.heading}
          cameraMode={cameraMode}
          carModel={carModel}
          audioMuted={audioMuted}
          onSelectCamera={handleSelectCamera}
          onToggleMute={handleToggleMute}
          onResetCar={handleResetCar}
          onTeleportRegion={handleTeleportRegion}
          onSelectCar={handleSelectCar}
          onTouchControl={handleTouchControl}
          onTouchSteer={handleTouchSteer}
        />
      </div>
      {showLoader && <LoadingScreen visible={!worldReady} onExited={handleLoaderExited} />}
    </main>
  );
}
