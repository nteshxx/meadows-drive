import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import { buildInstancedMesh } from '../../shared/foliageFactory';
import {
  addMergedMesh,
  mergeAndDisposeGeometries,
  pushTransformedGeometry,
} from '../../shared/geometryMerge';
import {
  addGuardrailAlongSamples,
  type BranchParentSpec,
  buildInstancedDashes,
  clipCurbOutsideRoad,
  collectDashedLineMatrices,
  conformBranchRibbonToParents,
  createCurbGeometry,
  createRibbonGeometry,
  isCurbInsideRoad,
  minDistSqToSamples,
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  COASTAL_ROUNDABOUT,
  COASTAL_ROUNDABOUT_SAMPLES,
  createSeededRandom,
  CURB_WIDTH,
  DELTA_ENTRY_SAMPLES,
  DELTA_LANDMARKS,
  DELTA_SNOW_LINK_SAMPLES,
  getDeltaBlend,
  getRoadProximity,
  getTerrainHeight,
  PLAYABLE_RADIUS,
  ROAD_HALF_WIDTH,
  SNOW_COAST_BRIDGE_SAMPLES,
  SNOW_INTERCHANGE_NE_RAMP_SAMPLES,
  SNOW_INTERCHANGE_RAMP_HALF_WIDTH,
  SNOW_INTERCHANGE_SW_RAMP_SAMPLES,
  SNOW_MEADOWS_ROUNDABOUT,
  SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
  WATER_LEVEL,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';

/** Stilt houses: cross-braced bamboo pilings, veranda decks, glowing windows, and pitched roofs. */
function buildStiltHouses(group: THREE.Group, colliders: CircleCollider[]): void {
  const rand = createSeededRandom(9401);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: '#b98d5f',
    roughness: 0.88,
    flatShading: true,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: '#7a4f3a',
    roughness: 0.85,
    flatShading: true,
  });
  const legMat = new THREE.MeshStandardMaterial({
    color: '#8a6a4a',
    roughness: 0.92,
    flatShading: true,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    color: '#ffe8a3',
    emissive: '#ffd27d',
    emissiveIntensity: 0.55,
    roughness: 0.25,
    flatShading: true,
  });
  const bodies: THREE.BufferGeometry[] = [];
  const roofs: THREE.BufferGeometry[] = [];
  const legs: THREE.BufferGeometry[] = [];
  const windows: THREE.BufferGeometry[] = [];

  const rows: readonly (readonly [number, number])[] = [
    DELTA_LANDMARKS.stiltRowA,
    DELTA_LANDMARKS.stiltRowB,
  ];
  for (const [cx, cz] of rows) {
    const count = 5;
    const spread = 34;
    const angle = Math.atan2(-1, 0.35) + Math.PI / 2; // rows run roughly along the stream
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    for (let i = 0; i < count; i++) {
      const t = (i - (count - 1) / 2) / (count - 1);
      const hx = cx + dx * spread * t;
      const hz = cz + dz * spread * t;
      const road = getRoadProximity(hx, hz);
      if (road.distance < road.halfWidth + 4.5) continue;
      const groundY = getTerrainHeight(hx, hz);
      const floorY = Math.max(groundY, WATER_LEVEL) + 1.55;
      const yaw = (rand() - 0.5) * 0.14;

      // 4 stilt legs + horizontal bamboo cross-beams + veranda deck
      for (const [ox, oz] of [
        [-1.8, -2.0],
        [1.8, -2.0],
        [-1.8, 2.0],
        [1.8, 2.0],
      ] as const) {
        pushTransformedGeometry(
          legs,
          new THREE.CylinderGeometry(0.14, 0.17, floorY - groundY + 0.6, 5),
          new THREE.Matrix4().makeTranslation(hx + ox, (groundY + floorY) / 2, hz + oz),
        );
      }
      pushTransformedGeometry(
        legs,
        new THREE.BoxGeometry(5.6, 0.18, 5.4),
        new THREE.Matrix4().makeTranslation(hx, floorY + 0.05, hz),
      );
      pushTransformedGeometry(
        legs,
        new THREE.BoxGeometry(3.7, 0.12, 0.12),
        new THREE.Matrix4().makeTranslation(hx, floorY - 0.65, hz + 2.0),
      );
      pushTransformedGeometry(
        legs,
        new THREE.BoxGeometry(3.7, 0.12, 0.12),
        new THREE.Matrix4().makeTranslation(hx, floorY - 0.65, hz - 2.0),
      );
      pushTransformedGeometry(
        bodies,
        new THREE.BoxGeometry(4.4, 2.6, 4.2),
        new THREE.Matrix4().makeTranslation(hx, floorY + 1.35, hz),
      );
      // Warm glowing windows on front and side walls
      for (const sx of [-1.2, 1.2]) {
        pushTransformedGeometry(
          windows,
          new THREE.BoxGeometry(0.75, 0.72, 0.08),
          new THREE.Matrix4().makeTranslation(hx + sx, floorY + 1.55, hz + 2.13),
        );
      }
      pushTransformedGeometry(
        windows,
        new THREE.BoxGeometry(0.08, 0.72, 0.85),
        new THREE.Matrix4().makeTranslation(hx + 2.23, floorY + 1.55, hz),
      );
      pushTransformedGeometry(
        roofs,
        new THREE.ConeGeometry(4.65, 2.3, 4).rotateY(Math.PI / 4),
        new THREE.Matrix4()
          .makeTranslation(hx, floorY + 3.1, hz)
          .multiply(new THREE.Matrix4().makeScale(1.06, 1, 0.94))
          .multiply(new THREE.Matrix4().makeRotationY(yaw)),
      );
      colliders.push({ x: hx, z: hz, radius: 2.95, minY: groundY - 0.5, maxY: floorY + 3.6 });
    }
  }
  addMergedMesh(group, legs, legMat, false, true);
  addMergedMesh(group, bodies, bodyMat, true, true);
  addMergedMesh(group, windows, windowMat, false, false);
  addMergedMesh(group, roofs, roofMat, true, true);
}

