import * as THREE from 'three';
import type { RegionId, RoadSample, RoadSplineSpec, SurfaceType } from '../types/world';

export const WORLD_SIZE = 960;
export const PLAYABLE_RADIUS = 440;
export const WATER_LEVEL = -0.65;
export const ROAD_HALF_WIDTH = 4.2;
export const HIGHWAY_4L_HALF_WIDTH = 7.8;
export const COLOSSAL_HILL_HALF_WIDTH = HIGHWAY_4L_HALF_WIDTH;
export const CIRCUIT_HALF_WIDTH = 6.5;

/** Smoothly tapers the 4-Lane Expressway south approach from 7.8 m down to 2-lane Desert Entry width (4.2 m). */
export function getHighway4LHalfWidth(z: number): number {
  const taper = smoothstep(202, 240, z);
  return HIGHWAY_4L_HALF_WIDTH + (ROAD_HALF_WIDTH - HIGHWAY_4L_HALF_WIDTH) * taper;
}

/** Smoothly tapers Colossal Hill Road from 4-lane highway width (7.8 m) down to 2-lane Canyon Loop width (4.2 m) approaching (-288, -306). */
export function getColossalHillHalfWidth(x: number): number {
  const taper = 1 - smoothstep(-286, -232, x);
  return COLOSSAL_HILL_HALF_WIDTH + (ROAD_HALF_WIDTH - COLOSSAL_HILL_HALF_WIDTH) * taper;
}
export const CIRCUIT_PIT_HALF_WIDTH = 3.2;
export const CURB_WIDTH = 0.45;
export const ROAD_BASE_Y = 0.08;
export const CIRCUIT_START_LINE = { x: 252, z: -118 } as const;

export const COVERED_BRIDGE_Z = -64;
export const COVERED_BRIDGE_MIN_X = -17;
export const COVERED_BRIDGE_MAX_X = 15;

const SOUTH_BRIDGE_ARCH_START_X = -16;
const SOUTH_BRIDGE_ARCH_END_X = 18;
const BRIDGE_PEAK_Y = 2.15;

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
  return ROAD_BASE_Y + (peakY - ROAD_BASE_Y) * arch ** 1.65;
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

function buildMeadowsLoopSamples(): RoadSample[] {
  const samples = buildRoadSamples(
    [
      [64, 0],
      [59.13, -24.49],
      [45.25, -45.25],
      [33, -57.2],
      [22, -63.4],
      [15, COVERED_BRIDGE_Z],
      [8, COVERED_BRIDGE_Z],
      [0, COVERED_BRIDGE_Z],
      [-8, COVERED_BRIDGE_Z],
      [-17, COVERED_BRIDGE_Z],
      [-24, -63.4],
      [-35, -57.2],
      [-45.25, -45.25],
      [-59.13, -24.49],
      [-64, 0],
      [-59.13, 24.49],
      [-45.25, 45.25],
      [-24.49, 59.13],
      [0, 64],
      [24.49, 59.13],
      [45.25, 45.25],
      [59.13, 24.49],
    ],
    192,
    true,
  );

  for (const s of samples) {
    if (s.z < 0) {
      if (s.x >= COVERED_BRIDGE_MIN_X && s.x <= COVERED_BRIDGE_MAX_X) {
        s.y = 1.75;
        s.z = COVERED_BRIDGE_Z;
        s.tx = -1;
        s.tz = 0;
        s.isBridge = true;
      } else if (s.x >= -33 && s.x < COVERED_BRIDGE_MIN_X) {
        const u = smoothstep(-33, COVERED_BRIDGE_MIN_X, s.x);
        s.y = ROAD_BASE_Y + (1.75 - ROAD_BASE_Y) * u;
        s.isBridge = s.x >= -21;
      } else if (s.x > COVERED_BRIDGE_MAX_X && s.x <= 31) {
        const u = 1 - smoothstep(COVERED_BRIDGE_MAX_X, 31, s.x);
        s.y = ROAD_BASE_Y + (1.75 - ROAD_BASE_Y) * u;
        s.isBridge = s.x <= 19;
      }
    } else if (s.z > 30 && s.x >= SOUTH_BRIDGE_ARCH_START_X && s.x <= SOUTH_BRIDGE_ARCH_END_X) {
      s.y = getArchDeckY(s.x, SOUTH_BRIDGE_ARCH_START_X, SOUTH_BRIDGE_ARCH_END_X, BRIDGE_PEAK_Y);
      s.isBridge = s.x >= -12.5 && s.x <= 14.5;
    }
  }

  return samples;
}

/** Single full-circle Sunny Meadows loop crossing the river via the northern Covered Bridge and southern Arch Bridge. */
export const MEADOWS_LOOP_SAMPLES: RoadSample[] = buildMeadowsLoopSamples();

export const EAST_CONNECTOR_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [64, 0],
    [88, 0],
    [110, 0],
  ],
  26,
  false,
);

export const EAST_LAKE_CONNECTOR_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [110, 0],
    [124, 0],
    [137, 0],
  ],
  18,
  false,
);

export const WEST_CONNECTOR_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-64, 0],
    [-96, 0],
    [-142, 0],
    [-160, 0],
  ],
  34,
  false,
);

export const SNOW_MEADOWS_ROUNDABOUT = {
  x: -172,
  z: 0,
  radius: 12,
  halfWidth: ROAD_HALF_WIDTH,
} as const;

export const SNOW_MEADOWS_ROUNDABOUT_SAMPLES: RoadSample[] = (() => {
  const { x: cx, z: cz, radius } = SNOW_MEADOWS_ROUNDABOUT;
  const count = 64;
  const samples: RoadSample[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    samples.push({
      x: cx + Math.cos(a) * radius,
      z: cz + Math.sin(a) * radius,
      y: ROAD_BASE_Y,
      tx: -Math.sin(a),
      tz: Math.cos(a),
      isBridge: false,
    });
  }
  return samples;
})();

export const STADIUM_ANCHOR = { x: -126, y: ROAD_BASE_Y, z: -34 } as const;

export const STADIUM_DRIVEWAY_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-145, 0],
    [-142, -5.5],
    [-136, -9.2],
    [-126, -9.8],
    [-116, -9.2],
    [-110, -5.5],
    [-107, 0],
  ],
  44,
  false,
);

export const BANK_ANCHOR = { x: -124, y: ROAD_BASE_Y, z: 26 } as const;

export const BANK_DRIVEWAY_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-143, 0],
    [-140, 5.8],
    [-134, 9.6],
    [-124, 10.2],
    [-114, 9.6],
    [-108, 5.8],
    [-105, 0],
  ],
  44,
  false,
);

export const TUNNEL_Z = -212;
export const TUNNEL_PORTAL_HALF_X = 24;
export const TUNNEL_FLOOR_Y = 1.65;
export const TUNNEL_CEILING_CLEARANCE = 5.4;
export const TUNNEL_PORTAL_HEIGHT = 7.8;
export const TUNNEL_VAULT_RADIUS = 4.75;
export const TUNNEL_VAULT_BASE_OFFSET = 0.75;
export const TUNNEL_CAP_HALF_X = TUNNEL_PORTAL_HALF_X - 0.4;
export const TUNNEL_CAP_HALF_Z = 13;

export const PINE_FOREST_ROAD_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-TUNNEL_PORTAL_HALF_X, TUNNEL_FLOOR_Y, TUNNEL_Z],
    [-32, 1.15, TUNNEL_Z],
    [-44, ROAD_BASE_Y, -213],
    [-72, ROAD_BASE_Y, -230],
    [-102, 0.16, -250],
    [-124, 0.35, -254],
    [-142, 0.6, -236],
    [-158, 0.9, -206],
    [-174, 1.35, -170],
    [-186, 2.2, -126],
    [-196, 3.22, -82],
    [-204, 3.68, -62],
    [-212, 3.68, -50],
  ],
  180,
  false,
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

export const HILL_TUNNEL_SAMPLES: RoadSample[] = buildStraightTunnelSamples(
  -TUNNEL_PORTAL_HALF_X - 0.5,
  TUNNEL_PORTAL_HALF_X + 0.5,
  24,
  TUNNEL_FLOOR_Y,
  TUNNEL_FLOOR_Y,
);

export const MOUNTAIN_OVERLOOK = { x: -16, y: 16.5, z: -272 } as const;

export const MOUNTAIN_SWITCHBACK_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [TUNNEL_PORTAL_HALF_X, TUNNEL_FLOOR_Y, TUNNEL_Z],
    [32, TUNNEL_FLOOR_Y, TUNNEL_Z],
    [43, 1.95, -217],
    [54, 2.75, -229],
    [74, 3.9, -238],
    [98, 5.1, -235],
    [115, 6.2, -246],
    [117, 7.2, -260],
    [107, 8.1, -270],
    [88, 8.9, -273],
    [56, 10.4, -274],
    [32, 12.0, -286],
    [10, 13.8, -296],
    [-16, 15.5, -298],
    [-38, 16.4, -286],
    [-43, 16.5, -268],
    [-30, 16.5, -257],
    [-12, 16.5, -262],
    [6, 16.5, -262],
  ],
  236,
  false,
);

function buildMountainBridgeSamples(): RoadSample[] {
  const samples = buildRoadSamples(
    [
      [6, 16.5, -262],
      [24, 16.5, -262],
      [48, 15.6, -246],
      [78, 13.6, -220],
      [112, 9.8, -178],
      [122, 5.4, -142],
      [124.5, 1.9, -118],
      [121.0, 0.42, -100],
      [112.0, ROAD_BASE_Y, -87],
      [101.0, ROAD_BASE_Y, -84],
      [93.4, ROAD_BASE_Y, -84],
    ],
    140,
    false,
  );

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!s) continue;
    if (s.z > -98 || s.y < ROAD_BASE_Y) {
      s.y = Math.max(ROAD_BASE_Y, s.z > -92 ? ROAD_BASE_Y : s.y);
    }
    s.isBridge = i >= 3 && s.y > ROAD_BASE_Y + 0.4;
  }
  return samples;
}

export const MOUNTAIN_BRIDGE_SAMPLES: RoadSample[] = buildMountainBridgeSamples();

