import * as THREE from 'three';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import { SKY_LIFT, getTerrainHeight } from '../../terrainMath';
import type { RegionDefinition } from '../types';


export const skyLiftOverlay: RegionDefinition = {
  id: 'snow',
  name: 'Sky Lift',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'SkyLiftOverlay';

    const state: { cabins: THREE.Group[] } = { cabins: [] };

    // Inline gondola build that also captures cabins
    const railMat = new THREE.MeshStandardMaterial({ color: '#cfd6de', roughness: 0.5, metalness: 0.55, flatShading: true });
    const cabinMat = new THREE.MeshStandardMaterial({ color: '#e5563c', roughness: 0.6, flatShading: true });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#183040', roughness: 0.15, metalness: 0.2, flatShading: true });
    const { topStation, bottomStation } = SKY_LIFT;
    // Terminals sit on their station roofs; the cable stays well above the snow plateau
    const topY = topStation.y + 4.6 + 7.2;
    const botY = bottomStation.y + 4.2 + 7.2;
    const sag = 2.6;
    const spanX = topStation.x - bottomStation.x;
    const spanZ = topStation.z - bottomStation.z;
    const spanLen = Math.hypot(spanX, spanZ);

    const wireGeos: THREE.BufferGeometry[] = [];
    const steps = 48;
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const y0 = THREE.MathUtils.lerp(botY, topY, t0) - sag * 4 * t0 * (1 - t0);
      const y1 = THREE.MathUtils.lerp(botY, topY, t1) - sag * 4 * t1 * (1 - t1);
      const ax = bottomStation.x + spanX * t0;
      const az = bottomStation.z + spanZ * t0;
      const bx = bottomStation.x + spanX * t1;
      const bz = bottomStation.z + spanZ * t1;
      const seg = new THREE.CylinderGeometry(0.09, 0.09, Math.hypot(bx - ax, y1 - y0, bz - az), 5);
      seg.translate(0, 0.5, 0);
      pushTransformedGeometry(
        wireGeos,
        seg,
        new THREE.Matrix4()
          .makeTranslation((ax + bx) / 2, (y0 + y1) / 2, (az + bz) / 2)
          .multiply(
            new THREE.Matrix4().makeRotationFromQuaternion(
              new THREE.Quaternion().setFromUnitVectors(
                new THREE.Vector3(0, 1, 0),
                new THREE.Vector3(bx - ax, y1 - y0, bz - az).normalize(),
              ),
            ),
          ),
      );
    }
    const wireClone: THREE.BufferGeometry[] = [];
    const perp = new THREE.Vector3(-spanZ / spanLen, 0, spanX / spanLen);
    for (const g of wireGeos) {
      const clone = g.clone();
      clone.translate(perp.x * 1.4, 0, perp.z * 1.4);
      wireClone.push(clone);
    }
    addMergedMesh(group, wireGeos, railMat, false, false);
    addMergedMesh(group, wireClone, railMat, false, false);

    for (let i = 1; i <= 3; i++) {
      const t = i / 4;
      const px = bottomStation.x + spanX * t;
      const pz = bottomStation.z + spanZ * t;
      const groundY = getTerrainHeight(px, pz);
      const towerTop = THREE.MathUtils.lerp(botY, topY, t) - sag * 4 * t * (1 - t) + 1.6;
      const towerGeos: THREE.BufferGeometry[] = [
        new THREE.CylinderGeometry(0.5, 0.9, towerTop - groundY, 6).translate(0, 0.5, 0),
      ];
      pushTransformedGeometry(towerGeos, new THREE.BoxGeometry(3.6, 0.4, 0.4), new THREE.Matrix4().makeTranslation(px, towerTop - 0.4, pz).multiply(new THREE.Matrix4().makeRotationY(Math.atan2(spanX, spanZ))));
      pushTransformedGeometry(towerGeos, new THREE.CylinderGeometry(0.5, 0.9, towerTop - groundY, 6).translate(0, (towerTop - groundY) / 2, 0), new THREE.Matrix4().makeTranslation(px, groundY, pz));
      // NOTE: first entry in towerGeos lacks translate; rebuilt below properly
      towerGeos.length = 0;
      pushTransformedGeometry(towerGeos, new THREE.CylinderGeometry(0.5, 0.9, towerTop - groundY, 6).translate(0, (towerTop - groundY) / 2, 0), new THREE.Matrix4().makeTranslation(px, groundY, pz));
      pushTransformedGeometry(towerGeos, new THREE.BoxGeometry(3.6, 0.4, 0.4), new THREE.Matrix4().makeTranslation(px, towerTop - 0.4, pz).multiply(new THREE.Matrix4().makeRotationY(Math.atan2(spanX, spanZ))));
      addMergedMesh(group, towerGeos, railMat, true, true);
    }

    for (const [sx, sz, sy] of [
      [topStation.x, topStation.z, topStation.y],
      [bottomStation.x, bottomStation.z, bottomStation.y],
    ] as const) {
      const shed: THREE.BufferGeometry[] = [];
      pushTransformedGeometry(shed, new THREE.BoxGeometry(7.5, 4.2, 6.5), new THREE.Matrix4().makeTranslation(sx, sy + 2.1, sz));
      pushTransformedGeometry(shed, new THREE.CylinderGeometry(0, 6.2, 2.6, 4).rotateY(Math.PI / 4), new THREE.Matrix4().makeTranslation(sx, sy + 5.4, sz));
      addMergedMesh(group, shed, cabinMat, true, true);
    }

    for (let i = 0; i < SKY_LIFT.cabinCount; i++) {
      const cab = new THREE.Group();
      cab.add(new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.7, 1.6), cabinMat));
      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.8, 1.7), glassMat);
      glass.position.y = 0.25;
      cab.add(glass);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.5, 5), railMat);
      arm.position.y = 1.55;
      cab.add(arm);
      cab.userData.phase = i / SKY_LIFT.cabinCount;
      cab.userData.dir = i % 2 === 0 ? 1 : -1;
      group.add(cab);
      state.cabins.push(cab);
    }

    scene.add(group);

    return {
      colliders: [],
      wallColliders: [],
      update(elapsed, carX, carZ, reducedMotion) {
        if (reducedMotion) return;
        const nearCar = Math.hypot(carX + 200, carZ - 40) < 300;
        for (const cab of state.cabins) {
          const dir = (cab.userData.dir as number) ?? 1;
          const speed = 0.014;
          const phase = (((cab.userData.phase as number) ?? 0) + elapsed * speed * dir) % 1;
          const t = phase < 0 ? phase + 1 : phase;
          const y = THREE.MathUtils.lerp(botY, topY, t) - sag * 4 * t * (1 - t) - 1.0;
          cab.position.set(bottomStation.x + spanX * t, y, bottomStation.z + spanZ * t);
          if (nearCar) {
            cab.position.y += Math.sin(elapsed * 2.2 + t * 12) * 0.05;
          }
        }
      },
    };
  },
};
