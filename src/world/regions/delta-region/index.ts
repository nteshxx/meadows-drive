import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import { buildInstancedMesh } from '../../shared/foliageFactory';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import {
  addGuardrailAlongSamples,
  buildInstancedDashes,
  collectDashedLineMatrices,
  createRibbonGeometry,
} from '../../shared/roadBuilder';
import {
  DELTA_ENTRY_SAMPLES,
  DELTA_LANDMARKS,
  DELTA_LOOP_SAMPLES,
  DELTA_SNOW_LINK_SAMPLES,
  createSeededRandom,
  getDeltaBlend,
  getRoadProximity,
  getTerrainHeight,
  ROAD_HALF_WIDTH,
  WATER_LEVEL,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';

/** Stilt houses: bamboo pole legs, plank body, pitched tin roof. */
function buildStiltHouses(group: THREE.Group, colliders: CircleCollider[]): void {
  const rand = createSeededRandom(9401);
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#b98d5f', roughness: 0.88, flatShading: true });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#7a4f3a', roughness: 0.85, flatShading: true });
  const legMat = new THREE.MeshStandardMaterial({ color: '#8a6a4a', roughness: 0.92, flatShading: true });
  const bodies: THREE.BufferGeometry[] = [];
  const roofs: THREE.BufferGeometry[] = [];
  const legs: THREE.BufferGeometry[] = [];

  const rows: readonly (readonly [number, number])[] = [
    DELTA_LANDMARKS.stiltRowA,
    DELTA_LANDMARKS.stiltRowB,
  ];
  for (const [cx, cz] of rows) {
    const count = 5;
    const spread = 34;
    const angle = Math.atan2(-1, 0.35) + Math.PI / 2; // rows run roughly along the stream
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    for (let i = 0; i < count; i++) {
      const t = (i - (count - 1) / 2) / (count - 1);
      const hx = cx + dx * spread * t;
      const hz = cz + dz * spread * t;
      const groundY = getTerrainHeight(hx, hz);
      const floorY = Math.max(groundY, WATER_LEVEL) + 1.55;

      // 4 stilt legs
      for (const [ox, oz] of [
        [-1.7, -1.9],
        [1.7, -1.9],
        [-1.7, 1.9],
        [1.7, 1.9],
      ] as const) {
        pushTransformedGeometry(
          legs,
          new THREE.CylinderGeometry(0.14, 0.17, floorY - groundY + 0.6, 5),
          new THREE.Matrix4().makeTranslation(hx + ox, (groundY + floorY) / 2, hz + oz),
        );
      }
      pushTransformedGeometry(
        bodies,
        new THREE.BoxGeometry(4.4, 2.6, 4.2),
        new THREE.Matrix4().makeTranslation(hx, floorY + 1.3, hz),
      );
      pushTransformedGeometry(
        roofs,
        new THREE.ConeGeometry(4.4, 2.2, 4).rotateY(Math.PI / 4),
        new THREE.Matrix4()
          .makeTranslation(hx, floorY + 3.0, hz)
          .multiply(new THREE.Matrix4().makeScale(1.05, 1, 0.92))
          .multiply(new THREE.Matrix4().makeRotationY((rand() - 0.5) * 0.12)),
      );
      colliders.push({ x: hx, z: hz, radius: 2.9, minY: groundY - 0.5, maxY: floorY + 3.4 });
    }
  }
  addMergedMesh(group, legs, legMat, false, true);
  addMergedMesh(group, bodies, bodyMat, true, true);
  addMergedMesh(group, roofs, roofMat, true, true);
}

/** Wooden docks with mooring posts. */
function buildDocks(group: THREE.Group, colliders: CircleCollider[]): void {
  const plankMat = new THREE.MeshStandardMaterial({ color: '#a37d55', roughness: 0.9, flatShading: true });
  const postMat = new THREE.MeshStandardMaterial({ color: '#7d5f42', roughness: 0.9, flatShading: true });
  const planks: THREE.BufferGeometry[] = [];
  const posts: THREE.BufferGeometry[] = [];

  for (const dock of [DELTA_LANDMARKS.dockA, DELTA_LANDMARKS.dockB] as const) {
    const dirX = Math.cos((dock.headingDeg * Math.PI) / 180);
    const dirZ = Math.sin((dock.headingDeg * Math.PI) / 180);
    const shoreY = getTerrainHeight(dock.x, dock.z);
    for (let s = 0; s < 9; s++) {
      const d = s * 2.6;
      const px = dock.x + dirX * d;
      const pz = dock.z + dirZ * d;
      const deckY = Math.max(shoreY, WATER_LEVEL) + 0.55;
      pushTransformedGeometry(
        planks,
        new THREE.BoxGeometry(2.6, 0.18, 2.2),
        new THREE.Matrix4().makeTranslation(px, deckY, pz),
      );
      if (s % 3 === 0) {
        for (const side of [-1, 1] as const) {
          pushTransformedGeometry(
            posts,
            new THREE.CylinderGeometry(0.13, 0.15, 1.15, 5),
            new THREE.Matrix4().makeTranslation(px + dirZ * 1.05 * side, deckY + 0.42, pz - dirX * 1.05 * side),
          );
        }
      }
    }
  }
  addMergedMesh(group, planks, plankMat, false, true);
  addMergedMesh(group, posts, postMat, false, true);
  for (const dock of [DELTA_LANDMARKS.dockA, DELTA_LANDMARKS.dockB] as const) {
    colliders.push({ x: dock.x, z: dock.z, radius: 2.6, minY: -3, maxY: 1.4 });
  }
}

/** Sail Rock: stacked sea arch landmark on the SW shore. */
function buildSailRock(group: THREE.Group, colliders: CircleCollider[]): void {
  const { sailRock } = DELTA_LANDMARKS;
  const rockMat = new THREE.MeshStandardMaterial({ color: '#9a948b', roughness: 0.95, flatShading: true });
  const rockMat2 = new THREE.MeshStandardMaterial({ color: '#8b857c', roughness: 0.95, flatShading: true });
  const base: THREE.BufferGeometry[] = [];
  const arch: THREE.BufferGeometry[] = [];

  // Two leaning pillars + capstone lintel
  pushTransformedGeometry(
    base,
    new THREE.CylinderGeometry(2.4, 3.4, 12, 7).translate(0, 6, 0),
    new THREE.Matrix4()
      .makeTranslation(sailRock.x - 5.4, sailRock.baseY, sailRock.z)
      .multiply(new THREE.Matrix4().makeRotationZ(0.1)),
  );
  pushTransformedGeometry(
    base,
    new THREE.CylinderGeometry(2.2, 3.1, 12, 7).translate(0, 6, 0),
    new THREE.Matrix4()
      .makeTranslation(sailRock.x + 5.6, sailRock.baseY, sailRock.z + 1.5)
      .multiply(new THREE.Matrix4().makeRotationZ(-0.08)),
  );
  pushTransformedGeometry(
    arch,
    new THREE.BoxGeometry(15.5, 2.6, 5.2).translate(0, 1.1, 0),
    new THREE.Matrix4().makeTranslation(sailRock.x + 0.3, sailRock.baseY + 12.2, sailRock.z + 0.6).multiply(new THREE.Matrix4().makeRotationY(0.16)),
  );
  pushTransformedGeometry(
    arch,
    new THREE.ConeGeometry(3.1, 4.2, 6).translate(0, 2.1, 0),
    new THREE.Matrix4().makeTranslation(sailRock.x - 1.5, sailRock.baseY + 14.2, sailRock.z + 0.4),
  );
  addMergedMesh(group, base, rockMat, true, true);
  addMergedMesh(group, arch, rockMat2, true, true);
  colliders.push(
    { x: sailRock.x - 5.4, z: sailRock.z, radius: 3.4, minY: sailRock.baseY, maxY: sailRock.baseY + 12 },
    { x: sailRock.x + 5.6, z: sailRock.z + 1.5, radius: 3.2, minY: sailRock.baseY, maxY: sailRock.baseY + 12 },
  );
}

/** Rice paddies: flat green quads with bund borders. */
function buildPaddies(group: THREE.Group): void {
  const { ricePaddies } = DELTA_LANDMARKS;
  const rand = createSeededRandom(9402);
  const paddyMat = new THREE.MeshStandardMaterial({ color: '#8fd07c', roughness: 0.85, flatShading: true });
  const bundMat = new THREE.MeshStandardMaterial({ color: '#c9b98a', roughness: 0.9, flatShading: true });
  const paddies: THREE.BufferGeometry[] = [];
  const bunds: THREE.BufferGeometry[] = [];
  const cols = 4;
  const rowsN = 3;
  const cw = ricePaddies.w / cols;
  const ch = ricePaddies.h / rowsN;
  for (let r = 0; r < rowsN; r++) {
    for (let c = 0; c < cols; c++) {
      const px = ricePaddies.x - ricePaddies.w / 2 + cw * (c + 0.5);
      const pz = ricePaddies.z - ricePaddies.h / 2 + ch * (r + 0.5);
      const y = getTerrainHeight(px, pz) + 0.05;
      pushTransformedGeometry(
        paddies,
        new THREE.BoxGeometry(cw - 1.2, 0.12, ch - 1.2),
        new THREE.Matrix4().makeTranslation(px, y, pz),
      );
      for (const [ox, oz, w, d] of [
        [0, -ch / 2, cw - 1.0, 0.9],
        [0, ch / 2, cw - 1.0, 0.9],
        [-cw / 2, 0, 0.9, ch - 1.0],
        [cw / 2, 0, 0.9, ch - 1.0],
      ] as const) {
        pushTransformedGeometry(
          bunds,
          new THREE.BoxGeometry(w, 0.55 + rand() * 0.2, d),
          new THREE.Matrix4().makeTranslation(px + ox, y + 0.3, pz + oz),
        );
      }
    }
  }
  addMergedMesh(group, paddies, paddyMat, false, true);
  addMergedMesh(group, bunds, bundMat, false, true);
}

/** Stream reeds: instanced thin cones along the west stream banks. */
function buildReeds(group: THREE.Group): void {
  const rand = createSeededRandom(9403);
  const mats: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  let guard = 0;
  while (mats.length < 130 && guard < 4000) {
    guard++;
    const side = rand() > 0.5 ? 1 : -1;
    const z = 160 + rand() * 250;
    const center = -196 + 14 * Math.sin(z * 0.026);
    const half = 11 + 2.4 * Math.sin(z * 0.04);
    const x = center + side * (half + 1.5 + rand() * 6);
    if (getDeltaBlend(x, z) < 0.3) continue;
    const road = getRoadProximity(x, z);
    if (road.onRoad) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL - 0.4 || y > 2.4) continue;
    dummy.position.set(x, y, z);
    dummy.rotation.set((rand() - 0.5) * 0.2, rand() * Math.PI * 2, (rand() - 0.5) * 0.2);
    const s = 0.7 + rand() * 0.9;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    mats.push(dummy.matrix.clone());
  }
  const geo = new THREE.ConeGeometry(0.22, 1.7, 4).translate(0, 0.85, 0);
  const mat = new THREE.MeshStandardMaterial({ color: '#7dbb6a', roughness: 0.9, flatShading: true });
  const mesh = buildInstancedMesh(geo, mat, mats, undefined, false, true);
  if (mesh) group.add(mesh);
}

