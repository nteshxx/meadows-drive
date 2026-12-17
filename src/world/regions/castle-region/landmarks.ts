import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import { bpToWorld, CASTLE_POS, createSeededRandom, getTerrainHeight } from '../../terrainMath';
import { applyBakedVertexAO } from '../downtown-region/skyscrapers';

/** Builds the Medieval Stone Castle & Ruined Watchtower matching castle_fortress_ruins_sheet.png. */
export function buildCastleFortress(parent: THREE.Group, colliders: CircleCollider[]): void {
  const group = new THREE.Group();
  group.name = 'CastleFortress';
  const rand = createSeededRandom(7070);

  const { x: cx, z: cz } = CASTLE_POS;
  const baseY = getTerrainHeight(cx, cz);

  const stoneGeos: THREE.BufferGeometry[] = [];
  const darkStoneGeos: THREE.BufferGeometry[] = [];
  const woodGeos: THREE.BufferGeometry[] = [];

  const root = new THREE.Matrix4().compose(
    new THREE.Vector3(cx, baseY - 0.35, cz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.35, 0)),
    new THREE.Vector3(1, 1, 1),
  );

  const pushBox = (
    bucket: THREE.BufferGeometry[],
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    hex: string,
    aoBase = baseY,
    aoH = 12,
  ): void => {
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    geo.applyMatrix4(
      new THREE.Matrix4().multiplyMatrices(root, new THREE.Matrix4().makeTranslation(lx, ly, lz)),
    );
    bucket.push(applyBakedVertexAO(geo, hex, aoBase, aoH, 0.66));
  };

  const pushCyl = (
    bucket: THREE.BufferGeometry[],
    lx: number,
    ly: number,
    lz: number,
    rt: number,
    rb: number,
    h: number,
    segs: number,
    hex: string,
  ): void => {
    const geo = new THREE.CylinderGeometry(rt, rb, h, segs);
    geo.applyMatrix4(
      new THREE.Matrix4().multiplyMatrices(root, new THREE.Matrix4().makeTranslation(lx, ly, lz)),
    );
    bucket.push(applyBakedVertexAO(geo, hex, baseY, 14, 0.66));
  };

  const toWorld = (lx: number, lz: number): [number, number] => {
    const cosR = Math.cos(0.35);
    const sinR = Math.sin(0.35);
    return [cx + lx * cosR + lz * sinR, cz - lx * sinR + lz * cosR];
  };

  // Courtyard stone plinth
  pushBox(stoneGeos, 0, 1.0, 0, 52, 2.4, 52, '#b9ae9a', baseY, 4);

  // Central tall square Keep with crenellated merlons & arrow slits
  pushBox(stoneGeos, -4, 14.2, -4, 15, 24, 15, '#c9beaa');
  pushBox(stoneGeos, -4, 26.6, -4, 16.4, 1.6, 16.4, '#d3c8b4');
  for (let m = -2; m <= 2; m++) {
    const off = m * 3.4;
    pushBox(stoneGeos, -4 + off, 28.1, -11.4, 1.8, 1.6, 1.5, '#d6ccb8');
    pushBox(stoneGeos, -4 + off, 28.1, 3.4, 1.8, 1.6, 1.5, '#d6ccb8');
    pushBox(stoneGeos, -11.4, 28.1, -4 + off, 1.5, 1.6, 1.8, '#d6ccb8');
    pushBox(stoneGeos, 3.4, 28.1, -4 + off, 1.5, 1.6, 1.8, '#d6ccb8');
  }
  pushBox(darkStoneGeos, -4, 18, 3.6, 1.2, 2.6, 0.3, '#413c36');
  pushBox(darkStoneGeos, -4, 12, 3.6, 1.2, 2.6, 0.3, '#413c36');
  const [kx, kz] = toWorld(-4, -4);
  colliders.push({ x: kx, z: kz, radius: 10.5 });

  // 4 Corner Round Watchtowers (3 intact, 1 ruined at SE corner +22, +22)
  const towerCorners: [number, number, boolean][] = [
    [-22, -22, false],
    [22, -22, false],
    [-22, 22, false],
    [22, 22, true],
  ];

  for (const [tx, tz, ruined] of towerCorners) {
    const th = ruined ? 10.5 : 17.5;
    pushCyl(stoneGeos, tx, 2.2 + th * 0.5, tz, 4.4, 4.9, th, 10, '#c6bba7');
    if (!ruined) {
      pushCyl(stoneGeos, tx, 2.2 + th + 0.9, tz, 4.9, 4.7, 1.8, 10, '#d2c7b3');
      for (let m = 0; m < 8; m++) {
        const a = (m / 8) * Math.PI * 2;
        pushBox(
          stoneGeos,
          tx + Math.cos(a) * 4.3,
          2.2 + th + 2.4,
          tz + Math.sin(a) * 4.3,
          1.4,
          1.5,
          1.4,
          '#d6ccb8',
        );
      }
    } else {
      // Jagged ruined crown + fallen stone rubble cubes
      for (let m = 0; m < 4; m++) {
        const a = (m / 5) * Math.PI * 1.4;
        pushBox(
          stoneGeos,
          tx + Math.cos(a) * 4.0,
          2.2 + th + 0.8,
          tz + Math.sin(a) * 4.0,
          1.8,
          2.1,
          1.8,
          '#bdb29e',
        );
      }
      for (let r = 0; r < 10; r++) {
        const rx = tx + (rand() - 0.5) * 11;
        const rz = tz + (rand() - 0.5) * 11;
        pushBox(
          stoneGeos,
          rx,
          2.5,
          rz,
          1.2 + rand() * 1.1,
          0.9 + rand() * 0.7,
          1.2 + rand() * 1.1,
          '#afa491',
        );
      }
    }
    const [wx, wz] = toWorld(tx, tz);
    colliders.push({ x: wx, z: wz, radius: 5.2 });
  }

  // Curtain Walls (North, West intact; South with arched wooden Gatehouse; East breached ruins)
  // North wall
  pushBox(stoneGeos, 0, 7.6, -22, 36, 11, 3.2, '#c2b7a3');
  // West wall
  pushBox(stoneGeos, -22, 7.6, 0, 3.2, 11, 36, '#c2b7a3');
  // South wall flanking arched wooden Gatehouse
  pushBox(stoneGeos, -12.5, 7.6, 22, 11, 11, 3.2, '#c2b7a3');
  pushBox(stoneGeos, 12.5, 7.6, 22, 11, 11, 3.2, '#c2b7a3');
  pushBox(stoneGeos, 0, 11.4, 22, 14, 4.4, 3.6, '#ccc1ad');
  pushBox(woodGeos, 0, 5.6, 22.1, 6.2, 6.6, 0.8, '#7a4f2d');

  // East wall breached ruin segments + rubble
  pushBox(stoneGeos, 22, 6.8, -11.5, 3.2, 9.2, 13, '#bbb09c');
  pushBox(stoneGeos, 22, 5.2, 12.5, 3.2, 6.2, 11, '#bbb09c');
  for (let r = 0; r < 12; r++) {
    pushBox(
      stoneGeos,
      22 + (rand() - 0.5) * 6.5,
      2.4,
      (rand() - 0.5) * 14,
      1.3 + rand(),
      0.8 + rand() * 0.8,
      1.3 + rand(),
      '#b2a794',
    );
  }

  // Battlement merlons along intact curtain walls
  for (let m = -4; m <= 4; m++) {
    if (m !== 0) {
      pushBox(stoneGeos, m * 4.2, 13.9, -22, 2.0, 1.5, 2.2, '#d4c9b5');
      pushBox(stoneGeos, -22, 13.9, m * 4.2, 2.2, 1.5, 2.0, '#d4c9b5');
    }
  }

  // Perimeter wall colliders along North, West, and South flanking gate
  for (const [lx, lz] of [
    [-11, -22],
    [0, -22],
    [11, -22],
    [-22, -11],
    [-22, 0],
    [-22, 11],
    [-12, 22],
    [12, 22],
    [22, -12],
    [22, 12],
  ] as const) {
    const [wx, wz] = toWorld(lx, lz);
    colliders.push({ x: wx, z: wz, radius: 4.5 });
  }

  // Secondary ruined roadside watchtower on the northeast ridge (bp 845, 795)
  const [rx, rz] = bpToWorld(845, 795);
  const ry = getTerrainHeight(rx, rz);
  const ruinGeo = new THREE.CylinderGeometry(3.8, 4.4, 11, 8);
  ruinGeo.translate(rx, ry + 5.2, rz);
  stoneGeos.push(applyBakedVertexAO(ruinGeo, '#bfb4a0', ry, 8, 0.65));
  colliders.push({ x: rx, z: rz, radius: 4.6 });

  const addMerged = (geos: THREE.BufferGeometry[], roughness: number): void => {
    const merged = mergeAndDisposeGeometries(geos);
    if (!merged) return;
    const mesh = new THREE.Mesh(
      merged,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness,
        metalness: 0.03,
        flatShading: true,
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  addMerged(stoneGeos, 0.91);
  addMerged(darkStoneGeos, 0.85);
  addMerged(woodGeos, 0.86);

  parent.add(group);
}
