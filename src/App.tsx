import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { HudOverlay } from './components/HudOverlay';
import { LoadingScreen } from './components/LoadingScreen';
import type { MinimapHandle } from './components/Minimap';
import type { CameraMode, DriveInput, TelemetrySnapshot, WorldControlsApi } from './types/world';

const LazyWorldCanvas = lazy(() =>
  import('./components/WorldCanvas').then((mod) => ({ default: mod.WorldCanvas })),
);

export function App() {
  const controlsRef = useRef<WorldControlsApi | null>(null);
  const minimapRef = useRef<MinimapHandle | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>({
    speedKmh: 0,
    surface: 'road',
    region: 'meadows',
  });
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [audioMuted, setAudioMuted] = useState(false);
  const [worldReady, setWorldReady] = useState(false);
  const [showLoader, setShowLoader] = useState(true);

  const handleReady = useCallback((api: WorldControlsApi | null) => {
    controlsRef.current = api;
  }, []);

  const handlePose = useCallback((x: number, z: number, heading: number) => {
    minimapRef.current?.drawPose(x, z, heading);
  }, []);

  const handleFirstFrame = useCallback(() => {
    setWorldReady(true);
  }, []);

  const handleLoaderExited = useCallback(() => {
    setShowLoader(false);
  }, []);

  const handleToggleCamera = useCallback(() => {
    controlsRef.current?.toggleCamera();
  }, []);

  const handleToggleMute = useCallback(() => {
    controlsRef.current?.toggleMute();
  }, []);

  const handleResetCar = useCallback(() => {
    controlsRef.current?.resetCar();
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
          onPose={handlePose}
          onCameraModeChange={setCameraMode}
          onMuteChange={setAudioMuted}
          onReady={handleReady}
          onFirstFrame={handleFirstFrame}
        />
      </Suspense>
      <div className="hud-wrapper" inert={!worldReady}>
        <HudOverlay
          minimapRef={minimapRef}
          speedKmh={telemetry.speedKmh}
          surface={telemetry.surface}
          region={telemetry.region}
          cameraMode={cameraMode}
          audioMuted={audioMuted}
          onToggleCamera={handleToggleCamera}
          onToggleMute={handleToggleMute}
          onResetCar={handleResetCar}
          onTouchControl={handleTouchControl}
          onTouchSteer={handleTouchSteer}
        />
      </div>
      {showLoader && <LoadingScreen visible={!worldReady} onExited={handleLoaderExited} />}
    </main>
  );
}
