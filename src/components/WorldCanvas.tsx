import { useEffect, useRef, useState } from 'react';
import type { DriveInput } from '../world/carPhysics';
import { type CameraMode, type TelemetrySnapshot, WorldEngine } from '../world/WorldEngine';

export interface WorldControlsApi {
  resetCar: () => void;
  toggleCamera: () => void;
  setTouchControl: (control: keyof DriveInput, active: boolean) => void;
}

interface WorldCanvasProps {
  onTelemetry: (telemetry: TelemetrySnapshot) => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onReady: (api: WorldControlsApi) => void;
}

/** Mounts and disposes the Three.js open-world engine cleanly inside React StrictMode. */
export function WorldCanvas({ onTelemetry, onCameraModeChange, onReady }: WorldCanvasProps) {
  const containerRef = useRef<HTMLElement | null>(null);
  const callbacksRef = useRef({ onTelemetry, onCameraModeChange, onReady });
  callbacksRef.current = { onTelemetry, onCameraModeChange, onReady };

  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let engine: WorldEngine | null = null;
    try {
      engine = new WorldEngine({
        container,
        onTelemetry: (snapshot) => callbacksRef.current.onTelemetry(snapshot),
        onCameraModeChange: (mode) => callbacksRef.current.onCameraModeChange(mode),
      });

      callbacksRef.current.onReady({
        resetCar: () => engine?.resetCar(),
        toggleCamera: () => engine?.toggleCameraMode(),
        setTouchControl: (control, active) => engine?.setTouchControl(control, active),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to initialize WebGL 3D world.';
      setWebglError(message);
    }

    return () => {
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
