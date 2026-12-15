import * as THREE from 'three';
import type { RegionId, RoadSample, RoadSplineSpec, SurfaceType } from '../types/world';

export const WORLD_SIZE = 720;
export const PLAYABLE_RADIUS = 310;
export const WATER_LEVEL = -0.65;
export const ROAD_HALF_WIDTH = 4.2;
export const HIGHWAY_HALF_WIDTH = 8.4;
export const CURB_WIDTH = 0.45;
export const ROAD_BASE_Y = 0.08;

export const BRIDGE_START_X = -20;
export const BRIDGE_END_X = 18;
export const BRIDGE_ARCH_START_X = BRIDGE_START_X + ROAD_HALF_WIDTH + CURB_WIDTH;
export const BRIDGE_ARCH_END_X = BRIDGE_END_X - ROAD_HALF_WIDTH - CURB_WIDTH;
export const BRIDGE_FLARE_LEN = 3.0;

const BRIDGE_PEAK_Y = 2.15;
const HIGHWAY_BRIDGE_PEAK_Y = 2.65;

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

function getHighwayBridgeArchY(x: number, startX: number, endX: number): number {
  if (x <= startX || x >= endX) return ROAD_BASE_Y;
  const u = (x - startX) / (endX - startX);
  const arch = Math.sin(u * Math.PI);
  return ROAD_BASE_Y + (HIGHWAY_BRIDGE_PEAK_Y - ROAD_BASE_Y) * arch ** 1.35;
}

