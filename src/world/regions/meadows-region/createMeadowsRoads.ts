import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import { addMergedMesh } from '../../shared/geometryMerge';
import {
  buildInstancedDashes,
  clipRoadSegmentAtZ,
  collectDashedLineMatrices,
  createCurbGeometry,
  createRibbonGeometry,
  getRoadPointAtZ,
  isCurbInsideRoad,
} from '../../shared/roadBuilder';
import {
  BRIDGE_ARCH_END_X,
  BRIDGE_ARCH_START_X,
  BRIDGE_FLARE_LEN,
  BRIDGE_SAMPLES,
  COVERED_BRIDGE_SAMPLES,
  CURB_WIDTH,
  EAST_LOOP_SAMPLES,
  getBridgeDeckY,
  ROAD_HALF_WIDTH,
  SOUTH_CONNECTOR_SAMPLES,
  WEST_LOOP_SAMPLES,
} from '../../terrainMath';

function getLoopPointAtZ(samples: RoadSample[], isEastLoop: boolean, zTarget: number): RoadSample {
  const pt = getRoadPointAtZ(samples, true, zTarget, (a, b) =>
    isEastLoop ? a.x < 30 && b.x < 30 : a.x > -30 && b.x > -30,
  );
  return (
    pt ??
    samples[0] ?? {
      x: isEastLoop ? 18 : -20,
      z: zTarget,
      y: getBridgeDeckY(BRIDGE_ARCH_END_X),
      tx: 0,
      tz: isEastLoop ? 1 : -1,
      isBridge: false,
    }
  );
}

interface CurveSample {
  x: number;
  z: number;
  y: number;
  tx: number;
  tz: number;
  outNx: number;
  outNz: number;
}

function sampleJunctionInnerCurve(
  xStart: number,
  side: -1 | 1,
  dirToLoop: -1 | 1,
  loopEndPt: RoadSample,
  segments: number,
): CurveSample[] {
  // Cubic Bezier along the inner asphalt edge from bridge road edge to exact loop asphalt edge
  const loopNx = -loopEndPt.tz;
  const loopNz = loopEndPt.tx;
  const p0x = xStart;
  const p0z = side * ROAD_HALF_WIDTH;
  const p3x = loopEndPt.x + loopNx * ROAD_HALF_WIDTH;
  const p3z = loopEndPt.z + loopNz * ROAD_HALF_WIDTH;

  const k = 0.5523 * BRIDGE_FLARE_LEN;
  const p1x = p0x + dirToLoop * k;
  const p1z = p0z;

  const endTanSign = Math.sign(side * loopEndPt.tz) || 1;
  const endTx = loopEndPt.tx * endTanSign;
  const endTz = loopEndPt.tz * endTanSign;
  const p2x = p3x - endTx * k;
  const p2z = p3z - endTz * k;

  const windingSign = dirToLoop * side;
  const points: CurveSample[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const u = 1 - t;
    const x = u * u * u * p0x + 3 * u * u * t * p1x + 3 * u * t * t * p2x + t * t * t * p3x;
    const z = u * u * u * p0z + 3 * u * u * t * p1z + 3 * u * t * t * p2z + t * t * t * p3z;

    const dxdt = 3 * u * u * (p1x - p0x) + 6 * u * t * (p2x - p1x) + 3 * t * t * (p3x - p2x);
    const dzdt = 3 * u * u * (p1z - p0z) + 6 * u * t * (p2z - p1z) + 3 * t * t * (p3z - p2z);
    const len = Math.hypot(dxdt, dzdt) || 1;
    const tx = dxdt / len;
    const tz = dzdt / len;

    points.push({
      x,
      z,
      y: getBridgeDeckY(x),
      tx,
      tz,
      outNx: windingSign * -tz,
      outNz: windingSign * tx,
    });
  }

  return points;
}

