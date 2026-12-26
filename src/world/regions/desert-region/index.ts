import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import { getDesertFriezeTexture, getMasonryDetailTexture } from '../../shared/detailTextures';
import {
  buildInstancedMesh,
  buildPalmTrees,
  type PropPlacement,
} from '../../shared/foliageFactory';
import {
  addMergedMesh,
  mergeAndDisposeGeometries,
  pushTransformedGeometry,
} from '../../shared/geometryMerge';
import {
  addGuardrailAlongSamples,
  buildInstancedDashes,
  buildSandbarChannelMarkers,
  collectDashedLineMatrices,
  conformBranchRibbonToParents,
  createCurbGeometry,
  createRibbonGeometry,
  createSandbarGeometry,
  isCurbInsideRoad,
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  createSeededRandom,
  DESERT_ENTRY_SAMPLES,
  DESERT_LANDMARKS,
  DESERT_PIER_ROAD_SAMPLES,
  DESERT_PIER_TURNAROUND,
  DESERT_PYRAMID_LINK_SAMPLES,
  DESERT_ROUNDABOUT,
  DESERT_ROUNDABOUT_SAMPLES,
  getDesertBlend,
  getRoadProximity,
  getTerrainHeight,
  LAKESHORE_SOUTH_BOULEVARD_SAMPLES,
  PLAYABLE_RADIUS,
  PYRAMID_RAMP_SAMPLES,
  PYRAMID_TURNAROUND,
  ROAD_BASE_Y,
  ROAD_HALF_WIDTH,
  SEA_BRIDGE_SAMPLES,
  WATER_LEVEL,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';

const dirtRoadColor = '#c9a265';

/** Stepped Great Limestone Pyramid with golden pyramidion, twin entrance obelisks, and drivable west terrace ramp. */
function buildPyramid(
  group: THREE.Group,
  colliders: CircleCollider[],
  wallColliders: WallCollider[],
): void {
  const { pyramid } = DESERT_LANDMARKS;
  const half = pyramid.halfBase;
  const steps = 10;
  const stepH = pyramid.height / steps;
  const basePos = pyramid.baseY;
  const PX = pyramid.x;
  const PZ = pyramid.z;

  const stoneA: THREE.BufferGeometry[] = [];
  const stoneB: THREE.BufferGeometry[] = [];
  const trimGeos: THREE.BufferGeometry[] = [];
  const goldGeos: THREE.BufferGeometry[] = [];

  // Broad sunken stepped plinth so desert dune slopes never leave floating corners
  pushTransformedGeometry(
    stoneB,
    new THREE.BoxGeometry(half * 2 + 3.2, 2.6, half * 2 + 3.2),
    new THREE.Matrix4().makeTranslation(PX, basePos - 0.8, PZ),
  );

  // 10 crisp axis-aligned square limestone tiers
  for (let i = 0; i < steps; i++) {
    const t = 1 - i / steps;
    const w = half * 2 * t;
    const yCenter = basePos + (i + 0.5) * stepH;
    const target = i % 2 === 0 ? stoneA : stoneB;
    pushTransformedGeometry(
      target,
      new THREE.BoxGeometry(w, stepH + 0.04, w),
      new THREE.Matrix4().makeTranslation(PX, yCenter, PZ),
    );
  }

  // Gleaming golden electrum pyramidion apex aligned square with the tiers
  const apexBaseY = basePos + pyramid.height;
  const apexW = (half * 2) / steps;
  const apexH = stepH * 1.65;
  pushTransformedGeometry(
    goldGeos,
    new THREE.ConeGeometry(apexW * Math.SQRT2 * 0.5, apexH, 4).rotateY(Math.PI / 4),
    new THREE.Matrix4().makeTranslation(PX, apexBaseY + apexH * 0.5, PZ),
  );

  // Ceremonial west entrance portal + twin flanking obelisks at the ramp base
  const entranceX = PX - half - 0.6;
  const portalX = PX - 17.5;
  for (const side of [-1, 1] as const) {
    pushTransformedGeometry(
      stoneB,
      new THREE.BoxGeometry(3.0, 7.6, 2.4),
      new THREE.Matrix4().makeTranslation(portalX, basePos + 4.8, PZ + side * 4.8),
    );
    const obX = PX - 50;
    const obZ = PZ + side * 5.4;
    const obY = getTerrainHeight(obX, obZ);
    pushTransformedGeometry(
      stoneB,
      new THREE.BoxGeometry(1.7, 0.85, 1.7),
      new THREE.Matrix4().makeTranslation(obX, obY + 0.35, obZ),
    );
    pushTransformedGeometry(
      trimGeos,
      new THREE.CylinderGeometry(0.45, 0.75, 5.2, 4).rotateY(Math.PI / 4),
      new THREE.Matrix4().makeTranslation(obX, obY + 2.8, obZ),
    );
    pushTransformedGeometry(
      goldGeos,
      new THREE.ConeGeometry(0.62, 1.1, 4).rotateY(Math.PI / 4),
      new THREE.Matrix4().makeTranslation(obX, obY + 5.95, obZ),
    );
    colliders.push({ x: obX, z: obZ, radius: 1.05, minY: obY - 1, maxY: obY + 7 });
  }
  // Portal lintel spanning high above the drivable terrace
  pushTransformedGeometry(
    trimGeos,
    new THREE.BoxGeometry(2.8, 1.45, 12.2),
    new THREE.Matrix4().makeTranslation(portalX, basePos + 9.0, PZ),
  );
  // Sanctuary carved relief mural backdrop facing drivers ascending the west ramp
  pushTransformedGeometry(
    trimGeos,
    new THREE.BoxGeometry(0.45, 4.9, 8.6),
    new THREE.Matrix4().makeTranslation(portalX - 1.35, basePos + 6.9, PZ),
  );
  {
    const friezeMat = new THREE.MeshStandardMaterial({
      map: getDesertFriezeTexture(),
      roughness: 0.78,
      metalness: 0.04,
      flatShading: true,
    });
    const friezeMesh = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 4.6), friezeMat);
    friezeMesh.position.set(portalX - 1.6, basePos + 6.9, PZ);
    friezeMesh.rotation.y = -Math.PI * 0.5;
    group.add(friezeMesh);
  }

  // Drivable Sandstone Summit Overlook Rotunda Deck & Masonry Plinth at PYRAMID_TURNAROUND
  {
    const { x: tx, y: ty, z: tz, radius: tr } = PYRAMID_TURNAROUND;
    pushTransformedGeometry(
      stoneB,
      new THREE.CylinderGeometry(tr + 0.55, tr + 0.95, 1.7, 24),
      new THREE.Matrix4().makeTranslation(tx, ty - 0.85, tz),
    );
    const deckMesh = new THREE.Mesh(
      new THREE.CircleGeometry(tr + 0.25, 28).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: '#cfb070',
        roughness: 0.9,
        flatShading: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    deckMesh.position.set(tx, ty + 0.022, tz);
    deckMesh.receiveShadow = true;
    group.add(deckMesh);

    const ringInlay = new THREE.Mesh(
      new THREE.RingGeometry(tr - 1.25, tr - 0.85, 28).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#e6c260', roughness: 0.65, flatShading: true }),
    );
    ringInlay.position.set(tx, ty + 0.032, tz);
    group.add(ringInlay);

    // Curved parapet balustrade & golden torch sconces along non-ramp perimeter (-140deg .. +140deg)
    const brazierGeos: THREE.BufferGeometry[] = [];
    const parapetSegments = 9;
    const startAng = -Math.PI * 0.76;
    const endAng = Math.PI * 0.76;
    const railR = tr + 0.55;
    for (let s = 0; s < parapetSegments; s++) {
      const a0 = startAng + ((endAng - startAng) * s) / parapetSegments;
      const a1 = startAng + ((endAng - startAng) * (s + 1)) / parapetSegments;
      const ax = tx + Math.cos(a0) * railR;
      const az = tz + Math.sin(a0) * railR;
      const bx = tx + Math.cos(a1) * railR;
      const bz = tz + Math.sin(a1) * railR;
      const segLen = Math.hypot(bx - ax, bz - az);
      const midA = (a0 + a1) * 0.5;
      pushTransformedGeometry(
        trimGeos,
        new THREE.BoxGeometry(0.45, 0.88, segLen + 0.14),
        new THREE.Matrix4()
          .makeTranslation((ax + bx) * 0.5, ty + 0.44, (az + bz) * 0.5)
          .multiply(new THREE.Matrix4().makeRotationY(-midA)),
      );
      wallColliders.push({
        ax,
        ay: ty,
        az,
        bx,
        by: ty,
        bz,
        halfThickness: 0.28,
        minYOffset: -0.2,
        maxYOffset: 1.6,
      });
      if (s % 2 === 0 || s === parapetSegments - 1) {
        const px = tx + Math.cos(a0) * railR;
        const pz = tz + Math.sin(a0) * railR;
        pushTransformedGeometry(
          stoneA,
          new THREE.BoxGeometry(0.66, 1.35, 0.66),
          new THREE.Matrix4().makeTranslation(px, ty + 0.68, pz),
        );
        pushTransformedGeometry(
          goldGeos,
          new THREE.CylinderGeometry(0.28, 0.16, 0.34, 6),
          new THREE.Matrix4().makeTranslation(px, ty + 1.52, pz),
        );
        pushTransformedGeometry(
          brazierGeos,
          new THREE.OctahedronGeometry(0.22, 0),
          new THREE.Matrix4().makeTranslation(px, ty + 1.78, pz),
        );
      }
    }
    const lastAng = endAng;
    const lpx = tx + Math.cos(lastAng) * railR;
    const lpz = tz + Math.sin(lastAng) * railR;
    pushTransformedGeometry(
      stoneA,
      new THREE.BoxGeometry(0.66, 1.35, 0.66),
      new THREE.Matrix4().makeTranslation(lpx, ty + 0.68, lpz),
    );
    pushTransformedGeometry(
      goldGeos,
      new THREE.CylinderGeometry(0.28, 0.16, 0.34, 6),
      new THREE.Matrix4().makeTranslation(lpx, ty + 1.52, lpz),
    );
    pushTransformedGeometry(
      brazierGeos,
      new THREE.OctahedronGeometry(0.22, 0),
      new THREE.Matrix4().makeTranslation(lpx, ty + 1.78, lpz),
    );
    addMergedMesh(
      group,
      brazierGeos,
      new THREE.MeshStandardMaterial({
        color: '#ffe082',
        emissive: '#ffaa33',
        emissiveIntensity: 1.55,
        roughness: 0.25,
        flatShading: true,
      }),
      false,
      false,
    );
  }

  // Solid sandstone under-slab beneath the drivable west terrace & ramp
  const terraceSamples = PYRAMID_RAMP_SAMPLES;
  for (let i = 0; i < terraceSamples.length - 1; i++) {
    const a = terraceSamples[i];
    const b = terraceSamples[i + 1];
    if (!a || !b) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const tilt = Math.atan2(b.y - a.y, b.x - a.x);
    pushTransformedGeometry(
      stoneB,
      new THREE.BoxGeometry(len + 0.2, 1.4, 7.2),
      new THREE.Matrix4()
        .makeTranslation((a.x + b.x) * 0.5, (a.y + b.y) * 0.5 - 0.72, PZ)
        .multiply(new THREE.Matrix4().makeRotationZ(tilt)),
    );
  }
  // Drivable ramp road surface + desert approach link + safety stone curb rails along the elevated ramp
  const pyramidApproachTrimmed = trimBranchSamples(
    DESERT_PYRAMID_LINK_SAMPLES,
    3.4,
    LAKESHORE_SOUTH_BOULEVARD_SAMPLES,
    undefined,
  );
  const pyramidApproachGeo = conformBranchRibbonToParents(
    createRibbonGeometry(pyramidApproachTrimmed, false, -3.4, 3.4, 0.024, 3),
    [
      {
        samples: LAKESHORE_SOUTH_BOULEVARD_SAMPLES,
        closed: false,
        halfWidth: ROAD_HALF_WIDTH,
        yOffset: 0.026,
      },
      {
        samples: terraceSamples,
        closed: false,
        halfWidth: 3.4,
        yOffset: 0.02,
      },
    ],
    2.4,
  );
  const pyramidApproachMesh = new THREE.Mesh(
    pyramidApproachGeo,
    new THREE.MeshStandardMaterial({
      color: '#cfb070',
      roughness: 0.9,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  pyramidApproachMesh.receiveShadow = true;
  group.add(pyramidApproachMesh);

  for (const side of [-1, 1] as const) {
    stoneB.push(
      createCurbGeometry(
        pyramidApproachTrimmed,
        false,
        3.4,
        side,
        0.01,
        (a, b) =>
          isCurbInsideRoad(a, b, side, 3.4, LAKESHORE_SOUTH_BOULEVARD_SAMPLES, ROAD_HALF_WIDTH + 0.3) ||
          isCurbInsideRoad(a, b, side, 3.4, terraceSamples, 3.4),
      ),
    );
  }

  const rampRibbon = new THREE.Mesh(
    createRibbonGeometry(terraceSamples, false, -3.4, 3.4, 0.02, 2),
    new THREE.MeshStandardMaterial({
      color: '#cfb070',
      roughness: 0.9,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  rampRibbon.receiveShadow = true;
  group.add(rampRibbon);

  const railGeos: THREE.BufferGeometry[] = [];
  const postMats: THREE.Matrix4[] = [];
  for (const side of [-1, 1] as const) {
    addGuardrailAlongSamples(
      railGeos,
      postMats,
      terraceSamples,
      false,
      side * 3.55,
      (a) => a.isBridge && a.x < PYRAMID_TURNAROUND.x - PYRAMID_TURNAROUND.radius - 0.15,
      wallColliders,
    );
  }

  const masonryMap = getMasonryDetailTexture();
  addMergedMesh(
    group,
    stoneA,
    new THREE.MeshStandardMaterial({
      color: '#e6ce95',
      map: masonryMap,
      roughness: 0.94,
      flatShading: true,
    }),
    true,
    true,
    true,
    0.16,
  );
  addMergedMesh(
    group,
    stoneB,
    new THREE.MeshStandardMaterial({
      color: '#d7ba78',
      map: masonryMap,
      roughness: 0.95,
      flatShading: true,
    }),
    true,
    true,
    true,
    0.16,
  );
  addMergedMesh(
    group,
    trimGeos,
    new THREE.MeshStandardMaterial({
      color: '#bfa162',
      map: masonryMap,
      roughness: 0.92,
      flatShading: true,
    }),
    true,
    true,
    true,
    0.18,
  );
  addMergedMesh(
    group,
    goldGeos,
    new THREE.MeshStandardMaterial({
      color: '#f4cc58',
      roughness: 0.32,
      metalness: 0.45,
      flatShading: true,
    }),
    true,
    true,
  );
  addMergedMesh(
    group,
    railGeos,
    new THREE.MeshStandardMaterial({ color: '#c4a668', roughness: 0.9, flatShading: true }),
    true,
    true,
  );

  // Perimeter colliders keeping cars out of solid pyramid walls while leaving the west ramp throat open
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const cx = PX + Math.cos(a) * (half + 1.2);
    const cz = PZ + Math.sin(a) * (half + 1.2);
    if (cx < entranceX + 2 && Math.abs(cz - PZ) < 5.2) continue;
    colliders.push({
      x: cx,
      z: cz,
      radius: 2.2,
      minY: basePos - 1,
      maxY: basePos + 6.5,
    });
  }
}

/** Oasis: carved emerald water pool, limestone rim boulders, cattail reeds, shaded well canopy, and palm ring. */
function buildOasis(group: THREE.Group, colliders: CircleCollider[]): void {
  const { oasis } = DESERT_LANDMARKS;
  const rand = createSeededRandom(9102);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(oasis.radius, 18),
    new THREE.MeshStandardMaterial({
      color: '#3fb7d8',
      roughness: 0.25,
      metalness: 0.1,
      transparent: true,
      opacity: 0.92,
    }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.set(oasis.x, WATER_LEVEL + 0.04, oasis.z);
  group.add(disc);

  // Sun-bleached limestone shoreline boulders & reed tufts framing the pool
  const rimRocks: THREE.BufferGeometry[] = [];
  const reeds: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rand() * 0.2;
    const r = oasis.radius + 0.4 + rand() * 1.4;
    const rx = oasis.x + Math.cos(a) * r;
    const rz = oasis.z + Math.sin(a) * r;
    const ry = getTerrainHeight(rx, rz);
    const s = 0.55 + rand() * 0.65;
    pushTransformedGeometry(
      rimRocks,
      new THREE.DodecahedronGeometry(s, 0),
      new THREE.Matrix4()
        .makeTranslation(rx, ry + s * 0.25, rz)
        .multiply(new THREE.Matrix4().makeRotationY(rand() * Math.PI)),
    );
    if (i % 2 === 0) {
      for (let k = 0; k < 3; k++) {
        const ra = a + (k - 1) * 0.08;
        const rr = oasis.radius - 0.5 + rand() * 1.0;
        const rrx = oasis.x + Math.cos(ra) * rr;
        const rrz = oasis.z + Math.sin(ra) * rr;
        const rry = Math.max(getTerrainHeight(rrx, rrz), WATER_LEVEL - 0.1);
        pushTransformedGeometry(
          reeds,
          new THREE.ConeGeometry(0.14, 1.35 + rand() * 0.5, 4).translate(0, 0.7, 0),
          new THREE.Matrix4().makeTranslation(rrx, rry, rrz),
        );
      }
    }
  }
  addMergedMesh(
    group,
    rimRocks,
    new THREE.MeshStandardMaterial({ color: '#c8b898', roughness: 0.94, flatShading: true }),
    true,
    true,
  );
  addMergedMesh(
    group,
    reeds,
    new THREE.MeshStandardMaterial({ color: '#64a852', roughness: 0.88, flatShading: true }),
    false,
    true,
  );

  // Shaded timber well-house on the inland northeast rim (clear of roads)
  const wx = oasis.x + 11.5;
  const wz = oasis.z - 9.5;
  if (getRoadProximity(wx, wz).distance >= ROAD_HALF_WIDTH + 3.5) {
    const wy = getTerrainHeight(wx, wz);
    const wellStone: THREE.BufferGeometry[] = [];
    const wellWood: THREE.BufferGeometry[] = [];
    pushTransformedGeometry(
      wellStone,
      new THREE.CylinderGeometry(1.15, 1.3, 0.85, 8).translate(0, 0.42, 0),
      new THREE.Matrix4().makeTranslation(wx, wy, wz),
    );
    for (const sx of [-0.95, 0.95]) {
      pushTransformedGeometry(
        wellWood,
        new THREE.CylinderGeometry(0.1, 0.12, 2.5, 5).translate(0, 1.25, 0),
        new THREE.Matrix4().makeTranslation(wx + sx, wy, wz),
      );
    }
    pushTransformedGeometry(
      wellWood,
      new THREE.ConeGeometry(1.9, 1.1, 4).rotateY(Math.PI / 4),
      new THREE.Matrix4().makeTranslation(wx, wy + 2.85, wz),
    );
    addMergedMesh(
      group,
      wellStone,
      new THREE.MeshStandardMaterial({ color: '#b8a98a', roughness: 0.94, flatShading: true }),
      true,
      true,
    );
    addMergedMesh(
      group,
      wellWood,
      new THREE.MeshStandardMaterial({ color: '#7d5b3c', roughness: 0.9, flatShading: true }),
      true,
      true,
    );
    colliders.push({ x: wx, z: wz, radius: 1.5, minY: wy - 0.5, maxY: wy + 3.5 });
  }

  // Caravan shade pergola, spice vessels & carved limestone frieze wall plaque on the SE oasis shore
  const pavX = oasis.x + 12.8;
  const pavZ = oasis.z + 9.2;
  if (getRoadProximity(pavX, pavZ).distance >= ROAD_HALF_WIDTH + 3.5) {
    const py = getTerrainHeight(pavX, pavZ);
    const pavWood: THREE.BufferGeometry[] = [];
    const pavClothA: THREE.BufferGeometry[] = [];
    const pavClothB: THREE.BufferGeometry[] = [];
    const pavPottery: THREE.BufferGeometry[] = [];
    for (const dx of [-1.7, 1.7]) {
      for (const dz of [-1.3, 1.3]) {
        pushTransformedGeometry(
          pavWood,
          new THREE.CylinderGeometry(0.08, 0.1, 2.75, 5).translate(0, 1.375, 0),
          new THREE.Matrix4().makeTranslation(pavX + dx, py, pavZ + dz),
        );
      }
    }
    for (let s = 0; s < 5; s++) {
      const target = s % 2 === 0 ? pavClothA : pavClothB;
      pushTransformedGeometry(
        target,
        new THREE.BoxGeometry(0.76, 0.1, 3.2),
        new THREE.Matrix4().makeTranslation(pavX - 1.52 + s * 0.76, py + 2.78, pavZ),
      );
    }
    for (const [ux, uz, uh] of [
      [-0.95, 0.7, 0.58],
      [-0.45, 0.85, 0.44],
      [0.85, -0.65, 0.54],
    ] as const) {
      pushTransformedGeometry(
        pavPottery,
        new THREE.CylinderGeometry(0.22, 0.15, uh, 7).translate(0, uh * 0.5, 0),
        new THREE.Matrix4().makeTranslation(pavX + ux, py, pavZ + uz),
      );
    }
    pushTransformedGeometry(
      pavClothB,
      new THREE.BoxGeometry(2.4, 0.1, 1.8),
      new THREE.Matrix4().makeTranslation(pavX, py + 0.05, pavZ),
    );
    addMergedMesh(
      group,
      pavWood,
      new THREE.MeshStandardMaterial({ color: '#7d5b3c', roughness: 0.9, flatShading: true }),
      true,
      true,
    );
    addMergedMesh(
      group,
      pavClothA,
      new THREE.MeshStandardMaterial({ color: '#d45a38', roughness: 0.85, flatShading: true }),
      true,
      true,
    );
    addMergedMesh(
      group,
      pavClothB,
      new THREE.MeshStandardMaterial({ color: '#f3e3bd', roughness: 0.85, flatShading: true }),
      true,
      true,
    );
    addMergedMesh(
      group,
      pavPottery,
      new THREE.MeshStandardMaterial({ color: '#2b8a91', roughness: 0.6, flatShading: true }),
      true,
      true,
    );
    const friezeWall = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 1.55, 0.28),
      new THREE.MeshStandardMaterial({ color: '#bfa162', roughness: 0.9, flatShading: true }),
    );
    friezeWall.position.set(pavX, py + 1.0, pavZ + 1.3);
    friezeWall.castShadow = true;
    group.add(friezeWall);
    const friezePlaque = new THREE.Mesh(
      new THREE.PlaneGeometry(2.35, 1.32),
      new THREE.MeshStandardMaterial({ map: getDesertFriezeTexture(), roughness: 0.78 }),
    );
    friezePlaque.position.set(pavX, py + 1.0, pavZ + 1.46);
    group.add(friezePlaque);
    colliders.push({ x: pavX, z: pavZ, radius: 1.9, minY: py - 0.5, maxY: py + 3.2 });
  }

  const palms: PropPlacement[] = [];
  let attempts = 0;
  while (palms.length < 11 && attempts < 200) {
    attempts++;
    const a = rand() * Math.PI * 2;
    const r = oasis.radius + 1.8 + rand() * 3.5;
    const px = oasis.x + Math.cos(a) * r;
    const pz = oasis.z + Math.sin(a) * r;
    if (Math.hypot(px, pz) > PLAYABLE_RADIUS - 6) continue;
    const road = getRoadProximity(px, pz);
    if (road.distance < road.halfWidth + 3.0) continue;
    const py = getTerrainHeight(px, pz);
    if (py < WATER_LEVEL + 0.2) continue;
    palms.push({
      x: px,
      y: py,
      z: pz,
      scale: 0.8 + rand() * 0.5,
      yaw: rand() * Math.PI * 2,
    });
  }
  colliders.push(...buildPalmTrees(group, palms, rand));
}

/** Nomad dune camp: striped canvas pavilions, timber ridge poles, supply crates, and stone-ringed fire pit. */
function buildDuneCamp(group: THREE.Group, colliders: CircleCollider[]): THREE.PointLight {
  const { duneCamp } = DESERT_LANDMARKS;
  const rand = createSeededRandom(9103);
  const groundY = getTerrainHeight(duneCamp.x, duneCamp.z);
  const tentsA: THREE.BufferGeometry[] = [];
  const tentsB: THREE.BufferGeometry[] = [];
  const crates: THREE.BufferGeometry[] = [];
  const fireStones: THREE.BufferGeometry[] = [];

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const tx = duneCamp.x + Math.cos(a) * 9;
    const tz = duneCamp.z + Math.sin(a) * 9;
    const road = getRoadProximity(tx, tz);
    if (road.distance < road.halfWidth + 4.0) continue;
    const ty = getTerrainHeight(tx, tz);
    const yaw = Math.atan2(duneCamp.x - tx, duneCamp.z - tz);
    // Terracotta canopy lower cone + cream striped upper cap + timber center finial
    pushTransformedGeometry(
      tentsA,
      new THREE.CylinderGeometry(1.15, 2.75, 2.1, 6, 1).translate(0, 1.05, 0),
      new THREE.Matrix4()
        .makeTranslation(tx, ty, tz)
        .multiply(new THREE.Matrix4().makeRotationY(yaw)),
    );
    pushTransformedGeometry(
      tentsB,
      new THREE.CylinderGeometry(0.08, 1.25, 1.45, 6, 1).translate(0, 2.75, 0),
      new THREE.Matrix4()
        .makeTranslation(tx, ty, tz)
        .multiply(new THREE.Matrix4().makeRotationY(yaw)),
    );
    pushTransformedGeometry(
      crates,
      new THREE.CylinderGeometry(0.09, 0.1, 3.8, 5).translate(0, 1.9, 0),
      new THREE.Matrix4().makeTranslation(tx, ty, tz),
    );
    colliders.push({ x: tx, z: tz, radius: 2.35, minY: ty - 1, maxY: ty + 3.6 });
  }
  for (let i = 0; i < 6; i++) {
    const cx = duneCamp.x + (rand() - 0.5) * 12;
    const cz = duneCamp.z + (rand() - 0.5) * 12;
    const road = getRoadProximity(cx, cz);
    if (road.distance < road.halfWidth + 2.5) continue;
    const cy = getTerrainHeight(cx, cz);
    pushTransformedGeometry(
      crates,
      new THREE.BoxGeometry(1.1, 0.95, 1.1),
      new THREE.Matrix4()
        .makeTranslation(cx, cy + 0.48, cz)
        .multiply(new THREE.Matrix4().makeRotationY(rand() * Math.PI)),
    );
    colliders.push({ x: cx, z: cz, radius: 0.85, minY: cy - 1, maxY: cy + 1.5 });
  }
  // Stone-ringed campfire hearth
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    pushTransformedGeometry(
      fireStones,
      new THREE.DodecahedronGeometry(0.28, 0),
      new THREE.Matrix4().makeTranslation(
        duneCamp.x + Math.cos(a) * 1.1,
        groundY + 0.18,
        duneCamp.z + Math.sin(a) * 1.1,
      ),
    );
  }

  addMergedMesh(
    group,
    tentsA,
    new THREE.MeshStandardMaterial({ color: '#c96f3e', roughness: 0.85, flatShading: true }),
    true,
    true,
  );
  addMergedMesh(
    group,
    tentsB,
    new THREE.MeshStandardMaterial({ color: '#f2dfc2', roughness: 0.84, flatShading: true }),
    true,
    true,
  );
  addMergedMesh(
    group,
    crates,
    new THREE.MeshStandardMaterial({ color: '#8a6b43', roughness: 0.9, flatShading: true }),
    true,
    true,
  );
  addMergedMesh(
    group,
    fireStones,
    new THREE.MeshStandardMaterial({ color: '#7d776e', roughness: 0.95, flatShading: true }),
    false,
    true,
  );

  const fire = new THREE.Mesh(
    new THREE.ConeGeometry(0.72, 1.45, 6),
    new THREE.MeshStandardMaterial({
      color: '#ff8a3d',
      emissive: '#ff6a1e',
      emissiveIntensity: 1.6,
      roughness: 0.6,
    }),
  );
  fire.position.set(duneCamp.x, groundY + 0.82, duneCamp.z);
  group.add(fire);
  const glow = new THREE.PointLight('#ff9a4d', 18, 26, 2);
  glow.position.set(duneCamp.x, groundY + 2.1, duneCamp.z);
  group.add(glow);
  return glow;
}

interface SaguaroArmSpec {
  yaw: number;
  elbowY: number;
  reach: number;
  armH: number;
  radius: number;
}

interface SaguaroSpec {
  trunkH: number;
  arms: SaguaroArmSpec[];
  budArm?: { yaw: number; h: number; radius: number; lean: number };
  hasBlossom: boolean;
}

const SAGUARO_SPECS: readonly SaguaroSpec[] = [
  // Classic twin-arm saguaro
  {
    trunkH: 3.1,
    hasBlossom: true,
    arms: [
      { yaw: Math.PI, elbowY: 1.4, reach: 0.82, armH: 1.15, radius: 0.21 },
      { yaw: 0.15, elbowY: 1.85, reach: 0.76, armH: 0.92, radius: 0.19 },
    ],
  },
  // High arm + low opposite arm + crown blossom
  {
    trunkH: 2.85,
    hasBlossom: false,
    arms: [
      { yaw: 0, elbowY: 1.25, reach: 0.8, armH: 1.25, radius: 0.2 },
      { yaw: Math.PI - 0.35, elbowY: 1.9, reach: 0.66, armH: 0.62, radius: 0.17 },
    ],
  },
  // Three-arm desert giant
  {
    trunkH: 3.45,
    hasBlossom: true,
    arms: [
      { yaw: Math.PI + 0.1, elbowY: 1.35, reach: 0.84, armH: 1.3, radius: 0.21 },
      { yaw: 0.1, elbowY: 1.15, reach: 0.78, armH: 0.95, radius: 0.19 },
      { yaw: Math.PI * 0.55, elbowY: 2.1, reach: 0.68, armH: 0.72, radius: 0.17 },
    ],
  },
  // Single-arm saguaro paired with a tilted young basal offshoot
  {
    trunkH: 2.65,
    hasBlossom: false,
    arms: [{ yaw: Math.PI - 0.15, elbowY: 1.35, reach: 0.74, armH: 0.98, radius: 0.19 }],
    budArm: { yaw: 0.35, h: 1.45, radius: 0.22, lean: 0.22 },
  },
];

function appendCappedCylinderColumn(
  bucket: THREE.BufferGeometry[],
  baseR: number,
  midR: number,
  topR: number,
  height: number,
  sides: number,
  matrix: THREE.Matrix4,
): void {
  const splitY = Math.min(0.65, height * 0.28);
  const lower = new THREE.CylinderGeometry(midR, baseR, splitY + 0.02, sides).translate(
    0,
    splitY * 0.5,
    0,
  );
  const upperH = height - splitY;
  const upper = new THREE.CylinderGeometry(topR, midR, upperH, sides).translate(
    0,
    splitY + upperH * 0.5,
    0,
  );
  const dome = new THREE.SphereGeometry(
    topR,
    sides,
    4,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.55,
  ).translate(0, height, 0);
  pushTransformedGeometry(bucket, lower, matrix);
  pushTransformedGeometry(bucket, upper, matrix);
  pushTransformedGeometry(bucket, dome, matrix);
  lower.dispose();
  upper.dispose();
  dome.dispose();
}

function buildSaguaroGeometries(spec: SaguaroSpec): {
  body: THREE.BufferGeometry | null;
  blossom: THREE.BufferGeometry | null;
} {
  const parts: THREE.BufferGeometry[] = [];
  const identity = new THREE.Matrix4();
  appendCappedCylinderColumn(parts, 0.26, 0.35, 0.31, spec.trunkH, 8, identity);

  for (const arm of spec.arms) {
    const rot = new THREE.Matrix4().makeRotationY(arm.yaw);
    const hLen = arm.reach - 0.04;
    const horiz = new THREE.CylinderGeometry(arm.radius * 0.96, arm.radius * 1.04, hLen, 7)
      .rotateZ(-Math.PI * 0.5)
      .translate(0.04 + hLen * 0.5, arm.elbowY, 0);
    const elbow = new THREE.SphereGeometry(arm.radius * 1.02, 7, 5).translate(
      arm.reach,
      arm.elbowY,
      0,
    );
    const vert = new THREE.CylinderGeometry(arm.radius * 0.9, arm.radius, arm.armH, 7).translate(
      arm.reach,
      arm.elbowY + arm.armH * 0.5,
      0,
    );
    const cap = new THREE.SphereGeometry(
      arm.radius * 0.9,
      7,
      4,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.55,
    ).translate(arm.reach, arm.elbowY + arm.armH, 0);
    pushTransformedGeometry(parts, horiz, rot);
    pushTransformedGeometry(parts, elbow, rot);
    pushTransformedGeometry(parts, vert, rot);
    pushTransformedGeometry(parts, cap, rot);
    horiz.dispose();
    elbow.dispose();
    vert.dispose();
    cap.dispose();
  }

  if (spec.budArm) {
    const { yaw, h, radius, lean } = spec.budArm;
    const budMat = new THREE.Matrix4()
      .makeRotationY(yaw)
      .multiply(new THREE.Matrix4().makeTranslation(0.24, 0.05, 0))
      .multiply(new THREE.Matrix4().makeRotationZ(-lean));
    appendCappedCylinderColumn(parts, radius * 0.88, radius, radius * 0.9, h, 7, budMat);
  }

  let blossom: THREE.BufferGeometry | null = null;
  if (spec.hasBlossom) {
    const bloomParts: THREE.BufferGeometry[] = [];
    const centerBud = new THREE.DodecahedronGeometry(0.14, 0).translate(0, spec.trunkH + 0.34, 0);
    pushTransformedGeometry(bloomParts, centerBud, identity);
    centerBud.dispose();
    blossom = mergeAndDisposeGeometries(bloomParts);
  }

  return {
    body: mergeAndDisposeGeometries(parts),
    blossom,
  };
}

/** Instanced ribbed saguaro cacti with L-bent arms, rounded domes, and occasional crown blooms. */
function buildCacti(group: THREE.Group, colliders: CircleCollider[]): void {
  const rand = createSeededRandom(9104);
  const cactusPalette = [
    new THREE.Color('#4f9e55'),
    new THREE.Color('#448e4a'),
    new THREE.Color('#5aa859'),
    new THREE.Color('#3d7f44'),
  ];
  const variants = SAGUARO_SPECS.map((spec) => ({
    ...buildSaguaroGeometries(spec),
    matrices: [] as THREE.Matrix4[],
    colors: [] as THREE.Color[],
  }));

  let guard = 0;
  const found: { x: number; z: number; y: number; scale: number; variant: number }[] = [];
  while (found.length < 46 && guard < 3000) {
    guard++;
    const x = 150 + rand() * 280;
    const z = 150 + rand() * 220;
    if (Math.hypot(x, z) > PLAYABLE_RADIUS - 6) continue;
    if (getDesertBlend(x, z) < 0.45) continue;
    const road = getRoadProximity(x, z);
    if (road.distance < road.halfWidth + 3.4) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 1.35 || y > 7.5) continue;
    if (Math.hypot(x - DESERT_LANDMARKS.pyramid.x, z - DESERT_LANDMARKS.pyramid.z) < 30) continue;
    if (Math.hypot(x - DESERT_LANDMARKS.oasis.x, z - DESERT_LANDMARKS.oasis.z) < 22) continue;
    if (Math.hypot(x - DESERT_LANDMARKS.duneCamp.x, z - DESERT_LANDMARKS.duneCamp.z) < 18) continue;
    found.push({
      x,
      z,
      y,
      scale: 0.8 + rand() * 0.6,
      variant: Math.floor(rand() * SAGUARO_SPECS.length),
    });
  }

  const dummy = new THREE.Object3D();
  for (let i = 0; i < found.length; i++) {
    const p = found[i];
    if (!p) continue;
    const v = variants[p.variant];
    if (!v) continue;
    dummy.position.set(p.x, p.y - 0.12, p.z);
    dummy.rotation.set((rand() - 0.5) * 0.05, rand() * Math.PI * 2, (rand() - 0.5) * 0.05);
    dummy.scale.set(p.scale, p.scale, p.scale);
    dummy.updateMatrix();
    v.matrices.push(dummy.matrix.clone());
    const c = cactusPalette[Math.floor(rand() * cactusPalette.length)] ?? cactusPalette[0];
    if (c) v.colors.push(c);
    colliders.push({
      x: p.x,
      z: p.z,
      radius: 0.65 * p.scale,
      minY: p.y - 1,
      maxY: p.y + 4.2 * p.scale,
    });
  }

  const cactusMat = new THREE.MeshStandardMaterial({
    roughness: 0.8,
    flatShading: true,
  });
  const blossomMat = new THREE.MeshStandardMaterial({
    color: '#f2bd48',
    roughness: 0.65,
    flatShading: true,
  });
  for (const v of variants) {
    if (v.matrices.length === 0 || !v.body) continue;
    const mesh = buildInstancedMesh(v.body, cactusMat, v.matrices, v.colors);
    if (mesh) group.add(mesh);
    if (v.blossom) {
      const bloomMesh = buildInstancedMesh(v.blossom, blossomMat, v.matrices, undefined, false);
      if (bloomMesh) group.add(bloomMesh);
    }
  }
}

