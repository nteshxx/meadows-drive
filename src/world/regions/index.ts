import type * as THREE from 'three';
import type { CircleCollider, RegionId, WallCollider } from '../../types/world';
import { canyonRegion } from './canyon-region';
import { circuitRegion } from './circuit-region';
import { cityRegion } from './city-region';
import { coastRegion } from './coast-region';
import { deltaRegion } from './delta-region';
import { desertRegion } from './desert-region';
import { highwayNetworkRegion } from './highway-network';
import { lakeRegion } from './lake-region';
import { meadowsRegion } from './meadows-region';
import { microLandmarksOverlay } from './microLandmarks';
import { mountainRegion } from './mountain-region';
import { pineForestRegion } from './pine-forest-region';
import { snowRegion } from './snow-region';
import type { RegionDefinition } from './types';

export const REGION_LABELS: Record<RegionId, string> = {
  meadows: 'Sunny Meadows',
  coast: 'Coastal Loop',
  mountains: 'Alpine Switchbacks',
  'pine-forest': 'Pine Forest',
  lake: 'Lakeshore Estates',
  snow: 'Frost Peak',
  desert: 'Dune Desert',
  delta: 'Delta Village',
  canyon: 'Canyon Mesa',
  circuit: 'Skyline Circuit',
  city: 'Skyline City',
};

const REGION_DEFINITIONS: readonly RegionDefinition[] = [
  meadowsRegion,
  cityRegion,
  highwayNetworkRegion,
  coastRegion,
  pineForestRegion,
  mountainRegion,
  lakeRegion,
  snowRegion,
  desertRegion,
  deltaRegion,
  canyonRegion,
  circuitRegion,
  microLandmarksOverlay,
];

export interface WorldRegionsRig {
  colliders: CircleCollider[];
  wallColliders: WallCollider[];
  update: (
    elapsed: number,
    carX: number,
    carZ: number,
    reducedMotion: boolean,
    nightStrength?: number,
  ) => void;
}

export const REGION_COUNT = REGION_DEFINITIONS.length;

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
    update(elapsed, carX, carZ, reducedMotion, nightStrength) {
      for (const fn of updaters) {
        fn(elapsed, carX, carZ, reducedMotion, nightStrength);
      }
    },
  };
}

/** Builds world regions incrementally across event-loop turns so loading UI paints real progress. */
export async function buildWorldRegionsAsync(
  scene: THREE.Scene,
  onRegionBuilt: (completed: number, total: number, regionName: string) => void,
  isCancelled: () => boolean,
): Promise<WorldRegionsRig | null> {
  const colliders: CircleCollider[] = [];
  const wallColliders: WallCollider[] = [];
  const updaters: NonNullable<ReturnType<RegionDefinition['build']>['update']>[] = [];

  for (let i = 0; i < REGION_DEFINITIONS.length; i++) {
    if (isCancelled()) return null;
    const region = REGION_DEFINITIONS[i];
    if (!region) continue;
    onRegionBuilt(i, REGION_DEFINITIONS.length, region.name);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    if (isCancelled()) return null;

    const result = region.build(scene);
    colliders.push(...result.colliders);
    if (result.wallColliders) {
      wallColliders.push(...result.wallColliders);
    }
    if (result.update) {
      updaters.push(result.update);
    }
    onRegionBuilt(i + 1, REGION_DEFINITIONS.length, region.name);
  }

  return {
    colliders,
    wallColliders,
    update(elapsed, carX, carZ, reducedMotion, nightStrength) {
      for (const fn of updaters) {
        fn(elapsed, carX, carZ, reducedMotion, nightStrength);
      }
    },
  };
}
