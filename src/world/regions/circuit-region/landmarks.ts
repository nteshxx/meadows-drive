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

interface BrandBannerSpec {
  title: string;
  subtitle: string;
  bg: string;
  accent: string;
  fg: string;
}

const TRACK_BANNER_SPECS: readonly BrandBannerSpec[] = [
  {
    title: 'MEADOWS DRIVE',
    subtitle: 'OFFICIAL ALPINE SERIES',
    bg: '#152c4e',
    accent: '#f5b942',
    fg: '#ffffff',
  },
  {
    title: 'SKYLINE CIRCUIT',
    subtitle: 'GRAND PRIX MOTORSPORT',
    bg: '#a31c24',
    accent: '#ffffff',
    fg: '#ffffff',
  },
  {
    title: 'PINECREST FUEL',
    subtitle: 'HIGH OCTANE PERFORMANCE',
    bg: '#1c4d2e',
    accent: '#f5d142',
    fg: '#ffffff',
  },
  {
    title: 'FROST PEAK TIRES',
    subtitle: 'ALL-SEASON TRACK GRIP',
    bg: '#1e3a5f',
    accent: '#7dd3fc',
    fg: '#ffffff',
  },
  {
    title: 'CANYON TURBO',
    subtitle: 'FORGED DRIVETRAIN',
    bg: '#7c2d12',
    accent: '#fbbf24',
    fg: '#ffffff',
  },
  {
    title: 'MEADOWS DRIVE',
    subtitle: 'ENDORSED RACEWAY',
    bg: '#1b242c',
    accent: '#38bdf8',
    fg: '#f8fafc',
  },
];

function makeBrandBannerTexture(spec: BrandBannerSpec): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = spec.bg;
    ctx.fillRect(0, 0, 512, 96);
    ctx.fillStyle = spec.accent;
    ctx.fillRect(0, 0, 512, 8);
    ctx.fillRect(0, 88, 512, 8);
    ctx.fillRect(14, 16, 10, 64);
    ctx.fillRect(488, 16, 10, 64);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = spec.fg;
    ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
    ctx.fillText(spec.title, 256, 39);
    ctx.fillStyle = spec.accent;
    ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
    ctx.fillText(spec.subtitle, 256, 69);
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

function makeCheckeredFlagTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cols = 8;
    const rows = 5;
    const cellW = canvas.width / cols;
    const cellH = canvas.height / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#111827' : '#f8fafc';
        ctx.fillRect(c * cellW, r * cellH, cellW, cellH);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Builds Skyline Circuit start/finish side flag towers, pit garages, race control tower, grandstands, tire barriers, and brake boards. */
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

  // ---- Start/Finish Side Flag Towers with Twin Checkered Racing Flags (overhead sign board removed) ----
  const halfSpan = CIRCUIT_HALF_WIDTH + 1.35;
  const flagMat = new THREE.MeshStandardMaterial({
    map: makeCheckeredFlagTexture(),
    roughness: 0.65,
    side: THREE.DoubleSide,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: '#f5b942',
    roughness: 0.35,
    metalness: 0.6,
    flatShading: true,
  });
  const flagGeo = new THREE.PlaneGeometry(2.3, 1.35, 8, 4);
  const flagPos = flagGeo.attributes.position;
  if (flagPos) {
    for (let i = 0; i < flagPos.count; i++) {
      const fx = flagPos.getX(i);
      const u = (fx + 1.15) / 2.3;
      flagPos.setZ(i, Math.sin(u * Math.PI * 2.2) * 0.14 * u);
    }
    flagPos.needsUpdate = true;
    flagGeo.computeVertexNormals();
  }

  for (const side of [-1, 1] as const) {
    const postGroup = new THREE.Group();
    postGroup.position.set(sx, ROAD_BASE_Y, sz + side * halfSpan);

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.55, 0.95), wallMat);
    plinth.position.set(0, 0.275, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    postGroup.add(plinth);

    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 5.8, 8), steelMat);
    pylon.position.set(0, 3.15, 0);
    pylon.castShadow = true;
    postGroup.add(pylon);

    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), goldMat);
    finial.position.set(0, 6.2, 0);
    postGroup.add(finial);

    // Twin crossed checkered flags mounted on each side pylon
    for (const dir of [-1, 1] as const) {
      const armPivot = new THREE.Group();
      armPivot.position.set(0, 5.2, 0);
      armPivot.rotation.set(dir * 0.36, dir * 0.28, -0.35);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 2.75, 6), steelMat);
      pole.position.set(0, 1.2, 0);
      pole.castShadow = true;
      armPivot.add(pole);

      const flag = new THREE.Mesh(flagGeo, flagMat);
      flag.position.set(1.12, 1.88, 0);
      flag.castShadow = true;
      armPivot.add(flag);

      postGroup.add(armPivot);
    }

    group.add(postGroup);
    colliders.push({ x: sx, z: sz + side * halfSpan, radius: 0.65 });
  }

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

  // ---- Outer T7-T8 Trackside Concrete Safety Wall + Meadows Drive Endorsement & Sponsor Banners ----
  const wallStartIdx = 233;
  const wallEndIdx = 256;
  const wallOffset = CIRCUIT_HALF_WIDTH + 1.35;
  const barrierWalls: THREE.BufferGeometry[] = [];
  const barrierCaps: THREE.BufferGeometry[] = [];
  const bannerPosts: THREE.BufferGeometry[] = [];
  const bannerBackings: THREE.BufferGeometry[] = [];

  for (let i = wallStartIdx; i < wallEndIdx; i++) {
    const a = CIRCUIT_LOOP_SAMPLES[i];
    const b = CIRCUIT_LOOP_SAMPLES[i + 1];
    if (!a || !b) continue;
    const ax = a.x + -a.tz * wallOffset;
    const az = a.z + a.tx * wallOffset;
    const bx = b.x + -b.tz * wallOffset;
    const bz = b.z + b.tx * wallOffset;
    const ay = getTerrainHeight(ax, az);
    const by = getTerrainHeight(bx, bz);
    const dx = bx - ax;
    const dz = bz - az;
    const horizLen = Math.hypot(dx, dz);
    if (horizLen < 0.05) continue;
    const yaw = Math.atan2(dx, dz);
    const pitch = -Math.atan2(by - ay, horizLen);
    const len3D = Math.hypot(horizLen, by - ay);
    const midY = (ay + by) * 0.5;
    const baseMat = new THREE.Matrix4()
      .makeTranslation((ax + bx) * 0.5, midY, (az + bz) * 0.5)
      .multiply(new THREE.Matrix4().makeRotationY(yaw))
      .multiply(new THREE.Matrix4().makeRotationX(pitch));

    pushTransformedGeometry(
      barrierWalls,
      new THREE.BoxGeometry(0.55, 1.15, len3D + 0.14).translate(0, 0.42, 0),
      baseMat,
    );
    pushTransformedGeometry(
      barrierCaps,
      new THREE.BoxGeometry(0.62, 0.12, len3D + 0.14).translate(0, 1.02, 0),
      baseMat,
    );
    wallColliders.push({
      ax,
      ay,
      az,
      bx,
      by,
      bz,
      halfThickness: 0.34,
      minYOffset: -0.2,
      maxYOffset: 2.0,
    });
  }

  const bannerMaterials = TRACK_BANNER_SPECS.map(
    (spec) =>
      new THREE.MeshStandardMaterial({ map: makeBrandBannerTexture(spec), roughness: 0.55 }),
  );
  const bannerPlaneGeo = new THREE.PlaneGeometry(6.1, 0.86);
  const bannerIndices = [234, 237, 240, 244, 247, 251, 254];
  for (let idx = 0; idx < bannerIndices.length; idx++) {
    const sIdx = bannerIndices[idx];
    const s = sIdx !== undefined ? CIRCUIT_LOOP_SAMPLES[sIdx] : undefined;
    const sNext = sIdx !== undefined ? CIRCUIT_LOOP_SAMPLES[sIdx + 1] : undefined;
    if (!s || !sNext) continue;
    const bx = s.x + -s.tz * wallOffset;
    const bz = s.z + s.tx * wallOffset;
    const by = getTerrainHeight(bx, bz);
    const yaw = Math.atan2(sNext.x - s.x, sNext.z - s.z);
    const mat = new THREE.Matrix4()
      .makeTranslation(bx, by, bz)
      .multiply(new THREE.Matrix4().makeRotationY(yaw));

    pushTransformedGeometry(
      bannerBackings,
      new THREE.BoxGeometry(0.14, 0.92, 6.24).translate(0, 1.54, 0),
      mat,
    );
    for (const pz of [-2.4, 2.4]) {
      pushTransformedGeometry(
        bannerPosts,
        new THREE.BoxGeometry(0.14, 0.96, 0.14).translate(0, 1.48, pz),
        mat,
      );
    }

    const bannerMat = bannerMaterials[idx % bannerMaterials.length];
    if (!bannerMat) continue;
    for (const faceSign of [-1, 1] as const) {
      const decal = new THREE.Mesh(bannerPlaneGeo, bannerMat);
      const nx = Math.cos(yaw) * faceSign * 0.075;
      const nz = -Math.sin(yaw) * faceSign * 0.075;
      decal.position.set(bx + nx, by + 1.54, bz + nz);
      decal.rotation.y = yaw + (faceSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      group.add(decal);
    }
  }

  addMergedMesh(group, barrierWalls, wallMat, true, true);
  addMergedMesh(group, barrierCaps, redMat, false, true);
  addMergedMesh(group, bannerBackings, darkMat, true, true);
  addMergedMesh(group, bannerPosts, steelMat, true, true);

  scene.add(group);
  return {
    colliders,
    wallColliders,
  };
}
