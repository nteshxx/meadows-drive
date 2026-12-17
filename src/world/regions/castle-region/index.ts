import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import {
  buildDeciduousTrees,
  buildPineTrees,
  buildRocks,
  type PropPlacement,
  type RockPlacement,
} from '../../shared/foliageFactory';
import {
  bpToWorld,
  CASTLE_POS,
  createSeededRandom,
  getCastleBlend,
  getRoadProximity,
  getTerrainHeight,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { buildCastleFortress } from './landmarks';

/** Builds Zone 07: Castle Highlands (medieval fortress ruins, autumn forest, granite outcrops). */
export const castleRegion: RegionDefinition = {
  id: 'castle',
  name: 'Castle Highlands',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'CastleHighlands';
    const rand = createSeededRandom(7707);

    const colliders: CircleCollider[] = [];
    buildCastleFortress(group, colliders);

    const autumnTrees: PropPlacement[] = [];
    const pines: PropPlacement[] = [];
    const rocks: RockPlacement[] = [];

    for (let i = 0; i < 380; i++) {
      const bpX = 635 + rand() * 320;
      const bpY = 700 + rand() * 265;
      const [x, z] = bpToWorld(bpX, bpY);

      if (getCastleBlend(x, z) < 0.3) continue;
      if (Math.hypot(x - CASTLE_POS.x, z - CASTLE_POS.z) < 44) continue;
      if (getRoadProximity(x, z).distance < 12) continue;

      const y = getTerrainHeight(x, z);
      if (y < 2.5) continue;

      const roll = rand();
      if (roll < 0.68) {
        autumnTrees.push({
          x,
          y,
          z,
          scale: 1.45 + rand() * 1.15,
          yaw: rand() * Math.PI * 2,
        });
      } else if (roll < 0.88) {
        pines.push({
          x,
          y,
          z,
          scale: 1.5 + rand() * 0.9,
          yaw: rand() * Math.PI * 2,
        });
      } else {
        rocks.push({
          x,
          y,
          z,
          scale: 1,
          yaw: rand() * Math.PI * 2,
          sx: 2.0 + rand() * 2.8,
          sy: 1.2 + rand() * 1.8,
          sz: 2.0 + rand() * 2.8,
          rx: (rand() - 0.5) * 0.35,
          rz: (rand() - 0.5) * 0.35,
        });
      }
    }

    // Autumn palette matching map_top_view.png top-right Castle Highlands
    colliders.push(
      ...buildDeciduousTrees(
        group,
        autumnTrees,
        [
          new THREE.Color('#df9f34'),
          new THREE.Color('#d96b2b'),
          new THREE.Color('#b84735'),
          new THREE.Color('#7ca342'),
          new THREE.Color('#e6b645'),
        ],
        rand,
      ),
    );
    colliders.push(
      ...buildPineTrees(
        group,
        pines,
        { palette: [new THREE.Color('#47783d'), new THREE.Color('#5a8c45')] },
        rand,
      ),
    );
    colliders.push(
      ...buildRocks(
        group,
        rocks,
        [new THREE.Color('#8e887e'), new THREE.Color('#78726a'), new THREE.Color('#a19b90')],
        rand,
      ),
    );

    scene.add(group);
    return { colliders };
  },
};
