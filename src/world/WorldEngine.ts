import * as THREE from 'three';
import type {
  CameraMode,
  CarState,
  CircleCollider,
  DriveInput,
  SurfaceType,
  WorldEngineOptions,
} from '../types/world';
import { type CarRig, createCar } from './builders/createCar';
import { createEnvironment, type EnvironmentRig } from './builders/createEnvironment';
import { createFoliage } from './builders/createFoliage';
import { createHouses } from './builders/createHouses';
import { createRoads } from './builders/createRoads';
import { createTerrainAndWater, type TerrainWaterRig } from './builders/createTerrainAndWater';
import { createInitialCarState, stepCarPhysics } from './carPhysics';

function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      geometries.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const mat of obj.material) materials.add(mat);
      } else {
        materials.add(obj.material);
      }
    }
  });

  for (const geo of geometries) geo.dispose();
  for (const mat of materials) mat.dispose();
}

const KEY_BINDINGS: Record<string, keyof DriveInput> = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'backward',
  ArrowDown: 'backward',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'brake',
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

/** Self-contained Three.js open-world engine with clean React mount/unmount lifecycle. */
export class WorldEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly container: HTMLElement;
  private readonly onTelemetry: WorldEngineOptions['onTelemetry'];
  private readonly onCameraModeChange: WorldEngineOptions['onCameraModeChange'];

  private readonly carState: CarState;
  private readonly driveInput: DriveInput = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    brake: false,
  };

  private readonly environment: EnvironmentRig;
  private readonly terrainWater: TerrainWaterRig;
  private readonly colliders: CircleCollider[];
  private readonly car: CarRig;

  private readonly camPos = new THREE.Vector3();
  private readonly camLookAt = new THREE.Vector3();
  private readonly desiredCamPos = new THREE.Vector3();
  private readonly desiredLookAt = new THREE.Vector3();
  private readonly motionQuery: MediaQueryList;

  private cameraMode: CameraMode = 'chase';
  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private lastHudUpdate = 0;
  private lastReportedSpeed = 0;
  private lastReportedSurface: SurfaceType = 'road';
  private resizeObserver: ResizeObserver;
  private disposed = false;

  constructor(options: WorldEngineOptions) {
    this.container = options.container;
    this.onTelemetry = options.onTelemetry;
    this.onCameraModeChange = options.onCameraModeChange;
    this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.className = 'world-canvas';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(54, width / height, 0.25, 320);

    this.environment = createEnvironment(this.scene);
    this.terrainWater = createTerrainAndWater(this.scene);
    createRoads(this.scene);
    const houses = createHouses(this.scene);
    const foliage = createFoliage(this.scene, houses.exclusionZones);
    this.colliders = [...houses.colliders, ...foliage.colliders];
    this.car = createCar(this.scene);

    this.carState = createInitialCarState();
    this.syncCarTransform();
    this.snapCamera();

    this.lastReportedSpeed = 0;
    this.lastReportedSurface = this.carState.surface;
    this.onTelemetry({ speedKmh: 0, surface: this.carState.surface });

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.resetInputs);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.resizeObserver = new ResizeObserver(this.handleResize);
    this.resizeObserver.observe(this.container);

    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  public resetCar(): void {
    Object.assign(this.carState, createInitialCarState());
    this.syncCarTransform();
    this.snapCamera();
  }

  public toggleCameraMode(): void {
    this.cameraMode = this.cameraMode === 'chase' ? 'overhead' : 'chase';
    this.onCameraModeChange(this.cameraMode);
  }

  public setTouchControl(control: keyof DriveInput, active: boolean): void {
    this.driveInput[control] = active;
  }

  private readonly handleResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private updateKey(code: string, pressed: boolean): boolean {
    const control = KEY_BINDINGS[code];
    if (!control) return false;
    this.driveInput[control] = pressed;
    return true;
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (isEditableElement(event.target)) return;

    if (event.code === 'KeyR' && !event.repeat) {
      this.resetCar();
      return;
    }
    if (event.code === 'KeyC' && !event.repeat) {
      this.toggleCameraMode();
      return;
    }

    if (
      this.updateKey(event.code, true) &&
      (event.code === 'Space' || event.code.startsWith('Arrow'))
    ) {
      // Prevent Space from activating a focused HUD button and Arrows from scrolling
      event.preventDefault();
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.updateKey(event.code, false);
  };

  private readonly resetInputs = (): void => {
    this.driveInput.forward = false;
    this.driveInput.backward = false;
    this.driveInput.left = false;
    this.driveInput.right = false;
    this.driveInput.brake = false;
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.disposed) return;
    if (document.hidden) {
      this.resetInputs();
      if (this.rafId !== 0) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
    } else if (this.rafId === 0) {
      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  private syncCarTransform(): void {
    this.car.root.position.set(this.carState.x, this.carState.y, this.carState.z);
    this.car.root.rotation.order = 'YXZ';
    this.car.root.rotation.y = this.carState.heading;
    this.car.root.rotation.x = this.carState.pitch;
    this.car.root.rotation.z = this.carState.roll;

    this.car.bodyGroup.rotation.x = this.carState.bodyPitch;
    this.car.bodyGroup.rotation.z = this.carState.bodyRoll;

    this.car.frontLeftPivot.rotation.y = this.carState.steerAngle;
    this.car.frontRightPivot.rotation.y = this.carState.steerAngle;

    for (const wheel of this.car.wheels) {
      wheel.rotation.x = this.carState.wheelSpin;
    }

    this.car.brakeMaterial.emissiveIntensity = this.carState.isBraking ? 1.85 : 0.3;
  }

  private computeDesiredCamera(): void {
    const fx = -Math.sin(this.carState.heading);
    const fz = -Math.cos(this.carState.heading);

    if (this.cameraMode === 'chase') {
      const speedPullback = Math.min(2.8, Math.abs(this.carState.speed) * 0.041);
      const backDist = 10.2 + speedPullback;
      this.desiredCamPos.set(
        this.carState.x - fx * backDist,
        this.carState.y + 5.1 + speedPullback * 0.3,
        this.carState.z - fz * backDist,
      );
      this.desiredLookAt.set(
        this.carState.x + fx * 3.8,
        this.carState.y + 1.3,
        this.carState.z + fz * 3.8,
      );
    } else {
      this.desiredCamPos.set(this.carState.x - fx * 7, this.carState.y + 27, this.carState.z + 18);
      this.desiredLookAt.set(this.carState.x, this.carState.y + 0.5, this.carState.z);
    }
  }

  private snapCamera(): void {
    this.computeDesiredCamera();
    this.camPos.copy(this.desiredCamPos);
    this.camLookAt.copy(this.desiredLookAt);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLookAt);
  }

  private readonly tick = (now: number): void => {
    if (this.disposed) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    const reducedMotion = this.motionQuery.matches;

    stepCarPhysics(this.carState, this.driveInput, this.colliders, dt);
    this.syncCarTransform();

    this.environment.update(this.elapsed, this.carState.x, this.carState.z, reducedMotion);
    this.terrainWater.update(this.elapsed, reducedMotion);

    this.computeDesiredCamera();
    const camFollow = reducedMotion ? 1 : 1 - Math.exp(-7.5 * dt);
    this.camPos.lerp(this.desiredCamPos, camFollow);
    this.camLookAt.lerp(this.desiredLookAt, camFollow);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLookAt);

    this.renderer.render(this.scene, this.camera);

    // Throttle HUD telemetry updates to keep React re-renders minimal
    if (now - this.lastHudUpdate >= 80) {
      const speedKmh = Math.round(Math.abs(this.carState.speed) * 3.6);
      if (
        speedKmh !== this.lastReportedSpeed ||
        this.carState.surface !== this.lastReportedSurface
      ) {
        this.lastReportedSpeed = speedKmh;
        this.lastReportedSurface = this.carState.surface;
        this.onTelemetry({ speedKmh, surface: this.carState.surface });
      }
      this.lastHudUpdate = now;
    }

    this.rafId = requestAnimationFrame(this.tick);
  };

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.resetInputs();
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.resetInputs);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    disposeObjectTree(this.scene);
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
