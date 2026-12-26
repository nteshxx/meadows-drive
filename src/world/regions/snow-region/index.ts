import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import {
  buildInstancedMesh,
  buildPineTrees,
  buildRocks,
  buildSnowMounds,
  type PropPlacement,
  type RockPlacement,
} from '../../shared/foliageFactory';
import {
  addMergedMesh,
  mergeAndDisposeGeometries,
  pushTransformedGeometry,
} from '../../shared/geometryMerge';
import {
  addGuardrailAlongPoints,
  addGuardrailAlongSamples,
  addSplineBridgeSupports,
  type BranchParentSpec,
  buildCircularFillet,
  buildInstancedDashes,
  clipCurbOutsideRoad,
  collectDashedLineMatrices,
  conformBranchRibbonToParents,
  createCurbGeometry,
  createRibbonGeometry,
  findPolylineIntersection,
  isCurbInsideRoad,
  minDistSqToSamples,
  type Point3D,
  projectOntoPolyline,
  sampleOffsetPolyline,
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  CANYON_LOOP_SAMPLES,
  CITY_CENTRAL_BLVD_SAMPLES,
  CITY_MUSEUM_DRIVEWAY_SAMPLES,
  CITY_SOUTH_LINK_SAMPLES,
  COASTAL_ROUNDABOUT,
  COASTAL_ROUNDABOUT_SAMPLES,
  createSeededRandom,
  CURB_WIDTH,
  DELTA_SNOW_LINK_SAMPLES,
  getCityBlend,
  getRoadProximity,
  getTerrainHeight,
  PINE_FOREST_ROAD_SAMPLES,
  ROAD_HALF_WIDTH,
  SNOW_CABIN_POS,
  SNOW_COAST_BRIDGE_SAMPLES,
  SNOW_INTERCHANGE_GORE_FILLET_RADIUS,
  SNOW_INTERCHANGE_NE_RAMP_SAMPLES,
  SNOW_INTERCHANGE_RAMP_HALF_WIDTH,
  SNOW_INTERCHANGE_SW_RAMP_SAMPLES,
  SNOW_LOOP_SAMPLES,
  SNOW_MEADOWS_ROUNDABOUT,
  SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
  SNOW_TUNNEL_END_Z,
  SNOWMAN_PLAZA,
  WATER_LEVEL,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { createSnowLandmarks } from './landmarks';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Samples points evenly by arc index along a polyline slice from start projection to end projection. */
function slicePolylineSegment(
  poly: readonly Point3D[],
  startIdx: number,
  startT: number,
  endIdx: number,
  endT: number,
  count: number,
): Point3D[] {
  const pts: Point3D[] = [];
  const p0 = poly[startIdx];
  const p1 = poly[startIdx + 1] ?? p0;
  if (p0 && p1) {
    pts.push({
      x: p0.x + (p1.x - p0.x) * startT,
      y: p0.y + (p1.y - p0.y) * startT,
      z: p0.z + (p1.z - p0.z) * startT,
    });
  }
  const step = endIdx >= startIdx ? 1 : -1;
  for (let i = startIdx + (step > 0 ? 1 : 0); step > 0 ? i <= endIdx : i >= endIdx + 1; i += step) {
    const p = poly[i];
    if (p) pts.push(p);
  }
  const e0 = poly[endIdx];
  const e1 = poly[endIdx + 1] ?? e0;
  if (e0 && e1) {
    pts.push({
      x: e0.x + (e1.x - e0.x) * endT,
      y: e0.y + (e1.y - e0.y) * endT,
      z: e0.z + (e1.z - e0.z) * endT,
    });
  }
  if (pts.length < 2) return pts;

  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    cum.push((cum[i - 1] ?? 0) + (a && b ? Math.hypot(b.x - a.x, b.z - a.z) : 0));
  }
  const total = cum[cum.length - 1] ?? 0;
  const out: Point3D[] = [];
  for (let k = 0; k <= count; k++) {
    const target = (k / count) * total;
    let seg = 0;
    while (seg < cum.length - 2 && (cum[seg + 1] ?? 0) < target) seg++;
    const d0 = cum[seg] ?? 0;
    const d1 = cum[seg + 1] ?? d0;
    const u = d1 > d0 + 1e-6 ? (target - d0) / (d1 - d0) : 0;
    const a = pts[seg];
    const b = pts[seg + 1] ?? a;
    if (a && b) {
      out.push({
        x: a.x + (b.x - a.x) * u,
        y: a.y + (b.y - a.y) * u,
        z: a.z + (b.z - a.z) * u,
      });
    }
  }
  return out;
}

/**
 * Builds a paved concrete gore bullnose deck apron and matching underside soffit slab
 * bounded cleanly between the separating bridge/ramp edges and the circular gore guardrail.
 */
