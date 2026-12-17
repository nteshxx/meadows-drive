import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import {
  bpToWorld,
  getRoadProximity,
  getTerrainHeight,
  LIGHTHOUSE_HEADLAND,
  WATER_LEVEL,
} from '../../terrainMath';
import { applyBakedVertexAO } from '../downtown-region/skyscrapers';

export interface CoastalBuildingSpec {
  x: number;
  z: number;
  yaw: number;
  width: number;
  depth: number;
  height: number;
  wallColor: string;
  roofColor: string;
  isResort?: boolean;
}

/** Builds the striped headland Lighthouse with rotating beacon beam and keeper's cottage. */
export function buildLighthouseLandmark(
  parent: THREE.Group,
  colliders: CircleCollider[],
): THREE.Group {
  const { x: lx, z: lz } = LIGHTHOUSE_HEADLAND;
  const baseY = getTerrainHeight(lx, lz);

  const lighthouse = new THREE.Group();
  lighthouse.name = 'CoastalLighthouse';
  lighthouse.position.set(lx, baseY - 0.3, lz);

  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#9c958b',
    roughness: 0.9,
    flatShading: true,
  });
  const redMat = new THREE.MeshStandardMaterial({
    color: '#d14b3c',
    roughness: 0.78,
    flatShading: true,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: '#f5f2ea',
    roughness: 0.82,
    flatShading: true,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: '#2b3138',
    roughness: 0.55,
    metalness: 0.45,
    flatShading: true,
  });

  // Stone headland foundation pad
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 8.6, 2.4, 10), stoneMat);
  pad.position.y = 1.0;
  pad.receiveShadow = true;
  lighthouse.add(pad);

  // 5 alternating red & white tapered tower rings
  const bandColors = [whiteMat, redMat, whiteMat, redMat, whiteMat];
  for (let i = 0; i < bandColors.length; i++) {
    const rBot = 3.2 - i * 0.32;
    const rTop = 3.2 - (i + 1) * 0.32;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, 4.2, 10), bandColors[i]);
    ring.position.y = 4.0 + i * 4.1;
    ring.castShadow = true;
    ring.receiveShadow = true;
    lighthouse.add(ring);
  }

  // Gallery deck + glowing lantern room + red dome cap
  const gallery = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.0, 0.7, 10), ironMat);
  gallery.position.y = 22.8;
  lighthouse.add(gallery);

  const lantern = new THREE.Mesh(
    new THREE.CylinderGeometry(1.45, 1.45, 2.6, 8),
    new THREE.MeshStandardMaterial({
      color: '#fff6cc',
      emissive: '#ffd966',
      emissiveIntensity: 1.8,
      roughness: 0.2,
      flatShading: true,
    }),
  );
  lantern.position.y = 24.4;
  lighthouse.add(lantern);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.9, 1.9, 8), redMat);
  cap.position.y = 26.6;
  cap.castShadow = true;
  lighthouse.add(cap);

  // Rotating volumetric light beam cones
  const beamPivot = new THREE.Group();
  beamPivot.position.y = 24.4;
  const beamGeo = new THREE.ConeGeometry(6.5, 42, 10, 1, true);
  beamGeo.rotateX(Math.PI * 0.5);
  beamGeo.translate(0, 0, 21);
  const beamMat = new THREE.MeshBasicMaterial({
    color: '#fff6c4',
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beamA = new THREE.Mesh(beamGeo, beamMat);
  const beamB = new THREE.Mesh(beamGeo, beamMat);
  beamB.rotation.y = Math.PI;
  beamPivot.add(beamA, beamB);
  lighthouse.add(beamPivot);

  // Keeper's cottage beside tower
  const cottage = new THREE.Mesh(new THREE.BoxGeometry(6.2, 3.6, 5.2), whiteMat);
  cottage.position.set(5.4, 2.4, 2.0);
  cottage.castShadow = true;
  cottage.receiveShadow = true;
  lighthouse.add(cottage);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(4.8, 2.4, 4), redMat);
  roof.rotation.y = Math.PI * 0.25;
  roof.position.set(5.4, 5.3, 2.0);
  roof.castShadow = true;
  lighthouse.add(roof);

  colliders.push({ x: lx, z: lz, radius: 7.5 });
  parent.add(lighthouse);
  return beamPivot;
}

