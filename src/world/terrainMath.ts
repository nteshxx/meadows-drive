import * as THREE from 'three';
import type { RegionId, RoadSample, RoadSplineSpec, SurfaceType } from '../types/world';

export const WORLD_SIZE = 960;
export const PLAYABLE_RADIUS = 440;
export const WATER_LEVEL = -0.65;
export const ROAD_HALF_WIDTH = 4.2;
export const HIGHWAY_HALF_WIDTH = 8.4;
export const CIRCUIT_HALF_WIDTH = 6.5;
export const CIRCUIT_PIT_HALF_WIDTH = 3.2;
export const CURB_WIDTH = 0.45;
export const ROAD_BASE_Y = 0.08;
export const CIRCUIT_START_LINE = { x: 252, z: -118 } as const;

const BRIDGE_START_X = -20;
const BRIDGE_END_X = 18;
export const BRIDGE_ARCH_START_X = BRIDGE_START_X + ROAD_HALF_WIDTH + CURB_WIDTH;
export const BRIDGE_ARCH_END_X = BRIDGE_END_X - ROAD_HALF_WIDTH - CURB_WIDTH;
export const BRIDGE_FLARE_LEN = 3.0;

const BRIDGE_PEAK_Y = 2.15;
const HIGHWAY_BRIDGE_PEAK_Y = 2.65;

interface RoadProximity {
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

/** Meandering river center X coordinate as a function of Z. */
function getRiverCenterX(z: number): number {
  return -1.5 + 4.5 * Math.sin(z * 0.038);
}

function getArchDeckY(x: number, startX: number, endX: number, peakY: number): number {
  if (x <= startX || x >= endX) return ROAD_BASE_Y;
  const u = (x - startX) / (endX - startX);
  const arch = Math.sin(u * Math.PI);
  return ROAD_BASE_Y + (peakY - ROAD_BASE_Y) * arch ** 1.35;
}

/** Bridge deck elevation along X between BRIDGE_ARCH_START_X and BRIDGE_ARCH_END_X. */
export function getBridgeDeckY(x: number): number {
  return getArchDeckY(x, BRIDGE_ARCH_START_X, BRIDGE_ARCH_END_X, BRIDGE_PEAK_Y);
}

function buildRoadSamples(
  controlPoints: readonly ([number, number] | [number, number, number])[],
  segments: number,
  closed: boolean,
): RoadSample[] {
  const vectors = controlPoints.map((pt) =>
    pt.length === 3
      ? new THREE.Vector3(pt[0], pt[1], pt[2])
      : new THREE.Vector3(pt[0], ROAD_BASE_Y, pt[1]),
  );
  const curve = new THREE.CatmullRomCurve3(vectors, closed, 'centripetal', 0.5);
  const samples: RoadSample[] = [];
  const endIdx = closed ? segments - 1 : segments;

  for (let i = 0; i <= endIdx; i++) {
    const t = i / segments;
    const pt = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    const len2D = Math.hypot(tan.x, tan.z) || 1;
    samples.push({
      x: pt.x,
      z: pt.z,
      y: pt.y,
      tx: tan.x / len2D,
      tz: tan.z / len2D,
      isBridge: false,
    });
  }
  return samples;
}

function buildBridgeSamples(segments: number): RoadSample[] {
  const samples: RoadSample[] = [];
  const pushSample = (x: number, isBridge: boolean): void => {
    samples.push({
      x,
      z: 0,
      y: getBridgeDeckY(x),
      tx: 1,
      tz: 0,
      isBridge,
    });
  };

  // West flat T-junction throat (connects West Loop at x = -20 to bridge arch start)
  pushSample(BRIDGE_START_X, false);
  // Bridge arch span (BRIDGE_ARCH_START_X .. BRIDGE_ARCH_END_X)
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const x = BRIDGE_ARCH_START_X + (BRIDGE_ARCH_END_X - BRIDGE_ARCH_START_X) * u;
    pushSample(x, true);
  }
  // East flat T-junction throat (connects bridge arch end to East Loop at x = 18)
  pushSample(BRIDGE_END_X, false);
  return samples;
}

function buildHighwayRingSamples(): RoadSample[] {
  const samples = buildRoadSamples(
    [
      [-28, -138],
      [0, -138],
      [28, -138],
      [98, -108],
      [142, -24],
      [142, 0],
      [142, 24],
      [98, 108],
      [24, 140],
      [-2, 140],
      [-28, 140],
      [-98, 108],
      [-142, 24],
      [-142, 0],
      [-142, -24],
      [-98, -108],
    ],
    240,
    true,
  );

  for (const s of samples) {
    // North river highway bridge (z ≈ -138)
    if (s.z < -120 && s.x >= -24 && s.x <= 26) {
      s.y = getArchDeckY(s.x, -24, 26, HIGHWAY_BRIDGE_PEAK_Y);
      s.isBridge = s.x >= -19 && s.x <= 21;
    }
    // South river highway bridge (z ≈ +140)
    else if (s.z > 120 && s.x >= -28 && s.x <= 22) {
      s.y = getArchDeckY(s.x, -28, 22, HIGHWAY_BRIDGE_PEAK_Y);
      s.isBridge = s.x >= -23 && s.x <= 17;
    }
  }

  return samples;
}

function findClosestSample(
  samples: readonly RoadSample[],
  targetX: number,
  targetZ: number,
): RoadSample | undefined {
  let bestDistSq = Infinity;
  let bestSample: RoadSample | undefined;
  for (const s of samples) {
    const dx = s.x - targetX;
    const dz = s.z - targetZ;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestSample = s;
    }
  }
  return bestSample;
}

export const EAST_LOOP_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [18, -28],
    [18, 0],
    [18, 28],
    [25, 45],
    [42, 51],
    [59, 36],
    [64, 0],
    [58, -36],
    [44, -50],
    [34, -50],
    [23, -43],
  ],
  112,
  true,
);

export const WEST_LOOP_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-20, 28],
    [-20, 0],
    [-20, -28],
    [-25, -42],
    [-36, -48],
    [-54, -36],
    [-64, 0],
    [-58, 28],
    [-49, 44],
    [-36, 48],
    [-23, 40],
  ],
  112,
  true,
);

export const BRIDGE_SAMPLES: RoadSample[] = buildBridgeSamples(28);
export const HIGHWAY_RING_SAMPLES: RoadSample[] = buildHighwayRingSamples();

function getHighwayOuterLanePoint(targetX: number, targetZ: number): [number, number] {
  const best = findClosestSample(HIGHWAY_RING_SAMPLES, targetX, targetZ);
  if (!best) return [targetX, targetZ];
  return [best.x + -best.tz * -ROAD_HALF_WIDTH, best.z + best.tx * -ROAD_HALF_WIDTH];
}

export const EAST_CONNECTOR_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [64, 0],
    [96, 0],
    [142, 0],
  ],
  26,
  false,
);

const LAKE_CONNECTOR_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [142 + HIGHWAY_HALF_WIDTH, 0],
    [159, 0],
    [168, 0],
  ],
  16,
  false,
);

export const WEST_CONNECTOR_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-64, 0],
    [-96, 0],
    [-142, 0],
    [-168, 0],
  ],
  36,
  false,
);

export const TUNNEL_Z = -212;
export const TUNNEL_PORTAL_HALF_X = 24;
export const TUNNEL_FLOOR_Y = 1.65;
export const TUNNEL_CEILING_CLEARANCE = 5.4;

