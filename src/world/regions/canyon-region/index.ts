import * as THREE from 'three';
import type { CircleCollider, RoadSample } from '../../../types/world';
import { buildInstancedMesh, buildRocks, type RockPlacement } from '../../shared/foliageFactory';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import {
  buildInstancedDashes,
  collectDashedLineMatrices,
  createCurbGeometry,
  createRibbonGeometry,
  isCurbInsideRoad,
  minDistSqToSamples,
} from '../../shared/roadBuilder';
import {
  CANYON_LANDMARKS,
  CANYON_LOOP_SAMPLES,
  createSeededRandom,
  getCanyonBlend,
  getRoadProximity,
  getTerrainHeight,
  PLAYABLE_RADIUS,
  ROAD_HALF_WIDTH,
  SNOW_COAST_BRIDGE_SAMPLES,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Returns an indexed/non-indexed stratified low-poly canyon sandstone color for height `y`. */
function sampleStrataColor(y: number, jitter: number): THREE.Color {
  const band = Math.sin(y * 0.95) * 0.5 + 0.5;
  const strataA = new THREE.Color('#974a2f');
  const strataB = new THREE.Color('#c27147');
  const strataC = new THREE.Color('#da9660');
  const col = strataA.clone().lerp(strataB, band);
  if (band > 0.65) {
    col.lerp(strataC, (band - 0.65) / 0.35);
  }
  col.offsetHSL(0, jitter * 0.04, jitter * 0.06);
  return col;
}

/** Applies flat-faceted geological strata vertex colors to a rock BufferGeometry. */
function applyStrataColors(geo: THREE.BufferGeometry, seed: number): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  nonIndexed.computeVertexNormals();
  const pos = nonIndexed.attributes.position;
  if (!pos) return nonIndexed;
  const rand = createSeededRandom(seed);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const avgY = ((pos.getY(i) ?? 0) + (pos.getY(i + 1) ?? 0) + (pos.getY(i + 2) ?? 0)) / 3;
    const col = sampleStrataColor(avgY, (rand() - 0.5) * 0.9);
    for (let v = 0; v < 3; v++) {
      colors[(i + v) * 3] = col.r;
      colors[(i + v) * 3 + 1] = col.g;
      colors[(i + v) * 3 + 2] = col.b;
    }
  }
  nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return nonIndexed;
}

