import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import {
  CIRCUIT_GRAVEL_TRAPS,
  CIRCUIT_HALF_WIDTH,
  CIRCUIT_LOOP_SAMPLES,
  CIRCUIT_START_LINE,
  getTerrainHeight,
  ROAD_BASE_Y,
} from '../../terrainMath';

interface CircuitLandmarksRig {
  colliders: CircleCollider[];
  wallColliders: WallCollider[];
  update: (carX: number, carZ: number, nightStrength: number) => void;
}

function makeTrackSignTexture(
  title: string,
  subtitle?: string,
  bg = '#141e26',
  accent = '#f5b942',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, canvas.width, 18);
    ctx.fillRect(0, canvas.height - 18, canvas.width, 18);
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 92px system-ui, -apple-system, sans-serif';
    ctx.fillText(title, canvas.width * 0.5, subtitle ? 102 : 132);
    if (subtitle) {
      ctx.fillStyle = accent;
      ctx.font = 'bold 42px system-ui, -apple-system, sans-serif';
      ctx.fillText(subtitle, canvas.width * 0.5, 184);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeBrakeBoardTexture(meters: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 118, 118);
    ctx.fillStyle = '#111827';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 54px system-ui, -apple-system, sans-serif';
    ctx.fillText(meters, 64, 66);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGrandstand(
  x: number,
  z: number,
  yaw: number,
  seatColors: readonly string[],
): { group: THREE.Group; collider: CircleCollider } {
  const stand = new THREE.Group();
  stand.position.set(x, ROAD_BASE_Y, z);
  stand.rotation.y = yaw;

  const concreteMat = new THREE.MeshStandardMaterial({
    color: '#9aa3ad',
    roughness: 0.9,
    flatShading: true,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: '#dce3ea',
    roughness: 0.72,
    metalness: 0.15,
    flatShading: true,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#34404d',
    roughness: 0.55,
    metalness: 0.45,
    flatShading: true,
  });

  const base = new THREE.Mesh(new THREE.BoxGeometry(22, 1.4, 8.5), concreteMat);
  base.position.set(0, 0.7, 0);
  base.castShadow = true;
  base.receiveShadow = true;
  stand.add(base);

  for (let row = 0; row < 4; row++) {
    const tierMat = new THREE.MeshStandardMaterial({
      color: seatColors[row % seatColors.length] ?? '#d9534f',
      roughness: 0.8,
      flatShading: true,
    });
    const tier = new THREE.Mesh(new THREE.BoxGeometry(21.2, 0.72, 1.75), tierMat);
    tier.position.set(0, 1.72 + row * 0.78, -2.5 + row * 1.65);
    tier.castShadow = true;
    tier.receiveShadow = true;
    stand.add(tier);
  }

  for (const px of [-9.5, 0, 9.5]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.42, 6.2, 0.42), steelMat);
    post.position.set(px, 3.1, 3.6);
    post.castShadow = true;
    stand.add(post);
  }

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(22.6, 0.32, 9.4), roofMat);
  canopy.position.set(0, 6.3, 0.4);
  canopy.rotation.x = -0.14;
  canopy.castShadow = true;
  stand.add(canopy);

  return { group: stand, collider: { x, z, radius: 7.5 } };
}

