import * as THREE from 'three';
import type { RegionId, RoadSample, SurfaceType } from '../types/world';

export const WORLD_SIZE = 720;
export const PLAYABLE_RADIUS = 310;
export const WATER_LEVEL = -0.65;
export const ROAD_HALF_WIDTH = 4.2;
export const CURB_WIDTH = 0.45;
export const BRIDGE_START_X = -20;
export const BRIDGE_END_X = 18;
export const BRIDGE_ARCH_START_X = BRIDGE_START_X + ROAD_HALF_WIDTH + CURB_WIDTH;
export const BRIDGE_ARCH_END_X = BRIDGE_END_X - ROAD_HALF_WIDTH - CURB_WIDTH;
export const BRIDGE_FLARE_LEN = 3.0;

const ROAD_BASE_Y = 0.08;
const BRIDGE_PEAK_Y = 2.15;

interface RoadProximity {
  distance: number;
  y: number;
  isBridge: boolean;
  onRoad: boolean;
  onBridge: boolean;
}

/** Deterministic PRNG for repeatable low-poly world placement. */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Meandering river center X coordinate as a function of Z. */
function getRiverCenterX(z: number): number {
  return -1.5 + 4.5 * Math.sin(z * 0.038);
}

/** Bridge deck elevation along X between BRIDGE_ARCH_START_X and BRIDGE_ARCH_END_X. */
export function getBridgeDeckY(x: number): number {
  if (x <= BRIDGE_ARCH_START_X || x >= BRIDGE_ARCH_END_X) return ROAD_BASE_Y;
  const u = (x - BRIDGE_ARCH_START_X) / (BRIDGE_ARCH_END_X - BRIDGE_ARCH_START_X);
  const arch = Math.sin(u * Math.PI);
  return ROAD_BASE_Y + (BRIDGE_PEAK_Y - ROAD_BASE_Y) * arch ** 1.35;
}

function buildClosedLoopSamples(controlPoints: [number, number][], segments: number): RoadSample[] {
  const vectors = controlPoints.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(vectors, true, 'centripetal', 0.5);
  const samples: RoadSample[] = [];

  for (let i = 0; i < segments; i++) {
    const t = i / segments;
    const pt = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    samples.push({
      x: pt.x,
      z: pt.z,
      y: ROAD_BASE_Y,
      tx: tan.x,
      tz: tan.z,
      isBridge: false,
    });
  }
  return samples;
}

function buildBridgeSamples(segments: number): RoadSample[] {
  const samples: RoadSample[] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const x = BRIDGE_START_X + (BRIDGE_END_X - BRIDGE_START_X) * u;
    samples.push({
      x,
      z: 0,
      y: getBridgeDeckY(x),
      tx: 1,
      tz: 0,
      isBridge: true,
    });
  }
  return samples;
}

export const EAST_LOOP_SAMPLES: RoadSample[] = buildClosedLoopSamples(
  [
    [18, -28],
    [18, 0],
    [18, 28],
    [34, 50],
    [58, 36],
    [64, 0],
    [56, -38],
    [34, -50],
  ],
  96,
);

export const WEST_LOOP_SAMPLES: RoadSample[] = buildClosedLoopSamples(
  [
    [-20, 28],
    [-20, 0],
    [-20, -28],
    [-36, -48],
    [-58, -32],
    [-64, 0],
    [-58, 34],
    [-36, 48],
  ],
  96,
);

export const BRIDGE_SAMPLES: RoadSample[] = buildBridgeSamples(28);

interface Segment2D {
  ax: number;
  az: number;
  ay: number;
  bx: number;
  bz: number;
  by: number;
  isBridge: boolean;
}

function toSegments(samples: RoadSample[], closed: boolean): Segment2D[] {
  const segs: Segment2D[] = [];
  const count = closed ? samples.length : samples.length - 1;
  for (let i = 0; i < count; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
    if (!a || !b) continue;
    segs.push({
      ax: a.x,
      az: a.z,
      ay: a.y,
      bx: b.x,
      bz: b.z,
      by: b.y,
      isBridge: a.isBridge && b.isBridge,
    });
  }
  return segs;
}

