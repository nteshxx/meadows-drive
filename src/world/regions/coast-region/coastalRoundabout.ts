import * as THREE from 'three';
import type { CircleCollider, RoadSample } from '../../../types/world';
import { addMergedMesh } from '../../shared/geometryMerge';
import {
  buildInstancedDashes,
  clipCurbOutsideRoad,
  collectDashedLineMatrices,
  createCurbGeometry,
  createRibbonGeometry,
} from '../../shared/roadBuilder';
import {
  COASTAL_LOOP_SAMPLES,
  COASTAL_ROUNDABOUT,
  DELTA_ENTRY_SAMPLES,
  ROAD_BASE_Y,
  ROAD_HALF_WIDTH,
  SEA_BRIDGE_SAMPLES,
  SNOW_COAST_BRIDGE_SAMPLES,
} from '../../terrainMath';

/**
 * Samples an arm spline at `targetRadius` from the roundabout center `(cx, cz)`, choosing the
 * end attached to the roundabout and returning the outward-pointing tangent `(ux, uz)`.
 */
function sampleArmAtRadius(
  samples: readonly RoadSample[],
  cx: number,
  cz: number,
  targetRadius: number,
): { x: number; y: number; z: number; ux: number; uz: number } | undefined {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) return undefined;
  const startNear =
    Math.hypot(first.x - cx, first.z - cz) <= Math.hypot(last.x - cx, last.z - cz);
  const step = startNear ? 1 : -1;
  const startIdx = startNear ? 0 : samples.length - 1;
  const endIdx = startNear ? samples.length - 1 : 0;

  for (let i = startIdx; i !== endIdx; i += step) {
    const a = samples[i];
    const b = samples[i + step];
    if (!a || !b) continue;
    const ra = Math.hypot(a.x - cx, a.z - cz);
    const rb = Math.hypot(b.x - cx, b.z - cz);
    if (ra <= targetRadius && rb >= targetRadius) {
      const denom = rb - ra || 1;
      const t = Math.max(0, Math.min(1, (targetRadius - ra) / denom));
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const z = a.z + (b.z - a.z) * t;
      let tx = a.tx + (b.tx - a.tx) * t;
      let tz = a.tz + (b.tz - a.tz) * t;
      const tLen = Math.hypot(tx, tz) || 1;
      tx /= tLen;
      tz /= tLen;
      if (tx * (x - cx) + tz * (z - cz) < 0) {
        tx = -tx;
        tz = -tz;
      }
      return { x, y, z, ux: tx, uz: tz };
    }
  }
  return undefined;
}

