import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import { buildVillageBuildings } from '../../shared/buildingFactory';
import { buildPineTrees, type PropPlacement } from '../../shared/foliageFactory';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import {
  createSeededRandom,
  getTerrainHeight,
  SNOW_CABIN_POS,
  SNOW_TUNNEL_END_Z,
  SNOW_TUNNEL_FLOOR_Y,
  SNOW_TUNNEL_START_Z,
  SNOW_TUNNEL_VAULT_RADIUS,
  SNOW_TUNNEL_X,
  SNOWMAN_PLAZA,
  YETI_CAVE_POS,
} from '../../terrainMath';

interface SnowmanSpec {
  x: number;
  z: number;
  yaw: number;
  scale: number;
  scarfColor: string;
}

function createSnowmanMesh(spec: SnowmanSpec): THREE.Group {
  const snowman = new THREE.Group();
  const baseY = getTerrainHeight(spec.x, spec.z);
  snowman.position.set(spec.x, baseY - 0.08, spec.z);
  snowman.rotation.y = spec.yaw;
  snowman.scale.setScalar(spec.scale);

  const snowMat = new THREE.MeshStandardMaterial({
    color: '#f5faff',
    roughness: 0.85,
    metalness: 0.02,
    flatShading: true,
  });
  const coalMat = new THREE.MeshStandardMaterial({
    color: '#1f242b',
    roughness: 0.75,
    metalness: 0.08,
    flatShading: true,
  });
  const carrotMat = new THREE.MeshStandardMaterial({
    color: '#f27820',
    roughness: 0.72,
    metalness: 0,
    flatShading: true,
  });
  const scarfMat = new THREE.MeshStandardMaterial({
    color: spec.scarfColor,
    roughness: 0.85,
    metalness: 0,
    flatShading: true,
  });
  const stickMat = new THREE.MeshStandardMaterial({
    color: '#5f4128',
    roughness: 0.94,
    metalness: 0,
    flatShading: true,
  });

  // 3 stacked faceted snowballs
  const bottom = new THREE.Mesh(new THREE.IcosahedronGeometry(1.05, 1), snowMat);
  bottom.position.y = 0.92;
  bottom.castShadow = true;
  bottom.receiveShadow = true;
  snowman.add(bottom);

  const torso = new THREE.Mesh(new THREE.IcosahedronGeometry(0.78, 1), snowMat);
  torso.position.y = 2.35;
  torso.castShadow = true;
  torso.receiveShadow = true;
  snowman.add(torso);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.56, 1), snowMat);
  head.position.y = 3.45;
  head.castShadow = true;
  head.receiveShadow = true;
  snowman.add(head);

  // Carrot nose
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.56, 6), carrotMat);
  nose.rotation.x = Math.PI * 0.5;
  nose.position.set(0, 3.45, 0.74);
  snowman.add(nose);

  // Coal eyes & torso buttons
  const dotGeo = new THREE.IcosahedronGeometry(0.065, 0);
  for (const ex of [-0.18, 0.18]) {
    const eye = new THREE.Mesh(dotGeo, coalMat);
    eye.position.set(ex, 3.6, 0.5);
    snowman.add(eye);
  }
  for (const by of [2.15, 2.42, 2.68]) {
    const btn = new THREE.Mesh(dotGeo, coalMat);
    btn.position.set(0, by, 0.74);
    snowman.add(btn);
  }

  // Knitted scarf collar + tail
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.58, 0.24, 8), scarfMat);
  collar.position.y = 2.95;
  snowman.add(collar);

  const scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.78, 0.14), scarfMat);
  scarfTail.position.set(0.32, 2.58, 0.45);
  scarfTail.rotation.z = -0.22;
  snowman.add(scarfTail);

  // Top hat + hat band
  const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.1, 8), coalMat);
  hatBrim.position.y = 3.92;
  hatBrim.castShadow = true;
  snowman.add(hatBrim);

  const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.16, 8), scarfMat);
  hatBand.position.y = 4.04;
  snowman.add(hatBand);

  const hatCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.62, 8), coalMat);
  hatCrown.position.y = 4.38;
  hatCrown.castShadow = true;
  snowman.add(hatCrown);

  // Stick arms
  const armGeo = new THREE.CylinderGeometry(0.05, 0.07, 1.35, 5);
  for (const side of [-1, 1] as const) {
    const arm = new THREE.Mesh(armGeo, stickMat);
    arm.position.set(side * 1.05, 2.45, 0.08);
    arm.rotation.z = side * -1.12;
    arm.castShadow = true;
    snowman.add(arm);
  }

  return snowman;
}

