import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { mergeAndDisposeGeometries, pushTransformedGeometry } from '../../shared/geometryMerge';
import { getTerrainHeight } from '../../terrainMath';

export interface HousesResult {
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
  const stepGeo = new THREE.BoxGeometry(1.36, 0.18, 0.56);
  const frontWindowGeo = new THREE.BoxGeometry(0.82, 0.82, 0.1);
  const sideWindowGeo = new THREE.BoxGeometry(0.1, 0.82, 0.88);

  const stoneCastGeos: THREE.BufferGeometry[] = [];
  const stoneReceiveGeos: THREE.BufferGeometry[] = [];
  const trimGeos: THREE.BufferGeometry[] = [];
  const windowGeos: THREE.BufferGeometry[] = [];
  const chimneyGeos: THREE.BufferGeometry[] = [];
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

    // Front door & doorstep (+Z local face)
    const frontZ = spec.depth * 0.5;
    pushTransformedGeometry(trimGeos, doorGeo, composeWorld(0, 0.1 + 0.88, frontZ + 0.02));
    pushTransformedGeometry(stoneReceiveGeos, stepGeo, composeWorld(0, 0.09, frontZ + 0.3));

    // Front windows flanking the door
    const winY = 0.1 + spec.wallHeight * 0.54;
    for (const side of [-1, 1]) {
      pushTransformedGeometry(
        windowGeos,
        frontWindowGeo,
        composeWorld(side * (spec.width * 0.29), winY, frontZ + 0.02),
      );
    }

    // Side windows
    const sideX = spec.width * 0.5;
    for (const side of [-1, 1]) {
      pushTransformedGeometry(
        windowGeos,
        sideWindowGeo,
        composeWorld(side * (sideX + 0.02), winY, 0),
      );
    }

    // Optional brick chimney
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
    }

    const collisionRadius = Math.hypot(spec.width * 0.5, spec.depth * 0.5) * 0.82;
    colliders.push({ x: spec.x, z: spec.z, radius: collisionRadius });
    exclusionZones.push({ x: spec.x, z: spec.z, radius: collisionRadius + 2.8 });
  }

  doorGeo.dispose();
  stepGeo.dispose();
  frontWindowGeo.dispose();
  sideWindowGeo.dispose();

  const addMerged = (
    geos: THREE.BufferGeometry[],
    mat: THREE.Material,
    castShadow: boolean,
    receiveShadow: boolean,
  ): void => {
    const merged = mergeAndDisposeGeometries(geos);
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    group.add(mesh);
  };

  addMerged(stoneCastGeos, stoneMat, true, true);
  addMerged(stoneReceiveGeos, stoneMat, false, true);
  addMerged(trimGeos, trimMat, false, false);
  addMerged(windowGeos, windowMat, false, false);
  addMerged(chimneyGeos, chimneyMat, true, true);

  for (const [color, geos] of wallGeosByColor) {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
    });
    addMerged(geos, mat, true, true);
  }

  for (const [color, geos] of roofGeosByColor) {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.78,
      metalness: 0.04,
      flatShading: true,
    });
    addMerged(geos, mat, true, true);
  }

  scene.add(group);
  return { colliders, exclusionZones };
}
