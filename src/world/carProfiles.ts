import type { CarModelId, CarProfile } from '../types/world';

/**
 * Per-car driving feature sets (plan.md §3). Every multiplier is expressed relative to the
 * original single global tuning, so `BASELINE` exactly reproduces the legacy feel.
 */
export const BASELINE_PROFILE: CarProfile = {
  id: 'sport-coupe', // placeholder id; never matched directly
  name: 'Baseline',
  maxSpeedKmh: 120,
  gearUpshiftNorms: [0.2, 0.42, 0.66, 0.86, 1.0],
  shiftTimeSec: 0.09,
  lowGearPull: 1.28,
  topGearPull: 0.66,
  dragMul: {},
  gripMul: {},
  accelMul: 1,
  brakeMul: 1,
  reverseMul: 1,
  steerMul: 1,
  lateralGripMul: 1,
  driftKeep: 0.4,
  driftYawMul: 1,
  airDragMul: 1,
  sandLandingDamp: 0,
  suspensionTravel: [-0.18, 0.1],
  engine: 'cruise',
};

export const CAR_PROFILES: Record<CarModelId, CarProfile> = {
  'sport-coupe': {
    id: 'sport-coupe',
    name: 'Apex GT',
    maxSpeedKmh: 155,
    // 6-speed close-ratio sport DCT
    gearUpshiftNorms: [0.15, 0.3, 0.47, 0.65, 0.83, 1.0],
    shiftTimeSec: 0.065,
    lowGearPull: 1.38,
    topGearPull: 0.56,
    // Tarmac king: aero downforce above 90 km/h; punishes leaving the road
    dragMul: { sand: 1.4, snow: 1.4, meadow: 1.15, shore: 1.1 },
    gripMul: { sand: 0.75, snow: 0.75, dirt: 0.9, meadow: 0.92 },
    accelMul: 1.12,
    brakeMul: 1.18,
    reverseMul: 0.9,
    steerMul: 1.0,
    lateralGripMul: 1.0,
    driftKeep: 0.35,
    driftYawMul: 1.0,
    airDragMul: 1.0,
    sandLandingDamp: 0,
    suspensionTravel: [-0.14, 0.08],
    aeroGripBonusSpeed: 90,
    aeroGripBonus: 1.15,
    engine: 'peaky',
  },

  'rally-hatch': {
    id: 'rally-hatch',
    name: 'Alpine RS',
    maxSpeedKmh: 132,
    // 5-speed short-ratio sequential rally box
    gearUpshiftNorms: [0.17, 0.35, 0.56, 0.78, 1.0],
    shiftTimeSec: 0.075,
    lowGearPull: 1.42,
    topGearPull: 0.64,
    // Rally anti-lag: keeps momentum through handbrake drifts, thrives on loose surfaces
    dragMul: { sand: 0.8, snow: 0.85, meadow: 0.8, shore: 1.0 },
    gripMul: { sand: 1.15, snow: 1.15, dirt: 1.2, cobblestone: 0.95 },
    accelMul: 1.08,
    brakeMul: 1.06,
    reverseMul: 1,
    steerMul: 1.05,
    lateralGripMul: 0.96,
    driftKeep: 0.6,
    driftYawMul: 1.55,
    airDragMul: 0.95,
    sandLandingDamp: 0.04,
    suspensionTravel: [-0.2, 0.12],
    engine: 'gravel',
  },

  roadster: {
    id: 'roadster',
    name: 'Coastline Spider',
    maxSpeedKmh: 138,
    // 5-speed grand touring manual
    gearUpshiftNorms: [0.2, 0.41, 0.63, 0.83, 1.0],
    shiftTimeSec: 0.11,
    lowGearPull: 1.24,
    topGearPull: 0.68,
    // Open-top agility: zero penalty on road surfaces, light body floats slightly
    dragMul: { meadow: 1.3, shore: 1.15 },
    gripMul: {
      road: 1.06,
      track: 1.06,
      bridge: 1.06,
      cobblestone: 1.04,
      tunnel: 1.06,
    },
    accelMul: 1.04,
    brakeMul: 1.08,
    reverseMul: 1,
    steerMul: 1.12,
    lateralGripMul: 1.02,
    driftKeep: 0.45,
    driftYawMul: 1.18,
    airDragMul: 1.15,
    sandLandingDamp: 0.02,
    suspensionTravel: [-0.15, 0.09],
    engine: 'cruise',
  },

  'offroad-4x4': {
    id: 'offroad-4x4',
    name: 'Meadows Bronco',
    maxSpeedKmh: 108,
    // 4-speed heavy-duty low-range crawler box
    gearUpshiftNorms: [0.21, 0.46, 0.74, 1.0],
    shiftTimeSec: 0.14,
    lowGearPull: 1.52,
    topGearPull: 0.72,
    // Low-range crawl: eats sand/snow/shore, climbs what others can't
    dragMul: { sand: 0.35, snow: 0.35, shore: 0.5, meadow: 0.7, dirt: 0.6 },
    gripMul: { sand: 1.25, snow: 1.25, shore: 1.2, dirt: 1.25, meadow: 1.1 },
    accelMul: 0.94,
    brakeMul: 0.9,
    reverseMul: 1.15,
    steerMul: 0.92,
    lateralGripMul: 1.08,
    driftKeep: 0.5,
    driftYawMul: 1.2,
    airDragMul: 0.8,
    sandLandingDamp: 0.1,
    suspensionTravel: [-0.24, 0.14],
    engine: 'throb',
  },
};

export function getCarProfile(modelId: CarModelId): CarProfile {
  return CAR_PROFILES[modelId] ?? BASELINE_PROFILE;
}
