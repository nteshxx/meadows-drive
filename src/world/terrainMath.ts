import type { RegionId, RoadSample, RoadSplineSpec, SurfaceType } from '../types/world';

export const WORLD_SIZE = 4000;
export const WORLD_HALF = WORLD_SIZE / 2;
export const PLAYABLE_HALF = 1940;
export const WATER_LEVEL = 0;
export const DAM_WATER_LEVEL = 35.5;
export const ROAD_HALF_WIDTH = 4.2;
export const HIGHWAY_HALF_WIDTH = 8.4;
export const CURB_WIDTH = 0.45;
export const ROAD_BASE_Y = 0.08;

export const BP_SCALE = 4; // 1000 blueprint units = 4000m world

/** Converts blueprint coordinates [0..1000] to centered Three.js world XZ [-2000..2000]. */
export function bpToWorld(bpX: number, bpY: number): [number, number] {
  return [(bpX - 500) * BP_SCALE, (500 - bpY) * BP_SCALE];
}

/** Converts centered Three.js world XZ [-2000..2000] back to blueprint coordinates [0..1000]. */
export function worldToBp(x: number, z: number): [number, number] {
  return [x / BP_SCALE + 500, 500 - z / BP_SCALE];
}

// Key blueprint landmark coordinates mapped to world XZ
export const LIGHTHOUSE_HEADLAND = (() => {
  const [x, z] = bpToWorld(74, 176);
  return { x, z };
})();

export const OBSERVATORY_POS = (() => {
  const [x, z] = bpToWorld(290, 800);
  return { x, z };
})();

export const DAM_POS = (() => {
  const [x, z] = bpToWorld(254, 592);
  return { x, z };
})();

/** Returns normalized elliptical distance from the Mountain Dam Reservoir center (< 1 inside basin). */
export function getDamBasinNormDist(x: number, z: number): number {
  const [bpX, bpY] = worldToBp(x, z);
  return Math.hypot((bpX - 222) / 31, (bpY - 595) / 33);
}

export const CASTLE_POS = (() => {
  const [x, z] = bpToWorld(735, 765);
  return { x, z };
})();

export const ISLAND_POS = (() => {
  const [x, z] = bpToWorld(432, 330);
  return { x, z };
})();

export const DOWNTOWN_SPAWN = (() => {
  const [x, z] = bpToWorld(505, 575);
  return { x, z, heading: 0 };
})();

export interface RoadProximity {
  distance: number;
  closestX: number;
  closestZ: number;
  y: number;
  halfWidth: number;
  surface: SurfaceType;
  isBridge: boolean;
  isTunnel: boolean;
  onRoad: boolean;
  onBridge: boolean;
}

/** Checks whether (x, z) lies within `radius` of (px, pz) on the XZ plane. */
export function isNearPoint(x: number, z: number, px: number, pz: number, radius: number): boolean {
  const dx = x - px;
  const dz = z - pz;
  return dx * dx + dz * dz <= radius * radius;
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

function gauss(dx: number, dz: number, rx: number, rz: number): number {
  const u = (dx / rx) * (dx / rx) + (dz / rz) * (dz / rz);
  return Math.exp(-u);
}

function distToSegSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq)) : 0;
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

export const ALL_ROAD_SPECS: RoadSplineSpec[] = [];

interface Segment2D {
  ax: number;
  az: number;
  ay: number;
  bx: number;
  bz: number;
  by: number;
  halfWidth: number;
  surface: SurfaceType;
  isBridge: boolean;
  isTunnel: boolean;
}

function specToSegments(spec: RoadSplineSpec): Segment2D[] {
  const segs: Segment2D[] = [];
  const { samples, closed, halfWidth, surface, isTunnel = false } = spec;
  const count = closed ? samples.length : samples.length - 1;

  for (let i = 0; i < count; i++) {
    const a: RoadSample | undefined = samples[i];
    const b: RoadSample | undefined = samples[(i + 1) % samples.length];
    if (!a || !b) continue;
    const isBridge = a.isBridge && b.isBridge;
    segs.push({
      ax: a.x,
      az: a.z,
      ay: a.y,
      bx: b.x,
      bz: b.z,
      by: b.y,
      halfWidth,
      surface: isBridge ? 'bridge' : surface,
      isBridge,
      isTunnel,
    });
  }
  return segs;
}

