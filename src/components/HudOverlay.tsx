import {
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  CAMERA_MODES,
  type CameraMode,
  type CarModelId,
  type DriveInput,
  type RegionId,
  type SurfaceType,
} from '../types/world';
import { CAR_MODELS } from '../world/builders/createCar';
import { MAX_SPEED_KMH } from '../world/carPhysics';
import { REGION_LABELS } from '../world/regions';

interface HudOverlayProps {
  speedKmh: number;
  surface: SurfaceType;
  region: RegionId;
  cameraMode: CameraMode;
  carModel: CarModelId;
  audioMuted: boolean;
  onSelectCamera: (mode: CameraMode) => void;
  onToggleMute: () => void;
  onResetCar: () => void;
  onSelectCar: (model: CarModelId) => void;
  onTouchControl: (control: keyof Omit<DriveInput, 'steerAxis'>, active: boolean) => void;
  onTouchSteer: (axis: number) => void;
}

type TouchControlKey = keyof Omit<DriveInput, 'steerAxis'>;

type SpeedMeterStyle = CSSProperties & {
  '--speed-ratio': string;
};

const SURFACE_LABELS: Record<SurfaceType, string> = {
  road: 'City Asphalt',
  highway: 'Expressway',
  bridge: 'Bridge Deck',
  cobblestone: 'Cobblestone',
  dirt: 'Off-Road Trail',
  port: 'Harbor Quay',
  meadow: 'Grassland',
  shore: 'Shallow Shore',
  sand: 'Sandy Beach',
  snow: 'Snow Pass',
  tunnel: 'Mountain Tunnel',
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

/** Accessible translucent HUD for vehicle telemetry, keyboard legend, and mobile wheel/pedals. */
export function HudOverlay({
  speedKmh,
  surface,
  region,
  cameraMode,
  carModel,
  audioMuted,
  onSelectCamera,
  onToggleMute,
  onResetCar,
  onSelectCar,
  onTouchControl,
  onTouchSteer,
}: HudOverlayProps) {
  const speedRatio = Math.min(1, speedKmh / MAX_SPEED_KMH);
  const meterStyle: SpeedMeterStyle = { '--speed-ratio': speedRatio.toFixed(3) };

  const [carMenuOpen, setCarMenuOpen] = useState(false);
  const [cameraMenuOpen, setCameraMenuOpen] = useState(false);
  const carPickerRef = useRef<HTMLDivElement | null>(null);
  const cameraPickerRef = useRef<HTMLDivElement | null>(null);
  const activeCar = CAR_MODELS.find((m) => m.id === carModel) ?? CAR_MODELS[0];
  const activeCamera = CAMERA_MODES.find((m) => m.id === cameraMode) ?? CAMERA_MODES[0];

  useEffect(() => {
    if (!carMenuOpen && !cameraMenuOpen) return;
    const handlePointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target as Node;
      if (carPickerRef.current && !carPickerRef.current.contains(target)) {
        setCarMenuOpen(false);
      }
      if (cameraPickerRef.current && !cameraPickerRef.current.contains(target)) {
        setCameraMenuOpen(false);
      }
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCarMenuOpen(false);
        setCameraMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [carMenuOpen, cameraMenuOpen]);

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
        <div ref={carPickerRef} className="car-picker">
          <button
            type="button"
            className="hud-button"
            aria-haspopup="menu"
            aria-expanded={carMenuOpen}
            title={`Car: ${activeCar?.name ?? 'Apex GT'} (V)`}
            onClick={() => {
              setCameraMenuOpen(false);
              setCarMenuOpen((open) => !open);
            }}
          >
            <svg
              className="hud-btn-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 17h14v-5l-2-5H7L5 12v5z" />
              <circle cx="7.5" cy="17.5" r="1.5" />
              <circle cx="16.5" cy="17.5" r="1.5" />
            </svg>
            <span className="hud-btn-text">Select Car (V)</span>
          </button>

          {carMenuOpen && (
            <div className="hud-card car-menu" role="menu" aria-label="Select car model">
              {CAR_MODELS.map((model) => {
                const selected = model.id === carModel;
                return (
                  <button
                    key={model.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    className={`car-menu-item${selected ? ' is-selected' : ''}`}
                    onClick={() => {
                      onSelectCar(model.id);
                      setCarMenuOpen(false);
                    }}
                  >
                    <span
                      className="car-swatch"
                      style={{ backgroundColor: model.swatch }}
                      aria-hidden="true"
                    />
                    <span className="car-menu-label">
                      <span className="car-menu-name">{model.name}</span>
                      <span className="car-menu-tagline">{model.tagline}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          className="hud-button"
          aria-pressed={audioMuted}
          title={`Sound: ${audioMuted ? 'Muted' : 'On'} (M)`}
          onClick={onToggleMute}
        >
          <svg
            className="hud-btn-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            {audioMuted ? (
              <path d="M22 9l-6 6M16 9l6 6" />
            ) : (
              <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" />
            )}
          </svg>
          <span className="hud-btn-text">
            Sound: {audioMuted ? 'Muted' : 'On'} (<kbd>M</kbd>)
          </span>
        </button>
        <div ref={cameraPickerRef} className="car-picker">
          <button
            type="button"
            className="hud-button"
            aria-haspopup="menu"
            aria-expanded={cameraMenuOpen}
            title={`Camera: ${activeCamera?.label ?? 'Chase'} (C)`}
            onClick={() => {
              setCarMenuOpen(false);
              setCameraMenuOpen((open) => !open);
            }}
          >
            <svg
              className="hud-btn-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {cameraMode === 'overhead' ? (
                <>
                  <circle cx="12" cy="12" r="9" />
                  <circle cx="12" cy="12" r="3" />
                </>
              ) : (
                <>
                  <path d="M23 7l-7 5 7 5V7z" />
                  <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                </>
              )}
            </svg>
            <span className="hud-btn-text">
              Camera: {activeCamera?.label ?? 'Chase'} (<kbd>C</kbd>)
            </span>
          </button>

          {cameraMenuOpen && (
            <div className="hud-card car-menu" role="menu" aria-label="Select camera angle">
              {CAMERA_MODES.map((mode) => {
                const selected = mode.id === cameraMode;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    className={`car-menu-item${selected ? ' is-selected' : ''}`}
                    onClick={() => {
                      onSelectCamera(mode.id);
                      setCameraMenuOpen(false);
                    }}
                  >
                    <span className="car-menu-label">
                      <span className="car-menu-name">{mode.label}</span>
                      <span className="car-menu-tagline">{mode.tagline}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <button type="button" className="hud-button" title="Reset Car (R)" onClick={onResetCar}>
          <svg
            className="hud-btn-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
            <path d="M3 3v5h5" />
          </svg>
          <span className="hud-btn-text">
            Reset Car (<kbd>R</kbd>)
          </span>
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