function addGoreBullnoseApron(
  group: THREE.Group,
  slabGeos: THREE.BufferGeometry[],
  bridgeSamples: readonly RoadSample[],
  swSamples: readonly RoadSample[],
  goreCenter: { x: number; z: number },
  railRadius: number,
  rampHW: number,
  deckMat: THREE.Material,
): void {
  const brDeck = sampleOffsetPolyline(
    bridgeSamples.filter((s) => s.x >= -302),
    ROAD_HALF_WIDTH - 0.15,
  );
  const swDeck = sampleOffsetPolyline(swSamples, -(rampHW - 0.15));
  const vHit = findPolylineIntersection(brDeck, swDeck);
  const pA = projectOntoPolyline(brDeck, goreCenter.x, goreCenter.z);
  const pB = projectOntoPolyline(swDeck, goreCenter.x, goreCenter.z);
  if (!vHit || !pA || !pB) return;

  const halfN = 8;
  const deckRadius = railRadius + 0.25;
  const startAngle = Math.atan2(pA.point.z - goreCenter.z, pA.point.x - goreCenter.x);
  const endAngle = Math.atan2(pB.point.z - goreCenter.z, pB.point.x - goreCenter.x);
  let sweep = endAngle - startAngle;
  while (sweep > Math.PI) sweep -= Math.PI * 2;
  while (sweep < -Math.PI) sweep += Math.PI * 2;

  const arcPts: Point3D[] = [];
  for (let k = 0; k <= halfN * 2; k++) {
    const u = k / (halfN * 2);
    const angle = startAngle + sweep * u;
    const s = u * u * (3 - 2 * u);
    arcPts.push({
      x: goreCenter.x + Math.cos(angle) * deckRadius,
      y: pA.point.y + (pB.point.y - pA.point.y) * s,
      z: goreCenter.z + Math.sin(angle) * deckRadius,
    });
  }

  const edgeA = slicePolylineSegment(brDeck, pA.index, pA.t, vHit.indexA, vHit.tA, halfN);
  const edgeB = slicePolylineSegment(swDeck, vHit.indexB, vHit.tB, pB.index, pB.t, halfN);
  if (edgeA.length !== halfN + 1 || edgeB.length !== halfN + 1) return;

  const topPositions: number[] = [];
  const topIndices: number[] = [];
  const soffitPositions: number[] = [];
  const soffitIndices: number[] = [];

  const pushTriOriented = (
    pos: number[],
    idx: number[],
    a: Point3D,
    b: Point3D,
    c: Point3D,
    faceUp: boolean,
  ): void => {
    const base = pos.length / 3;
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    const crossY = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
    if ((crossY >= 0) === faceUp) {
      idx.push(base, base + 1, base + 2);
    } else {
      idx.push(base, base + 2, base + 1);
    }
  };

  const emitStrip = (outer: readonly Point3D[], inner: readonly Point3D[]): void => {
    for (let k = 0; k < halfN; k++) {
      const o0 = outer[k];
      const o1 = outer[k + 1];
      const i0 = inner[k];
      const i1 = inner[k + 1];
      if (!o0 || !o1 || !i0 || !i1) continue;
      const toTop = (p: Point3D): Point3D => ({ x: p.x, y: p.y + 0.022, z: p.z });
      const toSoffitTop = (p: Point3D): Point3D => ({ x: p.x, y: p.y - 0.04, z: p.z });
      const toSoffitBot = (p: Point3D): Point3D => ({ x: p.x, y: p.y - 0.56, z: p.z });

      pushTriOriented(topPositions, topIndices, toTop(o0), toTop(o1), toTop(i0), true);
      pushTriOriented(topPositions, topIndices, toTop(o1), toTop(i1), toTop(i0), true);

      pushTriOriented(soffitPositions, soffitIndices, toSoffitTop(o0), toSoffitTop(o1), toSoffitTop(i0), true);
      pushTriOriented(soffitPositions, soffitIndices, toSoffitTop(o1), toSoffitTop(i1), toSoffitTop(i0), true);

      pushTriOriented(soffitPositions, soffitIndices, toSoffitBot(o0), toSoffitBot(o1), toSoffitBot(i0), false);
      pushTriOriented(soffitPositions, soffitIndices, toSoffitBot(o1), toSoffitBot(i1), toSoffitBot(i0), false);
    }
  };

  emitStrip(arcPts.slice(0, halfN + 1), edgeA);
  emitStrip(arcPts.slice(halfN, halfN * 2 + 1), edgeB);

  // Outer vertical soffit skirt along the circular nose
  for (let k = 0; k < arcPts.length - 1; k++) {
    const a = arcPts[k];
    const b = arcPts[k + 1];
    if (!a || !b) continue;
    const base = soffitPositions.length / 3;
    soffitPositions.push(
      a.x, a.y - 0.04, a.z,
      b.x, b.y - 0.04, b.z,
      a.x, a.y - 0.56, a.z,
      b.x, b.y - 0.56, b.z,
    );
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    // Outward from gore arc points toward goreCenter (the circle center on the outer side of the nose)
    const outX = goreCenter.x - (a.x + b.x) * 0.5;
    const outZ = goreCenter.z - (a.z + b.z) * 0.5;
    // Cross(bTop - aTop, aBot - aTop) = (ex, 0, ez) x (0, -0.52, 0) = (0.52*ez, 0, -0.52*ex)
    if (0.52 * ez * outX - 0.52 * ex * outZ >= 0) {
      soffitIndices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    } else {
      soffitIndices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }

  const topGeo = new THREE.BufferGeometry();
  topGeo.setAttribute('position', new THREE.Float32BufferAttribute(topPositions, 3));
  topGeo.setIndex(topIndices);
  topGeo.computeVertexNormals();
  const topColors = new Float32Array(topPositions.length);
  const deckCol = new THREE.Color('#82878d');
  for (let i = 0; i < topPositions.length; i += 3) {
    topColors[i] = deckCol.r;
    topColors[i + 1] = deckCol.g;
    topColors[i + 2] = deckCol.b;
  }
  topGeo.setAttribute('color', new THREE.BufferAttribute(topColors, 3));
  const apronMesh = new THREE.Mesh(topGeo, deckMat);
  apronMesh.receiveShadow = true;
  group.add(apronMesh);

  const soffitGeo = new THREE.BufferGeometry();
  soffitGeo.setAttribute('position', new THREE.Float32BufferAttribute(soffitPositions, 3));
  soffitGeo.setIndex(soffitIndices);
  soffitGeo.computeVertexNormals();
  slabGeos.push(soffitGeo);
}

/** Builds a curved Landwasser-style multi-arch stone viaduct emerging directly out of the Snow Mountain Tunnel. */
function addLandwasserViaduct(
  group: THREE.Group,
  samples: readonly RoadSample[],
  halfWidth: number,
  colliders: CircleCollider[],
): void {
  const viaduct = samples.filter(
    (s) => s.isBridge && s.x < -330 && s.z >= SNOW_TUNNEL_END_Z - 1 && s.z <= 28,
  );
  if (viaduct.length < 5) return;

  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#9e978d',
    roughness: 0.92,
    flatShading: true,
  });
  const archStoneMat = new THREE.MeshStandardMaterial({
    color: '#7d776e',
    roughness: 0.94,
    flatShading: true,
  });
  const snowLedgeMat = new THREE.MeshStandardMaterial({
    color: '#e5eff8',
    roughness: 0.88,
    flatShading: true,
  });
  const mastMat = new THREE.MeshStandardMaterial({
    color: '#46505a',
    roughness: 0.65,
    metalness: 0.35,
    flatShading: true,
  });

  const stoneGeos: THREE.BufferGeometry[] = [];
  const archGeos: THREE.BufferGeometry[] = [];
  const ledgeGeos: THREE.BufferGeometry[] = [];
  const mastGeos: THREE.BufferGeometry[] = [];

  const bays = 4;
  const pierIndices: number[] = [];
  for (let b = 0; b <= bays; b++) {
    pierIndices.push(Math.round((b * (viaduct.length - 1)) / bays));
  }

  // Tapered tall alpine stone piers supporting the 6 curved viaduct spans
  for (let p = 0; p < pierIndices.length; p++) {
    const s = viaduct[pierIndices[p] ?? 0];
    if (!s) continue;
    const groundY = getTerrainHeight(s.x, s.z) - 1.5;
    const topY = s.y - 0.35;
    const height = Math.max(2.0, topY - groundY);
    const yaw = Math.atan2(s.tx, s.tz);
    const pierW = halfWidth * 2 + 0.9;
    const botD = 3.2;
    const topD = 2.1;

    // Lower flared footing & upper tapered stone shaft anchored downward from topY so piers never protrude above deck
    const footH = Math.min(2.6, height * 0.25);
    const botY = topY - height;
    pushTransformedGeometry(
      archGeos,
      new THREE.BoxGeometry(pierW + 0.7, footH, botD + 0.6),
      new THREE.Matrix4()
        .makeTranslation(s.x, botY + footH * 0.5, s.z)
        .multiply(new THREE.Matrix4().makeRotationY(yaw)),
    );
    const shaftH = Math.max(0.2, height - footH);
    pushTransformedGeometry(
      stoneGeos,
      new THREE.BoxGeometry(pierW, shaftH, (botD + topD) * 0.5),
      new THREE.Matrix4()
        .makeTranslation(s.x, botY + footH + shaftH * 0.5, s.z)
        .multiply(new THREE.Matrix4().makeRotationY(yaw)),
    );

    if (p > 0 && p < pierIndices.length - 1) {
      colliders.push({
        x: s.x,
        z: s.z,
        radius: halfWidth * 0.95,
        minY: groundY,
        maxY: s.y - 1.6,
      });
    }
  }

  // Semicircular stone arches, voussoir soffits, and masonry spandrel walls across each bay
  for (let b = 0; b < bays; b++) {
    const i0 = pierIndices[b] ?? 0;
    const i1 = pierIndices[b + 1] ?? i0;
    const bayLen = Math.max(1, i1 - i0);
    const startS = viaduct[i0];
    const endS = viaduct[i1];
    if (!startS || !endS) continue;

    const springY0 = Math.min(
      startS.y - 2.2,
      Math.max(getTerrainHeight(startS.x, startS.z) + 1.2, startS.y - 12.2),
    );
    const springY1 = Math.min(
      endS.y - 2.2,
      Math.max(getTerrainHeight(endS.x, endS.z) + 1.2, endS.y - 12.2),
    );

    const archPointY = (idx: number): number => {
      const s = viaduct[idx];
      if (!s) return 0;
      const u = (idx - i0) / bayLen;
      const springY = springY0 + (springY1 - springY0) * u;
      const crownY = s.y - 1.25;
      return springY + (crownY - springY) * Math.sin(u * Math.PI) ** 0.72;
    };

    for (let idx = i0; idx < i1; idx++) {
      const a = viaduct[idx];
      const bSample = viaduct[idx + 1];
      if (!a || !bSample) continue;
      const ya = archPointY(idx);
      const yb = archPointY(idx + 1);
      const dx = bSample.x - a.x;
      const dz = bSample.z - a.z;
      const hLen = Math.hypot(dx, dz) || 1;
      const yaw = Math.atan2(dx, dz);

      // Stone arch soffit vault pitched cleanly along the curve (keeps lateral axis strictly horizontal)
      const dy = yb - ya;
      const segLen3D = Math.hypot(hLen, dy);
      const archPitch = -Math.atan2(dy, hLen);
      const midX = (a.x + bSample.x) * 0.5;
      const midZ = (a.z + bSample.z) * 0.5;
      if (segLen3D > 0.05) {
        pushTransformedGeometry(
          archGeos,
          new THREE.BoxGeometry(halfWidth * 2 + 0.75, 0.75, segLen3D + 0.14),
          new THREE.Matrix4()
            .makeTranslation(midX, (ya + yb) * 0.5, midZ)
            .multiply(new THREE.Matrix4().makeRotationY(yaw))
            .multiply(new THREE.Matrix4().makeRotationX(archPitch)),
        );
      }

      // Solid masonry spandrel fill cleanly beneath the roadbed + snow cornice ledge below deck top
      const midArchY = (ya + yb) * 0.5;
      const midDeckY = (a.y + bSample.y) * 0.5 - 0.22;
      const deckPitch = -Math.atan2(bSample.y - a.y, hLen);
      const spandrelH = Math.max(0.25, midDeckY - midArchY);
      pushTransformedGeometry(
        stoneGeos,
        new THREE.BoxGeometry(halfWidth * 2 + 0.6, spandrelH, hLen + 0.14),
        new THREE.Matrix4()
          .makeTranslation(midX, midDeckY - spandrelH * 0.5, midZ)
          .multiply(new THREE.Matrix4().makeRotationY(yaw))
          .multiply(new THREE.Matrix4().makeRotationX(deckPitch)),
      );
      pushTransformedGeometry(
        ledgeGeos,
        new THREE.BoxGeometry(halfWidth * 2 + 1.05, 0.2, hLen + 0.14),
        new THREE.Matrix4()
          .makeTranslation(midX, midDeckY, midZ)
          .multiply(new THREE.Matrix4().makeRotationY(yaw))
          .multiply(new THREE.Matrix4().makeRotationX(deckPitch)),
      );
    }
  }

  // Slender alpine viaduct masts along the outside curve (subtle Landwasser detail)
  for (let b = 1; b < bays; b++) {
    const s = viaduct[pierIndices[b] ?? 0];
    if (!s) continue;
    const mx = s.x + -s.tz * -(halfWidth + 0.45);
    const mz = s.z + s.tx * -(halfWidth + 0.45);
    pushTransformedGeometry(
      mastGeos,
      new THREE.CylinderGeometry(0.06, 0.09, 4.6, 5),
      new THREE.Matrix4().makeTranslation(mx, s.y + 2.3, mz),
    );
  }

  addMergedMesh(group, stoneGeos, stoneMat, true, true);
  addMergedMesh(group, archGeos, archStoneMat, true, true);
  addMergedMesh(group, ledgeGeos, snowLedgeMat, false, true);
  addMergedMesh(group, mastGeos, mastMat, true, false);
}

