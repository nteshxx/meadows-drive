import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import {
  buildPineTrees,
  buildRocks,
  buildSnowMounds,
  type PropPlacement,
  type RockPlacement,
} from '../../shared/foliageFactory';
import {
  bpToWorld,
  createSeededRandom,
  getAlpineBlend,
  getDamBasinNormDist,
  getRoadProximity,
  getSnowBlend,
  getTerrainHeight,
  OBSERVATORY_POS,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import {
  buildAlpineChalets,
  buildAlpineObservatory,
  buildMountainDam,
  generateAlpineChaletSpecs,
} from './landmarks';

/** Builds Zone 02: Alpine Peaks & Snow Pass (dam, observatory, chalets, snow pines, localized snowfall). */
export const alpineRegion: RegionDefinition = {
  id: 'alpine',
  name: 'Alpine Snow Pass',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'AlpineSnowPass';
    const rand = createSeededRandom(3102);

    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    buildMountainDam(group, colliders, wallColliders);
    const observatoryDome = buildAlpineObservatory(group, colliders);
    colliders.push(...buildAlpineChalets(group, generateAlpineChaletSpecs()));

    // Scatter snow-dusted alpine pines, lower green pines, granite boulders & snowbanks
    const snowPines: PropPlacement[] = [];
    const greenPines: PropPlacement[] = [];
    const rocks: RockPlacement[] = [];
    const snowMounds: RockPlacement[] = [];

    for (let i = 0; i < 420; i++) {
      const bpX = 24 + rand() * 295;
      const bpY = 485 + rand() * 480;
      const [x, z] = bpToWorld(bpX, bpY);

      if (getAlpineBlend(x, z) < 0.35) continue;
      if (bpX < 258 && getDamBasinNormDist(x, z) < 1.06) continue;
      if (Math.hypot(x - OBSERVATORY_POS.x, z - OBSERVATORY_POS.z) < 26) continue;
      if (getRoadProximity(x, z).distance < 12.5) continue;

      const y = getTerrainHeight(x, z);
      if (y < 4.0) continue;

      const snow = getSnowBlend(x, z);
      const roll = rand();
      if (roll < 0.66) {
        const placement: PropPlacement = {
          x,
          y,
          z,
          scale: 1.55 + rand() * 1.15,
          yaw: rand() * Math.PI * 2,
        };
        if (snow > 0.32) {
          snowPines.push(placement);
        } else {
          greenPines.push(placement);
        }
      } else if (roll < 0.86) {
        rocks.push({
          x,
          y,
          z,
          scale: 1,
          yaw: rand() * Math.PI * 2,
          sx: 2.2 + rand() * 3.4,
          sy: 1.5 + rand() * 2.5,
          sz: 2.2 + rand() * 3.4,
          rx: (rand() - 0.5) * 0.4,
          rz: (rand() - 0.5) * 0.4,
        });
      } else if (snow > 0.25) {
        snowMounds.push({
          x,
          y,
          z,
          scale: 1,
          yaw: rand() * Math.PI * 2,
          sx: 3.5 + rand() * 4.5,
          sy: 1.1 + rand() * 1.3,
          sz: 2.8 + rand() * 3.6,
          rx: 0,
          rz: 0,
        });
      }
    }

    colliders.push(
      ...buildPineTrees(
        group,
        snowPines,
        { palette: [new THREE.Color('#2f6448'), new THREE.Color('#3b7352')], snowTop: true },
        rand,
      ),
    );
    colliders.push(
      ...buildPineTrees(
        group,
        greenPines,
        { palette: [new THREE.Color('#346e42'), new THREE.Color('#427d4b')], snowTop: false },
        rand,
      ),
    );
    colliders.push(
      ...buildRocks(
        group,
        rocks,
        [new THREE.Color('#7c828a'), new THREE.Color('#9298a0'), new THREE.Color('#6a7078')],
        rand,
      ),
    );
    buildSnowMounds(group, snowMounds);

    // Localized falling snow particles centered around the car when driving in snowy heights
    const flakeCount = 260;
    const flakePositions = new Float32Array(flakeCount * 3);
    const flakeOffsets = new Float32Array(flakeCount * 3);
    for (let i = 0; i < flakeCount; i++) {
      flakeOffsets[i * 3] = (rand() - 0.5) * 95;
      flakeOffsets[i * 3 + 1] = rand() * 32;
      flakeOffsets[i * 3 + 2] = (rand() - 0.5) * 95;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(flakePositions, 3));
    const snowMat = new THREE.PointsMaterial({
      color: '#f7fbff',
      size: 0.42,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const snowPoints = new THREE.Points(snowGeo, snowMat);
    snowPoints.frustumCulled = false;
    snowPoints.visible = false;
    group.add(snowPoints);

    scene.add(group);

    return {
      colliders,
      wallColliders,
      update(elapsed, carX, carZ, reducedMotion) {
        if (!reducedMotion) {
          observatoryDome.rotation.y = Math.sin(elapsed * 0.16) * 0.55;
        }

        const inSnow = getSnowBlend(carX, carZ) > 0.18;
        snowPoints.visible = inSnow && !reducedMotion;
        if (snowPoints.visible) {
          const carY = getTerrainHeight(carX, carZ);
          const posAttr = snowGeo.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < flakeCount; i++) {
            const ox = flakeOffsets[i * 3] ?? 0;
            const oy = flakeOffsets[i * 3 + 1] ?? 0;
            const oz = flakeOffsets[i * 3 + 2] ?? 0;
            const fallY = (((oy - elapsed * 4.2) % 32) + 32) % 32;
            posAttr.setXYZ(
              i,
              carX + ox + Math.sin(elapsed * 1.4 + i) * 1.8,
              carY + fallY,
              carZ + oz + Math.cos(elapsed * 1.1 + i) * 1.8,
            );
          }
          posAttr.needsUpdate = true;
        }
      },
    };
  },
};
