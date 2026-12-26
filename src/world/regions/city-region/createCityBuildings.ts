import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { getMasonryDetailTexture, getNanoPlasterTexture } from '../../shared/detailTextures';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import { ROAD_BASE_Y } from '../../terrainMath';

interface BuildingBuckets {
  concrete: THREE.BufferGeometry[];
  darkMetal: THREE.BufferGeometry[];
  slateGlass: THREE.BufferGeometry[];
  warmGlass: THREE.BufferGeometry[];
  tealAccent: THREE.BufferGeometry[];
  creamStone: THREE.BufferGeometry[];
  brickRed: THREE.BufferGeometry[];
  coralWall: THREE.BufferGeometry[];
  sageWall: THREE.BufferGeometry[];
  ochreWall: THREE.BufferGeometry[];
  navyWall: THREE.BufferGeometry[];
  terracotta: THREE.BufferGeometry[];
  whiteTrim: THREE.BufferGeometry[];
  charcoal: THREE.BufferGeometry[];
  awningRed: THREE.BufferGeometry[];
  awningTeal: THREE.BufferGeometry[];
  carRed: THREE.BufferGeometry[];
  carWhite: THREE.BufferGeometry[];
  carBlue: THREE.BufferGeometry[];
}

function createBuckets(): BuildingBuckets {
  return {
    concrete: [],
    darkMetal: [],
    slateGlass: [],
    warmGlass: [],
    tealAccent: [],
    creamStone: [],
    brickRed: [],
    coralWall: [],
    sageWall: [],
    ochreWall: [],
    navyWall: [],
    terracotta: [],
    whiteTrim: [],
    charcoal: [],
    awningRed: [],
    awningTeal: [],
    carRed: [],
    carWhite: [],
    carBlue: [],
  };
}

/**
 * Builds Skyline City's urban blocks: stepped glass skyscrapers, mid-rise apartment & shopfront
 * row, Grand Metro Hotel, Starlight Cinema, EV charging hub, and multi-level parking deck.
 */