export const snowRegion: RegionDefinition = {
  id: 'snow',
  name: 'Frost Peak',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'SnowRegion';
    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    // Snow-dusted highland road loop
    const snowRoadMat = new THREE.MeshStandardMaterial({
      color: '#c7d5e3',
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const snowCurbMat = new THREE.MeshStandardMaterial({
      color: '#e5eff8',
      roughness: 0.9,
      metalness: 0.02,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const dashMat = new THREE.MeshStandardMaterial({
      color: '#f5e7b2',
      roughness: 0.75,
      metalness: 0,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    const snowLoopSamples = trimBranchSamples(
      SNOW_LOOP_SAMPLES,
      ROAD_HALF_WIDTH,
      undefined,
      SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
    );
    const roadGeo = conformBranchRibbonToParents(
      createRibbonGeometry(snowLoopSamples, false, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.03),
      [
        {
          samples: SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
          closed: true,
          halfWidth: SNOW_MEADOWS_ROUNDABOUT.halfWidth,
          yOffset: 0.032,
        },
      ] satisfies BranchParentSpec[],
      2.6,
    );
    if (roadGeo) {
      const roadMesh = new THREE.Mesh(roadGeo, snowRoadMat);
      roadMesh.receiveShadow = true;
      group.add(roadMesh);
    }

    const skipSnowLoopCurb =
      (side: -1 | 1) =>
      (a: RoadSample, b: RoadSample): boolean =>
        isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, PINE_FOREST_ROAD_SAMPLES, ROAD_HALF_WIDTH);
    const clipSnowLoopRoundabout =
      (side: -1 | 1) =>
      (a: RoadSample, b: RoadSample): [RoadSample, RoadSample] | null =>
        clipCurbOutsideRoad(
          a,
          b,
          side,
          ROAD_HALF_WIDTH,
          SNOW_MEADOWS_ROUNDABOUT_SAMPLES,
          SNOW_MEADOWS_ROUNDABOUT.halfWidth + CURB_WIDTH,
          true,
        );
    const curbGeo = mergeAndDisposeGeometries([
      createCurbGeometry(
        snowLoopSamples,
        false,
        ROAD_HALF_WIDTH,
        -1,
        0.01,
        skipSnowLoopCurb(-1),
        undefined,
        clipSnowLoopRoundabout(-1),
      ),
      createCurbGeometry(
        snowLoopSamples,
        false,
        ROAD_HALF_WIDTH,
        1,
        0.01,
        skipSnowLoopCurb(1),
        undefined,
        clipSnowLoopRoundabout(1),
      ),
    ]);
    if (curbGeo) {
      const curbMesh = new THREE.Mesh(curbGeo, snowCurbMat);
      curbMesh.receiveShadow = true;
      group.add(curbMesh);
    }

    const dashMatrices: THREE.Matrix4[] = [];
    const snowRbDistSq = (SNOW_MEADOWS_ROUNDABOUT.halfWidth + 0.8) ** 2;
    collectDashedLineMatrices(dashMatrices, snowLoopSamples, false, {
      skipSample: (mx, mz) =>
        minDistSqToSamples(SNOW_MEADOWS_ROUNDABOUT_SAMPLES, mx, mz) < snowRbDistSq,
    });

    // Canyon Mesa Hill → Snow Arch Bridge → Delta Overpass → Coastal Loop road
    const snowBridgeSamples = trimBranchSamples(
      SNOW_COAST_BRIDGE_SAMPLES,
      ROAD_HALF_WIDTH,
      CANYON_LOOP_SAMPLES,
      COASTAL_ROUNDABOUT_SAMPLES,
    );
    const snowBridgeGeo = createRibbonGeometry(
      snowBridgeSamples,
      false,
      -ROAD_HALF_WIDTH,
      ROAD_HALF_WIDTH,
      0.03,
      6,
    );
    conformBranchRibbonToParents(
      snowBridgeGeo,
      [
        {
          samples: CANYON_LOOP_SAMPLES,
          closed: false,
          halfWidth: ROAD_HALF_WIDTH,
          yOffset: 0.03,
        },
        {
          samples: COASTAL_ROUNDABOUT_SAMPLES,
          closed: true,
          halfWidth: COASTAL_ROUNDABOUT.halfWidth,
          yOffset: 0.032,
        },
      ] satisfies BranchParentSpec[],
      2.8,
    );
    const sbPos = snowBridgeGeo.attributes.position;
    if (sbPos) {
      const canyonConcrete = new THREE.Color('#767d85');
      const snowColor = new THREE.Color('#c7d5e3');
      const coastColor = new THREE.Color('#82878d');
      const vColor = new THREE.Color();
      const colors = new Float32Array(sbPos.count * 3);
      for (let i = 0; i < sbPos.count; i++) {
        const vz = sbPos.getZ(i);
        const snowWeight = smoothstep(-205, -155, vz);
        const coastWeight = smoothstep(85, 145, vz);
        vColor.copy(canyonConcrete).lerp(snowColor, snowWeight).lerp(coastColor, coastWeight);
        colors[i * 3] = vColor.r;
        colors[i * 3 + 1] = vColor.g;
        colors[i * 3 + 2] = vColor.b;
      }
      snowBridgeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    const snowBridgeMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.89,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const snowBridgeMesh = new THREE.Mesh(snowBridgeGeo, snowBridgeMat);
    snowBridgeMesh.receiveShadow = true;
    group.add(snowBridgeMesh);

    // Direct slip ramps at Frost Peak overpass (SW: Snow Coast Bridge → Delta Link; NE: Delta Link → Snow Coast Bridge)
    const rampHW = SNOW_INTERCHANGE_RAMP_HALF_WIDTH;
    const rampMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.89,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -0.4,
      polygonOffsetUnits: -0.4,
    });
    const rampParentSpecs: BranchParentSpec[] = [
      {
        samples: SNOW_COAST_BRIDGE_SAMPLES,
        closed: false,
        halfWidth: ROAD_HALF_WIDTH,
        yOffset: 0.03,
        maxYDiff: 0.8,
      },
      {
        samples: DELTA_SNOW_LINK_SAMPLES,
        closed: false,
        halfWidth: ROAD_HALF_WIDTH,
        yOffset: 0.03,
        maxYDiff: 0.8,
      },
    ];
    const interchangeRampSpecs = [
      {
        raw: SNOW_INTERCHANGE_SW_RAMP_SAMPLES,
        startParent: SNOW_COAST_BRIDGE_SAMPLES,
        endParent: DELTA_SNOW_LINK_SAMPLES,
      },
      {
        raw: SNOW_INTERCHANGE_NE_RAMP_SAMPLES,
        startParent: DELTA_SNOW_LINK_SAMPLES,
        endParent: SNOW_COAST_BRIDGE_SAMPLES,
      },
    ] as const;
    const trimmedInterchangeRamps = interchangeRampSpecs.map((spec, idx) =>
      trimBranchSamples(
        spec.raw,
        rampHW,
        spec.startParent,
        spec.endParent,
        idx === 0 ? 0.25 : 1.4,
        idx === 0 ? 0.25 : 1.4,
      ),
    );
    const guardrailInterchangeRamps = interchangeRampSpecs.map((spec, idx) =>
      trimBranchSamples(
        spec.raw,
        rampHW + 0.25,
        spec.startParent,
        spec.endParent,
        idx === 0 ? 0.25 : 0.4,
        idx === 0 ? 0.25 : 1.4,
      ),
    );

    const rampCurbGeos: THREE.BufferGeometry[] = [];
    const slabGeos: THREE.BufferGeometry[] = [];
    const railGeos: THREE.BufferGeometry[] = [];
    const postMatrices: THREE.Matrix4[] = [];

    {
      const snowCol = new THREE.Color('#c7d5e3');
      const deltaCol = new THREE.Color('#b7b1a4');
      const coastCol = new THREE.Color('#82878d');
      const groundCol = new THREE.Color();
      const mixedCol = new THREE.Color();
      const parentEdgeSkipSq = (ROAD_HALF_WIDTH + 0.9) ** 2;
      const parentSlabSkipSq = (ROAD_HALF_WIDTH + 2.8) ** 2;
      const parentPierSkipSq = (ROAD_HALF_WIDTH + 5.5) ** 2;

      for (let idx = 0; idx < trimmedInterchangeRamps.length; idx++) {
        const rampSamples = trimmedInterchangeRamps[idx];
        const guardrailSamples = guardrailInterchangeRamps[idx];
        if (!rampSamples || !guardrailSamples) continue;
        const hasBridgeGuardrail = rampSamples.some((s) => s.isBridge);
        const rampGeo = createRibbonGeometry(rampSamples, false, -rampHW, rampHW, 0.024, 4);
        conformBranchRibbonToParents(rampGeo, rampParentSpecs, 1.8);
        const rPos = rampGeo.attributes.position;
        if (rPos) {
          const rCols = new Float32Array(rPos.count * 3);
          for (let i = 0; i < rPos.count; i++) {
            const vx = rPos.getX(i);
            const vy = rPos.getY(i);
            const vz = rPos.getZ(i);
            const deltaBlend = smoothstep(180, 255, vz);
            groundCol.copy(snowCol).lerp(deltaCol, deltaBlend);
            const bridgeBlend = hasBridgeGuardrail
              ? smoothstep(0.9, 2.8, vy)
              : smoothstep(-236, -208, vx);
            mixedCol.copy(groundCol).lerp(coastCol, bridgeBlend);
            rCols[i * 3] = mixedCol.r;
            rCols[i * 3 + 1] = mixedCol.g;
            rCols[i * 3 + 2] = mixedCol.b;
          }
          rampGeo.setAttribute('color', new THREE.BufferAttribute(rCols, 3));
        }
        const rampMesh = new THREE.Mesh(rampGeo, rampMat);
        rampMesh.receiveShadow = true;
        group.add(rampMesh);

        for (const side of [-1, 1] as const) {
          rampCurbGeos.push(
            createCurbGeometry(
              rampSamples,
              false,
              rampHW,
              side,
              0.01,
              hasBridgeGuardrail
                ? (a, b) =>
                    a.isBridge ||
                    b.isBridge ||
                    (a.y + b.y) * 0.5 > 0.75 ||
                    a.z > 204 ||
                    b.z > 204
                : (a, b) => a.isBridge || b.isBridge,
              undefined,
              (a, b) => {
                const clippedBridge = clipCurbOutsideRoad(
                  a,
                  b,
                  side,
                  rampHW,
                  SNOW_COAST_BRIDGE_SAMPLES,
                  ROAD_HALF_WIDTH,
                );
                if (!clippedBridge) return null;
                return clipCurbOutsideRoad(
                  clippedBridge[0],
                  clippedBridge[1],
                  side,
                  rampHW,
                  DELTA_SNOW_LINK_SAMPLES,
                  ROAD_HALF_WIDTH,
                );
              },
            ),
          );
        }

        collectDashedLineMatrices(dashMatrices, rampSamples, false, {
          spacing: 4.8,
          yOffset: 0.036,
          skipSample: (mx, mz) =>
            minDistSqToSamples(SNOW_COAST_BRIDGE_SAMPLES, mx, mz) < parentEdgeSkipSq ||
            minDistSqToSamples(DELTA_SNOW_LINK_SAMPLES, mx, mz) < parentEdgeSkipSq,
        });

        addSplineBridgeSupports(
          rampSamples.filter(
            (sample) =>
              minDistSqToSamples(SNOW_COAST_BRIDGE_SAMPLES, sample.x, sample.z) >=
                parentSlabSkipSq &&
              minDistSqToSamples(DELTA_SNOW_LINK_SAMPLES, sample.x, sample.z) >= parentSlabSkipSq,
          ),
          false,
          rampHW,
          slabGeos,
          slabGeos,
          (sample) =>
            minDistSqToSamples(SNOW_COAST_BRIDGE_SAMPLES, sample.x, sample.z) < parentPierSkipSq ||
            minDistSqToSamples(DELTA_SNOW_LINK_SAMPLES, sample.x, sample.z) < parentPierSkipSq,
          colliders,
        );
      }
    }

    const endEdgeDistSq = (COASTAL_ROUNDABOUT.halfWidth + 4.4) ** 2;
    const rampEdgeDistSq = (rampHW + 0.8) ** 2;
    const skipSnowBridgeCurb =
      (side: -1 | 1) =>
      (a: RoadSample, b: RoadSample): boolean => {
        if (a.isBridge || b.isBridge) return true;
        if (a.z > 27 && b.z > 27 && a.x < -280 && b.x < -280 && a.y > 5.8 && b.y > 5.8) {
          return true;
        }
        if (
          trimmedInterchangeRamps.some((ramp) =>
            isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, ramp, rampHW),
          )
        ) {
          return true;
        }
        return (
          isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, CANYON_LOOP_SAMPLES, ROAD_HALF_WIDTH) ||
          isCurbInsideRoad(
            a,
            b,
            side,
            ROAD_HALF_WIDTH,
            CITY_CENTRAL_BLVD_SAMPLES,
            ROAD_HALF_WIDTH,
          ) ||
          isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, CITY_SOUTH_LINK_SAMPLES, ROAD_HALF_WIDTH) ||
          isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, CITY_MUSEUM_DRIVEWAY_SAMPLES, 2.6)
        );
      };
    const clipSnowBridgeCoastal =
      (side: -1 | 1) =>
      (a: RoadSample, b: RoadSample): [RoadSample, RoadSample] | null => {
        let seg: [RoadSample, RoadSample] | null = [a, b];
        for (const ramp of trimmedInterchangeRamps) {
          seg = clipCurbOutsideRoad(seg[0], seg[1], side, ROAD_HALF_WIDTH, ramp, rampHW);
          if (!seg) return null;
        }
        return clipCurbOutsideRoad(
          seg[0],
          seg[1],
          side,
          ROAD_HALF_WIDTH,
          COASTAL_ROUNDABOUT_SAMPLES,
          COASTAL_ROUNDABOUT.halfWidth + CURB_WIDTH,
          true,
        );
      };
    const bridgeCurbGeo = mergeAndDisposeGeometries([
      createCurbGeometry(
        snowBridgeSamples,
        false,
        ROAD_HALF_WIDTH,
        1,
        0.01,
        skipSnowBridgeCurb(1),
        undefined,
        clipSnowBridgeCoastal(1),
      ),
      createCurbGeometry(
        snowBridgeSamples,
        false,
        ROAD_HALF_WIDTH,
        -1,
        0.01,
        skipSnowBridgeCurb(-1),
        undefined,
        clipSnowBridgeCoastal(-1),
      ),
      ...rampCurbGeos,
    ]);
    if (bridgeCurbGeo) {
      const mesh = new THREE.Mesh(bridgeCurbGeo, snowCurbMat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    collectDashedLineMatrices(dashMatrices, snowBridgeSamples, false, {
      skipSample: (mx, mz) =>
        minDistSqToSamples(CANYON_LOOP_SAMPLES, mx, mz) < (ROAD_HALF_WIDTH + 0.6) ** 2 ||
        minDistSqToSamples(COASTAL_ROUNDABOUT_SAMPLES, mx, mz) < endEdgeDistSq ||
        minDistSqToSamples(CITY_CENTRAL_BLVD_SAMPLES, mx, mz) < (ROAD_HALF_WIDTH + 0.8) ** 2 ||
        minDistSqToSamples(CITY_SOUTH_LINK_SAMPLES, mx, mz) < (ROAD_HALF_WIDTH + 0.8) ** 2 ||
        minDistSqToSamples(CITY_MUSEUM_DRIVEWAY_SAMPLES, mx, mz) < (2.6 + 0.8) ** 2 ||
        trimmedInterchangeRamps.some((ramp) => minDistSqToSamples(ramp, mx, mz) < rampEdgeDistSq),
    });

    const slabMat = new THREE.MeshStandardMaterial({
      color: '#cfd6de',
      roughness: 0.85,
      flatShading: true,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: '#46505a',
      roughness: 0.55,
      metalness: 0.35,
      flatShading: true,
    });

    // Southern Delta overpass supports + Landwasser-style curvy Multi-Arch Stone Viaduct out of Snow Mountain Tunnel
    addSplineBridgeSupports(
      snowBridgeSamples.filter((sample) => sample.x >= -303),
      false,
      ROAD_HALF_WIDTH,
      slabGeos,
      slabGeos,
      (sample) =>
        sample.x < -294 ||
        minDistSqToSamples(DELTA_SNOW_LINK_SAMPLES, sample.x, sample.z) <
          (ROAD_HALF_WIDTH + 5.5) ** 2 ||
        minDistSqToSamples(SNOW_INTERCHANGE_SW_RAMP_SAMPLES, sample.x, sample.z) <
          (ROAD_HALF_WIDTH + 5.5) ** 2,
      colliders,
    );
    addLandwasserViaduct(group, snowBridgeSamples, ROAD_HALF_WIDTH, colliders);

    const includeBridgeGuardSeg = (a: RoadSample, b: RoadSample): boolean =>
      (a.isBridge && b.isBridge) ||
      (a.z > 27 && b.z > 27 && a.x < -280 && b.x < -280 && a.y > 5.8 && b.y > 5.8);

    // North side (side = -1): continuous spline guardrail along viaduct + bridge
    addGuardrailAlongSamples(
      railGeos,
      postMatrices,
      snowBridgeSamples,
      false,
      -(ROAD_HALF_WIDTH + 0.25),
      includeBridgeGuardSeg,
      wallColliders,
      (a, b) => {
        let seg: [RoadSample, RoadSample] | null = [a, b];
        for (const ramp of guardrailInterchangeRamps) {
          seg = clipCurbOutsideRoad(
            seg[0],
            seg[1],
            -1,
            ROAD_HALF_WIDTH + 0.25,
            ramp,
            rampHW + 0.25,
          );
          if (!seg) return null;
        }
        return seg;
      },
    );

    // South side (side = +1) & SW Interchange Ramp: join with smooth circular curves (no sharp V or outer kink)
    const bridgeGuardRun = snowBridgeSamples.filter(
      (s) => s.isBridge || (s.z > 27 && s.x < -280 && s.y > 5.8),
    );
    const swGuardSamples = guardrailInterchangeRamps[0] ?? [];
    const swGuardEndIdx = swGuardSamples.findIndex((s, i) => {
      const next = swGuardSamples[i + 1];
      return next !== undefined && !s.isBridge && !next.isBridge && (s.y + next.y) * 0.5 <= 0.75;
    });
    const swGuardRun =
      swGuardEndIdx >= 0 ? swGuardSamples.slice(0, swGuardEndIdx + 1) : swGuardSamples;

    const railOffsetBridge = ROAD_HALF_WIDTH + 0.25;
    const railOffsetRamp = rampHW + 0.25;

    const outerFillet = buildCircularFillet(
      sampleOffsetPolyline(
        bridgeGuardRun.filter((s) => s.x <= -285),
        railOffsetBridge,
      ),
      sampleOffsetPolyline(swGuardRun, railOffsetRamp),
      sampleOffsetPolyline(
        bridgeGuardRun.filter((s) => s.x <= -285),
        railOffsetBridge + 4.0,
      ),
      sampleOffsetPolyline(swGuardRun, railOffsetRamp + 4.0),
      4.0,
      10,
    );
    if (outerFillet) {
      addGuardrailAlongPoints(railGeos, postMatrices, outerFillet.combined, false, wallColliders);
    }

    const goreRadius = SNOW_INTERCHANGE_GORE_FILLET_RADIUS;
    const bridgeEastGuardRun = bridgeGuardRun.filter((s) => s.x >= -298);
    const goreFillet = buildCircularFillet(
      sampleOffsetPolyline(bridgeEastGuardRun, railOffsetBridge).reverse(),
      sampleOffsetPolyline(swGuardRun, -railOffsetRamp),
      sampleOffsetPolyline(bridgeEastGuardRun, railOffsetBridge + goreRadius).reverse(),
      sampleOffsetPolyline(swGuardRun, -(railOffsetRamp + goreRadius)),
      goreRadius,
      16,
    );
    if (goreFillet) {
      addGuardrailAlongPoints(railGeos, postMatrices, goreFillet.combined, false, wallColliders);
      addGoreBullnoseApron(
        group,
        slabGeos,
        bridgeGuardRun,
        swGuardRun,
        goreFillet.center,
        goreRadius,
        rampHW,
        snowBridgeMat,
      );
    }

    addMergedMesh(group, slabGeos, slabMat, true);
    addMergedMesh(group, railGeos, railMat, true);
    if (postMatrices.length > 0) {
      const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.68, 6);
      const posts = buildInstancedMesh(postGeo, railMat, postMatrices);
      if (posts) group.add(posts);
    }

    const dashes = buildInstancedDashes(dashMatrices, dashMat);
    if (dashes) group.add(dashes);

    // Snow-laden instanced pine trees, boulders & snowdrift mounds
    const rand = createSeededRandom(3108);
    const pinePlacements: PropPlacement[] = [];
    let attempts = 0;

    while (pinePlacements.length < 95 && attempts < 1400) {
      attempts++;
      const x = -292 + rand() * 136;
      const z = -98 + rand() * 196;

      if ((x - SNOWMAN_PLAZA.x) ** 2 + (z - SNOWMAN_PLAZA.z) ** 2 < 100) continue;
      if ((x - SNOW_CABIN_POS.x) ** 2 + (z - SNOW_CABIN_POS.z) ** 2 < 64) continue;
      if (getCityBlend(x, z) > 0.05) continue;
      if (x >= -160 && x <= -90 && z >= -60 && z <= -2) continue;
      if (x >= -156 && x <= -94 && z >= 2 && z <= 50) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 4.2) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.6) continue;

      let tooClose = false;
      for (const p of pinePlacements) {
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < 24) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      pinePlacements.push({
        x,
        y,
        z,
        scale: 0.9 + rand() * 0.6,
        yaw: rand() * Math.PI * 2,
      });
    }

    colliders.push(
      ...buildPineTrees(
        group,
        pinePlacements,
        {
          palette: [
            new THREE.Color('#275442'),
            new THREE.Color('#2f644e'),
            new THREE.Color('#39725a'),
          ],
          snowTop: true,
        },
        rand,
      ),
    );

    const rockPlacements: RockPlacement[] = [];
    for (let i = 0; i < 34; i++) {
      const x = -290 + rand() * 132;
      const z = -96 + rand() * 192;
      if ((x - SNOWMAN_PLAZA.x) ** 2 + (z - SNOWMAN_PLAZA.z) ** 2 < 81) continue;
      if ((x - SNOW_CABIN_POS.x) ** 2 + (z - SNOW_CABIN_POS.z) ** 2 < 49) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 3.0) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.3) continue;

      rockPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 0.6 + rand() * 0.9,
        sy: 0.45 + rand() * 0.6,
        sz: 0.6 + rand() * 0.9,
        rx: rand() * Math.PI,
        yaw: rand() * Math.PI,
        rz: rand() * Math.PI,
      });
    }

    colliders.push(
      ...buildRocks(
        group,
        rockPlacements,
        [new THREE.Color('#8e9aa6'), new THREE.Color('#7a8794'), new THREE.Color('#c2d0de')],
        rand,
      ),
    );

    const moundPlacements: RockPlacement[] = [];
    for (let i = 0; i < 42; i++) {
      const x = -286 + rand() * 124;
      const z = -92 + rand() * 184;
      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 4.1) continue;
      if (Math.hypot(x - SNOWMAN_PLAZA.x, z - SNOWMAN_PLAZA.z) < 10.5) continue;
      if (Math.hypot(x - SNOW_CABIN_POS.x, z - SNOW_CABIN_POS.z) < 7.5) continue;
      const y = getTerrainHeight(x, z);
      moundPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 1.8 + rand() * 1.9,
        sy: 0.45 + rand() * 0.45,
        sz: 1.5 + rand() * 1.7,
        rx: 0,
        yaw: rand() * Math.PI * 2,
        rz: 0,
      });
    }
    buildSnowMounds(group, moundPlacements);

    // GPU-animated localized falling snow particles hovering over Frost Peak (zero CPU uploads)
    const flakeCount = 340;
    const flakePositions = new Float32Array(flakeCount * 3);
    const flakeSeeds = new Float32Array(flakeCount * 2);
    for (let i = 0; i < flakeCount; i++) {
      flakePositions[i * 3] = -295 + rand() * 140;
      flakePositions[i * 3 + 1] = 1.0 + rand() * 23;
      flakePositions[i * 3 + 2] = -105 + rand() * 210;
      flakeSeeds[i * 2] = 2.0 + rand() * 2.2;
      flakeSeeds[i * 2 + 1] = rand() * Math.PI * 2;
    }

    const flakeGeo = new THREE.BufferGeometry();
    flakeGeo.setAttribute('position', new THREE.BufferAttribute(flakePositions, 3));
    flakeGeo.setAttribute('aSeed', new THREE.BufferAttribute(flakeSeeds, 2));
    const snowUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0.78 },
    };
    const flakeMat = new THREE.ShaderMaterial({
      uniforms: snowUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
      attribute vec2 aSeed;
      uniform float uTime;
      varying float vDistFade;
      void main(){
        vec3 p = position;
        p.x += sin(uTime * 0.9 + aSeed.y) * 0.65;
        p.y = 1.0 + mod(position.y - 1.0 - aSeed.x * uTime, 23.0);
        vec4 cam = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * cam;
        vDistFade = 1.0 - smoothstep(95.0, 155.0, -cam.z);
        gl_PointSize = clamp(240.0 / max(1.0, -cam.z), 1.5, 11.0);
      }`,
      fragmentShader: `
      uniform float uOpacity;
      varying float vDistFade;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = (1.0 - smoothstep(0.12, 0.5, d)) * uOpacity * vDistFade;
        if (a < 0.008) discard;
        gl_FragColor = vec4(0.95, 0.98, 1.0, a);
        #include <colorspace_fragment>
      }`,
    });
    const snowPoints = new THREE.Points(flakeGeo, flakeMat);
    snowPoints.frustumCulled = false;
    group.add(snowPoints);

    scene.add(group);

    // Landmarks: Snowman cluster, Alpine cabin, Yeti Cave & Snow Mountain Tunnel
    const landmarks = createSnowLandmarks(scene);
    colliders.push(...landmarks.colliders);
    wallColliders.push(...landmarks.wallColliders);

    return {
      colliders,
      wallColliders,
      update(elapsed, carX, carZ, reducedMotion) {
        landmarks.update(elapsed, carX, carZ, reducedMotion);
        const active = !reducedMotion && carX <= -115;
        snowPoints.visible = active;
        if (!active) return;
        snowUniforms.uTime.value = elapsed;
      },
    };
  },
};
