import * as THREE from 'three';
import { createSeededRandom, LIGHTHOUSE_HEADLAND, WINDMILL_POS } from '../terrainMath';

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

  // Coastal gulls near Lighthouse & Beach
  addFlock(
    LIGHTHOUSE_HEADLAND.x - 16,
    13,
    LIGHTHOUSE_HEADLAND.z - 18,
    9,
    [16, 36],
    [new THREE.Color('#f8fafc'), new THREE.Color('#e2e8f0')],
    1.1,
  );
  addFlock(
    -35,
    11,
    228,
    6,
    [14, 28],
    [new THREE.Color('#f8fafc'), new THREE.Color('#e2e8f0')],
    1.05,
  );

  // Lake gulls & herons over Eastern Lake & Windmill
  addFlock(222, 11, 0, 8, [18, 38], [new THREE.Color('#f8fafc'), new THREE.Color('#cbd5e1')], 1.05);
  addFlock(WINDMILL_POS.x, 15, WINDMILL_POS.z, 4, [12, 22], [new THREE.Color('#f1f5f9')], 0.95);

  // Meadows songbirds around river & covered bridge
  addFlock(
    0,
    9,
    -24,
    7,
    [14, 30],
    [new THREE.Color('#4f5d73'), new THREE.Color('#7a5b47'), new THREE.Color('#d97742')],
    0.72,
  );

  // Pine Forest & Alpine hawks
  addFlock(
    -90,
    17,
    -210,
    6,
    [22, 42],
    [new THREE.Color('#5c4636'), new THREE.Color('#3e4652')],
    1.2,
  );
  addFlock(
    45,
    25,
    -250,
    5,
    [20, 38],
    [new THREE.Color('#4c3d32'), new THREE.Color('#665649')],
    1.25,
  );

  // Dune Desert hawks circling the Great Pyramid & Oasis
  addFlock(
    240,
    26,
    218,
    5,
    [20, 40],
    [new THREE.Color('#7a5539'), new THREE.Color('#59402e')],
    1.25,
  );

  // Delta Village wetland egrets above the meandering stream & paddies
  addFlock(
    -206,
    11,
    274,
    7,
    [16, 34],
    [new THREE.Color('#f8fafc'), new THREE.Color('#e2e8f0')],
    1.0,
  );

  // Canyon Mesa eagles soaring near Mesa Arch & overlook rim
  addFlock(
    -286,
    27,
    -266,
    5,
    [18, 36],
    [new THREE.Color('#5b4636'), new THREE.Color('#3a332e')],
    1.3,
  );

  // Frost Peak snow owls over the highland plateau
  addFlock(
    -224,
    16,
    -8,
    4,
    [16, 30],
    [new THREE.Color('#f1f5f9'), new THREE.Color('#dbeafe')],
    0.95,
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
  const birdWasVisible = new Uint8Array(birdCount);
  let lastReduced = false;

  return {
    update(elapsed, carX, carZ, reducedMotion) {
      const t = reducedMotion ? 0 : elapsed;
      const reducedChanged = reducedMotion !== lastReduced;
      lastReduced = reducedMotion;
      let anyUpdated = false;

      // Update birds within 165 units of car; skip re-uploading matrices for birds already hidden
      for (let i = 0; i < birdCount; i++) {
        const b = birds[i];
        if (!b) continue;
        const dx = b.cx - carX;
        const dz = b.cz - carZ;
        if (dx * dx + dz * dz > 165 * 165) {
          if (birdWasVisible[i]) {
            birdWasVisible[i] = 0;
            birdBodies.setMatrixAt(i, zeroMatrix);
            birdLeftWings.setMatrixAt(i, zeroMatrix);
            birdRightWings.setMatrixAt(i, zeroMatrix);
            anyUpdated = true;
          }
          continue;
        }
        const newlyVisible = birdWasVisible[i] === 0;
        if (reducedMotion && !newlyVisible && !reducedChanged) continue;
        birdWasVisible[i] = 1;
        anyUpdated = true;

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

      if (anyUpdated) {
        birdBodies.instanceMatrix.needsUpdate = true;
        birdLeftWings.instanceMatrix.needsUpdate = true;
        birdRightWings.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
