import * as THREE from 'three';

export interface CarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontLeftPivot: THREE.Group;
  frontRightPivot: THREE.Group;
  wheels: THREE.Mesh[];
  brakeMaterial: THREE.MeshStandardMaterial;
  reverseMaterial: THREE.MeshStandardMaterial;
}

/** Creates a stylized low-poly car facing -Z with steerable front wheels and reactive brake lights. */
export function createCar(scene: THREE.Scene): CarRig {
  const root = new THREE.Group();
  root.name = 'PlayerCar';

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const paintMat = new THREE.MeshStandardMaterial({
    color: '#e85d44',
    roughness: 0.42,
    metalness: 0.16,
    flatShading: true,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: '#2d333b',
    roughness: 0.78,
    metalness: 0.1,
    flatShading: true,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: '#9fd3e8',
    roughness: 0.18,
    metalness: 0.35,
    flatShading: true,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#fff6cc',
    emissive: '#ffe999',
    emissiveIntensity: 0.7,
    roughness: 0.2,
  });

  const brakeMaterial = new THREE.MeshStandardMaterial({
    color: '#b82525',
    emissive: '#ff2b2b',
    emissiveIntensity: 0.3,
    roughness: 0.3,
  });

  const reverseMaterial = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    emissive: '#ffffff',
    emissiveIntensity: 0.08,
    roughness: 0.25,
  });

  // Lower chassis & bumpers
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.56, 4.1), paintMat);
  chassis.position.set(0, 0.62, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  bodyGroup.add(chassis);

  const bumperGeo = new THREE.BoxGeometry(2.1, 0.24, 0.24);
  const frontBumper = new THREE.Mesh(bumperGeo, trimMat);
  frontBumper.position.set(0, 0.42, -2.04);
  frontBumper.castShadow = true;
  bodyGroup.add(frontBumper);

  const rearBumper = new THREE.Mesh(bumperGeo, trimMat);
  rearBumper.position.set(0, 0.42, 2.04);
  rearBumper.castShadow = true;
  bodyGroup.add(rearBumper);

  // Cabin & windows
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.64, 2.1), paintMat);
  cabin.position.set(0, 1.2, 0.2);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  bodyGroup.add(cabin);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.46, 0.12), glassMat);
  windshield.position.set(0, 1.18, -0.84);
  windshield.rotation.x = 0.22;
  bodyGroup.add(windshield);

  const rearWindow = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.42, 0.12), glassMat);
  rearWindow.position.set(0, 1.18, 1.24);
  rearWindow.rotation.x = -0.18;
  bodyGroup.add(rearWindow);

  const sideWindows = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.38, 1.65), glassMat);
  sideWindows.position.set(0, 1.2, 0.2);
  bodyGroup.add(sideWindows);

  // Headlights, taillights & reverse lights
  const headlightGeo = new THREE.BoxGeometry(0.34, 0.18, 0.08);
  const taillightGeo = new THREE.BoxGeometry(0.36, 0.18, 0.08);
  const reverseLightGeo = new THREE.BoxGeometry(0.18, 0.14, 0.08);
  for (const side of [-0.72, 0.72]) {
    const headlight = new THREE.Mesh(headlightGeo, headlightMat);
    headlight.position.set(side, 0.68, -2.06);
    bodyGroup.add(headlight);

    const taillight = new THREE.Mesh(taillightGeo, brakeMaterial);
    taillight.position.set(side, 0.7, 2.06);
    bodyGroup.add(taillight);

    const reverseLight = new THREE.Mesh(reverseLightGeo, reverseMaterial);
    reverseLight.position.set(side * 0.62, 0.7, 2.06);
    bodyGroup.add(reverseLight);
  }

  // Wheels (radius 0.38, resting cleanly at y = 0)
  const tireMat = new THREE.MeshStandardMaterial({
    color: '#1f2328',
    roughness: 0.9,
    flatShading: true,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: '#d5dbe0',
    roughness: 0.45,
    metalness: 0.35,
    flatShading: true,
  });

  const tireGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 12);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.3, 8);
  rimGeo.rotateZ(Math.PI / 2);

  const createWheel = (): THREE.Mesh => {
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    tire.add(rim);
    return tire;
  };

  const frontLeftPivot = new THREE.Group();
  frontLeftPivot.position.set(-1.02, 0.38, -1.28);
  const flWheel = createWheel();
  frontLeftPivot.add(flWheel);
  root.add(frontLeftPivot);

  const frontRightPivot = new THREE.Group();
  frontRightPivot.position.set(1.02, 0.38, -1.28);
  const frWheel = createWheel();
  frontRightPivot.add(frWheel);
  root.add(frontRightPivot);

  const rlWheel = createWheel();
  rlWheel.position.set(-1.02, 0.38, 1.28);
  root.add(rlWheel);

  const rrWheel = createWheel();
  rrWheel.position.set(1.02, 0.38, 1.28);
  root.add(rrWheel);

  scene.add(root);

  return {
    root,
    bodyGroup,
    frontLeftPivot,
    frontRightPivot,
    wheels: [flWheel, frWheel, rlWheel, rrWheel],
    brakeMaterial,
    reverseMaterial,
  };
}
