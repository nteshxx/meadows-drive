import * as THREE from 'three';
import {
  bpToWorld,
  createSeededRandom,
  DAM_POS,
  DAM_WATER_LEVEL,
  getAlpineBlend,
  getCastleBlend,
  getCoastalSandBlend,
  getDesertBlend,
  getDowntownPadBlend,
  getFarmlandBlend,
  getPortPadBlend,
  getSnowBlend,
  getTerrainHeight,
  WATER_LEVEL,
  WORLD_SIZE,
  worldToBp,
} from '../terrainMath';

export interface TerrainWaterRig {
  update: (elapsed: number, reducedMotion: boolean) => void;
}

/** Populates `aWaterDepth` vertex attribute on a horizontal water mesh relative to `waterY`. */
function attachWaterDepthAttribute(
  geo: THREE.BufferGeometry,
  offsetX: number,
  offsetZ: number,
  waterY: number,
): void {
  const pos = geo.attributes.position;
  if (!pos) return;
  const depths = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + offsetX;
    const wz = pos.getZ(i) + offsetZ;
    depths[i] = waterY - getTerrainHeight(wx, wz);
  }
  geo.setAttribute('aWaterDepth', new THREE.BufferAttribute(depths, 1));
}

/** Builds 4000m faceted 7-biome terrain, depth-shaded shoreline foam water, and alpine dam reservoir/waterfall. */
export function createTerrainAndWater(scene: THREE.Scene): TerrainWaterRig {
  const group = new THREE.Group();
  group.name = 'TerrainAndWater';

  const segments = 240;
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

  // Non-indexed so every triangle gets crisp flat shading, slope-aware color, and per-face jitter
  const terrainGeo = baseGeo.toNonIndexed();
  baseGeo.dispose();
  terrainGeo.computeVertexNormals();

  const tPos = terrainGeo.attributes.position;
  if (tPos) {
    const colors = new Float32Array(tPos.count * 3);
    const rand = createSeededRandom(1337);

    // Palette aligned to assets/map_top_view.png
    const shallowWaterSand = new THREE.Color('#86d5cb');
    const beachSandA = new THREE.Color('#f1da97');
    const beachSandB = new THREE.Color('#e6c97d');
    const headlandRock = new THREE.Color('#8a847b');

    const meadowA = new THREE.Color('#74b94c');
    const meadowB = new THREE.Color('#85c757');
    const farmGold = new THREE.Color('#d8be5e');
    const farmGreen = new THREE.Color('#6aa846');
    const farmSoil = new THREE.Color('#9e7c55');

    const downtownConcrete = new THREE.Color('#b6bdc4');
    const portConcrete = new THREE.Color('#9da6ae');

    const alpineGrass = new THREE.Color('#5a8f49');
    const alpineRock = new THREE.Color('#80858c');
    const snowA = new THREE.Color('#f2f7fc');
    const snowB = new THREE.Color('#e3edf7');

    const desertSandA = new THREE.Color('#e5b982');
    const desertSandB = new THREE.Color('#d9a970');
    const canyonMesa = new THREE.Color('#c26846');
    const canyonCliff = new THREE.Color('#a44e34');

    const castleGrassA = new THREE.Color('#88ad47');
    const castleAutumn = new THREE.Color('#c5873e');
    const castleRock = new THREE.Color('#878279');

    const triColor = new THREE.Color();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    const faceNormal = new THREE.Vector3();

    for (let i = 0; i < tPos.count; i += 3) {
      a.fromBufferAttribute(tPos, i);
      b.fromBufferAttribute(tPos, i + 1);
      c.fromBufferAttribute(tPos, i + 2);

      ab.subVectors(b, a);
      ac.subVectors(c, a);
      faceNormal.crossVectors(ab, ac).normalize();
      const ny = Math.abs(faceNormal.y);
      const steepCliff = Math.max(0, Math.min(1, (0.86 - ny) / 0.24));

      const avgX = (a.x + b.x + c.x) / 3;
      const avgY = (a.y + b.y + c.y) / 3;
      const avgZ = (a.z + b.z + c.z) / 3;
      const [bpX, bpY] = worldToBp(avgX, avgZ);
      const jitter = (rand() - 0.5) * 0.045;

      const alpineBlend = getAlpineBlend(avgX, avgZ);
      const snowBlend = getSnowBlend(avgX, avgZ);
      const sandBlend = getCoastalSandBlend(avgX, avgZ);
      const desertBlend = getDesertBlend(avgX, avgZ);
      const farmBlend = getFarmlandBlend(avgX, avgZ);
      const portBlend = getPortPadBlend(avgX, avgZ);
      const castleBlend = getCastleBlend(avgX, avgZ);
      const downtownBlend = getDowntownPadBlend(avgX, avgZ);

      if (avgY < WATER_LEVEL + 0.45) {
        triColor.copy(shallowWaterSand);
      } else if (snowBlend > 0.2) {
        const snowTone = rand() > 0.5 ? snowA : snowB;
        const base = alpineBlend > 0.3 ? alpineRock : alpineGrass;
        triColor.copy(base).lerp(snowTone, snowBlend * (1 - steepCliff * 0.65));
      } else if (desertBlend > 0.2) {
        const flatDesert = rand() > 0.5 ? desertSandA : desertSandB;
        const strataTone = avgY > 15 ? canyonMesa : canyonCliff;
        const rockWeight = Math.max(steepCliff, Math.min(1, Math.max(0, avgY - 12) / 10));
        triColor.copy(flatDesert).lerp(strataTone, rockWeight * desertBlend);
      } else if (portBlend > 0.45) {
        triColor.copy(meadowA).lerp(portConcrete, portBlend);
      } else if (downtownBlend > 0.45 && steepCliff < 0.3) {
        triColor.copy(meadowA).lerp(downtownConcrete, downtownBlend * 0.88);
      } else if (sandBlend > 0.2) {
        if (avgY > 5.5 || steepCliff > 0.45) {
          triColor.copy(headlandRock);
        } else {
          const base = rand() > 0.5 ? meadowA : meadowB;
          const beach = rand() > 0.5 ? beachSandA : beachSandB;
          triColor.copy(base).lerp(beach, sandBlend);
        }
      } else if (alpineBlend > 0.2) {
        const rockWeight = Math.max(steepCliff, Math.min(1, Math.max(0, avgY - 14) / 22));
        triColor.copy(alpineGrass).lerp(alpineRock, rockWeight * alpineBlend);
      } else if (castleBlend > 0.2) {
        const turf = rand() > 0.35 ? castleGrassA : castleAutumn;
        triColor.copy(turf).lerp(castleRock, steepCliff * 0.85);
      } else if (farmBlend > 0.35) {
        const cellX = Math.floor(bpX / 28);
        const cellY = Math.floor(bpY / 24);
        const patchHash = ((cellX * 73856093) ^ (cellY * 19349663)) & 3;
        const patchColor =
          patchHash === 0
            ? farmGold
            : patchHash === 1
              ? farmGreen
              : patchHash === 2
                ? meadowB
                : farmSoil;
        triColor.copy(meadowA).lerp(patchColor, farmBlend);
      } else {
        const base = rand() > 0.5 ? meadowA : meadowB;
        triColor.copy(base).lerp(alpineRock, steepCliff * 0.75);
      }

      triColor.offsetHSL(0, jitter * 0.35, jitter);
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

  // Shared GPU water shader with wave displacement, shallow turquoise tinting, and animated shoreline foam
  const waterUniforms = { uWaterTime: { value: 0 } };
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#2da4d8',
    emissive: '#0c4768',
    emissiveIntensity: 0.22,
    roughness: 0.18,
    metalness: 0.14,
    transparent: true,
    opacity: 0.88,
    flatShading: true,
  });

  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = waterUniforms.uWaterTime;
    shader.vertexShader = `uniform float uWaterTime;
attribute float aWaterDepth;
varying float vWaterDepth;
varying vec3 vWaterWorldPos;
${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vWaterDepth = aWaterDepth;
      transformed.y += sin(transformed.x * 0.18 + uWaterTime * 1.8) * 0.12
                     + cos(transformed.z * 0.15 + uWaterTime * 1.35) * 0.10;
      vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
    );

    shader.fragmentShader = `uniform float uWaterTime;
varying float vWaterDepth;
varying vec3 vWaterWorldPos;
${shader.fragmentShader}`.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float shallowT = 1.0 - smoothstep(0.0, 2.8, max(0.0, vWaterDepth));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.85, 0.82), shallowT * 0.72);
      float wavePhase = sin(vWaterWorldPos.x * 0.22 + uWaterTime * 2.1) * 0.14
                      + cos(vWaterWorldPos.z * 0.19 - uWaterTime * 1.7) * 0.12;
      float dFoam = vWaterDepth + wavePhase;
      float foamBand = smoothstep(-0.35, 0.05, dFoam) * (1.0 - smoothstep(0.18, 0.9, dFoam));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.94, 0.99, 1.0), foamBand * 0.85);
      diffuseColor.a = clamp(diffuseColor.a + foamBand * 0.1, 0.0, 1.0);`,
    );
  };
  waterMat.customProgramCacheKey = () => 'low-poly-water-foam-v3';

  // 1. Sea-level water mesh (Southern Sea, Eastern Harbor, Central River, Central Lake)
  const waterBase = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 150, 150);
  waterBase.rotateX(-Math.PI / 2);
  const waterGeo = waterBase.toNonIndexed();
  waterBase.dispose();
  attachWaterDepthAttribute(waterGeo, 0, 0, WATER_LEVEL);
  waterGeo.computeVertexNormals();

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(0, WATER_LEVEL, 0);
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // 2. Elevated Alpine Dam Reservoir water mesh (Zone 02, clipped cleanly west of the dam crest)
  const [resCenterX, resCenterZ] = bpToWorld(222, 595);
  const reservoirWidth = (254 - 190) * 4; // 256m E-W, east edge at bpX = 254 (DAM_POS)
  const reservoirDepth = 270;
  const reservoirBase = new THREE.PlaneGeometry(reservoirWidth, reservoirDepth, 28, 28);
  reservoirBase.rotateX(-Math.PI / 2);
  const reservoirGeo = reservoirBase.toNonIndexed();
  reservoirBase.dispose();
  attachWaterDepthAttribute(reservoirGeo, resCenterX, resCenterZ, DAM_WATER_LEVEL);
  reservoirGeo.computeVertexNormals();

  const reservoirMesh = new THREE.Mesh(reservoirGeo, waterMat);
  reservoirMesh.position.set(resCenterX, DAM_WATER_LEVEL, resCenterZ);
  reservoirMesh.receiveShadow = true;
  group.add(reservoirMesh);

  // 3. Faceted Dam Spillway Waterfall & Plunge Pool Foam (cascading east from DAM_POS down to river)
  const chuteGeo = new THREE.PlaneGeometry(46, 1, 8, 14);
  const chutePos = chuteGeo.attributes.position;
  if (chutePos) {
    const startX = DAM_POS.x + 2;
    const endX = DAM_POS.x + 98;
    const startY = DAM_WATER_LEVEL - 0.6;
    const endY = WATER_LEVEL - 0.4;
    for (let i = 0; i < chutePos.count; i++) {
      const lateral = chutePos.getX(i);
      const t = 0.5 - chutePos.getY(i); // 0 at crest, 1 at plunge pool
      const x = startX + (endX - startX) * t;
      const y = startY + (endY - startY) * t ** 1.35 + Math.sin(lateral * 0.45 + t * 5) * 0.35;
      const z = DAM_POS.z + lateral + Math.sin(t * Math.PI) * 3.5;
      chutePos.setXYZ(i, x, y, z);
    }
  }
  const waterfallGeo = chuteGeo.toNonIndexed();
  chuteGeo.dispose();
  waterfallGeo.computeVertexNormals();

  const waterfallMat = new THREE.MeshStandardMaterial({
    color: '#63d8e6',
    emissive: '#1e788e',
    emissiveIntensity: 0.28,
    roughness: 0.25,
    metalness: 0.08,
    transparent: true,
    opacity: 0.9,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  waterfallMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = waterUniforms.uWaterTime;
    shader.vertexShader = `varying vec2 vWfUv;
${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vWfUv = uv;`,
    );
    shader.fragmentShader = `uniform float uWaterTime;
varying vec2 vWfUv;
${shader.fragmentShader}`.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float streak = sin(vWfUv.x * 28.0) * 0.5 + 0.5;
      float scroll = sin(vWfUv.y * 22.0 + uWaterTime * 9.5 + streak * 2.0) * 0.5 + 0.5;
      float bottomSplash = 1.0 - smoothstep(0.0, 0.28, vWfUv.y);
      float foam = clamp(scroll * 0.55 + bottomSplash * 0.85, 0.0, 1.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.99, 1.0), foam * 0.82);`,
    );
  };
  waterfallMat.customProgramCacheKey = () => 'low-poly-waterfall-v1';

  const waterfallMesh = new THREE.Mesh(waterfallGeo, waterfallMat);
  group.add(waterfallMesh);

  // Plunge pool foam ring at the base of the spillway
  const [poolX, poolZ] = bpToWorld(278, 591);
  const plungeRingGeo = new THREE.RingGeometry(10, 26, 14);
  plungeRingGeo.rotateX(-Math.PI / 2);
  const plungeMat = new THREE.MeshBasicMaterial({
    color: '#e8fbff',
    transparent: true,
    opacity: 0.65,
  });
  const plungePool = new THREE.Mesh(plungeRingGeo, plungeMat);
  plungePool.position.set(poolX, WATER_LEVEL + 0.14, poolZ);
  group.add(plungePool);

  scene.add(group);

  return {
    update(elapsed, reducedMotion) {
      if (!reducedMotion) {
        waterUniforms.uWaterTime.value = elapsed;
        const pulse = 1 + Math.sin(elapsed * 3.4) * 0.06;
        plungePool.scale.set(pulse, 1, pulse);
      }
    },
  };
}
