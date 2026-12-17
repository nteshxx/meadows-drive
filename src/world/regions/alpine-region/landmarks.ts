import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import {
  bpToWorld,
  DAM_POS,
  DAM_WATER_LEVEL,
  getRoadProximity,
  getTerrainHeight,
  OBSERVATORY_POS,
} from '../../terrainMath';
import { applyBakedVertexAO } from '../downtown-region/skyscrapers';

export type ChaletStyle = 'lodge' | 'two-story' | 'cabin' | 'shelter';

export interface ChaletSpec {
  x: number;
  z: number;
  yaw: number;
  style: ChaletStyle;
  scale: number;
}

/** Builds the curved Concrete Arch Dam on the east rim of the Mountain Reservoir. */
export function buildMountainDam(
  parent: THREE.Group,
  colliders: CircleCollider[],
  wallColliders: WallCollider[],
): void {
  const group = new THREE.Group();
  group.name = 'MountainArchDam';

  const concreteGeos: THREE.BufferGeometry[] = [];
  const darkSlateGeos: THREE.BufferGeometry[] = [];

  const crestY = DAM_WATER_LEVEL + 2.2;
  const baseBottomY = 8.0;
  const damHeight = crestY - baseBottomY;
  const halfSpanZ = 56;
  const segs = 14;

  const getCurveX = (u: number): number => DAM_POS.x - Math.cos(u * Math.PI * 0.5) * 14;

  for (let i = 0; i < segs; i++) {
    const u0 = -1 + (2 * i) / segs;
    const u1 = -1 + (2 * (i + 1)) / segs;
    const z0 = DAM_POS.z + u0 * halfSpanZ;
    const z1 = DAM_POS.z + u1 * halfSpanZ;
    const x0 = getCurveX(u0);
    const x1 = getCurveX(u1);

    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const mx = (x0 + x1) * 0.5;
    const mz = (z0 + z1) * 0.5;

    const wallGeo = new THREE.BoxGeometry(5.6, damHeight, len + 0.6);
    wallGeo.translate(0, baseBottomY + damHeight * 0.5, 0);
    wallGeo.rotateY(yaw);
    wallGeo.translate(mx, 0, mz);
    concreteGeos.push(applyBakedVertexAO(wallGeo, '#c9c5bc', baseBottomY, damHeight * 0.6, 0.65));

    // Crest walkway lip
    const crestGeo = new THREE.BoxGeometry(6.8, 1.4, len + 0.65);
    crestGeo.translate(0, crestY - 0.5, 0);
    crestGeo.rotateY(yaw);
    crestGeo.translate(mx, 0, mz);
    concreteGeos.push(applyBakedVertexAO(crestGeo, '#dcd8cf', crestY - 1.2, 1.4, 0.85));

    // Downstream vertical buttress ribs
    if (i % 2 === 0) {
      const ribGeo = new THREE.BoxGeometry(4.2, damHeight * 0.88, 2.2);
      ribGeo.translate(3.4, baseBottomY + damHeight * 0.44, 0);
      ribGeo.rotateY(yaw);
      ribGeo.translate(mx, 0, mz);
      concreteGeos.push(applyBakedVertexAO(ribGeo, '#b6b1a7', baseBottomY, damHeight * 0.5, 0.6));
    }

    // Spillway sluice gates in the center 4 segments
    if (i >= 5 && i <= 8) {
      const gateGeo = new THREE.BoxGeometry(1.4, 4.2, len * 0.72);
      gateGeo.translate(2.6, crestY - 3.6, 0);
      gateGeo.rotateY(yaw);
      gateGeo.translate(mx, 0, mz);
      darkSlateGeos.push(applyBakedVertexAO(gateGeo, '#3f4750', crestY - 5.8, 4.2, 0.75));
    }

    wallColliders.push({
      ax: x0,
      ay: crestY - 2,
      az: z0,
      bx: x1,
      by: crestY - 2,
      bz: z1,
      halfThickness: 3.2,
      minYOffset: -damHeight,
      maxYOffset: 4,
    });
  }

  // End abutment piers
  for (const endU of [-1, 1] as const) {
    colliders.push({ x: getCurveX(endU), z: DAM_POS.z + endU * halfSpanZ, radius: 4.0 });
  }

  const addMerged = (geos: THREE.BufferGeometry[], roughness: number): void => {
    const merged = mergeAndDisposeGeometries(geos);
    if (!merged) return;
    const mesh = new THREE.Mesh(
      merged,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness,
        metalness: 0.04,
        flatShading: true,
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  addMerged(concreteGeos, 0.88);
  addMerged(darkSlateGeos, 0.75);
  parent.add(group);
}

/** Builds the High-Altitude Astronomical Observatory matching stadium_and_observatory_sheet.png. */
export function buildAlpineObservatory(
  parent: THREE.Group,
  colliders: CircleCollider[],
): THREE.Group {
  const { x: ox, z: oz } = OBSERVATORY_POS;
  const baseY = getTerrainHeight(ox, oz);

  const obs = new THREE.Group();
  obs.name = 'AlpineObservatory';
  obs.position.set(ox, baseY - 0.3, oz);
  obs.rotation.y = -0.45;

  const whiteMat = new THREE.MeshStandardMaterial({
    color: '#e8ecf0',
    roughness: 0.84,
    flatShading: true,
  });
  const grayMat = new THREE.MeshStandardMaterial({
    color: '#9ca5ae',
    roughness: 0.88,
    flatShading: true,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: '#2f3842',
    roughness: 0.65,
    metalness: 0.3,
    flatShading: true,
  });

  // Stone foundation pad + entrance annex + front steps
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(14.5, 15.8, 2.4, 14), grayMat);
  plinth.position.y = 1.0;
  plinth.receiveShadow = true;
  obs.add(plinth);

  const drum = new THREE.Mesh(new THREE.CylinderGeometry(11.6, 12.2, 11.2, 14), whiteMat);
  drum.position.y = 7.4;
  drum.castShadow = true;
  drum.receiveShadow = true;
  obs.add(drum);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(12.2, 12.2, 1.3, 14), grayMat);
  collar.position.y = 13.0;
  obs.add(collar);

  const annex = new THREE.Mesh(new THREE.BoxGeometry(10.5, 7.2, 10.0), whiteMat);
  annex.position.set(0, 5.2, 11.5);
  annex.castShadow = true;
  annex.receiveShadow = true;
  obs.add(annex);

  const door = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.2, 0.5), darkMat);
  door.position.set(0, 3.8, 16.5);
  obs.add(door);

  const steps = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.6, 3.2), grayMat);
  steps.position.set(0, 0.8, 17.6);
  obs.add(steps);

  // Rotating observatory dome + slit + telescope barrel
  const domePivot = new THREE.Group();
  domePivot.position.y = 13.4;

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(11.6, 14, 7, 0, Math.PI * 2, 0, Math.PI * 0.52),
    whiteMat,
  );
  dome.castShadow = true;
  domePivot.add(dome);

  // Slit arch ribs & dark telescope aperture
  for (const sx of [-2.4, 2.4]) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(1.1, 10.8, 12.4), grayMat);
    rib.position.set(sx, 5.2, 2.8);
    domePivot.add(rib);
  }
  const slitVoid = new THREE.Mesh(new THREE.BoxGeometry(3.6, 8.8, 9.5), darkMat);
  slitVoid.position.set(0, 5.5, 3.2);
  domePivot.add(slitVoid);

  const scope = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.4, 8.5, 10), darkMat);
  scope.rotation.x = Math.PI * 0.34;
  scope.position.set(0, 6.2, 6.8);
  scope.castShadow = true;
  domePivot.add(scope);

  obs.add(domePivot);
  parent.add(obs);

  colliders.push({ x: ox, z: oz, radius: 15.5 });
  return domePivot;
}

