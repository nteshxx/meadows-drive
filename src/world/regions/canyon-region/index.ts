import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import { buildInstancedMesh, buildRocks, type RockPlacement } from '../../shared/foliageFactory';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import {
  addGuardrailAlongSamples,
  buildInstancedDashes,
  collectDashedLineMatrices,
  createRibbonGeometry,
} from '../../shared/roadBuilder';
import {
  CANYON_ENTRY_SAMPLES,
  CANYON_LANDMARKS,
  CANYON_LOOP_SAMPLES,
  CANYON_OVERLOOK_SAMPLES,
  createSeededRandom,
  getCanyonBlend,
  getRoadProximity,
  getTerrainHeight,
  ROAD_HALF_WIDTH,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';

/** Mesa Arch: natural rock arch straddling the top plateau rim. */
function buildMesaArch(group: THREE.Group, colliders: CircleCollider[]): void {
  const { mesaArch } = CANYON_LANDMARKS;
  const rockMat = new THREE.MeshStandardMaterial({ color: '#c2996d', roughness: 0.95, flatShading: true });
  const rockMat2 = new THREE.MeshStandardMaterial({ color: '#ad8056', roughness: 0.95, flatShading: true });
  const legs: THREE.BufferGeometry[] = [];
  const span: THREE.BufferGeometry[] = [];

  pushTransformedGeometry(
    legs,
    new THREE.CylinderGeometry(2.0, 3.0, 11, 7).translate(0, 5.5, 0),
    new THREE.Matrix4()
      .makeTranslation(mesaArch.x - 9.5, mesaArch.baseY, mesaArch.z)
      .multiply(new THREE.Matrix4().makeRotationZ(0.12)),
  );
  pushTransformedGeometry(
    legs,
    new THREE.CylinderGeometry(2.0, 2.9, 11, 7).translate(0, 5.5, 0),
    new THREE.Matrix4()
      .makeTranslation(mesaArch.x + 9.8, mesaArch.baseY, mesaArch.z + 2.0)
      .multiply(new THREE.Matrix4().makeRotationZ(-0.1)),
  );
  // spanning deck slab (drivable top) + capstone fin
  pushTransformedGeometry(
    span,
    new THREE.BoxGeometry(21.5, 1.5, 6.4).translate(0, 0.75, 0),
    new THREE.Matrix4()
      .makeTranslation(mesaArch.x + 0.4, mesaArch.baseY + 11.1, mesaArch.z + 0.8)
      .multiply(new THREE.Matrix4().makeRotationY(0.1)),
  );
  pushTransformedGeometry(
    span,
    new THREE.ConeGeometry(2.6, 5.0, 6).translate(0, 2.5, 0),
    new THREE.Matrix4().makeTranslation(mesaArch.x - 1.2, mesaArch.baseY + 12.6, mesaArch.z + 0.5),
  );
  addMergedMesh(group, legs, rockMat, true, true);
  addMergedMesh(group, span, rockMat2, true, true);
  colliders.push(
    { x: mesaArch.x - 9.5, z: mesaArch.z, radius: 3.0, minY: mesaArch.baseY, maxY: mesaArch.baseY + 11 },
    { x: mesaArch.x + 9.8, z: mesaArch.z + 2, radius: 2.9, minY: mesaArch.baseY, maxY: mesaArch.baseY + 11 },
  );
}

/** Mining outpost: sheds, ore carts, tailings piles. */
function buildOutpost(group: THREE.Group, colliders: CircleCollider[]): void {
  const { outpost } = CANYON_LANDMARKS;
  const rand = createSeededRandom(9501);
  const shedMat = new THREE.MeshStandardMaterial({ color: '#8f9aa3', roughness: 0.85, flatShading: true });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#5f6a73', roughness: 0.8, flatShading: true });
  const cartMat = new THREE.MeshStandardMaterial({ color: '#6e5a43', roughness: 0.9, flatShading: true });
  const sheds: THREE.BufferGeometry[] = [];
  const roofs: THREE.BufferGeometry[] = [];
  const carts: THREE.BufferGeometry[] = [];

  for (let i = 0; i < 3; i++) {
    const sx = outpost.x + (i - 1) * 9;
    const sz = outpost.z + (rand() - 0.5) * 6;
    const gy = getTerrainHeight(sx, sz);
    pushTransformedGeometry(
      sheds,
      new THREE.BoxGeometry(5.6, 3.0, 4.6),
      new THREE.Matrix4().makeTranslation(sx, gy + 1.5, sz),
    );
    pushTransformedGeometry(
      roofs,
      new THREE.CylinderGeometry(0, 4.4, 1.9, 4).rotateY(Math.PI / 4),
      new THREE.Matrix4().makeTranslation(sx, gy + 3.9, sz),
    );
    colliders.push({ x: sx, z: sz, radius: 3.4, minY: gy - 1, maxY: gy + 4.6 });
  }
  for (let i = 0; i < 4; i++) {
    const cx = outpost.x + (rand() - 0.5) * 24;
    const cz = outpost.z + 10 + rand() * 10;
    const cy = getTerrainHeight(cx, cz);
    pushTransformedGeometry(
      carts,
      new THREE.BoxGeometry(2.0, 1.1, 3.0).translate(0, 0.55, 0),
      new THREE.Matrix4().makeTranslation(cx, cy, cz).multiply(new THREE.Matrix4().makeRotationY(rand() * Math.PI)),
    );
    colliders.push({ x: cx, z: cz, radius: 1.4, minY: cy - 1, maxY: cy + 1.6 });
  }
  addMergedMesh(group, sheds, shedMat, true, true);
  addMergedMesh(group, roofs, roofMat, true, true);
  addMergedMesh(group, carts, cartMat, false, true);
}

/** Dry riverbed: flat pebble strip through the canyon floor (visual only). */
function buildRiverbed(group: THREE.Group): void {
  const [fx, fz] = CANYON_LANDMARKS.riverbedFrom;
  const [tx, tz] = CANYON_LANDMARKS.riverbedTo;
  const steps = 26;
  const bed: THREE.BufferGeometry[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = fx + (tx - fx) * t;
    const z = fz + (tz - fz) * t;
    const y = getTerrainHeight(x, z) + 0.06;
    pushTransformedGeometry(
      bed,
      new THREE.BoxGeometry(7.5, 0.14, 18),
      new THREE.Matrix4()
        .makeTranslation(x, y, z)
        .multiply(new THREE.Matrix4().makeRotationY(Math.atan2(tx - fx, tz - fz))),
    );
  }
  addMergedMesh(
    group,
    bed,
    new THREE.MeshStandardMaterial({ color: '#d8c4a0', roughness: 0.95, flatShading: true }),
    false,
    true,
  );
}

/** Scrub pines + boulders filling the canyon slopes. */
function buildCanyonFill(group: THREE.Group, colliders: CircleCollider[]): void {
  const rand = createSeededRandom(9502);
  const pineMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  let guard = 0;
  while (pineMatrices.length < 90 && guard < 4000) {
    guard++;
    const x = -140 - rand() * 240;
    const z = -160 - rand() * 240;
    if (getCanyonBlend(x, z) < 0.35) continue;
    const road = getRoadProximity(x, z);
    if (road.onRoad) continue;
    const y = getTerrainHeight(x, z);
    if (y > 15.5) continue;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    const s = 0.7 + rand() * 0.9;
    dummy.scale.set(s, s * (0.8 + rand() * 0.5), s);
    dummy.updateMatrix();
    pineMatrices.push(dummy.matrix.clone());
  }
  const pineMat = new THREE.MeshStandardMaterial({ color: '#4a7b4e', roughness: 0.88, flatShading: true });
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#6e4f38', roughness: 0.9, flatShading: true });
  // Two-part tree via merged cone+cylinder geometry
  const treeGeo = mergeLocal([
    new THREE.CylinderGeometry(0.16, 0.22, 1.2, 5).translate(0, 0.6, 0),
    new THREE.ConeGeometry(1.15, 2.6, 6).translate(0, 2.4, 0),
  ]);
  const trees = buildInstancedMesh(treeGeo, pineMat, pineMatrices);
  if (trees) group.add(trees);
  void trunkMat;

  // Boulders along the mesa rims
  const boulders: RockPlacement[] = [];
  guard = 0;
  while (boulders.length < 46 && guard < 4000) {
    guard++;
    const x = -140 - rand() * 260;
    const z = -160 - rand() * 250;
    if (getCanyonBlend(x, z) < 0.4) continue;
    const road = getRoadProximity(x, z);
    if (road.onRoad) continue;
    const y = getTerrainHeight(x, z);
    const s = 0.6 + rand() * 1.8;
    boulders.push({
      x, y: y - 0.3, z,
      scale: 1, yaw: rand() * Math.PI * 2,
      sx: s, sy: s * (0.7 + rand() * 0.6), sz: s,
      rx: (rand() - 0.5) * 0.4, rz: (rand() - 0.5) * 0.4,
    });
  }
  colliders.push(
    ...buildRocks(
      group,
      boulders,
      [new THREE.Color('#b3835a'), new THREE.Color('#9c7450'), new THREE.Color('#c09468')],
      rand,
    ),
  );
}

function mergeLocal(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const bucket: THREE.BufferGeometry[] = [];
  for (const g of geos) pushTransformedGeometry(bucket, g, new THREE.Matrix4());
  let total = 0;
  for (const g of bucket) total += g.attributes.position?.count ?? 0;
  const pos = new Float32Array(total * 3);
  let off = 0;
  for (const g of bucket) {
    const p = g.attributes.position;
    if (!p) continue;
    pos.set(p.array as Float32Array, off * 3);
    off += p.count;
  }
  for (const g of bucket) g.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.computeVertexNormals();
  return out;
}

export const canyonRegion: RegionDefinition = {
  id: 'canyon',
  name: 'Canyon Mesa',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'CanyonRegion';
    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    const dirtMat = new THREE.MeshStandardMaterial({
      color: '#c99a63',
      roughness: 0.95,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    for (const [samples, closed] of [
      [CANYON_ENTRY_SAMPLES, false],
      [CANYON_LOOP_SAMPLES, true],
      [CANYON_OVERLOOK_SAMPLES, false],
    ] as const) {
      const ribbon = new THREE.Mesh(
        createRibbonGeometry(samples, closed, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.0, 2),
        dirtMat,
      );
      ribbon.receiveShadow = true;
      group.add(ribbon);
    }

    const dashMatrices: THREE.Matrix4[] = [];
    collectDashedLineMatrices(dashMatrices, CANYON_LOOP_SAMPLES, true, { spacing: 5.6, yOffset: 0.03 });
    const dashes = buildInstancedDashes(
      dashMatrices,
      new THREE.MeshStandardMaterial({
        color: '#efe0bd',
        roughness: 0.8,
        flatShading: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      2.2,
      0.3,
    );
    if (dashes) group.add(dashes);

    // Guardrails on the high west rim of the loop (fall protection)
    const railGeos: THREE.BufferGeometry[] = [];
    const postMatrices: THREE.Matrix4[] = [];
    const railMat = new THREE.MeshStandardMaterial({ color: '#cfd6de', roughness: 0.55, metalness: 0.35, flatShading: true });
    for (const side of [-1, 1] as const) {
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        CANYON_LOOP_SAMPLES,
        true,
        side * (ROAD_HALF_WIDTH + 0.25),
        (a, b) => a.y > 5 && b.y > 5 && a.x < -240,
        wallColliders,
      );
    }
    addMergedMesh(group, railGeos, railMat, true);
    if (postMatrices.length > 0) {
      const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.68, 6);
      const posts = buildInstancedMesh(postGeo, railMat, postMatrices);
      if (posts) group.add(posts);
    }

    buildMesaArch(group, colliders);
    buildOutpost(group, colliders);
    buildRiverbed(group);
    buildCanyonFill(group, colliders);

    scene.add(group);
    return { colliders, wallColliders };
  },
};