const MOUNTAIN_JUNCTION_POINT: [number, number] = [60, -172];
const neMerge1 = getHighwayOuterLanePoint(28.0, -138.0);
const neMerge2 = getHighwayOuterLanePoint(40.0, -137.0);
export const NORTH_EAST_CONNECTOR_SAMPLES: RoadSample[] = buildRoadSamples(
  [neMerge1, neMerge2, [54, -146], [60, -158], MOUNTAIN_JUNCTION_POINT],
  44,
  false,
);

const PINE_JUNCTION_POINT: [number, number] = [-60, -172];
const nwMerge1 = getHighwayOuterLanePoint(-26.0, -138.0);
const nwMerge2 = getHighwayOuterLanePoint(-38.0, -137.0);
export const NORTH_WEST_CONNECTOR_SAMPLES: RoadSample[] = buildRoadSamples(
  [nwMerge1, nwMerge2, [-52, -150], [-59, -162], [-60, -171.2]],
  44,
  false,
);

export const PINE_FOREST_LOOP_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    PINE_JUNCTION_POINT,
    [-96, -178],
    [-128, -200],
    [-132, -230],
    [-108, -254],
    [-72, -248],
    [-46, -228],
    [-44, TUNNEL_Z],
    [-45, -188],
  ],
  148,
  true,
);

export const PINE_RANGER_TRAIL = {
  cx: -88,
  cz: -212,
  rx: 20,
  rz: 16,
  halfWidth: 0.95,
} as const;

export function isNearPineRangerTrail(x: number, z: number, clearance: number): boolean {
  const dx = x - PINE_RANGER_TRAIL.cx;
  const dz = z - PINE_RANGER_TRAIL.cz;
  const norm = Math.hypot(dx / PINE_RANGER_TRAIL.rx, dz / PINE_RANGER_TRAIL.rz);
  if (norm < 1e-4) return false;
  const px = PINE_RANGER_TRAIL.cx + dx / norm;
  const pz = PINE_RANGER_TRAIL.cz + dz / norm;
  return Math.hypot(x - px, z - pz) < clearance;
}

function buildStraightTunnelSamples(
  startX: number,
  endX: number,
  segments: number,
  startY: number,
  endY: number,
): RoadSample[] {
  const samples: RoadSample[] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const smoothU = u * u * (3 - 2 * u);
    samples.push({
      x: startX + (endX - startX) * u,
      z: TUNNEL_Z,
      y: startY + (endY - startY) * smoothU,
      tx: 1,
      tz: 0,
      isBridge: false,
    });
  }
  return samples;
}

export const TUNNEL_WEST_APPROACH_SAMPLES: RoadSample[] = buildStraightTunnelSamples(
  -44,
  -TUNNEL_PORTAL_HALF_X,
  14,
  ROAD_BASE_Y,
  TUNNEL_FLOOR_Y,
);

export const HILL_TUNNEL_SAMPLES: RoadSample[] = buildStraightTunnelSamples(
  -TUNNEL_PORTAL_HALF_X - 0.5,
  TUNNEL_PORTAL_HALF_X + 0.5,
  24,
  TUNNEL_FLOOR_Y,
  TUNNEL_FLOOR_Y,
);

export const TUNNEL_EAST_APPROACH_SAMPLES: RoadSample[] = buildStraightTunnelSamples(
  TUNNEL_PORTAL_HALF_X,
  44,
  14,
  TUNNEL_FLOOR_Y,
  TUNNEL_FLOOR_Y,
);

export const MOUNTAIN_OVERLOOK = { x: -16, y: 16.5, z: -272 } as const;

export const MOUNTAIN_SWITCHBACK_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [MOUNTAIN_JUNCTION_POINT[0], ROAD_BASE_Y, MOUNTAIN_JUNCTION_POINT[1]],
    [60, 0.38, -182],
    [54, 0.92, -194],
    [44, TUNNEL_FLOOR_Y, TUNNEL_Z],
    [52, 2.7, -230],
    [74, 3.9, -238],
    [98, 5.2, -234],
    [116, 6.4, -248],
    [112, 7.6, -268],
    [88, 8.9, -272],
    [56, 10.4, -274],
    [32, 12.0, -286],
    [10, 13.8, -296],
    [-16, 15.5, -298],
    [-42, 16.5, -278],
    [-30, 16.5, -256],
    [-12, 16.5, -262],
    [6, 16.5, -262],
  ],
  236,
  false,
);

const mountainBridgeH1 = findClosestSample(HIGHWAY_RING_SAMPLES, 122.7, -72.7);
const mountainBridgeH2 = findClosestSample(HIGHWAY_RING_SAMPLES, 126.1, -66.0);

function buildMountainBridgeSamples(): RoadSample[] {
  const merge1 = getHighwayOuterLanePoint(
    mountainBridgeH1?.x ?? 122.7,
    mountainBridgeH1?.z ?? -72.7,
  );
  const merge2 = getHighwayOuterLanePoint(
    mountainBridgeH2?.x ?? 126.1,
    mountainBridgeH2?.z ?? -66.0,
  );
  const samples = buildRoadSamples(
    [
      [6, 16.5, -262],
      [24, 16.5, -262],
      [48, 15.6, -246],
      [78, 13.6, -220],
      [112, 9.8, -178],
      [122, 5.4, -142],
      [125, 1.9, -118],
      [125.5, 0.42, -104],
      [125.5, ROAD_BASE_Y, -95],
      [125.8, ROAD_BASE_Y, -85],
      [merge1[0], ROAD_BASE_Y, merge1[1]],
      [merge2[0], ROAD_BASE_Y, merge2[1]],
    ],
    156,
    false,
  );

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!s) continue;
    if (s.z > -100 || s.y < ROAD_BASE_Y) {
      s.y = Math.max(ROAD_BASE_Y, s.z > -95 ? ROAD_BASE_Y : s.y);
    }
    s.isBridge = i >= 4 && s.z < -104 && s.y > ROAD_BASE_Y + 0.4;
  }
  return samples;
}

export const MOUNTAIN_BRIDGE_SAMPLES: RoadSample[] = buildMountainBridgeSamples();

const COASTAL_JUNCTION_POINT: [number, number] = [60, 174];
const southMerge1 = getHighwayOuterLanePoint(24.0, 140.0);
const southMerge2 = getHighwayOuterLanePoint(36.0, 139.0);
export const SOUTH_CONNECTOR_SAMPLES: RoadSample[] = buildRoadSamples(
  [southMerge1, southMerge2, [52, 152], [58, 163], [60, 173.2]],
  44,
  false,
);

export const LIGHTHOUSE_HEADLAND = { x: 84, z: 258 } as const;

function buildCoastalLoopSamples(): RoadSample[] {
  const samples = buildRoadSamples(
    [
      [22, 174],
      COASTAL_JUNCTION_POINT,
      [88, 182],
      [98, 202],
      [82, 222],
      [24, 224],
      [-22, 224],
      [-72, 218],
      [-86, 198],
      [-70, 178],
      [-22, 174],
    ],
    156,
    true,
  );

  for (const s of samples) {
    if (s.z < 192 && s.x >= -20 && s.x <= 20) {
      s.y = getArchDeckY(s.x, -20, 20, 2.05);
      s.isBridge = s.x >= -15 && s.x <= 15;
    } else if (s.z > 208 && s.x >= -20 && s.x <= 22) {
      s.y = getArchDeckY(s.x, -20, 22, 2.05);
      s.isBridge = s.x >= -15 && s.x <= 17;
    }
  }

  return samples;
}