/** Builds merged Alpine ski lodges, two-story chalets, log cabins, and trailhead shelters. */
export function buildAlpineChalets(
  parent: THREE.Group,
  specs: readonly ChaletSpec[],
): CircleCollider[] {
  const colliders: CircleCollider[] = [];

  const woodGeos: THREE.BufferGeometry[] = [];
  const stoneGeos: THREE.BufferGeometry[] = [];
  const snowRoofGeos: THREE.BufferGeometry[] = [];
  const warmGlassGeos: THREE.BufferGeometry[] = [];

  const root = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  const pushBox = (
    bucket: THREE.BufferGeometry[],
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    hex: string,
    baseY: number,
  ): void => {
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    geo.applyMatrix4(
      new THREE.Matrix4().multiplyMatrices(root, new THREE.Matrix4().makeTranslation(lx, ly, lz)),
    );
    bucket.push(applyBakedVertexAO(geo, hex, baseY, 6, 0.72));
  };

  const pushGableRoof = (
    lx: number,
    ly: number,
    lz: number,
    rw: number,
    rh: number,
    rd: number,
    baseY: number,
  ): void => {
    const roof = new THREE.ConeGeometry(rw * 0.72, rd, 3);
    roof.rotateX(Math.PI * 0.5);
    roof.rotateZ(Math.PI / 6);
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(lx, ly, lz),
      new THREE.Quaternion(),
      new THREE.Vector3(1.18, rh / (rw * 0.55), 1),
    );
    roof.applyMatrix4(new THREE.Matrix4().multiplyMatrices(root, local));
    snowRoofGeos.push(applyBakedVertexAO(roof, '#eef6fc', baseY, 8, 0.85));
  };

  for (const c of specs) {
    if (getRoadProximity(c.x, c.z).distance < 13) continue;
    const baseY = getTerrainHeight(c.x, c.z);
    euler.set(0, c.yaw, 0);
    quat.setFromEuler(euler);
    root.compose(pos.set(c.x, baseY - 0.2, c.z), quat, scl.set(c.scale, c.scale, c.scale));

    if (c.style === 'lodge') {
      pushBox(stoneGeos, 0, 0.9, 0, 12.5, 1.8, 11.2, '#8b9096', baseY);
      pushBox(woodGeos, 0, 4.1, 0, 11.2, 4.8, 10.0, '#99643c', baseY);
      pushGableRoof(0, 7.6, 0, 12.6, 4.2, 11.4, baseY);
      pushBox(stoneGeos, 3.6, 6.8, -2.5, 1.7, 7.2, 1.7, '#7d838a', baseY);
      pushBox(warmGlassGeos, 0, 4.2, 5.05, 7.2, 2.2, 0.25, '#ffd470', baseY);
      pushBox(woodGeos, 0, 1.9, 6.4, 9.5, 0.45, 2.6, '#875734', baseY);
      colliders.push({ x: c.x, z: c.z, radius: 7.4 * c.scale });
    } else if (c.style === 'two-story') {
      pushBox(stoneGeos, 0, 2.1, 0, 10.2, 4.2, 9.2, '#868b92', baseY);
      pushBox(woodGeos, 0, 5.8, 0, 10.4, 3.4, 9.4, '#9e6940', baseY);
      pushBox(woodGeos, 0, 4.3, 5.4, 11.2, 0.4, 1.8, '#855532', baseY);
      pushGableRoof(0, 8.6, 0, 11.6, 3.2, 10.6, baseY);
      pushBox(warmGlassGeos, 0, 5.8, 4.78, 6.8, 1.8, 0.25, '#ffd470', baseY);
      colliders.push({ x: c.x, z: c.z, radius: 6.4 * c.scale });
    } else if (c.style === 'cabin') {
      pushBox(stoneGeos, 0, 0.65, 0, 8.6, 1.3, 7.4, '#888e94', baseY);
      pushBox(woodGeos, 0, 2.9, 0, 7.8, 3.4, 6.6, '#966038', baseY);
      pushGableRoof(0, 5.6, 0, 9.0, 2.8, 7.8, baseY);
      pushBox(warmGlassGeos, 0, 2.9, 3.38, 4.8, 1.4, 0.2, '#ffd470', baseY);
      colliders.push({ x: c.x, z: c.z, radius: 5.0 * c.scale });
    } else {
      // 'shelter'
      pushBox(woodGeos, 0, 2.0, -1.2, 6.8, 3.2, 3.4, '#8e5d38', baseY);
      pushGableRoof(0, 4.5, 0, 7.8, 2.2, 6.8, baseY);
      pushBox(warmGlassGeos, 0, 2.2, 0.55, 2.2, 1.3, 0.2, '#ffd470', baseY);
      colliders.push({ x: c.x, z: c.z, radius: 4.2 * c.scale });
    }
  }

  const addBucket = (geos: THREE.BufferGeometry[], roughness: number, emissive?: string): void => {
    const merged = mergeAndDisposeGeometries(geos);
    if (!merged) return;
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness,
      metalness: 0.03,
      flatShading: true,
      ...(emissive ? { emissive, emissiveIntensity: 0.65 } : {}),
    });
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  };

  addBucket(stoneGeos, 0.9);
  addBucket(woodGeos, 0.86);
  addBucket(snowRoofGeos, 0.88);
  addBucket(warmGlassGeos, 0.3, '#ffb84d');

  return colliders;
}

/** Generates deterministic chalet placements along the alpine slopes & switchbacks. */
export function generateAlpineChaletSpecs(): ChaletSpec[] {
  const candidates: [number, number, number, ChaletStyle, number][] = [
    [138, 774, 0.4, 'lodge', 1.25],
    [194, 796, -0.35, 'two-story', 1.18],
    [224, 778, 0.85, 'lodge', 1.15],
    [164, 738, -0.2, 'cabin', 1.15],
    [252, 816, -0.6, 'two-story', 1.12],
    [182, 668, 0.3, 'cabin', 1.15],
    [118, 718, 1.1, 'shelter', 1.1],
    [212, 652, -0.4, 'shelter', 1.1],
    [94, 598, 0.5, 'cabin', 1.12],
    [118, 492, -0.7, 'two-story', 1.1],
  ];

  return candidates.map(([bpX, bpY, yaw, style, scale]) => {
    const [x, z] = bpToWorld(bpX, bpY);
    return { x, z, yaw, style, scale };
  });
}
