import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import { addMergedMesh } from '../../shared/geometryMerge';
import {
  buildInstancedDashes,
  clipCurbOutsideRoad,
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
  DELTA_SNOW_LINK_SAMPLES,
  EAST_CONNECTOR_SAMPLES,
  EAST_LAKE_CONNECTOR_SAMPLES,
  EAST_TRUMPET_NE_RAMP_SAMPLES,
  EAST_TRUMPET_RAMP_HALF_WIDTH,
  EAST_TRUMPET_SE_RAMP_SAMPLES,
  HIGHWAY_4L_SAMPLES,
  LAKEFRONT_LOOP_SAMPLES,
  MEADOWS_LOOP_SAMPLES,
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
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    const roadGeos: THREE.BufferGeometry[] = [];
    const curbGeos: THREE.BufferGeometry[] = [];
    const yellowDashMatrices: THREE.Matrix4[] = [];

    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    // 2-Lane Connector Roads (curbs & dashes clipped cleanly at loop and roundabout junctions)
    const roadEdgeDistSq = (ROAD_HALF_WIDTH + 0.25) ** 2;
    const trumpetRampHW = EAST_TRUMPET_RAMP_HALF_WIDTH;
    const trimmedTrumpetNE = trimBranchSamples(
      EAST_TRUMPET_NE_RAMP_SAMPLES,
      trumpetRampHW,
      HIGHWAY_4L_SAMPLES,
      EAST_LAKE_CONNECTOR_SAMPLES,
      1.5,
      1.4,
    );
    const trimmedTrumpetSE = trimBranchSamples(
      EAST_TRUMPET_SE_RAMP_SAMPLES,
      trumpetRampHW,
      HIGHWAY_4L_SAMPLES,
      EAST_LAKE_CONNECTOR_SAMPLES,
      1.5,
      1.4,
    );

    const connectorGroups: {
      samples: readonly RoadSample[];
      insideJunction: (x: number, z: number) => boolean;
      targetSamples?: readonly RoadSample[];
      extraJunctionSamples?: readonly (readonly RoadSample[])[];
      clipCurbsAt?: readonly { samples: readonly RoadSample[]; hw: number }[];
      yOffset?: number;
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
        yOffset: 0.028,
        insideJunction: (x, z) =>
          x < 68.5 || minDistSqToSamples(MEADOWS_LOOP_SAMPLES, x, z) < roadEdgeDistSq,
        targetSamples: MEADOWS_LOOP_SAMPLES,
      },
      {
        samples: EAST_LAKE_CONNECTOR_SAMPLES,
        yOffset: 0.028,
        insideJunction: (x, z) =>
          minDistSqToSamples(LAKEFRONT_LOOP_SAMPLES, x, z) < roadEdgeDistSq ||
          minDistSqToSamples(trimmedTrumpetNE, x, z) < (trumpetRampHW + 0.5) ** 2 ||
          minDistSqToSamples(trimmedTrumpetSE, x, z) < (trumpetRampHW + 0.5) ** 2,
        targetSamples: LAKEFRONT_LOOP_SAMPLES,
        clipCurbsAt: [
          { samples: trimmedTrumpetNE, hw: trumpetRampHW },
          { samples: trimmedTrumpetSE, hw: trumpetRampHW },
        ],
        trimEnd: LAKEFRONT_LOOP_SAMPLES,
        conformParents: [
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
        yOffset: 0.03,
        insideJunction: (x, z) =>
          minDistSqToSamples(MEADOWS_LOOP_SAMPLES, x, z) < roadEdgeDistSq,
        targetSamples: MEADOWS_LOOP_SAMPLES,
      },
    ];

    for (const cfg of connectorGroups) {
      const renderSamples =
        cfg.trimStart || cfg.trimEnd
          ? trimBranchSamples(cfg.samples, ROAD_HALF_WIDTH, cfg.trimStart, cfg.trimEnd)
          : cfg.samples;
      const roadSamples =
        cfg.samples === SOUTH_CONNECTOR_SAMPLES && renderSamples.length > 0
          ? (() => {
              const tail = renderSamples[renderSamples.length - 1];
              return tail
                ? [
                    ...renderSamples,
                    {
                      ...tail,
                      x: tail.x + tail.tx * 0.6,
                      y: tail.y - 0.01,
                      z: tail.z + tail.tz * 0.6,
                    },
                  ]
                : renderSamples;
            })()
          : renderSamples;
      const geo = createRibbonGeometry(
        roadSamples,
        false,
        -ROAD_HALF_WIDTH,
        ROAD_HALF_WIDTH,
        cfg.yOffset ?? 0.025,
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
        if (cfg.clipCurbsAt) return false;
        return cfg.insideJunction(a.x, a.z) || cfg.insideJunction(b.x, b.z);
      };
      const makeClipCurb = (side: -1 | 1) =>
        cfg.clipCurbsAt
          ? (a: RoadSample, b: RoadSample): [RoadSample, RoadSample] | null => {
              let seg: [RoadSample, RoadSample] | null = [a, b];
              for (const t of cfg.clipCurbsAt ?? []) {
                seg = clipCurbOutsideRoad(
                  seg[0],
                  seg[1],
                  side,
                  ROAD_HALF_WIDTH,
                  t.samples,
                  t.hw,
                );
                if (!seg) return null;
              }
              return seg;
            }
          : undefined;
      curbGeos.push(
        createCurbGeometry(
          renderSamples,
          false,
          ROAD_HALF_WIDTH,
          -1,
          0.01,
          makeSkipCurb(-1),
          undefined,
          makeClipCurb(-1),
        ),
        createCurbGeometry(
          renderSamples,
          false,
          ROAD_HALF_WIDTH,
          1,
          0.01,
          makeSkipCurb(1),
          undefined,
          makeClipCurb(1),
        ),
      );
      collectDashedLineMatrices(yellowDashMatrices, renderSamples, false, {
        lateralOffset: 0,
        spacing: 4.2,
        yOffset: 0.048,
        skipSample: (mx, mz) => cfg.insideJunction(mx, mz),
      });
    }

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
      const westCol = new THREE.Color('#c7d5e3');
      const mix = new THREE.Color();
      const cols = new Float32Array(smPos.count * 3);
      for (let i = 0; i < smPos.count; i++) {
        const u = THREE.MathUtils.smoothstep(smPos.getX(i), smx + 11.5, smx + 4.5);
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
          polygonOffsetFactor: -2.5,
          polygonOffsetUnits: -2.5,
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
        undefined,
        undefined,
        (a, b) => {
          let seg: [RoadSample, RoadSample] | null = [a, b];
          for (const armSamples of [
            WEST_CONNECTOR_SAMPLES,
            SNOW_LOOP_SAMPLES,
            DELTA_SNOW_LINK_SAMPLES,
          ]) {
            seg = clipCurbOutsideRoad(seg[0], seg[1], -1, smHW, armSamples, ROAD_HALF_WIDTH);
            if (!seg) return null;
          }
          return seg;
        },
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
