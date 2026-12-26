import * as THREE from 'three';
import type { CircleCollider } from '../../types/world';
import { getTerrainHeight } from '../terrainMath';
import { getMasonryDetailTexture, getNanoPlasterTexture } from './detailTextures';
import { applyWorldPlanarUvs } from './detailTextures';
import { mergeAndDisposeGeometries, pushTransformedGeometry } from './geometryMerge';

interface VillageHouseSpec {
  x: number;
  z: number;
  yaw: number;
  width: number;
  depth: number;
  wallHeight: number;
  roofHeight: number;
  wallColor: string;
  roofColor: string;
  hasChimney?: boolean;
}

interface MarketStallSpec {
  x: number;
  z: number;
  yaw: number;
  awningColor: string;
}

/** Builds merged low-poly village cottages/cabins with stone plinths, roofs, windows, and colliders. */
export function buildVillageBuildings(
  parent: THREE.Group,
  specs: readonly VillageHouseSpec[],
): CircleCollider[] {
  if (specs.length === 0) return [];
  const colliders: CircleCollider[] = [];

  const wallGeosByColor = new Map<string, THREE.BufferGeometry[]>();
  const roofGeosByColor = new Map<string, THREE.BufferGeometry[]>();
  const plinthGeos: THREE.BufferGeometry[] = [];
  const trimGeos: THREE.BufferGeometry[] = [];
  const glassGeos: THREE.BufferGeometry[] = [];
  const chimneyGeos: THREE.BufferGeometry[] = [];

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-0.5, 0);
  gableShape.lineTo(0.5, 0);
  gableShape.lineTo(0, 1);
  gableShape.closePath();
  const unitGable = new THREE.ExtrudeGeometry(gableShape, { depth: 1, bevelEnabled: false });
  unitGable.translate(0, 0, -0.5);
  unitGable.computeVertexNormals();

  const rootMatrix = new THREE.Matrix4();
  const localMatrix = new THREE.Matrix4();
  const combined = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const euler = new THREE.Euler();

  const pushPart = (
    bucket: THREE.BufferGeometry[],
    geo: THREE.BufferGeometry,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
  ): void => {
    localMatrix.compose(pos.set(lx, ly, lz), quat.identity(), scale.set(sx, sy, sz));
    combined.multiplyMatrices(rootMatrix, localMatrix);
    pushTransformedGeometry(bucket, geo, combined);
  };

  for (const spec of specs) {
    const baseY = getTerrainHeight(spec.x, spec.z);
    euler.set(0, spec.yaw, 0);
    quat.setFromEuler(euler);
    rootMatrix.compose(pos.set(spec.x, baseY - 0.12, spec.z), quat, scale.set(1, 1, 1));

    const { width, depth, wallHeight, roofHeight } = spec;
    const plinthH = 0.28;
    const plinthDepth = 0.92;
    pushPart(
      plinthGeos,
      unitBox,
      0,
      plinthH - plinthDepth * 0.5,
      0,
      width + 0.36,
      plinthDepth,
      depth + 0.36,
    );

    const wallBucket = wallGeosByColor.get(spec.wallColor) ?? [];
    pushPart(wallBucket, unitBox, 0, plinthH + wallHeight * 0.5, 0, width, wallHeight, depth);
    wallGeosByColor.set(spec.wallColor, wallBucket);

    const roofBucket = roofGeosByColor.get(spec.roofColor) ?? [];
    pushPart(
      roofBucket,
      unitGable,
      0,
      plinthH + wallHeight - 0.04,
      0,
      width + 0.55,
      roofHeight + 0.04,
      depth + 0.5,
    );
    roofGeosByColor.set(spec.roofColor, roofBucket);

    // Front door, timber porch posts + canopy overhang, shuttered windows, and stepping stone
    const doorH = 1.45;
    pushPart(trimGeos, unitBox, 0, plinthH + doorH * 0.5, depth * 0.5 + 0.04, 0.85, doorH, 0.08);
    pushPart(trimGeos, unitBox, -0.62, plinthH + 0.92, depth * 0.5 + 0.52, 0.14, 1.85, 0.14);
    pushPart(trimGeos, unitBox, 0.62, plinthH + 0.92, depth * 0.5 + 0.52, 0.14, 1.85, 0.14);
    pushPart(trimGeos, unitBox, 0, plinthH + 1.88, depth * 0.5 + 0.38, 1.65, 0.12, 0.85);
    pushPart(plinthGeos, unitBox, 0, plinthH * 0.4, depth * 0.5 + 0.42, 1.35, 0.35, 0.72);
    for (const sx of [-1, 1] as const) {
      const wx = sx * width * 0.28;
      pushPart(glassGeos, unitBox, wx, plinthH + wallHeight * 0.58, depth * 0.5 + 0.04, 0.65, 0.65, 0.06);
      pushPart(trimGeos, unitBox, wx - 0.42, plinthH + wallHeight * 0.58, depth * 0.5 + 0.04, 0.18, 0.66, 0.06);
      pushPart(trimGeos, unitBox, wx + 0.42, plinthH + wallHeight * 0.58, depth * 0.5 + 0.04, 0.18, 0.66, 0.06);
      pushPart(
        glassGeos,
        unitBox,
        sx * (width * 0.5 + 0.04),
        plinthH + wallHeight * 0.58,
        0,
        0.06,
        0.65,
        0.75,
      );
    }

    if (spec.hasChimney) {
      pushPart(
        chimneyGeos,
        unitBox,
        width * 0.26,
        plinthH + wallHeight + roofHeight * 0.55,
        -depth * 0.18,
        0.52,
        1.1,
        0.52,
      );
      pushPart(
        plinthGeos,
        unitBox,
        width * 0.26,
        plinthH + wallHeight + roofHeight * 0.55 + 0.58,
        -depth * 0.18,
        0.68,
        0.14,
        0.68,
      );
    }

    colliders.push({
      x: spec.x,
      z: spec.z,
      radius: Math.hypot(width, depth) * 0.5 + 0.25,
    });
  }

  unitBox.dispose();
  unitGable.dispose();

  const plasterMap = getNanoPlasterTexture();
  const masonryMap = getMasonryDetailTexture();

  const addBucket = (
    geos: THREE.BufferGeometry[],
    color: string,
    roughness = 0.88,
    emissive?: string,
    map?: THREE.Texture,
  ): void => {
    const merged = mergeAndDisposeGeometries(geos);
    if (!merged) return;
    if (map) applyWorldPlanarUvs(merged, 0.3);
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness: 0.03,
      flatShading: true,
      ...(map ? { map } : {}),
      ...(emissive ? { emissive, emissiveIntensity: 0.35 } : {}),
    });
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  };

  addBucket(plinthGeos, '#8b8e94', 0.94, undefined, masonryMap);
  addBucket(trimGeos, '#5c3c24', 0.9, undefined, plasterMap);
  addBucket(glassGeos, '#ffe8a3', 0.25, '#ffd470');
  addBucket(chimneyGeos, '#91493c', 0.92, undefined, masonryMap);
  for (const [color, geos] of wallGeosByColor) addBucket(geos, color, 0.9, undefined, plasterMap);
  for (const [color, geos] of roofGeosByColor) addBucket(geos, color, 0.85, undefined, masonryMap);

  return colliders;
}

