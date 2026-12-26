import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { CameraMode, CarModelId, DriftMarkTuple, DriveConditions } from '../types/world';
import { CYCLE_SECONDS, INITIAL_CONDITIONS } from '../world/conditions';

export const MAX_PERSISTED_DRIFT_MARKS = 450;

const VALID_CARS: ReadonlySet<CarModelId> = new Set([
  'sport-coupe',
  'rally-hatch',
  'roadster',
  'offroad-4x4',
]);

const VALID_CAMERAS: ReadonlySet<CameraMode> = new Set([
  'chase',
  'close',
  'hood',
  'cockpit',
  'far',
  'overhead',
]);

const memoryFallback = new Map<string, string>();
const safeStorage: StateStorage = {
  getItem(name) {
    try {
      if (typeof globalThis.localStorage !== 'undefined') {
        return globalThis.localStorage.getItem(name);
      }
    } catch {
      // Fallback for restricted storage contexts
    }
    return memoryFallback.get(name) ?? null;
  },
  setItem(name, value) {
    try {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.setItem(name, value);
        return;
      }
    } catch {
      // Quota or privacy-mode fallback
    }
    memoryFallback.set(name, value);
  },
  removeItem(name) {
    try {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.removeItem(name);
      }
    } catch {
      // Ignore removal error
    }
    memoryFallback.delete(name);
  },
};

function getUrlPreferenceOverrides(): {
  carModel?: CarModelId;
  time?: DriveConditions['time'];
  weather?: boolean;
} {
  try {
    const params = new URLSearchParams(globalThis.location?.search);
    const carParam = params.get('car') as CarModelId | null;
    const timeParam = params.get('time');
    const weatherParam = params.get('weather');
    return {
      carModel: carParam && VALID_CARS.has(carParam) ? carParam : undefined,
      time:
        timeParam === 'day' ||
        timeParam === 'sunset' ||
        timeParam === 'night' ||
        timeParam === 'cycle'
          ? timeParam
          : undefined,
      weather: weatherParam === 'clear' ? false : weatherParam === 'on' ? true : undefined,
    };
  } catch {
    return {};
  }
}

export interface GamePreferencesState {
  carModel: CarModelId;
  cameraMode: CameraMode;
  audioMuted: boolean;
  conditions: DriveConditions;
  cycleSeconds: number;
  driftMarks: DriftMarkTuple[];
  desktopHelpVisible: boolean;
  bestLapTimes: Partial<Record<CarModelId, number>>;
  setCarModel: (carModel: CarModelId) => void;
  setCameraMode: (cameraMode: CameraMode) => void;
  setAudioMuted: (audioMuted: boolean) => void;
  setConditions: (conditions: DriveConditions) => void;
  setCycleSeconds: (cycleSeconds: number) => void;
  setConditionsAndCycle: (conditions: DriveConditions, cycleSeconds?: number) => void;
  setDriftMarks: (driftMarks: DriftMarkTuple[]) => void;
  clearDriftMarks: () => void;
  setDesktopHelpVisible: (visible: boolean) => void;
  setBestLapTime: (carModel: CarModelId, lapMs: number) => void;
}

const urlOverrides = getUrlPreferenceOverrides();

