import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../types/world';
import { CURB_WIDTH } from '../terrainMath';
import { buildInstancedMesh } from './foliageFactory';

/** Returns the minimum squared XZ distance from `(x, z)` to any sample in `samples`. */
export function minDistSqToSamples(samples: readonly RoadSample[], x: number, z: number): number {
  let best = Infinity;
  for (const s of samples) {
    const dSq = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (dSq < best) best = dSq;
  }
  return best;
}

/** Trims leading/trailing samples of a branch road so its ends stay tucked cleanly under joined loops without crossing centerlines. */
export function trimBranchSamples(
  samples: readonly RoadSample[],
  branchHalfWidth: number,
  startLoop?: readonly RoadSample[],
  endLoop?: readonly RoadSample[],
  minClearanceFromParentCenter = 1.3,
  endClearanceFromParentCenter = minClearanceFromParentCenter,
): RoadSample[] {
  const tooClose = (s: RoadSample, loop: readonly RoadSample[], clearance: number): boolean => {
    const minDistSq = clearance ** 2;
    const cSq = minDistSqToSamples(loop, s.x, s.z);
    const lSq = minDistSqToSamples(
      loop,
      s.x - s.tz * branchHalfWidth,
      s.z + s.tx * branchHalfWidth,
    );
    const rSq = minDistSqToSamples(
      loop,
      s.x + s.tz * branchHalfWidth,
      s.z - s.tx * branchHalfWidth,
    );
    return Math.min(cSq, lSq, rSq) < minDistSq;
  };
  let start = 0;
  let end = samples.length;
  if (startLoop) {
    while (start < end - 2) {
      const s = samples[start];
      if (!s || !tooClose(s, startLoop, minClearanceFromParentCenter)) break;
      start++;
    }
  }
  if (endLoop) {
    while (end > start + 2) {
      const s = samples[end - 1];
      if (!s || !tooClose(s, endLoop, endClearanceFromParentCenter)) break;
      end--;
    }
  }
  return samples.slice(start, end);
}

/** Returns true if a curb segment on `side` of a road lies inside `targetSamples` road width at a matching elevation. */
export function isCurbInsideRoad(
  a: RoadSample,
  b: RoadSample,
  side: -1 | 1,
  roadHalfWidth: number,
  targetSamples: readonly RoadSample[],
  targetHalfWidth: number,
): boolean {
  const distSqLimit = (targetHalfWidth + 0.15) ** 2;
  const check = (s: RoadSample): boolean => {
    const cx = s.x + -s.tz * side * roadHalfWidth;
    const cz = s.z + s.tx * side * roadHalfWidth;
    let best = Infinity;
    for (const t of targetSamples) {
      if (Math.abs(t.y - s.y) > 1.8) continue;
      const dSq = (t.x - cx) ** 2 + (t.z - cz) ** 2;
      if (dSq < best) best = dSq;
    }
    return best < distSqLimit;
  };
  return check(a) || check(b);
}

/**
 * Clips a curb segment `[a, b]` on `side` of a road so it terminates flush at an
 * intersecting road's `targetHalfWidth` boundary without leaving segment-sized corner gaps.
 */
export function clipCurbOutsideRoad(
  a: RoadSample,
  b: RoadSample,
  side: -1 | 1,
  roadHalfWidth: number,
  targetSamples: readonly RoadSample[],
  targetHalfWidth: number,
  closed = false,
): [RoadSample, RoadSample] | null {
  const limitSq = targetHalfWidth ** 2;
  const isInside = (s: RoadSample): boolean => {
    const cx = s.x + -s.tz * side * roadHalfWidth;
    const cz = s.z + s.tx * side * roadHalfWidth;
    return closestPointOnRoadSamples(targetSamples, closed, cx, cz, s.y).distSq < limitSq;
  };
  const aIn = isInside(a);
  const bIn = isInside(b);
  if (aIn && bIn) return null;
  if (!aIn && !bIn) return [a, b];

  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) * 0.5;
    if (isInside(lerpRoadSample(a, b, mid)) === aIn) lo = mid;
    else hi = mid;
  }
  const boundary = lerpRoadSample(a, b, (lo + hi) * 0.5);
  return aIn ? [boundary, b] : [a, boundary];
}

