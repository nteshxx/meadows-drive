import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { getMasonryDetailTexture, getNanoPlasterTexture } from '../../shared/detailTextures';
import type { PropPlacement } from '../../shared/foliageFactory';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import { ROAD_BASE_Y } from '../../terrainMath';

export type BungalowArchetype =
  | 'mediterranean'
  | 'modern-glass'
  | 'california-ranch'
  | 'coastal-pavilion'
  | 'contemporary-compound';

export interface BungalowLotSpec {
  x: number;
  z: number;
  /** Yaw in radians; local +Z faces the adjacent street. */
  yaw: number;
  archetype: BungalowArchetype;
  /** Optional sandy lot floor for beachfront properties. */
  sandyLot?: boolean;
  /** Optional scale multiplier around 1.0 (multiplied by 1.5x base lot scale). */
  scale?: number;
}

export interface BungalowsBuildResult {
  colliders: CircleCollider[];
  palmPlacements: PropPlacement[];
}

const BASE_LOT_SCALE = 1.32;

interface MaterialBuckets {
  stuccoCream: THREE.BufferGeometry[];
  whiteWall: THREE.BufferGeometry[];
  charcoalWall: THREE.BufferGeometry[];
  cedarTan: THREE.BufferGeometry[];
  concreteGray: THREE.BufferGeometry[];
  stackedStone: THREE.BufferGeometry[];
  terracottaRoof: THREE.BufferGeometry[];
  terracottaPatio: THREE.BufferGeometry[];
  brownShingle: THREE.BufferGeometry[];
  tealTrim: THREE.BufferGeometry[];
  darkTrim: THREE.BufferGeometry[];
  woodDeck: THREE.BufferGeometry[];
  patioStone: THREE.BufferGeometry[];
  poolWater: THREE.BufferGeometry[];
  glass: THREE.BufferGeometry[];
  solarPanel: THREE.BufferGeometry[];
  hedgeGreen: THREE.BufferGeometry[];
  lawnGreen: THREE.BufferGeometry[];
  sandLot: THREE.BufferGeometry[];
  tennisGreen: THREE.BufferGeometry[];
  whiteLine: THREE.BufferGeometry[];
  carRed: THREE.BufferGeometry[];
  carWhite: THREE.BufferGeometry[];
  carBlue: THREE.BufferGeometry[];
}

function createBuckets(): MaterialBuckets {
  return {
    stuccoCream: [],
    whiteWall: [],
    charcoalWall: [],
    cedarTan: [],
    concreteGray: [],
    stackedStone: [],
    terracottaRoof: [],
    terracottaPatio: [],
    brownShingle: [],
    tealTrim: [],
    darkTrim: [],
    woodDeck: [],
    patioStone: [],
    poolWater: [],
    glass: [],
    solarPanel: [],
    hedgeGreen: [],
    lawnGreen: [],
    sandLot: [],
    tennisGreen: [],
    whiteLine: [],
    carRed: [],
    carWhite: [],
    carBlue: [],
  };
}

