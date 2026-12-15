import { type TransitionEvent, useCallback, useEffect, useRef } from 'react';

interface LoadingScreenProps {
  visible: boolean;
  onExited: () => void;
}

/** Lightweight React ring loader shown while the lazy 3D world chunk and first frame load. */
export function LoadingScreen({ visible, onExited }: LoadingScreenProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const exitedRef = useRef(false);

  const finishExit = useCallback(() => {
    if (exitedRef.current) return;
    exitedRef.current = true;
    onExited();
  }, [onExited]);

  useEffect(() => {
    if (visible) return;
    const node = rootRef.current;
    if (!node || node.getAnimations().length === 0) {
      finishExit();
      return;
    }
    const fallbackTimer = window.setTimeout(finishExit, 450);
    return () => window.clearTimeout(fallbackTimer);
  }, [visible, finishExit]);

  const handleTransitionEnd = (event: TransitionEvent<HTMLElement>) => {
    if (!visible && event.target === rootRef.current && event.propertyName === 'opacity') {
      finishExit();
    }
  };

  return (
    <section
      ref={rootRef}
      className={visible ? 'loader-screen' : 'loader-screen is-exiting'}
      aria-label="Loading Meadows Drive"
      aria-busy={visible}
      onTransitionEnd={handleTransitionEnd}
    >
      <div className="loader-card" role="status" aria-live="polite">
        <svg
          className="loader-ring-svg"
          viewBox="0 0 56 56"
          width="56"
          height="56"
          fill="none"
          aria-hidden="true"
        >
          <circle className="loader-ring-track" cx="28" cy="28" r="22" strokeWidth="5" />
          <circle
            className="loader-ring-arc"
            cx="28"
            cy="28"
            r="22"
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray="68 140"
          />
        </svg>
        <p className="loader-title">Meadows Drive</p>
        <p className="loader-subtitle">Loading...</p>
      </div>
    </section>
  );
}
