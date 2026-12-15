import { useEffect, useRef, useState } from 'react';
import type { CameraMode, TelemetrySnapshot, WorldControlsApi } from '../types/world';
import { WorldEngine } from '../world/WorldEngine';

interface WorldCanvasProps {
  onTelemetry: (telemetry: TelemetrySnapshot) => void;
  onPose?: (x: number, z: number, heading: number) => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onMuteChange: (muted: boolean) => void;
  onReady: (api: WorldControlsApi | null) => void;
  onFirstFrame: () => void;
}

/** Mounts and disposes the Three.js open-world engine cleanly inside React StrictMode. */
export function WorldCanvas({
  onTelemetry,
  onPose,
  onCameraModeChange,
  onMuteChange,
  onReady,
  onFirstFrame,
}: WorldCanvasProps) {
  const containerRef = useRef<HTMLElement | null>(null);
  const callbacksRef = useRef({
    onTelemetry,
    onPose,
    onCameraModeChange,
    onMuteChange,
    onReady,
    onFirstFrame,
  });
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    callbacksRef.current = {
      onTelemetry,
      onPose,
      onCameraModeChange,
      onMuteChange,
      onReady,
      onFirstFrame,
    };
  }, [onTelemetry, onPose, onCameraModeChange, onMuteChange, onReady, onFirstFrame]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let engine: WorldEngine | null = null;
    let firstFrameRaf = 0;
    try {
      engine = new WorldEngine({
        container,
        onTelemetry: (snapshot) => callbacksRef.current.onTelemetry(snapshot),
        onPose: (x, z, heading) => callbacksRef.current.onPose?.(x, z, heading),
        onCameraModeChange: (mode) => callbacksRef.current.onCameraModeChange(mode),
        onMuteChange: (muted) => callbacksRef.current.onMuteChange(muted),
      });

      callbacksRef.current.onReady({
        resetCar: () => engine?.resetCar(),
        toggleCamera: () => engine?.toggleCameraMode(),
        toggleMute: () => engine?.toggleMute(),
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
