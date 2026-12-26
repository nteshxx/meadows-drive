import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { getMasonryDetailTexture, getNanoPlasterTexture } from '../../shared/detailTextures';
import { addMergedMesh, pushTransformedGeometry } from '../../shared/geometryMerge';
import { getTerrainHeight } from '../../terrainMath';

interface HousesResult {
  colliders: CircleCollider[];
  exclusionZones: CircleCollider[];
}

interface HouseSpec {
  x: number;
  z: number;
  lookX: number;
  lookZ: number;
  width: number;
  depth: number;
  wallHeight: number;
  roofHeight: number;
  wallColor: string;
  roofColor: string;
  hasChimney: boolean;
}

const HOUSE_SPECS: readonly HouseSpec[] = [
  // 1. Inside East loop meadow, facing west toward the main straightaway
  {
    x: 34,
    z: -16,
    lookX: 18,
    lookZ: -16,
    width: 4.8,
    depth: 4.2,
    wallHeight: 2.5,
    roofHeight: 1.85,
    wallColor: '#f4ead5',
    roofColor: '#c95642',
    hasChimney: true,
  },
  // 2. Outside East loop outer curve, facing west toward the road
  {
    x: 75,
    z: 14,
    lookX: 62,
    lookZ: 10,
    width: 5.2,
    depth: 4.4,
    wallHeight: 2.6,
    roofHeight: 1.95,
    wallColor: '#e9dfc8',
    roofColor: '#486b8a',
    hasChimney: true,
  },
  // 3. Outside East loop south bend, facing north-west toward the loop
  {
    x: 49,
    z: 58,
    lookX: 42,
    lookZ: 46,
    width: 4.6,
    depth: 4.0,
    wallHeight: 2.4,
    roofHeight: 1.75,
    wallColor: '#f2e0c4',
    roofColor: '#3f7d58',
    hasChimney: false,
  },
  // 4. Riverside cottage north-east of the bridge, facing east toward the East loop
  {
    x: 11,
    z: -42,
    lookX: 22,
    lookZ: -40,
    width: 4.4,
    depth: 3.8,
    wallHeight: 2.35,
    roofHeight: 1.8,
    wallColor: '#efe7da',
    roofColor: '#b84f3d',
    hasChimney: true,
  },
  // 5. Inside West loop meadow, facing east toward the West loop road
  {
    x: -38,
    z: 14,
    lookX: -20,
    lookZ: 14,
    width: 5.0,
    depth: 4.4,
    wallHeight: 2.55,
    roofHeight: 1.9,
    wallColor: '#f5ebd9',
    roofColor: '#3e6f8c',
    hasChimney: true,
  },
  // 6. Outside West loop south-west bend overlooking the meadow & lake
  {
    x: -48,
    z: 57,
    lookX: -40,
    lookZ: 44,
    width: 4.8,
    depth: 4.2,
    wallHeight: 2.5,
    roofHeight: 1.85,
    wallColor: '#eadbc2',
    roofColor: '#c75c46',
    hasChimney: false,
  },
  // 7. Outside West loop outer curve, facing east toward the road
  {
    x: -75,
    z: -16,
    lookX: -62,
    lookZ: -12,
    width: 5.2,
    depth: 4.4,
    wallHeight: 2.6,
    roofHeight: 2.0,
    wallColor: '#f0e4ce',
    roofColor: '#437857',
    hasChimney: true,
  },
];

