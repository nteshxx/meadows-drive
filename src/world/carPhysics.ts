import type { CarState, CircleCollider, DriveInput } from '../types/world';
import {
  ALL_ROAD_SPECS,
  BRIDGE_ARCH_END_X,
  BRIDGE_ARCH_START_X,
  BRIDGE_END_X,
  BRIDGE_FLARE_LEN,
  BRIDGE_START_X,
  getBridgeDeckY,
  getDriveableSurfaceHeight,
  getRoadProximity,
  getTerrainHeight,
  MOUNTAIN_OVERLOOK,
  PLAYABLE_RADIUS,
  ROAD_HALF_WIDTH,
  TUNNEL_CEILING_CLEARANCE,
  TUNNEL_FLOOR_Y,
  TUNNEL_PORTAL_HALF_X,
  TUNNEL_Z,
  WATER_LEVEL,
  WOODEN_PIER_END_X,
} from './terrainMath';

export const MAX_SPEED_KMH = 180;
const MAX_FORWARD_SPEED_MPS = MAX_SPEED_KMH / 3.6;
const GRAVITY = 18;
const AIR_DETACH_DROP = 0.22;

function approachZero(value: number, step: number): number {
  return Math.abs(value) <= step ? 0 : value - Math.sign(value) * step;
}

const COLLIDER_CELL_SIZE = 12;
const COLLIDER_GRID_MIN = -360;
const COLLIDER_GRID_DIM = 60;

type ColliderGrid = CircleCollider[][];

const colliderGridCache = new WeakMap<readonly CircleCollider[], ColliderGrid>();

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

export function createInitialCarState(): CarState {
  const spawn = pickRandomRoadSpawn();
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
    isBraking: false,
    surface: surfaceInfo.surface,
  };
}