export const COASTAL_LOOP_SAMPLES: RoadSample[] = buildCoastalLoopSamples();

export const COVERED_BRIDGE_Z = -64;
export const COVERED_BRIDGE_MIN_X = -17;
export const COVERED_BRIDGE_MAX_X = 15;

function buildCoveredBridgeSamples(): RoadSample[] {
  const samples = buildRoadSamples(
    [
      [34, -50],
      [26, -61],
      [16, COVERED_BRIDGE_Z],
      [14, COVERED_BRIDGE_Z],
      [0, COVERED_BRIDGE_Z],
      [-16, COVERED_BRIDGE_Z],
      [-18, COVERED_BRIDGE_Z],
      [-28, -60],
      [-36, -48],
    ],
    64,
    false,
  );
  for (const s of samples) {
    if (s.x >= COVERED_BRIDGE_MIN_X && s.x <= COVERED_BRIDGE_MAX_X) {
      s.y = 1.75;
      s.z = COVERED_BRIDGE_Z;
      s.isBridge = true;
    } else if (s.x >= -27 && s.x < COVERED_BRIDGE_MIN_X) {
      const u = smoothstep(-27, COVERED_BRIDGE_MIN_X, s.x);
      s.y = ROAD_BASE_Y + (1.75 - ROAD_BASE_Y) * u;
      s.isBridge = s.x >= -22;
    } else if (s.x > COVERED_BRIDGE_MAX_X && s.x <= 25) {
      const u = 1 - smoothstep(COVERED_BRIDGE_MAX_X, 25, s.x);
      s.y = ROAD_BASE_Y + (1.75 - ROAD_BASE_Y) * u;
      s.isBridge = s.x <= 20;
    }
  }
  return samples;
}

export const COVERED_BRIDGE_SAMPLES: RoadSample[] = buildCoveredBridgeSamples();

function buildRedFootbridgeSamples(): RoadSample[] {
  const samples: RoadSample[] = [];
  const count = 38;
  for (let i = 0; i <= count; i++) {
    const x = -20 + (38 * i) / count;
    const absX = Math.abs(x);
    const u = absX <= 7 ? 1 : 1 - smoothstep(7, 13.5, absX);
    samples.push({
      x,
      z: 40,
      y: ROAD_BASE_Y + (1.05 - ROAD_BASE_Y) * u,
      tx: 1,
      tz: 0,
      isBridge: absX <= 11.5,
    });
  }
  return samples;
}

export const RED_FOOTBRIDGE_SAMPLES: RoadSample[] = buildRedFootbridgeSamples();

export const WINDMILL_POS = { x: 186, z: -82 } as const;
export const WOODEN_PIER_END_X = 226;

/** Coast-to-Turtle-Island sandbar crossing, turnaround pad, and sculpted Turtle Island anchor. */
export const TURTLE_TURNAROUND = { x: 10, z: 308, y: 0.04, radius: 12 } as const;
export const TURTLE_ISLAND = { x: 10, z: 336, yaw: 2.43 } as const;

export const TURTLE_CROSSING_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [24, ROAD_BASE_Y, 224],
    [26, 0.07, 244],
    [22, 0.05, 266],
    [14, 0.04, 288],
    [TURTLE_TURNAROUND.x, TURTLE_TURNAROUND.y, TURTLE_TURNAROUND.z],
  ],
  56,
  false,
);

/** Dune Desert landmark anchors (pyramid, oasis, dune camp, ferry pier). */
export const DESERT_LANDMARKS = {
  pyramid: { x: 246, z: 214, baseY: 4.1, height: 24, halfBase: 20 } as const,
  oasis: { x: 205, z: 248, radius: 12 } as const,
  duneCamp: { x: 224, z: 186 } as const,
  ferryPier: { x: 254, z: 318, length: 24, headingDeg: 90 } as const,
  buggyWash: { x: 202, z: 184 } as const,
} as const;

/** Delta Village landmark anchors (stilt houses, docks, offshore Sail Rock, terraced rice paddies). */
export const DELTA_LANDMARKS = {
  sailRock: { x: -166, z: 348, baseY: WATER_LEVEL - 0.1 } as const,
  stiltRowA: [-220, 246] as const,
  stiltRowB: [-244, 266] as const,
  dockA: { x: -206, z: 248, headingDeg: 0 } as const,
  dockB: { x: -202, z: 270, headingDeg: 0 } as const,
  ricePaddies: { x: -232, z: 326, w: 50, h: 38 } as const,
} as const;

/** Canyon Mesa landmark anchors (Mesa Arch, mining outpost, dry riverbed). */
export const CANYON_LANDMARKS = {
  mesaArch: { x: -300, z: -268, baseY: 14.6 } as const,
  outpost: { x: -276, z: -246 } as const,
  riverbedFrom: [-246, -282] as const,
  riverbedTo: [-214, -288] as const,
} as const;

export const LAKE_VILLAGE_LOOP_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [168, 0],
    [168, -32],
    [172.7, -43.3],
    [184, -48],
    [195.3, -43.3],
    [200, -32],
    [194, 0],
    [200, 32],
    [195.3, 43.3],
    [184, 48],
    [172.7, 43.3],
    [168, 32],
  ],
  148,
  true,
);

const LAKE_PLAZA_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [168, 0],
    [194, 0],
  ],
  12,
  false,
);

function buildWoodenPierSamples(): RoadSample[] {
  const samples = buildRoadSamples(
    [
      [198.2, 0],
      [201.5, 0],
      [205.5, 0],
      [WOODEN_PIER_END_X, 0],
    ],
    22,
    false,
  );
  for (const s of samples) {
    const smoothU = smoothstep(198.6, 205.5, s.x);
    s.y = ROAD_BASE_Y + (0.72 - ROAD_BASE_Y) * smoothU;
    s.isBridge = s.x >= 198.6;
  }
  return samples;
}

export const WOODEN_PIER_SAMPLES: RoadSample[] = buildWoodenPierSamples();

export const SNOWMAN_PLAZA = { x: -232, z: 16 } as const;
export const SNOW_CABIN_POS = { x: -206, z: -22 } as const;

export const SNOW_LOOP_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-168, ROAD_BASE_Y, 0],
    [-186, 1.8, -38],
    [-228, 4.8, -68],
    [-268, 6.2, -30],
    [-262, 5.4, 24],
    [-226, 3.6, 62],
    [-184, 1.5, 42],
  ],
  140,
  true,
);

// ---- Expansion region connectors (desert / delta / canyon) ----

/** Coastal Loop SE junction → Dune Desert entry (joins desert loop cleanly at [186, 258]). */
export const DESERT_ENTRY_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [88, 182],
    [116, 206],
    [148, 232],
    [174, 250],
    [186, 258],
  ],
  68,
  false,
);

/** Dune Desert main loop (dirt): buggy track around the dunes, pyramid & oasis. */
export const DESERT_LOOP_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [186, 258],
    [214, 268],
    [246, 268],
    [274, 252],
    [288, 224],
    [282, 192],
    [258, 168],
    [228, 156],
    [198, 158],
    [172, 178],
  ],
  168,
  true,
);

