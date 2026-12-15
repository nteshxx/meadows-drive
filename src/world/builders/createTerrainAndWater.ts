import * as THREE from 'three';
import {
  createSeededRandom,
  getCoastalSandBlend,
  getMountainBlend,
  getPineForestBlend,
  getSnowBlend,
  getTerrainHeight,
  WATER_LEVEL,
  WORLD_SIZE,
} from '../terrainMath';

export interface TerrainWaterRig {
  update: (elapsed: number, reducedMotion: boolean) => void;
}

/** Builds faceted low-poly vertex-colored biome terrain and GPU-animated low-poly water. */
export function createTerrainAndWater(scene: THREE.Scene): TerrainWaterRig {
  const group = new THREE.Group();
  group.name = 'TerrainAndWater';

  const segments = 184;
  const baseGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
  baseGeo.rotateX(-Math.PI / 2);

  const posAttr = baseGeo.attributes.position;
  if (posAttr) {
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      posAttr.setY(i, getTerrainHeight(x, z));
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
    const mountainRock = new THREE.Color('#7f858b');
    const snowA = new THREE.Color('#edf5fc');
    const snowB = new THREE.Color('#dfeaf5');
    const triColor = new THREE.Color();

    for (let i = 0; i < tPos.count; i += 3) {
      const avgX = (tPos.getX(i) + tPos.getX(i + 1) + tPos.getX(i + 2)) / 3;
      const avgY = (tPos.getY(i) + tPos.getY(i + 1) + tPos.getY(i + 2)) / 3;
      const avgZ = (tPos.getZ(i) + tPos.getZ(i + 1) + tPos.getZ(i + 2)) / 3;
      const jitter = (rand() - 0.5) * 0.05;
      const sandBlend = getCoastalSandBlend(avgX, avgZ);
      const pineBlend = getPineForestBlend(avgX, avgZ);
      const mountainBlend = getMountainBlend(avgX, avgZ);
      const snowBlend = getSnowBlend(avgX, avgZ);

      if (avgY < WATER_LEVEL + 0.48) {
        triColor.copy(sandColor);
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
      } else if (mountainBlend > 0.2 && avgY > 6.5) {
        const rockWeight = Math.min(1, (avgY - 6.5) / 7.5);
        triColor.copy(hillGreen).lerp(mountainRock, rockWeight * mountainBlend);
      } else if (pineBlend > 0.2) {
        const baseGreen = rand() > 0.5 ? lushGreenA : lushGreenB;
        const pineFloor = rand() > 0.5 ? pineFloorA : pineFloorB;
        triColor.copy(baseGreen).lerp(pineFloor, pineBlend);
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

  // Faceted low-poly water plane animated on GPU via vertex displacement + flatShading screen derivatives
  const waterBase = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 120, 120);
  waterBase.rotateX(-Math.PI / 2);
  const waterGeo = waterBase.toNonIndexed();
  waterBase.dispose();
  waterGeo.computeVertexNormals();

  const waterUniforms = { uWaterTime: { value: 0 } };
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#34aadc',
    emissive: '#0e496b',
    emissiveIntensity: 0.2,
    roughness: 0.22,
    metalness: 0.12,
    transparent: true,
    opacity: 0.86,
    flatShading: true,
  });

  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = waterUniforms.uWaterTime;
    shader.vertexShader = `uniform float uWaterTime;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      transformed.y += sin(transformed.x * 0.45 + uWaterTime * 1.9) * 0.07
                     + cos(transformed.z * 0.35 + uWaterTime * 1.4) * 0.06;`,
    );
  };
  waterMat.customProgramCacheKey = () => 'low-poly-water-v1';

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(0, WATER_LEVEL, 0);
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  scene.add(group);

  return {
    update(elapsed, reducedMotion) {
      if (!reducedMotion) {
        waterUniforms.uWaterTime.value = elapsed;
      }
    },
  };
}
