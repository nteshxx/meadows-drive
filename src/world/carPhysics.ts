import type {
  CarProfile,
  CarState,
  CircleCollider,
  DriveInput,
  GearLabel,
  WallCollider,
} from '../types/world';
import { BASELINE_PROFILE } from './carProfiles';
import {
  ALL_ROAD_SPECS,
  CIRCUIT_START_LINE,
  getDriveableSurfaceHeight,
  getTerrainHeight,
  HIGHWAY_4L_HALF_WIDTH,
  MOUNTAIN_OVERLOOK,
  PLAYABLE_RADIUS,
  ROAD_HALF_WIDTH,
  SNOW_TUNNEL_END_Z,
  SNOW_TUNNEL_START_Z,
  SNOW_TUNNEL_X,
  TUNNEL_CEILING_CLEARANCE,
  TUNNEL_FLOOR_Y,
  TUNNEL_PORTAL_HALF_X,
  TUNNEL_Z,
  WATER_LEVEL,
} from './terrainMath';

/** Legacy global top speed (kept for HUD defaults when no profile is supplied). */
export const MAX_SPEED_KMH = 120;
/** Global chassis mass multiplier applied uniformly across all vehicles (+25% weight). */
export const CAR_WEIGHT_MULTIPLIER = 1.25;
const MASS_INERTIA_INV = 1 / CAR_WEIGHT_MULTIPLIER;
const MAX_FORWARD_SPEED_MPS = MAX_SPEED_KMH / 3.6;
const GRAVITY = 15.5;
const AIR_DETACH_DROP = 0.15;
// A rounded capsule footprint covers the bumpers while keeping the sides close to the tires.
const BODY_RADIUS = 1.06;
const HALF_SPINE = 1.12;

function approachZero(value: number, step: number): number {
  return Math.abs(value) <= step ? 0 : value - Math.sign(value) * step;
}

const COLLIDER_CELL_SIZE = 12;
const COLLIDER_GRID_MIN = -480;
const COLLIDER_GRID_DIM = 80;

type ColliderGrid = CircleCollider[][];

interface WallGrid {
  cells: number[][];
  seen: Uint32Array;
  queryId: number;
}

const colliderGridCache = new WeakMap<readonly CircleCollider[], ColliderGrid>();
const wallGridCache = new WeakMap<readonly WallCollider[], WallGrid>();

function clampColliderCoord(value: number): number {
  const idx = Math.floor((value - COLLIDER_GRID_MIN) / COLLIDER_CELL_SIZE);
  return Math.max(0, Math.min(COLLIDER_GRID_DIM - 1, idx));
}

function getColliderGrid(colliders: readonly CircleCollider[]): ColliderGrid {
  const cached = colliderGridCache.get(colliders);
  if (cached) return cached;

  const grid: ColliderGrid = Array.from(
    { length: COLLIDER_GRID_DIM * COLLIDER_GRID_DIM },
    () => [],
  );
  for (const c of colliders) {
    const idx = clampColliderCoord(c.z) * COLLIDER_GRID_DIM + clampColliderCoord(c.x);
    grid[idx]?.push(c);
  }
  colliderGridCache.set(colliders, grid);
  return grid;
}

function getWallGrid(walls: readonly WallCollider[]): WallGrid {
  const cached = wallGridCache.get(walls);
  if (cached) return cached;

  const cells: number[][] = Array.from({ length: COLLIDER_GRID_DIM * COLLIDER_GRID_DIM }, () => []);
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    if (!w) continue;
    const pad = w.halfThickness + BODY_RADIUS + HALF_SPINE;
    const minGx = clampColliderCoord(Math.min(w.ax, w.bx) - pad);
    const maxGx = clampColliderCoord(Math.max(w.ax, w.bx) + pad);
    const minGz = clampColliderCoord(Math.min(w.az, w.bz) - pad);
    const maxGz = clampColliderCoord(Math.max(w.az, w.bz) + pad);
    for (let gz = minGz; gz <= maxGz; gz++) {
      const rowOffset = gz * COLLIDER_GRID_DIM;
      for (let gx = minGx; gx <= maxGx; gx++) {
        cells[rowOffset + gx]?.push(i);
      }
    }
  }
  const grid: WallGrid = {
    cells,
    seen: new Uint32Array(walls.length),
    queryId: 0,
  };
  wallGridCache.set(walls, grid);
  return grid;
}

interface RoadSpawnPoint {
  x: number;
  y: number;
  z: number;
  heading: number;
}

const EXCLUDED_SPAWN_ROAD_IDS = new Set([
  'turtle-crossing',
  'desert-pier-sandbar',
  'lake-wooden-pier',
  'desert-pyramid-ramp',
  'desert-pyramid-link',
  'circuit-pit',
  'stadium-driveway',
  'bank-driveway',
  'city-museum-driveway',
  'east-trumpet-ne-ramp',
  'east-trumpet-se-ramp',
  'snow-interchange-sw-ramp',
  'snow-interchange-ne-ramp',
  'east-connector',
  'east-lake-connector',
  'circuit-south-link',
  'city-south-link',
  'city-museum-west-link',
]);

function isNearOtherRoadAtSameLevel(
  x: number,
  y: number,
  z: number,
  selfId: string,
  selfHalfWidth: number,
): boolean {
  for (const other of ALL_ROAD_SPECS) {
    if (other.id === selfId) continue;
    const minClearSq = (selfHalfWidth + other.halfWidth + 4.5) ** 2;
    for (const s of other.samples) {
      if (Math.abs(s.y - y) > 2.2) continue;
      if ((s.x - x) ** 2 + (s.z - z) ** 2 < minClearSq) return true;
    }
  }
  return false;
}