export function buildClosedLoopSamples(
  controlPoints: [number, number][],
  segments: number,
): RoadSample[] {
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

export function buildOpenRoadSamples(
  controlPoints: [number, number][],
  segments: number,
): RoadSample[] {
  const vectors = controlPoints.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(vectors, false, 'centripetal', 0.5);
  const samples: RoadSample[] = [];

  for (let i = 0; i <= segments; i++) {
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
  const samples = buildClosedLoopSamples(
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
  );

  for (const s of samples) {
    // North river highway bridge (z ≈ -138)
    if (s.z < -120 && s.x >= -24 && s.x <= 26) {
      s.y = getHighwayBridgeArchY(s.x, -24, 26);
      s.isBridge = s.x >= -19 && s.x <= 21;
    }
    // South river highway bridge (z ≈ +140)
    else if (s.z > 120 && s.x >= -28 && s.x <= 22) {
      s.y = getHighwayBridgeArchY(s.x, -28, 22);
      s.isBridge = s.x >= -23 && s.x <= 17;
    }
  }

  return samples;
}

function findClosestSamplePoint(
  samples: readonly RoadSample[],
  targetX: number,
  targetZ: number,
): [number, number] {
  let bestDistSq = Infinity;
  let bestX = targetX;
  let bestZ = targetZ;
  for (const s of samples) {
    const dx = s.x - targetX;
    const dz = s.z - targetZ;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = s.x;
      bestZ = s.z;
    }
  }
  return [bestX, bestZ];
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
export const HIGHWAY_RING_SAMPLES: RoadSample[] = buildHighwayRingSamples();

function getHighwayOuterLanePoint(targetX: number, targetZ: number): [number, number] {
  const pt = findClosestSamplePoint(HIGHWAY_RING_SAMPLES, targetX, targetZ);
  let best = HIGHWAY_RING_SAMPLES[0];
  let bestD = Infinity;
  for (const s of HIGHWAY_RING_SAMPLES) {
    const d = (s.x - pt[0]) ** 2 + (s.z - pt[1]) ** 2;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  if (!best) return pt;
  return [best.x + -best.tz * -ROAD_HALF_WIDTH, best.z + best.tx * -ROAD_HALF_WIDTH];
}

export const EAST_CONNECTOR_SAMPLES: RoadSample[] = buildOpenRoadSamples(
  [
    [64, 0],
    [96, 0],
    [142, 0],
  ],
  26,
);

export const LAKE_CONNECTOR_SAMPLES: RoadSample[] = buildOpenRoadSamples(
  [
    [142 + HIGHWAY_HALF_WIDTH, 0],
    [159, 0],
    [168, 0],
  ],
  16,
);

export const WEST_CONNECTOR_SAMPLES: RoadSample[] = buildOpenRoadSamples(
  [
    [-64, 0],
    [-96, 0],
    [-142, 0],
    [-168, 0],
  ],
  36,
);

export function buildOpen3DRoadSamples(
  controlPoints: [number, number, number][],
  segments: number,
): RoadSample[] {
  const vectors = controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vectors, false, 'centripetal', 0.5);
  const samples: RoadSample[] = [];

  for (let i = 0; i <= segments; i++) {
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

export const TUNNEL_Z = -212;
export const TUNNEL_PORTAL_HALF_X = 24;
export const TUNNEL_FLOOR_Y = 1.65;
export const TUNNEL_CEILING_CLEARANCE = 5.4;

export const MOUNTAIN_JUNCTION_POINT: [number, number] = [60, -172];
const neMerge1 = getHighwayOuterLanePoint(28.0, -137.8);
const neMerge2 = getHighwayOuterLanePoint(38.0, -135.5);
export const NORTH_EAST_CONNECTOR_SAMPLES: RoadSample[] = buildOpenRoadSamples(
  [neMerge1, neMerge2, [53, -151], MOUNTAIN_JUNCTION_POINT],
  36,
);

export const PINE_JUNCTION_POINT: [number, number] = [-60, -172];
const nwMerge1 = getHighwayOuterLanePoint(-28.0, -137.8);
const nwMerge2 = getHighwayOuterLanePoint(-38.0, -135.5);
export const NORTH_WEST_CONNECTOR_SAMPLES: RoadSample[] = buildOpenRoadSamples(
  [nwMerge1, nwMerge2, [-53, -151], PINE_JUNCTION_POINT],
  36,
);

export const PINE_FOREST_LOOP_SAMPLES: RoadSample[] = buildClosedLoopSamples(
  [
    PINE_JUNCTION_POINT,
    [-102, -182],
    [-132, -214],
    [-108, -252],
    [-66, -246],
    [-44, TUNNEL_Z],
    [-48, -188],
  ],
  140,
);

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

export const MOUNTAIN_SWITCHBACK_SAMPLES: RoadSample[] = buildOpen3DRoadSamples(
  [
    [MOUNTAIN_JUNCTION_POINT[0], ROAD_BASE_Y, MOUNTAIN_JUNCTION_POINT[1]],
    [46, 0.85, -190],
    [44, TUNNEL_FLOOR_Y, TUNNEL_Z],
    [52, 2.7, -230],
    [74, 3.9, -238],
    [98, 5.2, -232],
    [112, 6.4, -242],
    [108, 7.6, -260],
    [84, 8.9, -266],
    [56, 10.4, -268],
    [32, 12.0, -280],
    [10, 13.8, -292],
    [-14, 15.4, -294],
    [-30, 16.5, -276],
    [-16, 16.5, -256],
    [6, 16.5, -262],
  ],
  220,
);

const mountainBridgeH1 = findClosestSamplePoint(HIGHWAY_RING_SAMPLES, 122.7, -72.7);
const mountainBridgeH2 = findClosestSamplePoint(HIGHWAY_RING_SAMPLES, 126.1, -66.0);

function buildMountainBridgeSamples(): RoadSample[] {
  const merge1 = getHighwayOuterLanePoint(mountainBridgeH1[0], mountainBridgeH1[1]);
  const merge2 = getHighwayOuterLanePoint(mountainBridgeH2[0], mountainBridgeH2[1]);
  const samples = buildOpen3DRoadSamples(
    [
      [6, 16.5, -262],
      [28, 16.5, -258],
      [58, 15.4, -240],
      [88, 13.2, -212],
      [112, 9.8, -178],
      [122, 5.8, -142],
      [125, 2.5, -114],
      [125.5, 0.65, -92],
      [merge1[0], ROAD_BASE_Y, merge1[1]],
      [merge2[0], ROAD_BASE_Y, merge2[1]],
    ],
    150,
  );

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!s) continue;
    s.isBridge = i >= 4 && i <= samples.length - 22;
  }
  return samples;
}

export const MOUNTAIN_BRIDGE_SAMPLES: RoadSample[] = buildMountainBridgeSamples();

function getCoastalBridgeArchY(x: number, startX: number, endX: number): number {
  if (x <= startX || x >= endX) return ROAD_BASE_Y;
  const u = (x - startX) / (endX - startX);
  const arch = Math.sin(u * Math.PI);
  return ROAD_BASE_Y + (2.05 - ROAD_BASE_Y) * arch ** 1.35;
}

export const COASTAL_JUNCTION_POINT: [number, number] = [60, 174];
const southMerge1 = getHighwayOuterLanePoint(30.0, 138.6);
const southMerge2 = getHighwayOuterLanePoint(42.0, 135.8);
export const SOUTH_CONNECTOR_SAMPLES: RoadSample[] = buildOpenRoadSamples(
  [southMerge1, southMerge2, [56, 152], COASTAL_JUNCTION_POINT],
  36,
);

export const LIGHTHOUSE_HEADLAND = { x: 84, z: 258 } as const;

function buildCoastalLoopSamples(): RoadSample[] {
  const samples = buildClosedLoopSamples(
    [
      [22, 174],
      COASTAL_JUNCTION_POINT,
      [98, 192],
      [82, 222],
      [24, 224],
      [-22, 224],
      [-78, 214],
      [-74, 182],
      [-22, 174],
    ],
    144,
  );

  for (const s of samples) {
    if (s.z < 192 && s.x >= -20 && s.x <= 20) {
      s.y = getCoastalBridgeArchY(s.x, -20, 20);
      s.isBridge = s.x >= -15 && s.x <= 15;
    } else if (s.z > 208 && s.x >= -20 && s.x <= 22) {
      s.y = getCoastalBridgeArchY(s.x, -20, 22);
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
  const samples = buildOpenRoadSamples(
    [
      [34, -50],
      [24, -62],
      [16, COVERED_BRIDGE_Z],
      [0, COVERED_BRIDGE_Z],
      [-18, COVERED_BRIDGE_Z],
      [-26, -61],
      [-36, -48],
    ],
    52,
  );
  for (const s of samples) {
    if (s.z < -58 && s.x >= -20 && s.x <= 18) {
      const u = (s.x - -20) / 38;
      const arch = Math.sin(u * Math.PI);
      s.y = ROAD_BASE_Y + (1.75 - ROAD_BASE_Y) * arch ** 1.35;
      s.isBridge = s.x >= COVERED_BRIDGE_MIN_X && s.x <= COVERED_BRIDGE_MAX_X;
    }
  }
  return samples;
}

export const COVERED_BRIDGE_SAMPLES: RoadSample[] = buildCoveredBridgeSamples();

export const WINDMILL_POS = { x: 186, z: -82 } as const;
export const WOODEN_PIER_END_X = 226;

export const LAKE_VILLAGE_LOOP_SAMPLES: RoadSample[] = buildClosedLoopSamples(
  [
    [168, 0],
    [169, -28],
    [176, -48],
    [190, -52],
    [197, -34],
    [195, -14],
    [194, 0],
    [194, 28],
    [186, 52],
    [172, 48],
    [168, 28],
  ],
  136,
);

export const LAKE_PLAZA_SAMPLES: RoadSample[] = buildOpenRoadSamples(
  [
    [168, 0],
    [194, 0],
  ],
  12,
);

function buildWoodenPierSamples(): RoadSample[] {
  const samples = buildOpenRoadSamples(
    [
      [193, 0],
      [202, 0],
      [WOODEN_PIER_END_X, 0],
    ],
    22,
  );
  for (const s of samples) {
    const u = Math.max(0, Math.min(1, (s.x - 193) / 9));
    const smoothU = u * u * (3 - 2 * u);
    s.y = ROAD_BASE_Y + (0.72 - ROAD_BASE_Y) * smoothU;
    s.isBridge = s.x >= 198;
  }
  return samples;
}

export const WOODEN_PIER_SAMPLES: RoadSample[] = buildWoodenPierSamples();

function buildClosed3DRoadSamples(
  controlPoints: [number, number, number][],
  segments: number,
): RoadSample[] {
  const vectors = controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vectors, true, 'centripetal', 0.5);
  const samples: RoadSample[] = [];

  for (let i = 0; i < segments; i++) {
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

export const SNOWMAN_PLAZA = { x: -232, z: 16 } as const;
export const SNOW_CABIN_POS = { x: -206, z: -22 } as const;

export const SNOW_LOOP_SAMPLES: RoadSample[] = buildClosed3DRoadSamples(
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
);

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
const ROAD_GRID_MIN = -360;
const ROAD_GRID_DIM = 30;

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
        const vertPenalty = referenceY !== undefined && Math.abs(segY - referenceY) > 3.0 ? 2.5 : 0;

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

/** Underlying natural terrain height (riverbed, lake basin, southern sea, northern mountains, snow plateau). */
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

  // Rocky lighthouse headland on the southeast coast
  const headlandDist = Math.hypot(
    (x - LIGHTHOUSE_HEADLAND.x) * 0.92,
    (z - LIGHTHOUSE_HEADLAND.z) * 0.85,
  );
  const headlandBoost = (1 - smoothstep(9, 27, headlandDist)) * 4.8;

  // Northern hill shoulders flanking the hill tunnel (with clean open bore slot along TUNNEL_Z)
  const tunnelHillDist = Math.hypot(x * 0.78, (z - TUNNEL_Z) * 0.85);
  const boreSlotMask =
    (1 - smoothstep(5.3, 9.8, Math.abs(z - TUNNEL_Z))) * (1 - smoothstep(23.5, 33, Math.abs(x)));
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

  // Flatten/grade terrain below land roads (skipping bridges and tunnels)
  const landRoad = queryRoadGrid(x, z, LAND_ROAD_GRID);
  const edgeDist = Math.max(0, landRoad.distance - landRoad.halfWidth);
  const flatten = 1 - smoothstep(3.2, 8.5, edgeDist);
  const roadGroundY = Math.max(0, landRoad.y - ROAD_BASE_Y);
  height = height * (1 - flatten) + roadGroundY * flatten;

  // Carve North-South meandering river channel (originating at northern foothills z ≈ -162)
  const riverNorthFade = smoothstep(-166, -148, z);
  const riverDx = Math.abs(x - getRiverCenterX(z));
  const riverHalfWidth = 9.5 + 1.5 * Math.sin(z * 0.07);
  const riverCarve =
    (1 - smoothstep(riverHalfWidth - 3.2, riverHalfWidth + 4.8, riverDx)) * riverNorthFade;

  // Carve scenic lake widening on the south-central stretch
  const lakeDist = Math.hypot((x + 1.5) * 0.9, z - 40);
  const lakeCarve = 1 - smoothstep(11, 21, lakeDist);

  // Carve wide Eastern Lake basin east of Lakeside Village (shoreline around x ≈ 198)
  const easternLakeEllip = Math.hypot((x - 242) / 48, z / 66);
  const easternLakeCarve = 1 - smoothstep(0.68, 1.0, easternLakeEllip);

  // Carve Southern Sea south of the sandy beach (preserving the rocky lighthouse headland)
  const coastZ = getCoastlineZ(x);
  const seaLatMask = 1 - smoothstep(160, 212, Math.abs(x));
  const headlandProtect = 1 - Math.min(1, headlandBoost / 2.2);
  const seaCarve = smoothstep(coastZ - 12, coastZ + 14, z) * seaLatMask * headlandProtect;

  const waterCarve = Math.max(riverCarve, lakeCarve, easternLakeCarve, seaCarve);
  if (waterCarve > 0) {
    const bedHeight = seaCarve > 0.5 ? -2.4 : easternLakeCarve > 0.4 ? -2.35 : -2.25;
    height = height * (1 - waterCarve) + bedHeight * waterCarve;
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
  if (terrainY < WATER_LEVEL + 0.25) {
    return { y: Math.max(terrainY, WATER_LEVEL - 0.15), surface: 'shore' };
  }
  if (getSnowBlend(x, z) > 0.42) {
    return { y: terrainY, surface: 'snow' };
  }
  if (getCoastalSandBlend(x, z) > 0.45 && terrainY < 2.35) {
    return { y: terrainY, surface: 'sand' };
  }
  return { y: terrainY, surface: 'meadow' };
}
