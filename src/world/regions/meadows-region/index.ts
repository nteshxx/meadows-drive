import type { RegionDefinition } from '../types';
import { createFoliage } from './createMeadowsFoliage';
import { createHouses } from './createMeadowsHouses';
import { createRoads } from './createMeadowsRoads';
import { createMeadowsLandmarks } from './landmarks';

export const meadowsRegion: RegionDefinition = {
  id: 'meadows',
  name: 'Sunny Meadows',
  build(scene) {
    createRoads(scene);
    const landmarkColliders = createMeadowsLandmarks(scene);
    const houses = createHouses(scene);
    const foliage = createFoliage(scene, houses.exclusionZones);
    return {
      colliders: [...landmarkColliders, ...houses.colliders, ...foliage.colliders],
    };
  },
};
