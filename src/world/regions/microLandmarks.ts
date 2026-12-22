import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../types/world';
import { addMergedMesh, pushTransformedGeometry } from '../shared/geometryMerge';
import { addGuardrailAlongSamples, createRibbonGeometry } from '../shared/roadBuilder';
import {
  createSeededRandom,
  getRoadProximity,
  getTerrainHeight,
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
    const updaters: ((elapsed: number, carX: number, carZ: number, reduced: boolean) => void)[] = [];

    const rand = createSeededRandom(9701);

    // ---- Meadows: picnic ground + red footbridge over the scenic lake widening (z ≈ 40) ----
    {
      const bridgeX = 0;
      const deckY = 1.05;
      const samples = Array.from({ length: 13 }, (_, i) => {
        const x = bridgeX - 12 + i * 2;
        return { x, z: 40, y: deckY, tx: 1, tz: 0, isBridge: true } as const;
      });
      const deck = new THREE.Mesh(
        createRibbonGeometry(samples, false, -2.6, 2.6, 0.02, 2),
        new THREE.MeshStandardMaterial({ color: '#b5453a', roughness: 0.85, flatShading: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
      );
      deck.receiveShadow = true;
      group.add(deck);
      const railGeos: THREE.BufferGeometry[] = [];
      const postMats: THREE.Matrix4[] = [];
      for (const side of [-1, 1] as const) {
        addGuardrailAlongSamples(railGeos, postMats, samples, false, side * 2.85, () => true, wallColliders);
      }
      addMergedMesh(group, railGeos, new THREE.MeshStandardMaterial({ color: '#d8d8d8', roughness: 0.6, metalness: 0.2, flatShading: true }), true);
      // picnic tables near the west meadow bank
      const tables: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 5; i++) {
        const px = -18 - rand() * 26;
        const pz = 22 + rand() * 36;
        if (getRoadProximity(px, pz).onRoad) continue;
        const py = getTerrainHeight(px, pz);
        if (py < WATER_LEVEL + 0.8) continue;
        pushTransformedGeometry(tables, new THREE.BoxGeometry(2.4, 0.16, 1.2), new THREE.Matrix4().makeTranslation(px, py + 0.75, pz));
        for (const [ox, oz] of [[-0.95, 0], [0.95, 0]] as const) {
          pushTransformedGeometry(tables, new THREE.BoxGeometry(0.18, 0.7, 1.0), new THREE.Matrix4().makeTranslation(px + ox, py + 0.38, pz + oz));
        }
      }
      addMergedMesh(group, tables, new THREE.MeshStandardMaterial({ color: '#9a744c', roughness: 0.9, flatShading: true }), true, true);
    }

    // ---- Coast: Turtle Island + drivable sandbar causeway ----
    {
      const islX = 6;
      const islZ = 300;
      const islandGeos: THREE.BufferGeometry[] = [];
      // body: stacked shells (turtle silhouette from above)
      pushTransformedGeometry(islandGeos, new THREE.CylinderGeometry(16, 19, 2.6, 9).translate(0, 1.3, 0), new THREE.Matrix4().makeTranslation(islX, WATER_LEVEL - 0.4, islZ));
      pushTransformedGeometry(islandGeos, new THREE.CylinderGeometry(10.5, 13.5, 1.8, 9).translate(0, 0.9, 0), new THREE.Matrix4().makeTranslation(islX, WATER_LEVEL + 2.1, islZ - 2));
      // head + 4 flippers
      pushTransformedGeometry(islandGeos, new THREE.CylinderGeometry(3.4, 4.2, 2.4, 7).translate(0, 1.2, 0), new THREE.Matrix4().makeTranslation(islX, WATER_LEVEL - 0.2, islZ + 19));
      for (const [fx, fz, rot] of [[16, 12, 0.6], [-16, 12, -0.6], [16, -13, 2.4], [-16, -13, -2.4]] as const) {
        pushTransformedGeometry(islandGeos, new THREE.BoxGeometry(9, 1.6, 5).translate(4.5, 0, 0), new THREE.Matrix4().makeTranslation(islX + fx * 0.7, WATER_LEVEL - 0.1, islZ + fz * 0.7).multiply(new THREE.Matrix4().makeRotationY(rot)).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0)));
      }
      addMergedMesh(group, islandGeos, new THREE.MeshStandardMaterial({ color: '#dfc98a', roughness: 0.96, flatShading: true }), true, true);
      // palms + picnic spot on the island
      for (let i = 0; i < 4; i++) {
        const a = rand() * Math.PI * 2;
        colliders.push({ x: islX + Math.cos(a) * 9, z: islZ - 2 + Math.sin(a) * 7, radius: 0.6, minY: WATER_LEVEL, maxY: WATER_LEVEL + 4 });
      }
      // sandbar: keep a shallow strip above water so cars can drive out (no carve)
      const sandbar = new THREE.Mesh(
        new THREE.BoxGeometry(7, 0.5, 52),
        new THREE.MeshStandardMaterial({ color: '#eed492', roughness: 0.95, flatShading: true }),
      );
      sandbar.position.set(islX, WATER_LEVEL - 0.05, islZ - 44);
      sandbar.receiveShadow = true;
      group.add(sandbar);
    }

    // ---- Mountains: via ferrata flags + switchback shacks ----
    {
      const flagMat = new THREE.MeshStandardMaterial({ color: '#e5563c', roughness: 0.7, flatShading: true });
      const flags: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const fx = 20 + t * 60;
        const fz = -286 + t * 18;
        const fy = getTerrainHeight(fx, fz) + 0.5;
        pushTransformedGeometry(flags, new THREE.CylinderGeometry(0.05, 0.06, 2.2, 4).translate(0, 1.1, 0), new THREE.Matrix4().makeTranslation(fx, fy, fz));
        pushTransformedGeometry(flags, new THREE.BoxGeometry(0.8, 0.5, 0.06).translate(0.42, 1.85, 0), new THREE.Matrix4().makeTranslation(fx, fy, fz).multiply(new THREE.Matrix4().makeRotationY(rand() * Math.PI)));
      }
      addMergedMesh(group, flags, flagMat, false, false);

      const shackMat = new THREE.MeshStandardMaterial({ color: '#8a6a4a', roughness: 0.9, flatShading: true });
      const roofMat = new THREE.MeshStandardMaterial({ color: '#4f5b63', roughness: 0.85, flatShading: true });
      const shacks: THREE.BufferGeometry[] = [];
      const roofs: THREE.BufferGeometry[] = [];
      for (const [sx, sz] of [[74, -238] as const, [10, -296] as const]) {
        const sy = getTerrainHeight(sx, sz);
        pushTransformedGeometry(shacks, new THREE.BoxGeometry(4.4, 2.8, 4.0), new THREE.Matrix4().makeTranslation(sx, sy + 1.4, sz));
        pushTransformedGeometry(roofs, new THREE.CylinderGeometry(0, 3.6, 1.8, 4).rotateY(Math.PI / 4), new THREE.Matrix4().makeTranslation(sx, sy + 3.6, sz));
        colliders.push({ x: sx, z: sz, radius: 2.8, minY: sy - 1, maxY: sy + 4.4 });
      }
      addMergedMesh(group, shacks, shackMat, true, true);
      addMergedMesh(group, roofs, roofMat, true, true);
    }

    // ---- Pine forest: ranger trail dirt loop (visual wood-chip band) ----
    {
      const trailPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        trailPts.push(new THREE.Vector3(-100 + Math.cos(a) * 34, 0, -210 + Math.sin(a) * 26));
      }
      const trail = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(trailPts),
        new THREE.LineBasicMaterial({ color: '#a98a5f' }),
      );
      trail.computeLineDistances();
      group.add(trail);
    }

    // ---- Lake: drifting sailboats ----
    {
      const sailboats: THREE.Group[] = [];
      for (const [bx, bz] of [[236, -34] as const, [236, 34] as const]) {
        const boat = new THREE.Group();
        const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 1.8, 4.4, 5).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#f2efe6', roughness: 0.85, flatShading: true }));
        boat.add(hull);
        const sail = new THREE.Mesh(new THREE.ConeGeometry(1.3, 4.2, 4).translate(0, 2.2, 0), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, flatShading: true }));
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

    // ---- Coast: rotating lighthouse beam ----
    {
      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(7, 60, 8, 1, true),
        new THREE.MeshBasicMaterial({ color: '#fff8d8', transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide }),
      );
      const beamPivot = new THREE.Group();
      beam.rotation.z = Math.PI / 2 - 0.12;
      beam.position.set(30, 0, 0);
      beamPivot.add(beam);
      // mount on the lighthouse headland tower (~84, 258)
      const lhY = getTerrainHeight(84, 258);
      beamPivot.position.set(84, lhY + 14.5, 258);
      group.add(beamPivot);
      updaters.push((elapsed, _carX, _carZ, reduced) => {
        if (reduced) return;
        beamPivot.rotation.y = elapsed * 0.7;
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
