import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import {
  buildInstancedMesh,
  buildPalmTrees,
  type PropPlacement,
} from '../../shared/foliageFactory';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import {
  buildInstancedDashes,
  collectDashedLineMatrices,
  createRibbonGeometry,
} from '../../shared/roadBuilder';
import {
  DESERT_ENTRY_SAMPLES,
  DESERT_LANDMARKS,
  DESERT_LOOP_SAMPLES,
  DESERT_HIGHWAY_SAMPLES,
  createSeededRandom,
  getDesertBlend,
  getRoadProximity,
  getTerrainHeight,
  ROAD_HALF_WIDTH,
  WATER_LEVEL,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';

const dirtRoadColor = '#c9a265';

const pyramidStoneA = new THREE.Color('#e3cf9a');
const pyramidStoneB = new THREE.Color('#d4b877');

/** Stepped low-poly Great Pyramid with two drivable ramp ledges on the west face. */
function buildPyramid(group: THREE.Group, colliders: CircleCollider[]): void {
  const { pyramid } = DESERT_LANDMARKS;
  const half = pyramid.halfBase;
  const steps = 9;
  const stepH = pyramid.height / steps;
  const basePos = pyramid.baseY;
  const stone: THREE.BufferGeometry[] = [];
  const ledges: THREE.BufferGeometry[] = [];
  const PX = pyramid.x;
  const PZ = pyramid.z;

  for (let i = 0; i < steps; i++) {
    const t0 = 1 - i / steps;
    const t1 = 1 - (i + 1) / steps;
    const y0 = basePos + i * stepH;
    const y1 = y0 + stepH;
    const h0 = half * t0;
    const h1 = half * t1;
    stone.push(
      new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          [
            // +Z / -Z / +X / -X side quads of the square frustum band (world-placed at PX, PZ)
            -h0 + PX, y0, h0 + PZ, h0 + PX, y0, h0 + PZ, h0 + PX, y1, h1 + PZ, -h0 + PX, y0, h0 + PZ, h0 + PX, y1, h1 + PZ, -h0 + PX, y1, h1 + PZ,
            h0 + PX, y0, -h0 + PZ, -h0 + PX, y0, -h0 + PZ, -h0 + PX, y1, -h1 + PZ, h0 + PX, y0, -h0 + PZ, -h0 + PX, y1, -h1 + PZ, h0 + PX, y1, -h1 + PZ,
            h0 + PX, y0, h0 + PZ, h0 + PX, y0, -h0 + PZ, h0 + PX, y1, -h1 + PZ, h0 + PX, y0, h0 + PZ, h0 + PX, y1, -h1 + PZ, h0 + PX, y1, h1 + PZ,
            -h0 + PX, y0, -h0 + PZ, -h0 + PX, y0, h0 + PZ, -h0 + PX, y1, h1 + PZ, -h0 + PX, y0, -h0 + PZ, -h0 + PX, y1, h1 + PZ, -h0 + PX, y1, h1 + PZ,
          ],
          3,
        ),
      ),
    );
    if (i % 3 === 1) {
      const ledge = new THREE.BoxGeometry(7.4, 0.34, 6.2);
      ledge.translate(PX - h0 * 0.62, y1 - 0.14, PZ);
      ledges.push(ledge);
    }
  }
  stone.push(
    new THREE.ConeGeometry(half / steps, stepH * 1.6, 4)
      .translate(0, 0, 0)
      .translate(PX, basePos + pyramid.height + stepH * 0.8, PZ),
  );

  const stoneMat = new THREE.MeshStandardMaterial({
    color: pyramidStoneA.clone().lerp(pyramidStoneB, 0.5),
    roughness: 0.96,
    metalness: 0,
    flatShading: true,
  });
  const ledgeMat = new THREE.MeshStandardMaterial({
    color: '#caa963',
    roughness: 0.9,
    metalness: 0,
    flatShading: true,
  });
  addMergedMesh(group, stone, stoneMat, true, true);
  addMergedMesh(group, ledges, ledgeMat, true, true);

  // Ring of boulders keeps cars off the pyramid corners
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    colliders.push({
      x: pyramid.x + Math.cos(a) * (half + 1.5),
      z: pyramid.z + Math.sin(a) * (half + 1.5),
      radius: 1.6,
      minY: basePos - 1,
      maxY: basePos + 2.5,
    });
  }
}