const ROAD_GRID_CELL = 40;
const ROAD_GRID_MIN = -2050;
const ROAD_GRID_DIM = 103;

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
    const minGx = clampGridCoord(Math.min(s.ax, s.bx) - s.halfWidth);
    const maxGx = clampGridCoord(Math.max(s.ax, s.bx) + s.halfWidth);
    const minGz = clampGridCoord(Math.min(s.az, s.bz) - s.halfWidth);
    const maxGz = clampGridCoord(Math.max(s.az, s.bz) + s.halfWidth);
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

let ALL_ROAD_SEGMENTS: Segment2D[] = ALL_ROAD_SPECS.flatMap(specToSegments);
let LAND_ROAD_SEGMENTS: Segment2D[] = ALL_ROAD_SEGMENTS.filter((s) => !s.isBridge && !s.isTunnel);
let LAND_ROAD_GRID = buildSegmentGrid(LAND_ROAD_SEGMENTS);
let ALL_ROAD_GRID = buildSegmentGrid(ALL_ROAD_SEGMENTS);

/** Registers road splines and rebuilds spatial lookup grids (used by Step 3 road network). */
export function registerRoadSpecs(specs: readonly RoadSplineSpec[]): void {
  ALL_ROAD_SPECS.length = 0;
  ALL_ROAD_SPECS.push(...specs);
  ALL_ROAD_SEGMENTS = ALL_ROAD_SPECS.flatMap(specToSegments);
  LAND_ROAD_SEGMENTS = ALL_ROAD_SEGMENTS.filter((s) => !s.isBridge && !s.isTunnel);
  LAND_ROAD_GRID = buildSegmentGrid(LAND_ROAD_SEGMENTS);
  ALL_ROAD_GRID = buildSegmentGrid(ALL_ROAD_SEGMENTS);
}

function queryRoadGrid(
  x: number,
  z: number,
  grid: SegmentSpatialGrid,
  referenceY?: number,
): {
  distance: number;
  closestX: number;
  closestZ: number;
  y: number;
  halfWidth: number;
  surface: SurfaceType;
  isBridge: boolean;
  isTunnel: boolean;
} {
  let bestEdgeDist = Infinity;
  let bestDist = Infinity;
  let bestClosestX = x;
  let bestClosestZ = z;
  let bestY = ROAD_BASE_Y;
  let bestHalfWidth = ROAD_HALF_WIDTH;
  let bestSurface: SurfaceType = 'road';
  let bestIsBridge = false;
  let bestIsTunnel = false;

  if (grid.segments.length === 0) {
    return {
      distance: bestDist,
      closestX: bestClosestX,
      closestZ: bestClosestZ,
      y: bestY,
      halfWidth: bestHalfWidth,
      surface: bestSurface,
      isBridge: bestIsBridge,
      isTunnel: bestIsTunnel,
    };
  }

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
        const dist = Math.sqrt(dx * dx + dz * dz);
        const segY = s.ay + (s.by - s.ay) * t;

        if (
          referenceY !== undefined &&
          s.isBridge &&
          segY > referenceY + 2.4 &&
          dist <= s.halfWidth + 1.0
        ) {
          continue;
        }

        const edgeDist = dist - s.halfWidth;
        const vertPenalty = referenceY !== undefined && Math.abs(segY - referenceY) > 3.5 ? 25 : 0;
        const score = edgeDist + vertPenalty - (s.isBridge || s.isTunnel ? 0.05 : 0);
        if (score < bestEdgeDist) {
          bestEdgeDist = score;
          bestDist = dist;
          bestClosestX = px;
          bestClosestZ = pz;
          bestY = segY;
          bestHalfWidth = s.halfWidth;
          bestSurface = s.surface;
          bestIsBridge = s.isBridge;
          bestIsTunnel = s.isTunnel;
        }
      }
    }
  }

  return {
    distance: bestDist,
    closestX: bestClosestX,
    closestZ: bestClosestZ,
    y: bestY,
    halfWidth: bestHalfWidth,
    surface: bestSurface,
    isBridge: bestIsBridge,
    isTunnel: bestIsTunnel,
  };
}