const LAND_ROAD_SEGMENTS: Segment2D[] = [
  ...toSegments(EAST_LOOP_SAMPLES, true),
  ...toSegments(WEST_LOOP_SAMPLES, true),
];

const ALL_ROAD_SEGMENTS: Segment2D[] = [
  ...LAND_ROAD_SEGMENTS,
  ...toSegments(BRIDGE_SAMPLES, false),
];

const ROAD_GRID_CELL = 16;
const ROAD_GRID_MIN = -360;
const ROAD_GRID_DIM = 45;

interface SegmentSpatialGrid {
  segments: Segment2D[];
  cells: number[][];
  seen: Uint32Array;
  queryId: number;
}

function clampGridCoord(value: number): number {
  const idx = Math.floor((value - ROAD_GRID_MIN) / ROAD_GRID_CELL);
  return Math.max(0, Math.min(ROAD_GRID_DIM - 1, idx));
}

function buildSegmentGrid(segments: Segment2D[]): SegmentSpatialGrid {
  const cells: number[][] = Array.from({ length: ROAD_GRID_DIM * ROAD_GRID_DIM }, () => []);
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (!s) continue;
    const minGx = clampGridCoord(Math.min(s.ax, s.bx));
    const maxGx = clampGridCoord(Math.max(s.ax, s.bx));
    const minGz = clampGridCoord(Math.min(s.az, s.bz));
    const maxGz = clampGridCoord(Math.max(s.az, s.bz));
    for (let gz = minGz; gz <= maxGz; gz++) {
      const rowOffset = gz * ROAD_GRID_DIM;
      for (let gx = minGx; gx <= maxGx; gx++) {
        cells[rowOffset + gx]?.push(i);
      }
    }
  }
  return {
    segments,
    cells,
    seen: new Uint32Array(segments.length),
    queryId: 0,
  };
}

const LAND_ROAD_GRID = buildSegmentGrid(LAND_ROAD_SEGMENTS);
const ALL_ROAD_GRID = buildSegmentGrid(ALL_ROAD_SEGMENTS);

function getMinDistanceToGrid(
  x: number,
  z: number,
  grid: SegmentSpatialGrid,
): {
  distance: number;
  y: number;
  isBridge: boolean;
} {
  let minDistSq = Infinity;
  let bestY = ROAD_BASE_Y;
  let bestIsBridge = false;

  grid.queryId = (grid.queryId + 1) >>> 0 || 1;
  const qid = grid.queryId;
  if (qid === 1) grid.seen.fill(0);

  const cx = clampGridCoord(x);
  const cz = clampGridCoord(z);
  const minGx = Math.max(0, cx - 1);
  const maxGx = Math.min(ROAD_GRID_DIM - 1, cx + 1);
  const minGz = Math.max(0, cz - 1);
  const maxGz = Math.min(ROAD_GRID_DIM - 1, cz + 1);

  for (let gz = minGz; gz <= maxGz; gz++) {
    const rowOffset = gz * ROAD_GRID_DIM;
    for (let gx = minGx; gx <= maxGx; gx++) {
      const bucket = grid.cells[rowOffset + gx];
      if (!bucket) continue;
      for (const segIdx of bucket) {
        if (grid.seen[segIdx] === qid) continue;
        grid.seen[segIdx] = qid;

        const s = grid.segments[segIdx];
        if (!s) continue;
        const abx = s.bx - s.ax;
        const abz = s.bz - s.az;
        const lenSq = abx * abx + abz * abz;
        const t =
          lenSq > 0 ? Math.max(0, Math.min(1, ((x - s.ax) * abx + (z - s.az) * abz) / lenSq)) : 0;
        const px = s.ax + abx * t;
        const pz = s.az + abz * t;
        const dx = x - px;
        const dz = z - pz;
        const distSq = dx * dx + dz * dz;

        if (distSq < minDistSq) {
          minDistSq = distSq;
          bestY = s.ay + (s.by - s.ay) * t;
          bestIsBridge = s.isBridge;
        }
      }
    }
  }

  return {
    distance: Math.sqrt(minDistSq),
    y: bestY,
    isBridge: bestIsBridge,
  };
}

