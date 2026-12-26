import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import { getMasonryDetailTexture, getNanoPlasterTexture } from '../../shared/detailTextures';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import {
  conformBranchRibbonToParents,
  createCurbGeometry,
  createRibbonGeometry,
  isCurbInsideRoad,
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  ROAD_BASE_Y,
  ROAD_HALF_WIDTH,
  STADIUM_ANCHOR,
  STADIUM_DRIVEWAY_SAMPLES,
  WEST_CONNECTOR_SAMPLES,
} from '../../terrainMath';

/**
 * Builds a low-poly Football Stadium (striped pitch, goals, red athletics track, 4-sided tiered
 * grandstands, roof canopies, 4 corner floodlights, Jumbotron scoreboard, and U-drop-off driveway).
 */
export function createFootballStadium(scene: THREE.Scene): {
  colliders: CircleCollider[];
  wallColliders: WallCollider[];
} {
  const parent = new THREE.Group();
  parent.name = 'FootballStadium';
  const colliders: CircleCollider[] = [];
  const wallColliders: WallCollider[] = [];

  const grassDark: THREE.BufferGeometry[] = [];
  const grassLight: THREE.BufferGeometry[] = [];
  const whiteLines: THREE.BufferGeometry[] = [];
  const trackGeos: THREE.BufferGeometry[] = [];
  const concreteGeos: THREE.BufferGeometry[] = [];
  const roofWhiteGeos: THREE.BufferGeometry[] = [];
  const steelGeos: THREE.BufferGeometry[] = [];
  const teamRedGeos: THREE.BufferGeometry[] = [];
  const teamNavyGeos: THREE.BufferGeometry[] = [];
  const seatGoldGeos: THREE.BufferGeometry[] = [];
  const netGeos: THREE.BufferGeometry[] = [];
  const floodGlowGeos: THREE.BufferGeometry[] = [];
  const screenGlowGeos: THREE.BufferGeometry[] = [];

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);

  const cx = STADIUM_ANCHOR.x;
  const cy = STADIUM_ANCHOR.y;
  const cz = STADIUM_ANCHOR.z;

  const mtx = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const euler = new THREE.Euler();

  const pushBox = (
    bucket: THREE.BufferGeometry[],
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void => {
    euler.set(rx, ry, rz);
    quat.setFromEuler(euler);
    mtx.compose(pos.set(cx + lx, cy + ly, cz + lz), quat, scl.set(sx, sy, sz));
    pushTransformedGeometry(bucket, unitBox, mtx);
  };

  const pushCyl = (
    bucket: THREE.BufferGeometry[],
    lx: number,
    ly: number,
    lz: number,
    r: number,
    h: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void => {
    euler.set(rx, ry, rz);
    quat.setFromEuler(euler);
    mtx.compose(pos.set(cx + lx, cy + ly, cz + lz), quat, scl.set(r * 2, h, r * 2));
    pushTransformedGeometry(bucket, unitCyl, mtx);
  };

  // ============================================================================
  // 1. DRIVEWAY LOOP OFF WEST CONNECTOR (z = 0 to z = -9.8)
  // ============================================================================
  const driveSamples = trimBranchSamples(
    STADIUM_DRIVEWAY_SAMPLES,
    2.8,
    WEST_CONNECTOR_SAMPLES,
    WEST_CONNECTOR_SAMPLES,
  );
  const driveGeo = createRibbonGeometry(driveSamples, false, -2.8, 2.8, 0.028, 3);
  conformBranchRibbonToParents(
    driveGeo,
    [
      {
        samples: WEST_CONNECTOR_SAMPLES,
        closed: false,
        halfWidth: ROAD_HALF_WIDTH,
        yOffset: 0.025,
      },
    ],
    2.4,
  );
  const driveMat = new THREE.MeshStandardMaterial({
    color: '#737a82',
    roughness: 0.9,
    metalness: 0.03,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  addMergedMesh(parent, [driveGeo], driveMat, false);

  const driveCurbs: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    driveCurbs.push(
      createCurbGeometry(driveSamples, false, 2.8, side, 0.01, (a, b) =>
        isCurbInsideRoad(a, b, side, 2.8, WEST_CONNECTOR_SAMPLES, ROAD_HALF_WIDTH + 0.35),
      ),
    );
  }
  const curbMat = new THREE.MeshStandardMaterial({
    color: '#c2c7cc',
    roughness: 0.88,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -0.5,
    polygonOffsetUnits: -0.5,
  });
  addMergedMesh(parent, driveCurbs, curbMat, false);

  // ============================================================================
  // 2. RED ATHLETICS TRACK APRON & STRIPED EMERALD PITCH
  // ============================================================================
  pushBox(concreteGeos, 0, 0.02, 0, 56.0, 0.14, 40.4);
  pushBox(trackGeos, 0, 0.06, 0, 44.2, 0.12, 29.0);

  // 10 mowed grass stripes across the 38m x 24m pitch
  const stripeCount = 10;
  const pitchW = 38.0;
  const pitchD = 24.0;
  const stripeW = pitchW / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    const sx = -pitchW * 0.5 + stripeW * (i + 0.5);
    pushBox(i % 2 === 0 ? grassDark : grassLight, sx, 0.09, 0, stripeW + 0.02, 0.1, pitchD);
  }

  // White pitch markings
  const lineY = 0.15;
  const lineH = 0.03;
  const lineT = 0.22;
  // Touchlines, goal lines, and halfway line
  pushBox(whiteLines, 0, lineY, -pitchD * 0.5, pitchW, lineH, lineT);
  pushBox(whiteLines, 0, lineY, pitchD * 0.5, pitchW, lineH, lineT);
  pushBox(whiteLines, -pitchW * 0.5, lineY, 0, lineT, lineH, pitchD);
  pushBox(whiteLines, pitchW * 0.5, lineY, 0, lineT, lineH, pitchD);
  pushBox(whiteLines, 0, lineY, 0, lineT, lineH, pitchD);
  // Center circle (12-segment polygon ring) + center spot
  const circleSegs = 12;
  const circleR = 3.6;
  for (let i = 0; i < circleSegs; i++) {
    const a0 = (i / circleSegs) * Math.PI * 2;
    const a1 = ((i + 1) / circleSegs) * Math.PI * 2;
    const mx = Math.cos((a0 + a1) * 0.5) * circleR;
    const mz = Math.sin((a0 + a1) * 0.5) * circleR;
    const segLen = 2 * circleR * Math.sin(Math.PI / circleSegs) + 0.08;
    pushBox(whiteLines, mx, lineY, mz, lineT, lineH, segLen, 0, -((a0 + a1) * 0.5), 0);
  }
  pushBox(whiteLines, 0, lineY, 0, 0.45, lineH, 0.45);
  // Penalty boxes & 6-yard goal areas at West & East ends
  for (const side of [-1, 1] as const) {
    const goalX = side * (pitchW * 0.5);
    const dir = -side;
    // Penalty box (5.5m deep x 13.5m wide)
    pushBox(whiteLines, goalX + dir * 5.5, lineY, 0, lineT, lineH, 13.5);
    pushBox(whiteLines, goalX + dir * 2.75, lineY, -6.75, 5.5, lineH, lineT);
    pushBox(whiteLines, goalX + dir * 2.75, lineY, 6.75, 5.5, lineH, lineT);
    // 6-yard box (2.2m deep x 7.2m wide)
    pushBox(whiteLines, goalX + dir * 2.2, lineY, 0, lineT, lineH, 7.2);
    pushBox(whiteLines, goalX + dir * 1.1, lineY, -3.6, 2.2, lineH, lineT);
    pushBox(whiteLines, goalX + dir * 1.1, lineY, 3.6, 2.2, lineH, lineT);
    // Penalty spot
    pushBox(whiteLines, goalX + dir * 3.8, lineY, 0, 0.35, lineH, 0.35);

    // 3D Football Goalposts + Crossbar + Net
    const gx = goalX + side * 0.15;
    const postH = 1.95;
    const halfGoalW = 2.4;
    pushCyl(roofWhiteGeos, gx, postH * 0.5, -halfGoalW, 0.08, postH);
    pushCyl(roofWhiteGeos, gx, postH * 0.5, halfGoalW, 0.08, postH);
    pushCyl(roofWhiteGeos, gx, postH, 0, 0.08, halfGoalW * 2 + 0.16, Math.PI * 0.5, 0, 0);
    // Goal net box + angled back frame
    pushBox(netGeos, gx + side * 0.65, postH * 0.5, 0, 1.2, postH - 0.1, halfGoalW * 2 - 0.1);
  }

  // ============================================================================
  // 3. TIERED BOWL GRANDSTANDS (4 SIDES) + COLORFUL CROWD ROWS
  // ============================================================================
  const buildStandTier = (
    lx: number,
    lz: number,
    w: number,
    d: number,
    horizLongX: boolean,
  ): void => {
    const tiers = 4;
    for (let t = 0; t < tiers; t++) {
      const h = 1.05 + t * 1.05;
      const stepOffset = (t - 1.5) * (horizLongX ? Math.sign(lz) * 1.15 : Math.sign(lx) * 1.15);
      const sx = horizLongX ? w : d / tiers + 0.15;
      const sz = horizLongX ? d / tiers + 0.15 : w;
      const px = horizLongX ? lx : lx + stepOffset;
      const pz = horizLongX ? lz + stepOffset : lz;
      pushBox(concreteGeos, px, h * 0.5, pz, sx, h, sz);

      // Colorful bleacher/crowd strips along the top of each tier
      const seatBucket =
        t === 0 ? teamRedGeos : t === 1 ? teamNavyGeos : t === 2 ? seatGoldGeos : teamRedGeos;
      pushBox(
        seatBucket,
        px,
        h + 0.14,
        pz,
        horizLongX ? sx - 0.8 : sx * 0.62,
        0.26,
        horizLongX ? sz * 0.62 : sz - 0.8,
      );
    }
  };

  // North & South main grandstands
  buildStandTier(0, -17.2, 43.5, 5.2, true);
  buildStandTier(0, 17.2, 43.5, 5.2, true);
  // East & West end stands
  buildStandTier(-24.8, 0, 29.0, 5.2, false);
  buildStandTier(24.8, 0, 29.0, 5.2, false);

  // Exterior stadium facade walls + team accent ribs
  // North, West, East full walls; South wall split left/right for the Grand Entrance Gate
  pushBox(concreteGeos, 0, 2.5, -20.0, 55.6, 5.0, 0.9);
  pushBox(teamRedGeos, 0, 4.9, -20.1, 55.8, 0.55, 1.05);
  pushBox(teamNavyGeos, 0, 1.1, -20.1, 55.8, 0.45, 1.05);

  for (const side of [-1, 1] as const) {
    pushBox(concreteGeos, side * 27.6, 2.5, 0, 0.9, 5.0, 40.4);
    pushBox(teamRedGeos, side * 27.7, 4.9, 0, 1.05, 0.55, 40.6);
    pushBox(teamNavyGeos, side * 27.7, 1.1, 0, 1.05, 0.45, 40.6);

    // Split South wall flanking the main gate (lx in [-5.8, +5.8])
    pushBox(concreteGeos, side * 16.7, 2.5, 20.0, 22.0, 5.0, 0.9);
    pushBox(teamRedGeos, side * 16.7, 4.9, 20.1, 22.2, 0.55, 1.05);
    pushBox(teamNavyGeos, side * 16.7, 1.1, 20.1, 22.2, 0.45, 1.05);

    // Vertical facade buttress ribs along south exterior facing the road
    for (const rx of [9.0, 14.5, 20.0, 25.5]) {
      pushBox(steelGeos, side * rx, 2.6, 20.45, 0.45, 5.2, 0.45);
    }
  }

  // South Main Entrance Arch & Ticket Kiosks (facing West Connector driveway)
  for (const side of [-1, 1] as const) {
    pushBox(teamNavyGeos, side * 5.2, 2.9, 20.2, 1.4, 5.8, 1.4);
    pushBox(concreteGeos, side * 7.2, 1.4, 20.4, 2.2, 2.8, 1.5);
    pushBox(teamRedGeos, side * 7.2, 2.95, 20.4, 2.5, 0.3, 1.8);
    colliders.push({ x: cx + side * 7.2, z: cz + 20.4, radius: 0.95, minY: -1, maxY: 4 });
  }
  pushBox(teamRedGeos, 0, 5.65, 20.2, 12.2, 0.9, 1.6);
  pushBox(roofWhiteGeos, 0, 6.2, 20.2, 12.6, 0.35, 1.9);

  // ============================================================================
  // 4. CANTILEVERED GRANDSTAND ROOF CANOPIES (NORTH & SOUTH)
  // ============================================================================
  for (const side of [-1, 1] as const) {
    const rz = side * 17.5;
    // Cantilevered sloped roof deck shading seats while keeping pitch open to the sky
    pushBox(roofWhiteGeos, 0, 7.6, rz, 46.0, 0.34, 7.4, side * -0.14, 0, 0);
    pushBox(teamRedGeos, 0, 7.35, rz - side * 3.6, 46.2, 0.24, 0.35);
    // Steel rear roof support masts
    for (let mx = -20; mx <= 20; mx += 8) {
      pushBox(steelGeos, mx, 6.2, side * 19.7, 0.38, 2.9, 0.38);
    }
  }

  // ============================================================================
  // 5. NORTH JUMBOTRON SCOREBOARD (VISIBLE FROM ROAD!) & 4 CORNER FLOODLIGHTS
  // ============================================================================
  // Rooftop Jumbotron on North stand facing South (+Z)
  pushBox(steelGeos, -3.0, 8.8, -19.2, 0.45, 2.6, 0.45);
  pushBox(steelGeos, 3.0, 8.8, -19.2, 0.45, 2.6, 0.45);
  pushBox(steelGeos, 0, 10.6, -19.0, 10.4, 3.2, 0.7);
  pushBox(teamNavyGeos, 0, 10.6, -18.6, 9.6, 2.5, 0.12);
  pushBox(screenGlowGeos, 0, 10.6, -18.5, 8.6, 1.9, 0.08);
  // Score indicator bars on Jumbotron
  pushBox(teamRedGeos, -2.4, 10.6, -18.42, 1.5, 1.1, 0.06);
  pushBox(seatGoldGeos, 2.4, 10.6, -18.42, 1.5, 1.1, 0.06);

  // 4 Tall Corner Floodlight Towers
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const fx = sx * 26.8;
      const fz = sz * 19.2;
      pushBox(concreteGeos, fx, 1.2, fz, 1.6, 2.4, 1.6);
      pushCyl(steelGeos, fx, 9.2, fz, 0.36, 14.5);
      // Angled floodlight head aimed toward pitch center (0, 0)
      const yaw = Math.atan2(-fx, -fz);
      pushBox(steelGeos, fx, 16.5, fz, 3.8, 1.8, 0.45, 0.42, yaw, 0);
      pushBox(floodGlowGeos, fx - sx * 0.25, 16.35, fz - sz * 0.25, 3.3, 1.3, 0.25, 0.42, yaw, 0);
      colliders.push({ x: cx + fx, z: cz + fz, radius: 1.2, minY: -1, maxY: 18 });
    }
  }

  // Rooftop Press & VIP Broadcast Box atop South Stand + perimeter corner pennants
  pushBox(concreteGeos, 0, 8.6, 17.6, 11.4, 2.2, 3.4);
  pushBox(screenGlowGeos, 0, 8.6, 15.85, 9.8, 1.25, 0.14);
  pushBox(roofWhiteGeos, 0, 9.85, 17.6, 12.2, 0.3, 4.0);
  for (let px = -22; px <= 22; px += 11) {
    pushBox(px % 2 === 0 ? teamRedGeos : seatGoldGeos, px, 8.15, -20.1, 0.9, 1.2, 0.16);
    pushBox(px % 2 === 0 ? seatGoldGeos : teamRedGeos, px, 8.15, 20.1, 0.9, 1.2, 0.16);
  }

  // Solid perimeter wall colliders so cars drive around the exterior & driveway cleanly
  const perimWalls: [number, number, number, number][] = [
    [-28.1, -20.5, 28.1, -20.5], // North
    [-28.1, -20.5, -28.1, 20.5], // West
    [28.1, -20.5, 28.1, 20.5], // East
    [-28.1, 20.5, 28.1, 20.5], // South (solid gate doors keep cars off the pitch)
  ];
  for (const [ax, az, bx, bz] of perimWalls) {
    wallColliders.push({
      ax: cx + ax,
      ay: cy,
      az: cz + az,
      bx: cx + bx,
      by: cy,
      bz: cz + bz,
      halfThickness: 0.55,
      minYOffset: -0.5,
      maxYOffset: 6.5,
    });
  }

  unitBox.dispose();
  unitCyl.dispose();

  const plasterMap = getNanoPlasterTexture();
  const masonryMap = getMasonryDetailTexture();

  const emit = (
    geos: THREE.BufferGeometry[],
    color: string,
    roughness = 0.88,
    metalness = 0.04,
    castShadow = true,
    emissive?: string,
    emissiveIntensity = 0.6,
    transparent = false,
    opacity = 1,
    map?: THREE.Texture,
  ): void => {
    if (geos.length === 0) return;
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      flatShading: true,
      ...(map ? { map } : {}),
      ...(emissive ? { emissive, emissiveIntensity } : {}),
      ...(transparent ? { transparent, opacity } : {}),
    });
    addMergedMesh(parent, geos, mat, castShadow, true, Boolean(map), map ? 0.22 : undefined);
  };

  emit(grassDark, '#43a341', 0.94, 0, false);
  emit(grassLight, '#54ba4f', 0.94, 0, false);
  emit(whiteLines, '#f4f6f8', 0.8, 0, false);
  emit(trackGeos, '#ba5541', 0.92, 0, false, undefined, 0, false, 1, plasterMap);
  emit(concreteGeos, '#d6dbe0', 0.88, 0.03, true, undefined, 0, false, 1, masonryMap);
  emit(roofWhiteGeos, '#f3f5f8', 0.78, 0.06, true, undefined, 0, false, 1, plasterMap);
  emit(steelGeos, '#3f4a57', 0.5, 0.5, true);
  emit(teamRedGeos, '#cc4337', 0.82, 0.04, true);
  emit(teamNavyGeos, '#2e4766', 0.82, 0.06, true);
  emit(seatGoldGeos, '#e8b343', 0.82, 0.04, true);
  emit(netGeos, '#eef3f7', 0.6, 0, false, undefined, 0, true, 0.52);
  emit(floodGlowGeos, '#fff6d6', 0.2, 0.1, false, '#ffe79e', 1.4);
  emit(screenGlowGeos, '#52d6e0', 0.22, 0.1, false, '#38c5d4', 0.85);

  // Subtle exterior plaza bollards flanking the South gate
  for (const bx of [-4.0, 4.0]) {
    colliders.push({ x: cx + bx, z: cz + 20.4, radius: 0.45, minY: ROAD_BASE_Y - 0.5, maxY: 3 });
  }

  scene.add(parent);
  return { colliders, wallColliders };
}
