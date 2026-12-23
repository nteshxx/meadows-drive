import * as THREE from 'three';
import { type Atmosphere, createWater } from '../atmosphere';
import {
  createSeededRandom,
  getCanyonBlend,
  getCircuitGravelBlend,
  getCoastalSandBlend,
  getDeltaBlend,
  getDesertBlend,
  getLakeBeachBlend,
  getPineForestBlend,
  getSnowBlend,
  getTerrainHeight,
  WATER_LEVEL,
  WORLD_SIZE,
} from '../terrainMath';

export interface TerrainWaterRig {
  update: (elapsed: number, reducedMotion: boolean) => void;
}

/** Builds faceted low-poly vertex-colored biome terrain and GPU-animated shader water synced to atmosphere. */
export function createTerrainAndWater(scene: THREE.Scene, sky: Atmosphere): TerrainWaterRig {
  const group = new THREE.Group();
  group.name = 'TerrainAndWater';

  const segments = 168;
  const baseGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
  baseGeo.rotateX(-Math.PI / 2);

  const posAttr = baseGeo.attributes.position;
  const gridGroundY = new Float32Array(posAttr ? posAttr.count : 0);
  if (posAttr) {
    for (let i = 0; i < posAttr.count; i++) {
      const gy = getTerrainHeight(posAttr.getX(i), posAttr.getZ(i));
      gridGroundY[i] = gy;
      posAttr.setY(i, gy);
    }
  }

  // Convert to non-indexed so every triangle gets crisp flat shading and per-face color variation
  const terrainGeo = baseGeo.toNonIndexed();
  baseGeo.dispose();
  terrainGeo.computeVertexNormals();

  const tPos = terrainGeo.attributes.position;
  if (tPos) {
    const colors = new Float32Array(tPos.count * 3);
    const rand = createSeededRandom(1337);

    const sandColor = new THREE.Color('#dfc98a');
    const beachSandA = new THREE.Color('#edd492');
    const beachSandB = new THREE.Color('#e2c379');
    const headlandRock = new THREE.Color('#8e8980');
    const lushGreenA = new THREE.Color('#5dbd56');
    const lushGreenB = new THREE.Color('#6ccf62');
    const hillGreen = new THREE.Color('#4aa248');
    const pineFloorA = new THREE.Color('#3b7b44');
    const pineFloorB = new THREE.Color('#336c3b');
    const snowA = new THREE.Color('#edf5fc');
    const snowB = new THREE.Color('#dfeaf5');
    const desertSandA = new THREE.Color('#e8c988');
    const desertSandB = new THREE.Color('#dcb874');
    const canyonRockA = new THREE.Color('#b3835a');
    const canyonRockB = new THREE.Color('#a3744f');
    const deltaGrassA = new THREE.Color('#69b95e');
    const deltaGrassB = new THREE.Color('#5cad52');
    const triColor = new THREE.Color();

    for (let i = 0; i < tPos.count; i += 3) {
      const avgX = (tPos.getX(i) + tPos.getX(i + 1) + tPos.getX(i + 2)) / 3;
      const avgY = (tPos.getY(i) + tPos.getY(i + 1) + tPos.getY(i + 2)) / 3;
      const avgZ = (tPos.getZ(i) + tPos.getZ(i + 1) + tPos.getZ(i + 2)) / 3;
      const jitter = (rand() - 0.5) * 0.05;
      const sandBlend = getCoastalSandBlend(avgX, avgZ);
      const pineBlend = getPineForestBlend(avgX, avgZ);
      const snowBlend = getSnowBlend(avgX, avgZ);
      const desertBlend = getDesertBlend(avgX, avgZ);
      const deltaBlend = getDeltaBlend(avgX, avgZ);
      const canyonBlend = getCanyonBlend(avgX, avgZ);
      const circuitGravelBlend = getCircuitGravelBlend(avgX, avgZ);
      const lakeBeachBlend = getLakeBeachBlend(avgX, avgZ);

      if (avgY < WATER_LEVEL + 0.48) {
        triColor.copy(sandColor);
      } else if (desertBlend > 0.22) {
        // Dune Desert: warm sand tones, rocky only on the steep dune crests
        const crest = avgY > 4.6 ? 0.35 : 0;
        const dune = rand() > 0.5 ? desertSandA : desertSandB;
        triColor.copy(dune).lerp(headlandRock, crest * desertBlend);
      } else if (canyonBlend > 0.3 && avgY > 6.4) {
        // Canyon Mesa: warm rock strata on the terraced steps
        const strata = rand() > 0.5 ? canyonRockA : canyonRockB;
        triColor.copy(strata).lerp(hillGreen, 1 - canyonBlend);
      } else if (deltaBlend > 0.3 && avgY < 3.2) {
        // Delta Village: lush wetland greens with darker banks
        const deltaGrass = rand() > 0.5 ? deltaGrassA : deltaGrassB;
        triColor.copy(deltaGrass).lerp(hillGreen, 0.3);
      } else if (snowBlend > 0.15) {
        const baseGreen = rand() > 0.5 ? lushGreenA : lushGreenB;
        const snowTone = rand() > 0.5 ? snowA : snowB;
        triColor.copy(baseGreen).lerp(snowTone, snowBlend);
      } else if (sandBlend > 0.2) {
        if (avgY > 2.35) {
          triColor.copy(headlandRock);
        } else {
          const baseGreen = rand() > 0.5 ? lushGreenA : lushGreenB;
          const beachColor = rand() > 0.5 ? beachSandA : beachSandB;
          triColor.copy(baseGreen).lerp(beachColor, sandBlend);
        }
      } else if (pineBlend > 0.2) {
        const baseGreen = rand() > 0.5 ? lushGreenA : lushGreenB;
        const pineFloor = rand() > 0.5 ? pineFloorA : pineFloorB;
        triColor.copy(baseGreen).lerp(pineFloor, pineBlend);
      } else if (circuitGravelBlend > 0.25) {
        const baseGreen = rand() > 0.5 ? lushGreenA : lushGreenB;
        const gravelTone = rand() > 0.5 ? beachSandA : beachSandB;
        triColor.copy(baseGreen).lerp(gravelTone, circuitGravelBlend);
      } else if (lakeBeachBlend > 0.22 && avgY < 1.5) {
        const baseGreen = rand() > 0.5 ? lushGreenA : lushGreenB;
        const beachColor = rand() > 0.5 ? beachSandA : beachSandB;
        triColor.copy(baseGreen).lerp(beachColor, lakeBeachBlend);
      } else if (avgY > 2.2) {
        triColor.copy(hillGreen);
      } else {
        triColor.copy(rand() > 0.5 ? lushGreenA : lushGreenB);
      }

      triColor.offsetHSL(0, jitter * 0.4, jitter);
      for (let v = 0; v < 3; v++) {
        const idx = (i + v) * 3;
        colors[idx] = triColor.r;
        colors[idx + 1] = triColor.g;
        colors[idx + 2] = triColor.b;
      }
    }

    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
    flatShading: true,
  });

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Depth-aware animated water plane synced to the sky dome (shoreline foam + sun/moon reflections)
  const { material: waterMat, clock } = createWater(sky);
  const waterSegs = 168;
  const waterGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, waterSegs, waterSegs);
  waterGeo.rotateX(-Math.PI / 2);
  waterGeo.translate(0, WATER_LEVEL, 0);

  const wPos = waterGeo.getAttribute('position');
  const depth = new Float32Array(wPos.count);
  for (let i = 0; i < wPos.count; i++) {
    const gy = gridGroundY[i] ?? getTerrainHeight(wPos.getX(i), wPos.getZ(i));
    depth[i] = WATER_LEVEL - gy;
  }
  waterGeo.setAttribute('depthBelowWater', new THREE.BufferAttribute(depth, 1));
  const wIndex = waterGeo.getIndex();
  if (wIndex) {
    const visible: number[] = [];
    for (let i = 0; i < wIndex.count; i += 3) {
      const a = wIndex.getX(i);
      const b = wIndex.getX(i + 1);
      const c = wIndex.getX(i + 2);
      if (
        Math.min(gridGroundY[a] ?? 0, gridGroundY[b] ?? 0, gridGroundY[c] ?? 0) <
        WATER_LEVEL + 0.15
      ) {
        visible.push(a, b, c);
      }
    }
    waterGeo.setIndex(visible);
  }

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  group.add(waterMesh);

  scene.add(group);

  return {
    update(elapsed, reducedMotion) {
      if (!reducedMotion) {
        clock.value = elapsed;
      }
    },
  };
}