/** Wooden docks with mooring posts. */
function buildDocks(group: THREE.Group, colliders: CircleCollider[]): void {
  const plankMat = new THREE.MeshStandardMaterial({
    color: '#a37d55',
    roughness: 0.9,
    flatShading: true,
  });
  const postMat = new THREE.MeshStandardMaterial({
    color: '#7d5f42',
    roughness: 0.9,
    flatShading: true,
  });
  const planks: THREE.BufferGeometry[] = [];
  const posts: THREE.BufferGeometry[] = [];

  for (const dock of [DELTA_LANDMARKS.dockA, DELTA_LANDMARKS.dockB] as const) {
    const dirX = Math.cos((dock.headingDeg * Math.PI) / 180);
    const dirZ = Math.sin((dock.headingDeg * Math.PI) / 180);
    const shoreY = getTerrainHeight(dock.x, dock.z);
    const deckY = Math.max(shoreY + 0.15, WATER_LEVEL + 0.65);
    for (let s = 0; s < 9; s++) {
      const d = s * 2.6;
      const px = dock.x + dirX * d;
      const pz = dock.z + dirZ * d;
      pushTransformedGeometry(
        planks,
        new THREE.BoxGeometry(2.6, 0.18, 2.2),
        new THREE.Matrix4().makeTranslation(px, deckY, pz),
      );
      if (s % 3 === 0 || s === 8) {
        for (const side of [-1, 1] as const) {
          const postH = deckY - (WATER_LEVEL - 2.0) + 0.7;
          pushTransformedGeometry(
            posts,
            new THREE.CylinderGeometry(0.13, 0.15, postH, 5),
            new THREE.Matrix4().makeTranslation(
              px + dirZ * 1.05 * side,
              deckY + 0.7 - postH * 0.5,
              pz - dirX * 1.05 * side,
            ),
          );
        }
      }
    }
  }
  addMergedMesh(group, planks, plankMat, false, true);
  addMergedMesh(group, posts, postMat, false, true);
  for (const dock of [DELTA_LANDMARKS.dockA, DELTA_LANDMARKS.dockB] as const) {
    colliders.push({ x: dock.x, z: dock.z, radius: 1.8, minY: -3, maxY: 1.6 });
  }
}