/** Computes closest distance to any road or bridge centerline. */
export function getRoadProximity(x: number, z: number): RoadProximity {
  const { distance, y, isBridge } = getMinDistanceToGrid(x, z, ALL_ROAD_GRID);
  const onRoad = distance <= ROAD_HALF_WIDTH + CURB_WIDTH;
  const onBridge = isBridge && distance <= ROAD_HALF_WIDTH + 0.35;

  return {
    distance,
    y,
    isBridge,
    onRoad,
    onBridge,
  };
}

/** Underlying natural terrain height (riverbed, lake basin, meadows, perimeter hills). */
export function getTerrainHeight(x: number, z: number): number {
  const gentleRoll =
    Math.sin(x * 0.055) * Math.cos(z * 0.05) * 0.65 +
    Math.sin((x + z) * 0.032) * 0.45 +
    Math.cos((x - z) * 0.085) * 0.18;

  // Perimeter hills framing the expanded playable world
  const radial = Math.hypot(x, z);
  const hillFactor = smoothstep(PLAYABLE_RADIUS - 18, PLAYABLE_RADIUS + 40, radial);
  const hillNoise = 1 + 0.35 * Math.sin(x * 0.09) * Math.cos(z * 0.09);
  const hills = hillFactor * hillFactor * 16 * hillNoise;

  let height = Math.max(0.02, gentleRoll * 0.6 + 0.12) + hills;

  // Always flatten terrain below land roads & T-junction aprons so concrete roads stay cleanly above ground
  const landRoad = getMinDistanceToGrid(x, z, LAND_ROAD_GRID);
  const flatten = 1 - smoothstep(ROAD_HALF_WIDTH + 3.2, ROAD_HALF_WIDTH + 8.5, landRoad.distance);
  height = height * (1 - flatten) + 0.0 * flatten;

  // Carve North-South meandering river channel
  const riverDx = Math.abs(x - getRiverCenterX(z));
  const riverHalfWidth = 9.5 + 1.5 * Math.sin(z * 0.07);
  const riverCarve = 1 - smoothstep(riverHalfWidth - 3.2, riverHalfWidth + 4.8, riverDx);

  // Carve scenic lake widening on the south-central stretch
  const lakeDist = Math.hypot((x + 1.5) * 0.9, z - 40);
  const lakeCarve = 1 - smoothstep(11, 21, lakeDist);

  const waterCarve = Math.max(riverCarve, lakeCarve);
  if (waterCarve > 0) {
    const bedHeight = -2.25;
    height = height * (1 - waterCarve) + bedHeight * waterCarve;
  }

  return height;
}

/** Determines which named world region contains the given (x, z) coordinate. */
export function getRegionAt(x: number, z: number): RegionId {
  if (Math.hypot(x, z) < 105) {
    return 'meadows';
  }
  if (z <= -105 && Math.abs(x) <= Math.abs(z)) {
    return Math.abs(x) < 95 && z < -155 ? 'mountains' : 'pine-forest';
  }
  if (z >= 105 && Math.abs(x) <= Math.abs(z)) {
    return 'coast';
  }
  if (x >= 105) {
    return 'lake';
  }
  if (x <= -105) {
    return 'snow';
  }
  return 'meadows';
}

/** Driveable surface height (accounts for bridge deck over water). */
export function getDriveableSurfaceHeight(
  x: number,
  z: number,
): {
  y: number;
  surface: SurfaceType;
} {
  const road = getRoadProximity(x, z);
  if (road.onBridge) {
    return { y: getBridgeDeckY(x), surface: 'bridge' };
  }
  if (road.onRoad && !road.isBridge) {
    return { y: ROAD_BASE_Y, surface: 'road' };
  }

  const terrainY = getTerrainHeight(x, z);
  if (terrainY < WATER_LEVEL + 0.35) {
    return { y: Math.max(terrainY, WATER_LEVEL - 0.15), surface: 'shore' };
  }
  return { y: terrainY, surface: 'meadow' };
}
