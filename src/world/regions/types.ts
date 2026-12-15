import type * as THREE from 'three';
import type { CircleCollider, RegionId } from '../../types/world';

export interface ExclusionZone {
  x: number;
  z: number;
  radius: number;
}

export interface RegionBuildResult {
  colliders: CircleCollider[];
  update?: (elapsed: number, carX: number, carZ: number, reducedMotion: boolean) => void;
}

export interface RegionDefinition {
  id: RegionId;
  name: string;
  build: (scene: THREE.Scene) => RegionBuildResult;
}
