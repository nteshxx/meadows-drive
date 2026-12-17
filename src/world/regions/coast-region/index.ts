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
import {
  bpToWorld,
  createSeededRandom,
  getCoastalSandBlend,
  getRoadProximity,
  getTerrainHeight,
  LIGHTHOUSE_HEADLAND,
  WATER_LEVEL,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import {
  buildCoastalBuildings,
  buildLighthouseLandmark,
  buildMarinaAndPier,
  generateCoastalBuildingSpecs,
} from './landmarks';

/** Builds Zone 03: Coastal Resort & Marina (lighthouse, docks, resort hotels, palms, umbrellas). */
export const coastRegion: RegionDefinition = {
  id: 'coast',
  name: 'Coastal Resort',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'CoastalResort';
    const rand = createSeededRandom(3030);
    const colliders: CircleCollider[] = [];

    const beamPivot = buildLighthouseLandmark(group, colliders);
    buildMarinaAndPier(group, colliders);
    colliders.push(...buildCoastalBuildings(group, generateCoastalBuildingSpecs()));

    // Coastal palms, headland/reef rocks, driftwood & beach umbrellas
    const palms: PropPlacement[] = [];
    const rocks: RockPlacement[] = [];
    const driftwood: PropPlacement[] = [];
    const umbrellaCanopies: THREE.Matrix4[] = [];
    const umbrellaColors: THREE.Color[] = [];
    const umbrellaPoles: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    const umbrellaPalette = [
      new THREE.Color('#e25241'),
      new THREE.Color('#f2ba36'),
      new THREE.Color('#38b0c4'),
      new THREE.Color('#f28549'),
    ];

    for (let i = 0; i < 240; i++) {
      const bpX = 35 + rand() * 425;
      const bpY = 95 + rand() * 210;
      const [x, z] = bpToWorld(bpX, bpY);
      if (getRoadProximity(x, z).distance < 12) continue;
      if (Math.hypot(x - LIGHTHOUSE_HEADLAND.x, z - LIGHTHOUSE_HEADLAND.z) < 26) continue;

      const y = getTerrainHeight(x, z);
      const sand = getCoastalSandBlend(x, z);

      if (y < WATER_LEVEL + 0.3 && y > WATER_LEVEL - 2.2 && rand() < 0.25) {
        // Coastal reef & islet rocks
        rocks.push({
          x,
          y: Math.max(y, WATER_LEVEL - 0.6),
          z,
          scale: 1,
          yaw: rand() * Math.PI * 2,
          sx: 2.5 + rand() * 4.0,
          sy: 1.4 + rand() * 2.2,
          sz: 2.5 + rand() * 4.0,
          rx: (rand() - 0.5) * 0.3,
          rz: (rand() - 0.5) * 0.3,
        });
        continue;
      }

      if (y < WATER_LEVEL + 0.6) continue;

      if (sand > 0.35 && y < 3.4 && rand() < 0.24) {
        // Beach umbrellas near resort shoreline
        dummy.position.set(x, y + 1.15, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        umbrellaPoles.push(dummy.matrix.clone());

        dummy.position.set(x, y + 2.15, z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        umbrellaCanopies.push(dummy.matrix.clone());
        const uCol = umbrellaPalette[Math.floor(rand() * umbrellaPalette.length)];
        if (uCol) umbrellaColors.push(uCol);
      } else if (sand > 0.3 && y < 3.0 && rand() < 0.14) {
        driftwood.push({ x, y, z, scale: 1.2 + rand() * 0.6, yaw: rand() * Math.PI * 2 });
      } else if (rand() < 0.52) {
        palms.push({ x, y, z, scale: 1.35 + rand() * 0.65, yaw: rand() * Math.PI * 2 });
      }
    }

    // Extra headland rocks around lighthouse peninsula
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const dist = 24 + rand() * 18;
      const rx = LIGHTHOUSE_HEADLAND.x + Math.cos(a) * dist;
      const rz = LIGHTHOUSE_HEADLAND.z + Math.sin(a) * dist;
      rocks.push({
        x: rx,
        y: Math.max(WATER_LEVEL - 0.4, getTerrainHeight(rx, rz)),
        z: rz,
        scale: 1,
        yaw: rand() * Math.PI * 2,
        sx: 3.0 + rand() * 3.5,
        sy: 1.8 + rand() * 2.4,
        sz: 3.0 + rand() * 3.5,
        rx: (rand() - 0.5) * 0.35,
        rz: (rand() - 0.5) * 0.35,
      });
    }

    colliders.push(...buildPalmTrees(group, palms, rand));
    colliders.push(
      ...buildRocks(
        group,
        rocks,
        [new THREE.Color('#8f887d'), new THREE.Color('#7a7368'), new THREE.Color('#a39b8e')],
        rand,
      ),
    );
    colliders.push(...buildDriftwoodLogs(group, driftwood));

    const poleMesh = buildInstancedMesh(
      new THREE.CylinderGeometry(0.08, 0.08, 2.3, 6),
      new THREE.MeshStandardMaterial({ color: '#e8eaed', roughness: 0.7 }),
      umbrellaPoles,
    );
    const canopyMesh = buildInstancedMesh(
      new THREE.ConeGeometry(2.1, 0.85, 6),
      new THREE.MeshStandardMaterial({ roughness: 0.82, flatShading: true }),
      umbrellaCanopies,
      umbrellaColors,
    );
    if (poleMesh) group.add(poleMesh);
    if (canopyMesh) group.add(canopyMesh);

    scene.add(group);

    return {
      colliders,
      update(elapsed, _carX, _carZ, reducedMotion) {
        if (!reducedMotion) {
          beamPivot.rotation.y = elapsed * 0.65;
        }
      },
    };
  },
};