/** Computes closest road/bridge proximity and surface metadata. */
export function getRoadProximity(x: number, z: number, referenceY?: number): RoadProximity {
  const best = queryRoadGrid(x, z, ALL_ROAD_GRID, referenceY);
  const onRoad = best.distance <= best.halfWidth + CURB_WIDTH;
  const onBridge = best.isBridge && best.distance <= best.halfWidth + 0.35;

  return {
    distance: best.distance,
    closestX: best.closestX,
    closestZ: best.closestZ,
    y: best.y,
    halfWidth: best.halfWidth,
    surface: best.surface,
    isBridge: best.isBridge,
    isTunnel: best.isTunnel,
    onRoad,
    onBridge,
  };
}

// --- Blueprint Topographic Helpers (in [0..1000] blueprint space) ---

function getCoastlineBpY(bpX: number): number {
  const bay =
    305 * (1 - smoothstep(0, 72, bpX)) +
    158 * smoothstep(28, 120, bpX) * (1 - smoothstep(240, 390, bpX)) +
    132 * smoothstep(240, 390, bpX) * (1 - smoothstep(465, 575, bpX));
  const wave = 8 * Math.sin(bpX * 0.045) + 4 * Math.cos(bpX * 0.09);
  return Math.max(0, bay + wave - smoothstep(480, 585, bpX) * 145);
}

function getRiverCenterBpX(bpY: number): number {
  // Smooth S-curve matching road_network / topology_blueprint river channel
  const north = 374 - 22 * Math.sin((1000 - bpY) * 0.008);
  const mid = 352 + 44 * smoothstep(660, 400, bpY);
  const south = 425 + 115 * smoothstep(350, 80, bpY);
  return (
    north * smoothstep(630, 840, bpY) +
    mid * (1 - smoothstep(630, 840, bpY)) * smoothstep(300, 440, bpY) +
    south * (1 - smoothstep(300, 440, bpY))
  );
}

/** Returns 0..1 blend weight for Zone 02 Alpine rock & mountain biome. */
export function getAlpineBlend(x: number, z: number): number {
  const [bpX, bpY] = worldToBp(x, z);
  const xMask = 1 - smoothstep(275, 345, bpX);
  const yMask = smoothstep(445, 520, bpY);
  return xMask * yMask;
}

/** Returns 0..1 blend weight for high-elevation snow cap inside Alpine zone. */
export function getSnowBlend(x: number, z: number): number {
  const alpine = getAlpineBlend(x, z);
  if (alpine <= 0.01) return 0;
  const h = getTerrainHeight(x, z);
  return alpine * smoothstep(28, 52, h);
}

/** Returns 0..1 blend weight for Zone 03 Coastal sandy beaches. */
export function getCoastalSandBlend(x: number, z: number): number {
  const [bpX, bpY] = worldToBp(x, z);
  const coastY = getCoastlineBpY(bpX);
  const band = (1 - smoothstep(coastY + 8, coastY + 46, bpY)) * (1 - smoothstep(515, 610, bpX));
  const headlandDist = Math.hypot(bpX - 74, bpY - 176);
  const headlandSuppress = 1 - smoothstep(14, 28, headlandDist);
  return band * (1 - headlandSuppress);
}

/** Returns 0..1 blend weight for Zone 05 Canyon & Desert Badlands. */
export function getDesertBlend(x: number, z: number): number {
  const [bpX, bpY] = worldToBp(x, z);
  const xMask = smoothstep(665, 735, bpX);
  const yMask = 1 - smoothstep(405, 470, bpY);
  return xMask * yMask;
}

/** Returns 0..1 blend weight for Zone 04 Rural Valley & Farmland. */
export function getFarmlandBlend(x: number, z: number): number {
  const [bpX, bpY] = worldToBp(x, z);
  const xMask = smoothstep(475, 535, bpX) * (1 - smoothstep(685, 755, bpX));
  const yMask = smoothstep(140, 200, bpY) * (1 - smoothstep(460, 530, bpY));
  return xMask * yMask;
}

