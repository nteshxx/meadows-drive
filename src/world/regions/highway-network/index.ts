import * as THREE from 'three';
import type { RoadSample } from '../../../types/world';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import {
  addGuardrailAlongSamples,
  addSplineBridgeSupports,
  buildInstancedDashes,
  clipRoadSegmentAtZ,
  collectDashedLineMatrices,
  createCurbGeometry,
  createRibbonGeometry,
  createSolidStripeGeometry,
} from '../../shared/roadBuilder';
import { buildHighwayGantries } from '../../shared/signageBuilder';
import {
  EAST_CONNECTOR_SAMPLES,
  HIGHWAY_HALF_WIDTH,
  HIGHWAY_RING_SAMPLES,
  MOUNTAIN_BRIDGE_SAMPLES,
  NORTH_EAST_CONNECTOR_SAMPLES,
  NORTH_WEST_CONNECTOR_SAMPLES,
  ROAD_HALF_WIDTH,
  SOUTH_CONNECTOR_SAMPLES,
  WEST_CONNECTOR_SAMPLES,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { HIGHWAY_GANTRY_SPECS } from './signs';

function isNearPoint(s: RoadSample, px: number, pz: number, radius: number): boolean {
  const dx = s.x - px;
  const dz = s.z - pz;
  return dx * dx + dz * dz <= radius * radius;
}

function minDistSqToSamples(samples: readonly RoadSample[], x: number, z: number): number {
  let best = Infinity;
  for (const s of samples) {
    const dSq = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (dSq < best) best = dSq;
  }
  return best;
}

function isNearAnyJunction(
  a: RoadSample,
  b: RoadSample,
  junctions: readonly [number, number][],
  radius: number,
): boolean {
  for (const [jx, jz] of junctions) {
    if (isNearPoint(a, jx, jz, radius) || isNearPoint(b, jx, jz, radius)) {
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

    // 4-Lane Grand Highway Ring
    highwayGeos.push(
      createRibbonGeometry(
        HIGHWAY_RING_SAMPLES,
        true,
        -HIGHWAY_HALF_WIDTH,
        HIGHWAY_HALF_WIDTH,
        0.034,
      ),
    );

    // Double yellow solid center divider
    yellowLineGeos.push(
      createSolidStripeGeometry(HIGHWAY_RING_SAMPLES, true, -0.22, 0.085, 0.052),
      createSolidStripeGeometry(HIGHWAY_RING_SAMPLES, true, 0.22, 0.085, 0.052),
    );

    // White dashed lane dividers (2 lanes per direction)
    collectDashedLineMatrices(whiteDashMatrices, HIGHWAY_RING_SAMPLES, true, {
      lateralOffset: -4.2,
      spacing: 4.8,
      yOffset: 0.052,
    });
    collectDashedLineMatrices(whiteDashMatrices, HIGHWAY_RING_SAMPLES, true, {
      lateralOffset: 4.2,
      spacing: 4.8,
      yOffset: 0.052,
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

    // Highway bridge decks, piers, and guardrails over river crossings + outer curves
    addSplineBridgeSupports(HIGHWAY_RING_SAMPLES, true, HIGHWAY_HALF_WIDTH, slabGeos, slabGeos);

    addGuardrailAlongSamples(
      railGeos,
      postMatrices,
      HIGHWAY_RING_SAMPLES,
      true,
      HIGHWAY_HALF_WIDTH + 0.25,
      (a, b) => a.isBridge && b.isBridge,
    );
    addGuardrailAlongSamples(
      railGeos,
      postMatrices,
      HIGHWAY_RING_SAMPLES,
      true,
      -(HIGHWAY_HALF_WIDTH + 0.25),
      (a, b) => a.isBridge && b.isBridge,
    );

    // 2-Lane Connector Roads (asphalt tucked cleanly beneath highway/loop; curbs & dashes clipped at junctions)
    const hwyEdgeDistSq = (HIGHWAY_HALF_WIDTH + 0.15) ** 2;
    const isCurbInsideHighway = (a: RoadSample, b: RoadSample, side: -1 | 1): boolean => {
      const check = (s: RoadSample): boolean => {
        const cx = s.x + -s.tz * side * ROAD_HALF_WIDTH;
        const cz = s.z + s.tx * side * ROAD_HALF_WIDTH;
        return minDistSqToSamples(HIGHWAY_RING_SAMPLES, cx, cz) < hwyEdgeDistSq;
      };
      return check(a) || check(b);
    };

    const connectorGroups: {
      samples: readonly RoadSample[];
      insideJunction: (x: number, z: number) => boolean;
      clipCurbByHighway?: boolean;
    }[] = [
      {
        samples: EAST_CONNECTOR_SAMPLES,
        insideJunction: (x) => x < 68.5 || x > 142 - HIGHWAY_HALF_WIDTH - 0.4,
      },
      {
        samples: WEST_CONNECTOR_SAMPLES,
        insideJunction: (x) => x > -68.5 || Math.abs(x + 142) < HIGHWAY_HALF_WIDTH + 0.4,
      },
      {
        samples: NORTH_EAST_CONNECTOR_SAMPLES,
        insideJunction: (x, z) => minDistSqToSamples(HIGHWAY_RING_SAMPLES, x, z) < hwyEdgeDistSq,
        clipCurbByHighway: true,
      },
      {
        samples: NORTH_WEST_CONNECTOR_SAMPLES,
        insideJunction: (x, z) => minDistSqToSamples(HIGHWAY_RING_SAMPLES, x, z) < hwyEdgeDistSq,
        clipCurbByHighway: true,
      },
      {
        samples: SOUTH_CONNECTOR_SAMPLES,
        insideJunction: (x, z) => minDistSqToSamples(HIGHWAY_RING_SAMPLES, x, z) < hwyEdgeDistSq,
        clipCurbByHighway: true,
      },
    ];

    for (const cfg of connectorGroups) {
      roadGeos.push(
        createRibbonGeometry(cfg.samples, false, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.026),
      );
      const makeSkipCurb = (side: -1 | 1) => (a: RoadSample, b: RoadSample) =>
        cfg.clipCurbByHighway
          ? isCurbInsideHighway(a, b, side)
          : cfg.insideJunction(a.x, a.z) || cfg.insideJunction(b.x, b.z);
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

    const addMerged = (
      geos: THREE.BufferGeometry[],
      mat: THREE.Material,
      castShadow: boolean,
    ): void => {
      const merged = mergeAndDisposeGeometries(geos);
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      group.add(mesh);
    };

    addMerged(highwayGeos, highwayMat, false);
    addMerged(roadGeos, roadMat, false);
    addMerged(curbGeos, curbMat, false);
    addMerged(slabGeos, curbMat, true);
    addMerged(yellowLineGeos, yellowLineMat, false);
    addMerged(railGeos, railMat, true);

    const whiteDashes = buildInstancedDashes(whiteDashMatrices, whiteDashMat, 2.2, 0.22);
    if (whiteDashes) group.add(whiteDashes);

    const yellowDashes = buildInstancedDashes(yellowDashMatrices, yellowLineMat, 1.9, 0.24);
    if (yellowDashes) group.add(yellowDashes);

    if (postMatrices.length > 0) {
      const postGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.68, 6);
      const postsMesh = new THREE.InstancedMesh(postGeo, railMat, postMatrices.length);
      for (let i = 0; i < postMatrices.length; i++) {
        const m = postMatrices[i];
        if (m) postsMesh.setMatrixAt(i, m);
      }
      postsMesh.castShadow = true;
      postsMesh.receiveShadow = true;
      postsMesh.instanceMatrix.needsUpdate = true;
      postsMesh.computeBoundingSphere();
      postsMesh.frustumCulled = false;
      group.add(postsMesh);
    }

    scene.add(group);

    const signColliders = buildHighwayGantries(scene, HIGHWAY_GANTRY_SPECS);
    return { colliders: signColliders };
  },
};