/** Dune grass tufts: instanced cones filling bare dune interiors. */
function buildDuneGrass(group: THREE.Group): void {
  const rand = createSeededRandom(9105);
  const mats: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  let guard = 0;
  while (mats.length < 220 && guard < 6000) {
    guard++;
    const x = 140 + rand() * 300;
    const z = 140 + rand() * 250;
    if (Math.hypot(x, z) > PLAYABLE_RADIUS - 6) continue;
    if (getDesertBlend(x, z) < 0.35) continue;
    const road = getRoadProximity(x, z);
    if (road.distance < road.halfWidth + 1.5) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.6 || y > 8) continue;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    const s = 0.5 + rand() * 0.8;
    dummy.scale.set(s, s * (0.7 + rand() * 0.8), s);
    dummy.updateMatrix();
    mats.push(dummy.matrix.clone());
  }
  const mat = new THREE.MeshStandardMaterial({
    color: '#c9b96a',
    roughness: 0.9,
    flatShading: true,
  });
  const geo = new THREE.ConeGeometry(0.34, 0.9, 5).translate(0, 0.45, 0);
  const mesh = buildInstancedMesh(geo, mat, mats, undefined, false, true);
  if (mesh) group.add(mesh);
}

/** Ferry pier on the SE desert shore: wooden deck with stringer rails & dock lanterns over the water. */
function buildFerryPier(group: THREE.Group, colliders: CircleCollider[]): void {
  const { ferryPier } = DESERT_LANDMARKS;
  const dirX = Math.cos((ferryPier.headingDeg * Math.PI) / 180);
  const dirZ = Math.sin((ferryPier.headingDeg * Math.PI) / 180);
  const shoreY = getTerrainHeight(ferryPier.x, ferryPier.z);
  const deckY = Math.max(shoreY + 0.15, ROAD_BASE_Y + 0.04);
  const planks: THREE.BufferGeometry[] = [];
  const posts: THREE.BufferGeometry[] = [];
  const lanterns: THREE.BufferGeometry[] = [];
  const steps = Math.ceil(ferryPier.length / 2.6);
  for (let s = 0; s < steps; s++) {
    const d = s * 2.6;
    const px = ferryPier.x + dirX * d;
    const pz = ferryPier.z + dirZ * d;
    pushTransformedGeometry(
      planks,
      new THREE.BoxGeometry(3.0, 0.2, 2.4),
      new THREE.Matrix4().makeTranslation(px, deckY, pz),
    );
    if (s % 3 === 0 || s === steps - 1) {
      for (const side of [-1, 1] as const) {
        const postH = deckY - (WATER_LEVEL - 2.0) + 0.95;
        const bx = px + dirZ * 1.35 * side;
        const bz = pz - dirX * 1.35 * side;
        pushTransformedGeometry(
          posts,
          new THREE.CylinderGeometry(0.13, 0.16, postH, 5),
          new THREE.Matrix4().makeTranslation(bx, deckY + 0.95 - postH * 0.5, bz),
        );
        colliders.push({ x: bx, z: bz, radius: 0.25, minY: -3, maxY: deckY + 1.2 });
        if (s === steps - 1) {
          pushTransformedGeometry(
            lanterns,
            new THREE.BoxGeometry(0.28, 0.32, 0.28),
            new THREE.Matrix4().makeTranslation(bx, deckY + 1.08, bz),
          );
        }
      }
    }
  }
  addMergedMesh(
    group,
    planks,
    new THREE.MeshStandardMaterial({ color: '#a37d55', roughness: 0.9, flatShading: true }),
    false,
    true,
  );
  addMergedMesh(
    group,
    posts,
    new THREE.MeshStandardMaterial({ color: '#7d5f42', roughness: 0.9, flatShading: true }),
    false,
    true,
  );
  addMergedMesh(
    group,
    lanterns,
    new THREE.MeshStandardMaterial({
      color: '#fff1b5',
      emissive: '#ffbe4f',
      emissiveIntensity: 1.4,
      roughness: 0.25,
      flatShading: true,
    }),
    false,
    false,
  );
}

