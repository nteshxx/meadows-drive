import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import {
  buildDriftwoodLogs,
  buildInstancedMesh,
  buildPalmTrees,
  buildRocks,
  type PropPlacement,
  type RockPlacement,
} from '../../shared/foliageFactory';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import {
  addGuardrailAlongSamples,
  addSplineBridgeSupports,
  buildInstancedDashes,
  collectDashedLineMatrices,
  createCurbGeometry,
  createRibbonGeometry,
} from '../../shared/roadBuilder';
import { buildRoadSigns } from '../../shared/signageBuilder';
import {
  COASTAL_JUNCTION_POINT,
  COASTAL_LOOP_SAMPLES,
  createSeededRandom,
  getRoadProximity,
  getTerrainHeight,
  LIGHTHOUSE_HEADLAND,
  ROAD_HALF_WIDTH,
  WATER_LEVEL,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { createCoastLandmarks } from './landmarks';

function nearPoint(x: number, z: number, px: number, pz: number, radius: number): boolean {
  const dx = x - px;
  const dz = z - pz;
  return dx * dx + dz * dz <= radius * radius;
}

export const coastRegion: RegionDefinition = {
  id: 'coast',
  name: 'Coastal Loop',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'CoastRegion';
    const colliders: CircleCollider[] = [];

    const roadMat = new THREE.MeshStandardMaterial({
      color: '#82878d',
      roughness: 0.9,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const curbMat = new THREE.MeshStandardMaterial({
      color: '#d4cab5',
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

    const roadGeos: THREE.BufferGeometry[] = [];
    const curbGeos: THREE.BufferGeometry[] = [];
    const slabGeos: THREE.BufferGeometry[] = [];
    const railGeos: THREE.BufferGeometry[] = [];
    const dashMatrices: THREE.Matrix4[] = [];
    const postMatrices: THREE.Matrix4[] = [];

    roadGeos.push(
      createRibbonGeometry(COASTAL_LOOP_SAMPLES, true, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.03),
    );

    const [jx, jz] = COASTAL_JUNCTION_POINT;
    curbGeos.push(
      createCurbGeometry(COASTAL_LOOP_SAMPLES, true, ROAD_HALF_WIDTH, 1, 0.01),
      createCurbGeometry(
        COASTAL_LOOP_SAMPLES,
        true,
        ROAD_HALF_WIDTH,
        -1,
        0.01,
        (a, b) =>
          nearPoint(a.x, a.z, jx, jz, ROAD_HALF_WIDTH + 1.2) ||
          nearPoint(b.x, b.z, jx, jz, ROAD_HALF_WIDTH + 1.2) ||
          (!a.isBridge && !b.isBridge && a.z > 218 && Math.abs(a.x) > 22),
      ),
    );

    collectDashedLineMatrices(dashMatrices, COASTAL_LOOP_SAMPLES, true);
    addSplineBridgeSupports(COASTAL_LOOP_SAMPLES, true, ROAD_HALF_WIDTH, slabGeos, slabGeos);

    for (const side of [-1, 1] as const) {
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        COASTAL_LOOP_SAMPLES,
        true,
        side * (ROAD_HALF_WIDTH + 0.25),
        (a, b) => a.isBridge && b.isBridge,
      );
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

    addMerged(roadGeos, roadMat, false);
    addMerged(curbGeos, curbMat, false);
    addMerged(slabGeos, curbMat, true);
    addMerged(railGeos, railMat, true);

    const dashes = buildInstancedDashes(dashMatrices, dashMat);
    if (dashes) group.add(dashes);

    if (postMatrices.length > 0) {
      const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.68, 6);
      const posts = buildInstancedMesh(postGeo, railMat, postMatrices);
      if (posts) group.add(posts);
    }

    // Coastal palms, rocks & driftwood
    const rand = createSeededRandom(8201);
    const palmPlacements: PropPlacement[] = [];
    let attempts = 0;

    while (palmPlacements.length < 44 && attempts < 800) {
      attempts++;
      const x = (rand() - 0.5) * 260;
      const z = 178 + rand() * 68;
      if (nearPoint(x, z, LIGHTHOUSE_HEADLAND.x, LIGHTHOUSE_HEADLAND.z, 18)) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 4.2) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.7 || y > 3.2) continue;

      let tooClose = false;
      for (const p of palmPlacements) {
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < 28) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      palmPlacements.push({
        x,
        y,
        z,
        scale: 0.9 + rand() * 0.45,
        yaw: rand() * Math.PI * 2,
      });
    }

    colliders.push(...buildPalmTrees(group, palmPlacements, rand));

    const rockPlacements: RockPlacement[] = [];
    for (let i = 0; i < 42; i++) {
      const nearHeadland = i < 16;
      const x = nearHeadland ? LIGHTHOUSE_HEADLAND.x + (rand() - 0.5) * 52 : (rand() - 0.5) * 270;
      const z = nearHeadland ? LIGHTHOUSE_HEADLAND.z + (rand() - 0.5) * 44 : 185 + rand() * 64;
      if (nearPoint(x, z, LIGHTHOUSE_HEADLAND.x, LIGHTHOUSE_HEADLAND.z, 7.5)) continue;
      if (nearPoint(x, z, LIGHTHOUSE_HEADLAND.x - 7.5, LIGHTHOUSE_HEADLAND.z - 6, 4.8)) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 2.8) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL - 0.1) continue;

      rockPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 0.65 + rand() * 0.9,
        sy: 0.45 + rand() * 0.65,
        sz: 0.65 + rand() * 0.9,
        rx: rand() * Math.PI,
        yaw: rand() * Math.PI,
        rz: rand() * Math.PI,
      });
    }

    colliders.push(
      ...buildRocks(
        group,
        rockPlacements,
        [new THREE.Color('#8e897f'), new THREE.Color('#7a756c'), new THREE.Color('#a39c8e')],
        rand,
      ),
    );

    const driftwoodPlacements: PropPlacement[] = [];
    for (let i = 0; i < 18; i++) {
      const x = (rand() - 0.5) * 230;
      const z = 228 + rand() * 24;
      if (nearPoint(x, z, LIGHTHOUSE_HEADLAND.x, LIGHTHOUSE_HEADLAND.z, 22)) continue;
      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 2.5) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.25 || y > WATER_LEVEL + 1.2) continue;

      driftwoodPlacements.push({
        x,
        y,
        z,
        scale: 0.8 + rand() * 0.5,
        yaw: rand() * Math.PI * 2,
      });
    }
    colliders.push(...buildDriftwoodLogs(group, driftwoodPlacements));

    scene.add(group);

    // Coastal region directional signs
    colliders.push(
      ...buildRoadSigns(scene, [
        {
          x: jx + 8.5,
          z: jz - 7.5,
          yaw: Math.PI,
          style: 'regional',
          header: 'Coastal Loop',
          lines: [
            { text: 'Lighthouse Headland', arrow: 'left' },
            { text: 'Sandy Beach & Estuary', arrow: 'right' },
          ],
        },
        {
          x: 91,
          z: 229,
          yaw: -Math.PI * 0.25,
          style: 'regional',
          header: 'Lighthouse Point',
          lines: [
            { text: 'Rocky Headland', arrow: 'right' },
            { text: 'West Beach Dunes', arrow: 'left' },
          ],
        },
      ]),
    );

    const landmarks = createCoastLandmarks(scene);
    colliders.push(...landmarks.colliders);

    return {
      colliders,
      update(elapsed, _carX, _carZ, reducedMotion) {
        landmarks.update(elapsed, reducedMotion);
      },
    };
  },
};
