import * as THREE from 'three';
import type { CircleCollider, RoadSample } from '../../../types/world';
import { buildInstancedMesh, buildRocks, type RockPlacement } from '../../shared/foliageFactory';
import { addMergedMesh, mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import {
  buildInstancedDashes,
  clipCurbOutsideRoad,
  collectDashedLineMatrices,
  createCurbGeometry,
  createRibbonGeometry,
  isCurbInsideRoad,
  minDistSqToSamples,
} from '../../shared/roadBuilder';
import {
  CANYON_LOOP_SAMPLES,
  createSeededRandom,
  getCanyonBlend,
  getRoadProximity,
  getTerrainHeight,
  PINE_CANYON_LINK_SAMPLES,
  PLAYABLE_RADIUS,
  ROAD_HALF_WIDTH,
  SNOW_COAST_BRIDGE_SAMPLES,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Returns a richly banded sandstone / terracotta color blending warm buff caprock and desert ironstone strata. */
function sampleStrataColor(y: number, normalY: number, jitter: number): THREE.Color {
  const waveA = Math.sin(y * 1.15) * 0.5 + 0.5;
  const waveB = Math.sin(y * 2.7 + 1.1) * 0.5 + 0.5;
  const buffSandstone = new THREE.Color('#e2b37d');
  const warmOchre = new THREE.Color('#ce814a');
  const vermilionRock = new THREE.Color('#b45735');
  const ironSienna = new THREE.Color('#8e4028');
  const capDust = new THREE.Color('#d8a774');

  const col = ironSienna.clone().lerp(vermilionRock, waveA * 0.85);
  col.lerp(warmOchre, waveB * 0.72);
  if (waveA > 0.62) {
    col.lerp(buffSandstone, ((waveA - 0.62) / 0.38) * 0.75);
  }
  // Slightly lighter sunlit dust on flat mesa caps and gently sloped talus skirts
  if (normalY > 0.55) {
    col.lerp(capDust, ((normalY - 0.55) / 0.45) * 0.65);
  }
  col.offsetHSL(0, jitter * 0.03, jitter * 0.05);
  return col;
}

/** Applies flat-faceted geological strata vertex colors and verified normals to a canyon rock mesh. */
function applyStrataColors(geo: THREE.BufferGeometry, seed: number): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  nonIndexed.computeVertexNormals();
  const pos = nonIndexed.attributes.position;
  const norm = nonIndexed.attributes.normal;
  if (!pos) return nonIndexed;
  const rand = createSeededRandom(seed);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const avgY = ((pos.getY(i) ?? 0) + (pos.getY(i + 1) ?? 0) + (pos.getY(i + 2) ?? 0)) / 3;
    const ny = Math.abs(norm?.getY(i) ?? 0);
    const col = sampleStrataColor(avgY, ny, (rand() - 0.5) * 0.8);
    for (let v = 0; v < 3; v++) {
      colors[(i + v) * 3] = col.r;
      colors[(i + v) * 3 + 1] = col.g;
      colors[(i + v) * 3 + 2] = col.b;
    }
  }
  nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return nonIndexed;
}