/** Buggy Wash: sandstone canyon-wash markers, pennant poles, and dry stone berms at DESERT_LANDMARKS.buggyWash. */
function buildBuggyWash(group: THREE.Group, colliders: CircleCollider[]): void {
  const { buggyWash } = DESERT_LANDMARKS;
  const rockGeos: THREE.BufferGeometry[] = [];
  const poleGeos: THREE.BufferGeometry[] = [];
  const flagGeos: THREE.BufferGeometry[] = [];

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rx = buggyWash.x + Math.cos(a) * 11;
    const rz = buggyWash.z + Math.sin(a) * 11;
    if (getRoadProximity(rx, rz).distance < ROAD_HALF_WIDTH + 3.0) continue;
    const ry = getTerrainHeight(rx, rz);
    pushTransformedGeometry(
      rockGeos,
      new THREE.DodecahedronGeometry(1.1, 0),
      new THREE.Matrix4()
        .makeTranslation(rx, ry + 0.35, rz)
        .multiply(new THREE.Matrix4().makeRotationY(a)),
    );
    pushTransformedGeometry(
      poleGeos,
      new THREE.CylinderGeometry(0.06, 0.08, 2.4, 5).translate(0, 1.2, 0),
      new THREE.Matrix4().makeTranslation(rx, ry + 0.5, rz),
    );
    pushTransformedGeometry(
      flagGeos,
      new THREE.BoxGeometry(0.85, 0.45, 0.06).translate(0.45, 2.1, 0),
      new THREE.Matrix4()
        .makeTranslation(rx, ry + 0.5, rz)
        .multiply(new THREE.Matrix4().makeRotationY(a + 0.6)),
    );
    colliders.push({ x: rx, z: rz, radius: 1.15, minY: ry - 0.5, maxY: ry + 3 });
  }
  addMergedMesh(
    group,
    rockGeos,
    new THREE.MeshStandardMaterial({ color: '#c49d64', roughness: 0.94, flatShading: true }),
    true,
    true,
  );
  addMergedMesh(
    group,
    poleGeos,
    new THREE.MeshStandardMaterial({ color: '#7d5f42', roughness: 0.9, flatShading: true }),
    false,
    true,
  );
  addMergedMesh(
    group,
    flagGeos,
    new THREE.MeshStandardMaterial({ color: '#e5563c', roughness: 0.72, flatShading: true }),
    false,
    false,
  );
}

