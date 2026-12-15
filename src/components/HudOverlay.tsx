import type { CSSProperties } from 'react';
import type { DriveInput, SurfaceType } from '../world/carPhysics';
import type { CameraMode } from '../world/WorldEngine';

interface HudOverlayProps {
  speedKmh: number;
  surface: SurfaceType;
  cameraMode: CameraMode;
  onToggleCamera: () => void;
  onResetCar: () => void;
  onTouchControl: (control: keyof DriveInput, active: boolean) => void;
}

const SURFACE_LABELS: Record<SurfaceType, string> = {
  road: 'Concrete Road',
  bridge: 'River Bridge',
  meadow: 'Green Meadow',
  shore: 'Lakeside Shore',
};

/** Accessible translucent HUD for vehicle telemetry, keyboard legend, and camera/reset actions. */
export function HudOverlay({
  speedKmh,
  surface,
  cameraMode,
  onToggleCamera,
  onResetCar,
  onTouchControl,
}: HudOverlayProps) {
  const speedRatio = Math.min(1, speedKmh / 86);
  const meterStyle = { '--speed-ratio': speedRatio.toFixed(3) } as CSSProperties;

  const bindHold = (control: keyof DriveInput) => ({
    onPointerDown: () => onTouchControl(control, true),
    onPointerUp: () => onTouchControl(control, false),
    onPointerLeave: () => onTouchControl(control, false),
    onPointerCancel: () => onTouchControl(control, false),
  });

  return (
    <aside className="hud-layer" aria-label="Driving controls and telemetry">
      <header className="hud-card hud-brand">
        <h1 className="hud-title">Meadows Drive</h1>
        <p className="hud-surface">
          <span className="surface-dot" data-surface={surface} aria-hidden="true" />
          <span>{SURFACE_LABELS[surface]}</span>
        </p>
      </header>

      <div className="hud-actions">
        <button
          type="button"
          className="hud-button"
          aria-pressed={cameraMode === 'overhead'}
          onClick={onToggleCamera}
        >
          Camera: {cameraMode === 'chase' ? 'Chase' : 'Overhead'} (<kbd>C</kbd>)
        </button>
        <button type="button" className="hud-button" onClick={onResetCar}>
          Reset Car (<kbd>R</kbd>)
        </button>
      </div>

      <section className="hud-card hud-controls" aria-label="Keyboard controls">
        <ul className="key-list">
          <li>
            <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> or <kbd>↑</kbd> <kbd>←</kbd>{' '}
            <kbd>↓</kbd> <kbd>→</kbd> <span>Drive &amp; Steer</span>
          </li>
          <li>
            <kbd>Space</kbd> <span>Handbrake</span>
          </li>
        </ul>
      </section>

      <section className="hud-touch-pad" aria-label="Touch driving controls">
        <div className="touch-cluster">
          <button type="button" className="touch-btn" aria-label="Steer left" {...bindHold('left')}>
            ←
          </button>
          <button
            type="button"
            className="touch-btn"
            aria-label="Steer right"
            {...bindHold('right')}
          >
            →
          </button>
        </div>
        <div className="touch-cluster">
          <button
            type="button"
            className="touch-btn"
            aria-label="Brake or reverse"
            {...bindHold('backward')}
          >
            ↓
          </button>
          <button
            type="button"
            className="touch-btn"
            aria-label="Accelerate"
            {...bindHold('forward')}
          >
            ↑
          </button>
        </div>
      </section>

      <section className="hud-card hud-speedometer" aria-label="Speedometer" style={meterStyle}>
        <div className="speed-value">
          <span className="speed-number">{speedKmh}</span>
          <span className="speed-unit">km/h</span>
        </div>
        <div className="speed-bar" aria-hidden="true">
          <div className="speed-bar-fill" />
        </div>
      </section>
    </aside>
  );
}