/** Sail Rock: sculpted limestone sea stack & pointed natural arch rising out of the SW coastal bay. */
function buildSailRock(group: THREE.Group, colliders: CircleCollider[]): void {
  const { sailRock } = DELTA_LANDMARKS;
  const rockLight = new THREE.MeshStandardMaterial({
    color: '#cfc3ae',
    roughness: 0.92,
    flatShading: true,
  });
  const rockMid = new THREE.MeshStandardMaterial({
    color: '#b0a38e',
    roughness: 0.94,
    flatShading: true,
  });
  const rockDark = new THREE.MeshStandardMaterial({
    color: '#8f8370',
    roughness: 0.95,
    flatShading: true,
  });
  const mossMat = new THREE.MeshStandardMaterial({
    color: '#5a944d',
    roughness: 0.88,
    flatShading: true,
  });
  const foamMat = new THREE.MeshStandardMaterial({
    color: '#e8f6fa',
    roughness: 0.55,
    transparent: true,
    opacity: 0.68,
    flatShading: true,
  });

  const lightGeos: THREE.BufferGeometry[] = [];
  const midGeos: THREE.BufferGeometry[] = [];
  const darkGeos: THREE.BufferGeometry[] = [];
  const mossGeos: THREE.BufferGeometry[] = [];
  const foamGeos: THREE.BufferGeometry[] = [];

  const anchor = new THREE.Matrix4()
    .makeTranslation(sailRock.x, WATER_LEVEL, sailRock.z)
    .multiply(new THREE.Matrix4().makeRotationY(-0.35));

  const addPart = (
    bucket: THREE.BufferGeometry[],
    geo: THREE.BufferGeometry,
    local: THREE.Matrix4,
  ): void => {
    pushTransformedGeometry(bucket, geo, anchor.clone().multiply(local));
    geo.dispose();
  };

  // Wave-cut rocky reef plinths submerged into the bay floor + sea-foam collar
  for (const [px, pz, rTop, rBot, h] of [
    [-5.8, -0.4, 4.6, 6.2, 3.2],
    [5.6, 0.8, 4.2, 5.8, 3.0],
    [-1.2, -1.6, 2.8, 4.0, 2.2],
    [8.8, 2.4, 2.6, 3.8, 2.6],
  ] as const) {
    addPart(
      darkGeos,
      new THREE.CylinderGeometry(rTop, rBot, h, 7),
      new THREE.Matrix4().makeTranslation(px, h * 0.5 - 2.1, pz),
    );
    addPart(
      foamGeos,
      new THREE.CylinderGeometry(rBot * 1.08, rBot * 1.14, 0.1, 10),
      new THREE.Matrix4().makeTranslation(px, 0.03, pz),
    );
  }

  // Sweeping left & right curved sea-arch buttresses meeting in a sculpted stone sail spire
  const archTiers = [
    { x: -5.6, y: 2.2, z: -0.2, rT: 3.1, rB: 3.9, h: 4.0, rz: -0.14 },
    { x: -4.4, y: 5.8, z: -0.1, rT: 2.3, rB: 3.0, h: 4.2, rz: -0.26 },
    { x: -2.4, y: 9.2, z: 0.0, rT: 1.7, rB: 2.3, h: 3.6, rz: -0.44 },
    { x: 5.4, y: 2.0, z: 0.4, rT: 2.8, rB: 3.6, h: 3.8, rz: 0.16 },
    { x: 4.1, y: 5.5, z: 0.3, rT: 2.1, rB: 2.8, h: 4.0, rz: 0.3 },
    { x: 2.0, y: 8.9, z: 0.1, rT: 1.6, rB: 2.2, h: 3.6, rz: 0.48 },
  ] as const;
  for (let i = 0; i < archTiers.length; i++) {
    const t = archTiers[i];
    if (!t) continue;
    addPart(
      i % 2 === 0 ? midGeos : lightGeos,
      new THREE.CylinderGeometry(t.rT, t.rB, t.h, 7),
      new THREE.Matrix4()
        .makeTranslation(t.x, t.y, t.z)
        .multiply(new THREE.Matrix4().makeRotationZ(t.rz)),
    );
  }

  // Tall wind-carved asymmetric stone sail crest rising cleanly over the arch keystone
  addPart(
    lightGeos,
    new THREE.ConeGeometry(3.4, 8.6, 5).scale(1.15, 1, 0.58),
    new THREE.Matrix4()
      .makeTranslation(-0.3, 13.8, 0.1)
      .multiply(new THREE.Matrix4().makeRotationZ(0.08)),
  );
  addPart(
    midGeos,
    new THREE.DodecahedronGeometry(2.7, 0).scale(1.5, 0.85, 0.8),
    new THREE.Matrix4().makeTranslation(0.2, 10.6, 0.1),
  );
  addPart(
    lightGeos,
    new THREE.ConeGeometry(1.9, 5.4, 5).scale(1.0, 1, 0.7),
    new THREE.Matrix4()
      .makeTranslation(7.6, 2.8, 2.1)
      .multiply(new THREE.Matrix4().makeRotationZ(-0.12)),
  );

  // Mossy coastal turf cushions tucked onto the upper rock shelves
  for (const [mx, my, mz, sx, sy, sz] of [
    [-4.8, 7.6, -0.3, 1.8, 0.65, 1.3],
    [4.4, 7.2, 0.4, 1.6, 0.6, 1.2],
    [-2.1, 11.4, 0.2, 1.5, 0.55, 1.1],
    [2.1, 11.0, 0.2, 1.4, 0.55, 1.0],
  ] as const) {
    addPart(
      mossGeos,
      new THREE.DodecahedronGeometry(1.1, 0).scale(sx, sy, sz),
      new THREE.Matrix4().makeTranslation(mx, my, mz),
    );
  }

  addMergedMesh(group, lightGeos, rockLight, true, true);
  addMergedMesh(group, midGeos, rockMid, true, true);
  addMergedMesh(group, darkGeos, rockDark, true, true);
  addMergedMesh(group, mossGeos, mossMat, true, true);
  addMergedMesh(group, foamGeos, foamMat, false, false);

  const cos = Math.cos(-0.35);
  const sin = Math.sin(-0.35);
  for (const [ox, oz, rad] of [
    [-5.8, -0.4, 5.2],
    [5.6, 0.8, 4.8],
  ] as const) {
    colliders.push({
      x: sailRock.x + ox * cos - oz * sin,
      z: sailRock.z + ox * sin + oz * cos,
      radius: rad,
      minY: WATER_LEVEL - 2.5,
      maxY: WATER_LEVEL + 16,
    });
  }
}

