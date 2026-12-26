import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import {
  buildInstancedMesh,
  buildPalmTrees,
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
  conformBranchRibbonToParents,
  createCurbGeometry,
  createRibbonGeometry,
  isCurbInsideRoad,
  minDistSqToSamples,
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  CIRCUIT_EXIT_OVERBRIDGE_SAMPLES,
  CIRCUIT_SOUTH_LINK_SAMPLES,
  createSeededRandom,
  DESERT_PYRAMID_LINK_SAMPLES,
  DESERT_ROUNDABOUT_SAMPLES,
  EAST_LAKE_CONNECTOR_SAMPLES,
  getRoadProximity,
  getTerrainHeight,
  LAKE_PIER_SAMPLES,
  LAKEFRONT_LOOP_SAMPLES,
  LAKESHORE_EW_BOULEVARD_SAMPLES,
  LAKESHORE_LAKE_AVENUE_SAMPLES,
  LAKESHORE_MID_NS_STREET_SAMPLES,
  LAKESHORE_NE_LOOP_SAMPLES,
  LAKESHORE_NS_BOULEVARD_SAMPLES,
  LAKESHORE_ROUNDABOUT,
  LAKESHORE_ROUNDABOUT_SAMPLES,
  LAKESHORE_SOUTH_BOULEVARD_SAMPLES,
  LAKESHORE_STREET_HALF_WIDTH,
  LAKESHORE_SW_COASTAL_SAMPLES,
  LAKESHORE_SW_CROSS_SAMPLES,
  ROAD_BASE_Y,
  ROAD_HALF_WIDTH,
  WATER_LEVEL,
  WINDMILL_POS,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { type BungalowLotSpec, buildBungalowEstates } from './createBungalows';
import { createLakeLandmarks } from './landmarks';

const RESIDENTIAL_LOTS: readonly BungalowLotSpec[] = [
  // ---- NE Block Row 1 (z = -59, facing South onto z = -44 street) ----
  { x: 303, z: -59, yaw: 0, archetype: 'mediterranean' },
  { x: 331, z: -59, yaw: 0, archetype: 'california-ranch' },
  { x: 365, z: -59, yaw: 0, archetype: 'modern-glass' },
  { x: 389, z: -59, yaw: 0, archetype: 'mediterranean' },

  // ---- NE Block Row 2 (z = -28, facing North onto z = -44 street) ----
  { x: 303, z: -28, yaw: Math.PI, archetype: 'modern-glass' },
  { x: 331, z: -28, yaw: Math.PI, archetype: 'contemporary-compound' },
  { x: 365, z: -28, yaw: Math.PI, archetype: 'california-ranch' },
  { x: 384, z: -26, yaw: Math.PI, archetype: 'modern-glass', scale: 0.88 },

  // ---- NE Block Cul-de-sac flanks ----
  { x: 302, z: -8, yaw: -Math.PI * 0.5, archetype: 'contemporary-compound' },
  { x: 391, z: -8, yaw: Math.PI * 0.5, archetype: 'mediterranean', scale: 0.9 },

  // ---- NE Block Row 3 (z = +11.5, facing South onto Main E-W Boulevard z = +28) ----
  { x: 312, z: 11.5, yaw: 0, archetype: 'mediterranean' },
  { x: 335, z: 11.5, yaw: 0, archetype: 'modern-glass' },
  { x: 365, z: 11.5, yaw: 0, archetype: 'california-ranch' },
  { x: 389, z: 11.5, yaw: 0, archetype: 'contemporary-compound' },

  // ---- SE Block Row 4 (z = +44.5, facing North onto Main E-W Boulevard z = +28) ----
  { x: 312, z: 44.5, yaw: Math.PI, archetype: 'contemporary-compound' },
  { x: 335, z: 44.5, yaw: Math.PI, archetype: 'mediterranean' },
  { x: 365, z: 44.5, yaw: Math.PI, archetype: 'modern-glass' },
  { x: 389, z: 44.5, yaw: Math.PI, archetype: 'california-ranch' },

  // ---- SE Block Row 5 (z = +76.5, facing South onto SE Loop z = +92) ----
  { x: 303, z: 76.5, yaw: 0, archetype: 'california-ranch' },
  { x: 331, z: 76.5, yaw: 0, archetype: 'modern-glass' },
  { x: 365, z: 76.5, yaw: 0, archetype: 'mediterranean' },
  { x: 386, z: 75, yaw: 0, archetype: 'contemporary-compound', scale: 0.92 },

  // ---- SE Block South Outer Row (z = +108, facing North onto SE Loop z = +92) ----
  { x: 303, z: 108, yaw: Math.PI, archetype: 'mediterranean' },
  { x: 331, z: 108, yaw: Math.PI, archetype: 'contemporary-compound' },
  { x: 365, z: 108, yaw: Math.PI, archetype: 'california-ranch' },
  { x: 389, z: 108, yaw: Math.PI, archetype: 'modern-glass' },

  // ---- East Outer Row (x = 421, facing West onto x = 406) ----
  { x: 421, z: -12, yaw: -Math.PI * 0.5, archetype: 'california-ranch' },
  { x: 421, z: 12, yaw: -Math.PI * 0.5, archetype: 'mediterranean' },
  { x: 421, z: 44, yaw: -Math.PI * 0.5, archetype: 'modern-glass' },
  { x: 421, z: 68, yaw: -Math.PI * 0.5, archetype: 'contemporary-compound' },

  // ---- Lake East Shore Villas (x = 269, facing East onto N-S Boulevard x = 284) ----
  { x: 269, z: -46, yaw: Math.PI * 0.5, archetype: 'mediterranean', scale: 0.88 },
  { x: 269, z: -21, yaw: Math.PI * 0.5, archetype: 'modern-glass', scale: 0.88 },
  { x: 269, z: 3, yaw: Math.PI * 0.5, archetype: 'coastal-pavilion', scale: 0.88 },

  // ---- SW Peninsula Interior Estates (facing x = 224) ----
  { x: 209.5, z: 49.5, yaw: Math.PI * 0.5, archetype: 'mediterranean', scale: 0.78 },
  { x: 244, z: 50, yaw: -Math.PI * 0.5, archetype: 'contemporary-compound', scale: 0.92 },

  // ---- SW Beachfront Cove Villas (z = +101, facing North onto SW Coastal Loop, beach yards to Cove) ----
  { x: 194, z: 101, yaw: Math.PI, archetype: 'coastal-pavilion', sandyLot: true, scale: 0.92 },
  { x: 218, z: 101, yaw: Math.PI, archetype: 'mediterranean', sandyLot: true, scale: 0.92 },
  { x: 242, z: 101, yaw: Math.PI, archetype: 'coastal-pavilion', sandyLot: true, scale: 0.92 },
];

interface RoadBuildEntry {
  samples: readonly RoadSample[];
  closed: boolean;
  halfWidth: number;
  yOffset: number;
  intersecting: readonly { samples: readonly RoadSample[]; halfWidth: number }[];
}

export const lakeRegion: RegionDefinition = {
  id: 'lake',
  name: 'Lakeshore Estates',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'LakeRegion';
    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    const roadMat = new THREE.MeshStandardMaterial({
      color: '#626972',
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const curbMat = new THREE.MeshStandardMaterial({
      color: '#c9ced4',
      roughness: 0.86,
      metalness: 0.02,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -0.5,
      polygonOffsetUnits: -0.5,
    });

    const dashMat = new THREE.MeshStandardMaterial({
      color: '#f4f6f8',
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

    const greenIslandMat = new THREE.MeshStandardMaterial({
      color: '#54ab4d',
      roughness: 0.92,
      flatShading: true,
    });

    const roadGeos: THREE.BufferGeometry[] = [];
    const curbGeos: THREE.BufferGeometry[] = [];
    const slabGeos: THREE.BufferGeometry[] = [];
    const railGeos: THREE.BufferGeometry[] = [];
    const dashMatrices: THREE.Matrix4[] = [];
    const crosswalkMatrices: THREE.Matrix4[] = [];
    const postMatrices: THREE.Matrix4[] = [];

    const wMain = ROAD_HALF_WIDTH;
    const wStreet = LAKESHORE_STREET_HALF_WIDTH;

    const roadEntries: RoadBuildEntry[] = [
      {
        samples: LAKEFRONT_LOOP_SAMPLES,
        closed: true,
        halfWidth: wMain,
        yOffset: 0.03,
        intersecting: [
          { samples: EAST_LAKE_CONNECTOR_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_LAKE_AVENUE_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_NS_BOULEVARD_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_SW_COASTAL_SAMPLES, halfWidth: wStreet },
          { samples: LAKESHORE_SW_CROSS_SAMPLES, halfWidth: wStreet },
          { samples: LAKE_PIER_SAMPLES, halfWidth: 3.4 },
          { samples: CIRCUIT_SOUTH_LINK_SAMPLES, halfWidth: wMain },
        ],
      },
      {
        samples: LAKESHORE_ROUNDABOUT_SAMPLES,
        closed: true,
        halfWidth: wMain,
        yOffset: 0.032,
        intersecting: [
          { samples: LAKESHORE_LAKE_AVENUE_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_NS_BOULEVARD_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_EW_BOULEVARD_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_SOUTH_BOULEVARD_SAMPLES, halfWidth: wMain },
        ],
      },
      {
        samples: LAKESHORE_LAKE_AVENUE_SAMPLES,
        closed: false,
        halfWidth: wMain,
        yOffset: 0.026,
        intersecting: [
          { samples: LAKEFRONT_LOOP_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_ROUNDABOUT_SAMPLES, halfWidth: wMain },
        ],
      },
      {
        samples: LAKESHORE_NS_BOULEVARD_SAMPLES,
        closed: false,
        halfWidth: wMain,
        yOffset: 0.028,
        intersecting: [
          { samples: LAKESHORE_ROUNDABOUT_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_NE_LOOP_SAMPLES, halfWidth: wStreet },
          { samples: LAKEFRONT_LOOP_SAMPLES, halfWidth: wMain },
        ],
      },
      {
        samples: LAKESHORE_EW_BOULEVARD_SAMPLES,
        closed: false,
        halfWidth: wMain,
        yOffset: 0.028,
        intersecting: [
          { samples: LAKESHORE_ROUNDABOUT_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_MID_NS_STREET_SAMPLES, halfWidth: wStreet },
          { samples: LAKESHORE_NE_LOOP_SAMPLES, halfWidth: wStreet },
        ],
      },
      {
        samples: LAKESHORE_SOUTH_BOULEVARD_SAMPLES,
        closed: false,
        halfWidth: wMain,
        yOffset: 0.026,
        intersecting: [
          { samples: LAKESHORE_ROUNDABOUT_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_NE_LOOP_SAMPLES, halfWidth: wStreet },
          { samples: LAKESHORE_SW_COASTAL_SAMPLES, halfWidth: wStreet },
          { samples: DESERT_PYRAMID_LINK_SAMPLES, halfWidth: 3.4 },
          { samples: DESERT_ROUNDABOUT_SAMPLES, halfWidth: wMain },
        ],
      },
      {
        samples: LAKESHORE_NE_LOOP_SAMPLES,
        closed: false,
        halfWidth: wStreet,
        yOffset: 0.024,
        intersecting: [
          { samples: LAKESHORE_NS_BOULEVARD_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_EW_BOULEVARD_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_SOUTH_BOULEVARD_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_MID_NS_STREET_SAMPLES, halfWidth: wStreet },
          { samples: CIRCUIT_EXIT_OVERBRIDGE_SAMPLES, halfWidth: wStreet },
        ],
      },
      {
        samples: LAKESHORE_MID_NS_STREET_SAMPLES,
        closed: false,
        halfWidth: wStreet,
        yOffset: 0.024,
        intersecting: [
          { samples: LAKESHORE_NE_LOOP_SAMPLES, halfWidth: wStreet },
          { samples: LAKESHORE_EW_BOULEVARD_SAMPLES, halfWidth: wMain },
        ],
      },
      {
        samples: LAKESHORE_SW_COASTAL_SAMPLES,
        closed: false,
        halfWidth: wStreet,
        yOffset: 0.024,
        intersecting: [
          { samples: LAKEFRONT_LOOP_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_SW_CROSS_SAMPLES, halfWidth: wStreet },
          { samples: LAKESHORE_SOUTH_BOULEVARD_SAMPLES, halfWidth: wMain },
        ],
      },
      {
        samples: LAKESHORE_SW_CROSS_SAMPLES,
        closed: false,
        halfWidth: wStreet,
        yOffset: 0.024,
        intersecting: [
          { samples: LAKEFRONT_LOOP_SAMPLES, halfWidth: wMain },
          { samples: LAKESHORE_SW_COASTAL_SAMPLES, halfWidth: wStreet },
        ],
      },
    ];

    for (const entry of roadEntries) {
      const renderSamples =
        entry.samples === LAKESHORE_SOUTH_BOULEVARD_SAMPLES
          ? trimBranchSamples(entry.samples, entry.halfWidth, undefined, DESERT_ROUNDABOUT_SAMPLES)
          : entry.samples === LAKESHORE_SW_COASTAL_SAMPLES
            ? trimBranchSamples(
                entry.samples,
                entry.halfWidth,
                LAKEFRONT_LOOP_SAMPLES,
                LAKESHORE_SOUTH_BOULEVARD_SAMPLES,
              )
            : entry.samples;
      const geo = createRibbonGeometry(
        renderSamples,
        entry.closed,
        -entry.halfWidth,
        entry.halfWidth,
        entry.yOffset,
        3,
      );
      if (entry.samples === LAKESHORE_SOUTH_BOULEVARD_SAMPLES) {
        conformBranchRibbonToParents(
          geo,
          [
            {
              samples: DESERT_ROUNDABOUT_SAMPLES,
              closed: true,
              halfWidth: wMain,
              yOffset: 0.032,
            },
          ],
          2.6,
        );
      } else if (entry.samples === LAKESHORE_SW_COASTAL_SAMPLES) {
        conformBranchRibbonToParents(
          geo,
          [
            {
              samples: LAKEFRONT_LOOP_SAMPLES,
              closed: true,
              halfWidth: wMain,
              yOffset: 0.03,
            },
            {
              samples: LAKESHORE_SOUTH_BOULEVARD_SAMPLES,
              closed: false,
              halfWidth: wMain,
              yOffset: 0.026,
            },
          ],
          2.6,
        );
      }
      roadGeos.push(geo);

      for (const side of [-1, 1] as const) {
        curbGeos.push(
          createCurbGeometry(renderSamples, entry.closed, entry.halfWidth, side, 0.01, (a, b) => {
            for (const other of entry.intersecting) {
              if (
                isCurbInsideRoad(a, b, side, entry.halfWidth, other.samples, other.halfWidth + 0.25)
              ) {
                return true;
              }
            }
            return false;
          }),
        );
      }

      collectDashedLineMatrices(dashMatrices, entry.samples, entry.closed, {
        spacing: 4.5,
        yOffset: 0.048,
        skipSample: (mx, mz) => {
          for (const other of entry.intersecting) {
            if (minDistSqToSamples(other.samples, mx, mz) < (other.halfWidth + 0.8) ** 2) {
              return true;
            }
          }
          return false;
        },
      });
    }

    // SW Lake Bridge supports & guardrails
    const lakeBridgeSpan = LAKEFRONT_LOOP_SAMPLES.filter((s) => s.z > 10 && s.x > 152 && s.x < 204);
    addSplineBridgeSupports(lakeBridgeSpan, false, wMain, slabGeos, slabGeos, undefined, colliders);
    for (const side of [-1, 1] as const) {
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        lakeBridgeSpan,
        false,
        side * (wMain + 0.25),
        (a, b) => a.isBridge && b.isBridge,
        wallColliders,
      );
    }

    // Central Roundabout landscaped center island
    const rbIsland = new THREE.Mesh(
      new THREE.CylinderGeometry(
        LAKESHORE_ROUNDABOUT.radius - wMain - 0.1,
        LAKESHORE_ROUNDABOUT.radius - wMain + 0.2,
        0.26,
        28,
      ),
      greenIslandMat,
    );
    rbIsland.position.set(LAKESHORE_ROUNDABOUT.x, ROAD_BASE_Y + 0.12, LAKESHORE_ROUNDABOUT.z);
    rbIsland.receiveShadow = true;
    group.add(rbIsland);

    // Zebra crosswalk stripes at major intersections & roundabout entries
    const dummy = new THREE.Object3D();
    const addCrosswalk = (cx: number, cz: number, yaw: number, halfW: number): void => {
      const count = 5;
      for (let i = 0; i < count; i++) {
        const t = -halfW + 0.9 + ((halfW * 2 - 1.8) * i) / (count - 1);
        dummy.position.set(cx + Math.cos(yaw) * t, ROAD_BASE_Y + 0.048, cz - Math.sin(yaw) * t);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        crosswalkMatrices.push(dummy.matrix.clone());
      }
    };
    addCrosswalk(284, 11.5, 0, wMain);
    addCrosswalk(284, 44.5, 0, wMain);
    addCrosswalk(300.5, 28, Math.PI * 0.5, wMain);
    addCrosswalk(268, 26, Math.PI * 0.5 - 0.34, wMain);
    addCrosswalk(350, 21.5, 0, wStreet);
    addCrosswalk(350, 34.5, 0, wStreet);
    addCrosswalk(343.5, 28, Math.PI * 0.5, wMain);
    addCrosswalk(356.5, 28, Math.PI * 0.5, wMain);

    // Perimeter green privacy hedges bordering the residential city
    const hedgeGeos: THREE.BufferGeometry[] = [];
    const pushHedge = (hx: number, hz: number, sx: number, sz: number): void => {
      const geo = new THREE.BoxGeometry(sx, 0.95, sz);
      geo.translate(hx, ROAD_BASE_Y + 0.45, hz);
      hedgeGeos.push(geo);
    };
    pushHedge(343, -71.5, 110, 1.1);
    pushHedge(346, 120.5, 116, 1.1);
    pushHedge(433.5, 28, 1.1, 124);

    addMergedMesh(group, roadGeos, roadMat, false);
    addMergedMesh(group, curbGeos, curbMat, false);
    addMergedMesh(group, slabGeos, curbMat, true);
    addMergedMesh(group, railGeos, railMat, true);
    addMergedMesh(
      group,
      hedgeGeos,
      new THREE.MeshStandardMaterial({ color: '#3b8c40', roughness: 0.9, flatShading: true }),
      true,
      true,
    );

    const dashes = buildInstancedDashes(dashMatrices, dashMat, 1.7, 0.2);
    if (dashes) group.add(dashes);
    const crosswalks = buildInstancedDashes(crosswalkMatrices, dashMat, 1.65, 0.42);
    if (crosswalks) group.add(crosswalks);

    if (postMatrices.length > 0) {
      const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.68, 6);
      const posts = buildInstancedMesh(postGeo, railMat, postMatrices);
      if (posts) group.add(posts);
    }

    // ---- Luxury Bungalow Estates (5 distinct archetypes) ----
    const bungalows = buildBungalowEstates(group, RESIDENTIAL_LOTS);
    colliders.push(...bungalows.colliders);

    // ---- Boulevard, Roundabout & Shoreline Palm Trees ----
    const palmPlacements: PropPlacement[] = [];
    const addPalm = (px: number, pz: number, scale: number, yaw: number): void => {
      const road = getRoadProximity(px, pz);
      if (road.distance < road.halfWidth + 2.2) return;
      palmPlacements.push({
        x: px,
        y: getTerrainHeight(px, pz),
        z: pz,
        scale,
        yaw,
      });
    };
    for (const bp of bungalows.palmPlacements) {
      addPalm(bp.x, bp.z, bp.scale, bp.yaw);
    }

    // Central Roundabout island palms
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      addPalm(
        LAKESHORE_ROUNDABOUT.x + Math.cos(a) * 3.8,
        LAKESHORE_ROUNDABOUT.z + Math.sin(a) * 3.8,
        0.92,
        a,
      );
    }

    // N-S & E-W Boulevard palms (strictly clear of curves & intersections)
    for (const pz of [-58, -36, -16, 4, 52, 72, 92, 112]) {
      addPalm(278.0, pz, 0.85, pz * 0.3);
      addPalm(290.0, pz, 0.85, pz * 0.5);
    }
    for (const px of [306, 324, 340, 360, 378, 396]) {
      addPalm(px, 22.4, 0.85, px * 0.2);
      addPalm(px, 33.6, 0.85, px * 0.4);
    }

    // Lakefront & Southern Cove palms
    const rand = createSeededRandom(9142);
    let lakePalms = 0;
    let attempts = 0;
    while (lakePalms < 34 && attempts < 600) {
      attempts++;
      const x = 134 + rand() * 124;
      const z = -70 + rand() * 204;
      if ((x - WINDMILL_POS.x) ** 2 + (z - WINDMILL_POS.z) ** 2 < 81) continue;
      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 2.2) continue;
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.72) continue;

      let hitsLotOrTree = false;
      for (const c of colliders) {
        if ((c.x - x) ** 2 + (c.z - z) ** 2 < (c.radius + 7.2) ** 2) {
          hitsLotOrTree = true;
          break;
        }
      }
      if (hitsLotOrTree) continue;
      addPalm(x, z, 0.78 + rand() * 0.28, rand() * Math.PI * 2);
      lakePalms++;
    }

    colliders.push(...buildPalmTrees(group, palmPlacements, rand));

    // Coastal boulders along the lake & cove shores
    const rockPlacements: RockPlacement[] = [];
    for (let i = 0; i < 24; i++) {
      const x = 134 + rand() * 120;
      const z = -66 + rand() * 200;
      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 2.6) continue;
      if ((x - WINDMILL_POS.x) ** 2 + (z - WINDMILL_POS.z) ** 2 < 40) continue;
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.05 || y > 1.8) continue;

      let hitsCol = false;
      for (const c of colliders) {
        if ((c.x - x) ** 2 + (c.z - z) ** 2 < (c.radius + 6.5) ** 2) {
          hitsCol = true;
          break;
        }
      }
      if (hitsCol) continue;

      rockPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 0.55 + rand() * 0.75,
        sy: 0.35 + rand() * 0.4,
        sz: 0.55 + rand() * 0.75,
        rx: rand() * Math.PI,
        yaw: rand() * Math.PI,
        rz: rand() * Math.PI,
      });
    }
    colliders.push(
      ...buildRocks(
        group,
        rockPlacements,
        [new THREE.Color('#9c9588'), new THREE.Color('#868178')],
        rand,
      ),
    );

    scene.add(group);

    // Landmarks: Driveable Lake Pier, Scenic Docks, Moored Boats, and rotating Windmill
    const landmarks = createLakeLandmarks(scene);
    colliders.push(...landmarks.colliders);

    return {
      colliders,
      wallColliders: [...wallColliders, ...landmarks.wallColliders],
      update(elapsed, _carX, _carZ, reducedMotion) {
        landmarks.update(elapsed, reducedMotion);
      },
    };
  },
};