/** Builds the 4-way Coastal Roundabout ring, crosswalks, splitter accents, streetlights, and geodesic fountain island. */
export function buildCoastalRoundabout(
  group: THREE.Group,
  colliders: CircleCollider[],
  roadMat: THREE.Material,
  curbMat: THREE.Material,
  dashMat: THREE.Material,
  samples: readonly RoadSample[],
): void {
  const { x: cx, z: cz, radius, halfWidth } = COASTAL_ROUNDABOUT;
  const roadGeos: THREE.BufferGeometry[] = [];
  const curbGeos: THREE.BufferGeometry[] = [];
  const dashMatrices: THREE.Matrix4[] = [];

  // Main roundabout asphalt ring + inner/outer curbs
  roadGeos.push(createRibbonGeometry(samples, true, -halfWidth, halfWidth, 0.032));

  curbGeos.push(
    createCurbGeometry(samples, true, halfWidth, 1, 0.012),
    createCurbGeometry(
      samples,
      true,
      halfWidth,
      -1,
      0.012,
      undefined,
      undefined,
      (a, b) => {
        let seg: [RoadSample, RoadSample] | null = [a, b];
        for (const armSamples of [
          SNOW_COAST_BRIDGE_SAMPLES,
          COASTAL_LOOP_SAMPLES,
          SEA_BRIDGE_SAMPLES,
          DELTA_ENTRY_SAMPLES,
        ]) {
          seg = clipCurbOutsideRoad(
            seg[0],
            seg[1],
            -1,
            halfWidth,
            armSamples,
            ROAD_HALF_WIDTH,
          );
          if (!seg) return null;
        }
        return seg;
      },
    ),
  );

  collectDashedLineMatrices(dashMatrices, samples, true, {
    spacing: 4.6,
    yOffset: 0.048,
  });

  addMergedMesh(group, roadGeos, roadMat, false);
  addMergedMesh(group, curbGeos, curbMat, false);

  const ringDashes = buildInstancedDashes(dashMatrices, dashMat, 2.0, 0.25);
  if (ringDashes) group.add(ringDashes);

  // Zebra crosswalks & red brick splitter strips aligned directly to each of the 4 actual approach splines
  const armSplines = [
    SNOW_COAST_BRIDGE_SAMPLES,
    COASTAL_LOOP_SAMPLES,
    SEA_BRIDGE_SAMPLES,
    DELTA_ENTRY_SAMPLES,
  ];
  const crossDist = radius + halfWidth + 1.8;

  const whiteStripeGeos: THREE.BufferGeometry[] = [];
  const brickGeos: THREE.BufferGeometry[] = [];
  const dummy = new THREE.Object3D();

  for (const armSamples of armSplines) {
    const pose = sampleArmAtRadius(armSamples, cx, cz, crossDist);
    if (!pose) continue;
    const { x: crossX, y: baseY, z: crossZ, ux, uz } = pose;
    const yaw = Math.atan2(ux, uz);
    const nx = -uz;
    const nz = ux;

    for (let s = -3; s <= 3; s++) {
      if (s === 0) continue;
      const lat = s * 1.08;
      const stripe = new THREE.BoxGeometry(0.42, 0.025, 2.2);
      dummy.position.set(crossX + nx * lat, baseY + 0.046, crossZ + nz * lat);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stripe.applyMatrix4(dummy.matrix);
      whiteStripeGeos.push(stripe);
    }

    const splitter = new THREE.BoxGeometry(0.86, 0.036, 3.6);
    dummy.position.set(crossX, baseY + 0.052, crossZ);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    splitter.applyMatrix4(dummy.matrix);
    brickGeos.push(splitter);
  }

  // Outer red terracotta apron encircling the central landscaped island
  const brickRing = new THREE.RingGeometry(11.35, radius - halfWidth + 0.05, 40);
  brickRing.rotateX(-Math.PI / 2);
  brickRing.translate(cx, ROAD_BASE_Y + 0.045, cz);
  brickGeos.push(brickRing);

  const brickMat = new THREE.MeshStandardMaterial({
    color: '#c85a48',
    roughness: 0.88,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const crosswalkMat = new THREE.MeshStandardMaterial({
    color: '#f5e7b2',
    roughness: 0.75,
    metalness: 0,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  addMergedMesh(group, brickGeos, brickMat, false);
  addMergedMesh(group, whiteStripeGeos, crosswalkMat, false);

  // Landscaped central island: lawn disc, walkways, hedges, benches, trees & geodesic fountain
  const islandY = ROAD_BASE_Y + 0.14;
  const grassMat = new THREE.MeshStandardMaterial({
    color: '#67b04e',
    roughness: 0.92,
    flatShading: true,
  });
  const walkMat = new THREE.MeshStandardMaterial({
    color: '#e2d7c1',
    roughness: 0.88,
    flatShading: true,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#b4afa4',
    roughness: 0.86,
    flatShading: true,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#4eb8cf',
    roughness: 0.18,
    metalness: 0.15,
    flatShading: true,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#7c5335',
    roughness: 0.9,
    flatShading: true,
  });
  const hedgeMat = new THREE.MeshStandardMaterial({
    color: '#4b8f3a',
    roughness: 0.9,
    flatShading: true,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: '#74bc50',
    roughness: 0.85,
    flatShading: true,
  });

  const lawnGeo = new THREE.CylinderGeometry(11.38, 11.42, 0.24, 36);
  lawnGeo.translate(cx, ROAD_BASE_Y + 0.12, cz);
  addMergedMesh(group, [lawnGeo], grassMat, false);

  // Cross walkways & central stone fountain basin
  const walkGeos: THREE.BufferGeometry[] = [];
  for (const rot of [Math.PI * 0.25, Math.PI * 0.75]) {
    const path = new THREE.BoxGeometry(1.9, 0.06, 22.4);
    path.rotateY(rot);
    path.translate(cx, islandY + 0.12, cz);
    walkGeos.push(path);
  }
  const plazaRing = new THREE.CylinderGeometry(5.6, 5.7, 0.08, 16);
  plazaRing.translate(cx, islandY + 0.13, cz);
  walkGeos.push(plazaRing);
  addMergedMesh(group, walkGeos, walkMat, false);

  const stoneGeos: THREE.BufferGeometry[] = [];
  // Octagonal basin curb segments & central fountain pedestal
  const basinBase = new THREE.CylinderGeometry(4.45, 4.65, 0.56, 12);
  basinBase.translate(cx, islandY + 0.36, cz);
  stoneGeos.push(basinBase);
  const pedestal = new THREE.CylinderGeometry(1.1, 1.5, 1.45, 8);
  pedestal.translate(cx, islandY + 1.15, cz);
  stoneGeos.push(pedestal);
  const bowl = new THREE.CylinderGeometry(2.1, 1.2, 0.42, 10);
  bowl.translate(cx, islandY + 1.72, cz);
  stoneGeos.push(bowl);
  addMergedMesh(group, stoneGeos, stoneMat, true);

  const poolGeo = new THREE.CylinderGeometry(3.85, 3.85, 0.12, 12);
  poolGeo.translate(cx, islandY + 0.62, cz);
  addMergedMesh(group, [poolGeo], waterMat, false);

  // Geodesic glass-dome landmark centerpiece
  const domeGeo = new THREE.IcosahedronGeometry(2.25, 1);
  const domeMesh = new THREE.Mesh(
    domeGeo,
    new THREE.MeshStandardMaterial({
      color: '#88d7e4',
      emissive: '#2b6f7e',
      emissiveIntensity: 0.2,
      roughness: 0.18,
      metalness: 0.22,
      transparent: true,
      opacity: 0.78,
      flatShading: true,
    }),
  );
  domeMesh.position.set(cx, islandY + 3.6, cz);
  domeMesh.castShadow = true;
  group.add(domeMesh);

  const cageGeo = new THREE.IcosahedronGeometry(2.3, 1);
  const cageMesh = new THREE.Mesh(
    cageGeo,
    new THREE.MeshStandardMaterial({
      color: '#3f5966',
      wireframe: true,
      roughness: 0.5,
      metalness: 0.35,
    }),
  );
  cageMesh.position.copy(domeMesh.position);
  group.add(cageMesh);

  // 4 Quadrant trees, hedges, benches & flowers inside the central island
  const trunkGeos: THREE.BufferGeometry[] = [];
  const canopyGeos: THREE.BufferGeometry[] = [];
  const hedgeGeos: THREE.BufferGeometry[] = [];
  const benchGeos: THREE.BufferGeometry[] = [];

  for (let q = 0; q < 4; q++) {
    const qa = q * (Math.PI / 2);
    const cos = Math.cos(qa);
    const sin = Math.sin(qa);

    // Park tree
    const tx = cx + cos * 8.2;
    const tz = cz + sin * 8.2;
    const trunk = new THREE.CylinderGeometry(0.24, 0.34, 2.2, 6);
    trunk.translate(tx, islandY + 1.15, tz);
    trunkGeos.push(trunk);

    for (const [ox, oy, oz, r] of [
      [0, 2.8, 0, 1.45],
      [0.65, 2.35, 0.45, 1.05],
      [-0.55, 2.4, -0.5, 1.0],
    ] as const) {
      const puff = new THREE.DodecahedronGeometry(r, 0);
      puff.translate(tx + ox, islandY + oy, tz + oz);
      canopyGeos.push(puff);
    }

    // Side garden hedge & inward-facing bench
    for (const side of [-1, 1] as const) {
      const ha = qa + side * 0.36;
      const hx = cx + Math.cos(ha) * 8.9;
      const hz = cz + Math.sin(ha) * 8.9;
      const bush = new THREE.DodecahedronGeometry(0.85, 0).scale(1.3, 0.72, 1.0);
      bush.rotateY(-ha);
      bush.translate(hx, islandY + 0.45, hz);
      hedgeGeos.push(bush);
    }

    const bx = cx + cos * 5.95;
    const bz = cz + sin * 5.95;
    const bench = new THREE.BoxGeometry(0.55, 0.32, 1.5);
    bench.rotateY(-qa);
    bench.translate(bx, islandY + 0.3, bz);
    benchGeos.push(bench);
  }

  addMergedMesh(group, trunkGeos, woodMat, true);
  addMergedMesh(group, canopyGeos, canopyMat, true);
  addMergedMesh(group, hedgeGeos, hedgeMat, true);
  addMergedMesh(group, benchGeos, woodMat, true);

  // Outer perimeter streetlights tucked safely in the green verges between the 4 road arms
  const poleGeos: THREE.BufferGeometry[] = [];
  const lampGeos: THREE.BufferGeometry[] = [];
  for (const ang of [-Math.PI * 0.75, -Math.PI * 0.25, Math.PI * 0.28, Math.PI * 0.78]) {
    const px = cx + Math.cos(ang) * (radius + halfWidth + 1.9);
    const pz = cz + Math.sin(ang) * (radius + halfWidth + 1.9);
    const pole = new THREE.CylinderGeometry(0.09, 0.13, 4.4, 6);
    pole.translate(px, ROAD_BASE_Y + 2.2, pz);
    poleGeos.push(pole);

    const armX = px - Math.cos(ang) * 0.55;
    const armZ = pz - Math.sin(ang) * 0.55;
    const head = new THREE.BoxGeometry(0.45, 0.16, 0.45);
    head.translate(armX, ROAD_BASE_Y + 4.38, armZ);
    lampGeos.push(head);

    colliders.push({ x: px, z: pz, radius: 0.45, minY: -1, maxY: 5.5 });
  }
  const poleMat = new THREE.MeshStandardMaterial({
    color: '#4c5661',
    roughness: 0.6,
    metalness: 0.4,
    flatShading: true,
  });
  const lampMat = new THREE.MeshStandardMaterial({
    color: '#fff3c4',
    emissive: '#ffd56b',
    emissiveIntensity: 0.9,
    roughness: 0.3,
    flatShading: true,
  });
  addMergedMesh(group, poleGeos, poleMat, true);
  addMergedMesh(group, lampGeos, lampMat, false);

  // Central island curb collider so the car drives cleanly around the ring
  colliders.push({
    x: cx,
    z: cz,
    radius: radius - halfWidth,
    minY: -2,
    maxY: 8.5,
  });
}
