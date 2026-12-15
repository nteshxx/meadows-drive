import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import {
  CURB_WIDTH,
  createSeededRandom,
  getRoadProximity,
  getTerrainHeight,
  WATER_LEVEL,
} from '../../terrainMath';

const MEADOWS_RADIUS = 100;

export interface FoliageResult {
  colliders: CircleCollider[];
}

function pickPaletteColor(
  palette: readonly [THREE.Color, ...THREE.Color[]],
  rand: () => number,
): THREE.Color {
  return palette[Math.floor(rand() * palette.length)] ?? palette[0];
}

function addInstanceTransform(
  dummy: THREE.Object3D,
  target: THREE.Matrix4[],
  colors: THREE.Color[],
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
  color: THREE.Color,
): void {
  dummy.position.set(x, y, z);
  dummy.rotation.set(rx, ry, rz);
  dummy.scale.set(sx, sy, sz);
  dummy.updateMatrix();
  target.push(dummy.matrix.clone());
  colors.push(color);
}

function buildInstancedMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  matrices: THREE.Matrix4[],
  colors: THREE.Color[],
  castShadow: boolean,
  receiveShadow: boolean,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  for (let i = 0; i < matrices.length; i++) {
    const matrix = matrices[i];
    const color = colors[i];
    if (matrix) mesh.setMatrixAt(i, matrix);
    if (color) mesh.setColorAt(i, color);
  }
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

