import { useCallback, useRef, useState } from 'react';
import { HudOverlay } from './components/HudOverlay';
import { WorldCanvas } from './components/WorldCanvas';
import type { CameraMode, DriveInput, TelemetrySnapshot, WorldControlsApi } from './types/world';

export function App() {
  const controlsRef = useRef<WorldControlsApi | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>({
    speedKmh: 0,
    surface: 'road',
  });
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');

  const handleReady = useCallback((api: WorldControlsApi | null) => {
    controlsRef.current = api;
  }, []);

  const handleToggleCamera = useCallback(() => {
    controlsRef.current?.toggleCamera();
  }, []);

  const handleResetCar = useCallback(() => {
    controlsRef.current?.resetCar();
  }, []);

  const handleTouchControl = useCallback((control: keyof DriveInput, active: boolean) => {
    controlsRef.current?.setTouchControl(control, active);
  }, []);

  return (
    <main className="app-shell">
      <WorldCanvas
        onTelemetry={setTelemetry}
        onCameraModeChange={setCameraMode}
        onReady={handleReady}
      />
      <HudOverlay
        speedKmh={telemetry.speedKmh}
        surface={telemetry.surface}
        cameraMode={cameraMode}
        onToggleCamera={handleToggleCamera}
        onResetCar={handleResetCar}
        onTouchControl={handleTouchControl}
      />
    </main>
  );
}