/** Builds Skyline Circuit start/finish gantry, pit garages, race control tower, grandstands, tire barriers, brake boards, and floodlights. */
export function createCircuitLandmarks(scene: THREE.Scene): CircuitLandmarksRig {
  const group = new THREE.Group();
  group.name = 'CircuitLandmarks';
  const colliders: CircleCollider[] = [];
  const wallColliders: WallCollider[] = [];

  const sx = CIRCUIT_START_LINE.x;
  const sz = CIRCUIT_START_LINE.z;

  const steelMat = new THREE.MeshStandardMaterial({
    color: '#34404d',
    roughness: 0.55,
    metalness: 0.45,
    flatShading: true,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: '#f4f5f7',
    roughness: 0.8,
    flatShading: true,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: '#1b242c',
    roughness: 0.85,
    flatShading: true,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    color: '#cfd6de',
    roughness: 0.85,
    flatShading: true,
  });
  const redMat = new THREE.MeshStandardMaterial({
    color: '#d93829',
    roughness: 0.78,
    flatShading: true,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: '#fff6d6',
    emissive: '#ffdf88',
    emissiveIntensity: 0.15,
    roughness: 0.35,
    flatShading: true,
  });
  const pitStripMat = new THREE.MeshStandardMaterial({
    color: '#fff4d4',
    emissive: '#ffd573',
    emissiveIntensity: 0.12,
    roughness: 0.35,
  });

  // ---- Checkered Start/Finish Line & 8 Staggered Starting Grid Boxes ----
  const whiteTiles: THREE.BufferGeometry[] = [];
  const blackTiles: THREE.BufferGeometry[] = [];
  const tileSize = 1.08;
  const rows = 2;
  const cols = 12;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const target = (r + c) % 2 === 0 ? whiteTiles : blackTiles;
      const gx = sx - tileSize * 0.5 + r * tileSize;
      const gz = sz - cols * tileSize * 0.5 + (c + 0.5) * tileSize;
      pushTransformedGeometry(
        target,
        new THREE.BoxGeometry(tileSize, 0.03, tileSize),
        new THREE.Matrix4().makeTranslation(gx, ROAD_BASE_Y + 0.024, gz),
      );
    }
  }
  for (let slot = 0; slot < 8; slot++) {
    const gx = sx - 8 - slot * 5.8;
    const gz = sz + (slot % 2 === 0 ? -2.4 : 2.4);
    pushTransformedGeometry(
      whiteTiles,
      new THREE.BoxGeometry(2.2, 0.02, 0.16),
      new THREE.Matrix4().makeTranslation(gx, ROAD_BASE_Y + 0.022, gz - 1.15),
    );
    pushTransformedGeometry(
      whiteTiles,
      new THREE.BoxGeometry(2.2, 0.02, 0.16),
      new THREE.Matrix4().makeTranslation(gx, ROAD_BASE_Y + 0.022, gz + 1.15),
    );
    pushTransformedGeometry(
      whiteTiles,
      new THREE.BoxGeometry(0.18, 0.02, 2.46),
      new THREE.Matrix4().makeTranslation(gx + 1.05, ROAD_BASE_Y + 0.022, gz),
    );
  }
  addMergedMesh(group, whiteTiles, whiteMat, false);
  addMergedMesh(group, blackTiles, darkMat, false);

  // ---- Start/Finish Overhead Gantry with 5 Starting Lights ----
  const gantry = new THREE.Group();
  gantry.position.set(sx, ROAD_BASE_Y, sz);
  const halfSpan = CIRCUIT_HALF_WIDTH + 1.35;
  for (const side of [-1, 1] as const) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.65, 6.2, 0.65), steelMat);
    tower.position.set(0, 3.1, side * halfSpan);
    tower.castShadow = true;
    gantry.add(tower);
    colliders.push({ x: sx, z: sz + side * halfSpan, radius: 0.55 });
  }
  const spanLen = halfSpan * 2 + 0.65;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.35, spanLen), steelMat);
  beam.position.set(0, 5.75, 0);
  beam.castShadow = true;
  gantry.add(beam);

  const gantryTex = makeTrackSignTexture('SKYLINE CIRCUIT', 'START / FINISH');
  const signMat = new THREE.MeshStandardMaterial({
    map: gantryTex,
    emissive: '#ffffff',
    emissiveMap: gantryTex,
    emissiveIntensity: 0.15,
    roughness: 0.45,
    metalness: 0.08,
  });
  for (const faceX of [-0.46, 0.46]) {
    const board = new THREE.Mesh(new THREE.PlaneGeometry(spanLen - 1.6, 1.15), signMat);
    board.position.set(faceX, 5.75, 0);
    board.rotation.y = faceX < 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
    gantry.add(board);
  }

  const redLightMat = new THREE.MeshStandardMaterial({
    color: '#ff3b30',
    emissive: '#ff2d20',
    emissiveIntensity: 1.5,
    roughness: 0.25,
  });
  for (let i = 0; i < 5; i++) {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.52, 0.42), darkMat);
    pod.position.set(-0.22, 4.92, -2.4 + i * 1.2);
    gantry.add(pod);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), redLightMat);
    lamp.position.set(-0.38, 4.92, -2.4 + i * 1.2);
    gantry.add(lamp);
  }
  group.add(gantry);

  // ---- Pit Wall Barrier between Main Straight (z=-118) and South Pit Lane (z=-104) ----
  const pitWall = new THREE.Mesh(new THREE.BoxGeometry(84, 1.05, 0.55), wallMat);
  pitWall.position.set(248, ROAD_BASE_Y + 0.52, -110.2);
  pitWall.castShadow = true;
  pitWall.receiveShadow = true;
  group.add(pitWall);
  wallColliders.push({
    ax: 206,
    ay: ROAD_BASE_Y,
    az: -110.2,
    bx: 290,
    by: ROAD_BASE_Y,
    bz: -110.2,
    halfThickness: 0.35,
  });

  // ---- South Pit Garages + Refined Race Control Tower (cleanly south of Pit Lane at z = -94.5) ----
  const garageZ = -94.5;
  const garageComplex = new THREE.Group();
  garageComplex.position.set(252, ROAD_BASE_Y, garageZ);

  const buildingBody = new THREE.Mesh(new THREE.BoxGeometry(52, 4.4, 7.2), wallMat);
  buildingBody.position.set(0, 2.2, 0);
  buildingBody.castShadow = true;
  buildingBody.receiveShadow = true;
  garageComplex.add(buildingBody);

  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(53.4, 0.45, 8.8), darkMat);
  roofCap.position.set(0, 4.55, -0.4);
  roofCap.castShadow = true;
  garageComplex.add(roofCap);

  const pitCanopyLight = new THREE.Mesh(new THREE.BoxGeometry(50, 0.14, 0.35), pitStripMat);
  pitCanopyLight.position.set(0, 4.28, -4.15);
  garageComplex.add(pitCanopyLight);

  const bayColors = ['#d9483b', '#3b82b8', '#e69d38', '#48a856', '#d9483b', '#3b82b8'];
  for (let b = 0; b < 6; b++) {
    const bx = -20 + b * 8;
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 2.8, 0.25),
      new THREE.MeshStandardMaterial({
        color: bayColors[b] ?? '#3b82b8',
        roughness: 0.72,
        flatShading: true,
      }),
    );
    door.position.set(bx, 1.4, -3.55);
    garageComplex.add(door);
  }

  // Race Control 2-story glass observation tower on west end of pit garages
  const towerX = -30.5;
  const towerLower = new THREE.Mesh(new THREE.BoxGeometry(7.0, 5.0, 6.0), wallMat);
  towerLower.position.set(towerX, 2.5, 0.2);
  towerLower.castShadow = true;
  towerLower.receiveShadow = true;
  garageComplex.add(towerLower);

  const towerCore = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.1, 4.4), darkMat);
  towerCore.position.set(towerX, 6.0, 0.2);
  garageComplex.add(towerCore);

  const towerGlassMat = new THREE.MeshStandardMaterial({
    color: '#235c7c',
    emissive: '#1e4e6e',
    emissiveIntensity: 0.45,
    roughness: 0.18,
    metalness: 0.6,
  });
  const towerGlass = new THREE.Mesh(new THREE.BoxGeometry(6.7, 1.85, 5.7), towerGlassMat);
  towerGlass.position.set(towerX, 6.0, 0.2);
  garageComplex.add(towerGlass);

  for (const cx of [-3.35, 3.35]) {
    for (const cz of [-2.85, 2.85]) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.2, 0.32), steelMat);
      mullion.position.set(towerX + cx, 6.0, 0.2 + cz);
      garageComplex.add(mullion);
    }
  }

  const towerRoof = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.42, 6.8), darkMat);
  towerRoof.position.set(towerX, 7.25, 0.2);
  towerRoof.castShadow = true;
  garageComplex.add(towerRoof);

  const antennaMast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, 2.2, 6), steelMat);
  antennaMast.position.set(towerX + 1.8, 8.5, 1.2);
  garageComplex.add(antennaMast);

  group.add(garageComplex);

  wallColliders.push({
    ax: 218,
    ay: ROAD_BASE_Y,
    az: garageZ,
    bx: 278,
    by: ROAD_BASE_Y,
    bz: garageZ,
    halfThickness: 3.8,
  });

  // ---- Grandstands (South-East beside Pit Lane + North Infield facing Start/Finish) ----
  const southStand = makeGrandstand(294, garageZ, Math.PI, [
    '#d9483b',
    '#f5b942',
    '#3b82b8',
    '#e5e7eb',
  ]);
  const northStand = makeGrandstand(258, -132.5, 0, ['#3b82b8', '#e5e7eb', '#d9483b', '#f5b942']);
  group.add(southStand.group, northStand.group);
  colliders.push(southStand.collider, northStand.collider);

  // ---- Red/White Tire Barrier Stacks along the far outer rim of the gravel traps ----
  const trapArcs: readonly [number, number, number, number][] = [
    [-1.2, -0.7, 0.75, 11], // T1 Hairpin
    [-0.8, -2.25, -0.88, 11], // T5 Carousel
    [-1.0, 2.35, 3.85, 8], // T6-T7 Chicane
  ];
  const redTires: THREE.BufferGeometry[] = [];
  const whiteTires: THREE.BufferGeometry[] = [];
  for (let tIdx = 0; tIdx < CIRCUIT_GRAVEL_TRAPS.length; tIdx++) {
    const trap = CIRCUIT_GRAVEL_TRAPS[tIdx];
    const arc = trapArcs[tIdx];
    if (!trap || !arc) continue;
    const [rOffset, a0, a1, count] = arc;
    const r = trap.radius + rOffset;
    for (let i = 0; i < count; i++) {
      const u = i / Math.max(1, count - 1);
      const ang = a0 + (a1 - a0) * u;
      const tx = trap.x + Math.cos(ang) * r;
      const tz = trap.z + Math.sin(ang) * r;
      const ty = getTerrainHeight(tx, tz);
      const target = i % 2 === 0 ? redTires : whiteTires;
      pushTransformedGeometry(
        target,
        new THREE.CylinderGeometry(0.65, 0.65, 1.15, 8),
        new THREE.Matrix4().makeTranslation(tx, ty + 0.56, tz),
      );
      colliders.push({ x: tx, z: tz, radius: 0.72 });
    }
  }
  addMergedMesh(group, redTires, redMat, false);
  addMergedMesh(group, whiteTires, whiteMat, false);

  // ---- Brake Marker Boards (150 / 100 / 50) placed cleanly 2.7m outside the track edge ----
  const placeBoardAtSample = (sampleIdx: number, side: -1 | 1, label: string) => {
    const s = CIRCUIT_LOOP_SAMPLES[sampleIdx];
    if (!s) return;
    const offset = side * (CIRCUIT_HALF_WIDTH + 2.7);
    const bx = s.x + -s.tz * offset;
    const bz = s.z + s.tx * offset;
    const by = getTerrainHeight(bx, bz);
    const boardGroup = new THREE.Group();
    boardGroup.position.set(bx, by, bz);
    boardGroup.rotation.y = Math.atan2(-s.tx, -s.tz);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.75, 6), steelMat);
    post.position.set(0, 0.875, -0.1);
    boardGroup.add(post);

    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.95, 0.12),
      new THREE.MeshStandardMaterial({ map: makeBrakeBoardTexture(label), roughness: 0.5 }),
    );
    panel.position.set(0, 1.65, 0);
    boardGroup.add(panel);
    group.add(boardGroup);
  };

  placeBoardAtSample(34, -1, '150');
  placeBoardAtSample(40, -1, '100');
  placeBoardAtSample(46, -1, '50');
  placeBoardAtSample(210, 1, '100');
  placeBoardAtSample(218, 1, '50');

  // ---- Trackside Floodlight Towers + Pooled Night Lights (avoids shader recompiles & excess PointLights) ----
  const floodSpots: readonly [number, number, number][] = [
    [232, -128.5, 0],
    [292, -128.5, 0],
    [354, -124, -Math.PI * 0.25],
    [370, -162, -Math.PI * 0.5],
    [348, -226, -Math.PI * 0.55],
    [326, -284, -Math.PI * 0.75],
    [248, -327, Math.PI],
    [192, -304, Math.PI * 0.75],
    [152, -206, Math.PI * 0.5],
    [154, -146, Math.PI * 0.4],
  ];
  const poleGeos: THREE.BufferGeometry[] = [];
  const headGeos: THREE.BufferGeometry[] = [];

  for (const [fx, fz, fyaw] of floodSpots) {
    const baseY = getTerrainHeight(fx, fz);
    pushTransformedGeometry(
      poleGeos,
      new THREE.CylinderGeometry(0.18, 0.3, 11.5, 6),
      new THREE.Matrix4().makeTranslation(fx, baseY + 5.7, fz),
    );
    const headMat = new THREE.Matrix4().makeRotationY(fyaw).setPosition(fx, baseY + 11.35, fz);
    pushTransformedGeometry(headGeos, new THREE.BoxGeometry(2.6, 0.8, 0.5), headMat);
    colliders.push({ x: fx, z: fz, radius: 0.45 });
  }
  addMergedMesh(group, poleGeos, steelMat, false);
  addMergedMesh(group, headGeos, goldMat, false);

  // Keep all 7 circuit area lights permanently visible (fade intensity only) so the entire track stays lit at night with zero shader recompiles
  const circuitNightLights: THREE.PointLight[] = [];
  const lightZones: readonly [number, number, number, number][] = [
    [255, 11.5, -116, 108], // Main Straight, Start Gantry, Pit Lane & Grandstands
    [356, 11.5, -154, 105], // T1 Hairpin & Gravel Trap
    [334, 11.5, -242, 105], // T2-T3 Esses
    [248, 13.5, -314, 112], // T4-T5 Summit Carousel & Gravel Trap
    [166, 11.5, -206, 105], // T6-T7 Chicane & Back Straight descent
    [166, 11.5, -142, 95], // T8 Final Sweeper & Paddock merge
  ];
  for (const [lx, ly, lz, dist] of lightZones) {
    const lamp = new THREE.PointLight('#fff1d0', 0, dist, 1.2);
    lamp.position.set(lx, ly, lz);
    lamp.castShadow = false;
    group.add(lamp);
    circuitNightLights.push(lamp);
  }

  // Underpass ceiling strip lamps mounted flush to the bridge slab underside + single shared PointLight
  let bridgeDeckSample = CIRCUIT_LOOP_SAMPLES.find((s) => s.isBridge);
  let bestZDiff = Infinity;
  for (const s of CIRCUIT_LOOP_SAMPLES) {
    if (!s.isBridge) continue;
    const diff = Math.abs(s.z - -252);
    if (diff < bestZDiff) {
      bestZDiff = diff;
      bridgeDeckSample = s;
    }
  }
  const bridgeCenterX = bridgeDeckSample?.x ?? 173.2;
  const bridgeDeckY = bridgeDeckSample?.y ?? 4.68;
  // Underside slab is 0.52m thick centered at y - 0.30, so slab bottom sits at y - 0.56
  const slabBottomY = bridgeDeckY - 0.56;

  const underpassHousingGeos: THREE.BufferGeometry[] = [];
  const underpassLanternGeos: THREE.BufferGeometry[] = [];
  for (const offsetX of [-3.4, 3.4]) {
    const ux = bridgeCenterX + offsetX;
    pushTransformedGeometry(
      underpassHousingGeos,
      new THREE.BoxGeometry(1.9, 0.08, 0.56),
      new THREE.Matrix4().makeTranslation(ux, slabBottomY - 0.01, -252),
    );
    pushTransformedGeometry(
      underpassLanternGeos,
      new THREE.BoxGeometry(1.65, 0.08, 0.38),
      new THREE.Matrix4().makeTranslation(ux, slabBottomY - 0.07, -252),
    );
  }
  addMergedMesh(group, underpassHousingGeos, darkMat, false);
  addMergedMesh(group, underpassLanternGeos, pitStripMat, false);

  const underpassLight = new THREE.PointLight('#ffcf7a', 0, 28, 1.45);
  underpassLight.position.set(bridgeCenterX, slabBottomY - 1.15, -252);
  underpassLight.castShadow = false;
  group.add(underpassLight);

  scene.add(group);
  return {
    colliders,
    wallColliders,
    update(carX, carZ, nightStrength) {
      const clampedNight = Math.max(0, Math.min(1, nightStrength));
      goldMat.emissiveIntensity = 0.15 + clampedNight * 2.4;
      pitStripMat.emissiveIntensity = 0.25 + clampedNight * 1.85;
      signMat.emissiveIntensity = 0.15 + clampedNight * 0.95;
      towerGlassMat.emissiveIntensity = 0.25 + clampedNight * 0.85;

      const nearCircuit = carX > 90 && carZ < -30;
      const stadiumIntensity = nearCircuit && clampedNight > 0.01 ? 74 * clampedNight : 0;
      for (const lamp of circuitNightLights) {
        lamp.intensity = stadiumIntensity;
      }

      const underpassDistSq = (carX - bridgeCenterX) ** 2 + (carZ + 252) ** 2;
      underpassLight.intensity = underpassDistSq < 70 * 70 ? 6 + 12 * clampedNight : 0;
    },
  };
}
