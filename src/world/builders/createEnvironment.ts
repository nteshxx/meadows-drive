import * as THREE from 'three';
import { createSeededRandom, WORLD_SIZE } from '../terrainMath';

export interface EnvironmentRig {
  update: (elapsed: number, carX: number, carZ: number, reducedMotion: boolean) => void;
}

/** Generates a soft radial alpha gradient texture for wispy fog clouds. */
function createFogTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const center = size / 2;
    const gradient = ctx.createRadialGradient(center, center, 2, center, center, center);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
    gradient.addColorStop(0.35, 'rgba(245, 251, 255, 0.65)');
    gradient.addColorStop(0.7, 'rgba(230, 244, 252, 0.2)');
    gradient.addColorStop(1, 'rgba(230, 244, 252, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

/** Builds warm golden-daylight lighting, 4000m vista fog, sky sun disc, and drifting clouds. */
export function createEnvironment(scene: THREE.Scene): EnvironmentRig {
  const skyColor = new THREE.Color('#b8e2f7');
  scene.background = skyColor;
  scene.fog = new THREE.FogExp2('#d9ebf6', 0.00046);

  const group = new THREE.Group();
  group.name = 'Environment';

  // Soft sky-to-ground bounce fill (warm-cool split for crisp faceted polygon readability)
  const hemiLight = new THREE.HemisphereLight('#d7f0ff', '#587544', 0.9);
  hemiLight.position.set(0, 250, 0);
  group.add(hemiLight);

  // Warm key sunlight with crisp 2048px shadows tracking the vehicle
  const sunLight = new THREE.DirectionalLight('#ffedd0', 2.45);
  sunLight.position.set(160, 210, 115);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 560;
  const shadowSpan = 105;
  const shadowTexelSize = (shadowSpan * 2) / 2048;
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.04;
  group.add(sunLight);
  group.add(sunLight.target);

  // Subtle cool rim fill from opposite horizon
  const rimLight = new THREE.DirectionalLight('#9ad1ff', 0.55);
  rimLight.position.set(-140, 80, -120);
  group.add(rimLight);

  // Low-poly stylized sun disc high in the vista sky
  const sunDisc = new THREE.Mesh(
    new THREE.IcosahedronGeometry(34, 1),
    new THREE.MeshBasicMaterial({ color: '#fff4c2', fog: false }),
  );
  sunDisc.position.set(950, 720, 680);
  group.add(sunDisc);

  // Drifting high-altitude clouds across the 4000m world
  const cloudGroup = new THREE.Group();
  const fogTexture = createFogTexture();
  const fogCloudMat = new THREE.SpriteMaterial({
    map: fogTexture,
    color: '#f5f9fc',
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    fog: true,
  });
  const rand = createSeededRandom(4021);
  const clouds: { mesh: THREE.Group; speed: number; baseX: number }[] = [];
  const cloudSpan = WORLD_SIZE * 0.9;
  const cloudHalf = cloudSpan * 0.5;

  for (let i = 0; i < 42; i++) {
    const cluster = new THREE.Group();
    const wispCount = 4 + Math.floor(rand() * 3);
    for (let p = 0; p < wispCount; p++) {
      const wisp = new THREE.Sprite(fogCloudMat);
      const width = 95 + rand() * 85;
      const height = 34 + rand() * 26;
      wisp.scale.set(width, height, 1);
      wisp.position.set(
        (p - (wispCount - 1) * 0.5) * 38 + (rand() - 0.5) * 18,
        (rand() - 0.5) * 12,
        (rand() - 0.5) * 32,
      );
      cluster.add(wisp);
    }
    const baseX = (rand() - 0.5) * cloudSpan;
    cluster.position.set(baseX, 155 + rand() * 75, (rand() - 0.5) * cloudSpan);
    cloudGroup.add(cluster);
    clouds.push({
      mesh: cluster,
      speed: 2.2 + rand() * 2.5,
      baseX,
    });
  }
  group.add(cloudGroup);

  scene.add(group);

  let lastShadowX = Number.NaN;
  let lastShadowZ = Number.NaN;

  return {
    update(elapsed, carX, carZ, reducedMotion) {
      // Snap shadow frustum center to shadow texels to prevent shadow shimmer
      const snappedX = Math.round(carX / shadowTexelSize) * shadowTexelSize;
      const snappedZ = Math.round(carZ / shadowTexelSize) * shadowTexelSize;
      if (snappedX !== lastShadowX || snappedZ !== lastShadowZ) {
        lastShadowX = snappedX;
        lastShadowZ = snappedZ;
        sunLight.target.position.set(snappedX, 0, snappedZ);
        sunLight.position.set(snappedX + 160, 210, snappedZ + 115);
        sunLight.target.updateMatrixWorld();
      }

      if (!reducedMotion) {
        for (const c of clouds) {
          const wrapped = ((c.baseX + elapsed * c.speed + cloudHalf) % cloudSpan) - cloudHalf;
          c.mesh.position.x = wrapped;
        }
      }
    },
  };
}