interface BoatRig {
  update: (elapsed: number, carX: number, carZ: number, reducedMotion: boolean) => void;
}

/** Fishing boats: low-poly hulls bobbing near the docks. */
function buildBoats(group: THREE.Group): BoatRig {
  const hullMat = new THREE.MeshStandardMaterial({ color: '#e8e2d4', roughness: 0.85, flatShading: true });
  const sailMat = new THREE.MeshStandardMaterial({ color: '#f7f4ea', roughness: 0.8, flatShading: true });
  const boats: { mesh: THREE.Group; baseY: number; phase: number; drift: number }[] = [];
  const spots: [number, number][] = [
    [DELTA_LANDMARKS.dockA.x + 12, DELTA_LANDMARKS.dockA.z + 5],
    [DELTA_LANDMARKS.dockA.x + 18, DELTA_LANDMARKS.dockA.z - 6],
    [DELTA_LANDMARKS.dockB.x + 6, DELTA_LANDMARKS.dockB.z + 10],
  ];
  spots.forEach(([bx, bz], i) => {
    const hull = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 1.5, 3.6, 5).rotateX(Math.PI / 2), hullMat);
    hull.add(body);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 1.0).translate(0.2, 0.55, -0.3), hullMat);
    hull.add(cabin);
    if (i < 2) {
      const sail = new THREE.Mesh(new THREE.ConeGeometry(1.1, 3.2, 4).translate(0, 1.7, 0), sailMat);
      hull.add(sail);
    }
    const baseY = Math.max(getTerrainHeight(bx, bz), WATER_LEVEL) + 0.35;
    hull.position.set(bx, baseY, bz);
    hull.rotation.y = i * 1.3;
    group.add(hull);
    boats.push({ mesh: hull, baseY, phase: i * 2.1, drift: 0.4 + i * 0.17 });
  });

  return {
    update(elapsed, carX, carZ, reducedMotion) {
      if (reducedMotion) return;
      const nearCar = Math.hypot(carX + 196, carZ - 300) < 240;
      if (!nearCar && boats.every((b) => Math.abs(b.mesh.position.y - b.baseY) < 0.001)) return;
      for (const b of boats) {
        b.mesh.position.y = b.baseY + Math.sin(elapsed * 1.4 + b.phase) * 0.09;
        b.mesh.rotation.z = Math.sin(elapsed * 1.1 + b.phase) * 0.045;
      }
    },
  };
}