/** Highway ring east branch → Dune Desert (joins the desert loop cleanly at [172, 178]). */
export const DESERT_HIGHWAY_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [142, 24],
    [158, 66],
    [164, 108],
    [164, 148],
    [172, 178],
  ],
  68,
  false,
);

/** Coastal Loop SW junction → Delta Village (exits coastal loop perpendicularly into cobblestone lane). */
export const DELTA_ENTRY_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-72, 218],
    [-75.5, 226.5],
    [-104, 242],
    [-132, 258],
    [-160, 276],
  ],
  58,
  false,
);

/** Delta Village loop (cobblestone) around the west stream, crossing via footbridges. */
function buildDeltaLoopSamples(): RoadSample[] {
  const samples = buildRoadSamples(
    [
      [-160, 276],
      [-188, 292],
      [-222, 300],
      [-252, 296],
      [-276, 280],
      [-284, 252],
      [-272, 222],
      [-244, 204],
      [-212, 202],
      [-184, 214],
    ],
    160,
    true,
  );
  // Mark samples over the meandering west stream as low footbridges with smooth approach ramps
  const streamCenter = (sz: number): number => -196 + 14 * Math.sin(sz * 0.026);
  const streamHalf = (sz: number): number => 11 + 2.4 * Math.sin(sz * 0.04);
  for (const s of samples) {
    const dx = Math.abs(s.x - streamCenter(s.z));
    const deckEnd = streamHalf(s.z) + 2;
    const rampEnd = deckEnd + 10;
    if (dx < rampEnd) {
      const u = dx <= deckEnd ? 1 : 1 - smoothstep(deckEnd, rampEnd, dx);
      s.y = ROAD_BASE_Y + (1.02 - ROAD_BASE_Y) * u;
      s.isBridge = dx < deckEnd + 1;
    }
  }
  return samples;
}
export const DELTA_LOOP_SAMPLES: RoadSample[] = buildDeltaLoopSamples();

/** Snow Loop west link → Delta Village (exits snow-loop perpendicularly south and joins delta-loop perpendicularly from NW). */
export const DELTA_SNOW_LINK_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-226, 3.56, 62],
    [-226, 3.42, 74],
    [-248, 2.6, 102],
    [-264, 1.8, 134],
    [-268, 1.2, 170],
    [-278, 0.35, 198],
    [-280, ROAD_BASE_Y, 212],
    [-272, ROAD_BASE_Y, 222],
  ],
  78,
  false,
);

/** Great Pyramid west ceremonial ramp climbing onto the mid-pyramid overlook terrace. */
export const PYRAMID_RAMP_SAMPLES: RoadSample[] = (() => {
  const samples = buildRoadSamples(
    [
      [198, 3.7, 214],
      [208, 4.9, 214],
      [219, 7.2, 214],
      [226, 8.6, 214],
      [229, 8.6, 214],
    ],
    28,
    false,
  );
  for (const s of samples) {
    s.isBridge = s.x >= 206;
  }
  return samples;
})();

/** Canyon Mesa Arch trail climbing from the east canyon loop over Mesa Arch to the west rim. */
export const MESA_ARCH_RAMP_SAMPLES: RoadSample[] = (() => {
  const samples = buildRoadSamples(
    [
      [-204, 2.6, -262],
      [-228, 5.2, -264],
      [-254, 7.6, -265],
      [-276, 11.4, -266.5],
      [-290, 14.9, -267.5],
      [-300, 16.6, -268],
      [-310, 15.8, -268],
      [-317, 15.0, -266],
      [-322, 14.9, -264],
    ],
    68,
    false,
  );
  for (const s of samples) {
    s.isBridge = s.x <= -286 && s.x >= -314;
  }
  return samples;
})();

/** Pine Forest Loop → Canyon Mesa (dirt, exits pine-forest-loop perpendicularly and climbs the first mesa step). */
export const CANYON_ENTRY_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-108, -254],
    [-113, -267],
    [-128, -278],
    [-145, 0.7, -286],
    [-160, 0.9, -292],
  ],
  58,
  false,
);

/**
 * Canyon Mesa loop (dirt) across the terraced plateaus. Heights track the mesa bands so the
 * road benches into the rock instead of floating: east rim ~1m, west rim ~15m.
 */
export const CANYON_LOOP_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-160, 0.9, -292],
    [-186, 1.6, -304],
    [-220, 5.2, -312],
    [-254, 7.6, -314],
    [-288, 13.8, -306],
    [-312, 14.6, -290],
    [-322, 14.9, -264],
    [-312, 14.7, -236],
    [-288, 13.9, -222],
    [-256, 7.5, -226],
    [-226, 4.9, -240],
    [-204, 2.6, -262],
    [-194, 1.5, -280],
  ],
  200,
  true,
);

/** Mountain Overlook → Canyon Mesa (dirt descent ramp down the alpine west face). */
export const CANYON_OVERLOOK_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-42, 16.48, -278],
    [-49, 16.45, -279.8],
    [-64, 13.5, -284],
    [-88, 10.2, -291],
    [-112, 6.4, -296],
    [-136, 1.6, -296],
    [-148, 0.95, -294],
    [-160, 0.9, -292],
  ],
  96,
  false,
);

/** Skyline Circuit (northeast): counter-clockwise GP loop with elevated Carousel & Overpass Bridge. */
export const CIRCUIT_LOOP_SAMPLES: RoadSample[] = (() => {
  const samples = buildRoadSamples(
    [
      [192, ROAD_BASE_Y, -118], // Pit Straight entry
      [252, ROAD_BASE_Y, -118], // Start/Finish Line
      [314, ROAD_BASE_Y, -118], // T1 braking zone
      [352, 0.14, -138], // T1 Hairpin entry
      [358, 0.38, -174], // T1 Exit
      [330, 0.78, -208], // T2 Fast Left (Esses)
      [336, 1.35, -248], // T3 Fast Right
      [298, 2.25, -288], // T4 Climb
      [248, 3.15, -314], // T5 Summit Carousel (+3.15m)
      [202, 3.65, -296], // Overpass north approach
      [176, 4.45, -266], // Back Straight Overpass north deck
      [174, 4.45, -238], // Back Straight Overpass south deck (over paddock road)
      [182, 1.55, -212], // T6 Chicane entry (descent)
      [162, 0.42, -176], // T7 Chicane exit
      [166, ROAD_BASE_Y, -138], // T8 Final Sweeper onto Straight
    ],
    260,
    true,
  );
  for (const s of samples) {
    s.isBridge = s.x < 198 && s.z <= -224 && s.z >= -284 && s.y > 1.85;
  }
  return samples;
})();

/** Parallel Pit Lane running south/outside of the Skyline Circuit Main Straight. */
export const CIRCUIT_PIT_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [186, -116.5],
    [198, -106],
    [222, -104],
    [252, -104],
    [282, -104],
    [302, -106],
    [312, -116.5],
  ],
  56,
  false,
);

const circuitHwyMerge1 = getHighwayOuterLanePoint(138.0, -34.0);
const circuitHwyMerge2 = getHighwayOuterLanePoint(136.0, -44.0);

