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
  createSolidStripeGeometry,
  isCurbInsideRoad,
  minDistSqToSamples,
} from '../../shared/roadBuilder';
import { buildHighwayGantries } from '../../shared/signageBuilder';
import {
  COASTAL_LOOP_SAMPLES,
  DESERT_HIGHWAY_SAMPLES,
  EAST_CONNECTOR_SAMPLES,
  HIGHWAY_HALF_WIDTH,
  HIGHWAY_RING_SAMPLES,
  isNearPoint,
  MOUNTAIN_BRIDGE_SAMPLES,
  NORTH_EAST_CONNECTOR_SAMPLES,
  NORTH_WEST_CONNECTOR_SAMPLES,
  PINE_FOREST_LOOP_SAMPLES,
  ROAD_HALF_WIDTH,
  SNOW_LOOP_SAMPLES,
  SOUTH_CONNECTOR_SAMPLES,
  WEST_CONNECTOR_SAMPLES,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { HIGHWAY_GANTRY_SPECS } from './signs';

function isNearAnyJunction(
  a: RoadSample,
  b: RoadSample,
  junctions: readonly [number, number][],
  radius: number,
): boolean {
  for (const [jx, jz] of junctions) {
    if (isNearPoint(a.x, a.z, jx, jz, radius) || isNearPoint(b.x, b.z, jx, jz, radius)) {
      return true;
    }
  }
  return false;
}

export const highwayNetworkRegion: RegionDefinition = {
  id: 'highway',
  name: 'Grand Highway',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'HighwayNetwork';

    const highwayMat = new THREE.MeshStandardMaterial({
      color: '#5a626b',
      roughness: 0.88,
      metalness: 0.05,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1.5,
      polygonOffsetUnits: -1.5,
    });

    const roadMat = new THREE.MeshStandardMaterial({
      color: '#7f868e',
      roughness: 0.9,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -0.8,
      polygonOffsetUnits: -0.8,
    });

    const curbMat = new THREE.MeshStandardMaterial({
      color: '#c2c7cc',
      roughness: 0.88,
      metalness: 0.02,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -0.4,
      polygonOffsetUnits: -0.4,
    });

    const yellowLineMat = new THREE.MeshStandardMaterial({
      color: '#f5d142',
      roughness: 0.72,
      metalness: 0,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const whiteDashMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 0.72,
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

    const highwayGeos: THREE.BufferGeometry[] = [];
    const roadGeos: THREE.BufferGeometry[] = [];
    const curbGeos: THREE.BufferGeometry[] = [];
    const slabGeos: THREE.BufferGeometry[] = [];
    const yellowLineGeos: THREE.BufferGeometry[] = [];
    const railGeos: THREE.BufferGeometry[] = [];
    const whiteDashMatrices: THREE.Matrix4[] = [];
    const yellowDashMatrices: THREE.Matrix4[] = [];
    const postMatrices: THREE.Matrix4[] = [];

    // 4-Lane Grand Highway Ring (4 cross-strips keep lane lines & center divider free of diagonal twist on sloped curves)
    highwayGeos.push(
      createRibbonGeometry(
        HIGHWAY_RING_SAMPLES,
        true,
        -HIGHWAY_HALF_WIDTH,
        HIGHWAY_HALF_WIDTH,
        0.034,
        4,
      ),
    );

    // Double yellow solid center divider
    yellowLineGeos.push(
      createSolidStripeGeometry(HIGHWAY_RING_SAMPLES, true, -0.22, 0.085, 0.06),
      createSolidStripeGeometry(HIGHWAY_RING_SAMPLES, true, 0.22, 0.085, 0.06),
    );

    // White dashed lane dividers (2 lanes per direction)
    collectDashedLineMatrices(whiteDashMatrices, HIGHWAY_RING_SAMPLES, true, {
      lateralOffset: -4.2,
      spacing: 4.8,
      yOffset: 0.06,
    });
    collectDashedLineMatrices(whiteDashMatrices, HIGHWAY_RING_SAMPLES, true, {
      lateralOffset: 4.2,
      spacing: 4.8,
      yOffset: 0.06,
    });

    const innerJunctions: [number, number][] = [
      [142, 0],
      [-142, 0],
    ];
    const outerJunctions: [number, number][] = [[-142, 0]];
    const mergeRamps: readonly (readonly RoadSample[])[] = [
      NORTH_EAST_CONNECTOR_SAMPLES,
      NORTH_WEST_CONNECTOR_SAMPLES,
      SOUTH_CONNECTOR_SAMPLES,
      MOUNTAIN_BRIDGE_SAMPLES,
      DESERT_HIGHWAY_SAMPLES,
    ];

    const junctionOpenRadius = ROAD_HALF_WIDTH + 1.1;
    const lakeConnectorFlareZ = ROAD_HALF_WIDTH + 3.2;
    const isOuterHighwayMerge = (a: RoadSample, b: RoadSample): boolean => {
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      const tx = (a.tx + b.tx) * 0.5;
      const tz = (a.tz + b.tz) * 0.5;
      const len = Math.hypot(tx, tz) || 1;
      const cx = mx + (-tz / len) * -HIGHWAY_HALF_WIDTH;
      const cz = mz + (tx / len) * -HIGHWAY_HALF_WIDTH;
      const openDistSq = (ROAD_HALF_WIDTH + 0.35) ** 2;
      for (const ramp of mergeRamps) {
        if (minDistSqToSamples(ramp, cx, cz) < openDistSq) return true;
      }
      return false;
    };

    // Inner (+1) and Outer (-1) highway curbs clipped at connector junctions
    curbGeos.push(
      createCurbGeometry(HIGHWAY_RING_SAMPLES, true, HIGHWAY_HALF_WIDTH, 1, 0.012, (a, b) =>
        isNearAnyJunction(a, b, innerJunctions, junctionOpenRadius),
      ),
      createCurbGeometry(
        HIGHWAY_RING_SAMPLES,
        true,
        HIGHWAY_HALF_WIDTH,
        -1,
        0.012,
        (a, b) =>
          isNearAnyJunction(a, b, outerJunctions, junctionOpenRadius) || isOuterHighwayMerge(a, b),
        undefined,
        (a, b) => (a.x > 130 && b.x > 130 ? clipRoadSegmentAtZ(a, b, lakeConnectorFlareZ) : [a, b]),
      ),
    );

    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    // Highway bridge decks, piers, and guardrails over river crossings + outer curves
    addSplineBridgeSupports(
      HIGHWAY_RING_SAMPLES,
      true,
      HIGHWAY_HALF_WIDTH,
      slabGeos,
      slabGeos,
      undefined,
      colliders,
    );

    addGuardrailAlongSamples(
      railGeos,
      postMatrices,
      HIGHWAY_RING_SAMPLES,
      true,
      HIGHWAY_HALF_WIDTH + 0.25,
      (a, b) => a.isBridge && b.isBridge,
      wallColliders,
    );
    addGuardrailAlongSamples(
      railGeos,
      postMatrices,
      HIGHWAY_RING_SAMPLES,
      true,
      -(HIGHWAY_HALF_WIDTH + 0.25),
      (a, b) => a.isBridge && b.isBridge,
      wallColliders,
    );

    // 2-Lane Connector Roads (asphalt tucked cleanly beneath highway/loop; curbs & dashes clipped at junctions)
    const hwyEdgeDistSq = (HIGHWAY_HALF_WIDTH + 0.15) ** 2;
    const roadEdgeDistSq = (ROAD_HALF_WIDTH + 0.25) ** 2;

    const connectorGroups: {
      samples: readonly RoadSample[];
      insideJunction: (x: number, z: number) => boolean;
      targetSamples?: readonly RoadSample[];
      clipCurbByHighway?: boolean;
    }[] = [
      {
        samples: EAST_CONNECTOR_SAMPLES,
        insideJunction: (x) => x < 68.5 || x > 142 - HIGHWAY_HALF_WIDTH - 0.4,
      },
      {
        samples: WEST_CONNECTOR_SAMPLES,
        insideJunction: (x, z) =>
          x > -68.5 ||
          Math.abs(x + 142) < HIGHWAY_HALF_WIDTH + 0.4 ||
          minDistSqToSamples(SNOW_LOOP_SAMPLES, x, z) < roadEdgeDistSq,
        targetSamples: SNOW_LOOP_SAMPLES,
      },
      {
        samples: NORTH_EAST_CONNECTOR_SAMPLES,
        insideJunction: (x, z) => minDistSqToSamples(HIGHWAY_RING_SAMPLES, x, z) < hwyEdgeDistSq,
        clipCurbByHighway: true,
      },
      {
        samples: NORTH_WEST_CONNECTOR_SAMPLES,
        insideJunction: (x, z) =>
          minDistSqToSamples(HIGHWAY_RING_SAMPLES, x, z) < hwyEdgeDistSq ||
          minDistSqToSamples(PINE_FOREST_LOOP_SAMPLES, x, z) < roadEdgeDistSq,
        clipCurbByHighway: true,
        targetSamples: PINE_FOREST_LOOP_SAMPLES,
      },
      {
        samples: SOUTH_CONNECTOR_SAMPLES,
        insideJunction: (x, z) =>
          minDistSqToSamples(HIGHWAY_RING_SAMPLES, x, z) < hwyEdgeDistSq ||
          minDistSqToSamples(COASTAL_LOOP_SAMPLES, x, z) < roadEdgeDistSq,
        clipCurbByHighway: true,
        targetSamples: COASTAL_LOOP_SAMPLES,
      },
    ];

    for (const cfg of connectorGroups) {
      roadGeos.push(
        createRibbonGeometry(cfg.samples, false, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.025),
      );
      const makeSkipCurb = (side: -1 | 1) => (a: RoadSample, b: RoadSample) => {
        if (
          cfg.clipCurbByHighway &&
          isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, HIGHWAY_RING_SAMPLES, HIGHWAY_HALF_WIDTH)
        ) {
          return true;
        }
        if (
          cfg.targetSamples &&
          isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, cfg.targetSamples, ROAD_HALF_WIDTH)
        ) {
          return true;
        }
        return (
          !cfg.clipCurbByHighway && (cfg.insideJunction(a.x, a.z) || cfg.insideJunction(b.x, b.z))
        );
      };
      curbGeos.push(
        createCurbGeometry(cfg.samples, false, ROAD_HALF_WIDTH, -1, 0.01, makeSkipCurb(-1)),
        createCurbGeometry(cfg.samples, false, ROAD_HALF_WIDTH, 1, 0.01, makeSkipCurb(1)),
      );
      collectDashedLineMatrices(yellowDashMatrices, cfg.samples, false, {
        lateralOffset: 0,
        spacing: 4.2,
        yOffset: 0.048,
        skipSample: (mx, mz) => cfg.insideJunction(mx, mz),
      });
    }

    addMergedMesh(group, highwayGeos, highwayMat, false);
    addMergedMesh(group, roadGeos, roadMat, false);
    addMergedMesh(group, curbGeos, curbMat, false);
    addMergedMesh(group, slabGeos, curbMat, true);
    addMergedMesh(group, yellowLineGeos, yellowLineMat, false);
    addMergedMesh(group, railGeos, railMat, true);

    const whiteDashes = buildInstancedDashes(whiteDashMatrices, whiteDashMat, 2.2, 0.22);
    if (whiteDashes) group.add(whiteDashes);

    const yellowDashes = buildInstancedDashes(yellowDashMatrices, yellowLineMat, 1.9, 0.24);
    if (yellowDashes) group.add(yellowDashes);

    if (postMatrices.length > 0) {
      const postGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.68, 6);
      const postsMesh = buildInstancedMesh(postGeo, railMat, postMatrices);
      if (postsMesh) group.add(postsMesh);
    }

    scene.add(group);

    colliders.push(...buildHighwayGantries(scene, HIGHWAY_GANTRY_SPECS));
    return { colliders, wallColliders };
  },
};
