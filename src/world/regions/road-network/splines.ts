import * as THREE from 'three';
import type { RoadSample, RoadSplineSpec, SurfaceType } from '../../../types/world';
import {
  bpToWorld,
  getTerrainHeight,
  HIGHWAY_HALF_WIDTH,
  ROAD_BASE_Y,
  ROAD_HALF_WIDTH,
  registerRoadSpecs,
  WATER_LEVEL,
} from '../../terrainMath';

export type BridgeStyle = 'suspension' | 'city-arch' | 'canyon-truss' | 'covered-wood' | 'viaduct';

export interface BridgeFeatureSpec {
  id: string;
  style: BridgeStyle;
  samples: RoadSample[];
  halfWidth: number;
}

export interface TunnelFeatureSpec {
  id: string;
  samples: RoadSample[];
  halfWidth: number;
}

interface RawPoint {
  bpX: number;
  bpY: number;
  isBridge?: boolean;
  bridgePeakLift?: number;
}

/** Evaluates Catmull-Rom curve in XZ and builds smoothed 3D road samples. */
function buildSplineSamples(
  points: readonly RawPoint[],
  closed: boolean,
  stepMeters: number,
  options: {
    fixedY?: number;
    minY?: number;
    bridgeLift?: number;
    allBridge?: boolean;
    smoothPasses?: number;
  } = {},
): RoadSample[] {
  const { fixedY, minY, bridgeLift = 0, allBridge = false, smoothPasses = 2 } = options;

  const worldVecs = points.map((p) => {
    const [x, z] = bpToWorld(p.bpX, p.bpY);
    return new THREE.Vector3(x, 0, z);
  });

  const curve = new THREE.CatmullRomCurve3(worldVecs, closed, 'catmullrom', 0.45);
  const totalLen = Math.max(20, curve.getLength());
  const sampleCount = Math.max(8, Math.round(totalLen / stepMeters));

  const rawSamples: { x: number; z: number; y: number; isBridge: boolean }[] = [];
  for (let i = 0; i <= (closed ? sampleCount - 1 : sampleCount); i++) {
    const u = closed ? i / sampleCount : i / sampleCount;
    const pt = curve.getPointAt(u);
    const groundY = getTerrainHeight(pt.x, pt.z);
    let y = fixedY !== undefined ? fixedY : Math.max(minY ?? 0.6, groundY) + ROAD_BASE_Y;
    if (allBridge) {
      y += Math.sin(u * Math.PI) * bridgeLift;
    }
    rawSamples.push({ x: pt.x, z: pt.z, y, isBridge: allBridge });
  }

  // Mark bridge spans if individual control points are flagged
  if (!allBridge && points.some((p) => p.isBridge)) {
    const bridgeWorldPts = points
      .filter((p) => p.isBridge)
      .map((p) => {
        const [x, z] = bpToWorld(p.bpX, p.bpY);
        return { x, z, lift: p.bridgePeakLift ?? 5.5 };
      });
    for (const s of rawSamples) {
      for (const bp of bridgeWorldPts) {
        if (Math.hypot(s.x - bp.x, s.z - bp.z) < 62) {
          s.isBridge = true;
        }
      }
      // Also flag samples over deep water (< WATER_LEVEL + 0.2) as bridge decks
      if (getTerrainHeight(s.x, s.z) < WATER_LEVEL + 0.25) {
        s.isBridge = true;
      }
    }
  }

  // Smooth elevation along non-bridge road segments so terrain grades drive cleanly
  if (fixedY === undefined && !allBridge) {
    for (let pass = 0; pass < smoothPasses; pass++) {
      const nextY = rawSamples.map((s) => s.y);
      for (let i = 0; i < rawSamples.length; i++) {
        const cur = rawSamples[i];
        if (!cur) continue;
        if (cur.isBridge) {
          nextY[i] = Math.max(cur.y, WATER_LEVEL + 5.2);
          continue;
        }
        const prev = rawSamples[(i - 1 + rawSamples.length) % rawSamples.length];
        const next = rawSamples[(i + 1) % rawSamples.length];
        if (!closed && (i === 0 || i === rawSamples.length - 1)) continue;
        if (prev && next) {
          nextY[i] = prev.y * 0.25 + cur.y * 0.5 + next.y * 0.25;
        }
      }
      for (let i = 0; i < rawSamples.length; i++) {
        const cur = rawSamples[i];
        if (cur) cur.y = nextY[i] ?? cur.y;
      }
    }

    // Ramp bridge decks smoothly between anchor land points
    let i = 0;
    while (i < rawSamples.length) {
      const cur = rawSamples[i];
      if (!cur?.isBridge) {
        i++;
        continue;
      }
      const startIdx = Math.max(0, i - 1);
      let endIdx = i;
      while (endIdx + 1 < rawSamples.length && rawSamples[endIdx + 1]?.isBridge) {
        endIdx++;
      }
      endIdx = Math.min(rawSamples.length - 1, endIdx + 1);
      const startY = rawSamples[startIdx]?.y ?? WATER_LEVEL + 5.5;
      const endY = rawSamples[endIdx]?.y ?? WATER_LEVEL + 5.5;
      const span = Math.max(1, endIdx - startIdx);
      for (let k = startIdx; k <= endIdx; k++) {
        const s = rawSamples[k];
        if (!s) continue;
        const t = (k - startIdx) / span;
        const deckBase = startY + (endY - startY) * t;
        const arch = Math.sin(t * Math.PI) * 3.8;
        s.y = Math.max(WATER_LEVEL + 5.2, deckBase + arch);
      }
      i = endIdx + 1;
    }
  }

  // Compute tangents
  const count = rawSamples.length;
  return rawSamples.map((s, idx) => {
    const prev = rawSamples[(idx - 1 + count) % count] ?? s;
    const next = rawSamples[(idx + 1) % count] ?? s;
    const p = !closed && idx === 0 ? s : prev;
    const n = !closed && idx === count - 1 ? s : next;
    const dx = n.x - p.x;
    const dz = n.z - p.z;
    const len = Math.hypot(dx, dz) || 1;
    return {
      x: s.x,
      z: s.z,
      y: s.y,
      tx: dx / len,
      tz: dz / len,
      isBridge: s.isBridge,
    };
  });
}