function buildColossalHillRoadSamples(): RoadSample[] {
  const samples = buildRoadSamples(
    [
      [154, 0.08, -252],
      [153, 0.14, -269],
      [143, 0.55, -285],
      [124, 1.65, -298],
      [96, 3.25, -301],
      [68, 5.0, -300],
      [56, 5.9, -305],
      [51, 6.9, -317],
      [56, 7.9, -329],
      [68, 8.9, -334],
      [94, 10.7, -334],
      [120, 12.6, -335],
      [132, 13.7, -340],
      [137, 14.8, -352],
      [132, 15.9, -364],
      [120, 16.7, -369],
      [92, 17.5, -364],
      [68, 18.4, -359],
      [48, 20.0, -366],
      [34, 21.8, -381],
      [4, 24.4, -402],
      [-36, 24.8, -398],
      [-61, 23.0, -377],
      [-62, 21.4, -353],
      [-69, 20.3, -339],
      [-87, 19.5, -334],
      [-108, 18.8, -345],
      [-132, 18.2, -350],
      [-164, 17.4, -341],
      [-196, 16.2, -332],
      [-228, 15.0, -322],
      [-260, 14.2, -314],
      [-288, 13.8, -306],
    ],
    400,
    false,
  );
  for (const s of samples) {
    s.isBridge = s.x <= -144 && s.x >= -184 && s.z <= -328;
  }
  return samples;
}

/** Wide 4-lane alpine drift highway climbing from the North Expressway across the Colossal Northern Hill + Wooden Truss Bridge to Canyon Mesa. */
export const COLOSSAL_HILL_ROAD_SAMPLES: RoadSample[] = buildColossalHillRoadSamples();

export const SNOW_TUNNEL_X = -344;
export const SNOW_TUNNEL_FLOOR_Y = 25.5;
export const SNOW_TUNNEL_START_Z = -148;
export const SNOW_TUNNEL_END_Z = -90;
export const SNOW_TUNNEL_VAULT_RADIUS = 4.75;

function buildSnowTunnelSamples(segments: number): RoadSample[] {
  const samples: RoadSample[] = [];
  const startZ = SNOW_TUNNEL_START_Z - 0.5;
  const endZ = SNOW_TUNNEL_END_Z + 0.5;
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    samples.push({
      x: SNOW_TUNNEL_X,
      y: SNOW_TUNNEL_FLOOR_Y,
      z: startZ + (endZ - startZ) * u,
      tx: 0,
      tz: 1,
      isBridge: false,
    });
  }
  return samples;
}

export const SNOW_TUNNEL_SAMPLES: RoadSample[] = buildSnowTunnelSamples(28);

function buildSnowCoastBridgeSamples(): RoadSample[] {
  const samples = buildRoadSamples(
    [
      [-312, 14.7, -236],
      [-322, 15.2, -222],
      [-330, 18.4, -198],
      [-340, 22.8, -170],
      [SNOW_TUNNEL_X, SNOW_TUNNEL_FLOOR_Y, SNOW_TUNNEL_START_Z],
      [SNOW_TUNNEL_X, SNOW_TUNNEL_FLOOR_Y, -119],
      [SNOW_TUNNEL_X, SNOW_TUNNEL_FLOOR_Y, SNOW_TUNNEL_END_Z],
      [-344, 25.4, -74],
      [-358, 24.4, -44],
      [-388, 21.8, 10],
      [-388, 17.8, 72],
      [-358, 12.6, 124],
      [-312, 7.8, 148],
      [-266, 5.8, 152],
      [-232, 3.4, 162],
      [-190, 1.2, 168],
      [-136, ROAD_BASE_Y, 174],
      [-104, ROAD_BASE_Y, 174],
      [-88, ROAD_BASE_Y, 184],
      [-83.5, ROAD_BASE_Y, 196],
    ],
    320,
    false,
  );
  for (const s of samples) {
    if (s.x < -335 && s.z >= SNOW_TUNNEL_START_Z && s.z <= SNOW_TUNNEL_END_Z) {
      s.x = SNOW_TUNNEL_X;
      s.y = SNOW_TUNNEL_FLOOR_Y;
      s.tx = 0;
      s.tz = 1;
      s.isBridge = false;
    } else if (s.x < -330 && s.z > SNOW_TUNNEL_END_Z && s.z <= 28) {
      s.isBridge = true;
    } else if (s.x >= -303 && s.x <= -248 && s.z >= 136 && s.z <= 164 && s.y > 3.6) {
      s.isBridge = true;
    }
  }
  return samples;
}

/** Canyon Mesa → Snow Mountain Tunnel → Landwasser Multi-Arch Snow Viaduct → Coastal Loop. */
export const SNOW_COAST_BRIDGE_SAMPLES: RoadSample[] = buildSnowCoastBridgeSamples();

export const SNOW_INTERCHANGE_RAMP_HALF_WIDTH = 3.2;
export const SNOW_INTERCHANGE_GORE_FILLET_RADIUS = 2.0;

/** Frost Peak direct slip ramp (SW quadrant): Snow Coast Bridge (West) → Delta Snow Link (South). */
export const SNOW_INTERCHANGE_SW_RAMP_SAMPLES: RoadSample[] = (() => {
  const samples = buildRoadSamples(
    [
      [-324.8, 8.87, 143.7],
      [-314.7, 8.01, 147.2],
      [-306.5, 7.45, 149.3],
      [-300.5, 7.15, 151.3],
      [-295.4, 6.84, 154.8],
      [-290.6, 5.95, 160.8],
      [-286.6, 3.75, 169.2],
      [-283.6, 1.48, 178.5],
      [-281.0, 0.42, 187.2],
      [-278.4, 0.19, 194.5],
      [-276.8, 0.15, 201.5],
      [-277.3, 0.13, 208.5],
      [-278.5, 0.11, 217.9],
    ],
    108,
    false,
  );
  for (const s of samples) {
    s.isBridge = s.y > 0.72 && s.x > -303;
  }
  return samples;
})();

/** Frost Peak direct slip ramp (NE quadrant): Delta Snow Link (North) → Snow Coast Bridge (East). */
export const SNOW_INTERCHANGE_NE_RAMP_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-239.1, 2.96, 89.9],
    [-243.7, 2.61, 98.5],
    [-245.5, 2.22, 108.0],
    [-243.2, 2.22, 118.8],
    [-236.5, 2.32, 131.5],
    [-226.5, 2.36, 144.2],
    [-214.5, 2.38, 156.2],
    [-204.5, 1.85, 164.2],
    [-197.5, 1.50, 167.0],
    [-192.5, 1.30, 167.7],
  ],
  96,
  false,
);

export const SNOW_BRIDGE_INTERCHANGE_RAMPS: readonly RoadSample[][] = [
  SNOW_INTERCHANGE_SW_RAMP_SAMPLES,
  SNOW_INTERCHANGE_NE_RAMP_SAMPLES,
];

const SOUTH_COASTAL_CORRIDOR: readonly RoadSample[] = buildRoadSamples(
  [
    [36, 52.92],
    [45, 88],
    [57, 134],
    [69, 159],
    [84, 182],
    [94, 198],
    [95, 211],
    [83, 221],
    [62, 223],
    [24, 224],
    [-22, 224],
    [-44, 221],
    [-64.2, 216.8],
  ],
  148,
  false,
);

const SOUTH_COASTAL_SEAM_INDEX = (() => {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < SOUTH_COASTAL_CORRIDOR.length; i++) {
    const s = SOUTH_COASTAL_CORRIDOR[i];
    if (!s) continue;
    const d = Math.abs(s.z - 182);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
})();

export const SOUTH_CONNECTOR_SAMPLES: RoadSample[] = SOUTH_COASTAL_CORRIDOR.slice(
  0,
  SOUTH_COASTAL_SEAM_INDEX + 1,
).map((s) => ({ ...s }));

export const LIGHTHOUSE_HEADLAND = { x: 84, z: 258 } as const;

function buildCoastalLoopSamples(): RoadSample[] {
  const samples = SOUTH_COASTAL_CORRIDOR.slice(SOUTH_COASTAL_SEAM_INDEX).map((s) => ({ ...s }));

  for (const s of samples) {
    if (s.z > 208 && s.x >= -20 && s.x <= 22) {
      s.y = getArchDeckY(s.x, -20, 22, 2.05);
      s.isBridge = s.x >= -15 && s.x <= 17;
    }
  }

  return samples;
}

export const COASTAL_LOOP_SAMPLES: RoadSample[] = buildCoastalLoopSamples();

export const COASTAL_ROUNDABOUT = {
  x: -82,
  z: 214,
  radius: 18,
  halfWidth: 4.8,
} as const;

/** 4-way roundabout connecting Frost Peak bridge (N), Coastal Road (E), Ocean Bridge (S), and Delta Entry (W). */
export const COASTAL_ROUNDABOUT_SAMPLES: RoadSample[] = (() => {
  const { x: cx, z: cz, radius } = COASTAL_ROUNDABOUT;
  const count = 84;
  const samples: RoadSample[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    samples.push({
      x: cx + Math.cos(a) * radius,
      z: cz + Math.sin(a) * radius,
      y: ROAD_BASE_Y,
      tx: -Math.sin(a),
      tz: Math.cos(a),
      isBridge: false,
    });
  }
  return samples;
})();

export const WINDMILL_POS = { x: 150, z: 52 } as const;
export const LAKESHORE_STREET_HALF_WIDTH = 3.5;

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
  pyramid: { x: 330, z: 224, baseY: 4.1, height: 24, halfBase: 20 } as const,
  oasis: { x: 292, z: 254, radius: 12 } as const,
  duneCamp: { x: 224, z: 186 } as const,
  ferryPier: { x: 254, z: 324.2, length: 20, headingDeg: 90 } as const,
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

/** Canyon Mesa landmark anchors (mining outpost). */
export const CANYON_LANDMARKS = {
  outpost: { x: -276, z: -246 } as const,
} as const;

