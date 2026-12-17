import type * as THREE from 'three';
import type { CircleCollider, RegionId, WallCollider } from '../../types/world';
import { alpineRegion } from './alpine-region';
import { castleRegion } from './castle-region';
import { coastRegion } from './coast-region';
import { downtownRegion } from './downtown-region';
import { farmlandRegion } from './farmland-region';
import { roadNetworkRegion } from './road-network';
import type { RegionDefinition } from './types';

export const REGION_LABELS: Record<RegionId, string> = {
  downtown: 'Central Metropolis',
  alpine: 'Alpine Snow Pass',
  coast: 'Coastal Resort',
  farmland: 'Rural Valley',
  canyon: 'Canyon Badlands',
  port: 'Cargo Harbor',
  castle: 'Castle Highlands',
  highway: 'Expressway Network',
};

const REGION_DEFINITIONS: readonly RegionDefinition[] = [
  roadNetworkRegion,
  downtownRegion,
  alpineRegion,
  castleRegion,
  coastRegion,
  farmlandRegion,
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