/** Oasis: water disc, palm ring, reeds. */
function buildOasis(group: THREE.Group, colliders: CircleCollider[]): void {
  const { oasis } = DESERT_LANDMARKS;
  const rand = createSeededRandom(9102);
  const groundY = getTerrainHeight(oasis.x, oasis.z);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(oasis.radius, 18),
    new THREE.MeshStandardMaterial({
      color: '#3fb7d8',
      roughness: 0.25,
      metalness: 0.1,
      transparent: true,
      opacity: 0.92,
    }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.set(oasis.x, Math.max(groundY + 0.22, WATER_LEVEL + 0.12), oasis.z);
  group.add(disc);

  const palms: PropPlacement[] = [];
  for (let i = 0; i < 11; i++) {
    const a = rand() * Math.PI * 2;
    const r = oasis.radius + 2.5 + rand() * 4;
    palms.push({
      x: oasis.x + Math.cos(a) * r,
      y: getTerrainHeight(oasis.x + Math.cos(a) * r, oasis.z + Math.sin(a) * r),
      z: oasis.z + Math.sin(a) * r,
      scale: 0.8 + rand() * 0.5,
      yaw: rand() * Math.PI * 2,
    });
  }
  colliders.push(...buildPalmTrees(group, palms, rand));
}

/** Dune camp: tents, campfire glow, supply crates. */
function buildDuneCamp(group: THREE.Group, colliders: CircleCollider[]): void {
  const { duneCamp } = DESERT_LANDMARKS;
  const rand = createSeededRandom(9103);
  const groundY = getTerrainHeight(duneCamp.x, duneCamp.z);
  const tents: THREE.BufferGeometry[] = [];
  const crates: THREE.BufferGeometry[] = [];

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const tx = duneCamp.x + Math.cos(a) * 10;
    const tz = duneCamp.z + Math.sin(a) * 10;
    pushTransformedGeometry(
      tents,
      new THREE.CylinderGeometry(0, 2.6, 3.4, 5, 1),
      new THREE.Matrix4().makeTranslation(tx, groundY + 1.7, tz),
    );
    colliders.push({ x: tx, z: tz, radius: 2.2, minY: groundY - 1, maxY: groundY + 3 });
  }
  for (let i = 0; i < 6; i++) {
    const cx = duneCamp.x + (rand() - 0.5) * 16;
    const cz = duneCamp.z + (rand() - 0.5) * 16;
    pushTransformedGeometry(
      crates,
      new THREE.BoxGeometry(1.1, 1, 1.1),
      new THREE.Matrix4().makeTranslation(cx, getTerrainHeight(cx, cz) + 0.5, cz),
    );
    colliders.push({ x: cx, z: cz, radius: 0.8, minY: groundY - 1, maxY: groundY + 1.5 });
  }

  addMergedMesh(
    group,
    tents,
    new THREE.MeshStandardMaterial({ color: '#c96f3e', roughness: 0.85, flatShading: true }),
    true,
    true,
  );
  addMergedMesh(
    group,
    crates,
    new THREE.MeshStandardMaterial({ color: '#8a6b43', roughness: 0.9, flatShading: true }),
    true,
    true,
  );

  const fire = new THREE.Mesh(
    new THREE.ConeGeometry(0.8, 1.6, 6),
    new THREE.MeshStandardMaterial({
      color: '#ff8a3d',
      emissive: '#ff6a1e',
      emissiveIntensity: 1.6,
      roughness: 0.6,
    }),
  );
  fire.position.set(duneCamp.x, groundY + 0.9, duneCamp.z);
  group.add(fire);
  const glow = new THREE.PointLight('#ff9a4d', 18, 26, 2);
  glow.position.set(duneCamp.x, groundY + 2.1, duneCamp.z);
  group.add(glow);
}

