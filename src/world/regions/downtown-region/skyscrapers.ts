import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import { getRoadProximity, getTerrainHeight } from '../../terrainMath';

export type SkyscraperStyle =
  | 'tapered-spire'
  | 'stepped-office'
  | 'terracotta-twin'
  | 'chamfer-angle'
  | 'beige-ribs'
  | 'terraced-podium'
  | 'ochre-apartment'
  | 'corner-retail'
  | 'civic-hall';

export interface DowntownBuildingSpec {
  x: number;
  z: number;
  yaw: number;
  width: number;
  depth: number;
  height: number;
  style: SkyscraperStyle;
}

/** Applies baked vertical vertex ambient occlusion to a geometry in world/local Y. */
export function applyBakedVertexAO(
  rawGeo: THREE.BufferGeometry,
  hexColor: string,
  aoBottomY: number,
  aoHeight: number,
  minFactor = 0.66,
): THREE.BufferGeometry {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
  if (geo !== rawGeo) rawGeo.dispose();

  const pos = geo.attributes.position;
  if (!pos) return geo;
  const base = new THREE.Color(hexColor);
  const colors = new Float32Array(pos.count * 3);
  const invH = aoHeight > 0.01 ? 1 / aoHeight : 1;

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, (y - aoBottomY) * invH));
    const shade = minFactor + (1 - minFactor) * (t * (2 - t));
    colors[i * 3] = base.r * shade;
    colors[i * 3 + 1] = base.g * shade;
    colors[i * 3 + 2] = base.b * shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function pushBox(
  bucket: THREE.BufferGeometry[],
  rootMatrix: THREE.Matrix4,
  lx: number,
  ly: number,
  lz: number,
  sx: number,
  sy: number,
  sz: number,
  hexColor: string,
  aoBottomY: number,
  aoHeight: number,
  minAO = 0.68,
): void {
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  const local = new THREE.Matrix4().makeTranslation(lx, ly, lz);
  const combined = new THREE.Matrix4().multiplyMatrices(rootMatrix, local);
  geo.applyMatrix4(combined);
  bucket.push(applyBakedVertexAO(geo, hexColor, aoBottomY, aoHeight, minAO));
}

