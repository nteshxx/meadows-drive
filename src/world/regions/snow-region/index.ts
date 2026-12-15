import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import {
  buildPineTrees,
  buildRocks,
  buildSnowMounds,
  type PropPlacement,
  type RockPlacement,
} from '../../shared/foliageFactory';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import {
  buildInstancedDashes,
  collectDashedLineMatrices,
  createCurbGeometry,
  createRibbonGeometry,
} from '../../shared/roadBuilder';
import { buildRoadSigns } from '../../shared/signageBuilder';
import {
  createSeededRandom,
  getRoadProximity,
  getTerrainHeight,
  ROAD_HALF_WIDTH,
  SNOW_CABIN_POS,
  SNOW_LOOP_SAMPLES,
  SNOWMAN_PLAZA,
  WATER_LEVEL,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { createSnowLandmarks } from './landmarks';

function createSnowflakeTexture(): THREE.CanvasTexture {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const center = size / 2;
    const grad = ctx.createRadialGradient(center, center, 1, center, center, center);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.5, 'rgba(235, 245, 255, 0.7)');
    grad.addColorStop(1, 'rgba(235, 245, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export const snowRegion: RegionDefinition = {
  id: 'snow',
  name: 'Frost Peak',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'SnowRegion';
    const colliders: CircleCollider[] = [];

    // Snow-dusted highland road loop
    const snowRoadMat = new THREE.MeshStandardMaterial({
      color: '#c7d5e3',
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const snowCurbMat = new THREE.MeshStandardMaterial({
      color: '#e5eff8',
      roughness: 0.9,
      metalness: 0.02,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -0.5,
      polygonOffsetUnits: -0.5,
    });

    const dashMat = new THREE.MeshStandardMaterial({
      color: '#f5e7b2',
      roughness: 0.75,
      metalness: 0,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const roadGeo = mergeAndDisposeGeometries([
      createRibbonGeometry(SNOW_LOOP_SAMPLES, true, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.03),
    ]);
    if (roadGeo) {
      const roadMesh = new THREE.Mesh(roadGeo, snowRoadMat);
      roadMesh.receiveShadow = true;
      group.add(roadMesh);
    }

    const skipConnectorCurb = (a: { x: number; z: number }, b: { x: number; z: number }): boolean =>
      (a.x > -175 && Math.abs(a.z) < ROAD_HALF_WIDTH + 1.4) ||
      (b.x > -175 && Math.abs(b.z) < ROAD_HALF_WIDTH + 1.4);

    const curbGeo = mergeAndDisposeGeometries([
      createCurbGeometry(SNOW_LOOP_SAMPLES, true, ROAD_HALF_WIDTH, -1, 0.01, skipConnectorCurb),
      createCurbGeometry(SNOW_LOOP_SAMPLES, true, ROAD_HALF_WIDTH, 1, 0.01, skipConnectorCurb),
    ]);
    if (curbGeo) {
      const curbMesh = new THREE.Mesh(curbGeo, snowCurbMat);
      curbMesh.receiveShadow = true;
      group.add(curbMesh);
    }

    const dashMatrices: THREE.Matrix4[] = [];
    collectDashedLineMatrices(dashMatrices, SNOW_LOOP_SAMPLES, true);
    const dashes = buildInstancedDashes(dashMatrices, dashMat);
    if (dashes) group.add(dashes);

    // Snow-laden instanced pine trees, boulders & snowdrift mounds
    const rand = createSeededRandom(3108);
    const pinePlacements: PropPlacement[] = [];
    let attempts = 0;

    while (pinePlacements.length < 95 && attempts < 1400) {
      attempts++;
      const x = -292 + rand() * 136;
      const z = -98 + rand() * 196;

      if ((x - SNOWMAN_PLAZA.x) ** 2 + (z - SNOWMAN_PLAZA.z) ** 2 < 100) continue;
      if ((x - SNOW_CABIN_POS.x) ** 2 + (z - SNOW_CABIN_POS.z) ** 2 < 64) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 4.2) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.6) continue;

      let tooClose = false;
      for (const p of pinePlacements) {
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < 24) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      pinePlacements.push({
        x,
        y,
        z,
        scale: 0.9 + rand() * 0.6,
        yaw: rand() * Math.PI * 2,
      });
    }

    colliders.push(
      ...buildPineTrees(
        group,
        pinePlacements,
        {
          palette: [
            new THREE.Color('#275442'),
            new THREE.Color('#2f644e'),
            new THREE.Color('#39725a'),
          ],
          snowTop: true,
        },
        rand,
      ),
    );

    const rockPlacements: RockPlacement[] = [];
    for (let i = 0; i < 34; i++) {
      const x = -290 + rand() * 132;
      const z = -96 + rand() * 192;
      if ((x - SNOWMAN_PLAZA.x) ** 2 + (z - SNOWMAN_PLAZA.z) ** 2 < 81) continue;
      if ((x - SNOW_CABIN_POS.x) ** 2 + (z - SNOW_CABIN_POS.z) ** 2 < 49) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 3.0) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.3) continue;

      rockPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 0.6 + rand() * 0.9,
        sy: 0.45 + rand() * 0.6,
        sz: 0.6 + rand() * 0.9,
        rx: rand() * Math.PI,
        yaw: rand() * Math.PI,
        rz: rand() * Math.PI,
      });
    }

    colliders.push(
      ...buildRocks(
        group,
        rockPlacements,
        [new THREE.Color('#8e9aa6'), new THREE.Color('#7a8794'), new THREE.Color('#c2d0de')],
        rand,
      ),
    );

    const moundPlacements: RockPlacement[] = [];
    for (let i = 0; i < 42; i++) {
      const x = -286 + rand() * 124;
      const z = -92 + rand() * 184;
      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 2.4) continue;
      const y = getTerrainHeight(x, z);
      moundPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 1.8 + rand() * 1.9,
        sy: 0.45 + rand() * 0.45,
        sz: 1.5 + rand() * 1.7,
        rx: 0,
        yaw: rand() * Math.PI * 2,
        rz: 0,
      });
    }
    buildSnowMounds(group, moundPlacements);

    // Localized falling snow particles hovering over Frost Peak
    const flakeCount = 360;
    const flakePositions = new Float32Array(flakeCount * 3);
    const flakeSpeeds = new Float32Array(flakeCount);
    for (let i = 0; i < flakeCount; i++) {
      flakePositions[i * 3] = -295 + rand() * 140;
      flakePositions[i * 3 + 1] = 2 + rand() * 22;
      flakePositions[i * 3 + 2] = -105 + rand() * 210;
      flakeSpeeds[i] = 2.0 + rand() * 2.2;
    }

    const flakeGeo = new THREE.BufferGeometry();
    flakeGeo.setAttribute('position', new THREE.BufferAttribute(flakePositions, 3));
    const flakeMat = new THREE.PointsMaterial({
      map: createSnowflakeTexture(),
      color: '#ffffff',
      size: 0.65,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      fog: true,
    });
    const snowPoints = new THREE.Points(flakeGeo, flakeMat);
    snowPoints.frustumCulled = false;
    group.add(snowPoints);

    scene.add(group);

    // Landmarks: Snowman cluster & Alpine cabin
    colliders.push(...createSnowLandmarks(scene));

    // Directional Frost Peak signboards
    colliders.push(
      ...buildRoadSigns(scene, [
        {
          x: -158,
          z: -7.4,
          yaw: Math.PI / 2,
          style: 'regional',
          header: 'Frost Peak',
          lines: [
            { text: 'Snowman Meadow', arrow: 'left' },
            { text: 'Alpine Cabin & Ridge', arrow: 'right' },
          ],
        },
        {
          x: -248,
          z: 24,
          yaw: Math.PI * 0.35,
          style: 'regional',
          header: 'Snowman Plaza',
          lines: [
            { text: 'Snowman Family', arrow: 'right' },
            { text: 'Grand Highway', arrow: 'up' },
          ],
        },
      ]),
    );

    let lastSnowUpdate = 0;

    return {
      colliders,
      update(elapsed, carX, _carZ, reducedMotion) {
        if (reducedMotion || carX > -120) {
          lastSnowUpdate = elapsed;
          return;
        }
        const dt = Math.min(0.05, Math.max(0, elapsed - lastSnowUpdate));
        lastSnowUpdate = elapsed;
        if (dt <= 0) return;

        const posAttr = flakeGeo.attributes.position;
        if (!(posAttr instanceof THREE.BufferAttribute)) return;
        const arr = posAttr.array as Float32Array;
        for (let i = 0; i < flakeCount; i++) {
          const idx = i * 3;
          const speed = flakeSpeeds[i] ?? 2.4;
          arr[idx] = (arr[idx] ?? 0) + Math.sin(elapsed * 0.9 + i) * 0.55 * dt;
          let y = (arr[idx + 1] ?? 10) - speed * dt;
          if (y < 1.0) y = 22 + (i % 4);
          arr[idx + 1] = y;
        }
        posAttr.needsUpdate = true;
      },
    };
  },
};
