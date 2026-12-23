import * as THREE from 'three';
import type { CarState } from '../../types/world';
import { type Atmosphere, addSky, createAtmosphere, setSunAngle } from '../atmosphere';
import type { Conditions } from '../conditions';
import { createSeededRandom } from '../terrainMath';
import { precipitation } from '../weather';

export interface EnvironmentRig {
  sky: Atmosphere;
  update: (elapsed: number, car: CarState, reducedMotion: boolean, conditions: Conditions) => void;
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

/** Builds procedural atmosphere lighting, sunset/moonlight/cycle transitions, regional weather, headlights, and drifting clouds. */
export function createEnvironment(scene: THREE.Scene): EnvironmentRig {
  const skyColor = new THREE.Color('#b6e0f5');
  scene.background = skyColor;
  const fog = new THREE.FogExp2('#cfe7f5', 0.0036);
  scene.fog = fog;

  const group = new THREE.Group();
  group.name = 'Environment';

  // Soft sky-to-meadow bounce fill
  const hemiLight = new THREE.HemisphereLight('#d9f2ff', '#4b7b3e', 0.85);
  hemiLight.position.set(0, 60, 0);
  group.add(hemiLight);

  // Warm key sunlight / sunset / moonlight with texel-snapped shadows following the car
  const sunLight = new THREE.DirectionalLight('#fff2d6', 2.25);
  sunLight.position.set(48, 68, 34);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.autoUpdate = false;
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

  const sky = createAtmosphere();
  const weather = precipitation(group);
  const headlights = new THREE.SpotLight('#fff2cc', 0, 49, 0.49, 0.69, 1.35);
  group.add(headlights, headlights.target);
  addSky(group, sky);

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
  let lastShadowTime = -1;
  let lastLight = Number.NaN;
  const noonKey = sunLight.color.clone();
  const lateKey = new THREE.Color('#ffac66');
  const noonFill = hemiLight.color.clone();
  const lateFill = new THREE.Color('#f8c2ba');
  const moonKey = new THREE.Color('#94bfff');
  const moonFill = new THREE.Color('#7497ed');
  const sunOffset = sunLight.position.clone();

  return {
    sky,
    update(elapsed, car, reducedMotion, c) {
      const { x: carX, y: carY, z: carZ } = car;
      const evening = Math.min(c.light, 1);
      const night = Math.max(0, c.light - 1);
      setSunAngle(sky, c);
      weather(elapsed, carX, carY, carZ, reducedMotion, c);
      const overcast = sky.uCloud.value;
      fog.density = 0.0036 + overcast * 0.0026 + c.dust * 0.0013;
      fog.color.copy(sky.uHaze.value);
      // Keep the shadow-caster elevation high enough to prevent detached multi-metre streaks on low sun/moon angles.
      sunOffset.copy(sky.uSun.value);
      sunOffset.y = Math.max(0.45, sunOffset.y);
      sunOffset.normalize().multiplyScalar(90);
      sunLight.color.lerpColors(noonKey, lateKey, evening).lerp(moonKey, night);
      sunLight.intensity = (2.25 + evening * 1.45 - night * 3.38) * (1 - overcast * 0.72);
      sunLight.shadow.intensity = Math.max(0, 1 - night * 1.4) * (1 - overcast * 0.7);
      sunLight.castShadow = sunLight.shadow.intensity > 0.02;
      hemiLight.color.lerpColors(noonFill, lateFill, evening).lerp(moonFill, night);
      hemiLight.intensity = 0.85 + evening * 0.26 - night * 0.63;
      rimLight.intensity = 0.45 - evening * 0.27 - night * 0.08;
      scene.environmentIntensity = 0.45 - evening * 0.2 - night * 0.173;
      fogCloudMat.opacity = 0.2016 * (1 - night * 0.95);
      groundFogMat.opacity = 0.108 * (1 - night * 0.91);
      cloudGroup.visible = fogCloudMat.opacity > 0.008 || groundFogMat.opacity > 0.008;

      // Single broad headlight beam following the pitch of the car/road at night
      const dx = -Math.sin(car.heading);
      const dz = -Math.cos(car.heading);
      const slope = THREE.MathUtils.clamp(Math.tan(car.pitch), -0.19, 0.19);
      headlights.intensity = (car.surface === 'tunnel' ? 0 : 190) * night * night;
      headlights.visible = headlights.intensity > 0.05;
      if (headlights.visible) {
        headlights.position.set(carX + 2.15 * dx, carY + 1.02 + 2.15 * slope, carZ + 2.15 * dz);
        headlights.target.position.set(carX + 19 * dx, carY + 19 * slope, carZ + 19 * dz);
      }

      if (lastLight !== c.light) {
        lastLight = c.light;
        lastShadowX = Number.NaN;
      }

      // Snap shadow frustum center to shadow texels to prevent shimmer and redundant redraws
      const snappedX = Math.round(carX / shadowTexelSize) * shadowTexelSize;
      const snappedZ = Math.round(carZ / shadowTexelSize) * shadowTexelSize;
      const moved = snappedX !== lastShadowX || snappedZ !== lastShadowZ;
      const shadowInterval = car.vx ** 2 + car.vz ** 2 > 0.04 ? 1 / 12 : 0.25;
      if (moved || elapsed - lastShadowTime >= shadowInterval) {
        sunLight.shadow.needsUpdate = true;
        lastShadowTime = elapsed;
      }
      if (moved) {
        lastShadowX = snappedX;
        lastShadowZ = snappedZ;
        const elevation = Math.round(carY / shadowTexelSize) * shadowTexelSize;
        sunLight.target.position.set(snappedX, elevation, snappedZ);
        sunLight.position.copy(sunLight.target.position).add(sunOffset);
        sunLight.target.updateMatrixWorld();
      }

      if (!reducedMotion && cloudGroup.visible) {
        for (const cl of clouds) {
          const wrapped = ((cl.baseX + elapsed * cl.speed + 130) % 260) - 130;
          cl.mesh.position.x = wrapped;
        }
      }
    },
  };
}
