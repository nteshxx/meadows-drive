import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import { getNanoPlasterTexture, getWayfindingSignTexture } from '../../shared/detailTextures';
import { mergeAndDisposeGeometries, pushTransformedGeometry } from '../../shared/geometryMerge';
import {
  conformBranchRibbonToParents,
  createRibbonGeometry,
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  getTerrainHeight,
  LAKE_PIER_SAMPLES,
  LAKEFRONT_LOOP_SAMPLES,
  ROAD_BASE_Y,
  ROAD_HALF_WIDTH,
  WATER_LEVEL,
  WINDMILL_POS,
} from '../../terrainMath';

interface LakeLandmarksRig {
  colliders: CircleCollider[];
  wallColliders: WallCollider[];
  update: (elapsed: number, reducedMotion: boolean) => void;
}

const PIER_HALF_WIDTH = 3.4;
const PIER_START_X = 138;
const PIER_END_X = 164;
const PIER_Z = -28;

function createWoodPlankTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#9b6e44';
    ctx.fillRect(0, 0, size, size);

    const tones = ['#8f633b', '#a5774b', '#835935', '#9d6f45'];
    for (let y = 0; y < size; y += 16) {
      ctx.fillStyle = tones[(y / 16) % tones.length] ?? '#9b6e44';
      ctx.fillRect(0, y, size, 14);
      ctx.fillStyle = '#5c3c22';
      ctx.fillRect(0, y + 14, size, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBoatMesh(hullColor: string, trimColor: string): THREE.Group {
  const boat = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({
    color: hullColor,
    roughness: 0.85,
    metalness: 0.04,
    flatShading: true,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: trimColor,
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
  });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.58, 4.2), hullMat);
  hull.position.y = 0.2;
  hull.castShadow = true;
  hull.receiveShadow = true;
  boat.add(hull);

  const bow = new THREE.Mesh(new THREE.ConeGeometry(0.92, 1.35, 4), hullMat);
  bow.rotation.x = Math.PI * 0.5;
  bow.rotation.y = Math.PI * 0.25;
  bow.scale.set(1.25, 0.45, 1.0);
  bow.position.set(0, 0.22, 2.55);
  bow.castShadow = true;
  boat.add(bow);

  const benchGeo = new THREE.BoxGeometry(1.5, 0.1, 0.38);
  for (const bz of [-0.9, 0.4]) {
    const bench = new THREE.Mesh(benchGeo, trimMat);
    bench.position.set(0, 0.5, bz);
    boat.add(bench);
  }

  return boat;
}

function addScenicDock(
  deckGeos: THREE.BufferGeometry[],
  timberGeos: THREE.BufferGeometry[],
  colliders: CircleCollider[],
  x: number,
  z: number,
  yaw: number,
  length: number,
  width: number,
): void {
  const dockY = WATER_LEVEL + 0.55;
  const mat = new THREE.Matrix4()
    .makeTranslation(x, dockY, z)
    .multiply(new THREE.Matrix4().makeRotationY(yaw));

  pushTransformedGeometry(
    deckGeos,
    new THREE.BoxGeometry(width, 0.14, length).translate(0, 0, length * 0.5),
    mat,
  );

  for (const sz of [0.22 * length, 0.58 * length, 0.94 * length]) {
    for (const side of [-1, 1] as const) {
      const sx = side * (width * 0.44);
      pushTransformedGeometry(
        timberGeos,
        new THREE.CylinderGeometry(0.14, 0.17, 2.6, 6).translate(sx, -0.85, sz),
        mat,
      );
      const wp = new THREE.Vector3(sx, dockY, sz).applyMatrix4(mat);
      colliders.push({ x: wp.x, z: wp.z, radius: 0.28, minY: -2.6, maxY: dockY + 0.6 });
    }
  }
}

