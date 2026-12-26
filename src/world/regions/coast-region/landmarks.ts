import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { buildInstancedMesh } from '../../shared/foliageFactory';
import {
  createSeededRandom,
  getRoadProximity,
  getTerrainHeight,
  isNearPoint,
  LIGHTHOUSE_HEADLAND,
  WATER_LEVEL,
} from '../../terrainMath';

const TAU = Math.PI * 2;

interface CoastLandmarksRig {
  colliders: CircleCollider[];
  update: (elapsed: number, reducedMotion: boolean) => void;
}

interface Site {
  x: number;
  y: number;
  z: number;
}

function createV3Shapes() {
  const gable = new THREE.Shape();
  gable.moveTo(-0.5, -0.5);
  gable.lineTo(0.5, -0.5);
  gable.lineTo(0, 0.5);
  gable.closePath();
  return {
    box: new THREE.BoxGeometry(),
    roof: new THREE.ExtrudeGeometry(gable, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5),
    post: new THREE.CylinderGeometry(1, 1, 1, 8),
    cone: new THREE.ConeGeometry(1, 1, 7),
    rock: new THREE.IcosahedronGeometry(1),
    drum: new THREE.CylinderGeometry(0.86, 1, 1, 12),
    leaf: new THREE.OctahedronGeometry(1).translate(0, 0, 1),
  };
}

type V3Shape = keyof ReturnType<typeof createV3Shapes>;

/** A warm rotating lens with a soft edge, copied from v3 landmarks. */
function createRotatingLens(): THREE.Mesh {
  const pixels = new Uint8Array(32 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const r = Math.hypot(x - 15.5, y - 15.5) / 16;
      pixels.set([255, 255, 255, 255 * Math.max(0, 1 - r) ** 2.5], 4 * (32 * y + x));
    }
  }
  const map = new THREE.DataTexture(pixels, 32, 32);
  map.minFilter = THREE.LinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;

  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      color: '#ffc25b',
      map,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  glow.scale.setScalar(11);
  glow.position.z = 2.25;

  const lamp = new THREE.Mesh(
    new THREE.CylinderGeometry(1.69, 1.69, 3.04, 12),
    new THREE.MeshBasicMaterial({ color: '#ffa634' }),
  );
  const lens = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.85, 1),
    new THREE.MeshBasicMaterial({ color: '#fffbe0' }),
  );
  lens.position.z = 1.34;
  lamp.add(lens, glow);
  return lamp;
}

