import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { getMasonryDetailTexture, getNanoPlasterTexture } from '../../shared/detailTextures';
import { buildInstancedMesh, type PropPlacement } from '../../shared/foliageFactory';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import {
  conformBranchRibbonToParents,
  createCurbGeometry,
  createRibbonGeometry,
  isCurbInsideRoad,
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  BANK_ANCHOR,
  BANK_DRIVEWAY_SAMPLES,
  ROAD_HALF_WIDTH,
  WEST_CONNECTOR_SAMPLES,
} from '../../terrainMath';

/**
 * Builds the Central Reserve Bank campus south of West Connector: marble portico with columns
 * and pediment, copper-green dome, armored steel vault wing, drive-thru teller canopy, and
 * semicircular forecourt driveway.
 */
export function createBankBuilding(scene: THREE.Scene): {
  colliders: CircleCollider[];
} {
  const parent = new THREE.Group();
  parent.name = 'CentralBank';
  const colliders: CircleCollider[] = [];

  const marbleGeos: THREE.BufferGeometry[] = [];
  const graniteGeos: THREE.BufferGeometry[] = [];
  const copperGeos: THREE.BufferGeometry[] = [];
  const goldGeos: THREE.BufferGeometry[] = [];
  const steelGeos: THREE.BufferGeometry[] = [];
  const emeraldGeos: THREE.BufferGeometry[] = [];
  const glassGlowGeos: THREE.BufferGeometry[] = [];
  const hedgeGeos: THREE.BufferGeometry[] = [];

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);

  // Pediment facing -Z (north toward West Connector)
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-0.5, 0);
  gableShape.lineTo(0.5, 0);
  gableShape.lineTo(0, 1);
  gableShape.closePath();
  const unitGable = new THREE.ExtrudeGeometry(gableShape, { depth: 1, bevelEnabled: false });
  unitGable.translate(0, 0, -0.5);
  unitGable.computeVertexNormals();

  const cx = BANK_ANCHOR.x;
  const cy = BANK_ANCHOR.y;
  const cz = BANK_ANCHOR.z;

  const mtx = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const euler = new THREE.Euler();

  const pushBox = (
    bucket: THREE.BufferGeometry[],
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void => {
    euler.set(rx, ry, rz);
    quat.setFromEuler(euler);
    mtx.compose(pos.set(cx + lx, cy + ly, cz + lz), quat, scl.set(sx, sy, sz));
    pushTransformedGeometry(bucket, unitBox, mtx);
  };

  const pushCyl = (
    bucket: THREE.BufferGeometry[],
    lx: number,
    ly: number,
    lz: number,
    r: number,
    h: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void => {
    euler.set(rx, ry, rz);
    quat.setFromEuler(euler);
    mtx.compose(pos.set(cx + lx, cy + ly, cz + lz), quat, scl.set(r * 2, h, r * 2));
    pushTransformedGeometry(bucket, unitCyl, mtx);
  };

  const pushGable = (
    bucket: THREE.BufferGeometry[],
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
  ): void => {
    quat.identity();
    mtx.compose(pos.set(cx + lx, cy + ly, cz + lz), quat, scl.set(sx, sy, sz));
    pushTransformedGeometry(bucket, unitGable, mtx);
  };

  // ============================================================================
  // 1. FORECOURT DRIVEWAY LOOP OFF WEST CONNECTOR (z = 0 to z = 10.2)
  // ============================================================================
  const driveSamples = trimBranchSamples(
    BANK_DRIVEWAY_SAMPLES,
    2.6,
    WEST_CONNECTOR_SAMPLES,
    WEST_CONNECTOR_SAMPLES,
  );
  const driveGeo = createRibbonGeometry(driveSamples, false, -2.6, 2.6, 0.028, 3);
  conformBranchRibbonToParents(
    driveGeo,
    [
      {
        samples: WEST_CONNECTOR_SAMPLES,
        closed: false,
        halfWidth: ROAD_HALF_WIDTH,
        yOffset: 0.025,
      },
    ],
    2.4,
  );
  addMergedMesh(
    parent,
    [driveGeo],
    new THREE.MeshStandardMaterial({
      color: '#aba496',
      roughness: 0.88,
      metalness: 0.03,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    false,
  );

  const driveCurbs: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    driveCurbs.push(
      createCurbGeometry(driveSamples, false, 2.6, side, 0.01, (a, b) =>
        isCurbInsideRoad(a, b, side, 2.6, WEST_CONNECTOR_SAMPLES, ROAD_HALF_WIDTH + 0.35),
      ),
    );
  }
  addMergedMesh(
    parent,
    driveCurbs,
    new THREE.MeshStandardMaterial({
      color: '#d4cfc4',
      roughness: 0.86,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -0.5,
      polygonOffsetUnits: -0.5,
    }),
    false,
  );

  // ============================================================================
  // 2. GRANITE PLINTH, GRAND FRONT STAIRCASE & CLASSICAL PORTICO (FACING NORTH)
  // ============================================================================
  pushBox(graniteGeos, 0, 0.25, 0, 29.0, 0.8, 19.6);
  // 3 stepped grand entrance stairs on North facade (lz = -11.4 .. -9.8)
  pushBox(graniteGeos, 0, 0.42, -10.2, 15.0, 0.4, 1.4);
  pushBox(graniteGeos, 0, 0.24, -11.0, 15.6, 0.3, 1.1);
  pushBox(graniteGeos, 0, 0.1, -11.7, 16.2, 0.2, 0.9);

  // Main Limestone Banking Hall
  pushBox(marbleGeos, 0, 4.35, 1.0, 21.6, 7.4, 13.6);
  pushBox(graniteGeos, 0, 8.2, 1.0, 22.4, 0.45, 14.4);
  // Roof parapet trim & cornice
  pushBox(emeraldGeos, 0, 8.55, 1.0, 22.0, 0.3, 14.0);

  // Tall vertical gallery windows & marble pilasters along all 4 sides
  for (const wx of [-8.2, -5.0, -1.8, 1.8, 5.0, 8.2]) {
    pushBox(glassGlowGeos, wx, 4.2, -5.85, 1.7, 4.5, 0.16);
    pushBox(glassGlowGeos, wx, 4.2, 7.85, 1.7, 4.5, 0.16);
  }
  for (const wz of [-3.2, 1.0, 5.2]) {
    pushBox(glassGlowGeos, -10.85, 4.2, wz, 0.16, 4.5, 2.0);
  }
  // Golden entrance double doors & portico lantern sconces
  pushBox(steelGeos, 0, 2.6, -5.85, 3.8, 3.8, 0.22);
  pushBox(goldGeos, 0, 2.6, -5.95, 3.2, 3.4, 0.1);
  for (const sx of [-2.4, 2.4]) {
    pushBox(steelGeos, sx, 3.15, -5.92, 0.24, 0.55, 0.24);
    pushBox(glassGlowGeos, sx, 3.15, -6.04, 0.18, 0.36, 0.14);
  }

  // North Classical Portico: 6 tall marble columns + entablature + cornice dentils + triangular pediment
  for (const px of [-6.8, -4.1, -1.4, 1.4, 4.1, 6.8]) {
    pushBox(graniteGeos, px, 0.85, -8.3, 1.05, 0.4, 1.05);
    pushCyl(marbleGeos, px, 4.05, -8.3, 0.38, 6.0);
    pushBox(marbleGeos, px, 7.15, -8.3, 1.0, 0.32, 1.0);
  }
  // Portico roof slab & entablature beam + emerald & gold BANK header bar
  pushBox(marbleGeos, 0, 7.7, -7.2, 15.6, 0.85, 3.6);
  for (let dx = -7.2; dx <= 7.21; dx += 0.9) {
    pushBox(graniteGeos, dx, 7.22, -8.98, 0.22, 0.22, 0.24);
  }
  pushBox(emeraldGeos, 0, 7.7, -9.05, 11.0, 0.52, 0.14);
  pushBox(goldGeos, 0, 7.7, -9.12, 8.6, 0.26, 0.08);
  // Extruded triangular pediment + central golden coin medallion
  pushGable(marbleGeos, 0, 8.1, -7.2, 16.0, 2.45, 3.8);
  pushCyl(goldGeos, 0, 9.0, -9.16, 0.72, 0.18, Math.PI * 0.5, 0, 0);

  // ============================================================================
  // 3. CENTRAL COPPER-GREEN ROTUNDA & DOME WITH GOLDEN FINIAL
  // ============================================================================
  pushBox(marbleGeos, 0, 9.3, 1.0, 9.4, 1.6, 9.4);
  pushCyl(marbleGeos, 0, 10.6, 1.0, 4.1, 1.4);
  // Faceted dome cupola (stacked cylinders + cone cap)
  pushCyl(copperGeos, 0, 11.8, 1.0, 3.85, 1.3);
  pushCyl(copperGeos, 0, 12.9, 1.0, 3.0, 1.0);
  pushCyl(copperGeos, 0, 13.7, 1.0, 1.9, 0.75);
  pushCyl(goldGeos, 0, 14.7, 1.0, 0.2, 1.6);
  pushBox(goldGeos, 0, 15.6, 1.0, 0.52, 0.52, 0.52);

  // ============================================================================
  // 4. ARMORED STEEL BANK VAULT WING (EAST FLANK, VISIBLE FROM ROAD!)
  // ============================================================================
  {
    const vx = 13.0;
    const vz = 1.8;
    pushBox(steelGeos, vx, 3.4, vz, 5.2, 6.0, 8.2);
    pushBox(goldGeos, vx, 6.55, vz, 5.4, 0.3, 8.4);
    // Iconic oversized circular Steel & Gold Vault Door on the north-facing vault facade
    pushCyl(steelGeos, vx, 3.4, vz - 4.18, 2.05, 0.42, Math.PI * 0.5, 0, 0);
    pushCyl(goldGeos, vx, 3.4, vz - 4.38, 1.55, 0.16, Math.PI * 0.5, 0, 0);
    pushCyl(steelGeos, vx, 3.4, vz - 4.46, 0.75, 0.14, Math.PI * 0.5, 0, 0);
    // Vault wheel spokes
    for (let s = 0; s < 3; s++) {
      pushBox(goldGeos, vx, 3.4, vz - 4.54, 0.16, 2.2, 0.1, 0, 0, (s * Math.PI) / 3);
    }
    colliders.push({ x: cx + vx, z: cz + vz, radius: 4.5, minY: -1, maxY: 8 });
  }

  // ============================================================================
  // 5. WEST DRIVE-THRU TELLER CANOPY & KIOSK
  // ============================================================================
  {
    const dx = -13.6;
    const dz = 1.2;
    pushBox(marbleGeos, dx + 1.2, 2.0, dz, 2.2, 3.2, 5.2);
    pushBox(glassGlowGeos, dx + 0.06, 2.2, dz, 0.12, 1.4, 3.4);
    pushBox(marbleGeos, dx - 1.2, 4.1, dz, 5.8, 0.45, 7.2);
    pushBox(emeraldGeos, dx - 1.2, 4.4, dz, 6.0, 0.2, 7.4);
    // Outer support columns + yellow/gold safety bollards
    for (const pz of [-2.8, 2.8]) {
      pushBox(graniteGeos, dx - 3.6, 2.1, dz + pz, 0.48, 3.8, 0.48);
      pushCyl(goldGeos, dx - 3.6, 0.7, dz + pz * 1.18, 0.16, 0.9);
      colliders.push({ x: cx + dx - 3.6, z: cz + dz + pz, radius: 0.65, minY: -1, maxY: 4.5 });
    }
    colliders.push({ x: cx + dx + 1.2, z: cz + dz, radius: 2.8, minY: -1, maxY: 4.5 });
  }

  // ============================================================================
  // 6. FORECOURT HEDGES, GLOBE LAMPS & FRAMING TREES
  // ============================================================================
  for (const side of [-1, 1] as const) {
    // Landscaped hedges flanking front stairs
    pushBox(hedgeGeos, side * 11.0, 0.95, -9.2, 5.0, 0.75, 1.2);
    // Ornate golden globe lamps on stone pedestals at entrance corners
    pushBox(graniteGeos, side * 8.2, 0.9, -10.8, 0.7, 1.2, 0.7);
    pushCyl(steelGeos, side * 8.2, 2.3, -10.8, 0.1, 1.6);
    pushCyl(glassGlowGeos, side * 8.2, 3.25, -10.8, 0.34, 0.55);
    colliders.push({ x: cx + side * 8.2, z: cz - 10.8, radius: 0.65, minY: -1, maxY: 4 });
  }

  // Main building footprint colliders
  for (const bx of [-7.0, 0, 7.0]) {
    colliders.push({ x: cx + bx, z: cz + 0.5, radius: 7.4, minY: -1, maxY: 16 });
  }
  for (const bx of [-4.5, 4.5]) {
    colliders.push({ x: cx + bx, z: cz - 7.8, radius: 2.5, minY: -1, maxY: 10 });
  }

  // Framing ornamental trees on outer bank gardens
  const treePlacements: PropPlacement[] = [
    { x: cx - 18.5, y: cy, z: cz - 8.5, scale: 0.95, yaw: 0.4 },
    { x: cx - 18.5, y: cy, z: cz + 9.5, scale: 1.0, yaw: 1.7 },
    { x: cx + 18.5, y: cy, z: cz - 8.5, scale: 0.95, yaw: 2.5 },
    { x: cx + 18.5, y: cy, z: cz + 9.5, scale: 1.0, yaw: 0.9 },
  ];
  const trunkMatrices: THREE.Matrix4[] = [];
  const crownMatrices: THREE.Matrix4[] = [];
  const crownColors: THREE.Color[] = [];
  const dummy = new THREE.Object3D();
  const palette = [new THREE.Color('#4ca84c'), new THREE.Color('#5ec257')];
  for (let i = 0; i < treePlacements.length; i++) {
    const p = treePlacements[i];
    if (!p) continue;
    const trunkH = 1.9 * p.scale;
    dummy.position.set(p.x, p.y + trunkH * 0.48, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.set(0.24 * p.scale, trunkH, 0.24 * p.scale);
    dummy.updateMatrix();
    trunkMatrices.push(dummy.matrix.clone());

    dummy.position.set(p.x, p.y + trunkH + 0.95 * p.scale, p.z);
    dummy.scale.set(1.4 * p.scale, 1.35 * p.scale, 1.4 * p.scale);
    dummy.updateMatrix();
    crownMatrices.push(dummy.matrix.clone());
    const col = palette[i % palette.length];
    if (col) crownColors.push(col);
    colliders.push({ x: p.x, z: p.z, radius: 0.6 * p.scale, minY: p.y - 0.5, maxY: p.y + 4.5 });
  }
  const trunkMesh = buildInstancedMesh(
    new THREE.CylinderGeometry(0.75, 1.0, 1, 6),
    new THREE.MeshStandardMaterial({ color: '#785236', roughness: 0.94, flatShading: true }),
    trunkMatrices,
  );
  const crownMesh = buildInstancedMesh(
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true }),
    crownMatrices,
    crownColors,
  );
  if (trunkMesh) parent.add(trunkMesh);
  if (crownMesh) parent.add(crownMesh);

  unitBox.dispose();
  unitCyl.dispose();
  unitGable.dispose();

  const plasterMap = getNanoPlasterTexture();
  const masonryMap = getMasonryDetailTexture();

  const emit = (
    geos: THREE.BufferGeometry[],
    color: string,
    roughness = 0.86,
    metalness = 0.04,
    castShadow = true,
    emissive?: string,
    emissiveIntensity = 0.45,
    map?: THREE.Texture,
  ): void => {
    if (geos.length === 0) return;
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      flatShading: true,
      ...(map ? { map } : {}),
      ...(emissive ? { emissive, emissiveIntensity } : {}),
    });
    addMergedMesh(parent, geos, mat, castShadow, true, Boolean(map), map ? 0.26 : undefined);
  };

  emit(marbleGeos, '#f0e9da', 0.82, 0.03, true, undefined, 0, plasterMap);
  emit(graniteGeos, '#c4c0b8', 0.9, 0.03, true, undefined, 0, masonryMap);
  emit(copperGeos, '#448f7b', 0.68, 0.24, true);
  emit(goldGeos, '#f2be49', 0.3, 0.68, true);
  emit(steelGeos, '#39424d', 0.45, 0.55, true);
  emit(emeraldGeos, '#2e7d54', 0.72, 0.08, true);
  emit(glassGlowGeos, '#ffeeb8', 0.2, 0.15, false, '#ffd570', 0.65);
  emit(hedgeGeos, '#419446', 0.92, 0, true);

  scene.add(parent);
  return { colliders };
}
