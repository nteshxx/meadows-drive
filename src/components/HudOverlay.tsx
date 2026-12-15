import type { CSSProperties, MouseEvent } from 'react';
import type { CameraMode, DriveInput, RegionId, SurfaceType } from '../types/world';
import { MAX_SPEED_KMH } from '../world/carPhysics';
import { REGION_LABELS } from '../world/regions';

interface HudOverlayProps {
  speedKmh: number;
  surface: SurfaceType;
  region: RegionId;
  cameraMode: CameraMode;
  audioMuted: boolean;
  onToggleCamera: () => void;
  onToggleMute: () => void;
  onResetCar: () => void;
  onTouchControl: (control: keyof DriveInput, active: boolean) => void;
}

type SpeedMeterStyle = CSSProperties & {
  '--speed-ratio': string;
};

const SURFACE_LABELS: Record<SurfaceType, string> = {
  road: 'Concrete Road',
  highway: 'Main Highway',
  bridge: 'River Bridge',
  cobblestone: 'Cobblestone',
  meadow: 'Green Meadow',
  shore: 'Lakeside Shore',
  sand: 'Sandy Beach',
  snow: 'Snowy Trail',
  tunnel: 'Hill Tunnel',
};

const TOUCH_CLUSTERS: {
  id: string;
  controls: { control: keyof DriveInput; label: string; symbol: string }[];
}[] = [
  {
    id: 'steer',
    controls: [
      { control: 'left', label: 'Steer left', symbol: '←' },
      { control: 'right', label: 'Steer right', symbol: '→' },
    ],
  },
  {
    id: 'throttle',
    controls: [
      { control: 'backward', label: 'Brake or reverse', symbol: '↓' },
      { control: 'forward', label: 'Accelerate', symbol: '↑' },
    ],
  },
];

/** Accessible translucent HUD for vehicle telemetry, keyboard legend, and camera/reset actions. */
export function HudOverlay({
  speedKmh,
  surface,
  region,
  cameraMode,
  audioMuted,
  onToggleCamera,
  onToggleMute,
  onResetCar,
  onTouchControl,
}: HudOverlayProps) {
  const speedRatio = Math.min(1, speedKmh / MAX_SPEED_KMH);
  const meterStyle: SpeedMeterStyle = { '--speed-ratio': speedRatio.toFixed(3) };

  const bindHold = (control: keyof DriveInput) => {
    const release = () => onTouchControl(control, false);
    return {
      onPointerDown: () => onTouchControl(control, true),
      onPointerUp: release,
      onPointerLeave: release,
      onPointerCancel: release,
      onContextMenu: (event: MouseEvent<HTMLButtonElement>) => event.preventDefault(),
    };
  };

  return (
    <aside className="hud-layer" aria-label="Driving controls and telemetry">
      <header className="hud-card hud-brand">
        <h1 className="hud-title">Meadows Drive</h1>
        <p className="hud-surface">
          <span className="surface-dot" data-surface={surface} aria-hidden="true" />
          <span>
            {REGION_LABELS[region]} · {SURFACE_LABELS[surface]}
          </span>
        </p>
      </header>

      <div className="hud-actions">
        <button
          type="button"
          className="hud-button"
          aria-pressed={audioMuted}
          onClick={onToggleMute}
        >
          Sound: {audioMuted ? 'Muted' : 'On'} (<kbd>M</kbd>)
        </button>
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
            <kbd>Space</kbd> <span>Handbrake / Drift</span>
          </li>
          <li>
            <kbd>Drag</kbd> / <kbd>Scroll</kbd> <span>Look &amp; Zoom</span>
          </li>
        </ul>
      </section>

      <section className="hud-touch-pad" aria-label="Touch driving controls">
        {TOUCH_CLUSTERS.map((cluster) => (
          <div key={cluster.id} className="touch-cluster">
            {cluster.controls.map(({ control, label, symbol }) => (
              <button
                key={control}
                type="button"
                className="touch-btn"
                aria-label={label}
                {...bindHold(control)}
              >
                {symbol}
              </button>
            ))}
          </div>
        ))}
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
