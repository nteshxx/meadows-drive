import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import { addMergedMesh } from '../../shared/geometryMerge';
import {
  addSplineBridgeSupports,
  buildInstancedDashes,
  collectDashedLineMatrices,
  createCurbGeometry,
  createRibbonGeometry,
  isCurbInsideRoad,
  minDistSqToSamples,
} from '../../shared/roadBuilder';
import {
  COVERED_BRIDGE_MAX_X,
  COVERED_BRIDGE_MIN_X,
  COVERED_BRIDGE_SAMPLES,
  COVERED_BRIDGE_Z,
  EAST_LOOP_SAMPLES,
  ROAD_HALF_WIDTH,
  WEST_LOOP_SAMPLES,
} from '../../terrainMath';

/** Builds the northern Sunny Meadows spur road and wooden barn-style Covered Bridge over the river. */
export function createMeadowsLandmarks(scene: THREE.Scene): {
  colliders: CircleCollider[];
  wallColliders: WallCollider[];
} {
  const group = new THREE.Group();
  group.name = 'MeadowsLandmarks';
  const colliders: CircleCollider[] = [];
  const wallColliders: WallCollider[] = [];

  const roadMat = new THREE.MeshStandardMaterial({
    color: '#7f868e',
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const curbMat = new THREE.MeshStandardMaterial({
    color: '#c2c7cc',
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -0.5,
    polygonOffsetUnits: -0.5,
  });

  const dashMat = new THREE.MeshStandardMaterial({
    color: '#f5e7b2',
    roughness: 0.75,
    metalness: 0,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const barnRedMat = new THREE.MeshStandardMaterial({
    color: '#a93b32',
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

  // Approach road surface, curbs & dashes (clipped cleanly at loop ends & inside bridge deck)
  const loopEdgeDistSq = (ROAD_HALF_WIDTH + 0.35) ** 2;
  const roadGeos = [
    createRibbonGeometry(COVERED_BRIDGE_SAMPLES, false, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.025),
  ];
  const insideBarn = (s: { x: number }): boolean =>
    s.x > COVERED_BRIDGE_MIN_X + 0.4 && s.x < COVERED_BRIDGE_MAX_X - 0.4;
  const skipSpurCurb =
    (side: -1 | 1) =>
    (
      a: { x: number; z: number; y: number; tx: number; tz: number; isBridge: boolean },
      b: { x: number; z: number; y: number; tx: number; tz: number; isBridge: boolean },
    ) =>
      (insideBarn(a) && insideBarn(b)) ||
      isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, EAST_LOOP_SAMPLES, ROAD_HALF_WIDTH) ||
      isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, WEST_LOOP_SAMPLES, ROAD_HALF_WIDTH);
  const curbGeos = [
    createCurbGeometry(COVERED_BRIDGE_SAMPLES, false, ROAD_HALF_WIDTH, -1, 0.01, skipSpurCurb(-1)),
    createCurbGeometry(COVERED_BRIDGE_SAMPLES, false, ROAD_HALF_WIDTH, 1, 0.01, skipSpurCurb(1)),
  ];

  const slabGeos: THREE.BufferGeometry[] = [];
  addSplineBridgeSupports(
    COVERED_BRIDGE_SAMPLES,
    false,
    ROAD_HALF_WIDTH,
    slabGeos,
    slabGeos,
    undefined,
    colliders,
  );

  const dashMatrices: THREE.Matrix4[] = [];
  collectDashedLineMatrices(dashMatrices, COVERED_BRIDGE_SAMPLES, false, {
    skipSample: (mx, mz) =>
      (mx >= COVERED_BRIDGE_MIN_X && mx <= COVERED_BRIDGE_MAX_X) ||
      minDistSqToSamples(EAST_LOOP_SAMPLES, mx, mz) < loopEdgeDistSq ||
      minDistSqToSamples(WEST_LOOP_SAMPLES, mx, mz) < loopEdgeDistSq,
  });

  addMergedMesh(group, roadGeos, roadMat, false);
  addMergedMesh(group, curbGeos, curbMat, false);
  addMergedMesh(group, slabGeos, timberMat, true);

  const dashes = buildInstancedDashes(dashMatrices, dashMat);
  if (dashes) group.add(dashes);

  // Wooden barn-style Covered Bridge housing over COVERED_BRIDGE_MIN_X .. COVERED_BRIDGE_MAX_X
  const spanLen = COVERED_BRIDGE_MAX_X - COVERED_BRIDGE_MIN_X;
  const centerX = (COVERED_BRIDGE_MIN_X + COVERED_BRIDGE_MAX_X) * 0.5;
  const deckPeakY = 1.75;

  const bridgeBody = new THREE.Group();
  bridgeBody.position.set(centerX, deckPeakY, COVERED_BRIDGE_Z);

  // Timber plank deck overlay cleanly sitting above the level asphalt inside the barn
  const plankDeck = new THREE.Mesh(
    new THREE.BoxGeometry(spanLen, 0.14, ROAD_HALF_WIDTH * 2 - 0.1),
    timberMat,
  );
  plankDeck.position.set(0, -0.01, 0);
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
      maxYOffset: 3.4,
    });

    const lowerWall = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 1.35, 0.24), barnRedMat);
    lowerWall.position.set(0, 0.68, wallZ);
    lowerWall.castShadow = true;
    lowerWall.receiveShadow = true;
    bridgeBody.add(lowerWall);

    const upperWall = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 0.85, 0.24), barnRedMat);
    upperWall.position.set(0, 3.0, wallZ);
    upperWall.castShadow = true;
    upperWall.receiveShadow = true;
    bridgeBody.add(upperWall);

    const postGeo = new THREE.BoxGeometry(0.32, 3.45, 0.3);
    for (let px = -spanLen * 0.45; px <= spanLen * 0.45 + 0.1; px += spanLen / 6) {
      const post = new THREE.Mesh(postGeo, timberMat);
      post.position.set(px, 1.72, wallZ);
      post.castShadow = true;
      bridgeBody.add(post);
    }
  }

  // Portal header beams & triangular gable pediments at West & East ends tucked neatly under roof slopes
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-ROAD_HALF_WIDTH, 3.26);
  gableShape.lineTo(ROAD_HALF_WIDTH, 3.26);
  gableShape.lineTo(0, 5.76);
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
    header.position.set(endX, 2.94, 0);
    header.castShadow = true;
    bridgeBody.add(header);

    const pediment = new THREE.Mesh(gableGeo, barnRedMat);
    pediment.position.set(endX, 0, 0);
    pediment.castShadow = true;
    bridgeBody.add(pediment);

    const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.28), lanternMat);
    lantern.position.set(endX + dir * 0.22, 2.86, 0);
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
      3.42 + Math.sin(roofAngle) * roofSlopeW * 0.45,
      side * Math.cos(roofAngle) * roofSlopeW * 0.48,
    );
    slope.rotation.x = side * roofAngle;
    slope.castShadow = true;
    slope.receiveShadow = true;
    bridgeBody.add(slope);
  }

  group.add(bridgeBody);
  scene.add(group);
  return { colliders, wallColliders };
}