/** Instanced saguaro cacti filling the desert (three arm variants). */
function buildCacti(group: THREE.Group, colliders: CircleCollider[]): void {
  const rand = createSeededRandom(9104);
  const trunkGeo = new THREE.CylinderGeometry(0.42, 0.5, 3.2, 7).translate(0, 1.6, 0);
  const armL = new THREE.CylinderGeometry(0.24, 0.27, 1.3, 6).translate(-0.66, 2.1, 0);
  const armR = new THREE.CylinderGeometry(0.24, 0.27, 1.15, 6).translate(0.66, 2.5, 0);
  const armLUp = new THREE.CylinderGeometry(0.2, 0.24, 0.7, 6).translate(-0.95, 2.75, 0);
  const variants = [
    { geo: trunkGeo, xs: [] as number[], zs: [] as number[], ys: [] as number[] },
    { geo: pushTransformedVariants([trunkGeo, armL]), xs: [] as number[], zs: [] as number[], ys: [] as number[] },
    { geo: pushTransformedVariants([trunkGeo, armL, armR]), xs: [] as number[], zs: [] as number[], ys: [] as number[] },
  ];
  variants.push({ geo: pushTransformedVariants([trunkGeo, armL, armLUp]), xs: [], zs: [], ys: [] });

  let guard = 0;
  const found: { x: number; z: number; y: number; scale: number; arms: number }[] = [];
  while (found.length < 46 && guard < 3000) {
    guard++;
    const x = 150 + rand() * 280;
    const z = 150 + rand() * 220;
    if (getDesertBlend(x, z) < 0.45) continue;
    const road = getRoadProximity(x, z);
    if (road.onRoad) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.6 || y > 7.5) continue;
    if (Math.hypot(x - DESERT_LANDMARKS.pyramid.x, z - DESERT_LANDMARKS.pyramid.z) < 30) continue;
    if (Math.hypot(x - DESERT_LANDMARKS.oasis.x, z - DESERT_LANDMARKS.oasis.z) < 26) continue;
    if (Math.hypot(x - DESERT_LANDMARKS.duneCamp.x, z - DESERT_LANDMARKS.duneCamp.z) < 22) continue;
    found.push({ x, z, y, scale: 0.8 + rand() * 0.7, arms: Math.floor(rand() * 4) });
  }

  for (const p of found) {
    const v = variants[Math.min(3, p.arms)];
    if (!v) continue;
    v.xs.push(p.x);
    v.zs.push(p.z);
    v.ys.push(p.y - 0.12);
    colliders.push({ x: p.x, z: p.z, radius: 0.75, minY: p.y - 1, maxY: p.y + 4 });
  }

  const cactusMat = new THREE.MeshStandardMaterial({ color: '#4f9e55', roughness: 0.8, flatShading: true });
  const dummy = new THREE.Object3D();
  for (const v of variants) {
    if (v.xs.length === 0) continue;
    const mats: THREE.Matrix4[] = [];
    for (let i = 0; i < v.xs.length; i++) {
      dummy.position.set(v.xs[i] ?? 0, v.ys[i] ?? 0, v.zs[i] ?? 0);
      dummy.rotation.set(0, (i % 7) * 0.9, 0);
      const s = 0.85 + ((i * 37) % 30) / 100;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      mats.push(dummy.matrix.clone());
    }
    const mesh = buildInstancedMesh(v.geo, cactusMat, mats);
    if (mesh) group.add(mesh);
  }
}

/** Merge helper: concatenates position-only non-indexed parts into one geometry. */
function pushTransformedVariants(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const bucket: THREE.BufferGeometry[] = [];
  for (const g of geos) {
    pushTransformedGeometry(bucket, g, new THREE.Matrix4());
  }
  const merged = mergeGeosLocal(bucket);
  for (const g of bucket) g.dispose();
  return merged;
}

function mergeGeosLocal(bucket: THREE.BufferGeometry[]): THREE.BufferGeometry {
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
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.computeVertexNormals();
  return out;
}