/** Moored desert ferry boat with tapered bow, wheelhouse, glowing portholes, and life rings. */
function buildFerryBoat(
  group: THREE.Group,
): (elapsed: number, carX: number, carZ: number, reduced: boolean) => void {
  const { ferryPier } = DESERT_LANDMARKS;
  const boat = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({
    color: '#e2d9c8',
    roughness: 0.85,
    flatShading: true,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    color: '#8e6642',
    roughness: 0.9,
    flatShading: true,
  });
  const cabinMat = new THREE.MeshStandardMaterial({
    color: '#b5453a',
    roughness: 0.8,
    flatShading: true,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    color: '#fff1b5',
    emissive: '#ffd27d',
    emissiveIntensity: 0.7,
    roughness: 0.2,
    flatShading: true,
  });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.95, 6.2), hullMat);
  hull.castShadow = true;
  boat.add(hull);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.75, 2.6, 4), hullMat);
  bow.rotation.x = Math.PI * 0.5;
  bow.rotation.y = Math.PI * 0.25;
  bow.scale.set(1.36, 0.42, 1.0);
  bow.position.set(0, 0.05, 4.35);
  bow.castShadow = true;
  boat.add(bow);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.14, 5.8), deckMat);
  deck.position.y = 0.52;
  boat.add(deck);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.4, 3.0), cabinMat);
  cabin.position.set(0, 1.25, -0.7);
  cabin.castShadow = true;
  boat.add(cabin);
  const wheelhouse = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.78, 1.6), hullMat);
  wheelhouse.position.set(0, 2.3, -0.4);
  wheelhouse.castShadow = true;
  boat.add(wheelhouse);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.36, 1.15), windowMat);
  glass.position.set(0, 2.35, -0.25);
  boat.add(glass);
  const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.95, 6), cabinMat);
  stack.position.set(0.45, 2.55, -1.55);
  boat.add(stack);

  const baseY = WATER_LEVEL + 0.14;
  boat.position.set(ferryPier.x + 5.2, baseY, ferryPier.z + 18);
  boat.rotation.y = 0.08;
  group.add(boat);

  return (elapsed, carX, carZ, reduced) => {
    if (reduced) return;
    if (Math.hypot(carX - ferryPier.x, carZ - ferryPier.z) > 260) return;
    boat.position.y = baseY + Math.sin(elapsed * 1.4) * 0.08;
    boat.rotation.z = Math.sin(elapsed * 1.1) * 0.04;
  };
}