/** Rice paddies: terraced muddy dikes with grassy rims, reflective water, lush rice shoot rows, and a farmer shelter. */
function buildPaddies(group: THREE.Group, colliders: CircleCollider[]): void {
  const { ricePaddies } = DELTA_LANDMARKS;
  const rand = createSeededRandom(9402);

  const waterMat = new THREE.MeshStandardMaterial({
    color: '#4ea7b6',
    roughness: 0.16,
    metalness: 0.18,
    flatShading: true,
  });
  const mudMat = new THREE.MeshStandardMaterial({
    color: '#8d6f49',
    roughness: 0.94,
    flatShading: true,
  });
  const bermGrassMat = new THREE.MeshStandardMaterial({
    color: '#67a34b',
    roughness: 0.88,
    flatShading: true,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#7d5b3c',
    roughness: 0.9,
    flatShading: true,
  });
  const thatchMat = new THREE.MeshStandardMaterial({
    color: '#c9a65f',
    roughness: 0.92,
    flatShading: true,
  });

  const waterGeos: THREE.BufferGeometry[] = [];
  const mudGeos: THREE.BufferGeometry[] = [];
  const bermGrassGeos: THREE.BufferGeometry[] = [];
  const woodGeos: THREE.BufferGeometry[] = [];
  const thatchGeos: THREE.BufferGeometry[] = [];
  const riceMatrices: THREE.Matrix4[] = [];
  const riceColors: THREE.Color[] = [];

  const ricePalette = [
    new THREE.Color('#6ec44a'),
    new THREE.Color('#80d157'),
    new THREE.Color('#58ab3c'),
    new THREE.Color('#97cb4f'),
    new THREE.Color('#b6c852'),
  ];

  const cols = 4;
  const rowsN = 3;
  const cw = ricePaddies.w / cols;
  const ch = ricePaddies.h / rowsN;
  const dummy = new THREE.Object3D();

  for (let r = 0; r < rowsN; r++) {
    for (let c = 0; c < cols; c++) {
      const px = ricePaddies.x - ricePaddies.w / 2 + cw * (c + 0.5);
      const pz = ricePaddies.z - ricePaddies.h / 2 + ch * (r + 0.5);
      const cornerYs = [
        getTerrainHeight(px, pz),
        getTerrainHeight(px - cw * 0.48, pz - ch * 0.48),
        getTerrainHeight(px + cw * 0.48, pz - ch * 0.48),
        getTerrainHeight(px - cw * 0.48, pz + ch * 0.48),
        getTerrainHeight(px + cw * 0.48, pz + ch * 0.48),
      ];
      const yMin = Math.min(...cornerYs);
      const yMax = Math.max(...cornerYs);
      const plotY = yMax + 0.14;
      const skirtBottom = yMin - 0.5;
      const skirtH = plotY - skirtBottom;

      // Deep earthen base plinth so terrace corners stay solidly grounded on slopes
      pushTransformedGeometry(
        mudGeos,
        new THREE.BoxGeometry(cw - 0.35, skirtH, ch - 0.35),
        new THREE.Matrix4().makeTranslation(px, skirtBottom + skirtH * 0.5, pz),
      );

      // Flooded shallow shimmering water surface recessed slightly inside the dikes
      pushTransformedGeometry(
        waterGeos,
        new THREE.BoxGeometry(cw - 1.5, 0.08, ch - 1.5),
        new THREE.Matrix4().makeTranslation(px, plotY + 0.05, pz),
      );

      // Raised mud dikes capped with lush grassy perimeter footpaths
      for (const [ox, oz, w, d] of [
        [0, -ch / 2 + 0.38, cw - 0.25, 0.85],
        [0, ch / 2 - 0.38, cw - 0.25, 0.85],
        [-cw / 2 + 0.38, 0, 0.85, ch - 0.25],
        [cw / 2 - 0.38, 0, 0.85, ch - 0.25],
      ] as const) {
        const wallH = 0.28 + rand() * 0.08;
        pushTransformedGeometry(
          mudGeos,
          new THREE.BoxGeometry(w, wallH, d),
          new THREE.Matrix4().makeTranslation(px + ox, plotY + wallH * 0.5, pz + oz),
        );
        pushTransformedGeometry(
          bermGrassGeos,
          new THREE.BoxGeometry(w - 0.08, 0.09, d - 0.08),
          new THREE.Matrix4().makeTranslation(px + ox, plotY + wallH + 0.03, pz + oz),
        );
      }

      // Neat planted rows of rice shoots inside each basin (varied crop stage per plot)
      const stageColor = ricePalette[(r * cols + c) % ricePalette.length] ?? ricePalette[0];
      const planted = (r + c) % 5 !== 0; // Leave ~2 mirrored water-heavy mirror plots for contrast
      const subRows = planted ? 4 : 2;
      const subCols = planted ? 5 : 3;
      const innerW = cw - 2.6;
      const innerD = ch - 2.6;
      for (let sr = 0; sr < subRows; sr++) {
        for (let sc = 0; sc < subCols; sc++) {
          const sx = px - innerW * 0.5 + ((sc + 0.5) / subCols) * innerW + (rand() - 0.5) * 0.28;
          const sz = pz - innerD * 0.5 + ((sr + 0.5) / subRows) * innerD + (rand() - 0.5) * 0.28;
          dummy.position.set(sx, plotY + 0.06, sz);
          dummy.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
          const scaleXZ = 0.72 + rand() * 0.35;
          const scaleY = (planted ? 0.85 : 0.45) + rand() * 0.45;
          dummy.scale.set(scaleXZ, scaleY, scaleXZ);
          dummy.updateMatrix();
          riceMatrices.push(dummy.matrix.clone());
          if (stageColor) riceColors.push(stageColor);
        }
      }
    }
  }

  // Timber plank crossings & small irrigation sluice gates along interior dikes
  for (const [bx, bz, rotY] of [
    [ricePaddies.x - cw * 0.5, ricePaddies.z, 0],
    [ricePaddies.x + cw * 0.5, ricePaddies.z - ch * 0.5, Math.PI * 0.5],
  ] as const) {
    const by = getTerrainHeight(bx, bz) + 0.52;
    for (let p = -1; p <= 1; p++) {
      pushTransformedGeometry(
        woodGeos,
        new THREE.BoxGeometry(1.75, 0.08, 0.45),
        new THREE.Matrix4()
          .makeTranslation(bx, by, bz)
          .multiply(new THREE.Matrix4().makeRotationY(rotY))
          .multiply(new THREE.Matrix4().makeTranslation(0, 0, p * 0.52)),
      );
    }
  }

  // Open-sided thatched paddy farmer shelter on the NW edge (clear of road)
  const hx = ricePaddies.x - ricePaddies.w * 0.5 - 3.6;
  const hz = ricePaddies.z - ricePaddies.h * 0.5 + 4.5;
  if (getRoadProximity(hx, hz).distance >= ROAD_HALF_WIDTH + 3.5) {
    const hy = getTerrainHeight(hx, hz);
    for (const [ox, oz] of [
      [-1.3, -1.3],
      [1.3, -1.3],
      [-1.3, 1.3],
      [1.3, 1.3],
    ] as const) {
      pushTransformedGeometry(
        woodGeos,
        new THREE.CylinderGeometry(0.11, 0.13, 2.3, 5).translate(0, 1.15, 0),
        new THREE.Matrix4().makeTranslation(hx + ox, hy, hz + oz),
      );
    }
    pushTransformedGeometry(
      woodGeos,
      new THREE.BoxGeometry(3.1, 0.22, 3.1),
      new THREE.Matrix4().makeTranslation(hx, hy + 0.3, hz),
    );
    pushTransformedGeometry(
      thatchGeos,
      new THREE.ConeGeometry(2.75, 1.55, 4).rotateY(Math.PI / 4),
      new THREE.Matrix4().makeTranslation(hx, hy + 2.95, hz),
    );
    colliders.push({ x: hx, z: hz, radius: 2.1, minY: hy - 0.5, maxY: hy + 3.8 });
  }

  // Merged 3-blade rice shoot tuft instanced across all flooded plots
  const bladeParts: THREE.BufferGeometry[] = [];
  for (const [bx, bz, tiltZ] of [
    [-0.14, -0.06, 0.24],
    [0.14, 0.05, -0.22],
    [0.0, 0.14, 0.14],
  ] as const) {
    const blade = new THREE.ConeGeometry(0.12, 0.72, 4).translate(0, 0.36, 0);
    pushTransformedGeometry(
      bladeParts,
      blade,
      new THREE.Matrix4()
        .makeTranslation(bx, 0, bz)
        .multiply(new THREE.Matrix4().makeRotationZ(tiltZ)),
    );
    blade.dispose();
  }
  const tuftGeo = mergeAndDisposeGeometries(bladeParts);
  const tuftMat = new THREE.MeshStandardMaterial({
    roughness: 0.85,
    flatShading: true,
  });

  addMergedMesh(group, mudGeos, mudMat, false, true);
  addMergedMesh(group, bermGrassGeos, bermGrassMat, false, true);
  addMergedMesh(group, waterGeos, waterMat, false, true);
  addMergedMesh(group, woodGeos, woodMat, true, true);
  addMergedMesh(group, thatchGeos, thatchMat, true, true);
  if (tuftGeo) {
    const riceMesh = buildInstancedMesh(tuftGeo, tuftMat, riceMatrices, riceColors, false, true);
    if (riceMesh) group.add(riceMesh);
  }
}

