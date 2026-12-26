import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import {
  getMasonryDetailTexture,
  getMuseumMuralTexture,
  getNanoPlasterTexture,
} from '../../shared/detailTextures';
import type { PropPlacement } from '../../shared/foliageFactory';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import { CITY_MUSEUM_ANCHOR, getTerrainHeight } from '../../terrainMath';

/**
 * Builds the Skyline Museum of Modern Art with travertine plinth, glass pyramid atrium,
 * sawtooth gallery wings, cantilevered porte-cochère canopy, and semicircular sculpture plaza.
 */
export function createArtMuseum(parent: THREE.Group): {
  colliders: CircleCollider[];
  treePlacements: PropPlacement[];
  update: (elapsed: number, reducedMotion: boolean) => void;
} {
  const colliders: CircleCollider[] = [];
  const treePlacements: PropPlacement[] = [];

  const stoneGeos: THREE.BufferGeometry[] = [];
  const whiteGeos: THREE.BufferGeometry[] = [];
  const charcoalGeos: THREE.BufferGeometry[] = [];
  const atriumGlassGeos: THREE.BufferGeometry[] = [];
  const warmGlowGeos: THREE.BufferGeometry[] = [];
  const coralGeos: THREE.BufferGeometry[] = [];
  const cobaltGeos: THREE.BufferGeometry[] = [];
  const ochreGeos: THREE.BufferGeometry[] = [];
  const tealGeos: THREE.BufferGeometry[] = [];
  const lawnGeos: THREE.BufferGeometry[] = [];

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  const pyramidGeo = new THREE.ConeGeometry(0.71, 1, 4);
  pyramidGeo.rotateY(Math.PI * 0.25);
  pyramidGeo.translate(0, 0.5, 0);

  const rootMtx = new THREE.Matrix4().compose(
    new THREE.Vector3(CITY_MUSEUM_ANCHOR.x, CITY_MUSEUM_ANCHOR.y, CITY_MUSEUM_ANCHOR.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, CITY_MUSEUM_ANCHOR.yaw, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  const localMtx = new THREE.Matrix4();
  const worldMtx = new THREE.Matrix4();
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
    localMtx.compose(pos.set(lx, ly, lz), quat, scl.set(sx, sy, sz));
    worldMtx.multiplyMatrices(rootMtx, localMtx);
    pushTransformedGeometry(bucket, unitBox, worldMtx);
  };

  const pushCyl = (
    bucket: THREE.BufferGeometry[],
    lx: number,
    ly: number,
    lz: number,
    r: number,
    h: number,
  ): void => {
    quat.identity();
    localMtx.compose(pos.set(lx, ly, lz), quat, scl.set(r * 2, h, r * 2));
    worldMtx.multiplyMatrices(rootMtx, localMtx);
    pushTransformedGeometry(bucket, unitCyl, worldMtx);
  };

  const pushPyramid = (
    bucket: THREE.BufferGeometry[],
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
  ): void => {
    quat.identity();
    localMtx.compose(pos.set(lx, ly, lz), quat, scl.set(sx, sy, sz));
    worldMtx.multiplyMatrices(rootMtx, localMtx);
    pushTransformedGeometry(bucket, pyramidGeo, worldMtx);
  };

  const toWorld = (lx: number, lz: number): { x: number; z: number } => {
    const v = new THREE.Vector3(lx, 0, lz).applyMatrix4(rootMtx);
    return { x: v.x, z: v.z };
  };

  // 1. Elevated Travertine Plinth & Grand Entrance Steps
  pushBox(stoneGeos, 0, -0.05, 0, 32.8, 0.9, 13.4);
  pushBox(stoneGeos, 0, 0.25, 6.9, 13.0, 0.35, 1.2);
  pushBox(stoneGeos, 0, 0.1, 7.6, 13.4, 0.25, 0.9);

  // 2. Central Glass Atrium Lobby + Faceted Glass Pyramid Skylight + Cantilevered Canopy
  pushBox(whiteGeos, 0, 3.3, 0, 10.6, 5.8, 10.2);
  pushBox(atriumGlassGeos, 0, 3.1, 5.14, 8.6, 4.4, 0.14);
  pushBox(warmGlowGeos, 0, 2.4, 4.85, 7.2, 3.2, 0.14);
  pushBox(atriumGlassGeos, 0, 3.1, -5.14, 8.6, 4.4, 0.14);
  // Glass mullions
  for (const mx of [-2.8, 0, 2.8]) {
    pushBox(charcoalGeos, mx, 3.1, 5.2, 0.18, 4.5, 0.18);
  }
  // Glass pyramid skylight crowning the atrium + reflective flanking courtyard water basins
  pushPyramid(atriumGlassGeos, 0, 6.2, 0, 7.4, 3.6, 7.4);
  pushBox(charcoalGeos, 0, 6.25, 0, 7.8, 0.22, 7.8);
  for (const side of [-1, 1] as const) {
    pushBox(stoneGeos, side * 11.4, 0.22, 8.6, 5.4, 0.35, 3.0);
    pushBox(tealGeos, side * 11.4, 0.41, 8.6, 4.6, 0.08, 2.2);
  }

  // Dramatic cantilevered white portico canopy + angled V-pillars facing the semicircular driveway
  pushBox(whiteGeos, 0, 5.15, 6.9, 12.2, 0.42, 4.6);
  pushBox(tealGeos, 0, 5.4, 6.9, 12.4, 0.16, 4.8);
  for (const sx of [-4.6, 4.6]) {
    pushBox(charcoalGeos, sx, 2.7, 7.7, 0.28, 4.9, 0.28, 0, 0, sx < 0 ? -0.14 : 0.14);
    pushBox(charcoalGeos, sx, 2.7, 6.4, 0.28, 4.9, 0.28, 0, 0, sx < 0 ? 0.14 : -0.14);
  }

  // 3. West & East Sculptural Gallery Wings with Sawtooth Skylights & Pop-Art Facade Panels
  for (const side of [-1, 1] as const) {
    const wx = side * 10.6;
    // Main gallery volume
    pushBox(whiteGeos, wx, 2.85, -0.3, 10.8, 4.9, 10.6);
    // Floating upper exhibition box overhang
    pushBox(stoneGeos, wx, 5.55, 0.2, 11.4, 0.5, 11.4);
    // Sawtooth north-lit gallery roof skylights
    for (let s = -1; s <= 1; s++) {
      const sx = wx + s * 3.1;
      pushBox(whiteGeos, sx, 6.55, -0.3, 2.6, 1.5, 8.8, 0, 0, side * 0.28);
      pushBox(atriumGlassGeos, sx - side * 0.9, 6.65, -0.3, 0.2, 1.25, 8.4);
    }
    // Recessed ground colonnade & gallery display windows
    pushBox(charcoalGeos, wx, 2.2, 5.02, 8.2, 2.8, 0.16);
    pushBox(warmGlowGeos, wx, 2.2, 5.1, 7.4, 2.2, 0.1);
    for (const px of [-3.6, 0, 3.6]) {
      pushBox(stoneGeos, wx + px, 2.4, 5.4, 0.42, 4.0, 0.42);
    }
  }

  // Colorful geometric modern-art relief panels & bespoke Nano Banana Bauhaus-Mediterranean murals
  pushBox(coralGeos, -11.8, 4.2, 5.15, 3.4, 1.5, 0.24);
  pushBox(cobaltGeos, -8.4, 4.2, 5.15, 2.2, 1.5, 0.24);
  pushBox(ochreGeos, 8.4, 4.2, 5.15, 2.4, 1.5, 0.24);
  pushBox(tealGeos, 11.9, 4.2, 5.15, 3.2, 1.5, 0.24);

  const muralMat = new THREE.MeshStandardMaterial({
    map: getMuseumMuralTexture(),
    roughness: 0.55,
    metalness: 0.04,
  });
  const muralPanelGeo = new THREE.PlaneGeometry(5.8, 3.15);
  const totemMuralGeo = new THREE.PlaneGeometry(0.54, 2.05);
  for (const side of [-1, 1] as const) {
    const mx = side * 10.6;
    pushBox(charcoalGeos, mx, 3.65, 5.26, 6.2, 3.45, 0.16);
    const mw = toWorld(mx, 5.36);
    const galleryMural = new THREE.Mesh(muralPanelGeo, muralMat);
    galleryMural.position.set(mw.x, CITY_MUSEUM_ANCHOR.y + 3.65, mw.z);
    galleryMural.rotation.y = CITY_MUSEUM_ANCHOR.yaw;
    parent.add(galleryMural);
  }

  // Outdoor reflecting pool corner uplights & modernist courtyard cafe parasols (east gallery terrace)
  for (const side of [-1, 1] as const) {
    pushCyl(charcoalGeos, side * 14.3, 0.42, 8.6, 0.14, 0.55);
    pushBox(warmGlowGeos, side * 14.3, 0.72, 8.6, 0.24, 0.16, 0.24);
  }
  pushBox(stoneGeos, 17.6, 0.06, 6.2, 4.6, 0.2, 5.2);
  for (const [cx, cz, isCoral] of [
    [16.6, 5.2, true],
    [18.6, 7.2, false],
  ] as const) {
    pushCyl(charcoalGeos, cx, 1.3, cz, 0.08, 2.5);
    pushCyl(stoneGeos, cx, 0.78, cz, 0.95, 0.1);
    pushCyl(isCoral ? coralGeos : cobaltGeos, cx, 2.48, cz, 2.4, 0.22);
  }

  // Museum banner totems flanking the front steps (with miniature framed exhibition artwork)
  for (const bx of [-7.0, 7.0]) {
    pushBox(charcoalGeos, bx, 1.9, 7.9, 0.72, 3.6, 0.28);
    pushBox(bx < 0 ? coralGeos : cobaltGeos, bx, 3.35, 8.05, 0.58, 0.36, 0.08);
    const tFront = toWorld(bx, 8.06);
    const totemArtwork = new THREE.Mesh(totemMuralGeo, muralMat);
    totemArtwork.position.set(tFront.x, CITY_MUSEUM_ANCHOR.y + 1.95, tFront.z);
    totemArtwork.rotation.y = CITY_MUSEUM_ANCHOR.yaw;
    parent.add(totemArtwork);
    const wPos = toWorld(bx, 7.9);
    colliders.push({ x: wPos.x, z: wPos.z, radius: 0.65, minY: -1, maxY: 4.5 });
  }

  // Museum footprint colliders (4 overlapping circles covering the 32.8m x 13.4m building)
  for (const cx of [-12.0, -4.0, 4.0, 12.0]) {
    const wPos = toWorld(cx, 0);
    colliders.push({ x: wPos.x, z: wPos.z, radius: 6.8, minY: -1, maxY: 10 });
  }

  // 4. Semicircular Courtyard Island & Kinetic Modern Art Sculpture (inside the U-driveway)
  const islandLocalX = 0;
  const islandLocalZ = 16.9;
  const islandWorld = toWorld(islandLocalX, islandLocalZ);
  const islandGroundY = getTerrainHeight(islandWorld.x, islandWorld.z);

  pushBox(lawnGeos, islandLocalX, -0.15, islandLocalZ, 8.4, 0.2, 3.4);
  pushCyl(stoneGeos, islandLocalX, 0.08, islandLocalZ, 2.3, 0.22);

  const sculpturePivot = new THREE.Group();
  sculpturePivot.position.set(
    islandWorld.x,
    Math.max(islandGroundY, CITY_MUSEUM_ANCHOR.y) + 0.12,
    islandWorld.z,
  );
  {
    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(1.45, 1.75, 0.72, 8),
      new THREE.MeshStandardMaterial({ color: '#d8d3c8', roughness: 0.86, flatShading: true }),
    );
    ped.position.y = 0.36;
    ped.castShadow = true;
    sculpturePivot.add(ped);

    const goldMat = new THREE.MeshStandardMaterial({
      color: '#f2be49',
      roughness: 0.28,
      metalness: 0.68,
      flatShading: true,
    });
    const coralMat = new THREE.MeshStandardMaterial({
      color: '#e05844',
      roughness: 0.4,
      metalness: 0.25,
      flatShading: true,
    });
    for (let i = 0; i < 3; i++) {
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 3.9, 1.15),
        i === 1 ? coralMat : goldMat,
      );
      fin.position.y = 2.45;
      fin.rotation.y = (i * Math.PI) / 3;
      fin.rotation.z = 0.26;
      fin.castShadow = true;
      sculpturePivot.add(fin);
    }
  }
  parent.add(sculpturePivot);
  colliders.push({ x: islandWorld.x, z: islandWorld.z, radius: 2.2, minY: -1, maxY: 6.0 });

  // Ornamental trees flanking the museum east & west edges (keeping the front view wide open)
  for (const [lx, lz, sc] of [
    [-18.0, -3.5, 0.92],
    [-18.0, 4.0, 0.88],
    [18.0, -3.5, 0.92],
    [18.0, 4.0, 0.88],
  ] as const) {
    const wp = toWorld(lx, lz);
    treePlacements.push({
      x: wp.x,
      y: getTerrainHeight(wp.x, wp.z),
      z: wp.z,
      scale: sc,
      yaw: lx * 0.3,
    });
  }

  unitBox.dispose();
  unitCyl.dispose();
  pyramidGeo.dispose();

  const plasterMap = getNanoPlasterTexture();
  const masonryMap = getMasonryDetailTexture();

  const emit = (
    geos: THREE.BufferGeometry[],
    color: string,
    roughness = 0.86,
    metalness = 0.04,
    castShadow = true,
    emissive?: string,
    emissiveIntensity = 0.35,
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
    addMergedMesh(parent, geos, mat, castShadow, true, Boolean(map), map ? 0.24 : undefined);
  };

  emit(stoneGeos, '#d9d2c3', 0.88, 0.02, true, undefined, 0, masonryMap);
  emit(whiteGeos, '#f4f5f7', 0.8, 0.05, true, undefined, 0, plasterMap);
  emit(charcoalGeos, '#2e3640', 0.65, 0.28, true);
  emit(atriumGlassGeos, '#5ca4c9', 0.16, 0.45, false, '#7ad0f0', 0.32);
  emit(warmGlowGeos, '#ffeeb8', 0.22, 0.1, false, '#ffd573', 0.72);
  emit(coralGeos, '#db5a46', 0.78, 0.04, true);
  emit(cobaltGeos, '#356eb5', 0.78, 0.04, true);
  emit(ochreGeos, '#e0a943', 0.78, 0.04, true);
  emit(tealGeos, '#32b8b5', 0.45, 0.2, true, '#3be0dc', 0.25);
  emit(lawnGeos, '#5cb554', 0.94, 0, false);

  return {
    colliders,
    treePlacements,
    update(elapsed, reducedMotion) {
      if (reducedMotion) return;
      sculpturePivot.rotation.y = elapsed * 0.35;
    },
  };
}
