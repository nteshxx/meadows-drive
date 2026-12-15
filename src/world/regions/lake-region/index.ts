import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { buildMarketStalls, buildVillageBuildings } from '../../shared/buildingFactory';
import { buildInstancedMesh, buildRocks, type RockPlacement } from '../../shared/foliageFactory';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import {
  clipRoadSegmentAtZ,
  createCurbGeometry,
  createRibbonGeometry,
  getRoadPointAtZ,
} from '../../shared/roadBuilder';
import {
  CURB_WIDTH,
  createSeededRandom,
  getRoadProximity,
  getTerrainHeight,
  HIGHWAY_HALF_WIDTH,
  HIGHWAY_RING_SAMPLES,
  LAKE_VILLAGE_LOOP_SAMPLES,
  ROAD_BASE_Y,
  ROAD_HALF_WIDTH,
  WATER_LEVEL,
  WINDMILL_POS,
} from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { createLakeLandmarks } from './landmarks';

function createCobblestoneTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#625d56';
    ctx.fillRect(0, 0, size, size);

    const stoneColors = ['#9c9488', '#8f877b', '#a8a093', '#827b70'];
    const rows = 4;
    const cols = 4;
    const cellW = size / cols;
    const cellH = size / rows;

    for (let r = 0; r < rows; r++) {
      const stagger = (r % 2) * (cellW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const sx = c * cellW + stagger + 2;
        const sy = r * cellH + 2;
        ctx.fillStyle = stoneColors[(r * 3 + c + 4) % stoneColors.length] ?? '#9c9488';
        ctx.fillRect(sx, sy, cellW - 4, cellH - 4);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface CurvePoint {
  x: number;
  z: number;
  y: number;
  outNx: number;
  outNz: number;
}

function addCobblestoneConnectorGeometry(
  plazaGeos: THREE.BufferGeometry[],
  curbGeos: THREE.BufferGeometry[],
): void {
  const flareLen = 3.2;
  const flareZ = ROAD_HALF_WIDTH + flareLen;
  const cobbleY = ROAD_BASE_Y + 0.03;
  const curbY = ROAD_BASE_Y + 0.01;
  const segments = 14;
  const pushWorldUv = (uvs: number[], x: number, z: number): void => {
    uvs.push(z * 0.25, (x - 168) * 0.25);
  };
  const villageWestFilter = (a: { x: number }, b: { x: number }) => a.x < 182 && b.x < 182;
  const villageEastFilter = (a: { x: number }, b: { x: number }) => a.x > 182 && b.x > 182;

  // Straight cobblestone ribbon from under the highway edge (149.8) to the exact West edge of Lakeside Village loop
  const connStartX = 149.8;
  const connZSteps = 6;
  const connPos: number[] = [];
  const connUvs: number[] = [];
  const connIdx: number[] = [];
  for (let i = 0; i <= connZSteps; i++) {
    const z = -ROAD_HALF_WIDTH + (ROAD_HALF_WIDTH * 2 * i) / connZSteps;
    const loopPt = getRoadPointAtZ(LAKE_VILLAGE_LOOP_SAMPLES, true, z, villageWestFilter);
    const edgeX = loopPt ? loopPt.x + -loopPt.tz * -ROAD_HALF_WIDTH : 163.8;
    connPos.push(connStartX, cobbleY, z);
    connPos.push(edgeX, cobbleY, z);
    pushWorldUv(connUvs, connStartX, z);
    pushWorldUv(connUvs, edgeX, z);
  }
  for (let i = 0; i < connZSteps; i++) {
    const i0 = i * 2;
    const i1 = (i + 1) * 2;
    connIdx.push(i0, i1, i0 + 1);
    connIdx.push(i0 + 1, i1, i1 + 1);
  }
  const connGeo = new THREE.BufferGeometry();
  connGeo.setAttribute('position', new THREE.Float32BufferAttribute(connPos, 3));
  connGeo.setAttribute('uv', new THREE.Float32BufferAttribute(connUvs, 2));
  connGeo.setIndex(connIdx);
  connGeo.computeVertexNormals();
  plazaGeos.push(connGeo);

  // Cobblestone plaza spanning cleanly between the inner edges of the Lakeside Village loop (zero overlap)
  const plazaHalfZ = 11.5;
  const plazaZSteps = 12;
  const plazaPos: number[] = [];
  const plazaUvs: number[] = [];
  const plazaIdx: number[] = [];
  for (let i = 0; i <= plazaZSteps; i++) {
    const z = -plazaHalfZ + (plazaHalfZ * 2 * i) / plazaZSteps;
    const westLoop = getRoadPointAtZ(LAKE_VILLAGE_LOOP_SAMPLES, true, z, villageWestFilter);
    const eastLoop = getRoadPointAtZ(LAKE_VILLAGE_LOOP_SAMPLES, true, z, villageEastFilter);
    const xStart = westLoop ? westLoop.x + -westLoop.tz * ROAD_HALF_WIDTH : 172.2;
    const xEnd = eastLoop ? eastLoop.x + -eastLoop.tz * ROAD_HALF_WIDTH : 189.8;
    plazaPos.push(xStart, cobbleY, z);
    plazaPos.push(xEnd, cobbleY, z);
    pushWorldUv(plazaUvs, xStart, z);
    pushWorldUv(plazaUvs, xEnd, z);
  }
  for (let i = 0; i < plazaZSteps; i++) {
    const i0 = i * 2;
    const i1 = (i + 1) * 2;
    plazaIdx.push(i0, i1, i0 + 1);
    plazaIdx.push(i0 + 1, i1, i1 + 1);
  }
  const plazaFillGeo = new THREE.BufferGeometry();
  plazaFillGeo.setAttribute('position', new THREE.Float32BufferAttribute(plazaPos, 3));
  plazaFillGeo.setAttribute('uv', new THREE.Float32BufferAttribute(plazaUvs, 2));
  plazaFillGeo.setIndex(plazaIdx);
  plazaFillGeo.computeVertexNormals();
  plazaGeos.push(plazaFillGeo);

  const straightMinX: Record<-1 | 1, number> = { '-1': 154.0, '1': 154.0 };
  const straightMaxX: Record<-1 | 1, number> = { '-1': 160.5, '1': 160.5 };

  const ends = [
    {
      kind: 'highway' as const,
      samples: HIGHWAY_RING_SAMPLES,
      filter: (a: { x: number }, b: { x: number }) => a.x > 130 && b.x > 130,
      edgeOffset: -HIGHWAY_HALF_WIDTH,
      dirToConnector: 1 as const,
      innerOverlap: -0.45,
    },
    {
      kind: 'village' as const,
      samples: LAKE_VILLAGE_LOOP_SAMPLES,
      filter: villageWestFilter,
      edgeOffset: -ROAD_HALF_WIDTH,
      dirToConnector: -1 as const,
      innerOverlap: 0,
    },
  ];

  for (const end of ends) {
    for (const side of [-1, 1] as const) {
      const endPt = getRoadPointAtZ(end.samples, true, side * flareZ, end.filter);
      if (!endPt) continue;

      const nx = -endPt.tz;
      const nz = endPt.tx;
      const p0x = endPt.x + nx * end.edgeOffset;
      const p0z = endPt.z + nz * end.edgeOffset;
      const p3x = p0x + end.dirToConnector * flareLen;
      const p3z = side * ROAD_HALF_WIDTH;

      if (end.kind === 'highway') straightMinX[side] = p3x;
      else straightMaxX[side] = p3x;

      const tanSign = Math.sign(-side * endPt.tz) || 1;
      const t0x = endPt.tx * tanSign;
      const t0z = endPt.tz * tanSign;
      const k = 0.5523 * flareLen;
      const p1x = p0x + t0x * k;
      const p1z = p0z + t0z * k;
      const p2x = p3x - end.dirToConnector * k;
      const p2z = p3z;

      const windingSign = end.dirToConnector * side;
      const curve: CurvePoint[] = [];

      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const u = 1 - t;
        const x = u * u * u * p0x + 3 * u * u * t * p1x + 3 * u * t * t * p2x + t * t * t * p3x;
        const z = u * u * u * p0z + 3 * u * u * t * p1z + 3 * u * t * t * p2z + t * t * t * p3z;
        const dxdt = 3 * u * u * (p1x - p0x) + 6 * u * t * (p2x - p1x) + 3 * t * t * (p3x - p2x);
        const dzdt = 3 * u * u * (p1z - p0z) + 6 * u * t * (p2z - p1z) + 3 * t * t * (p3z - p2z);
        const len = Math.hypot(dxdt, dzdt) || 1;
        const tx = dxdt / len;
        const tz = dzdt / len;
        curve.push({
          x,
          z,
          y: ROAD_BASE_Y,
          outNx: windingSign * -tz,
          outNz: windingSign * tx,
        });
      }

      // Curved curb ribbon along the outer edge of the corner flare
      const curbPos: number[] = [];
      const curbIdx: number[] = [];
      for (const p of curve) {
        curbPos.push(p.x, curbY, p.z);
        curbPos.push(p.x + p.outNx * CURB_WIDTH, curbY, p.z + p.outNz * CURB_WIDTH);
      }
      for (let i = 0; i < curve.length - 1; i++) {
        const i0 = i * 2;
        const i1 = (i + 1) * 2;
        if (windingSign > 0) {
          curbIdx.push(i0, i0 + 1, i1);
          curbIdx.push(i0 + 1, i1 + 1, i1);
        } else {
          curbIdx.push(i0, i1, i0 + 1);
          curbIdx.push(i0 + 1, i1, i1 + 1);
        }
      }
      const curbGeo = new THREE.BufferGeometry();
      curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbPos, 3));
      curbGeo.setIndex(curbIdx);
      curbGeo.computeVertexNormals();
      curbGeos.push(curbGeo);

      // Cobblestone corner fill between the highway/village road edge and the curved flare
      const fillPos: number[] = [];
      const fillUvs: number[] = [];
      const fillIdx: number[] = [];
      for (const p of curve) {
        const edgePt = getRoadPointAtZ(end.samples, true, p.z, end.filter) ?? endPt;
        const anchorX = edgePt.x + -edgePt.tz * end.edgeOffset + end.innerOverlap;
        fillPos.push(anchorX, cobbleY, p.z);
        fillPos.push(p.x, cobbleY, p.z);
        pushWorldUv(fillUvs, anchorX, p.z);
        pushWorldUv(fillUvs, p.x, p.z);
      }
      for (let i = 0; i < curve.length - 1; i++) {
        const i0 = i * 2;
        const i1 = (i + 1) * 2;
        if (windingSign > 0) {
          fillIdx.push(i0, i0 + 1, i1);
          fillIdx.push(i0 + 1, i1 + 1, i1);
        } else {
          fillIdx.push(i0, i1, i0 + 1);
          fillIdx.push(i0 + 1, i1, i1 + 1);
        }
      }
      const fillGeo = new THREE.BufferGeometry();
      fillGeo.setAttribute('position', new THREE.Float32BufferAttribute(fillPos, 3));
      fillGeo.setAttribute('uv', new THREE.Float32BufferAttribute(fillUvs, 2));
      fillGeo.setIndex(fillIdx);
      fillGeo.computeVertexNormals();
      plazaGeos.push(fillGeo);
    }
  }

  // Straight curbs connecting the West and East curved corner flares
  for (const side of [-1, 1] as const) {
    const x0 = straightMinX[side];
    const x1 = straightMaxX[side];
    if (x1 <= x0) continue;
    const zInner = side * ROAD_HALF_WIDTH;
    const zOuter = side * (ROAD_HALF_WIDTH + CURB_WIDTH);
    const zMin = Math.min(zInner, zOuter);
    const zMax = Math.max(zInner, zOuter);
    const straightCurb = new THREE.BufferGeometry();
    straightCurb.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [x0, curbY, zMin, x0, curbY, zMax, x1, curbY, zMin, x1, curbY, zMax],
        3,
      ),
    );
    straightCurb.setIndex([0, 1, 2, 1, 3, 2]);
    straightCurb.computeVertexNormals();
    curbGeos.push(straightCurb);
  }
}

