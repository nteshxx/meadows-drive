import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import {
  buildPineTrees,
  buildRocks,
  type PropPlacement,
  type RockPlacement,
} from '../../shared/foliageFactory';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import {
  buildInstancedDashes,
  collectDashedLineMatrices,
  createCurbGeometry,
  createRibbonGeometry,
} from '../../shared/roadBuilder';
import { buildRoadSigns } from '../../shared/signageBuilder';
import {
  createSeededRandom,
  getRoadProximity,
  getTerrainHeight,
  PINE_FOREST_LOOP_SAMPLES,
  PINE_JUNCTION_POINT,
  ROAD_HALF_WIDTH,
  TUNNEL_Z,
  WATER_LEVEL,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';

function nearPoint(x: number, z: number, px: number, pz: number, radius: number): boolean {
  const dx = x - px;
  const dz = z - pz;
  return dx * dx + dz * dz <= radius * radius;
}

export const pineForestRegion: RegionDefinition = {
  id: 'pine-forest',
  name: 'Pine Forest',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'PineForestRegion';
    const colliders: CircleCollider[] = [];

    const roadMat = new THREE.MeshStandardMaterial({
      color: '#737980',
      roughness: 0.92,
      metalness: 0.03,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const curbMat = new THREE.MeshStandardMaterial({
      color: '#b4bbb3',
      roughness: 0.9,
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

    const [px, pz] = PINE_JUNCTION_POINT;
    const roadGeos: THREE.BufferGeometry[] = [
      createRibbonGeometry(
        PINE_FOREST_LOOP_SAMPLES,
        true,
        -ROAD_HALF_WIDTH,
        ROAD_HALF_WIDTH,
        0.029,
      ),
    ];

    const curbGeos: THREE.BufferGeometry[] = [
      createCurbGeometry(PINE_FOREST_LOOP_SAMPLES, true, ROAD_HALF_WIDTH, 1, 0.01),
      createCurbGeometry(
        PINE_FOREST_LOOP_SAMPLES,
        true,
        ROAD_HALF_WIDTH,
        -1,
        0.01,
        (a, b) =>
          nearPoint(a.x, a.z, px, pz, ROAD_HALF_WIDTH + 1.2) ||
          nearPoint(b.x, b.z, px, pz, ROAD_HALF_WIDTH + 1.2) ||
          nearPoint(a.x, a.z, -44, TUNNEL_Z, ROAD_HALF_WIDTH + 1.6) ||
          nearPoint(b.x, b.z, -44, TUNNEL_Z, ROAD_HALF_WIDTH + 1.6),
      ),
    ];

    const dashMatrices: THREE.Matrix4[] = [];
    collectDashedLineMatrices(dashMatrices, PINE_FOREST_LOOP_SAMPLES, true);

    const roadMerged = mergeAndDisposeGeometries(roadGeos);
    if (roadMerged) {
      const mesh = new THREE.Mesh(roadMerged, roadMat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    const curbMerged = mergeAndDisposeGeometries(curbGeos);
    if (curbMerged) {
      const mesh = new THREE.Mesh(curbMerged, curbMat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    const dashes = buildInstancedDashes(dashMatrices, dashMat);
    if (dashes) group.add(dashes);

    // Dense instanced pine forest & boulders
    const rand = createSeededRandom(5512);
    const pinePlacements: PropPlacement[] = [];
    let attempts = 0;

    while (pinePlacements.length < 155 && attempts < 2200) {
      attempts++;
      const x = -152 + rand() * 124;
      const z = -274 + rand() * 114;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 3.8) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.5 || y > 13.5) continue;

      let tooClose = false;
      for (const p of pinePlacements) {
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < 20) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      pinePlacements.push({
        x,
        y,
        z,
        scale: 0.9 + rand() * 0.65,
        yaw: rand() * Math.PI * 2,
      });
    }

    colliders.push(
      ...buildPineTrees(
        group,
        pinePlacements,
        {
          palette: [
            new THREE.Color('#255c34'),
            new THREE.Color('#2e6c3c'),
            new THREE.Color('#1f4f2b'),
          ],
        },
        rand,
      ),
    );

    const rockPlacements: RockPlacement[] = [];
    for (let i = 0; i < 36; i++) {
      const x = -150 + rand() * 120;
      const z = -272 + rand() * 110;
      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 2.8) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.2) continue;

      rockPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 0.6 + rand() * 0.85,
        sy: 0.45 + rand() * 0.55,
        sz: 0.6 + rand() * 0.85,
        rx: rand() * Math.PI,
        yaw: rand() * Math.PI,
        rz: rand() * Math.PI,
      });
    }

    colliders.push(
      ...buildRocks(
        group,
        rockPlacements,
        [new THREE.Color('#777e84'), new THREE.Color('#666d73'), new THREE.Color('#8a9096')],
        rand,
      ),
    );

    scene.add(group);

    colliders.push(
      ...buildRoadSigns(scene, [
        {
          x: -41,
          z: TUNNEL_Z - 7.5,
          yaw: 0,
          style: 'regional',
          header: 'Pine Forest',
          lines: [
            { text: 'Hill Tunnel & Alps', arrow: 'left' },
            { text: 'Forest Loop & Hwy', arrow: 'right' },
          ],
        },
      ]),
    );

    return { colliders };
  },
};