function buildStraightTunnelSamples(
  id: string,
  aBp: [number, number],
  bBp: [number, number],
  halfWidth = ROAD_HALF_WIDTH,
): { spec: RoadSplineSpec; tunnel: TunnelFeatureSpec } {
  const [ax, az] = bpToWorld(aBp[0], aBp[1]);
  const [bx, bz] = bpToWorld(bBp[0], bBp[1]);
  const ay = Math.max(1.2, getTerrainHeight(ax, az)) + ROAD_BASE_Y;
  const by = Math.max(1.2, getTerrainHeight(bx, bz)) + ROAD_BASE_Y;
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  const tx = dx / len;
  const tz = dz / len;
  const steps = Math.max(8, Math.round(len / 8));
  const samples: RoadSample[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    samples.push({
      x: ax + dx * t,
      z: az + dz * t,
      y: ay + (by - ay) * t,
      tx,
      tz,
      isBridge: false,
    });
  }
  const spec: RoadSplineSpec = {
    id,
    samples,
    closed: false,
    halfWidth,
    surface: 'tunnel',
    isTunnel: true,
  };
  return { spec, tunnel: { id, samples, halfWidth } };
}

function buildBridgeSpanSpec(
  id: string,
  points: readonly RawPoint[],
  halfWidth: number,
  surface: SurfaceType,
  style: BridgeStyle,
  archLift: number,
  minDeckY = WATER_LEVEL + 6.5,
): { spec: RoadSplineSpec; bridge: BridgeFeatureSpec } {
  const first = points[0];
  const last = points[points.length - 1];
  const [ax, az] = bpToWorld(first?.bpX ?? 500, first?.bpY ?? 500);
  const [bx, bz] = bpToWorld(last?.bpX ?? 500, last?.bpY ?? 500);
  const startY = Math.max(minDeckY, getTerrainHeight(ax, az)) + ROAD_BASE_Y;
  const endY = Math.max(minDeckY, getTerrainHeight(bx, bz)) + ROAD_BASE_Y;

  const worldVecs = points.map((p) => {
    const [x, z] = bpToWorld(p.bpX, p.bpY);
    return new THREE.Vector3(x, 0, z);
  });
  const curve = new THREE.CatmullRomCurve3(worldVecs, false, 'catmullrom', 0.4);
  const totalLen = Math.max(20, curve.getLength());
  const count = Math.max(12, Math.round(totalLen / 8));
  const samples: RoadSample[] = [];

  for (let i = 0; i <= count; i++) {
    const u = i / count;
    const pt = curve.getPointAt(u);
    const tang = curve.getTangentAt(u);
    const tLen = Math.hypot(tang.x, tang.z) || 1;
    const y = startY + (endY - startY) * u + Math.sin(u * Math.PI) * archLift;
    samples.push({
      x: pt.x,
      z: pt.z,
      y,
      tx: tang.x / tLen,
      tz: tang.z / tLen,
      isBridge: true,
    });
  }

  return {
    spec: {
      id,
      samples,
      closed: false,
      halfWidth,
      surface,
    },
    bridge: {
      id,
      style,
      samples,
      halfWidth,
    },
  };
}

