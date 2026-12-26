import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import { buildInstancedMesh, type PropPlacement } from '../../shared/foliageFactory';
import { addMergedMesh } from '../../shared/geometryMerge';
import {
  type BranchParentSpec,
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
  CITY_AVENUE_HALF_WIDTH,
  CITY_CENTRAL_BLVD_SAMPLES,
  CITY_EAST_AVE_SAMPLES,
  CITY_MEADOWS_CONNECTOR_SAMPLES,
  CITY_MID_ST_SAMPLES,
  CITY_MUSEUM_DRIVEWAY_SAMPLES,
  CITY_MUSEUM_WEST_LINK_SAMPLES,
  CITY_NORTH_ST_SAMPLES,
  CITY_OUTER_EAST_SAMPLES,
  CITY_SOUTH_LINK_SAMPLES,
  CITY_SOUTH_ST_SAMPLES,
  CITY_STREET_HALF_WIDTH,
  CITY_WEST_AVE_SAMPLES,
  createSeededRandom,
  MEADOWS_LOOP_SAMPLES,
  ROAD_BASE_Y,
  ROAD_HALF_WIDTH,
  SNOW_COAST_BRIDGE_SAMPLES,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { createArtMuseum } from './artMuseum';
import { createCityBuildings } from './createCityBuildings';
import { createCityLandmarks } from './landmarks';

interface CityRoadSpec {
  samples: readonly RoadSample[];
  halfWidth: number;
  yOffset: number;
  intersecting: readonly { samples: readonly RoadSample[]; halfWidth: number }[];
  trimStart?: readonly RoadSample[];
  trimEnd?: readonly RoadSample[];
  conformParents?: readonly BranchParentSpec[];
  skipMidDashed?: boolean;
}

/** Builds instanced rounded low-poly oak/maple urban street trees. */
function buildCityTrees(
  parent: THREE.Group,
  placements: readonly PropPlacement[],
  rand: () => number,
): CircleCollider[] {
  if (placements.length === 0) return [];
  const colliders: CircleCollider[] = [];
  const dummy = new THREE.Object3D();

  const trunkMatrices: THREE.Matrix4[] = [];
  const crownMatrices: THREE.Matrix4[] = [];
  const crownColors: THREE.Color[] = [];

  const palette = [
    new THREE.Color('#4ca84c'),
    new THREE.Color('#5ec257'),
    new THREE.Color('#429446'),
    new THREE.Color('#7bc253'),
  ];

  for (const p of placements) {
    const trunkH = 1.9 * p.scale;
    dummy.position.set(p.x, p.y + trunkH * 0.48, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.set(0.24 * p.scale, trunkH, 0.24 * p.scale);
    dummy.updateMatrix();
    trunkMatrices.push(dummy.matrix.clone());

    const col = palette[Math.floor(rand() * palette.length)] ?? palette[0];
    dummy.position.set(p.x, p.y + trunkH + 0.95 * p.scale, p.z);
    dummy.rotation.set((rand() - 0.5) * 0.15, p.yaw, (rand() - 0.5) * 0.15);
    dummy.scale.set(1.4 * p.scale, 1.35 * p.scale, 1.4 * p.scale);
    dummy.updateMatrix();
    crownMatrices.push(dummy.matrix.clone());
    if (col) crownColors.push(col);

    colliders.push({ x: p.x, z: p.z, radius: 0.55 * p.scale, minY: p.y - 0.5, maxY: p.y + 4.5 });
  }

  const trunkMesh = buildInstancedMesh(
    new THREE.CylinderGeometry(0.75, 1.0, 1, 6),
    new THREE.MeshStandardMaterial({ color: '#785236', roughness: 0.94, flatShading: true }),
    trunkMatrices,
  );
  const crownMesh = buildInstancedMesh(
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true }),
    crownMatrices,
    crownColors,
  );
  if (trunkMesh) parent.add(trunkMesh);
  if (crownMesh) parent.add(crownMesh);

  return colliders;
}