/** Highway-to-Circuit spur connecting Grand Highway directly onto the Start Straight entry. */
export const CIRCUIT_CONNECTOR_SAMPLES: RoadSample[] = buildRoadSamples(
  [circuitHwyMerge1, circuitHwyMerge2, [146, -68], [146, -102], [166, -115], [190, -118]],
  64,
  false,
);

/** Paddock pass road running under the Back Straight Overpass through the infield onto the Start Line approach. */
export const CIRCUIT_PADDOCK_PASS_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [146, -102],
    [140, -142],
    [131, -180], // Curves smoothly west around the T6-T7 gravel trap & tire barriers
    [136, -218],
    [146, -250],
    [175, -252], // Passes directly under the Back Straight Overpass bridge
    [214, -250],
    [232, -224],
    [228, -178],
    [216, -144],
    [200, -130],
    [200, -119],
    [212, -118], // Merges onto Start Straight facing the Starting Grid & Start/Finish Line
  ],
  160,
  false,
);

export const CIRCUIT_GRAVEL_TRAPS = [
  { x: 365, z: -146, radius: 14.5 }, // T1 Hairpin runoff
  { x: 248, z: -328, radius: 14.0 }, // T5 Carousel runoff
  { x: 150, z: -180, radius: 10.5 }, // T6-T7 Chicane runoff
] as const;

