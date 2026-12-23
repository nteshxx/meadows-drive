import {
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  CAMERA_MODES,
  type CameraMode,
  type CarModelId,
  type DriveConditions,
  type DriveInput,
  type GearLabel,
  type RaceTelemetry,
  type RegionId,
  type SurfaceType,
  TIME_MODES,
} from '../types/world';
import { CAR_MODELS } from '../world/builders/createCar';
import { MAX_SPEED_KMH } from '../world/carPhysics';
import { getCarProfile } from '../world/carProfiles';
import { REGION_LABELS } from '../world/regions';
import { MinimapCanvas } from './MinimapCanvas';

interface HudOverlayProps {
  speedKmh: number;
  gear: GearLabel;
  surface: SurfaceType;
  region: RegionId;
  race: RaceTelemetry;
  carX: number;
  carZ: number;
  carHeading: number;
  cameraMode: CameraMode;
  carModel: CarModelId;
  audioMuted: boolean;
  conditions: DriveConditions;
  isTouchDevice: boolean;
  isFullscreen: boolean;
  canFullscreen: boolean;
  worldReady: boolean;
  onSelectCamera: (mode: CameraMode) => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onResetCar: () => void;
  onTeleportRegion: (region: RegionId) => void;
  onSelectCar: (model: CarModelId) => void;
  onSetConditions: (conditions: DriveConditions) => void;
  onRequestFullscreen: () => void;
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
  track: 'Race Tarmac',
  bridge: 'River Bridge',
  cobblestone: 'Cobblestone',
  meadow: 'Green Meadow',
  shore: 'Lakeside Shore',
  sand: 'Sandy Beach',
  snow: 'Snowy Trail',
  tunnel: 'Hill Tunnel',
  dirt: 'Dirt Trail',
};

function formatLapTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '--:--.--';
  const totalCentis = Math.floor(ms / 10);
  const centis = totalCentis % 100;
  const totalSeconds = Math.floor(totalCentis / 100);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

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

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