/** Builds lakeside market stalls with timber frames, counters, and colorful awnings. */
export function buildMarketStalls(
  parent: THREE.Group,
  specs: readonly MarketStallSpec[],
): CircleCollider[] {
  if (specs.length === 0) return [];
  const colliders: CircleCollider[] = [];

  const woodMat = new THREE.MeshStandardMaterial({
    color: '#7b5333',
    roughness: 0.9,
    metalness: 0.02,
    flatShading: true,
  });

  const postGeo = new THREE.BoxGeometry(0.14, 2.2, 0.14);
  const counterGeo = new THREE.BoxGeometry(2.8, 0.9, 1.3);
  const awningGeo = new THREE.BoxGeometry(3.1, 0.14, 1.75);

  for (const s of specs) {
    const y = getTerrainHeight(s.x, s.z);
    const stall = new THREE.Group();
    stall.position.set(s.x, y, s.z);
    stall.rotation.y = s.yaw;

    const counter = new THREE.Mesh(counterGeo, woodMat);
    counter.position.y = 0.45;
    counter.castShadow = true;
    counter.receiveShadow = true;
    stall.add(counter);

    for (const px of [-1.25, 1.25]) {
      for (const pz of [-0.55, 0.55]) {
        const post = new THREE.Mesh(postGeo, woodMat);
        post.position.set(px, 1.1, pz);
        post.castShadow = true;
        stall.add(post);
      }
    }

    const awningMat = new THREE.MeshStandardMaterial({
      color: s.awningColor,
      roughness: 0.82,
      metalness: 0,
      flatShading: true,
    });
    const awning = new THREE.Mesh(awningGeo, awningMat);
    awning.position.set(0, 2.25, 0);
    awning.rotation.x = 0.18;
    awning.castShadow = true;
    stall.add(awning);

    parent.add(stall);
    colliders.push({ x: s.x, z: s.z, radius: 1.65 });
  }

  return colliders;
}
