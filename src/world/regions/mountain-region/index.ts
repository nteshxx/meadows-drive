import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import {
  buildInstancedMesh,
  buildPineTrees,
  buildRocks,
  type PropPlacement,
  type RockPlacement,
} from '../../shared/foliageFactory';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import {
  addGuardrailAlongSamples,
  addSplineBridgeSupports,
  buildInstancedDashes,
  clipCurbOutsideRoad,
  collectDashedLineMatrices,
  conformBranchRibbonToParents,
  createCurbGeometry,
  createRibbonGeometry,
  createSolidStripeGeometry,
  minDistSqToSamples,
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  COLOSSAL_HILL_HALF_WIDTH,
  COLOSSAL_HILL_ROAD_SAMPLES,
  createSeededRandom,
  getColossalHillHalfWidth,
  getRoadProximity,
  getTerrainHeight,
  HIGHWAY_4L_HALF_WIDTH,
  HIGHWAY_4L_SAMPLES,
  HILL_TUNNEL_SAMPLES,
  isNearPoint,
  MOUNTAIN_BRIDGE_SAMPLES,
  MOUNTAIN_OVERLOOK,
  MOUNTAIN_SWITCHBACK_SAMPLES,
  ROAD_HALF_WIDTH,
  TUNNEL_Z,
  WATER_LEVEL,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { createMountainLandmarks } from './landmarks';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Builds a wooden truss bridge along the elevated bridge segments of a spline. */
function addWoodenTrussBridge(
  group: THREE.Group,
  samples: readonly RoadSample[],
  halfWidth: number,
  wallColliders: WallCollider[],
): void {
  const bridgeSamples = samples.filter((s) => s.isBridge);
  if (bridgeSamples.length < 2) return;

  const timberDarkMat = new THREE.MeshStandardMaterial({
    color: '#634328',
    roughness: 0.92,
    flatShading: true,
  });
  const timberLightMat = new THREE.MeshStandardMaterial({
    color: '#8a5d38',
    roughness: 0.88,
    flatShading: true,
  });

  const deckGeos: THREE.BufferGeometry[] = [];
  const trussGeos: THREE.BufferGeometry[] = [];
  const sideOffset = halfWidth + 0.35;
  const trussHeight = 3.15;
  const up = new THREE.Vector3(0, 1, 0);

  const pushBeam = (
    target: THREE.BufferGeometry[],
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    w: number,
    h: number,
  ) => {
    const start = new THREE.Vector3(ax, ay, az);
    const end = new THREE.Vector3(bx, by, bz);
    const dir = end.clone().sub(start);
    const len = dir.length();
    if (len < 0.05) return;
    const mid = start.clone().add(end).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
    const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
    pushTransformedGeometry(target, new THREE.BoxGeometry(w, len + 0.06, h), mat);
  };

  for (let i = 0; i < bridgeSamples.length - 1; i++) {
    const a = bridgeSamples[i];
    const b = bridgeSamples[i + 1];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const hLen = Math.hypot(dx, dz) || 1;
    const len3D = Math.hypot(hLen, dy);
    const yaw = Math.atan2(dx, dz);
    const pitch = -Math.atan2(dy, hLen);

    // Timber underside deck & crossbeams
    pushTransformedGeometry(
      deckGeos,
      new THREE.BoxGeometry(halfWidth * 2 + 1.1, 0.56, len3D + 0.14),
      new THREE.Matrix4()
        .makeTranslation((a.x + b.x) * 0.5, (a.y + b.y) * 0.5 - 0.3, (a.z + b.z) * 0.5)
        .multiply(new THREE.Matrix4().makeRotationY(yaw))
        .multiply(new THREE.Matrix4().makeRotationX(pitch)),
    );

    // Left & right top/bottom chords + diagonal Warren braces + wall colliders
    for (const side of [-1, 1] as const) {
      const ax = a.x + -a.tz * side * sideOffset;
      const az = a.z + a.tx * side * sideOffset;
      const bx = b.x + -b.tz * side * sideOffset;
      const bz = b.z + b.tx * side * sideOffset;
      pushBeam(trussGeos, ax, a.y + 0.18, az, bx, b.y + 0.18, bz, 0.24, 0.24);
      pushBeam(trussGeos, ax, a.y + trussHeight, az, bx, b.y + trussHeight, bz, 0.26, 0.26);
      wallColliders.push({
        ax,
        ay: a.y,
        az,
        bx,
        by: b.y,
        bz,
        halfThickness: 0.22,
        minYOffset: -0.4,
        maxYOffset: trussHeight + 0.3,
      });
    }
  }

  // Vertical posts, diagonal cross-braces, and timber support bents every ~6m
  let distAccum = 0;
  let prevPost = bridgeSamples[0];
  const placeBentAt = (s: RoadSample, isEnd: boolean) => {
    for (const side of [-1, 1] as const) {
      const px = s.x + -s.tz * side * sideOffset;
      const pz = s.z + s.tx * side * sideOffset;
      pushBeam(trussGeos, px, s.y + 0.08, pz, px, s.y + trussHeight + 0.1, pz, 0.24, 0.24);
      const groundY = getTerrainHeight(px, pz);
      if (s.y - groundY > 1.2) {
        const legX = s.x + -s.tz * side * (halfWidth - 0.55);
        const legZ = s.z + s.tx * side * (halfWidth - 0.55);
        const legGroundY = getTerrainHeight(legX, legZ);
        pushBeam(deckGeos, legX, legGroundY - 0.5, legZ, legX, s.y - 0.3, legZ, 0.48, 0.48);
      }
      if (prevPost && !isEnd) {
        const qx = prevPost.x + -prevPost.tz * side * sideOffset;
        const qz = prevPost.z + prevPost.tx * side * sideOffset;
        pushBeam(trussGeos, qx, prevPost.y + 0.2, qz, px, s.y + trussHeight - 0.05, pz, 0.18, 0.18);
        pushBeam(trussGeos, qx, prevPost.y + trussHeight - 0.05, qz, px, s.y + 0.2, pz, 0.18, 0.18);
      }
    }
    const lx = s.x + -s.tz * -sideOffset;
    const lz = s.z + s.tx * -sideOffset;
    const rx = s.x + -s.tz * sideOffset;
    const rz = s.z + s.tx * sideOffset;
    pushBeam(trussGeos, lx, s.y + trussHeight, lz, rx, s.y + trussHeight, rz, 0.24, 0.24);
  };

  if (prevPost) placeBentAt(prevPost, true);
  for (let i = 1; i < bridgeSamples.length; i++) {
    const curr = bridgeSamples[i];
    const prev = bridgeSamples[i - 1];
    if (!curr || !prev) continue;
    distAccum += Math.hypot(curr.x - prev.x, curr.z - prev.z);
    if (distAccum >= 6.0 || i === bridgeSamples.length - 1) {
      distAccum = 0;
      placeBentAt(curr, false);
      prevPost = curr;
    }
  }

  // Timber wheel-guard curbs & masonry end abutments anchoring both bridge entrances cleanly into the gorge banks
  const curbYOffset = 0.11;
  for (let i = 0; i < bridgeSamples.length - 1; i++) {
    const a = bridgeSamples[i];
    const b = bridgeSamples[i + 1];
    if (!a || !b) continue;
    for (const side of [-1, 1] as const) {
      const ax = a.x + -a.tz * side * (halfWidth - 0.02);
      const az = a.z + a.tx * side * (halfWidth - 0.02);
      const bx = b.x + -b.tz * side * (halfWidth - 0.02);
      const bz = b.z + b.tx * side * (halfWidth - 0.02);
      pushBeam(deckGeos, ax, a.y + curbYOffset, az, bx, b.y + curbYOffset, bz, 0.28, 0.18);
    }
  }

  const abutmentMat = new THREE.MeshStandardMaterial({
    color: '#888e94',
    roughness: 0.92,
    flatShading: true,
  });
  const abutmentGeos: THREE.BufferGeometry[] = [];
  for (const endSample of [bridgeSamples[0], bridgeSamples[bridgeSamples.length - 1]]) {
    if (!endSample) continue;
    const yaw = Math.atan2(endSample.tx, endSample.tz);
    for (const side of [-1, 1] as const) {
      const wx = endSample.x + -endSample.tz * side * (halfWidth + 0.55);
      const wz = endSample.z + endSample.tx * side * (halfWidth + 0.55);
      const groundY = getTerrainHeight(wx, wz) - 1.5;
      const wallH = Math.max(2.6, endSample.y + 0.55 - groundY);
      pushTransformedGeometry(
        abutmentGeos,
        new THREE.BoxGeometry(0.95, wallH, 2.6),
        new THREE.Matrix4()
          .makeTranslation(wx, groundY + wallH * 0.5, wz)
          .multiply(new THREE.Matrix4().makeRotationY(yaw)),
      );
    }
    const sillGround = getTerrainHeight(endSample.x, endSample.z) - 2.0;
    const sillH = Math.max(2.0, endSample.y - 0.25 - sillGround);
    pushTransformedGeometry(
      abutmentGeos,
      new THREE.BoxGeometry(halfWidth * 2 + 1.4, sillH, 1.8),
      new THREE.Matrix4()
        .makeTranslation(endSample.x, sillGround + sillH * 0.5, endSample.z)
        .multiply(new THREE.Matrix4().makeRotationY(yaw)),
    );
  }

  addMergedMesh(group, deckGeos, timberDarkMat, true, true);
  addMergedMesh(group, trussGeos, timberLightMat, true, true);
  addMergedMesh(group, abutmentGeos, abutmentMat, true, true);
}

export const mountainRegion: RegionDefinition = {
  id: 'mountains',
  name: 'Alpine Switchbacks',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'MountainRegion';
    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    const roadMat = new THREE.MeshStandardMaterial({
      color: '#767d85',
      roughness: 0.9,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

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

    const whiteLineMat = new THREE.MeshStandardMaterial({
      color: '#f4f6f8',
      roughness: 0.72,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const yellowLineMat = new THREE.MeshStandardMaterial({
      color: '#f5d142',
      roughness: 0.72,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const railMat = new THREE.MeshStandardMaterial({
      color: '#cfd6de',
      roughness: 0.55,
      metalness: 0.35,
      flatShading: true,
    });

    const roadGeos: THREE.BufferGeometry[] = [];
    const curbGeos: THREE.BufferGeometry[] = [];
    const slabGeos: THREE.BufferGeometry[] = [];
    const railGeos: THREE.BufferGeometry[] = [];
    const dashMatrices: THREE.Matrix4[] = [];
    const whiteDashMatrices: THREE.Matrix4[] = [];
    const postMatrices: THREE.Matrix4[] = [];

    // Switchbacks roadbed, curbs (curving continuously from the East tunnel portal), dashes, and cliffside guardrails
    roadGeos.push(
      createRibbonGeometry(
        MOUNTAIN_SWITCHBACK_SAMPLES,
        false,
        -ROAD_HALF_WIDTH,
        ROAD_HALF_WIDTH,
        0.025,
      ),
    );
    curbGeos.push(
      createCurbGeometry(MOUNTAIN_SWITCHBACK_SAMPLES, false, ROAD_HALF_WIDTH, 1, 0.01),
      createCurbGeometry(MOUNTAIN_SWITCHBACK_SAMPLES, false, ROAD_HALF_WIDTH, -1, 0.01),
    );
    collectDashedLineMatrices(dashMatrices, MOUNTAIN_SWITCHBACK_SAMPLES, false);

    for (const side of [-1, 1] as const) {
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        MOUNTAIN_SWITCHBACK_SAMPLES,
        false,
        side * (ROAD_HALF_WIDTH + 0.25),
        (a, b) => a.y > 2.8 && b.y > 2.8 && a.y < 16.0,
        wallColliders,
      );
    }

    // North Expressway 4-Lane Continuation → Colossal Northern Hill → 4-Lane Wooden Truss Bridge → Canyon Mesa Taper
    const colossalHillSamples = COLOSSAL_HILL_ROAD_SAMPLES;
    const colossalGeo = createRibbonGeometry(
      colossalHillSamples,
      false,
      (s) => -getColossalHillHalfWidth(s.x),
      (s) => getColossalHillHalfWidth(s.x),
      0.032,
      6,
    );
    const cPos = colossalGeo.attributes.position;
    if (cPos) {
      const highwayAsphalt = new THREE.Color('#5a616a');
      const hillAsphalt = new THREE.Color('#6a727b');
      const woodDeckColor = new THREE.Color('#6f5034');
      const canyonAsphalt = new THREE.Color('#767d85');
      const vColor = new THREE.Color();
      const colors = new Float32Array(cPos.count * 3);
      for (let i = 0; i < cPos.count; i++) {
        const vx = cPos.getX(i);
        const vz = cPos.getZ(i);
        const seamBlend = smoothstep(-252, -295, vz);
        const bridgeBlend = smoothstep(-143.2, -145.0, vx) * (1 - smoothstep(-183.0, -184.8, vx));
        const canyonBlend = 1 - smoothstep(-286, -210, vx);
        vColor
          .copy(highwayAsphalt)
          .lerp(hillAsphalt, seamBlend)
          .lerp(canyonAsphalt, canyonBlend)
          .lerp(woodDeckColor, bridgeBlend);
        colors[i * 3] = vColor.r;
        colors[i * 3 + 1] = vColor.g;
        colors[i * 3 + 2] = vColor.b;
      }
      colossalGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    const colossalRoadMesh = new THREE.Mesh(
      colossalGeo,
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.9,
        metalness: 0.03,
        flatShading: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    colossalRoadMesh.receiveShadow = true;
    group.add(colossalRoadMesh);

    const skipColossalCurb = (a: RoadSample, b: RoadSample): boolean => a.isBridge || b.isBridge;
    const skipColossal4LStripe = (a: RoadSample, b: RoadSample): boolean =>
      a.isBridge || b.isBridge || a.x < -232 || b.x < -232;
    curbGeos.push(
      createCurbGeometry(
        colossalHillSamples,
        false,
        (s) => getColossalHillHalfWidth(s.x),
        1,
        0.01,
        skipColossalCurb,
      ),
      createCurbGeometry(
        colossalHillSamples,
        false,
        (s) => getColossalHillHalfWidth(s.x),
        -1,
        0.01,
        skipColossalCurb,
      ),
    );
    addMergedMesh(
      group,
      [
        createSolidStripeGeometry(
          colossalHillSamples,
          false,
          (s) => -(getColossalHillHalfWidth(s.x) - 0.65),
          0.14,
          0.046,
          skipColossal4LStripe,
        ),
        createSolidStripeGeometry(
          colossalHillSamples,
          false,
          (s) => getColossalHillHalfWidth(s.x) - 0.65,
          0.14,
          0.046,
          skipColossal4LStripe,
        ),
      ],
      whiteLineMat,
      false,
    );
    addMergedMesh(
      group,
      [
        createSolidStripeGeometry(
          colossalHillSamples,
          false,
          -0.56,
          0.11,
          0.047,
          skipColossal4LStripe,
        ),
        createSolidStripeGeometry(
          colossalHillSamples,
          false,
          0.56,
          0.11,
          0.047,
          skipColossal4LStripe,
        ),
      ],
      yellowLineMat,
      false,
    );
    for (const laneOffset of [-3.95, 3.95]) {
      collectDashedLineMatrices(whiteDashMatrices, colossalHillSamples, false, {
        lateralOffset: laneOffset,
        spacing: 5.2,
        yOffset: 0.048,
        skipSample: (mx) => mx < -228,
      });
    }
    collectDashedLineMatrices(dashMatrices, colossalHillSamples, false, {
      skipSample: (mx, _mz, a, b) => !(a.isBridge && b.isBridge) && mx >= -232,
    });
    for (const side of [-1, 1] as const) {
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        colossalHillSamples,
        false,
        (s) => side * (getColossalHillHalfWidth(s.x) + 0.25),
        (a, b) =>
          !(a.isBridge && b.isBridge) &&
          ((a.x > -146.5 && b.x > -146.5 && a.y > 2.2 && b.y > 2.2) ||
            (a.x < -181.5 && b.x < -181.5 && a.z <= -324 && b.z <= -324)),
        wallColliders,
      );
    }
    addWoodenTrussBridge(group, colossalHillSamples, COLOSSAL_HILL_HALF_WIDTH, wallColliders);

    // Elevated Mountain Overpass Bridge curving smoothly down directly onto the 4-Lane Expressway
    const mountainBridgeTrimmed = trimBranchSamples(
      MOUNTAIN_BRIDGE_SAMPLES,
      ROAD_HALF_WIDTH,
      undefined,
      HIGHWAY_4L_SAMPLES,
      0.25,
    );
    const mountainBridgeGeo = conformBranchRibbonToParents(
      createRibbonGeometry(mountainBridgeTrimmed, false, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.026, 4),
      [
        {
          samples: HIGHWAY_4L_SAMPLES,
          closed: false,
          halfWidth: HIGHWAY_4L_HALF_WIDTH,
          yOffset: 0.032,
        },
      ],
      2.6,
    );
    const mbPos = mountainBridgeGeo.attributes.position;
    if (mbPos) {
      const expresswayColor = new THREE.Color('#5a616a');
      const mountainColor = new THREE.Color('#767d85');
      const vColor = new THREE.Color();
      const colors = new Float32Array(mbPos.count * 3);
      for (let i = 0; i < mbPos.count; i++) {
        const blend = 1 - smoothstep(-118, -94, mbPos.getZ(i));
        vColor.copy(expresswayColor).lerp(mountainColor, blend);
        colors[i * 3] = vColor.r;
        colors[i * 3 + 1] = vColor.g;
        colors[i * 3 + 2] = vColor.b;
      }
      mountainBridgeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    const mountainBridgeMesh = new THREE.Mesh(
      mountainBridgeGeo,
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.9,
        metalness: 0.04,
        flatShading: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    mountainBridgeMesh.receiveShadow = true;
    group.add(mountainBridgeMesh);
    for (const side of [-1, 1] as const) {
      curbGeos.push(
        createCurbGeometry(
          mountainBridgeTrimmed,
          false,
          ROAD_HALF_WIDTH,
          side,
          0.01,
          undefined,
          undefined,
          (a, b) =>
            clipCurbOutsideRoad(
              a,
              b,
              side,
              ROAD_HALF_WIDTH,
              HIGHWAY_4L_SAMPLES,
              HIGHWAY_4L_HALF_WIDTH,
            ),
        ),
      );
    }
    collectDashedLineMatrices(dashMatrices, mountainBridgeTrimmed, false, {
      skipSample: (mx, mz, a, b) =>
        !a.isBridge &&
        !b.isBridge &&
        minDistSqToSamples(HIGHWAY_4L_SAMPLES, mx, mz) < (HIGHWAY_4L_HALF_WIDTH + 0.8) ** 2,
    });
    addSplineBridgeSupports(
      MOUNTAIN_BRIDGE_SAMPLES,
      false,
      ROAD_HALF_WIDTH,
      slabGeos,
      slabGeos,
      (sample) => {
        if (MOUNTAIN_SWITCHBACK_SAMPLES.some((sw) => isNearPoint(sample.x, sample.z, sw.x, sw.z, 8.8))) {
          return true;
        }
        const nx = -sample.tz;
        const nz = sample.tx;
        const pierOffset = ROAD_HALF_WIDTH * 0.62;
        const minClearSq = (HIGHWAY_4L_HALF_WIDTH + 2.2) ** 2;
        return (
          minDistSqToSamples(HIGHWAY_4L_SAMPLES, sample.x, sample.z) <
            (HIGHWAY_4L_HALF_WIDTH + 4.8) ** 2 ||
          minDistSqToSamples(
            HIGHWAY_4L_SAMPLES,
            sample.x + nx * pierOffset,
            sample.z + nz * pierOffset,
          ) < minClearSq ||
          minDistSqToSamples(
            HIGHWAY_4L_SAMPLES,
            sample.x - nx * pierOffset,
            sample.z - nz * pierOffset,
          ) < minClearSq
        );
      },
      colliders,
    );
    for (const side of [-1, 1] as const) {
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        MOUNTAIN_BRIDGE_SAMPLES,
        false,
        side * (ROAD_HALF_WIDTH + 0.25),
        (a, b) => a.isBridge && b.isBridge,
        wallColliders,
      );
    }

    // Interior tunnel roadbed (curbs & dashes clipped cleanly)
    const tunnelParts: {
      samples: readonly RoadSample[];
      yOffset: number;
    }[] = [{ samples: HILL_TUNNEL_SAMPLES, yOffset: 0.028 }];
    for (const part of tunnelParts) {
      roadGeos.push(
        createRibbonGeometry(part.samples, false, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, part.yOffset),
      );
      curbGeos.push(
        createCurbGeometry(part.samples, false, ROAD_HALF_WIDTH, -1, 0.01),
        createCurbGeometry(part.samples, false, ROAD_HALF_WIDTH, 1, 0.01),
      );
      collectDashedLineMatrices(dashMatrices, part.samples, false);
    }

    addMergedMesh(group, roadGeos, roadMat, false);
    addMergedMesh(group, curbGeos, curbMat, false);
    addMergedMesh(group, slabGeos, curbMat, true, true);
    addMergedMesh(group, railGeos, railMat, true);

    const dashes = buildInstancedDashes(dashMatrices, dashMat);
    if (dashes) group.add(dashes);

    const whiteDashes = buildInstancedDashes(whiteDashMatrices, whiteLineMat, 2.2, 0.22);
    if (whiteDashes) group.add(whiteDashes);

    if (postMatrices.length > 0) {
      const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.68, 6);
      const posts = buildInstancedMesh(postGeo, railMat, postMatrices);
      if (posts) group.add(posts);
    }

    // Alpine pines and boulders along the mountain ridges
    const rand = createSeededRandom(6633);
    const pinePlacements: PropPlacement[] = [];
    let attempts = 0;

    while (pinePlacements.length < 130 && attempts < 2600) {
      attempts++;
      const x = -125 + rand() * 255;
      const z = -420 + rand() * 258;

      // Keep tunnel portals and bore crest uncluttered near the entrance mouths
      if (Math.abs(z - TUNNEL_Z) < 11 && Math.abs(x) < 32) continue;
      if (isNearPoint(x, z, MOUNTAIN_OVERLOOK.x, MOUNTAIN_OVERLOOK.z, 7)) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 4.2) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.6 || y > 27) continue;

      let tooClose = false;
      for (const p of pinePlacements) {
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < 26) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      pinePlacements.push({
        x,
        y,
        z,
        scale: 0.85 + rand() * 0.55,
        yaw: rand() * Math.PI * 2,
      });
    }

    colliders.push(
      ...buildPineTrees(
        group,
        pinePlacements,
        {
          palette: [
            new THREE.Color('#2a6338'),
            new THREE.Color('#357343'),
            new THREE.Color('#235430'),
          ],
        },
        rand,
      ),
    );

    const rockPlacements: RockPlacement[] = [];
    for (let i = 0; i < 46; i++) {
      const x = -28 + rand() * 155;
      const z = -304 + rand() * 140;
      if (Math.abs(z - TUNNEL_Z) < 9 && Math.abs(x) < 30) continue;
      if (isNearPoint(x, z, MOUNTAIN_OVERLOOK.x, MOUNTAIN_OVERLOOK.z, 6)) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 3.2) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.3) continue;

      rockPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 0.7 + rand() * 1.1,
        sy: 0.5 + rand() * 0.8,
        sz: 0.7 + rand() * 1.1,
        rx: rand() * Math.PI,
        yaw: rand() * Math.PI,
        rz: rand() * Math.PI,
      });
    }

    colliders.push(
      ...buildRocks(
        group,
        rockPlacements,
        [new THREE.Color('#7a8086'), new THREE.Color('#686e75'), new THREE.Color('#8e949b')],
        rand,
      ),
    );

    scene.add(group);

    // Landmarks (Hill Tunnel + Mountain Overlook)
    const landmarks = createMountainLandmarks(scene);
    colliders.push(...landmarks.colliders);
    wallColliders.push(...landmarks.wallColliders);

    return {
      colliders,
      wallColliders,
      update(_elapsed, carX, carZ) {
        landmarks.update(carX, carZ);
      },
    };
  },
};