/** Stream reeds: instanced thin cones along the west stream banks. */
function buildReeds(group: THREE.Group): void {
  const rand = createSeededRandom(9403);
  const mats: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  let guard = 0;
  while (mats.length < 130 && guard < 4000) {
    guard++;
    const side = rand() > 0.5 ? 1 : -1;
    const z = 160 + rand() * 250;
    const center = -196 + 14 * Math.sin(z * 0.026);
    const half = 11 + 2.4 * Math.sin(z * 0.04);
    const x = center + side * (half + 1.5 + rand() * 6);
    if (Math.hypot(x, z) > PLAYABLE_RADIUS - 6) continue;
    if (getDeltaBlend(x, z) < 0.3) continue;
    if (
      Math.abs(x - DELTA_LANDMARKS.ricePaddies.x) < DELTA_LANDMARKS.ricePaddies.w * 0.5 + 2.5 &&
      Math.abs(z - DELTA_LANDMARKS.ricePaddies.z) < DELTA_LANDMARKS.ricePaddies.h * 0.5 + 2.5
    ) {
      continue;
    }
    const road = getRoadProximity(x, z);
    if (road.distance < road.halfWidth + 1.5) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL - 0.4 || y > 2.4) continue;
    dummy.position.set(x, y, z);
    dummy.rotation.set((rand() - 0.5) * 0.2, rand() * Math.PI * 2, (rand() - 0.5) * 0.2);
    const s = 0.7 + rand() * 0.9;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    mats.push(dummy.matrix.clone());
  }
  const geo = new THREE.ConeGeometry(0.22, 1.7, 4).translate(0, 0.85, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: '#7dbb6a',
    roughness: 0.9,
    flatShading: true,
  });
  const mesh = buildInstancedMesh(geo, mat, mats, undefined, false, true);
  if (mesh) group.add(mesh);
}