/** Redesigned 1.5x expanded Lakeshore Lake perimeter loop with broad smooth SW bridge curve. */
export const LAKEFRONT_LOOP_SAMPLES: RoadSample[] = (() => {
  const samples = buildRoadSamples(
    [
      [136, 0],
      [138, -30],
      [150, -58],
      [174, -71],
      [206, -68],
      [234, -64],
      [252, -52],
      [252, -24],
      [250, 0],
      [242, 14],
      [218, 19],
      [196, 24],
      [178, 26],
      [160, 24],
      [145, 15],
    ],
    200,
    true,
  );
  for (const s of samples) {
    if (s.z > 14 && s.x >= 158 && s.x <= 198) {
      s.y = getArchDeckY(s.x, 158, 198, 1.65);
      s.isBridge = s.x >= 163 && s.x <= 193;
    }
  }
  return samples;
})();

/** Lakefront-to-Central 4-Way intersection avenue curving east onto z = 28. */
export const LAKESHORE_LAKE_AVENUE_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [242, 14],
    [256, 21.5],
    [270, 27.2],
    [278, 28],
    [284, 28],
  ],
  28,
  false,
);

/** Main North-South boulevard from the Central 4-Way intersection north along the residential grid, curving west to the lakefront. */
export const LAKESHORE_NS_BOULEVARD_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [284, 28],
    [284, 0],
    [284, -22],
    [284, -44],
    [280.5, -59],
    [269, -66],
    [256.5, -60],
    [252, -52],
  ],
  68,
  false,
);

/** Main East-West boulevard from the Central 4-Way intersection east through the residential city. */
export const LAKESHORE_EW_BOULEVARD_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [284, 28],
    [350, 28],
    [406, 28],
  ],
  52,
  false,
);

/** Main South boulevard curving gracefully through the western desert dunes to join Desert Roundabout. */
export const LAKESHORE_SOUTH_BOULEVARD_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [284, 28],
    [284, 48],
    [284, 72],
    [284, 92],
    [280, 134],
    [264, 176],
    [246, 206],
    [226, 226],
    [215, 242],
    [214, 253],
  ],
  104,
  false,
);

/** East outer residential loop framing the NE and SE blocks. */
export const LAKESHORE_NE_LOOP_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [284, -44],
    [350, -44],
    [390, -44],
    [404, -32],
    [406, -10],
    [406, 28],
    [406, 70],
    [398, 88],
    [382, 92],
    [350, 92],
    [298, 92],
    [284, 86],
  ],
  140,
  false,
);

/** Middle North-South neighborhood street spanning NE and SE residential blocks. */
export const LAKESHORE_MID_NS_STREET_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [350, -44],
    [350, -8],
    [350, 28],
    [350, 62],
    [350, 92],
  ],
  56,
  false,
);

/** Southwest coastal waterfront loop south of the Lake Bridge meeting South Blvd at a T-junction. */
export const LAKESHORE_SW_COASTAL_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [204, 21],
    [198, 38],
    [186, 56],
    [184, 72],
    [194, 85],
    [224, 85],
    [256, 76],
    [272, 66],
    [284, 62],
  ],
  76,
  false,
);

/** Cross street bisecting the SW waterfront peninsula. */
export const LAKESHORE_SW_CROSS_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [224, 18],
    [224, 51],
    [224, 85],
  ],
  28,
  false,
);

/** Driveable wooden main lake pier jutting from the NW sandy shore into the expanded lake. */
export const LAKE_PIER_SAMPLES: RoadSample[] = (() => {
  const samples = buildRoadSamples(
    [
      [138, -28],
      [144, -28],
      [152, -28],
      [164, -28],
    ],
    18,
    false,
  );
  for (const s of samples) {
    const smoothU = smoothstep(142.8, 150.5, s.x);
    s.y = ROAD_BASE_Y + (0.68 - ROAD_BASE_Y) * smoothU;
    s.isBridge = s.x >= 142.8;
  }
  return samples;
})();

export const SNOWMAN_PLAZA = { x: -232, z: 16 } as const;
export const SNOW_CABIN_POS = { x: -206, z: -22 } as const;
export const YETI_CAVE_POS = { x: -420, z: -32 } as const;

export const SNOW_LOOP_SAMPLES: RoadSample[] = (() => {
  const curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-234, 4.45, -90),
      new THREE.Vector3(-223.5, 4.48, -63.5),
      new THREE.Vector3(-212, 3.68, -50),
      new THREE.Vector3(-195, 2.15, -36.5),
      new THREE.Vector3(-179.5, 0.58, -24.8),
      new THREE.Vector3(-172, ROAD_BASE_Y, -12),
    ],
    false,
    'catmullrom',
    0.5,
  );
  const raw = buildRoadSamples(
    curve.getPoints(120).map((p) => [p.x, p.y, p.z] as const),
    120,
    false,
  );
  const samples = raw.filter((s) => s.x > -223.4);
  for (const s of samples) {
    s.y = Math.max(ROAD_BASE_Y, s.y);
  }
  const firstSample = samples[0];
  samples.unshift({
    x: -223.5,
    y: 4.48,
    z: -63.5,
    tx: firstSample ? firstSample.tx : 0.49,
    tz: firstSample ? firstSample.tz : 0.87,
    isBridge: false,
  });
  return samples;
})();

// ---- Skyline City road grid & connectors (x in [-146, -52], z in [90, 154]) ----

export const CITY_STREET_HALF_WIDTH = 3.6;
export const CITY_AVENUE_HALF_WIDTH = 3.8;

function buildStraightRoadSamples(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  segments: number,
): RoadSample[] {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz) || 1;
  const tx = dx / len;
  const tz = dz / len;
  const samples: RoadSample[] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    samples.push({
      x: x0 + dx * u,
      z: z0 + dz * u,
      y: ROAD_BASE_Y,
      tx,
      tz,
      isBridge: false,
    });
  }
  return samples;
}

export const CITY_WEST_AVE_SAMPLES: RoadSample[] = buildStraightRoadSamples(-146, 90, -146, 154, 24);
export const CITY_CENTRAL_BLVD_SAMPLES: RoadSample[] = buildStraightRoadSamples(-116, 90, -116, 174, 32);
export const CITY_EAST_AVE_SAMPLES: RoadSample[] = buildStraightRoadSamples(-82, 90, -82, 154, 24);
export const CITY_OUTER_EAST_SAMPLES: RoadSample[] = buildStraightRoadSamples(-52, 90, -52, 154, 24);
export const CITY_NORTH_ST_SAMPLES: RoadSample[] = buildStraightRoadSamples(-146, 90, -52, 90, 32);
export const CITY_MID_ST_SAMPLES: RoadSample[] = buildStraightRoadSamples(-146, 122, -52, 122, 32);
export const CITY_SOUTH_ST_SAMPLES: RoadSample[] = buildStraightRoadSamples(-146, 154, -52, 154, 32);

export const CITY_SOUTH_LINK_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-82, 154],
    [-84, 163],
    [-89, 172],
    [-95, 179.5],
  ],
  24,
  false,
);

export const CITY_MEADOWS_CONNECTOR_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-82, 90],
    [-77, 75],
    [-68, 58],
    [-59, 44],
    [-52.8, 35.4],
  ],
  40,
  false,
);

export const CITY_MUSEUM_ANCHOR = { x: -175, y: 0.85, z: 145.6, yaw: -0.11 } as const;

function nearestRoadSampleAtX(samples: readonly RoadSample[], targetX: number): RoadSample {
  let best: RoadSample = {
    x: targetX,
    z: 170,
    y: ROAD_BASE_Y,
    tx: 1,
    tz: 0,
    isBridge: false,
  };
  let bestDx = Infinity;
  for (const s of samples) {
    if (s.z < 140) continue;
    const dx = Math.abs(s.x - targetX);
    if (dx < bestDx) {
      bestDx = dx;
      best = s;
    }
  }
  return best;
}

export const CITY_MUSEUM_DRIVEWAY_SAMPLES: RoadSample[] = (() => {
  const westMouth = nearestRoadSampleAtX(SNOW_COAST_BRIDGE_SAMPLES, -190.5);
  const eastMouth = nearestRoadSampleAtX(SNOW_COAST_BRIDGE_SAMPLES, -159.5);
  return buildRoadSamples(
    [
      [westMouth.x, westMouth.y, westMouth.z],
      [-188.5, 1.12, 163.5],
      [-182.5, CITY_MUSEUM_ANCHOR.y, 158.6],
      [-175.0, CITY_MUSEUM_ANCHOR.y, 157.4],
      [-167.5, CITY_MUSEUM_ANCHOR.y, 158.8],
      [-161.8, 0.72, 163.8],
      [eastMouth.x, eastMouth.y, eastMouth.z],
    ],
    44,
    false,
  );
})();

// ---- Expansion region connectors (desert / delta / canyon) ----

/** 4-way roundabout connecting Lakeshore South Blvd (N), 4-Lane Expressway (WNW), Sea Bridge (SW), and Ferry Pier Sandbar (ESE). */
export const DESERT_ROUNDABOUT = {
  x: 214,
  z: 266,
  radius: 13,
  halfWidth: ROAD_HALF_WIDTH,
} as const;

export const DESERT_ROUNDABOUT_SAMPLES: RoadSample[] = (() => {
  const { x: cx, z: cz, radius } = DESERT_ROUNDABOUT;
  const count = 64;
  const samples: RoadSample[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    samples.push({
      x: cx + Math.cos(a) * radius,
      z: cz + Math.sin(a) * radius,
      y: ROAD_BASE_Y,
      tx: -Math.sin(a),
      tz: Math.cos(a),
      isBridge: false,
    });
  }
  return samples;
})();

export const DESERT_PIER_TURNAROUND = { x: 254, z: 316, y: ROAD_BASE_Y, radius: 7.0 } as const;

/** Turtle-Island-style sandbar road connecting Desert Roundabout ESE to the Ferry Pier at (254, 316). */
export const DESERT_PIER_ROAD_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [225.2, 272.7],
    [234, 281],
    [246, 297],
    [253, 308],
    [DESERT_PIER_TURNAROUND.x, DESERT_PIER_TURNAROUND.z],
  ],
  56,
  false,
);

export const EAST_TRUMPET_RAMP_HALF_WIDTH = 3.2;

