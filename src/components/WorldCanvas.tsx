import { useEffect, useRef, useState } from 'react';
import type {
  CameraMode,
  CarModelId,
  RaceTelemetry,
  TelemetrySnapshot,
  WorldControlsApi,
} from '../types/world';
import { WorldEngine } from '../world/WorldEngine';

export interface WorldCanvasProps {
  onTelemetry: (telemetry: TelemetrySnapshot) => void;
  onRaceTelemetry: (race: RaceTelemetry) => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onMuteChange: (muted: boolean) => void;
  onCarModelChange: (model: CarModelId) => void;
  onReady: (api: WorldControlsApi | null) => void;
  onLoadProgress: (progress: number, statusText: string) => void;
  onLoadError: (message: string) => void;
  onFirstFrame: () => void;
}

/** Mounts and disposes the Three.js open-world engine cleanly inside React StrictMode. */
export function WorldCanvas({
  onTelemetry,
  onRaceTelemetry,
  onCameraModeChange,
  onMuteChange,
  onCarModelChange,
  onReady,
  onLoadProgress,
  onLoadError,
  onFirstFrame,
}: WorldCanvasProps) {
  const containerRef = useRef<HTMLElement | null>(null);
  const callbacksRef = useRef({
    onTelemetry,
    onRaceTelemetry,
    onCameraModeChange,
    onMuteChange,
    onCarModelChange,
    onReady,
    onLoadProgress,
    onLoadError,
    onFirstFrame,
  });
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    callbacksRef.current = {
      onTelemetry,
      onRaceTelemetry,
      onCameraModeChange,
      onMuteChange,
      onCarModelChange,
      onReady,
      onLoadProgress,
      onLoadError,
      onFirstFrame,
    };
  }, [
    onTelemetry,
    onRaceTelemetry,
    onCameraModeChange,
    onMuteChange,
    onCarModelChange,
    onReady,
    onLoadProgress,
    onLoadError,
    onFirstFrame,
  ]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let engine: WorldEngine | null = null;
    let firstFrameRaf = 0;

    WorldEngine.createAsync(
      {
        container,
        onTelemetry: (snapshot) => callbacksRef.current.onTelemetry(snapshot),
        onRaceTelemetry: (race) => callbacksRef.current.onRaceTelemetry(race),
        onCameraModeChange: (mode) => callbacksRef.current.onCameraModeChange(mode),
        onMuteChange: (muted) => callbacksRef.current.onMuteChange(muted),
        onCarModelChange: (model) => callbacksRef.current.onCarModelChange(model),
      },
      (progress, statusText) => {
        if (!cancelled) {
          callbacksRef.current.onLoadProgress(progress, statusText);
        }
      },
      () => cancelled,
    )
      .then((created) => {
        if (cancelled || !created) {
          created?.dispose();
          return;
        }
        engine = created;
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
          setPaused: (paused) => engine?.setPaused(paused),
        });

        firstFrameRaf = requestAnimationFrame(() => {
          if (!cancelled) {
            callbacksRef.current.onLoadProgress(100, 'Ready');
            callbacksRef.current.onFirstFrame();
          }
        });
      })
      .catch((err) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : 'Unable to initialize the 3D driving world.';
        setWebglError(message);
        callbacksRef.current.onLoadError(message);
      });

    return () => {
      cancelled = true;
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