/** Floating lotus lily-pads & blossoms along the delta stream + dock lantern finials. */
function buildWaterLotus(group: THREE.Group): void {
  const rand = createSeededRandom(9407);
  const padMats: THREE.Matrix4[] = [];
  const bloomMats: THREE.Matrix4[] = [];
  const bloomCols: THREE.Color[] = [];
  const dummy = new THREE.Object3D();
  const pink = new THREE.Color('#f78fb3');
  const ivory = new THREE.Color('#fff5e6');
  let guard = 0;

  while (padMats.length < 95 && guard < 1500) {
    guard++;
    const z = 175 + rand() * 215;
    const center = -196 + 14 * Math.sin(z * 0.026);
    const half = 11 + 2.4 * Math.sin(z * 0.04);
    const x = center + (rand() - 0.5) * half * 1.45;
    if (Math.hypot(x, z) > PLAYABLE_RADIUS - 10) continue;
    const road = getRoadProximity(x, z);
    if (road.distance < road.halfWidth + 4.5) continue;
    if (getTerrainHeight(x, z) > WATER_LEVEL - 0.15) continue;

    const s = 0.7 + rand() * 0.7;
    dummy.position.set(x, WATER_LEVEL + 0.03, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(s, 1, s);
    dummy.updateMatrix();
    padMats.push(dummy.matrix.clone());

    if (rand() < 0.42) {
      dummy.position.set(x, WATER_LEVEL + 0.1, z);
      dummy.scale.set(s * 0.75, s * 0.75, s * 0.75);
      dummy.updateMatrix();
      bloomMats.push(dummy.matrix.clone());
      bloomCols.push(rand() < 0.65 ? pink : ivory);
    }
  }

  const padGeo = new THREE.CylinderGeometry(0.46, 0.48, 0.04, 7);
  const padMat = new THREE.MeshStandardMaterial({
    color: '#3f964e',
    roughness: 0.85,
    flatShading: true,
  });
  const pads = buildInstancedMesh(padGeo, padMat, padMats, undefined, false, true);
  if (pads) {
    pads.name = 'DeltaLotusPads';
    group.add(pads);
  }

  const bloomGeo = new THREE.ConeGeometry(0.18, 0.24, 5);
  const bloomMat = new THREE.MeshStandardMaterial({
    roughness: 0.6,
    flatShading: true,
  });
  const blooms = buildInstancedMesh(bloomGeo, bloomMat, bloomMats, bloomCols, false, false);
  if (blooms) {
    blooms.name = 'DeltaLotusBlooms';
    group.add(blooms);
  }
}

interface BoatRig {
  update: (elapsed: number, carX: number, carZ: number, reducedMotion: boolean) => void;
}

/** Fishing boats: wooden skiffs with gunwale trim, bamboo masts, lateen sails, and lanterns. */
function buildBoats(group: THREE.Group): BoatRig {
  const hullMat = new THREE.MeshStandardMaterial({
    color: '#e8e2d4',
    roughness: 0.85,
    flatShading: true,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#8a5d3b',
    roughness: 0.9,
    flatShading: true,
  });
  const sailMat = new THREE.MeshStandardMaterial({
    color: '#f7f1de',
    roughness: 0.8,
    flatShading: true,
  });
  const lanternMat = new THREE.MeshStandardMaterial({
    color: '#fff1b5',
    emissive: '#ffbe4f',
    emissiveIntensity: 1.3,
    roughness: 0.25,
    flatShading: true,
  });
  const boats: { mesh: THREE.Group; baseY: number; phase: number; drift: number }[] = [];
  const spots: [number, number][] = [
    [-190, 244],
    [-186, 264],
    [-184, 310],
  ];
  spots.forEach(([bx, bz], i) => {
    const hull = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 1.5, 3.6, 5).rotateX(Math.PI / 2),
      hullMat,
    );
    hull.add(body);
    const gunwale = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.14, 3.1), woodMat);
    gunwale.position.y = 0.22;
    hull.add(gunwale);
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.72, 1.0).translate(0, 0.56, -0.55),
      woodMat,
    );
    hull.add(cabin);
    const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.2), lanternMat);
    lantern.position.set(0, 0.98, -0.95);
    hull.add(lantern);
    if (i < 2) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 3.8, 5), woodMat);
      mast.position.set(0, 2.0, 0.35);
      hull.add(mast);
      const sail = new THREE.Mesh(
        new THREE.ConeGeometry(1.15, 3.2, 4).translate(0, 1.7, 0.35),
        sailMat,
      );
      sail.scale.set(0.18, 1.0, 1.25);
      hull.add(sail);
    }
    const baseY = Math.max(getTerrainHeight(bx, bz), WATER_LEVEL) + 0.35;
    hull.position.set(bx, baseY, bz);
    hull.rotation.y = i * 1.3;
    group.add(hull);
    boats.push({ mesh: hull, baseY, phase: i * 2.1, drift: 0.4 + i * 0.17 });
  });

  return {
    update(elapsed, carX, carZ, reducedMotion) {
      if (reducedMotion) return;
      const nearCar = Math.hypot(carX + 196, carZ - 300) < 240;
      if (!nearCar && boats.every((b) => Math.abs(b.mesh.position.y - b.baseY) < 0.001)) return;
      for (const b of boats) {
        b.mesh.position.y = b.baseY + Math.sin(elapsed * 1.4 + b.phase) * 0.09;
        b.mesh.rotation.z = Math.sin(elapsed * 1.1 + b.phase) * 0.045;
      }
    },
  };
}