/** Builds the snow-capped Yeti Cave cavern, glowing ice crystals, giant footprints, and animated Yeti. */
function buildYetiCave(
  parent: THREE.Group,
  colliders: CircleCollider[],
): (elapsed: number, reducedMotion: boolean) => void {
  const cx = YETI_CAVE_POS.x;
  const cz = YETI_CAVE_POS.z;
  const yaw = Math.PI * 0.5;
  const baseY = getTerrainHeight(cx + 4, cz);

  const cave = new THREE.Group();
  cave.position.set(cx, baseY - 0.35, cz);
  cave.rotation.y = yaw;

  const rockMat = new THREE.MeshStandardMaterial({
    color: '#63707d',
    roughness: 0.94,
    metalness: 0.04,
    flatShading: true,
  });
  const darkCaveMat = new THREE.MeshStandardMaterial({
    color: '#181e28',
    roughness: 0.96,
    metalness: 0.02,
    flatShading: true,
  });
  const snowCapMat = new THREE.MeshStandardMaterial({
    color: '#eef6ff',
    roughness: 0.86,
    metalness: 0.02,
    flatShading: true,
  });
  const iceMat = new THREE.MeshStandardMaterial({
    color: '#a8e6ff',
    emissive: '#38bdf8',
    emissiveIntensity: 0.45,
    roughness: 0.2,
    metalness: 0.15,
    flatShading: true,
  });

  const rockGeos: THREE.BufferGeometry[] = [];
  const snowGeos: THREE.BufferGeometry[] = [];
  const iceGeos: THREE.BufferGeometry[] = [];

  // Cavern floor stone apron
  pushTransformedGeometry(
    rockGeos,
    new THREE.CylinderGeometry(6.8, 7.6, 0.55, 10),
    new THREE.Matrix4().makeTranslation(0, 0.22, -0.4),
  );

  // Outer mountain-rock shell forming left wall, right wall, rear dome, and arch roof (leaving +Z mouth open)
  const rockBlocks: readonly [number, number, number, number, number, number, number][] = [
    // [x, y, z, radius, sx, sy, sz]
    [-5.0, 2.3, 1.4, 2.8, 1.05, 1.2, 1.3],
    [5.0, 2.3, 1.4, 2.8, 1.05, 1.2, 1.3],
    [-5.4, 2.8, -2.0, 3.2, 1.15, 1.3, 1.35],
    [5.4, 2.8, -2.0, 3.2, 1.15, 1.3, 1.35],
    [-3.6, 3.6, -5.2, 3.6, 1.2, 1.4, 1.25],
    [3.6, 3.6, -5.2, 3.6, 1.2, 1.4, 1.25],
    [0.0, 4.2, -5.8, 4.2, 1.3, 1.45, 1.15],
    [-2.4, 5.9, -2.0, 3.4, 1.15, 0.9, 1.3],
    [2.4, 5.9, -2.0, 3.4, 1.15, 0.9, 1.3],
    [0.0, 6.7, -1.5, 3.6, 1.4, 0.85, 1.4],
    [-2.8, 5.0, 2.2, 2.2, 1.1, 0.85, 0.9],
    [2.8, 5.0, 2.2, 2.2, 1.1, 0.85, 0.9],
    [0.0, 5.7, 2.6, 2.5, 1.3, 0.72, 0.95],
  ];
  for (const [bx, by, bz, r, sx, sy, sz] of rockBlocks) {
    pushTransformedGeometry(
      rockGeos,
      new THREE.DodecahedronGeometry(r, 0).scale(sx, sy, sz),
      new THREE.Matrix4()
        .makeTranslation(bx, by, bz)
        .multiply(new THREE.Matrix4().makeRotationY((bx + bz) * 0.35)),
    );
  }

  // Thick faceted snowdrifts crowning the cave roof and flanking boulders
  const snowCaps: readonly [number, number, number, number, number, number, number][] = [
    [0.0, 8.2, -2.4, 4.4, 1.45, 0.62, 1.45],
    [-3.6, 6.9, -2.6, 3.1, 1.2, 0.55, 1.25],
    [3.6, 6.9, -2.6, 3.1, 1.2, 0.55, 1.25],
    [0.0, 6.7, 2.1, 2.9, 1.35, 0.48, 0.95],
    [-5.8, 4.3, 1.2, 2.4, 1.1, 0.45, 1.2],
    [5.8, 4.3, 1.2, 2.4, 1.1, 0.45, 1.2],
  ];
  for (const [sxPos, syPos, szPos, r, sx, sy, sz] of snowCaps) {
    pushTransformedGeometry(
      snowGeos,
      new THREE.IcosahedronGeometry(r, 1).scale(sx, sy, sz),
      new THREE.Matrix4().makeTranslation(sxPos, syPos, szPos),
    );
  }

  // Dark cavern interior back wall & inner vault lining
  const caveBack = new THREE.Mesh(new THREE.BoxGeometry(6.6, 4.8, 1.6), darkCaveMat);
  caveBack.position.set(0, 2.3, -3.5);
  cave.add(caveBack);

  const innerVault = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 3.4, 6.2, 10, 1, true, 0, Math.PI),
    darkCaveMat,
  );
  innerVault.rotation.z = Math.PI * 0.5;
  innerVault.rotation.y = Math.PI * 0.5;
  innerVault.position.set(0, 1.6, -0.4);
  cave.add(innerVault);

  // Hanging icicles across the upper arch lip
  for (const [ix, iy, iz, h, r] of [
    [-2.0, 4.25, 2.8, 1.15, 0.18],
    [-1.1, 4.55, 2.9, 1.45, 0.22],
    [-0.1, 4.65, 2.95, 1.25, 0.2],
    [0.95, 4.5, 2.85, 1.5, 0.22],
    [1.95, 4.2, 2.75, 1.05, 0.17],
  ] as const) {
    pushTransformedGeometry(
      iceGeos,
      new THREE.ConeGeometry(r, h, 5).rotateX(Math.PI),
      new THREE.Matrix4().makeTranslation(ix, iy - h * 0.5, iz),
    );
  }

  // Glowing ice crystal clusters inside the cave interior
  for (const [kx, kz, h, tilt] of [
    [-1.7, -1.8, 1.4, 0.25],
    [-1.2, -2.1, 0.95, -0.18],
    [1.6, -1.9, 1.35, -0.22],
    [1.1, -2.2, 0.85, 0.2],
  ] as const) {
    pushTransformedGeometry(
      iceGeos,
      new THREE.ConeGeometry(0.32, h, 5).translate(0, h * 0.5, 0),
      new THREE.Matrix4()
        .makeTranslation(kx, 0.45, kz)
        .multiply(new THREE.Matrix4().makeRotationZ(tilt)),
    );
  }

  addMergedMesh(cave, rockGeos, rockMat, true, true);
  addMergedMesh(cave, snowGeos, snowCapMat, true, true);
  addMergedMesh(cave, iceGeos, iceMat, false, false);

  // Subtle cyan ice glow inside the cave mouth (lightweight, no shadow casting)
  const caveLight = new THREE.PointLight('#7ce8ff', 10, 20, 1.4);
  caveLight.position.set(0, 2.4, -0.2);
  caveLight.castShadow = false;
  cave.add(caveLight);

  // Giant low-poly Yeti standing beside the cave mouth
  const yeti = new THREE.Group();
  yeti.position.set(2.3, 0.48, 3.6);
  yeti.rotation.y = -0.35;

  const furMat = new THREE.MeshStandardMaterial({
    color: '#f4f9ff',
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: '#88a7c7',
    roughness: 0.78,
    metalness: 0.04,
    flatShading: true,
  });
  const hornMat = new THREE.MeshStandardMaterial({
    color: '#dfd0b2',
    roughness: 0.7,
    flatShading: true,
  });
  const eyeGlowMat = new THREE.MeshStandardMaterial({
    color: '#aef6ff',
    emissive: '#38e8ff',
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  // Legs
  for (const lx of [-0.55, 0.55]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.1, 0.75), furMat);
    leg.position.set(lx, 0.55, 0);
    leg.castShadow = true;
    yeti.add(leg);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.35, 1.0), skinMat);
    foot.position.set(lx, 0.18, 0.16);
    yeti.add(foot);
  }

  // Broad hunched upper body + chest
  const body = new THREE.Group();
  body.position.set(0, 1.1, 0);
  yeti.add(body);

  const torso = new THREE.Mesh(
    new THREE.DodecahedronGeometry(1.18, 0).scale(1.15, 1.05, 0.9),
    furMat,
  );
  torso.position.set(0, 0.95, 0);
  torso.castShadow = true;
  body.add(torso);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.72, 0), furMat);
  head.position.set(0, 2.15, 0.25);
  head.castShadow = true;
  body.add(head);

  const face = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.65, 0.35), skinMat);
  face.position.set(0, 2.12, 0.72);
  body.add(face);

  for (const ex of [-0.22, 0.22]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.08), eyeGlowMat);
    eye.position.set(ex, 2.24, 0.9);
    body.add(eye);
  }

  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.16, 0.1), darkCaveMat);
  mouth.position.set(0, 1.94, 0.89);
  body.add(mouth);

  // Curved horns
  for (const side of [-1, 1] as const) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.62, 5), hornMat);
    horn.position.set(side * 0.56, 2.68, 0.22);
    horn.rotation.z = side * -0.58;
    horn.rotation.x = 0.25;
    horn.castShadow = true;
    body.add(horn);
  }

  // Heavy muscular arms
  const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.65, 0.58), furMat);
  leftArm.position.set(-1.38, 1.05, 0.18);
  leftArm.rotation.z = 0.18;
  leftArm.rotation.x = -0.25;
  leftArm.castShadow = true;
  body.add(leftArm);

  const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.65, 0.58), furMat);
  rightArm.position.set(1.38, 1.15, 0.25);
  rightArm.rotation.z = -0.28;
  rightArm.rotation.x = -0.45;
  rightArm.castShadow = true;
  body.add(rightArm);

  cave.add(yeti);

  // Giant Yeti footprints leading out into the snowy field (+Z in cave space)
  const footprintMat = new THREE.MeshStandardMaterial({
    color: '#9fb4ca',
    roughness: 0.95,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const printGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const pz = 6.0 + i * 2.7;
    const px = (i % 2 === 0 ? -0.9 : 0.9) + Math.sin(i * 0.6) * 0.4;
    const worldAngle = -yaw;
    const wx = cx + px * Math.cos(worldAngle) - pz * Math.sin(worldAngle);
    const wz = cz + px * Math.sin(worldAngle) + pz * Math.cos(worldAngle);
    const localY = getTerrainHeight(wx, wz) - (baseY - 0.35) + 0.04;
    pushTransformedGeometry(
      printGeos,
      new THREE.CylinderGeometry(0.45, 0.48, 0.08, 6).scale(0.85, 1, 1.3),
      new THREE.Matrix4().makeTranslation(px, localY, pz),
    );
  }
  addMergedMesh(cave, printGeos, footprintMat, false, true);

  // Weathered wooden warning signpost beside the footprints
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#6e4d32',
    roughness: 0.92,
    flatShading: true,
  });
  const signGroup = new THREE.Group();
  const signLocalX = -4.2;
  const signLocalZ = 7.4;
  const signWorldX = cx + signLocalX * Math.cos(-yaw) - signLocalZ * Math.sin(-yaw);
  const signWorldZ = cz + signLocalX * Math.sin(-yaw) + signLocalZ * Math.cos(-yaw);
  const signLocalY = getTerrainHeight(signWorldX, signWorldZ) - (baseY - 0.35);
  signGroup.position.set(signLocalX, signLocalY, signLocalZ);
  signGroup.rotation.y = 0.25;

  const signPost = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.2, 0.24), woodMat);
  signPost.position.y = 1.1;
  signPost.castShadow = true;
  signGroup.add(signPost);

  const signCanvas = document.createElement('canvas');
  signCanvas.width = 256;
  signCanvas.height = 128;
  const sCtx = signCanvas.getContext('2d');
  if (sCtx) {
    sCtx.fillStyle = '#d9b57e';
    sCtx.fillRect(0, 0, 256, 128);
    sCtx.strokeStyle = '#5c3c22';
    sCtx.lineWidth = 10;
    sCtx.strokeRect(5, 5, 246, 118);
    sCtx.fillStyle = '#3b1f10';
    sCtx.textAlign = 'center';
    sCtx.textBaseline = 'middle';
    sCtx.font = 'bold 34px system-ui, sans-serif';
    sCtx.fillText('YETI CAVE', 128, 46);
    sCtx.fillStyle = '#b91c1c';
    sCtx.font = 'bold 24px system-ui, sans-serif';
    sCtx.fillText('KEEP OUT!', 128, 88);
  }
  const signTex = new THREE.CanvasTexture(signCanvas);
  signTex.colorSpace = THREE.SRGBColorSpace;
  const signFaceMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.75 });
  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.85, 0.34), [
    woodMat,
    woodMat,
    woodMat,
    woodMat,
    signFaceMat,
    signFaceMat,
  ]);
  signBoard.position.y = 1.85;
  signBoard.castShadow = true;
  signGroup.add(signBoard);
  cave.add(signGroup);

  parent.add(cave);

  // Transform local cave colliders (walls, rear dome, Yeti, and signpost) into world coordinates
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const addLocalCollider = (lx: number, lz: number, radius: number) => {
    colliders.push({
      x: cx + lx * cosY + lz * sinY,
      z: cz - lx * sinY + lz * cosY,
      radius,
    });
  };
  addLocalCollider(-5.0, 1.0, 2.9);
  addLocalCollider(5.0, 1.0, 2.9);
  addLocalCollider(-4.6, -2.5, 3.3);
  addLocalCollider(4.6, -2.5, 3.3);
  addLocalCollider(0.0, -5.0, 3.8);
  addLocalCollider(2.3, 3.6, 1.5);
  addLocalCollider(signLocalX, signLocalZ, 0.45);

  return (elapsed, reducedMotion) => {
    if (reducedMotion) return;
    body.position.y = 1.1 + Math.sin(elapsed * 2.2) * 0.06;
    rightArm.rotation.x = -0.45 + Math.sin(elapsed * 2.6) * 0.18;
    leftArm.rotation.x = -0.25 - Math.sin(elapsed * 2.6) * 0.1;
  };
}

