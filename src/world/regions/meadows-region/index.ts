import type { RegionDefinition } from '../types';
import { createFoliage } from './createMeadowsFoliage';
import { createHouses } from './createMeadowsHouses';
import { createRoads } from './createMeadowsRoads';

export const meadowsRegion: RegionDefinition = {
  id: 'meadows',
  name: 'Sunny Meadows',
  build(scene) {
    createRoads(scene);
    const houses = createHouses(scene);
    const foliage = createFoliage(scene, houses.exclusionZones);
    return {
      colliders: [...houses.colliders, ...foliage.colliders],
    };
  },
};
