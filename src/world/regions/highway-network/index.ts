import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import { addMergedMesh } from '../../shared/geometryMerge';
import {
  buildInstancedDashes,
  collectDashedLineMatrices,
  conformBranchRibbonToParents,
  createCurbGeometry,
  createRibbonGeometry,
  isCurbInsideRoad,
  minDistSqToSamples,
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  BANK_DRIVEWAY_SAMPLES,
  COASTAL_LOOP_SAMPLES,
  DELTA_SNOW_LINK_SAMPLES,
  DESERT_HIGHWAY_SAMPLES,
  EAST_CONNECTOR_SAMPLES,
  EAST_HIGHWAY_ROUNDABOUT,
  EAST_HIGHWAY_ROUNDABOUT_SAMPLES,
  EAST_LAKE_CONNECTOR_SAMPLES,
  LAKEFRONT_LOOP_SAMPLES,
  MEADOWS_LOOP_SAMPLES,
  MOUNTAIN_BRIDGE_SAMPLES,
  ROAD_BASE_Y,
  ROAD_HALF_WIDTH,
  SNOW_LOOP_SAMPLES,
  SNOW_MEADOWS_ROUNDABOUT,
  SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
  SOUTH_CONNECTOR_SAMPLES,
  STADIUM_DRIVEWAY_SAMPLES,
  WEST_CONNECTOR_SAMPLES,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { buildFourLaneHighway } from './fourLaneHighway';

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

    // 2-Lane Connector Roads (curbs & dashes clipped cleanly at loop and roundabout junctions)
    const roadEdgeDistSq = (ROAD_HALF_WIDTH + 0.25) ** 2;

    const connectorGroups: {
      samples: readonly RoadSample[];
      insideJunction: (x: number, z: number) => boolean;
      targetSamples?: readonly RoadSample[];
      extraJunctionSamples?: readonly (readonly RoadSample[])[];
      trimStart?: readonly RoadSample[];
      trimEnd?: readonly RoadSample[];
      conformParents?: readonly {
        samples: readonly RoadSample[];
        closed: boolean;
        halfWidth: number;
        yOffset: number;
      }[];
    }[] = [
      {
        samples: EAST_CONNECTOR_SAMPLES,
        insideJunction: (x, z) =>
          x < 68.5 ||
          minDistSqToSamples(EAST_HIGHWAY_ROUNDABOUT_SAMPLES, x, z) < roadEdgeDistSq ||
          minDistSqToSamples(MEADOWS_LOOP_SAMPLES, x, z) < roadEdgeDistSq,
        targetSamples: EAST_HIGHWAY_ROUNDABOUT_SAMPLES,
        extraJunctionSamples: [MEADOWS_LOOP_SAMPLES],
        trimEnd: EAST_HIGHWAY_ROUNDABOUT_SAMPLES,
        conformParents: [
          {
            samples: EAST_HIGHWAY_ROUNDABOUT_SAMPLES,
            closed: true,
            halfWidth: EAST_HIGHWAY_ROUNDABOUT.halfWidth,
            yOffset: 0.032,
          },
        ],
      },
      {
        samples: EAST_LAKE_CONNECTOR_SAMPLES,
        insideJunction: (x, z) =>
          minDistSqToSamples(EAST_HIGHWAY_ROUNDABOUT_SAMPLES, x, z) < roadEdgeDistSq ||
          minDistSqToSamples(LAKEFRONT_LOOP_SAMPLES, x, z) < roadEdgeDistSq,
        targetSamples: LAKEFRONT_LOOP_SAMPLES,
        extraJunctionSamples: [EAST_HIGHWAY_ROUNDABOUT_SAMPLES],
        trimStart: EAST_HIGHWAY_ROUNDABOUT_SAMPLES,
        trimEnd: LAKEFRONT_LOOP_SAMPLES,
        conformParents: [
          {
            samples: EAST_HIGHWAY_ROUNDABOUT_SAMPLES,
            closed: true,
            halfWidth: EAST_HIGHWAY_ROUNDABOUT.halfWidth,
            yOffset: 0.032,
          },
          {
            samples: LAKEFRONT_LOOP_SAMPLES,
            closed: true,
            halfWidth: ROAD_HALF_WIDTH,
            yOffset: 0.03,
          },
        ],
      },
      {
        samples: WEST_CONNECTOR_SAMPLES,
        insideJunction: (x, z) =>
          x > -68.5 ||
          minDistSqToSamples(SNOW_MEADOWS_ROUNDABOUT_SAMPLES, x, z) < roadEdgeDistSq ||
          minDistSqToSamples(STADIUM_DRIVEWAY_SAMPLES, x, z) < (2.8 + 0.6) ** 2 ||
          minDistSqToSamples(BANK_DRIVEWAY_SAMPLES, x, z) < (2.6 + 0.6) ** 2,
        targetSamples: SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
        extraJunctionSamples: [STADIUM_DRIVEWAY_SAMPLES, BANK_DRIVEWAY_SAMPLES],
        trimEnd: SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
        conformParents: [
          {
            samples: SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
            closed: true,
            halfWidth: SNOW_MEADOWS_ROUNDABOUT.halfWidth,
            yOffset: 0.032,
          },
        ],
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
      const renderSamples =
        cfg.trimStart || cfg.trimEnd
          ? trimBranchSamples(cfg.samples, ROAD_HALF_WIDTH, cfg.trimStart, cfg.trimEnd)
          : cfg.samples;
      const geo = createRibbonGeometry(
        renderSamples,
        false,
        -ROAD_HALF_WIDTH,
        ROAD_HALF_WIDTH,
        0.025,
      );
      if (cfg.conformParents) {
        conformBranchRibbonToParents(geo, cfg.conformParents, 2.4);
      }
      roadGeos.push(geo);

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
        createCurbGeometry(renderSamples, false, ROAD_HALF_WIDTH, -1, 0.01, makeSkipCurb(-1)),
        createCurbGeometry(renderSamples, false, ROAD_HALF_WIDTH, 1, 0.01, makeSkipCurb(1)),
      );
      collectDashedLineMatrices(yellowDashMatrices, renderSamples, false, {
        lateralOffset: 0,
        spacing: 4.2,
        yOffset: 0.048,
        skipSample: (mx, mz) => cfg.insideJunction(mx, mz),
      });
    }

    // 4-Way East Highway Roundabout connecting Meadows (W), Mountain Bridge (N), Desert Highway (S), and Lake Loop (E)
    const { x: rcx, z: rcz, radius: rRad, halfWidth: rHW } = EAST_HIGHWAY_ROUNDABOUT;
    roadGeos.push(createRibbonGeometry(EAST_HIGHWAY_ROUNDABOUT_SAMPLES, true, -rHW, rHW, 0.032));
    curbGeos.push(
      createCurbGeometry(EAST_HIGHWAY_ROUNDABOUT_SAMPLES, true, rHW, 1, 0.012),
      createCurbGeometry(
        EAST_HIGHWAY_ROUNDABOUT_SAMPLES,
        true,
        rHW,
        -1,
        0.012,
        (a, b) =>
          isCurbInsideRoad(a, b, -1, rHW, EAST_CONNECTOR_SAMPLES, ROAD_HALF_WIDTH) ||
          isCurbInsideRoad(a, b, -1, rHW, MOUNTAIN_BRIDGE_SAMPLES, ROAD_HALF_WIDTH) ||
          isCurbInsideRoad(a, b, -1, rHW, DESERT_HIGHWAY_SAMPLES, ROAD_HALF_WIDTH) ||
          isCurbInsideRoad(a, b, -1, rHW, EAST_LAKE_CONNECTOR_SAMPLES, ROAD_HALF_WIDTH),
      ),
    );
    collectDashedLineMatrices(yellowDashMatrices, EAST_HIGHWAY_ROUNDABOUT_SAMPLES, true, {
      lateralOffset: 0,
      spacing: 4.4,
      yOffset: 0.048,
    });

    const islandR = rRad - rHW;
    const islandGeo = new THREE.CylinderGeometry(islandR, islandR + 0.25, 0.24, 24);
    const islandMesh = new THREE.Mesh(
      islandGeo,
      new THREE.MeshStandardMaterial({ color: '#58ad4d', roughness: 0.92, flatShading: true }),
    );
    islandMesh.position.set(rcx, ROAD_BASE_Y + 0.12, rcz);
    islandMesh.receiveShadow = true;
    group.add(islandMesh);

    const monumentBase = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 0.8, 8), curbMat);
    monumentBase.position.set(rcx, ROAD_BASE_Y + 0.52, rcz);
    monumentBase.castShadow = true;
    group.add(monumentBase);
    colliders.push({ x: rcx, z: rcz, radius: islandR, minY: -2, maxY: 4 });

    // 3-Way Snow-Meadows Roundabout connecting West Connector (E), Frost Peak Loop (N), and Delta Snow Link (S)
    const {
      x: smx,
      z: smz,
      radius: smRad,
      halfWidth: smHW,
    } = SNOW_MEADOWS_ROUNDABOUT;
    const smGeo = createRibbonGeometry(SNOW_MEADOWS_ROUNDABOUT_SAMPLES, true, -smHW, smHW, 0.032);
    const smPos = smGeo.attributes.position;
    if (smPos) {
      const eastCol = new THREE.Color('#7f868e');
      const westCol = new THREE.Color('#b6c4d4');
      const mix = new THREE.Color();
      const cols = new Float32Array(smPos.count * 3);
      for (let i = 0; i < smPos.count; i++) {
        const u = THREE.MathUtils.smoothstep(smPos.getX(i), smx + 8, smx - 8);
        mix.lerpColors(eastCol, westCol, u);
        cols[i * 3] = mix.r;
        cols[i * 3 + 1] = mix.g;
        cols[i * 3 + 2] = mix.b;
      }
      smGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const smMesh = new THREE.Mesh(
        smGeo,
        new THREE.MeshStandardMaterial({
          color: '#ffffff',
          vertexColors: true,
          roughness: 0.9,
          metalness: 0.03,
          flatShading: true,
          polygonOffset: true,
          polygonOffsetFactor: -0.7,
          polygonOffsetUnits: -0.7,
        }),
      );
      smMesh.receiveShadow = true;
      group.add(smMesh);
    }
    curbGeos.push(
      createCurbGeometry(SNOW_MEADOWS_ROUNDABOUT_SAMPLES, true, smHW, 1, 0.012),
      createCurbGeometry(
        SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
        true,
        smHW,
        -1,
        0.012,
        (a, b) =>
          isCurbInsideRoad(a, b, -1, smHW, WEST_CONNECTOR_SAMPLES, ROAD_HALF_WIDTH) ||
          isCurbInsideRoad(a, b, -1, smHW, SNOW_LOOP_SAMPLES, ROAD_HALF_WIDTH) ||
          isCurbInsideRoad(a, b, -1, smHW, DELTA_SNOW_LINK_SAMPLES, ROAD_HALF_WIDTH),
      ),
    );
    collectDashedLineMatrices(yellowDashMatrices, SNOW_MEADOWS_ROUNDABOUT_SAMPLES, true, {
      lateralOffset: 0,
      spacing: 4.4,
      yOffset: 0.048,
    });

    const smIslandR = smRad - smHW;
    const smIsland = new THREE.Mesh(
      new THREE.CylinderGeometry(smIslandR, smIslandR + 0.25, 0.26, 24),
      new THREE.MeshStandardMaterial({ color: '#c4d8e8', roughness: 0.9, flatShading: true }),
    );
    smIsland.position.set(smx, ROAD_BASE_Y + 0.13, smz);
    smIsland.receiveShadow = true;
    group.add(smIsland);

    const smMonument = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.5, 0.85, 8), curbMat);
    smMonument.position.set(smx, ROAD_BASE_Y + 0.55, smz);
    smMonument.castShadow = true;
    group.add(smMonument);
    colliders.push({ x: smx, z: smz, radius: smIslandR, minY: -2, maxY: 4 });

    addMergedMesh(group, roadGeos, roadMat, false);
    addMergedMesh(group, curbGeos, curbMat, false);

    const yellowDashes = buildInstancedDashes(yellowDashMatrices, yellowLineMat, 1.9, 0.24);
    if (yellowDashes) group.add(yellowDashes);

    const fourLane = buildFourLaneHighway(group);
    colliders.push(...fourLane.colliders);
    wallColliders.push(...fourLane.wallColliders);

    scene.add(group);

    return { colliders, wallColliders };
  },
};