/** Returns 0..1 blend weight for Zone 06 Industrial Port concrete pad. */
export function getPortPadBlend(x: number, z: number): number {
  const [bpX, bpY] = worldToBp(x, z);
  const xMask = smoothstep(735, 765, bpX);
  const yMask = smoothstep(450, 480, bpY) * (1 - smoothstep(705, 745, bpY));
  return xMask * yMask;
}

/** Returns 0..1 blend weight for Zone 07 Castle Highlands autumn biome. */
export function getCastleBlend(x: number, z: number): number {
  const [bpX, bpY] = worldToBp(x, z);
  const xMask = smoothstep(625, 685, bpX);
  const yMask = smoothstep(710, 775, bpY);
  return xMask * yMask;
}

/** Returns 0..1 blend weight for Zone 01 Central Metropolis urban pad. */
export function getDowntownPadBlend(x: number, z: number): number {
  const [bpX, bpY] = worldToBp(x, z);
  const xMask = smoothstep(402, 424, bpX) * (1 - smoothstep(605, 635, bpX));
  const yMask = smoothstep(445, 472, bpY) * (1 - smoothstep(735, 775, bpY));
  return xMask * yMask;
}

/** Evaluates terrain elevation (meters) matching topology_blueprint.png across the 4000m world. */
export function getTerrainHeight(x: number, z: number): number {
  const [bpX, bpY] = worldToBp(x, z);

  // Subtle low-poly rolling variation across valley floors
  const gentleRoll =
    Math.sin(bpX * 0.038) * Math.cos(bpY * 0.035) * 1.4 +
    Math.sin((bpX + bpY) * 0.022) * 0.9 +
    Math.cos((bpX - bpY) * 0.065) * 0.45;

  // Zone 01: Downtown urban terraced mesa (gentle plateau rising slightly toward center)
  const downtownMask = getDowntownPadBlend(x, z);
  const downtownCrown = downtownMask * (8.5 + 3.5 * gauss(bpX - 505, bpY - 590, 95, 110));

  // Zone 02: Alpine Peaks & Snow Pass (Northwest range + dam reservoir + observatory shoulder)
  const alpineBase =
    42 * gauss(bpX - 155, bpY - 730, 145, 220) +
    88 * gauss(bpX - 135, bpY - 785, 58, 68) + // Main summit peak
    62 * gauss(bpX - 38, bpY - 738, 48, 62) + // West peak
    54 * gauss(bpX - 32, bpY - 578, 52, 65) + // South alpine ridge
    36 * gauss(bpX - 115, bpY - 905, 75, 72) + // North alpine shoulder
    24 * gauss(bpX - 285, bpY - 800, 42, 42) + // Observatory shelf
    34 * gauss(bpX - 228, bpY - 595, 54, 58); // Dam rim shoulder holding reservoir at 35.5m
  const alpineRidgeNoise =
    (Math.abs(Math.sin(bpX * 0.065 + bpY * 0.04)) * 9 + Math.cos(bpX * 0.11 - bpY * 0.08) * 4.5) *
    smoothstep(18, 65, alpineBase);
  const alpineEastCliff = 1 - smoothstep(266, 326, bpX);
  let alpineHeight = (alpineBase + alpineRidgeNoise) * alpineEastCliff;

  // Carve Mountain Dam Reservoir basin around (222, 595) & spillway chute east to river
  const damBasinDist = Math.hypot((bpX - 222) / 31, (bpY - 595) / 33);
  const damCarve = (1 - smoothstep(0.62, 1.0, damBasinDist)) * (1 - smoothstep(251, 257, bpX));
  if (damCarve > 0) {
    const reservoirFloor = 26.5;
    alpineHeight = alpineHeight * (1 - damCarve) + reservoirFloor * damCarve;
  }

  // Spillway chute east of the dam face (254..315, 580..604) dropping into central river
  const spillwayD2 = distToSegSq(bpX, bpY, 255, 592, 315, 586);
  const spillwayMask = 1 - smoothstep(8, 19, Math.sqrt(spillwayD2));
  if (spillwayMask > 0) {
    const chuteProgress = smoothstep(255, 312, bpX);
    const chuteHeight = 25 * (1 - chuteProgress);
    alpineHeight =
      alpineHeight * (1 - spillwayMask) + Math.min(alpineHeight, chuteHeight) * spillwayMask;
  }

  // Zone 03: Rocky Lighthouse Headland at (74, 176)
  const headlandDist = Math.hypot((bpX - 74) * 0.9, (bpY - 176) * 0.9);
  const headlandHeight = (1 - smoothstep(10, 26, headlandDist)) * 10.5;

  // Zone 04: Rural Valley rolling hills
  const farmlandRoll =
    getFarmlandBlend(x, z) * (3.5 + 2.2 * Math.sin(bpX * 0.025) * Math.cos(bpY * 0.025));

  // Zone 05: Desert Canyon Gorge & Stepped Sandstone Mesas
  const desertMask = getDesertBlend(x, z);
  const desertFloor = desertMask * 7.5;
  // Canyon gorge centerline (810,435) -> (872,380) -> (780,275)
  const canyonD2A = distToSegSq(bpX, bpY, 810, 435, 872, 380);
  const canyonD2B = distToSegSq(bpX, bpY, 872, 380, 780, 275);
  const canyonDist = Math.sqrt(Math.min(canyonD2A, canyonD2B));
  const canyonCarve = (1 - smoothstep(10, 28, canyonDist)) * desertMask;

  // Flat-topped stepped mesas matching topology_blueprint.png
  const mesaHeight = (cx: number, cy: number, r: number, peak: number): number => {
    const d = Math.hypot(bpX - cx, bpY - cy);
    const t = 1 - smoothstep(r * 0.42, r, d);
    // Stepped strata look
    return Math.round(t * 4) * (peak / 4);
  };
  const mesas =
    mesaHeight(795, 395, 42, 26) +
    mesaHeight(962, 325, 58, 28) +
    mesaHeight(905, 115, 44, 22) +
    mesaHeight(965, 415, 46, 18);

  // Zone 06: Industrial Port flat concrete quay pad
  const portMask = getPortPadBlend(x, z);

  // Zone 07: Castle Highlands & Plateau Hills
  const castleMask = getCastleBlend(x, z);
  const castlePlateau =
    (1 - smoothstep(26, 56, Math.hypot(bpX - 735, bpY - 765))) * 26 +
    (1 - smoothstep(22, 48, Math.hypot(bpX - 885, bpY - 825))) * 20 +
    (1 - smoothstep(18, 42, Math.hypot(bpX - 825, bpY - 885))) * 16 +
    castleMask * (11 + 3 * Math.sin(bpX * 0.03) * Math.cos(bpY * 0.03));

  // Base terrain height
  let height =
    Math.max(2.2, 4.4 + gentleRoll) +
    downtownCrown +
    alpineHeight +
    headlandHeight +
    farmlandRoll +
    desertFloor +
    mesas +
    castlePlateau;

  // Apply Desert Canyon carve
  if (canyonCarve > 0) {
    height = height * (1 - canyonCarve) + 1.8 * canyonCarve;
  }

  // Flatten Port quay pad cleanly to 2.6m
  if (portMask > 0) {
    height = height * (1 - portMask) + 2.6 * portMask;
  }

  // Flatten under land roads when road network is registered
  let roadFlatten = 0;
  if (LAND_ROAD_SEGMENTS.length > 0) {
    const landRoad = queryRoadGrid(x, z, LAND_ROAD_GRID);
    const edgeDist = Math.max(0, landRoad.distance - landRoad.halfWidth);
    roadFlatten = 1 - smoothstep(6.0, 12.5, edgeDist);
    if (roadFlatten > 0) {
      const roadGroundY = Math.max(0.4, landRoad.y - ROAD_BASE_Y - 0.04);
      height = height * (1 - roadFlatten) + roadGroundY * roadFlatten;
    }
  }

  // --- Waterway Carves (Sea Level = 0m) ---
  // 1. Central Meandering River
  const riverDx = Math.abs(bpX - getRiverCenterBpX(bpY));
  const riverHalfWidth = 15 + 3 * Math.sin(bpY * 0.045);
  const riverCarve = 1 - smoothstep(riverHalfWidth - 4, riverHalfWidth + 8, riverDx);

  // 2. Central Lake basin (430, 330) preserving Central Island (432, 330)
  const lakeEllip = Math.hypot((bpX - 430) / 48, (bpY - 330) / 42);
  const centralLakeCarve = 1 - smoothstep(0.68, 1.0, lakeEllip);
  const islandDist = Math.hypot(bpX - 432, bpY - 330);
  const islandProtect = 1 - smoothstep(10, 18, islandDist);

  // 3. Southern Coastal Bay
  const coastBpY = getCoastlineBpY(bpX);
  const headlandProtect = 1 - smoothstep(12, 24, headlandDist);
  const seaCarve =
    (1 - smoothstep(coastBpY - 14, coastBpY + 6, bpY)) *
    (1 - smoothstep(540, 610, bpX)) *
    (1 - headlandProtect);

  // 4. Eastern Cargo Harbor Bay (785..1000, 455..690)
  const harborXMask = smoothstep(778, 796, bpX);
  const harborYMask = smoothstep(446, 466, bpY) * (1 - smoothstep(676, 698, bpY));
  const harborCarve = harborXMask * harborYMask;

  const rawWaterCarve = Math.max(
    riverCarve,
    centralLakeCarve * (1 - islandProtect),
    seaCarve,
    harborCarve,
  );
  const waterCarve = rawWaterCarve * (1 - roadFlatten);

  if (waterCarve > 0) {
    const bedHeight = seaCarve > 0.5 || harborCarve > 0.5 ? -4.8 : -3.8;
    height = height * (1 - waterCarve) + bedHeight * waterCarve;
  }

  // Raise Central Lake Island clearly above water
  if (islandProtect > 0 && centralLakeCarve > 0.2) {
    height = Math.max(height, islandProtect * 7.2);
  }

  return height;
}

