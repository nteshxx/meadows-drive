import * as THREE from 'three';
import { createSeededRandom, getTerrainHeight, WATER_LEVEL, WORLD_SIZE } from '../terrainMath';

export interface TerrainWaterRig {
  update: (elapsed: number, reducedMotion: boolean) => void;
}

/** Builds faceted low-poly vertex-colored grass/shore terrain and animated low-poly water. */
export function createTerrainAndWater(scene: THREE.Scene): TerrainWaterRig {
  const group = new THREE.Group();
  group.name = 'TerrainAndWater';

  const segments = 112;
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
    const lushGreenA = new THREE.Color('#5dbd56');
    const lushGreenB = new THREE.Color('#6ccf62');
    const hillGreen = new THREE.Color('#4aa248');
    const triColor = new THREE.Color();

    for (let i = 0; i < tPos.count; i += 3) {
      const avgY = (tPos.getY(i) + tPos.getY(i + 1) + tPos.getY(i + 2)) / 3;
      const jitter = (rand() - 0.5) * 0.05;

      if (avgY < WATER_LEVEL + 0.48) {
        triColor.copy(sandColor);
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

  // Faceted low-poly water plane covering the river & lake basin
  const waterBase = new THREE.PlaneGeometry(88, WORLD_SIZE, 36, 92);
  waterBase.rotateX(-Math.PI / 2);
  const waterGeo = waterBase.toNonIndexed();
  waterBase.dispose();
  waterGeo.computeVertexNormals();

  const waterPos = waterGeo.attributes.position;
  const waterRestPositions = new Float32Array(waterPos?.array.length ?? 0);
  if (waterPos?.array instanceof Float32Array) {
    waterRestPositions.set(waterPos.array);
  }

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

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(-1.5, WATER_LEVEL, 0);
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  scene.add(group);

  return {
    update(elapsed, reducedMotion) {
      if (reducedMotion) return;
      const positionAttr = waterGeo.attributes.position;
      if (!positionAttr || !(positionAttr.array instanceof Float32Array)) return;

      const arr = positionAttr.array;
      for (let i = 0; i < arr.length; i += 3) {
        const rx = waterRestPositions[i] ?? 0;
        const rz = waterRestPositions[i + 2] ?? 0;
        arr[i + 1] =
          Math.sin(rx * 0.45 + elapsed * 1.9) * 0.07 + Math.cos(rz * 0.35 + elapsed * 1.4) * 0.06;
      }
      positionAttr.needsUpdate = true;
      waterGeo.computeVertexNormals();
    },
  };
}
