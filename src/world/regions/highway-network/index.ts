import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import { addMergedMesh } from '../../shared/geometryMerge';
import {
  buildInstancedDashes,
  collectDashedLineMatrices,
  createCurbGeometry,
  createRibbonGeometry,
  isCurbInsideRoad,
  minDistSqToSamples,
} from '../../shared/roadBuilder';
import {
  COASTAL_LOOP_SAMPLES,
  DESERT_HIGHWAY_SAMPLES,
  EAST_CONNECTOR_SAMPLES,
  MEADOWS_LOOP_SAMPLES,
  MOUNTAIN_BRIDGE_SAMPLES,
  ROAD_HALF_WIDTH,
  SNOW_LOOP_SAMPLES,
  SOUTH_CONNECTOR_SAMPLES,
  WEST_CONNECTOR_SAMPLES,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';

export const highwayNetworkRegion: RegionDefinition = {
  id: 'meadows',
  name: 'Road Connectors',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'RoadConnectors';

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

    const roadGeos: THREE.BufferGeometry[] = [];
    const curbGeos: THREE.BufferGeometry[] = [];
    const yellowDashMatrices: THREE.Matrix4[] = [];

    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    // 2-Lane Connector Roads (curbs & dashes clipped cleanly at loop and spur junctions)
    const roadEdgeDistSq = (ROAD_HALF_WIDTH + 0.25) ** 2;

    const connectorGroups: {
      samples: readonly RoadSample[];
      insideJunction: (x: number, z: number) => boolean;
      targetSamples?: readonly RoadSample[];
      extraJunctionSamples?: readonly (readonly RoadSample[])[];
    }[] = [
      {
        samples: EAST_CONNECTOR_SAMPLES,
        insideJunction: (x, z) =>
          x < 68.5 ||
          x > 149.4 ||
          minDistSqToSamples(MOUNTAIN_BRIDGE_SAMPLES, x, z) < roadEdgeDistSq ||
          minDistSqToSamples(DESERT_HIGHWAY_SAMPLES, x, z) < roadEdgeDistSq,
        extraJunctionSamples: [MOUNTAIN_BRIDGE_SAMPLES, DESERT_HIGHWAY_SAMPLES],
      },
      {
        samples: WEST_CONNECTOR_SAMPLES,
        insideJunction: (x, z) =>
          x > -68.5 || minDistSqToSamples(SNOW_LOOP_SAMPLES, x, z) < roadEdgeDistSq,
        targetSamples: SNOW_LOOP_SAMPLES,
      },
      {
        samples: SOUTH_CONNECTOR_SAMPLES,
        insideJunction: (x, z) =>
          minDistSqToSamples(MEADOWS_LOOP_SAMPLES, x, z) < roadEdgeDistSq ||
          minDistSqToSamples(COASTAL_LOOP_SAMPLES, x, z) < roadEdgeDistSq,
        targetSamples: COASTAL_LOOP_SAMPLES,
        extraJunctionSamples: [MEADOWS_LOOP_SAMPLES],
      },
    ];

    for (const cfg of connectorGroups) {
      roadGeos.push(
        createRibbonGeometry(cfg.samples, false, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.025),
      );
      const makeSkipCurb = (side: -1 | 1) => (a: RoadSample, b: RoadSample) => {
        if (
          cfg.targetSamples &&
          isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, cfg.targetSamples, ROAD_HALF_WIDTH)
        ) {
          return true;
        }
        if (cfg.extraJunctionSamples) {
          for (const extra of cfg.extraJunctionSamples) {
            if (isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, extra, ROAD_HALF_WIDTH)) {
              return true;
            }
          }
        }
        return cfg.insideJunction(a.x, a.z) || cfg.insideJunction(b.x, b.z);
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

    addMergedMesh(group, roadGeos, roadMat, false);
    addMergedMesh(group, curbGeos, curbMat, false);

    const yellowDashes = buildInstancedDashes(yellowDashMatrices, yellowLineMat, 1.9, 0.24);
    if (yellowDashes) group.add(yellowDashes);

    scene.add(group);

    return { colliders, wallColliders };
  },
};