/** Builds a continuous fluted low-poly mesa geometry with flared talus apron, sheer cliffs, and flat cap. */
function createSculptedMesaGeometry(
  baseRadius: number,
  height: number,
  seed: number,
): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const sectors = 11;
  const profile: readonly [number, number][] = [
    [0.0, 1.12],
    [0.26, 0.78],
    [0.52, 0.68],
    [0.78, 0.62],
    [0.92, 0.65],
    [1.0, 0.54],
  ];

  const sectorScale = Array.from({ length: sectors }, () => 0.78 + rand() * 0.44);
  const ringPts: THREE.Vector3[][] = [];

  for (let r = 0; r < profile.length; r++) {
    const [hf, rf] = profile[r] ?? [0, 1];
    const ring: THREE.Vector3[] = [];
    for (let s = 0; s < sectors; s++) {
      const ang = (s / sectors) * Math.PI * 2 + (r % 2) * 0.08;
      const flute = sectorScale[s] ?? 1;
      const micro = 0.93 + rand() * 0.14;
      const rad = baseRadius * rf * flute * micro;
      ring.push(new THREE.Vector3(Math.cos(ang) * rad, hf * height, Math.sin(ang) * rad));
    }
    ringPts.push(ring);
  }

  const positions: number[] = [];
  const indices: number[] = [];
  const ringOffset: number[] = [];

  for (const ring of ringPts) {
    ringOffset.push(positions.length / 3);
    for (const p of ring) positions.push(p.x, p.y, p.z);
  }

  for (let r = 0; r < ringPts.length - 1; r++) {
    const row0 = ringOffset[r] ?? 0;
    const row1 = ringOffset[r + 1] ?? 0;
    for (let s = 0; s < sectors; s++) {
      const sNext = (s + 1) % sectors;
      const a = row0 + s;
      const b = row0 + sNext;
      const c = row1 + s;
      const d = row1 + sNext;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const topCenterIdx = positions.length / 3;
  positions.push(0, height + 0.15, 0);
  const topRow = ringOffset[ringPts.length - 1] ?? 0;
  for (let s = 0; s < sectors; s++) {
    const sNext = (s + 1) % sectors;
    indices.push(topRow + s, topCenterIdx, topRow + sNext);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return applyStrataColors(geo, seed);
}

/** Builds a sculpted natural sandstone Canyon Mesa Arch geometry spanning across the road cleanly. */
function createMesaArchGeometry(anchor: RoadSample, seed: number): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const yaw = Math.atan2(anchor.tx, anchor.tz);
  const halfSpan = 12.6;
  const baseDrop = -4.2;
  const crownCenterY = 12.0;
  const steps = 16;
  const profPts = 8;

  const profAngles = Array.from({ length: profPts }, (_, k) => (k / profPts) * Math.PI * 2);
  const profRough = profAngles.map(() => 0.84 + rand() * 0.3);

  const positions: number[] = [];
  const indices: number[] = [];
  const rings: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const t = u * 2 - 1;
    const archH = 1 - t * t;
    const centerLat = t * halfSpan;
    const centerY = baseDrop + (crownCenterY - baseDrop) * archH ** 0.82;

    const eps = 0.01;
    const tNext = Math.min(1, t + eps);
    const tPrev = Math.max(-1, t - eps);
    const yNext = baseDrop + (crownCenterY - baseDrop) * (1 - tNext * tNext) ** 0.82;
    const yPrev = baseDrop + (crownCenterY - baseDrop) * (1 - tPrev * tPrev) ** 0.82;
    const dLat = (tNext - tPrev) * halfSpan;
    const dY = yNext - yPrev;
    const tLen = Math.hypot(dLat, dY) || 1;
    const nLat = -dY / tLen;
    const nY = dLat / tLen;

    const legFlare = 1 + 0.72 * t * t;
    const radDepth = 4.6 * legFlare;
    const radThick = 2.65 * legFlare;

    rings.push(positions.length / 3);
    for (let k = 0; k < profPts; k++) {
      const ang = profAngles[k] ?? 0;
      const rough = profRough[k] ?? 1;
      const radial = Math.cos(ang) * radThick * rough;
      const depth = Math.sin(ang) * radDepth * (0.9 + 0.16 * Math.sin(u * Math.PI * 3 + k));
      let lx = centerLat + nLat * radial;
      let ly = centerY + nY * radial;
      const lz = depth;

      const topPlateau = crownCenterY + 3.4;
      if (ly > topPlateau) ly = topPlateau + (ly - topPlateau) * 0.15;
      if (Math.abs(lx) < 8.6 && ly < 8.5) {
        lx = Math.sign(lx || 1) * 8.6;
      }

      positions.push(lx, ly, lz);
    }
  }

  for (let i = 0; i < steps; i++) {
    const r0 = rings[i] ?? 0;
    const r1 = rings[i + 1] ?? 0;
    for (let k = 0; k < profPts; k++) {
      const kNext = (k + 1) % profPts;
      indices.push(r0 + k, r1 + k, r0 + kNext);
      indices.push(r0 + kNext, r1 + k, r1 + kNext);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.applyMatrix4(
    new THREE.Matrix4()
      .makeTranslation(anchor.x, anchor.y, anchor.z)
      .multiply(new THREE.Matrix4().makeRotationY(yaw)),
  );
  return applyStrataColors(geo, seed);
}

/** Sculpted Monument Valley-style Canyon Mesas flanking both sides of the road and a natural Mesa Arch. */
function buildCanyonCliffsAndMesa(group: THREE.Group, colliders: CircleCollider[]): void {
  const mesaMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
  });

  const canyonGeos: THREE.BufferGeometry[] = [];

  const mesaSpecs: readonly [number, number, number, number, number, number, number, number][] = [
    [-274, -254, 15.5, 22.0, 1.5, 0.92, 0.25, 9511],
    [-254, -264, 16.5, 24.5, 1.35, 0.9, -0.35, 9512],
    [-290, -266, 13.0, 18.0, 1.25, 0.88, 0.65, 9513],
    [-282, -200, 13.5, 19.5, 1.45, 0.85, -0.18, 9521],
    [-268, -192, 12.5, 18.0, 1.3, 0.9, 0.42, 9522],
    [-296, -184, 14.5, 22.5, 1.4, 0.95, -0.5, 9523],
    [-276, -166, 14.0, 20.5, 1.45, 0.88, 0.12, 9524],
    [-292, -158, 15.0, 23.0, 1.3, 0.95, 0.72, 9525],
    [-344, -276, 14.5, 21.0, 1.2, 1.0, 0.3, 9531],
    [-344, -250, 13.5, 18.5, 1.25, 0.95, -0.25, 9532],
  ];

  for (const [cx, cz, radius, height, sx, sz, yaw, seed] of mesaSpecs) {
    const clearDist = ROAD_HALF_WIDTH + radius * 0.72;
    if (getRoadProximity(cx, cz).distance < clearDist) continue;
    const baseY = getTerrainHeight(cx, cz) - 2.4;
    const mesaGeo = createSculptedMesaGeometry(radius, height, seed);
    mesaGeo.applyMatrix4(
      new THREE.Matrix4()
        .makeTranslation(cx, baseY, cz)
        .multiply(new THREE.Matrix4().makeRotationY(yaw))
        .multiply(new THREE.Matrix4().makeScale(sx, 1, sz)),
    );
    canyonGeos.push(mesaGeo);
    colliders.push({
      x: cx,
      z: cz,
      radius: radius * Math.max(sx, sz) * 0.75,
      minY: baseY,
      maxY: baseY + height + 1.5,
    });
  }

  const archAnchor = CANYON_LOOP_SAMPLES[99];
  if (archAnchor) {
    canyonGeos.push(createMesaArchGeometry(archAnchor, 9555));
    const nx = -archAnchor.tz;
    const nz = archAnchor.tx;
    for (const side of [-1, 1] as const) {
      const px = archAnchor.x + nx * side * 12.2;
      const pz = archAnchor.z + nz * side * 12.2;
      const baseY = getTerrainHeight(px, pz) - 2.2;
      const footGeo = createSculptedMesaGeometry(5.6, 8.2, side > 0 ? 9557 : 9558);
      footGeo.applyMatrix4(
        new THREE.Matrix4()
          .makeTranslation(px, baseY, pz)
          .multiply(new THREE.Matrix4().makeRotationY(side * 0.7)),
      );
      canyonGeos.push(footGeo);
      colliders.push({
        x: px,
        z: pz,
        radius: 4.4,
        minY: baseY,
        maxY: archAnchor.y + 13.0,
      });
    }
  }

  addMergedMesh(group, canyonGeos, mesaMat, true, true);
}

