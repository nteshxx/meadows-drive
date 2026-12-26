import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import { buildInstancedMesh } from '../../shared/foliageFactory';
import { getWayfindingSignTexture } from '../../shared/detailTextures';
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
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  CIRCUIT_PADDOCK_PASS_SAMPLES,
  DESERT_ENTRY_SAMPLES,
  DESERT_HIGHWAY_SAMPLES,
  EAST_HIGHWAY_ROUNDABOUT,
  EAST_HIGHWAY_ROUNDABOUT_SAMPLES,
  HIGHWAY_4L_HALF_WIDTH,
  HIGHWAY_4L_SAMPLES,
  HIGHWAY_NORTH_SLIP_SAMPLES,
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
    const boardGeo = new THREE.BoxGeometry(5.2, 1.88, 0.16);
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
        sx + sample.tx * fDir * 0.095,
        sample.y + clearH + 0.55,
        sz + sample.tz * fDir * 0.095,
      );
      face.rotation.y = yaw + (fDir > 0 ? 0 : Math.PI);
      group.add(face);
    }
  }
}

/**
 * Builds the 4-Lane Divided North-South Expressway (Paddock Pass -> Central Flyover -> Dune Desert),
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
    hw,
    CIRCUIT_PADDOCK_PASS_SAMPLES,
    DESERT_ENTRY_SAMPLES,
  );
  const mainGeo = createRibbonGeometry(trimmedMain, false, -hw, hw, 0.032, 6);
  conformBranchRibbonToParents(
    mainGeo,
    [
      {
        samples: CIRCUIT_PADDOCK_PASS_SAMPLES,
        closed: false,
        halfWidth: rHW,
        yOffset: 0.028,
      },
      {
        samples: DESERT_ENTRY_SAMPLES,
        closed: false,
        halfWidth: rHW,
        yOffset: 0.0,
      },
    ],
    3.2,
  );

  // Subtle asphalt shading warming slightly toward desert sand near the south end
  const mPos = mainGeo.attributes.position;
  if (mPos) {
    const northAsphalt = new THREE.Color('#5a616a');
    const southAsphalt = new THREE.Color('#747470');
    const vCol = new THREE.Color();
    const cols = new Float32Array(mPos.count * 3);
    for (let i = 0; i < mPos.count; i++) {
      const vz = mPos.getZ(i);
      vCol.copy(northAsphalt).lerp(southAsphalt, smoothstep(160, 245, vz));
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

  // North & South Slip Ramps linking Mountain Bridge / East Roundabout <-> 4-Lane Expressway
  const rampGeos: THREE.BufferGeometry[] = [];
  const slipConfigs = [
    {
      samples: trimBranchSamples(
        HIGHWAY_NORTH_SLIP_SAMPLES,
        rHW,
        MOUNTAIN_BRIDGE_SAMPLES,
        HIGHWAY_4L_SAMPLES,
      ),
      startParent: {
        samples: MOUNTAIN_BRIDGE_SAMPLES,
        closed: false,
        halfWidth: rHW,
        yOffset: 0.026,
      },
    },
    {
      samples: trimBranchSamples(
        DESERT_HIGHWAY_SAMPLES,
        rHW,
        EAST_HIGHWAY_ROUNDABOUT_SAMPLES,
        HIGHWAY_4L_SAMPLES,
      ),
      startParent: {
        samples: EAST_HIGHWAY_ROUNDABOUT_SAMPLES,
        closed: true,
        halfWidth: EAST_HIGHWAY_ROUNDABOUT.halfWidth,
        yOffset: 0.032,
      },
    },
  ];

  const curbGeos: THREE.BufferGeometry[] = [];
  const yellowDashMatrices: THREE.Matrix4[] = [];
  const whiteDashMatrices: THREE.Matrix4[] = [];

  for (const cfg of slipConfigs) {
    const g = createRibbonGeometry(cfg.samples, false, -rHW, rHW, 0.026, 3);
    conformBranchRibbonToParents(
      g,
      [
        cfg.startParent,
        {
          samples: HIGHWAY_4L_SAMPLES,
          closed: false,
          halfWidth: hw,
          yOffset: 0.032,
        },
      ],
      2.6,
    );
    rampGeos.push(g);

    for (const side of [-1, 1] as const) {
      curbGeos.push(
        createCurbGeometry(
          cfg.samples,
          false,
          rHW,
          side,
          0.01,
          (a, b) =>
            isCurbInsideRoad(a, b, side, rHW, cfg.startParent.samples, cfg.startParent.halfWidth + 0.3) ||
            isCurbInsideRoad(a, b, side, rHW, HIGHWAY_4L_SAMPLES, hw + 0.3),
        ),
      );
    }

    collectDashedLineMatrices(yellowDashMatrices, cfg.samples, false, {
      spacing: 4.4,
      yOffset: 0.048,
      skipSample: (mx, mz) =>
        minDistSqToSamples(cfg.startParent.samples, mx, mz) < (cfg.startParent.halfWidth + 0.8) ** 2 ||
        minDistSqToSamples(HIGHWAY_4L_SAMPLES, mx, mz) < (hw + 0.8) ** 2,
    });
  }

  // Outer curbs along the 4-lane highway (clipped at slip-ramp merges, ends, and flyover deck)
  for (const side of [-1, 1] as const) {
    curbGeos.push(
      createCurbGeometry(
        trimmedMain,
        false,
        hw,
        side,
        0.01,
        (a, b) =>
          a.isBridge ||
          b.isBridge ||
          isCurbInsideRoad(a, b, side, hw, HIGHWAY_NORTH_SLIP_SAMPLES, rHW + 0.4) ||
          isCurbInsideRoad(a, b, side, hw, DESERT_HIGHWAY_SAMPLES, rHW + 0.4) ||
          isCurbInsideRoad(a, b, side, hw, CIRCUIT_PADDOCK_PASS_SAMPLES, rHW + 0.4) ||
          isCurbInsideRoad(a, b, side, hw, DESERT_ENTRY_SAMPLES, rHW + 0.4),
      ),
    );
  }

  // White dashed lane dividers (one in each 2-lane carriageway)
  const junctionSkip = (mx: number, mz: number): boolean =>
    minDistSqToSamples(CIRCUIT_PADDOCK_PASS_SAMPLES, mx, mz) < (rHW + 2.5) ** 2 ||
    minDistSqToSamples(DESERT_ENTRY_SAMPLES, mx, mz) < (rHW + 2.5) ** 2;

  for (const laneOffset of [-3.95, 3.95]) {
    collectDashedLineMatrices(whiteDashMatrices, trimmedMain, false, {
      lateralOffset: laneOffset,
      spacing: 5.2,
      yOffset: 0.048,
      skipSample: junctionSkip,
    });
  }

  // Solid white shoulder edge lines & double yellow center median stripes
  const whiteStripeGeos = [
    createSolidStripeGeometry(trimmedMain, false, -7.15, 0.14, 0.046),
    createSolidStripeGeometry(trimmedMain, false, 7.15, 0.14, 0.046),
  ];
  const yellowStripeGeos = [
    createSolidStripeGeometry(trimmedMain, false, -0.56, 0.11, 0.047),
    createSolidStripeGeometry(trimmedMain, false, 0.56, 0.11, 0.047),
  ];

  // Center concrete Jersey median barrier (with openings at ends & slip-ramp merges)
  const medianGeos: THREE.BufferGeometry[] = [];
  addCenterMedianBarrier(
    medianGeos,
    trimmedMain,
    (a, b) => {
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      if (mz < -226 || mz > 218) return false;
      if (minDistSqToSamples(HIGHWAY_NORTH_SLIP_SAMPLES, mx, mz) < 15 ** 2) return false;
      if (minDistSqToSamples(DESERT_HIGHWAY_SAMPLES, mx, mz) < 15 ** 2) return false;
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
      ['SKYLINE CIRCUIT', 'GRAND PRIX // PADDOCK'],
      ['CENTRAL FLYOVER', 'MEADOWS // LAKESHORE'],
    ]);
  }
  if (southGantry) {
    addHighwayGantry(group, steelGeos, signGreenGeos, southGantry, colliders, [
      ['DUNE DESERT', 'PYRAMID // OASIS PIER'],
      ['SUNNY COAST', 'LIGHTHOUSE // DELTA'],
    ]);
  }

  const rampMat = new THREE.MeshStandardMaterial({
    color: '#626972',
    roughness: 0.89,
    metalness: 0.04,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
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

  addMergedMesh(group, rampGeos, rampMat, false);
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
