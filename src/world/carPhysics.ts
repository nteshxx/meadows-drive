import type { CarState, CircleCollider, DriveInput } from '../types/world';
import {
  BRIDGE_ARCH_END_X,
  BRIDGE_ARCH_START_X,
  BRIDGE_END_X,
  BRIDGE_FLARE_LEN,
  BRIDGE_START_X,
  getBridgeDeckY,
  getDriveableSurfaceHeight,
  getRoadProximity,
  getTerrainHeight,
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

export function createInitialCarState(): CarState {
  const startX = 18;
  const startZ = 24;
  const surfaceInfo = getDriveableSurfaceHeight(startX, startZ);
  return {
    x: startX,
    y: surfaceInfo.y,
    z: startZ,
    vy: 0,
    grounded: true,
    heading: 0,
    speed: 0,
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
  const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);

  // Smooth front wheel steering angle (taper slightly above 115 km/h for high-speed stability)
  const highSpeedSteerScale = Math.max(0.68, 1 - Math.max(0, Math.abs(state.speed) - 32) * 0.0085);
  const targetSteer = steerInput * 0.56 * highSpeedSteerScale;
  state.steerAngle += (targetSteer - state.steerAngle) * Math.min(1, clampedDt * 11);

  let braking = false;
  if (state.grounded) {
    if (input.brake) {
      braking = true;
      state.speed = approachZero(state.speed, brakeDecel * 1.35 * clampedDt);
    } else if (throttle > 0) {
      if (state.speed < -0.5) {
        braking = true;
        state.speed += brakeDecel * clampedDt;
      } else {
        state.speed = Math.min(maxForwardSpeed, state.speed + accel * clampedDt);
      }
    } else if (throttle < 0) {
      if (state.speed > 0.5) {
        braking = true;
        state.speed -= brakeDecel * clampedDt;
      } else {
        state.speed = Math.max(-maxReverseSpeed, state.speed - reverseAccel * clampedDt);
      }
    } else {
      state.speed = approachZero(state.speed, coastDrag * clampedDt);
    }

    // Off-road surface drag
    const surfaceDrag = SURFACE_DRAG[state.surface];
    if (surfaceDrag !== undefined) {
      state.speed *= Math.max(0, 1 - surfaceDrag * clampedDt);
    }
  } else {
    // Airborne: tires have no ground traction; preserve horizontal momentum with slight air drag
    braking = input.brake;
    state.speed *= Math.max(0, 1 - 0.12 * clampedDt);
  }

  state.isBraking = braking;

  // Steering turn rate scales with speed, surface grip, and reverses when backing up (only when grounded)
  const speedNorm = Math.min(1, Math.abs(state.speed) / 7.5);
  if (state.grounded) {
    const steerDir = state.speed >= 0 ? 1 : -1;
    const grip = SURFACE_GRIP[state.surface] ?? 1;
    const turnRate = 2.35 * grip;
    state.heading += state.steerAngle * turnRate * speedNorm * steerDir * clampedDt;
  }

  // Move along car heading (heading=0 points toward -Z) with sub-stepping to prevent high-speed tunneling
  const fx = -Math.sin(state.heading);
  const fz = -Math.cos(state.heading);
  const travelDist = Math.abs(state.speed) * clampedDt;
  const subSteps = Math.max(1, Math.min(8, Math.ceil(travelDist / 0.75)));
  const subDt = clampedDt / subSteps;

  const colliderGrid = getColliderGrid(colliders);

  for (let step = 0; step < subSteps; step++) {
    let nextX = state.x + fx * state.speed * subDt;
    let nextZ = state.z + fz * state.speed * subDt;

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
            nextZ = Math.sign(nextZ) * railLimit;
            state.speed *= 0.94;
          }
        }
      } else {
        if (nextX > WOODEN_PIER_END_X - 1.2 && Math.abs(nextZ) < 6 && state.y < 1.6) {
          nextX = WOODEN_PIER_END_X - 1.2;
          state.speed *= 0.6;
        }
        const nextRoad = getRoadProximity(nextX, nextZ);
        const railLimit = nextRoad.halfWidth - 0.85;
        if (nextRoad.isBridge && state.y < nextRoad.y + 0.85 && nextRoad.distance > railLimit) {
          // Push radially inward to the bridge guardrail so the car slides cleanly along straight or curved rails
          const dx = nextX - nextRoad.closestX;
          const dz = nextZ - nextRoad.closestZ;
          const dist = Math.hypot(dx, dz);
          if (dist > 1e-4) {
            nextX = nextRoad.closestX + (dx / dist) * railLimit;
            nextZ = nextRoad.closestZ + (dz / dist) * railLimit;
          }
          state.speed *= 0.94;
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
        nextZ = TUNNEL_Z + Math.sign(nextZ - TUNNEL_Z) * maxOffset;
        state.speed *= 0.82;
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
            nextX += (dx / dist) * overlap;
            nextZ += (dz / dist) * overlap;
            const impact = Math.min(1, Math.abs(state.speed) / 22);
            if (impact > maxImpact) maxImpact = impact;
            state.speed *= 0.55;
          }
        }
      }
    }

    // Prevent driving into deep river/lake outside bridge when near water level
    const candidateSurface = getDriveableSurfaceHeight(nextX, nextZ);
    if (candidateSurface.surface === 'shore' && state.y <= WATER_LEVEL + 0.45) {
      const rawY = getTerrainHeight(nextX, nextZ);
      if (rawY < WATER_LEVEL - 0.55 && rawY <= getTerrainHeight(state.x, state.z)) {
        // Gently push back from deeper water while allowing steering back toward shore
        state.speed *= -0.25;
        break;
      }
    }

    // Soft perimeter boundary inside outer hills
    const radial = Math.hypot(nextX, nextZ);
    if (radial > PLAYABLE_RADIUS) {
      const scale = PLAYABLE_RADIUS / radial;
      nextX *= scale;
      nextZ *= scale;
      state.speed *= 0.6;
    }

    state.x = nextX;
    state.z = nextZ;
  }

  const prevY = state.y;
  const finalSurface = getDriveableSurfaceHeight(state.x, state.z);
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
      state.speed *= Math.max(0.6, 1 - (impactSpeed - 9.0) * 0.025);
    }
  }

  // Sample terrain pitch & roll under wheelbase when grounded, or follow ballistic flight arc in air
  if (state.grounded) {
    const rx = Math.cos(state.heading);
    const rz = -Math.sin(state.heading);
    const frontY = getDriveableSurfaceHeight(state.x + fx * 1.4, state.z + fz * 1.4).y;
    const backY = getDriveableSurfaceHeight(state.x - fx * 1.4, state.z - fz * 1.4).y;
    const rightY = getDriveableSurfaceHeight(state.x + rx * 0.9, state.z + rz * 0.9).y;
    const leftY = getDriveableSurfaceHeight(state.x - rx * 0.9, state.z - rz * 0.9).y;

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

  // Subtle suspension squat/dive & cornering body roll
  const targetBodyPitch = state.grounded
    ? (braking ? -0.045 : throttle * 0.025) * (Math.abs(state.speed) > 0.5 ? 1 : 0)
    : 0;
  const targetBodyRoll = state.grounded ? -state.steerAngle * speedNorm * 0.095 : 0;
  state.bodyPitch += (targetBodyPitch - state.bodyPitch) * Math.min(1, clampedDt * 9);
  state.bodyRoll += (targetBodyRoll - state.bodyRoll) * Math.min(1, clampedDt * 9);

  // Rotate wheels based on distance traveled
  state.wheelSpin -= (state.speed * clampedDt) / 0.38;
  return maxImpact;
}
