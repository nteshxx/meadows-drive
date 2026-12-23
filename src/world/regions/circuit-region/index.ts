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
  collectDashedLineMatrices,
  conformBranchRibbonToParents,
  createCurbGeometry,
  createRibbonGeometry,
  createSolidStripeGeometry,
  isCurbInsideRoad,
  minDistSqToSamples,
} from '../../shared/roadBuilder';
import {
  CIRCUIT_CONNECTOR_SAMPLES,
  CIRCUIT_HALF_WIDTH,
  CIRCUIT_LOOP_SAMPLES,
  CIRCUIT_PADDOCK_PASS_SAMPLES,
  CIRCUIT_PIT_HALF_WIDTH,
  CIRCUIT_PIT_SAMPLES,
  createSeededRandom,
  getCircuitGravelBlend,
  getRoadProximity,
  getTerrainHeight,
  HIGHWAY_HALF_WIDTH,
  HIGHWAY_RING_SAMPLES,
  ROAD_HALF_WIDTH,
  WATER_LEVEL,
  WINDMILL_POS,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { createCircuitLandmarks } from './landmarks';

/** Builds alternating red and white FIA apex kerbs along curved track sections. */
function buildApexKerbs(group: THREE.Group, samples: readonly RoadSample[]): void {
  const redGeos: THREE.BufferGeometry[] = [];
  const whiteGeos: THREE.BufferGeometry[] = [];
  const n = samples.length;
  const kerbWidth = 0.85;
  const dummyMat = new THREE.Matrix4();

  for (let i = 0; i < n; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % n];
    if (!a || !b) continue;

    // Cross product of consecutive tangents reveals turn sharpness and inside side
    const cross = a.tx * b.tz - a.tz * b.tx;
    if (Math.abs(cross) < 0.011) continue;

    const side = cross > 0 ? 1 : -1;
    const nx = -a.tz;
    const nz = a.tx;
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    const mx = (a.x + b.x) * 0.5 + nx * side * (CIRCUIT_HALF_WIDTH + kerbWidth * 0.45);
    const mz = (a.z + b.z) * 0.5 + nz * side * (CIRCUIT_HALF_WIDTH + kerbWidth * 0.45);
    const my = (a.y + b.y) * 0.5 + 0.032;
    const yaw = Math.atan2(a.tx, a.tz);

    dummyMat.makeRotationY(yaw);
    dummyMat.setPosition(mx, my, mz);
    const target = Math.floor(i / 2) % 2 === 0 ? redGeos : whiteGeos;
    pushTransformedGeometry(
      target,
      new THREE.BoxGeometry(kerbWidth, 0.06, segLen * 1.08),
      dummyMat,
    );
  }

  addMergedMesh(
    group,
    redGeos,
    new THREE.MeshStandardMaterial({
      color: '#d93829',
      roughness: 0.78,
      flatShading: true,
    }),
    false,
  );
  addMergedMesh(
    group,
    whiteGeos,
    new THREE.MeshStandardMaterial({
      color: '#f4f5f7',
      roughness: 0.78,
      flatShading: true,
    }),
    false,
  );
}