/** Builds the Marina finger docks and Seaside Fishing Pier extending into the Southern Bay. */
export function buildMarinaAndPier(parent: THREE.Group, colliders: CircleCollider[]): void {
  const group = new THREE.Group();
  group.name = 'MarinaAndPier';

  const woodGeos: THREE.BufferGeometry[] = [];
  const pilingGeos: THREE.BufferGeometry[] = [];

  const pushBox = (
    bucket: THREE.BufferGeometry[],
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    yaw: number,
    hex: string,
  ): void => {
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    geo.rotateY(yaw);
    geo.translate(x, y, z);
    bucket.push(applyBakedVertexAO(geo, hex, y - sy, sy, 0.72));
  };

  // 1. Marina main walkway + 5 finger slips at bp (168, 128)
  const [mx, mz] = bpToWorld(168, 128);
  const deckY = WATER_LEVEL + 1.1;
  const marinaYaw = 0.28;
  const cosM = Math.cos(marinaYaw);
  const sinM = Math.sin(marinaYaw);

  // Main quay spine
  pushBox(woodGeos, mx, deckY, mz, 92, 0.55, 6.2, marinaYaw, '#b58453');

  for (let s = -2; s <= 2; s++) {
    const offAlong = s * 18;
    const fx = mx + offAlong * cosM - 16 * sinM;
    const fz = mz - offAlong * sinM + 16 * cosM;
    pushBox(woodGeos, fx, deckY, fz, 2.8, 0.45, 28, marinaYaw, '#a87849');

    // Wooden pilings under finger dock tip & base
    for (const endOff of [12, -12]) {
      const px = fx - endOff * sinM;
      const pz = fz + endOff * cosM;
      const pile = new THREE.CylinderGeometry(0.45, 0.52, 6.5, 6);
      pile.translate(px, deckY - 2.6, pz);
      pilingGeos.push(applyBakedVertexAO(pile, '#6e4e32', -4, 6, 0.7));
      colliders.push({ x: px, z: pz, radius: 0.7 });
    }
  }

  // 2. Seaside Wooden Fishing Pier at bp (282, 118)
  const [px, pz] = bpToWorld(282, 118);
  pushBox(woodGeos, px, deckY, pz + 24, 7.5, 0.55, 68, -0.08, '#b58453');
  for (let p = 0; p < 6; p++) {
    const rz = pz - 4 + p * 12;
    for (const side of [-3.1, 3.1]) {
      const pile = new THREE.CylinderGeometry(0.42, 0.5, 6.5, 6);
      pile.translate(px + side, deckY - 2.6, rz);
      pilingGeos.push(applyBakedVertexAO(pile, '#6e4e32', -4, 6, 0.7));
    }
  }
  // Small pier shop hut at the end
  pushBox(woodGeos, px, deckY + 2.2, pz + 52, 6.2, 3.8, 6.2, -0.08, '#d9b587');
  colliders.push({ x: px, z: pz + 52, radius: 4.5 });

  const addMerged = (geos: THREE.BufferGeometry[]): void => {
    const merged = mergeAndDisposeGeometries(geos);
    if (!merged) return;
    const mesh = new THREE.Mesh(
      merged,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, flatShading: true }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  addMerged(woodGeos);
  addMerged(pilingGeos);
  parent.add(group);
}

/** Builds merged coastal resort hotels, cafes, and pastel beach cottages. */
export function buildCoastalBuildings(
  parent: THREE.Group,
  specs: readonly CoastalBuildingSpec[],
): CircleCollider[] {
  const colliders: CircleCollider[] = [];
  const wallGeos: THREE.BufferGeometry[] = [];
  const roofGeos: THREE.BufferGeometry[] = [];
  const glassGeos: THREE.BufferGeometry[] = [];

  const root = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);

  for (const b of specs) {
    const footprint = Math.hypot(b.width, b.depth) * 0.5;
    if (getRoadProximity(b.x, b.z).distance < footprint + 6.5) continue;
    const baseY = getTerrainHeight(b.x, b.z);
    if (baseY < WATER_LEVEL + 0.9) continue;

    euler.set(0, b.yaw, 0);
    quat.setFromEuler(euler);
    root.compose(pos.set(b.x, baseY - 0.18, b.z), quat, one);

    const pushBox = (
      bucket: THREE.BufferGeometry[],
      lx: number,
      ly: number,
      lz: number,
      sx: number,
      sy: number,
      sz: number,
      hex: string,
    ): void => {
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      geo.applyMatrix4(
        new THREE.Matrix4().multiplyMatrices(root, new THREE.Matrix4().makeTranslation(lx, ly, lz)),
      );
      bucket.push(applyBakedVertexAO(geo, hex, baseY, 6, 0.72));
    };

    pushBox(wallGeos, 0, b.height * 0.5, 0, b.width, b.height, b.depth, b.wallColor);
    pushBox(
      glassGeos,
      0,
      b.height * 0.55,
      0,
      b.width + 0.2,
      b.height * 0.45,
      b.depth * 0.68,
      '#3f7ea3',
    );

    if (b.isResort) {
      // Terraced coastal hotel with balcony bands and flat parapet roof
      pushBox(roofGeos, 0, b.height + 0.55, 0, b.width + 0.9, 1.1, b.depth + 0.9, b.roofColor);
      pushBox(wallGeos, 0, b.height * 0.52, 0, b.width + 0.7, 0.45, b.depth + 0.7, '#f5efe2');
    } else {
      const roof = new THREE.ConeGeometry(Math.max(b.width, b.depth) * 0.78, 3.6, 4);
      roof.rotateY(Math.PI * 0.25);
      roof.translate(0, b.height + 1.65, 0);
      roof.applyMatrix4(root);
      roofGeos.push(applyBakedVertexAO(roof, b.roofColor, baseY, 8, 0.8));
    }

    colliders.push({ x: b.x, z: b.z, radius: footprint * 0.9 });
  }

  const addBucket = (geos: THREE.BufferGeometry[], roughness: number, metalness: number): void => {
    const merged = mergeAndDisposeGeometries(geos);
    if (!merged) return;
    const mesh = new THREE.Mesh(
      merged,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness,
        metalness,
        flatShading: true,
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  };

  addBucket(wallGeos, 0.86, 0.03);
  addBucket(roofGeos, 0.82, 0.04);
  addBucket(glassGeos, 0.16, 0.7);
  return colliders;
}

/** Generates coastal resort hotels and beach village houses along the bay promenade. */
export function generateCoastalBuildingSpecs(): CoastalBuildingSpec[] {
  const specs: CoastalBuildingSpec[] = [];
  const wallPalette = ['#f2dcc4', '#f0c4a0', '#dcebe6', '#e8dec8', '#f2cfbe'];
  const roofPalette = ['#d16046', '#d87d4a', '#4d9299', '#c75644'];

  const spots: [number, number, number, boolean][] = [
    [136, 182, 0.15, false],
    [165, 185, 0.08, true],
    [196, 182, -0.1, false],
    [224, 174, -0.22, true],
    [256, 166, -0.18, false],
    [288, 160, -0.08, true],
    [318, 158, 0.05, false],
    [348, 166, 0.22, true],
    [378, 176, 0.35, false],
    [206, 208, -0.2, false],
    [244, 198, -0.18, false],
    [295, 186, -0.12, true],
    [338, 182, 0.1, false],
  ];

  spots.forEach(([bpX, bpY, yaw, isResort], idx) => {
    const [x, z] = bpToWorld(bpX, bpY);
    specs.push({
      x,
      z,
      yaw,
      width: isResort ? 22 : 12.5,
      depth: isResort ? 15 : 10.5,
      height: isResort ? 15 + (idx % 3) * 3.5 : 7.2 + (idx % 2) * 1.8,
      wallColor: wallPalette[idx % wallPalette.length] ?? '#f2dcc4',
      roofColor: roofPalette[idx % roofPalette.length] ?? '#d16046',
      isResort,
    });
  });

  return specs;
}