const ALL_SPAWN_POINTS: RoadSpawnPoint[] = ALL_ROAD_SPECS.filter(
  (spec) => !spec.isTunnel && !EXCLUDED_SPAWN_ROAD_IDS.has(spec.id),
).flatMap((spec) => {
  const pts: RoadSpawnPoint[] = [];
  const isDivided4L = (s: { x: number; z: number }) =>
    (spec.id === 'highway-4l' && s.z <= 195) ||
    (spec.id === 'colossal-hill-road' && s.x > -235);
  let distSinceLast = Infinity;
  let prevSample = spec.samples[0];

  for (let i = 0; i < spec.samples.length; i++) {
    const s = spec.samples[i];
    if (!s) continue;
    if (prevSample) {
      distSinceLast += Math.hypot(s.x - prevSample.x, s.z - prevSample.z);
    }
    prevSample = s;

    const prev = spec.samples[i - 1];
    const next = spec.samples[i + 1];
    if (s.isBridge || prev?.isBridge || next?.isBridge) continue;
    if (!spec.closed && (i < 4 || i > spec.samples.length - 5)) continue;

    // Skip Hill Tunnel & Snow Mountain Tunnel bores and portal aprons
    if (Math.abs(s.z - TUNNEL_Z) < 9 && Math.abs(s.x) < TUNNEL_PORTAL_HALF_X + 9) continue;
    if (
      Math.abs(s.x - SNOW_TUNNEL_X) < 12 &&
      s.z >= SNOW_TUNNEL_START_Z - 10 &&
      s.z <= SNOW_TUNNEL_END_Z + 10
    ) {
      continue;
    }

    // Skip Mountain Overlook loop, Circuit Start/Finish gantry, and Highway gantries
    if (Math.hypot(s.x - MOUNTAIN_OVERLOOK.x, s.z - MOUNTAIN_OVERLOOK.z) < 12) continue;
    if (Math.hypot(s.x - CIRCUIT_START_LINE.x, s.z - CIRCUIT_START_LINE.z) < 12) continue;
    if (spec.id === 'highway-4l' && (Math.abs(s.z + 124) < 8 || Math.abs(s.z - 124) < 8)) {
      continue;
    }

    // Skip junctions/intersections with other roads at the same elevation
    const hw = spec.getHalfWidth ? spec.getHalfWidth(s) : spec.halfWidth;
    if (isNearOtherRoadAtSameLevel(s.x, s.y, s.z, spec.id, hw)) continue;

    // Space candidates evenly (~14 m apart) so dense splines don't cluster
    if (distSinceLast < 14) continue;
    distSinceLast = 0;

    if (isDivided4L(s)) {
      // Alternate carriageways in the right-hand lane, clear of the center Jersey median
      const dir = pts.length % 2 === 0 ? 1 : -1;
      const tx = dir * s.tx;
      const tz = dir * s.tz;
      const laneOffset = Math.min(3.85, HIGHWAY_4L_HALF_WIDTH * 0.5);
      pts.push({
        x: s.x + -tz * laneOffset,
        y: s.y,
        z: s.z + tx * laneOffset,
        heading: Math.atan2(-tx, -tz),
      });
    } else {
      pts.push({
        x: s.x,
        y: s.y,
        z: s.z,
        heading: Math.atan2(-s.tx, -s.tz),
      });
    }
  }
  return pts;
});

function pickRandomRoadSpawn(): RoadSpawnPoint {
  const pt = ALL_SPAWN_POINTS[Math.floor(Math.random() * ALL_SPAWN_POINTS.length)];
  return pt ?? { x: 55.43, y: 0.08, z: 32, heading: -Math.PI / 6 };
}

/** Picks the nearest clean road spawn point to (refX, refZ), falling back to the closest road overall. */
function pickRegionWeightedSpawn(refX: number, refZ: number): RoadSpawnPoint {
  if (ALL_SPAWN_POINTS.length === 0) return pickRandomRoadSpawn();

  const closePoints: RoadSpawnPoint[] = [];
  let closest = ALL_SPAWN_POINTS[0];
  let closestDistSq = Infinity;

  for (const pt of ALL_SPAWN_POINTS) {
    const dSq = (pt.x - refX) ** 2 + (pt.z - refZ) ** 2;
    if (dSq < closestDistSq) {
      closestDistSq = dSq;
      closest = pt;
    }
    if (dSq < 42 * 42) {
      closePoints.push(pt);
    }
  }

  if (closePoints.length > 0) {
    return closePoints[Math.floor(Math.random() * closePoints.length)] ?? closest ?? pickRandomRoadSpawn();
  }
  return closest ?? pickRandomRoadSpawn();
}

export function createInitialCarState(preferRegion?: { x: number; z: number }): CarState {
  const spawn = preferRegion
    ? pickRegionWeightedSpawn(preferRegion.x, preferRegion.z)
    : pickRandomRoadSpawn();
  const surfaceInfo = getDriveableSurfaceHeight(spawn.x, spawn.z, spawn.y);
  return {
    x: spawn.x,
    y: surfaceInfo.y,
    z: spawn.z,
    vx: 0,
    vz: 0,
    vy: 0,
    grounded: true,
    heading: spawn.heading,
    speed: 0,
    gear: 'N',
    rpmRatio: 0.18,
    isShifting: false,
    isDownshifting: false,
    throttleLevel: 0,
    brakePressure: 0,
    driftIntensity: 0,
    steerAngle: 0,
    wheelSpin: 0,
    pitch: 0,
    roll: 0,
    bodyPitch: 0,
    bodyRoll: 0,
    suspensionY: 0,
    suspensionVel: 0,
    isBraking: false,
    impactYaw: 0,
    surface: surfaceInfo.surface,
  };
}