export interface BranchParentSpec {
  samples: readonly RoadSample[];
  closed: boolean;
  halfWidth: number;
  yOffset: number;
  maxYDiff?: number;
}

function closestPointOnRoadSamples(
  samples: readonly RoadSample[],
  closed: boolean,
  x: number,
  z: number,
  refY?: number,
  maxYDiff = 1.8,
): { distSq: number; y: number } {
  const count = samples.length;
  const segCount = closed ? count : count - 1;
  let bestDistSq = Infinity;
  let bestY = 0;
  for (let i = 0; i < segCount; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % count];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t =
      lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq)) : 0;
    const segY = a.y + (b.y - a.y) * t;
    if (refY !== undefined && Math.abs(segY - refY) > maxYDiff) continue;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const dSq = (x - px) ** 2 + (z - pz) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestY = segY;
    }
  }
  return { distSq: bestDistSq, y: bestY };
}

/**
 * Warps branch ribbon vertices near attached parent roads so their tucked ends match the
 * parent road's exact cross-slope/elevation and stay 1.5 cm beneath it without poking through.
 */
export function conformBranchRibbonToParents(
  geometry: THREE.BufferGeometry,
  parents: readonly BranchParentSpec[],
  blendSpan = 2.6,
): THREE.BufferGeometry {
  const pos = geometry.attributes.position;
  if (!pos || parents.length === 0) return geometry;

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);

    let bestWeight = 0;
    let bestTargetY = vy;

    for (const parent of parents) {
      const { distSq, y: parentY } = closestPointOnRoadSamples(
        parent.samples,
        parent.closed,
        vx,
        vz,
        vy - parent.yOffset,
        parent.maxYDiff,
      );
      const d = Math.sqrt(distSq);
      const inner = parent.halfWidth + 0.15;
      const outer = parent.halfWidth + blendSpan;
      if (d >= outer) continue;
      const u = Math.max(0, Math.min(1, (d - inner) / (outer - inner)));
      const w = 1 - u * u * (3 - 2 * u);
      if (w > bestWeight) {
        bestWeight = w;
        bestTargetY = parentY + parent.yOffset - 0.015;
      }
    }

    if (bestWeight > 0) {
      pos.setY(i, vy * (1 - bestWeight) + bestTargetY * bestWeight);
    }
  }

  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

