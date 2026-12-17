import * as THREE from 'three';
import type { CircleCollider } from '../../types/world';

export interface PropPlacement {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
}

export interface RockPlacement extends PropPlacement {
  sx: number;
  sy: number;
  sz: number;
  rx: number;
  rz: number;
}

/** Creates an InstancedMesh from transformation matrices and optional per-instance colors. */
export function buildInstancedMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  matrices: readonly THREE.Matrix4[],
  colors?: readonly THREE.Color[],
  castShadow = true,
  receiveShadow = true,
): THREE.InstancedMesh | null {
  if (matrices.length === 0) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  for (let i = 0; i < matrices.length; i++) {
    const m = matrices[i];
    if (m) mesh.setMatrixAt(i, m);
    const c = colors?.[i];
    if (c) mesh.setColorAt(i, c);
  }
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.frustumCulled = false;
  return mesh;
}

/** Builds stylized low-poly coastal palm trees using instanced trunks and star-arranged frond blades. */
export function buildPalmTrees(
  parent: THREE.Group,
  placements: readonly PropPlacement[],
  rand: () => number,
): CircleCollider[] {
  if (placements.length === 0) return [];
  const colliders: CircleCollider[] = [];
  const dummy = new THREE.Object3D();

  const trunkMatrices: THREE.Matrix4[] = [];
  const trunkColors: THREE.Color[] = [];
  const frondMatrices: THREE.Matrix4[] = [];
  const frondColors: THREE.Color[] = [];

  const trunkPalette = [new THREE.Color('#8c6642'), new THREE.Color('#7a5838')];
  const frondPalette = [
    new THREE.Color('#47a846'),
    new THREE.Color('#5dbd52'),
    new THREE.Color('#3b913f'),
  ];

  for (const p of placements) {
    const lean = 0.08 + rand() * 0.14;
    const segments = 4;
    const segH = 1.15 * p.scale;
    const trunkColor = trunkPalette[Math.floor(rand() * trunkPalette.length)] ?? trunkPalette[0];

    let curX = p.x;
    let curY = p.y;
    let curZ = p.z;
    const leanDirX = Math.cos(p.yaw);
    const leanDirZ = Math.sin(p.yaw);
    const leanRotY = Math.atan2(leanDirX, leanDirZ);

    for (let s = 0; s < segments; s++) {
      const tilt = lean * (s + 0.6);
      const tiltAngle = tilt * 0.35;
      const axisX = leanDirX * Math.sin(tiltAngle);
      const axisY = Math.cos(tiltAngle);
      const axisZ = leanDirZ * Math.sin(tiltAngle);
      const radiusScale = (0.28 - s * 0.035) * p.scale;

      dummy.position.set(
        curX + axisX * segH * 0.5,
        curY + axisY * segH * 0.5,
        curZ + axisZ * segH * 0.5,
      );
      dummy.rotation.set(tiltAngle, leanRotY, 0, 'YXZ');
      dummy.scale.set(radiusScale, segH * 1.06, radiusScale);
      dummy.updateMatrix();
      trunkMatrices.push(dummy.matrix.clone());
      if (trunkColor) trunkColors.push(trunkColor);

      curX += axisX * segH * 0.94;
      curY += axisY * segH * 0.94;
      curZ += axisZ * segH * 0.94;
    }

    // Crown of 6 arched palm fronds pivoting directly from trunk apex
    const frondCount = 6;
    for (let f = 0; f < frondCount; f++) {
      const fYaw = p.yaw + (f / frondCount) * Math.PI * 2 + (rand() - 0.5) * 0.25;
      const frondColor = frondPalette[Math.floor(rand() * frondPalette.length)] ?? frondPalette[0];
      const fLen = (1.9 + rand() * 0.45) * p.scale;
      dummy.position.set(curX, curY - 0.04 * p.scale, curZ);
      dummy.rotation.set(0.32 + rand() * 0.2, fYaw, 0, 'YXZ');
      dummy.scale.set(0.52 * p.scale, 0.12 * p.scale, fLen);
      dummy.updateMatrix();
      frondMatrices.push(dummy.matrix.clone());
      if (frondColor) frondColors.push(frondColor);
    }

    colliders.push({ x: p.x, z: p.z, radius: 0.55 * p.scale });
  }

  const trunkMat = new THREE.MeshStandardMaterial({
    roughness: 0.92,
    metalness: 0,
    flatShading: true,
  });
  const frondMat = new THREE.MeshStandardMaterial({
    roughness: 0.82,
    metalness: 0,
    flatShading: true,
  });

  const trunkMesh = buildInstancedMesh(
    new THREE.CylinderGeometry(0.78, 1.0, 1, 6),
    trunkMat,
    trunkMatrices,
    trunkColors,
  );
  const frondMesh = buildInstancedMesh(
    new THREE.ConeGeometry(0.85, 1, 4).rotateX(Math.PI * 0.5).translate(0, 0, 0.5),
    frondMat,
    frondMatrices,
    frondColors,
  );

  if (trunkMesh) parent.add(trunkMesh);
  if (frondMesh) parent.add(frondMesh);

  return colliders;
}