/** Builds a Monument-Valley-style fluted mesa geometry with broad talus skirt, terraced shelf, and caprock rim. */
function createSculptedMesaGeometry(
  baseRadius: number,
  height: number,
  seed: number,
): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const sectors = 12;
  const profile: readonly [number, number][] = [
    [0.0, 1.32],
    [0.16, 1.0],
    [0.32, 0.8],
    [0.42, 0.74],
    [0.64, 0.67],
    [0.74, 0.7],
    [0.9, 0.61],
    [1.0, 0.55],
  ];

  const sectorScale = Array.from({ length: sectors }, () => 0.76 + rand() * 0.48);
  const ringPts: THREE.Vector3[][] = [];

  for (let r = 0; r < profile.length; r++) {
    const [hf, rf] = profile[r] ?? [0, 1];
    const ring: THREE.Vector3[] = [];
    for (let s = 0; s < sectors; s++) {
      const ang = (s / sectors) * Math.PI * 2 + (r % 2) * 0.06;
      const flute = sectorScale[s] ?? 1;
      const micro = 0.94 + rand() * 0.12;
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
  positions.push(0, height + 0.2, 0);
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

/** Builds a clean, properly normal-oriented natural sandstone Canyon Arch spanning high over the road. */
function createMesaArchGeometry(anchor: RoadSample, seed: number): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const yaw = Math.atan2(anchor.tx, anchor.tz);
  const halfSpan = 13.6;
  const baseDrop = -4.5;
  const crownCenterY = 12.6;
  const steps = 18;
  const profPts = 10;

  const profAngles = Array.from({ length: profPts }, (_, k) => (k / profPts) * Math.PI * 2);
  const profRough = profAngles.map(() => 0.86 + rand() * 0.28);

  const positions: number[] = [];
  const indices: number[] = [];
  const rings: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const t = u * 2 - 1;
    const archH = 1 - t * t;
    const centerLat = t * halfSpan;
    const centerY = baseDrop + (crownCenterY - baseDrop) * archH ** 0.78;

    const eps = 0.01;
    const tNext = Math.min(1, t + eps);
    const tPrev = Math.max(-1, t - eps);
    const yNext = baseDrop + (crownCenterY - baseDrop) * (1 - tNext * tNext) ** 0.78;
    const yPrev = baseDrop + (crownCenterY - baseDrop) * (1 - tPrev * tPrev) ** 0.78;
    const dLat = (tNext - tPrev) * halfSpan;
    const dY = yNext - yPrev;
    const tLen = Math.hypot(dLat, dY) || 1;
    const nLat = -dY / tLen;
    const nY = dLat / tLen;

    const legFlare = 1 + 0.58 * t * t;
    const radDepth = 4.2 * legFlare;
    const radThick = 2.15 * legFlare;

    rings.push(positions.length / 3);
    for (let k = 0; k < profPts; k++) {
      const ang = profAngles[k] ?? 0;
      const rough = profRough[k] ?? 1;
      const radial = Math.cos(ang) * radThick * rough;
      const depth = Math.sin(ang) * radDepth * (0.92 + 0.14 * Math.sin(u * Math.PI * 3 + k));
      const lx = centerLat + nLat * radial;
      let ly = centerY + nY * radial;
      const lz = depth;

      // Subtly weather a sandstone plateau cap along the upper bridge of the arch
      const topPlateau = crownCenterY + 2.4;
      if (ly > topPlateau) ly = topPlateau + (ly - topPlateau) * 0.22;

      positions.push(lx, ly, lz);
    }
  }

  // Outward-facing triangle winding around the arch cross-section (T × +B points inward, so wind r0+k -> r0+kNext -> r1+k)
  for (let i = 0; i < steps; i++) {
    const r0 = rings[i] ?? 0;
    const r1 = rings[i + 1] ?? 0;
    for (let k = 0; k < profPts; k++) {
      const kNext = (k + 1) % profPts;
      indices.push(r0 + k, r0 + kNext, r1 + k);
      indices.push(r0 + kNext, r1 + kNext, r1 + k);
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

/** Sculpted Monument Valley-style Canyon Mesas, spires, and a sunlit sculpted Sandstone Arch. */
function buildCanyonCliffsAndMesa(group: THREE.Group, colliders: CircleCollider[]): void {
  const mesaMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
    flatShading: true,
  });

  const canyonGeos: THREE.BufferGeometry[] = [];

  const mesaSpecs: readonly [number, number, number, number, number, number, number, number][] = [
    [-274, -254, 16.5, 23.0, 1.5, 0.92, 0.25, 9511],
    [-254, -264, 17.5, 25.5, 1.35, 0.9, -0.35, 9512],
    [-290, -266, 13.5, 19.0, 1.25, 0.88, 0.65, 9513],
    [-282, -200, 14.5, 20.5, 1.45, 0.85, -0.18, 9521],
    [-268, -192, 13.0, 18.5, 1.3, 0.9, 0.42, 9522],
    [-296, -184, 15.0, 23.5, 1.4, 0.95, -0.5, 9523],
    [-276, -166, 14.5, 21.5, 1.45, 0.88, 0.12, 9524],
    [-292, -158, 15.5, 24.0, 1.3, 0.95, 0.72, 9525],
    [-344, -276, 15.0, 22.0, 1.2, 1.0, 0.3, 9531],
    [-344, -250, 14.0, 19.5, 1.25, 0.95, -0.25, 9532],
    // Secondary foreground sandstone hoodoos & flat-topped desert buttes
    [-242, -220, 6.2, 10.5, 1.1, 0.95, 0.4, 9541],
    [-315, -210, 8.8, 15.0, 1.2, 0.9, -0.6, 9542],
    [-262, -142, 7.2, 12.0, 1.15, 0.85, 0.85, 9543],
    [-328, -172, 7.8, 13.5, 1.1, 1.05, -0.15, 9544],
  ];

  for (const [cx, cz, radius, height, sx, sz, yaw, seed] of mesaSpecs) {
    const clearDist = ROAD_HALF_WIDTH + radius * 0.78;
    if (getRoadProximity(cx, cz).distance < clearDist) continue;
    const baseY = getTerrainHeight(cx, cz) - 2.6;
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
      const px = archAnchor.x + nx * side * 13.2;
      const pz = archAnchor.z + nz * side * 13.2;
      const baseY = getTerrainHeight(px, pz) - 2.4;
      const footGeo = createSculptedMesaGeometry(6.8, 7.2, side > 0 ? 9557 : 9558);
      footGeo.applyMatrix4(
        new THREE.Matrix4()
          .makeTranslation(px, baseY, pz)
          .multiply(new THREE.Matrix4().makeRotationY(side * 0.7)),
      );
      canyonGeos.push(footGeo);
      colliders.push({
        x: px,
        z: pz,
        radius: 5.2,
        minY: baseY,
        maxY: archAnchor.y + 13.0,
      });
    }
  }

  addMergedMesh(group, canyonGeos, mesaMat, true, true);
}