export const cityRegion: RegionDefinition = {
  id: 'city',
  name: 'Skyline City',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'CityRegion';
    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    const roadMat = new THREE.MeshStandardMaterial({
      color: '#5b626b',
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const curbMat = new THREE.MeshStandardMaterial({
      color: '#cdd2d8',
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

    const roadGeos: THREE.BufferGeometry[] = [];
    const curbGeos: THREE.BufferGeometry[] = [];
    const dashMatrices: THREE.Matrix4[] = [];
    const crosswalkMatrices: THREE.Matrix4[] = [];

    const wSt = CITY_STREET_HALF_WIDTH;
    const wAve = CITY_AVENUE_HALF_WIDTH;
    const wMain = ROAD_HALF_WIDTH;

    const specs: CityRoadSpec[] = [
      {
        samples: CITY_WEST_AVE_SAMPLES,
        halfWidth: wSt,
        yOffset: 0.025,
        intersecting: [
          { samples: CITY_NORTH_ST_SAMPLES, halfWidth: wSt },
          { samples: CITY_MID_ST_SAMPLES, halfWidth: wAve },
          { samples: CITY_SOUTH_ST_SAMPLES, halfWidth: wAve },
          { samples: CITY_MUSEUM_WEST_LINK_SAMPLES, halfWidth: wSt },
        ],
      },
      {
        samples: CITY_OUTER_EAST_SAMPLES,
        halfWidth: wSt,
        yOffset: 0.025,
        intersecting: [
          { samples: CITY_NORTH_ST_SAMPLES, halfWidth: wSt },
          { samples: CITY_MID_ST_SAMPLES, halfWidth: wAve },
          { samples: CITY_SOUTH_ST_SAMPLES, halfWidth: wAve },
        ],
      },
      {
        samples: CITY_NORTH_ST_SAMPLES,
        halfWidth: wSt,
        yOffset: 0.026,
        intersecting: [
          { samples: CITY_WEST_AVE_SAMPLES, halfWidth: wSt },
          { samples: CITY_CENTRAL_BLVD_SAMPLES, halfWidth: wMain },
          { samples: CITY_EAST_AVE_SAMPLES, halfWidth: wAve },
          { samples: CITY_OUTER_EAST_SAMPLES, halfWidth: wSt },
          { samples: CITY_MEADOWS_CONNECTOR_SAMPLES, halfWidth: wMain },
        ],
      },
      {
        samples: CITY_MID_ST_SAMPLES,
        halfWidth: wAve,
        yOffset: 0.028,
        intersecting: [
          { samples: CITY_WEST_AVE_SAMPLES, halfWidth: wSt },
          { samples: CITY_CENTRAL_BLVD_SAMPLES, halfWidth: wMain },
          { samples: CITY_EAST_AVE_SAMPLES, halfWidth: wAve },
          { samples: CITY_OUTER_EAST_SAMPLES, halfWidth: wSt },
        ],
      },
      {
        samples: CITY_SOUTH_ST_SAMPLES,
        halfWidth: wAve,
        yOffset: 0.028,
        intersecting: [
          { samples: CITY_WEST_AVE_SAMPLES, halfWidth: wSt },
          { samples: CITY_CENTRAL_BLVD_SAMPLES, halfWidth: wMain },
          { samples: CITY_EAST_AVE_SAMPLES, halfWidth: wAve },
          { samples: CITY_OUTER_EAST_SAMPLES, halfWidth: wSt },
          { samples: CITY_SOUTH_LINK_SAMPLES, halfWidth: wMain },
          { samples: CITY_MUSEUM_WEST_LINK_SAMPLES, halfWidth: wSt },
        ],
      },
      {
        samples: CITY_CENTRAL_BLVD_SAMPLES,
        halfWidth: wMain,
        yOffset: 0.032,
        trimEnd: SNOW_COAST_BRIDGE_SAMPLES,
        conformParents: [
          {
            samples: SNOW_COAST_BRIDGE_SAMPLES,
            closed: false,
            halfWidth: wMain,
            yOffset: 0.03,
          },
        ],
        intersecting: [
          { samples: CITY_NORTH_ST_SAMPLES, halfWidth: wSt },
          { samples: CITY_MID_ST_SAMPLES, halfWidth: wAve },
          { samples: CITY_SOUTH_ST_SAMPLES, halfWidth: wAve },
          { samples: SNOW_COAST_BRIDGE_SAMPLES, halfWidth: wMain },
        ],
      },
      {
        samples: CITY_EAST_AVE_SAMPLES,
        halfWidth: wAve,
        yOffset: 0.03,
        intersecting: [
          { samples: CITY_NORTH_ST_SAMPLES, halfWidth: wSt },
          { samples: CITY_MID_ST_SAMPLES, halfWidth: wAve },
          { samples: CITY_SOUTH_ST_SAMPLES, halfWidth: wAve },
          { samples: CITY_SOUTH_LINK_SAMPLES, halfWidth: wMain },
          { samples: CITY_MEADOWS_CONNECTOR_SAMPLES, halfWidth: wMain },
        ],
      },
      {
        samples: CITY_SOUTH_LINK_SAMPLES,
        halfWidth: wMain,
        yOffset: 0.026,
        trimStart: CITY_SOUTH_ST_SAMPLES,
        trimEnd: SNOW_COAST_BRIDGE_SAMPLES,
        conformParents: [
          {
            samples: CITY_SOUTH_ST_SAMPLES,
            closed: false,
            halfWidth: wAve,
            yOffset: 0.028,
          },
          {
            samples: SNOW_COAST_BRIDGE_SAMPLES,
            closed: false,
            halfWidth: wMain,
            yOffset: 0.03,
          },
        ],
        intersecting: [
          { samples: CITY_SOUTH_ST_SAMPLES, halfWidth: wAve },
          { samples: CITY_EAST_AVE_SAMPLES, halfWidth: wAve },
          { samples: SNOW_COAST_BRIDGE_SAMPLES, halfWidth: wMain },
        ],
      },
      {
        samples: CITY_MEADOWS_CONNECTOR_SAMPLES,
        halfWidth: wMain,
        yOffset: 0.025,
        trimStart: CITY_NORTH_ST_SAMPLES,
        trimEnd: MEADOWS_LOOP_SAMPLES,
        conformParents: [
          {
            samples: CITY_NORTH_ST_SAMPLES,
            closed: false,
            halfWidth: wSt,
            yOffset: 0.026,
          },
          {
            samples: MEADOWS_LOOP_SAMPLES,
            closed: true,
            halfWidth: wMain,
            yOffset: 0.03,
          },
        ],
        intersecting: [
          { samples: CITY_NORTH_ST_SAMPLES, halfWidth: wSt },
          { samples: CITY_EAST_AVE_SAMPLES, halfWidth: wAve },
          { samples: MEADOWS_LOOP_SAMPLES, halfWidth: wMain },
        ],
      },
      {
        samples: CITY_MUSEUM_WEST_LINK_SAMPLES,
        halfWidth: wSt,
        yOffset: 0.026,
        trimStart: CITY_SOUTH_ST_SAMPLES,
        trimEnd: SNOW_COAST_BRIDGE_SAMPLES,
        conformParents: [
          {
            samples: CITY_SOUTH_ST_SAMPLES,
            closed: false,
            halfWidth: wAve,
            yOffset: 0.028,
          },
          {
            samples: SNOW_COAST_BRIDGE_SAMPLES,
            closed: false,
            halfWidth: wMain,
            yOffset: 0.03,
          },
        ],
        intersecting: [
          { samples: CITY_SOUTH_ST_SAMPLES, halfWidth: wAve },
          { samples: CITY_WEST_AVE_SAMPLES, halfWidth: wSt },
          { samples: SNOW_COAST_BRIDGE_SAMPLES, halfWidth: wMain },
          { samples: CITY_MUSEUM_DRIVEWAY_SAMPLES, halfWidth: 2.6 },
        ],
      },
    ];

    for (const spec of specs) {
      const renderSamples =
        spec.trimStart || spec.trimEnd
          ? trimBranchSamples(spec.samples, spec.halfWidth, spec.trimStart, spec.trimEnd)
          : spec.samples;

      const geo = createRibbonGeometry(
        renderSamples,
        false,
        -spec.halfWidth,
        spec.halfWidth,
        spec.yOffset,
        3,
      );
      if (spec.conformParents) {
        conformBranchRibbonToParents(geo, spec.conformParents, 2.6);
      }
      roadGeos.push(geo);

      for (const side of [-1, 1] as const) {
        curbGeos.push(
          createCurbGeometry(renderSamples, false, spec.halfWidth, side, 0.01, (a, b) => {
            for (const other of spec.intersecting) {
              if (
                isCurbInsideRoad(a, b, side, spec.halfWidth, other.samples, other.halfWidth + 0.35)
              ) {
                return true;
              }
            }
            return false;
          }),
        );
      }

      collectDashedLineMatrices(dashMatrices, renderSamples, false, {
        spacing: 4.5,
        yOffset: 0.048,
        skipSample: (mx, mz) => {
          for (const other of spec.intersecting) {
            if (minDistSqToSamples(other.samples, mx, mz) < (other.halfWidth + 0.9) ** 2) {
              return true;
            }
          }
          return false;
        },
      });
    }

    // Square asphalt pads at orthogonal grid intersections so 90-degree corners have crisp square outer edges
    const gridCrossings: [number, number, number, number][] = [
      [-146, 90, wSt, wSt],
      [-116, 90, wMain, wSt],
      [-82, 90, wAve, wSt],
      [-52, 90, wSt, wSt],
      [-146, 122, wSt, wAve],
      [-116, 122, wMain, wAve],
      [-82, 122, wAve, wAve],
      [-52, 122, wSt, wAve],
      [-146, 154, wSt, wAve],
      [-116, 154, wMain, wAve],
      [-82, 154, wAve, wAve],
      [-52, 154, wSt, wAve],
    ];
    for (const [ix, iz, hwX, hwZ] of gridCrossings) {
      const pad = new THREE.BoxGeometry(hwX * 2, 0.05, hwZ * 2);
      pad.translate(ix, ROAD_BASE_Y - 0.001, iz);
      roadGeos.push(pad);
    }

    // Zebra crosswalks at key Midtown & South Avenue intersections
    const dummy = new THREE.Object3D();
    const addCrosswalk = (cx: number, cz: number, yaw: number, halfW: number): void => {
      const count = 5;
      for (let i = 0; i < count; i++) {
        const t = -halfW + 0.85 + ((halfW * 2 - 1.7) * i) / (count - 1);
        dummy.position.set(cx + Math.cos(yaw) * t, ROAD_BASE_Y + 0.048, cz - Math.sin(yaw) * t);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        crosswalkMatrices.push(dummy.matrix.clone());
      }
    };

    for (const iz of [122, 154]) {
      addCrosswalk(-116, iz - 5.2, 0, wMain);
      addCrosswalk(-116, iz + 5.2, 0, wMain);
      addCrosswalk(-121.6, iz, Math.PI * 0.5, wAve);
      addCrosswalk(-110.4, iz, Math.PI * 0.5, wAve);
      addCrosswalk(-82, iz - 5.2, 0, wAve);
      addCrosswalk(-82, iz + 5.2, 0, wAve);
      addCrosswalk(-87.2, iz, Math.PI * 0.5, wAve);
      addCrosswalk(-76.8, iz, Math.PI * 0.5, wAve);
    }
    addCrosswalk(-116, 168.0, 0, wMain);

    addMergedMesh(group, roadGeos, roadMat, false);
    addMergedMesh(group, curbGeos, curbMat, false);

    const dashes = buildInstancedDashes(dashMatrices, dashMat, 1.7, 0.2);
    if (dashes) group.add(dashes);
    const crosswalks = buildInstancedDashes(crosswalkMatrices, dashMat, 1.65, 0.42);
    if (crosswalks) group.add(crosswalks);

    const buildings = createCityBuildings(group);
    colliders.push(...buildings.colliders);

    const landmarks = createCityLandmarks(group);
    colliders.push(...landmarks.colliders);

    // Art Museum semicircular drop-off driveway off SNOW_COAST_BRIDGE_SAMPLES
    const museumDriveSamples = trimBranchSamples(
      CITY_MUSEUM_DRIVEWAY_SAMPLES,
      2.6,
      SNOW_COAST_BRIDGE_SAMPLES,
      SNOW_COAST_BRIDGE_SAMPLES,
    );
    const museumDriveGeo = createRibbonGeometry(museumDriveSamples, false, -2.6, 2.6, 0.032, 3);
    conformBranchRibbonToParents(
      museumDriveGeo,
      [
        {
          samples: SNOW_COAST_BRIDGE_SAMPLES,
          closed: false,
          halfWidth: wMain,
          yOffset: 0.03,
        },
      ],
      2.4,
    );
    const museumDriveMat = new THREE.MeshStandardMaterial({
      color: '#b8b1a2',
      roughness: 0.88,
      metalness: 0.03,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    addMergedMesh(group, [museumDriveGeo], museumDriveMat, false);

    const museumCurbGeos: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1] as const) {
      museumCurbGeos.push(
        createCurbGeometry(museumDriveSamples, false, 2.6, side, 0.01, (a, b) =>
          isCurbInsideRoad(a, b, side, 2.6, SNOW_COAST_BRIDGE_SAMPLES, wMain + 0.35),
        ),
      );
    }
    addMergedMesh(group, museumCurbGeos, curbMat, false);

    const museum = createArtMuseum(group);
    colliders.push(...museum.colliders);

    const rand = createSeededRandom(6109);
    colliders.push(
      ...buildCityTrees(group, [...landmarks.treePlacements, ...museum.treePlacements], rand),
    );

    scene.add(group);

    return {
      colliders,
      wallColliders,
      update(elapsed, _carX, _carZ, reducedMotion) {
        landmarks.update(elapsed, reducedMotion);
        museum.update(elapsed, reducedMotion);
      },
    };
  },
};
