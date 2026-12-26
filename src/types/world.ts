export type RegionId =
  | 'meadows'
  | 'coast'
  | 'mountains'
  | 'pine-forest'
  | 'lake'
  | 'snow'
  | 'desert'
  | 'delta'
  | 'canyon'
  | 'circuit'
  | 'city';

export type SurfaceType =
  | 'road'
  | 'track'
  | 'bridge'
  | 'cobblestone'
  | 'meadow'
  | 'shore'
  | 'sand'
  | 'snow'
  | 'tunnel'
  | 'dirt';

export type CameraMode = 'chase' | 'close' | 'hood' | 'cockpit' | 'far' | 'overhead';

export interface CameraModeOption {
  id: CameraMode;
  label: string;
  tagline: string;
}

export const CAMERA_MODES: readonly CameraModeOption[] = [
  { id: 'chase', label: 'Chase', tagline: 'Balanced follow cam' },
  { id: 'close', label: 'Close', tagline: 'Tight sport bumper' },
  { id: 'hood', label: 'Hood', tagline: 'Bonnet view over road' },
  { id: 'cockpit', label: 'Cockpit', tagline: 'Driver eye & steering wheel' },
  { id: 'far', label: 'Far', tagline: 'Wide scenic chase' },
  { id: 'overhead', label: 'Overhead', tagline: 'High top-down angle' },
];

export type CarModelId = 'sport-coupe' | 'rally-hatch' | 'roadster' | 'offroad-4x4';

export type GearLabel = 'R' | 'N' | '1' | '2' | '3' | '4' | '5' | '6';

export interface TelemetrySnapshot {
  speedKmh: number;
  gear: GearLabel;
  surface: SurfaceType;
  region: RegionId;
  x: number;
  z: number;
  heading: number;
}

export interface RaceTelemetry {
  active: boolean;
  lap: number;
  currentLapMs: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  currentSectorsMs: readonly [number | null, number | null, number | null];
  lastSectorsMs: readonly [number | null, number | null, number | null];
  bestSectorsMs: readonly [number | null, number | null, number | null];
  currentSector: 1 | 2 | 3;
  offTrack: boolean;
}

export interface DriveInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  brake: boolean;
  /** Optional continuous steering axis in [-1, 1] (+1 left, -1 right) for touch wheel control. */
  steerAxis?: number;
}

export interface CarState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  vy: number;
  grounded: boolean;
  heading: number; // 0 = facing -Z
  speed: number; // m/s signed forward velocity
  gear: GearLabel;
  rpmRatio: number; // 0..1 normalized engine RPM within active gear
  isShifting: boolean;
  isDownshifting: boolean;
  throttleLevel: number; // 0..1 smoothed drive pedal input
  brakePressure: number; // 0..1 smoothed brake bite pressure
  driftIntensity: number; // 0..1 lateral slip intensity
  steerAngle: number;
  wheelSpin: number;
  pitch: number;
  roll: number;
  bodyPitch: number;
  bodyRoll: number;
  suspensionY: number;
  suspensionVel: number;
  isBraking: boolean;
  impactYaw: number;
  surface: SurfaceType;
}

export interface RoadSample {
  x: number;
  z: number;
  y: number;
  tx: number;
  tz: number;
  isBridge: boolean;
}

export interface RoadSplineSpec {
  id: string;
  samples: RoadSample[];
  closed: boolean;
  halfWidth: number;
  getHalfWidth?: (sample: RoadSample) => number;
  surface: SurfaceType;
  isTunnel?: boolean;
}

export interface CircleCollider {
  x: number;
  z: number;
  radius: number;
  minY?: number;
  maxY?: number;
}

export interface WallCollider {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  halfThickness: number;
  minYOffset?: number;
  maxYOffset?: number;
}

export type TimeMode = 'day' | 'sunset' | 'night' | 'cycle';

export interface TimeModeOption {
  id: TimeMode;
  label: string;
}

export const TIME_MODES: readonly TimeModeOption[] = [
  { id: 'cycle', label: 'Cycle' },
  { id: 'day', label: 'Day' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'night', label: 'Night' },
];

export interface DriveConditions {
  time: TimeMode;
  weather: boolean;
}

/** Serialized tire rubber quad: [ax, ay, az, ageSec, bx, by, bz, opacity, edgeX, edgeZ, nx, nz]. */
export type DriftMarkTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface WorldControlsApi {
  setConditions: (settings: DriveConditions) => void;
  resetCar: () => void;
  teleportToRegion: (region: RegionId) => void;
  toggleCamera: () => void;
  setCameraMode: (mode: CameraMode) => void;
  toggleMute: () => void;
  setCarModel: (model: CarModelId) => void;
  setTouchControl: (control: keyof Omit<DriveInput, 'steerAxis'>, active: boolean) => void;
  setTouchSteer: (axis: number) => void;
  setPaused: (paused: boolean) => void;
}

/** Per-car driving feature set (see plan.md §3). */
export interface CarProfile {
  id: CarModelId;
  name: string;
  /** Display top speed used for the HUD redline. */
  maxSpeedKmh: number;
  /** Normalized forward speed thresholds (0..1 of maxSpeedKmh) for each forward gear 1..N. */
  gearUpshiftNorms: readonly number[];
  /** Upshift clutch-cut duration in seconds. */
  shiftTimeSec: number;
  /** Wheel acceleration multiplier in 1st gear. */
  lowGearPull: number;
  /** Wheel acceleration multiplier in top gear. */
  topGearPull: number;
  /** Multiplier applied to surface drag per surface (road-adjacent surfaces excluded). */
  dragMul: Partial<Record<SurfaceType, number>>;
  /** Multiplier applied to surface grip per surface. */
  gripMul: Partial<Record<SurfaceType, number>>;
  /** Global accel multiplier on launch/cruise constants. */
  accelMul: number;
  /** Braking deceleration multiplier (baseline = 1). */
  brakeMul: number;
  /** Reverse speed multiplier (fraction of baseline 14 m/s). */
  reverseMul: number;
  /** Steering rate multiplier. */
  steerMul: number;
  /** Lateral tire grip multiplier (grounded cornering). */
  lateralGripMul: number;
  /** Handbrake drift speed scrub fraction kept while sliding (higher = keeps momentum). */
  driftKeep: number;
  /** Handbrake yaw boost multiplier. */
  driftYawMul: number;
  /** Air drag multiplier (airborne). */
  airDragMul: number;
  /** Landing impact damp bonus applied on sand-like surfaces (0 = baseline 0.65). */
  sandLandingDamp: number;
  /** Suspension travel limits [min, max] (metres of body offset). */
  suspensionTravel: [number, number];
  /** Extra yaw rate when this profile's signature speed condition is met. */
  aeroGripBonusSpeed?: number;
  aeroGripBonus?: number;
  /** Engine sound pitch curve character: 'peaky' | 'gravel' | 'cruise' | 'throb'. */
  engine: 'peaky' | 'gravel' | 'cruise' | 'throb';
}

export interface WorldEngineOptions {
  container: HTMLElement;
  onTelemetry: (telemetry: TelemetrySnapshot) => void;
  onRaceTelemetry?: (race: RaceTelemetry) => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onMuteChange: (muted: boolean) => void;
  onCarModelChange?: (model: CarModelId) => void;
}
