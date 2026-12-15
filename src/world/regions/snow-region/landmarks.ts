import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { buildVillageBuildings } from '../../shared/buildingFactory';
import { getTerrainHeight, SNOW_CABIN_POS, SNOWMAN_PLAZA } from '../../terrainMath';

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

/** Builds the Frost Peak Snowman cluster and cozy snow-roofed Alpine Cabin. */
export function createSnowLandmarks(scene: THREE.Scene): CircleCollider[] {
  const group = new THREE.Group();
  group.name = 'SnowLandmarks';
  const colliders: CircleCollider[] = [];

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

  scene.add(group);
  return colliders;
}