/** Dune grass tufts: instanced cones filling bare dune interiors. */
function buildDuneGrass(group: THREE.Group): void {
  const rand = createSeededRandom(9105);
  const mats: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  let guard = 0;
  while (mats.length < 220 && guard < 6000) {
    guard++;
    const x = 140 + rand() * 300;
    const z = 140 + rand() * 250;
    if (getDesertBlend(x, z) < 0.35) continue;
    const road = getRoadProximity(x, z);
    if (road.onRoad) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.6 || y > 8) continue;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    const s = 0.5 + rand() * 0.8;
    dummy.scale.set(s, s * (0.7 + rand() * 0.8), s);
    dummy.updateMatrix();
    mats.push(dummy.matrix.clone());
  }
  const mat = new THREE.MeshStandardMaterial({ color: '#c9b96a', roughness: 0.9, flatShading: true });
  const geo = new THREE.ConeGeometry(0.34, 0.9, 5).translate(0, 0.45, 0);
  const mesh = buildInstancedMesh(geo, mat, mats, undefined, false, true);
  if (mesh) group.add(mesh);
}

/** Ferry pier on the SE desert shore: wooden deck over the water with mooring posts. */
function buildFerryPier(group: THREE.Group, colliders: CircleCollider[]): void {
  const { ferryPier } = DESERT_LANDMARKS;
  const dirX = Math.cos((ferryPier.headingDeg * Math.PI) / 180);
  const dirZ = Math.sin((ferryPier.headingDeg * Math.PI) / 180);
  const planks: THREE.BufferGeometry[] = [];
  const posts: THREE.BufferGeometry[] = [];
  for (let s = 0; s < Math.ceil(ferryPier.length / 2.6); s++) {
    const d = s * 2.6;
    const px = ferryPier.x + dirX * d;
    const pz = ferryPier.z + dirZ * d;
    const deckY = WATER_LEVEL + 0.62;
    pushTransformedGeometry(
      planks,
      new THREE.BoxGeometry(3.0, 0.2, 2.4),
      new THREE.Matrix4().makeTranslation(px, deckY, pz),
    );
    if (s % 3 === 0) {
      for (const side of [-1, 1] as const) {
        pushTransformedGeometry(
          posts,
          new THREE.CylinderGeometry(0.13, 0.16, 1.3, 5),
          new THREE.Matrix4().makeTranslation(px + dirZ * 1.35 * side, deckY + 0.5, pz - dirX * 1.35 * side),
        );
      }
    }
  }
  addMergedMesh(
    group,
    planks,
    new THREE.MeshStandardMaterial({ color: '#a37d55', roughness: 0.9, flatShading: true }),
    false,
    true,
  );
  addMergedMesh(
    group,
    posts,
    new THREE.MeshStandardMaterial({ color: '#7d5f42', roughness: 0.9, flatShading: true }),
    false,
    true,
  );
  colliders.push({ x: ferryPier.x, z: ferryPier.z, radius: 2.8, minY: -3, maxY: 1.6 });
}

export const desertRegion: RegionDefinition = {
  id: 'desert',
  name: 'Dune Desert',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'DesertRegion';
    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    const roadMat = new THREE.MeshStandardMaterial({
      color: dirtRoadColor,
      roughness: 0.95,
      metalness: 0,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    for (const [samples, closed] of [
      [DESERT_ENTRY_SAMPLES, false],
      [DESERT_LOOP_SAMPLES, true],
      [DESERT_HIGHWAY_SAMPLES, false],
    ] as const) {
      const ribbon = new THREE.Mesh(
        createRibbonGeometry(samples, closed, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.0, 2),
        roadMat,
      );
      ribbon.receiveShadow = true;
      group.add(ribbon);
    }

    const dashMatrices: THREE.Matrix4[] = [];
    collectDashedLineMatrices(dashMatrices, DESERT_LOOP_SAMPLES, true, { spacing: 5.4, yOffset: 0.03 });
    const dashes = buildInstancedDashes(
      dashMatrices,
      new THREE.MeshStandardMaterial({
        color: '#f2e2b0',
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

    buildPyramid(group, colliders);
    buildOasis(group, colliders);
    buildDuneCamp(group, colliders);
    buildCacti(group, colliders);
    buildDuneGrass(group);
    buildFerryPier(group, colliders);

    scene.add(group);
    return { colliders, wallColliders };
  },
};
