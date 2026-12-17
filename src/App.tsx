import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { HudOverlay } from './components/HudOverlay';
import { LoadingScreen } from './components/LoadingScreen';
import type {
  CameraMode,
  CarModelId,
  DriveInput,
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
    region: 'downtown',
  });
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [carModel, setCarModel] = useState<CarModelId>('sport-coupe');
  const [audioMuted, setAudioMuted] = useState(false);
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
          cameraMode={cameraMode}
          carModel={carModel}
          audioMuted={audioMuted}
          onSelectCamera={handleSelectCamera}
          onToggleMute={handleToggleMute}
          onResetCar={handleResetCar}
          onSelectCar={handleSelectCar}
          onTouchControl={handleTouchControl}
          onTouchSteer={handleTouchSteer}
        />
      </div>
      {showLoader && <LoadingScreen visible={!worldReady} onExited={handleLoaderExited} />}
    </main>
  );
}
