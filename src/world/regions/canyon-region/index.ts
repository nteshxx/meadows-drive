import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import { buildInstancedMesh, buildRocks, type RockPlacement } from '../../shared/foliageFactory';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import {
  addGuardrailAlongSamples,
  type BranchParentSpec,
  buildInstancedDashes,
  collectDashedLineMatrices,
  conformBranchRibbonToParents,
  createRibbonGeometry,
  isCurbInsideRoad,
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  CANYON_ENTRY_SAMPLES,
  CANYON_LANDMARKS,
  CANYON_LOOP_SAMPLES,
  CANYON_OVERLOOK_SAMPLES,
  createSeededRandom,
  getCanyonBlend,
  getRoadProximity,
  getTerrainHeight,
  MESA_ARCH_RAMP_SAMPLES,
  MOUNTAIN_SWITCHBACK_SAMPLES,
  PINE_FOREST_LOOP_SAMPLES,
  PLAYABLE_RADIUS,
  ROAD_HALF_WIDTH,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';

/** Mesa Arch: natural rock arch with drivable top ramp across the canyon rim. */
function buildMesaArch(group: THREE.Group, colliders: CircleCollider[]): void {
  const { mesaArch } = CANYON_LANDMARKS;
  const rockMat = new THREE.MeshStandardMaterial({
    color: '#c2996d',
    roughness: 0.95,
    flatShading: true,
  });
  const rockMat2 = new THREE.MeshStandardMaterial({
    color: '#ad8056',
    roughness: 0.95,
    flatShading: true,
  });
  const legs: THREE.BufferGeometry[] = [];
  const span: THREE.BufferGeometry[] = [];

  // Sandstone arch under-slabs closely tracking every elevated bridge segment so rock never pokes through the road
  const bridgeSamples = MESA_ARCH_RAMP_SAMPLES;
  for (let i = 0; i < bridgeSamples.length - 1; i++) {
    const a = bridgeSamples[i];
    const b = bridgeSamples[i + 1];
    if (!a || !b || (!a.isBridge && !b.isBridge)) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const hLen = Math.hypot(dx, dz) || 1;
    const len3D = Math.hypot(hLen, dy);
    const yaw = Math.atan2(dx, dz);
    const pitch = -Math.atan2(dy, hLen);
    pushTransformedGeometry(
      span,
      new THREE.BoxGeometry(6.3, 1.35, len3D + 0.35),
      new THREE.Matrix4()
        .makeTranslation((a.x + b.x) * 0.5, (a.y + b.y) * 0.5 - 0.72, (a.z + b.z) * 0.5)
        .multiply(new THREE.Matrix4().makeRotationY(yaw))
        .multiply(new THREE.Matrix4().makeRotationX(pitch)),
    );
  }

  // Twin leaning sandstone pillars grounded cleanly beneath the arch haunches down to gorge floor (12.3 m)
  const lx = mesaArch.x - 9.2;
  const lz = mesaArch.z - 0.2;
  const lTopY = 15.1;
  const lGroundY = 11.4;
  const lH = lTopY - lGroundY;
  pushTransformedGeometry(
    legs,
    new THREE.CylinderGeometry(2.1, 3.1, lH, 7).translate(0, lH * 0.5, 0),
    new THREE.Matrix4()
      .makeTranslation(lx, lGroundY, lz)
      .multiply(new THREE.Matrix4().makeRotationZ(-0.1)),
  );

  const rx = mesaArch.x + 9.2;
  const rz = mesaArch.z + 0.4;
  const rTopY = 14.3;
  const rGroundY = 11.0;
  const rH = rTopY - rGroundY;
  pushTransformedGeometry(
    legs,
    new THREE.CylinderGeometry(2.1, 3.0, rH, 7).translate(0, rH * 0.5, 0),
    new THREE.Matrix4()
      .makeTranslation(rx, rGroundY, rz)
      .multiply(new THREE.Matrix4().makeRotationZ(0.1)),
  );

  // Eroded sandstone strata collars at the gorge base & flanking hoodoo spires outside the guardrails
  pushTransformedGeometry(
    span,
    new THREE.CylinderGeometry(3.2, 4.1, 1.6, 7).translate(0, 0.8, 0),
    new THREE.Matrix4().makeTranslation(lx, 12.1, lz - 3.6),
  );
  pushTransformedGeometry(
    span,
    new THREE.CylinderGeometry(3.1, 4.0, 1.6, 7).translate(0, 0.8, 0),
    new THREE.Matrix4().makeTranslation(rx, 11.8, rz + 3.6),
  );
  for (const [sx, sz, h] of [
    [mesaArch.x - 1.2, mesaArch.z - 5.2, 3.8],
    [mesaArch.x + 1.8, mesaArch.z + 5.2, 3.4],
  ] as const) {
    const sy = mesaArch.baseY + 0.8;
    pushTransformedGeometry(
      legs,
      new THREE.ConeGeometry(1.6, h, 6).translate(0, h * 0.5, 0),
      new THREE.Matrix4().makeTranslation(sx, sy, sz),
    );
  }

  addMergedMesh(group, legs, rockMat, true, true);
  addMergedMesh(group, span, rockMat2, true, true);
  colliders.push(
    { x: lx, z: lz - 3.6, radius: 3.1, minY: 11.5, maxY: 13.8 },
    { x: rx, z: rz + 3.6, radius: 3.0, minY: 11.2, maxY: 13.5 },
  );
}

/** Mining outpost: corrugated sheds on stone plinths, timber water tower, and aligned copper-ore carts. */
function buildOutpost(group: THREE.Group, colliders: CircleCollider[]): void {
  const { outpost } = CANYON_LANDMARKS;
  const shedMat = new THREE.MeshStandardMaterial({
    color: '#8f9aa3',
    roughness: 0.85,
    flatShading: true,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: '#5f6a73',
    roughness: 0.8,
    flatShading: true,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#7c5b3e',
    roughness: 0.9,
    flatShading: true,
  });
  const plinthMat = new THREE.MeshStandardMaterial({
    color: '#9e7d5a',
    roughness: 0.94,
    flatShading: true,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    color: '#ffe8a3',
    emissive: '#ffcf6e',
    emissiveIntensity: 0.65,
    roughness: 0.25,
    flatShading: true,
  });
  const oreMat = new THREE.MeshStandardMaterial({
    color: '#e69842',
    emissive: '#b5631c',
    emissiveIntensity: 0.25,
    roughness: 0.5,
    metalness: 0.35,
    flatShading: true,
  });
  const sheds: THREE.BufferGeometry[] = [];
  const roofs: THREE.BufferGeometry[] = [];
  const wood: THREE.BufferGeometry[] = [];
  const plinths: THREE.BufferGeometry[] = [];
  const windows: THREE.BufferGeometry[] = [];
  const ore: THREE.BufferGeometry[] = [];

  const campYaw = 0.08;
  const shedSpecs = [
    { x: outpost.x - 8.8, z: outpost.z - 0.8 },
    { x: outpost.x, z: outpost.z },
    { x: outpost.x + 8.8, z: outpost.z + 0.8 },
  ] as const;

  for (const spec of shedSpecs) {
    const sx = spec.x;
    const sz = spec.z;
    if (getRoadProximity(sx, sz).distance < ROAD_HALF_WIDTH + 6.0) continue;
    const cornerYs = [
      getTerrainHeight(sx, sz),
      getTerrainHeight(sx - 2.8, sz - 2.4),
      getTerrainHeight(sx + 2.8, sz - 2.4),
      getTerrainHeight(sx - 2.8, sz + 3.6),
      getTerrainHeight(sx + 2.8, sz + 3.6),
    ];
    const yMin = Math.min(...cornerYs);
    const yMax = Math.max(...cornerYs);
    const floorY = yMax + 0.08;
    const skirtH = floorY - (yMin - 0.8);
    const baseMat = new THREE.Matrix4()
      .makeTranslation(sx, floorY, sz)
      .multiply(new THREE.Matrix4().makeRotationY(-campYaw));
    const pushLocal = (bucket: THREE.BufferGeometry[], geo: THREE.BufferGeometry) => {
      pushTransformedGeometry(bucket, geo, baseMat);
      geo.dispose();
    };

    pushLocal(plinths, new THREE.BoxGeometry(6.2, skirtH, 6.8).translate(0, -skirtH * 0.5, 0.5));
    pushLocal(sheds, new THREE.BoxGeometry(5.6, 3.0, 4.6).translate(0, 1.5, 0));
    pushLocal(
      roofs,
      new THREE.CylinderGeometry(0, 4.4, 1.9, 4).rotateY(Math.PI / 4).translate(0, 3.9, 0),
    );
    pushLocal(roofs, new THREE.BoxGeometry(5.4, 0.16, 1.6).rotateX(0.18).translate(0, 2.5, 3.0));
    for (const px of [-2.3, 2.3]) {
      pushLocal(wood, new THREE.CylinderGeometry(0.1, 0.12, 2.4, 5).translate(px, 1.2, 3.55));
    }
    pushLocal(windows, new THREE.BoxGeometry(1.1, 0.78, 0.1).translate(-1.3, 1.65, 2.33));
    pushLocal(windows, new THREE.BoxGeometry(1.1, 0.78, 0.1).translate(1.3, 1.65, 2.33));
    colliders.push({ x: sx, z: sz, radius: 3.6, minY: yMin - 1, maxY: floorY + 4.8 });
  }

  // Timber canyon water-tank tower overlooking the camp on a solid rock footing
  const tx = outpost.x + 15.5;
  const tz = outpost.z + 2.5;
  if (getRoadProximity(tx, tz).distance >= ROAD_HALF_WIDTH + 5.5) {
    const ty = getTerrainHeight(tx, tz);
    pushTransformedGeometry(
      plinths,
      new THREE.BoxGeometry(3.4, 1.2, 3.4),
      new THREE.Matrix4().makeTranslation(tx, ty - 0.35, tz),
    );
    for (const [ox, oz] of [
      [-1.1, -1.1],
      [1.1, -1.1],
      [-1.1, 1.1],
      [1.1, 1.1],
    ] as const) {
      pushTransformedGeometry(
        wood,
        new THREE.CylinderGeometry(0.14, 0.18, 4.4, 5),
        new THREE.Matrix4().makeTranslation(tx + ox, ty + 2.2, tz + oz),
      );
    }
    pushTransformedGeometry(
      wood,
      new THREE.CylinderGeometry(1.75, 1.75, 2.5, 8),
      new THREE.Matrix4().makeTranslation(tx, ty + 5.5, tz),
    );
    pushTransformedGeometry(
      roofs,
      new THREE.ConeGeometry(2.15, 1.2, 8),
      new THREE.Matrix4().makeTranslation(tx, ty + 7.35, tz),
    );
    colliders.push({ x: tx, z: tz, radius: 2.1, minY: ty - 0.5, maxY: ty + 8.0 });
  }

  // Short mine-cart timber rail following ground slope & 3 aligned ore carts on the south apron of the outpost
  const trackCx = outpost.x;
  const trackCz = outpost.z + 7.2;
  const trackYLeft = getTerrainHeight(trackCx - 7.5, trackCz - 0.6);
  const trackYRight = getTerrainHeight(trackCx + 7.5, trackCz + 0.6);
  const trackY = (trackYLeft + trackYRight) * 0.5;
  const trackPitch = Math.atan2(trackYRight - trackYLeft, 15.0);
  const cartTilt = -trackPitch;
  for (let i = -1; i <= 1; i++) {
    const cx = trackCx + i * 5.2;
    const cz = trackCz + i * 0.4;
    if (getRoadProximity(cx, cz).distance < ROAD_HALF_WIDTH + 4.0) continue;
    const cy = getTerrainHeight(cx, cz);
    const mat = new THREE.Matrix4()
      .makeTranslation(cx, cy, cz)
      .multiply(new THREE.Matrix4().makeRotationY(Math.PI * 0.5 - campYaw))
      .multiply(new THREE.Matrix4().makeRotationX(cartTilt));
    pushTransformedGeometry(wood, new THREE.BoxGeometry(2.0, 1.0, 3.0).translate(0, 0.65, 0), mat);
    pushTransformedGeometry(
      roofs,
      new THREE.CylinderGeometry(0.32, 0.32, 2.3, 6)
        .rotateZ(Math.PI * 0.5)
        .translate(0, 0.32, -0.9),
      mat,
    );
    pushTransformedGeometry(
      roofs,
      new THREE.CylinderGeometry(0.32, 0.32, 2.3, 6).rotateZ(Math.PI * 0.5).translate(0, 0.32, 0.9),
      mat,
    );
    pushTransformedGeometry(ore, new THREE.DodecahedronGeometry(0.75, 0).translate(0, 1.2, 0), mat);
    colliders.push({ x: cx, z: cz, radius: 1.5, minY: cy - 1, maxY: cy + 1.8 });
  }
  if (getRoadProximity(trackCx, trackCz).distance >= ROAD_HALF_WIDTH + 4.0) {
    const railLen = Math.hypot(15.0, trackYRight - trackYLeft);
    for (const rz of [-0.65, 0.65]) {
      pushTransformedGeometry(
        roofs,
        new THREE.BoxGeometry(railLen, 0.1, 0.14),
        new THREE.Matrix4()
          .makeTranslation(trackCx, trackY + 0.05, trackCz)
          .multiply(new THREE.Matrix4().makeRotationY(-campYaw))
          .multiply(new THREE.Matrix4().makeRotationZ(trackPitch))
          .multiply(new THREE.Matrix4().makeTranslation(0, 0, rz)),
      );
    }
  }

  addMergedMesh(group, plinths, plinthMat, false, true);
  addMergedMesh(group, sheds, shedMat, true, true);
  addMergedMesh(group, roofs, roofMat, true, true);
  addMergedMesh(group, wood, woodMat, true, true);
  addMergedMesh(group, windows, windowMat, false, false);
  addMergedMesh(group, ore, oreMat, true, true);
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

/** Scrub pines + boulders filling the canyon slopes, strictly clear of roads, outpost, Mesa Arch, and riverbed. */
function buildCanyonFill(group: THREE.Group, colliders: CircleCollider[]): void {
  const { outpost, mesaArch, riverbedFrom, riverbedTo } = CANYON_LANDMARKS;
  const isBlockedZone = (x: number, z: number): boolean => {
    if (Math.hypot(x - outpost.x, z - outpost.z) < 20) return true;
    if (Math.hypot(x - (outpost.x + 15.5), z - (outpost.z + 2.5)) < 7) return true;
    if (Math.hypot(x - mesaArch.x, z - mesaArch.z) < 18) return true;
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
    const wallColliders: WallCollider[] = [];

    const dirtMat = new THREE.MeshStandardMaterial({
      color: '#c99a63',
      roughness: 0.95,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: 0,
      polygonOffsetUnits: 0,
    });

    for (const [samples, closed, hw, lift, parents] of [
      [
        trimBranchSamples(
          CANYON_ENTRY_SAMPLES,
          ROAD_HALF_WIDTH,
          PINE_FOREST_LOOP_SAMPLES,
          CANYON_LOOP_SAMPLES,
        ),
        false,
        ROAD_HALF_WIDTH,
        0.012,
        [
          {
            samples: PINE_FOREST_LOOP_SAMPLES,
            closed: true,
            halfWidth: ROAD_HALF_WIDTH,
            yOffset: 0.029,
          },
          {
            samples: CANYON_LOOP_SAMPLES,
            closed: true,
            halfWidth: ROAD_HALF_WIDTH,
            yOffset: 0.025,
          },
        ] satisfies BranchParentSpec[],
      ],
      [CANYON_LOOP_SAMPLES, true, ROAD_HALF_WIDTH, 0.025, undefined],
      [
        trimBranchSamples(
          CANYON_OVERLOOK_SAMPLES,
          ROAD_HALF_WIDTH,
          MOUNTAIN_SWITCHBACK_SAMPLES,
          CANYON_LOOP_SAMPLES,
        ),
        false,
        ROAD_HALF_WIDTH,
        0.012,
        [
          {
            samples: MOUNTAIN_SWITCHBACK_SAMPLES,
            closed: false,
            halfWidth: ROAD_HALF_WIDTH,
            yOffset: 0.025,
          },
          {
            samples: CANYON_LOOP_SAMPLES,
            closed: true,
            halfWidth: ROAD_HALF_WIDTH,
            yOffset: 0.025,
          },
        ] satisfies BranchParentSpec[],
      ],
      [
        trimBranchSamples(MESA_ARCH_RAMP_SAMPLES, 2.8, CANYON_LOOP_SAMPLES, CANYON_LOOP_SAMPLES),
        false,
        2.8,
        0.025,
        [
          {
            samples: CANYON_LOOP_SAMPLES,
            closed: true,
            halfWidth: ROAD_HALF_WIDTH,
            yOffset: 0.025,
          },
        ] satisfies BranchParentSpec[],
      ],
    ] as const) {
      const geo = createRibbonGeometry(samples, closed, -hw, hw, lift, parents ? 6 : 2);
      if (parents) conformBranchRibbonToParents(geo, parents);
      const ribbon = new THREE.Mesh(geo, dirtMat);
      ribbon.receiveShadow = true;
      group.add(ribbon);
    }

    const dashMatrices: THREE.Matrix4[] = [];
    collectDashedLineMatrices(dashMatrices, CANYON_LOOP_SAMPLES, true, {
      spacing: 5.6,
      yOffset: 0.03,
    });
    const dashes = buildInstancedDashes(
      dashMatrices,
      new THREE.MeshStandardMaterial({
        color: '#efe0bd',
        roughness: 0.8,
        flatShading: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      2.2,
      0.3,
    );
    if (dashes) group.add(dashes);

    // Guardrails on the high west rim of the loop, the steep canyon overlook descent, and Mesa Arch span
    const railGeos: THREE.BufferGeometry[] = [];
    const postMatrices: THREE.Matrix4[] = [];
    const railMat = new THREE.MeshStandardMaterial({
      color: '#cfd6de',
      roughness: 0.55,
      metalness: 0.35,
      flatShading: true,
    });
    for (const side of [-1, 1] as const) {
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        CANYON_LOOP_SAMPLES,
        true,
        side * (ROAD_HALF_WIDTH + 0.25),
        (a, b) =>
          a.y > 5 &&
          b.y > 5 &&
          a.x < -240 &&
          !isCurbInsideRoad(a, b, side, ROAD_HALF_WIDTH, MESA_ARCH_RAMP_SAMPLES, 2.8),
        wallColliders,
      );
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        CANYON_OVERLOOK_SAMPLES,
        false,
        side * (ROAD_HALF_WIDTH + 0.25),
        (a, b) => a.y > 4.5 && b.y > 4.5 && a.x < -52,
        wallColliders,
      );
      addGuardrailAlongSamples(
        railGeos,
        postMatrices,
        MESA_ARCH_RAMP_SAMPLES,
        false,
        side * 3.05,
        (a, b) => a.isBridge && b.isBridge,
        wallColliders,
      );
    }
    addMergedMesh(group, railGeos, railMat, true);
    if (postMatrices.length > 0) {
      const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.68, 6);
      const posts = buildInstancedMesh(postGeo, railMat, postMatrices);
      if (posts) group.add(posts);
    }

    buildMesaArch(group, colliders);
    buildOutpost(group, colliders);
    buildRiverbed(group);
    buildCanyonFill(group, colliders);

    scene.add(group);
    return { colliders, wallColliders };
  },
};