/** Builds the 4-way Desert Gateway Roundabout and the Turtle-Island-style sandbar road to the Ferry Pier. */
function buildDesertRoundaboutAndPierRoad(group: THREE.Group, colliders: CircleCollider[]): void {
  const { x: cx, z: cz, radius, halfWidth } = DESERT_ROUNDABOUT;
  const roundaboutRoadMat = new THREE.MeshStandardMaterial({
    color: '#7a7d80',
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    color: '#d8ceb8',
    roughness: 0.88,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -0.5,
    polygonOffsetUnits: -0.5,
  });
  const dashMat = new THREE.MeshStandardMaterial({
    color: '#f4f0dc',
    roughness: 0.75,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const roadGeos = [
    createRibbonGeometry(DESERT_ROUNDABOUT_SAMPLES, true, -halfWidth, halfWidth, 0.032),
  ];
  const curbGeos: THREE.BufferGeometry[] = [
    createCurbGeometry(DESERT_ROUNDABOUT_SAMPLES, true, halfWidth, 1, 0.012),
    createCurbGeometry(
      DESERT_ROUNDABOUT_SAMPLES,
      true,
      halfWidth,
      -1,
      0.012,
      (a, b) =>
        isCurbInsideRoad(a, b, -1, halfWidth, LAKESHORE_SOUTH_BOULEVARD_SAMPLES, ROAD_HALF_WIDTH) ||
        isCurbInsideRoad(a, b, -1, halfWidth, DESERT_ENTRY_SAMPLES, ROAD_HALF_WIDTH) ||
        isCurbInsideRoad(a, b, -1, halfWidth, SEA_BRIDGE_SAMPLES, ROAD_HALF_WIDTH) ||
        isCurbInsideRoad(a, b, -1, halfWidth, DESERT_PIER_ROAD_SAMPLES, 3.35),
    ),
  ];

  const dashMatrices: THREE.Matrix4[] = [];
  collectDashedLineMatrices(dashMatrices, DESERT_ROUNDABOUT_SAMPLES, true, {
    spacing: 4.5,
    yOffset: 0.048,
  });
  addMergedMesh(group, roadGeos, roundaboutRoadMat, false);
  addMergedMesh(group, curbGeos, curbMat, false);
  const ringDashes = buildInstancedDashes(dashMatrices, dashMat, 1.9, 0.24);
  if (ringDashes) group.add(ringDashes);

  // Desert landscaped central island with sandstone plinth, palm cluster & obelisk marker
  const islandR = radius - halfWidth;
  const islandBase = new THREE.Mesh(
    new THREE.CylinderGeometry(islandR, islandR + 0.3, 0.26, 28),
    new THREE.MeshStandardMaterial({ color: '#d8c394', roughness: 0.92, flatShading: true }),
  );
  islandBase.position.set(cx, ROAD_BASE_Y + 0.12, cz);
  islandBase.receiveShadow = true;
  group.add(islandBase);

  const islandLawn = new THREE.Mesh(
    new THREE.CylinderGeometry(islandR - 1.2, islandR - 1.0, 0.12, 24),
    new THREE.MeshStandardMaterial({ color: '#61a84e', roughness: 0.92, flatShading: true }),
  );
  islandLawn.position.set(cx, ROAD_BASE_Y + 0.25, cz);
  islandLawn.receiveShadow = true;
  group.add(islandLawn);

  const centerStone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.95, 3.6, 4).rotateY(Math.PI * 0.25),
    new THREE.MeshStandardMaterial({ color: '#cbb178', roughness: 0.9, flatShading: true }),
  );
  centerStone.position.set(cx, ROAD_BASE_Y + 2.05, cz);
  centerStone.castShadow = true;
  group.add(centerStone);

  const centerTip = new THREE.Mesh(
    new THREE.ConeGeometry(0.75, 1.0, 4).rotateY(Math.PI * 0.25),
    new THREE.MeshStandardMaterial({
      color: '#f4cc58',
      roughness: 0.35,
      metalness: 0.45,
      flatShading: true,
    }),
  );
  centerTip.position.set(cx, ROAD_BASE_Y + 4.35, cz);
  centerTip.castShadow = true;
  group.add(centerTip);

  const islandPalms: PropPlacement[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.5;
    islandPalms.push({
      x: cx + Math.cos(a) * 4.4,
      y: ROAD_BASE_Y + 0.28,
      z: cz + Math.sin(a) * 4.4,
      scale: 0.85,
      yaw: a,
    });
  }
  colliders.push(...buildPalmTrees(group, islandPalms, createSeededRandom(9201)));
  colliders.push({ x: cx, z: cz, radius: islandR, minY: -2, maxY: 6.5 });

  // Turtle-Island-style sandbar road connecting Desert Roundabout ESE to the Ferry Pier
  const sandHalfW = 3.35;
  const sandRoadMat = new THREE.MeshStandardMaterial({
    color: '#e2be79',
    roughness: 0.91,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const sandbarMat = sandRoadMat.clone();
  sandbarMat.vertexColors = true;

  const trimmedPierRoad = trimBranchSamples(
    DESERT_PIER_ROAD_SAMPLES,
    sandHalfW,
    DESERT_ROUNDABOUT_SAMPLES,
  );
  const sandbarGeo = createSandbarGeometry(trimmedPierRoad, sandHalfW, 0.024);
  conformBranchRibbonToParents(
    sandbarGeo,
    [
      {
        samples: DESERT_ROUNDABOUT_SAMPLES,
        closed: true,
        halfWidth: ROAD_HALF_WIDTH,
        yOffset: 0.032,
      },
    ],
    2.4,
  );
  const sandbarMesh = new THREE.Mesh(sandbarGeo, sandbarMat);
  sandbarMesh.receiveShadow = true;
  group.add(sandbarMesh);

  const pierTurnaround = new THREE.Mesh(
    new THREE.CircleGeometry(DESERT_PIER_TURNAROUND.radius, 36).rotateX(-Math.PI / 2),
    sandRoadMat,
  );
  pierTurnaround.position.set(
    DESERT_PIER_TURNAROUND.x,
    DESERT_PIER_TURNAROUND.y + 0.028,
    DESERT_PIER_TURNAROUND.z,
  );
  pierTurnaround.receiveShadow = true;
  group.add(pierTurnaround);

  buildSandbarChannelMarkers(group, DESERT_PIER_ROAD_SAMPLES, sandHalfW, colliders, 16, 12);
}

export const desertRegion: RegionDefinition = {
  id: 'desert',
  name: 'Dune Desert',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'DesertRegion';
    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    const roadMat = new THREE.MeshStandardMaterial({
      color: dirtRoadColor,
      roughness: 0.95,
      metalness: 0,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const desertEntryTrimmed = trimBranchSamples(
      DESERT_ENTRY_SAMPLES,
      ROAD_HALF_WIDTH,
      undefined,
      DESERT_ROUNDABOUT_SAMPLES,
    );
    const desertEntryGeo = createRibbonGeometry(
      desertEntryTrimmed,
      false,
      -ROAD_HALF_WIDTH,
      ROAD_HALF_WIDTH,
      0.0,
      2,
    );
    conformBranchRibbonToParents(
      desertEntryGeo,
      [
        {
          samples: DESERT_ROUNDABOUT_SAMPLES,
          closed: true,
          halfWidth: ROAD_HALF_WIDTH,
          yOffset: 0.032,
        },
      ],
      2.6,
    );
    const entryMesh = new THREE.Mesh(desertEntryGeo, roadMat);
    entryMesh.receiveShadow = true;
    group.add(entryMesh);

    buildDesertRoundaboutAndPierRoad(group, colliders);

    buildPyramid(group, colliders, wallColliders);
    buildOasis(group, colliders);
    const duneGlow = buildDuneCamp(group, colliders);
    buildBuggyWash(group, colliders);
    buildCacti(group, colliders);
    buildDuneGrass(group);
    buildFerryPier(group, colliders);
    const updateFerry = buildFerryBoat(group);

    scene.add(group);
    return {
      colliders,
      wallColliders,
      update(elapsed, carX, carZ, reduced) {
        const dx = carX - DESERT_LANDMARKS.duneCamp.x;
        const dz = carZ - DESERT_LANDMARKS.duneCamp.z;
        duneGlow.intensity = dx * dx + dz * dz < 95 * 95 ? 18 : 0;
        updateFerry(elapsed, carX, carZ, reduced);
      },
    };
  },
};
