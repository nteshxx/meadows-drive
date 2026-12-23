import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { buildInstancedMesh } from '../../shared/foliageFactory';
import {
  buildSandbarChannelMarkers,
  createSandbarGeometry,
  trimBranchSamples,
} from '../../shared/roadBuilder';
import {
  COASTAL_LOOP_SAMPLES,
  getTerrainHeight,
  TURTLE_CROSSING_SAMPLES,
  TURTLE_ISLAND,
  TURTLE_TURNAROUND,
} from '../../terrainMath';

const TAU = Math.PI * 2;
const SAND_COLOR = '#e2be79';

/** Builds Turtle Island's sandbar crossing road, turnaround pad, channel bollards, mossy turtle rock formation, and fan palms. */
export function buildTurtleIsland(group: THREE.Group, colliders: CircleCollider[]): void {
  const halfWidth = 3.35;
  const trimmedSamples = trimBranchSamples(
    TURTLE_CROSSING_SAMPLES,
    halfWidth,
    COASTAL_LOOP_SAMPLES,
  );

  const sandRoadMat = new THREE.MeshStandardMaterial({
    color: SAND_COLOR,
    roughness: 0.91,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const sandbarMat = sandRoadMat.clone();
  sandbarMat.vertexColors = true;

  const sandbarRibbon = new THREE.Mesh(
    createSandbarGeometry(trimmedSamples, halfWidth),
    sandbarMat,
  );
  sandbarRibbon.name = 'Turtle crossing sandbar';
  sandbarRibbon.receiveShadow = true;
  group.add(sandbarRibbon);

  // Sandy turnaround circle at the island terminus
  const turnaround = new THREE.Mesh(
    new THREE.CircleGeometry(TURTLE_TURNAROUND.radius, 48).rotateX(-Math.PI / 2),
    sandRoadMat,
  );
  turnaround.name = 'Turtle island turnaround';
  turnaround.position.set(TURTLE_TURNAROUND.x, TURTLE_TURNAROUND.y + 0.028, TURTLE_TURNAROUND.z);
  turnaround.receiveShadow = true;
  group.add(turnaround);

  buildSandbarChannelMarkers(group, TURTLE_CROSSING_SAMPLES, halfWidth, colliders);

  // Sculpted v3 Turtle Island monoliths & leaning fan palms
  const center = {
    x: TURTLE_ISLAND.x,
    y: getTerrainHeight(TURTLE_ISLAND.x, TURTLE_ISLAND.z),
    z: TURTLE_ISLAND.z,
  };
  const { yaw } = TURTLE_ISLAND;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);

  const rockGeo = new THREE.IcosahedronGeometry(1);
  const postGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
  const leafGeo = new THREE.OctahedronGeometry(1).translate(0, 0, 1);

  const rockMatrices: THREE.Matrix4[] = [];
  const rockColors: THREE.Color[] = [];
  const postMatrices: THREE.Matrix4[] = [];
  const postColors: THREE.Color[] = [];
  const leafMatrices: THREE.Matrix4[] = [];
  const leafColors: THREE.Color[] = [];

  const partObj = new THREE.Object3D();
  const pushWorldPart = (
    matrices: THREE.Matrix4[],
    colors: THREE.Color[],
    color: string,
    wx: number,
    wy: number,
    wz: number,
    sx: number,
    sy: number,
    sz: number,
    turn = 0,
    pitch = 0,
    roll = 0,
  ) => {
    partObj.position.set(wx, wy, wz);
    partObj.rotation.set(pitch, turn, roll, 'YXZ');
    partObj.scale.set(sx, sy, sz);
    partObj.updateMatrix();
    matrices.push(partObj.matrix.clone());
    colors.push(new THREE.Color(color));
  };

  const toWorld = (lx: number, ly: number, lz: number) => ({
    x: center.x + cos * lx + sin * lz,
    y: center.y + ly,
    z: center.z + cos * lz - sin * lx,
  });

  const stone = (
    color: string,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    turn = 0,
    pitch = 0,
    roll = 0,
  ) => {
    const wp = toWorld(lx, ly, lz);
    pushWorldPart(
      rockMatrices,
      rockColors,
      color,
      wp.x,
      wp.y,
      wp.z,
      sx,
      sy,
      sz,
      yaw + turn,
      pitch,
      roll,
    );
  };

  // Sandy shore base & deep mossy carapace dome
  stone('#b89164', 0, -0.47, 0, 17.4, 4.6, 13.1);
  stone('#d9b47f', 0, 0.73, 0, 17.8, 2.82, 12.8);
  stone('#627535', 0, 1.92, 0, 17.1, 6.93, 12.68);

  // Interlocking mossy slabs around the rim
  for (let i = 0; i < 10; i++) {
    const a = (i * TAU) / 10;
    stone(
      i % 2 ? '#869737' : '#728e3f',
      10.56 * Math.cos(a),
      3.26,
      7.28 * Math.sin(a),
      5.3,
      3.48,
      4.21,
      -a,
      0,
      -0.38,
    );
  }

  for (const side of [-1, 1] as const) {
    stone('#8ca03e', side * 6.54, 5.49, 0, 6.9, 2.68, 7.47, 0, 0, -side * 0.21);
    for (const sign of [-1, 1] as const) {
      stone('#c59c68', side * 11.74, -0.72, sign * 8.3, 7.61, 3.23, 4.66, -sign * side * 0.47);
      const flipper = toWorld(side * 11.74, 0, sign * 8.3);
      colliders.push({
        x: flipper.x,
        z: flipper.z,
        radius: 4.31,
        minY: center.y - 3,
        maxY: center.y + 2.44,
      });
    }
    const shellSide = toWorld(side * 8, 0, 0);
    colliders.push({
      x: shellSide.x,
      z: shellSide.z,
      radius: 7.3,
      minY: center.y - 3,
      maxY: center.y + 7.93,
    });
  }
  stone('#95ad43', 0, 5.96, 0, 6.05, 3.12, 8.01);
  colliders.push({
    x: center.x,
    z: center.z,
    radius: 9.48,
    minY: center.y - 3,
    maxY: center.y + 8.7,
  });

  // Pale outcrop neck, head rock & dark basalt eyes
  stone('#ae8156', 15.64, 1.3, 0, 7.26, 3.03, 3.65, 0, 0, 0.43);
  stone('#e7c58c', 20.12, 3.86, 0, 5.22, 3.08, 3.53, 0, 0, 0.22);
  for (const side of [-1, 1] as const) {
    stone('#3b3024', 21.26, 4.86, side * 2.8, 0.54, 0.54, 0.57);
  }
  const neck = toWorld(15, 0, 0);
  colliders.push({ x: neck.x, z: neck.z, radius: 3.1, minY: center.y - 3, maxY: center.y + 4.78 });
  const head = toWorld(20, 0, 0);
  colliders.push({ x: head.x, z: head.z, radius: 3.6, minY: center.y - 3, maxY: center.y + 6.96 });

  // Leaning v3 fan palms crowning the turtle shell
  const addFanPalm = (origin: { x: number; y: number; z: number }, s: number, pYaw: number) => {
    const pc = Math.cos(pYaw);
    const ps = Math.sin(pYaw);
    const palmPart = (
      matrices: THREE.Matrix4[],
      colors: THREE.Color[],
      color: string,
      lx: number,
      ly: number,
      lz: number,
      sx: number,
      sy: number,
      sz: number,
      turn = 0,
      pitch = 0,
      roll = 0,
    ) => {
      pushWorldPart(
        matrices,
        colors,
        color,
        origin.x + pc * lx + ps * lz,
        origin.y + ly,
        origin.z + pc * lz - ps * lx,
        sx,
        sy,
        sz,
        pYaw + turn,
        pitch,
        roll,
      );
    };

    palmPart(
      postMatrices,
      postColors,
      '#865235',
      0,
      0.75 * s,
      0,
      0.31 * s,
      4.5 * s,
      0.31 * s,
      0,
      0,
      -0.18,
    );
    palmPart(
      postMatrices,
      postColors,
      '#a67140',
      0.8 * s,
      4.53 * s,
      0,
      0.24 * s,
      3.4 * s,
      0.24 * s,
      0,
      0,
      -0.25,
    );
    palmPart(
      rockMatrices,
      rockColors,
      '#704124',
      1.19 * s,
      5.96 * s,
      0,
      0.65 * s,
      0.64 * s,
      0.66 * s,
    );

    for (let i = 0; i < 9; i++) {
      const a = (i * TAU) / 9;
      const upper = i % 2 === 0;
      const reach = upper ? 1.52 : 1.88;
      const rise = upper ? 0.95 : 0.24;
      palmPart(
        leafMatrices,
        leafColors,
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
      palmPart(
        leafMatrices,
        leafColors,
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

  addFanPalm(toWorld(-6.87, 7.32, 0.51), 1.15, yaw + Math.PI);
  addFanPalm(toWorld(0.69, 8.37, -1.63), 1.49, yaw - 1.12);
  addFanPalm(toWorld(6.68, 7.38, 0.21), 1.05, yaw);

  const flatMat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
  const rockMesh = buildInstancedMesh(rockGeo, flatMat, rockMatrices, rockColors);
  const postMesh = buildInstancedMesh(postGeo, flatMat, postMatrices, postColors);
  const leafMesh = buildInstancedMesh(leafGeo, flatMat, leafMatrices, leafColors);
  for (const m of [rockMesh, postMesh, leafMesh]) {
    if (!m) continue;
    m.name = 'Turtle Island';
    m.frustumCulled = true;
    group.add(m);
  }
}