/** Desert scrub bushes, sage tufts, scrub pines & boulders filling canyon slopes cleanly off-road. */
function buildCanyonFill(group: THREE.Group, colliders: CircleCollider[]): void {
  const isBlockedZone = (x: number, z: number): boolean => {
    for (const c of colliders) {
      if ((c.x - x) ** 2 + (c.z - z) ** 2 < (c.radius + 3.5) ** 2) return true;
    }
    return false;
  };

  const rand = createSeededRandom(9502);
  const pineMatrices: THREE.Matrix4[] = [];
  const sageMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  let guard = 0;
  while (pineMatrices.length < 78 && guard < 4000) {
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
    const s = 0.7 + rand() * 0.85;
    dummy.scale.set(s, s * (0.8 + rand() * 0.45), s);
    dummy.updateMatrix();
    pineMatrices.push(dummy.matrix.clone());
  }
  guard = 0;
  while (sageMatrices.length < 95 && guard < 3600) {
    guard++;
    const x = -155 - rand() * 245;
    const z = -145 - rand() * 245;
    if (Math.hypot(x, z) > PLAYABLE_RADIUS - 6) continue;
    if (getCanyonBlend(x, z) < 0.32) continue;
    const road = getRoadProximity(x, z);
    if (road.distance < road.halfWidth + 3.6) continue;
    if (isBlockedZone(x, z)) continue;
    const y = getTerrainHeight(x, z);
    if (y > 18.0) continue;
    dummy.position.set(x, y + 0.12, z);
    dummy.rotation.set((rand() - 0.5) * 0.15, rand() * Math.PI * 2, (rand() - 0.5) * 0.15);
    const s = 0.65 + rand() * 0.75;
    dummy.scale.set(s * 1.15, s * 0.75, s * 1.05);
    dummy.updateMatrix();
    sageMatrices.push(dummy.matrix.clone());
  }
  const pineMat = new THREE.MeshStandardMaterial({
    color: '#527c4b',
    roughness: 0.88,
    flatShading: true,
  });
  const trunkMat = new THREE.MeshStandardMaterial({
    color: '#6e4f38',
    roughness: 0.9,
    flatShading: true,
  });
  const sageMat = new THREE.MeshStandardMaterial({
    color: '#7a874f',
    roughness: 0.92,
    flatShading: true,
  });
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.22, 1.2, 5).translate(0, 0.6, 0);
  const crownGeo = new THREE.ConeGeometry(1.15, 2.6, 6).translate(0, 2.4, 0);
  const sageGeo = new THREE.IcosahedronGeometry(0.75, 0);
  const trunks = buildInstancedMesh(trunkGeo, trunkMat, pineMatrices);
  const crowns = buildInstancedMesh(crownGeo, pineMat, pineMatrices);
  const sages = buildInstancedMesh(sageGeo, sageMat, sageMatrices);
  if (trunks) group.add(trunks);
  if (crowns) group.add(crowns);
  if (sages) group.add(sages);

  // Sculpted sandstone boulders along mesa aprons and slopes
  const boulders: RockPlacement[] = [];
  guard = 0;
  while (boulders.length < 54 && guard < 4200) {
    guard++;
    const x = -140 - rand() * 260;
    const z = -150 - rand() * 260;
    if (Math.hypot(x, z) > PLAYABLE_RADIUS - 6) continue;
    if (getCanyonBlend(x, z) < 0.35) continue;
    const road = getRoadProximity(x, z);
    if (road.distance < road.halfWidth + 4.2) continue;
    if (isBlockedZone(x, z)) continue;
    const y = getTerrainHeight(x, z);
    const s = 0.65 + rand() * 1.9;
    boulders.push({
      x,
      y: y - 0.3,
      z,
      scale: 1,
      yaw: rand() * Math.PI * 2,
      sx: s,
      sy: s * (0.68 + rand() * 0.55),
      sz: s,
      rx: (rand() - 0.5) * 0.4,
      rz: (rand() - 0.5) * 0.4,
    });
  }
  colliders.push(
    ...buildRocks(
      group,
      boulders,
      [new THREE.Color('#c88555'), new THREE.Color('#b06840'), new THREE.Color('#d79d6c')],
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
      color: '#ffffff',
      vertexColors: true,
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
            isCurbInsideRoad(
              a,
              b,
              side,
              ROAD_HALF_WIDTH,
              SNOW_COAST_BRIDGE_SAMPLES,
              ROAD_HALF_WIDTH,
            ),
          undefined,
          side === -1
            ? (a, b) =>
                clipCurbOutsideRoad(
                  a,
                  b,
                  side,
                  ROAD_HALF_WIDTH,
                  PINE_CANYON_LINK_SAMPLES,
                  ROAD_HALF_WIDTH,
                )
            : undefined,
        ),
      );
    }
    const mergedCurbGeo = mergeAndDisposeGeometries(curbGeos);
    if (mergedCurbGeo) {
      const curbPos = mergedCurbGeo.attributes.position;
      if (curbPos) {
        const concreteCurb = new THREE.Color('#b8bec5');
        const snowCurb = new THREE.Color('#e5eff8');
        const cCol = new THREE.Color();
        const cols = new Float32Array(curbPos.count * 3);
        for (let i = 0; i < curbPos.count; i++) {
          const vz = curbPos.getZ(i);
          const t = smoothstep(-165, -95, vz);
          cCol.copy(concreteCurb).lerp(snowCurb, t);
          cols[i * 3] = cCol.r;
          cols[i * 3 + 1] = cCol.g;
          cols[i * 3 + 2] = cCol.b;
        }
        mergedCurbGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      }
      const curbMesh = new THREE.Mesh(mergedCurbGeo, curbMat);
      curbMesh.receiveShadow = true;
      group.add(curbMesh);
    }

    const bridgeEdgeDistSq = (ROAD_HALF_WIDTH + 0.6) ** 2;
    const dashMatrices: THREE.Matrix4[] = [];
    collectDashedLineMatrices(dashMatrices, CANYON_LOOP_SAMPLES, false, {
      skipSample: (mx, mz) =>
        minDistSqToSamples(SNOW_COAST_BRIDGE_SAMPLES, mx, mz) < bridgeEdgeDistSq ||
        minDistSqToSamples(PINE_CANYON_LINK_SAMPLES, mx, mz) < (ROAD_HALF_WIDTH + 0.8) ** 2,
    });
    const dashes = buildInstancedDashes(dashMatrices, dashMat);
    if (dashes) group.add(dashes);

    buildCanyonCliffsAndMesa(group, colliders);
    buildCanyonFill(group, colliders);

    scene.add(group);
    return { colliders };
  },
};