const SURFACE_DRAG: Partial<Record<CarState['surface'], number>> = {
  meadow: 0.65,
  sand: 1.35,
  snow: 0.95,
  shore: 2.6,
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
  dt: number,
): number {
  const clampedDt = Math.min(dt, 0.05);
  let maxImpact = 0;

  const maxForwardSpeed = MAX_FORWARD_SPEED_MPS;
  const maxReverseSpeed = 14;
  const accel = 42;
  const reverseAccel = 18;
  const brakeDecel = 78;
  const coastDrag = 9.5;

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
        const driftScrub = throttle > 0 ? 9.5 : 16;
        forwardSpeed = approachZero(forwardSpeed, driftScrub * clampedDt);
      } else {
        forwardSpeed = approachZero(forwardSpeed, brakeDecel * 1.35 * clampedDt);
      }
    } else if (throttle > 0) {
      if (forwardSpeed < -0.5) {
        braking = true;
        forwardSpeed += brakeDecel * clampedDt;
      } else {
        forwardSpeed = Math.min(maxForwardSpeed, forwardSpeed + accel * clampedDt);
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

    // Off-road surface drag
    const surfaceDrag = SURFACE_DRAG[state.surface];
    if (surfaceDrag !== undefined) {
      forwardSpeed *= Math.max(0, 1 - surfaceDrag * clampedDt);
    }
  } else {
    // Airborne: tires have no ground traction; preserve horizontal momentum with slight air drag
    braking = input.brake;
    state.vx *= Math.max(0, 1 - 0.12 * clampedDt);
    state.vz *= Math.max(0, 1 - 0.12 * clampedDt);
  }

  state.isBraking = braking;

  // Steering yaw rate scales with speed, surface grip, and handbrake drift boost
  if (state.grounded) {
    const steerDir = forwardSpeed >= -0.2 ? 1 : -1;
    const grip = SURFACE_GRIP[state.surface] ?? 1;
    const yawBoost = isHandbrakeDrift ? 1.42 : isPowersliding ? 1.14 : 1;
    const turnRate = 2.35 * grip * yawBoost;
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
    const grip = SURFACE_GRIP[state.surface] ?? 1;
    let lateralGrip = 16.0 * grip;
    if (isHandbrakeDrift) {
      lateralGrip = 2.1 * grip;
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

    // Bridge side parapet guardrails (flaring out smoothly at central T-junctions)
    if (state.surface === 'bridge') {
      const inCentralBridgeZone =
        Math.abs(nextZ) < 12 && nextX >= BRIDGE_START_X && nextX <= BRIDGE_END_X;
      if (inCentralBridgeZone) {
        if (
          nextX > BRIDGE_ARCH_START_X &&
          nextX < BRIDGE_ARCH_END_X &&
          state.y < getBridgeDeckY(nextX) + 0.85
        ) {
          const distFromWest = nextX - BRIDGE_ARCH_START_X;
          const distFromEast = BRIDGE_ARCH_END_X - nextX;
          const flareDist = Math.min(distFromWest, distFromEast);
          let flareExtra = 0;
          if (flareDist < BRIDGE_FLARE_LEN) {
            const u = 1 - flareDist / BRIDGE_FLARE_LEN;
            flareExtra = BRIDGE_FLARE_LEN * (1 - Math.sqrt(Math.max(0, 1 - u * u)));
          }
          const railLimit = ROAD_HALF_WIDTH - 0.9 + flareExtra;
          if (Math.abs(nextZ) > railLimit) {
            const signZ = Math.sign(nextZ);
            nextZ = signZ * railLimit;
            dampenWallVelocity(0, -signZ, 0.15, 0.94);
          }
        }
      } else {
        if (nextX > WOODEN_PIER_END_X - 1.2 && Math.abs(nextZ) < 6 && state.y < 1.6) {
          nextX = WOODEN_PIER_END_X - 1.2;
          dampenWallVelocity(-1, 0, 0.2, 0.65);
        }
        const nextRoad = getRoadProximity(nextX, nextZ, state.y);
        const railLimit = nextRoad.halfWidth - 0.85;
        if (nextRoad.isBridge && state.y < nextRoad.y + 0.85 && nextRoad.distance > railLimit) {
          // Push radially inward to the bridge guardrail so the car slides cleanly along straight or curved rails
          const dx = nextX - nextRoad.closestX;
          const dz = nextZ - nextRoad.closestZ;
          const dist = Math.hypot(dx, dz);
          if (dist > 1e-4) {
            const nx = dx / dist;
            const nz = dz / dist;
            nextX = nextRoad.closestX + nx * railLimit;
            nextZ = nextRoad.closestZ + nz * railLimit;
            dampenWallVelocity(-nx, -nz, 0.15, 0.94);
          }
        }
      }
    }

    // Mountain Switchbacks cliffside guardrails (matches visual rail range: 2.9m < y < 15.9m)
    if (
      state.surface === 'road' &&
      state.y > 2.9 &&
      state.y < 15.9 &&
      state.z < -200 &&
      state.x > 0
    ) {
      const nextRoad = getRoadProximity(nextX, nextZ, state.y);
      const railLimit = nextRoad.halfWidth - 0.85;
      if (
        !nextRoad.isBridge &&
        nextRoad.y > 2.9 &&
        nextRoad.y < 15.9 &&
        nextRoad.distance > railLimit
      ) {
        const dx = nextX - nextRoad.closestX;
        const dz = nextZ - nextRoad.closestZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 1e-4) {
          const nx = dx / dist;
          const nz = dz / dist;
          nextX = nextRoad.closestX + nx * railLimit;
          nextZ = nextRoad.closestZ + nz * railLimit;
          dampenWallVelocity(-nx, -nz, 0.15, 0.94);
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

    // Resolve nearby tree trunk, boulder & house collisions via spatial grid
    const carRadius = 1.28;
    const cx = clampColliderCoord(nextX);
    const cz = clampColliderCoord(nextZ);
    const minGx = Math.max(0, cx - 1);
    const maxGx = Math.min(COLLIDER_GRID_DIM - 1, cx + 1);
    const minGz = Math.max(0, cz - 1);
    const maxGz = Math.min(COLLIDER_GRID_DIM - 1, cz + 1);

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
            if (Math.abs(state.y - getTerrainHeight(c.x, c.z)) > 4.5) continue;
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

  // Vertical motion with real gravity and cliff/crest launch
  if (state.grounded) {
    const predictedY = state.y + state.vy * clampedDt - 0.5 * GRAVITY * clampedDt * clampedDt;
    if (groundY < predictedY - AIR_DETACH_DROP) {
      state.grounded = false;
      state.vy -= GRAVITY * clampedDt;
      state.y += state.vy * clampedDt;
    } else {
      state.y += (groundY - state.y) * Math.min(1, clampedDt * 20);
      const instantVy = Math.max(-12, Math.min(8, (state.y - prevY) / clampedDt));
      state.vy += (instantVy - state.vy) * Math.min(1, clampedDt * 14);
    }
  } else {
    state.vy -= GRAVITY * clampedDt;
    state.y += state.vy * clampedDt;
  }

  if (!state.grounded && state.y <= groundY) {
    const impactSpeed = Math.max(0, -state.vy);
    state.y = groundY;
    state.grounded = true;
    state.vy = 0;

    if (impactSpeed > 3.0) {
      const landingImpact = Math.min(1, (impactSpeed - 3.0) / 14);
      if (landingImpact > maxImpact) maxImpact = landingImpact;
      state.bodyPitch -= Math.min(0.14, impactSpeed * 0.008);
    }
    if (impactSpeed > 9.0) {
      const landDamp = Math.max(0.6, 1 - (impactSpeed - 9.0) * 0.025);
      state.vx *= landDamp;
      state.vz *= landDamp;
    }
  }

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
    const frontY = getDriveableSurfaceHeight(state.x + fx * 1.4, state.z + fz * 1.4, state.y).y;
    const backY = getDriveableSurfaceHeight(state.x - fx * 1.4, state.z - fz * 1.4, state.y).y;
    const rightY = getDriveableSurfaceHeight(state.x + rx * 0.9, state.z + rz * 0.9, state.y).y;
    const leftY = getDriveableSurfaceHeight(state.x - rx * 0.9, state.z - rz * 0.9, state.y).y;

    const pitchDiff = Math.max(-2.6, Math.min(2.6, frontY - backY));
    const rollDiff = Math.max(-1.8, Math.min(1.8, rightY - leftY));
    const targetPitch = Math.atan2(pitchDiff, 2.8);
    const targetRoll = Math.atan2(rollDiff, 1.8);
    state.pitch += (targetPitch - state.pitch) * Math.min(1, clampedDt * 12);
    state.roll += (targetRoll - state.roll) * Math.min(1, clampedDt * 12);
  } else {
    const horizSpeed = Math.max(6, Math.abs(state.speed));
    const speedSign = state.speed >= 0 ? 1 : -1;
    const targetPitch = Math.max(
      -0.65,
      Math.min(0.45, Math.atan2(state.vy * speedSign, horizSpeed) * 0.65),
    );
    state.pitch += (targetPitch - state.pitch) * Math.min(1, clampedDt * 3.5);
    state.roll += (0 - state.roll) * Math.min(1, clampedDt * 3.0);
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
