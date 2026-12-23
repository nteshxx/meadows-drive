import {
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useGamePreferencesStore } from '../state/useGamePreferencesStore';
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
import { getCarProfile } from '../world/carProfiles';
import { REGION_LABELS } from '../world/regions';
import { MinimapCanvas } from './MinimapCanvas';

interface HudOverlayProps {
  speedKmh: number;
  surface: SurfaceType;
  region: RegionId;
  carX: number;
  carZ: number;
  carHeading: number;
  cameraMode: CameraMode;
  carModel: CarModelId;
  audioMuted: boolean;
  onSelectCamera: (mode: CameraMode) => void;
  onToggleMute: () => void;
  onResetCar: () => void;
  onTeleportRegion: (region: RegionId) => void;
  onSelectCar: (model: CarModelId) => void;
  onTouchControl: (control: keyof Omit<DriveInput, 'steerAxis'>, active: boolean) => void;
  onTouchSteer: (axis: number) => void;
}

type TouchControlKey = keyof Omit<DriveInput, 'steerAxis'>;

type SpeedMeterStyle = CSSProperties & {
  '--speed-ratio': string;
};

const GAUGE_ARC_LENGTH = (240 / 360) * 2 * Math.PI * 44;
const GAUGE_TICKS = Array.from({ length: 9 }, (_, i) => {
  const angleRad = ((150 + i * 30) * Math.PI) / 180;
  const major = i % 2 === 0;
  const rInner = major ? 34.5 : 37;
  const rOuter = 40.5;
  return {
    i,
    major,
    x1: 60 + Math.cos(angleRad) * rInner,
    y1: 56 + Math.sin(angleRad) * rInner,
    x2: 60 + Math.cos(angleRad) * rOuter,
    y2: 56 + Math.sin(angleRad) * rOuter,
  };
});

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
  dirt: 'Dirt Trail',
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

function isCompactViewport(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(pointer: coarse), (max-width: 720px)').matches
  );
}

