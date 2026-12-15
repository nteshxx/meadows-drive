import * as THREE from 'three';
import type { CarState, SurfaceType } from '../../types/world';

const MAX_PARTICLES = 180;

interface SurfaceParticleProfile {
  color: THREE.Color;
  size: number;
  upward: number;
  spread: number;
  rate: number;
  minSpeed: number;
}

const BRAKE_SMOKE_COLOR = new THREE.Color('#e2e8f0');

const SURFACE_PROFILES: Record<SurfaceType, SurfaceParticleProfile> = {
  road: {
    color: new THREE.Color('#b6b2a8'),
    size: 0.24,
    upward: 1.1,
    spread: 1.0,
    rate: 12,
    minSpeed: 15,
  },
  highway: {
    color: new THREE.Color('#adaab0'),
    size: 0.25,
    upward: 1.2,
    spread: 1.1,
    rate: 14,
    minSpeed: 17,
  },
  bridge: {
    color: new THREE.Color('#b8b4ab'),
    size: 0.22,
    upward: 1.0,
    spread: 0.9,
    rate: 10,
    minSpeed: 15,
  },
  tunnel: {
    color: new THREE.Color('#9ea3aa'),
    size: 0.22,
    upward: 0.9,
    spread: 0.8,
    rate: 10,
    minSpeed: 14,
  },
  cobblestone: {
    color: new THREE.Color('#bfb7a8'),
    size: 0.24,
    upward: 1.15,
    spread: 1.0,
    rate: 14,
    minSpeed: 11,
  },
  meadow: {
    color: new THREE.Color('#7bc966'),
    size: 0.28,
    upward: 1.85,
    spread: 1.6,
    rate: 28,
    minSpeed: 4.5,
  },
  sand: {
    color: new THREE.Color('#ebd08d'),
    size: 0.34,
    upward: 2.35,
    spread: 2.1,
    rate: 38,
    minSpeed: 3.5,
  },
  snow: {
    color: new THREE.Color('#f2f8ff'),
    size: 0.36,
    upward: 2.5,
    spread: 2.2,
    rate: 42,
    minSpeed: 3.0,
  },
  shore: {
    color: new THREE.Color('#d2f0ff'),
    size: 0.38,
    upward: 3.4,
    spread: 2.6,
    rate: 48,
    minSpeed: 2.5,
  },
};

export interface SurfaceParticlesRig {
  update: (car: CarState, dt: number, reducedMotion: boolean) => void;
}