export const deltaRegion: RegionDefinition = {
  id: 'delta',
  name: 'Delta Village',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'DeltaRegion';
    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    const entryTrimmed = trimBranchSamples(
      DELTA_ENTRY_SAMPLES,
      ROAD_HALF_WIDTH,
      COASTAL_ROUNDABOUT_SAMPLES,
    );
    const entryGeo = createRibbonGeometry(
      entryTrimmed,
      false,
      -ROAD_HALF_WIDTH,
      ROAD_HALF_WIDTH,
      0.03,
      6,
    );
    conformBranchRibbonToParents(
      entryGeo,
      [
        {
          samples: COASTAL_ROUNDABOUT_SAMPLES,
          closed: true,
          halfWidth: COASTAL_ROUNDABOUT.halfWidth,
          yOffset: 0.032,
        },
      ] satisfies BranchParentSpec[],
      2.6,
    );
    const entryPos = entryGeo.attributes.position;
    if (entryPos) {
      const coastCol = new THREE.Color('#82878d');
      const deltaCol = new THREE.Color('#b7b1a4');
      const mixed = new THREE.Color();
      const colors = new Float32Array(entryPos.count * 3);
      for (let i = 0; i < entryPos.count; i++) {
        const blend = THREE.MathUtils.smoothstep(entryPos.getZ(i), 224, 260);
        mixed.lerpColors(coastCol, deltaCol, blend);
        colors[i * 3] = mixed.r;
        colors[i * 3 + 1] = mixed.g;
        colors[i * 3 + 2] = mixed.b;
      }
      entryGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    const entryMesh = new THREE.Mesh(
      entryGeo,
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.91,
        flatShading: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    entryMesh.receiveShadow = true;
    group.add(entryMesh);

    const snowLinkSamples = trimBranchSamples(
      DELTA_SNOW_LINK_SAMPLES,
      ROAD_HALF_WIDTH,
      SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
    );
    const snowLinkGeo = conformBranchRibbonToParents(
      createRibbonGeometry(
        snowLinkSamples,
        false,
        -ROAD_HALF_WIDTH,
        ROAD_HALF_WIDTH,
        0.03,
        4,
      ),
      [
        {
          samples: SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
          closed: true,
          halfWidth: SNOW_MEADOWS_ROUNDABOUT.halfWidth,
          yOffset: 0.032,
        },
      ] satisfies BranchParentSpec[],
      2.6,
    );
    const linkPos = snowLinkGeo.attributes.position;
    if (linkPos) {
      const snowCol = new THREE.Color('#c7d5e3');
      const deltaCol = new THREE.Color('#b7b1a4');
      const mixed = new THREE.Color();
      const colors = new Float32Array(linkPos.count * 3);
      for (let i = 0; i < linkPos.count; i++) {
        const blend = THREE.MathUtils.smoothstep(linkPos.getZ(i), 180, 255);
        mixed.lerpColors(snowCol, deltaCol, blend);
        colors[i * 3] = mixed.r;
        colors[i * 3 + 1] = mixed.g;
        colors[i * 3 + 2] = mixed.b;
      }
      snowLinkGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    const snowLinkMesh = new THREE.Mesh(
      snowLinkGeo,
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.91,
        flatShading: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    snowLinkMesh.receiveShadow = true;
    group.add(snowLinkMesh);

    const rampHW = SNOW_INTERCHANGE_RAMP_HALF_WIDTH;
    const trimmedSlipRamps = [
      trimBranchSamples(
        SNOW_INTERCHANGE_SW_RAMP_SAMPLES,
        rampHW,
        SNOW_COAST_BRIDGE_SAMPLES,
        DELTA_SNOW_LINK_SAMPLES,
        0.25,
        0.25,
      ),
      trimBranchSamples(
        SNOW_INTERCHANGE_NE_RAMP_SAMPLES,
        rampHW,
        DELTA_SNOW_LINK_SAMPLES,
        SNOW_COAST_BRIDGE_SAMPLES,
        1.4,
      ),
    ];

    // Snow road curbs from Frost Peak end through the underpass, tapering cleanly as snow transitions into Delta
    const curbGeos: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1] as const) {
      curbGeos.push(
        createCurbGeometry(
          snowLinkSamples,
          false,
          ROAD_HALF_WIDTH,
          side,
          0.015,
          (a, b) =>
            a.isBridge ||
            b.isBridge ||
            a.z > 205 ||
            b.z > 205 ||
            trimmedSlipRamps.some((ramp) =>
              isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, ramp, rampHW),
            ),
          undefined,
          (a, b) => {
            let seg: [RoadSample, RoadSample] | null = [a, b];
            for (const ramp of trimmedSlipRamps) {
              seg = clipCurbOutsideRoad(seg[0], seg[1], side, ROAD_HALF_WIDTH, ramp, rampHW);
              if (!seg) return null;
            }
            return clipCurbOutsideRoad(
              seg[0],
              seg[1],
              side,
              ROAD_HALF_WIDTH,
              SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
              SNOW_MEADOWS_ROUNDABOUT.halfWidth + CURB_WIDTH,
              true,
            );
          },
        ),
      );
    }
    const mergedCurbGeo = mergeAndDisposeGeometries(curbGeos);
    if (mergedCurbGeo) {
      const curbPos = mergedCurbGeo.attributes.position;
      if (curbPos) {
        const icyCurb = new THREE.Color('#e5eff8');
        const stoneCurb = new THREE.Color('#b0a79a');
        const curbMix = new THREE.Color();
        const curbCols = new Float32Array(curbPos.count * 3);
        for (let i = 0; i < curbPos.count; i++) {
          const z = curbPos.getZ(i);
          const blend = THREE.MathUtils.smoothstep(z, 168, 204);
          curbMix.lerpColors(icyCurb, stoneCurb, blend);
          curbCols[i * 3] = curbMix.r;
          curbCols[i * 3 + 1] = curbMix.g;
          curbCols[i * 3 + 2] = curbMix.b;
          const sink = THREE.MathUtils.smoothstep(z, 196, 206) * 0.09;
          if (sink > 0) curbPos.setY(i, curbPos.getY(i) - sink);
        }
        curbPos.needsUpdate = true;
        mergedCurbGeo.setAttribute('color', new THREE.BufferAttribute(curbCols, 3));
      }
      const curbMesh = new THREE.Mesh(
        mergedCurbGeo,
        new THREE.MeshStandardMaterial({
          color: '#ffffff',
          vertexColors: true,
          roughness: 0.9,
          flatShading: true,
        }),
      );
      curbMesh.receiveShadow = true;
      group.add(curbMesh);
    }

    const dashMatrices: THREE.Matrix4[] = [];
    const snowRoundaboutEdgeSq = (SNOW_MEADOWS_ROUNDABOUT.halfWidth + 0.8) ** 2;
    const rampEdgeSq = (rampHW + 0.8) ** 2;
    collectDashedLineMatrices(dashMatrices, snowLinkSamples, false, {
      spacing: 5.4,
      yOffset: 0.032,
      skipSample: (mx, mz) =>
        minDistSqToSamples(SNOW_MEADOWS_ROUNDABOUT_SAMPLES, mx, mz) < snowRoundaboutEdgeSq ||
        trimmedSlipRamps.some((ramp) => minDistSqToSamples(ramp, mx, mz) < rampEdgeSq),
    });
    const snowDashCount = dashMatrices.length;
    const roundaboutEdgeSq = (COASTAL_ROUNDABOUT.halfWidth + 4.4) ** 2;
    collectDashedLineMatrices(dashMatrices, entryTrimmed, false, {
      spacing: 5.4,
      yOffset: 0.032,
      skipSample: (mx, mz) => {
        if (minDistSqToSamples(COASTAL_ROUNDABOUT_SAMPLES, mx, mz) < roundaboutEdgeSq) {
          return true;
        }
        const lastSnowDash = snowDashCount > 0 ? dashMatrices[snowDashCount - 1] : undefined;
        if (lastSnowDash) {
          const lx = lastSnowDash.elements[12] ?? 0;
          const lz = lastSnowDash.elements[14] ?? 0;
          if ((mx - lx) ** 2 + (mz - lz) ** 2 < 4.2 ** 2) return true;
        }
        return false;
      },
    });
    const dashes = buildInstancedDashes(
      dashMatrices,
      new THREE.MeshStandardMaterial({
        color: '#efe6cf',
        roughness: 0.8,
        flatShading: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      2.1,
      0.3,
    );
    if (dashes) group.add(dashes);

    // Footbridge parapets along the delta stream crossing
    const railGeos: THREE.BufferGeometry[] = [];
    const postMatrices: THREE.Matrix4[] = [];
    const railMat = new THREE.MeshStandardMaterial({
      color: '#8a6a4a',
      roughness: 0.9,
      flatShading: true,
    });
    for (const side of [-1, 1] as const) {
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        DELTA_SNOW_LINK_SAMPLES,
        false,
        side * (ROAD_HALF_WIDTH + 0.25),
        (a, b) => a.isBridge && b.isBridge,
        wallColliders,
      );
    }
    addMergedMesh(group, railGeos, railMat, true);
    if (postMatrices.length > 0) {
      const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.68, 6);
      const posts = buildInstancedMesh(postGeo, railMat, postMatrices);
      if (posts) group.add(posts);
    }

    buildStiltHouses(group, colliders);
    buildDocks(group, colliders);
    buildSailRock(group, colliders);
    buildPaddies(group, colliders);
    buildReeds(group);
    buildWaterLotus(group);
    const boats = buildBoats(group);

    scene.add(group);
    return {
      colliders,
      wallColliders,
      update: boats.update,
    };
  },
};
