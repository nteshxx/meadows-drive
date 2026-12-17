export type RegionId =
  'downtown' | 'alpine' | 'coast' | 'farmland' | 'canyon' | 'port' | 'castle' | 'highway';

export type SurfaceType =
  | 'road'
  | 'highway'
  | 'bridge'
  | 'cobblestone'
  | 'dirt'
  | 'port'
  | 'meadow'
  | 'shore'
  | 'sand'
  | 'snow'
  | 'tunnel';

export type CameraMode = 'chase' | 'close' | 'hood' | 'far' | 'overhead';

export interface CameraModeOption {
  id: CameraMode;
  label: string;
  tagline: string;
}

export const CAMERA_MODES: readonly CameraModeOption[] = [
  { id: 'chase', label: 'Chase', tagline: 'Balanced follow cam' },
  { id: 'close', label: 'Close', tagline: 'Tight sport bumper' },
  { id: 'hood', label: 'Hood', tagline: 'Bonnet view over road' },
  { id: 'far', label: 'Far', tagline: 'Wide scenic chase' },
  { id: 'overhead', label: 'Overhead', tagline: 'High top-down angle' },
];

export type CarModelId = 'sport-coupe' | 'rally-hatch' | 'roadster' | 'offroad-4x4';

export interface TelemetrySnapshot {
  speedKmh: number;
  surface: SurfaceType;
  region: RegionId;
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

export interface WorldControlsApi {
  resetCar: () => void;
  toggleCamera: () => void;
  setCameraMode: (mode: CameraMode) => void;
  toggleMute: () => void;
  setCarModel: (model: CarModelId) => void;
  setTouchControl: (control: keyof Omit<DriveInput, 'steerAxis'>, active: boolean) => void;
  setTouchSteer: (axis: number) => void;
}

export interface WorldEngineOptions {
  container: HTMLElement;
  onTelemetry: (telemetry: TelemetrySnapshot) => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onMuteChange: (muted: boolean) => void;
  onCarModelChange?: (model: CarModelId) => void;
}
