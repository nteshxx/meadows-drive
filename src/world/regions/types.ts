import type * as THREE from 'three';
import type { CircleCollider, RegionId, WallCollider } from '../../types/world';

interface RegionBuildResult {
  colliders: CircleCollider[];
  wallColliders?: WallCollider[];
  update?: (
    elapsed: number,
    carX: number,
    carZ: number,
    reducedMotion: boolean,
    nightStrength?: number,
  ) => void;
}

export interface RegionDefinition {
  id: RegionId;
  name: string;
  build: (scene: THREE.Scene) => RegionBuildResult;
}