const SURFACE_DRAG: Partial<Record<CarState['surface'], number>> = {
  meadow: 0.18,
  dirt: 0.08,
  sand: 0.34,
  snow: 0.22,
  shore: 1.4,
};

const SURFACE_GRIP: Partial<Record<CarState['surface'], number>> = {
  track: 1.09,
  sand: 0.86,
  snow: 0.78,
  shore: 0.72,
};

interface SurfaceFeelState {
  grip: number;
  drag: number;
}

const surfaceFeelCache = new WeakMap<CarState, SurfaceFeelState>();
const shiftTimerCache = new WeakMap<CarState, number>();
const downshiftTimerCache = new WeakMap<CarState, number>();
const reverseHoldCache = new WeakMap<CarState, number>();

function computeRpmTorqueMultiplier(engine: CarProfile['engine'], rpmRatio: number): number {
  const band = Math.max(0, Math.min(1, (rpmRatio - 0.22) / 0.76));
  if (engine === 'peaky') {
    return 0.68 + 0.52 * Math.sin(band * Math.PI * 0.76);
  }
  if (engine === 'gravel') {
    return 0.84 + 0.34 * Math.sin(band * Math.PI * 0.88);
  }
  if (engine === 'throb') {
    return 1.14 - 0.28 * band * band;
  }
  return 0.8 + 0.28 * Math.sin(band * Math.PI * 0.82);
}

