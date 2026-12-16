import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import {
  buildInstancedMesh,
  buildPineTrees,
  buildRocks,
  type PropPlacement,
  type RockPlacement,
} from '../../shared/foliageFactory';
import { addMergedMesh } from '../../shared/geometryMerge';
import {
  addGuardrailAlongSamples,
  addSplineBridgeSupports,
  buildInstancedDashes,
  collectDashedLineMatrices,
  createCurbGeometry,
  createRibbonGeometry,
  isCurbInsideRoad,
  minDistSqToSamples,
} from '../../shared/roadBuilder';
import {
  createSeededRandom,
  getRoadProximity,
  getTerrainHeight,
  HIGHWAY_HALF_WIDTH,
  HIGHWAY_RING_SAMPLES,
  HILL_TUNNEL_SAMPLES,
  isNearPoint,
  MOUNTAIN_BRIDGE_SAMPLES,
  MOUNTAIN_OVERLOOK,
  MOUNTAIN_SWITCHBACK_SAMPLES,
  NORTH_EAST_CONNECTOR_SAMPLES,
  PINE_FOREST_LOOP_SAMPLES,
  ROAD_HALF_WIDTH,
  TUNNEL_EAST_APPROACH_SAMPLES,
  TUNNEL_WEST_APPROACH_SAMPLES,
  TUNNEL_Z,
  WATER_LEVEL,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { createMountainLandmarks } from './landmarks';

export const mountainRegion: RegionDefinition = {
  id: 'mountains',
  name: 'Alpine Switchbacks',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'MountainRegion';
    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    const roadMat = new THREE.MeshStandardMaterial({
      color: '#767d85',
      roughness: 0.9,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const curbMat = new THREE.MeshStandardMaterial({
      color: '#b8bec5',
      roughness: 0.88,
      metalness: 0.03,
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

    const roadGeos: THREE.BufferGeometry[] = [];
    const curbGeos: THREE.BufferGeometry[] = [];
    const slabGeos: THREE.BufferGeometry[] = [];
    const railGeos: THREE.BufferGeometry[] = [];
    const dashMatrices: THREE.Matrix4[] = [];
    const postMatrices: THREE.Matrix4[] = [];

    // Switchbacks roadbed, curbs (open at tunnel junction x=44,z=-212 & connector start), dashes, and cliffside guardrails
    roadGeos.push(
      createRibbonGeometry(
        MOUNTAIN_SWITCHBACK_SAMPLES,
        false,
        -ROAD_HALF_WIDTH,
        ROAD_HALF_WIDTH,
        0.03,
      ),
    );
    curbGeos.push(
      createCurbGeometry(
        MOUNTAIN_SWITCHBACK_SAMPLES,
        false,
        ROAD_HALF_WIDTH,
        1,
        0.01,
        (a, b) =>
          isCurbInsideRoad(a, b, 1, ROAD_HALF_WIDTH, NORTH_EAST_CONNECTOR_SAMPLES, ROAD_HALF_WIDTH),
      ),
      createCurbGeometry(
        MOUNTAIN_SWITCHBACK_SAMPLES,
        false,
        ROAD_HALF_WIDTH,
        -1,
        0.01,
        (a, b) =>
          isCurbInsideRoad(a, b, -1, ROAD_HALF_WIDTH, TUNNEL_EAST_APPROACH_SAMPLES, ROAD_HALF_WIDTH) ||
          isCurbInsideRoad(a, b, -1, ROAD_HALF_WIDTH, NORTH_EAST_CONNECTOR_SAMPLES, ROAD_HALF_WIDTH),
      ),
    );
    collectDashedLineMatrices(dashMatrices, MOUNTAIN_SWITCHBACK_SAMPLES, false);

    for (const side of [-1, 1] as const) {
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        MOUNTAIN_SWITCHBACK_SAMPLES,
        false,
        side * (ROAD_HALF_WIDTH + 0.25),
        (a, b) => a.y > 2.8 && b.y > 2.8 && a.y < 16.0,
        wallColliders,
      );
    }

    // Elevated Mountain Overpass Bridge curving smoothly into the Grand Highway southbound outer lane
    const hwyEdgeDistSq = (HIGHWAY_HALF_WIDTH + 0.15) ** 2;
    const isBridgeCurbInsideHighway = (a: RoadSample, b: RoadSample, side: -1 | 1): boolean => {
      const check = (s: RoadSample): boolean => {
        const cx = s.x + -s.tz * side * ROAD_HALF_WIDTH;
        const cz = s.z + s.tx * side * ROAD_HALF_WIDTH;
        return minDistSqToSamples(HIGHWAY_RING_SAMPLES, cx, cz) < hwyEdgeDistSq;
      };
      return check(a) || check(b);
    };
    const skipBridgeCurb =
      (side: -1 | 1) =>
      (a: RoadSample, b: RoadSample): boolean =>
        isNearPoint(a.x, a.z, 6, -262, ROAD_HALF_WIDTH + 0.35) ||
        isNearPoint(b.x, b.z, 6, -262, ROAD_HALF_WIDTH + 0.35) ||
        isBridgeCurbInsideHighway(a, b, side);

    roadGeos.push(
      createRibbonGeometry(
        MOUNTAIN_BRIDGE_SAMPLES,
        false,
        -ROAD_HALF_WIDTH,
        ROAD_HALF_WIDTH,
        0.026,
      ),
    );
    curbGeos.push(
      createCurbGeometry(
        MOUNTAIN_BRIDGE_SAMPLES,
        false,
        ROAD_HALF_WIDTH,
        -1,
        0.01,
        skipBridgeCurb(-1),
      ),
      createCurbGeometry(
        MOUNTAIN_BRIDGE_SAMPLES,
        false,
        ROAD_HALF_WIDTH,
        1,
        0.01,
        skipBridgeCurb(1),
      ),
    );
    collectDashedLineMatrices(dashMatrices, MOUNTAIN_BRIDGE_SAMPLES, false, {
      skipSample: (mx, mz) => minDistSqToSamples(HIGHWAY_RING_SAMPLES, mx, mz) < hwyEdgeDistSq,
    });
    addSplineBridgeSupports(
      MOUNTAIN_BRIDGE_SAMPLES,
      false,
      ROAD_HALF_WIDTH,
      slabGeos,
      slabGeos,
      (sample) =>
        MOUNTAIN_SWITCHBACK_SAMPLES.some((sw) => isNearPoint(sample.x, sample.z, sw.x, sw.z, 8.8)),
      colliders,
    );
    for (const side of [-1, 1] as const) {
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        MOUNTAIN_BRIDGE_SAMPLES,
        false,
        side * (ROAD_HALF_WIDTH + 0.25),
        (a, b) => a.isBridge && b.isBridge,
        wallColliders,
      );
    }

    // Tunnel approach ramps and interior tunnel roadbed (curbs & dashes clipped cleanly at loops)
    const loopEdgeDistSq = (ROAD_HALF_WIDTH + 0.35) ** 2;
    const tunnelParts: {
      samples: readonly RoadSample[];
      yOffset: number;
      targetLoop?: readonly RoadSample[];
    }[] = [
      { samples: TUNNEL_WEST_APPROACH_SAMPLES, yOffset: 0.024, targetLoop: PINE_FOREST_LOOP_SAMPLES },
      { samples: HILL_TUNNEL_SAMPLES, yOffset: 0.028 },
      {
        samples: TUNNEL_EAST_APPROACH_SAMPLES,
        yOffset: 0.024,
        targetLoop: MOUNTAIN_SWITCHBACK_SAMPLES,
      },
    ];
    for (const part of tunnelParts) {
      roadGeos.push(
        createRibbonGeometry(part.samples, false, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, part.yOffset),
      );
      const skipCurb = (side: -1 | 1) => (a: RoadSample, b: RoadSample) =>
        part.targetLoop
          ? isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, part.targetLoop, ROAD_HALF_WIDTH)
          : false;
      curbGeos.push(
        createCurbGeometry(part.samples, false, ROAD_HALF_WIDTH, -1, 0.01, skipCurb(-1)),
        createCurbGeometry(part.samples, false, ROAD_HALF_WIDTH, 1, 0.01, skipCurb(1)),
      );
      collectDashedLineMatrices(dashMatrices, part.samples, false, {
        skipSample: (mx, mz) =>
          part.targetLoop ? minDistSqToSamples(part.targetLoop, mx, mz) < loopEdgeDistSq : false,
      });
    }

    addMergedMesh(group, roadGeos, roadMat, false);
    addMergedMesh(group, curbGeos, curbMat, false);
    addMergedMesh(group, slabGeos, curbMat, true);
    addMergedMesh(group, railGeos, railMat, true);

    const dashes = buildInstancedDashes(dashMatrices, dashMat);
    if (dashes) group.add(dashes);

    if (postMatrices.length > 0) {
      const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.68, 6);
      const posts = buildInstancedMesh(postGeo, railMat, postMatrices);
      if (posts) group.add(posts);
    }

    // Alpine pines and boulders along the mountain ridges
    const rand = createSeededRandom(6633);
    const pinePlacements: PropPlacement[] = [];
    let attempts = 0;

    while (pinePlacements.length < 75 && attempts < 1400) {
      attempts++;
      const x = -28 + rand() * 155;
      const z = -302 + rand() * 140;

      // Keep tunnel portals and bore crest uncluttered near the entrance mouths
      if (Math.abs(z - TUNNEL_Z) < 11 && Math.abs(x) < 32) continue;
      if (isNearPoint(x, z, MOUNTAIN_OVERLOOK.x, MOUNTAIN_OVERLOOK.z, 7)) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 4.2) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.6 || y > 13.5) continue;

      let tooClose = false;
      for (const p of pinePlacements) {
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < 26) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      pinePlacements.push({
        x,
        y,
        z,
        scale: 0.85 + rand() * 0.55,
        yaw: rand() * Math.PI * 2,
      });
    }

    colliders.push(
      ...buildPineTrees(
        group,
        pinePlacements,
        {
          palette: [
            new THREE.Color('#2a6338'),
            new THREE.Color('#357343'),
            new THREE.Color('#235430'),
          ],
        },
        rand,
      ),
    );

    const rockPlacements: RockPlacement[] = [];
    for (let i = 0; i < 46; i++) {
      const x = -28 + rand() * 155;
      const z = -304 + rand() * 140;
      if (Math.abs(z - TUNNEL_Z) < 9 && Math.abs(x) < 30) continue;
      if (isNearPoint(x, z, MOUNTAIN_OVERLOOK.x, MOUNTAIN_OVERLOOK.z, 6)) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 3.2) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.3) continue;

      rockPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 0.7 + rand() * 1.1,
        sy: 0.5 + rand() * 0.8,
        sz: 0.7 + rand() * 1.1,
        rx: rand() * Math.PI,
        yaw: rand() * Math.PI,
        rz: rand() * Math.PI,
      });
    }

    colliders.push(
      ...buildRocks(
        group,
        rockPlacements,
        [new THREE.Color('#7a8086'), new THREE.Color('#686e75'), new THREE.Color('#8e949b')],
        rand,
      ),
    );

    scene.add(group);

    // Landmarks (Hill Tunnel + Mountain Overlook)
    colliders.push(...createMountainLandmarks(scene));

    return { colliders, wallColliders };
  },
};
