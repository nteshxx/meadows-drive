import * as THREE from 'three';
import { createSeededRandom } from '../terrainMath';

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

/** Builds warm EEVEE-inspired daylight lighting, atmospheric fog, sky backdrop, and drifting fog clouds. */
export function createEnvironment(scene: THREE.Scene): EnvironmentRig {
  const skyColor = new THREE.Color('#b6e0f5');
  scene.background = skyColor;
  scene.fog = new THREE.FogExp2('#cfe7f5', 0.00684);

  const group = new THREE.Group();
  group.name = 'Environment';

  // Soft sky-to-meadow bounce fill
  const hemiLight = new THREE.HemisphereLight('#d9f2ff', '#4b7b3e', 0.85);
  hemiLight.position.set(0, 60, 0);
  group.add(hemiLight);

  // Warm key sunlight with soft shadows following the car
  const sunLight = new THREE.DirectionalLight('#fff2d6', 2.25);
  sunLight.position.set(48, 68, 34);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 185;
  const shadowSpan = 52;
  const shadowTexelSize = (shadowSpan * 2) / 1024;
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.03;
  group.add(sunLight);
  group.add(sunLight.target);

  // Subtle cool rim fill from opposite horizon
  const rimLight = new THREE.DirectionalLight('#a8d8ff', 0.45);
  rimLight.position.set(-45, 25, -40);
  group.add(rimLight);

  // Low-poly stylized sun disc in the sky
  const sunDisc = new THREE.Mesh(
    new THREE.IcosahedronGeometry(5.5, 1),
    new THREE.MeshBasicMaterial({ color: '#fff4c2', fog: false }),
  );
  sunDisc.position.set(95, 92, 65);
  group.add(sunDisc);

  // Drifting fog clouds made of layered soft wisps
  const cloudGroup = new THREE.Group();
  const fogTexture = createFogTexture();
  const fogCloudMat = new THREE.SpriteMaterial({
    map: fogTexture,
    color: '#f2f8fc',
    transparent: true,
    opacity: 0.2016,
    depthWrite: false,
    fog: true,
  });
  const rand = createSeededRandom(4021);
  const clouds: { mesh: THREE.Group; speed: number; baseX: number }[] = [];

  for (let i = 0; i < 16; i++) {
    const cluster = new THREE.Group();
    const wispCount = 4 + Math.floor(rand() * 3);
    for (let p = 0; p < wispCount; p++) {
      const wisp = new THREE.Sprite(fogCloudMat);
      const width = 16 + rand() * 14;
      const height = 6.5 + rand() * 5;
      wisp.scale.set(width, height, 1);
      wisp.position.set(
        (p - (wispCount - 1) * 0.5) * 6.5 + (rand() - 0.5) * 3,
        (rand() - 0.5) * 2.2,
        (rand() - 0.5) * 5.5,
      );
      cluster.add(wisp);
    }
    const baseX = (rand() - 0.5) * 240;
    cluster.position.set(baseX, 24 + rand() * 18, (rand() - 0.5) * 220);
    cloudGroup.add(cluster);
    clouds.push({
      mesh: cluster,
      speed: 0.65 + rand() * 0.7,
      baseX,
    });
  }

  // Low-lying valley & meadow mist drifting near the ground
  const groundFogMat = new THREE.SpriteMaterial({
    map: fogTexture,
    color: '#e3f1fa',
    transparent: true,
    opacity: 0.108,
    depthWrite: false,
    fog: true,
  });
  for (let i = 0; i < 18; i++) {
    const cluster = new THREE.Group();
    const wispCount = 2 + Math.floor(rand() * 2);
    for (let p = 0; p < wispCount; p++) {
      const wisp = new THREE.Sprite(groundFogMat);
      wisp.scale.set(22 + rand() * 16, 6 + rand() * 4, 1);
      wisp.position.set((rand() - 0.5) * 10, (rand() - 0.5) * 1.2, (rand() - 0.5) * 8);
      cluster.add(wisp);
    }
    const baseX = (rand() - 0.5) * 210;
    cluster.position.set(baseX, 2.2 + rand() * 3.5, (rand() - 0.5) * 200);
    cloudGroup.add(cluster);
    clouds.push({
      mesh: cluster,
      speed: 0.35 + rand() * 0.45,
      baseX,
    });
  }
  group.add(cloudGroup);

  scene.add(group);

  let lastShadowX = Number.NaN;
  let lastShadowZ = Number.NaN;

  return {
    update(elapsed, carX, carZ, reducedMotion) {
      // Snap shadow frustum center to shadow texels to prevent shadow shimmer and redundant updates
      const snappedX = Math.round(carX / shadowTexelSize) * shadowTexelSize;
      const snappedZ = Math.round(carZ / shadowTexelSize) * shadowTexelSize;
      if (snappedX !== lastShadowX || snappedZ !== lastShadowZ) {
        lastShadowX = snappedX;
        lastShadowZ = snappedZ;
        sunLight.target.position.set(snappedX, 0, snappedZ);
        sunLight.position.set(snappedX + 48, 68, snappedZ + 34);
        sunLight.target.updateMatrixWorld();
      }

      if (!reducedMotion) {
        for (const c of clouds) {
          const wrapped = ((c.baseX + elapsed * c.speed + 130) % 260) - 130;
          c.mesh.position.x = wrapped;
        }
      }
    },
  };
}