/** Accessible translucent HUD for vehicle telemetry, keyboard legend, and mobile wheel/pedals. */
export function HudOverlay({
  speedKmh,
  surface,
  region,
  carX,
  carZ,
  carHeading,
  cameraMode,
  carModel,
  audioMuted,
  onSelectCamera,
  onToggleMute,
  onResetCar,
  onTeleportRegion,
  onSelectCar,
  onTouchControl,
  onTouchSteer,
}: HudOverlayProps) {
  const redline = getCarProfile(carModel).maxSpeedKmh || MAX_SPEED_KMH;
  const speedRatio = Math.min(1, speedKmh / redline);
  const meterStyle: SpeedMeterStyle = { '--speed-ratio': speedRatio.toFixed(3) };

  const [carMenuOpen, setCarMenuOpen] = useState(false);
  const [cameraMenuOpen, setCameraMenuOpen] = useState(false);
  const [mapMenuOpen, setMapMenuOpen] = useState(false);
  const desktopHelpVisible = useGamePreferencesStore((s) => s.desktopHelpVisible);
  const setDesktopHelpVisible = useGamePreferencesStore((s) => s.setDesktopHelpVisible);
  const [mobileHelpOpen, setMobileHelpOpen] = useState(false);
  const helpOpen = isCompactViewport() ? mobileHelpOpen : desktopHelpVisible;
  const carPickerRef = useRef<HTMLDivElement | null>(null);
  const cameraPickerRef = useRef<HTMLDivElement | null>(null);
  const mapPickerRef = useRef<HTMLDivElement | null>(null);
  const helpCardRef = useRef<HTMLElement | null>(null);
  const helpBtnRef = useRef<HTMLButtonElement | null>(null);
  const activeCar = CAR_MODELS.find((m) => m.id === carModel) ?? CAR_MODELS[0];
  const activeCamera = CAMERA_MODES.find((m) => m.id === cameraMode) ?? CAMERA_MODES[0];

  useEffect(() => {
    const handleHelpShortcut = (event: globalThis.KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.metaKey && event.key.toLowerCase() === 'h') {
        event.preventDefault();
        if (isCompactViewport()) {
          setMobileHelpOpen((open) => !open);
        } else {
          setDesktopHelpVisible(!desktopHelpVisible);
        }
      }
    };
    window.addEventListener('keydown', handleHelpShortcut);
    return () => window.removeEventListener('keydown', handleHelpShortcut);
  }, [desktopHelpVisible, setDesktopHelpVisible]);

  useEffect(() => {
    const isMobileHelpOpen = mobileHelpOpen && isCompactViewport();
    if (!carMenuOpen && !cameraMenuOpen && !mapMenuOpen && !isMobileHelpOpen) return;
    const handlePointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target as Node;
      if (carPickerRef.current && !carPickerRef.current.contains(target)) {
        setCarMenuOpen(false);
      }
      if (cameraPickerRef.current && !cameraPickerRef.current.contains(target)) {
        setCameraMenuOpen(false);
      }
      if (mapPickerRef.current && !mapPickerRef.current.contains(target)) {
        setMapMenuOpen(false);
      }
      if (
        isMobileHelpOpen &&
        helpCardRef.current &&
        !helpCardRef.current.contains(target) &&
        !helpBtnRef.current?.contains(target)
      ) {
        setMobileHelpOpen(false);
      }
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCarMenuOpen(false);
        setCameraMenuOpen(false);
        setMapMenuOpen(false);
        if (isMobileHelpOpen) setMobileHelpOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [carMenuOpen, cameraMenuOpen, mapMenuOpen, mobileHelpOpen]);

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
              setMapMenuOpen(false);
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
              setMapMenuOpen(false);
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
        <div ref={mapPickerRef} className="car-picker">
          <button
            type="button"
            className="hud-button"
            aria-haspopup="menu"
            aria-expanded={mapMenuOpen}
            title="World Map & Region Jump"
            onClick={() => {
              setCarMenuOpen(false);
              setCameraMenuOpen(false);
              setMapMenuOpen((open) => !open);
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
              <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" />
              <line x1="8" y1="2" x2="8" y2="18" />
              <line x1="16" y1="6" x2="16" y2="22" />
            </svg>
            <span className="hud-btn-text">World Map &amp; Regions</span>
          </button>

          {mapMenuOpen && (
            <div className="hud-card car-menu map-menu" role="menu" aria-label="Jump to region">
              <div className="map-menu-preview">
                <MinimapCanvas
                  carX={carX}
                  carZ={carZ}
                  carHeading={carHeading}
                  size={136}
                  followCar={false}
                />
              </div>
              <div className="map-region-grid">
                {(Object.keys(REGION_LABELS) as RegionId[]).map((id) => {
                  const selected = id === region;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      className={`car-menu-item${selected ? ' is-selected' : ''}`}
                      onClick={() => {
                        onTeleportRegion(id);
                        setMapMenuOpen(false);
                      }}
                    >
                      <span className="car-menu-name">{REGION_LABELS[id]}</span>
                    </button>
                  );
                })}
              </div>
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

        <button
          ref={helpBtnRef}
          type="button"
          className="hud-button help-info-btn"
          aria-expanded={helpOpen}
          title="Help & Controls (Ctrl+H)"
          onClick={() => {
            setCarMenuOpen(false);
            setCameraMenuOpen(false);
            setMapMenuOpen(false);
            if (isCompactViewport()) {
              setMobileHelpOpen((open) => !open);
            } else {
              setDesktopHelpVisible(!desktopHelpVisible);
            }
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
            <circle cx="12" cy="12" r="9" />
            <line x1="12" y1="16" x2="12" y2="12" />
            <line x1="12" y1="8" x2="12.01" y2="8" />
          </svg>
          <span className="hud-btn-text">Help &amp; Controls</span>
        </button>
      </div>

      <div className={`hud-bottom-left${helpOpen ? ' has-help-open' : ''}`}>
        <section className="hud-card hud-minimap" aria-label="Live minimap">
          <MinimapCanvas carX={carX} carZ={carZ} carHeading={carHeading} size={132} />
        </section>

        {helpOpen && (
          <section
            ref={helpCardRef}
            className="hud-card hud-controls"
            aria-label="Keyboard controls"
          >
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
              <li>
                <kbd>Ctrl</kbd>+<kbd>Z</kbd> <span>Cycle Time / Weather</span>
              </li>
              <li>
                <kbd>Ctrl</kbd>+<kbd>X</kbd> <span>Regional Weather</span>
              </li>
              <li>
                <kbd>Ctrl</kbd>+<kbd>H</kbd> <span>Toggle Help</span>
              </li>
            </ul>
          </section>
        )}
      </div>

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

      <section
        className={`hud-card hud-speedometer${speedRatio > 0.86 ? ' is-redline' : ''}`}
        aria-label="Speedometer"
        style={meterStyle}
      >
        <svg className="speed-gauge" viewBox="0 0 120 96" aria-hidden="true">
          <defs>
            <linearGradient id="speedArcGrad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#69d864" />
              <stop offset="58%" stopColor="#f3d250" />
              <stop offset="100%" stopColor="#f26444" />
            </linearGradient>
          </defs>
          <path className="speed-gauge-track" d="M 21.9 78 A 44 44 0 1 1 98.1 78" />
          <path
            className="speed-gauge-fill"
            d="M 21.9 78 A 44 44 0 1 1 98.1 78"
            stroke="url(#speedArcGrad)"
            strokeDasharray={GAUGE_ARC_LENGTH}
            strokeDashoffset={GAUGE_ARC_LENGTH * (1 - speedRatio)}
          />
          {GAUGE_TICKS.map((t) => (
            <line
              key={t.i}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              className={t.major ? 'speed-tick is-major' : 'speed-tick'}
            />
          ))}
          <g
            className="speed-needle-group"
            style={{ transform: `rotate(${(-120 + speedRatio * 240).toFixed(1)}deg)` }}
          >
            <line x1="60" y1="56" x2="60" y2="19" className="speed-needle" />
          </g>
          <circle cx="60" cy="56" r="3.4" className="speed-needle-cap" />
        </svg>
        <div className="speed-readout">
          <span className="speed-number">{speedKmh}</span>
          <span className="speed-unit">km/h</span>
        </div>
      </section>
    </aside>
  );
}