/** Builds all 5 refined luxury bungalow lot archetypes at 1.5x scale, merged by material for 60 FPS. */
export function buildBungalowEstates(
  parent: THREE.Group,
  lots: readonly BungalowLotSpec[],
): BungalowsBuildResult {
  const colliders: CircleCollider[] = [];
  const palmPlacements: PropPlacement[] = [];
  if (lots.length === 0) return { colliders, palmPlacements };

  const b = createBuckets();

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const hipRoofGeo = new THREE.ConeGeometry(0.72, 1, 4);
  hipRoofGeo.rotateY(Math.PI * 0.25);
  hipRoofGeo.translate(0, 0.5, 0);

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-0.5, 0);
  gableShape.lineTo(0.5, 0);
  gableShape.lineTo(0, 1);
  gableShape.closePath();
  const unitGable = new THREE.ExtrudeGeometry(gableShape, { depth: 1, bevelEnabled: false });
  unitGable.translate(0, 0, -0.5);
  unitGable.computeVertexNormals();

  const shrubGeo = new THREE.IcosahedronGeometry(0.5, 0);
  const cypressGeo = new THREE.ConeGeometry(0.45, 2.2, 6);
  const umbrellaGeo = new THREE.ConeGeometry(0.85, 0.35, 6);

  const rootMat = new THREE.Matrix4();
  const localMat = new THREE.Matrix4();
  const worldMat = new THREE.Matrix4();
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
    localMat.compose(pos.set(lx, ly, lz), quat, scl.set(sx, sy, sz));
    worldMat.multiplyMatrices(rootMat, localMat);
    pushTransformedGeometry(bucket, unitBox, worldMat);
  };

  const pushGeo = (
    bucket: THREE.BufferGeometry[],
    geo: THREE.BufferGeometry,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    ry = 0,
  ): void => {
    euler.set(0, ry, 0);
    quat.setFromEuler(euler);
    localMat.compose(pos.set(lx, ly, lz), quat, scl.set(sx, sy, sz));
    worldMat.multiplyMatrices(rootMat, localMat);
    pushTransformedGeometry(bucket, geo, worldMat);
  };

  const addWorldPalm = (lx: number, lz: number, lotScale: number, pScale: number): void => {
    const wp = new THREE.Vector3(lx, 0, lz).applyMatrix4(rootMat);
    palmPlacements.push({
      x: wp.x,
      y: ROAD_BASE_Y,
      z: wp.z,
      scale: (pScale * lotScale) / BASE_LOT_SCALE,
      yaw: (lx * 1.7 + lz * 2.3) % (Math.PI * 2),
    });
  };

  const addLotPerimeterWall = (
    wallBucket: THREE.BufferGeometry[],
    w: number,
    d: number,
    gateOffsetX: number,
    gateHalfW: number,
    addGateBars = false,
  ): void => {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const wallH = 0.72;
    const wallY = wallH * 0.5;
    pushBox(wallBucket, 0, wallY, -hd, w + 0.25, wallH, 0.26);
    pushBox(wallBucket, -hw, wallY, 0, 0.26, wallH, d);
    pushBox(wallBucket, hw, wallY, 0, 0.26, wallH, d);

    const leftEnd = gateOffsetX - gateHalfW;
    const rightStart = gateOffsetX + gateHalfW;
    const leftLen = leftEnd - -hw;
    const rightLen = hw - rightStart;
    if (leftLen > 0.4) {
      pushBox(wallBucket, -hw + leftLen * 0.5, wallY, hd, leftLen, wallH, 0.26);
    }
    if (rightLen > 0.4) {
      pushBox(wallBucket, rightStart + rightLen * 0.5, wallY, hd, rightLen, wallH, 0.26);
    }
    pushBox(wallBucket, leftEnd, 0.52, hd, 0.4, 1.04, 0.4);
    pushBox(wallBucket, rightStart, 0.52, hd, 0.4, 1.04, 0.4);

    if (addGateBars) {
      pushBox(b.darkTrim, gateOffsetX, 0.55, hd, gateHalfW * 1.8, 0.08, 0.06);
      pushBox(b.darkTrim, gateOffsetX, 0.25, hd, gateHalfW * 1.8, 0.08, 0.06);
    }
    if (leftLen > 0.8) {
      pushBox(b.hedgeGreen, -hw + leftLen * 0.5, 0.4, hd - 0.34, leftLen - 0.4, 0.72, 0.42);
    }
    if (rightLen > 0.8) {
      pushBox(
        b.hedgeGreen,
        rightStart + rightLen * 0.5,
        0.4,
        hd - 0.34,
        rightLen - 0.4,
        0.72,
        0.42,
      );
    }
  };

  const addPool = (lx: number, lz: number, pw: number, pd: number, withUmbrella = false): void => {
    pushBox(b.patioStone, lx, 0.08, lz, pw + 0.72, 0.14, pd + 0.72);
    pushBox(b.tealTrim, lx, 0.11, lz, pw + 0.22, 0.12, pd + 0.22);
    pushBox(b.poolWater, lx, 0.135, lz, pw, 0.08, pd);
    // Pool entry steps & underwater tile ledge
    pushBox(b.whiteWall, lx - pw * 0.38, 0.115, lz - pd * 0.32, 0.65, 0.08, 0.65);
    pushBox(b.whiteWall, lx + pw * 0.4, 0.1, lz, 0.12, 0.06, pd * 0.65);
    // Two sun loungers + side table + glowing pool-edge bollard lamp
    for (const dx of [-pw * 0.28, pw * 0.28]) {
      pushBox(b.whiteWall, lx + dx, 0.2, lz + pd * 0.5 + 0.82, 0.64, 0.14, 1.38);
      pushBox(b.whiteWall, lx + dx, 0.32, lz + pd * 0.5 + 1.32, 0.62, 0.18, 0.35, -0.35, 0, 0);
    }
    pushBox(b.darkTrim, lx - pw * 0.5 - 0.5, 0.32, lz + pd * 0.5 + 0.35, 0.16, 0.52, 0.16);
    pushBox(b.glass, lx - pw * 0.5 - 0.5, 0.64, lz + pd * 0.5 + 0.35, 0.18, 0.14, 0.18);
    if (withUmbrella) {
      pushBox(b.darkTrim, lx, 0.75, lz + pd * 0.5 + 0.9, 0.07, 1.35, 0.07);
      pushGeo(b.whiteWall, umbrellaGeo, lx, 1.48, lz + pd * 0.5 + 0.9, 1.0, 1.0, 1.0);
    }
  };

  const addParkedCar = (lx: number, lz: number, idx: number): void => {
    const carBucket = idx % 3 === 0 ? b.carWhite : idx % 3 === 1 ? b.carRed : b.carBlue;
    pushBox(carBucket, lx, 0.34, lz, 1.38, 0.42, 2.85);
    pushBox(carBucket, lx, 0.66, lz - 0.1, 1.18, 0.34, 1.4);
    pushBox(b.glass, lx, 0.67, lz - 0.1, 1.22, 0.26, 1.22);
    pushBox(b.charcoalWall, lx, 0.15, lz, 1.44, 0.18, 2.45);
  };

  const addTennisCourt = (lx: number, lz: number, cw: number, cd: number, fenced = true): void => {
    pushBox(b.tennisGreen, lx, 0.06, lz, cw, 0.1, cd);
    pushBox(b.whiteLine, lx, 0.12, lz, cw - 0.4, 0.02, 0.07);
    pushBox(b.whiteLine, lx, 0.12, lz - cd * 0.43, cw - 0.4, 0.02, 0.07);
    pushBox(b.whiteLine, lx, 0.12, lz + cd * 0.43, cw - 0.4, 0.02, 0.07);
    pushBox(b.whiteLine, lx - cw * 0.43, 0.12, lz, 0.07, 0.02, cd - 0.4);
    pushBox(b.whiteLine, lx + cw * 0.43, 0.12, lz, 0.07, 0.02, cd - 0.4);
    pushBox(b.whiteWall, lx, 0.36, lz, cw - 0.5, 0.45, 0.05);
    if (fenced) {
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          pushBox(b.darkTrim, lx + sx * cw * 0.49, 0.68, lz + sz * cd * 0.49, 0.08, 1.25, 0.08);
        }
        pushBox(b.darkTrim, lx + sx * cw * 0.49, 1.26, lz, 0.06, 0.06, cd);
      }
      pushBox(b.darkTrim, lx, 1.26, lz - cd * 0.49, cw, 0.06, 0.06);
      pushBox(b.darkTrim, lx, 1.26, lz + cd * 0.49, cw, 0.06, 0.06);
    }
  };

  for (let i = 0; i < lots.length; i++) {
    const spec = lots[i];
    if (!spec) continue;
    const s = (spec.scale ?? 1.0) * BASE_LOT_SCALE;

    euler.set(0, spec.yaw, 0);
    quat.setFromEuler(euler);
    rootMat.compose(pos.set(spec.x, ROAD_BASE_Y, spec.z), quat, scl.set(s, s, s));

    const lotW = 14.4;
    const lotD = 14.4;

    pushBox(spec.sandyLot ? b.sandLot : b.lawnGreen, 0, 0.015, 0, lotW, 0.04, lotD);

    switch (spec.archetype) {
      case 'mediterranean': {
        addLotPerimeterWall(b.stuccoCream, lotW, lotD, -3.6, 1.9, true);
        pushBox(b.patioStone, -3.6, 0.04, 4.4, 3.4, 0.05, 5.4);
        pushBox(b.terracottaPatio, 1.5, 0.05, 1.8, 7.6, 0.06, 6.2);

        // Two-story Mediterranean main wing + stacked-stone plinth & belvedere cornice
        pushBox(b.stackedStone, -0.6, 0.22, -3.8, 8.9, 0.44, 4.5);
        pushBox(b.stuccoCream, -0.6, 2.05, -3.8, 8.6, 4.1, 4.2);
        pushBox(b.stuccoCream, -0.6, 4.08, -3.8, 8.95, 0.16, 4.55);
        pushGeo(b.terracottaRoof, hipRoofGeo, -0.6, 4.15, -3.8, 9.3, 1.55, 4.9);
        pushBox(b.stuccoCream, -3.2, 2.7, -4.1, 2.8, 5.4, 2.8);
        pushBox(b.stuccoCream, -3.2, 5.38, -4.1, 3.05, 0.16, 3.05);
        pushGeo(b.terracottaRoof, hipRoofGeo, -3.2, 5.45, -4.1, 3.4, 1.25, 3.4);

        // East courtyard wing & west garage wing with slatted cedar door panels
        pushBox(b.stuccoCream, 4.0, 1.6, -0.6, 3.4, 3.2, 4.8);
        pushGeo(b.terracottaRoof, hipRoofGeo, 4.0, 3.2, -0.6, 4.1, 1.2, 5.4);
        pushBox(b.stuccoCream, -4.2, 1.2, -0.4, 3.1, 2.4, 3.6);
        pushGeo(b.terracottaRoof, hipRoofGeo, -4.2, 2.4, -0.4, 3.7, 0.95, 4.2);
        pushBox(b.cedarTan, -4.2, 0.95, 1.42, 2.0, 1.75, 0.12);
        for (const gy of [0.55, 0.95, 1.35]) {
          pushBox(b.darkTrim, -4.2, gy, 1.49, 1.9, 0.05, 0.04);
        }

        // Shaded arcade colonnade pillars, cornice molding & recessed arched window mullions
        pushBox(b.stuccoCream, 0.4, 2.15, -1.2, 6.2, 0.18, 1.1);
        pushBox(b.darkTrim, 0.4, 2.56, -0.68, 6.2, 0.62, 0.06);
        for (const cx of [-2.4, -0.5, 1.4, 3.3]) {
          pushBox(b.stackedStone, cx, 0.25, -0.75, 0.42, 0.46, 0.42);
          pushBox(b.stuccoCream, cx, 1.1, -0.75, 0.28, 1.9, 0.28);
          pushBox(b.glass, cx - 0.6, 1.15, -1.68, 0.85, 1.55, 0.1);
          pushBox(b.darkTrim, cx - 0.6, 1.15, -1.62, 0.08, 1.55, 0.06);
          pushBox(b.glass, cx - 0.6, 3.05, -1.68, 0.85, 1.15, 0.1);
        }
        // Chimney + stone cap + garden cypress planters + patio dining table & chairs
        pushBox(b.stackedStone, 1.6, 4.4, -4.4, 0.64, 1.45, 0.64);
        pushBox(b.patioStone, 1.6, 5.15, -4.4, 0.82, 0.14, 0.82);
        for (const sx of [-5.2, 5.2]) {
          pushBox(b.stackedStone, sx, 0.28, 3.8, 0.9, 0.48, 0.9);
          pushGeo(b.hedgeGreen, cypressGeo, sx, 1.55, 3.8, 0.85, 1.0, 0.85);
        }
        pushBox(b.woodDeck, 3.4, 0.52, 2.6, 1.1, 0.08, 1.1);
        pushBox(b.darkTrim, 3.4, 0.28, 2.6, 0.18, 0.48, 0.18);
        for (const [dx, dz] of [
          [-0.75, 0],
          [0.75, 0],
          [0, -0.75],
          [0, 0.75],
        ] as const) {
          pushBox(b.woodDeck, 3.4 + dx, 0.28, 2.6 + dz, 0.34, 0.42, 0.34);
        }

        addPool(0.4, 2.6, 3.8, 2.4, true);
        addParkedCar(-3.6, 4.2, i);
        addWorldPalm(-5.6, 5.0, s, 0.82);
        addWorldPalm(5.6, -5.2, s, 0.86);
        break;
      }

      case 'modern-glass': {
        addLotPerimeterWall(b.whiteWall, lotW, lotD, 3.8, 1.9);
        pushBox(b.concreteGray, 3.8, 0.04, 4.5, 3.3, 0.05, 5.2);
        pushBox(b.patioStone, -1.0, 0.05, 2.2, 8.2, 0.06, 5.8);

        // 3-tier cantilevered white, stacked-stone & cedar-soffit Modern Estate
        pushBox(b.stackedStone, -3.5, 1.4, -3.5, 1.6, 2.8, 4.9);
        pushBox(b.stackedStone, -3.5, 3.6, -3.6, 1.35, 4.4, 1.45);
        pushBox(b.patioStone, -3.5, 5.85, -3.6, 1.55, 0.14, 1.65);
        pushBox(b.whiteWall, 0.4, 1.35, -3.5, 9.6, 2.7, 4.6);
        // Cantilevered lower fascia + cedar soffit overhang
        pushBox(b.darkTrim, 0.4, 2.72, -3.1, 10.6, 0.18, 5.8);
        pushBox(b.cedarTan, 0.4, 2.61, -3.1, 10.35, 0.08, 5.55);
        pushBox(b.glass, 0.4, 1.35, -1.16, 7.6, 2.0, 0.12);
        // Dark steel curtain wall mullions & horizontal transom
        pushBox(b.darkTrim, 0.4, 1.75, -1.08, 7.6, 0.09, 0.14);
        for (const mx of [-2.4, 0.0, 2.4]) {
          pushBox(b.darkTrim, mx, 1.35, -1.08, 0.14, 2.3, 0.16);
        }
        // 2nd story cantilevered box with cedar soffit + right terrace deck & balustrade posts
        pushBox(b.whiteWall, -1.5, 3.6, -3.6, 6.2, 2.0, 4.2);
        pushBox(b.darkTrim, -1.5, 4.65, -3.4, 7.1, 0.2, 5.0);
        pushBox(b.cedarTan, -1.5, 4.53, -3.4, 6.85, 0.08, 4.75);
        pushBox(b.glass, -1.5, 3.6, -1.46, 5.2, 1.5, 0.12);
        pushBox(b.darkTrim, -1.5, 3.6, -1.39, 0.12, 1.5, 0.1);
        pushBox(b.woodDeck, 3.2, 2.8, -3.5, 3.4, 0.14, 4.1);
        pushBox(b.glass, 3.2, 3.25, -1.5, 3.2, 0.72, 0.08);
        for (const rx of [1.65, 3.2, 4.75]) {
          pushBox(b.darkTrim, rx, 3.25, -1.48, 0.08, 0.76, 0.1);
        }
        pushBox(b.whiteWall, 3.2, 3.12, -3.4, 0.85, 0.25, 1.45);
        // 3rd story penthouse rooftop pavilion + overhang + cypress planter trio
        pushBox(b.whiteWall, -1.2, 5.25, -4.0, 4.2, 1.35, 3.0);
        pushBox(b.darkTrim, -1.2, 5.96, -3.9, 5.0, 0.16, 3.8);
        pushBox(b.glass, -1.2, 5.25, -2.46, 3.4, 0.95, 0.1);
        // Garage door with sleek horizontal panel ribs & driveway stepping stones
        pushBox(b.charcoalWall, 3.8, 0.98, -1.15, 2.3, 1.8, 0.14);
        for (const gy of [0.55, 0.98, 1.4]) {
          pushBox(b.darkTrim, 3.8, gy, -1.07, 2.25, 0.05, 0.05);
        }
        for (const sx of [-5.5, -4.3]) {
          pushBox(b.stackedStone, sx, 0.24, 2.6, 0.85, 0.44, 0.85);
          pushGeo(b.hedgeGreen, cypressGeo, sx, 1.45, 2.6, 0.8, 0.95, 0.8);
        }

        // Slatted poolside lounge pergola
        for (const px of [-4.7, -2.7]) {
          for (const pz of [1.2, 3.2]) {
            pushBox(b.woodDeck, px, 1.05, pz, 0.18, 2.1, 0.18);
          }
        }
        for (let slat = -2; slat <= 2; slat++) {
          pushBox(b.woodDeck, -3.7, 2.12, 2.2 + slat * 0.44, 2.3, 0.1, 0.16);
        }
        pushBox(b.whiteWall, -3.7, 0.32, 2.2, 1.3, 0.35, 0.8);

        // Manicured boxwood shrubs along front wall
        for (const sx of [-5.2, -3.8, -2.4, -1.0, 0.4]) {
          pushGeo(b.hedgeGreen, shrubGeo, sx, 0.42, 6.2, 0.75, 0.75, 0.75);
        }

        addPool(-0.3, 3.1, 4.4, 2.6, false);
        addParkedCar(3.8, 4.4, i);
        addWorldPalm(-5.6, -5.0, s, 0.88);
        addWorldPalm(5.6, 4.8, s, 0.8);
        break;
      }

      case 'california-ranch': {
        addLotPerimeterWall(b.cedarTan, lotW, lotD, -3.4, 2.0);
        pushBox(b.concreteGray, -3.4, 0.04, 4.3, 3.6, 0.05, 5.6);

        // Main low-pitched L-shaped ranch with stacked stone front wainscot
        pushBox(b.cedarTan, 0.2, 1.25, 0.1, 9.2, 2.4, 4.4);
        pushBox(b.stackedStone, 0.2, 0.55, 2.32, 9.24, 1.05, 0.14);
        pushGeo(b.brownShingle, unitGable, 0.2, 2.45, 0.1, 5.0, 1.5, 9.9, Math.PI * 0.5);
        // Side garage wing
        pushBox(b.cedarTan, -3.4, 1.2, 2.2, 3.6, 2.3, 4.0);
        pushGeo(b.brownShingle, unitGable, -3.4, 2.35, 2.2, 4.2, 1.25, 4.4);
        pushBox(b.whiteWall, -3.4, 0.98, 4.22, 2.4, 1.8, 0.12);

        // Front wrap-around covered porch with 4 timber posts
        pushBox(b.woodDeck, 2.0, 0.12, 2.8, 4.8, 0.2, 1.3);
        pushBox(b.brownShingle, 2.0, 2.25, 2.8, 5.0, 0.16, 1.4, 0.18, 0, 0);
        for (const px of [-0.1, 1.3, 2.7, 4.1]) {
          pushBox(b.whiteWall, px, 1.15, 3.3, 0.16, 2.1, 0.16);
        }
        pushBox(b.glass, 2.1, 1.4, 2.34, 2.8, 1.0, 0.1);
        pushBox(b.darkTrim, 0.55, 1.4, 2.36, 0.36, 1.02, 0.08);
        pushBox(b.darkTrim, 3.65, 1.4, 2.36, 0.36, 1.02, 0.08);
        pushBox(b.stackedStone, 1.4, 3.15, -0.5, 0.68, 1.45, 0.68);
        pushBox(b.patioStone, 1.4, 3.92, -0.5, 0.86, 0.12, 0.86);
        for (const pz of [4.2, 5.4]) {
          pushBox(b.patioStone, 1.4, 0.05, pz, 1.25, 0.06, 0.72);
        }

        // Backyard pool + fenced sports court with basketball hoop
        addPool(-2.8, -4.3, 4.0, 2.4, false);
        addTennisCourt(3.2, -4.2, 4.6, 4.2, true);
        pushBox(b.darkTrim, 3.2, 1.05, -6.2, 0.1, 2.0, 0.1);
        pushBox(b.whiteWall, 3.2, 1.95, -6.05, 0.85, 0.55, 0.08);
        addParkedCar(-3.4, 5.4, i);
        addWorldPalm(5.6, 5.2, s, 0.78);
        addWorldPalm(-5.6, -5.2, s, 0.78);
        break;
      }

      case 'coastal-pavilion': {
        addLotPerimeterWall(b.whiteWall, lotW, lotD, -3.6, 1.9);
        // Elevated boardwalk terrace & front stairs
        pushBox(b.woodDeck, 0, 0.12, -0.1, 11.4, 0.22, 10.6);
        pushBox(b.woodDeck, -3.6, 0.07, 5.5, 2.4, 0.12, 0.8);

        // Main beach pavilion with clerestory roof & signature turquoise fascia
        pushBox(b.cedarTan, 0, 1.5, -3.0, 8.2, 2.75, 4.2);
        pushBox(b.tealTrim, 0, 2.94, -3.0, 9.0, 0.22, 5.0);
        pushGeo(b.brownShingle, hipRoofGeo, 0, 3.05, -3.0, 9.2, 1.4, 5.2);
        // Clerestory monitor roof accent
        pushBox(b.whiteWall, 0, 4.2, -3.0, 3.8, 0.65, 2.2);
        pushGeo(b.brownShingle, hipRoofGeo, 0, 4.52, -3.0, 4.4, 0.7, 2.7);
        pushBox(b.glass, 0, 1.45, -0.88, 5.6, 1.8, 0.1);
        for (const px of [-3.6, -1.8, 0, 1.8, 3.6]) {
          pushBox(b.whiteWall, px, 1.5, -0.45, 0.16, 2.7, 0.16);
        }

        // Left white slatted pergola & right shaded beach cabana
        for (const px of [-4.8, -3.2]) {
          for (const pz of [0.8, 2.6]) {
            pushBox(b.whiteWall, px, 1.2, pz, 0.14, 2.2, 0.14);
          }
        }
        for (let sl = -2; sl <= 2; sl++) {
          pushBox(b.whiteWall, -4.0, 2.32, 1.7 + sl * 0.4, 1.85, 0.09, 0.14);
        }
        for (const px of [2.8, 4.6]) {
          for (const pz of [0.8, 2.8]) {
            pushBox(b.woodDeck, px, 1.22, pz, 0.16, 2.2, 0.16);
          }
        }
        pushGeo(b.brownShingle, hipRoofGeo, 3.7, 2.32, 1.8, 2.7, 0.9, 2.8);
        pushBox(b.whiteWall, 3.7, 0.42, 1.8, 1.35, 0.35, 0.85);

        addPool(-0.6, 2.3, 4.4, 2.5, true);
        addWorldPalm(-5.4, 4.8, s, 0.88);
        addWorldPalm(5.4, -4.8, s, 0.92);
        addWorldPalm(5.4, 4.8, s, 0.82);
        break;
      }

      case 'contemporary-compound': {
        addLotPerimeterWall(b.concreteGray, lotW, lotD, 3.8, 1.9);
        pushBox(b.concreteGray, 3.8, 0.04, 4.4, 3.4, 0.05, 5.2);

        // Two-tone concrete & charcoal L-volume with upper balcony
        pushBox(b.concreteGray, 0.2, 1.25, -3.6, 9.8, 2.5, 4.4);
        pushBox(b.charcoalWall, -1.2, 3.48, -3.8, 7.2, 1.95, 4.0);
        pushBox(b.concreteGray, -1.2, 4.5, -3.8, 7.45, 0.16, 4.25);
        pushBox(b.glass, -1.2, 3.45, -1.76, 5.6, 1.4, 0.1);
        pushBox(b.glass, 0.2, 1.3, -1.36, 4.8, 1.75, 0.1);
        // Upper balcony deck & glass rail
        pushBox(b.woodDeck, 3.4, 2.55, -3.6, 2.8, 0.14, 3.8);
        pushBox(b.glass, 3.4, 2.95, -1.76, 2.6, 0.65, 0.08);
        // Garage wing
        pushBox(b.concreteGray, 3.8, 1.15, -0.6, 3.4, 2.3, 3.4);
        pushBox(b.charcoalWall, 3.8, 0.95, 1.12, 2.4, 1.75, 0.12);
        // 6 angled solar panels on upper roof
        for (const sx of [-3.3, -1.9, -0.5]) {
          for (const sz of [-4.4, -3.1]) {
            pushBox(b.solarPanel, sx, 4.65, sz, 1.15, 0.08, 1.05, 0.24, 0, 0);
          }
        }

        addPool(-3.4, 2.4, 3.8, 2.4, true);
        addTennisCourt(1.4, 2.4, 4.6, 4.2, true);
        addParkedCar(3.8, 4.4, i);
        addWorldPalm(-5.6, -5.0, s, 0.84);
        addWorldPalm(5.6, -4.8, s, 0.82);
        break;
      }
    }

    // Solid building collider covering the main house footprint (driveways stay clear)
    colliders.push({
      x: spec.x,
      z: spec.z,
      radius: 4.9 * s,
    });
  }

  unitBox.dispose();
  hipRoofGeo.dispose();
  unitGable.dispose();
  shrubGeo.dispose();
  cypressGeo.dispose();
  umbrellaGeo.dispose();

  const plasterMap = getNanoPlasterTexture();
  const masonryMap = getMasonryDetailTexture();

  const emit = (
    geos: THREE.BufferGeometry[],
    color: string,
    roughness = 0.88,
    metalness = 0.03,
    castShadow = true,
    emissive?: string,
    map?: THREE.Texture,
    emissiveIntensity = 0.28,
  ): void => {
    if (geos.length === 0) return;
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      flatShading: true,
      ...(map ? { map } : {}),
      ...(emissive ? { emissive, emissiveIntensity } : {}),
    });
    addMergedMesh(parent, geos, mat, castShadow, true, Boolean(map), map ? 0.25 : undefined);
  };

  emit(b.lawnGreen, '#5cb554', 0.95, 0, false);
  emit(b.sandLot, '#e8d094', 0.95, 0, false);
  emit(b.patioStone, '#cdb99f', 0.9, 0.02, false, undefined, masonryMap);
  emit(b.terracottaPatio, '#c77f59', 0.9, 0.02, false, undefined, plasterMap);
  emit(b.concreteGray, '#c4c9cf', 0.88, 0.04, true, undefined, plasterMap);
  emit(b.stackedStone, '#8d8376', 0.94, 0.02, true, undefined, masonryMap);
  emit(b.woodDeck, '#966b43', 0.9, 0.02, true, undefined, plasterMap);
  emit(b.tennisGreen, '#3a7a56', 0.9, 0, false);
  emit(b.whiteLine, '#f4f6f8', 0.8, 0, false);
  emit(b.poolWater, '#49bce3', 0.22, 0.15, false);
  emit(b.hedgeGreen, '#3e8f42', 0.9, 0, true);
  emit(b.stuccoCream, '#f0e4cd', 0.88, 0.02, true, undefined, plasterMap);
  emit(b.whiteWall, '#f4f6f8', 0.82, 0.04, true, undefined, plasterMap);
  emit(b.charcoalWall, '#313740', 0.8, 0.08, true, undefined, plasterMap);
  emit(b.cedarTan, '#b5936c', 0.9, 0.02, true, undefined, plasterMap);
  emit(b.terracottaRoof, '#c76140', 0.84, 0.02, true, undefined, masonryMap);
  emit(b.brownShingle, '#625045', 0.88, 0.02, true, undefined, masonryMap);
  emit(b.tealTrim, '#42a3a6', 0.78, 0.05, true);
  emit(b.darkTrim, '#222830', 0.75, 0.1, true);
  emit(b.glass, '#366f8a', 0.18, 0.45, false, '#ffd573', undefined, 0.34);
  emit(b.solarPanel, '#1d3c5c', 0.25, 0.4, true);
  emit(b.carRed, '#d4493b', 0.55, 0.2, true);
  emit(b.carWhite, '#f1f3f5', 0.55, 0.2, true);
  emit(b.carBlue, '#3973a8', 0.55, 0.2, true);

  return { colliders, palmPlacements };
}