/** Builds the v3 coastal Lighthouse, Keeper's Cottage, headland fan palms, dune boulders/grass, and offshore sailboats. */
export function createCoastLandmarks(scene: THREE.Scene): CoastLandmarksRig {
  const group = new THREE.Group();
  group.name = 'CoastLandmarks';
  const colliders: CircleCollider[] = [];

  const batches = new Map<V3Shape, { matrices: THREE.Matrix4[]; colors: THREE.Color[] }>();
  const palette = new Map<string, THREE.Color>();
  const dummy = new THREE.Object3D();

  const part = (
    shape: V3Shape,
    color: string,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    yaw = 0,
    pitch = 0,
    roll = 0,
  ) => {
    let batch = batches.get(shape);
    if (!batch) {
      batch = { matrices: [], colors: [] };
      batches.set(shape, batch);
    }
    let tint = palette.get(color);
    if (!tint) {
      tint = new THREE.Color(color);
      palette.set(color, tint);
    }
    dummy.position.set(x, y, z);
    dummy.rotation.set(pitch, yaw, roll, 'YXZ');
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    batch.matrices.push(dummy.matrix.clone());
    batch.colors.push(tint);
  };

  const frame = (site: Site, yaw: number) => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return (
      shape: V3Shape,
      color: string,
      x: number,
      y: number,
      z: number,
      sx: number,
      sy: number,
      sz: number,
      turn = 0,
      pitch = 0,
      roll = 0,
    ) =>
      part(
        shape,
        color,
        site.x + c * x + s * z,
        site.y + y,
        site.z + c * z - s * x,
        sx,
        sy,
        sz,
        yaw + turn,
        pitch,
        roll,
      );
  };

  const addFanPalm = (p: Site, size: number, yaw: number) => {
    const shape = frame(p, yaw);
    const s = size;
    shape('post', '#865235', 0, 0.75 * s, 0, 0.31 * s, 4.5 * s, 0.31 * s, 0, 0, -0.18);
    shape('post', '#a67140', 0.8 * s, 4.53 * s, 0, 0.24 * s, 3.4 * s, 0.24 * s, 0, 0, -0.25);
    shape('rock', '#704124', 1.19 * s, 5.96 * s, 0, 0.65 * s, 0.64 * s, 0.66 * s);
    for (let i = 0; i < 9; i++) {
      const a = (i * TAU) / 9;
      const upper = i % 2 === 0;
      const reach = upper ? 1.52 : 1.88;
      const rise = upper ? 0.95 : 0.24;
      shape(
        'leaf',
        upper ? '#91b637' : '#487836',
        1.2 * s,
        6.14 * s,
        0,
        0.88 * s,
        0.32 * s,
        1.39 * s,
        a,
        -Math.atan2(rise, reach),
      );
      shape(
        'leaf',
        upper ? '#77a839' : '#3c7132',
        (1.2 + reach * Math.sin(a)) * s,
        (6.14 + rise) * s,
        reach * Math.cos(a) * s,
        0.71 * s,
        0.29 * s,
        1.24 * s,
        a,
        upper ? 0.34 : 0.86,
      );
    }
  };

  // ---- 1. Lighthouse Tower (from v3 landmarks.ts) ----
  const lx = LIGHTHOUSE_HEADLAND.x;
  const lz = LIGHTHOUSE_HEADLAND.z;
  const lSite: Site = { x: lx, y: getTerrainHeight(lx, lz), z: lz };
  const tower = frame(lSite, 2.55);
  const white = '#fff5dc';
  const red = '#df4733';
  const iron = '#264050';

  tower('post', '#786f60', 0, -2.25, 0, 4.85, 6, 4.85);
  tower('post', '#ccb79a', 0, 0.64, 0, 5, 0.29, 5);
  for (let i = 0; i < 5; i++) {
    const r = 3.75 * 0.86 ** i;
    tower('drum', i % 2 ? red : white, 0, 2.75 + i * 4, 0, r, 4.02, r);
    if (i % 2 === 0 && i > 0) {
      tower('box', iron, 0, 2.75 + i * 4, r * 0.88, 0.59, 1.16, 0.26);
    }
  }
  tower('box', iron, 0, 2, 3.54, 1.45, 2.65, 0.32);
  tower('box', red, 0, 3.47, 3.66, 1.92, 0.18, 0.92);
  tower('post', red, 0, 20.47, 0, 2.65, 0.47, 2.65);
  tower('post', iron, 0, 20.95, 0, 3.24, 0.55, 3.24);
  tower('post', iron, 0, 24.3, 0, 2.05, 0.34, 2.05);
  tower('cone', red, 0, 25.44, 0, 2.39, 2.03, 2.39);
  tower('post', iron, 0, 27.1, 0, 0.11, 1.68, 0.11);
  for (let i = 0; i < 12; i++) {
    const angle = (TAU * i) / 12;
    const x = Math.sin(angle);
    const z = Math.cos(angle);
    tower('post', iron, x * 3, 21.79, z * 3, 0.059, 1.18, 0.059);
    tower('box', iron, x * 3, 22.37, z * 3, 1.69, 0.085, 0.085, angle);
    if (i % 2 === 0) {
      tower('post', iron, x * 1.76, 22.7, z * 1.76, 0.085, 3, 0.085);
    }
  }
  colliders.push({ x: lSite.x, z: lSite.z, radius: 4.6, minY: lSite.y - 3, maxY: lSite.y + 28 });

  const lamp = createRotatingLens();
  lamp.position.set(lSite.x, lSite.y + 22.7, lSite.z);
  lamp.rotation.y = 2.45;
  group.add(lamp);

  // ---- 2. Keeper's Cottage (from v3 coast.ts) ----
  const cx = lx - 9;
  const cz = lz - 14;
  const cSite: Site = { x: cx, y: getTerrainHeight(cx, cz), z: cz };
  const house = frame(cSite, 2.25);
  const chalk = '#fff3d9';
  const cedar = '#704837';
  const tile = '#c44726';
  const teal = '#27656a';

  house('box', '#a98b69', 0, -1.45, 0, 8.95, 4, 7.5);
  house('box', chalk, 0, 2.48, 0, 8.48, 3.92, 7.16);
  house('roof', chalk, 0, 5.54, 0, 8.48, 2.24, 7.16);
  for (const side of [-1, 1] as const) {
    house('box', tile, side * 2.46, 5.48, 0, 5.66, 0.32, 8.36, 0, 0, -side * 0.49);
    house('box', cedar, side * 4.9, 4.04, 0, 0.24, 0.28, 8.38);
    const wx = side * 2.6;
    house('box', '#344958', wx, 2.52, 3.61, 1.25, 1.51, 0.14);
    house('box', chalk, wx, 2.52, 3.7, 0.09, 1.51, 0.06);
    house('box', chalk, wx, 2.52, 3.7, 1.25, 0.09, 0.06);
    house('box', cedar, wx, 1.71, 3.73, 1.59, 0.16, 0.51);
    for (const sign of [-1, 1] as const) {
      house('box', teal, wx + sign * 0.93, 2.52, 3.65, 0.51, 1.48, 0.14);
      house('box', teal, 4.26 * side, 2.45, sign * 1.67, 0.16, 1.5, 1.24);
    }
  }
  house('box', tile, 0, 6.82, 0, 0.34, 0.26, 8.46);
  house('box', '#db8757', -2.31, 6.41, -1.76, 0.96, 2.97, 0.93);
  house('box', cedar, -2.31, 7.87, -1.76, 1.16, 0.34, 1.11);
  house('box', teal, 0, 1.78, 3.63, 1.37, 2.58, 0.19);
  house('box', '#ffcf82', 0, 2.39, 3.75, 0.91, 0.83, 0.08);
  house('box', '#ddbd94', 0, 0.17, 4, 2.45, 0.61, 1.24);
  house('box', tile, 0, 3.34, 4.05, 2.29, 0.21, 1.38, 0, 0.19);
  colliders.push({ x: cSite.x, z: cSite.z, radius: 5.08, minY: cSite.y - 3, maxY: cSite.y + 8 });

  // ---- 3. Headland Fan Palms, Dune Grass & Sandstone Boulders (from v3 coast.ts) ----
  const rand = createSeededRandom(32852);
  const headlandPalms: readonly [number, number, number, number][] = [
    [lx - 15, lz - 20, 1.1, 1.03],
    [lx - 18, lz - 7, 1.42, -0.48],
    [lx + 12, lz - 13, 1.24, -0.63],
    [lx + 16, lz - 2, 1.02, 0.92],
  ];
  for (const [px, pz, scale, yaw] of headlandPalms) {
    const py = getTerrainHeight(px, pz);
    if (py < WATER_LEVEL + 0.7) continue;
    if (getRoadProximity(px, pz).distance < 8.5) continue;
    if (isNearPoint(px, pz, lx, lz, 6.2) || isNearPoint(px, pz, cx, cz, 6.2)) continue;
    addFanPalm({ x: px, y: py, z: pz }, scale, yaw);
    colliders.push({ x: px, z: pz, radius: 0.5 * scale, minY: py - 2, maxY: py + 6.7 * scale });
  }

  const duneGrass = (x: number, z: number, size: number) => {
    const road = getRoadProximity(x, z);
    if (road.distance < road.halfWidth + 2.5) return;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.5) return;
    const turn = rand() * TAU;
    for (let i = 0; i < 7; i++) {
      const a = turn + (i * TAU) / 7;
      const s = size * (0.75 + rand() * 0.5);
      part(
        'leaf',
        i % 2 ? '#92a63a' : '#727e2d',
        x,
        y - 0.15,
        z,
        0.15 * s,
        0.09 * s,
        0.65 * s,
        a,
        -0.68 - rand() * 0.88,
      );
    }
  };

  const boulder = (x: number, z: number, size: number) => {
    const road = getRoadProximity(x, z);
    if (road.distance < road.halfWidth + 2.6) return;
    if (isNearPoint(x, z, lx, lz, 6.0) || isNearPoint(x, z, cx, cz, 6.0)) return;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.25) return;
    part(
      'rock',
      rand() < 0.5 ? '#c18a5d' : '#dcb27d',
      x,
      y,
      z,
      size * 1.24,
      size * 1.16,
      size,
      rand() * TAU,
      0,
      rand() * 0.53,
    );
    if (size > 0.84) {
      colliders.push({ x, z, radius: size * 0.94, minY: y - 2, maxY: y + size });
    }
  };

  const headlandClusters: readonly [number, number][] = [
    [lx - 17, lz - 13],
    [lx - 15, lz + 4],
    [lx - 6, lz + 13],
    [lx + 8, lz + 12],
    [lx + 15, lz + 3],
    [lx + 10, lz - 16],
    [lx - 2, lz - 21],
  ];
  for (const [bx, bz] of headlandClusters) {
    boulder(bx, bz, 1.3 + rand() * 1.2);
    for (let n = 0; n < 8; n++) {
      const a = rand() * TAU;
      const r = 2.4 + rand() * 4.4;
      const u = bx + r * Math.cos(a);
      const v = bz + r * Math.sin(a);
      if (n % 3 === 0) boulder(u, v, 0.48 + rand() * 0.85);
      else duneGrass(u, v, 0.64 + rand() * 0.55);
    }
  }

  // ---- 4. Offshore Coastal Sailboats (from v3 coast.ts) ----
  const addSailboat = (x: number, z: number, yaw: number, sail: boolean) => {
    if (getTerrainHeight(x, z) > WATER_LEVEL - 1.0) return;
    const boat = frame({ x, y: WATER_LEVEL, z }, yaw);
    const length = sail ? 5.15 : 3.28;
    boat('rock', sail ? '#b73e27' : '#167d86', 0, 0.21, 0, length, 0.97, 1.67);
    boat('rock', '#fff2d4', 0, 0.65, 0, length * 1.05, 0.56, 1.74);
    boat('rock', '#664438', 0, 0.86, 0, length * 0.85, 0.43, 1.4);
    for (const end of [-1, 1] as const) {
      boat('box', '#b17a45', end * 1.23, 1.19, 0, 0.55, 0.15, 2.25);
    }
    if (sail) {
      boat('roof', '#fff7d9', 0, 5.08, 0, 6.51, 7.43, 0.11);
      boat('post', '#865237', 0, 4.92, 0, 0.082, 8.56, 0.24);
      boat('leaf', '#d3381e', 0, 8.82, 0, 0.06, 0.43, 1.14, Math.PI / 2);
    }
    colliders.push({
      x,
      z,
      radius: sail ? 3.32 : 2.12,
      minY: WATER_LEVEL - 2,
      maxY: WATER_LEVEL + 1.32,
    });
  };

  addSailboat(54, 286, 0.7, true);
  addSailboat(116, 282, 0.31, false);
  addSailboat(96, 312, -0.59, true);
  addSailboat(-46, 278, -0.51, true);
  addSailboat(-24, 314, 1.03, true);
  addSailboat(138, 294, -0.25, true);

  // ---- 5. Coastal Sandbar Beach Parasols, Surfboard Stands & Cove Lounge Decks ----
  for (const [bx, bz, yaw, colA, colB] of [
    [39, 212, 0.4, '#e0533c', '#f8f2e2'],
    [45, 206, -0.3, '#2d8b9e', '#f8f2e2'],
    [-26, 228, 0.5, '#e89d35', '#f8f2e2'],
    [-19, 232, -0.2, '#e0533c', '#2d8b9e'],
  ] as const) {
    const road = getRoadProximity(bx, bz);
    if (road.distance < road.halfWidth + 4.0) continue;
    const by = getTerrainHeight(bx, bz);
    if (by < WATER_LEVEL + 0.35) continue;
    const umbrella = frame({ x: bx, y: by, z: bz }, yaw);
    umbrella('post', '#704837', 0, 1.25, 0, 0.06, 2.5, 0.06);
    umbrella('roof', colA, 0, 2.52, 0, 2.5, 0.55, 2.5, 0);
    umbrella('box', '#c8a675', 0, 0.16, 0.9, 1.65, 0.16, 0.75, 0.1);
    umbrella('box', colB, 0, 0.25, 0.9, 1.4, 0.08, 0.62, 0.1);
    umbrella('box', colA, 1.25, 0.85, -0.35, 0.14, 1.75, 0.48, 0, 0, -0.18);
    colliders.push({ x: bx, z: bz, radius: 0.95, minY: by - 0.5, maxY: by + 2.8 });
  }

  const shapes = createV3Shapes();
  const flatMat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
  for (const [shape, batch] of batches) {
    const mesh = buildInstancedMesh(shapes[shape], flatMat, batch.matrices, batch.colors);
    if (mesh) {
      mesh.name = `V3 Coast ${shape}`;
      mesh.frustumCulled = true;
      group.add(mesh);
    }
  }

  scene.add(group);

  return {
    colliders,
    update(elapsed, reducedMotion) {
      lamp.rotation.y = reducedMotion ? 2.45 : 2.45 + elapsed * 0.81;
    },
  };
}
