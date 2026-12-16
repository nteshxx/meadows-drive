import type * as THREE from 'three';
import type { CircleCollider, RegionId, WallCollider } from '../../types/world';
import { coastRegion } from './coast-region';
import { highwayNetworkRegion } from './highway-network';
import { lakeRegion } from './lake-region';
import { meadowsRegion } from './meadows-region';
import { mountainRegion } from './mountain-region';
import { pineForestRegion } from './pine-forest-region';
import { snowRegion } from './snow-region';
import type { RegionDefinition } from './types';

export const REGION_LABELS: Record<RegionId, string> = {
  meadows: 'Sunny Meadows',
  highway: 'Grand Highway',
  coast: 'Coastal Loop',
  mountains: 'Alpine Switchbacks',
  'pine-forest': 'Pine Forest',
  lake: 'Lakeside Village',
  snow: 'Frost Peak',
};

const REGION_DEFINITIONS: readonly RegionDefinition[] = [
  meadowsRegion,
  highwayNetworkRegion,
  coastRegion,
  pineForestRegion,
  mountainRegion,
  lakeRegion,
  snowRegion,
];

export interface WorldRegionsRig {
  colliders: CircleCollider[];
  wallColliders: WallCollider[];
  update: (elapsed: number, carX: number, carZ: number, reducedMotion: boolean) => void;
}

/** Builds all registered world regions and aggregates colliders and per-frame update hooks. */
export function buildWorldRegions(scene: THREE.Scene): WorldRegionsRig {
  const colliders: CircleCollider[] = [];
  const wallColliders: WallCollider[] = [];
  const updaters: NonNullable<ReturnType<RegionDefinition['build']>['update']>[] = [];

  for (const region of REGION_DEFINITIONS) {
    const result = region.build(scene);
    colliders.push(...result.colliders);
    if (result.wallColliders) {
      wallColliders.push(...result.wallColliders);
    }
    if (result.update) {
      updaters.push(result.update);
    }
  }

  return {
    colliders,
    wallColliders,
    update(elapsed, carX, carZ, reducedMotion) {
      for (const fn of updaters) {
        fn(elapsed, carX, carZ, reducedMotion);
      }
    },
  };
}