/** Builds the driveable main lake pier, scenic docks, moored boats, and rotating Windmill. */
export function createLakeLandmarks(scene: THREE.Scene): LakeLandmarksRig {
  const group = new THREE.Group();
  group.name = 'LakeLandmarks';
  const colliders: CircleCollider[] = [];
  const wallColliders: WallCollider[] = [];

  const timberMat = new THREE.MeshStandardMaterial({
    color: '#775030',
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
  });
  const plankTex = createWoodPlankTexture();
  const deckMat = new THREE.MeshStandardMaterial({
    map: plankTex,
    roughness: 0.88,
    metalness: 0.02,
  });

  // Driveable Wooden Pier Deck on the NW lake shore (trimmed & conformed flush against Lakefront Loop edge)
  const trimmedPierSamples = trimBranchSamples(
    LAKE_PIER_SAMPLES,
    PIER_HALF_WIDTH,
    LAKEFRONT_LOOP_SAMPLES,
  );
  const pierDeckGeo = conformBranchRibbonToParents(
    createRibbonGeometry(trimmedPierSamples, false, -PIER_HALF_WIDTH, PIER_HALF_WIDTH, 0.028, 3),
    [
      {
        samples: LAKEFRONT_LOOP_SAMPLES,
        closed: true,
        halfWidth: ROAD_HALF_WIDTH,
        yOffset: 0.03,
      },
    ],
    1.8,
  );
  const pierDeckMesh = new THREE.Mesh(pierDeckGeo, deckMat);
  pierDeckMesh.receiveShadow = true;
  group.add(pierDeckMesh);

  const timberGeos: THREE.BufferGeometry[] = [];
  const dockDeckGeos: THREE.BufferGeometry[] = [];
  const dummy = new THREE.Object3D();

  const pierUnderBeam = new THREE.BoxGeometry(PIER_END_X - 147.5, 0.36, PIER_HALF_WIDTH * 2);
  dummy.position.set((147.5 + PIER_END_X) * 0.5, 0.48, PIER_Z);
  dummy.rotation.set(0, 0, 0);
  dummy.updateMatrix();
  pierUnderBeam.applyMatrix4(dummy.matrix);
  timberGeos.push(pierUnderBeam);

  const rampDx = 147.5 - 142.8;
  const rampDy = 0.68 - ROAD_BASE_Y;
  const rampBeam = new THREE.BoxGeometry(
    Math.hypot(rampDx, rampDy),
    0.26,
    PIER_HALF_WIDTH * 2 - 0.1,
  );
  dummy.position.set((142.8 + 147.5) * 0.5, (ROAD_BASE_Y + 0.68) * 0.5 - 0.16, PIER_Z);
  dummy.rotation.set(0, 0, Math.atan2(rampDy, rampDx));
  dummy.updateMatrix();
  rampBeam.applyMatrix4(dummy.matrix);
  timberGeos.push(rampBeam);
  dummy.rotation.set(0, 0, 0);

  const getPierDeckY = (px: number): number => {
    const t = Math.max(0, Math.min(1, (px - 142.8) / (150.5 - 142.8)));
    return ROAD_BASE_Y + (0.68 - ROAD_BASE_Y) * t * t * (3 - 2 * t);
  };

  const bollardGeo = new THREE.CylinderGeometry(0.16, 0.2, 0.84, 6);
  for (const px of [144.4, 147.5, 151.5, 156, 160, 163.5]) {
    const deckY = getPierDeckY(px);
    const pilingH = deckY + 2.75;
    const pilingGeo = new THREE.CylinderGeometry(0.18, 0.22, pilingH, 6);
    for (const side of [-1, 1] as const) {
      const pz = PIER_Z + side * (PIER_HALF_WIDTH - 0.15);
      const piling = pilingGeo.clone();
      dummy.position.set(px, -2.75 + pilingH * 0.5 - 0.02, pz);
      dummy.updateMatrix();
      piling.applyMatrix4(dummy.matrix);
      timberGeos.push(piling);

      const bollard = bollardGeo.clone();
      dummy.position.set(px, deckY + 0.4, pz);
      dummy.updateMatrix();
      bollard.applyMatrix4(dummy.matrix);
      timberGeos.push(bollard);

      colliders.push({
        x: px,
        z: pz,
        radius: 0.24,
        minY: -2.8,
        maxY: deckY - 0.08,
      });
    }
    pilingGeo.dispose();
  }

  for (const side of [-1, 1] as const) {
    const railZ = PIER_Z + side * (PIER_HALF_WIDTH - 0.15);
    const rail = new THREE.BoxGeometry(PIER_END_X - 145.5, 0.16, 0.16);
    dummy.position.set((145.5 + PIER_END_X) * 0.5, 1.26, railZ);
    dummy.updateMatrix();
    rail.applyMatrix4(dummy.matrix);
    timberGeos.push(rail);
    wallColliders.push({
      ax: PIER_START_X + 5.5,
      ay: 0.68,
      az: railZ,
      bx: PIER_END_X,
      by: 0.68,
      bz: railZ,
      halfThickness: 0.1,
    });
  }
  const endRail = new THREE.BoxGeometry(0.24, 0.28, PIER_HALF_WIDTH * 2);
  dummy.position.set(PIER_END_X - 0.15, 1.2, PIER_Z);
  dummy.updateMatrix();
  endRail.applyMatrix4(dummy.matrix);
  timberGeos.push(endRail);
  wallColliders.push({
    ax: PIER_END_X - 0.15,
    ay: 0.68,
    az: PIER_Z - (PIER_HALF_WIDTH - 0.15),
    bx: PIER_END_X - 0.15,
    by: 0.68,
    bz: PIER_Z + (PIER_HALF_WIDTH - 0.15),
    halfThickness: 0.12,
  });
  bollardGeo.dispose();

  // Scenic boat docks around the lake + private beachfront docks in the southern cove
  addScenicDock(dockDeckGeos, timberGeos, colliders, 232, -47, -Math.PI * 0.78, 12, 2.4);
  addScenicDock(dockDeckGeos, timberGeos, colliders, 240, -24, -Math.PI * 0.5, 13, 2.6);
  addScenicDock(dockDeckGeos, timberGeos, colliders, 228, 0, -Math.PI * 0.22, 12, 2.4);
  addScenicDock(dockDeckGeos, timberGeos, colliders, 194, 110, 0, 12, 2.2);
  addScenicDock(dockDeckGeos, timberGeos, colliders, 218, 110, 0, 13, 2.2);
  addScenicDock(dockDeckGeos, timberGeos, colliders, 242, 110, 0, 12, 2.2);

  const mergedDeck = mergeAndDisposeGeometries(dockDeckGeos);
  if (mergedDeck) {
    const mesh = new THREE.Mesh(mergedDeck, deckMat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    group.add(mesh);
  }

  const mergedTimber = mergeAndDisposeGeometries(timberGeos);
  if (mergedTimber) {
    const timberMesh = new THREE.Mesh(mergedTimber, timberMat);
    timberMesh.castShadow = true;
    timberMesh.receiveShadow = true;
    group.add(timberMesh);
  }

  // Moored wooden rowboats floating alongside the piers
  const boatA = createBoatMesh('#b8533e', '#d6b488');
  boatA.position.set(159, WATER_LEVEL + 0.05, -22.2);
  boatA.rotation.y = Math.PI * 0.44;
  group.add(boatA);

  const boatB = createBoatMesh('#3e6b8a', '#d6b488');
  boatB.position.set(231, WATER_LEVEL + 0.05, -21);
  boatB.rotation.y = -Math.PI * 0.46;
  group.add(boatB);

  const boatC = createBoatMesh('#d9933b', '#f2e6d0');
  boatC.position.set(223, WATER_LEVEL + 0.05, -6.5);
  boatC.rotation.y = Math.PI * 0.25;
  group.add(boatC);

  // Windmill with rotating sails on the grassy knoll NW of the lake
  const wx = WINDMILL_POS.x;
  const wz = WINDMILL_POS.z;
  const wy = getTerrainHeight(wx, wz);

  const windmill = new THREE.Group();
  windmill.position.set(wx, wy - 0.25, wz);
  windmill.rotation.y = -0.45;

  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#888b91',
    map: getNanoPlasterTexture(),
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  });
  const stuccoMat = new THREE.MeshStandardMaterial({
    color: '#f2ece0',
    map: getNanoPlasterTexture(),
    roughness: 0.85,
    metalness: 0.02,
    flatShading: true,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: '#434b54',
    roughness: 0.84,
    metalness: 0.06,
    flatShading: true,
  });
  const sailMat = new THREE.MeshStandardMaterial({
    color: '#faf6ec',
    roughness: 0.8,
    metalness: 0,
    flatShading: true,
  });

  const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.8, 1.9, 8), stoneMat);
  basePlinth.position.y = 0.95;
  basePlinth.castShadow = true;
  basePlinth.receiveShadow = true;
  windmill.add(basePlinth);

  const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 3.2, 8.6, 8), stuccoMat);
  tower.position.y = 1.9 + 4.3;
  tower.castShadow = true;
  tower.receiveShadow = true;
  windmill.add(tower);

  const winMat = new THREE.MeshStandardMaterial({
    color: '#ffe8a3',
    emissive: '#ffd27d',
    emissiveIntensity: 0.45,
    roughness: 0.25,
    flatShading: true,
  });
  for (const [winY, winZ] of [
    [3.8, 2.85],
    [6.6, 2.48],
  ] as const) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.88, 0.14), winMat);
    win.position.set(0, winY, winZ);
    windmill.add(win);
  }
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.55, 0.16), timberMat);
  door.position.set(0, 0.85, 3.55);
  windmill.add(door);

  // Stone entrance archway surround & warm pier lanterns at main dock bollards
  const doorArch = new THREE.Mesh(new THREE.BoxGeometry(1.38, 1.85, 0.22), stoneMat);
  doorArch.position.set(0, 0.92, 3.46);
  windmill.add(doorArch);

  const lanternEmissiveMat = new THREE.MeshStandardMaterial({
    color: '#fff1ba',
    emissive: '#ffbe4f',
    emissiveIntensity: 1.35,
    roughness: 0.2,
    flatShading: true,
  });
  for (const side of [-1, 1] as const) {
    const lanternCap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.28), lanternEmissiveMat);
    lanternCap.position.set(PIER_END_X - 0.15, 1.48, PIER_Z + side * (PIER_HALF_WIDTH - 0.15));
    group.add(lanternCap);
  }

  // Timber Harbor Welcome Archway spanning cleanly outside the Main Pier deck edges (y=4.45m clearance)
  {
    const archX = 147.5;
    const archDeckY = 0.65;
    const postH = 6.95;
    const sideOffset = PIER_HALF_WIDTH + 0.24;
    const archZSpan = sideOffset * 2;
    const harborMat = new THREE.MeshStandardMaterial({
      color: '#5c3c22',
      roughness: 0.88,
      flatShading: true,
    });
    for (const side of [-1, 1] as const) {
      const upright = new THREE.Mesh(new THREE.BoxGeometry(0.28, postH, 0.28), harborMat);
      upright.position.set(archX, archDeckY + 4.1 - postH * 0.5, PIER_Z + side * sideOffset);
      upright.castShadow = true;
      group.add(upright);
    }
    const crossBeam = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.36, archZSpan + 0.5),
      harborMat,
    );
    crossBeam.position.set(archX, archDeckY + 4.1, PIER_Z);
    crossBeam.castShadow = true;
    group.add(crossBeam);

    const signMat = new THREE.MeshStandardMaterial({
      map: getWayfindingSignTexture('LAKEWOOD MARINA', 'SCENIC TIMBER PIER', '#f5b942', '#173742'),
      roughness: 0.5,
    });
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.25, 4.6), harborMat);
    board.position.set(archX, archDeckY + 4.65, PIER_Z);
    group.add(board);
    const signFaceGeo = new THREE.PlaneGeometry(4.4, 1.12);
    for (const dir of [-1, 1] as const) {
      const sf = new THREE.Mesh(signFaceGeo, signMat);
      sf.position.set(archX + dir * 0.095, archDeckY + 4.65, PIER_Z);
      sf.rotation.y = dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      group.add(sf);
    }
  }

  // Octagonal timber observation balcony encircling the mid-tower
  const galleryDeck = new THREE.Mesh(new THREE.CylinderGeometry(3.45, 3.35, 0.22, 8), timberMat);
  galleryDeck.position.y = 6.2;
  galleryDeck.castShadow = true;
  galleryDeck.receiveShadow = true;
  windmill.add(galleryDeck);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const gPost = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.72, 0.14), timberMat);
    gPost.position.set(Math.cos(a) * 3.15, 6.62, Math.sin(a) * 3.15);
    windmill.add(gPost);
  }

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.3, 0.55, 8), timberMat);
  collar.position.y = 10.6;
  windmill.add(collar);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.65, 2.7, 8), roofMat);
  cap.position.y = 12.15;
  cap.castShadow = true;
  windmill.add(cap);

  const rotorPivot = new THREE.Group();
  rotorPivot.position.set(0, 9.6, 3.35);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.9, 6), timberMat);
  hub.rotation.x = Math.PI * 0.5;
  hub.position.z = -0.65;
  rotorPivot.add(hub);

  const sparGeo = new THREE.BoxGeometry(0.22, 6.2, 0.18);
  const sailGeo = new THREE.BoxGeometry(1.45, 4.9, 0.08);

  for (let i = 0; i < 4; i++) {
    const bladeGroup = new THREE.Group();
    bladeGroup.rotation.z = (i * Math.PI) / 2;

    const spar = new THREE.Mesh(sparGeo, timberMat);
    spar.position.set(0, 3.1, 0);
    spar.castShadow = true;
    bladeGroup.add(spar);

    const sail = new THREE.Mesh(sailGeo, sailMat);
    sail.position.set(0.78, 3.55, 0.06);
    sail.rotation.y = 0.14;
    sail.castShadow = true;
    bladeGroup.add(sail);

    rotorPivot.add(bladeGroup);
  }

  windmill.add(rotorPivot);
  group.add(windmill);
  colliders.push({ x: wx, z: wz, radius: 3.6 });

  scene.add(group);

  return {
    colliders,
    wallColliders,
    update(elapsed, reducedMotion) {
      if (!reducedMotion) {
        rotorPivot.rotation.z = -elapsed * 0.72;
        boatA.position.y = WATER_LEVEL + 0.05 + Math.sin(elapsed * 1.6) * 0.06;
        boatA.rotation.z = Math.sin(elapsed * 1.3) * 0.04;
        boatB.position.y = WATER_LEVEL + 0.05 + Math.sin(elapsed * 1.4 + 1.5) * 0.06;
        boatB.rotation.z = Math.cos(elapsed * 1.2) * 0.04;
        boatC.position.y = WATER_LEVEL + 0.05 + Math.sin(elapsed * 1.5 + 2.8) * 0.06;
        boatC.rotation.z = Math.sin(elapsed * 1.25 + 1.0) * 0.04;
      }
    },
  };
}
