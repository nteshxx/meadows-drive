import * as THREE from 'three';
import { createSeededRandom } from '../terrainMath';

export interface EnvironmentRig {
  update: (elapsed: number, carX: number, carZ: number, reducedMotion: boolean) => void;
}

/** Builds warm EEVEE-inspired daylight lighting, atmospheric fog, sky backdrop, and drifting low-poly clouds. */
export function createEnvironment(scene: THREE.Scene): EnvironmentRig {
  const skyColor = new THREE.Color('#9fd8f5');
  scene.background = skyColor;
  scene.fog = new THREE.FogExp2('#bfe4f7', 0.0046);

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

  // Drifting low-poly clouds
  const cloudGroup = new THREE.Group();
  const cloudMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.92,
    metalness: 0,
    flatShading: true,
  });
  const puffGeo = new THREE.DodecahedronGeometry(1, 0);
  const rand = createSeededRandom(4021);
  const clouds: { mesh: THREE.Group; speed: number; baseX: number }[] = [];

  for (let i = 0; i < 14; i++) {
    const cluster = new THREE.Group();
    const puffCount = 3 + Math.floor(rand() * 3);
    for (let p = 0; p < puffCount; p++) {
      const puff = new THREE.Mesh(puffGeo, cloudMat);
      const scale = 2.4 + rand() * 2.2;
      puff.scale.set(scale * 1.35, scale * 0.72, scale);
      puff.position.set(
        (p - (puffCount - 1) * 0.5) * 3.1,
        (rand() - 0.5) * 0.8,
        (rand() - 0.5) * 1.8,
      );
      cluster.add(puff);
    }
    const baseX = (rand() - 0.5) * 240;
    cluster.position.set(baseX, 34 + rand() * 14, (rand() - 0.5) * 220);
    cloudGroup.add(cluster);
    clouds.push({
      mesh: cluster,
      speed: 0.65 + rand() * 0.7,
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
