import type { RegionDefinition } from '../types';
import { createFoliage } from './createMeadowsFoliage';
import { createHouses } from './createMeadowsHouses';
import { createRoads } from './createMeadowsRoads';
import { createMeadowsLandmarks } from './landmarks';

export const meadowsRegion: RegionDefinition = {
  id: 'meadows',
  name: 'Sunny Meadows',
  build(scene) {
    const roads = createRoads(scene);
    const landmarks = createMeadowsLandmarks(scene);
    const houses = createHouses(scene);
    const foliage = createFoliage(scene, houses.exclusionZones);
    return {
      colliders: [
        ...roads.colliders,
        ...landmarks.colliders,
        ...houses.colliders,
        ...foliage.colliders,
      ],
      wallColliders: [...roads.wallColliders, ...landmarks.wallColliders],
    };
  },
};
