import * as THREE from 'three';
import type { CarState } from '../../types/world';

const SMOKE_COUNT = 44;

interface SmokeParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  spin: number;
  baseScale: number;
}

export interface DriftEffectsRig {
  update: (car: CarState, dt: number, reducedMotion: boolean) => void;
  reset: () => void;
}

/** Creates instanced low-poly tire smoke puffs for drifting. */
export function createDriftEffects(scene: THREE.Scene): DriftEffectsRig {
  const group = new THREE.Group();
  group.name = 'DriftEffects';

  const dummy = new THREE.Object3D();
  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  const smokeGeo = new THREE.IcosahedronGeometry(0.32, 0);
  const smokeMat = new THREE.MeshStandardMaterial({
    color: '#eef2f6',
    roughness: 0.95,
    metalness: 0,
    flatShading: true,
  });
  const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, SMOKE_COUNT);
  smokeMesh.frustumCulled = false;
  smokeMesh.castShadow = false;
  smokeMesh.receiveShadow = false;
  group.add(smokeMesh);

  const particles: SmokeParticle[] = Array.from({ length: SMOKE_COUNT }, () => ({
    x: 0,
    y: -50,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 1,
    life: 0.5,
    spin: 0,
    baseScale: 1,
  }));

  let smokeHead = 0;
  let smokeTimer = 0;

  const reset = (): void => {
    for (let i = 0; i < SMOKE_COUNT; i++) {
      const p = particles[i];
      if (p) p.age = p.life + 1;
      smokeMesh.setMatrixAt(i, zeroMatrix);
    }
    smokeMesh.instanceMatrix.needsUpdate = true;
    smokeTimer = 0;
  };

  reset();
  scene.add(group);

  return {
    reset,
    update(car, dt, reducedMotion) {
      const fx = -Math.sin(car.heading);
      const fz = -Math.cos(car.heading);
      const rx = Math.cos(car.heading);
      const rz = -Math.sin(car.heading);

      // Spawn tire smoke puffs from rear wheels while drifting
      if (!reducedMotion && car.grounded && car.driftIntensity > 0.14) {
        smokeTimer += dt * (0.5 + car.driftIntensity * (car.driftIntensity > 0.6 ? 1.8 : 1.2));
        if (smokeTimer >= 0.042) {
          smokeTimer = 0;
          for (const side of [-1, 1] as const) {
            const p = particles[smokeHead];
            smokeHead = (smokeHead + 1) % SMOKE_COUNT;
            if (!p) continue;
            p.x = car.x - fx * 1.28 + rx * side * 1.02;
            p.y = car.y + 0.22;
            p.z = car.z - fz * 1.28 + rz * side * 1.02;
            p.vx = car.vx * 0.18 + rx * side * (0.5 + car.driftIntensity * 0.9);
            p.vy = 1.15 + car.driftIntensity * 0.7;
            p.vz = car.vz * 0.18 + rz * side * (0.5 + car.driftIntensity * 0.9);
            p.age = 0;
            p.life = 0.48 + car.driftIntensity * 0.22;
            p.spin = (smokeHead * 1.7) % (Math.PI * 2);
            p.baseScale = 0.75 + car.driftIntensity * 0.65;
          }
        }
      } else {
        smokeTimer = 0;
      }

      // Advance smoke puffs
      let smokeDirty = false;
      for (let i = 0; i < SMOKE_COUNT; i++) {
        const p = particles[i];
        if (!p || p.age >= p.life) continue;
        p.age += dt;
        smokeDirty = true;
        if (p.age >= p.life) {
          smokeMesh.setMatrixAt(i, zeroMatrix);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vx *= Math.max(0, 1 - 2.4 * dt);
        p.vz *= Math.max(0, 1 - 2.4 * dt);

        const u = p.age / p.life;
        const size =
          p.baseScale * (u < 0.3 ? 0.45 + (u / 0.3) * 0.95 : 1.4 * (1 - (u - 0.3) / 0.7));
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.spin + p.age * 2.1, p.spin * 0.7, 0);
        dummy.scale.setScalar(Math.max(0.01, size));
        dummy.updateMatrix();
        smokeMesh.setMatrixAt(i, dummy.matrix);
      }
      if (smokeDirty) {
        smokeMesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
