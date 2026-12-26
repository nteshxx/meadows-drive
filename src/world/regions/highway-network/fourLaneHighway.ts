import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import { buildInstancedMesh } from '../../shared/foliageFactory';
import { getWayfindingSignTexture } from '../../shared/detailTextures';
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
  CURB_WIDTH,
  DESERT_ROUNDABOUT,
  DESERT_ROUNDABOUT_SAMPLES,
  EAST_LAKE_CONNECTOR_SAMPLES,
  EAST_TRUMPET_NE_RAMP_SAMPLES,
  EAST_TRUMPET_RAMP_HALF_WIDTH,
  EAST_TRUMPET_SE_RAMP_SAMPLES,
  getHighway4LHalfWidth,
  HIGHWAY_4L_HALF_WIDTH,
  HIGHWAY_4L_SAMPLES,
  MOUNTAIN_BRIDGE_SAMPLES,
  ROAD_HALF_WIDTH,
} from '../../terrainMath';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Builds concrete Jersey barrier segments along the highway centerline, leaving merge zones open. */
function addCenterMedianBarrier(
  medianGeos: THREE.BufferGeometry[],
  samples: readonly RoadSample[],
  includeSegment: (a: RoadSample, b: RoadSample) => boolean,
  wallColliders: WallCollider[],
): void {
  const dummy = new THREE.Object3D();
  const unitBox = new THREE.BoxGeometry(0.46, 0.58, 1);

  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    if (!a || !b || !includeSegment(a, b)) continue;

    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const dy = b.y - a.y;
    const hLen = Math.hypot(dx, dz);
    if (hLen < 0.05) continue;

    wallColliders.push({
      ax: a.x,
      ay: a.y,
      az: a.z,
      bx: b.x,
      by: b.y,
      bz: b.z,
      halfThickness: 0.24,
      minYOffset: -0.3,
      maxYOffset: 0.75,
    });

    const len3D = Math.hypot(hLen, dy);
    const yaw = Math.atan2(dx, dz);
    const pitch = -Math.atan2(dy, hLen);
    dummy.position.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5 + 0.3, (a.z + b.z) * 0.5);
    dummy.rotation.set(pitch, yaw, 0, 'YXZ');
    dummy.scale.set(1, 1, len3D + 0.06);
    dummy.updateMatrix();
    pushTransformedGeometry(medianGeos, unitBox, dummy.matrix);
  }
  unitBox.dispose();
}

/** Places an overhead steel directional gantry spanning all 4 highway lanes with crisp regional signage. */
function addHighwayGantry(
  group: THREE.Group,
  steelGeos: THREE.BufferGeometry[],
  signGeos: THREE.BufferGeometry[],
  sample: RoadSample,
  colliders: CircleCollider[],
  signs: readonly [readonly [string, string], readonly [string, string]],
): void {
  const yaw = Math.atan2(sample.tx, sample.tz);
  const nx = -sample.tz;
  const nz = sample.tx;
  const postOffset = HIGHWAY_4L_HALF_WIDTH + 0.85;
  const clearH = 5.4;

  const mtx = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
  const scl = new THREE.Vector3();

  for (const side of [-1, 1] as const) {
    const px = sample.x + nx * side * postOffset;
    const pz = sample.z + nz * side * postOffset;
    mtx.compose(pos.set(px, sample.y + clearH * 0.5, pz), quat, scl.set(0.36, clearH + 0.8, 0.36));
    const postGeo = new THREE.BoxGeometry(1, 1, 1);
    pushTransformedGeometry(steelGeos, postGeo, mtx);
    postGeo.dispose();
    colliders.push({ x: px, z: pz, radius: 0.45, minY: sample.y - 1, maxY: sample.y + 6 });
  }

  // Overhead span truss beam
  mtx.compose(
    pos.set(sample.x, sample.y + clearH + 0.25, sample.z),
    quat,
    scl.set(postOffset * 2 + 0.7, 0.42, 0.45),
  );
  const beamGeo = new THREE.BoxGeometry(1, 1, 1);
  pushTransformedGeometry(steelGeos, beamGeo, mtx);
  beamGeo.dispose();

  // Two green highway overhead signboards with double-sided crisp wayfinding artwork
  const faceGeo = new THREE.PlaneGeometry(5.0, 1.72);
  for (const side of [-1, 1] as const) {
    const sx = sample.x + nx * side * 3.9;
    const sz = sample.z + nz * side * 3.9;
    const boardGeo = new THREE.BoxGeometry(5.2, 1.88, 0.56);
    mtx.compose(pos.set(sx, sample.y + clearH + 0.55, sz), quat, scl.set(1, 1, 1));
    pushTransformedGeometry(signGeos, boardGeo, mtx);
    boardGeo.dispose();

    const [title, sub] = side < 0 ? signs[0] : signs[1];
    const placardMat = new THREE.MeshStandardMaterial({
      map: getWayfindingSignTexture(title, sub, '#f5d142', '#1b5e3a'),
      roughness: 0.55,
    });
    for (const fDir of [-1, 1] as const) {
      const face = new THREE.Mesh(faceGeo, placardMat);
      face.position.set(
        sx + sample.tx * fDir * 0.295,
        sample.y + clearH + 0.55,
        sz + sample.tz * fDir * 0.295,
      );
      face.rotation.y = yaw + (fDir > 0 ? 0 : Math.PI);
      group.add(face);
    }
  }
}

