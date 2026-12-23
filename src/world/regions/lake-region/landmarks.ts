import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import { createRibbonGeometry } from '../../shared/roadBuilder';
import {
  getTerrainHeight,
  ROAD_BASE_Y,
  ROAD_HALF_WIDTH,
  WATER_LEVEL,
  WINDMILL_POS,
  WOODEN_PIER_END_X,
  WOODEN_PIER_SAMPLES,
} from '../../terrainMath';

interface LakeLandmarksRig {
  colliders: CircleCollider[];
  wallColliders: WallCollider[];
  update: (elapsed: number, reducedMotion: boolean) => void;
}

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

/** Builds the driveable Wooden Pier & Dock, bobbing moored boats, and rotating-blade Windmill. */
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

  // Driveable Wooden Pier Deck (starts cleanly at loop outer edge; slightly below cobble edge so curved corners show crisp stones)
  const pierDeckGeo = createRibbonGeometry(
    WOODEN_PIER_SAMPLES,
    false,
    -ROAD_HALF_WIDTH,
    ROAD_HALF_WIDTH,
    0.028,
  );
  const pierDeckMesh = new THREE.Mesh(pierDeckGeo, deckMat);
  pierDeckMesh.receiveShadow = true;
  group.add(pierDeckMesh);

  // Pier substructure: timber pilings, side railings, and end-of-dock safety bollards
  const timberGeos: THREE.BufferGeometry[] = [];
  const dummy = new THREE.Object3D();

  const pierUnderBeam = new THREE.BoxGeometry(WOODEN_PIER_END_X - 205.5, 0.38, ROAD_HALF_WIDTH * 2);
  dummy.position.set((205.5 + WOODEN_PIER_END_X) * 0.5, 0.51, 0);
  dummy.rotation.set(0, 0, 0);
  dummy.updateMatrix();
  pierUnderBeam.applyMatrix4(dummy.matrix);
  timberGeos.push(pierUnderBeam);

  // Sloped under-beam supporting the pier ramp without poking through the deck
  const rampDx = 205.5 - 198.8;
  const rampDy = 0.72 - ROAD_BASE_Y;
  const rampLen = Math.hypot(rampDx, rampDy);
  const rampBeam = new THREE.BoxGeometry(rampLen, 0.28, ROAD_HALF_WIDTH * 2 - 0.1);
  dummy.position.set((198.8 + 205.5) * 0.5, (ROAD_BASE_Y + 0.72) * 0.5 - 0.16, 0);
  dummy.rotation.set(0, 0, Math.atan2(rampDy, rampDx));
  dummy.updateMatrix();
  rampBeam.applyMatrix4(dummy.matrix);
  timberGeos.push(rampBeam);
  dummy.rotation.set(0, 0, 0);

  const getPierDeckY = (px: number): number => {
    const t = Math.max(0, Math.min(1, (px - 198.6) / (205.5 - 198.6)));
    return ROAD_BASE_Y + (0.72 - ROAD_BASE_Y) * t * t * (3 - 2 * t);
  };

  // Pilings and bollards along both pier edges cleanly flush with deck elevation
  const bollardGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.88, 6);
  for (const px of [199.5, 204.5, 210, 215.5, 221, 225.5]) {
    const deckY = getPierDeckY(px);
    const pilingH = deckY + 2.75;
    const pilingGeo = new THREE.CylinderGeometry(0.2, 0.24, pilingH, 6);
    for (const side of [-1, 1] as const) {
      const pz = side * (ROAD_HALF_WIDTH - 0.15);
      const piling = pilingGeo.clone();
      dummy.position.set(px, -2.75 + pilingH * 0.5 - 0.02, pz);
      dummy.updateMatrix();
      piling.applyMatrix4(dummy.matrix);
      timberGeos.push(piling);

      const bollard = bollardGeo.clone();
      dummy.position.set(px, deckY + 0.42, pz);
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

  // Side stringer rails + end-of-pier barrier rail
  for (const side of [-1, 1] as const) {
    const railZ = side * (ROAD_HALF_WIDTH - 0.15);
    const rail = new THREE.BoxGeometry(WOODEN_PIER_END_X - 205.5, 0.16, 0.16);
    dummy.position.set((205.5 + WOODEN_PIER_END_X) * 0.5, 1.32, railZ);
    dummy.updateMatrix();
    rail.applyMatrix4(dummy.matrix);
    timberGeos.push(rail);
    wallColliders.push({
      ax: 199,
      ay: 0.72,
      az: railZ,
      bx: WOODEN_PIER_END_X,
      by: 0.72,
      bz: railZ,
      halfThickness: 0.1,
    });
  }
  const endRail = new THREE.BoxGeometry(0.24, 0.28, ROAD_HALF_WIDTH * 2);
  dummy.position.set(WOODEN_PIER_END_X - 0.15, 1.24, 0);
  dummy.updateMatrix();
  endRail.applyMatrix4(dummy.matrix);
  timberGeos.push(endRail);
  wallColliders.push({
    ax: WOODEN_PIER_END_X - 0.15,
    ay: 0.72,
    az: -(ROAD_HALF_WIDTH - 0.15),
    bx: WOODEN_PIER_END_X - 0.15,
    by: 0.72,
    bz: ROAD_HALF_WIDTH - 0.15,
    halfThickness: 0.12,
  });

  bollardGeo.dispose();

  const mergedTimber = mergeAndDisposeGeometries(timberGeos);
  if (mergedTimber) {
    const timberMesh = new THREE.Mesh(mergedTimber, timberMat);
    timberMesh.castShadow = true;
    timberMesh.receiveShadow = true;
    group.add(timberMesh);
  }

  // Moored wooden rowboats floating alongside the pier
  const boatA = createBoatMesh('#b8533e', '#d6b488');
  boatA.position.set(214, WATER_LEVEL + 0.05, -7.2);
  boatA.rotation.y = Math.PI * 0.44;
  group.add(boatA);

  const boatB = createBoatMesh('#3e6b8a', '#d6b488');
  boatB.position.set(221, WATER_LEVEL + 0.05, 7.6);
  boatB.rotation.y = -Math.PI * 0.48;
  group.add(boatB);

  // Windmill with rotating sails on the grassy knoll north of the village
  const wx = WINDMILL_POS.x;
  const wz = WINDMILL_POS.z;
  const wy = getTerrainHeight(wx, wz);

  const windmill = new THREE.Group();
  windmill.position.set(wx, wy - 0.25, wz);
  windmill.rotation.y = -0.45;

  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#888b91',
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  });
  const stuccoMat = new THREE.MeshStandardMaterial({
    color: '#f2ece0',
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
  for (const [wy, wz] of [
    [3.8, 2.85],
    [6.6, 2.48],
  ] as const) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.88, 0.14), winMat);
    win.position.set(0, wy, wz);
    windmill.add(win);
  }
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.55, 0.16), timberMat);
  door.position.set(0, 0.85, 3.55);
  windmill.add(door);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.3, 0.55, 8), timberMat);
  collar.position.y = 10.6;
  windmill.add(collar);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.65, 2.7, 8), roofMat);
  cap.position.y = 12.15;
  cap.castShadow = true;
  windmill.add(cap);

  // Rotor hub & 4 framed sails cantilevered forward on a drive beam to clear the tapered tower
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
      }
    },
  };
}