export const ALL_ROAD_SPECS: readonly RoadSplineSpec[] = [
  {
    id: 'meadows-east-loop',
    samples: EAST_LOOP_SAMPLES,
    closed: true,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'meadows-west-loop',
    samples: WEST_LOOP_SAMPLES,
    closed: true,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'meadows-bridge',
    samples: BRIDGE_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'grand-highway',
    samples: HIGHWAY_RING_SAMPLES,
    closed: true,
    halfWidth: HIGHWAY_HALF_WIDTH,
    surface: 'highway',
  },
  {
    id: 'east-connector',
    samples: EAST_CONNECTOR_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'lake-connector',
    samples: LAKE_CONNECTOR_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'cobblestone',
  },
  {
    id: 'west-connector',
    samples: WEST_CONNECTOR_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'north-east-connector',
    samples: NORTH_EAST_CONNECTOR_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'north-west-connector',
    samples: NORTH_WEST_CONNECTOR_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'south-connector',
    samples: SOUTH_CONNECTOR_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'coastal-loop',
    samples: COASTAL_LOOP_SAMPLES,
    closed: true,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'pine-forest-loop',
    samples: PINE_FOREST_LOOP_SAMPLES,
    closed: true,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'tunnel-west-approach',
    samples: TUNNEL_WEST_APPROACH_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'hill-tunnel',
    samples: HILL_TUNNEL_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'tunnel',
    isTunnel: true,
  },
  {
    id: 'tunnel-east-approach',
    samples: TUNNEL_EAST_APPROACH_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'mountain-switchbacks',
    samples: MOUNTAIN_SWITCHBACK_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'mountain-bridge',
    samples: MOUNTAIN_BRIDGE_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'meadows-covered-bridge',
    samples: COVERED_BRIDGE_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'meadows-red-footbridge',
    samples: RED_FOOTBRIDGE_SAMPLES,
    closed: false,
    halfWidth: 2.6,
    surface: 'road',
  },
  {
    id: 'turtle-crossing',
    samples: TURTLE_CROSSING_SAMPLES,
    closed: false,
    halfWidth: 3.35,
    surface: 'sand',
  },
  {
    id: 'lake-village-loop',
    samples: LAKE_VILLAGE_LOOP_SAMPLES,
    closed: true,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'cobblestone',
  },
  {
    id: 'lake-plaza',
    samples: LAKE_PLAZA_SAMPLES,
    closed: false,
    halfWidth: 11.5,
    surface: 'cobblestone',
  },
  {
    id: 'lake-wooden-pier',
    samples: WOODEN_PIER_SAMPLES,
    closed: false,
    halfWidth: 4.2,
    surface: 'cobblestone',
  },
  {
    id: 'snow-loop',
    samples: SNOW_LOOP_SAMPLES,
    closed: true,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'snow',
  },
  {
    id: 'desert-entry',
    samples: DESERT_ENTRY_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'desert-loop',
    samples: DESERT_LOOP_SAMPLES,
    closed: true,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'dirt',
  },
  {
    id: 'desert-highway',
    samples: DESERT_HIGHWAY_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'delta-entry',
    samples: DELTA_ENTRY_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'delta-loop',
    samples: DELTA_LOOP_SAMPLES,
    closed: true,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'cobblestone',
  },
  {
    id: 'delta-snow-link',
    samples: DELTA_SNOW_LINK_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'dirt',
  },
  {
    id: 'canyon-entry',
    samples: CANYON_ENTRY_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'dirt',
  },
  {
    id: 'canyon-loop',
    samples: CANYON_LOOP_SAMPLES,
    closed: true,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'dirt',
  },
  {
    id: 'canyon-overlook',
    samples: CANYON_OVERLOOK_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'dirt',
  },
  {
    id: 'desert-pyramid-ramp',
    samples: PYRAMID_RAMP_SAMPLES,
    closed: false,
    halfWidth: 3.4,
    surface: 'cobblestone',
  },
  {
    id: 'canyon-mesa-arch-ramp',
    samples: MESA_ARCH_RAMP_SAMPLES,
    closed: false,
    halfWidth: 2.8,
    surface: 'dirt',
  },
  {
    id: 'circuit-loop',
    samples: CIRCUIT_LOOP_SAMPLES,
    closed: true,
    halfWidth: CIRCUIT_HALF_WIDTH,
    surface: 'track',
  },
  {
    id: 'circuit-pit',
    samples: CIRCUIT_PIT_SAMPLES,
    closed: false,
    halfWidth: CIRCUIT_PIT_HALF_WIDTH,
    surface: 'track',
  },
  {
    id: 'circuit-connector',
    samples: CIRCUIT_CONNECTOR_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'circuit-paddock-pass',
    samples: CIRCUIT_PADDOCK_PASS_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
];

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
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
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

const ALL_ROAD_SEGMENTS: Segment2D[] = ALL_ROAD_SPECS.flatMap(specToSegments);
const LAND_ROAD_SEGMENTS: Segment2D[] = ALL_ROAD_SEGMENTS.filter((s) => !s.isBridge && !s.isTunnel);

const ROAD_GRID_CELL = 24;
const ROAD_GRID_MIN = -480;
const ROAD_GRID_DIM = 40;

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

const LAND_ROAD_GRID = buildSegmentGrid(LAND_ROAD_SEGMENTS);
const ALL_ROAD_GRID = buildSegmentGrid(ALL_ROAD_SEGMENTS);

interface RoadGridHit {
  distance: number;
  closestX: number;
  closestZ: number;
  y: number;
  halfWidth: number;
  surface: SurfaceType;
  isBridge: boolean;
  isTunnel: boolean;
}

const TERRAIN_ROAD_SCRATCH: RoadGridHit = {
  distance: Infinity,
  closestX: 0,
  closestZ: 0,
  y: ROAD_BASE_Y,
  halfWidth: ROAD_HALF_WIDTH,
  surface: 'road',
  isBridge: false,
  isTunnel: false,
};

const PROXIMITY_ROAD_SCRATCH: RoadGridHit = {
  distance: Infinity,
  closestX: 0,
  closestZ: 0,
  y: ROAD_BASE_Y,
  halfWidth: ROAD_HALF_WIDTH,
  surface: 'road',
  isBridge: false,
  isTunnel: false,
};

function queryRoadGridInto(
  x: number,
  z: number,
  grid: SegmentSpatialGrid,
  out: RoadGridHit,
  referenceY?: number,
): void {
  let bestEdgeDist = Infinity;
  let bestDist = Infinity;
  let bestClosestX = x;
  let bestClosestZ = z;
  let bestY = ROAD_BASE_Y;
  let bestHalfWidth = ROAD_HALF_WIDTH;
  let bestSurface: SurfaceType = 'road';
  let bestIsBridge = false;
  let bestIsTunnel = false;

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

        // Ignore overhead bridge decks when the car is driving underneath on a lower road/terrain
        if (
          referenceY !== undefined &&
          s.isBridge &&
          segY > referenceY + 2.4 &&
          dist <= s.halfWidth + 1.0
        ) {
          continue;
        }

        const edgeDist = dist - s.halfWidth;
        const vertPenalty = referenceY !== undefined && Math.abs(segY - referenceY) > 3.0 ? 25 : 0;

        // Prioritize bridges/tunnels when overlapping a flat junction at edge, otherwise smallest edge clearance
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

  out.distance = bestDist;
  out.closestX = bestClosestX;
  out.closestZ = bestClosestZ;
  out.y = bestY;
  out.halfWidth = bestHalfWidth;
  out.surface = bestSurface;
  out.isBridge = bestIsBridge;
  out.isTunnel = bestIsTunnel;
}

/** Computes closest road/bridge proximity and surface metadata. */
export function getRoadProximity(x: number, z: number, referenceY?: number): RoadProximity {
  queryRoadGridInto(x, z, ALL_ROAD_GRID, PROXIMITY_ROAD_SCRATCH, referenceY);
  const best = PROXIMITY_ROAD_SCRATCH;
  const turnDist = Math.hypot(x - TURTLE_TURNAROUND.x, z - TURTLE_TURNAROUND.z);
  const useTurnaround =
    turnDist <= TURTLE_TURNAROUND.radius + 1.5 &&
    (referenceY === undefined || Math.abs(TURTLE_TURNAROUND.y - referenceY) <= 3.0) &&
    turnDist - TURTLE_TURNAROUND.radius < best.distance - best.halfWidth;
  const distance = useTurnaround ? turnDist : best.distance;
  const halfWidth = useTurnaround ? TURTLE_TURNAROUND.radius : best.halfWidth;
  const closestX = useTurnaround ? TURTLE_TURNAROUND.x : best.closestX;
  const closestZ = useTurnaround ? TURTLE_TURNAROUND.z : best.closestZ;
  const y = useTurnaround ? TURTLE_TURNAROUND.y + 0.025 : best.y;
  const surface = useTurnaround ? 'sand' : best.surface;
  const isBridge = useTurnaround ? false : best.isBridge;
  const isTunnel = useTurnaround ? false : best.isTunnel;
  const onRoad = distance <= halfWidth + CURB_WIDTH;
  const onBridge = isBridge && distance <= halfWidth + 0.35;

  return {
    distance,
    closestX,
    closestZ,
    y,
    halfWidth,
    surface,
    isBridge,
    isTunnel,
    onRoad,
    onBridge,
  };
}

function getCoastlineZ(x: number): number {
  return 244 + 10 * Math.sin(x * 0.025) + 5 * Math.cos(x * 0.048);
}

/** Returns 0..1 blend weight for sandy beach terrain in the Southern Coast region. */
export function getCoastalSandBlend(x: number, z: number): number {
  const latFade = 1 - smoothstep(155, 205, Math.abs(x));
  const northFade = smoothstep(172, 204, z);
  return latFade * northFade;
}

/** Returns 0..1 blend weight for the northern Pine Forest biome. */
export function getPineForestBlend(x: number, z: number): number {
  const xMask = smoothstep(-165, -125, x) * (1 - smoothstep(-38, -14, x));
  const zMask = (1 - smoothstep(-155, -125, z)) * smoothstep(-290, -255, z);
  return xMask * zMask;
}

/** Returns 0..1 blend weight for the northern Alpine Mountain & Tunnel biome. */
export function getMountainBlend(x: number, z: number): number {
  const xMask = smoothstep(-30, -8, x) * (1 - smoothstep(115, 145, x));
  const zMask = 1 - smoothstep(-190, -162, z);
  return xMask * zMask;
}

/** Returns 0..1 blend weight for the western Frost Peak snow biome. */
export function getSnowBlend(x: number, z: number): number {
  const xFade = 1 - smoothstep(-188, -148, x);
  const zFade = 1 - smoothstep(105, 148, Math.abs(z));
  return xFade * zFade;
}

/** Dune Desert biome (southeast): sand fades in from the coast/highway edge toward the dunes. */
export function getDesertBlend(x: number, z: number): number {
  const xFade = smoothstep(130, 162, x);
  const zFade = smoothstep(128, 160, z);
  // Keep the desert off the southern shoreline shallows (beach band stays coastal sand)
  const shoreFade = 1 - smoothstep(352, 400, z) * smoothstep(330, 380, x);
  return xFade * zFade * shoreFade;
}

/** Delta Village biome (southwest): green riverlands blending from snow plateau & coast. */
export function getDeltaBlend(x: number, z: number): number {
  const xFade = 1 - smoothstep(-132, -104, x);
  const zFade = smoothstep(148, 180, z);
  return xFade * zFade;
}

/** Canyon Mesa biome (far northwest): terraced rock blending from pine forest. */
export function getCanyonBlend(x: number, z: number): number {
  const xFade = 1 - smoothstep(-190, -158, x);
  const zFade = 1 - smoothstep(-158, -132, z);
  return xFade * zFade;
}

/** Skyline Circuit (northeast): racing paddock & track zone. */
export function getCircuitBlend(x: number, z: number): number {
  const xFade = smoothstep(134, 152, x);
  const zFade = 1 - smoothstep(-108, -88, z);
  return xFade * zFade;
}

/** Returns 0..1 blend weight for gravel runoff traps around Skyline Circuit corners. */
export function getCircuitGravelBlend(x: number, z: number): number {
  let maxW = 0;
  for (const trap of CIRCUIT_GRAVEL_TRAPS) {
    const d = Math.hypot(x - trap.x, z - trap.z);
    const w = 1 - smoothstep(trap.radius - 3.5, trap.radius + 2.5, d);
    if (w > maxW) maxW = w;
  }
  return maxW;
}

/** Underlying natural terrain height (riverbed, lake basin, southern sea, northern mountains, snow plateau, desert dunes, delta stream, canyon mesas). */
export function getTerrainHeight(x: number, z: number): number {
  const gentleRoll =
    Math.sin(x * 0.055) * Math.cos(z * 0.05) * 0.65 +
    Math.sin((x + z) * 0.032) * 0.45 +
    Math.cos((x - z) * 0.085) * 0.18;

  // Perimeter hills framing the expanded playable world (suppressed over open Southern Sea)
  const radial = Math.hypot(x, z);
  const seaHorizonSuppress = smoothstep(225, 258, z) * (1 - smoothstep(165, 215, Math.abs(x)));
  const hillFactor = smoothstep(PLAYABLE_RADIUS - 18, PLAYABLE_RADIUS + 40, radial);
  const hillNoise = 1 + 0.35 * Math.sin(x * 0.09) * Math.cos(z * 0.09);
  const hills = hillFactor * hillFactor * 16 * hillNoise * (1 - seaHorizonSuppress);

  // Dune Desert rolling dunes (southeast): broad sine dune ridges rising inland
  const desertBlend = getDesertBlend(x, z);
  const duneRidges =
    2.6 * Math.abs(Math.sin(x * 0.045 + Math.sin(z * 0.032) * 1.4)) +
    1.9 * Math.abs(Math.cos(z * 0.052 + Math.sin(x * 0.028) * 1.2));
  const desertHeight = desertBlend * (1.1 + duneRidges * 0.9);

  // Delta Village (southwest): low wetlands around a meandering west stream
  const deltaBlend = getDeltaBlend(x, z);
  const deltaHeight = deltaBlend * (0.35 + 0.5 * Math.sin(x * 0.03 + z * 0.021));

  // Canyon Mesa (northwest): three stepped plateaus rising away from the pine forest
  const canyonBlend = getCanyonBlend(x, z);
  const mesaBand =
    smoothstep(-185, -242, x) * 7.5 +
    smoothstep(-248, -298, x) * 7.0 +
    smoothstep(-304, -372, x) * 8.0;
  const canyonHeight = canyonBlend * mesaBand * (0.85 + 0.3 * Math.sin(z * 0.05 + x * 0.02));

  // Rocky lighthouse headland on the southeast coast
  const headlandDist = Math.hypot(
    (x - LIGHTHOUSE_HEADLAND.x) * 0.92,
    (z - LIGHTHOUSE_HEADLAND.z) * 0.85,
  );
  const headlandBoost = (1 - smoothstep(9, 27, headlandDist)) * 4.8;

  // Northern hill shoulders flanking the hill tunnel (boreSlotMask wider than terrain grid spacing so wall slopes never clip floor)
  const tunnelHillDist = Math.hypot(x * 0.78, (z - TUNNEL_Z) * 0.85);
  const boreSlotMask =
    (1 - smoothstep(7.4, 11.8, Math.abs(z - TUNNEL_Z))) * (1 - smoothstep(23.5, 33, Math.abs(x)));
  const tunnelHill = (1 - smoothstep(12, 36, tunnelHillDist)) * 16.5 * (1 - boreSlotMask);

  // Northern alpine mountain slope rising beneath the switchbacks and overlook
  const mtnXMask = smoothstep(-48, -12, x) * (1 - smoothstep(108, 145, x));
  const mtnZMask = (1 - smoothstep(-292, -186, z)) * smoothstep(-338, -292, z);
  const mountainSlope = mtnXMask * mtnZMask * 17.5 * (1 - boreSlotMask);

  // Windmill knoll overlooking Lakeside Village & Lake
  const windmillDist = Math.hypot(x - WINDMILL_POS.x, z - WINDMILL_POS.z);
  const windmillKnoll = (1 - smoothstep(6, 20, windmillDist)) * 2.8;

  // Western snowy highland plateau
  const snowBlend = getSnowBlend(x, z);
  const snowPlateau = snowBlend * (4.8 + 1.35 * Math.sin(x * 0.038) * Math.cos(z * 0.042));

  let height =
    Math.max(0.02, gentleRoll * 0.6 + 0.12) +
    hills +
    desertHeight +
    deltaHeight +
    canyonHeight +
    headlandBoost +
    tunnelHill +
    mountainSlope +
    windmillKnoll +
    snowPlateau;

  // Keep tunnel bore floor level at TUNNEL_FLOOR_Y - 0.1 so terrain triangles never block tunnel interior
  if (boreSlotMask > 0) {
    const boreFloor = TUNNEL_FLOOR_Y - 0.1;
    height = height * (1 - boreSlotMask) + boreFloor * boreSlotMask;
  }

  // Solid summit plateau supporting the Mountain Overlook monument inside the top switchback loop
  const overlookDist = Math.hypot(x - MOUNTAIN_OVERLOOK.x, z - MOUNTAIN_OVERLOOK.z);
  const overlookPlateau = 1 - smoothstep(15, 26, overlookDist);
  if (overlookPlateau > 0) {
    const plateauY = MOUNTAIN_OVERLOOK.y - ROAD_BASE_Y;
    height = height * (1 - overlookPlateau) + Math.max(height, plateauY) * overlookPlateau;
  }

  // Keep Skyline Circuit south pit paddock & grandstand pad level with the Pit Straight
  const paddockPad =
    smoothstep(186, 196, x) *
    (1 - smoothstep(304, 314, x)) *
    smoothstep(-114, -104, z) *
    (1 - smoothstep(-86, -78, z));
  if (paddockPad > 0) {
    height = height * (1 - paddockPad) + ROAD_BASE_Y * paddockPad;
  }

  // Grade terrain safely beneath road decks (0.16 m recess) while meeting the shoulder cleanly outside 0.6..3.6 m
  queryRoadGridInto(x, z, LAND_ROAD_GRID, TERRAIN_ROAD_SCRATCH);
  const edgeDist = Math.max(0, TERRAIN_ROAD_SCRATCH.distance - TERRAIN_ROAD_SCRATCH.halfWidth);
  const flatten = 1 - smoothstep(4.2, 16.0, edgeDist);
  const underRoadRecess = 0.16 * (1 - smoothstep(0.6, 3.6, edgeDist));
  const roadGroundY = Math.max(WATER_LEVEL - 0.25, TERRAIN_ROAD_SCRATCH.y - underRoadRecess);
  height = height * (1 - flatten) + roadGroundY * flatten;

  // Carve North-South meandering river channel (originating at northern foothills z ≈ -162)
  const riverNorthFade = smoothstep(-166, -148, z);
  const riverDx = Math.abs(x - getRiverCenterX(z));
  const riverHalfWidth = 9.5 + 1.5 * Math.sin(z * 0.07);
  const riverCarve =
    (1 - smoothstep(riverHalfWidth - 3.2, riverHalfWidth + 4.8, riverDx)) * riverNorthFade;

  // Carve scenic lake widening on the south-central stretch (kept inside Meadows loops)
  const lakeDist = Math.hypot(x * 1.05, (z - 40) * 0.85);
  const lakeCarve = 1 - smoothstep(8.5, 14.5, lakeDist);

  // Carve wide Eastern Lake basin east of Lakeside Village (shoreline around x ≈ 199)
  const easternLakeEllip = Math.hypot((x - 242) / 48, z / 66);
  const easternLakeCarve = 1 - smoothstep(0.68, 1.0, easternLakeEllip);

  // Carve meandering west stream through the Delta Village wetlands (x ≈ -200, z ∈ [150, 440])
  const deltaStreamCenterX = -196 + 14 * Math.sin(z * 0.026);
  const deltaStreamDx = Math.abs(x - deltaStreamCenterX);
  const deltaStreamHalf = 11 + 2.4 * Math.sin(z * 0.04);
  const deltaStreamCarve =
    (1 - smoothstep(deltaStreamHalf - 3.4, deltaStreamHalf + 5.2, deltaStreamDx)) *
    smoothstep(140, 168, z) *
    getDeltaBlend(x, z);

  // Carve dry canyon riverbed (no water) into the Canyon Mesa floor: handled by mesa bands above

  // Carve Southern Sea bay south of the sandy beach (preserving lighthouse headland, Turtle Crossing sandbar, turnaround & Turtle Island)
  const coastZ = getCoastlineZ(x);
  const seaLatMask = 1 - smoothstep(160, 212, Math.abs(x));
  const headlandProtect = 1 - Math.min(1, headlandBoost / 2.2);
  const sandbarT = Math.max(0, Math.min(1, (z - 224) / (TURTLE_TURNAROUND.z - 224)));
  const sandbarCenterX = 24 - 14 * sandbarT + 4.8 * Math.sin(sandbarT * Math.PI);
  const sandbarZone =
    (1 - smoothstep(2.8, 6.4, Math.abs(x - sandbarCenterX))) *
    smoothstep(220, 228, z) *
    (1 - smoothstep(TURTLE_TURNAROUND.z - 2, TURTLE_TURNAROUND.z + 8, z));
  const turnaroundZone =
    1 -
    smoothstep(
      TURTLE_TURNAROUND.radius - 1.5,
      TURTLE_TURNAROUND.radius + 4.5,
      Math.hypot(x - TURTLE_TURNAROUND.x, z - TURTLE_TURNAROUND.z),
    );
  const turtleBridgeApron =
    (1 - smoothstep(4.5, 9.5, Math.abs(x - TURTLE_ISLAND.x))) *
    smoothstep(TURTLE_TURNAROUND.z, TURTLE_TURNAROUND.z + 10, z) *
    (1 - smoothstep(TURTLE_ISLAND.z - 12, TURTLE_ISLAND.z, z));
  const turtleIslandZone =
    1 - smoothstep(14, 24, Math.hypot(x - TURTLE_ISLAND.x, z - TURTLE_ISLAND.z));
  const turtleProtect = Math.max(sandbarZone, turnaroundZone, turtleBridgeApron, turtleIslandZone);
  const seaCarve =
    smoothstep(coastZ - 12, coastZ + 14, z) * seaLatMask * headlandProtect * (1 - turtleProtect);

  // Carve Desert Oasis depression so its water pool sits naturally at WATER_LEVEL
  const oasisDist = Math.hypot(x - DESERT_LANDMARKS.oasis.x, z - DESERT_LANDMARKS.oasis.z);
  const oasisCarve =
    1 - smoothstep(DESERT_LANDMARKS.oasis.radius - 2, DESERT_LANDMARKS.oasis.radius + 5, oasisDist);

  // Southeast: the sea wraps the Dune Desert along a diagonal shoreline east of the bay
  const desertCoastZ = 300 + 0.3 * Math.max(0, Math.abs(x) - 212);
  const desertSeaCarve =
    smoothstep(desertCoastZ - 12, desertCoastZ + 16, z) * smoothstep(212, 262, x);

  // Southwest: the sea meets the Delta wetlands along the far-south shore west of the bay
  const southwestSeaCarve = smoothstep(370, 400, z) * (1 - smoothstep(-212, -150, x));

  // Keep solid terrain embankments underneath non-bridge ground roads beside lakes/rivers
  const rawWaterCarve = Math.max(
    riverCarve,
    lakeCarve,
    easternLakeCarve,
    deltaStreamCarve,
    seaCarve,
    oasisCarve,
    desertSeaCarve,
    southwestSeaCarve,
  );
  const waterCarve = rawWaterCarve * (1 - flatten);
  if (waterCarve > 0) {
    const bedHeight =
      seaCarve > 0.5
        ? -2.4
        : easternLakeCarve > 0.4
          ? -2.35
          : oasisCarve > 0.4
            ? WATER_LEVEL - 0.55
            : -2.25;
    height = height * (1 - waterCarve) + bedHeight * waterCarve;
  }
  if (turtleProtect > 0.01) {
    // Keep sandbar & turnaround terrain subtly below the sandbar road (-0.12m) so ruts and turnaround never get buried
    const sandbarBed = -0.14 + turtleIslandZone * 0.4;
    height = Math.min(height, sandbarBed * turtleProtect + height * (1 - turtleProtect));
    height = Math.max(
      height,
      (WATER_LEVEL + 0.34 + turtleIslandZone * 0.45) * turtleProtect + height * (1 - turtleProtect),
    );
  }

  return height;
}

/** Determines which named world region contains the given (x, z) coordinate. */
export function getRegionAt(x: number, z: number): RegionId {
  const road = getRoadProximity(x, z);
  if (
    (road.onRoad && road.surface === 'highway') ||
    (road.onBridge && road.halfWidth > ROAD_HALF_WIDTH + 1)
  ) {
    return 'highway';
  }
  if (Math.hypot(x, z) < 105) {
    return 'meadows';
  }
  if (z <= -105 && Math.abs(x) <= Math.abs(z)) {
    return x >= -26 && z < -155 ? 'mountains' : 'pine-forest';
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

/**
 * Extended region lookup including the three expansion biomes. Order matters: the new
 * regions are tested first inside their exclusive pockets (they overwrite the legacy
 * coarse fallbacks), then the legacy mapping decides the central world.
 */
export function getRegionAtExtended(x: number, z: number): RegionId {
  if (getDesertBlend(x, z) > 0.5) return 'desert';
  if (getDeltaBlend(x, z) > 0.5 && z > 150) return 'delta';
  if (getCanyonBlend(x, z) > 0.5 && z < -150) return 'canyon';
  if (getCircuitBlend(x, z) > 0.5) return 'circuit';
  return getRegionAt(x, z);
}

/** Driveable surface height (accounts for bridge decks, highway ramps, roads, sand, and snow). */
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
    // Keep exact analytical arch on central meadows bridge
    if (Math.abs(z) < 6 && x >= BRIDGE_START_X && x <= BRIDGE_END_X) {
      return { y: getBridgeDeckY(x), surface: 'bridge' };
    }
    return { y: road.y, surface: 'bridge' };
  }
  if (road.onRoad && !road.isBridge) {
    return { y: road.y, surface: road.surface };
  }

  const terrainY = getTerrainHeight(x, z);
  const offRoadDist = road.distance - (road.halfWidth + CURB_WIDTH);
  let surfaceY = terrainY;
  if (
    !road.isBridge &&
    !road.isTunnel &&
    offRoadDist > 0 &&
    offRoadDist < 3.8 &&
    terrainY >= WATER_LEVEL + 0.1 &&
    Math.abs(road.y - terrainY) < 1.2
  ) {
    const blend = smoothstep(0, 3.8, offRoadDist);
    surfaceY = road.y * (1 - blend) + terrainY * blend;
  }

  if (terrainY < WATER_LEVEL + 0.25) {
    return { y: Math.max(surfaceY, WATER_LEVEL - 0.15), surface: 'shore' };
  }
  if (getSnowBlend(x, z) > 0.42) {
    return { y: surfaceY, surface: 'snow' };
  }
  if (getDesertBlend(x, z) > 0.45) {
    return { y: surfaceY, surface: 'sand' };
  }
  if (getCoastalSandBlend(x, z) > 0.45 && terrainY < 2.35) {
    return { y: surfaceY, surface: 'sand' };
  }
  if (getCircuitGravelBlend(x, z) > 0.45) {
    return { y: surfaceY, surface: 'sand' };
  }
  return { y: surfaceY, surface: 'meadow' };
}
