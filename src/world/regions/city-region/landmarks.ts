import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { getMasonryDetailTexture, getNanoPlasterTexture } from '../../shared/detailTextures';
import { buildInstancedMesh, type PropPlacement } from '../../shared/foliageFactory';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import { ROAD_BASE_Y } from '../../terrainMath';

/**
 * Builds Skyline City landmarks: Grand Civic Plaza (City Hall, Clock Tower, Tiered Fountain),
 * Central City Park (pavilion, paths, golden Helix Sculpture), Welcome Gateway Arch, and street furniture.
 */
export function createCityLandmarks(parent: THREE.Group): {
  colliders: CircleCollider[];
  treePlacements: PropPlacement[];
  update: (elapsed: number, reducedMotion: boolean) => void;
} {
  const colliders: CircleCollider[] = [];
  const treePlacements: PropPlacement[] = [];

  const stoneGeos: THREE.BufferGeometry[] = [];
  const creamGeos: THREE.BufferGeometry[] = [];
  const brickGeos: THREE.BufferGeometry[] = [];
  const lawnGeos: THREE.BufferGeometry[] = [];
  const woodGeos: THREE.BufferGeometry[] = [];
  const metalGeos: THREE.BufferGeometry[] = [];
  const waterGeos: THREE.BufferGeometry[] = [];
  const goldGeos: THREE.BufferGeometry[] = [];
  const glowGeos: THREE.BufferGeometry[] = [];
  const copperGeos: THREE.BufferGeometry[] = [];

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
  const spireGeo = new THREE.ConeGeometry(0.7, 1, 4);
  spireGeo.rotateY(Math.PI * 0.25);
  spireGeo.translate(0, 0.5, 0);

  const mtx = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const euler = new THREE.Euler();

  const pushBox = (
    bucket: THREE.BufferGeometry[],
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    ry = 0,
  ): void => {
    euler.set(0, ry, 0);
    quat.setFromEuler(euler);
    mtx.compose(pos.set(x, ROAD_BASE_Y + y, z), quat, scl.set(sx, sy, sz));
    pushTransformedGeometry(bucket, unitBox, mtx);
  };

  const pushCyl = (
    bucket: THREE.BufferGeometry[],
    x: number,
    y: number,
    z: number,
    rTop: number,
    h: number,
    rBot = rTop,
  ): void => {
    const geo = rTop === rBot ? unitCyl : new THREE.CylinderGeometry(rTop, rBot, 1, 10);
    quat.identity();
    mtx.compose(
      pos.set(x, ROAD_BASE_Y + y, z),
      quat,
      scl.set(rTop === rBot ? rTop * 2 : 1, h, rTop === rBot ? rTop * 2 : 1),
    );
    pushTransformedGeometry(bucket, geo, mtx);
    if (geo !== unitCyl) geo.dispose();
  };

  const pushSpire = (
    bucket: THREE.BufferGeometry[],
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
  ): void => {
    quat.identity();
    mtx.compose(pos.set(x, ROAD_BASE_Y + y, z), quat, scl.set(sx, sy, sz));
    pushTransformedGeometry(bucket, spireGeo, mtx);
  };

  // ============================================================================
  // 1. NORTH-CENTER BLOCK (x in [-111.0, -86.6], z in [94.4, 117.4]): Civic Plaza
  // ============================================================================
  // Stone paved plaza apron
  pushBox(stoneGeos, -98.8, 0.04, 105.9, 24.4, 0.14, 23.0);
  pushBox(brickGeos, -98.8, 0.09, 109.2, 14.0, 0.06, 12.0);

  // City Hall (north end of plaza, facing south)
  {
    const hx = -98.8;
    const hz = 98.4;
    pushBox(stoneGeos, hx, 0.35, hz, 19.0, 0.7, 7.6);
    pushBox(creamGeos, hx, 3.6, hz, 17.6, 6.2, 6.6);
    // Classical pediment + colonnade pillars along south portico
    pushBox(creamGeos, hx, 7.0, hz + 0.4, 18.4, 0.65, 8.0);
    pushSpire(copperGeos, hx, 7.3, hz, 11.0, 2.6, 7.6);
    for (let px = -7.2; px <= 7.21; px += 2.4) {
      pushCyl(creamGeos, hx + px, 3.6, hz + 3.8, 0.28, 6.0);
    }
    pushBox(glowGeos, hx, 2.4, hz + 3.34, 2.4, 3.2, 0.1);
    colliders.push({ x: hx - 4.5, z: hz, radius: 4.4, minY: -1, maxY: 10 });
    colliders.push({ x: hx + 4.5, z: hz, radius: 4.4, minY: -1, maxY: 10 });
  }

  // Civic Clock Tower (west side of plaza)
  {
    const cx = -107.6;
    const cz = 110.2;
    pushBox(stoneGeos, cx, 1.4, cz, 3.8, 2.8, 3.8);
    pushBox(brickGeos, cx, 7.5, cz, 3.1, 9.4, 3.1);
    pushBox(creamGeos, cx, 13.4, cz, 3.5, 2.8, 3.5);
    // 4 glowing clock faces
    pushBox(glowGeos, cx, 13.5, cz, 3.6, 1.6, 1.6);
    pushBox(glowGeos, cx, 13.5, cz, 1.6, 1.6, 3.6);
    pushSpire(copperGeos, cx, 14.8, cz, 3.9, 4.2, 3.9);
    colliders.push({ x: cx, z: cz, radius: 2.3, minY: -1, maxY: 19 });
  }

  // Central Tiered Civic Fountain
  {
    const fx = -98.0;
    const fz = 110.2;
    pushCyl(stoneGeos, fx, 0.36, fz, 3.4, 0.56, 3.6);
    pushCyl(waterGeos, fx, 0.62, fz, 3.0, 0.1);
    pushCyl(stoneGeos, fx, 1.15, fz, 0.7, 1.2, 1.0);
    pushCyl(stoneGeos, fx, 1.8, fz, 1.5, 0.32, 0.9);
    pushCyl(waterGeos, fx, 1.96, fz, 1.35, 0.08);
    pushCyl(goldGeos, fx, 2.45, fz, 0.28, 0.95, 0.42);
    colliders.push({ x: fx, z: fz, radius: 3.6, minY: -1, maxY: 3.5 });
  }

  // Plaza benches & planters
  for (const [bx, bz, rot] of [
    [-92.2, 106.5, 0],
    [-92.2, 113.8, 0],
    [-103.5, 114.2, Math.PI * 0.5],
  ] as const) {
    pushBox(woodGeos, bx, 0.38, bz, 0.65, 0.16, 2.1, rot);
    pushBox(metalGeos, bx, 0.2, bz, 0.55, 0.26, 1.9, rot);
    colliders.push({ x: bx, z: bz, radius: 0.95, minY: -1, maxY: 1.5 });
  }
  treePlacements.push(
    { x: -89.4, y: ROAD_BASE_Y + 0.1, z: 105.0, scale: 0.9, yaw: 0.4 },
    { x: -89.4, y: ROAD_BASE_Y + 0.1, z: 114.4, scale: 0.85, yaw: 1.6 },
    { x: -108.2, y: ROAD_BASE_Y + 0.1, z: 104.0, scale: 0.88, yaw: 2.3 },
  );

  // ============================================================================
  // 2. SOUTH-CENTER BLOCK (x in [-111.0, -86.6], z in [126.6, 149.4]): City Park
  // ============================================================================
  pushBox(stoneGeos, -98.8, 0.04, 138.0, 24.4, 0.14, 23.0);
  pushBox(lawnGeos, -98.8, 0.09, 138.0, 22.8, 0.08, 21.4);

  // Cross walkways & central circular plaza
  pushBox(brickGeos, -98.8, 0.14, 138.0, 22.8, 0.05, 2.4);
  pushBox(brickGeos, -98.8, 0.14, 138.0, 2.4, 0.05, 21.4);
  pushCyl(brickGeos, -98.8, 0.145, 138.0, 4.4, 0.06);

  // Classic octagonal garden gazebo in the park center
  pushCyl(stoneGeos, -98.8, 0.32, 138.0, 2.6, 0.44);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    pushCyl(creamGeos, -98.8 + Math.cos(a) * 2.0, 1.7, 138.0 + Math.sin(a) * 2.0, 0.14, 2.4);
  }
  pushSpire(copperGeos, -98.8, 2.9, 138.0, 4.4, 1.7, 4.4);
  colliders.push({ x: -98.8, z: 138.0, radius: 2.6, minY: -1, maxY: 5.5 });

  // Park pergola (NE quadrant of park) & park trees
  {
    const px = -91.6;
    const pz = 131.6;
    for (const [ox, oz] of [
      [-2.1, -1.6],
      [2.1, -1.6],
      [-2.1, 1.6],
      [2.1, 1.6],
    ] as const) {
      pushBox(woodGeos, px + ox, 1.35, pz + oz, 0.2, 2.5, 0.2);
    }
    for (let sl = -2; sl <= 2; sl++) {
      pushBox(woodGeos, px, 2.68, pz + sl * 0.75, 4.8, 0.14, 0.22);
    }
    colliders.push({ x: px, z: pz, radius: 2.3, minY: -1, maxY: 3.5 });
  }

  for (const [tx, tz, sc] of [
    [-106.5, 131.2, 1.0],
    [-105.0, 144.8, 0.92],
    [-91.4, 144.6, 1.05],
    [-108.4, 138.0, 0.85],
    [-89.6, 138.0, 0.85],
  ] as const) {
    treePlacements.push({ x: tx, y: ROAD_BASE_Y + 0.1, z: tz, scale: sc, yaw: tx * 0.7 });
  }

  // ============================================================================
  // 3. GATEWAY WELCOME ARCH OVER CENTRAL BLVD (x = -116, z = 162)
  // ============================================================================
  {
    const ax = -116;
    const az = 162;
    const pillarOffset = 4.95; // Safely outside ROAD_HALF_WIDTH (4.2) + CURB_WIDTH (0.45)
    for (const side of [-1, 1] as const) {
      pushBox(stoneGeos, ax + side * pillarOffset, 0.65, az, 1.15, 1.3, 1.15);
      pushBox(metalGeos, ax + side * pillarOffset, 3.3, az, 0.55, 4.2, 0.55);
      colliders.push({ x: ax + side * pillarOffset, z: az, radius: 0.7, minY: -1, maxY: 6.5 });
    }
    // Overhead truss beam & illuminated SKYLINE CITY sign panel (5.4m clearance)
    pushBox(metalGeos, ax, 5.6, az, pillarOffset * 2 + 0.9, 0.65, 0.75);
    pushBox(glowGeos, ax, 5.6, az + 0.42, 6.8, 0.45, 0.08);
    pushBox(glowGeos, ax, 5.6, az - 0.42, 6.8, 0.45, 0.08);
  }

  // ============================================================================
  // 4. OUTER PERIMETER TREES & PARKWAYS (West, East, South Promenade)
  // ============================================================================
  for (const tz of [96, 108, 122, 136, 148]) {
    treePlacements.push({ x: -152.2, y: ROAD_BASE_Y, z: tz, scale: 0.9, yaw: tz * 0.4 });
    treePlacements.push({ x: -45.6, y: ROAD_BASE_Y, z: tz, scale: 0.9, yaw: tz * 0.6 });
  }
  for (const tx of [-142, -130, -104, -92]) {
    treePlacements.push({ x: tx, y: ROAD_BASE_Y, z: 161.2, scale: 0.85, yaw: tx * 0.3 });
    if (tx < -98) {
      pushBox(woodGeos, tx + 4.0, 0.32, 160.8, 1.9, 0.16, 0.6);
      pushBox(metalGeos, tx + 4.0, 0.16, 160.8, 1.7, 0.24, 0.45);
    }
  }

  // ============================================================================
  // 5. STREETLIGHTS & INTERSECTION TRAFFIC LIGHTS
  // ============================================================================
  const lampPoles: THREE.Matrix4[] = [];
  const lampHeads: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  const addStreetlamp = (lx: number, lz: number, armDirX: number, armDirZ: number): void => {
    dummy.position.set(lx, ROAD_BASE_Y + 2.35, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampPoles.push(dummy.matrix.clone());

    dummy.position.set(lx + armDirX * 0.65, ROAD_BASE_Y + 4.65, lz + armDirZ * 0.65);
    dummy.updateMatrix();
    lampHeads.push(dummy.matrix.clone());
    colliders.push({ x: lx, z: lz, radius: 0.28, minY: -1, maxY: 5.0 });
  };

  for (const lz of [100, 114, 130, 144]) {
    addStreetlamp(-120.8, lz, 1, 0);
    addStreetlamp(-111.2, lz, -1, 0);
    addStreetlamp(-86.4, lz, 1, 0);
    addStreetlamp(-77.6, lz, -1, 0);
  }
  for (const lx of [-138, -126, -104, -92, -72, -60]) {
    addStreetlamp(lx, 117.6, 0, 1);
    addStreetlamp(lx, 149.6, 0, 1);
  }

  // Traffic light signal poles at the 4-way Midtown intersections
  const trafficSpots: [number, number][] = [
    [-120.6, 117.6],
    [-111.4, 126.4],
    [-86.4, 117.6],
    [-77.6, 126.4],
    [-120.6, 149.6],
    [-111.4, 158.6],
  ];
  const greenSignalGeos: THREE.BufferGeometry[] = [];
  const redSignalGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < trafficSpots.length; i++) {
    const spot = trafficSpots[i];
    if (!spot) continue;
    const [tx, tz] = spot;
    pushCyl(metalGeos, tx, 2.2, tz, 0.12, 4.4);
    pushBox(metalGeos, tx, 3.85, tz, 0.44, 1.15, 0.44);
    const nsGreen = i % 2 === 0;
    pushBox(nsGreen ? greenSignalGeos : redSignalGeos, tx, 3.6, tz, 0.24, 0.24, 0.48);
    pushBox(nsGreen ? redSignalGeos : greenSignalGeos, tx, 4.1, tz, 0.48, 0.24, 0.24);
    colliders.push({ x: tx, z: tz, radius: 0.35, minY: -1, maxY: 4.5 });
  }

  unitBox.dispose();
  unitCyl.dispose();
  spireGeo.dispose();

  const plasterMap = getNanoPlasterTexture();
  const masonryMap = getMasonryDetailTexture();

  const emit = (
    geos: THREE.BufferGeometry[],
    color: string,
    roughness = 0.88,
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

  emit(stoneGeos, '#c5c7c9', 0.9, 0.03, false, undefined, 0, masonryMap);
  emit(creamGeos, '#ede2cc', 0.86, 0.03, true, undefined, 0, plasterMap);
  emit(brickGeos, '#b86852', 0.9, 0.02, true, undefined, 0, masonryMap);
  emit(lawnGeos, '#5cb554', 0.94, 0, false);
  emit(woodGeos, '#7d5636', 0.9, 0.02, true);
  emit(metalGeos, '#3b444f', 0.55, 0.45, true);
  emit(waterGeos, '#49bce3', 0.18, 0.2, false);
  emit(goldGeos, '#f2be49', 0.32, 0.65, true);
  emit(copperGeos, '#4c8e82', 0.72, 0.22, true);
  emit(glowGeos, '#fff2bd', 0.25, 0.1, false, '#ffd56e', 1.15);
  emit(greenSignalGeos, '#5ee37d', 0.3, 0, false, '#35cf5c', 1.2);
  emit(redSignalGeos, '#ff6859', 0.3, 0, false, '#eb3f30', 1.2);

  const poleMat = new THREE.MeshStandardMaterial({
    color: '#46505c',
    roughness: 0.55,
    metalness: 0.45,
    flatShading: true,
  });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: '#fff4c7',
    emissive: '#ffd56e',
    emissiveIntensity: 1.1,
    roughness: 0.25,
    flatShading: true,
  });
  const poleMesh = buildInstancedMesh(
    new THREE.CylinderGeometry(0.08, 0.12, 4.7, 6),
    poleMat,
    lampPoles,
    undefined,
    true,
    false,
  );
  const headMesh = buildInstancedMesh(
    new THREE.BoxGeometry(0.55, 0.16, 0.36),
    bulbMat,
    lampHeads,
    undefined,
    false,
    false,
  );
  if (poleMesh) parent.add(poleMesh);
  if (headMesh) parent.add(headMesh);

  return {
    colliders,
    treePlacements,
    update(_elapsed, _reducedMotion) {
      // Park gazebo and civic landmarks are static; kept for region update symmetry
    },
  };
}
