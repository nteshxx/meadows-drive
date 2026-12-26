import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import { buildInstancedMesh } from '../../shared/foliageFactory';
import { addMergedMesh } from '../../shared/geometryMerge';
import {
  addGuardrailAlongSamples,
  addSplineBridgeSupports,
  buildInstancedDashes,
  clipRoadSegmentAtZ,
  collectDashedLineMatrices,
  createCurbGeometry,
  createRibbonGeometry,
  isCurbInsideRoad,
  minDistSqToSamples,
} from '../../shared/roadBuilder';
import {
  CITY_MEADOWS_CONNECTOR_SAMPLES,
  COVERED_BRIDGE_MAX_X,
  COVERED_BRIDGE_MIN_X,
  CURB_WIDTH,
  EAST_CONNECTOR_SAMPLES,
  MEADOWS_LOOP_SAMPLES,
  ROAD_HALF_WIDTH,
  SOUTH_CONNECTOR_SAMPLES,
  WEST_CONNECTOR_SAMPLES,
} from '../../terrainMath';

function isInsideCoveredBridge(s: RoadSample): boolean {
  return s.z < 0 && s.x > COVERED_BRIDGE_MIN_X + 0.4 && s.x < COVERED_BRIDGE_MAX_X - 0.4;
}

/** Builds the single full-circle Sunny Meadows concrete road loop, curbs, dashed markings, and south river arch bridge. */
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

  const railMat = new THREE.MeshStandardMaterial({
    color: '#cfd6de',
    roughness: 0.55,
    metalness: 0.35,
    flatShading: true,
  });

  const roadReceiverGeos: THREE.BufferGeometry[] = [];
  const curbReceiverGeos: THREE.BufferGeometry[] = [];
  const slabCasterGeos: THREE.BufferGeometry[] = [];
  const railCasterGeos: THREE.BufferGeometry[] = [];
  const dashMatrices: THREE.Matrix4[] = [];
  const postMatrices: THREE.Matrix4[] = [];

  const connectorOpeningZ = ROAD_HALF_WIDTH + 0.35;
  const junctionDistSq = (ROAD_HALF_WIDTH + 0.6) ** 2;

  const skipInnerCurb = (a: RoadSample, b: RoadSample): boolean =>
    isInsideCoveredBridge(a) && isInsideCoveredBridge(b);

  const skipOuterCurb = (a: RoadSample, b: RoadSample): boolean =>
    (isInsideCoveredBridge(a) && isInsideCoveredBridge(b)) ||
    isCurbInsideRoad(a, b, 1, ROAD_HALF_WIDTH, SOUTH_CONNECTOR_SAMPLES, ROAD_HALF_WIDTH) ||
    isCurbInsideRoad(a, b, 1, ROAD_HALF_WIDTH, CITY_MEADOWS_CONNECTOR_SAMPLES, ROAD_HALF_WIDTH);

  roadReceiverGeos.push(
    createRibbonGeometry(
      MEADOWS_LOOP_SAMPLES,
      true,
      -ROAD_HALF_WIDTH,
      ROAD_HALF_WIDTH,
      0.03,
      2,
      (a, b) => isInsideCoveredBridge(a) && isInsideCoveredBridge(b),
    ),
  );

  // Outer curb (side = 1 on CCW loop): clipped cleanly at East/West/South connector mouths and inside Covered Bridge
  curbReceiverGeos.push(
    createCurbGeometry(
      MEADOWS_LOOP_SAMPLES,
      true,
      ROAD_HALF_WIDTH,
      1,
      0.01,
      skipOuterCurb,
      CURB_WIDTH,
      (a, b) =>
        Math.abs(a.z) < 10 && Math.abs(b.z) < 10
          ? clipRoadSegmentAtZ(a, b, connectorOpeningZ)
          : [a, b],
    ),
    // Inner curb (side = -1 on CCW loop): continuous around inner meadow except inside Covered Bridge
    createCurbGeometry(
      MEADOWS_LOOP_SAMPLES,
      true,
      ROAD_HALF_WIDTH,
      -1,
      0.01,
      skipInnerCurb,
      CURB_WIDTH,
    ),
  );

  collectDashedLineMatrices(dashMatrices, MEADOWS_LOOP_SAMPLES, true, {
    skipSample: (mx, mz) =>
      (mz < 0 && mx >= COVERED_BRIDGE_MIN_X && mx <= COVERED_BRIDGE_MAX_X) ||
      minDistSqToSamples(EAST_CONNECTOR_SAMPLES, mx, mz) < junctionDistSq ||
      minDistSqToSamples(WEST_CONNECTOR_SAMPLES, mx, mz) < junctionDistSq ||
      minDistSqToSamples(SOUTH_CONNECTOR_SAMPLES, mx, mz) < junctionDistSq ||
      minDistSqToSamples(CITY_MEADOWS_CONNECTOR_SAMPLES, mx, mz) < junctionDistSq,
  });

  // Southern river arch bridge supports & guardrails along the south arc (z > 30)
  const southArcSamples = MEADOWS_LOOP_SAMPLES.filter((s) => s.z > 30);
  addSplineBridgeSupports(
    southArcSamples,
    false,
    ROAD_HALF_WIDTH,
    slabCasterGeos,
    slabCasterGeos,
    undefined,
    colliders,
  );
  for (const side of [-1, 1] as const) {
    addGuardrailAlongSamples(
      railCasterGeos,
      postMatrices,
      southArcSamples,
      false,
      side * (ROAD_HALF_WIDTH + 0.25),
      (a, b) => a.isBridge && b.isBridge,
      wallColliders,
    );
  }

  addMergedMesh(group, roadReceiverGeos, roadMat, false);
  addMergedMesh(group, curbReceiverGeos, curbMat, false);
  addMergedMesh(group, slabCasterGeos, curbMat, true);
  addMergedMesh(group, railCasterGeos, railMat, true);

  const instancedDashes = buildInstancedDashes(dashMatrices, dashMat);
  if (instancedDashes) group.add(instancedDashes);

  if (postMatrices.length > 0) {
    const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.68, 6);
    const posts = buildInstancedMesh(postGeo, railMat, postMatrices);
    if (posts) group.add(posts);
  }

  scene.add(group);
  return { colliders, wallColliders };
}