/** East Trumpet North-East outer curve: 4-Lane Expressway North ↔ East Lake Connector. */
export const EAST_TRUMPET_NE_RAMP_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [93.5, -96.0],
    [97.5, -83.0],
    [103.5, -70.0],
    [112.0, -54.0],
    [120.5, -33.5],
    [124.2, -15.0],
    [127.0, -4.0],
    [137.0, 0.0],
  ],
  110,
  false,
);

/** East Trumpet South-East outer curve: 4-Lane Expressway South ↔ East Lake Connector. */
export const EAST_TRUMPET_SE_RAMP_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [122.0, 108.0],
    [125.5, 93.0],
    [127.2, 80.0],
    [126.8, 66.0],
    [124.2, 48.0],
    [122.5, 30.0],
    [124.0, 13.5],
    [128.5, 3.2],
    [137.5, 0.0],
  ],
  110,
  false,
);

export const EAST_TRUMPET_OUTER_RAMPS: readonly RoadSample[][] = [
  EAST_TRUMPET_NE_RAMP_SAMPLES,
  EAST_TRUMPET_SE_RAMP_SAMPLES,
];

/** Continuous 4-Lane Divided North-South Expressway (Colossal Alpine Pass → Central Flyover → Desert Roundabout). */
export const HIGHWAY_4L_SAMPLES: RoadSample[] = (() => {
  const samples = buildRoadSamples(
    [
      [154, ROAD_BASE_Y, -252],
      [152, ROAD_BASE_Y, -234],
      [144, ROAD_BASE_Y, -214],
      [130, ROAD_BASE_Y, -192],
      [112, ROAD_BASE_Y, -176],
      [98, ROAD_BASE_Y, -148],
      [94, ROAD_BASE_Y, -108],
      [93.5, ROAD_BASE_Y, -92],
      [92, ROAD_BASE_Y, -64],
      [90, 0.75, -50],
      [88.5, 2.35, -36],
      [87.5, 4.25, -22],
      [87.0, 5.6, -12],
      [87.0, 5.6, 0],
      [87.3, 5.6, 12],
      [88.5, 4.25, 22],
      [91.5, 2.35, 36],
      [96.0, 0.75, 50],
      [104, ROAD_BASE_Y, 64],
      [115, ROAD_BASE_Y, 74],
      [124, ROAD_BASE_Y, 110],
      [138, ROAD_BASE_Y, 146],
      [150, ROAD_BASE_Y, 186],
      [164, ROAD_BASE_Y, 218],
      [181, ROAD_BASE_Y, 243],
      [194, ROAD_BASE_Y, 254.6],
      [202.7, ROAD_BASE_Y, 259.6],
    ],
    272,
    false,
  );
  for (const s of samples) {
    if (s.y < ROAD_BASE_Y) s.y = ROAD_BASE_Y;
    s.isBridge = s.z >= -44 && s.z <= 44 && s.y >= 0.75;
  }
  return samples;
})();

/** Coastal Roundabout south arm → open-bay arc east of Sail Rock → around Turtle Island → Desert Roundabout SW. */
function buildSeaBridgeSamples(): RoadSample[] {
  const samples = buildRoadSamples(
    [
      [-83.5, ROAD_BASE_Y, 232],
      [-85.1, ROAD_BASE_Y, 238.6],
      [-88, 0.55, 250],
      [-96, 2.35, 276],
      [-100, 4.0, 310],
      [-90, 4.5, 348],
      [-60, 5.1, 380],
      [10, 5.5, 396],
      [88, 5.2, 390],
      [148, 4.4, 360],
      [172, 3.4, 320],
      [185, 1.4, 287],
      [196, ROAD_BASE_Y, 277],
      [202.8, ROAD_BASE_Y, 272.6],
    ],
    240,
    false,
  );
  for (const s of samples) {
    s.isBridge = s.y >= 1.25 || (s.z >= 256 && s.x <= 184);
  }
  return samples;
}

export const SEA_BRIDGE_SAMPLES: RoadSample[] = buildSeaBridgeSamples();

/** Continuous coastal-to-snow corridor through Delta Village so the bend at (-160, 276) has C2 curvature continuity. */
const DELTA_CORRIDOR_SAMPLES: readonly RoadSample[] = (() => {
  const samples = buildRoadSamples(
    [
      [-172, ROAD_BASE_Y, 12],
      [-175.5, ROAD_BASE_Y, 22],
      [-190, 1.45, 38],
      [-212, 3.05, 53],
      [-226, 3.45, 66],
      [-236, 3.15, 84],
      [-248, 2.25, 106],
      [-263, 0.88, 128],
      [-270, 0.3, 152],
      [-272, 0.22, 178],
      [-278, 0.12, 214],
      [-280, ROAD_BASE_Y, 250],
      [-270, ROAD_BASE_Y, 272],
      [-246, ROAD_BASE_Y, 291],
      [-214, ROAD_BASE_Y, 296],
      [-184, ROAD_BASE_Y, 291],
      [-160, ROAD_BASE_Y, 276],
      [-141, ROAD_BASE_Y, 251],
      [-122, ROAD_BASE_Y, 228],
      [-99.8, ROAD_BASE_Y, 216.5],
    ],
    260,
    false,
  );
  // Mark samples over the meandering west stream as a low footbridge with smooth approach ramps
  const streamCenter = (sz: number): number => -196 + 14 * Math.sin(sz * 0.026);
  const streamHalf = (sz: number): number => 11 + 2.4 * Math.sin(sz * 0.04);
  for (const s of samples) {
    if (s.z < 260 || s.x < -215 || s.x > -152) continue;
    const dx = Math.abs(s.x - streamCenter(s.z));
    const deckEnd = streamHalf(s.z) + 2;
    const rampEnd = deckEnd + 11.5;
    if (dx < rampEnd) {
      const u = dx <= deckEnd ? 1 : 1 - smoothstep(deckEnd, rampEnd, dx);
      s.y = ROAD_BASE_Y + (1.02 - ROAD_BASE_Y) * u;
      s.isBridge = dx < deckEnd + 1;
    }
  }
  return samples;
})();

const DELTA_CORRIDOR_SEAM_INDEX = (() => {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < DELTA_CORRIDOR_SAMPLES.length; i++) {
    const s = DELTA_CORRIDOR_SAMPLES[i];
    if (!s) continue;
    const d = Math.hypot(s.x - -160, s.z - 276);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
})();

/** Coastal Roundabout west arm → Delta Village (continues seamlessly southwest into Delta Snow Link). */
export const DELTA_ENTRY_SAMPLES: RoadSample[] = DELTA_CORRIDOR_SAMPLES.slice(
  DELTA_CORRIDOR_SEAM_INDEX,
)
  .reverse()
  .map((s) => ({ ...s, tx: -s.tx, tz: -s.tz }));

/** Snow-Meadows Roundabout south arm → sweeping alpine snow curve down into Delta Village. */
export const DELTA_SNOW_LINK_SAMPLES: RoadSample[] = DELTA_CORRIDOR_SAMPLES.slice(
  0,
  DELTA_CORRIDOR_SEAM_INDEX + 1,
).map((s) => ({ ...s }));

/** Great Pyramid west overlook rotunda plaza allowing smooth panoramic turnaround at the top of the ramp. */
export const PYRAMID_TURNAROUND = {
  x: DESERT_LANDMARKS.pyramid.x - 24.5,
  z: DESERT_LANDMARKS.pyramid.z,
  y: 8.6,
  radius: 5.8,
} as const;

/** Great Pyramid west ceremonial ramp climbing gently onto the mid-pyramid overlook rotunda. */
export const PYRAMID_RAMP_SAMPLES: RoadSample[] = (() => {
  const { x: px, z: pz } = DESERT_LANDMARKS.pyramid;
  const samples = buildRoadSamples(
    [
      [px - 58, 3.7, pz],
      [px - 45, 5.9, pz],
      [px - 32, 8.2, pz],
      [px - 29, 8.6, pz],
      [PYRAMID_TURNAROUND.x, PYRAMID_TURNAROUND.y, pz],
    ],
    36,
    false,
  );
  for (const s of samples) {
    s.isBridge = s.x >= px - 42;
  }
  return samples;
})();

/** Sandy approach road connecting Lakeshore South Blvd cleanly up to the Great Pyramid ceremonial ramp. */
export const DESERT_PYRAMID_LINK_SAMPLES: RoadSample[] = (() => {
  const { x: px, z: pz } = DESERT_LANDMARKS.pyramid;
  const rampJoinX = px - 58;
  const curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(246, ROAD_BASE_Y, 206),
      new THREE.Vector3(251.5, 0.45, 212.0),
      new THREE.Vector3(257.5, 1.32, 218.5),
      new THREE.Vector3(264.0, 2.38, 222.8),
      new THREE.Vector3(268.5, 3.11, pz),
      new THREE.Vector3(rampJoinX, 3.7, pz),
      new THREE.Vector3(rampJoinX + 4.0, 4.38, pz),
    ],
    false,
    'catmullrom',
    0.5,
  );
  const raw = buildRoadSamples(
    curve.getPoints(56).map((p) => [p.x, p.y, p.z] as const),
    56,
    false,
  );
  const samples = raw.filter((s) => s.x < rampJoinX - 0.15);
  for (const s of samples) {
    s.y = Math.max(ROAD_BASE_Y, s.y);
  }
  const rampStart = PYRAMID_RAMP_SAMPLES[0];
  samples.push({
    x: rampJoinX,
    y: rampStart ? rampStart.y : 3.7,
    z: pz,
    tx: rampStart ? rampStart.tx : 1,
    tz: rampStart ? rampStart.tz : 0,
    isBridge: false,
  });
  return samples;
})();

/** Direct scenic saddle linking Pine Forest Road east-west across to Canyon Mesa Loop. */
export const PINE_CANYON_LINK_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-178.2, 1.59, -156.5],
    [-190, 1.82, -154.5],
    [-210, 3.1, -153.5],
    [-230, 4.35, -154.5],
    [-243.8, 4.66, -156.8],
  ],
  36,
  false,
);

