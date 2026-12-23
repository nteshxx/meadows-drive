import { useEffect, useRef, useState } from 'react';
import type { CameraMode, CarModelId, TelemetrySnapshot, WorldControlsApi } from '../types/world';
import { WorldEngine } from '../world/WorldEngine';

interface WorldCanvasProps {
  onTelemetry: (telemetry: TelemetrySnapshot) => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onMuteChange: (muted: boolean) => void;
  onCarModelChange: (model: CarModelId) => void;
  onReady: (api: WorldControlsApi | null) => void;
  onFirstFrame: () => void;
}

/** Mounts and disposes the Three.js open-world engine cleanly inside React StrictMode. */
export function WorldCanvas({
  onTelemetry,
  onCameraModeChange,
  onMuteChange,
  onCarModelChange,
  onReady,
  onFirstFrame,
}: WorldCanvasProps) {
  const containerRef = useRef<HTMLElement | null>(null);
  const callbacksRef = useRef({
    onTelemetry,
    onCameraModeChange,
    onMuteChange,
    onCarModelChange,
    onReady,
    onFirstFrame,
  });
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    callbacksRef.current = {
      onTelemetry,
      onCameraModeChange,
      onMuteChange,
      onCarModelChange,
      onReady,
      onFirstFrame,
    };
  }, [onTelemetry, onCameraModeChange, onMuteChange, onCarModelChange, onReady, onFirstFrame]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let engine: WorldEngine | null = null;
    let firstFrameRaf = 0;
    try {
      engine = new WorldEngine({
        container,
        onTelemetry: (snapshot) => callbacksRef.current.onTelemetry(snapshot),
        onCameraModeChange: (mode) => callbacksRef.current.onCameraModeChange(mode),
        onMuteChange: (muted) => callbacksRef.current.onMuteChange(muted),
        onCarModelChange: (model) => callbacksRef.current.onCarModelChange(model),
      });

      callbacksRef.current.onReady({
        setConditions: (settings) => engine?.setConditions(settings),
        resetCar: () => engine?.resetCar(),
        teleportToRegion: (region) => engine?.teleportToRegion(region),
        toggleCamera: () => engine?.toggleCameraMode(),
        setCameraMode: (mode) => engine?.setCameraMode(mode),
        toggleMute: () => engine?.toggleMute(),
        setCarModel: (model) => engine?.setCarModel(model),
        setTouchControl: (control, active) => engine?.setTouchControl(control, active),
        setTouchSteer: (axis) => engine?.setTouchSteer(axis),
      });

      firstFrameRaf = requestAnimationFrame(() => {
        callbacksRef.current.onFirstFrame();
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to initialize WebGL 3D world.';
      setWebglError(message);
      callbacksRef.current.onFirstFrame();
    }

    return () => {
      cancelAnimationFrame(firstFrameRaf);
      callbacksRef.current.onReady(null);
      engine?.dispose();
    };
  }, []);

  if (webglError) {
    return (
      <div className="webgl-fallback" role="alert">
        <h2>3D View Unavailable</h2>
        <p>{webglError}</p>
      </div>
    );
  }

  return (
    <section
      ref={containerRef}
      className="world-viewport"
      aria-label="Interactive 3D low-poly open world"
    />
  );
}
