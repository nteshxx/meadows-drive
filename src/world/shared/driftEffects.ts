import * as THREE from 'three';
import type { CarState, DriftMarkTuple, SurfaceType } from '../../types/world';
import type { CarRig } from '../builders/createCar';
import { createSeededRandom, getDriveableSurfaceHeight, getRoadProximity } from '../terrainMath';
import { rubberMaterial, smokeMaterial } from './driftMaterials';

const MARK_SECONDS = 6 * 60;
const SMOKE_SECONDS = 1.35;
const SAMPLES_PER_SECOND = 32;
const TIRE_HALF_WIDTH = 0.137;
type Vec4 = [number, number, number, number];
const DUST: Partial<Record<SurfaceType, number>> = {
  sand: 0xffdaa1,
  dirt: 0xdab483,
  meadow: 0xd1c597,
  snow: 0xf3fbff,
  shore: 0xbce6ee,
};

// Two tires sampled at a bounded rate. Even a continuous drift on a 144 Hz
// display cannot overwrite a section before its six minutes have elapsed.
function trailBatch(
  group: THREE.Group,
  name: string,
  order: number,
  seconds: number,
  material: THREE.ShaderMaterial,
  fields: [string, string, string],
) {
  const capacity = 2 * (Math.ceil(seconds * SAMPLES_PER_SECOND) + 1);
  const geometry = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry(2, 2);
  geometry.index = plane.index;
  geometry.setAttribute('position', plane.getAttribute('position'));
  geometry.setAttribute('uv', plane.getAttribute('uv'));
  geometry.instanceCount = 0;
  const data = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * 12), 12);
  data.setUsage(THREE.DynamicDrawUsage);
  fields.forEach((field, i) => {
    geometry.setAttribute(field, new THREE.InterleavedBufferAttribute(data, 4, i * 4));
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  group.add(mesh);
  let cursor = 0;
  let expires = 0;
  function clear() {
    cursor = 0;
    geometry.instanceCount = 0;
    data.clearUpdateRanges();
    mesh.visible = false;
  }
  clear();
  return {
    clear,
    tick(now: number) {
      if (mesh.visible && now >= expires) clear();
    },
    add(values: [...Vec4, ...Vec4, ...Vec4]) {
      data.array.set(values, cursor * 12);
      data.addUpdateRange(cursor * 12, 12);
      data.needsUpdate = true;
      cursor = (cursor + 1) % capacity;
      geometry.instanceCount = Math.min(capacity, geometry.instanceCount + 1);
      expires = Math.max(expires, values[3] + seconds);
      mesh.visible = true;
    },
    exportActive(now: number, maxCount: number): DriftMarkTuple[] {
      const total = geometry.instanceCount;
      if (total === 0) return [];
      const take = Math.min(total, maxCount);
      const out: DriftMarkTuple[] = [];
      const r2 = (n: number) => Math.round(n * 100) / 100;
      const r3 = (n: number) => Math.round(n * 1000) / 1000;
      for (let k = take; k >= 1; k--) {
        const slot = (cursor - k + capacity) % capacity;
        const base = slot * 12;
        const age = now - (data.array[base + 3] ?? now);
        if (age < 0 || age >= seconds) continue;
        out.push([
          r2(data.array[base] ?? 0),
          r2(data.array[base + 1] ?? 0),
          r2(data.array[base + 2] ?? 0),
          Math.round(age * 10) / 10,
          r2(data.array[base + 4] ?? 0),
          r2(data.array[base + 5] ?? 0),
          r2(data.array[base + 6] ?? 0),
          r2(data.array[base + 7] ?? 0),
          r3(data.array[base + 8] ?? 0),
          r3(data.array[base + 9] ?? 0),
          r3(data.array[base + 10] ?? 0),
          r3(data.array[base + 11] ?? 0),
        ]);
      }
      return out;
    },
  };
}

export type DriftEffectsRig = ReturnType<typeof createDriftEffects>;

export function createDriftEffects(scene: THREE.Scene) {
  const group = new THREE.Group();
  group.name = 'DriftEffects';
  scene.add(group);
  const clock = new THREE.Uniform(0);
  const lighting = new THREE.Uniform(0);
  const rubber = trailBatch(
    group,
    'Tire marks',
    -2,
    MARK_SECONDS,
    rubberMaterial(clock, MARK_SECONDS),
    ['startPoint', 'endPoint', 'edges'],
  );
  const smoke = trailBatch(group, 'Tire smoke', 2, SMOKE_SECONDS, smokeMaterial(clock, lighting), [
    'origin',
    'motion',
    'tint',
  ]);
  let markVersion = 0;
  function addRubberMark(values: [...Vec4, ...Vec4, ...Vec4]) {
    rubber.add(values);
    markVersion++;
  }
  const random = createSeededRandom(9183);
  const color = new THREE.Color();
  const point = new THREE.Vector3();

  function tire(side: -1 | 1) {
    const last = new THREE.Vector3();
    let connected = false;
    let edgeX = 0;
    let edgeZ = 0;
    return {
      lift() {
        connected = false;
      },
      sample(car: CarState, rig: CarRig, now: number, reducedMotion: boolean) {
        const mount = rig.wheels[side === -1 ? 2 : 3].position;
        point.set(mount.x, 0, mount.z).applyMatrix4(rig.root.matrix);
        // Test each tire independently at the car's elevation, including overpasses.
        const road = getRoadProximity(point.x, point.z, car.y);
        const ground =
          road.onRoad && (!road.isBridge || road.onBridge)
            ? road
            : getDriveableSurfaceHeight(point.x, point.z, car.y);
        if (Math.abs(point.y - ground.y) > 0.38) {
          connected = false;
          return;
        }
        point.y = ground.y + 0.067;
        const power = car.driftIntensity;
        const dust = DUST[ground.surface];
        if (!reducedMotion) {
          color.setHex(dust ?? 0xeaf0f5);
          const kick = side * (0.3 + random() * 2.3) * power;
          const vx = car.vx * 0.12 + Math.cos(car.heading) * kick;
          const vz = car.vz * 0.12 - Math.sin(car.heading) * kick;
          const rise = 0.54 + random() * 0.66 + power * 0.54;
          const life = SMOKE_SECONDS * (0.56 + 0.22 * power + 0.22 * random());
          smoke.add([
            point.x,
            point.y + 0.06,
            point.z,
            now,
            vx,
            rise,
            vz,
            life,
            color.r,
            color.g,
            color.b,
            power,
          ]);
        }
        if (dust !== undefined || road.distance > road.halfWidth) {
          connected = false;
          return;
        }
        if (connected) {
          const dx = point.x - last.x;
          const dz = point.z - last.z;
          const distance = Math.hypot(dx, dz);
          if (distance < 0.045) return;
          if (distance < 3.5 && Math.abs(point.y - last.y) < 0.15 + distance * 0.45) {
            const nx = (-dz / distance) * TIRE_HALF_WIDTH;
            const nz = (dx / distance) * TIRE_HALF_WIDTH;
            const opacity = 0.18 + 0.6 * power;
            addRubberMark([
              last.x,
              last.y,
              last.z,
              now,
              point.x,
              point.y,
              point.z,
              opacity,
              edgeX,
              edgeZ,
              nx,
              nz,
            ]);
            edgeX = nx;
            edgeZ = nz;
            last.copy(point);
            return;
          }
        }
        last.copy(point);
        const width = Math.sign(car.speed) * TIRE_HALF_WIDTH;
        edgeX = Math.cos(car.heading) * width;
        edgeZ = -Math.sin(car.heading) * width;
        connected = true;
      },
    };
  }

  const left = tire(-1);
  const right = tire(1);
  let lastSample = -Infinity;
  let nextSample = 0;
  function lift() {
    left.lift();
    right.lift();
  }
  return {
    reset() {
      // A reset breaks the strokes but leaves rubber already on the road.
      lift();
      smoke.clear();
    },
    getMarkVersion() {
      return markVersion;
    },
    restoreMarks(marks: readonly DriftMarkTuple[], now: number) {
      clock.value = now;
      for (const m of marks) {
        if (m[3] < 0 || m[3] >= MARK_SECONDS) continue;
        rubber.add([
          m[0],
          m[1],
          m[2],
          now - m[3],
          m[4],
          m[5],
          m[6],
          m[7],
          m[8],
          m[9],
          m[10],
          m[11],
        ]);
      }
    },
    exportMarks(now: number, maxCount = 450): DriftMarkTuple[] {
      return rubber.exportActive(now, maxCount);
    },
    update(car: CarState, rig: CarRig, now: number, reducedMotion: boolean, light: number) {
      clock.value = now;
      lighting.value = light;
      rubber.tick(now);
      smoke.tick(now);
      if (reducedMotion) smoke.clear();
      const lateral = car.vx * Math.cos(car.heading) - car.vz * Math.sin(car.heading);
      if (
        !car.grounded ||
        Math.abs(car.speed) < 4.5 ||
        car.driftIntensity < 0.06 ||
        Math.abs(lateral) < 1.2
      ) {
        lift();
        return;
      }
      if (now < nextSample) return;
      if (now - lastSample > 0.15) lift();
      // Carry the fractional interval between frames, without catch-up bursts.
      nextSample = Math.max(now + 0.5 / SAMPLES_PER_SECOND, nextSample + 1 / SAMPLES_PER_SECOND);
      lastSample = now;
      rig.root.updateMatrix();
      left.sample(car, rig, now, reducedMotion);
      right.sample(car, rig, now, reducedMotion);
    },
  };
}
