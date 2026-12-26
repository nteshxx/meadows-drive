import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import { getNanoPlasterTexture } from '../../shared/detailTextures';
import { addMergedMesh } from '../../shared/geometryMerge';
import { addSplineBridgeSupports } from '../../shared/roadBuilder';
import {
  COVERED_BRIDGE_MAX_X,
  COVERED_BRIDGE_MIN_X,
  COVERED_BRIDGE_Z,
  MEADOWS_LOOP_SAMPLES,
  ROAD_HALF_WIDTH,
} from '../../terrainMath';

/** Builds the wooden barn-style Covered Bridge housing and timber supports over the northern river crossing. */
export function createMeadowsLandmarks(scene: THREE.Scene): {
  colliders: CircleCollider[];
  wallColliders: WallCollider[];
} {
  const group = new THREE.Group();
  group.name = 'MeadowsLandmarks';
  const colliders: CircleCollider[] = [];
  const wallColliders: WallCollider[] = [];

  const barnRedMat = new THREE.MeshStandardMaterial({
    color: '#a93b32',
    map: getNanoPlasterTexture(),
    roughness: 0.86,
    metalness: 0.03,
    flatShading: true,
  });

  const timberMat = new THREE.MeshStandardMaterial({
    color: '#6b4528',
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
  });

  const roofMat = new THREE.MeshStandardMaterial({
    color: '#464d56',
    roughness: 0.88,
    metalness: 0.06,
    flatShading: true,
  });

  const lanternMat = new THREE.MeshStandardMaterial({
    color: '#fff1b5',
    emissive: '#ffbe4f',
    emissiveIntensity: 1.4,
    roughness: 0.25,
    flatShading: true,
  });

  // Timber bridge supports beneath the northern circle crossing (road surface & approaches built by createMeadowsRoads)
  const northArcSamples = MEADOWS_LOOP_SAMPLES.filter((s) => s.z < -30);
  const slabGeos: THREE.BufferGeometry[] = [];
  addSplineBridgeSupports(
    northArcSamples,
    false,
    ROAD_HALF_WIDTH,
    slabGeos,
    slabGeos,
    undefined,
    colliders,
  );
  addMergedMesh(group, slabGeos, timberMat, true);

  // Wooden barn-style Covered Bridge housing over COVERED_BRIDGE_MIN_X .. COVERED_BRIDGE_MAX_X
  const spanLen = COVERED_BRIDGE_MAX_X - COVERED_BRIDGE_MIN_X;
  const centerX = (COVERED_BRIDGE_MIN_X + COVERED_BRIDGE_MAX_X) * 0.5;
  const deckPeakY = 1.75;

  const bridgeBody = new THREE.Group();
  bridgeBody.position.set(centerX, deckPeakY, COVERED_BRIDGE_Z);

  const plankTex = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#6f482a';
      ctx.fillRect(0, 0, 256, 128);
      const planks = 16;
      const w = 256 / planks;
      for (let i = 0; i < planks; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#744b2c' : '#654025';
        ctx.fillRect(i * w, 0, w - 1, 128);
        ctx.fillStyle = '#472c18';
        ctx.fillRect((i + 1) * w - 1, 0, 1, 128);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 2);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  })();

  const plankMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: plankTex,
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0.22,
    flatShading: true,
  });

  // Timber plank deck overlay cleanly sitting flush with approach road edges without sinking wheels
  const plankDeck = new THREE.Mesh(
    new THREE.BoxGeometry(spanLen, 0.14, ROAD_HALF_WIDTH * 2 - 0.1),
    plankMat,
  );
  plankDeck.position.set(0, -0.036, 0);
  plankDeck.receiveShadow = true;
  bridgeBody.add(plankDeck);

  // Red barn side walls (with open window cutouts formed by lower wainscoting + upper eaves + timber posts)
  for (const side of [-1, 1] as const) {
    const wallZ = side * (ROAD_HALF_WIDTH - 0.15);
    wallColliders.push({
      ax: centerX - spanLen * 0.5,
      ay: deckPeakY,
      az: COVERED_BRIDGE_Z + wallZ,
      bx: centerX + spanLen * 0.5,
      by: deckPeakY,
      bz: COVERED_BRIDGE_Z + wallZ,
      halfThickness: 0.14,
      minYOffset: -0.3,
      maxYOffset: 4.15,
    });

    const lowerWall = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 1.35, 0.24), barnRedMat);
    lowerWall.position.set(0, 0.68, wallZ);
    lowerWall.castShadow = true;
    lowerWall.receiveShadow = true;
    bridgeBody.add(lowerWall);

    const upperWall = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 0.85, 0.24), barnRedMat);
    upperWall.position.set(0, 3.75, wallZ);
    upperWall.castShadow = true;
    upperWall.receiveShadow = true;
    bridgeBody.add(upperWall);

    const postGeo = new THREE.BoxGeometry(0.32, 4.2, 0.3);
    for (let px = -spanLen * 0.45; px <= spanLen * 0.45 + 0.1; px += spanLen / 6) {
      const post = new THREE.Mesh(postGeo, timberMat);
      post.position.set(px, 2.1, wallZ);
      post.castShadow = true;
      bridgeBody.add(post);
    }
  }

  // Portal header beams & triangular gable pediments at West & East ends tucked neatly under roof slopes
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-ROAD_HALF_WIDTH, 4.01);
  gableShape.lineTo(ROAD_HALF_WIDTH, 4.01);
  gableShape.lineTo(0, 6.51);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.34, bevelEnabled: false });
  gableGeo.translate(0, 0, -0.17);
  gableGeo.rotateY(Math.PI * 0.5);

  for (const dir of [-1, 1] as const) {
    const endX = dir * (spanLen * 0.5 - 0.15);
    const header = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.72, ROAD_HALF_WIDTH * 2),
      barnRedMat,
    );
    header.position.set(endX, 3.69, 0);
    header.castShadow = true;
    bridgeBody.add(header);

    const pediment = new THREE.Mesh(gableGeo, barnRedMat);
    pediment.position.set(endX, 0, 0);
    pediment.castShadow = true;
    bridgeBody.add(pediment);

    const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.28), lanternMat);
    lantern.position.set(endX + dir * 0.22, 3.61, 0);
    bridgeBody.add(lantern);

    // Portal corner colliders to keep cars cleanly aligned outside the bridge mouth
    for (const side of [-1, 1] as const) {
      colliders.push({
        x: centerX + endX,
        z: COVERED_BRIDGE_Z + side * (ROAD_HALF_WIDTH + 0.55),
        radius: 0.45,
      });
    }
  }

  // Pitched barn roof (two sloped roof planes)
  const roofSlopeW = ROAD_HALF_WIDTH + 1.1;
  const roofAngle = 0.55;
  for (const side of [-1, 1] as const) {
    const slope = new THREE.Mesh(new THREE.BoxGeometry(spanLen + 1.4, 0.22, roofSlopeW), roofMat);
    slope.position.set(
      0,
      4.17 + Math.sin(roofAngle) * roofSlopeW * 0.45,
      side * Math.cos(roofAngle) * roofSlopeW * 0.48,
    );
    slope.rotation.x = side * roofAngle;
    slope.castShadow = true;
    slope.receiveShadow = true;
    bridgeBody.add(slope);
  }

  // Timber ridge beam + diagonal Howe-truss braces between side posts + stone wing abutment piers
  const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(spanLen + 1.6, 0.22, 0.42), timberMat);
  ridgeCap.position.set(0, 6.63, 0);
  ridgeCap.castShadow = true;
  bridgeBody.add(ridgeCap);

  const abutmentMat = new THREE.MeshStandardMaterial({
    color: '#8c9096',
    map: getNanoPlasterTexture(),
    roughness: 0.92,
    flatShading: true,
  });
  for (const dir of [-1, 1] as const) {
    const abutX = dir * (spanLen * 0.5 + 0.55);
    for (const side of [-1, 1] as const) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 1.1), abutmentMat);
      pier.position.set(abutX, -0.5, side * (ROAD_HALF_WIDTH + 0.72));
      pier.castShadow = true;
      pier.receiveShadow = true;
      bridgeBody.add(pier);
    }
  }

  group.add(bridgeBody);
  scene.add(group);
  return { colliders, wallColliders };
}