/** Builds the steep Snow Mountain cliff massif and stone-lined Snow Mountain Tunnel portals. */
function buildSnowMountainTunnel(
  group: THREE.Group,
  colliders: CircleCollider[],
  wallColliders: WallCollider[],
): void {
  const darkStoneMat = new THREE.MeshStandardMaterial({
    color: '#3f454d',
    roughness: 0.94,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const portalStoneMat = new THREE.MeshStandardMaterial({
    color: '#8e8a82',
    roughness: 0.9,
    flatShading: true,
  });
  const cliffRockMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.93,
    flatShading: true,
  });
  const snowCapMat = new THREE.MeshStandardMaterial({
    color: '#eef5fc',
    roughness: 0.86,
    flatShading: true,
  });
  const lanternMat = new THREE.MeshStandardMaterial({
    color: '#fff1b5',
    emissive: '#ffbf54',
    emissiveIntensity: 1.5,
    roughness: 0.25,
    flatShading: true,
  });

  const cx = SNOW_TUNNEL_X;
  const cy = SNOW_TUNNEL_FLOOR_Y;
  const zMid = (SNOW_TUNNEL_START_Z + SNOW_TUNNEL_END_Z) * 0.5;
  const tunnelLen = SNOW_TUNNEL_END_Z - SNOW_TUNNEL_START_Z + 1.4;
  const vaultRadius = SNOW_TUNNEL_VAULT_RADIUS;
  const vaultBaseOffset = 0.75;

  // Interior dark stone vaulted tunnel barrel along Z
  const vaultGeo = new THREE.CylinderGeometry(
    vaultRadius,
    vaultRadius,
    tunnelLen,
    14,
    1,
    true,
    0,
    Math.PI,
  );
  vaultGeo.rotateZ(Math.PI * 0.5);
  vaultGeo.rotateY(Math.PI * 0.5);
  const vaultMesh = new THREE.Mesh(vaultGeo, darkStoneMat);
  vaultMesh.position.set(cx, cy + vaultBaseOffset, zMid);
  vaultMesh.receiveShadow = true;
  group.add(vaultMesh);

  // Interior tunnel side curb walls & solid wallColliders
  const wallGeos: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    const wx = cx + side * (vaultRadius - 0.15);
    pushTransformedGeometry(
      wallGeos,
      new THREE.BoxGeometry(0.75, 1.15, tunnelLen),
      new THREE.Matrix4().makeTranslation(wx, cy + 0.52, zMid),
    );
    wallColliders.push({
      ax: cx + side * 4.55,
      ay: cy,
      az: SNOW_TUNNEL_START_Z - 0.5,
      bx: cx + side * 4.55,
      by: cy,
      bz: SNOW_TUNNEL_END_Z + 0.5,
      halfThickness: 0.35,
      minYOffset: -0.5,
      maxYOffset: 6.5,
    });
  }
  addMergedMesh(group, wallGeos, darkStoneMat, false, true);

  // Warm interior lanterns & centered tunnel PointLight
  const lanternGeos: THREE.BufferGeometry[] = [];
  for (let z = SNOW_TUNNEL_START_Z + 6; z <= SNOW_TUNNEL_END_Z - 6; z += 11) {
    for (const side of [-1, 1] as const) {
      pushTransformedGeometry(
        lanternGeos,
        new THREE.BoxGeometry(0.22, 0.3, 0.45),
        new THREE.Matrix4().makeTranslation(cx + side * 4.25, cy + 2.85, z),
      );
    }
  }
  addMergedMesh(group, lanternGeos, lanternMat, false, false);

  const tunnelLight = new THREE.PointLight('#ffcf7a', 16, 46, 1.3);
  tunnelLight.position.set(cx, cy + 4.4, zMid);
  tunnelLight.castShadow = false;
  group.add(tunnelLight);

  // Solid arched stone tunnel portals facing North (-148) and South Cliff (-90)
  const portalHalfSpan = 7.6;
  const portalHeight = 7.4;
  const portalDepth = 2.6;
  const portalShape = new THREE.Shape();
  portalShape.moveTo(-portalHalfSpan, -1.2);
  portalShape.lineTo(-vaultRadius, -1.2);
  portalShape.lineTo(-vaultRadius, vaultBaseOffset);
  portalShape.absarc(0, vaultBaseOffset, vaultRadius, Math.PI, 0, true);
  portalShape.lineTo(vaultRadius, -1.2);
  portalShape.lineTo(portalHalfSpan, -1.2);
  portalShape.lineTo(portalHalfSpan, portalHeight);
  portalShape.lineTo(-portalHalfSpan, portalHeight);
  portalShape.closePath();

  const portalGeo = new THREE.ExtrudeGeometry(portalShape, {
    depth: portalDepth,
    bevelEnabled: false,
    curveSegments: 14,
  });
  portalGeo.translate(0, 0, -portalDepth * 0.5);

  const portalGeos: THREE.BufferGeometry[] = [];
  for (const pz of [SNOW_TUNNEL_START_Z, SNOW_TUNNEL_END_Z]) {
    const mat = new THREE.Matrix4().makeTranslation(cx, cy, pz);
    pushTransformedGeometry(portalGeos, portalGeo.clone(), mat);
    pushTransformedGeometry(
      portalGeos,
      new THREE.BoxGeometry(portalHalfSpan * 2 + 0.5, 0.5, portalDepth + 0.4).translate(
        0,
        portalHeight + 0.2,
        0,
      ),
      mat,
    );
  }
  addMergedMesh(group, portalGeos, portalStoneMat, true, true);

  // Towering snow-dusted Swiss Alpine Cliff Mountain flanking both sides & cresting cleanly over the tunnel
  const rand = createSeededRandom(7331);
  const rockGeos: THREE.BufferGeometry[] = [];
  const snowGeos: THREE.BufferGeometry[] = [];

  const pushFacetedPeak = (
    px: number,
    baseY: number,
    pz: number,
    topR: number,
    botR: number,
    h: number,
    sx: number,
    sz: number,
    hasSnowCap: boolean,
  ): void => {
    const geo = new THREE.CylinderGeometry(topR, botR, h, 8, 2);
    const pos = geo.attributes.position;
    if (pos) {
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const jitter = 0.86 + rand() * 0.28;
        let wx = px + vx * sx * jitter;
        const wy = baseY + h * 0.5 + vy;
        let wz = pz + vz * sz * jitter;
        // Keep the South Cliff face flush at the portal (-90) without jutting over the viaduct
        if (wz > SNOW_TUNNEL_END_Z + 0.4) {
          wz = SNOW_TUNNEL_END_Z + 0.4;
        }
        // Keep the arched tunnel bore corridor completely clear of cliff rock vertices
        if (
          wy < cy + 6.2 &&
          wz >= SNOW_TUNNEL_START_Z - 1.5 &&
          wz <= SNOW_TUNNEL_END_Z + 1.5 &&
          Math.abs(wx - cx) < 5.5
        ) {
          wx = cx + Math.sign(px - cx || 1) * 5.5;
        }
        pos.setXYZ(i, wx, wy, wz);
      }
    }
    const nonIdx = geo.toNonIndexed();
    nonIdx.computeVertexNormals();
    const nPos = nonIdx.attributes.position;
    if (nPos) {
      const colA = new THREE.Color('#6b635a');
      const colB = new THREE.Color('#8e8173');
      const snowCol = new THREE.Color('#edf4fb');
      const colors = new Float32Array(nPos.count * 3);
      for (let i = 0; i < nPos.count; i += 3) {
        const avgY =
          ((nPos.getY(i) ?? 0) + (nPos.getY(i + 1) ?? 0) + (nPos.getY(i + 2) ?? 0)) / 3 -
          baseY -
          h * 0.5;
        const nrmY = Math.abs(nonIdx.attributes.normal?.getY(i) ?? 0);
        const c = colA.clone().lerp(colB, rand() * 0.85);
        if (hasSnowCap && (nrmY > 0.45 || avgY > h * 0.28)) {
          c.lerp(snowCol, 0.88);
        }
        for (let v = 0; v < 3; v++) {
          colors[(i + v) * 3] = c.r;
          colors[(i + v) * 3 + 1] = c.g;
          colors[(i + v) * 3 + 2] = c.b;
        }
      }
      nonIdx.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    rockGeos.push(nonIdx);

    if (hasSnowCap) {
      const cap = new THREE.CylinderGeometry(topR * 0.68, topR * 1.06, 1.8, 7);
      cap.scale(sx * 0.96, 1, sz * 0.96);
      cap.translate(px, baseY + h + 0.35, pz);
      snowGeos.push(cap);
    }
  };

  // Left (West) cliff massif rooted on snowfield floor, rising into the tall Snow Mountain range
  const westMassifs: readonly [number, number, number, number, number, number, number][] = [
    [cx - 14.5, 3.0, SNOW_TUNNEL_END_Z - 10, 4.4, 11.5, 39, 1.15],
    [cx - 18.0, 3.0, zMid, 5.4, 13.5, 44, 1.35],
    [cx - 13.5, 3.0, SNOW_TUNNEL_START_Z + 10, 4.2, 10.2, 36, 1.1],
    [cx - 26.5, 3.0, zMid - 6, 5.0, 13.0, 39, 1.2],
  ];
  for (const [px, by, pz, tr, br, h, sx] of westMassifs) {
    pushFacetedPeak(px, by, pz, tr, br, h, sx, 1.0, true);
    colliders.push({ x: px, z: pz, radius: br * sx * 0.62, minY: by, maxY: by + h });
  }

  // Right (East) cliff massif flanking the tunnel & viaduct cliff mouth
  const eastMassifs: readonly [number, number, number, number, number, number, number][] = [
    [cx + 14.0, 3.0, SNOW_TUNNEL_END_Z - 10, 4.2, 10.5, 37, 1.15],
    [cx + 17.5, 3.0, zMid, 5.0, 12.8, 41, 1.25],
    [cx + 13.0, 3.0, SNOW_TUNNEL_START_Z + 10, 4.0, 9.6, 34, 1.08],
    [cx + 25.0, 3.0, zMid + 4, 4.6, 11.5, 33, 1.15],
  ];
  for (const [px, by, pz, tr, br, h, sx] of eastMassifs) {
    pushFacetedPeak(px, by, pz, tr, br, h, sx, 1.0, true);
    colliders.push({ x: px, z: pz, radius: br * sx * 0.62, minY: by, maxY: by + h });
  }

  // Overhead sculpted alpine mountain crest cleanly bridging above tunnel ceiling (floorY + 6.4 = 31.9m)
  const overMassifs: readonly [number, number, number, number, number, number, number][] = [
    [cx, cy + 6.4, SNOW_TUNNEL_END_Z - 12, 5.2, 12.5, 17, 1.3],
    [cx, cy + 6.4, zMid, 6.2, 15.0, 22, 1.45],
    [cx, cy + 6.4, SNOW_TUNNEL_START_Z + 12, 5.0, 12.5, 15, 1.3],
  ];
  for (const [px, by, pz, tr, br, h, sx] of overMassifs) {
    pushFacetedPeak(px, by, pz, tr, br, h, sx, 0.9, true);
  }

  // Snow-draped cliff apron ledges flanking the South Cliff Portal into the Viaduct
  for (const side of [-1, 1] as const) {
    const px = cx + side * 8.6;
    const pz = SNOW_TUNNEL_END_Z + 1.5;
    const gy = getTerrainHeight(px, pz) - 1.5;
    pushFacetedPeak(px, gy, pz, 2.8, 5.4, cy + 6.5 - gy, 1.0, 1.0, false);
    colliders.push({ x: px, z: pz, radius: 2.8, minY: gy, maxY: cy + 6.5 });
  }

  addMergedMesh(group, rockGeos, cliffRockMat, true, true);
  addMergedMesh(group, snowGeos, snowCapMat, true, true);

  // High alpine snow-topped pines perched on the mountain crest above the tunnel
  const cliffPines: PropPlacement[] = [];
  for (let i = 0; i < 14; i++) {
    const px = cx + (rand() - 0.5) * 16;
    const pz = zMid + (rand() - 0.5) * 28;
    const crestT = Math.max(0, 1 - Math.abs(pz - zMid) / 26);
    const py = cy + 21.5 + crestT * 4.2;
    cliffPines.push({
      x: px,
      y: py,
      z: pz,
      scale: 0.78 + rand() * 0.45,
      yaw: rand() * Math.PI * 2,
    });
  }
  buildPineTrees(
    group,
    cliffPines,
    {
      palette: [new THREE.Color('#275442'), new THREE.Color('#2f644e'), new THREE.Color('#39725a')],
      snowTop: true,
    },
    rand,
  );
}