export const lakeRegion: RegionDefinition = {
  id: 'lake',
  name: 'Lakeside Village',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'LakeRegion';
    const colliders: CircleCollider[] = [];

    const cobbleTex = createCobblestoneTexture();
    const cobbleMat = new THREE.MeshStandardMaterial({
      map: cobbleTex,
      roughness: 0.92,
      metalness: 0.03,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const curbMat = new THREE.MeshStandardMaterial({
      color: '#bdb6aa',
      roughness: 0.9,
      metalness: 0.02,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -0.5,
      polygonOffsetUnits: -0.5,
    });

    const plazaGeos = [
      createRibbonGeometry(
        LAKE_VILLAGE_LOOP_SAMPLES,
        true,
        -ROAD_HALF_WIDTH,
        ROAD_HALF_WIDTH,
        0.03,
      ),
    ];

    const flareZ = ROAD_HALF_WIDTH + 3.2;
    const curbGeos = [
      createCurbGeometry(
        LAKE_VILLAGE_LOOP_SAMPLES,
        true,
        ROAD_HALF_WIDTH,
        -1,
        0.01,
        undefined,
        undefined,
        (a, b) => (a.x < 175 && b.x < 175 ? clipRoadSegmentAtZ(a, b, flareZ) : [a, b]),
      ),
      createCurbGeometry(
        LAKE_VILLAGE_LOOP_SAMPLES,
        true,
        ROAD_HALF_WIDTH,
        1,
        0.01,
        undefined,
        undefined,
        (a, b) => clipRoadSegmentAtZ(a, b, 11.5),
      ),
    ];

    addCobblestoneConnectorGeometry(plazaGeos, curbGeos);

    const mergedCobble = mergeAndDisposeGeometries(plazaGeos, true);
    if (mergedCobble) {
      const mesh = new THREE.Mesh(mergedCobble, cobbleMat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    const mergedCurbs = mergeAndDisposeGeometries(curbGeos);
    if (mergedCurbs) {
      const mesh = new THREE.Mesh(mergedCurbs, curbMat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    // Clustered Lakeside Cottages framing the cobblestone village streets & plaza
    const houseColliders = buildVillageBuildings(group, [
      {
        x: 180,
        z: -24,
        yaw: 0,
        width: 5.2,
        depth: 4.4,
        wallHeight: 2.5,
        roofHeight: 1.9,
        wallColor: '#f3ead8',
        roofColor: '#b95440',
        hasChimney: true,
      },
      {
        x: 158,
        z: -22,
        yaw: Math.PI * 0.5,
        width: 4.8,
        depth: 4.0,
        wallHeight: 2.4,
        roofHeight: 1.8,
        wallColor: '#e8dec9',
        roofColor: '#456b8c',
        hasChimney: true,
      },
      {
        x: 159,
        z: 24,
        yaw: Math.PI * 0.5,
        width: 5.0,
        depth: 4.2,
        wallHeight: 2.5,
        roofHeight: 1.85,
        wallColor: '#f5ebd6',
        roofColor: '#3f7b58',
        hasChimney: false,
      },
      {
        x: 181,
        z: 25,
        yaw: Math.PI,
        width: 4.8,
        depth: 4.0,
        wallHeight: 2.45,
        roofHeight: 1.8,
        wallColor: '#eee2cb',
        roofColor: '#c35b45',
        hasChimney: true,
      },
      {
        x: 175,
        z: -50,
        yaw: -0.35,
        width: 4.6,
        depth: 4.0,
        wallHeight: 2.4,
        roofHeight: 1.75,
        wallColor: '#f2e6d0',
        roofColor: '#486c8a',
        hasChimney: true,
      },
      {
        x: 185,
        z: 50,
        yaw: 2.6,
        width: 4.6,
        depth: 4.2,
        wallHeight: 2.45,
        roofHeight: 1.85,
        wallColor: '#eadbc2',
        roofColor: '#b84f3d',
        hasChimney: false,
      },
    ]);
    colliders.push(...houseColliders);

    // Colorful lakeside market stalls along the edge of the cobblestone plaza
    colliders.push(
      ...buildMarketStalls(group, [
        { x: 176, z: -13.5, yaw: 0, awningColor: '#d9534f' },
        { x: 184, z: -13.5, yaw: 0, awningColor: '#3b82b8' },
        { x: 180, z: 13.5, yaw: Math.PI, awningColor: '#e69d38' },
      ]),
    );

    // Lakeside oak trees & boulders
    const rand = createSeededRandom(9142);
    const dummy = new THREE.Object3D();
    const trunkMatrices: THREE.Matrix4[] = [];
    const crownMatrices: THREE.Matrix4[] = [];
    const crownColors: THREE.Color[] = [];
    const leafPalette: readonly [THREE.Color, ...THREE.Color[]] = [
      new THREE.Color('#4ca84a'),
      new THREE.Color('#5dbd54'),
      new THREE.Color('#3f9642'),
    ];

    let treeCount = 0;
    let attempts = 0;
    while (treeCount < 42 && attempts < 700) {
      attempts++;
      const x = 156 + rand() * 58;
      const z = -102 + rand() * 204;

      if ((x - WINDMILL_POS.x) ** 2 + (z - WINDMILL_POS.z) ** 2 < 64) continue;
      if (Math.abs(z) < 16 && x > 164) continue;

      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 4.0) continue;

      let hitsBuilding = false;
      for (const c of colliders) {
        if ((c.x - x) ** 2 + (c.z - z) ** 2 < (c.radius + 3.0) ** 2) {
          hitsBuilding = true;
          break;
        }
      }
      if (hitsBuilding) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.5) continue;

      const scale = 0.85 + rand() * 0.45;
      const trunkH = 1.85 * scale;
      dummy.position.set(x, y + trunkH * 0.48, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(0.28 * scale, trunkH, 0.28 * scale);
      dummy.updateMatrix();
      trunkMatrices.push(dummy.matrix.clone());

      dummy.position.set(x, y + trunkH + 1.1 * scale, z);
      dummy.scale.set(1.5 * scale, 1.4 * scale, 1.5 * scale);
      dummy.updateMatrix();
      crownMatrices.push(dummy.matrix.clone());
      crownColors.push(leafPalette[Math.floor(rand() * leafPalette.length)] ?? leafPalette[0]);

      colliders.push({ x, z, radius: 0.6 * scale });
      treeCount++;
    }

    const trunkMesh = buildInstancedMesh(
      new THREE.CylinderGeometry(0.75, 1.0, 1, 6),
      new THREE.MeshStandardMaterial({ color: '#7a5236', roughness: 0.95, flatShading: true }),
      trunkMatrices,
    );
    const crownMesh = buildInstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true }),
      crownMatrices,
      crownColors,
    );
    if (trunkMesh) group.add(trunkMesh);
    if (crownMesh) group.add(crownMesh);

    const rockPlacements: RockPlacement[] = [];
    for (let i = 0; i < 24; i++) {
      const x = 160 + rand() * 62;
      const z = -95 + rand() * 190;
      const road = getRoadProximity(x, z);
      if (road.distance < road.halfWidth + 2.8) continue;
      if ((x - WINDMILL_POS.x) ** 2 + (z - WINDMILL_POS.z) ** 2 < 30) continue;

      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.1 || y > 2.5) continue;

      rockPlacements.push({
        x,
        y,
        z,
        scale: 1,
        sx: 0.55 + rand() * 0.7,
        sy: 0.4 + rand() * 0.45,
        sz: 0.55 + rand() * 0.7,
        rx: rand() * Math.PI,
        yaw: rand() * Math.PI,
        rz: rand() * Math.PI,
      });
    }
    colliders.push(
      ...buildRocks(
        group,
        rockPlacements,
        [new THREE.Color('#8c9298'), new THREE.Color('#777d84')],
        rand,
      ),
    );

    scene.add(group);

    // Landmarks: Wooden Pier, bobbing boats, and rotating Windmill
    const landmarks = createLakeLandmarks(scene);
    colliders.push(...landmarks.colliders);

    return {
      colliders,
      update(elapsed, _carX, _carZ, reducedMotion) {
        landmarks.update(elapsed, reducedMotion);
      },
    };
  },
};