export const circuitRegion: RegionDefinition = {
  id: 'circuit',
  name: 'Skyline Circuit',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'SkylineCircuitRegion';
    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    const trackMat = new THREE.MeshStandardMaterial({
      color: '#3c424a',
      roughness: 0.84,
      metalness: 0.05,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1.5,
      polygonOffsetUnits: -1.5,
    });
    const pitMat = new THREE.MeshStandardMaterial({
      color: '#48505a',
      roughness: 0.86,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1.1,
      polygonOffsetUnits: -1.1,
    });
    const roadMat = new THREE.MeshStandardMaterial({
      color: '#7f868e',
      roughness: 0.9,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -0.8,
      polygonOffsetUnits: -0.8,
    });
    const curbMat = new THREE.MeshStandardMaterial({
      color: '#cfd6de',
      roughness: 0.86,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -0.4,
      polygonOffsetUnits: -0.4,
    });
    const whiteLineMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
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
    const slabMat = new THREE.MeshStandardMaterial({
      color: '#8f979e',
      roughness: 0.88,
      metalness: 0.06,
      flatShading: true,
    });

    // ---- Main Race Track Loop + White Track Boundary Stripes ----
    const trackMesh = new THREE.Mesh(
      createRibbonGeometry(
        CIRCUIT_LOOP_SAMPLES,
        true,
        -CIRCUIT_HALF_WIDTH,
        CIRCUIT_HALF_WIDTH,
        0.028,
        3,
      ),
      trackMat,
    );
    trackMesh.receiveShadow = true;
    group.add(trackMesh);

    const trackLines: THREE.BufferGeometry[] = [
      createSolidStripeGeometry(
        CIRCUIT_LOOP_SAMPLES,
        true,
        -(CIRCUIT_HALF_WIDTH - 0.3),
        0.22,
        0.045,
      ),
      createSolidStripeGeometry(CIRCUIT_LOOP_SAMPLES, true, CIRCUIT_HALF_WIDTH - 0.3, 0.22, 0.045),
    ];
    addMergedMesh(group, trackLines, whiteLineMat, false);

    buildApexKerbs(group, CIRCUIT_LOOP_SAMPLES);

    // ---- Parallel Pit Lane (south/outside of Main Straight) ----
    const pitGeo = conformBranchRibbonToParents(
      createRibbonGeometry(
        CIRCUIT_PIT_SAMPLES,
        false,
        -CIRCUIT_PIT_HALF_WIDTH,
        CIRCUIT_PIT_HALF_WIDTH,
        0.02,
        2,
      ),
      [
        {
          samples: CIRCUIT_LOOP_SAMPLES,
          closed: true,
          halfWidth: CIRCUIT_HALF_WIDTH,
          yOffset: 0.028,
        },
      ],
      2.8,
    );
    const pitMesh = new THREE.Mesh(pitGeo, pitMat);
    pitMesh.receiveShadow = true;
    group.add(pitMesh);

    // ---- Highway Connector & Underpass Paddock Pass Road (both connect to Start Straight) ----
    // Contiguous slice along T8 -> Start Straight -> T1 so branching never affects the z=-252 underpass
    const startStraightSpan = [
      ...CIRCUIT_LOOP_SAMPLES.slice(-22),
      ...CIRCUIT_LOOP_SAMPLES.slice(0, 55),
    ];
    const connParents = [
      {
        samples: HIGHWAY_RING_SAMPLES,
        closed: true,
        halfWidth: HIGHWAY_HALF_WIDTH,
        yOffset: 0.024,
      },
      {
        samples: startStraightSpan,
        closed: false,
        halfWidth: CIRCUIT_HALF_WIDTH,
        yOffset: 0.028,
      },
    ];
    const passParents = [
      {
        samples: CIRCUIT_CONNECTOR_SAMPLES,
        closed: false,
        halfWidth: ROAD_HALF_WIDTH,
        yOffset: 0.02,
      },
      {
        samples: startStraightSpan,
        closed: false,
        halfWidth: CIRCUIT_HALF_WIDTH,
        yOffset: 0.028,
      },
    ];
    const roadGeos: THREE.BufferGeometry[] = [
      conformBranchRibbonToParents(
        createRibbonGeometry(
          CIRCUIT_CONNECTOR_SAMPLES,
          false,
          -ROAD_HALF_WIDTH,
          ROAD_HALF_WIDTH,
          0.02,
          2,
        ),
        connParents,
        2.8,
      ),
      conformBranchRibbonToParents(
        createRibbonGeometry(
          CIRCUIT_PADDOCK_PASS_SAMPLES,
          false,
          -ROAD_HALF_WIDTH,
          ROAD_HALF_WIDTH,
          0.02,
          2,
        ),
        passParents,
        2.8,
      ),
    ];
    addMergedMesh(group, roadGeos, roadMat, false);

    const curbGeos: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1] as const) {
      curbGeos.push(
        createCurbGeometry(
          CIRCUIT_CONNECTOR_SAMPLES,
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
              HIGHWAY_RING_SAMPLES,
              HIGHWAY_HALF_WIDTH,
            ) ||
            isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, startStraightSpan, CIRCUIT_HALF_WIDTH) ||
            isCurbInsideRoad(
              a,
              b,
              side,
              ROAD_HALF_WIDTH,
              CIRCUIT_PIT_SAMPLES,
              CIRCUIT_PIT_HALF_WIDTH,
            ),
        ),
        createCurbGeometry(
          CIRCUIT_PADDOCK_PASS_SAMPLES,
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
              CIRCUIT_CONNECTOR_SAMPLES,
              ROAD_HALF_WIDTH,
            ) ||
            isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, startStraightSpan, CIRCUIT_HALF_WIDTH),
        ),
      );
    }
    addMergedMesh(group, curbGeos, curbMat, false);

    const trackSkipDistSq = (CIRCUIT_HALF_WIDTH + 0.6) ** 2;
    const hwySkipDistSq = (HIGHWAY_HALF_WIDTH + 0.6) ** 2;
    const dashMatrices: THREE.Matrix4[] = [];
    collectDashedLineMatrices(dashMatrices, CIRCUIT_CONNECTOR_SAMPLES, false, {
      skipSample: (mx, mz) =>
        minDistSqToSamples(startStraightSpan, mx, mz) < trackSkipDistSq ||
        minDistSqToSamples(HIGHWAY_RING_SAMPLES, mx, mz) < hwySkipDistSq,
    });
    collectDashedLineMatrices(dashMatrices, CIRCUIT_PADDOCK_PASS_SAMPLES, false, {
      skipSample: (mx, mz) =>
        minDistSqToSamples(startStraightSpan, mx, mz) < trackSkipDistSq ||
        minDistSqToSamples(CIRCUIT_CONNECTOR_SAMPLES, mx, mz) < (ROAD_HALF_WIDTH + 0.5) ** 2,
    });
    const dashMesh = buildInstancedDashes(dashMatrices, yellowLineMat);
    if (dashMesh) group.add(dashMesh);

    // ---- Overpass Bridge Supports, Slab & Perimeter Guardrails ----
    const slabGeos: THREE.BufferGeometry[] = [];
    const pierGeos: THREE.BufferGeometry[] = [];
    const railGeos: THREE.BufferGeometry[] = [];
    const postMatrices: THREE.Matrix4[] = [];

    addSplineBridgeSupports(
      CIRCUIT_LOOP_SAMPLES,
      true,
      CIRCUIT_HALF_WIDTH,
      slabGeos,
      pierGeos,
      (a) => Math.abs(a.z - -252) < 10.5,
      colliders,
    );

    // Bridge parapet guardrails on both sides of the underpass overpass span only
    for (const side of [-1, 1] as const) {
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        CIRCUIT_LOOP_SAMPLES,
        true,
        side * (CIRCUIT_HALF_WIDTH + 0.25),
        (a, b) => a.isBridge && b.isBridge,
        wallColliders,
      );
    }

    addMergedMesh(group, slabGeos, slabMat, true);
    addMergedMesh(group, pierGeos, slabMat, true);
    addMergedMesh(group, railGeos, railMat, true);
    const postMesh = buildInstancedMesh(
      new THREE.BoxGeometry(0.12, 0.72, 0.12),
      railMat,
      postMatrices,
    );
    if (postMesh) group.add(postMesh);

    // ---- Trackside Landmarks (Start Gantry, Pit Garages, Grandstands, Tire Barriers, Floodlights) ----
    const landmarks = createCircuitLandmarks(scene);
    colliders.push(...landmarks.colliders);
    wallColliders.push(...landmarks.wallColliders);

    // ---- Scenic Outer Pine Trees & Rocks (cleanly outside track, gravel traps & paddock) ----
    const rand = createSeededRandom(8842);
    const pinePlacements: PropPlacement[] = [];
    let attempts = 0;
    while (pinePlacements.length < 48 && attempts < 1200) {
      attempts++;
      const x = 148 + rand() * 235;
      const z = -345 + rand() * 245;
      if (Math.hypot(x, z) > 418) continue;
      if (Math.hypot(x - WINDMILL_POS.x, z - WINDMILL_POS.z) < 26) continue;
      if (x > 180 && x < 318 && z > -138 && z < -80) continue;
      if (getCircuitGravelBlend(x, z) > 0.05) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 8.5) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.5) continue;

      let overlaps = false;
      for (const c of colliders) {
        if ((c.x - x) ** 2 + (c.z - z) ** 2 < (c.radius + 3.5) ** 2) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      pinePlacements.push({
        x,
        y,
        z,
        scale: 0.85 + rand() * 0.5,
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
    for (let i = 0; i < 20; i++) {
      const x = 154 + rand() * 225;
      const z = -340 + rand() * 235;
      if (Math.hypot(x, z) > 415) continue;
      if (x > 182 && x < 316 && z > -136 && z < -80) continue;
      if (getCircuitGravelBlend(x, z) > 0.05) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 6.5) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.3) continue;
      rockPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 0.6 + rand() * 0.9,
        sy: 0.4 + rand() * 0.6,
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
        [new THREE.Color('#7a8086'), new THREE.Color('#686e75')],
        rand,
      ),
    );

    scene.add(group);
    return {
      colliders,
      wallColliders,
      update(_elapsed, carX, carZ, _reducedMotion, nightStrength = 0) {
        landmarks.update(carX, carZ, nightStrength);
      },
    };
  },
};