function createCurvedWhiteStripGeometry(
  curve: CurveSample[],
  side: -1 | 1,
  dirToLoop: -1 | 1,
  yOffset: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const windingSign = dirToLoop * side;

  for (let i = 0; i < curve.length; i++) {
    const p = curve[i];
    if (!p) continue;
    const t = i / (curve.length - 1);
    const outerReach = Math.max(CURB_WIDTH, 0.25 + 0.25 * t + 0.17);
    const y = p.y + yOffset;
    positions.push(p.x, y, p.z);
    positions.push(p.x + p.outNx * outerReach, y, p.z + p.outNz * outerReach);
  }

  for (let i = 0; i < curve.length - 1; i++) {
    const i0 = i * 2;
    const i1 = (i + 1) * 2;
    if (windingSign > 0) {
      indices.push(i0, i0 + 1, i1);
      indices.push(i0 + 1, i1 + 1, i1);
    } else {
      indices.push(i0, i1, i0 + 1);
      indices.push(i0 + 1, i1, i1 + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createCurvedWingWallGeometry(
  curve: CurveSample[],
  wallColliders: WallCollider[],
): THREE.BufferGeometry {
  const halfThick = 0.17;
  const positions: number[] = [];
  const indices: number[] = [];
  const centers: { x: number; y: number; z: number }[] = [];

  for (let i = 0; i < curve.length; i++) {
    const p = curve[i];
    if (!p) continue;
    const t = i / (curve.length - 1);
    const nx = -p.tz;
    const nz = p.tx;
    // Shift wall outward from bridge rail offset (0.25) to outer curb edge (0.50) so the white strip stays clearly visible inside the curve
    const wallOffset = 0.25 + 0.25 * t;
    const cx = p.x + p.outNx * wallOffset;
    const cz = p.z + p.outNz * wallOffset;
    const wallHeight = 0.57 * (1 - t) + 0.03 * t;
    const bottomY = p.y - 0.04;
    const topY = p.y + wallHeight;

    centers.push({ x: cx, y: p.y, z: cz });
    positions.push(cx - nx * halfThick, bottomY, cz - nz * halfThick);
    positions.push(cx + nx * halfThick, bottomY, cz + nz * halfThick);
    positions.push(cx - nx * halfThick, topY, cz - nz * halfThick);
    positions.push(cx + nx * halfThick, topY, cz + nz * halfThick);
  }

  // Only emit wall colliders along the raised wing-wall portion (where wallHeight > 0.15)
  for (let i = 0; i < centers.length - 1; i++) {
    const tMid = (i + 0.5) / (centers.length - 1);
    if (0.57 * (1 - tMid) + 0.03 * tMid < 0.15) continue;
    const ca = centers[i];
    const cb = centers[i + 1];
    if (!ca || !cb) continue;
    wallColliders.push({
      ax: ca.x,
      ay: ca.y,
      az: ca.z,
      bx: cb.x,
      by: cb.y,
      bz: cb.z,
      halfThickness: halfThick,
    });
  }

  for (let i = 0; i < curve.length - 1; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    indices.push(a + 2, a + 3, b + 2);
    indices.push(a + 3, b + 3, b + 2);
    indices.push(a, a + 2, b);
    indices.push(a + 2, b + 2, b);
    indices.push(a + 1, b + 1, a + 3);
    indices.push(a + 3, b + 1, b + 3);
  }

  const end = (curve.length - 1) * 4;
  indices.push(end, end + 2, end + 1);
  indices.push(end + 2, end + 3, end + 1);

  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  indexed.setIndex(indices);
  const flat = indexed.toNonIndexed();
  indexed.dispose();
  flat.computeVertexNormals();
  return flat;
}

function createApronSkirtGeometry(
  curve: CurveSample[],
  side: -1 | 1,
  dirToLoop: -1 | 1,
  topOffset: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const windingSign = dirToLoop * side;

  for (let i = 0; i < curve.length; i++) {
    const p = curve[i];
    if (!p) continue;
    const t = i / (curve.length - 1);
    const outerReach = Math.max(CURB_WIDTH, 0.25 + 0.25 * t + 0.17);
    const ox = p.x + p.outNx * outerReach;
    const oz = p.z + p.outNz * outerReach;
    positions.push(ox, p.y - 0.42, oz);
    positions.push(ox, p.y + topOffset, oz);
  }

  for (let i = 0; i < curve.length - 1; i++) {
    const b0 = i * 2;
    const b1 = (i + 1) * 2;
    if (windingSign > 0) {
      indices.push(b0, b1, b0 + 1);
      indices.push(b0 + 1, b1, b1 + 1);
    } else {
      indices.push(b0, b0 + 1, b1);
      indices.push(b0 + 1, b1 + 1, b1);
    }
  }

  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  indexed.setIndex(indices);
  const flat = indexed.toNonIndexed();
  indexed.dispose();
  flat.computeVertexNormals();
  return flat;
}

function createJunctionRoadFillGeometry(
  curve: CurveSample[],
  samples: RoadSample[],
  isEastLoop: boolean,
  side: -1 | 1,
  dirToLoop: -1 | 1,
  yOffset: number,
): THREE.BufferGeometry {
  // Fills seamlessly between the curved white strip inner edge and the loop's asphalt edge
  const cols = 5;
  const rows = curve.length;
  const positions: number[] = [];
  const indices: number[] = [];
  const windingSign = dirToLoop * side;

  for (const p of curve) {
    const loopPt = getLoopPointAtZ(samples, isEastLoop, p.z);
    const loopNx = -loopPt.tz;
    const targetX = loopPt.x + loopNx * ROAD_HALF_WIDTH;

    for (let j = 0; j < cols; j++) {
      const u = j / (cols - 1);
      const x = p.x + (targetX - p.x) * u;
      const y = getBridgeDeckY(x) + yOffset;
      positions.push(x, y, p.z);
    }
  }

  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const v00 = i * cols + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * cols + j;
      const v11 = v10 + 1;

      if (windingSign > 0) {
        indices.push(v00, v10, v01);
        indices.push(v10, v11, v01);
      } else {
        indices.push(v00, v01, v10);
        indices.push(v01, v11, v10);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createBridgeThroatFillGeometry(
  curve: CurveSample[],
  side: -1 | 1,
  dirToLoop: -1 | 1,
  yOffset: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const zInner = side * (ROAD_HALF_WIDTH - 0.3);
  const windingSign = dirToLoop * side;

  for (const p of curve) {
    positions.push(p.x, p.y + yOffset, zInner);
    positions.push(p.x, p.y + yOffset, p.z);
  }

  for (let i = 0; i < curve.length - 1; i++) {
    const i0 = i * 2;
    const i1 = (i + 1) * 2;
    if (windingSign > 0) {
      indices.push(i0, i0 + 1, i1);
      indices.push(i0 + 1, i1 + 1, i1);
    } else {
      indices.push(i0, i1, i0 + 1);
      indices.push(i0 + 1, i1, i1 + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function addBridgeStructure(
  roadReceiverGeos: THREE.BufferGeometry[],
  curbReceiverGeos: THREE.BufferGeometry[],
  curbCasterGeos: THREE.BufferGeometry[],
  railCasterGeos: THREE.BufferGeometry[],
  colliders: CircleCollider[],
  wallColliders: WallCollider[],
): void {
  const archSpan = BRIDGE_ARCH_END_X - BRIDGE_ARCH_START_X;
  const railZ = ROAD_HALF_WIDTH + 0.25;
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);

  // Continuous bridge deck under-slab across the full arch span
  const deckSteps = 22;
  for (let i = 0; i < deckSteps; i++) {
    const x0 = BRIDGE_ARCH_START_X + (archSpan * i) / deckSteps;
    const x1 = BRIDGE_ARCH_START_X + (archSpan * (i + 1)) / deckSteps;
    const y0 = getBridgeDeckY(x0);
    const y1 = getBridgeDeckY(x1);
    const mx = (x0 + x1) * 0.5;
    const my = (y0 + y1) * 0.5;
    const segLen = Math.hypot(x1 - x0, y1 - y0) + 0.06;
    const tilt = Math.atan2(y1 - y0, x1 - x0);

    const deckGeo = new THREE.BoxGeometry(segLen, 0.42, (ROAD_HALF_WIDTH + CURB_WIDTH) * 2);
    pos.set(mx, my - 0.21, 0);
    euler.set(0, 0, tilt);
    quat.setFromEuler(euler);
    matrix.compose(pos, quat, one);
    deckGeo.applyMatrix4(matrix);
    curbCasterGeos.push(deckGeo);
  }

  // Straight bridge parapets between the flared T-junction wing walls
  const straightStart = BRIDGE_ARCH_START_X + BRIDGE_FLARE_LEN;
  const straightEnd = BRIDGE_ARCH_END_X - BRIDGE_FLARE_LEN;
  const straightSpan = straightEnd - straightStart;
  const parapetSteps = 16;

  for (let i = 0; i < parapetSteps; i++) {
    const x0 = straightStart + (straightSpan * i) / parapetSteps;
    const x1 = straightStart + (straightSpan * (i + 1)) / parapetSteps;
    const y0 = getBridgeDeckY(x0);
    const y1 = getBridgeDeckY(x1);
    const mx = (x0 + x1) * 0.5;
    const my = (y0 + y1) * 0.5;
    const segLen = Math.hypot(x1 - x0, y1 - y0) + 0.05;
    const tilt = Math.atan2(y1 - y0, x1 - x0);
    euler.set(0, 0, tilt);
    quat.setFromEuler(euler);

    for (const side of [-1, 1]) {
      const parapetGeo = new THREE.BoxGeometry(segLen, 0.58, 0.34);
      pos.set(mx, my + 0.28, side * railZ);
      matrix.compose(pos, quat, one);
      parapetGeo.applyMatrix4(matrix);
      railCasterGeos.push(parapetGeo);
      wallColliders.push({
        ax: x0,
        ay: y0,
        az: side * railZ,
        bx: x1,
        by: y1,
        bz: side * railZ,
        halfThickness: 0.17,
      });
    }
  }

  // Curved roadside wing walls + curved side white strips + seamless road fills at all 4 T-junction corners
  const flareZLimit = ROAD_HALF_WIDTH + 0.25 + BRIDGE_FLARE_LEN;
  const junctions: {
    xStart: number;
    dirToLoop: -1 | 1;
    samples: RoadSample[];
    isEastLoop: boolean;
  }[] = [
    {
      xStart: straightStart,
      dirToLoop: -1,
      samples: WEST_LOOP_SAMPLES,
      isEastLoop: false,
    },
    {
      xStart: straightEnd,
      dirToLoop: 1,
      samples: EAST_LOOP_SAMPLES,
      isEastLoop: true,
    },
  ];

  for (const junction of junctions) {
    for (const side of [-1, 1] as const) {
      const loopEndPt = getLoopPointAtZ(junction.samples, junction.isEastLoop, side * flareZLimit);
      const curve = sampleJunctionInnerCurve(
        junction.xStart,
        side,
        junction.dirToLoop,
        loopEndPt,
        14,
      );

      railCasterGeos.push(createCurvedWingWallGeometry(curve, wallColliders));
      curbReceiverGeos.push(createCurvedWhiteStripGeometry(curve, side, junction.dirToLoop, 0.01));
      curbCasterGeos.push(createApronSkirtGeometry(curve, side, junction.dirToLoop, 0.01));
      roadReceiverGeos.push(createBridgeThroatFillGeometry(curve, side, junction.dirToLoop, 0.03));
      roadReceiverGeos.push(
        createJunctionRoadFillGeometry(
          curve,
          junction.samples,
          junction.isEastLoop,
          side,
          junction.dirToLoop,
          0.03,
        ),
      );
    }
  }

  // Concrete support pillars anchored into the riverbed
  const pillarFractions = [0.24, 0.5, 0.76];
  quat.identity();
  for (const f of pillarFractions) {
    const px = BRIDGE_ARCH_START_X + archSpan * f;
    const deckY = getBridgeDeckY(px);
    const pillarHeight = deckY + 2.8;
    for (const pz of [-2.8, 2.8]) {
      const pillarGeo = new THREE.CylinderGeometry(0.48, 0.62, pillarHeight, 6);
      pos.set(px, deckY - pillarHeight * 0.5 - 0.2, pz);
      matrix.compose(pos, quat, one);
      pillarGeo.applyMatrix4(matrix);
      curbCasterGeos.push(pillarGeo);
      colliders.push({
        x: px,
        z: pz,
        radius: 0.62,
        minY: -3.0,
        maxY: deckY - 1.35,
      });
    }
  }
}

/** Builds merged concrete road loops, raised light-concrete curbs, dashed markings, and the river bridge. */
export function createRoads(scene: THREE.Scene): {
  colliders: CircleCollider[];
  wallColliders: WallCollider[];
} {
  const group = new THREE.Group();
  group.name = 'Roads';
  const colliders: CircleCollider[] = [];
  const wallColliders: WallCollider[] = [];

  const roadMat = new THREE.MeshStandardMaterial({
    color: '#7f868e',
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const curbMat = new THREE.MeshStandardMaterial({
    color: '#c2c7cc',
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -0.5,
    polygonOffsetUnits: -0.5,
  });

  const dashMat = new THREE.MeshStandardMaterial({
    color: '#f5e7b2',
    roughness: 0.75,
    metalness: 0,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const roadReceiverGeos: THREE.BufferGeometry[] = [];
  const curbReceiverGeos: THREE.BufferGeometry[] = [];
  const curbCasterGeos: THREE.BufferGeometry[] = [];
  const railCasterGeos: THREE.BufferGeometry[] = [];
  const dashMatrices: THREE.Matrix4[] = [];

  const flareZLimit = ROAD_HALF_WIDTH + 0.25 + BRIDGE_FLARE_LEN;

  const loopConfigs: { samples: RoadSample[]; isEastLoop: boolean }[] = [
    { samples: EAST_LOOP_SAMPLES, isEastLoop: true },
    { samples: WEST_LOOP_SAMPLES, isEastLoop: false },
  ];

  const connectorOpeningZ = ROAD_HALF_WIDTH + 0.35;
  for (const cfg of loopConfigs) {
    const skipOuterSpur = (a: RoadSample, b: RoadSample): boolean =>
      isCurbInsideRoad(a, b, -1, ROAD_HALF_WIDTH, COVERED_BRIDGE_SAMPLES, ROAD_HALF_WIDTH) ||
      (cfg.isEastLoop &&
        isCurbInsideRoad(a, b, -1, ROAD_HALF_WIDTH, SOUTH_CONNECTOR_SAMPLES, ROAD_HALF_WIDTH));

    curbReceiverGeos.push(
      createCurbGeometry(
        cfg.samples,
        true,
        ROAD_HALF_WIDTH,
        1,
        0.01,
        undefined,
        CURB_WIDTH,
        (a, b) => {
          const onRiverHalf = cfg.isEastLoop ? a.x < 30 && b.x < 30 : a.x > -30 && b.x > -30;
          return onRiverHalf ? clipRoadSegmentAtZ(a, b, flareZLimit) : [a, b];
        },
      ),
      createCurbGeometry(
        cfg.samples,
        true,
        ROAD_HALF_WIDTH,
        -1,
        0.01,
        skipOuterSpur,
        CURB_WIDTH,
        (a, b) => {
          const onOuterHalf = cfg.isEastLoop ? a.x > 52 && b.x > 52 : a.x < -52 && b.x < -52;
          return onOuterHalf ? clipRoadSegmentAtZ(a, b, connectorOpeningZ) : [a, b];
        },
      ),
    );

    roadReceiverGeos.push(
      createRibbonGeometry(cfg.samples, true, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.03),
    );

    collectDashedLineMatrices(dashMatrices, cfg.samples, true, {
      skipSample: (mx, mz) => Math.abs(mx) > 56 && Math.abs(mz) < ROAD_HALF_WIDTH + 1.2,
    });
  }

  // Bridge road surface across full span + bridge curb along straight span
  roadReceiverGeos.push(
    createRibbonGeometry(BRIDGE_SAMPLES, false, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.03),
  );

  const straightStart = BRIDGE_ARCH_START_X + BRIDGE_FLARE_LEN;
  const straightEnd = BRIDGE_ARCH_END_X - BRIDGE_FLARE_LEN;
  const bridgeCurbSamples: RoadSample[] = [];
  const curbSteps = 16;
  for (let i = 0; i <= curbSteps; i++) {
    const x = straightStart + ((straightEnd - straightStart) * i) / curbSteps;
    bridgeCurbSamples.push({
      x,
      z: 0,
      y: getBridgeDeckY(x),
      tx: 1,
      tz: 0,
      isBridge: true,
    });
  }
  curbReceiverGeos.push(
    createRibbonGeometry(
      bridgeCurbSamples,
      false,
      -(ROAD_HALF_WIDTH + CURB_WIDTH),
      ROAD_HALF_WIDTH + CURB_WIDTH,
      0.01,
    ),
  );

  collectDashedLineMatrices(dashMatrices, BRIDGE_SAMPLES, false, {
    skipSample: (mx) => mx < BRIDGE_ARCH_START_X || mx > BRIDGE_ARCH_END_X,
  });
  addBridgeStructure(
    roadReceiverGeos,
    curbReceiverGeos,
    curbCasterGeos,
    railCasterGeos,
    colliders,
    wallColliders,
  );

  addMergedMesh(group, roadReceiverGeos, roadMat, false);
  addMergedMesh(group, curbReceiverGeos, curbMat, false);
  addMergedMesh(group, curbCasterGeos, curbMat, true);
  addMergedMesh(group, railCasterGeos, roadMat, true);

  const instancedDashes = buildInstancedDashes(dashMatrices, dashMat);
  if (instancedDashes) {
    group.add(instancedDashes);
  }

  scene.add(group);
  return { colliders, wallColliders };
}