export const useGamePreferencesStore = create<GamePreferencesState>()(
  persist(
    (set) => ({
      carModel: urlOverrides.carModel ?? 'sport-coupe',
      cameraMode: 'chase',
      audioMuted: false,
      conditions: {
        time: urlOverrides.time ?? INITIAL_CONDITIONS.time,
        weather: urlOverrides.weather ?? INITIAL_CONDITIONS.weather,
      },
      cycleSeconds: 0,
      driftMarks: [],
      desktopHelpVisible: false,
      bestLapTimes: {},
      setCarModel: (carModel) =>
        set(() => ({
          carModel: VALID_CARS.has(carModel) ? carModel : 'sport-coupe',
        })),
      setCameraMode: (cameraMode) =>
        set(() => ({
          cameraMode: VALID_CAMERAS.has(cameraMode) ? cameraMode : 'chase',
        })),
      setAudioMuted: (audioMuted) => set(() => ({ audioMuted })),
      setConditions: (conditions) => set(() => ({ conditions })),
      setCycleSeconds: (cycleSeconds) =>
        set(() => ({
          cycleSeconds: ((cycleSeconds % CYCLE_SECONDS) + CYCLE_SECONDS) % CYCLE_SECONDS,
        })),
      setConditionsAndCycle: (conditions, cycleSeconds) =>
        set((state) => ({
          conditions,
          cycleSeconds:
            cycleSeconds === undefined
              ? state.cycleSeconds
              : ((cycleSeconds % CYCLE_SECONDS) + CYCLE_SECONDS) % CYCLE_SECONDS,
        })),
      setDriftMarks: (driftMarks) =>
        set(() => ({
          driftMarks:
            driftMarks.length > MAX_PERSISTED_DRIFT_MARKS
              ? driftMarks.slice(-MAX_PERSISTED_DRIFT_MARKS)
              : driftMarks,
        })),
      clearDriftMarks: () => set(() => ({ driftMarks: [] })),
      setDesktopHelpVisible: (desktopHelpVisible) => set(() => ({ desktopHelpVisible })),
      setBestLapTime: (carModel, lapMs) =>
        set((state) => {
          const prev = state.bestLapTimes[carModel];
          if (typeof prev === 'number' && prev <= lapMs) return state;
          return { bestLapTimes: { ...state.bestLapTimes, [carModel]: lapMs } };
        }),
    }),
    {
      name: 'meadows-drive-preferences-v1',
      version: 3,
      storage: createJSONStorage(() => safeStorage),
      migrate: (persistedState, version) => {
        let next = (persistedState ?? {}) as Partial<GamePreferencesState>;
        if (version < 2) {
          next = {
            ...next,
            conditions: { time: 'cycle', weather: false },
          };
        }
        if (version < 3) {
          next = {
            ...next,
            desktopHelpVisible: false,
          };
        }
        return next;
      },
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<GamePreferencesState>;
        const nextCar =
          urlOverrides.carModel ??
          (persisted.carModel && VALID_CARS.has(persisted.carModel)
            ? persisted.carModel
            : currentState.carModel);
        const nextCamera =
          persisted.cameraMode && VALID_CAMERAS.has(persisted.cameraMode)
            ? persisted.cameraMode
            : currentState.cameraMode;
        const persistedConditions = persisted.conditions;
        const nextConditions: DriveConditions = {
          time: urlOverrides.time ?? persistedConditions?.time ?? currentState.conditions.time,
          weather:
            urlOverrides.weather ??
            (typeof persistedConditions?.weather === 'boolean'
              ? persistedConditions.weather
              : currentState.conditions.weather),
        };
        const rawCycle =
          typeof persisted.cycleSeconds === 'number' && Number.isFinite(persisted.cycleSeconds)
            ? persisted.cycleSeconds
            : 0;
        const rawDrift = Array.isArray(persisted.driftMarks)
          ? persisted.driftMarks.filter(
              (item): item is DriftMarkTuple => Array.isArray(item) && item.length === 12,
            )
          : [];
        const rawBestLaps: Partial<Record<CarModelId, number>> = {};
        if (persisted.bestLapTimes && typeof persisted.bestLapTimes === 'object') {
          for (const key of VALID_CARS) {
            const val = (persisted.bestLapTimes as Record<string, unknown>)[key];
            if (typeof val === 'number' && Number.isFinite(val) && val > 1000) {
              rawBestLaps[key] = val;
            }
          }
        }
        return {
          ...currentState,
          carModel: nextCar,
          cameraMode: nextCamera,
          audioMuted:
            typeof persisted.audioMuted === 'boolean'
              ? persisted.audioMuted
              : currentState.audioMuted,
          conditions: nextConditions,
          cycleSeconds: ((rawCycle % CYCLE_SECONDS) + CYCLE_SECONDS) % CYCLE_SECONDS,
          driftMarks: rawDrift.slice(-MAX_PERSISTED_DRIFT_MARKS),
          desktopHelpVisible:
            typeof persisted.desktopHelpVisible === 'boolean'
              ? persisted.desktopHelpVisible
              : currentState.desktopHelpVisible,
          bestLapTimes: rawBestLaps,
        };
      },
    },
  ),
);
