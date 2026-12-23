import { type TransitionEvent, useCallback, useEffect, useRef } from 'react';

interface LoadingScreenProps {
  visible: boolean;
  progress: number;
  statusText: string;
  carName: string;
  locationName: string;
  isTouchDevice: boolean;
  readyToEnter: boolean;
  errorMessage: string | null;
  onTapToPlay: () => void;
  onRetry: () => void;
  onExited: () => void;
}

const DESKTOP_KEYS: readonly { keys: string[]; label: string }[] = [
  { keys: ['W'], label: 'Drive' },
  { keys: ['A', 'D'], label: 'Steer' },
  { keys: ['S'], label: 'Brake' },
  { keys: ['Space'], label: 'Drift' },
  { keys: ['C'], label: 'Car' },
  { keys: ['V'], label: 'Camera' },
  { keys: ['M'], label: 'Sound' },
  { keys: ['N'], label: 'Map' },
  { keys: ['R'], label: 'Reset' },
  { keys: ['Ctrl', 'Z'], label: 'Time' },
  { keys: ['Ctrl', 'X'], label: 'Weather' },
];

/** Full-screen cinematic loading screen with real asset progress, error retry, and mobile Tap to Play. */
export function LoadingScreen({
  visible,
  progress,
  statusText,
  carName,
  locationName,
  isTouchDevice,
  readyToEnter,
  errorMessage,
  onTapToPlay,
  onRetry,
  onExited,
}: LoadingScreenProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const exitedRef = useRef(false);

  const finishExit = useCallback(() => {
    if (exitedRef.current) return;
    exitedRef.current = true;
    onExited();
  }, [onExited]);

  useEffect(() => {
    if (visible) {
      exitedRef.current = false;
      return;
    }
    const node = rootRef.current;
    if (!node || node.getAnimations().length === 0) {
      finishExit();
      return;
    }
    const fallbackTimer = window.setTimeout(finishExit, 500);
    return () => window.clearTimeout(fallbackTimer);
  }, [visible, finishExit]);

  const handleTransitionEnd = (event: TransitionEvent<HTMLElement>) => {
    if (!visible && event.target === rootRef.current && event.propertyName === 'opacity') {
      finishExit();
    }
  };

  const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <section
      ref={rootRef}
      className={`loader-screen${visible ? '' : ' is-exiting'}`}
      aria-label="Loading Meadows Drive"
      aria-busy={!readyToEnter && !errorMessage}
      onTransitionEnd={handleTransitionEnd}
    >
      <img
        src="/loading-hero.webp"
        alt=""
        className="loader-hero-img"
        decoding="async"
        fetchPriority="high"
      />
      <div className="loader-scrim" aria-hidden="true" />

      <div className="loader-content">
        <header className="loader-header">
          <div className="loader-brand">
            <h1 className="loader-game-title">MEADOWS DRIVE</h1>
            <p className="loader-game-subtitle">OPEN-WORLD CRUISING</p>
          </div>
          <div className="loader-meta">
            <p className="loader-car-name">{carName}</p>
            <p className="loader-location-name">{locationName}</p>
          </div>
        </header>

        <footer className="loader-footer">
          <div className="loader-tips">
            {isTouchDevice ? (
              <p className="loader-touch-tip">
                Slide left or right to steer · Gas &amp; brake on the right
              </p>
            ) : (
              <ul className="loader-key-guide" aria-label="Controls guide">
                {DESKTOP_KEYS.map((item) => (
                  <li key={item.label} className="loader-key-item">
                    {item.keys.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                    <span>{item.label}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="loader-status-area">
            {errorMessage ? (
              <div className="loader-error-box" role="alert">
                <p className="loader-error-text">{errorMessage}</p>
                <button type="button" className="loader-action-btn" onClick={onRetry}>
                  Retry
                </button>
              </div>
            ) : isTouchDevice && readyToEnter ? (
              <button type="button" className="loader-action-btn is-play" onClick={onTapToPlay}>
                Tap to Play
              </button>
            ) : (
              <div className="loader-progress-box" role="status" aria-live="polite">
                <div className="loader-progress-row">
                  <span className="loader-status-text">{statusText}</span>
                  <span className="loader-percent">{clampedProgress}%</span>
                </div>
                <div
                  className="loader-progress-track"
                  role="progressbar"
                  aria-valuenow={clampedProgress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="loader-progress-fill" style={{ width: `${clampedProgress}%` }} />
                </div>
              </div>
            )}
          </div>
        </footer>
      </div>
    </section>
  );
}
