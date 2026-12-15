export type RegionId =
  'meadows' | 'highway' | 'coast' | 'mountains' | 'pine-forest' | 'lake' | 'snow';

export type SurfaceType =
  'road' | 'highway' | 'bridge' | 'cobblestone' | 'meadow' | 'shore' | 'sand' | 'snow' | 'tunnel';

export type CameraMode = 'chase' | 'overhead';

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
}

export interface WorldControlsApi {
  resetCar: () => void;
  toggleCamera: () => void;
  toggleMute: () => void;
  setTouchControl: (control: keyof Omit<DriveInput, 'steerAxis'>, active: boolean) => void;
  setTouchSteer: (axis: number) => void;
}

export interface WorldEngineOptions {
  container: HTMLElement;
  onTelemetry: (telemetry: TelemetrySnapshot) => void;
  onPose?: (x: number, z: number, heading: number) => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onMuteChange: (muted: boolean) => void;
}