function createGableRoofGeometry(
  width: number,
  height: number,
  depth: number,
): THREE.BufferGeometry {
  const hw = width * 0.5 + 0.35;
  const hd = depth * 0.5 + 0.35;
  const positions = [
    // Front gable (+Z)
    -hw,
    0,
    hd,
    hw,
    0,
    hd,
    0,
    height,
    hd,
    // Back gable (-Z)
    hw,
    0,
    -hd,
    -hw,
    0,
    -hd,
    0,
    height,
    -hd,
    // Left slope
    -hw,
    0,
    -hd,
    -hw,
    0,
    hd,
    0,
    height,
    hd,
    -hw,
    0,
    -hd,
    0,
    height,
    hd,
    0,
    height,
    -hd,
    // Right slope
    hw,
    0,
    hd,
    hw,
    0,
    -hd,
    0,
    height,
    -hd,
    hw,
    0,
    hd,
    0,
    height,
    -hd,
    0,
    height,
    hd,
    // Underside
    -hw,
    0,
    hd,
    -hw,
    0,
    -hd,
    hw,
    0,
    -hd,
    -hw,
    0,
    hd,
    hw,
    0,
    -hd,
    hw,
    0,
    hd,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Places 7 stylized low-poly houses near roads and scenic views, returning colliders and foliage exclusions. */
export function createHouses(scene: THREE.Scene): HousesResult {
  const group = new THREE.Group();
  group.name = 'Houses';

  const colliders: CircleCollider[] = [];
  const exclusionZones: CircleCollider[] = [];

  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#8f9499',
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: '#5a3d2b',
    roughness: 0.85,
    metalness: 0.05,
    flatShading: true,
  });

  const windowMat = new THREE.MeshStandardMaterial({
    color: '#ffe8a3',
    emissive: '#ffd27d',
    emissiveIntensity: 0.25,
    roughness: 0.25,
    metalness: 0.1,
    flatShading: true,
  });

  const chimneyMat = new THREE.MeshStandardMaterial({
    color: '#9e5042',
    roughness: 0.9,
    metalness: 0.02,
    flatShading: true,
  });

  const doorGeo = new THREE.BoxGeometry(0.92, 1.75, 0.12);
  const stepGeo = new THREE.BoxGeometry(1.36, 0.65, 0.56);
  const frontWindowGeo = new THREE.BoxGeometry(0.82, 0.82, 0.1);
  const sideWindowGeo = new THREE.BoxGeometry(0.1, 0.82, 0.88);

  const stoneCastGeos: THREE.BufferGeometry[] = [];
  const stoneReceiveGeos: THREE.BufferGeometry[] = [];
  const trimGeos: THREE.BufferGeometry[] = [];
  const windowGeos: THREE.BufferGeometry[] = [];
  const chimneyGeos: THREE.BufferGeometry[] = [];
  const greeneryGeos: THREE.BufferGeometry[] = [];
  const wallGeosByColor = new Map<string, THREE.BufferGeometry[]>();
  const roofGeosByColor = new Map<string, THREE.BufferGeometry[]>();

  const pushToColorBucket = (
    map: Map<string, THREE.BufferGeometry[]>,
    color: string,
    geometry: THREE.BufferGeometry,
    matrix: THREE.Matrix4,
  ): void => {
    let bucket = map.get(color);
    if (!bucket) {
      bucket = [];
      map.set(color, bucket);
    }
    pushTransformedGeometry(bucket, geometry, matrix);
  };

  const houseMatrix = new THREE.Matrix4();
  const localMatrix = new THREE.Matrix4();
  const worldMatrix = new THREE.Matrix4();
  const housePos = new THREE.Vector3();
  const localPos = new THREE.Vector3();
  const houseQuat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const identityQuat = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);

  const composeWorld = (lx: number, ly: number, lz: number): THREE.Matrix4 => {
    localPos.set(lx, ly, lz);
    localMatrix.compose(localPos, identityQuat, one);
    return worldMatrix.multiplyMatrices(houseMatrix, localMatrix);
  };

  for (const spec of HOUSE_SPECS) {
    const groundY = getTerrainHeight(spec.x, spec.z);
    const yaw = Math.atan2(spec.lookX - spec.x, spec.lookZ - spec.z);

    housePos.set(spec.x, groundY, spec.z);
    euler.set(0, yaw, 0);
    houseQuat.setFromEuler(euler);
    houseMatrix.compose(housePos, houseQuat, one);

    // Stone foundation plinth anchored into terrain so slopes never leave a corner floating
    const plinthGeo = new THREE.BoxGeometry(spec.width + 0.36, 0.9, spec.depth + 0.36);
    pushTransformedGeometry(stoneCastGeos, plinthGeo, composeWorld(0, -0.35, 0));
    plinthGeo.dispose();

    // Main walls
    const wallsGeo = new THREE.BoxGeometry(spec.width, spec.wallHeight, spec.depth);
    pushToColorBucket(
      wallGeosByColor,
      spec.wallColor,
      wallsGeo,
      composeWorld(0, 0.1 + spec.wallHeight * 0.5, 0),
    );
    wallsGeo.dispose();

    // Gable roof
    const roofGeo = createGableRoofGeometry(spec.width, spec.roofHeight, spec.depth);
    pushToColorBucket(
      roofGeosByColor,
      spec.roofColor,
      roofGeo,
      composeWorld(0, 0.1 + spec.wallHeight, 0),
    );
    roofGeo.dispose();

    // Front door, timber entry porch posts + canopy overhang, stone steps & garden path (+Z local face)
    const frontZ = spec.depth * 0.5;
    pushTransformedGeometry(trimGeos, doorGeo, composeWorld(0, 0.1 + 0.88, frontZ + 0.02));
    pushTransformedGeometry(stoneReceiveGeos, stepGeo, composeWorld(0, -0.145, frontZ + 0.35));

    const porchPostGeo = new THREE.BoxGeometry(0.14, 1.95, 0.14);
    for (const side of [-1, 1] as const) {
      pushTransformedGeometry(
        trimGeos,
        porchPostGeo,
        composeWorld(side * 0.64, 0.1 + 0.98, frontZ + 0.66),
      );
    }
    porchPostGeo.dispose();

    const porchCanopyGeo = new THREE.BoxGeometry(1.75, 0.14, 0.95);
    pushTransformedGeometry(trimGeos, porchCanopyGeo, composeWorld(0, 0.1 + 2.02, frontZ + 0.45));
    porchCanopyGeo.dispose();

    const pathStoneGeo = new THREE.BoxGeometry(0.75, 0.12, 0.58);
    for (let st = 0; st < 3; st++) {
      pushTransformedGeometry(
        stoneReceiveGeos,
        pathStoneGeo,
        composeWorld((st % 2 === 0 ? -0.06 : 0.06), -0.03, frontZ + 1.15 + st * 0.85),
      );
    }
    pathStoneGeo.dispose();

    // Front shuttered windows + sills & flowerboxes flanking the door
    const winY = 0.1 + spec.wallHeight * 0.54;
    const shutterGeo = new THREE.BoxGeometry(0.22, 0.82, 0.08);
    const sillGeo = new THREE.BoxGeometry(0.95, 0.14, 0.22);
    const shrubBoxGeo = new THREE.BoxGeometry(0.84, 0.18, 0.2);
    for (const side of [-1, 1] as const) {
      const wx = side * (spec.width * 0.29);
      pushTransformedGeometry(windowGeos, frontWindowGeo, composeWorld(wx, winY, frontZ + 0.02));
      pushTransformedGeometry(trimGeos, shutterGeo, composeWorld(wx - 0.52, winY, frontZ + 0.02));
      pushTransformedGeometry(trimGeos, shutterGeo, composeWorld(wx + 0.52, winY, frontZ + 0.02));
      pushTransformedGeometry(trimGeos, sillGeo, composeWorld(wx, winY - 0.48, frontZ + 0.09));
      pushTransformedGeometry(greeneryGeos, shrubBoxGeo, composeWorld(wx, winY - 0.34, frontZ + 0.1));
    }
    shutterGeo.dispose();
    sillGeo.dispose();
    shrubBoxGeo.dispose();

    // Side windows
    const sideX = spec.width * 0.5;
    for (const side of [-1, 1]) {
      pushTransformedGeometry(
        windowGeos,
        sideWindowGeo,
        composeWorld(side * (sideX + 0.02), winY, 0),
      );
    }

    // Optional brick chimney + stone crown cap
    if (spec.hasChimney) {
      const chimneyH = spec.roofHeight + 0.75;
      const chimneyGeo = new THREE.BoxGeometry(0.56, chimneyH, 0.56);
      pushTransformedGeometry(
        chimneyGeos,
        chimneyGeo,
        composeWorld(
          spec.width * 0.24,
          0.1 + spec.wallHeight + chimneyH * 0.42,
          -spec.depth * 0.22,
        ),
      );
      chimneyGeo.dispose();
      const capGeo = new THREE.BoxGeometry(0.74, 0.14, 0.74);
      pushTransformedGeometry(
        stoneCastGeos,
        capGeo,
        composeWorld(
          spec.width * 0.24,
          0.1 + spec.wallHeight + chimneyH * 0.92 + 0.06,
          -spec.depth * 0.22,
        ),
      );
      capGeo.dispose();
    }

    const collisionRadius = Math.hypot(spec.width * 0.5, spec.depth * 0.5) * 0.82;
    colliders.push({ x: spec.x, z: spec.z, radius: collisionRadius });
    exclusionZones.push({ x: spec.x, z: spec.z, radius: collisionRadius + 2.8 });
  }

  doorGeo.dispose();
  stepGeo.dispose();
  frontWindowGeo.dispose();
  sideWindowGeo.dispose();

  const plasterMap = getNanoPlasterTexture();
  const masonryMap = getMasonryDetailTexture();
  stoneMat.map = masonryMap;
  chimneyMat.map = masonryMap;

  addMergedMesh(group, stoneCastGeos, stoneMat, true, true, true, 0.32);
  addMergedMesh(group, stoneReceiveGeos, stoneMat, false, true, true, 0.32);
  addMergedMesh(group, trimGeos, trimMat, false, false);
  addMergedMesh(group, windowGeos, windowMat, false, false);
  addMergedMesh(group, chimneyGeos, chimneyMat, true, true, true, 0.32);
  if (greeneryGeos.length > 0) {
    addMergedMesh(
      group,
      greeneryGeos,
      new THREE.MeshStandardMaterial({ color: '#499e4b', roughness: 0.9, flatShading: true }),
      false,
      true,
    );
  }

  for (const [color, geos] of wallGeosByColor) {
    const mat = new THREE.MeshStandardMaterial({
      color,
      map: plasterMap,
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
    });
    addMergedMesh(group, geos, mat, true, true, true, 0.3);
  }

  for (const [color, geos] of roofGeosByColor) {
    const mat = new THREE.MeshStandardMaterial({
      color,
      map: masonryMap,
      roughness: 0.78,
      metalness: 0.04,
      flatShading: true,
    });
    addMergedMesh(group, geos, mat, true, true, true, 0.34);
  }

  scene.add(group);
  return { colliders, exclusionZones };
}