/** Builds instanced low-poly rocks/boulders and returns their circular colliders. */
export function buildRocks(
  parent: THREE.Group,
  placements: readonly RockPlacement[],
  palette: readonly THREE.Color[],
  rand: () => number,
): CircleCollider[] {
  if (placements.length === 0) return [];
  const colliders: CircleCollider[] = [];
  const dummy = new THREE.Object3D();
  const matrices: THREE.Matrix4[] = [];
  const colors: THREE.Color[] = [];

  for (const r of placements) {
    dummy.position.set(r.x, r.y + r.sy * 0.35, r.z);
    dummy.rotation.set(r.rx, r.yaw, r.rz, 'YXZ');
    dummy.scale.set(r.sx, r.sy, r.sz);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());
    const col = palette[Math.floor(rand() * palette.length)] ?? palette[0];
    if (col) colors.push(col);
    colliders.push({ x: r.x, z: r.z, radius: Math.max(r.sx, r.sz) * 0.72 });
  }

  const rockMat = new THREE.MeshStandardMaterial({
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true,
  });
  const rockMesh = buildInstancedMesh(
    new THREE.DodecahedronGeometry(1, 0),
    rockMat,
    matrices,
    colors,
  );
  if (rockMesh) parent.add(rockMesh);
  return colliders;
}

/** Builds instanced weathered driftwood logs along shorelines. */
export function buildDriftwoodLogs(
  parent: THREE.Group,
  placements: readonly PropPlacement[],
): CircleCollider[] {
  if (placements.length === 0) return [];
  const colliders: CircleCollider[] = [];
  const dummy = new THREE.Object3D();
  const matrices: THREE.Matrix4[] = [];

  for (const d of placements) {
    dummy.position.set(d.x, d.y + 0.16 * d.scale, d.z);
    dummy.rotation.set(Math.PI * 0.5, d.yaw, 0, 'YXZ');
    dummy.scale.set(0.24 * d.scale, 2.4 * d.scale, 0.24 * d.scale);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());
    colliders.push({ x: d.x, z: d.z, radius: 0.75 * d.scale });
  }

  const woodMat = new THREE.MeshStandardMaterial({
    color: '#b59d82',
    roughness: 0.94,
    metalness: 0,
    flatShading: true,
  });
  const logMesh = buildInstancedMesh(
    new THREE.CylinderGeometry(0.75, 1.0, 1, 6),
    woodMat,
    matrices,
  );
  if (logMesh) parent.add(logMesh);
  return colliders;
}

interface PineTreeOptions {
  palette: readonly THREE.Color[];
  snowTop?: boolean;
}