/** Direct Lakefront-to-Circuit pit entry avenue outside the paddock grandstands. */
export const CIRCUIT_SOUTH_LINK_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [176, ROAD_BASE_Y, -71.3],
    [178, ROAD_BASE_Y, -88],
    [182, ROAD_BASE_Y, -104],
    [185, ROAD_BASE_Y, -113.5],
    [187.2, ROAD_BASE_Y, -119.8],
  ],
  34,
  false,
);

/** SW Skyline City connector linking West Ave / South St directly onto the Art Museum Plaza & Snow-Coast Bridge. */
export const CITY_MUSEUM_WEST_LINK_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-146, ROAD_BASE_Y, 154],
    [-148.5, ROAD_BASE_Y, 165],
    [-153.5, 0.28, 170.5],
    [-159.4, 0.41, 171.9],
  ],
  24,
  false,
);

/**
 * Canyon Mesa rim road (dirt) across the terraced plateaus, curving smoothly south into Frost Peak.
 */
export const CANYON_LOOP_SAMPLES: RoadSample[] = buildRoadSamples(
  [
    [-288, 13.8, -306],
    [-300, 14.18, -302.5],
    [-312, 14.6, -290],
    [-322, 14.9, -264],
    [-312, 14.7, -236],
    [-288, 13.8, -222],
    [-270, 11.2, -223],
    [-254, 8.2, -221],
    [-242, 5.8, -206],
    [-242, 5.0, -180],
    [-244, 4.5, -140],
    [-234, 4.45, -90],
    [-223.5, 4.48, -63.5],
  ],
  220,
  false,
);

const colossalEnd = COLOSSAL_HILL_ROAD_SAMPLES[COLOSSAL_HILL_ROAD_SAMPLES.length - 1];
const canyonRoadStart = CANYON_LOOP_SAMPLES[0];
if (colossalEnd && canyonRoadStart) {
  colossalEnd.tx = canyonRoadStart.tx;
  colossalEnd.tz = canyonRoadStart.tz;
}
const canyonRoadEnd = CANYON_LOOP_SAMPLES[CANYON_LOOP_SAMPLES.length - 1];
const snowRoadStart = SNOW_LOOP_SAMPLES[0];
if (canyonRoadEnd && snowRoadStart) {
  canyonRoadEnd.tx = snowRoadStart.tx;
  canyonRoadEnd.tz = snowRoadStart.tz;
}

