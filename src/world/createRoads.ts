import * as THREE from 'three';
import {
  BRIDGE_END_X,
  BRIDGE_SAMPLES,
  BRIDGE_START_X,
  CURB_WIDTH,
  EAST_LOOP_SAMPLES,
  getBridgeDeckY,
  ROAD_HALF_WIDTH,
  type RoadSample,
  WEST_LOOP_SAMPLES,
} from './terrainMath';

function createRibbonGeometry(
  samples: RoadSample[],
  closed: boolean,
  halfWidth: number,
  yOffset: number,
): THREE.BufferGeometry {
  const count = samples.length;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const s = samples[i];
    // Perpendicular vector in XZ plane
    const nx = -s.tz;
    const nz = s.tx;
    const y = s.y + yOffset;

    positions.push(s.x - nx * halfWidth, y, s.z - nz * halfWidth);
    positions.push(s.x + nx * halfWidth, y, s.z + nz * halfWidth);
  }

  const segCount = closed ? count : count - 1;
  for (let i = 0; i < segCount; i++) {
    const i0 = i * 2;
    const i1 = ((i + 1) % count) * 2;
    // Counter-clockwise upward-facing triangles
    indices.push(i0, i1, i0 + 1);
    indices.push(i0 + 1, i1, i1 + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function addDashedCenterLine(
  parent: THREE.Group,
  samples: RoadSample[],
  closed: boolean,
  dashMaterial: THREE.Material,
): void {
  const dashGeo = new THREE.BoxGeometry(0.24, 0.03, 1.9);
  const segCount = closed ? samples.length : samples.length - 1;
  const dashMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  let distAccum = 0;
  for (let i = 0; i < segCount; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    distAccum += segLen;

    if (distAccum >= 4.2) {
      distAccum = 0;
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      const my = (a.y + b.y) * 0.5 + 0.02;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const dy = b.y - a.y;
      const pitch = -Math.atan2(dy, segLen);

      dummy.position.set(mx, my, mz);
      dummy.rotation.set(pitch, yaw, 0, 'YXZ');
      dummy.updateMatrix();
      dashMatrices.push(dummy.matrix.clone());
    }
  }

  const instancedDashes = new THREE.InstancedMesh(dashGeo, dashMaterial, dashMatrices.length);
  for (let i = 0; i < dashMatrices.length; i++) {
    instancedDashes.setMatrixAt(i, dashMatrices[i]);
  }
  instancedDashes.receiveShadow = true;
  parent.add(instancedDashes);
}

function addBridgeStructure(
  parent: THREE.Group,
  concreteMat: THREE.Material,
  railMat: THREE.Material,
): void {
  const span = BRIDGE_END_X - BRIDGE_START_X;
  const railZ = ROAD_HALF_WIDTH + 0.25;

  // Bridge deck under-thickness segments + concrete side parapets
  const stepCount = BRIDGE_SAMPLES.length - 1;
  for (let i = 0; i < stepCount; i++) {
    const a = BRIDGE_SAMPLES[i];
    const b = BRIDGE_SAMPLES[i + 1];
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    const segLen = Math.hypot(b.x - a.x, b.y - a.y) + 0.08;
    const tilt = Math.atan2(b.y - a.y, b.x - a.x);

    const deckSlab = new THREE.Mesh(
      new THREE.BoxGeometry(segLen, 0.42, (ROAD_HALF_WIDTH + CURB_WIDTH) * 2),
      concreteMat,
    );
    deckSlab.position.set(mx, my - 0.21, 0);
    deckSlab.rotation.z = tilt;
    deckSlab.castShadow = true;
    deckSlab.receiveShadow = true;
    parent.add(deckSlab);

    for (const side of [-1, 1]) {
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.58, 0.34), railMat);
      parapet.position.set(mx, my + 0.28, side * railZ);
      parapet.rotation.z = tilt;
      parapet.castShadow = true;
      parapet.receiveShadow = true;
      parent.add(parapet);
    }
  }

  // Concrete support pillars anchored into the riverbed
  const pillarFractions = [0.24, 0.5, 0.76];
  for (const f of pillarFractions) {
    const px = BRIDGE_START_X + span * f;
    const deckY = getBridgeDeckY(px);
    const pillarHeight = deckY + 2.8;
    for (const pz of [-2.8, 2.8]) {
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.62, pillarHeight, 6),
        concreteMat,
      );
      pillar.position.set(px, deckY - pillarHeight * 0.5 - 0.2, pz);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      parent.add(pillar);
    }
  }
}

/** Builds concrete road loops, raised light-concrete curbs, dashed markings, and the river bridge. */
export function createRoads(scene: THREE.Scene): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Roads';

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
  });

  const roadConfigs: { samples: RoadSample[]; closed: boolean }[] = [
    { samples: EAST_LOOP_SAMPLES, closed: true },
    { samples: WEST_LOOP_SAMPLES, closed: true },
    { samples: BRIDGE_SAMPLES, closed: false },
  ];

  for (const cfg of roadConfigs) {
    const curbMesh = new THREE.Mesh(
      createRibbonGeometry(cfg.samples, cfg.closed, ROAD_HALF_WIDTH + CURB_WIDTH, -0.015),
      curbMat,
    );
    curbMesh.receiveShadow = true;
    group.add(curbMesh);

    const surfaceMesh = new THREE.Mesh(
      createRibbonGeometry(cfg.samples, cfg.closed, ROAD_HALF_WIDTH, 0.005),
      roadMat,
    );
    surfaceMesh.receiveShadow = true;
    group.add(surfaceMesh);

    addDashedCenterLine(group, cfg.samples, cfg.closed, dashMat);
  }

  addBridgeStructure(group, curbMat, roadMat);

  scene.add(group);
  return group;
}
