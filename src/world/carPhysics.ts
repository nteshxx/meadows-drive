import type { CarProfile, CarState, CircleCollider, DriveInput, WallCollider } from '../types/world';
import {
  ALL_ROAD_SPECS,
  getDriveableSurfaceHeight,
  getTerrainHeight,
  MOUNTAIN_OVERLOOK,
  PLAYABLE_RADIUS,
  ROAD_HALF_WIDTH,
  TUNNEL_CEILING_CLEARANCE,
  TUNNEL_FLOOR_Y,
  TUNNEL_PORTAL_HALF_X,
  TUNNEL_Z,
  WATER_LEVEL,
} from './terrainMath';
import { BASELINE_PROFILE } from './carProfiles';

/** Legacy global top speed (kept for HUD defaults when no profile is supplied). */
export const MAX_SPEED_KMH = 120;
const MAX_FORWARD_SPEED_MPS = MAX_SPEED_KMH / 3.6;
const GRAVITY = 9.8;
const AIR_DETACH_DROP = 0.08;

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

  const cells: number[][] = Array.from(
    { length: COLLIDER_GRID_DIM * COLLIDER_GRID_DIM },
    () => [],
  );
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    if (!w) continue;
    const pad = w.halfThickness + 1.5;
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
  z: number;
  heading: number;
}

const SPAWN_ROAD_POOLS: RoadSpawnPoint[][] = ALL_ROAD_SPECS.filter(
  (spec) =>
    !spec.isTunnel &&
    spec.id !== 'meadows-bridge' &&
    spec.id !== 'lake-wooden-pier' &&
    spec.id !== 'lake-plaza',
)
  .map((spec) => {
    const pts: RoadSpawnPoint[] = [];
    for (let i = 0; i < spec.samples.length; i++) {
      const s = spec.samples[i];
      if (!s || s.isBridge) continue;
      if (!spec.closed && (i < 3 || i > spec.samples.length - 4)) continue;
      if (Math.abs(s.z - TUNNEL_Z) < 7 && Math.abs(s.x) < TUNNEL_PORTAL_HALF_X + 6) continue;
      if (Math.hypot(s.x - MOUNTAIN_OVERLOOK.x, s.z - MOUNTAIN_OVERLOOK.z) < 11) continue;
      const laneOffset = spec.surface === 'highway' ? -3.8 : 0;
      const px = s.x + -s.tz * laneOffset;
      const pz = s.z + s.tx * laneOffset;
      pts.push({
        x: px,
        z: pz,
        heading: Math.atan2(-s.tx, -s.tz),
      });
    }
    return pts;
  })
  .filter((pool) => pool.length > 0);

function pickRandomRoadSpawn(): RoadSpawnPoint {
  const pool = SPAWN_ROAD_POOLS[Math.floor(Math.random() * SPAWN_ROAD_POOLS.length)];
  const pt = pool ? pool[Math.floor(Math.random() * pool.length)] : undefined;
  return pt ?? { x: 18, z: 24, heading: 0 };
}

/** Picks a random spawn point biased toward pools near (refX, refZ). */
function pickRegionWeightedSpawn(refX: number, refZ: number): RoadSpawnPoint {
  const nearPools: RoadSpawnPoint[] = [];
  for (const pool of SPAWN_ROAD_POOLS) {
    for (const pt of pool) {
      if (Math.hypot(pt.x - refX, pt.z - refZ) < 90) nearPools.push(pt);
    }
  }
  if (nearPools.length === 0) return pickRandomRoadSpawn();
  return nearPools[Math.floor(Math.random() * nearPools.length)] ?? { x: 18, z: 24, heading: 0 };
}

export function createInitialCarState(preferRegion?: { x: number; z: number }): CarState {
  const spawn = preferRegion
    ? pickRegionWeightedSpawn(preferRegion.x, preferRegion.z)
    : pickRandomRoadSpawn();
  const surfaceInfo = getDriveableSurfaceHeight(spawn.x, spawn.z);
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
    surface: surfaceInfo.surface,
  };
}

