import * as THREE from 'three';
import { type Atmosphere, createWater } from '../atmosphere';
import {
  createSeededRandom,
  getCanyonBlend,
  getCircuitBlend,
  getCircuitGravelBlend,
  getCoastalSandBlend,
  getDeltaBlend,
  getDesertBlend,
  getLakeBeachBlend,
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

/** Builds faceted low-poly vertex-colored biome terrain and GPU-animated shader water synced to atmosphere. */
export function createTerrainAndWater(scene: THREE.Scene, sky: Atmosphere): TerrainWaterRig {
  const group = new THREE.Group();
  group.name = 'TerrainAndWater';

  const segments = 200;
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
    const mtnMeadow = new THREE.Color('#4c8f4b');
    const mtnGranite = new THREE.Color('#778188');
    const mtnSummitSnow = new THREE.Color('#e3eef8');
    const snowA = new THREE.Color('#edf5fc');
    const snowB = new THREE.Color('#dfeaf5');
    const desertSandA = new THREE.Color('#e8c988');
    const desertSandB = new THREE.Color('#dcb874');
    const canyonFloorA = new THREE.Color('#d29f6c');
    const canyonFloorB = new THREE.Color('#c48c59');
    const canyonRockA = new THREE.Color('#b66a42');
    const canyonRockB = new THREE.Color('#a45a38');
    const deltaGrassA = new THREE.Color('#5eab53');
    const deltaGrassB = new THREE.Color('#519847');
    const circuitGrassA = new THREE.Color('#52aa4e');
    const circuitGrassB = new THREE.Color('#489747');
    const circuitRock = new THREE.Color('#6e7b77');
    const lakeHill = new THREE.Color('#56a24b');

    const meadowBase = new THREE.Color();
    const canyonTone = new THREE.Color();
    const desertTone = new THREE.Color();
    const snowTone = new THREE.Color();
    const mtnTone = new THREE.Color();
    const circuitTone = new THREE.Color();
    const beachTone = new THREE.Color();
    const deltaTone = new THREE.Color();
    const pineTone = new THREE.Color();
    const lakeTone = new THREE.Color();
    const triColor = new THREE.Color();

    const smooth = (e0: number, e1: number, x: number): number => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };

    for (let i = 0; i < tPos.count; i += 3) {
      const avgX = (tPos.getX(i) + tPos.getX(i + 1) + tPos.getX(i + 2)) / 3;
      const avgY = (tPos.getY(i) + tPos.getY(i + 1) + tPos.getY(i + 2)) / 3;
      const avgZ = (tPos.getZ(i) + tPos.getZ(i + 1) + tPos.getZ(i + 2)) / 3;
      const jitter = (rand() - 0.5) * 0.045;

      const wCoast = getCoastalSandBlend(avgX, avgZ);
      const wPine = getPineForestBlend(avgX, avgZ);
      const wMtn = getMountainBlend(avgX, avgZ);
      const wSnow = getSnowBlend(avgX, avgZ);
      const desertShoreKeep = smooth(170, 230, avgX) * smooth(320, 380, avgZ);
      const wDesert = Math.max(getDesertBlend(avgX, avgZ), desertShoreKeep);
      const wDelta = getDeltaBlend(avgX, avgZ);
      const wCanyon = getCanyonBlend(avgX, avgZ);
      const wCircuit = getCircuitBlend(avgX, avgZ);
      const wGravel = getCircuitGravelBlend(avgX, avgZ);
      const wLakeBeach = getLakeBeachBlend(avgX, avgZ) * (1 - smooth(1.1, 2.0, avgY));
      // East Lakeshore perimeter blend so East end-of-world hills harmonize with Lake, Circuit & Desert
      const wLake =
        smooth(125, 165, avgX) * (1 - smooth(125, 165, avgZ)) * smooth(-110, -75, avgZ) * (1 - wLakeBeach);

      // Compute biome target palette colors smoothly
      const hillLerp = smooth(2.0, 9.5, avgY);
      meadowBase.copy(rand() > 0.5 ? lushGreenA : lushGreenB).lerp(hillGreen, hillLerp * 0.72);

      // Desert: sunlit sand blending to warm rocky crests on upper perimeter ridges
      desertTone
        .copy(rand() > 0.5 ? desertSandA : desertSandB)
        .lerp(headlandRock, smooth(5.2, 14.0, avgY) * 0.38);

      // Canyon: dry ochre-sand canyon basin transitioning smoothly up into stratified red sandstone & cliff shelves
      canyonTone
        .copy(rand() > 0.5 ? canyonFloorA : canyonFloorB)
        .lerp(rand() > 0.5 ? canyonRockA : canyonRockB, smooth(4.5, 12.5, avgY));

      // Frost Peak: bright alpine snow, exposing dark alpine slate only on the steepest Yeti peaks
      snowTone
        .copy(rand() > 0.5 ? snowA : snowB)
        .lerp(mtnGranite, smooth(24.0, 36.0, avgY) * 0.28);

      // Alpine Switchbacks & Northern End-of-World Mountains: mountain forest -> granite cliffs -> high snow caps
      mtnTone
        .copy(mtnMeadow)
        .lerp(mtnGranite, smooth(6.5, 15.5, avgY))
        .lerp(mtnSummitSnow, smooth(19.5, 29.0, avgY) * 0.88);

      // Pine Forest floor
      pineTone.copy(rand() > 0.5 ? pineFloorA : pineFloorB);

      // Delta Village wetland greens extending smoothly across the SW world-edge hills
      deltaTone.copy(rand() > 0.5 ? deltaGrassA : deltaGrassB).lerp(hillGreen, smooth(3.0, 12.0, avgY) * 0.35);

      // Coast sand & rocky headland
      beachTone
        .copy(rand() > 0.5 ? beachSandA : beachSandB)
        .lerp(headlandRock, smooth(2.0, 4.2, avgY));

      // Skyline Circuit turf, gravel traps & NE mountain foothills
      circuitTone
        .copy(rand() > 0.5 ? circuitGrassA : circuitGrassB)
        .lerp(circuitRock, smooth(5.0, 15.0, avgY) * 0.55)
        .lerp(rand() > 0.5 ? beachSandA : beachSandB, wGravel);

      // East Lakeshore green & outer hills
      lakeTone
        .copy(rand() > 0.5 ? lushGreenA : lushGreenB)
        .lerp(lakeHill, smooth(2.5, 11.0, avgY));

      // Continuous weighted additive blend across every active region (zero hard border seams)
      const totalBiomeWeight =
        wDesert +
        wCanyon +
        wSnow +
        wMtn +
        wPine +
        wDelta +
        wCoast +
        wCircuit +
        wLake +
        wLakeBeach +
        wGravel;

      if (totalBiomeWeight <= 1e-4) {
        triColor.copy(meadowBase);
      } else {
        const norm = totalBiomeWeight > 1 ? 1 / totalBiomeWeight : 1;
        const wMeadow = Math.max(0, 1 - totalBiomeWeight);
        let r = meadowBase.r * wMeadow;
        let g = meadowBase.g * wMeadow;
        let b = meadowBase.b * wMeadow;

        const accum = (c: THREE.Color, w: number) => {
          if (w <= 0) return;
          const wn = w * norm;
          r += c.r * wn;
          g += c.g * wn;
          b += c.b * wn;
        };

        accum(desertTone, wDesert);
        accum(canyonTone, wCanyon);
        accum(snowTone, wSnow);
        accum(mtnTone, wMtn);
        accum(pineTone, wPine);
        accum(deltaTone, wDelta);
        accum(beachTone, wCoast);
        accum(circuitTone, wCircuit);
        accum(lakeTone, wLake);
        accum(rand() > 0.5 ? beachSandA : beachSandB, wLakeBeach + wGravel * (1 - wCircuit));
        triColor.setRGB(r, g, b);
      }

      // Smooth shoreline sand transition near water level
      const shoreWeight = 1 - smooth(WATER_LEVEL + 0.12, WATER_LEVEL + 0.65, avgY);
      if (shoreWeight > 0) {
        triColor.lerp(sandColor, shoreWeight);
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

  // Depth-aware animated water plane synced to the sky dome (shoreline foam + sun/moon reflections)
  const { material: waterMat, clock } = createWater(sky);
  const waterSegs = 200;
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