/** Builds multi-tiered low-poly instanced pine trees (with optional snow-dusted upper cones). */
export function buildPineTrees(
  parent: THREE.Group,
  placements: readonly PropPlacement[],
  options: PineTreeOptions,
  rand: () => number,
): CircleCollider[] {
  if (placements.length === 0) return [];
  const colliders: CircleCollider[] = [];
  const dummy = new THREE.Object3D();

  const trunkMatrices: THREE.Matrix4[] = [];
  const coneMatrices: THREE.Matrix4[] = [];
  const coneColors: THREE.Color[] = [];
  const snowColor = new THREE.Color('#eef6fc');

  for (const p of placements) {
    const trunkH = 1.85 * p.scale;
    dummy.position.set(p.x, p.y + trunkH * 0.36, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.set(0.28 * p.scale, trunkH * 1.25, 0.28 * p.scale);
    dummy.updateMatrix();
    trunkMatrices.push(dummy.matrix.clone());

    const baseColor =
      options.palette[Math.floor(rand() * options.palette.length)] ?? options.palette[0];
    const tiers = [
      { yOffset: trunkH * 0.72, radius: 1.55 * p.scale, height: 2.25 * p.scale, snow: false },
      { yOffset: trunkH * 1.38, radius: 1.2 * p.scale, height: 1.95 * p.scale, snow: false },
      {
        yOffset: trunkH * 1.98,
        radius: 0.85 * p.scale,
        height: 1.65 * p.scale,
        snow: options.snowTop ?? false,
      },
    ];

    for (const tier of tiers) {
      dummy.position.set(p.x, p.y + tier.yOffset + tier.height * 0.45, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(tier.radius, tier.height, tier.radius);
      dummy.updateMatrix();
      coneMatrices.push(dummy.matrix.clone());
      coneColors.push(tier.snow ? snowColor : (baseColor ?? snowColor));
    }

    colliders.push({ x: p.x, z: p.z, radius: 0.65 * p.scale });
  }

  const trunkMat = new THREE.MeshStandardMaterial({
    color: '#6b472f',
    roughness: 0.94,
    metalness: 0,
    flatShading: true,
  });
  const coneMat = new THREE.MeshStandardMaterial({
    roughness: 0.85,
    metalness: 0,
    flatShading: true,
  });

  const trunkMesh = buildInstancedMesh(
    new THREE.CylinderGeometry(0.75, 1.0, 1, 6),
    trunkMat,
    trunkMatrices,
  );
  const coneMesh = buildInstancedMesh(
    new THREE.ConeGeometry(1, 1, 6),
    coneMat,
    coneMatrices,
    coneColors,
  );

  if (trunkMesh) parent.add(trunkMesh);
  if (coneMesh) parent.add(coneMesh);
  return colliders;
}

/** Builds low-poly instanced snowdrift mounds along snowy hills and roadsides. */
export function buildSnowMounds(parent: THREE.Group, placements: readonly RockPlacement[]): void {
  if (placements.length === 0) return;
  const dummy = new THREE.Object3D();
  const matrices: THREE.Matrix4[] = [];

  for (const m of placements) {
    dummy.position.set(m.x, m.y + m.sy * 0.18, m.z);
    dummy.rotation.set(m.rx, m.yaw, m.rz, 'YXZ');
    dummy.scale.set(m.sx, m.sy, m.sz);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());
  }

  const snowMat = new THREE.MeshStandardMaterial({
    color: '#edf5fc',
    roughness: 0.9,
    metalness: 0.02,
    flatShading: true,
  });
  const moundMesh = buildInstancedMesh(
    new THREE.IcosahedronGeometry(1, 0),
    snowMat,
    matrices,
    undefined,
    false,
    true,
  );
  if (moundMesh) parent.add(moundMesh);
}

/** Builds instanced low-poly deciduous oak/park/autumn trees with multi-lobe icosahedron crowns. */
export function buildDeciduousTrees(
  parent: THREE.Group,
  placements: readonly PropPlacement[],
  palette: readonly THREE.Color[],
  rand: () => number,
): CircleCollider[] {
  if (placements.length === 0) return [];
  const colliders: CircleCollider[] = [];
  const dummy = new THREE.Object3D();

  const trunkMatrices: THREE.Matrix4[] = [];
  const crownMatrices: THREE.Matrix4[] = [];
  const crownColors: THREE.Color[] = [];

  for (const p of placements) {
    const trunkH = 2.0 * p.scale;
    dummy.position.set(p.x, p.y + trunkH * 0.45, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.set(0.32 * p.scale, trunkH, 0.32 * p.scale);
    dummy.updateMatrix();
    trunkMatrices.push(dummy.matrix.clone());

    const baseCol = palette[Math.floor(rand() * palette.length)] ?? palette[0];
    const crownRadius = (1.65 + rand() * 0.35) * p.scale;
    dummy.position.set(p.x, p.y + trunkH + crownRadius * 0.55, p.z);
    dummy.rotation.set((rand() - 0.5) * 0.25, p.yaw, (rand() - 0.5) * 0.25);
    dummy.scale.set(crownRadius, crownRadius * 0.92, crownRadius);
    dummy.updateMatrix();
    crownMatrices.push(dummy.matrix.clone());
    if (baseCol) crownColors.push(baseCol);

    // Secondary side foliage lobe for fuller organic silhouette
    dummy.position.set(
      p.x + Math.cos(p.yaw) * crownRadius * 0.42,
      p.y + trunkH + crownRadius * 0.38,
      p.z + Math.sin(p.yaw) * crownRadius * 0.42,
    );
    dummy.scale.set(crownRadius * 0.72, crownRadius * 0.68, crownRadius * 0.72);
    dummy.updateMatrix();
    crownMatrices.push(dummy.matrix.clone());
    if (baseCol) crownColors.push(baseCol);

    colliders.push({ x: p.x, z: p.z, radius: 0.65 * p.scale });
  }

  const trunkMat = new THREE.MeshStandardMaterial({
    color: '#6d4c33',
    roughness: 0.92,
    metalness: 0,
    flatShading: true,
  });
  const crownMat = new THREE.MeshStandardMaterial({
    roughness: 0.85,
    metalness: 0,
    flatShading: true,
  });

  const trunkMesh = buildInstancedMesh(
    new THREE.CylinderGeometry(0.7, 1.0, 1, 6),
    trunkMat,
    trunkMatrices,
  );
  const crownMesh = buildInstancedMesh(
    new THREE.IcosahedronGeometry(1, 0),
    crownMat,
    crownMatrices,
    crownColors,
  );

  if (trunkMesh) parent.add(trunkMesh);
  if (crownMesh) parent.add(crownMesh);
  return colliders;
}
