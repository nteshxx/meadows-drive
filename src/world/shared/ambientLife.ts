import * as THREE from 'three';
import { bpToWorld, createSeededRandom, LIGHTHOUSE_HEADLAND } from '../terrainMath';

interface OrbitCreature {
  cx: number;
  cy: number;
  cz: number;
  radiusX: number;
  radiusZ: number;
  speed: number;
  phase: number;
  scale: number;
  flapSpeed: number;
}

export interface AmbientLifeRig {
  update: (elapsed: number, carX: number, carZ: number, reducedMotion: boolean) => void;
}

/** Builds distance-culled instanced ambient birds (gulls, songbirds, alpine hawks) across regions. */
export function createAmbientLife(scene: THREE.Scene): AmbientLifeRig {
  const group = new THREE.Group();
  group.name = 'AmbientLife';
  const rand = createSeededRandom(4711);

  const birds: OrbitCreature[] = [];
  const birdColors: THREE.Color[] = [];

  const addFlock = (
    cx: number,
    cy: number,
    cz: number,
    count: number,
    radiusRange: [number, number],
    palette: readonly [THREE.Color, ...THREE.Color[]],
    scaleBase: number,
  ): void => {
    for (let i = 0; i < count; i++) {
      birds.push({
        cx: cx + (rand() - 0.5) * 18,
        cy: cy + (rand() - 0.5) * 4.5,
        cz: cz + (rand() - 0.5) * 18,
        radiusX: radiusRange[0] + rand() * (radiusRange[1] - radiusRange[0]),
        radiusZ: radiusRange[0] + rand() * (radiusRange[1] - radiusRange[0]),
        speed: (0.28 + rand() * 0.25) * (rand() > 0.5 ? 1 : -1),
        phase: rand() * Math.PI * 2,
        scale: scaleBase * (0.85 + rand() * 0.35),
        flapSpeed: 7.5 + rand() * 3.5,
      });
      birdColors.push(palette[Math.floor(rand() * palette.length)] ?? palette[0]);
    }
  };

  const [bayX, bayZ] = bpToWorld(230, 145);
  const [harborX, harborZ] = bpToWorld(880, 580);
  const [lakeX, lakeZ] = bpToWorld(430, 330);
  const [castleX, castleZ] = bpToWorld(735, 765);
  const [alpineX, alpineZ] = bpToWorld(170, 740);

  // Coastal gulls near Lighthouse & Bay
  addFlock(
    LIGHTHOUSE_HEADLAND.x - 16,
    24,
    LIGHTHOUSE_HEADLAND.z - 18,
    10,
    [24, 52],
    [new THREE.Color('#f8fafc'), new THREE.Color('#e2e8f0')],
    1.25,
  );
  addFlock(
    bayX,
    22,
    bayZ,
    8,
    [28, 60],
    [new THREE.Color('#f8fafc'), new THREE.Color('#e2e8f0')],
    1.2,
  );

  // Port & Central Lake gulls
  addFlock(
    harborX,
    28,
    harborZ,
    10,
    [36, 80],
    [new THREE.Color('#f8fafc'), new THREE.Color('#cbd5e1')],
    1.25,
  );
  addFlock(lakeX, 24, lakeZ, 8, [26, 55], [new THREE.Color('#f1f5f9')], 1.15);

  // Castle Highlands & Alpine hawks
  addFlock(
    castleX,
    46,
    castleZ,
    7,
    [34, 72],
    [new THREE.Color('#5c4636'), new THREE.Color('#3e4652')],
    1.35,
  );
  addFlock(
    alpineX,
    125,
    alpineZ,
    7,
    [45, 90],
    [new THREE.Color('#4c3d32'), new THREE.Color('#665649')],
    1.45,
  );

  const birdBodyGeo = new THREE.ConeGeometry(0.14, 0.72, 5);
  birdBodyGeo.rotateX(Math.PI * 0.5);
  const birdWingGeo = new THREE.BoxGeometry(0.65, 0.04, 0.28);
  birdWingGeo.translate(0.32, 0, 0);

  const birdMat = new THREE.MeshStandardMaterial({
    roughness: 0.8,
    metalness: 0.05,
    flatShading: true,
  });

  const birdCount = birds.length;
  const birdBodies = new THREE.InstancedMesh(birdBodyGeo, birdMat, birdCount);
  const birdLeftWings = new THREE.InstancedMesh(birdWingGeo, birdMat, birdCount);
  const birdRightWings = new THREE.InstancedMesh(birdWingGeo, birdMat, birdCount);

  for (let i = 0; i < birdCount; i++) {
    const col = birdColors[i] ?? new THREE.Color('#f8fafc');
    birdBodies.setColorAt(i, col);
    birdLeftWings.setColorAt(i, col);
    birdRightWings.setColorAt(i, col);
  }
  for (const m of [birdBodies, birdLeftWings, birdRightWings]) {
    m.castShadow = false;
    m.receiveShadow = false;
    m.frustumCulled = false;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    group.add(m);
  }

  scene.add(group);

  const dummy = new THREE.Object3D();
  const wingDummy = new THREE.Object3D();
  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  return {
    update(elapsed, carX, carZ, reducedMotion) {
      const t = reducedMotion ? 0 : elapsed;

      // Update birds within 165 units of car
      for (let i = 0; i < birdCount; i++) {
        const b = birds[i];
        if (!b) continue;
        const dx = b.cx - carX;
        const dz = b.cz - carZ;
        if (dx * dx + dz * dz > 165 * 165) {
          birdBodies.setMatrixAt(i, zeroMatrix);
          birdLeftWings.setMatrixAt(i, zeroMatrix);
          birdRightWings.setMatrixAt(i, zeroMatrix);
          continue;
        }

        const angle = b.phase + t * b.speed;
        const x = b.cx + Math.cos(angle) * b.radiusX;
        const z = b.cz + Math.sin(angle) * b.radiusZ;
        const y = b.cy + Math.sin(angle * 2 + b.phase) * 0.7;

        const vx = -Math.sin(angle) * b.radiusX * b.speed;
        const vz = Math.cos(angle) * b.radiusZ * b.speed;
        const yaw = Math.atan2(vx, vz);

        dummy.position.set(x, y, z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(b.scale);
        dummy.updateMatrix();
        birdBodies.setMatrixAt(i, dummy.matrix);

        const flap = reducedMotion ? 0.15 : Math.sin(t * b.flapSpeed + b.phase) * 0.58;
        wingDummy.position.set(x, y, z);
        wingDummy.rotation.set(0, yaw, flap, 'YXZ');
        wingDummy.scale.setScalar(b.scale);
        wingDummy.updateMatrix();
        birdRightWings.setMatrixAt(i, wingDummy.matrix);

        wingDummy.rotation.set(0, yaw + Math.PI, flap, 'YXZ');
        wingDummy.updateMatrix();
        birdLeftWings.setMatrixAt(i, wingDummy.matrix);
      }

      birdBodies.instanceMatrix.needsUpdate = true;
      birdLeftWings.instanceMatrix.needsUpdate = true;
      birdRightWings.instanceMatrix.needsUpdate = true;
    },
  };
}
