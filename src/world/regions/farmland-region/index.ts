import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { buildMarketStalls, buildVillageBuildings } from '../../shared/buildingFactory';
import {
  buildDeciduousTrees,
  buildInstancedMesh,
  type PropPlacement,
} from '../../shared/foliageFactory';
import {
  bpToWorld,
  createSeededRandom,
  getFarmlandBlend,
  getRoadProximity,
  getTerrainHeight,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { buildFarmBarnsAndChurch, buildWindmills } from './landmarks';

/** Builds Zone 04: Rural Valley & Farmland (windmills, barns, silos, church, cottages, crops & hay). */
export const farmlandRegion: RegionDefinition = {
  id: 'farmland',
  name: 'Rural Valley',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'RuralFarmland';
    const rand = createSeededRandom(4040);
    const colliders: CircleCollider[] = [];

    const rotors = buildWindmills(group, colliders);
    buildFarmBarnsAndChurch(group, colliders);

    // Rural farmhouses & village cottages clustered along country roads
    const houseSpots: [number, number, number, string, string][] = [
      [564, 444, 0.3, '#f2e6cf', '#b8543d'],
      [598, 424, -0.4, '#e8d9bc', '#9c4b37'],
      [632, 232, 0.15, '#f0e7d4', '#b8543d'],
      [645, 206, -0.5, '#e5d4b7', '#547387'],
      [672, 218, 0.8, '#f3ebda', '#b8543d'],
      [666, 294, -0.2, '#e9dcc2', '#9c4b37'],
      [584, 218, 0.45, '#efe2c9', '#b8543d'],
      [548, 286, -0.3, '#e7d7ba', '#5d7a59'],
    ];

    const houseSpecs = houseSpots
      .map(([bpX, bpY, yaw, wallColor, roofColor]) => {
        const [x, z] = bpToWorld(bpX, bpY);
        return {
          x,
          z,
          yaw,
          width: 7.2 + rand() * 2.2,
          depth: 6.2 + rand() * 1.8,
          wallHeight: 3.4 + rand() * 0.9,
          roofHeight: 2.3 + rand() * 0.7,
          wallColor,
          roofColor,
          hasChimney: rand() > 0.35,
        };
      })
      .filter((h) => getRoadProximity(h.x, h.z).distance >= 11);

    colliders.push(...buildVillageBuildings(group, houseSpecs));

    // Roadside market stalls near the village church & covered bridge junction
    const stallCoords: [number, number, number, string][] = [
      [642, 240, 0.4, '#d9534f'],
      [636, 244, 0.4, '#f0ad4e'],
      [532, 214, -0.2, '#5cb85c'],
    ];
    const stallSpecs = stallCoords
      .map(([bpX, bpY, yaw, awningColor]) => {
        const [x, z] = bpToWorld(bpX, bpY);
        return { x, z, yaw, awningColor };
      })
      .filter((s) => getRoadProximity(s.x, s.z).distance >= 8.5);
    colliders.push(...buildMarketStalls(group, stallSpecs));

    // Instanced golden hay bales, vineyard/crop hedge rows & rural deciduous trees
    const hayMatrices: THREE.Matrix4[] = [];
    const cropRowMatrices: THREE.Matrix4[] = [];
    const cropRowColors: THREE.Color[] = [];
    const trees: PropPlacement[] = [];
    const dummy = new THREE.Object3D();

    const cropPalette = [
      new THREE.Color('#69a844'),
      new THREE.Color('#7bba4f'),
      new THREE.Color('#538f3d'),
    ];

    for (let i = 0; i < 200; i++) {
      const bpX = 535 + rand() * 185;
      const bpY = 175 + rand() * 305;
      const [x, z] = bpToWorld(bpX, bpY);
      if (getFarmlandBlend(x, z) < 0.35) continue;
      if (getRoadProximity(x, z).distance < 12) continue;

      const y = getTerrainHeight(x, z);
      if (y < 1.2) continue;

      const roll = rand();
      if (roll < 0.25) {
        dummy.position.set(x, y + 0.75, z);
        dummy.rotation.set(Math.PI * 0.5, rand() * Math.PI, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        hayMatrices.push(dummy.matrix.clone());
        colliders.push({ x, z, radius: 1.1 });
      } else if (roll < 0.65) {
        // Vineyard / crop hedge row strips aligned to plot grid
        const rowColor = cropPalette[Math.floor(rand() * cropPalette.length)] ?? cropPalette[0];
        for (let r = -1; r <= 1; r++) {
          const rx = x + r * 4.5;
          const ry = getTerrainHeight(rx, z);
          dummy.position.set(rx, ry + 0.55, z);
          dummy.rotation.set(0, 0.2, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          cropRowMatrices.push(dummy.matrix.clone());
          if (rowColor) cropRowColors.push(rowColor);
        }
      } else {
        trees.push({ x, y, z, scale: 1.25 + rand() * 0.75, yaw: rand() * Math.PI * 2 });
      }
    }

    const hayMesh = buildInstancedMesh(
      new THREE.CylinderGeometry(0.85, 0.85, 1.5, 8),
      new THREE.MeshStandardMaterial({ color: '#e6c255', roughness: 0.92, flatShading: true }),
      hayMatrices,
    );
    const cropMesh = buildInstancedMesh(
      new THREE.BoxGeometry(1.4, 1.1, 14.0),
      new THREE.MeshStandardMaterial({ roughness: 0.88, flatShading: true }),
      cropRowMatrices,
      cropRowColors,
    );
    if (hayMesh) group.add(hayMesh);
    if (cropMesh) group.add(cropMesh);

    colliders.push(
      ...buildDeciduousTrees(
        group,
        trees,
        [new THREE.Color('#5da646'), new THREE.Color('#74b84d'), new THREE.Color('#4a8f3d')],
        rand,
      ),
    );

    scene.add(group);

    return {
      colliders,
      update(elapsed, _carX, _carZ, reducedMotion) {
        if (!reducedMotion) {
          for (let i = 0; i < rotors.length; i++) {
            const rotor = rotors[i];
            if (rotor) rotor.rotation.z = elapsed * (0.45 + i * 0.12);
          }
        }
      },
    };
  },
};