/** Dry riverbed: continuous ground-hugging pebble wash & flat river cobbles along the canyon basin. */
function buildRiverbed(group: THREE.Group): void {
  const [fx, fz] = CANYON_LANDMARKS.riverbedFrom;
  const [tx, tz] = CANYON_LANDMARKS.riverbedTo;
  const rand = createSeededRandom(9503);
  const washSamples: {
    x: number;
    y: number;
    z: number;
    tx: number;
    tz: number;
    isBridge: boolean;
  }[] = [];
  const count = 20;
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const bx = fx + (tx - fx) * t;
    const bz = fz + (tz - fz) * t + Math.sin(t * Math.PI) * 3.5;
    if (getRoadProximity(bx, bz).distance < ROAD_HALF_WIDTH + 4.5) continue;
    const nextT = Math.min(1, t + 1 / count);
    const nx = fx + (tx - fx) * nextT;
    const nz = fz + (tz - fz) * nextT + Math.sin(nextT * Math.PI) * 3.5;
    const dx = nx - bx || tx - fx;
    const dz = nz - bz || tz - fz;
    const len = Math.hypot(dx, dz) || 1;
    washSamples.push({
      x: bx,
      y: getTerrainHeight(bx, bz),
      z: bz,
      tx: dx / len,
      tz: dz / len,
      isBridge: false,
    });
  }
  if (washSamples.length >= 2) {
    const ribbon = new THREE.Mesh(
      createRibbonGeometry(washSamples, false, -2.8, 2.8, 0.035, 3),
      new THREE.MeshStandardMaterial({
        color: '#d8c4a0',
        roughness: 0.95,
        flatShading: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    ribbon.receiveShadow = true;
    group.add(ribbon);
  }

  const cobbles: THREE.BufferGeometry[] = [];
  for (const s of washSamples) {
    for (let k = 0; k < 2; k++) {
      const cx = s.x + (rand() - 0.5) * 4.4;
      const cz = s.z + (rand() - 0.5) * 4.4;
      const cy = getTerrainHeight(cx, cz);
      const r = 0.25 + rand() * 0.35;
      pushTransformedGeometry(
        cobbles,
        new THREE.DodecahedronGeometry(r, 0).scale(1.2, 0.45, 1.0),
        new THREE.Matrix4()
          .makeTranslation(cx, cy + 0.04, cz)
          .multiply(new THREE.Matrix4().makeRotationY(rand() * Math.PI)),
      );
    }
  }
  addMergedMesh(
    group,
    cobbles,
    new THREE.MeshStandardMaterial({ color: '#b59d7a', roughness: 0.94, flatShading: true }),
    false,
    true,
  );
}

/** Scrub pines + boulders filling the canyon slopes, strictly clear of roads, cliffs, and riverbed. */
function buildCanyonFill(group: THREE.Group, colliders: CircleCollider[]): void {
  const { riverbedFrom, riverbedTo } = CANYON_LANDMARKS;
  const isBlockedZone = (x: number, z: number): boolean => {
    for (const c of colliders) {
      if ((c.x - x) ** 2 + (c.z - z) ** 2 < (c.radius + 3.5) ** 2) return true;
    }
    const dx = riverbedTo[0] - riverbedFrom[0];
    const dz = riverbedTo[1] - riverbedFrom[1];
    const lenSq = dx * dx + dz * dz || 1;
    const u = Math.max(
      0,
      Math.min(1, ((x - riverbedFrom[0]) * dx + (z - riverbedFrom[1]) * dz) / lenSq),
    );
    const px = riverbedFrom[0] + dx * u;
    const pz = riverbedFrom[1] + dz * u;
    return Math.hypot(x - px, z - pz) < 7.5;
  };

  const rand = createSeededRandom(9502);
  const pineMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  let guard = 0;
  while (pineMatrices.length < 90 && guard < 4000) {
    guard++;
    const x = -140 - rand() * 240;
    const z = -160 - rand() * 240;
    if (Math.hypot(x, z) > PLAYABLE_RADIUS - 6) continue;
    if (getCanyonBlend(x, z) < 0.35) continue;
    const road = getRoadProximity(x, z);
    if (road.distance < road.halfWidth + 4.2) continue;
    if (isBlockedZone(x, z)) continue;
    const y = getTerrainHeight(x, z);
    if (y > 15.5) continue;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    const s = 0.7 + rand() * 0.9;
    dummy.scale.set(s, s * (0.8 + rand() * 0.5), s);
    dummy.updateMatrix();
    pineMatrices.push(dummy.matrix.clone());
  }
  const pineMat = new THREE.MeshStandardMaterial({
    color: '#4a7b4e',
    roughness: 0.88,
    flatShading: true,
  });
  const trunkMat = new THREE.MeshStandardMaterial({
    color: '#6e4f38',
    roughness: 0.9,
    flatShading: true,
  });
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.22, 1.2, 5).translate(0, 0.6, 0);
  const crownGeo = new THREE.ConeGeometry(1.15, 2.6, 6).translate(0, 2.4, 0);
  const trunks = buildInstancedMesh(trunkGeo, trunkMat, pineMatrices);
  const crowns = buildInstancedMesh(crownGeo, pineMat, pineMatrices);
  if (trunks) group.add(trunks);
  if (crowns) group.add(crowns);

  // Boulders along the mesa rims
  const boulders: RockPlacement[] = [];
  guard = 0;
  while (boulders.length < 46 && guard < 4000) {
    guard++;
    const x = -140 - rand() * 260;
    const z = -160 - rand() * 250;
    if (Math.hypot(x, z) > PLAYABLE_RADIUS - 6) continue;
    if (getCanyonBlend(x, z) < 0.4) continue;
    const road = getRoadProximity(x, z);
    if (road.distance < road.halfWidth + 4.2) continue;
    if (isBlockedZone(x, z)) continue;
    const y = getTerrainHeight(x, z);
    const s = 0.6 + rand() * 1.8;
    boulders.push({
      x,
      y: y - 0.3,
      z,
      scale: 1,
      yaw: rand() * Math.PI * 2,
      sx: s,
      sy: s * (0.7 + rand() * 0.6),
      sz: s,
      rx: (rand() - 0.5) * 0.4,
      rz: (rand() - 0.5) * 0.4,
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

export const canyonRegion: RegionDefinition = {
  id: 'canyon',
  name: 'Canyon Mesa',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'CanyonRegion';
    const colliders: CircleCollider[] = [];

    // Continuous concrete Canyon Mesa road curving south and blending cleanly into Frost Peak snow tarmac
    const canyonRoadGeo = createRibbonGeometry(
      CANYON_LOOP_SAMPLES,
      false,
      -ROAD_HALF_WIDTH,
      ROAD_HALF_WIDTH,
      0.03,
      6,
    );
    const roadPos = canyonRoadGeo.attributes.position;
    if (roadPos) {
      const concreteRoad = new THREE.Color('#767d85');
      const snowRoad = new THREE.Color('#c7d5e3');
      const vColor = new THREE.Color();
      const colors = new Float32Array(roadPos.count * 3);
      for (let i = 0; i < roadPos.count; i++) {
        const vz = roadPos.getZ(i);
        const t = smoothstep(-165, -95, vz);
        vColor.copy(concreteRoad).lerp(snowRoad, t);
        colors[i * 3] = vColor.r;
        colors[i * 3 + 1] = vColor.g;
        colors[i * 3 + 2] = vColor.b;
      }
      canyonRoadGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    const canyonRoadMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.03,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const canyonRoadRibbon = new THREE.Mesh(canyonRoadGeo, canyonRoadMat);
    canyonRoadRibbon.receiveShadow = true;
    group.add(canyonRoadRibbon);

    const curbMat = new THREE.MeshStandardMaterial({
      color: '#b8bec5',
      roughness: 0.88,
      metalness: 0.03,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -0.5,
      polygonOffsetUnits: -0.5,
    });
    const dashMat = new THREE.MeshStandardMaterial({
      color: '#f5e7b2',
      roughness: 0.75,
      metalness: 0,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const curbGeos: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1] as const) {
      curbGeos.push(
        createCurbGeometry(
          CANYON_LOOP_SAMPLES,
          false,
          ROAD_HALF_WIDTH,
          side,
          0.01,
          (a, b) =>
            (a.z + b.z) * 0.5 > -115 ||
            isCurbInsideRoad(
              a,
              b,
              side,
              ROAD_HALF_WIDTH,
              SNOW_COAST_BRIDGE_SAMPLES,
              ROAD_HALF_WIDTH,
            ),
        ),
      );
    }
    addMergedMesh(group, curbGeos, curbMat, false);

    const bridgeEdgeDistSq = (ROAD_HALF_WIDTH + 0.6) ** 2;
    const dashMatrices: THREE.Matrix4[] = [];
    collectDashedLineMatrices(dashMatrices, CANYON_LOOP_SAMPLES, false, {
      skipSample: (mx, mz) =>
        mz > -115 || minDistSqToSamples(SNOW_COAST_BRIDGE_SAMPLES, mx, mz) < bridgeEdgeDistSq,
    });
    const dashes = buildInstancedDashes(dashMatrices, dashMat);
    if (dashes) group.add(dashes);

    buildCanyonCliffsAndMesa(group, colliders);
    buildRiverbed(group);
    buildCanyonFill(group, colliders);

    scene.add(group);
    return { colliders };
  },
};
