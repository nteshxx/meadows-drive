import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { bpToWorld, createSeededRandom } from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { buildDowntownLandmarks } from './landmarks';
import {
  buildDowntownBuildings,
  type DowntownBuildingSpec,
  type SkyscraperStyle,
} from './skyscrapers';

function generateDowntownDistrictSpecs(): DowntownBuildingSpec[] {
  const rand = createSeededRandom(8842);
  const specs: DowntownBuildingSpec[] = [];

  // 1. Hero centerpiece tapered blue-glass spire skyscraper
  const [heroX, heroZ] = bpToWorld(492, 622);
  specs.push({
    x: heroX,
    z: heroZ,
    yaw: Math.PI * 0.25,
    width: 24,
    depth: 24,
    height: 112,
    style: 'tapered-spire',
  });

  // 2. Dense Downtown core skyscraper & mid-rise grid (avoiding Central Park & Stadium)
  const coreStyles: SkyscraperStyle[] = [
    'stepped-office',
    'terracotta-twin',
    'chamfer-angle',
    'beige-ribs',
    'terraced-podium',
    'ochre-apartment',
  ];

  const [parkX, parkZ] = bpToWorld(470, 578);
  const [stadX, stadZ] = bpToWorld(552, 566);

  for (let bpX = 415; bpX <= 565; bpX += 16) {
    for (let bpY = 505; bpY <= 675; bpY += 16) {
      const [wx, wz] = bpToWorld(bpX + (rand() - 0.5) * 4, bpY + (rand() - 0.5) * 4);
      if (Math.hypot(wx - heroX, wz - heroZ) < 42) continue;
      if (Math.hypot(wx - parkX, wz - parkZ) < 72) continue;
      if (Math.hypot(wx - stadX, wz - stadZ) < 76) continue;

      const distFromCore = Math.hypot(bpX - 492, bpY - 615);
      const isTallCore = distFromCore < 58;
      const style = isTallCore
        ? (coreStyles[Math.floor(rand() * 5)] ?? 'stepped-office')
        : rand() > 0.45
          ? 'ochre-apartment'
          : 'corner-retail';

      const height = isTallCore ? 56 + rand() * 38 : 20 + rand() * 26;
      const w = 16 + rand() * 8;
      const d = 16 + rand() * 8;

      specs.push({
        x: wx,
        z: wz,
        yaw: Math.PI * 0.25 + Math.floor(rand() * 4) * (Math.PI * 0.5),
        width: w,
        depth: d,
        height,
        style,
      });
    }
  }

  // 3. Northern Civic & Mid-Rise District inside the northern highway loop (bpX: 435..545, bpY: 705..795)
  const [civicX, civicZ] = bpToWorld(492, 760);
  specs.push({
    x: civicX,
    z: civicZ,
    yaw: 0,
    width: 26,
    depth: 20,
    height: 18,
    style: 'civic-hall',
  });

  const civicStyles: SkyscraperStyle[] = ['ochre-apartment', 'corner-retail', 'beige-ribs'];
  for (let bpX = 435; bpX <= 545; bpX += 18) {
    for (let bpY = 708; bpY <= 795; bpY += 18) {
      const [wx, wz] = bpToWorld(bpX + (rand() - 0.5) * 4, bpY + (rand() - 0.5) * 4);
      if (Math.hypot(wx - civicX, wz - civicZ) < 42) continue;
      const style = civicStyles[Math.floor(rand() * civicStyles.length)] ?? 'ochre-apartment';
      specs.push({
        x: wx,
        z: wz,
        yaw: (Math.floor(rand() * 4) * Math.PI) / 2,
        width: 15 + rand() * 7,
        depth: 14 + rand() * 7,
        height: 16 + rand() * 22,
        style,
      });
    }
  }

  return specs;
}

/** Builds Zone 01: Central Metropolis / Downtown skyscrapers, stadium, park, civic district, toll & island villa. */
export const downtownRegion: RegionDefinition = {
  id: 'downtown',
  name: 'Central Metropolis',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'DowntownMetropolis';

    const colliders: CircleCollider[] = [];
    const buildingSpecs = generateDowntownDistrictSpecs();
    colliders.push(...buildDowntownBuildings(group, buildingSpecs));
    colliders.push(...buildDowntownLandmarks(group));

    scene.add(group);
    return { colliders };
  },
};
