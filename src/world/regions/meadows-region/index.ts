import type { RegionDefinition } from '../types';
import { createBankBuilding } from './bankBuilding';
import { createFoliage } from './createMeadowsFoliage';
import { createHouses } from './createMeadowsHouses';
import { createRoads } from './createMeadowsRoads';
import { createFootballStadium } from './footballStadium';
import { createMeadowsLandmarks } from './landmarks';

export const meadowsRegion: RegionDefinition = {
  id: 'meadows',
  name: 'Sunny Meadows',
  build(scene) {
    const roads = createRoads(scene);
    const landmarks = createMeadowsLandmarks(scene);
    const houses = createHouses(scene);
    const foliage = createFoliage(scene, houses.exclusionZones);
    const stadium = createFootballStadium(scene);
    const bank = createBankBuilding(scene);
    return {
      colliders: [
        ...roads.colliders,
        ...landmarks.colliders,
        ...houses.colliders,
        ...foliage.colliders,
        ...stadium.colliders,
        ...bank.colliders,
      ],
      wallColliders: [...roads.wallColliders, ...landmarks.wallColliders, ...stadium.wallColliders],
    };
  },
};