export function createCityBuildings(parent: THREE.Group): {
  colliders: CircleCollider[];
} {
  const colliders: CircleCollider[] = [];
  const b = createBuckets();

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
  const hipRoof = new THREE.ConeGeometry(0.72, 1, 4);
  hipRoof.rotateY(Math.PI * 0.25);
  hipRoof.translate(0, 0.5, 0);

  const mtx = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const euler = new THREE.Euler();

  const pushBox = (
    bucket: THREE.BufferGeometry[],
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    ry = 0,
  ): void => {
    euler.set(0, ry, 0);
    quat.setFromEuler(euler);
    mtx.compose(pos.set(x, ROAD_BASE_Y + y, z), quat, scl.set(sx, sy, sz));
    pushTransformedGeometry(bucket, unitBox, mtx);
  };

  const pushCyl = (
    bucket: THREE.BufferGeometry[],
    x: number,
    y: number,
    z: number,
    rx: number,
    h: number,
    rz: number,
  ): void => {
    quat.identity();
    mtx.compose(pos.set(x, ROAD_BASE_Y + y, z), quat, scl.set(rx * 2, h, rz * 2));
    pushTransformedGeometry(bucket, unitCyl, mtx);
  };

  const pushHip = (
    bucket: THREE.BufferGeometry[],
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
  ): void => {
    quat.identity();
    mtx.compose(pos.set(x, ROAD_BASE_Y + y, z), quat, scl.set(sx, sy, sz));
    pushTransformedGeometry(bucket, hipRoof, mtx);
  };

  const addBlockPad = (minX: number, maxX: number, minZ: number, maxZ: number): void => {
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const w = maxX - minX;
    const d = maxZ - minZ;
    pushBox(b.concrete, cx, 0.04, cz, w, 0.14, d);
  };

  const addWindowBands = (
    cx: number,
    cz: number,
    w: number,
    d: number,
    startY: number,
    floors: number,
    floorStep: number,
    glassBucket: THREE.BufferGeometry[],
    bandH = 0.85,
  ): void => {
    for (let f = 0; f < floors; f++) {
      const y = startY + f * floorStep;
      pushBox(glassBucket, cx, y, cz, w + 0.08, bandH, d - 0.8);
      pushBox(glassBucket, cx, y, cz, w - 0.8, bandH, d + 0.08);
    }
  };

  // ============================================================================
  // 1. NW BLOCK (x in [-141.2, -121.0], z in [94.4, 117.4]): Financial District
  // ============================================================================
  addBlockPad(-141.2, -121.0, 94.4, 117.4);

  // 1a. Skyline Apex Tower (NW corner)
  {
    const tx = -135.4;
    const tz = 101.6;
    // Podium lobby
    pushBox(b.creamStone, tx, 1.8, tz, 9.6, 3.6, 10.6);
    pushBox(b.slateGlass, tx, 1.6, tz, 8.2, 2.5, 10.7);
    // Main shaft + vertical curtain-wall pilasters
    pushBox(b.navyWall, tx, 10.6, tz, 8.2, 14.0, 8.6);
    addWindowBands(tx, tz, 8.2, 8.6, 5.2, 5, 2.5, b.slateGlass, 1.15);
    for (const px of [-2.4, 0, 2.4]) {
      pushBox(b.creamStone, tx + px, 10.6, tz + 4.38, 0.28, 13.8, 0.18);
      pushBox(b.creamStone, tx + px, 10.6, tz - 4.38, 0.28, 13.8, 0.18);
    }
    // Entrance vestibule canopy over South lobby
    pushBox(b.darkMetal, tx, 3.45, tz + 5.75, 5.2, 0.22, 2.2);
    pushBox(b.tealAccent, tx, 3.62, tz + 5.75, 5.35, 0.1, 2.3);
    // Upper setback & crown + rooftop helipad marking
    pushBox(b.navyWall, tx, 20.1, tz, 6.0, 5.0, 6.2);
    addWindowBands(tx, tz, 6.0, 6.2, 18.8, 2, 2.2, b.warmGlass, 1.0);
    pushBox(b.tealAccent, tx, 22.8, tz, 6.3, 0.35, 6.5);
    pushBox(b.whiteTrim, tx - 0.5, 23.02, tz - 0.8, 1.8, 0.05, 0.24);
    pushBox(b.whiteTrim, tx + 0.5, 23.02, tz - 0.8, 1.8, 0.05, 0.24);
    pushBox(b.whiteTrim, tx, 23.02, tz - 0.8, 0.24, 0.05, 1.6);
    // Rooftop spire & HVAC
    pushBox(b.darkMetal, tx + 1.4, 23.3, tz + 1.2, 1.4, 0.8, 1.4);
    pushCyl(b.whiteTrim, tx - 0.8, 25.4, tz - 0.8, 0.16, 5.0, 0.16);
    pushBox(b.tealAccent, tx - 0.8, 27.7, tz - 0.8, 0.42, 0.42, 0.42);
    colliders.push({ x: tx, z: tz, radius: 5.5, minY: -1, maxY: 28 });
  }

  // 1b. Terracotta Brick Office Building (NE corner)
  {
    const bx = -125.6;
    const bz = 101.2;
    pushBox(b.creamStone, bx, 1.4, bz, 7.6, 2.8, 9.8);
    pushBox(b.brickRed, bx, 8.4, bz, 7.2, 11.2, 9.2);
    addWindowBands(bx, bz, 7.2, 9.2, 4.4, 4, 2.4, b.warmGlass, 0.95);
    pushBox(b.creamStone, bx, 14.2, bz, 7.6, 0.45, 9.6);
    // Rooftop water tower on legs
    pushBox(b.darkMetal, bx + 1.6, 15.1, bz - 2.0, 1.2, 1.4, 1.2);
    pushCyl(b.charcoal, bx + 1.6, 16.5, bz - 2.0, 0.85, 1.6, 0.85);
    pushHip(b.darkMetal, bx + 1.6, 17.3, bz - 2.0, 1.85, 0.75, 1.85);
    colliders.push({ x: bx, z: bz, radius: 4.8, minY: -1, maxY: 18 });
  }

  // 1c. South-facing Corner Bank & Café (Midtown Main St frontage)
  {
    const kx = -131.0;
    const kz = 112.6;
    pushBox(b.creamStone, kx, 3.2, kz, 15.2, 6.4, 6.8);
    addWindowBands(kx, kz, 15.2, 6.8, 2.0, 2, 2.5, b.slateGlass, 1.1);
    pushBox(b.darkMetal, kx, 6.55, kz, 15.6, 0.35, 7.2);
    // Café striped awning facing south (z = 116)
    pushBox(b.awningRed, kx - 3.6, 2.35, kz + 3.9, 5.4, 0.16, 1.4);
    pushBox(b.awningTeal, kx + 3.6, 2.35, kz + 3.9, 5.4, 0.16, 1.4);
    colliders.push({ x: kx - 3.5, z: kz, radius: 4.2, minY: -1, maxY: 8 });
    colliders.push({ x: kx + 3.5, z: kz, radius: 4.2, minY: -1, maxY: 8 });
  }

  // ============================================================================
  // 2. NE BLOCK (x in [-77.4, -56.4], z in [94.4, 117.4]): Midtown Shops & Flats
  // ============================================================================
  addBlockPad(-77.4, -56.4, 94.4, 117.4);

  const midriseSpecs = [
    {
      x: -72.0,
      z: 100.2,
      w: 8.6,
      d: 8.8,
      h: 11.4,
      wall: b.coralWall,
      awning: b.awningTeal,
      awZ: -1,
    },
    { x: -61.8, z: 100.2, w: 8.6, d: 8.8, h: 9.2, wall: b.sageWall, awning: b.awningRed, awZ: -1 },
    { x: -72.0, z: 111.6, w: 8.6, d: 8.8, h: 10.2, wall: b.ochreWall, awning: b.awningRed, awZ: 1 },
    { x: -61.8, z: 111.6, w: 8.6, d: 8.8, h: 13.0, wall: b.navyWall, awning: b.awningTeal, awZ: 1 },
  ] as const;

  for (const m of midriseSpecs) {
    pushBox(b.creamStone, m.x, 1.45, m.z, m.w + 0.2, 2.9, m.d + 0.2);
    pushBox(m.wall, m.x, 2.9 + (m.h - 2.9) * 0.5, m.z, m.w, m.h - 2.9, m.d);
    const floors = Math.floor((m.h - 3.4) / 2.3);
    addWindowBands(m.x, m.z, m.w, m.d, 4.1, floors, 2.3, b.warmGlass, 0.88);
    // Ground-floor storefront glass & street awning
    pushBox(b.slateGlass, m.x, 1.4, m.z + m.awZ * (m.d * 0.5 + 0.08), m.w - 1.6, 1.8, 0.14);
    pushBox(m.awning, m.x, 2.55, m.z + m.awZ * (m.d * 0.5 + 0.65), m.w - 0.8, 0.16, 1.25);
    pushBox(b.whiteTrim, m.x, m.h + 0.2, m.z, m.w + 0.4, 0.4, m.d + 0.4);
    pushBox(b.darkMetal, m.x - 1.4, m.h + 0.7, m.z + 1.0, 1.5, 0.65, 1.3);
    colliders.push({ x: m.x, z: m.z, radius: 5.0, minY: -1, maxY: m.h + 1 });
  }

  // ============================================================================
  // 3. SW BLOCK (x in [-141.2, -121.0], z in [126.6, 149.4]): Horizon Tower & EV Hub
  // ============================================================================
  addBlockPad(-141.2, -121.0, 126.6, 149.4);

  // 3a. Horizon Spire Tower (Signature tallest tower visible right across the road!)
  {
    const hx = -134.8;
    const hz = 134.0;
    pushBox(b.charcoal, hx, 1.8, hz, 10.2, 3.6, 10.2);
    pushBox(b.slateGlass, hx, 1.8, hz, 9.0, 2.6, 10.3);
    // Main white & glass tower shaft
    pushBox(b.whiteTrim, hx, 13.1, hz, 8.6, 19.0, 8.6);
    addWindowBands(hx, hz, 8.6, 8.6, 5.2, 7, 2.4, b.slateGlass, 1.25);
    // Vertical glowing teal corner fins
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        pushBox(b.tealAccent, hx + sx * 4.35, 13.6, hz + sz * 4.35, 0.32, 20.0, 0.32);
      }
    }
    // Crown tier + skybox penthouse + tall beacon mast
    pushBox(b.whiteTrim, hx, 25.1, hz, 5.8, 5.0, 5.8);
    addWindowBands(hx, hz, 5.8, 5.8, 23.8, 2, 2.1, b.warmGlass, 0.95);
    pushBox(b.tealAccent, hx, 27.8, hz, 6.2, 0.4, 6.2);
    pushCyl(b.darkMetal, hx, 30.8, hz, 0.16, 5.6, 0.16);
    pushBox(b.warmGlass, hx, 33.7, hz, 0.5, 0.5, 0.5);
    colliders.push({ x: hx, z: hz, radius: 5.8, minY: -1, maxY: 34 });
  }

  // 3b. Metro East Charcoal Tower
  {
    const ex = -125.0;
    const ez = 133.5;
    pushBox(b.charcoal, ex, 8.5, ez, 6.6, 17.0, 9.2);
    addWindowBands(ex, ez, 6.6, 9.2, 2.4, 6, 2.4, b.warmGlass, 1.0);
    pushBox(b.tealAccent, ex, 17.2, ez, 6.9, 0.35, 9.5);
    colliders.push({ x: ex, z: ez, radius: 4.5, minY: -1, maxY: 18 });
  }

  // 3c. Corner Espresso & EV Charging Station (facing South Avenue z = 154)
  {
    const cx = -131.0;
    const cz = 144.8;
    // Sleek cantilevered canopy
    pushBox(b.whiteTrim, cx, 3.65, cz + 0.6, 14.5, 0.36, 6.0);
    pushBox(b.tealAccent, cx, 3.88, cz + 0.6, 14.7, 0.14, 6.2);
    // Support pillars + café kiosk on west end
    pushBox(b.ochreWall, cx - 4.4, 1.75, cz - 0.5, 4.6, 3.5, 4.4);
    pushBox(b.warmGlass, cx - 4.4, 1.85, cz + 1.74, 3.4, 1.8, 0.12);
    pushBox(b.darkMetal, cx + 4.8, 1.8, cz + 0.6, 0.36, 3.6, 0.36);
    // Two glowing EV charger pedestals
    for (const px of [cx + 0.2, cx + 2.6]) {
      pushBox(b.whiteTrim, px, 0.95, cz - 0.8, 0.55, 1.8, 0.45);
      pushBox(b.tealAccent, px, 1.25, cz - 0.55, 0.36, 0.48, 0.08);
    }
    colliders.push({ x: cx - 4.4, z: cz - 0.5, radius: 3.1, minY: -1, maxY: 4 });
    colliders.push({ x: cx + 4.8, z: cz + 0.6, radius: 0.45, minY: -1, maxY: 4 });
    colliders.push({ x: cx + 0.2, z: cz - 0.8, radius: 0.5, minY: -1, maxY: 2 });
    colliders.push({ x: cx + 2.6, z: cz - 0.8, radius: 0.5, minY: -1, maxY: 2 });
  }

  // ============================================================================
  // 4. SE BLOCK (x in [-77.4, -56.4], z in [126.6, 149.4]): Hotel, Cinema & Parking
  // ============================================================================
  addBlockPad(-77.4, -56.4, 126.6, 149.4);

  // 4a. Grand Metro Hotel
  {
    const gx = -71.8;
    const gz = 133.2;
    pushBox(b.creamStone, gx, 7.6, gz, 9.2, 15.2, 9.4);
    addWindowBands(gx, gz, 9.2, 9.4, 4.0, 5, 2.2, b.warmGlass, 0.9);
    pushBox(b.terracotta, gx, 15.4, gz, 9.6, 0.55, 9.8);
    pushHip(b.terracotta, gx, 15.65, gz, 9.4, 2.4, 9.6);
    // Porte-cochère entrance awning facing West onto East Ave (x = -82)
    pushBox(b.awningRed, gx - 5.4, 2.6, gz, 2.2, 0.25, 4.2);
    pushBox(b.whiteTrim, gx - 6.3, 1.3, gz - 1.8, 0.24, 2.6, 0.24);
    pushBox(b.whiteTrim, gx - 6.3, 1.3, gz + 1.8, 0.24, 2.6, 0.24);
    colliders.push({ x: gx, z: gz, radius: 5.5, minY: -1, maxY: 18 });
  }

  // 4b. Starlight Cinema (facing South Avenue z = 154)
  {
    const cx = -71.8;
    const cz = 144.4;
    pushBox(b.coralWall, cx, 3.6, cz, 9.2, 7.2, 7.2);
    pushBox(b.terracotta, cx, 7.45, cz, 9.5, 0.5, 7.5);
    // Glowing art-deco marquee overhanging south facade
    pushBox(b.charcoal, cx, 3.1, cz + 4.1, 6.4, 1.15, 1.4);
    pushBox(b.warmGlass, cx, 3.1, cz + 4.82, 5.8, 0.72, 0.1);
    pushBox(b.navyWall, cx, 5.4, cz + 3.65, 2.4, 3.0, 0.25);
    pushBox(b.warmGlass, cx, 5.4, cz + 3.8, 1.9, 2.4, 0.08);
    colliders.push({ x: cx, z: cz, radius: 5.0, minY: -1, maxY: 8 });
  }

  // 4c. 3-Tier Open Concrete Parking Deck
  {
    const px = -61.2;
    const pz = 138.0;
    for (let deck = 0; deck < 3; deck++) {
      const dy = 0.2 + deck * 3.1;
      pushBox(b.concrete, px, dy, pz, 7.8, 0.34, 18.6);
      // Perimeter safety parapet rails
      pushBox(b.whiteTrim, px - 3.8, dy + 0.65, pz, 0.22, 0.95, 18.6);
      pushBox(b.whiteTrim, px + 3.8, dy + 0.65, pz, 0.22, 0.95, 18.6);
      pushBox(b.whiteTrim, px, dy + 0.65, pz - 9.2, 7.8, 0.95, 0.22);
      pushBox(b.whiteTrim, px, dy + 0.65, pz + 9.2, 7.8, 0.95, 0.22);
    }
    // Corner columns
    for (const sx of [-3.6, 3.6]) {
      for (const sz of [-8.8, 0, 8.8]) {
        pushBox(b.concrete, px + sx, 3.6, pz + sz, 0.55, 7.0, 0.55);
      }
    }
    // Rooftop parked micro-cars for skyline liveliness
    const roofY = 6.4 + 0.45;
    for (let c = 0; c < 4; c++) {
      const cz = pz - 6.0 + c * 4.0;
      const carBucket = c % 3 === 0 ? b.carRed : c % 3 === 1 ? b.carWhite : b.carBlue;
      pushBox(carBucket, px - 1.6, roofY, cz, 2.3, 0.55, 1.35);
      pushBox(carBucket, px - 1.6, roofY + 0.42, cz, 1.25, 0.36, 1.15);
    }
    colliders.push({ x: px, z: pz - 4.6, radius: 4.8, minY: -1, maxY: 10 });
    colliders.push({ x: px, z: pz + 4.6, radius: 4.8, minY: -1, maxY: 10 });
  }

  unitBox.dispose();
  unitCyl.dispose();
  hipRoof.dispose();

  const plasterMap = getNanoPlasterTexture();
  const masonryMap = getMasonryDetailTexture();

  const emit = (
    geos: THREE.BufferGeometry[],
    color: string,
    roughness = 0.85,
    metalness = 0.05,
    castShadow = true,
    emissive?: string,
    emissiveIntensity = 0.3,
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
    });
    addMergedMesh(parent, geos, mat, castShadow, true, Boolean(map), map ? 0.22 : undefined);
  };

  emit(b.concrete, '#c7ccd1', 0.9, 0.03, false, undefined, 0, plasterMap);
  emit(b.darkMetal, '#343c47', 0.55, 0.45, true);
  emit(b.slateGlass, '#4a85a8', 0.2, 0.45, false, '#6cb9db', 0.28);
  emit(b.warmGlass, '#ffe9a8', 0.22, 0.25, false, '#ffd36b', 0.48);
  emit(b.tealAccent, '#32b8b5', 0.42, 0.2, true, '#3be0dc', 0.32);
  emit(b.creamStone, '#ede3cf', 0.88, 0.02, true, undefined, 0, plasterMap);
  emit(b.brickRed, '#a84f40', 0.9, 0.02, true, undefined, 0, masonryMap);
  emit(b.coralWall, '#d96b57', 0.86, 0.02, true, undefined, 0, plasterMap);
  emit(b.sageWall, '#6ca378', 0.86, 0.02, true, undefined, 0, plasterMap);
  emit(b.ochreWall, '#d9a452', 0.86, 0.02, true, undefined, 0, plasterMap);
  emit(b.navyWall, '#364d69', 0.82, 0.08, true, undefined, 0, plasterMap);
  emit(b.terracotta, '#b8533b', 0.85, 0.02, true, undefined, 0, masonryMap);
  emit(b.whiteTrim, '#f2f4f7', 0.8, 0.05, true, undefined, 0, plasterMap);
  emit(b.charcoal, '#2a3038', 0.82, 0.1, true);
  emit(b.awningRed, '#cf4638', 0.8, 0.02, true);
  emit(b.awningTeal, '#35949c', 0.8, 0.02, true);
  emit(b.carRed, '#d4493b', 0.55, 0.2, true);
  emit(b.carWhite, '#f1f3f5', 0.55, 0.2, true);
  emit(b.carBlue, '#3973a8', 0.55, 0.2, true);

  return { colliders };
}