const SURFACE_DRAG: Partial<Record<CarState['surface'], number>> = {
  meadow: 0.18,
  sand: 0.34,
  snow: 0.22,
  shore: 1.4,
};

const SURFACE_GRIP: Partial<Record<CarState['surface'], number>> = {
  sand: 0.86,
  snow: 0.78,
  shore: 0.72,
};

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

  const maxForwardSpeed = (MAX_FORWARD_SPEED_MPS * profile.maxSpeedKmh) / MAX_SPEED_KMH;
  const maxReverseSpeed = 14 * profile.reverseMul;
  const minLaunchAccel = 6 * profile.accelMul;
  const cruiseAccel = 9 * profile.accelMul;
  const topEndAccel = 6.3 * profile.accelMul;
  const reverseAccel = 6 * profile.accelMul;
  const brakeDecel = 78;
  const coastDrag = 8.5;

  const throttle = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
  const keyboardSteer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const steerInput =
    keyboardSteer !== 0 ? keyboardSteer : Math.max(-1, Math.min(1, input.steerAxis ?? 0));

  // Smooth front wheel steering angle (taper slightly above 115 km/h for high-speed stability)
  const highSpeedSteerScale = Math.max(0.68, 1 - Math.max(0, Math.abs(state.speed) - 32) * 0.0085);
  const targetSteer = steerInput * 0.56 * highSpeedSteerScale;
  state.steerAngle += (targetSteer - state.steerAngle) * Math.min(1, clampedDt * 11);

  const oldFx = -Math.sin(state.heading);
  const oldFz = -Math.cos(state.heading);
  const oldRx = Math.cos(state.heading);
  const oldRz = -Math.sin(state.heading);

  let forwardSpeed = state.vx * oldFx + state.vz * oldFz;
  const preLateralSpeed = state.vx * oldRx + state.vz * oldRz;
  const totalSpeed = Math.hypot(state.vx, state.vz);
  const speedNorm = Math.min(1, totalSpeed / 7.5);

  const isHandbrakeDrift =
    state.grounded && input.brake && totalSpeed > 4.5 && Math.abs(steerInput) > 0.05;
  const isPowersliding =
    state.grounded &&
    totalSpeed > 6.5 &&
    (Math.abs(preLateralSpeed) > (state.driftIntensity > 0.08 ? 2.4 : 4.6) || isHandbrakeDrift);

  let braking = false;
  if (state.grounded) {
    if (input.brake) {
      braking = true;
      if (isHandbrakeDrift) {
        // Handbrake drift scrubs speed gently while kicking the tail out
        const driftScrub = (throttle > 0 ? 9.5 : 16) * (1 - profile.driftKeep);
        forwardSpeed = approachZero(forwardSpeed, driftScrub * clampedDt);
      } else {
        forwardSpeed = approachZero(forwardSpeed, brakeDecel * 1.35 * clampedDt);
      }
    } else if (throttle > 0) {
      if (forwardSpeed < -0.5) {
        braking = true;
        forwardSpeed += brakeDecel * clampedDt;
      } else {
        // Calm launch acceleration, peaking through mid-range and tapering smoothly near top speed
        const rampEnd = maxForwardSpeed * 0.33;
        const fadeStart = maxForwardSpeed * 0.62;
        const ramp = Math.min(1, Math.max(0, forwardSpeed) / rampEnd);
        const smoothRamp = ramp * ramp * (3 - 2 * ramp);
        const highFade = Math.min(
          1,
          Math.max(0, forwardSpeed - fadeStart) / (maxForwardSpeed - fadeStart),
        );
        const currentAccel =
          minLaunchAccel +
          (cruiseAccel - minLaunchAccel) * smoothRamp -
          (cruiseAccel - topEndAccel) * highFade;
        forwardSpeed = Math.min(maxForwardSpeed, forwardSpeed + currentAccel * clampedDt);
      }
    } else if (throttle < 0) {
      if (forwardSpeed > 0.5) {
        braking = true;
        forwardSpeed -= brakeDecel * clampedDt;
      } else {
        forwardSpeed = Math.max(-maxReverseSpeed, forwardSpeed - reverseAccel * clampedDt);
      }
    } else {
      forwardSpeed = approachZero(forwardSpeed, coastDrag * clampedDt);
    }

    // Off-road surface drag (per-profile multiplier)
    const surfaceDrag = SURFACE_DRAG[state.surface];
    if (surfaceDrag !== undefined) {
      const dragMul = profile.dragMul[state.surface] ?? 1;
      forwardSpeed *= Math.max(0, 1 - surfaceDrag * dragMul * clampedDt);
    }
  } else {
    // Airborne: tires have no ground traction; preserve horizontal momentum with slight air drag
    braking = input.brake;
    const airDrag = Math.max(0, 1 - 0.12 * profile.airDragMul * clampedDt);
    state.vx *= airDrag;
    state.vz *= airDrag;
  }

  state.isBraking = braking;

  // Steering yaw rate scales with speed, surface grip, and handbrake drift boost
  if (state.grounded) {
    const steerDir = forwardSpeed >= -0.2 ? 1 : -1;
    const gripBase = SURFACE_GRIP[state.surface] ?? 1;
    const grip = gripBase * (profile.gripMul[state.surface] ?? 1);
    const yawBoost = isHandbrakeDrift ? 1.42 * profile.driftYawMul : isPowersliding ? 1.14 : 1;
    // Aero downforce signature: extra stability once past the profile's threshold speed
    const aero =
      profile.aeroGripBonusSpeed !== undefined &&
      profile.aeroGripBonus !== undefined &&
      Math.abs(state.speed) * 3.6 > profile.aeroGripBonusSpeed
        ? profile.aeroGripBonus
        : 1;
    const turnRate = 2.35 * grip * yawBoost * aero * profile.steerMul;
    state.heading += state.steerAngle * turnRate * speedNorm * steerDir * clampedDt;
  }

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
    const gripBase = SURFACE_GRIP[state.surface] ?? 1;
    const grip = gripBase * (profile.gripMul[state.surface] ?? 1);
    let lateralGrip = 16.0 * grip * profile.lateralGripMul;
    if (isHandbrakeDrift) {
      lateralGrip = 2.1 * grip * profile.driftYawMul;
    } else if (isPowersliding) {
      lateralGrip = (throttle > 0 && Math.abs(steerInput) > 0.05 ? 3.7 : 7.2) * grip;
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

  const dampenWallVelocity = (nx: number, nz: number, bounce: number, tangDamp: number): void => {
    const vn = state.vx * nx + state.vz * nz;
    if (vn < 0) {
      state.vx -= nx * vn * (1 + bounce);
      state.vz -= nz * vn * (1 + bounce);
    }
    state.vx *= tangDamp;
    state.vz *= tangDamp;
  };

  for (let step = 0; step < subSteps; step++) {
    let nextX = state.x + state.vx * subDt;
    let nextZ = state.z + state.vz * subDt;

    // Resolve solid two-sided guardrails, bridge parapets, covered bridge walls, and pier railings
    const wallCarRadius = 1.2;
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
            const t =
              lenSq > 0
                ? Math.max(0, Math.min(1, ((nextX - w.ax) * abx + (nextZ - w.az) * abz) / lenSq))
                : 0;
            const segY = w.ay + (w.by - w.ay) * t;
            const minY = segY + (w.minYOffset ?? -0.35);
            const maxY = segY + (w.maxYOffset ?? 1.15);
            if (state.y + 1.35 < minY || state.y > maxY) continue;

            const px = w.ax + abx * t;
            const pz = w.az + abz * t;
            const dx = nextX - px;
            const dz = nextZ - pz;
            const minDist = wallCarRadius + w.halfThickness;
            const distSq = dx * dx + dz * dz;
            if (distSq < minDist * minDist && distSq > 1e-6) {
              const dist = Math.sqrt(distSq);
              const nx = dx / dist;
              const nz = dz / dist;
              nextX += nx * (minDist - dist);
              nextZ += nz * (minDist - dist);

              const normalSpeed = -(state.vx * nx + state.vz * nz);
              if (normalSpeed > 3.5) {
                const impact = Math.min(1, normalSpeed / 22);
                if (impact > maxImpact) maxImpact = impact;
              }
              dampenWallVelocity(nx, nz, 0.15, 0.94);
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
      const maxOffset = ROAD_HALF_WIDTH - 0.6;
      if (Math.abs(nextZ - TUNNEL_Z) > maxOffset) {
        const signZ = Math.sign(nextZ - TUNNEL_Z);
        nextZ = TUNNEL_Z + signZ * maxOffset;
        dampenWallVelocity(0, -signZ, 0.15, 0.88);
      }
    }

    // Resolve nearby tree trunk, boulder, house & bridge pillar collisions via spatial grid
    const carRadius = 1.28;
    for (let gz = minGz; gz <= maxGz; gz++) {
      const rowOffset = gz * COLLIDER_GRID_DIM;
      for (let gx = minGx; gx <= maxGx; gx++) {
        const bucket = colliderGrid[rowOffset + gx];
        if (!bucket) continue;
        for (const c of bucket) {
          const dx = nextX - c.x;
          const dz = nextZ - c.z;
          const minDist = carRadius + c.radius;
          const distSq = dx * dx + dz * dz;
          if (distSq < minDist * minDist && distSq > 1e-6) {
            if (c.minY !== undefined && c.maxY !== undefined) {
              if (state.y + 1.35 < c.minY || state.y > c.maxY) continue;
            } else if (Math.abs(state.y - getTerrainHeight(c.x, c.z)) > 4.5) {
              continue;
            }
            const dist = Math.sqrt(distSq);
            const overlap = minDist - dist;
            const nx = dx / dist;
            const nz = dz / dist;
            nextX += nx * overlap;
            nextZ += nz * overlap;
            const impact = Math.min(1, Math.hypot(state.vx, state.vz) / 22);
            if (impact > maxImpact) maxImpact = impact;
            dampenWallVelocity(nx, nz, 0.2, 0.72);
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
      const scale = PLAYABLE_RADIUS / radial;
      nextX *= scale;
      nextZ *= scale;
      dampenWallVelocity(-nextX / PLAYABLE_RADIUS, -nextZ / PLAYABLE_RADIUS, 0.1, 0.7);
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
      state.vy = Math.max(-28, Math.min(22, Math.max(minVy, Math.min(maxVy, stepVy))));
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
      state.suspensionVel -= Math.min(2.6, normalImpact * 0.24);
      state.bodyPitch -= Math.min(0.16, normalImpact * 0.0095);
    }

    // Real physical rebound bounce on heavy vertical impacts, otherwise settle onto slope tangent velocity
    if (normalImpact > 6.5) {
      state.vy = Math.max(
        -28,
        Math.min(22, tangentVy + Math.min(4.2, (normalImpact - 5.5) * 0.24) * sny),
      );
      state.grounded = false;
    } else {
      state.vy = Math.max(-28, Math.min(22, tangentVy));
      state.grounded = true;
    }
  }

  // Spring-damper suspension dynamics (compresses on landing, rebounds smoothly)
  const springForce = -88 * state.suspensionY - 12 * state.suspensionVel;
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

  // Subtle suspension squat/dive & cornering/drift body roll
  const targetBodyPitch = state.grounded
    ? (braking ? -0.045 : throttle * 0.025) * (Math.abs(state.speed) > 0.5 ? 1 : 0)
    : 0;
  const driftRoll = state.grounded ? Math.max(-0.11, Math.min(0.11, finalLateral * 0.0085)) : 0;
  const targetBodyRoll = state.grounded ? -state.steerAngle * speedNorm * 0.095 + driftRoll : 0;
  state.bodyPitch += (targetBodyPitch - state.bodyPitch) * Math.min(1, clampedDt * 9);
  state.bodyRoll += (targetBodyRoll - state.bodyRoll) * Math.min(1, clampedDt * 9);

  // Rotate wheels based on distance traveled
  state.wheelSpin -= (state.speed * clampedDt) / 0.38;
  return maxImpact;
}
