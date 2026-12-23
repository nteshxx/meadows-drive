import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../types/world';
import { addMergedMesh, pushTransformedGeometry } from '../shared/geometryMerge';
import { addGuardrailAlongSamples, createRibbonGeometry } from '../shared/roadBuilder';
import {
  createSeededRandom,
  getRoadProximity,
  getTerrainHeight,
  PINE_RANGER_TRAIL,
  RED_FOOTBRIDGE_SAMPLES,
  WATER_LEVEL,
} from '../terrainMath';
import type { RegionDefinition } from './types';

/**
 * Micro-landmark overlays for the central regions, drawn from the v5 world-map design:
 * meadows picnic ground + red footbridge, coast Turtle Island with a drivable sandbar,
 * mountain via ferrata + switchback shacks, pine ranger trail, lake sailboats,
 * and the rotating lighthouse beam.
 */
export const microLandmarksOverlay: RegionDefinition = {
  id: 'meadows',
  name: 'Micro Landmarks',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'MicroLandmarks';
    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];
    const updaters: ((elapsed: number, carX: number, carZ: number, reduced: boolean) => void)[] =
      [];

    const rand = createSeededRandom(9701);

    // ---- Meadows: picnic ground + red footbridge over the scenic lake widening (z ≈ 40) ----
    {
      const deck = new THREE.Mesh(
        createRibbonGeometry(RED_FOOTBRIDGE_SAMPLES, false, -2.6, 2.6, 0.02, 2),
        new THREE.MeshStandardMaterial({
          color: '#b5453a',
          roughness: 0.85,
          flatShading: true,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      );
      deck.receiveShadow = true;
      group.add(deck);
      const railGeos: THREE.BufferGeometry[] = [];
      const postMats: THREE.Matrix4[] = [];
      for (const side of [-1, 1] as const) {
        addGuardrailAlongSamples(
          railGeos,
          postMats,
          RED_FOOTBRIDGE_SAMPLES,
          false,
          side * 2.85,
          (a, b) => a.isBridge && b.isBridge,
          wallColliders,
        );
      }
      addMergedMesh(
        group,
        railGeos,
        new THREE.MeshStandardMaterial({
          color: '#d8d8d8',
          roughness: 0.6,
          metalness: 0.2,
          flatShading: true,
        }),
        true,
      );
      // picnic tables with bench planks + stone fire ring near the west meadow bank
      const tables: THREE.BufferGeometry[] = [];
      const fireStones: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 5; i++) {
        const px = -24 - rand() * 22;
        const pz = 22 + rand() * 34;
        const road = getRoadProximity(px, pz);
        if (road.distance < road.halfWidth + 3.2) continue;
        const py = getTerrainHeight(px, pz);
        if (py < WATER_LEVEL + 0.8) continue;
        pushTransformedGeometry(
          tables,
          new THREE.BoxGeometry(2.4, 0.16, 1.1),
          new THREE.Matrix4().makeTranslation(px, py + 0.75, pz),
        );
        for (const bz of [-0.85, 0.85]) {
          pushTransformedGeometry(
            tables,
            new THREE.BoxGeometry(2.3, 0.12, 0.36),
            new THREE.Matrix4().makeTranslation(px, py + 0.44, pz + bz),
          );
        }
        for (const [ox, oz] of [
          [-0.95, 0],
          [0.95, 0],
        ] as const) {
          pushTransformedGeometry(
            tables,
            new THREE.BoxGeometry(0.18, 0.7, 1.9),
            new THREE.Matrix4().makeTranslation(px + ox, py + 0.38, pz + oz),
          );
        }
        colliders.push({ x: px, z: pz, radius: 1.45, minY: py - 0.5, maxY: py + 1.5 });
      }
      const fx = -34;
      const fz = 38;
      if (getRoadProximity(fx, fz).distance >= 7.5) {
        const fy = getTerrainHeight(fx, fz);
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          pushTransformedGeometry(
            fireStones,
            new THREE.DodecahedronGeometry(0.24, 0),
            new THREE.Matrix4().makeTranslation(
              fx + Math.cos(a) * 0.85,
              fy + 0.14,
              fz + Math.sin(a) * 0.85,
            ),
          );
        }
      }
      addMergedMesh(
        group,
        tables,
        new THREE.MeshStandardMaterial({ color: '#9a744c', roughness: 0.9, flatShading: true }),
        true,
        true,
      );
      addMergedMesh(
        group,
        fireStones,
        new THREE.MeshStandardMaterial({ color: '#7a7e85', roughness: 0.94, flatShading: true }),
        false,
        true,
      );
    }

    // ---- Pine forest: ranger trail dirt footpath loop + cedar trailhead arch & bollards ----
    {
      const pathGeos: THREE.BufferGeometry[] = [];
      const posts: THREE.BufferGeometry[] = [];
      const signGeos: THREE.BufferGeometry[] = [];
      const segs = 48;
      const pts: { x: number; y: number; z: number }[] = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const tx = PINE_RANGER_TRAIL.cx + Math.cos(a) * PINE_RANGER_TRAIL.rx;
        const tz = PINE_RANGER_TRAIL.cz + Math.sin(a) * PINE_RANGER_TRAIL.rz;
        pts.push({ x: tx, y: getTerrainHeight(tx, tz), z: tz });
      }
      for (let i = 0; i < segs; i++) {
        const p0 = pts[i];
        const p1 = pts[(i + 1) % segs];
        if (!p0 || !p1) continue;
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const dz = p1.z - p0.z;
        const hLen = Math.hypot(dx, dz) || 1;
        const len3D = Math.hypot(hLen, dy);
        const yaw = Math.atan2(dx, dz);
        const pitch = -Math.atan2(dy, hLen);
        const m = new THREE.Matrix4()
          .makeTranslation((p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5 - 0.03, (p0.z + p1.z) * 0.5)
          .multiply(new THREE.Matrix4().makeRotationY(yaw))
          .multiply(new THREE.Matrix4().makeRotationX(pitch));
        pushTransformedGeometry(
          pathGeos,
          new THREE.BoxGeometry(PINE_RANGER_TRAIL.halfWidth * 2, 0.24, len3D + 0.25),
          m,
        );

        if (i > 0 && i % 6 === 0) {
          const a = (i / segs) * Math.PI * 2;
          const bx = PINE_RANGER_TRAIL.cx + Math.cos(a) * (PINE_RANGER_TRAIL.rx + 1.6);
          const bz = PINE_RANGER_TRAIL.cz + Math.sin(a) * (PINE_RANGER_TRAIL.rz + 1.6);
          if (getRoadProximity(bx, bz).distance >= 6.5) {
            const by = getTerrainHeight(bx, bz);
            pushTransformedGeometry(
              posts,
              new THREE.CylinderGeometry(0.14, 0.17, 1.1, 5).translate(0, 0.55, 0),
              new THREE.Matrix4().makeTranslation(bx, by, bz),
            );
            colliders.push({ x: bx, z: bz, radius: 0.35, minY: by - 0.5, maxY: by + 1.3 });
          }
        }
      }
      addMergedMesh(
        group,
        pathGeos,
        new THREE.MeshStandardMaterial({
          color: '#a98a5f',
          roughness: 0.94,
          flatShading: true,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
        false,
        true,
      );

      // Cedar trailhead arch straddling the east trail entrance along the north-south tangent
      const ax = PINE_RANGER_TRAIL.cx + PINE_RANGER_TRAIL.rx;
      const az = PINE_RANGER_TRAIL.cz;
      if (getRoadProximity(ax, az).distance >= 8.0) {
        const yLeft = getTerrainHeight(ax, az - 1.85);
        const yRight = getTerrainHeight(ax, az + 1.85);
        const topY = Math.max(yLeft, yRight) + 3.1;
        for (const [oz, py] of [
          [-1.85, yLeft],
          [1.85, yRight],
        ] as const) {
          const postH = topY - py + 0.15;
          pushTransformedGeometry(
            posts,
            new THREE.CylinderGeometry(0.16, 0.2, postH, 6).translate(0, postH * 0.5, 0),
            new THREE.Matrix4().makeTranslation(ax, py - 0.15, az + oz),
          );
          colliders.push({ x: ax, z: az + oz, radius: 0.45, minY: py - 0.5, maxY: topY + 0.3 });
        }
        pushTransformedGeometry(
          posts,
          new THREE.BoxGeometry(0.32, 0.28, 4.5),
          new THREE.Matrix4().makeTranslation(ax, topY, az),
        );
        pushTransformedGeometry(
          signGeos,
          new THREE.BoxGeometry(0.14, 0.68, 2.6),
          new THREE.Matrix4().makeTranslation(ax, topY - 0.46, az),
        );
      }
      addMergedMesh(
        group,
        posts,
        new THREE.MeshStandardMaterial({ color: '#6b472f', roughness: 0.92, flatShading: true }),
        true,
        true,
      );
      addMergedMesh(
        group,
        signGeos,
        new THREE.MeshStandardMaterial({ color: '#2e6c3c', roughness: 0.85, flatShading: true }),
        true,
        true,
      );
    }

    // ---- Lake: drifting sailboats ----
    {
      const sailboats: THREE.Group[] = [];
      for (const [bx, bz] of [[236, -34] as const, [236, 34] as const]) {
        const boat = new THREE.Group();
        const hull = new THREE.Mesh(
          new THREE.CylinderGeometry(0.02, 1.8, 4.4, 5).rotateX(Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: '#f2efe6', roughness: 0.85, flatShading: true }),
        );
        boat.add(hull);
        const sail = new THREE.Mesh(
          new THREE.ConeGeometry(1.3, 4.2, 4).translate(0, 2.2, 0),
          new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, flatShading: true }),
        );
        boat.add(sail);
        boat.position.set(bx, WATER_LEVEL + 0.4, bz);
        group.add(boat);
        sailboats.push(boat);
      }
      updaters.push((elapsed, _carX, _carZ, reduced) => {
        if (reduced) return;
        for (let i = 0; i < sailboats.length; i++) {
          const b = sailboats[i];
          if (!b) continue;
          b.position.y = WATER_LEVEL + 0.4 + Math.sin(elapsed * 1.2 + i * 2) * 0.08;
          b.rotation.z = Math.sin(elapsed + i) * 0.05;
        }
      });
    }

    scene.add(group);
    return {
      colliders,
      wallColliders,
      update(elapsed, carX, carZ, reducedMotion) {
        for (const fn of updaters) fn(elapsed, carX, carZ, reducedMotion);
      },
    };
  },
};