/** Pre-allocated pooled InstancedMesh particle emitter for wheel surface dust, sand, snow, water splash, and brake smoke. */
export function createSurfaceParticles(scene: THREE.Scene): SurfaceParticlesRig {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.9,
    metalness: 0,
    flatShading: true,
    transparent: true,
    opacity: 0.82,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
  mesh.name = 'SurfaceParticles';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;

  const px = new Float32Array(MAX_PARTICLES);
  const py = new Float32Array(MAX_PARTICLES);
  const pz = new Float32Array(MAX_PARTICLES);
  const vx = new Float32Array(MAX_PARTICLES);
  const vy = new Float32Array(MAX_PARTICLES);
  const vz = new Float32Array(MAX_PARTICLES);
  const age = new Float32Array(MAX_PARTICLES);
  const life = new Float32Array(MAX_PARTICLES);
  const baseSize = new Float32Array(MAX_PARTICLES);

  const dummy = new THREE.Object3D();
  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  const defaultColor = new THREE.Color('#ffffff');

  for (let i = 0; i < MAX_PARTICLES; i++) {
    age[i] = 999;
    life[i] = 1;
    mesh.setMatrixAt(i, zeroMatrix);
    mesh.setColorAt(i, defaultColor);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);

  let writeCursor = 0;
  let emitAccum = 0;
  let seed = 1337;

  const nextRand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const spawnParticle = (
    x: number,
    y: number,
    z: number,
    velX: number,
    velY: number,
    velZ: number,
    size: number,
    lifetime: number,
    color: THREE.Color,
  ): void => {
    const idx = writeCursor;
    writeCursor = (writeCursor + 1) % MAX_PARTICLES;

    px[idx] = x;
    py[idx] = y;
    pz[idx] = z;
    vx[idx] = velX;
    vy[idx] = velY;
    vz[idx] = velZ;
    age[idx] = 0;
    life[idx] = lifetime;
    baseSize[idx] = size;
    mesh.setColorAt(idx, color);
  };

  return {
    update(car, dt, reducedMotion) {
      if (reducedMotion) {
        for (let i = 0; i < MAX_PARTICLES; i++) {
          if ((age[i] ?? 999) < (life[i] ?? 1)) {
            age[i] = 999;
            mesh.setMatrixAt(i, zeroMatrix);
          }
        }
        mesh.instanceMatrix.needsUpdate = true;
        return;
      }

      const absSpeed = Math.abs(car.speed);
      const profile = SURFACE_PROFILES[car.surface];
      const smokeActive = car.isBraking && absSpeed > 5.5;

      const fx = -Math.sin(car.heading);
      const fz = -Math.cos(car.heading);
      const rx = Math.cos(car.heading);
      const rz = -Math.sin(car.heading);

      let emitRate = 0;
      if (smokeActive) {
        emitRate = 44;
      } else if (absSpeed >= profile.minSpeed) {
        emitRate = profile.rate * Math.min(1.4, absSpeed / 18);
      }

      emitAccum += emitRate * dt;
      let colorDirty = false;

      while (emitAccum >= 1) {
        emitAccum -= 1;
        const side = nextRand() > 0.5 ? 1 : -1;
        const wx = car.x - fx * 1.38 + rx * side * 0.88 + (nextRand() - 0.5) * 0.28;
        const wy = car.y + 0.18;
        const wz = car.z - fz * 1.38 + rz * side * 0.88 + (nextRand() - 0.5) * 0.28;

        const spread = smokeActive ? 1.4 : profile.spread;
        const up = smokeActive ? 1.65 : profile.upward;
        const kickBack = -Math.sign(car.speed || 1) * (1.2 + absSpeed * 0.14);

        spawnParticle(
          wx,
          wy,
          wz,
          fx * kickBack + (nextRand() - 0.5) * spread,
          up * (0.7 + nextRand() * 0.65),
          fz * kickBack + (nextRand() - 0.5) * spread,
          (smokeActive ? 0.42 : profile.size) * (0.75 + nextRand() * 0.5),
          smokeActive ? 0.68 : 0.48 + nextRand() * 0.28,
          smokeActive ? BRAKE_SMOKE_COLOR : profile.color,
        );
        colorDirty = true;
      }

      for (let i = 0; i < MAX_PARTICLES; i++) {
        const curAge = age[i] ?? 999;
        const maxLife = life[i] ?? 1;
        if (curAge >= maxLife) continue;

        const nextAge = curAge + dt;
        age[i] = nextAge;
        if (nextAge >= maxLife) {
          mesh.setMatrixAt(i, zeroMatrix);
          continue;
        }

        const t = nextAge / maxLife;
        const curVy = (vy[i] ?? 0) - 4.2 * dt;
        vy[i] = curVy;
        px[i] = (px[i] ?? 0) + (vx[i] ?? 0) * dt;
        py[i] = (py[i] ?? 0) + curVy * dt;
        pz[i] = (pz[i] ?? 0) + (vz[i] ?? 0) * dt;

        // Grow quickly then shrink cleanly to zero
        const scaleFactor = t < 0.3 ? 0.5 + (t / 0.3) * 0.9 : 1.4 * (1 - (t - 0.3) / 0.7);
        const s = Math.max(0.001, (baseSize[i] ?? 0.25) * scaleFactor);

        dummy.position.set(px[i] ?? 0, py[i] ?? 0, pz[i] ?? 0);
        dummy.rotation.set(nextAge * 2.1 + i, nextAge * 1.4, 0);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }

      mesh.instanceMatrix.needsUpdate = true;
      if (colorDirty && mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}