/** Builds an animated Alpine Waterfall cliff & turquoise gorge pool west of the curved snow viaduct. */
function buildAlpineWaterfall(
  parent: THREE.Group,
  colliders: CircleCollider[],
): (elapsed: number, reducedMotion: boolean) => void {
  const wfGroup = new THREE.Group();
  wfGroup.name = 'AlpineWaterfallScenery';
  const rand = createSeededRandom(7412);

  // Cliff & gorge pool coordinates cleanly inside the western snow valley (clear of viaduct, ridge, & Yeti cave)
  const cliffX = -432;
  const cliffZ = 44;
  const poolX = -416;
  const poolZ = 54;
  const poolY = getTerrainHeight(poolX, poolZ);
  const fallYaw = Math.atan2(poolX - cliffX, poolZ - cliffZ);

  const rockMat = new THREE.MeshStandardMaterial({
    color: '#636c75',
    roughness: 0.94,
    flatShading: true,
  });
  const snowMat = new THREE.MeshStandardMaterial({
    color: '#edf5fc',
    roughness: 0.88,
    flatShading: true,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#46cdf2',
    emissive: '#146d8c',
    emissiveIntensity: 0.25,
    roughness: 0.18,
    metalness: 0.1,
    transparent: true,
    opacity: 0.86,
    flatShading: true,
  });
  const foamMat = new THREE.MeshStandardMaterial({
    color: '#f2fbff',
    emissive: '#a8efff',
    emissiveIntensity: 0.3,
    roughness: 0.55,
    flatShading: true,
  });

  // 1. Stepped alpine granite cliff amphitheater with snow caps behind and flanking the waterfall
  const cliffGeos: THREE.BufferGeometry[] = [];
  const capGeos: THREE.BufferGeometry[] = [];
  const peaks: readonly [number, number, number, number, number][] = [
    [cliffX, cliffZ, 5.2, 12.0, 27],
    [cliffX - 9, cliffZ - 9, 4.4, 10.5, 22],
    [cliffX - 7, cliffZ + 11, 4.0, 9.8, 20],
    [cliffX + 3, cliffZ - 11, 3.2, 7.6, 15],
    [cliffX - 15, cliffZ + 2, 5.0, 11.5, 31],
  ];
  for (const [px, pz, tr, br, h] of peaks) {
    const gy = getTerrainHeight(px, pz) - 1.5;
    pushTransformedGeometry(
      cliffGeos,
      new THREE.CylinderGeometry(tr, br, h, 8),
      new THREE.Matrix4().makeTranslation(px, gy + h * 0.5, pz),
    );
    pushTransformedGeometry(
      capGeos,
      new THREE.CylinderGeometry(tr * 0.72, tr * 1.08, 1.8, 8),
      new THREE.Matrix4().makeTranslation(px, gy + h + 0.5, pz),
    );
    colliders.push({ x: px, z: pz, radius: br * 0.78, minY: gy, maxY: gy + h });
  }

  // Rim boulders encircling the plunge pool
  for (let i = 0; i < 14; i++) {
    const ang = (i / 14) * Math.PI * 2;
    const dist = 11.4 + rand() * 2.2;
    const bx = poolX + Math.cos(ang) * dist;
    const bz = poolZ + Math.sin(ang) * dist;
    const by = getTerrainHeight(bx, bz);
    const r = 0.9 + rand() * 1.25;
    pushTransformedGeometry(
      cliffGeos,
      new THREE.DodecahedronGeometry(r, 0).scale(1.25, 0.75, 1.1),
      new THREE.Matrix4()
        .makeTranslation(bx, by + r * 0.25, bz)
        .multiply(new THREE.Matrix4().makeRotationY(rand() * Math.PI)),
    );
    colliders.push({ x: bx, z: bz, radius: r * 1.05 });
  }
  addMergedMesh(wfGroup, cliffGeos, rockMat, true, true);
  addMergedMesh(wfGroup, capGeos, snowMat, true, true);

  // 2. Turquoise gorge plunge pool & outer white ice rim
  const poolGeo = new THREE.CylinderGeometry(11.6, 11.6, 0.16, 18);
  const poolMesh = new THREE.Mesh(poolGeo, waterMat);
  poolMesh.position.set(poolX, poolY + 0.08, poolZ);
  poolMesh.receiveShadow = true;
  wfGroup.add(poolMesh);

  const iceRimGeo = new THREE.RingGeometry(11.1, 13.0, 18);
  iceRimGeo.rotateX(-Math.PI * 0.5);
  const iceRim = new THREE.Mesh(iceRimGeo, snowMat);
  iceRim.position.set(poolX, poolY + 0.06, poolZ);
  iceRim.receiveShadow = true;
  wfGroup.add(iceRim);

  // 3. Two-tier cascading turquoise waterfall stream & white plunge foam
  const streamGroup = new THREE.Group();
  streamGroup.position.set((cliffX + poolX) * 0.5 - 2.2, poolY, (cliffZ + poolZ) * 0.5 - 1.2);
  streamGroup.rotation.y = fallYaw;

  const upperDrop = new THREE.Mesh(new THREE.BoxGeometry(4.8, 12.2, 0.9), waterMat);
  upperDrop.position.set(0, 16.6, -2.1);
  upperDrop.rotation.x = 0.26;
  streamGroup.add(upperDrop);

  const shelfPool = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.6, 3.2), waterMat);
  shelfPool.position.set(0, 11.0, -0.2);
  streamGroup.add(shelfPool);

  const lowerDrop = new THREE.Mesh(new THREE.BoxGeometry(6.0, 11.8, 1.0), waterMat);
  lowerDrop.position.set(0, 5.4, 2.2);
  lowerDrop.rotation.x = 0.22;
  streamGroup.add(lowerDrop);

  const foamBasin = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.8, 0.35, 10), foamMat);
  foamBasin.position.set(0, 0.22, 4.4);
  streamGroup.add(foamBasin);

  // Animated falling foam streaks along both upper and lower cascades
  interface FoamStreak {
    mesh: THREE.Mesh;
    tier: 'upper' | 'lower';
    phase: number;
    xOffset: number;
  }
  const streaks: FoamStreak[] = [];
  const streakGeo = new THREE.BoxGeometry(0.45, 2.4, 0.28);
  for (let i = 0; i < 12; i++) {
    const tier: 'upper' | 'lower' = i % 2 === 0 ? 'upper' : 'lower';
    const mesh = new THREE.Mesh(streakGeo, foamMat);
    streamGroup.add(mesh);
    streaks.push({
      mesh,
      tier,
      phase: (i * 0.21) % 1,
      xOffset: ((i % 4) - 1.5) * 1.25 + (rand() - 0.5) * 0.3,
    });
  }
  wfGroup.add(streamGroup);

  // 4. GPU-animated rising waterfall mist / spray particles over plunge basin (zero CPU uploads)
  const mistCount = 90;
  const mistPos = new Float32Array(mistCount * 3);
  const mistPhase = new Float32Array(mistCount);
  for (let i = 0; i < mistCount; i++) {
    mistPhase[i] = rand();
    mistPos[i * 3] = poolX + (rand() - 0.5) * 10.5;
    mistPos[i * 3 + 1] = poolY + 0.3;
    mistPos[i * 3 + 2] = poolZ + (rand() - 0.5) * 10.5;
  }
  const mistGeo = new THREE.BufferGeometry();
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
  mistGeo.setAttribute('aPhase', new THREE.BufferAttribute(mistPhase, 1));
  const mistUniforms = { uTime: { value: 0 } };
  const mistPoints = new THREE.Points(
    mistGeo,
    new THREE.ShaderMaterial({
      uniforms: mistUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
      attribute float aPhase;
      uniform float uTime;
      varying float vFade;
      void main(){
        float u = fract(uTime * 0.32 + aPhase);
        vec3 p = vec3(position.x, position.y + u * 5.2, position.z);
        vec4 cam = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * cam;
        vFade = sin(u * 3.1415926) * 0.65;
        gl_PointSize = clamp(250.0 / max(1.0, -cam.z), 1.5, 14.0);
      }`,
      fragmentShader: `
      varying float vFade;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = (1.0 - smoothstep(0.08, 0.5, d)) * vFade;
        if (a < 0.008) discard;
        gl_FragColor = vec4(0.91, 0.976, 1.0, a);
        #include <colorspace_fragment>
      }`,
    }),
  );
  mistGeo.computeBoundingSphere();
  mistPoints.frustumCulled = false;
  wfGroup.add(mistPoints);

  // 5. Snow-laden pines framing the waterfall gorge
  const wfPines: PropPlacement[] = [];
  for (let i = 0; i < 10; i++) {
    const px = poolX + (rand() - 0.5) * 32;
    const pz = poolZ + 12 + rand() * 18;
    const distPool = Math.hypot(px - poolX, pz - poolZ);
    if (distPool < 13.5) continue;
    wfPines.push({
      x: px,
      y: getTerrainHeight(px, pz),
      z: pz,
      scale: 0.85 + rand() * 0.55,
      yaw: rand() * Math.PI * 2,
    });
  }
  colliders.push(
    ...buildPineTrees(
      wfGroup,
      wfPines,
      {
        palette: [
          new THREE.Color('#275442'),
          new THREE.Color('#2f644e'),
          new THREE.Color('#39725a'),
        ],
        snowTop: true,
      },
      rand,
    ),
  );

  parent.add(wfGroup);

  return (elapsed, reducedMotion) => {
    if (reducedMotion) return;
    foamBasin.scale.setScalar(0.95 + Math.sin(elapsed * 4.5) * 0.08);
    for (const s of streaks) {
      const u = (elapsed * 0.75 + s.phase) % 1;
      if (s.tier === 'upper') {
        s.mesh.position.set(s.xOffset, 21.8 - u * 10.6, -3.4 + u * 2.6);
        s.mesh.rotation.x = 0.26;
      } else {
        s.mesh.position.set(s.xOffset, 10.4 - u * 9.8, 1.0 + u * 2.2);
        s.mesh.rotation.x = 0.22;
      }
    }
    mistUniforms.uTime.value = elapsed;
  };
}

/** Builds the Frost Peak Snowman cluster, snowy Alpine Cabin, Yeti Cave, Snow Mountain Tunnel, and Waterfall. */
export function createSnowLandmarks(scene: THREE.Scene): {
  colliders: CircleCollider[];
  wallColliders: WallCollider[];
  update: (elapsed: number, carX: number, carZ: number, reducedMotion: boolean) => void;
} {
  const group = new THREE.Group();
  group.name = 'SnowLandmarks';
  const colliders: CircleCollider[] = [];
  const wallColliders: WallCollider[] = [];

  const snowmanSpecs: SnowmanSpec[] = [
    { x: SNOWMAN_PLAZA.x, z: SNOWMAN_PLAZA.z, yaw: 0.45, scale: 1.25, scarfColor: '#d9483b' },
    {
      x: SNOWMAN_PLAZA.x - 4.8,
      z: SNOWMAN_PLAZA.z - 2.4,
      yaw: 0.72,
      scale: 0.92,
      scarfColor: '#3a7cc4',
    },
    {
      x: SNOWMAN_PLAZA.x + 4.2,
      z: SNOWMAN_PLAZA.z - 3.6,
      yaw: -0.25,
      scale: 0.85,
      scarfColor: '#3da865',
    },
    {
      x: SNOWMAN_PLAZA.x - 1.4,
      z: SNOWMAN_PLAZA.z + 5.2,
      yaw: 1.15,
      scale: 0.72,
      scarfColor: '#e69b35',
    },
  ];

  for (const spec of snowmanSpecs) {
    group.add(createSnowmanMesh(spec));
    colliders.push({ x: spec.x, z: spec.z, radius: 1.15 * spec.scale });
  }

  // Cozy snowy alpine cabin inside the snow plateau loop
  colliders.push(
    ...buildVillageBuildings(group, [
      {
        x: SNOW_CABIN_POS.x,
        z: SNOW_CABIN_POS.z,
        yaw: 0.4,
        width: 5.4,
        depth: 4.5,
        wallHeight: 2.55,
        roofHeight: 2.1,
        wallColor: '#8d5d3b',
        roofColor: '#eef5fc',
        hasChimney: true,
      },
    ]),
  );

  const updateYeti = buildYetiCave(group, colliders);
  buildSnowMountainTunnel(group, colliders, wallColliders);
  const updateWaterfall = buildAlpineWaterfall(group, colliders);

  scene.add(group);
  return {
    colliders,
    wallColliders,
    update(elapsed, carX, carZ, reducedMotion) {
      if (Math.hypot(carX - YETI_CAVE_POS.x, carZ - YETI_CAVE_POS.z) < 120) {
        updateYeti(elapsed, reducedMotion);
      }
      if (Math.hypot(carX + 416, carZ - 54) < 140) {
        updateWaterfall(elapsed, reducedMotion);
      }
    },
  };
}