export interface WorldRoadNetworkData {
  specs: RoadSplineSpec[];
  bridges: BridgeFeatureSpec[];
  tunnels: TunnelFeatureSpec[];
}

let cachedNetworkData: WorldRoadNetworkData | null = null;

/** Generates and caches the complete 4000m road, highway, trail, bridge, and tunnel network. */
export function ensureWorldRoadNetwork(): WorldRoadNetworkData {
  if (cachedNetworkData) return cachedNetworkData;

  const specs: RoadSplineSpec[] = [];
  const bridges: BridgeFeatureSpec[] = [];
  const tunnels: TunnelFeatureSpec[] = [];

  const addRoad = (
    id: string,
    points: readonly RawPoint[],
    closed: boolean,
    halfWidth: number,
    surface: SurfaceType,
    stepMeters = 10,
    minY = 1.2,
  ): void => {
    specs.push({
      id,
      samples: buildSplineSamples(points, closed, stepMeters, { minY }),
      closed,
      halfWidth,
      surface,
    });
  };

  // --- 1. 4-LANE EXPRESSWAYS (matching road_network.png) ---
  addRoad(
    'hwy-main-ns',
    [
      { bpX: 568, bpY: 985 },
      { bpX: 558, bpY: 895 },
      { bpX: 588, bpY: 815 },
      { bpX: 595, bpY: 730 },
      { bpX: 572, bpY: 645 },
      { bpX: 582, bpY: 565 },
      { bpX: 530, bpY: 505 },
      { bpX: 468, bpY: 465 },
      { bpX: 408, bpY: 420, isBridge: true },
      { bpX: 342, bpY: 375 },
      { bpX: 272, bpY: 325 },
      { bpX: 208, bpY: 265 },
      { bpX: 162, bpY: 200 },
      { bpX: 158, bpY: 160 },
    ],
    false,
    HIGHWAY_HALF_WIDTH,
    'highway',
    11,
    1.8,
  );

  addRoad(
    'hwy-cross-ew',
    [
      { bpX: 265, bpY: 450 },
      { bpX: 335, bpY: 495 },
      { bpX: 375, bpY: 520, isBridge: true },
      { bpX: 432, bpY: 545 },
      { bpX: 508, bpY: 510 },
      { bpX: 582, bpY: 555 },
      { bpX: 648, bpY: 575 },
      { bpX: 728, bpY: 575 },
      { bpX: 785, bpY: 605 },
      { bpX: 878, bpY: 682 },
    ],
    false,
    HIGHWAY_HALF_WIDTH,
    'highway',
    11,
    1.8,
  );

  // Southern Coastal–Desert Expressway Loop (includes Canyon Steel Arch Bridge & River Mouth Bridge)
  addRoad(
    'hwy-south-west-leg',
    [
      { bpX: 468, bpY: 465 },
      { bpX: 518, bpY: 405 },
      { bpX: 562, bpY: 335 },
      { bpX: 568, bpY: 265 },
      { bpX: 535, bpY: 185 },
      { bpX: 492, bpY: 122 },
    ],
    false,
    HIGHWAY_HALF_WIDTH,
    'highway',
    11,
    1.8,
  );

  const southMouthBridge = buildBridgeSpanSpec(
    'bridge-river-mouth',
    [
      { bpX: 492, bpY: 122 },
      { bpX: 528, bpY: 115 },
      { bpX: 565, bpY: 112 },
    ],
    HIGHWAY_HALF_WIDTH,
    'highway',
    'city-arch',
    5.5,
  );
  specs.push(southMouthBridge.spec);
  bridges.push(southMouthBridge.bridge);

  addRoad(
    'hwy-south-desert-leg',
    [
      { bpX: 565, bpY: 112 },
      { bpX: 645, bpY: 105 },
      { bpX: 735, bpY: 108 },
      { bpX: 822, bpY: 148 },
      { bpX: 902, bpY: 225 },
      { bpX: 922, bpY: 305 },
      { bpX: 896, bpY: 352 },
    ],
    false,
    HIGHWAY_HALF_WIDTH,
    'highway',
    11,
    2.2,
  );

  const canyonBridge = buildBridgeSpanSpec(
    'bridge-canyon-arch',
    [
      { bpX: 896, bpY: 352 },
      { bpX: 870, bpY: 378 },
      { bpX: 842, bpY: 404 },
    ],
    HIGHWAY_HALF_WIDTH,
    'highway',
    'canyon-truss',
    6.5,
    10.0,
  );
  specs.push(canyonBridge.spec);
  bridges.push(canyonBridge.bridge);

  addRoad(
    'hwy-port-connector',
    [
      { bpX: 842, bpY: 404 },
      { bpX: 792, bpY: 446 },
      { bpX: 732, bpY: 530 },
      { bpX: 648, bpY: 575 },
    ],
    false,
    HIGHWAY_HALF_WIDTH,
    'highway',
    11,
    2.2,
  );

  // --- 2. HERO BRIDGES (Suspension, City River Arch, Covered Wooden Bridge) ---
  const suspensionBridge = buildBridgeSpanSpec(
    'bridge-suspension',
    [
      { bpX: 294, bpY: 726 },
      { bpX: 358, bpY: 702 },
      { bpX: 422, bpY: 676 },
    ],
    ROAD_HALF_WIDTH,
    'road',
    'suspension',
    9.5,
    12.0,
  );
  specs.push(suspensionBridge.spec);
  bridges.push(suspensionBridge.bridge);

  const cityArchNorth = buildBridgeSpanSpec(
    'bridge-city-arch-north',
    [
      { bpX: 306, bpY: 745 },
      { bpX: 358, bpY: 745 },
      { bpX: 412, bpY: 745 },
    ],
    ROAD_HALF_WIDTH,
    'road',
    'city-arch',
    5.2,
  );
  specs.push(cityArchNorth.spec);
  bridges.push(cityArchNorth.bridge);

  const cityArchMid = buildBridgeSpanSpec(
    'bridge-city-arch-mid',
    [
      { bpX: 308, bpY: 578 },
      { bpX: 358, bpY: 578 },
      { bpX: 412, bpY: 578 },
    ],
    ROAD_HALF_WIDTH,
    'road',
    'city-arch',
    4.8,
  );
  specs.push(cityArchMid.spec);
  bridges.push(cityArchMid.bridge);

  const coveredBridge = buildBridgeSpanSpec(
    'bridge-covered-wood',
    [
      { bpX: 448, bpY: 226 },
      { bpX: 482, bpY: 218 },
      { bpX: 516, bpY: 210 },
    ],
    ROAD_HALF_WIDTH,
    'road',
    'covered-wood',
    2.2,
  );
  specs.push(coveredBridge.spec);
  bridges.push(coveredBridge.bridge);

  // --- 3. DOWNTOWN GRID & NORTHERN CIVIC LOOP ---
  const dtAvenues: [number, number, number, number][] = [
    [418, 520, 528, 632],
    [442, 496, 552, 608],
    [466, 472, 574, 582],
    [420, 628, 522, 524],
    [444, 652, 546, 548],
    [468, 676, 568, 572],
  ];
  dtAvenues.forEach(([ax, ay, bx, by], idx) => {
    addRoad(
      `downtown-grid-${idx}`,
      [
        { bpX: ax, bpY: ay },
        { bpX: (ax + bx) * 0.5, bpY: (ay + by) * 0.5 },
        { bpX: bx, bpY: by },
      ],
      false,
      ROAD_HALF_WIDTH,
      'road',
      9,
    );
  });

  addRoad(
    'downtown-north-civic-loop',
    [
      { bpX: 422, bpY: 676 },
      { bpX: 412, bpY: 745 },
      { bpX: 452, bpY: 805 },
      { bpX: 518, bpY: 812 },
      { bpX: 562, bpY: 772 },
      { bpX: 560, bpY: 715 },
      { bpX: 495, bpY: 690 },
    ],
    true,
    ROAD_HALF_WIDTH,
    'road',
    10,
  );

  // --- 4. ALPINE SWITCHBACKS & 3 MOUNTAIN TUNNELS ---
  // Segment A: Coast -> Tunnel 1 Mouth
  addRoad(
    'alpine-approach-1',
    [
      { bpX: 125, bpY: 235 },
      { bpX: 128, bpY: 292 },
      { bpX: 112, bpY: 342 },
    ],
    false,
    ROAD_HALF_WIDTH,
    'road',
    9,
  );

  const tun1 = buildStraightTunnelSamples('alpine-tunnel-1', [112, 342], [96, 422]);
  specs.push(tun1.spec);
  tunnels.push(tun1.tunnel);

  // Segment B: Tunnel 1 Exit -> Switchbacks -> Tunnel 2 Mouth
  addRoad(
    'alpine-switchback-mid',
    [
      { bpX: 96, bpY: 422 },
      { bpX: 72, bpY: 465 },
      { bpX: 145, bpY: 502 },
      { bpX: 74, bpY: 536 },
      { bpX: 96, bpY: 552 },
    ],
    false,
    ROAD_HALF_WIDTH,
    'road',
    8,
  );

  const tun2 = buildStraightTunnelSamples('alpine-tunnel-2', [96, 552], [162, 588]);
  specs.push(tun2.spec);
  tunnels.push(tun2.tunnel);

  // Segment C: Tunnel 2 Exit -> Dam Crest / North Shore -> Tunnel 3 Mouth
  addRoad(
    'alpine-dam-road',
    [
      { bpX: 162, bpY: 588 },
      { bpX: 186, bpY: 632 },
      { bpX: 238, bpY: 638 },
      { bpX: 262, bpY: 592 },
      { bpX: 244, bpY: 556 },
      { bpX: 182, bpY: 656 },
      { bpX: 152, bpY: 692 },
    ],
    false,
    ROAD_HALF_WIDTH,
    'road',
    8,
  );

  const tun3 = buildStraightTunnelSamples('alpine-tunnel-3', [152, 692], [108, 754]);
  specs.push(tun3.spec);
  tunnels.push(tun3.tunnel);

  // Segment D: Tunnel 3 Exit -> Ski Chalets -> Observatory -> Red Suspension Bridge
  addRoad(
    'alpine-summit-observatory',
    [
      { bpX: 108, bpY: 754 },
      { bpX: 165, bpY: 792 },
      { bpX: 232, bpY: 818 },
      { bpX: 288, bpY: 800 },
      { bpX: 294, bpY: 726 },
    ],
    false,
    ROAD_HALF_WIDTH,
    'road',
    8,
  );

  // --- 5. COASTAL RESORT LOOP & MARINA STREETS ---
  addRoad(
    'coast-scenic-loop',
    [
      { bpX: 158, bpY: 160 },
      { bpX: 105, bpY: 170 },
      { bpX: 76, bpY: 188 },
      { bpX: 112, bpY: 228 },
      { bpX: 188, bpY: 215 },
      { bpX: 272, bpY: 188 },
      { bpX: 358, bpY: 162 },
      { bpX: 432, bpY: 205 },
      { bpX: 448, bpY: 226 },
    ],
    false,
    ROAD_HALF_WIDTH,
    'road',
    9,
  );

  addRoad(
    'coast-marina-promenade',
    [
      { bpX: 158, bpY: 160 },
      { bpX: 238, bpY: 146 },
      { bpX: 325, bpY: 142 },
      { bpX: 412, bpY: 168 },
      { bpX: 492, bpY: 122 },
    ],
    false,
    ROAD_HALF_WIDTH,
    'road',
    9,
  );

  // --- 6. RURAL FARMLAND, CASTLE HIGHLANDS & PORT ROADS ---
  addRoad(
    'farmland-country-loop',
    [
      { bpX: 516, bpY: 210 },
      { bpX: 605, bpY: 205 },
      { bpX: 678, bpY: 255 },
      { bpX: 682, bpY: 355 },
      { bpX: 632, bpY: 442 },
      { bpX: 558, bpY: 492 },
    ],
    false,
    ROAD_HALF_WIDTH,
    'road',
    10,
  );

  addRoad(
    'castle-highland-loop',
    [
      { bpX: 588, bpY: 815 },
      { bpX: 668, bpY: 822 },
      { bpX: 735, bpY: 805 },
      { bpX: 815, bpY: 792 },
      { bpX: 872, bpY: 742 },
      { bpX: 815, bpY: 695 },
      { bpX: 738, bpY: 718 },
      { bpX: 668, bpY: 752 },
      { bpX: 595, bpY: 730 },
    ],
    false,
    ROAD_HALF_WIDTH,
    'road',
    10,
  );

  addRoad(
    'port-quay-loop',
    [
      { bpX: 762, bpY: 555 },
      { bpX: 778, bpY: 635 },
      { bpX: 845, bpY: 688 },
      { bpX: 938, bpY: 682 },
      { bpX: 938, bpY: 605 },
      { bpX: 865, bpY: 558 },
    ],
    false,
    ROAD_HALF_WIDTH,
    'port',
    9,
  );

  // --- 7. OFF-ROAD DIRT / GRAVEL TRAILS (surface: 'dirt') ---
  addRoad(
    'trail-alpine-foothills',
    [
      { bpX: 205, bpY: 355 },
      { bpX: 265, bpY: 428 },
      { bpX: 308, bpY: 512 },
      { bpX: 315, bpY: 638 },
      { bpX: 294, bpY: 726 },
    ],
    false,
    3.1,
    'dirt',
    10,
  );

  addRoad(
    'trail-castle-forest',
    [
      { bpX: 735, bpY: 805 },
      { bpX: 772, bpY: 868 },
      { bpX: 838, bpY: 892 },
      { bpX: 888, bpY: 832 },
      { bpX: 872, bpY: 742 },
    ],
    false,
    3.1,
    'dirt',
    10,
  );

  addRoad(
    'trail-desert-canyon',
    [
      { bpX: 735, bpY: 108 },
      { bpX: 748, bpY: 205 },
      { bpX: 782, bpY: 285 },
      { bpX: 755, bpY: 365 },
      { bpX: 792, bpY: 446 },
    ],
    false,
    3.2,
    'dirt',
    10,
  );

  registerRoadSpecs(specs);
  cachedNetworkData = { specs, bridges, tunnels };
  return cachedNetworkData;
}