/** Creates a flat upward-facing ribbon mesh along a 3D road spline at lateral offsets [leftOffset, rightOffset]. */
export function createRibbonGeometry(
  samples: readonly RoadSample[],
  closed: boolean,
  leftOffset: number | ((s: RoadSample) => number),
  rightOffset: number | ((s: RoadSample) => number),
  yOffset: number,
  crossSegments = 2,
  skipSegment?: (a: RoadSample, b: RoadSample) => boolean,
): THREE.BufferGeometry {
  const count = samples.length;
  const cols = crossSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const resolveLeft = typeof leftOffset === 'function' ? leftOffset : () => leftOffset;
  const resolveRight = typeof rightOffset === 'function' ? rightOffset : () => rightOffset;

  if (skipSegment) {
    const segCount = closed ? count : count - 1;
    let dist = 0;
    for (let i = 0; i < segCount; i++) {
      const a = samples[i];
      const b = samples[(i + 1) % count];
      if (!a || !b) continue;
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const d0 = dist;
      dist += segLen;
      if (skipSegment(a, b)) continue;

      const base = positions.length / 3;
      for (const [s, d] of [
        [a, d0],
        [b, dist],
      ] as const) {
        const nx = -s.tz;
        const nz = s.tx;
        const y = s.y + yOffset;
        const lo = resolveLeft(s);
        const ro = resolveRight(s);
        for (let c = 0; c <= crossSegments; c++) {
          const offset = lo + ((ro - lo) * c) / crossSegments;
          positions.push(s.x + nx * offset, y, s.z + nz * offset);
          uvs.push(offset * 0.25, d * 0.25);
        }
      }
      for (let c = 0; c < crossSegments; c++) {
        const i0 = base + c;
        const i1 = base + cols + c;
        indices.push(i0, i0 + 1, i1);
        indices.push(i0 + 1, i1 + 1, i1);
      }
    }
  } else {
    let dist = 0;
    const vertexRings = closed ? count + 1 : count;
    for (let i = 0; i < vertexRings; i++) {
      const s = samples[i % count];
      if (!s) continue;
      if (i > 0) {
        const prev = samples[(i - 1) % count];
        if (prev) dist += Math.hypot(s.x - prev.x, s.z - prev.z);
      }
      const nx = -s.tz;
      const nz = s.tx;
      const y = s.y + yOffset;
      const lo = resolveLeft(s);
      const ro = resolveRight(s);

      for (let c = 0; c <= crossSegments; c++) {
        const offset = lo + ((ro - lo) * c) / crossSegments;
        positions.push(s.x + nx * offset, y, s.z + nz * offset);
        uvs.push(offset * 0.25, dist * 0.25);
      }
    }

    const segCount = closed ? count : count - 1;
    for (let i = 0; i < segCount; i++) {
      for (let c = 0; c < crossSegments; c++) {
        const i0 = i * cols + c;
        const i1 = (i + 1) * cols + c;
        indices.push(i0, i0 + 1, i1);
        indices.push(i0 + 1, i1 + 1, i1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Linearly interpolates between two road samples, normalizing tangent direction. */
function lerpRoadSample(a: RoadSample, b: RoadSample, t: number): RoadSample {
  const tx = a.tx + (b.tx - a.tx) * t;
  const tz = a.tz + (b.tz - a.tz) * t;
  const len = Math.hypot(tx, tz) || 1;
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    y: a.y + (b.y - a.y) * t,
    tx: tx / len,
    tz: tz / len,
    isBridge: a.isBridge && b.isBridge,
  };
}

/** Clips a road segment outside the opening [-zLimit, +zLimit], returning null if fully inside. */
export function clipRoadSegmentAtZ(
  a: RoadSample,
  b: RoadSample,
  zLimit: number,
): [RoadSample, RoadSample] | null {
  const aIn = Math.abs(a.z) < zLimit;
  const bIn = Math.abs(b.z) < zLimit;
  if (aIn && bIn) return null;
  if (aIn && !bIn && b.z !== a.z) {
    const zBound = Math.sign(b.z) * zLimit;
    return [lerpRoadSample(a, b, (zBound - a.z) / (b.z - a.z)), b];
  }
  if (!aIn && bIn && b.z !== a.z) {
    const zBound = Math.sign(a.z) * zLimit;
    return [a, lerpRoadSample(a, b, (zBound - a.z) / (b.z - a.z))];
  }
  return [a, b];
}

/** Finds the interpolated road sample on a filtered half of a spline at a given Z coordinate. */
export function getRoadPointAtZ(
  samples: readonly RoadSample[],
  closed: boolean,
  zTarget: number,
  filter: (a: RoadSample, b: RoadSample) => boolean,
): RoadSample | undefined {
  const count = samples.length;
  const segCount = closed ? count : count - 1;
  for (let i = 0; i < segCount; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % count];
    if (!a || !b || !filter(a, b)) continue;
    if ((a.z <= zTarget && b.z >= zTarget) || (a.z >= zTarget && b.z <= zTarget)) {
      const dz = b.z - a.z;
      const t = dz !== 0 ? (zTarget - a.z) / dz : 0;
      return lerpRoadSample(a, b, Math.max(0, Math.min(1, t)));
    }
  }
  return undefined;
}

/** Builds outer curb ribbons along one side of a road, optionally skipping or clipping segments inside junctions. */
export function createCurbGeometry(
  samples: readonly RoadSample[],
  closed: boolean,
  halfWidth: number | ((s: RoadSample) => number),
  side: -1 | 1,
  yOffset: number,
  skipSegment?: (a: RoadSample, b: RoadSample) => boolean,
  curbWidth = CURB_WIDTH,
  clipSegment?: (a: RoadSample, b: RoadSample) => [RoadSample, RoadSample] | null,
): THREE.BufferGeometry {
  const count = samples.length;
  const segCount = closed ? count : count - 1;
  const positions: number[] = [];
  const indices: number[] = [];
  const resolveHalfWidth = typeof halfWidth === 'function' ? halfWidth : () => halfWidth;

  const pushPair = (s: RoadSample): void => {
    const hw = resolveHalfWidth(s);
    const innerOffset = side * hw;
    const outerOffset = side * (hw + curbWidth);
    const leftOffset = Math.min(innerOffset, outerOffset);
    const rightOffset = Math.max(innerOffset, outerOffset);
    const nx = -s.tz;
    const nz = s.tx;
    const y = s.y + yOffset;
    positions.push(s.x + nx * leftOffset, y, s.z + nz * leftOffset);
    positions.push(s.x + nx * rightOffset, y, s.z + nz * rightOffset);
  };

  for (let i = 0; i < segCount; i++) {
    const rawA = samples[i];
    const rawB = samples[(i + 1) % count];
    if (!rawA || !rawB) continue;
    if (skipSegment?.(rawA, rawB)) continue;

    let a = rawA;
    let b = rawB;
    if (clipSegment) {
      const clipped = clipSegment(rawA, rawB);
      if (!clipped) continue;
      [a, b] = clipped;
    }

    const base = positions.length / 3;
    pushPair(a);
    pushPair(b);
    indices.push(base, base + 1, base + 2);
    indices.push(base + 1, base + 3, base + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

interface DashOptions {
  lateralOffset?: number;
  spacing?: number;
  yOffset?: number;
  skipSample?: (mx: number, mz: number, a: RoadSample, b: RoadSample) => boolean;
}

/** Collects instanced transform matrices for dashed lane markings along a spline. */
export function collectDashedLineMatrices(
  dashMatrices: THREE.Matrix4[],
  samples: readonly RoadSample[],
  closed: boolean,
  options: DashOptions = {},
): void {
  const { lateralOffset = 0, spacing = 4.2, yOffset = 0.048, skipSample } = options;
  const segCount = closed ? samples.length : samples.length - 1;
  const dummy = new THREE.Object3D();

  let distAccum = 0;
  for (let i = 0; i < segCount; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
    if (!a || !b) continue;
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    distAccum += segLen;

    if (distAccum >= spacing) {
      distAccum = 0;
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      if (skipSample?.(mx, mz, a, b)) continue;

      const tx = (a.tx + b.tx) * 0.5;
      const tz = (a.tz + b.tz) * 0.5;
      const tLen = Math.hypot(tx, tz) || 1;
      const nx = -tz / tLen;
      const nz = tx / tLen;

      const my = (a.y + b.y) * 0.5 + yOffset;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const pitch = -Math.atan2(b.y - a.y, segLen);

      dummy.position.set(mx + nx * lateralOffset, my, mz + nz * lateralOffset);
      dummy.rotation.set(pitch, yaw, 0, 'YXZ');
      dummy.updateMatrix();
      dashMatrices.push(dummy.matrix.clone());
    }
  }
}

/** Builds a solid continuous stripe ribbon (e.g., double-yellow center line or shoulder edge line). */
export function createSolidStripeGeometry(
  samples: readonly RoadSample[],
  closed: boolean,
  lateralOffset: number | ((s: RoadSample) => number),
  halfThickness: number,
  yOffset = 0.046,
  skipSegment?: (a: RoadSample, b: RoadSample) => boolean,
): THREE.BufferGeometry {
  const resolveOffset = typeof lateralOffset === 'function' ? lateralOffset : () => lateralOffset;
  return createRibbonGeometry(
    samples,
    closed,
    (s) => resolveOffset(s) - halfThickness,
    (s) => resolveOffset(s) + halfThickness,
    yOffset,
    2,
    skipSegment,
  );
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface PolylineHit {
  indexA: number;
  tA: number;
  indexB: number;
  tB: number;
  point: Point3D;
}

export interface PolylineProjection {
  index: number;
  t: number;
  point: Point3D;
  distance: number;
}

export interface CircularFilletResult {
  center: { x: number; z: number };
  tangentA: PolylineProjection;
  tangentB: PolylineProjection;
  arc: Point3D[];
  combined: Point3D[];
}

/** Evaluates a lateral-offset 3D polyline along road samples. */
export function sampleOffsetPolyline(
  samples: readonly RoadSample[],
  lateralOffset: number,
): Point3D[] {
  return samples.map((s) => ({
    x: s.x + -s.tz * lateralOffset,
    y: s.y,
    z: s.z + s.tx * lateralOffset,
  }));
}

/** Finds the first XZ segment intersection between two 3D polylines. */
export function findPolylineIntersection(
  polyA: readonly Point3D[],
  polyB: readonly Point3D[],
): PolylineHit | null {
  for (let i = 0; i < polyA.length - 1; i++) {
    const a1 = polyA[i];
    const a2 = polyA[i + 1];
    if (!a1 || !a2) continue;
    for (let j = 0; j < polyB.length - 1; j++) {
      const b1 = polyB[j];
      const b2 = polyB[j + 1];
      if (!b1 || !b2) continue;
      const dax = a2.x - a1.x;
      const daz = a2.z - a1.z;
      const dbx = b2.x - b1.x;
      const dbz = b2.z - b1.z;
      const det = dax * -dbz - daz * -dbx;
      if (Math.abs(det) < 1e-6) continue;
      const dx = b1.x - a1.x;
      const dz = b1.z - a1.z;
      const tA = (dx * -dbz - dz * -dbx) / det;
      const tB = (dax * dz - daz * dx) / det;
      if (tA >= 0 && tA <= 1 && tB >= 0 && tB <= 1) {
        return {
          indexA: i,
          tA,
          indexB: j,
          tB,
          point: {
            x: a1.x + dax * tA,
            y: a1.y + (a2.y - a1.y) * tA,
            z: a1.z + daz * tA,
          },
        };
      }
    }
  }
  return null;
}

/** Projects a 2D (x, z) coordinate onto the closest point of a 3D polyline. */
export function projectOntoPolyline(
  poly: readonly Point3D[],
  x: number,
  z: number,
): PolylineProjection | null {
  let bestDistSq = Infinity;
  let best: PolylineProjection | null = null;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t =
      lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq)) : 0;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const dSq = (x - px) ** 2 + (z - pz) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = {
        index: i,
        t,
        point: { x: px, y: a.y + (b.y - a.y) * t, z: pz },
        distance: Math.sqrt(dSq),
      };
    }
  }
  return best;
}

/**
 * Joins two intersecting polylines with a G1-tangent circular arc of `radius` using their
 * offset curves `offPolyA` and `offPolyB` to locate the exact osculating circle center.
 */
export function buildCircularFillet(
  polyA: readonly Point3D[],
  polyB: readonly Point3D[],
  offPolyA: readonly Point3D[],
  offPolyB: readonly Point3D[],
  radius: number,
  arcSegments = 14,
): CircularFilletResult | null {
  const hit = findPolylineIntersection(offPolyA, offPolyB);
  if (!hit) return null;
  const cx = hit.point.x;
  const cz = hit.point.z;
  const tangentA = projectOntoPolyline(polyA, cx, cz);
  const tangentB = projectOntoPolyline(polyB, cx, cz);
  if (!tangentA || !tangentB) return null;

  const startAngle = Math.atan2(tangentA.point.z - cz, tangentA.point.x - cx);
  const endAngle = Math.atan2(tangentB.point.z - cz, tangentB.point.x - cx);
  let sweep = endAngle - startAngle;
  while (sweep > Math.PI) sweep -= Math.PI * 2;
  while (sweep < -Math.PI) sweep += Math.PI * 2;

  const arc: Point3D[] = [];
  for (let k = 0; k <= arcSegments; k++) {
    const u = k / arcSegments;
    const angle = startAngle + sweep * u;
    const smoothU = u * u * (3 - 2 * u);
    arc.push({
      x: cx + Math.cos(angle) * radius,
      y: tangentA.point.y + (tangentB.point.y - tangentA.point.y) * smoothU,
      z: cz + Math.sin(angle) * radius,
    });
  }

  const combined: Point3D[] = [];
  const appendUnique = (pt: Point3D): void => {
    const prev = combined.at(-1);
    if (prev && Math.hypot(pt.x - prev.x, pt.z - prev.z) < 0.05) return;
    combined.push(pt);
  };
  for (let i = 0; i <= tangentA.index; i++) {
    const p = polyA[i];
    if (p) appendUnique(p);
  }
  for (const p of arc) appendUnique(p);
  for (let i = tangentB.index + 1; i < polyB.length; i++) {
    const p = polyB[i];
    if (p) appendUnique(p);
  }

  return { center: { x: cx, z: cz }, tangentA, tangentB, arc, combined };
}

function pushGuardrailSegment(
  railGeos: THREE.BufferGeometry[],
  postMatrices: THREE.Matrix4[],
  dummy: THREE.Object3D,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  forcePost: boolean,
  postAccum: number,
  wallColliders?: WallCollider[],
): number {
  const railHeight = 0.62;
  const halfThick = 0.07;
  const halfHeight = 0.12;

  const dx = bx - ax;
  const dz = bz - az;
  const dy = by - ay;
  const horizLen = Math.hypot(dx, dz);
  if (horizLen < 0.05) return postAccum;

  wallColliders?.push({
    ax,
    ay,
    az,
    bx,
    by,
    bz,
    halfThickness: halfThick,
  });

  const len3D = Math.hypot(horizLen, dy);
  const yaw = Math.atan2(dx, dz);
  const pitch = -Math.atan2(dy, horizLen);

  const railGeo = new THREE.BoxGeometry(halfThick * 2, halfHeight * 2, len3D + 0.06);
  dummy.position.set((ax + bx) * 0.5, (ay + by) * 0.5 + railHeight, (az + bz) * 0.5);
  dummy.rotation.set(pitch, yaw, 0, 'YXZ');
  dummy.scale.set(1, 1, 1);
  dummy.updateMatrix();
  railGeo.applyMatrix4(dummy.matrix);
  railGeos.push(railGeo);

  const nextAccum = postAccum + horizLen;
  if (nextAccum >= 3.8 || forcePost) {
    dummy.position.set(ax, ay + 0.34, az);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    postMatrices.push(dummy.matrix.clone());
    return 0;
  }
  return nextAccum;
}

/** Builds a continuous extruded guardrail rail and collects post matrices along a 3D point polyline. */
export function addGuardrailAlongPoints(
  railGeos: THREE.BufferGeometry[],
  postMatrices: THREE.Matrix4[],
  points: readonly Point3D[],
  closed: boolean,
  wallColliders?: WallCollider[],
): void {
  const segCount = closed ? points.length : points.length - 1;
  const dummy = new THREE.Object3D();
  let postAccum = 0;

  for (let i = 0; i < segCount; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (!a || !b) continue;
    postAccum = pushGuardrailSegment(
      railGeos,
      postMatrices,
      dummy,
      a.x,
      a.y,
      a.z,
      b.x,
      b.y,
      b.z,
      i === 0,
      postAccum,
      wallColliders,
    );
  }

  if (!closed && points.length >= 2 && postAccum > 1.0) {
    const prev = points[points.length - 2];
    const end = points[points.length - 1];
    if (prev && end) {
      const yaw = Math.atan2(end.x - prev.x, end.z - prev.z);
      dummy.position.set(end.x, end.y + 0.34, end.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postMatrices.push(dummy.matrix.clone());
    }
  }
}

/** Builds a continuous extruded guardrail rail and collects post matrices along a spline run. */
export function addGuardrailAlongSamples(
  railGeos: THREE.BufferGeometry[],
  postMatrices: THREE.Matrix4[],
  samples: readonly RoadSample[],
  closed: boolean,
  lateralOffset: number | ((s: RoadSample) => number),
  includeSegment: (a: RoadSample, b: RoadSample) => boolean,
  wallColliders?: WallCollider[],
  clipSegment?: (a: RoadSample, b: RoadSample) => [RoadSample, RoadSample] | null,
): void {
  const segCount = closed ? samples.length : samples.length - 1;
  const dummy = new THREE.Object3D();
  const resolveOffset = typeof lateralOffset === 'function' ? lateralOffset : () => lateralOffset;
  let postAccum = 0;

  for (let i = 0; i < segCount; i++) {
    const rawA = samples[i];
    const rawB = samples[(i + 1) % samples.length];
    if (!rawA || !rawB || !includeSegment(rawA, rawB)) {
      postAccum = 0;
      continue;
    }
    const clipped = clipSegment ? clipSegment(rawA, rawB) : ([rawA, rawB] as const);
    if (!clipped) {
      postAccum = 0;
      continue;
    }
    const [a, b] = clipped;

    const offsetA = resolveOffset(a);
    const offsetB = resolveOffset(b);
    postAccum = pushGuardrailSegment(
      railGeos,
      postMatrices,
      dummy,
      a.x + -a.tz * offsetA,
      a.y,
      a.z + a.tx * offsetA,
      b.x + -b.tz * offsetB,
      b.y,
      b.z + b.tx * offsetB,
      i === 0,
      postAccum,
      wallColliders,
    );
  }
}

/** Adds concrete underside slabs and support piers for bridge spans inside a road spline. */
export function addSplineBridgeSupports(
  samples: readonly RoadSample[],
  closed: boolean,
  halfWidth: number,
  slabGeos: THREE.BufferGeometry[],
  pierGeos: THREE.BufferGeometry[],
  skipPier?: (a: RoadSample) => boolean,
  colliders?: CircleCollider[],
): void {
  const segCount = closed ? samples.length : samples.length - 1;
  const dummy = new THREE.Object3D();
  let bridgeDistance = 0;

  for (let i = 0; i < segCount; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
    if (!a || !b || !a.isBridge || !b.isBridge) {
      bridgeDistance = 0;
      continue;
    }

    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const dy = b.y - a.y;
    const horizLen = Math.hypot(dx, dz);
    if (horizLen < 0.05) continue;

    const yaw = Math.atan2(dx, dz);
    const pitch = -Math.atan2(dy, horizLen);
    const len3D = Math.hypot(horizLen, dy);

    const slabGeo = new THREE.BoxGeometry(halfWidth * 2 + 0.5, 0.52, len3D + 0.08);
    dummy.position.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5 - 0.3, (a.z + b.z) * 0.5);
    dummy.rotation.set(pitch, yaw, 0, 'YXZ');
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    slabGeo.applyMatrix4(dummy.matrix);
    slabGeos.push(slabGeo);

    bridgeDistance += horizLen;
    if (bridgeDistance >= 10.5 && !skipPier?.(a)) {
      bridgeDistance = 0;
      const nx = -a.tz;
      const nz = a.tx;
      const pierOffset = halfWidth * 0.62;
      const pierHeight = a.y + 3.0;
      for (const side of [-1, 1] as const) {
        const pierX = a.x + nx * pierOffset * side;
        const pierZ = a.z + nz * pierOffset * side;
        const pierGeo = new THREE.CylinderGeometry(0.55, 0.72, pierHeight, 6);
        dummy.position.set(pierX, a.y - pierHeight * 0.5 - 0.2, pierZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pierGeo.applyMatrix4(dummy.matrix);
        pierGeos.push(pierGeo);

        colliders?.push({
          x: pierX,
          z: pierZ,
          radius: 0.72,
          minY: -3.2,
          maxY: a.y - 1.35,
        });
      }
    }
  }
}

/** Creates an InstancedMesh of road dash boxes from transform matrices. */
export function buildInstancedDashes(
  matrices: readonly THREE.Matrix4[],
  material: THREE.Material,
  dashLength = 1.9,
  dashWidth = 0.24,
): THREE.InstancedMesh | null {
  if (matrices.length === 0) return null;
  const dashGeo = new THREE.BoxGeometry(dashWidth, 0.035, dashLength);
  const mesh = new THREE.InstancedMesh(dashGeo, material, matrices.length);
  for (let i = 0; i < matrices.length; i++) {
    const m = matrices[i];
    if (m) mesh.setMatrixAt(i, m);
  }
  mesh.receiveShadow = true;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.frustumCulled = true;
  return mesh;
}

/** Builds a sandbar road ribbon with soft beveled outer shoulders and twin wheel-rut shading. */
export function createSandbarGeometry(
  samples: readonly RoadSample[],
  halfWidth: number,
  yOffset = 0.022,
): THREE.BufferGeometry {
  const geometry = createRibbonGeometry(samples, false, -halfWidth, halfWidth, yOffset, 16);
  const position = geometry.getAttribute('position');
  const colors: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    const wear = THREE.MathUtils.smoothstep(Math.min(i - 2, samples.length - i - 4), 0, 6);
    for (let col = 0; col <= 16; col++) {
      const index = i * 17 + col;
      const lateral = Math.abs(col - 8);
      const isRut = lateral === 2 || lateral === 3;
      const rut = isRut ? wear * (0.28 + 0.06 * Math.sin(i * 0.41 + col)) : 0;
      const tint = 1 + 0.035 * Math.sin(index * 7.12) - rut;
      colors.push(tint, tint - rut * 0.22, tint - rut * 0.4);
      if (lateral === 8) position.setY(index, position.getY(index) - 0.14);
    }
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Builds paired wooden channel marker bollards flanking a sandbar road, leaving both ends clear. */
export function buildSandbarChannelMarkers(
  group: THREE.Group,
  samples: readonly RoadSample[],
  halfWidth: number,
  colliders: CircleCollider[],
  startClearance = 12,
  endClearance = 15,
): void {
  const start = samples[0];
  const end = samples.at(-1);
  if (!start || !end) return;

  const bollardMatrices: THREE.Matrix4[] = [];
  const bollardColors: THREE.Color[] = [];
  const markerObj = new THREE.Object3D();
  const pushMarker = (
    px: number,
    py: number,
    pz: number,
    lift: number,
    w: number,
    h: number,
    d: number,
    color: string,
    yaw: number,
  ) => {
    markerObj.position.set(px, py + lift, pz);
    markerObj.rotation.set(0, yaw, 0, 'YXZ');
    markerObj.scale.set(w, h, d);
    markerObj.updateMatrix();
    bollardMatrices.push(markerObj.matrix.clone());
    bollardColors.push(new THREE.Color(color));
  };

  for (let i = 0; i < samples.length; i += 8) {
    const s = samples[i];
    if (!s || Math.hypot(s.x - start.x, s.z - start.z) < startClearance) continue;
    if (Math.hypot(s.x - end.x, s.z - end.z) < endClearance) break;
    const yaw = Math.atan2(s.tx, s.tz);
    const offset = halfWidth + 0.7;
    for (const side of [-1, 1] as const) {
      const px = s.x + side * s.tz * offset;
      const pz = s.z - side * s.tx * offset;
      const top = 0.89 + 0.06 * Math.sin(px);
      pushMarker(px, s.y, pz, top - 0.9, 0.22, 1.8, 0.22, i % 16 ? '#977358' : '#a48368', yaw);
      pushMarker(px, s.y, pz, top - 0.14, 0.235, 0.27, 0.235, '#f4ebcf', yaw);
      pushMarker(px, s.y, pz, top - 0.17, 0.24, 0.12, 0.24, '#c75d3f', yaw);
      colliders.push({ x: px, z: pz, radius: 0.14, minY: s.y - 0.9, maxY: s.y + top });
    }
  }

  const woodMat = new THREE.MeshStandardMaterial({ roughness: 0.94, flatShading: true });
  const markerMesh = buildInstancedMesh(
    new THREE.BoxGeometry(),
    woodMat,
    bollardMatrices,
    bollardColors,
  );
  if (markerMesh) {
    markerMesh.name = 'Sandbar channel markers';
    markerMesh.castShadow = false;
    markerMesh.receiveShadow = true;
    group.add(markerMesh);
  }
}