/** Places instanced low-poly pines, round oaks, grass tufts, and rocks off-road, above water, and clear of houses. */
export function createFoliage(
  scene: THREE.Scene,
  exclusionZones: readonly CircleCollider[] = [],
): FoliageResult {
  const isInsideExclusion = (x: number, z: number, extraMargin: number): boolean => {
    for (const zone of exclusionZones) {
      const dx = x - zone.x;
      const dz = z - zone.z;
      const minR = zone.radius + extraMargin;
      if (dx * dx + dz * dz < minR * minR) return true;
    }
    return false;
  };
  const group = new THREE.Group();
  group.name = 'Foliage';
  const colliders: CircleCollider[] = [];
  const rand = createSeededRandom(8421);
  const dummy = new THREE.Object3D();

  const trunkMatrices: THREE.Matrix4[] = [];
  const trunkColors: THREE.Color[] = [];
  const pineTierMatrices: THREE.Matrix4[] = [];
  const pineTierColors: THREE.Color[] = [];
  const oakCrownMatrices: THREE.Matrix4[] = [];
  const oakCrownColors: THREE.Color[] = [];

  const trunkBaseColor = new THREE.Color('#7a5236');
  const pineGreens: readonly [THREE.Color, ...THREE.Color[]] = [
    new THREE.Color('#2f7d44'),
    new THREE.Color('#398f4d'),
    new THREE.Color('#266b3a'),
  ];
  const oakGreens: readonly [THREE.Color, ...THREE.Color[]] = [
    new THREE.Color('#4aa848'),
    new THREE.Color('#5dbd52'),
    new THREE.Color('#3f9642'),
  ];

  const placedTrees: { x: number; z: number }[] = [];
  let attempts = 0;
  while (placedTrees.length < 155 && attempts < 2200) {
    attempts++;
    const x = (rand() - 0.5) * 200;
    const z = (rand() - 0.5) * 200;
    if (Math.hypot(x, z) > MEADOWS_RADIUS) continue;
    const road = getRoadProximity(x, z);
    if (road.distance < road.halfWidth + CURB_WIDTH + 3.2) continue;
    if (isInsideExclusion(x, z, 1.5)) continue;

    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.55) continue;

    let tooClose = false;
    for (const placed of placedTrees) {
      const dx = x - placed.x;
      const dz = z - placed.z;
      if (dx * dx + dz * dz < 22) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    placedTrees.push({ x, z });
    const scale = 0.85 + rand() * 0.55;
    const yaw = rand() * Math.PI * 2;
    const isPine = rand() > 0.42;

    if (isPine) {
      const trunkH = 1.6 * scale;
      addInstanceTransform(
        dummy,
        trunkMatrices,
        trunkColors,
        x,
        y + trunkH * 0.45,
        z,
        0,
        yaw,
        0,
        0.26 * scale,
        trunkH,
        0.26 * scale,
        trunkBaseColor,
      );

      const paletteColor = pickPaletteColor(pineGreens, rand);
      const tierOffsets = [
        { y: 1.85, r: 1.55, h: 2.1 },
        { y: 2.95, r: 1.2, h: 1.85 },
        { y: 3.9, r: 0.82, h: 1.5 },
      ];
      for (const [t, tier] of tierOffsets.entries()) {
        const shade = paletteColor.clone().offsetHSL(0, 0, t * 0.035);
        addInstanceTransform(
          dummy,
          pineTierMatrices,
          pineTierColors,
          x,
          y + tier.y * scale,
          z,
          0,
          yaw + t * 0.4,
          0,
          tier.r * scale,
          tier.h * scale,
          tier.r * scale,
          shade,
        );
      }
    } else {
      const trunkH = 2.0 * scale;
      addInstanceTransform(
        dummy,
        trunkMatrices,
        trunkColors,
        x,
        y + trunkH * 0.48,
        z,
        0,
        yaw,
        0,
        0.3 * scale,
        trunkH,
        0.3 * scale,
        trunkBaseColor,
      );

      const crownColor = pickPaletteColor(oakGreens, rand);
      addInstanceTransform(
        dummy,
        oakCrownMatrices,
        oakCrownColors,
        x,
        y + (trunkH + 1.15 * scale),
        z,
        (rand() - 0.5) * 0.25,
        yaw,
        (rand() - 0.5) * 0.25,
        1.55 * scale,
        1.45 * scale,
        1.55 * scale,
        crownColor,
      );
    }

    colliders.push({ x, z, radius: 0.62 * scale });
  }

  // Low-poly rocks near shores & hill bases
  const rockMatrices: THREE.Matrix4[] = [];
  const rockColors: THREE.Color[] = [];
  const rockPalette: readonly [THREE.Color, ...THREE.Color[]] = [
    new THREE.Color('#8c9298'),
    new THREE.Color('#777d84'),
    new THREE.Color('#9ca1a6'),
  ];

  for (let i = 0; i < 65; i++) {
    const x = (rand() - 0.5) * 195;
    const z = (rand() - 0.5) * 195;
    if (Math.hypot(x, z) > MEADOWS_RADIUS) continue;
    const road = getRoadProximity(x, z);
    if (road.distance < road.halfWidth + CURB_WIDTH + 2.5) continue;
    if (isInsideExclusion(x, z, 0.5)) continue;

    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL - 0.15) continue;

    const sx = 0.55 + rand() * 0.75;
    const sy = 0.4 + rand() * 0.45;
    const sz = 0.55 + rand() * 0.75;
    const color = pickPaletteColor(rockPalette, rand);
    addInstanceTransform(
      dummy,
      rockMatrices,
      rockColors,
      x,
      y + sy * 0.35,
      z,
      rand() * Math.PI,
      rand() * Math.PI,
      rand() * Math.PI,
      sx,
      sy,
      sz,
      color,
    );

    colliders.push({ x, z, radius: Math.max(sx, sz) * 0.72 });
  }

  // Low-poly grass tufts scattered across green meadows
  const grassMatrices: THREE.Matrix4[] = [];
  const grassColors: THREE.Color[] = [];
  const grassPalette: readonly [THREE.Color, ...THREE.Color[]] = [
    new THREE.Color('#6ee062'),
    new THREE.Color('#58c452'),
    new THREE.Color('#7ee870'),
  ];

  for (let i = 0; i < 720; i++) {
    const x = (rand() - 0.5) * 190;
    const z = (rand() - 0.5) * 190;
    if (Math.hypot(x, z) > MEADOWS_RADIUS) continue;
    const road = getRoadProximity(x, z);
    if (road.distance < road.halfWidth + CURB_WIDTH + 1.1) continue;
    if (isInsideExclusion(x, z, -0.5)) continue;

    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.45 || y > 5.5) continue;

    const s = 0.65 + rand() * 0.65;
    const color = pickPaletteColor(grassPalette, rand);
    addInstanceTransform(
      dummy,
      grassMatrices,
      grassColors,
      x,
      y + 0.16 * s,
      z,
      (rand() - 0.5) * 0.18,
      rand() * Math.PI * 2,
      (rand() - 0.5) * 0.18,
      s,
      s * (0.9 + rand() * 0.5),
      s,
      color,
    );
  }

  const barkMat = new THREE.MeshStandardMaterial({
    roughness: 0.95,
    metalness: 0,
    flatShading: true,
  });
  const leafMat = new THREE.MeshStandardMaterial({
    roughness: 0.85,
    metalness: 0,
    flatShading: true,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    roughness: 0.9,
    metalness: 0.05,
    flatShading: true,
  });

  const trunkGeo = new THREE.CylinderGeometry(0.75, 1.0, 1, 6);
  const pineGeo = new THREE.ConeGeometry(1, 1, 6);
  const oakGeo = new THREE.IcosahedronGeometry(1, 0);
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const grassGeo = new THREE.ConeGeometry(0.24, 0.62, 4);

  if (trunkMatrices.length > 0) {
    group.add(buildInstancedMesh(trunkGeo, barkMat, trunkMatrices, trunkColors, true, true));
  }
  if (pineTierMatrices.length > 0) {
    group.add(buildInstancedMesh(pineGeo, leafMat, pineTierMatrices, pineTierColors, true, true));
  }
  if (oakCrownMatrices.length > 0) {
    group.add(buildInstancedMesh(oakGeo, leafMat, oakCrownMatrices, oakCrownColors, true, true));
  }
  if (rockMatrices.length > 0) {
    group.add(buildInstancedMesh(rockGeo, rockMat, rockMatrices, rockColors, true, true));
  }
  if (grassMatrices.length > 0) {
    group.add(buildInstancedMesh(grassGeo, leafMat, grassMatrices, grassColors, false, false));
  }

  scene.add(group);
  return { colliders };
}