/** Determines which of the 7 blueprint zones (or highway) contains (x, z). */
export function getRegionAt(x: number, z: number): RegionId {
  const road = getRoadProximity(x, z);
  if (
    (road.onRoad && road.surface === 'highway') ||
    (road.onBridge && road.halfWidth > ROAD_HALF_WIDTH + 1)
  ) {
    return 'highway';
  }

  const [bpX, bpY] = worldToBp(x, z);
  if (bpX >= 400 && bpX <= 650 && bpY >= 450 && bpY <= 750) return 'downtown';
  if (bpX <= 350 && bpY >= 500) return 'alpine';
  if (bpX >= 650 && bpY >= 740) return 'castle';
  if (bpX >= 745 && bpY >= 450 && bpY < 740) return 'port';
  if (bpX >= 700 && bpY < 450) return 'canyon';
  if (bpX <= 500 && bpY <= 350) return 'coast';
  return 'farmland';
}

/** Driveable surface height and material classification at (x, z). */
export function getDriveableSurfaceHeight(
  x: number,
  z: number,
  referenceY?: number,
): {
  y: number;
  surface: SurfaceType;
} {
  const road = getRoadProximity(x, z, referenceY);
  if (road.onBridge) {
    return { y: road.y, surface: 'bridge' };
  }
  if (road.onRoad && !road.isBridge) {
    return { y: road.y, surface: road.surface };
  }

  const terrainY = getTerrainHeight(x, z);
  const [bpX] = worldToBp(x, z);
  if (bpX < 254 && getDamBasinNormDist(x, z) < 0.96 && terrainY < DAM_WATER_LEVEL + 0.35) {
    return { y: Math.max(terrainY, DAM_WATER_LEVEL - 0.15), surface: 'shore' };
  }
  if (terrainY < WATER_LEVEL + 0.35) {
    return { y: Math.max(terrainY, WATER_LEVEL - 0.15), surface: 'shore' };
  }
  if (getSnowBlend(x, z) > 0.42) {
    return { y: terrainY, surface: 'snow' };
  }
  if (getCoastalSandBlend(x, z) > 0.45 && terrainY < 6.5) {
    return { y: terrainY, surface: 'sand' };
  }
  if (getDesertBlend(x, z) > 0.45) {
    return { y: terrainY, surface: 'dirt' };
  }
  if (getPortPadBlend(x, z) > 0.5) {
    return { y: terrainY, surface: 'port' };
  }
  if (getDowntownPadBlend(x, z) > 0.5) {
    return { y: terrainY, surface: 'road' };
  }
  return { y: terrainY, surface: 'meadow' };
}
