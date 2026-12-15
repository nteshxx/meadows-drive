import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { buildMarketStalls, buildVillageBuildings } from '../../shared/buildingFactory';
import { buildInstancedMesh, buildRocks, type RockPlacement } from '../../shared/foliageFactory';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import { createCurbGeometry, createRibbonGeometry } from '../../shared/roadBuilder';
import { buildRoadSigns } from '../../shared/signageBuilder';
import {
  createSeededRandom,
  getRoadProximity,
  getTerrainHeight,
  LAKE_PLAZA_SAMPLES,
  LAKE_VILLAGE_LOOP_SAMPLES,
  ROAD_HALF_WIDTH,
  WATER_LEVEL,
  WINDMILL_POS,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { createLakeLandmarks } from './landmarks';

function createCobblestoneTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#625d56';
    ctx.fillRect(0, 0, size, size);

    const stoneColors = ['#9c9488', '#8f877b', '#a8a093', '#827b70'];
    const rows = 4;
    const cols = 4;
    const cellW = size / cols;
    const cellH = size / rows;

    for (let r = 0; r < rows; r++) {
      const stagger = (r % 2) * (cellW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const sx = c * cellW + stagger + 2;
        const sy = r * cellH + 2;
        ctx.fillStyle = stoneColors[(r * 3 + c + 4) % stoneColors.length] ?? '#9c9488';
        ctx.fillRect(sx, sy, cellW - 4, cellH - 4);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const lakeRegion: RegionDefinition = {
  id: 'lake',
  name: 'Lakeside Village',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'LakeRegion';
    const colliders: CircleCollider[] = [];

    const cobbleTex = createCobblestoneTexture();
    const cobbleMat = new THREE.MeshStandardMaterial({
      map: cobbleTex,
      roughness: 0.92,
      metalness: 0.03,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const curbMat = new THREE.MeshStandardMaterial({
      color: '#bdb6aa',
      roughness: 0.9,
      metalness: 0.02,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -0.5,
      polygonOffsetUnits: -0.5,
    });

    const plazaGeos = [
      createRibbonGeometry(
        LAKE_VILLAGE_LOOP_SAMPLES,
        true,
        -ROAD_HALF_WIDTH,
        ROAD_HALF_WIDTH,
        0.03,
      ),
      createRibbonGeometry(LAKE_PLAZA_SAMPLES, false, -11.5, 11.5, 0.032),
    ];

    const mergedCobble = mergeAndDisposeGeometries(plazaGeos, true);
    if (mergedCobble) {
      const mesh = new THREE.Mesh(mergedCobble, cobbleMat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    const skipJunctionCurbs = (a: { x: number; z: number }, b: { x: number; z: number }): boolean =>
      Math.abs(a.z) < 12.2 || Math.abs(b.z) < 12.2;

    const curbGeos = [
      createCurbGeometry(
        LAKE_VILLAGE_LOOP_SAMPLES,
        true,
        ROAD_HALF_WIDTH,
        -1,
        0.01,
        skipJunctionCurbs,
      ),
      createCurbGeometry(
        LAKE_VILLAGE_LOOP_SAMPLES,
        true,
        ROAD_HALF_WIDTH,
        1,
        0.01,
        skipJunctionCurbs,
      ),
    ];

    const mergedCurbs = mergeAndDisposeGeometries(curbGeos);
    if (mergedCurbs) {
      const mesh = new THREE.Mesh(mergedCurbs, curbMat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    // Clustered Lakeside Cottages framing the cobblestone village streets & plaza
    const houseColliders = buildVillageBuildings(group, [
      {
        x: 180,
        z: -24,
        yaw: 0,
        width: 5.2,
        depth: 4.4,
        wallHeight: 2.5,
        roofHeight: 1.9,
        wallColor: '#f3ead8',
        roofColor: '#b95440',
        hasChimney: true,
      },
      {
        x: 158,
        z: -22,
        yaw: Math.PI * 0.5,
        width: 4.8,
        depth: 4.0,
        wallHeight: 2.4,
        roofHeight: 1.8,
        wallColor: '#e8dec9',
        roofColor: '#456b8c',
        hasChimney: true,
      },
      {
        x: 159,
        z: 24,
        yaw: Math.PI * 0.5,
        width: 5.0,
        depth: 4.2,
        wallHeight: 2.5,
        roofHeight: 1.85,
        wallColor: '#f5ebd6',
        roofColor: '#3f7b58',
        hasChimney: false,
      },
      {
        x: 181,
        z: 25,
        yaw: Math.PI,
        width: 4.8,
        depth: 4.0,
        wallHeight: 2.45,
        roofHeight: 1.8,
        wallColor: '#eee2cb',
        roofColor: '#c35b45',
        hasChimney: true,
      },
      {
        x: 175,
        z: -50,
        yaw: -0.35,
        width: 4.6,
        depth: 4.0,
        wallHeight: 2.4,
        roofHeight: 1.75,
        wallColor: '#f2e6d0',
        roofColor: '#486c8a',
        hasChimney: true,
      },
      {
        x: 185,
        z: 50,
        yaw: 2.6,
        width: 4.6,
        depth: 4.2,
        wallHeight: 2.45,
        roofHeight: 1.85,
        wallColor: '#eadbc2',
        roofColor: '#b84f3d',
        hasChimney: false,
      },
    ]);
    colliders.push(...houseColliders);

    // Colorful lakeside market stalls along the edge of the cobblestone plaza
    colliders.push(
      ...buildMarketStalls(group, [
        { x: 176, z: -13.5, yaw: 0, awningColor: '#d9534f' },
        { x: 184, z: -13.5, yaw: 0, awningColor: '#3b82b8' },
        { x: 180, z: 13.5, yaw: Math.PI, awningColor: '#e69d38' },
      ]),
    );

    // Lakeside oak trees & boulders
    const rand = createSeededRandom(9142);
    const dummy = new THREE.Object3D();
    const trunkMatrices: THREE.Matrix4[] = [];
    const crownMatrices: THREE.Matrix4[] = [];
    const crownColors: THREE.Color[] = [];
    const leafPalette: readonly [THREE.Color, ...THREE.Color[]] = [
      new THREE.Color('#4ca84a'),
      new THREE.Color('#5dbd54'),
      new THREE.Color('#3f9642'),
    ];

    let treeCount = 0;
    let attempts = 0;
    while (treeCount < 42 && attempts < 700) {
      attempts++;
      const x = 156 + rand() * 58;
      const z = -102 + rand() * 204;

      if ((x - WINDMILL_POS.x) ** 2 + (z - WINDMILL_POS.z) ** 2 < 64) continue;
      if (Math.abs(z) < 16 && x > 164) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 4.0) continue;

      let hitsBuilding = false;
      for (const c of colliders) {
        if ((c.x - x) ** 2 + (c.z - z) ** 2 < (c.radius + 3.0) ** 2) {
          hitsBuilding = true;
          break;
        }
      }
      if (hitsBuilding) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.5) continue;

      const scale = 0.85 + rand() * 0.45;
      const trunkH = 1.85 * scale;
      dummy.position.set(x, y + trunkH * 0.48, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(0.28 * scale, trunkH, 0.28 * scale);
      dummy.updateMatrix();
      trunkMatrices.push(dummy.matrix.clone());

      dummy.position.set(x, y + trunkH + 1.1 * scale, z);
      dummy.scale.set(1.5 * scale, 1.4 * scale, 1.5 * scale);
      dummy.updateMatrix();
      crownMatrices.push(dummy.matrix.clone());
      crownColors.push(leafPalette[Math.floor(rand() * leafPalette.length)] ?? leafPalette[0]);

      colliders.push({ x, z, radius: 0.6 * scale });
      treeCount++;
    }

    const trunkMesh = buildInstancedMesh(
      new THREE.CylinderGeometry(0.75, 1.0, 1, 6),
      new THREE.MeshStandardMaterial({ color: '#7a5236', roughness: 0.95, flatShading: true }),
      trunkMatrices,
    );
    const crownMesh = buildInstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true }),
      crownMatrices,
      crownColors,
    );
    if (trunkMesh) group.add(trunkMesh);
    if (crownMesh) group.add(crownMesh);

    const rockPlacements: RockPlacement[] = [];
    for (let i = 0; i < 24; i++) {
      const x = 160 + rand() * 62;
      const z = -95 + rand() * 190;
      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 2.8) continue;
      if ((x - WINDMILL_POS.x) ** 2 + (z - WINDMILL_POS.z) ** 2 < 30) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.1 || y > 2.5) continue;

      rockPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 0.55 + rand() * 0.7,
        sy: 0.4 + rand() * 0.45,
        sz: 0.55 + rand() * 0.7,
        rx: rand() * Math.PI,
        yaw: rand() * Math.PI,
        rz: rand() * Math.PI,
      });
    }
    colliders.push(
      ...buildRocks(
        group,
        rockPlacements,
        [new THREE.Color('#8c9298'), new THREE.Color('#777d84')],
        rand,
      ),
    );

    scene.add(group);

    // Landmarks: Wooden Pier, bobbing boats, and rotating Windmill
    const landmarks = createLakeLandmarks(scene);
    colliders.push(...landmarks.colliders);

    // Directional Village Signs
    colliders.push(
      ...buildRoadSigns(scene, [
        {
          x: 155,
          z: 7.4,
          yaw: -Math.PI / 2,
          style: 'regional',
          header: 'Lakeside Village',
          lines: [
            { text: 'Cobblestone Plaza & Pier', arrow: 'up' },
            { text: 'Windmill Knoll', arrow: 'left' },
          ],
        },
        {
          x: 190,
          z: -68,
          yaw: Math.PI * 0.15,
          style: 'regional',
          header: 'Windmill Point',
          lines: [
            { text: 'Lakeside Windmill', arrow: 'up' },
            { text: 'Village Plaza & Pier', arrow: 'right' },
          ],
        },
      ]),
    );

    return {
      colliders,
      update(elapsed, _carX, _carZ, reducedMotion) {
        landmarks.update(elapsed, reducedMotion);
      },
    };
  },
};
