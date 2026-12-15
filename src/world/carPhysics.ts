import type { CarState, CircleCollider, DriveInput } from '../types/world';
import {
  BRIDGE_ARCH_END_X,
  BRIDGE_ARCH_START_X,
  BRIDGE_FLARE_LEN,
  getDriveableSurfaceHeight,
  getRoadProximity,
  getTerrainHeight,
  PLAYABLE_RADIUS,
  ROAD_HALF_WIDTH,
  TUNNEL_PORTAL_HALF_X,
  TUNNEL_Z,
  WATER_LEVEL,
  WOODEN_PIER_END_X,
} from './terrainMath';

export const MAX_SPEED_KMH = 115;
const MAX_FORWARD_SPEED_MPS = MAX_SPEED_KMH / 3.6;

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
  const brakeDecel = 65;
  const coastDrag = 9.5;

  const throttle = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
  const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);

  // Smooth front wheel steering angle
  const targetSteer = steerInput * 0.56;
  state.steerAngle += (targetSteer - state.steerAngle) * Math.min(1, clampedDt * 11);

  let braking = false;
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

  state.isBraking = braking;

  // Steering turn rate scales with speed, surface grip, and reverses when backing up
  const speedNorm = Math.min(1, Math.abs(state.speed) / 7.5);
  const steerDir = state.speed >= 0 ? 1 : -1;
  const grip = SURFACE_GRIP[state.surface] ?? 1;
  const turnRate = 2.35 * grip;
  state.heading += state.steerAngle * turnRate * speedNorm * steerDir * clampedDt;

  // Move along car heading (heading=0 points toward -Z) with sub-stepping to prevent high-speed tunneling
  const fx = -Math.sin(state.heading);
  const fz = -Math.cos(state.heading);
  const travelDist = Math.abs(state.speed) * clampedDt;
  const subSteps = Math.max(1, Math.min(6, Math.ceil(travelDist / 0.85)));
  const subDt = clampedDt / subSteps;

  const colliderGrid = getColliderGrid(colliders);

  for (let step = 0; step < subSteps; step++) {
    let nextX = state.x + fx * state.speed * subDt;
    let nextZ = state.z + fz * state.speed * subDt;

    // Bridge side parapet guardrails (flaring out smoothly at central T-junctions)
    if (state.surface === 'bridge') {
      if (Math.abs(nextZ) < 12 && nextX > BRIDGE_ARCH_START_X && nextX < BRIDGE_ARCH_END_X) {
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
          state.speed *= 0.85;
        }
      } else {
        if (nextX > WOODEN_PIER_END_X - 1.2 && Math.abs(nextZ) < 6) {
          nextX = WOODEN_PIER_END_X - 1.2;
          state.speed *= 0.6;
        }
        const nextRoad = getRoadProximity(nextX, nextZ);
        if (nextRoad.isBridge && nextRoad.distance > nextRoad.halfWidth - 0.85) {
          const slideX = getRoadProximity(nextX, state.z);
          if (slideX.distance <= slideX.halfWidth - 0.85) {
            nextZ = state.z;
          } else {
            nextX = state.x;
            nextZ = state.z;
          }
          state.speed *= 0.85;
        }
      }
    }

    // Hill tunnel inner wall clamping
    if (
      state.surface === 'tunnel' ||
      (Math.abs(nextX) < TUNNEL_PORTAL_HALF_X && Math.abs(state.z - TUNNEL_Z) < 5.0)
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

    // Prevent driving into deep river/lake outside bridge
    const candidateSurface = getDriveableSurfaceHeight(nextX, nextZ);
    if (candidateSurface.surface === 'shore') {
      const rawY = getTerrainHeight(nextX, nextZ);
      if (rawY < WATER_LEVEL - 0.55) {
        // Gently push back from deep water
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

  const finalSurface = getDriveableSurfaceHeight(state.x, state.z);
  state.surface = finalSurface.surface;
  state.y += (finalSurface.y - state.y) * Math.min(1, clampedDt * 18);

  // Sample terrain pitch & roll under wheelbase
  const rx = Math.cos(state.heading);
  const rz = -Math.sin(state.heading);
  const frontY = getDriveableSurfaceHeight(state.x + fx * 1.4, state.z + fz * 1.4).y;
  const backY = getDriveableSurfaceHeight(state.x - fx * 1.4, state.z - fz * 1.4).y;
  const rightY = getDriveableSurfaceHeight(state.x + rx * 0.9, state.z + rz * 0.9).y;
  const leftY = getDriveableSurfaceHeight(state.x - rx * 0.9, state.z - rz * 0.9).y;

  const targetPitch = Math.atan2(frontY - backY, 2.8);
  const targetRoll = Math.atan2(rightY - leftY, 1.8);
  state.pitch += (targetPitch - state.pitch) * Math.min(1, clampedDt * 12);
  state.roll += (targetRoll - state.roll) * Math.min(1, clampedDt * 12);

  // Subtle suspension squat/dive & cornering body roll
  const targetBodyPitch =
    (braking ? -0.045 : throttle * 0.025) * (Math.abs(state.speed) > 0.5 ? 1 : 0);
  const targetBodyRoll = -state.steerAngle * speedNorm * 0.095;
  state.bodyPitch += (targetBodyPitch - state.bodyPitch) * Math.min(1, clampedDt * 9);
  state.bodyRoll += (targetBodyRoll - state.bodyRoll) * Math.min(1, clampedDt * 9);

  // Rotate wheels based on distance traveled
  state.wheelSpin -= (state.speed * clampedDt) / 0.38;
  return maxImpact;
}
