import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import {
  buildPineTrees,
  buildRocks,
  type PropPlacement,
  type RockPlacement,
} from '../../shared/foliageFactory';
import { addMergedMesh } from '../../shared/geometryMerge';
import {
  type BranchParentSpec,
  buildInstancedDashes,
  clipCurbOutsideRoad,
  collectDashedLineMatrices,
  conformBranchRibbonToParents,
  createCurbGeometry,
  createRibbonGeometry,
  isCurbInsideRoad,
  minDistSqToSamples,
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  CANYON_LANDMARKS,
  CANYON_LOOP_SAMPLES,
  createSeededRandom,
  CURB_WIDTH,
  getRoadProximity,
  getTerrainHeight,
  isNearPineRangerTrail,
  PINE_CANYON_LINK_SAMPLES,
  PINE_FOREST_ROAD_SAMPLES,
  ROAD_HALF_WIDTH,
  SNOW_LOOP_SAMPLES,
  TUNNEL_Z,
  WATER_LEVEL,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export const pineForestRegion: RegionDefinition = {
  id: 'pine-forest',
  name: 'Pine Forest',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'PineForestRegion';
    const colliders: CircleCollider[] = [];

    const roadMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.03,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const curbMat = new THREE.MeshStandardMaterial({
      color: '#b4bbb3',
      roughness: 0.9,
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

    // Smooth curved Pine Forest → Frost Peak road blending from concrete (#737980) into snowy road (#c7d5e3)
    const pineForestSamples = trimBranchSamples(
      PINE_FOREST_ROAD_SAMPLES,
      ROAD_HALF_WIDTH,
      undefined,
      SNOW_LOOP_SAMPLES,
    );
    const roadGeo = conformBranchRibbonToParents(
      createRibbonGeometry(pineForestSamples, false, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.03, 6),
      [
        {
          samples: SNOW_LOOP_SAMPLES,
          closed: false,
          halfWidth: ROAD_HALF_WIDTH,
          yOffset: 0.03,
        },
      ] satisfies BranchParentSpec[],
      2.8,
    );

    const rPos = roadGeo.attributes.position;
    if (rPos) {
      const concreteColor = new THREE.Color('#737980');
      const snowRoadColor = new THREE.Color('#c7d5e3');
      const vColor = new THREE.Color();
      const colors = new Float32Array(rPos.count * 3);
      for (let i = 0; i < rPos.count; i++) {
        const vz = rPos.getZ(i);
        const snowBlend = smoothstep(-165, -105, vz);
        vColor.copy(concreteColor).lerp(snowRoadColor, snowBlend);
        colors[i * 3] = vColor.r;
        colors[i * 3 + 1] = vColor.g;
        colors[i * 3 + 2] = vColor.b;
      }
      roadGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }

    const roadGeos: THREE.BufferGeometry[] = [roadGeo];

    const pineCanyonSamples = trimBranchSamples(
      PINE_CANYON_LINK_SAMPLES,
      ROAD_HALF_WIDTH,
      PINE_FOREST_ROAD_SAMPLES,
      CANYON_LOOP_SAMPLES,
      0.5,
    );
    const linkGeo = conformBranchRibbonToParents(
      createRibbonGeometry(pineCanyonSamples, false, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.026, 4),
      [
        {
          samples: PINE_FOREST_ROAD_SAMPLES,
          closed: false,
          halfWidth: ROAD_HALF_WIDTH,
          yOffset: 0.03,
        },
        {
          samples: CANYON_LOOP_SAMPLES,
          closed: false,
          halfWidth: ROAD_HALF_WIDTH,
          yOffset: 0.03,
        },
      ] satisfies BranchParentSpec[],
      2.6,
    );
    const lPos = linkGeo.attributes.position;
    if (lPos) {
      const pineConcrete = new THREE.Color('#737980');
      const snowRoadColor = new THREE.Color('#c7d5e3');
      const pineEndColor = pineConcrete
        .clone()
        .lerp(snowRoadColor, smoothstep(-165, -105, -156.5));
      const canyonConcrete = new THREE.Color('#767d85');
      const vColor = new THREE.Color();
      const cols = new Float32Array(lPos.count * 3);
      for (let i = 0; i < lPos.count; i++) {
        const vx = lPos.getX(i);
        const canyonBlend = smoothstep(-202, -230, vx);
        vColor.copy(pineEndColor).lerp(canyonConcrete, canyonBlend);
        cols[i * 3] = vColor.r;
        cols[i * 3 + 1] = vColor.g;
        cols[i * 3 + 2] = vColor.b;
      }
      linkGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    roadGeos.push(linkGeo);

    const snowEdgeDistSq = (ROAD_HALF_WIDTH + 0.6) ** 2;
    const skipPineRoadCurb =
      (side: -1 | 1) =>
      (
        a: { x: number; z: number; tx: number; tz: number; y: number; isBridge: boolean },
        b: { x: number; z: number; tx: number; tz: number; y: number; isBridge: boolean },
      ) =>
        isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, SNOW_LOOP_SAMPLES, ROAD_HALF_WIDTH);

    const clipLinkCurb =
      (side: -1 | 1) =>
      (
        a: { x: number; z: number; tx: number; tz: number; y: number; isBridge: boolean },
        b: { x: number; z: number; tx: number; tz: number; y: number; isBridge: boolean },
      ) => {
        const startClipped = clipCurbOutsideRoad(
          a,
          b,
          side,
          ROAD_HALF_WIDTH,
          PINE_FOREST_ROAD_SAMPLES,
          ROAD_HALF_WIDTH + CURB_WIDTH,
        );
        if (!startClipped) return null;
        return clipCurbOutsideRoad(
          startClipped[0],
          startClipped[1],
          side,
          ROAD_HALF_WIDTH,
          CANYON_LOOP_SAMPLES,
          ROAD_HALF_WIDTH + CURB_WIDTH,
        );
      };

    const curbGeos: THREE.BufferGeometry[] = [
      createCurbGeometry(
        pineForestSamples,
        false,
        ROAD_HALF_WIDTH,
        1,
        0.01,
        skipPineRoadCurb(1),
        undefined,
        (a, b) =>
          clipCurbOutsideRoad(
            a,
            b,
            1,
            ROAD_HALF_WIDTH,
            PINE_CANYON_LINK_SAMPLES,
            ROAD_HALF_WIDTH,
          ),
      ),
      createCurbGeometry(pineForestSamples, false, ROAD_HALF_WIDTH, -1, 0.01, skipPineRoadCurb(-1)),
      createCurbGeometry(
        PINE_CANYON_LINK_SAMPLES,
        false,
        ROAD_HALF_WIDTH,
        1,
        0.01,
        undefined,
        undefined,
        clipLinkCurb(1),
      ),
      createCurbGeometry(
        PINE_CANYON_LINK_SAMPLES,
        false,
        ROAD_HALF_WIDTH,
        -1,
        0.01,
        undefined,
        undefined,
        clipLinkCurb(-1),
      ),
    ];

    const dashMatrices: THREE.Matrix4[] = [];
    collectDashedLineMatrices(dashMatrices, pineForestSamples, false, {
      skipSample: (mx, mz) =>
        minDistSqToSamples(SNOW_LOOP_SAMPLES, mx, mz) < snowEdgeDistSq ||
        minDistSqToSamples(PINE_CANYON_LINK_SAMPLES, mx, mz) < (ROAD_HALF_WIDTH + 0.8) ** 2,
    });
    collectDashedLineMatrices(dashMatrices, pineCanyonSamples, false, {
      skipSample: (mx, mz) =>
        minDistSqToSamples(PINE_FOREST_ROAD_SAMPLES, mx, mz) < (ROAD_HALF_WIDTH + 0.8) ** 2 ||
        minDistSqToSamples(CANYON_LOOP_SAMPLES, mx, mz) < (ROAD_HALF_WIDTH + 0.8) ** 2,
    });

    addMergedMesh(group, roadGeos, roadMat, false);
    addMergedMesh(group, curbGeos, curbMat, false);

    const dashes = buildInstancedDashes(dashMatrices, dashMat);
    if (dashes) group.add(dashes);

    // Dense instanced pine forest surrounding the curved road, fading organically into Canyon Mesa & Frost Peak
    const rand = createSeededRandom(5512);
    const pinePlacements: PropPlacement[] = [];
    const canyonBlendPines: PropPlacement[] = [];
    const snowPinePlacements: PropPlacement[] = [];

    const isNearCanyonLandmark = (x: number, z: number): boolean => {
      return Math.hypot(x - CANYON_LANDMARKS.outpost.x, z - CANYON_LANDMARKS.outpost.z) < 20;
    };

    const tryAddPine = (
      x: number,
      z: number,
      minSpacingSq: number,
      target: PropPlacement[],
      scaleMul = 1,
    ): boolean => {
      if (Math.abs(z - TUNNEL_Z) < 10 && Math.abs(x) < 30) return false;
      if (x >= -160 && x <= -90 && z >= -60 && z <= -2) return false;
      if (isNearCanyonLandmark(x, z)) return false;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 3.2) return false;
      if (isNearPineRangerTrail(x, z, 4.0)) return false;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.95 || y > 11.5) return false;

      for (const list of [pinePlacements, canyonBlendPines, snowPinePlacements]) {
        for (const p of list) {
          if ((p.x - x) ** 2 + (p.z - z) ** 2 < minSpacingSq) return false;
        }
      }

      target.push({
        x,
        y,
        z,
        scale: (0.9 + rand() * 0.65) * scaleMul,
        yaw: rand() * Math.PI * 2,
      });
      return true;
    };

    // Pass 1: Line both sides of the curved Pine Forest → Frost Peak road (green north of z=-135, snow-topped south)
    for (let i = 4; i < PINE_FOREST_ROAD_SAMPLES.length - 3; i += 2) {
      const s = PINE_FOREST_ROAD_SAMPLES[i];
      if (!s) continue;
      for (const side of [-1, 1] as const) {
        const dist = ROAD_HALF_WIDTH + 3.6 + rand() * 5.8;
        const px = s.x + -s.tz * side * dist + (rand() - 0.5) * 2.2;
        const pz = s.z + s.tx * side * dist + (rand() - 0.5) * 2.2;
        const isSnowZone = pz >= -135;
        tryAddPine(px, pz, 14, isSnowZone ? snowPinePlacements : pinePlacements);
      }
    }

    // Pass 2: Dense green forest fill across the Pine Forest & west meadow, feathering past x = -170
    let attempts = 0;
    while (pinePlacements.length < 440 && attempts < 8000) {
      attempts++;
      const x = -205 + rand() * 179;
      const z = -302 + rand() * 167;
      if (x < -170 && rand() < smoothstep(-170, -206, x)) continue;
      tryAddPine(x, z, 15, pinePlacements);
    }

    // Pass 3: Transitional sage-pine border blending the green forest smoothly into Canyon Mesa foothills
    let canyonAttempts = 0;
    while (canyonBlendPines.length < 140 && canyonAttempts < 4200) {
      canyonAttempts++;
      const x = -246 + rand() * 94;
      const z = -302 + rand() * 167;
      if (x < -190 && rand() < smoothstep(-190, -246, x)) continue;
      const slopeScale = 0.8 + (1 - smoothstep(-175, -242, x)) * 0.2;
      tryAddPine(x, z, 16, canyonBlendPines, slopeScale);
    }

    // Pass 4: Snow-topped pine surround in the snowy approach corridor (z in [-135, -45])
    let snowAttempts = 0;
    while (snowPinePlacements.length < 85 && snowAttempts < 2200) {
      snowAttempts++;
      const x = -236 + rand() * 92;
      const z = -135 + rand() * 90;
      tryAddPine(x, z, 16, snowPinePlacements);
    }

    // Pass 5: Fill the NW meadow transition band with blended snow-topped & green pines
    let transitionPlaced = 0;
    let transitionAttempts = 0;
    while (transitionPlaced < 210 && transitionAttempts < 4500) {
      transitionAttempts++;
      const x = -185 + rand() * 173;
      const z = -142 + rand() * 80;
      if (Math.hypot(x, z) < 94) continue;
      if (z > -84 && rand() < smoothstep(-84, -60, z)) continue;
      const snowChance = 1 - smoothstep(-162, -102, x);
      const target = rand() < snowChance ? snowPinePlacements : pinePlacements;
      if (tryAddPine(x, z, 15, target)) {
        transitionPlaced++;
      }
    }

    colliders.push(
      ...buildPineTrees(
        group,
        pinePlacements,
        {
          palette: [
            new THREE.Color('#255c34'),
            new THREE.Color('#2e6c3c'),
            new THREE.Color('#1f4f2b'),
          ],
        },
        rand,
      ),
      ...buildPineTrees(
        group,
        canyonBlendPines,
        {
          palette: [
            new THREE.Color('#34693c'),
            new THREE.Color('#457649'),
            new THREE.Color('#2b5b33'),
          ],
        },
        rand,
      ),
      ...buildPineTrees(
        group,
        snowPinePlacements,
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
    for (let i = 0; i < 36; i++) {
      const x = -150 + rand() * 120;
      const z = -272 + rand() * 110;
      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 2.8) continue;
      if (isNearPineRangerTrail(x, z, 3.2)) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.2) continue;

      rockPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 0.6 + rand() * 0.85,
        sy: 0.45 + rand() * 0.55,
        sz: 0.6 + rand() * 0.85,
        rx: rand() * Math.PI,
        yaw: rand() * Math.PI,
        rz: rand() * Math.PI,
      });
    }

    colliders.push(
      ...buildRocks(
        group,
        rockPlacements,
        [new THREE.Color('#777e84'), new THREE.Color('#666d73'), new THREE.Color('#8a9096')],
        rand,
      ),
    );

    scene.add(group);

    return { colliders };
  },
};
