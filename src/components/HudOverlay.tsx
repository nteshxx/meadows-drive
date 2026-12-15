import {
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  useRef,
  useState,
} from 'react';
import type { CameraMode, DriveInput, RegionId, SurfaceType } from '../types/world';
import { MAX_SPEED_KMH } from '../world/carPhysics';
import { REGION_LABELS } from '../world/regions';
import { Minimap, type MinimapHandle } from './Minimap';

interface HudOverlayProps {
  speedKmh: number;
  surface: SurfaceType;
  region: RegionId;
  cameraMode: CameraMode;
  audioMuted: boolean;
  minimapRef: RefObject<MinimapHandle | null>;
  onToggleCamera: () => void;
  onToggleMute: () => void;
  onResetCar: () => void;
  onTouchControl: (control: keyof Omit<DriveInput, 'steerAxis'>, active: boolean) => void;
  onTouchSteer: (axis: number) => void;
}

type TouchControlKey = keyof Omit<DriveInput, 'steerAxis'>;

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

const PEDAL_CONTROLS: {
  control: TouchControlKey;
  label: string;
  shortLabel: string;
  className: string;
}[] = [
  { control: 'backward', label: 'Brake or reverse', shortLabel: 'BRAKE', className: 'pedal-brake' },
  { control: 'brake', label: 'Handbrake or drift', shortLabel: 'DRIFT', className: 'pedal-drift' },
  { control: 'forward', label: 'Accelerate', shortLabel: 'GAS', className: 'pedal-gas' },
];

/** Accessible translucent HUD for vehicle telemetry, minimap, keyboard legend, and mobile wheel/pedals. */
export function HudOverlay({
  speedKmh,
  surface,
  region,
  cameraMode,
  audioMuted,
  minimapRef,
  onToggleCamera,
  onToggleMute,
  onResetCar,
  onTouchControl,
  onTouchSteer,
}: HudOverlayProps) {
  const speedRatio = Math.min(1, speedKmh / MAX_SPEED_KMH);
  const meterStyle: SpeedMeterStyle = { '--speed-ratio': speedRatio.toFixed(3) };

  const wheelPointerIdRef = useRef<number | null>(null);
  const pedalPointersRef = useRef<Record<TouchControlKey, number | null>>({
    forward: null,
    backward: null,
    left: null,
    right: null,
    brake: null,
  });

  const [steerAxis, setSteerAxis] = useState(0);
  const [activePedals, setActivePedals] = useState<Partial<Record<TouchControlKey, boolean>>>({});

  const updateWheelFromEvent = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const halfSpan = Math.max(24, rect.width * 0.42);
    const dx = event.clientX - (rect.left + rect.width * 0.5);
    const axis = Math.max(-1, Math.min(1, -dx / halfSpan));
    setSteerAxis(axis);
    onTouchSteer(axis);
  };

  const handleWheelDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    wheelPointerIdRef.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateWheelFromEvent(event);
  };

  const handleWheelMove = (event: PointerEvent<HTMLDivElement>) => {
    if (wheelPointerIdRef.current !== event.pointerId) return;
    updateWheelFromEvent(event);
  };

  const handleWheelRelease = (event: PointerEvent<HTMLDivElement>) => {
    if (wheelPointerIdRef.current !== event.pointerId) return;
    wheelPointerIdRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setSteerAxis(0);
    onTouchSteer(0);
  };

  const bindPedal = (control: TouchControlKey) => {
    const setPedalState = (active: boolean) => {
      onTouchControl(control, active);
      setActivePedals((prev) => (prev[control] === active ? prev : { ...prev, [control]: active }));
    };

    const release = (event: PointerEvent<HTMLButtonElement>) => {
      if (pedalPointersRef.current[control] !== event.pointerId) return;
      pedalPointersRef.current[control] = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      setPedalState(false);
    };

    return {
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
        event.preventDefault();
        pedalPointersRef.current[control] = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        setPedalState(true);
      },
      onPointerUp: release,
      onPointerCancel: release,
      onLostPointerCapture: release,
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

      <Minimap ref={minimapRef} />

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
        <div
          className={`steering-wheel-pad${steerAxis !== 0 ? ' is-active' : ''}`}
          role="slider"
          tabIndex={0}
          aria-label="Steering wheel"
          aria-valuemin={-100}
          aria-valuemax={100}
          aria-valuenow={Math.round(-steerAxis * 100)}
          onPointerDown={handleWheelDown}
          onPointerMove={handleWheelMove}
          onPointerUp={handleWheelRelease}
          onPointerCancel={handleWheelRelease}
          onLostPointerCapture={handleWheelRelease}
          onContextMenu={(event) => event.preventDefault()}
        >
          <svg
            className="steering-wheel-svg"
            viewBox="0 0 100 100"
            aria-hidden="true"
            style={{ transform: `rotate(${(-steerAxis * 95).toFixed(1)}deg)` }}
          >
            <circle cx="50" cy="50" r="40" fill="none" stroke="currentColor" strokeWidth="9" />
            <path d="M50 10 L50 18" stroke="#f5a524" strokeWidth="7" strokeLinecap="round" />
            <path
              d="M13 52 L39 48 M87 52 L61 48 M50 61 L50 88"
              stroke="currentColor"
              strokeWidth="7.5"
              strokeLinecap="round"
            />
            <circle cx="50" cy="52" r="12" fill="currentColor" opacity="0.92" />
            <circle cx="50" cy="52" r="5" fill="#d94f30" />
          </svg>
        </div>

        <div className="pedal-cluster">
          {PEDAL_CONTROLS.map(({ control, label, shortLabel, className }) => (
            <button
              key={control}
              type="button"
              className={`pedal-btn ${className}${activePedals[control] ? ' is-active' : ''}`}
              aria-label={label}
              aria-pressed={Boolean(activePedals[control])}
              {...bindPedal(control)}
            >
              <span className="pedal-treads" aria-hidden="true" />
              <span className="pedal-label">{shortLabel}</span>
            </button>
          ))}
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