/** Skyline Circuit (northeast): counter-clockwise GP loop with elevated Carousel & Overpass Bridge. */
export const CIRCUIT_LOOP_SAMPLES: RoadSample[] = (() => {
  const samples = buildRoadSamples(
    [
      [194, ROAD_BASE_Y, -118], // Pit Straight entry
      [222, ROAD_BASE_Y, -118], // Grid Straight west
      [252, ROAD_BASE_Y, -118], // Start/Finish Line
      [282, ROAD_BASE_Y, -118], // Pit Straight east
      [310, ROAD_BASE_Y, -118], // T1 braking zone
      [334, ROAD_BASE_Y, -123], // T1 turn-in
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
      [166, ROAD_BASE_Y, -138], // T8 Final Sweeper
      [178, ROAD_BASE_Y, -122], // T8 exit onto Pit Straight
    ],
    260,
    true,
  );
  for (const s of samples) {
    if (s.z > -124 && s.z < -112 && s.x >= 198 && s.x <= 306) {
      s.z = -118;
      s.y = ROAD_BASE_Y;
      s.tx = 1;
      s.tz = 0;
    }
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

const colossalStart = COLOSSAL_HILL_ROAD_SAMPLES[0];
const highwayNorthEnd = HIGHWAY_4L_SAMPLES[0];
if (colossalStart && highwayNorthEnd) {
  colossalStart.tx = -highwayNorthEnd.tx;
  colossalStart.tz = -highwayNorthEnd.tz;
}

export const CIRCUIT_GRAVEL_TRAPS = [
  { x: 365, z: -146, radius: 14.5 }, // T1 Hairpin runoff
  { x: 248, z: -328, radius: 14.0 }, // T5 Carousel runoff
  { x: 150, z: -180, radius: 10.5 }, // T6-T7 Chicane runoff
] as const;

export const ALL_ROAD_SPECS: readonly RoadSplineSpec[] = [
  {
    id: 'meadows-loop',
    samples: MEADOWS_LOOP_SAMPLES,
    closed: true,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'east-connector',
    samples: EAST_CONNECTOR_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'east-lake-connector',
    samples: EAST_LAKE_CONNECTOR_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'west-connector',
    samples: WEST_CONNECTOR_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'stadium-driveway',
    samples: STADIUM_DRIVEWAY_SAMPLES,
    closed: false,
    halfWidth: 2.8,
    surface: 'road',
  },
  {
    id: 'bank-driveway',
    samples: BANK_DRIVEWAY_SAMPLES,
    closed: false,
    halfWidth: 2.6,
    surface: 'cobblestone',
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
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'coastal-roundabout',
    samples: COASTAL_ROUNDABOUT_SAMPLES,
    closed: true,
    halfWidth: COASTAL_ROUNDABOUT.halfWidth,
    surface: 'road',
  },
  {
    id: 'sea-bridge',
    samples: SEA_BRIDGE_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'pine-forest-road',
    samples: PINE_FOREST_ROAD_SAMPLES,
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
    id: 'turtle-crossing',
    samples: TURTLE_CROSSING_SAMPLES,
    closed: false,
    halfWidth: 3.35,
    surface: 'sand',
  },
  {
    id: 'lakefront-loop',
    samples: LAKEFRONT_LOOP_SAMPLES,
    closed: true,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'lakeshore-lake-avenue',
    samples: LAKESHORE_LAKE_AVENUE_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'lakeshore-ns-boulevard',
    samples: LAKESHORE_NS_BOULEVARD_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'lakeshore-ew-boulevard',
    samples: LAKESHORE_EW_BOULEVARD_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'lakeshore-south-boulevard',
    samples: LAKESHORE_SOUTH_BOULEVARD_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'lakeshore-ne-loop',
    samples: LAKESHORE_NE_LOOP_SAMPLES,
    closed: false,
    halfWidth: LAKESHORE_STREET_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'lakeshore-mid-ns-street',
    samples: LAKESHORE_MID_NS_STREET_SAMPLES,
    closed: false,
    halfWidth: LAKESHORE_STREET_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'lakeshore-sw-coastal',
    samples: LAKESHORE_SW_COASTAL_SAMPLES,
    closed: false,
    halfWidth: LAKESHORE_STREET_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'lakeshore-sw-cross',
    samples: LAKESHORE_SW_CROSS_SAMPLES,
    closed: false,
    halfWidth: LAKESHORE_STREET_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'lake-wooden-pier',
    samples: LAKE_PIER_SAMPLES,
    closed: false,
    halfWidth: 3.4,
    surface: 'cobblestone',
  },
  {
    id: 'snow-meadows-roundabout',
    samples: SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
    closed: true,
    halfWidth: SNOW_MEADOWS_ROUNDABOUT.halfWidth,
    surface: 'road',
  },
  {
    id: 'snow-loop',
    samples: SNOW_LOOP_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'colossal-hill-road',
    samples: COLOSSAL_HILL_ROAD_SAMPLES,
    closed: false,
    halfWidth: COLOSSAL_HILL_HALF_WIDTH,
    getHalfWidth: (s) => getColossalHillHalfWidth(s.x),
    surface: 'road',
  },
  {
    id: 'snow-mountain-tunnel',
    samples: SNOW_TUNNEL_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'tunnel',
    isTunnel: true,
  },
  {
    id: 'snow-coast-bridge',
    samples: SNOW_COAST_BRIDGE_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'snow-interchange-sw-ramp',
    samples: SNOW_INTERCHANGE_SW_RAMP_SAMPLES,
    closed: false,
    halfWidth: SNOW_INTERCHANGE_RAMP_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'snow-interchange-ne-ramp',
    samples: SNOW_INTERCHANGE_NE_RAMP_SAMPLES,
    closed: false,
    halfWidth: SNOW_INTERCHANGE_RAMP_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'city-west-ave',
    samples: CITY_WEST_AVE_SAMPLES,
    closed: false,
    halfWidth: CITY_STREET_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'city-central-blvd',
    samples: CITY_CENTRAL_BLVD_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'city-east-ave',
    samples: CITY_EAST_AVE_SAMPLES,
    closed: false,
    halfWidth: CITY_AVENUE_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'city-outer-east',
    samples: CITY_OUTER_EAST_SAMPLES,
    closed: false,
    halfWidth: CITY_STREET_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'city-north-st',
    samples: CITY_NORTH_ST_SAMPLES,
    closed: false,
    halfWidth: CITY_STREET_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'city-mid-st',
    samples: CITY_MID_ST_SAMPLES,
    closed: false,
    halfWidth: CITY_AVENUE_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'city-south-st',
    samples: CITY_SOUTH_ST_SAMPLES,
    closed: false,
    halfWidth: CITY_AVENUE_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'city-south-link',
    samples: CITY_SOUTH_LINK_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'city-meadows-connector',
    samples: CITY_MEADOWS_CONNECTOR_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'city-museum-driveway',
    samples: CITY_MUSEUM_DRIVEWAY_SAMPLES,
    closed: false,
    halfWidth: 2.6,
    surface: 'cobblestone',
  },
  {
    id: 'city-museum-west-link',
    samples: CITY_MUSEUM_WEST_LINK_SAMPLES,
    closed: false,
    halfWidth: CITY_STREET_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'pine-canyon-link',
    samples: PINE_CANYON_LINK_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'circuit-south-link',
    samples: CIRCUIT_SOUTH_LINK_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'desert-pyramid-link',
    samples: DESERT_PYRAMID_LINK_SAMPLES,
    closed: false,
    halfWidth: 3.4,
    surface: 'cobblestone',
  },
  {
    id: 'desert-roundabout',
    samples: DESERT_ROUNDABOUT_SAMPLES,
    closed: true,
    halfWidth: DESERT_ROUNDABOUT.halfWidth,
    surface: 'road',
  },
  {
    id: 'desert-pier-sandbar',
    samples: DESERT_PIER_ROAD_SAMPLES,
    closed: false,
    halfWidth: 3.35,
    surface: 'sand',
  },
  {
    id: 'east-trumpet-ne-ramp',
    samples: EAST_TRUMPET_NE_RAMP_SAMPLES,
    closed: false,
    halfWidth: EAST_TRUMPET_RAMP_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'east-trumpet-se-ramp',
    samples: EAST_TRUMPET_SE_RAMP_SAMPLES,
    closed: false,
    halfWidth: EAST_TRUMPET_RAMP_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'highway-4l',
    samples: HIGHWAY_4L_SAMPLES,
    closed: false,
    halfWidth: HIGHWAY_4L_HALF_WIDTH,
    getHalfWidth: (s) => getHighway4LHalfWidth(s.z),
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
    id: 'delta-snow-link',
    samples: DELTA_SNOW_LINK_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'canyon-loop',
    samples: CANYON_LOOP_SAMPLES,
    closed: false,
    halfWidth: ROAD_HALF_WIDTH,
    surface: 'road',
  },
  {
    id: 'desert-pyramid-ramp',
    samples: PYRAMID_RAMP_SAMPLES,
    closed: false,
    halfWidth: 3.4,
    surface: 'cobblestone',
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
  const { samples, closed, halfWidth, getHalfWidth, surface, isTunnel = false } = spec;
  const count = closed ? samples.length : samples.length - 1;

  for (let i = 0; i < count; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
    if (!a || !b) continue;
    const isBridge = a.isBridge && b.isBridge;
    const segHalfWidth = getHalfWidth ? (getHalfWidth(a) + getHalfWidth(b)) * 0.5 : halfWidth;
    segs.push({
      ax: a.x,
      az: a.z,
      ay: a.y,
      bx: b.x,
      bz: b.z,
      by: b.y,
      halfWidth: segHalfWidth,
      surface: isBridge ? 'bridge' : surface,
      isBridge,
      isTunnel,
    });
  }
  return segs;
}

const ALL_ROAD_SEGMENTS: Segment2D[] = ALL_ROAD_SPECS.flatMap(specToSegments);
const LAND_ROAD_SEGMENTS: Segment2D[] = ALL_ROAD_SEGMENTS.filter((s) => !s.isBridge && !s.isTunnel);
const SNOW_INTERCHANGE_BRIDGE_SEGMENTS: Segment2D[] = ALL_ROAD_SPECS.filter(
  (spec) => spec.id === 'snow-coast-bridge' || spec.id === 'snow-interchange-sw-ramp',
)
  .flatMap(specToSegments)
  .filter((s) => s.isBridge && s.ax >= -304 && s.ax <= -246 && s.az >= 134 && s.az <= 192);

interface SnowGorePad {
  vx: number;
  vz: number;
  vy: number;
  ax: number;
  az: number;
  ay: number;
  bx: number;
  bz: number;
  by: number;
  cx: number;
  cz: number;
  radius: number;
}

const SNOW_INTERCHANGE_GORE_PAD: SnowGorePad | null = (() => {
  const offsetPts = (samples: readonly RoadSample[], offset: number) =>
    samples.map((s) => ({ x: s.x + -s.tz * offset, y: s.y, z: s.z + s.tx * offset }));
  const findHit = (
    polyA: readonly { x: number; y: number; z: number }[],
    polyB: readonly { x: number; y: number; z: number }[],
  ) => {
    for (let i = 0; i < polyA.length - 1; i++) {
      const a1 = polyA[i];
      const a2 = polyA[i + 1];
      if (!a1 || !a2) continue;
      for (let j = 0; j < polyB.length - 1; j++) {
        const b1 = polyB[j];
        const b2 = polyB[j + 1];
        if (!b1 || !b2) continue;
        const dax = a2.x - a1.x;
        const daz = a2.z - a1.z;
        const dbx = b2.x - b1.x;
        const dbz = b2.z - b1.z;
        const det = dax * -dbz - daz * -dbx;
        if (Math.abs(det) < 1e-6) continue;
        const dx = b1.x - a1.x;
        const dz = b1.z - a1.z;
        const t = (dx * -dbz - dz * -dbx) / det;
        const u = (dax * dz - daz * dx) / det;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
          return {
            x: a1.x + dax * t,
            y: a1.y + (a2.y - a1.y) * t,
            z: a1.z + daz * t,
          };
        }
      }
    }
    return null;
  };
  const projectPt = (
    poly: readonly { x: number; y: number; z: number }[],
    cx: number,
    cz: number,
  ) => {
    let bestD2 = Infinity;
    let best = { x: cx, y: 0, z: cz };
    for (let i = 0; i < poly.length - 1; i++) {
      const a = poly[i];
      const b = poly[i + 1];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      const t = lenSq > 0 ? Math.max(0, Math.min(1, ((cx - a.x) * dx + (cz - a.z) * dz) / lenSq)) : 0;
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const d2 = (cx - px) ** 2 + (cz - pz) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = { x: px, y: a.y + (b.y - a.y) * t, z: pz };
      }
    }
    return best;
  };

  const r = SNOW_INTERCHANGE_GORE_FILLET_RADIUS;
  const brLocal = SNOW_COAST_BRIDGE_SAMPLES.filter((s) => s.x >= -304 && s.x <= -250 && s.z > 100);
  const swLocal = SNOW_INTERCHANGE_SW_RAMP_SAMPLES.filter((s) => s.x >= -304 && s.y > 0.72);
  const brDeck = offsetPts(brLocal, ROAD_HALF_WIDTH);
  const swDeck = offsetPts(swLocal, -SNOW_INTERCHANGE_RAMP_HALF_WIDTH);
  const vDeck = findHit(brDeck, swDeck);
  const center = findHit(
    offsetPts(brLocal, ROAD_HALF_WIDTH + 0.25 + r),
    offsetPts(swLocal, -(SNOW_INTERCHANGE_RAMP_HALF_WIDTH + 0.25 + r)),
  );
  if (!vDeck || !center) return null;
  const pA = projectPt(brDeck, center.x, center.z);
  const pB = projectPt(swDeck, center.x, center.z);
  return {
    vx: vDeck.x,
    vz: vDeck.z,
    vy: vDeck.y,
    ax: pA.x,
    az: pA.z,
    ay: pA.y,
    bx: pB.x,
    bz: pB.z,
    by: pB.y,
    cx: center.x,
    cz: center.z,
    radius: r,
  };
})();

function sampleSnowGorePadY(x: number, z: number): number | null {
  const g = SNOW_INTERCHANGE_GORE_PAD;
  if (!g) return null;
  if (Math.hypot(x - g.cx, z - g.cz) < g.radius - 0.15) return null;
  const v0x = g.ax - g.vx;
  const v0z = g.az - g.vz;
  const v1x = g.bx - g.vx;
  const v1z = g.bz - g.vz;
  const v2x = x - g.vx;
  const v2z = z - g.vz;
  const det = v0x * v1z - v1x * v0z;
  if (Math.abs(det) < 1e-6) return null;
  const u = (v2x * v1z - v1x * v2z) / det;
  const v = (v0x * v2z - v2x * v0z) / det;
  if (u < -0.05 || v < -0.05 || u + v > 1.05) return null;
  const w = 1 - u - v;
  return g.vy * w + g.ay * u + g.by * v + 0.025;
}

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

/** Returns the lowest elevated bridge deck Y above `referenceY` at `(x, z)`, or null when sky is open overhead. */
export function getOverheadBridgeY(x: number, z: number, referenceY: number): number | null {
  ALL_ROAD_GRID.queryId = (ALL_ROAD_GRID.queryId + 1) >>> 0 || 1;
  const qid = ALL_ROAD_GRID.queryId;
  if (qid === 1) ALL_ROAD_GRID.seen.fill(0);

  const cx = clampGridCoord(x);
  const cz = clampGridCoord(z);
  const minGx = Math.max(0, cx - 1);
  const maxGx = Math.min(ROAD_GRID_DIM - 1, cx + 1);
  const minGz = Math.max(0, cz - 1);
  const maxGz = Math.min(ROAD_GRID_DIM - 1, cz + 1);

  let lowestBridgeY = Infinity;
  for (let gz = minGz; gz <= maxGz; gz++) {
    const rowOffset = gz * ROAD_GRID_DIM;
    for (let gx = minGx; gx <= maxGx; gx++) {
      const bucket = ALL_ROAD_GRID.cells[rowOffset + gx];
      if (!bucket) continue;
      for (const segIdx of bucket) {
        if (ALL_ROAD_GRID.seen[segIdx] === qid) continue;
        ALL_ROAD_GRID.seen[segIdx] = qid;
        const s = ALL_ROAD_GRID.segments[segIdx];
        if (!s?.isBridge) continue;

        const abx = s.bx - s.ax;
        const abz = s.bz - s.az;
        const lenSq = abx * abx + abz * abz;
        const t =
          lenSq > 0 ? Math.max(0, Math.min(1, ((x - s.ax) * abx + (z - s.az) * abz) / lenSq)) : 0;
        const px = s.ax + abx * t;
        const pz = s.az + abz * t;
        const dist = Math.hypot(x - px, z - pz);
        if (dist > s.halfWidth + 2.8) continue;

        const segY = s.ay + (s.by - s.ay) * t;
        if (segY > referenceY + 2.4 && segY < lowestBridgeY) {
          lowestBridgeY = segY;
        }
      }
    }
  }
  return lowestBridgeY < Infinity ? lowestBridgeY : null;
}

/** Computes closest road/bridge proximity and surface metadata. */
export function getRoadProximity(x: number, z: number, referenceY?: number): RoadProximity {
  queryRoadGridInto(x, z, ALL_ROAD_GRID, PROXIMITY_ROAD_SCRATCH, referenceY);
  const best = PROXIMITY_ROAD_SCRATCH;
  const turtleTurnDist = Math.hypot(x - TURTLE_TURNAROUND.x, z - TURTLE_TURNAROUND.z);
  const desertTurnDist = Math.hypot(x - DESERT_PIER_TURNAROUND.x, z - DESERT_PIER_TURNAROUND.z);
  const pyramidTurnDist = Math.hypot(x - PYRAMID_TURNAROUND.x, z - PYRAMID_TURNAROUND.z);
  const useTurtleTurn =
    turtleTurnDist <= TURTLE_TURNAROUND.radius + 1.5 &&
    (referenceY === undefined || Math.abs(TURTLE_TURNAROUND.y - referenceY) <= 3.0) &&
    turtleTurnDist - TURTLE_TURNAROUND.radius < best.distance - best.halfWidth;
  const useDesertTurn =
    !useTurtleTurn &&
    desertTurnDist <= DESERT_PIER_TURNAROUND.radius + 1.5 &&
    (referenceY === undefined || Math.abs(DESERT_PIER_TURNAROUND.y - referenceY) <= 3.0) &&
    desertTurnDist - DESERT_PIER_TURNAROUND.radius < best.distance - best.halfWidth;
  const usePyramidTurn =
    !useTurtleTurn &&
    !useDesertTurn &&
    pyramidTurnDist <= PYRAMID_TURNAROUND.radius + 1.5 &&
    referenceY !== undefined &&
    Math.abs(PYRAMID_TURNAROUND.y - referenceY) <= 3.0 &&
    pyramidTurnDist - PYRAMID_TURNAROUND.radius < best.distance - best.halfWidth;
  const activeTurn = useTurtleTurn
    ? { pad: TURTLE_TURNAROUND, dist: turtleTurnDist, surface: 'sand' as const, bridge: false }
    : useDesertTurn
      ? { pad: DESERT_PIER_TURNAROUND, dist: desertTurnDist, surface: 'sand' as const, bridge: false }
      : usePyramidTurn
        ? {
            pad: PYRAMID_TURNAROUND,
            dist: pyramidTurnDist,
            surface: 'cobblestone' as const,
            bridge: true,
          }
        : null;

  const distance = activeTurn ? activeTurn.dist : best.distance;
  const halfWidth = activeTurn ? activeTurn.pad.radius : best.halfWidth;
  const closestX = activeTurn ? activeTurn.pad.x : best.closestX;
  const closestZ = activeTurn ? activeTurn.pad.z : best.closestZ;
  const y = activeTurn ? activeTurn.pad.y + 0.025 : best.y;
  const surface = activeTurn ? activeTurn.surface : best.surface;
  const isBridge = activeTurn ? activeTurn.bridge : best.isBridge;
  const isTunnel = activeTurn ? false : best.isTunnel;
  const onRoad = distance <= halfWidth + CURB_WIDTH;
  const onBridge = isBridge && distance <= halfWidth + 0.35;

  if (!onBridge && x >= -295 && x <= -284 && z >= 153 && z <= 160) {
    const goreY = sampleSnowGorePadY(x, z);
    if (
      goreY !== null &&
      (referenceY === undefined || Math.abs(goreY - referenceY) <= 2.5)
    ) {
      return {
        distance: 0,
        closestX: x,
        closestZ: z,
        y: goreY,
        halfWidth: 1.5,
        surface: 'bridge',
        isBridge: true,
        isTunnel: false,
        onRoad: true,
        onBridge: true,
      };
    }
  }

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
  const xMask = smoothstep(-162, -108, x) * (1 - smoothstep(115, 152, x));
  const zMask = 1 - smoothstep(-195, -162, z);
  return xMask * zMask;
}

/** Returns 0..1 blend weight for the western Frost Peak snow biome. */
export function getSnowBlend(x: number, z: number): number {
  const xFade = 1 - smoothstep(-188, -148, x);
  const ridgeExt = z > 0 ? (1 - smoothstep(-325, -280, x)) * 34 : 0;
  const zFade = 1 - smoothstep(105 + ridgeExt, 148 + ridgeExt, Math.abs(z));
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

/** Skyline City (west-central open meadow): flat urban grid between Meadows, Frost Peak, and Coast. */
export function getCityBlend(x: number, z: number): number {
  const mainGrid =
    smoothstep(-162, -148, x) *
    (1 - smoothstep(-48, -36, x)) *
    smoothstep(74, 88, z) *
    (1 - smoothstep(166, 180, z));
  const museumWing =
    smoothstep(-198, -188, x) *
    (1 - smoothstep(-154, -146, x)) *
    smoothstep(138, 146, z) *
    (1 - smoothstep(168, 176, z));
  return Math.max(mainGrid, museumWing);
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

function distToSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq)) : 0;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function getLakeshoreWaterNorm(x: number, z: number): number {
  if (x < 120 || x > 268 || z < -78 || z > 152) return 99;
  const westLobe = Math.hypot((x - 173) / 30, (z + 27) / 30);
  const eastLobe = Math.hypot((x - 222) / 19, (z + 28) / 22);
  const southBasin = Math.hypot((x - 198) / 34, (z + 14) / 20);
  const cove = Math.hypot((x - 204) / 39, (z - 127) / 14);

  const chA = distToSegment2D(x, z, 192, -2, 178, 26) / 10.0;
  const chB = distToSegment2D(x, z, 178, 26, 167, 52) / 9.5;
  const chC = distToSegment2D(x, z, 167, 52, 167, 94) / 9.5;
  const chD = distToSegment2D(x, z, 167, 94, 178, 122) / 10.0;

  return Math.min(westLobe, eastLobe, southBasin, cove, chA, chB, chC, chD);
}

/** Returns 0..1 blend weight for sandy beaches around the redesigned Lakeshore lake and southern cove. */
export function getLakeBeachBlend(x: number, z: number): number {
  const norm = getLakeshoreWaterNorm(x, z);
  return 1 - smoothstep(0.95, 1.32, norm);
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

  // Solid green hill shoulders flanking the hill tunnel (boreSlotMask wider than terrain grid spacing so wall slopes never clip floor)
  const tunnelHillDist = Math.hypot(x * 0.62, (z - TUNNEL_Z) * 0.68);
  const boreSlotMask =
    (1 - smoothstep(7.4, 11.8, Math.abs(z - TUNNEL_Z))) * (1 - smoothstep(23.5, 33, Math.abs(x)));
  const tunnelHill = (1 - smoothstep(14, 46, tunnelHillDist)) * 18.5 * (1 - boreSlotMask);

  // Broad solid green northern hill rising north of the Canyon Overlook trail and behind the tunnel & switchbacks
  const mtnXMask = smoothstep(-162, -108, x) * (1 - smoothstep(108, 152, x));
  const mtnZMask = (1 - smoothstep(-368, -296, z)) * smoothstep(-475, -395, z);
  const hillCore =
    0.65 + 0.35 * (1 - smoothstep(15, 130, Math.hypot((x + 35) * 0.55, (z + 365) * 0.72)));
  const hillUndulation =
    1 + 0.16 * Math.sin(x * 0.045 + z * 0.03) + 0.1 * Math.cos(x * 0.08 - z * 0.06);
  const bridgeGorgeMask =
    (1 - smoothstep(10, 28, Math.abs(z + 341))) *
    smoothstep(-198, -172, x) *
    (1 - smoothstep(-146, -124, x));
  const mountainSlope =
    mtnXMask *
    mtnZMask *
    hillCore *
    28.0 *
    hillUndulation *
    (1 - boreSlotMask) *
    (1 - bridgeGorgeMask * 0.85);

  // Windmill knoll overlooking the Lakeshore channel & bridge
  const windmillDist = Math.hypot(x - WINDMILL_POS.x, z - WINDMILL_POS.z);
  const windmillKnoll = (1 - smoothstep(5, 13, windmillDist)) * 2.4;

  // Western snowy highland plateau & broad Snow Mountain spanning between the Snow Tunnel and Yeti Cave
  const snowBlend = getSnowBlend(x, z);
  const snowPlateau = snowBlend * (4.8 + 1.35 * Math.sin(x * 0.038) * Math.cos(z * 0.042));
  const mtnEastFoot = -352 - 50 * smoothstep(-90, -25, z);
  const yetiMtnX = (1 - smoothstep(mtnEastFoot - 42, mtnEastFoot, x)) * smoothstep(-485, -445, x);
  const yetiMtnZ = smoothstep(-146, -108, z) * (1 - smoothstep(-10, 42, z));
  const yetiMtnRidge =
    1 + 0.14 * Math.sin(x * 0.06 + z * 0.05) + 0.09 * Math.cos(x * 0.09 - z * 0.07);
  const yetiCaveApronMask =
    (1 - smoothstep(7, 16, Math.abs(z - YETI_CAVE_POS.z))) * smoothstep(-440, -424, x);
  const yetiTunnelSlotMask =
    (1 - smoothstep(5.5, 11.5, Math.abs(x - SNOW_TUNNEL_X))) *
    smoothstep(SNOW_TUNNEL_START_Z - 6, SNOW_TUNNEL_START_Z + 4, z) *
    (1 - smoothstep(SNOW_TUNNEL_END_Z - 4, SNOW_TUNNEL_END_Z + 6, z));
  const yetiSnowMountain =
    yetiMtnX * yetiMtnZ * 44.0 * yetiMtnRidge * (1 - yetiCaveApronMask) * (1 - yetiTunnelSlotMask);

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
    snowPlateau +
    yetiSnowMountain;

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

  // Level residential city pad so walled bungalow lots, pools, and tennis courts sit cleanly at road grade
  const lakeshorePad =
    smoothstep(248, 260, x) *
    (1 - smoothstep(408, 422, x)) *
    smoothstep(-68, -56, z) *
    (1 - smoothstep(118, 130, z));
  if (lakeshorePad > 0) {
    height = height * (1 - lakeshorePad) + ROAD_BASE_Y * lakeshorePad;
  }

  // Level Skyline City pad so avenues, plazas, sidewalks, and skyscrapers sit cleanly at road grade
  const cityPad =
    smoothstep(-162, -150, x) *
    (1 - smoothstep(-46, -34, x)) *
    smoothstep(76, 88, z) *
    (1 - smoothstep(162, 174, z));
  if (cityPad > 0) {
    height = height * (1 - cityPad) + ROAD_BASE_Y * cityPad;
  }

  // Level Art Museum terrace & semicircular sculpture courtyard beside Skyline City
  const museumPad =
    smoothstep(-198, -190, x) *
    (1 - smoothstep(-162, -156, x)) *
    smoothstep(136, 142, z) *
    (1 - smoothstep(162, 168, z));
  if (museumPad > 0) {
    height = height * (1 - museumPad) + CITY_MUSEUM_ANCHOR.y * museumPad;
  }

  // Level Football Stadium pad north of West Connector
  const stadiumPad =
    smoothstep(-162, -154, x) *
    (1 - smoothstep(-96, -88, x)) *
    smoothstep(-60, -52, z) *
    (1 - smoothstep(-10, -4, z));
  if (stadiumPad > 0) {
    height = height * (1 - stadiumPad) + ROAD_BASE_Y * stadiumPad;
  }

  // Level Central Bank campus pad south of West Connector
  const bankPad =
    smoothstep(-156, -148, x) *
    (1 - smoothstep(-100, -92, x)) *
    smoothstep(4, 10, z) *
    (1 - smoothstep(42, 50, z));
  if (bankPad > 0) {
    height = height * (1 - bankPad) + ROAD_BASE_Y * bankPad;
  }

  // Level sand terrace beneath the relocated Great Pyramid plinth
  const pyrBoxDist = Math.max(
    Math.abs(x - DESERT_LANDMARKS.pyramid.x),
    Math.abs(z - DESERT_LANDMARKS.pyramid.z),
  );
  const pyramidPad = 1 - smoothstep(22, 30, pyrBoxDist);
  if (pyramidPad > 0) {
    height = height * (1 - pyramidPad) + DESERT_LANDMARKS.pyramid.baseY * pyramidPad;
  }

  // Grade terrain safely beneath road decks (0.18 m recess) while keeping coarse terrain triangles below road lips
  queryRoadGridInto(x, z, LAND_ROAD_GRID, TERRAIN_ROAD_SCRATCH);
  const edgeDist = Math.max(0, TERRAIN_ROAD_SCRATCH.distance - TERRAIN_ROAD_SCRATCH.halfWidth);
  const flatten = 1 - smoothstep(5.4, 16.5, edgeDist);
  const underRoadRecess = 0.18 * (1 - smoothstep(1.2, 4.4, edgeDist));
  const roadGroundY = Math.max(WATER_LEVEL - 0.25, TERRAIN_ROAD_SCRATCH.y - underRoadRecess);
  height = height * (1 - flatten) + roadGroundY * flatten;

  // Depress terrain cleanly beneath elevated Frost Peak interchange bridge spans so the west hillside abutment never pokes into the gore or SW ramp
  if (x >= -304 && x <= -248 && z >= 140 && z <= 190) {
    let bestBrDist = Infinity;
    let bestBrY = Infinity;
    for (const s of SNOW_INTERCHANGE_BRIDGE_SEGMENTS) {
      const abx = s.bx - s.ax;
      const abz = s.bz - s.az;
      const lenSq = abx * abx + abz * abz;
      const t =
        lenSq > 0 ? Math.max(0, Math.min(1, ((x - s.ax) * abx + (z - s.az) * abz) / lenSq)) : 0;
      const px = s.ax + abx * t;
      const pz = s.az + abz * t;
      const e = Math.max(0, Math.hypot(x - px, z - pz) - s.halfWidth);
      if (e < bestBrDist) {
        bestBrDist = e;
        bestBrY = s.ay + (s.by - s.ay) * t;
      }
    }
    if (bestBrDist < 8.5) {
      const spanMask = (1 - smoothstep(3.5, 8.5, bestBrDist)) * smoothstep(-302.5, -298.0, x);
      const cap = bestBrY - 0.58;
      if (height > cap && spanMask > 0) {
        height = height * (1 - spanMask) + cap * spanMask;
      }
    }
  }

  // Deepen the rocky gorge under the Colossal Hill wooden truss bridge (x in [-184, -144]) so terrain never pokes through deck
  if (x >= -188 && x <= -140 && z >= -364 && z <= -318) {
    const u = Math.max(0, Math.min(1, (x + 144) / (-184 + 144)));
    const gorgeZ = -347.8 + (-335.5 - -347.8) * u;
    const endFade = smoothstep(-144.2, -149.0, x) * smoothstep(-183.8, -179.0, x);
    const crossFade = 1 - smoothstep(8.5, 21.0, Math.abs(z - gorgeZ));
    const gorgeCut = endFade * crossFade;
    if (gorgeCut > 0.001) {
      height = Math.min(height, height * (1 - gorgeCut) + 12.2 * gorgeCut);
    }
  }

  // Carve North-South meandering river channel (originating at northern foothills z ≈ -162)
  const riverNorthFade = smoothstep(-166, -148, z);
  const riverDx = Math.abs(x - getRiverCenterX(z));
  const riverHalfWidth = 9.5 + 1.5 * Math.sin(z * 0.07);
  const riverCarve =
    (1 - smoothstep(riverHalfWidth - 3.2, riverHalfWidth + 4.8, riverDx)) * riverNorthFade;

  // Carve scenic lake widening on the south-central stretch (kept inside Meadows loops)
  const lakeDist = Math.hypot(x * 1.05, (z - 40) * 0.85);
  const lakeCarve = 1 - smoothstep(8.5, 14.5, lakeDist);

  // Carve redesigned heart-shaped Lakeshore Lake, SW outlet channel, and Southern Waterfront Cove
  const lakeshoreWaterNorm = getLakeshoreWaterNorm(x, z);
  const easternLakeCarve = 1 - smoothstep(0.72, 1.0, lakeshoreWaterNorm);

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
  // Use tight embankment protection (0.6..3.8 m) for Lakeshore water so the channel under the SW Lake Bridge stays flooded
  const lakeEmbankmentClear = smoothstep(0.6, 3.8, edgeDist);
  const easternLakeFinal = easternLakeCarve * lakeEmbankmentClear;
  const otherWaterCarve =
    Math.max(
      riverCarve,
      lakeCarve,
      deltaStreamCarve,
      seaCarve,
      oasisCarve,
      desertSeaCarve,
      southwestSeaCarve,
    ) *
    (1 - flatten);
  const waterCarve = Math.max(easternLakeFinal, otherWaterCarve);
  if (waterCarve > 0) {
    const bedHeight =
      seaCarve > 0.5
        ? -2.4
        : easternLakeFinal > 0.35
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
  if (getCityBlend(x, z) > 0.5) return 'city';
  if (getDesertBlend(x, z) > 0.5) return 'desert';
  if (getDeltaBlend(x, z) > 0.5 && z > 150) return 'delta';
  if (getCanyonBlend(x, z) > 0.5 && z < -150) return 'canyon';
  if (getCircuitBlend(x, z) > 0.5) return 'circuit';
  return getRegionAt(x, z);
}

/** Solid driveable green ridge height over the Hill Tunnel vault. */
export function getTunnelCapHeight(
  x: number,
  z: number,
  terrainY = getTerrainHeight(x, z),
  edgeSink = 0,
): number {
  const lz = z - TUNNEL_Z;
  if (Math.abs(x) > TUNNEL_CAP_HALF_X + 0.05 || Math.abs(lz) > TUNNEL_CAP_HALF_Z + 0.05) {
    return terrainY;
  }
  const xNorm = Math.min(1, Math.abs(x) / TUNNEL_CAP_HALF_X);
  const zNorm = Math.min(1, Math.abs(lz) / TUNNEL_CAP_HALF_Z);
  const portalTopY = TUNNEL_FLOOR_Y + TUNNEL_PORTAL_HEIGHT;

  const archLift = (1 - xNorm * xNorm * 0.92) * (1 - zNorm * zNorm * 0.38);
  const ridgeNoise = Math.sin(x * 0.28 + lz * 0.21) * 0.75 + Math.cos(x * 0.19) * 0.45;
  let ridgeY = portalTopY - 0.55 + archLift * 9.6 + ridgeNoise * (1 - xNorm * 0.85);
  if (xNorm > 0.75) {
    const endT = smoothstep(0.75, 1.0, xNorm);
    ridgeY = Math.min(ridgeY, portalTopY - 0.35 + (1 - endT) * 2.2);
  }

  const zBlend = 1 - smoothstep(8.2, 13.0, Math.abs(lz));
  const worldY = Math.max(ridgeY, terrainY) * zBlend + (terrainY - edgeSink) * (1 - zBlend);
  const minVaultClearY =
    Math.abs(lz) < 5.2
      ? TUNNEL_FLOOR_Y + TUNNEL_VAULT_BASE_OFFSET + TUNNEL_VAULT_RADIUS + 0.85
      : -Infinity;
  return Math.max(minVaultClearY, worldY);
}

/** Driveable surface height (accounts for bridge decks, tunnel roof cap, roads, sand, and snow). */
export function getDriveableSurfaceHeight(
  x: number,
  z: number,
  referenceY?: number,
): {
  y: number;
  surface: SurfaceType;
} {
  const terrainY = getTerrainHeight(x, z);
  const outsideTunnelBore =
    Math.abs(z - TUNNEL_Z) >= ROAD_HALF_WIDTH + 1.2 || Math.abs(x) >= TUNNEL_PORTAL_HALF_X + 2.0;
  const aboveTunnelRoof =
    referenceY !== undefined && referenceY >= TUNNEL_FLOOR_Y + TUNNEL_CEILING_CLEARANCE;

  if (
    (outsideTunnelBore || aboveTunnelRoof) &&
    Math.abs(x) <= TUNNEL_CAP_HALF_X &&
    Math.abs(z - TUNNEL_Z) <= TUNNEL_CAP_HALF_Z
  ) {
    const capY = getTunnelCapHeight(x, z, terrainY);
    if (capY > terrainY + 0.05) {
      return { y: capY, surface: 'meadow' };
    }
  }

  const road = getRoadProximity(x, z, referenceY);
  if (road.onBridge) {
    return { y: road.y, surface: 'bridge' };
  }
  if (road.onRoad && !road.isBridge) {
    return { y: road.y, surface: road.surface };
  }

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
  if (getLakeBeachBlend(x, z) > 0.45 && terrainY < 1.5) {
    return { y: surfaceY, surface: 'sand' };
  }
  if (getCircuitGravelBlend(x, z) > 0.45) {
    return { y: surfaceY, surface: 'sand' };
  }
  return { y: surfaceY, surface: 'meadow' };
}
