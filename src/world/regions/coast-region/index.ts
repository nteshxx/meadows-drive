import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import {
  buildDriftwoodLogs,
  buildInstancedMesh,
  buildPalmTrees,
  buildRocks,
  type PropPlacement,
  type RockPlacement,
} from '../../shared/foliageFactory';
import { addMergedMesh } from '../../shared/geometryMerge';
import {
  addGuardrailAlongSamples,
  addSplineBridgeSupports,
  type BranchParentSpec,
  buildInstancedDashes,
  clipCurbOutsideRoad,
  collectDashedLineMatrices,
  conformBranchRibbonToParents,
  createCurbGeometry,
  createRibbonGeometry,
  minDistSqToSamples,
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  COASTAL_LOOP_SAMPLES,
  COASTAL_ROUNDABOUT,
  COASTAL_ROUNDABOUT_SAMPLES,
  createSeededRandom,
  CURB_WIDTH,
  DESERT_ROUNDABOUT,
  DESERT_ROUNDABOUT_SAMPLES,
  getRoadProximity,
  getTerrainHeight,
  isNearPoint,
  LIGHTHOUSE_HEADLAND,
  ROAD_HALF_WIDTH,
  SEA_BRIDGE_SAMPLES,
  WATER_LEVEL,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { buildCoastalRoundabout } from './coastalRoundabout';
import { createCoastLandmarks } from './landmarks';
import { buildTurtleIsland } from './turtleIsland';

export const coastRegion: RegionDefinition = {
  id: 'coast',
  name: 'Coastal Loop',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'CoastRegion';
    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    const roadMat = new THREE.MeshStandardMaterial({
      color: '#82878d',
      roughness: 0.9,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const curbMat = new THREE.MeshStandardMaterial({
      color: '#d4cab5',
      roughness: 0.88,
      metalness: 0.02,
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
    const postMatrices: THREE.Matrix4[] = [];

    const coastalTrimmed = trimBranchSamples(
      COASTAL_LOOP_SAMPLES,
      ROAD_HALF_WIDTH,
      undefined,
      COASTAL_ROUNDABOUT_SAMPLES,
    );
    const coastalGeo = createRibbonGeometry(
      coastalTrimmed,
      false,
      -ROAD_HALF_WIDTH,
      ROAD_HALF_WIDTH,
      0.03,
      6,
    );
    conformBranchRibbonToParents(
      coastalGeo,
      [
        {
          samples: COASTAL_ROUNDABOUT_SAMPLES,
          closed: true,
          halfWidth: 4.8,
          yOffset: 0.032,
        },
      ] satisfies BranchParentSpec[],
      2.6,
    );
    roadGeos.push(coastalGeo);

    const roundaboutDashSkipSq = (COASTAL_ROUNDABOUT.halfWidth + 4.4) ** 2;

    const clipCoastLoopRoundabout =
      (side: -1 | 1) =>
      (a: RoadSample, b: RoadSample): [RoadSample, RoadSample] | null =>
        clipCurbOutsideRoad(
          a,
          b,
          side,
          ROAD_HALF_WIDTH,
          COASTAL_ROUNDABOUT_SAMPLES,
          COASTAL_ROUNDABOUT.halfWidth + CURB_WIDTH,
          true,
        );

    curbGeos.push(
      createCurbGeometry(
        coastalTrimmed,
        false,
        ROAD_HALF_WIDTH,
        1,
        0.01,
        undefined,
        undefined,
        clipCoastLoopRoundabout(1),
      ),
      createCurbGeometry(
        coastalTrimmed,
        false,
        ROAD_HALF_WIDTH,
        -1,
        0.01,
        (a, b) => !a.isBridge && !b.isBridge && a.z > 218 && Math.abs(a.x) > 22,
        undefined,
        clipCoastLoopRoundabout(-1),
      ),
    );

    collectDashedLineMatrices(dashMatrices, coastalTrimmed, false, {
      skipSample: (mx, mz) =>
        minDistSqToSamples(COASTAL_ROUNDABOUT_SAMPLES, mx, mz) < roundaboutDashSkipSq,
    });
    addSplineBridgeSupports(
      COASTAL_LOOP_SAMPLES,
      false,
      ROAD_HALF_WIDTH,
      slabGeos,
      slabGeos,
      undefined,
      colliders,
    );

    for (const side of [-1, 1] as const) {
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        COASTAL_LOOP_SAMPLES,
        false,
        side * (ROAD_HALF_WIDTH + 0.25),
        (a, b) => a.isBridge && b.isBridge,
        wallColliders,
      );
    }

    // Scenic Ocean Bridge: Coastal Roundabout → open-bay arc east of Sail Rock → around Turtle Island → Desert Roundabout
    const seaBridgeSamples = trimBranchSamples(
      SEA_BRIDGE_SAMPLES,
      ROAD_HALF_WIDTH,
      COASTAL_ROUNDABOUT_SAMPLES,
      DESERT_ROUNDABOUT_SAMPLES,
    );
    const seaBridgeGeo = createRibbonGeometry(
      seaBridgeSamples,
      false,
      -ROAD_HALF_WIDTH,
      ROAD_HALF_WIDTH,
      0.03,
      6,
    );
    conformBranchRibbonToParents(
      seaBridgeGeo,
      [
        {
          samples: COASTAL_ROUNDABOUT_SAMPLES,
          closed: true,
          halfWidth: 4.8,
          yOffset: 0.032,
        },
        {
          samples: DESERT_ROUNDABOUT_SAMPLES,
          closed: true,
          halfWidth: ROAD_HALF_WIDTH,
          yOffset: 0.032,
        },
      ] satisfies BranchParentSpec[],
      2.6,
    );
    const seaBridgePos = seaBridgeGeo.attributes.position;
    if (seaBridgePos) {
      const coastalColor = new THREE.Color('#82878d');
      const deckColor = new THREE.Color('#7f868d');
      const desertDirt = new THREE.Color('#c9a265');
      const mixed = new THREE.Color();
      const colors = new Float32Array(seaBridgePos.count * 3);
      for (let i = 0; i < seaBridgePos.count; i++) {
        const vx = seaBridgePos.getX(i);
        const vz = seaBridgePos.getZ(i);
        const westBlend = THREE.MathUtils.smoothstep(vz, 234, 260);
        const eastBlend = vx > 165 ? 1 - THREE.MathUtils.smoothstep(vz, 272, 304) : 0;
        mixed.lerpColors(coastalColor, deckColor, westBlend);
        mixed.lerp(desertDirt, eastBlend);
        colors[i * 3] = mixed.r;
        colors[i * 3 + 1] = mixed.g;
        colors[i * 3 + 2] = mixed.b;
      }
      seaBridgeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    const seaBridgeMesh = new THREE.Mesh(
      seaBridgeGeo,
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
    seaBridgeMesh.receiveShadow = true;
    group.add(seaBridgeMesh);

    const seaBridgeEndSq = (DESERT_ROUNDABOUT.halfWidth + 0.8) ** 2;
    for (const side of [-1, 1] as const) {
      curbGeos.push(
        createCurbGeometry(
          seaBridgeSamples,
          false,
          ROAD_HALF_WIDTH,
          side,
          0.01,
          undefined,
          undefined,
          (a, b) => {
            const coastClipped = clipCurbOutsideRoad(
              a,
              b,
              side,
              ROAD_HALF_WIDTH,
              COASTAL_ROUNDABOUT_SAMPLES,
              COASTAL_ROUNDABOUT.halfWidth + CURB_WIDTH,
              true,
            );
            if (!coastClipped) return null;
            return clipCurbOutsideRoad(
              coastClipped[0],
              coastClipped[1],
              side,
              ROAD_HALF_WIDTH,
              DESERT_ROUNDABOUT_SAMPLES,
              DESERT_ROUNDABOUT.halfWidth + CURB_WIDTH,
              true,
            );
          },
        ),
      );
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        seaBridgeSamples,
        false,
        side * (ROAD_HALF_WIDTH + 0.25),
        (a, b) => a.isBridge && b.isBridge,
        wallColliders,
      );
    }

    collectDashedLineMatrices(dashMatrices, seaBridgeSamples, false, {
      skipSample: (mx, mz) =>
        minDistSqToSamples(COASTAL_ROUNDABOUT_SAMPLES, mx, mz) < roundaboutDashSkipSq ||
        minDistSqToSamples(DESERT_ROUNDABOUT_SAMPLES, mx, mz) < seaBridgeEndSq,
    });
    addSplineBridgeSupports(
      seaBridgeSamples,
      false,
      ROAD_HALF_WIDTH,
      slabGeos,
      slabGeos,
      undefined,
      colliders,
    );

    buildCoastalRoundabout(group, colliders, roadMat, curbMat, dashMat, COASTAL_ROUNDABOUT_SAMPLES);

    addMergedMesh(group, roadGeos, roadMat, false);
    addMergedMesh(group, curbGeos, curbMat, false);
    addMergedMesh(group, slabGeos, curbMat, true);
    addMergedMesh(group, railGeos, railMat, true);

    const dashes = buildInstancedDashes(dashMatrices, dashMat);
    if (dashes) group.add(dashes);

    if (postMatrices.length > 0) {
      const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.68, 6);
      const posts = buildInstancedMesh(postGeo, railMat, postMatrices);
      if (posts) group.add(posts);
    }

    // Coastal palms, rocks & driftwood
    const rand = createSeededRandom(8201);
    const palmPlacements: PropPlacement[] = [];
    let attempts = 0;

    while (palmPlacements.length < 44 && attempts < 800) {
      attempts++;
      const x = (rand() - 0.5) * 260;
      const z = 178 + rand() * 68;
      if (isNearPoint(x, z, LIGHTHOUSE_HEADLAND.x, LIGHTHOUSE_HEADLAND.z, 23)) continue;
      if (isNearPoint(x, z, LIGHTHOUSE_HEADLAND.x - 9, LIGHTHOUSE_HEADLAND.z - 14, 12)) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 4.2) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.7 || y > 3.2) continue;

      let tooClose = false;
      for (const p of palmPlacements) {
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < 28) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      palmPlacements.push({
        x,
        y,
        z,
        scale: 0.9 + rand() * 0.45,
        yaw: rand() * Math.PI * 2,
      });
    }

    colliders.push(...buildPalmTrees(group, palmPlacements, rand));

    const rockPlacements: RockPlacement[] = [];
    for (let i = 0; i < 42; i++) {
      const nearHeadland = i < 16;
      const x = nearHeadland ? LIGHTHOUSE_HEADLAND.x + (rand() - 0.5) * 52 : (rand() - 0.5) * 270;
      const z = nearHeadland ? LIGHTHOUSE_HEADLAND.z + (rand() - 0.5) * 44 : 185 + rand() * 64;
      if (isNearPoint(x, z, LIGHTHOUSE_HEADLAND.x, LIGHTHOUSE_HEADLAND.z, 20)) continue;
      if (isNearPoint(x, z, LIGHTHOUSE_HEADLAND.x - 9, LIGHTHOUSE_HEADLAND.z - 14, 8.5)) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 2.8) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL - 0.1) continue;

      rockPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 0.65 + rand() * 0.9,
        sy: 0.45 + rand() * 0.65,
        sz: 0.65 + rand() * 0.9,
        rx: rand() * Math.PI,
        yaw: rand() * Math.PI,
        rz: rand() * Math.PI,
      });
    }

    colliders.push(
      ...buildRocks(
        group,
        rockPlacements,
        [new THREE.Color('#8e897f'), new THREE.Color('#7a756c'), new THREE.Color('#a39c8e')],
        rand,
      ),
    );

    const driftwoodPlacements: PropPlacement[] = [];
    for (let i = 0; i < 18; i++) {
      const x = (rand() - 0.5) * 230;
      const z = 228 + rand() * 24;
      if (isNearPoint(x, z, LIGHTHOUSE_HEADLAND.x, LIGHTHOUSE_HEADLAND.z, 22)) continue;
      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 2.5) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.25 || y > WATER_LEVEL + 1.2) continue;

      driftwoodPlacements.push({
        x,
        y,
        z,
        scale: 0.8 + rand() * 0.5,
        yaw: rand() * Math.PI * 2,
      });
    }
    colliders.push(...buildDriftwoodLogs(group, driftwoodPlacements));

    scene.add(group);

    const landmarks = createCoastLandmarks(scene);
    colliders.push(...landmarks.colliders);
    buildTurtleIsland(group, colliders);

    return {
      colliders,
      wallColliders,
      update(elapsed, _carX, _carZ, reducedMotion) {
        landmarks.update(elapsed, reducedMotion);
      },
    };
  },
};