/**
 * Builds the 4-Lane Divided North-South Expressway (Colossal Alpine Pass -> Central Flyover -> Dune Desert),
 * including center Jersey median, dual slip ramps at East Highway Roundabout, and overhead gantries.
 */
export function buildFourLaneHighway(group: THREE.Group): {
  colliders: CircleCollider[];
  wallColliders: WallCollider[];
} {
  const colliders: CircleCollider[] = [];
  const wallColliders: WallCollider[] = [];

  const hw = HIGHWAY_4L_HALF_WIDTH;
  const rHW = ROAD_HALF_WIDTH;

  const trimmedMain = trimBranchSamples(
    HIGHWAY_4L_SAMPLES,
    rHW,
    undefined,
    DESERT_ROUNDABOUT_SAMPLES,
  );
  const mainGeo = createRibbonGeometry(
    trimmedMain,
    false,
    (s) => -getHighway4LHalfWidth(s.z),
    (s) => getHighway4LHalfWidth(s.z),
    0.032,
    6,
  );
  conformBranchRibbonToParents(
    mainGeo,
    [
      {
        samples: DESERT_ROUNDABOUT_SAMPLES,
        closed: true,
        halfWidth: DESERT_ROUNDABOUT.halfWidth,
        yOffset: 0.032,
      },
    ],
    3.2,
  );

  // Smoothly blend asphalt color from north expressway into Desert Roundabout concrete
  const mPos = mainGeo.attributes.position;
  if (mPos) {
    const northAsphalt = new THREE.Color('#5a616a');
    const southAsphalt = new THREE.Color('#7a7d80');
    const vCol = new THREE.Color();
    const cols = new Float32Array(mPos.count * 3);
    for (let i = 0; i < mPos.count; i++) {
      const vz = mPos.getZ(i);
      vCol.copy(northAsphalt).lerp(southAsphalt, smoothstep(160, 248, vz));
      cols[i * 3] = vCol.r;
      cols[i * 3 + 1] = vCol.g;
      cols[i * 3 + 2] = vCol.b;
    }
    mainGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }

  const mainMesh = new THREE.Mesh(
    mainGeo,
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  mainMesh.receiveShadow = true;
  group.add(mainMesh);

  const curbGeos: THREE.BufferGeometry[] = [];
  const yellowDashMatrices: THREE.Matrix4[] = [];
  const whiteDashMatrices: THREE.Matrix4[] = [];

  // Two East-Side Slip Connectors (NE & SE) linking 4-Lane Expressway <-> East Lake Connector
  const rampHW = EAST_TRUMPET_RAMP_HALF_WIDTH;
  const eastRampMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.89,
    metalness: 0.04,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -0.4,
    polygonOffsetUnits: -0.4,
  });
  const rampHwyColor = new THREE.Color('#5a616a');
  const rampLakeColor = new THREE.Color('#7f868e');
  const rampCol = new THREE.Color();

  const trimmedOuterTrumpetRamps: RoadSample[][] = [];

  for (const rawRamp of [EAST_TRUMPET_NE_RAMP_SAMPLES, EAST_TRUMPET_SE_RAMP_SAMPLES]) {
    const rampSamples = trimBranchSamples(
      rawRamp,
      rampHW,
      HIGHWAY_4L_SAMPLES,
      EAST_LAKE_CONNECTOR_SAMPLES,
      1.5,
      1.4,
    );
    trimmedOuterTrumpetRamps.push(rampSamples);

    const rampGeo = createRibbonGeometry(rampSamples, false, -rampHW, rampHW, 0.024, 4);
    conformBranchRibbonToParents(
      rampGeo,
      [
        {
          samples: HIGHWAY_4L_SAMPLES,
          closed: false,
          halfWidth: hw,
          yOffset: 0.032,
        },
        {
          samples: EAST_LAKE_CONNECTOR_SAMPLES,
          closed: false,
          halfWidth: rHW,
          yOffset: 0.028,
        },
      ],
      3.6,
    );
    const rPos = rampGeo.attributes.position;
    if (rPos) {
      const rCols = new Float32Array(rPos.count * 3);
      for (let i = 0; i < rPos.count; i++) {
        const blend = 1 - smoothstep(12, 42, Math.abs(rPos.getZ(i)));
        rampCol.copy(rampHwyColor).lerp(rampLakeColor, blend);
        rCols[i * 3] = rampCol.r;
        rCols[i * 3 + 1] = rampCol.g;
        rCols[i * 3 + 2] = rampCol.b;
      }
      rampGeo.setAttribute('color', new THREE.BufferAttribute(rCols, 3));
    }
    const rampMesh = new THREE.Mesh(rampGeo, eastRampMat);
    rampMesh.receiveShadow = true;
    group.add(rampMesh);

    for (const side of [-1, 1] as const) {
      curbGeos.push(
        createCurbGeometry(
          rampSamples,
          false,
          rampHW,
          side,
          0.01,
          undefined,
          undefined,
          (a, b) => {
            const clippedHwy = clipCurbOutsideRoad(a, b, side, rampHW, HIGHWAY_4L_SAMPLES, hw);
            if (!clippedHwy) return null;
            return clipCurbOutsideRoad(
              clippedHwy[0],
              clippedHwy[1],
              side,
              rampHW,
              EAST_LAKE_CONNECTOR_SAMPLES,
              rHW,
            );
          },
        ),
      );
    }

    collectDashedLineMatrices(yellowDashMatrices, rampSamples, false, {
      spacing: 4.4,
      yOffset: 0.048,
      skipSample: (mx, mz) =>
        minDistSqToSamples(HIGHWAY_4L_SAMPLES, mx, mz) < (hw + 0.9) ** 2 ||
        minDistSqToSamples(EAST_LAKE_CONNECTOR_SAMPLES, mx, mz) < (rHW + 0.9) ** 2,
    });
  }

  // Outer curbs along the 4-lane highway (clipped at Mountain Bridge junction, East Trumpet ramps, Desert Roundabout, and flyover deck)
  for (const side of [-1, 1] as const) {
    curbGeos.push(
      createCurbGeometry(
        HIGHWAY_4L_SAMPLES,
        false,
        (s) => getHighway4LHalfWidth(s.z),
        side,
        0.01,
        (a, b) => a.isBridge || b.isBridge,
        undefined,
        (a, b) => {
          const curHw = getHighway4LHalfWidth((a.z + b.z) * 0.5);
          let seg = clipCurbOutsideRoad(
            a,
            b,
            side,
            curHw,
            MOUNTAIN_BRIDGE_SAMPLES,
            rHW,
          );
          if (!seg) return null;
          for (const ramp of trimmedOuterTrumpetRamps) {
            seg = clipCurbOutsideRoad(seg[0], seg[1], side, curHw, ramp, rampHW);
            if (!seg) return null;
          }
          return clipCurbOutsideRoad(
            seg[0],
            seg[1],
            side,
            curHw,
            DESERT_ROUNDABOUT_SAMPLES,
            DESERT_ROUNDABOUT.halfWidth + CURB_WIDTH,
            true,
          );
        },
      ),
    );
  }

  // White dashed lane dividers (one in each 2-lane carriageway, stopping cleanly before the 2-lane south taper)
  const roundaboutEdgeSkipSq = (DESERT_ROUNDABOUT.halfWidth + 0.9) ** 2;
  const junctionSkip = (mx: number, mz: number): boolean =>
    mz > 200 || minDistSqToSamples(DESERT_ROUNDABOUT_SAMPLES, mx, mz) < roundaboutEdgeSkipSq;

  for (const laneOffset of [-3.95, 3.95]) {
    collectDashedLineMatrices(whiteDashMatrices, trimmedMain, false, {
      lateralOffset: laneOffset,
      spacing: 5.2,
      yOffset: 0.048,
      skipSample: junctionSkip,
    });
  }

  collectDashedLineMatrices(yellowDashMatrices, trimmedMain, false, {
    spacing: 4.5,
    yOffset: 0.048,
    skipSample: (mx, mz) =>
      mz <= 202 || minDistSqToSamples(DESERT_ROUNDABOUT_SAMPLES, mx, mz) < roundaboutEdgeSkipSq,
  });

  // Solid white shoulder edge lines & double yellow center median stripes (clipped cleanly before Desert Roundabout)
  const shoulderSkipSq = (DESERT_ROUNDABOUT.halfWidth + 0.35) ** 2;
  const skipSouthShoulder = (a: RoadSample, b: RoadSample): boolean => {
    const mx = (a.x + b.x) * 0.5;
    const mz = (a.z + b.z) * 0.5;
    return (
      mz > 234 &&
      (minDistSqToSamples(DESERT_ROUNDABOUT_SAMPLES, a.x, a.z) < shoulderSkipSq ||
        minDistSqToSamples(DESERT_ROUNDABOUT_SAMPLES, b.x, b.z) < shoulderSkipSq ||
        minDistSqToSamples(DESERT_ROUNDABOUT_SAMPLES, mx, mz) < shoulderSkipSq)
    );
  };
  const skipEastShoulder = (a: RoadSample, b: RoadSample): boolean => {
    if (skipSouthShoulder(a, b)) return true;
    const mx = (a.x + b.x) * 0.5;
    const mz = (a.z + b.z) * 0.5;
    if (mz < -98 || mz > 106) return false;
    const offset = -(getHighway4LHalfWidth(mz) - 0.65);
    const tx = (a.tx + b.tx) * 0.5;
    const tz = (a.tz + b.tz) * 0.5;
    const sx = mx + -tz * offset;
    const sz = mz + tx * offset;
    const rampLimitSq = (rampHW + 0.6) ** 2;
    return trimmedOuterTrumpetRamps.some((ramp) => minDistSqToSamples(ramp, sx, sz) < rampLimitSq);
  };
  const skipSouthMedian = (a: RoadSample, b: RoadSample): boolean => (a.z + b.z) * 0.5 > 202;
  const whiteStripeGeos = [
    createSolidStripeGeometry(
      trimmedMain,
      false,
      (s) => -(getHighway4LHalfWidth(s.z) - 0.65),
      0.14,
      0.046,
      skipEastShoulder,
    ),
    createSolidStripeGeometry(
      trimmedMain,
      false,
      (s) => getHighway4LHalfWidth(s.z) - 0.65,
      0.14,
      0.046,
      skipSouthShoulder,
    ),
  ];
  const yellowStripeGeos = [
    createSolidStripeGeometry(trimmedMain, false, -0.56, 0.11, 0.047, skipSouthMedian),
    createSolidStripeGeometry(trimmedMain, false, 0.56, 0.11, 0.047, skipSouthMedian),
  ];

  // Center concrete Jersey median barrier (with openings at ends & slip-ramp merges)
  const medianGeos: THREE.BufferGeometry[] = [];
  addCenterMedianBarrier(
    medianGeos,
    trimmedMain,
    (a, b) => {
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      if (mz < -226 || mz > 202) return false;
      if (mz > -112 && minDistSqToSamples(MOUNTAIN_BRIDGE_SAMPLES, mx, mz) < 15 ** 2) return false;
      return true;
    },
    wallColliders,
  );

  // Flyover Bridge underside deck, piers straddling East Connector, and outer steel guardrails
  const slabGeos: THREE.BufferGeometry[] = [];
  const railGeos: THREE.BufferGeometry[] = [];
  const postMatrices: THREE.Matrix4[] = [];

  addSplineBridgeSupports(
    trimmedMain,
    false,
    hw,
    slabGeos,
    slabGeos,
    (sample) => Math.abs(sample.z) < rHW + 3.6,
    colliders,
  );
  for (const side of [-1, 1] as const) {
    addGuardrailAlongSamples(
      railGeos,
      postMatrices,
      trimmedMain,
      false,
      side * (hw + 0.25),
      (a, b) => a.y > 1.75 && b.y > 1.75,
      wallColliders,
    );
  }

  // Overhead highway directional gantries at north & south straightaways
  const steelGeos: THREE.BufferGeometry[] = [];
  const signGreenGeos: THREE.BufferGeometry[] = [];
  const northGantry = trimmedMain.find((s) => s.z >= -124 && !s.isBridge);
  const southGantry = trimmedMain.find((s) => s.z >= 124 && !s.isBridge);
  if (northGantry) {
    addHighwayGantry(group, steelGeos, signGreenGeos, northGantry, colliders, [
      ['COLOSSAL PASS', '4-LANE DRIFT // CANYON'],
      ['CENTRAL FLYOVER', 'MEADOWS // LAKESHORE'],
    ]);
  }
  if (southGantry) {
    addHighwayGantry(group, steelGeos, signGreenGeos, southGantry, colliders, [
      ['DUNE DESERT', 'PYRAMID // OASIS PIER'],
      ['SUNNY COAST', 'LIGHTHOUSE // DELTA'],
    ]);
  }

  const curbMat = new THREE.MeshStandardMaterial({
    color: '#c4cad0',
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -0.5,
    polygonOffsetUnits: -0.5,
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

  addMergedMesh(group, curbGeos, curbMat, false);
  addMergedMesh(group, whiteStripeGeos, whiteLineMat, false);
  addMergedMesh(group, yellowStripeGeos, yellowLineMat, false);
  addMergedMesh(group, medianGeos, curbMat, true, true);
  addMergedMesh(group, slabGeos, curbMat, true, true);
  addMergedMesh(group, railGeos, railMat, true);
  addMergedMesh(
    group,
    steelGeos,
    new THREE.MeshStandardMaterial({
      color: '#46505c',
      roughness: 0.55,
      metalness: 0.45,
      flatShading: true,
    }),
    true,
  );
  addMergedMesh(
    group,
    signGreenGeos,
    new THREE.MeshStandardMaterial({ color: '#246b42', roughness: 0.75, flatShading: true }),
    true,
  );

  const whiteDashes = buildInstancedDashes(whiteDashMatrices, whiteLineMat, 2.2, 0.22);
  if (whiteDashes) group.add(whiteDashes);
  const yellowDashes = buildInstancedDashes(yellowDashMatrices, yellowLineMat, 1.9, 0.24);
  if (yellowDashes) group.add(yellowDashes);

  if (postMatrices.length > 0) {
    const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.68, 6);
    const posts = buildInstancedMesh(postGeo, railMat, postMatrices);
    if (posts) group.add(posts);
  }

  return { colliders, wallColliders };
}