/** Advances arcade car driving physics, surface alignment, water drag, and obstacle collisions. */
export function stepCarPhysics(
  state: CarState,
  input: DriveInput,
  colliders: CircleCollider[],
  wallColliders: readonly WallCollider[],
  dt: number,
  profile: CarProfile = BASELINE_PROFILE,
): number {
  const clampedDt = Math.min(dt, 0.05);
  let maxImpact = 0;

  const targetGrip = (SURFACE_GRIP[state.surface] ?? 1) * (profile.gripMul[state.surface] ?? 1);
  const targetDrag = (SURFACE_DRAG[state.surface] ?? 0) * (profile.dragMul[state.surface] ?? 1);
  let surfaceFeel = surfaceFeelCache.get(state);
  if (!surfaceFeel) {
    surfaceFeel = { grip: targetGrip, drag: targetDrag };
    surfaceFeelCache.set(state, surfaceFeel);
  } else {
    const surfaceBlend = Math.min(1, 1 - Math.exp(-8 * clampedDt));
    surfaceFeel.grip += (targetGrip - surfaceFeel.grip) * surfaceBlend;
    surfaceFeel.drag += (targetDrag - surfaceFeel.drag) * surfaceBlend;
  }

  const maxForwardSpeed = (MAX_FORWARD_SPEED_MPS * profile.maxSpeedKmh) / MAX_SPEED_KMH;
  const maxReverseSpeed = 14 * profile.reverseMul;
  const baseDriveAccel = 8.8 * profile.accelMul * MASS_INERTIA_INV;
  const reverseAccel = 6.2 * profile.accelMul * MASS_INERTIA_INV;
  const brakeDecel = 31 * profile.brakeMul * MASS_INERTIA_INV;
  const coastDrag = 6.4 * MASS_INERTIA_INV;

  const throttle = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
  const keyboardSteer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const steerInput =
    keyboardSteer !== 0 ? keyboardSteer : Math.max(-1, Math.min(1, input.steerAxis ?? 0));

  // Smooth front wheel steering angle (taper slightly above 115 km/h for high-speed stability)
  const highSpeedSteerScale = Math.max(0.68, 1 - Math.max(0, Math.abs(state.speed) - 32) * 0.0085);
  const targetSteer = steerInput * 0.56 * highSpeedSteerScale;
  state.steerAngle +=
    (targetSteer - state.steerAngle) * Math.min(1, clampedDt * (11 * MASS_INERTIA_INV));

  const oldFx = -Math.sin(state.heading);
  const oldFz = -Math.cos(state.heading);
  const oldRx = Math.cos(state.heading);
  const oldRz = -Math.sin(state.heading);

  let forwardSpeed = state.vx * oldFx + state.vz * oldFz;
  const preLateralSpeed = state.vx * oldRx + state.vz * oldRz;
  const totalSpeed = Math.hypot(state.vx, state.vz);
  const speedNorm = Math.min(1, totalSpeed / 7.5);

  // Brief reverse lockout hold when braking to a stop from forward motion
  let reverseHold = reverseHoldCache.get(state) ?? 0;
  if (throttle < 0 && !input.brake) {
    if (forwardSpeed > 0.35) {
      reverseHold = 0.18;
    } else if (reverseHold > 0) {
      reverseHold = Math.max(0, reverseHold - clampedDt);
    }
  } else {
    reverseHold = 0;
  }
  reverseHoldCache.set(state, reverseHold);

  const isBrakingIntent =
    input.brake ||
    (throttle < 0 && forwardSpeed > 0.35) ||
    (throttle > 0 && forwardSpeed < -0.35) ||
    (throttle < 0 && reverseHold > 0);
  const isDriveIntent = !isBrakingIntent && throttle !== 0;
  const isLaunchRev = state.grounded && input.brake && throttle > 0 && Math.abs(forwardSpeed) < 0.8;

  const targetThrottleLevel = isDriveIntent || isLaunchRev ? 1 : 0;
  const throttleRate = isDriveIntent || isLaunchRev ? (profile.engine === 'gravel' ? 11 : 14) : 18;
  state.throttleLevel +=
    (targetThrottleLevel - state.throttleLevel) * Math.min(1, 1 - Math.exp(-throttleRate * clampedDt));

  const targetBrakePressure = isBrakingIntent ? 1 : 0;
  const brakeRate = isBrakingIntent ? 13 : 16;
  state.brakePressure +=
    (targetBrakePressure - state.brakePressure) * Math.min(1, 1 - Math.exp(-brakeRate * clampedDt));

  // Automatic gearbox state, upshift clutch-cut timer, downshift rev-match blip, and per-gear RPM
  const upshifts =
    profile.gearUpshiftNorms.length > 0
      ? profile.gearUpshiftNorms
      : BASELINE_PROFILE.gearUpshiftNorms;
  const forwardNorm = Math.max(0, Math.min(1, forwardSpeed / Math.max(1, maxForwardSpeed)));
  const prevGear = state.gear;
  let gearIdx = 0;
  let shiftTimer = Math.max(0, (shiftTimerCache.get(state) ?? 0) - clampedDt);
  let downshiftTimer = Math.max(0, (downshiftTimerCache.get(state) ?? 0) - clampedDt);

  if (isLaunchRev) {
    state.gear = '1';
    shiftTimer = 0;
    downshiftTimer = 0;
    const launchTargetRpm = 0.22 + 0.62 * state.throttleLevel;
    state.rpmRatio += (launchTargetRpm - state.rpmRatio) * Math.min(1, clampedDt * 12);
  } else if (
    forwardSpeed < -0.35 ||
    (Math.abs(forwardSpeed) <= 0.35 && throttle < 0 && !input.brake && reverseHold <= 0)
  ) {
    state.gear = 'R';
    shiftTimer = 0;
    downshiftTimer = 0;
    const revNorm = Math.min(1, Math.abs(forwardSpeed) / Math.max(1, maxReverseSpeed));
    state.rpmRatio = 0.22 + revNorm * 0.73;
  } else if (Math.abs(forwardSpeed) <= 0.35 && (throttle <= 0 || isBrakingIntent)) {
    state.gear = 'N';
    shiftTimer = 0;
    downshiftTimer = 0;
    state.rpmRatio = 0.18;
  } else {
    gearIdx =
      prevGear === 'N' || prevGear === 'R'
        ? 0
        : Math.min(upshifts.length - 1, Math.max(0, Number(prevGear) - 1));
    while (gearIdx < upshifts.length - 1 && forwardNorm >= (upshifts[gearIdx] ?? 1)) {
      gearIdx += 1;
    }
    while (shiftTimer <= 0 && gearIdx > 0 && forwardNorm < (upshifts[gearIdx - 1] ?? 0) * 0.74) {
      gearIdx -= 1;
    }
    state.gear = String(gearIdx + 1) as GearLabel;
    if (
      state.grounded &&
      prevGear !== 'N' &&
      prevGear !== 'R' &&
      Number(state.gear) > Number(prevGear) &&
      throttle > 0 &&
      !input.brake
    ) {
      shiftTimer = profile.shiftTimeSec;
      downshiftTimer = 0;
    } else if (
      state.grounded &&
      prevGear !== 'N' &&
      prevGear !== 'R' &&
      Number(state.gear) < Number(prevGear)
    ) {
      downshiftTimer = 0.18;
    }
    const bandLow = gearIdx === 0 ? 0 : (upshifts[gearIdx - 1] ?? 0) * 0.72;
    const bandHigh = upshifts[gearIdx] ?? 1;
    const bandProgress = Math.max(
      0,
      Math.min(1, (forwardNorm - bandLow) / Math.max(0.05, bandHigh - bandLow)),
    );
    const downshiftBlip = downshiftTimer > 0 ? 0.16 * (downshiftTimer / 0.18) : 0;
    state.rpmRatio = Math.min(0.98, 0.22 + bandProgress * 0.76 + downshiftBlip);
  }

  if (!state.grounded || throttle <= 0 || input.brake) {
    shiftTimer = 0;
  }
  if (!state.grounded) {
    downshiftTimer = 0;
  }
  shiftTimerCache.set(state, shiftTimer);
  downshiftTimerCache.set(state, downshiftTimer);
  state.isShifting = shiftTimer > 0;
  state.isDownshifting = downshiftTimer > 0;

  const isHandbrakeDrift =
    state.grounded && input.brake && totalSpeed > 4.5 && Math.abs(steerInput) > 0.05;
  const isPowersliding =
    state.grounded &&
    totalSpeed > 6.5 &&
    (Math.abs(preLateralSpeed) > (state.driftIntensity > 0.08 ? 2.4 : 4.6) || isHandbrakeDrift);

  let braking = false;
  let activeGearPull = 1;
  if (state.grounded) {
    const brakeSurfaceScale = 0.62 + 0.38 * Math.min(1.15, surfaceFeel.grip);
    const activeBrakeDecel = brakeDecel * brakeSurfaceScale * (0.32 + 0.68 * state.brakePressure);

    if (input.brake) {
      braking = true;
      if (isHandbrakeDrift) {
        // Handbrake drift scrubs speed gently while kicking the tail out
        const driftScrub = (throttle > 0 ? 8.5 : 14.5) * (1 - profile.driftKeep) * MASS_INERTIA_INV;
        forwardSpeed = approachZero(forwardSpeed, driftScrub * clampedDt);
      } else {
        forwardSpeed = approachZero(forwardSpeed, activeBrakeDecel * 1.15 * clampedDt);
      }
    } else if (throttle > 0) {
      if (forwardSpeed < -0.35) {
        braking = true;
        forwardSpeed = Math.min(0, forwardSpeed + activeBrakeDecel * clampedDt);
      } else if (state.isShifting) {
        // Brief clutch-cut without artificial reverse lurch
        forwardSpeed = approachZero(forwardSpeed, coastDrag * 0.45 * clampedDt);
        activeGearPull = 0;
      } else {
        const gearProgress = gearIdx / Math.max(1, upshifts.length - 1);
        const gearPull =
          profile.lowGearPull - gearProgress * (profile.lowGearPull - profile.topGearPull);
        const rpmCurve = computeRpmTorqueMultiplier(profile.engine, state.rpmRatio);
        const topFade = forwardNorm > 0.93 ? Math.max(0.22, 1 - (forwardNorm - 0.93) / 0.085) : 1;
        const launchTraction =
          gearIdx === 0
            ? Math.min(1.06, 0.72 + 0.28 * surfaceFeel.grip)
            : Math.min(1.04, 0.85 + 0.15 * surfaceFeel.grip);
        const pedalScale = 0.25 + 0.75 * state.throttleLevel;
        const currentAccel = baseDriveAccel * gearPull * rpmCurve * topFade * launchTraction * pedalScale;
        activeGearPull = gearPull;
        forwardSpeed = Math.min(maxForwardSpeed, forwardSpeed + currentAccel * clampedDt);
      }
    } else if (throttle < 0) {
      if (forwardSpeed > 0.35) {
        braking = true;
        forwardSpeed = Math.max(0, forwardSpeed - activeBrakeDecel * clampedDt);
      } else if (reverseHold > 0) {
        braking = true;
        forwardSpeed = 0;
      } else {
        forwardSpeed = Math.max(
          -maxReverseSpeed,
          forwardSpeed - reverseAccel * (0.3 + 0.7 * state.throttleLevel) * clampedDt,
        );
      }
    } else {
      forwardSpeed = approachZero(forwardSpeed, coastDrag * clampedDt);
    }

    // Subtle longitudinal slope gravity when rolling (parked cars stay planted)
    if (!braking && !(Math.abs(forwardSpeed) < 0.35 && throttle === 0)) {
      forwardSpeed += -GRAVITY * Math.sin(state.pitch) * 0.42 * clampedDt;
    }

    // Off-road surface drag (smoothed across road-to-offroad borders, scaled inversely with mass inertia)
    if (surfaceFeel.drag > 0.001) {
      forwardSpeed *= Math.max(0, 1 - surfaceFeel.drag * MASS_INERTIA_INV * clampedDt);
    }
  } else {
    // Airborne: tires have no ground traction; preserve horizontal momentum with slight air drag
    braking = input.brake;
    const airDrag = Math.max(0, 1 - 0.12 * profile.airDragMul * MASS_INERTIA_INV * clampedDt);
    state.vx *= airDrag;
    state.vz *= airDrag;
  }

  state.isBraking = braking;

  // Aero downforce signature: extra cornering grip once past the profile's threshold speed
  const aeroGrip =
    profile.aeroGripBonusSpeed !== undefined &&
    profile.aeroGripBonus !== undefined &&
    Math.abs(state.speed) * 3.6 > profile.aeroGripBonusSpeed
      ? profile.aeroGripBonus
      : 1;

  // Steering yaw rate scales with speed, smoothed surface grip, trail braking, and handbrake drift boost
  if (state.grounded) {
    const steerDir = forwardSpeed >= -0.2 ? 1 : -1;
    const grip = surfaceFeel.grip;
    const isTrailBraking =
      braking && !isHandbrakeDrift && state.brakePressure > 0.2 && Math.abs(steerInput) > 0.05 && totalSpeed > 5;
    const yawBoost = isHandbrakeDrift
      ? 1.42 * profile.driftYawMul
      : isPowersliding
        ? 1.14
        : isTrailBraking
          ? 1.12
          : 1;
    const turnRate = 2.35 * grip * yawBoost * profile.steerMul * MASS_INERTIA_INV ** 0.65;
    state.heading += state.steerAngle * turnRate * speedNorm * steerDir * clampedDt;
  }
  const yawDecay = Math.exp(-7 * clampedDt);
  state.heading += (state.impactYaw * (1 - yawDecay)) / 7;
  state.impactYaw *= yawDecay;

  const fx = -Math.sin(state.heading);
  const fz = -Math.cos(state.heading);
  const rx = Math.cos(state.heading);
  const rz = -Math.sin(state.heading);

  let lateralSpeed = 0;
  if (state.grounded) {
    // Re-project existing world momentum onto the rotated car frame, keeping longitudinal drive speed
    const deltaForward = forwardSpeed - (state.vx * oldFx + state.vz * oldFz);
    const carriedVx = state.vx + oldFx * deltaForward;
    const carriedVz = state.vz + oldFz * deltaForward;
    const projectedForward = carriedVx * fx + carriedVz * fz;
    lateralSpeed = carriedVx * rx + carriedVz * rz;

    // Lateral tire grip: low during handbrake/powerslide, high during normal cornering or recovery
    const grip = surfaceFeel.grip;
    let lateralGrip = 16.0 * grip * aeroGrip * profile.lateralGripMul * MASS_INERTIA_INV;
    if (isHandbrakeDrift) {
      lateralGrip = 2.1 * grip * profile.driftYawMul * MASS_INERTIA_INV;
    } else if (isPowersliding) {
      lateralGrip =
        (throttle > 0 && Math.abs(steerInput) > 0.05 ? 3.7 : 7.2) * grip * MASS_INERTIA_INV;
    }

    lateralSpeed *= Math.exp(-lateralGrip * clampedDt);
    lateralSpeed = Math.max(-32, Math.min(32, lateralSpeed));

    // Induced tire scrub while sliding sideways
    const slideDrag = Math.min(0.45, Math.abs(lateralSpeed) * 0.014);
    const trimmedForward = projectedForward * Math.max(0, 1 - slideDrag * clampedDt);

    state.vx = fx * trimmedForward + rx * lateralSpeed;
    state.vz = fz * trimmedForward + rz * lateralSpeed;

    const newMag = Math.hypot(state.vx, state.vz);
    if (trimmedForward > 0 && newMag > maxForwardSpeed) {
      const cap = maxForwardSpeed / newMag;
      state.vx *= cap;
      state.vz *= cap;
    }
  }

  const travelDist = Math.hypot(state.vx, state.vz) * clampedDt;
  const subSteps = Math.max(1, Math.min(8, Math.ceil(travelDist / 0.75)));
  const subDt = clampedDt / subSteps;

  const colliderGrid = getColliderGrid(colliders);
  const wallGrid = getWallGrid(wallColliders);

  let nextX = state.x;
  let nextZ = state.z;
  const contact = (nx: number, nz: number, depth: number, arm: number, solid = false) => {
    nextX += nx * depth;
    nextZ += nz * depth;
    const closing = -(state.vx * nx + state.vz * nz);
    if (closing <= 0) return;

    // A scrape only loses speed in proportion to the incoming normal impulse.
    // Slow contacts settle against a barrier without bouncing on every step.
    const tangent = -state.vx * nz + state.vz * nx;
    const slide = approachZero(tangent, closing * (solid ? 0.32 : 0.16));
    const rebound = Math.min(4.2, Math.max(0, closing - 2.8) * (solid ? 0.18 : 0.12));
    state.vx = nx * rebound - nz * slide;
    state.vz = nz * rebound + nx * slide;

    const impact = Math.max(0, Math.min(1, (closing - 1.5) / 23));
    if (impact <= maxImpact) return;
    const jolt = impact - maxImpact;
    maxImpact = impact;
    const side = nx * rx + nz * rz;
    const longitudinal = nx * fx + nz * fz;
    state.bodyPitch += longitudinal * jolt * 0.105;
    state.bodyRoll += side * jolt * 0.105;
    state.suspensionVel -= jolt * 0.95;
    state.impactYaw = Math.max(
      -2,
      Math.min(2, state.impactYaw - arm * side * jolt * 2.2 * MASS_INERTIA_INV),
    );
  };

  // Find the closest point along the car's centerline to a post or rail end.
  const roundContact = (x: number, z: number, radius: number, solid: boolean) => {
    const arm = Math.max(-HALF_SPINE, Math.min(HALF_SPINE, (x - nextX) * fx + (z - nextZ) * fz));
    const dx = nextX + fx * arm - x;
    const dz = nextZ + fz * arm - z;
    const minDist = BODY_RADIUS + radius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= minDist * minDist) return;
    if (d2 < 1e-10) {
      contact(rx, rz, minDist, arm, solid);
      return;
    }
    const distance = Math.sqrt(d2);
    contact(dx / distance, dz / distance, minDist - distance, arm, solid);
  };

  for (let step = 0; step < subSteps; step++) {
    nextX = state.x + state.vx * subDt;
    nextZ = state.z + state.vz * subDt;

    // Resolve solid two-sided guardrails, bridge parapets, covered bridge walls, and pier railings
    const cx = clampColliderCoord(nextX);
    const cz = clampColliderCoord(nextZ);
    const minGx = Math.max(0, cx - 1);
    const maxGx = Math.min(COLLIDER_GRID_DIM - 1, cx + 1);
    const minGz = Math.max(0, cz - 1);
    const maxGz = Math.min(COLLIDER_GRID_DIM - 1, cz + 1);

    if (wallColliders.length > 0) {
      wallGrid.queryId = (wallGrid.queryId + 1) >>> 0 || 1;
      const qid = wallGrid.queryId;
      if (qid === 1) wallGrid.seen.fill(0);

      for (let gz = minGz; gz <= maxGz; gz++) {
        const rowOffset = gz * COLLIDER_GRID_DIM;
        for (let gx = minGx; gx <= maxGx; gx++) {
          const bucket = wallGrid.cells[rowOffset + gx];
          if (!bucket) continue;
          for (const wallIdx of bucket) {
            if (wallGrid.seen[wallIdx] === qid) continue;
            wallGrid.seen[wallIdx] = qid;

            const w = wallColliders[wallIdx];
            if (!w) continue;
            const abx = w.bx - w.ax;
            const abz = w.bz - w.az;
            const lenSq = abx * abx + abz * abz;
            const length = Math.sqrt(lenSq);
            const cross = (nextZ - w.az) * abx - (nextX - w.ax) * abz;
            if (Math.abs(cross) > (BODY_RADIUS + HALF_SPINE + w.halfThickness) * length) continue;
            // Keep the approach side even if the previous segment's rounded cap nudged us.
            const sign = (state.z - w.az) * abx < (state.x - w.ax) * abz ? -1 : 1;
            const nx = (-abz * sign) / (length || 1);
            const nz = (abx * sign) / (length || 1);
            const facing = fx * nx + fz * nz;
            const arm = -Math.sign(facing) * HALF_SPINE;
            const u =
              lenSq > 0
                ? ((nextX + fx * arm - w.ax) * abx + (nextZ + fz * arm - w.az) * abz) / lenSq
                : 0;
            const t = Math.max(0, Math.min(1, u));
            const segY = w.ay + (w.by - w.ay) * t;
            const minY = segY + (w.minYOffset ?? -0.35);
            const maxY = segY + (w.maxYOffset ?? 1.15);
            if (state.y + 1.35 < minY || state.y > maxY) continue;

            const minDist = BODY_RADIUS + w.halfThickness;
            const tip = (sign * cross) / (length || 1) + arm * facing;
            const pastEnd = Math.abs(u - t) * length;
            if (!length || (pastEnd > 0 && (tip >= 0 || pastEnd >= minDist))) {
              roundContact(w.ax + abx * t, w.az + abz * t, w.halfThickness, false);
            } else {
              // Resolve straddling rail joints against the approach side of the rounded cap.
              const reach =
                pastEnd > 0 ? Math.sqrt(minDist * minDist - pastEnd * pastEnd) : minDist;
              if (tip < reach) contact(nx, nz, reach - tip, arm);
            }
          }
        }
      }
    }

    // Hill tunnel inner wall clamping
    if (
      state.y < TUNNEL_FLOOR_Y + TUNNEL_CEILING_CLEARANCE &&
      (state.surface === 'tunnel' ||
        (Math.abs(nextX) < TUNNEL_PORTAL_HALF_X && Math.abs(state.z - TUNNEL_Z) < 5.0))
    ) {
      const maxOffset = ROAD_HALF_WIDTH - BODY_RADIUS - HALF_SPINE * Math.abs(fz);
      if (Math.abs(nextZ - TUNNEL_Z) > maxOffset) {
        const signZ = Math.sign(nextZ - TUNNEL_Z);
        contact(
          0,
          -signZ,
          Math.abs(nextZ - TUNNEL_Z) - maxOffset,
          signZ * Math.sign(fz) * HALF_SPINE,
        );
      }
    }

    // Resolve nearby tree trunk, boulder, house & bridge pillar collisions via spatial grid
    for (let gz = minGz; gz <= maxGz; gz++) {
      const rowOffset = gz * COLLIDER_GRID_DIM;
      for (let gx = minGx; gx <= maxGx; gx++) {
        const bucket = colliderGrid[rowOffset + gx];
        if (!bucket) continue;
        for (const c of bucket) {
          const dx = nextX - c.x;
          const dz = nextZ - c.z;
          const minDist = BODY_RADIUS + HALF_SPINE + c.radius;
          const distSq = dx * dx + dz * dz;
          if (distSq < minDist * minDist) {
            if (c.minY !== undefined && c.maxY !== undefined) {
              if (state.y + 1.35 < c.minY || state.y > c.maxY) continue;
            } else if (Math.abs(state.y - getTerrainHeight(c.x, c.z)) > 4.5) {
              continue;
            }
            roundContact(c.x, c.z, c.radius, true);
          }
        }
      }
    }

    // Prevent driving into deep river/lake outside bridge when near water level
    const candidateSurface = getDriveableSurfaceHeight(nextX, nextZ, state.y);
    if (candidateSurface.surface === 'shore' && state.y <= WATER_LEVEL + 0.45) {
      const rawY = getTerrainHeight(nextX, nextZ);
      if (rawY < WATER_LEVEL - 0.55 && rawY <= getTerrainHeight(state.x, state.z)) {
        // Gently push back from deeper water while allowing steering back toward shore
        state.vx *= -0.25;
        state.vz *= -0.25;
        break;
      }
    }

    // Soft perimeter boundary inside outer hills
    const radial = Math.hypot(nextX, nextZ);
    if (radial > PLAYABLE_RADIUS) {
      contact(-nextX / radial, -nextZ / radial, radial - PLAYABLE_RADIUS, 0);
    }

    state.x = nextX;
    state.z = nextZ;
  }

  const prevY = state.y;
  const finalSurface = getDriveableSurfaceHeight(state.x, state.z, state.y);
  state.surface = finalSurface.surface;
  const groundY = finalSurface.y;

  // Sample ground heights around wheelbase for surface normal & slope alignment
  const refY = state.grounded ? groundY : state.y;
  const frontY = getDriveableSurfaceHeight(state.x + fx * 1.4, state.z + fz * 1.4, refY).y;
  const backY = getDriveableSurfaceHeight(state.x - fx * 1.4, state.z - fz * 1.4, refY).y;
  const rightY = getDriveableSurfaceHeight(state.x + rx * 0.9, state.z + rz * 0.9, refY).y;
  const leftY = getDriveableSurfaceHeight(state.x - rx * 0.9, state.z - rz * 0.9, refY).y;

  const slopeFx = (frontY - backY) / 2.8;
  const slopeRx = (rightY - leftY) / 1.8;
  const nVecX = -(fx * slopeFx + rx * slopeRx);
  const nVecZ = -(fz * slopeFx + rz * slopeRx);
  const nLen = Math.hypot(nVecX, 1, nVecZ) || 1;
  const snx = nVecX / nLen;
  const sny = 1 / nLen;
  const snz = nVecZ / nLen;
  const tangentVy = -(state.vx * snx + state.vz * snz) / sny;

  // Vertical motion with ballistic gravity, crest launch, surface-normal landing & spring rebound
  if (state.grounded) {
    const predictedY = state.y + state.vy * clampedDt - 0.5 * GRAVITY * clampedDt * clampedDt;
    if (groundY < predictedY) {
      // Surface drops faster than gravity can pull the car down (convex crest or cliff)
      state.y = predictedY;
      state.vy -= GRAVITY * clampedDt;
      if (state.y - groundY > AIR_DETACH_DROP) {
        state.grounded = false;
      }
    } else {
      state.y = groundY;
      const stepVy = (state.y - prevY) / clampedDt;
      const minVy = tangentVy - 0.5;
      const maxVy = Math.max(0, tangentVy) + 0.5;
      state.vy = Math.max(-38, Math.min(22, Math.max(minVy, Math.min(maxVy, stepVy))));
    }
  } else {
    // True ballistic fall under gravity with subtle air resistance
    state.y += state.vy * clampedDt - 0.5 * GRAVITY * clampedDt * clampedDt;
    state.vy -= GRAVITY * clampedDt;
    state.vy *= Math.max(0, 1 - 0.04 * clampedDt);
  }

  if (!state.grounded && state.y <= groundY) {
    // Resolve normal impact vs downslope velocity carry at landing spot
    const normalImpact = Math.max(0, -(state.vx * snx + state.vy * sny + state.vz * snz));
    state.y = groundY;

    // Project horizontal velocity onto sloped landing surface so downslope landings carry momentum
    if (normalImpact > 0.5) {
      const horizSpeedPre = Math.hypot(state.vx, state.vz);
      const vDotN = state.vx * snx + state.vy * sny + state.vz * snz;
      if (vDotN < 0) {
        state.vx -= snx * vDotN * 0.35;
        state.vz -= snz * vDotN * 0.35;
      }
      // Scrub speed only on flat/hard slams, preserving flow on matched slopes
      if (normalImpact > 7.5) {
        const floor = 0.65 + profile.sandLandingDamp * (state.surface === 'sand' ? 1 : 0);
        const landDamp = Math.max(floor, 1 - (normalImpact - 7.5) * 0.022);
        state.vx *= landDamp;
        state.vz *= landDamp;
      } else if (horizSpeedPre > 1) {
        // Gentle conservation cap so slope projection doesn't boost speed artificially
        const newHoriz = Math.hypot(state.vx, state.vz);
        if (newHoriz > maxForwardSpeed) {
          const cap = maxForwardSpeed / newHoriz;
          state.vx *= cap;
          state.vz *= cap;
        }
      }
    }

    if (normalImpact > 1.8) {
      const landingImpact = Math.min(1, (normalImpact - 1.8) / 14);
      if (landingImpact > maxImpact) maxImpact = landingImpact;
      state.suspensionVel -= Math.min(3.1, normalImpact * 0.24 * CAR_WEIGHT_MULTIPLIER);
      state.bodyPitch -= Math.min(0.2, normalImpact * 0.0095 * CAR_WEIGHT_MULTIPLIER);
    }

    // Real physical rebound bounce on heavy vertical impacts, otherwise settle onto slope tangent velocity
    if (normalImpact > 7.2) {
      state.vy = Math.max(
        -38,
        Math.min(
          22,
          tangentVy + Math.min(3.6, (normalImpact - 6.0) * 0.24 * MASS_INERTIA_INV) * sny,
        ),
      );
      state.grounded = false;
    } else {
      state.vy = Math.max(-38, Math.min(22, tangentVy));
      state.grounded = true;
    }
  }

  // Spring-damper suspension dynamics (F/m scales oscillation and damping by vehicle weight)
  const springForce = (-88 * state.suspensionY - 12 * state.suspensionVel) * MASS_INERTIA_INV;
  state.suspensionVel += springForce * clampedDt;
  state.suspensionY = Math.max(
    profile.suspensionTravel[0],
    Math.min(profile.suspensionTravel[1], state.suspensionY + state.suspensionVel * clampedDt),
  );

  const finalForward = state.vx * fx + state.vz * fz;
  const finalLateral = state.vx * rx + state.vz * rz;
  const finalMag = Math.hypot(state.vx, state.vz);
  state.speed = finalForward >= -0.2 ? finalMag : -finalMag;

  const targetDrift =
    state.grounded && finalMag > 6.0
      ? Math.min(1, Math.max(0, (Math.abs(finalLateral) - 2.6) / 13.5))
      : 0;
  state.driftIntensity += (targetDrift - state.driftIntensity) * Math.min(1, clampedDt * 14);

  // Sample terrain pitch & roll under wheelbase when grounded, or follow ballistic flight arc in air
  if (state.grounded) {
    const pitchDiff = Math.max(-2.6, Math.min(2.6, frontY - backY));
    const rollDiff = Math.max(-1.8, Math.min(1.8, rightY - leftY));
    const targetPitch = Math.atan2(pitchDiff, 2.8);
    const targetRoll = Math.atan2(rollDiff, 1.8);
    state.pitch += (targetPitch - state.pitch) * Math.min(1, clampedDt * 14);
    state.roll += (targetRoll - state.roll) * Math.min(1, clampedDt * 14);
  } else {
    const horizSpeed = Math.max(6, Math.abs(state.speed));
    const speedSign = state.speed >= 0 ? 1 : -1;
    const targetPitch = Math.max(
      -0.75,
      Math.min(0.5, Math.atan2(state.vy * speedSign, horizSpeed) * 0.72),
    );
    state.pitch += (targetPitch - state.pitch) * Math.min(1, clampedDt * 4.2);
    state.roll += (0 - state.roll) * Math.min(1, clampedDt * 2.5);
  }

  // Weight transfer squat/dive & cornering/drift body roll scaled by car mass & gear torque
  const squatScale = throttle > 0 ? Math.max(0, Math.min(1.28, activeGearPull)) : 1;
  const pitchForce = braking
    ? -0.052 * state.brakePressure
    : throttle > 0
      ? state.throttleLevel * 0.026 * squatScale
      : throttle < 0
        ? -state.throttleLevel * 0.02
        : 0;
  const targetBodyPitch = state.grounded
    ? pitchForce *
      CAR_WEIGHT_MULTIPLIER *
      (Math.abs(state.speed) > 0.5 || throttle !== 0 || braking ? 1 : 0)
    : 0;
  const driftRoll = state.grounded
    ? Math.max(-0.14, Math.min(0.14, finalLateral * 0.0085 * CAR_WEIGHT_MULTIPLIER))
    : 0;
  const targetBodyRoll = state.grounded
    ? -state.steerAngle * speedNorm * 0.095 * CAR_WEIGHT_MULTIPLIER + driftRoll
    : 0;
  const bodyTransferRate = Math.min(1, clampedDt * (9 * MASS_INERTIA_INV));
  state.bodyPitch += (targetBodyPitch - state.bodyPitch) * bodyTransferRate;
  state.bodyRoll += (targetBodyRoll - state.bodyRoll) * bodyTransferRate;

  // Rotate wheels based on distance traveled
  state.wheelSpin -= (state.speed * clampedDt) / 0.38;
  return maxImpact;
}