/** Builds merged modular skyscrapers & mid-rise city blocks matching the Downtown reference sheets. */
export function buildDowntownBuildings(
  parent: THREE.Group,
  specs: readonly DowntownBuildingSpec[],
): CircleCollider[] {
  const colliders: CircleCollider[] = [];

  const concreteGeos: THREE.BufferGeometry[] = [];
  const glassGeos: THREE.BufferGeometry[] = [];
  const accentGeos: THREE.BufferGeometry[] = [];
  const roofGreenGeos: THREE.BufferGeometry[] = [];

  const rootMatrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);

  for (const s of specs) {
    // Skip any placement that would intrude onto a road or bridge
    const road = getRoadProximity(s.x, s.z);
    const footprintRadius = Math.hypot(s.width, s.depth) * 0.5;
    if (road.distance < road.halfWidth + footprintRadius + 1.8) {
      continue;
    }

    const baseY = getTerrainHeight(s.x, s.z);
    euler.set(0, s.yaw, 0);
    quat.setFromEuler(euler);
    rootMatrix.compose(pos.set(s.x, baseY - 0.15, s.z), quat, one);

    const { width: w, depth: d, height: h, style } = s;

    // Raised sidewalk plaza pad grounding every building
    pushBox(
      concreteGeos,
      rootMatrix,
      0,
      0.2,
      0,
      w + 3.8,
      0.4,
      d + 3.8,
      '#c5cad0',
      baseY - 0.2,
      1.0,
      0.82,
    );

    if (style === 'tapered-spire') {
      // Hero tapered blue-glass centerpiece skyscraper with setback crown & spire
      const shaftGeo = new THREE.CylinderGeometry(w * 0.44, w * 0.66, h * 0.82, 4);
      shaftGeo.rotateY(Math.PI * 0.25);
      shaftGeo.translate(0, 0.4 + h * 0.41, 0);
      shaftGeo.applyMatrix4(rootMatrix);
      glassGeos.push(applyBakedVertexAO(shaftGeo, '#3f7ea3', baseY, 18, 0.62));

      // Corner concrete structural spines
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          pushBox(
            concreteGeos,
            rootMatrix,
            sx * w * 0.36,
            0.4 + h * 0.38,
            sz * d * 0.36,
            1.4,
            h * 0.76,
            1.4,
            '#dce2e8',
            baseY,
            16,
          );
        }
      }
      // Setback stepped crown & spire
      pushBox(
        concreteGeos,
        rootMatrix,
        0,
        0.4 + h * 0.84,
        0,
        w * 0.48,
        h * 0.06,
        d * 0.48,
        '#cfd7df',
        baseY,
        12,
        0.9,
      );
      pushBox(
        concreteGeos,
        rootMatrix,
        0,
        0.4 + h * 0.94,
        0,
        1.1,
        h * 0.16,
        1.1,
        '#eef3f8',
        baseY,
        12,
        0.95,
      );
    } else if (style === 'stepped-office') {
      // Podium + 2 stepped tiers with recessed glass core
      pushBox(concreteGeos, rootMatrix, 0, 0.4 + h * 0.11, 0, w, h * 0.22, d, '#d2d6dc', baseY, 10);
      pushBox(
        glassGeos,
        rootMatrix,
        0,
        0.4 + h * 0.48,
        0,
        w * 0.82,
        h * 0.84,
        d * 0.82,
        '#427c9e',
        baseY,
        14,
      );
      pushBox(
        concreteGeos,
        rootMatrix,
        0,
        0.4 + h * 0.46,
        0,
        w * 0.88,
        h * 0.46,
        d * 0.62,
        '#c8cfd6',
        baseY,
        14,
      );
      pushBox(
        concreteGeos,
        rootMatrix,
        0,
        0.4 + h * 0.82,
        0,
        w * 0.56,
        h * 0.22,
        d * 0.56,
        '#dce2e8',
        baseY,
        14,
        0.9,
      );
      pushBox(
        accentGeos,
        rootMatrix,
        0,
        0.4 + h * 0.95,
        0,
        w * 0.26,
        2.2,
        d * 0.26,
        '#8b959e',
        baseY,
        8,
        0.9,
      );
    } else if (style === 'terracotta-twin') {
      // Twin-height corporate tower with warm terracotta trim bands
      pushBox(
        glassGeos,
        rootMatrix,
        -w * 0.14,
        0.4 + h * 0.48,
        0,
        w * 0.62,
        h * 0.96,
        d * 0.82,
        '#467d99',
        baseY,
        14,
      );
      pushBox(
        glassGeos,
        rootMatrix,
        w * 0.24,
        0.4 + h * 0.36,
        0,
        w * 0.42,
        h * 0.72,
        d * 0.76,
        '#4c84a1',
        baseY,
        14,
      );
      const bands = Math.max(4, Math.floor(h / 9));
      for (let b = 0; b <= bands; b++) {
        const by = 0.4 + (b / bands) * h * 0.92;
        if (by <= h * 0.96) {
          pushBox(
            accentGeos,
            rootMatrix,
            -w * 0.14,
            by,
            0,
            w * 0.66,
            0.9,
            d * 0.86,
            '#c77a52',
            baseY,
            10,
            0.75,
          );
        }
        if (by <= h * 0.72) {
          pushBox(
            accentGeos,
            rootMatrix,
            w * 0.24,
            by,
            0,
            w * 0.46,
            0.9,
            d * 0.8,
            '#c77a52',
            baseY,
            10,
            0.75,
          );
        }
      }
    } else if (style === 'chamfer-angle') {
      // Sleek chamfered steel-blue tower with angled sloped crown
      pushBox(
        glassGeos,
        rootMatrix,
        0,
        0.4 + h * 0.46,
        0,
        w * 0.86,
        h * 0.92,
        d * 0.86,
        '#396e8f',
        baseY,
        14,
      );
      for (const sx of [-1, 1] as const) {
        pushBox(
          concreteGeos,
          rootMatrix,
          sx * w * 0.44,
          0.4 + h * 0.46,
          0,
          1.3,
          h * 0.92,
          d * 0.32,
          '#d3dae0',
          baseY,
          12,
        );
      }
      const wedge = new THREE.CylinderGeometry(w * 0.35, w * 0.62, h * 0.16, 4);
      wedge.rotateY(Math.PI * 0.25);
      wedge.translate(0, 0.4 + h * 0.96, 0);
      wedge.applyMatrix4(rootMatrix);
      concreteGeos.push(applyBakedVertexAO(wedge, '#d8e0e8', baseY, 10, 0.9));
    } else if (style === 'beige-ribs') {
      // Boxy office tower with warm beige vertical ribs and recessed dark-blue glass
      pushBox(
        glassGeos,
        rootMatrix,
        0,
        0.4 + h * 0.48,
        0,
        w * 0.88,
        h * 0.96,
        d * 0.88,
        '#2d4d66',
        baseY,
        14,
      );
      const ribCols = 3;
      for (let i = -ribCols; i <= ribCols; i += 2) {
        const rx = (i / ribCols) * w * 0.42;
        const rz = (i / ribCols) * d * 0.42;
        pushBox(
          accentGeos,
          rootMatrix,
          rx,
          0.4 + h * 0.48,
          0,
          1.15,
          h * 0.98,
          d * 0.94,
          '#d9ccb2',
          baseY,
          12,
        );
        pushBox(
          accentGeos,
          rootMatrix,
          0,
          0.4 + h * 0.48,
          rz,
          w * 0.94,
          h * 0.98,
          1.15,
          '#d9ccb2',
          baseY,
          12,
        );
      }
      pushBox(
        accentGeos,
        rootMatrix,
        0,
        0.4 + h * 0.98,
        0,
        w * 0.96,
        1.4,
        d * 0.96,
        '#cfc1a7',
        baseY,
        10,
        0.9,
      );
    } else if (style === 'terraced-podium') {
      // Wide podium base with green rooftop terrace + slim upper tower
      pushBox(concreteGeos, rootMatrix, 0, 0.4 + h * 0.14, 0, w, h * 0.28, d, '#d1d7dd', baseY, 8);
      pushBox(
        roofGreenGeos,
        rootMatrix,
        0,
        0.4 + h * 0.285,
        0,
        w * 0.9,
        0.35,
        d * 0.9,
        '#64ad49',
        baseY,
        6,
        0.92,
      );
      pushBox(
        glassGeos,
        rootMatrix,
        -w * 0.1,
        0.4 + h * 0.62,
        -d * 0.1,
        w * 0.56,
        h * 0.68,
        d * 0.56,
        '#4884a6',
        baseY,
        12,
      );
      pushBox(
        concreteGeos,
        rootMatrix,
        -w * 0.1,
        0.4 + h * 0.97,
        -d * 0.1,
        w * 0.6,
        1.1,
        d * 0.6,
        '#dde2e7',
        baseY,
        10,
        0.92,
      );
    } else if (style === 'ochre-apartment') {
      // Warm ochre mid-rise apartment with protruding balconies
      pushBox(
        accentGeos,
        rootMatrix,
        0,
        0.4 + h * 0.5,
        0,
        w * 0.9,
        h,
        d * 0.9,
        '#d6a45c',
        baseY,
        8,
      );
      pushBox(
        glassGeos,
        rootMatrix,
        0,
        0.4 + h * 0.5,
        0,
        w * 0.92,
        h * 0.72,
        d * 0.62,
        '#3d5e75',
        baseY,
        8,
      );
      const floors = Math.max(3, Math.floor(h / 5.5));
      for (let f = 1; f < floors; f++) {
        pushBox(
          concreteGeos,
          rootMatrix,
          0,
          0.4 + (f / floors) * h,
          0,
          w * 1.02,
          0.55,
          d * 1.02,
          '#e5decb',
          baseY,
          8,
          0.85,
        );
      }
    } else if (style === 'corner-retail') {
      // Ground-floor storefront with red-white striped awnings & upper brick-tan floors
      pushBox(
        accentGeos,
        rootMatrix,
        0,
        0.4 + h * 0.52,
        0,
        w * 0.9,
        h * 0.96,
        d * 0.9,
        '#d2b48c',
        baseY,
        8,
      );
      pushBox(glassGeos, rootMatrix, 0, 0.4 + 2.4, 0, w * 0.93, 3.8, d * 0.93, '#41708a', baseY, 5);
      pushBox(
        roofGreenGeos,
        rootMatrix,
        0,
        0.4 + 4.8,
        0,
        w * 1.04,
        0.6,
        d * 1.04,
        '#c7483b',
        baseY,
        5,
        0.85,
      );
    } else {
      // 'civic-hall': wide stepped entrance, columns, pediment
      pushBox(
        concreteGeos,
        rootMatrix,
        0,
        0.4 + h * 0.46,
        0,
        w * 0.92,
        h * 0.92,
        d * 0.85,
        '#e2ddd2',
        baseY,
        8,
      );
      for (let c = -2; c <= 2; c++) {
        pushBox(
          concreteGeos,
          rootMatrix,
          (c / 2) * w * 0.36,
          0.4 + h * 0.42,
          d * 0.47,
          0.95,
          h * 0.78,
          0.95,
          '#ebe7dc',
          baseY,
          8,
        );
      }
      pushBox(
        concreteGeos,
        rootMatrix,
        0,
        0.4 + h * 0.92,
        d * 0.05,
        w * 0.96,
        1.5,
        d * 0.98,
        '#d4cec2',
        baseY,
        8,
        0.92,
      );
    }

    colliders.push({
      x: s.x,
      z: s.z,
      radius: footprintRadius * 0.92,
    });
  }

  const addBucket = (geos: THREE.BufferGeometry[], roughness: number, metalness: number): void => {
    const merged = mergeAndDisposeGeometries(geos);
    if (!merged) return;
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness,
      metalness,
      flatShading: true,
    });
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  };

  addBucket(concreteGeos, 0.88, 0.04);
  addBucket(accentGeos, 0.86, 0.05);
  addBucket(roofGreenGeos, 0.84, 0.02);
  addBucket(glassGeos, 0.16, 0.72);

  return colliders;
}