/** Translucent HUD for vehicle telemetry, desktop shortcut overlays, and touch Settings & driving controls. */
export function HudOverlay({
  speedKmh,
  gear,
  surface,
  region,
  race,
  carX,
  carZ,
  carHeading,
  cameraMode,
  carModel,
  audioMuted,
  conditions,
  isTouchDevice,
  isFullscreen,
  canFullscreen,
  worldReady,
  onSelectCamera,
  onCycleCamera,
  onToggleMute,
  onResetCar,
  onTeleportRegion,
  onSelectCar,
  onSetConditions,
  onRequestFullscreen,
  onTouchControl,
  onTouchSteer,
}: HudOverlayProps) {
  const redline = getCarProfile(carModel).maxSpeedKmh || MAX_SPEED_KMH;
  const speedRatio = Math.min(1, speedKmh / redline);
  const meterStyle: SpeedMeterStyle = { '--speed-ratio': speedRatio.toFixed(3) };

  const [carMenuOpen, setCarMenuOpen] = useState(false);
  const [mapMenuOpen, setMapMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'main' | 'map'>('main');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const desktopCarPanelRef = useRef<HTMLDivElement | null>(null);
  const desktopMapPanelRef = useRef<HTMLDivElement | null>(null);
  const settingsDialogRef = useRef<HTMLDialogElement | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 1700);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Desktop keyboard shortcuts: C (car menu), M (mute), N (map), R (reset), V (camera), Ctrl+Z (time), Ctrl+X (weather)
  useEffect(() => {
    if (isTouchDevice || !worldReady) return;

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.repeat) return;
      if (isEditableElement(event.target)) return;

      if (event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.code === 'KeyZ') {
          event.preventDefault();
          const idx = TIME_MODES.findIndex((m) => m.id === conditions.time);
          const next = TIME_MODES[(idx + 1) % TIME_MODES.length] ?? TIME_MODES[0];
          if (next) {
            onSetConditions({ ...conditions, time: next.id });
            showToast(`Time: ${next.label}`);
          }
          return;
        }
        if (event.code === 'KeyX') {
          event.preventDefault();
          const nextWeather = !conditions.weather;
          onSetConditions({ ...conditions, weather: nextWeather });
          showToast(`Weather: ${nextWeather ? 'On' : 'Off'}`);
          return;
        }
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === 'c') {
        event.preventDefault();
        setMapMenuOpen(false);
        setCarMenuOpen((open) => {
          const next = !open;
          showToast(next ? 'Select car' : 'Car menu closed');
          return next;
        });
        return;
      }
      if (key === 'm') {
        event.preventDefault();
        const nextMuted = !audioMuted;
        onToggleMute();
        showToast(nextMuted ? 'Sound off' : 'Sound on');
        return;
      }
      if (key === 'n') {
        event.preventDefault();
        setCarMenuOpen(false);
        setMapMenuOpen((open) => {
          const next = !open;
          showToast(next ? 'World map' : 'Map closed');
          return next;
        });
        return;
      }
      if (key === 'r') {
        event.preventDefault();
        onResetCar();
        showToast('Car reset');
        return;
      }
      if (key === 'v') {
        event.preventDefault();
        const idx = CAMERA_MODES.findIndex((m) => m.id === cameraMode);
        const next = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length];
        onCycleCamera();
        if (next) showToast(`Camera: ${next.label}`);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    audioMuted,
    cameraMode,
    conditions,
    isTouchDevice,
    onCycleCamera,
    onResetCar,
    onSetConditions,
    onToggleMute,
    showToast,
    worldReady,
  ]);

  // Dismiss desktop car/map panels on outside click or Escape
  useEffect(() => {
    if (isTouchDevice || (!carMenuOpen && !mapMenuOpen)) return;

    const handlePointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target as Node;
      if (
        carMenuOpen &&
        desktopCarPanelRef.current &&
        !desktopCarPanelRef.current.contains(target)
      ) {
        setCarMenuOpen(false);
      }
      if (
        mapMenuOpen &&
        desktopMapPanelRef.current &&
        !desktopMapPanelRef.current.contains(target)
      ) {
        setMapMenuOpen(false);
      }
    };
    const handleEsc = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCarMenuOpen(false);
        setMapMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [carMenuOpen, isTouchDevice, mapMenuOpen]);

  // Manage native modal <dialog> for mobile Settings panel (with light-dismiss fallback for iOS Safari)
  useEffect(() => {
    const dialog = settingsDialogRef.current;
    if (!dialog) return;

    if (settingsOpen && isTouchDevice) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isTouchDevice, settingsOpen]);

  useEffect(() => {
    const dialog = settingsDialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      setSettingsOpen(false);
      setSettingsTab('main');
    };
    dialog.addEventListener('close', handleClose);

    // Light-dismiss fallback when closedby="any" is unsupported (iOS Safari)
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: globalThis.PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
        );
      };
      const onDown = (e: globalThis.PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: globalThis.PointerEvent) => {
        if (pressedOutside && isOutside(e)) dialog.close();
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      return () => {
        dialog.removeEventListener('close', handleClose);
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, []);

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

  const releaseAllTouchInputs = useCallback(() => {
    wheelPointerIdRef.current = null;
    for (const key of Object.keys(pedalPointersRef.current) as TouchControlKey[]) {
      pedalPointersRef.current[key] = null;
      onTouchControl(key, false);
    }
    setActivePedals({});
    setSteerAxis(0);
    onTouchSteer(0);
  }, [onTouchControl, onTouchSteer]);

  const updateWheelFromEvent = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const knobRadius = Math.min(28, rect.height * 0.42);
    const halfSpan = Math.max(36, rect.width * 0.5 - knobRadius - 8);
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

  const minimapSize = isTouchDevice ? 84 : 132;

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

      {/* Top-center: confirmation toast and touch fullscreen re-entry pill */}
      <div className="hud-top-center">
        {isTouchDevice && canFullscreen && !isFullscreen && (
          <button
            type="button"
            className="hud-pill-btn"
            onClick={onRequestFullscreen}
            aria-label="Enter Fullscreen"
          >
            <svg
              className="hud-pill-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
            </svg>
            <span>Fullscreen</span>
          </button>
        )}
        {toastMessage && (
          <div className="hud-toast" role="status" aria-live="polite">
            {toastMessage}
          </div>
        )}
        {isTouchDevice && race.active && (
          <section
            className="hud-card hud-race-timer is-compact"
            aria-label="Skyline Circuit lap timer"
          >
            <div className="race-timer-head">
              <span className="race-lap-tag">{race.lap === 0 ? 'OUT LAP' : `LAP ${race.lap}`}</span>
              <span className="race-sector-tag">S{race.currentSector}</span>
              {race.offTrack && <span className="race-offtrack-tag">OFF TRACK</span>}
            </div>
            <div className="race-current-time">
              {race.lap === 0 ? 'CROSS START' : formatLapTime(race.currentLapMs)}
            </div>
            <div className="race-splits-row">
              <span>BEST {formatLapTime(race.bestLapMs)}</span>
            </div>
          </section>
        )}
      </div>

      {/* Top-right: lap timer on desktop when on Skyline Circuit; Settings button on touch devices */}
      <div className="hud-actions">
        {!isTouchDevice && race.active && (
          <section className="hud-card hud-race-timer" aria-label="Skyline Circuit lap timer">
            <div className="race-timer-head">
              <span className="race-lap-tag">{race.lap === 0 ? 'OUT LAP' : `LAP ${race.lap}`}</span>
              <span className="race-sector-tag">SECTOR {race.currentSector}</span>
              {race.offTrack && <span className="race-offtrack-tag">OFF TRACK</span>}
            </div>
            <div className="race-current-time">
              {race.lap === 0 ? 'Cross Start Line' : formatLapTime(race.currentLapMs)}
            </div>
            <div className="race-splits-row">
              <span>LAST {formatLapTime(race.lastLapMs)}</span>
              <span>BEST {formatLapTime(race.bestLapMs)}</span>
            </div>
            <div className="race-sectors-row">
              {[0, 1, 2].map((idx) => {
                const secMs = race.lastSectorsMs[idx] ?? null;
                const bestMs = race.bestSectorsMs[idx] ?? null;
                const isBest = secMs !== null && bestMs !== null && secMs <= bestMs;
                return (
                  <span
                    key={idx}
                    className={`race-sector-pill${isBest ? ' is-best' : secMs !== null ? ' is-done' : ''}`}
                  >
                    S{idx + 1} {secMs !== null ? `${(secMs / 1000).toFixed(1)}s` : '--'}
                  </span>
                );
              })}
            </div>
          </section>
        )}
        {isTouchDevice && (
          <button
            type="button"
            className="hud-button"
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            aria-label="Settings"
            onClick={() => {
              releaseAllTouchInputs();
              setSettingsTab('main');
              setSettingsOpen(true);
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
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        )}
      </div>

      {/* Desktop car selection menu (toggled by C) */}
      {!isTouchDevice && carMenuOpen && (
        <div
          ref={desktopCarPanelRef}
          className="hud-card desktop-floating-panel desktop-car-panel"
          role="dialog"
          aria-label="Select car model"
        >
          <div className="panel-header">
            <h2 className="panel-title">Select Car</h2>
            <button
              type="button"
              className="panel-close-btn"
              aria-label="Close car menu"
              onClick={() => setCarMenuOpen(false)}
            >
              ×
            </button>
          </div>
          <div className="panel-list" role="menu">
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
                    showToast(`Car: ${model.name}`);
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
        </div>
      )}

      {/* Desktop full map panel (toggled by N) */}
      {!isTouchDevice && mapMenuOpen && (
        <div
          ref={desktopMapPanelRef}
          className="hud-card desktop-floating-panel desktop-map-panel"
          role="dialog"
          aria-label="World map and region jump"
        >
          <div className="panel-header">
            <h2 className="panel-title">World Map</h2>
            <button
              type="button"
              className="panel-close-btn"
              aria-label="Close world map"
              onClick={() => setMapMenuOpen(false)}
            >
              ×
            </button>
          </div>
          <div className="map-menu-preview">
            <MinimapCanvas
              carX={carX}
              carZ={carZ}
              carHeading={carHeading}
              size={220}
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
                  className={`car-menu-item${selected ? ' is-selected' : ''}`}
                  onClick={() => {
                    onTeleportRegion(id);
                    setMapMenuOpen(false);
                    showToast(`Moved to ${REGION_LABELS[id]}`);
                  }}
                >
                  <span className="car-menu-name">{REGION_LABELS[id]}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Touch device Settings dialog */}
      <dialog
        ref={settingsDialogRef}
        className="settings-dialog"
        aria-labelledby="settings-dialog-title"
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        <div className="settings-sheet">
          <header className="settings-header">
            {settingsTab === 'map' ? (
              <button
                type="button"
                className="settings-back-btn"
                onClick={() => setSettingsTab('main')}
              >
                ← Back
              </button>
            ) : null}
            <h2 id="settings-dialog-title" className="settings-title">
              {settingsTab === 'map' ? 'World Map' : 'Settings'}
            </h2>
            <button
              type="button"
              className="panel-close-btn"
              aria-label="Close settings"
              onClick={() => setSettingsOpen(false)}
            >
              ×
            </button>
          </header>

          {settingsTab === 'main' ? (
            <div className="settings-body">
              <section className="settings-section">
                <h3 className="settings-label">Car</h3>
                <div className="settings-grid-2">
                  {CAR_MODELS.map((model) => {
                    const selected = model.id === carModel;
                    return (
                      <button
                        key={model.id}
                        type="button"
                        aria-pressed={selected}
                        className={`settings-choice${selected ? ' is-selected' : ''}`}
                        onClick={() => {
                          onSelectCar(model.id);
                          showToast(`Car: ${model.name}`);
                        }}
                      >
                        <span
                          className="car-swatch"
                          style={{ backgroundColor: model.swatch }}
                          aria-hidden="true"
                        />
                        <span>{model.name}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="settings-section">
                <h3 className="settings-label">Camera View</h3>
                <div className="settings-grid-3">
                  {CAMERA_MODES.map((mode) => {
                    const selected = mode.id === cameraMode;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        aria-pressed={selected}
                        className={`settings-choice${selected ? ' is-selected' : ''}`}
                        onClick={() => {
                          onSelectCamera(mode.id);
                          showToast(`Camera: ${mode.label}`);
                        }}
                      >
                        <span>{mode.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="settings-section">
                <h3 className="settings-label">Time of Day</h3>
                <div className="settings-grid-4">
                  {TIME_MODES.map((mode) => {
                    const selected = mode.id === conditions.time;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        aria-pressed={selected}
                        className={`settings-choice${selected ? ' is-selected' : ''}`}
                        onClick={() => {
                          onSetConditions({ ...conditions, time: mode.id });
                          showToast(`Time: ${mode.label}`);
                        }}
                      >
                        <span>{mode.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="settings-actions-row">
                <button
                  type="button"
                  className="settings-action-btn"
                  aria-pressed={!audioMuted}
                  onClick={() => {
                    const nextMuted = !audioMuted;
                    onToggleMute();
                    showToast(nextMuted ? 'Sound off' : 'Sound on');
                  }}
                >
                  <span>Sound: {audioMuted ? 'Off' : 'On'}</span>
                </button>

                <button
                  type="button"
                  className={`settings-action-btn${conditions.weather ? ' is-selected' : ''}`}
                  aria-pressed={conditions.weather}
                  onClick={() => {
                    const nextWeather = !conditions.weather;
                    onSetConditions({ ...conditions, weather: nextWeather });
                    showToast(`Weather: ${nextWeather ? 'On' : 'Off'}`);
                  }}
                >
                  <span>Weather: {conditions.weather ? 'On' : 'Off'}</span>
                </button>

                <button
                  type="button"
                  className="settings-action-btn"
                  onClick={() => setSettingsTab('map')}
                >
                  <span>Open Map</span>
                </button>

                <button
                  type="button"
                  className="settings-action-btn is-danger"
                  onClick={() => {
                    onResetCar();
                    setSettingsOpen(false);
                    showToast('Car reset');
                  }}
                >
                  <span>Reset Car</span>
                </button>
              </section>
            </div>
          ) : (
            <div className="settings-body settings-map-body">
              <div className="map-menu-preview">
                <MinimapCanvas
                  carX={carX}
                  carZ={carZ}
                  carHeading={carHeading}
                  size={168}
                  followCar={false}
                />
              </div>
              <div className="settings-grid-2">
                {(Object.keys(REGION_LABELS) as RegionId[]).map((id) => {
                  const selected = id === region;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={selected}
                      className={`settings-choice${selected ? ' is-selected' : ''}`}
                      onClick={() => {
                        onTeleportRegion(id);
                        setSettingsOpen(false);
                        showToast(`Moved to ${REGION_LABELS[id]}`);
                      }}
                    >
                      <span>{REGION_LABELS[id]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </dialog>

      <div className="hud-bottom-left">
        <section className="hud-card hud-minimap" aria-label="Live minimap">
          <span className="minimap-north" aria-hidden="true">
            N
          </span>
          <MinimapCanvas carX={carX} carZ={carZ} carHeading={carHeading} size={minimapSize} />
        </section>
      </div>

      {/* Desktop-only unobtrusive shortcut hint */}
      {!isTouchDevice && (
        <section className="hud-shortcut-hint" aria-label="Shortcut keys">
          <span>
            <kbd>C</kbd> Car
          </span>
          <span>
            <kbd>V</kbd> Camera
          </span>
          <span>
            <kbd>M</kbd> Sound
          </span>
          <span>
            <kbd>N</kbd> Map
          </span>
          <span>
            <kbd>R</kbd> Reset
          </span>
          <span>
            <kbd>Ctrl</kbd>+<kbd>Z</kbd> Time
          </span>
          <span>
            <kbd>Ctrl</kbd>+<kbd>X</kbd> Weather
          </span>
        </section>
      )}

      {/* Touch driving controls (rendered only on touch devices) */}
      {isTouchDevice && (
        <section className="hud-touch-pad" aria-label="Touch driving controls">
          <div
            className={`steer-slider-track${steerAxis !== 0 ? ' is-active' : ''}`}
            role="slider"
            tabIndex={0}
            aria-label="Steering slider"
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
            <span className="steer-slider-center-tick" aria-hidden="true" />
            <span className="steer-slider-rail" aria-hidden="true" />
            <svg
              className="steer-slider-chevron is-left"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="10 3 5 8 10 13" />
            </svg>
            <svg
              className="steer-slider-chevron is-right"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="6 3 11 8 6 13" />
            </svg>
            <div
              className="steer-slider-knob"
              aria-hidden="true"
              style={{
                transform: `translateX(calc(${(-steerAxis).toFixed(3)} * var(--steer-travel, 3.6rem)))`,
              }}
            >
              <svg
                className="steer-slider-wheel-icon"
                viewBox="0 0 100 100"
                aria-hidden="true"
                style={{ transform: `rotate(${(-steerAxis * 42).toFixed(1)}deg)` }}
              >
                <circle cx="50" cy="50" r="38" fill="none" stroke="currentColor" strokeWidth="9" />
                <path
                  d="M16 52 L39 48 M84 52 L61 48 M50 61 L50 86"
                  stroke="currentColor"
                  strokeWidth="8"
                  strokeLinecap="round"
                />
                <circle cx="50" cy="52" r="10" fill="currentColor" />
              </svg>
            </div>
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
                {control === 'backward' ? (
                  <svg
                    className="pedal-icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="6.5" />
                    <path d="M4.2 6.8a9.5 9.5 0 0 0 0 10.4" />
                    <path d="M19.8 6.8a9.5 9.5 0 0 1 0 10.4" />
                    <line x1="12" y1="8.8" x2="12" y2="12.2" />
                    <circle cx="12" cy="15" r="0.6" fill="currentColor" />
                  </svg>
                ) : control === 'brake' ? (
                  <svg
                    className="pedal-icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 17c2-4 5-6 8-6s5 2 6 6" />
                    <path d="M4 11c2.5-3.5 5.5-5 8.5-5s5 1.5 6.5 4.5" />
                    <line x1="4" y1="19.5" x2="20" y2="19.5" />
                  </svg>
                ) : (
                  <span className="pedal-treads" aria-hidden="true" />
                )}
                <span className="pedal-label">{shortLabel}</span>
              </button>
            ))}
          </div>
        </section>
      )}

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
          <div className="speed-subrow">
            <span className="speed-unit">km/h</span>
            <span className="speed-gear" data-gear={gear} title={`Gear ${gear}`}>
              {gear}
            </span>
          </div>
        </div>
      </section>
    </aside>
  );
}