export const deltaRegion: RegionDefinition = {
  id: 'delta',
  name: 'Delta Village',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'DeltaRegion';
    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    const roadMat = new THREE.MeshStandardMaterial({
      color: '#b7b1a4',
      roughness: 0.92,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const dirtMat = new THREE.MeshStandardMaterial({
      color: '#c9a265',
      roughness: 0.95,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    for (const [samples, closed, mat] of [
      [DELTA_ENTRY_SAMPLES, false, roadMat],
      [DELTA_LOOP_SAMPLES, true, roadMat],
      [DELTA_SNOW_LINK_SAMPLES, false, dirtMat],
    ] as const) {
      const ribbon = new THREE.Mesh(
        createRibbonGeometry(samples, closed, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.0, 2),
        mat,
      );
      ribbon.receiveShadow = true;
      group.add(ribbon);
    }

    const dashMatrices: THREE.Matrix4[] = [];
    collectDashedLineMatrices(dashMatrices, DELTA_LOOP_SAMPLES, true, { spacing: 5.4, yOffset: 0.03 });
    const dashes = buildInstancedDashes(
      dashMatrices,
      new THREE.MeshStandardMaterial({
        color: '#efe6cf',
        roughness: 0.8,
        flatShading: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      2.1,
      0.3,
    );
    if (dashes) group.add(dashes);

    // Footbridge parapets along the delta loop stream crossings
    const railGeos: THREE.BufferGeometry[] = [];
    const postMatrices: THREE.Matrix4[] = [];
    const railMat = new THREE.MeshStandardMaterial({ color: '#8a6a4a', roughness: 0.9, flatShading: true });
    for (const side of [-1, 1] as const) {
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        DELTA_LOOP_SAMPLES,
        true,
        side * (ROAD_HALF_WIDTH + 0.25),
        (a, b) => a.isBridge && b.isBridge,
        wallColliders,
      );
    }
    addMergedMesh(group, railGeos, railMat, true);
    if (postMatrices.length > 0) {
      const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.68, 6);
      const posts = buildInstancedMesh(postGeo, railMat, postMatrices);
      if (posts) group.add(posts);
    }

    buildStiltHouses(group, colliders);
    buildDocks(group, colliders);
    buildSailRock(group, colliders);
    buildPaddies(group);
    buildReeds(group);
    const boats = buildBoats(group);

    scene.add(group);
    return {
      colliders,
      wallColliders,
      update: boats.update,
    };
  },
};
