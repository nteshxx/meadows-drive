import * as THREE from 'three';
import { ambientLevels } from '../audio/ambience';
import { SoundEngine } from '../audio/SoundEngine';
import {
  MAX_PERSISTED_DRIFT_MARKS,
  useGamePreferencesStore,
} from '../state/useGamePreferencesStore';
import {
  CAMERA_MODES,
  type CameraMode,
  type CarModelId,
  type CarState,
  type CircleCollider,
  type DriveConditions,
  type DriveInput,
  type GearLabel,
  type RegionId,
  type SurfaceType,
  type WallCollider,
  type WorldEngineOptions,
} from '../types/world';
import { CAR_MODELS, type CarRig, createCar } from './builders/createCar';
import { createEnvironment, type EnvironmentRig } from './builders/createEnvironment';
import { createTerrainAndWater, type TerrainWaterRig } from './builders/createTerrainAndWater';
import { createInitialCarState, stepCarPhysics } from './carPhysics';
import { getCarProfile } from './carProfiles';
import { CircuitTimer } from './circuitTimer';
import { Conditions } from './conditions';
import { buildWorldRegionsAsync, type WorldRegionsRig } from './regions';
import { type AmbientLifeRig, createAmbientLife } from './shared/ambientLife';
import { createDriftEffects, type DriftEffectsRig } from './shared/driftEffects';
import {
  COVERED_BRIDGE_MAX_X,
  COVERED_BRIDGE_MIN_X,
  COVERED_BRIDGE_Z,
  getDriveableSurfaceHeight,
  getOverheadBridgeY,
  getRegionAtExtended,
  getRoadProximity,
  getTerrainHeight,
  SNOW_TUNNEL_END_Z,
  SNOW_TUNNEL_FLOOR_Y,
  SNOW_TUNNEL_START_Z,
  SNOW_TUNNEL_X,
  TUNNEL_CEILING_CLEARANCE,
  TUNNEL_FLOOR_Y,
  TUNNEL_PORTAL_HALF_X,
  TUNNEL_Z,
  WATER_LEVEL,
} from './terrainMath';

function normalizeAngle(angle: number): number {
  let a = (angle + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

function createDaylightEnvMap(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#8ec8ea');

  // Vertical gradient dome so facets at different angles catch distinct sky/horizon reflections
  const domeGeo = new THREE.SphereGeometry(20, 20, 14);
  const posAttr = domeGeo.getAttribute('position');
  const colors = new Float32Array(posAttr.count * 3);
  const zenith = new THREE.Color('#4a9be0');
  const horizon = new THREE.Color('#d8effc');
  const groundColor = new THREE.Color('#2c4429');
  const tmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const t = posAttr.getY(i) / 20;
    if (t >= 0) {
      tmp.lerpColors(horizon, zenith, t ** 0.75);
    } else {
      tmp.lerpColors(horizon, groundColor, Math.min(1, (-t) ** 0.55 * 1.4));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  domeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const skyPanelMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(domeGeo, skyPanelMat));

  const sunCardMat = new THREE.MeshBasicMaterial({ color: '#fff8dc' });
  const sunCard = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), sunCardMat);
  sunCard.position.set(10, 14, 7);
  sunCard.lookAt(0, 0, 0);
  envScene.add(sunCard);

  const fillCardMat = new THREE.MeshBasicMaterial({ color: '#bce0f7' });
  const fillCard = new THREE.Mesh(new THREE.PlaneGeometry(12, 5), fillCardMat);
  fillCard.position.set(-12, 5, -9);
  fillCard.lookAt(0, 0, 0);
  envScene.add(fillCard);

  const rt = pmrem.fromScene(envScene, 0.03);
  disposeObjectTree(envScene);
  pmrem.dispose();
  return rt;
}

function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
      geometries.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const mat of obj.material) materials.add(mat);
      } else {
        materials.add(obj.material);
      }
    } else if (obj instanceof THREE.Sprite) {
      materials.add(obj.material);
    }
  });

  for (const mat of materials) {
    if ('map' in mat && mat.map instanceof THREE.Texture) {
      textures.add(mat.map);
    }
    mat.dispose();
  }
  for (const tex of textures) tex.dispose();
  for (const geo of geometries) geo.dispose();
}

type BinaryDriveControl = keyof Omit<DriveInput, 'steerAxis'>;

const KEY_BINDINGS: Record<string, BinaryDriveControl> = {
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

const REGION_TELEPORT_TARGETS: Record<RegionId, { x: number; z: number; heading: number }> = {
  meadows: { x: 55.43, z: 32, heading: -Math.PI / 6 },
  coast: { x: 24, z: 224, heading: Math.PI * 0.5 },
  mountains: { x: 36, z: -212, heading: -Math.PI * 0.5 },
  'pine-forest': { x: -48, z: -216, heading: Math.atan2(20, 12) },
  lake: { x: 284, z: 54, heading: 0 },
  snow: { x: -195, z: -36.5, heading: Math.atan2(16.5, 13.5) },
  desert: { x: 194, z: 254.6, heading: Math.atan2(-13, -7.5) },
  delta: { x: -160, z: 276, heading: Math.atan2(0.84, -0.54) },
  canyon: { x: -288, z: -306, heading: Math.atan2(12, -3.5) },
  circuit: { x: 240, z: -118, heading: -Math.PI * 0.5 },
  city: { x: -116, z: 166, heading: 0 },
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
  private readonly onRaceTelemetry: WorldEngineOptions['onRaceTelemetry'];
  private readonly onCameraModeChange: WorldEngineOptions['onCameraModeChange'];
  private readonly onMuteChange: WorldEngineOptions['onMuteChange'];
  private readonly onCarModelChange: WorldEngineOptions['onCarModelChange'];

  private readonly carState: CarState;
  private readonly driveInput: DriveInput = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    brake: false,
    steerAxis: 0,
  };

  private readonly environment: EnvironmentRig;
  private readonly conditions: Conditions;
  private readonly envRenderTarget: THREE.WebGLRenderTarget;
  private readonly terrainWater: TerrainWaterRig;
  private readonly regions: WorldRegionsRig;
  private readonly ambientLife: AmbientLifeRig;
  private readonly driftEffects: DriftEffectsRig;
  private readonly sound: SoundEngine;
  private readonly circuitTimer: CircuitTimer;
  private readonly colliders: CircleCollider[];
  private readonly wallColliders: WallCollider[];
  private carModel: CarModelId = 'sport-coupe';
  private carProfile = getCarProfile('sport-coupe');
  private contactShadowOpacity = 1;
  private fpsAccum = 0;
  private fpsTotalFrames = 0;
  private fpsSlowFrames = 0;
  private instantaneousFps = 60;
  private renderScaleTier = 0;
  private car: CarRig;

  private readonly camPos = new THREE.Vector3();
  private readonly camLookAt = new THREE.Vector3();
  private readonly desiredCamPos = new THREE.Vector3();
  private readonly desiredLookAt = new THREE.Vector3();
  private readonly cockpitUp = new THREE.Vector3(0, 1, 0);
  private readonly camRaycaster = new THREE.Raycaster();
  private readonly probeOrigin = new THREE.Vector3();
  private readonly probeUpDir = new THREE.Vector3(0, 1, 0);
  private readonly losDir = new THREE.Vector3();
  private readonly staticOccluders: { mesh: THREE.Mesh; box: THREE.Box3 }[] = [];
  private readonly nearbyOccluders: THREE.Mesh[] = [];
  private overheadDuckBlend = 0;
  private overheadCeilingY = Number.POSITIVE_INFINITY;
  private readonly motionQuery: MediaQueryList;
  private impactPulse = 0;

  private cameraMode: CameraMode = 'chase';
  private orbitYaw = 0;
  private orbitPitch = 0;
  private orbitDistanceOffset = 0;
  private isDraggingCamera = false;
  private activePointerId: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastOrbitInputTime = -10;
  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private lastHudUpdate = 0;
  private lastRaceHudUpdate = 0;
  private lastRaceActive = false;
  private lastRaceLap = -1;
  private lastRaceSector: 1 | 2 | 3 = 1;
  private lastRaceOffTrack = false;
  private lastPreferenceSave = 0;
  private lastSavedMarkVersion = 0;
  private lastReportedSpeed = 0;
  private lastReportedGear: GearLabel = 'N';
  private lastReportedSurface: SurfaceType = 'road';
  private lastReportedRegion: RegionId = 'meadows';
  private lastReportedX = Number.NaN;
  private lastReportedZ = Number.NaN;
  private lastReportedHeading = Number.NaN;
  private resizeObserver: ResizeObserver;
  private paused = false;
  private disposed = false;

  private constructor(
    options: WorldEngineOptions,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    envRenderTarget: THREE.WebGLRenderTarget,
    conditions: Conditions,
    environment: EnvironmentRig,
    terrainWater: TerrainWaterRig,
    regions: WorldRegionsRig,
    ambientLife: AmbientLifeRig,
    driftEffects: DriftEffectsRig,
    sound: SoundEngine,
    car: CarRig,
    carModel: CarModelId,
    cameraMode: CameraMode,
  ) {
    this.container = options.container;
    this.onTelemetry = options.onTelemetry;
    this.onRaceTelemetry = options.onRaceTelemetry;
    this.onCameraModeChange = options.onCameraModeChange;
    this.onMuteChange = options.onMuteChange;
    this.onCarModelChange = options.onCarModelChange;
    this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.envRenderTarget = envRenderTarget;
    this.conditions = conditions;
    this.environment = environment;
    this.terrainWater = terrainWater;
    this.regions = regions;
    this.ambientLife = ambientLife;
    this.driftEffects = driftEffects;
    this.sound = sound;
    this.colliders = regions.colliders;
    this.wallColliders = regions.wallColliders;
    this.carModel = carModel;
    this.carProfile = getCarProfile(carModel);
    this.sound.setEngineType(this.carProfile.engine);
    this.circuitTimer = new CircuitTimer(
      useGamePreferencesStore.getState().bestLapTimes[carModel] ?? null,
    );
    this.cameraMode = cameraMode;
    this.car = car;

    this.onCarModelChange?.(this.carModel);
    this.onCameraModeChange(this.cameraMode);
    this.onMuteChange(useGamePreferencesStore.getState().audioMuted);

    this.carState = createInitialCarState();
    this.circuitTimer.resetSession(this.carState.x, this.carState.z);
    this.applyCameraProjectionDefaults();
    this.environment.update(0, this.carState, false, this.conditions);
    this.syncCarTransform();
    this.collectStaticOccluders();
    this.snapCamera();
    // Pre-warm all dynamic particles, smoke, skidmarks, and clouds so toggling weather/drifting never stutters
    const hiddenBeforeCompile: THREE.Object3D[] = [];
    this.scene.traverse((obj) => {
      if (!obj.visible) {
        hiddenBeforeCompile.push(obj);
        obj.visible = true;
      }
    });
    this.renderer.compile(this.scene, this.camera);
    for (const obj of hiddenBeforeCompile) {
      obj.visible = false;
    }

    this.lastReportedSpeed = 0;
    this.lastReportedGear = this.carState.gear;
    this.lastReportedSurface = this.carState.surface;
    this.lastReportedRegion = getRegionAtExtended(this.carState.x, this.carState.z);
    this.lastReportedX = Math.round(this.carState.x);
    this.lastReportedZ = Math.round(this.carState.z);
    this.lastReportedHeading = Math.round(this.carState.heading * 20) / 20;
    this.onTelemetry({
      speedKmh: 0,
      gear: this.carState.gear,
      surface: this.carState.surface,
      region: this.lastReportedRegion,
      x: this.carState.x,
      z: this.carState.z,
      heading: this.carState.heading,
    });

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('pointercancel', this.handlePointerUp);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    canvas.addEventListener('dblclick', this.handleDoubleClick);

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.resetInputs);
    window.addEventListener('pagehide', this.flushPreferences);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.resizeObserver = new ResizeObserver(this.handleResize);
    this.resizeObserver.observe(this.container);

    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);

    // Dev-only QA hook: teleport + telemetry probe (stripped from production builds)
    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__mdDebug = {
        teleport: (x: number, z: number, heading?: number) => {
          this.carState.x = x;
          this.carState.z = z;
          this.carState.vx = 0;
          this.carState.vz = 0;
          this.carState.vy = 0;
          if (heading !== undefined) this.carState.heading = heading;
          const surf = getDriveableSurfaceHeight(x, z);
          this.carState.y = surf.y;
          this.carState.surface = surf.surface;
          this.driftEffects.reset();
          this.snapCamera();
          return `teleported to ${x},${z} (${surf.surface})`;
        },
        stats: () => ({
          fps: this.instantaneousFps,
          renderScaleTier: this.renderScaleTier,
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          region: getRegionAtExtended(this.carState.x, this.carState.z),
          pos: {
            x: +this.carState.x.toFixed(1),
            y: +this.carState.y.toFixed(1),
            z: +this.carState.z.toFixed(1),
          },
          surface: this.carState.surface,
        }),
        setModel: (m: CarModelId) => {
          this.setCarModel(m);
          return m;
        },
      };
    }
  }

  public static async createAsync(
    options: WorldEngineOptions,
    onProgress: (progress: number, statusText: string) => void,
    isCancelled: () => boolean,
  ): Promise<WorldEngine | null> {
    const yieldTurn = () => new Promise<void>((resolve) => window.setTimeout(resolve, 0));

    onProgress(16, 'Initializing 3D renderer...');
    await yieldTurn();
    if (isCancelled()) return null;

    const width = Math.max(1, options.container.clientWidth);
    const height = Math.max(1, options.container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.className = 'world-canvas';
    options.container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(54, width / height, 0.25, 480);

    let envRenderTarget: THREE.WebGLRenderTarget | null = null;
    let sound: SoundEngine | null = null;

    const cleanupEarly = () => {
      sound?.dispose();
      disposeObjectTree(scene);
      envRenderTarget?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === options.container) {
        options.container.removeChild(renderer.domElement);
      }
    };

    try {
      onProgress(22, 'Preparing sky & lighting...');
      await yieldTurn();
      if (isCancelled()) {
        cleanupEarly();
        return null;
      }

      envRenderTarget = createDaylightEnvMap(renderer);
      scene.environment = envRenderTarget.texture;
      scene.environmentIntensity = 0.45;

      const prefs = useGamePreferencesStore.getState();
      const conditions = new Conditions(prefs.conditions, prefs.cycleSeconds);
      const environment = createEnvironment(scene);

      onProgress(32, 'Generating terrain & water...');
      await yieldTurn();
      if (isCancelled()) {
        cleanupEarly();
        return null;
      }

      const terrainWater = createTerrainAndWater(scene, environment.sky);
      const regions = await buildWorldRegionsAsync(
        scene,
        (completed, total, regionName) => {
          const pct = 36 + Math.round((completed / Math.max(1, total)) * 44);
          onProgress(pct, `Building ${regionName}...`);
        },
        isCancelled,
      );

      if (!regions || isCancelled()) {
        cleanupEarly();
        return null;
      }

      onProgress(84, 'Adding wildlife & tire effects...');
      await yieldTurn();
      if (isCancelled()) {
        cleanupEarly();
        return null;
      }

      const ambientLife = createAmbientLife(scene);
      const driftEffects = createDriftEffects(scene);
      driftEffects.restoreMarks(prefs.driftMarks, performance.now() / 1000);
      sound = new SoundEngine();
      sound.setMuted(prefs.audioMuted);

      const carSpec = CAR_MODELS.find((m) => m.id === prefs.carModel) ?? CAR_MODELS[0];
      onProgress(90, `Preparing ${carSpec?.name ?? 'vehicle'}...`);
      await yieldTurn();
      if (isCancelled()) {
        cleanupEarly();
        return null;
      }

      const car = createCar(scene, prefs.carModel);

      onProgress(95, 'Compiling shaders...');
      await yieldTurn();
      if (isCancelled()) {
        cleanupEarly();
        return null;
      }

      const engine = new WorldEngine(
        options,
        renderer,
        scene,
        camera,
        envRenderTarget,
        conditions,
        environment,
        terrainWater,
        regions,
        ambientLife,
        driftEffects,
        sound,
        car,
        prefs.carModel,
        prefs.cameraMode,
      );
      engine.lastSavedMarkVersion = driftEffects.getMarkVersion();
      onProgress(99, 'Rendering first frame...');
      return engine;
    } catch (err) {
      cleanupEarly();
      throw err;
    }
  }

  public setConditions(settings: DriveConditions): void {
    this.conditions.select(settings);
    const store = useGamePreferencesStore.getState();
    store.setConditionsAndCycle(
      settings,
      settings.time === 'cycle' ? this.conditions.getCycleSeconds() : undefined,
    );
  }

  private readonly flushPreferences = (): void => {
    const store = useGamePreferencesStore.getState();
    if (this.conditions.settings.time === 'cycle') {
      store.setCycleSeconds(this.conditions.getCycleSeconds());
    }
    const markVersion = this.driftEffects.getMarkVersion();
    if (markVersion !== this.lastSavedMarkVersion) {
      this.lastSavedMarkVersion = markVersion;
      store.setDriftMarks(
        this.driftEffects.exportMarks(performance.now() / 1000, MAX_PERSISTED_DRIFT_MARKS),
      );
    }
  };

  public resetCar(): void {
    Object.assign(this.carState, createInitialCarState({ x: this.carState.x, z: this.carState.z }));
    this.circuitTimer.resetSession(this.carState.x, this.carState.z);
    this.lastRaceActive = false;
    this.lastRaceLap = -1;
    this.onRaceTelemetry?.(this.circuitTimer.snapshot(false));
    this.impactPulse = 0;
    this.contactShadowOpacity = 1;
    this.driftEffects.reset();
    this.resetCameraOrbit();
    this.syncCarTransform();
    this.environment.invalidateShadow();
    this.snapCamera();
    const region = getRegionAtExtended(this.carState.x, this.carState.z);
    this.lastReportedSpeed = 0;
    this.lastReportedGear = this.carState.gear;
    this.lastReportedSurface = this.carState.surface;
    this.lastReportedRegion = region;
    this.lastReportedX = Math.round(this.carState.x);
    this.lastReportedZ = Math.round(this.carState.z);
    this.lastReportedHeading = Math.round(this.carState.heading * 20) / 20;
    this.onTelemetry({
      speedKmh: 0,
      gear: this.carState.gear,
      surface: this.carState.surface,
      region,
      x: this.carState.x,
      z: this.carState.z,
      heading: this.carState.heading,
    });
  }

  public teleportToRegion(targetRegion: RegionId): void {
    if (this.disposed) return;
    const spot = REGION_TELEPORT_TARGETS[targetRegion];
    const surf = getDriveableSurfaceHeight(spot.x, spot.z);
    Object.assign(this.carState, createInitialCarState({ x: spot.x, z: spot.z }), {
      x: spot.x,
      y: surf.y,
      z: spot.z,
      heading: spot.heading,
      surface: surf.surface,
    });
    this.impactPulse = 0;
    this.contactShadowOpacity = 1;
    this.driftEffects.reset();
    this.circuitTimer.resetSession(spot.x, spot.z, true);
    this.lastRaceActive = false;
    this.lastRaceLap = -1;
    this.lastRaceSector = 1;
    this.lastRaceOffTrack = false;
    this.onRaceTelemetry?.(this.circuitTimer.snapshot(false));
    this.resetCameraOrbit();
    this.syncCarTransform();
    this.environment.invalidateShadow();
    this.snapCamera();
    const region = getRegionAtExtended(this.carState.x, this.carState.z);
    this.lastReportedSpeed = 0;
    this.lastReportedGear = this.carState.gear;
    this.lastReportedSurface = this.carState.surface;
    this.lastReportedRegion = region;
    this.lastReportedX = Math.round(this.carState.x);
    this.lastReportedZ = Math.round(this.carState.z);
    this.lastReportedHeading = Math.round(this.carState.heading * 20) / 20;
    this.onTelemetry({
      speedKmh: 0,
      gear: this.carState.gear,
      surface: this.carState.surface,
      region,
      x: this.carState.x,
      z: this.carState.z,
      heading: this.carState.heading,
    });
  }

  public toggleCameraMode(): void {
    const idx = CAMERA_MODES.findIndex((m) => m.id === this.cameraMode);
    const next = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length];
    if (next) this.setCameraMode(next.id);
  }

  private applyCameraProjectionDefaults(): void {
    const isCockpit = this.cameraMode === 'cockpit';
    this.camera.near = isCockpit ? 0.1 : 0.25;
    this.camera.fov = isCockpit ? 72 : 54;
    this.camera.updateProjectionMatrix();
    if (!isCockpit) {
      this.camera.up.set(0, 1, 0);
    }
  }

  public setCameraMode(mode: CameraMode): void {
    if (this.disposed || this.cameraMode === mode) return;
    this.cameraMode = mode;
    useGamePreferencesStore.getState().setCameraMode(mode);
    this.resetCameraOrbit();
    this.applyCameraProjectionDefaults();
    this.car.setCockpitView(mode === 'cockpit');
    this.snapCamera();
    this.onCameraModeChange(this.cameraMode);
  }

  public setPaused(paused: boolean): void {
    if (this.disposed || this.paused === paused) return;
    this.paused = paused;
    this.sound.setHidden(paused || document.hidden);
    if (paused) {
      this.resetInputs();
      if (this.rafId !== 0) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
    } else if (!document.hidden && this.rafId === 0) {
      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  public toggleMute(): void {
    this.sound.unlock();
    const muted = this.sound.toggleMute();
    useGamePreferencesStore.getState().setAudioMuted(muted);
    this.onMuteChange(muted);
  }

  public setCarModel(model: CarModelId): void {
    if (this.disposed || this.carModel === model) return;
    this.carModel = model;
    this.carProfile = getCarProfile(model);
    this.sound.setEngineType(this.carProfile.engine);
    const store = useGamePreferencesStore.getState();
    store.setCarModel(model);
    this.circuitTimer.setBestLapForCar(
      store.bestLapTimes[model] ?? null,
      this.carState.x,
      this.carState.z,
    );
    this.lastRaceActive = false;
    this.lastRaceLap = -1;
    this.lastRaceSector = 1;
    this.lastRaceOffTrack = false;
    this.onRaceTelemetry?.(this.circuitTimer.snapshot(false));
    this.scene.remove(this.car.root);
    disposeObjectTree(this.car.root);
    this.car = createCar(this.scene, model);
    this.contactShadowOpacity = 1;
    this.syncCarTransform();
    this.environment.invalidateShadow();
    this.renderer.compile(this.car.root, this.camera, this.scene);
    this.onCarModelChange?.(model);
  }

  public cycleCarModel(): void {
    const idx = CAR_MODELS.findIndex((m) => m.id === this.carModel);
    const next = CAR_MODELS[(idx + 1) % CAR_MODELS.length];
    if (next) this.setCarModel(next.id);
  }

  private resetCameraOrbit(): void {
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.orbitDistanceOffset = 0;
  }

  public setTouchControl(control: BinaryDriveControl, active: boolean): void {
    if (active) this.sound.unlock();
    this.driveInput[control] = active;
  }

  public setTouchSteer(axis: number): void {
    if (Math.abs(axis) > 0.05) this.sound.unlock();
    this.driveInput.steerAxis = Math.max(-1, Math.min(1, axis));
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
    this.sound.unlock();

    if (!event.ctrlKey && !event.altKey && !event.metaKey) {
      if (
        this.updateKey(event.code, true) &&
        (event.code === 'Space' || event.code.startsWith('Arrow'))
      ) {
        // Prevent Space from activating a focused HUD button and Arrows from scrolling
        event.preventDefault();
      }
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.updateKey(event.code, false);
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    this.sound.unlock();
    if (event.button !== 0 && event.button !== 2) return;
    this.isDraggingCamera = true;
    this.activePointerId = event.pointerId;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.lastOrbitInputTime = this.elapsed;
    this.renderer.domElement.setPointerCapture(event.pointerId);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (!this.isDraggingCamera || event.pointerId !== this.activePointerId) return;

    const dx = event.clientX - this.lastPointerX;
    const dy = event.clientY - this.lastPointerY;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.lastOrbitInputTime = this.elapsed;

    const sensitivity = 0.0065;
    this.orbitYaw = normalizeAngle(this.orbitYaw - dx * sensitivity);
    this.orbitPitch = Math.max(-0.35, Math.min(0.85, this.orbitPitch + dy * sensitivity));
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.activePointerId) return;
    this.isDraggingCamera = false;
    this.activePointerId = null;
    this.lastOrbitInputTime = this.elapsed;
    if (this.renderer.domElement.hasPointerCapture(event.pointerId)) {
      this.renderer.domElement.releasePointerCapture(event.pointerId);
    }
  };

  private readonly handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.orbitDistanceOffset = Math.max(
      -4,
      Math.min(14, this.orbitDistanceOffset + event.deltaY * 0.01),
    );
    this.lastOrbitInputTime = this.elapsed;
  };

  private readonly handleDoubleClick = (): void => {
    this.resetCameraOrbit();
  };

  private readonly resetInputs = (): void => {
    this.driveInput.forward = false;
    this.driveInput.backward = false;
    this.driveInput.left = false;
    this.driveInput.right = false;
    this.driveInput.brake = false;
    this.driveInput.steerAxis = 0;
    this.isDraggingCamera = false;
    this.activePointerId = null;
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.disposed) return;
    this.sound.setHidden(this.paused || document.hidden);
    if (document.hidden) {
      this.resetInputs();
      if (this.rafId !== 0) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
    } else if (!this.paused && this.rafId === 0) {
      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  private maybeDegradeRenderScale(): void {
    if (this.renderScaleTier >= 2 || this.disposed) return;
    this.renderScaleTier += 1;
    const cap = this.renderScaleTier === 1 ? 1.0 : 0.85;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, cap));
    this.environment.setShadowsEnabled(this.renderScaleTier < 2);
  }

  private syncCarTransform(): void {
    this.car.root.position.set(this.carState.x, this.carState.y, this.carState.z);
    this.car.root.rotation.order = 'YXZ';
    this.car.root.rotation.y = this.carState.heading;
    this.car.root.rotation.x = this.carState.pitch;
    this.car.root.rotation.z = this.carState.roll;

    this.car.bodyGroup.position.y = this.carState.suspensionY;
    this.car.bodyGroup.rotation.x = this.carState.bodyPitch;
    this.car.bodyGroup.rotation.z = this.carState.bodyRoll;

    this.car.frontLeftPivot.rotation.y = this.carState.steerAngle;
    this.car.frontRightPivot.rotation.y = this.carState.steerAngle;
    this.car.steerDriver(this.carState.steerAngle);
    this.car.setCockpitView(this.cameraMode === 'cockpit');

    const dashSpeedRatio = Math.min(
      1,
      (Math.abs(this.carState.speed) * 3.6) / (this.carProfile.maxSpeedKmh || 120),
    );
    const nightStrength = Math.max(0, this.conditions.light - 1);
    this.car.setDashboardSpeed(dashSpeedRatio, nightStrength);

    const headlightStrength = THREE.MathUtils.smoothstep(this.conditions.light, 0.78, 1.85);
    this.car.setHeadlights(headlightStrength, this.carState.steerAngle);
    this.car.setContactShadow(this.contactShadowOpacity);

    for (const wheel of this.car.wheels) {
      wheel.rotation.x = this.carState.wheelSpin;
    }

    this.car.brakeMaterial.emissiveIntensity = this.carState.isBraking ? 1.85 : 0.3;
    const isReversing = this.carState.speed < -0.5 && !this.carState.isBraking;
    this.car.reverseMaterial.emissiveIntensity = isReversing ? 1.85 : 0.08;
  }

  private getChasePreset(): {
    backDist: number;
    tunnelBackDist: number;
    baseHeight: number;
    tunnelHeight: number;
    aheadDist: number;
    fovBoost: number;
  } {
    if (this.cameraMode === 'close') {
      return {
        backDist: 6.8,
        tunnelBackDist: 6.2,
        baseHeight: 2.5,
        tunnelHeight: 2.05,
        aheadDist: 4.5,
        fovBoost: 2.3,
      };
    }
    if (this.cameraMode === 'far') {
      return {
        backDist: 13.4,
        tunnelBackDist: 9.2,
        baseHeight: 6.2,
        tunnelHeight: 2.75,
        aheadDist: 3.4,
        fovBoost: 1.8,
      };
    }
    return {
      backDist: 9.8,
      tunnelBackDist: 8.2,
      baseHeight: 4.6,
      tunnelHeight: 2.45,
      aheadDist: 3.8,
      fovBoost: 2.1,
    };
  }

  private collectStaticOccluders(): void {
    this.staticOccluders.length = 0;
    this.scene.updateMatrixWorld(true);
    const ignoredRoots = new Set<string>([
      'Environment',
      'TerrainAndWater',
      'AmbientLife',
      'DriftEffects',
      'PlayerCar',
    ]);
    for (const child of this.scene.children) {
      if (ignoredRoots.has(child.name)) continue;
      child.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || obj instanceof THREE.InstancedMesh) return;
        const mat = obj.material;
        if (
          !Array.isArray(mat) &&
          mat.transparent &&
          mat.opacity < 0.85
        ) {
          return;
        }
        obj.geometry.computeBoundingBox();
        const geomBox = obj.geometry.boundingBox;
        if (!geomBox) return;
        const worldBox = geomBox.clone().applyMatrix4(obj.matrixWorld);
        if (worldBox.max.y - worldBox.min.y < 0.12) return;
        this.staticOccluders.push({ mesh: obj, box: worldBox });
      });
    }
  }

  private gatherNearbyOccluders(
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
  ): void {
    this.nearbyOccluders.length = 0;
    for (const entry of this.staticOccluders) {
      const b = entry.box;
      if (
        b.max.x < minX ||
        b.min.x > maxX ||
        b.max.z < minZ ||
        b.min.z > maxZ ||
        b.max.y < minY ||
        b.min.y > maxY
      ) {
        continue;
      }
      this.nearbyOccluders.push(entry.mesh);
    }
  }

  private probeLowestCeiling(
    carX: number,
    carY: number,
    carZ: number,
    carFx: number,
    carFz: number,
    camX: number,
    camZ: number,
  ): number {
    let minCeilingY = Number.POSITIVE_INFINITY;

    const minX = Math.min(carX, camX, carX + carFx * 10) - 4;
    const maxX = Math.max(carX, camX, carX + carFx * 10) + 4;
    const minZ = Math.min(carZ, camZ, carZ + carFz * 10) - 4;
    const maxZ = Math.max(carZ, camZ, carZ + carFz * 10) + 4;
    this.gatherNearbyOccluders(minX, maxX, carY + 1.7, carY + 10.5, minZ, maxZ);

    const checkBridgeAt = (px: number, pz: number, localSurfaceY: number) => {
      const bridgeY = getOverheadBridgeY(px, pz, localSurfaceY);
      if (bridgeY !== null) {
        minCeilingY = Math.min(minCeilingY, bridgeY - 0.55);
      }
    };

    const probePoints: readonly [number, number][] = [
      [carX + carFx * 10, carZ + carFz * 10],
      [carX + carFx * 4, carZ + carFz * 4],
      [carX, carZ],
    ];
    for (const [px, pz] of probePoints) {
      const localRoad = getRoadProximity(px, pz, carY + 1.5);
      const localFloorY = Math.max(
        carY,
        getTerrainHeight(px, pz),
        localRoad.onRoad ? localRoad.y : Number.NEGATIVE_INFINITY,
      );
      checkBridgeAt(px, pz, localFloorY);
      if (this.nearbyOccluders.length > 0) {
        this.camRaycaster.near = 0.2;
        this.camRaycaster.far = 8.6;
        this.probeOrigin.set(px, localFloorY + 0.65, pz);
        this.camRaycaster.set(this.probeOrigin, this.probeUpDir);
        const hits = this.camRaycaster.intersectObjects(this.nearbyOccluders, false);
        for (const hit of hits) {
          const hitY = localFloorY + 0.65 + hit.distance;
          if (hitY >= localFloorY + 1.85 && hitY < minCeilingY) {
            minCeilingY = hitY;
            break;
          }
        }
      }
    }

    return minCeilingY;
  }

  private computeDesiredCamera(dt = 0, snap = false): void {
    const carFx = -Math.sin(this.carState.heading);
    const carFz = -Math.cos(this.carState.heading);

    if (this.cameraMode === 'cockpit') {
      this.car.root.updateMatrixWorld();
      const eyeX = -0.367;
      const eyeY = this.car.cockpitEyeY + this.carState.suspensionY * 0.28;
      const eyeZ = 0.08;
      this.desiredCamPos.set(eyeX, eyeY, eyeZ).applyMatrix4(this.car.root.matrixWorld);

      const yaw = THREE.MathUtils.clamp(this.orbitYaw, -1.15, 1.15);
      const pitch =
        -0.165 -
        THREE.MathUtils.clamp(this.orbitPitch, -0.32, 0.36) +
        this.carState.bodyPitch * 0.22;
      const lx = -Math.sin(yaw) * Math.cos(pitch);
      const ly = Math.sin(pitch);
      const lz = -Math.cos(yaw) * Math.cos(pitch);
      this.desiredLookAt
        .set(eyeX + lx * 20, eyeY + ly * 20, eyeZ + lz * 20)
        .applyMatrix4(this.car.root.matrixWorld);
      this.cockpitUp.set(0, 1, 0).transformDirection(this.car.root.matrixWorld);
      return;
    }

    if (this.cameraMode === 'hood') {
      const cowlX = this.carState.x + carFx * 0.92;
      const cowlZ = this.carState.z + carFz * 0.92;
      const cowlY = this.carState.y + 1.3 + this.carState.suspensionY * 0.5;
      const lookYaw = this.carState.heading + this.orbitYaw;
      const lookFx = -Math.sin(lookYaw);
      const lookFz = -Math.cos(lookYaw);
      this.desiredCamPos.set(cowlX, cowlY, cowlZ);
      this.desiredLookAt.set(
        cowlX + lookFx * 18,
        cowlY - 0.16 - this.orbitPitch * 6,
        cowlZ + lookFz * 18,
      );
      return;
    }

    const inHillTunnel =
      (this.carState.surface === 'tunnel' && Math.abs(this.carState.z - TUNNEL_Z) < 12) ||
      (this.carState.y < TUNNEL_FLOOR_Y + TUNNEL_CEILING_CLEARANCE &&
        Math.abs(this.carState.z - TUNNEL_Z) < 6.0 &&
        Math.abs(this.carState.x) < TUNNEL_PORTAL_HALF_X + 10);
    const inSnowTunnel =
      (this.carState.surface === 'tunnel' && Math.abs(this.carState.x - SNOW_TUNNEL_X) < 12) ||
      (this.carState.y > SNOW_TUNNEL_FLOOR_Y - 2.0 &&
        this.carState.y < SNOW_TUNNEL_FLOOR_Y + TUNNEL_CEILING_CLEARANCE &&
        Math.abs(this.carState.x - SNOW_TUNNEL_X) < 6.0 &&
        this.carState.z >= SNOW_TUNNEL_START_Z - 10 &&
        this.carState.z <= SNOW_TUNNEL_END_Z + 10);
    const inCoveredBridge =
      this.carState.y < 4.5 &&
      Math.abs(this.carState.z - COVERED_BRIDGE_Z) < 5.5 &&
      this.carState.x >= COVERED_BRIDGE_MIN_X - 10 &&
      this.carState.x <= COVERED_BRIDGE_MAX_X + 10;
    const onWoodTrussBridge =
      this.carState.surface === 'bridge' &&
      this.carState.x >= -192 &&
      this.carState.x <= -136 &&
      this.carState.z <= -322 &&
      this.carState.z >= -364 &&
      this.carState.y > 14.0;
    const overheadBridgeNow = getOverheadBridgeY(this.carState.x, this.carState.z, this.carState.y);

    if (this.cameraMode === 'overhead') {
      const zoomScale = Math.max(0.55, 1 + this.orbitDistanceOffset * 0.05);
      const baseX = -carFx * 7 * zoomScale;
      const baseZ = 18 * zoomScale;
      const cosYaw = Math.cos(this.orbitYaw);
      const sinYaw = Math.sin(this.orbitYaw);
      const rotX = baseX * cosYaw + baseZ * sinYaw;
      const rotZ = -baseX * sinYaw + baseZ * cosYaw;

      if (inHillTunnel || inSnowTunnel || inCoveredBridge || overheadBridgeNow !== null) {
        const yaw = this.carState.heading + this.orbitYaw;
        let camX = this.carState.x + Math.sin(yaw) * 8.2;
        let camZ = this.carState.z + Math.cos(yaw) * 8.2;
        let camY = this.carState.y + 2.45;
        if (inHillTunnel) {
          camZ = THREE.MathUtils.clamp(camZ, TUNNEL_Z - 3.6, TUNNEL_Z + 3.6);
          camY = Math.min(camY, TUNNEL_FLOOR_Y + 3.4);
        } else if (inSnowTunnel) {
          camX = THREE.MathUtils.clamp(camX, SNOW_TUNNEL_X - 3.6, SNOW_TUNNEL_X + 3.6);
          camY = Math.min(camY, SNOW_TUNNEL_FLOOR_Y + 3.4);
        } else if (inCoveredBridge) {
          camZ = THREE.MathUtils.clamp(camZ, COVERED_BRIDGE_Z - 3.1, COVERED_BRIDGE_Z + 3.1);
          camY = Math.min(camY, 1.75 + 2.8);
        } else if (overheadBridgeNow !== null) {
          camY = Math.min(camY, overheadBridgeNow - 1.0);
        }
        this.desiredCamPos.set(camX, camY, camZ);
        this.desiredLookAt.set(
          this.carState.x + carFx * 4,
          this.carState.y + 1.2,
          this.carState.z + carFz * 4,
        );
        return;
      }

      this.desiredCamPos.set(
        this.carState.x + rotX,
        this.carState.y + 27 * zoomScale,
        this.carState.z + rotZ,
      );
      this.desiredLookAt.set(this.carState.x, this.carState.y + 0.5, this.carState.z);
      return;
    }

    const preset = this.getChasePreset();
    const yaw = this.carState.heading + this.orbitYaw;

    // Estimate the normal chase camera footprint for overhead board/bridge/tunnel clearance probing
    const speedPullback = Math.min(0.55, Math.abs(this.carState.speed) * 0.009);
    const probeCamX = this.carState.x + Math.sin(yaw) * (preset.backDist + speedPullback);
    const probeCamZ = this.carState.z + Math.cos(yaw) * (preset.backDist + speedPullback);
    const normalDesiredY = this.carState.y + preset.baseHeight + speedPullback * 0.2;

    let rawCeilingY = this.probeLowestCeiling(
      this.carState.x,
      this.carState.y,
      this.carState.z,
      carFx,
      carFz,
      probeCamX,
      probeCamZ,
    );
    if (inHillTunnel) rawCeilingY = Math.min(rawCeilingY, TUNNEL_FLOOR_Y + 4.3);
    if (inSnowTunnel) rawCeilingY = Math.min(rawCeilingY, SNOW_TUNNEL_FLOOR_Y + 4.3);
    if (inCoveredBridge) rawCeilingY = Math.min(rawCeilingY, 1.75 + 3.65);
    if (onWoodTrussBridge) rawCeilingY = Math.min(rawCeilingY, this.carState.y + 3.15);

    const inEnclosedTunnelOrBridge = inHillTunnel || inSnowTunnel || inCoveredBridge;
    const rawDuckBlend = inEnclosedTunnelOrBridge
      ? 1
      : rawCeilingY < normalDesiredY + 0.65
        ? THREE.MathUtils.clamp((normalDesiredY + 0.65 - rawCeilingY) / 1.6, 0.35, 1)
        : 0;

    if (snap || dt <= 0) {
      this.overheadDuckBlend = rawDuckBlend;
      this.overheadCeilingY = rawCeilingY;
    } else {
      const duckRate = rawDuckBlend > this.overheadDuckBlend ? 10 : 4.5;
      this.overheadDuckBlend +=
        (rawDuckBlend - this.overheadDuckBlend) * (1 - Math.exp(-duckRate * dt));
      if (rawCeilingY < Number.POSITIVE_INFINITY) {
        if (this.overheadCeilingY === Number.POSITIVE_INFINITY) {
          this.overheadCeilingY = rawCeilingY;
        } else {
          const ceilRate = rawCeilingY < this.overheadCeilingY ? 12 : 6;
          this.overheadCeilingY +=
            (rawCeilingY - this.overheadCeilingY) * (1 - Math.exp(-ceilRate * dt));
        }
      } else if (this.overheadDuckBlend < 0.02) {
        this.overheadCeilingY = Number.POSITIVE_INFINITY;
      }
    }

    const duck = this.overheadDuckBlend;
    const backDist =
      THREE.MathUtils.lerp(preset.backDist, preset.tunnelBackDist, duck) +
      speedPullback * THREE.MathUtils.lerp(1, 0.35, duck);
    const baseHeight =
      THREE.MathUtils.lerp(preset.baseHeight, preset.tunnelHeight, duck) +
      speedPullback * THREE.MathUtils.lerp(0.2, 0.08, duck);
    const baseRadius = Math.hypot(backDist, baseHeight);
    const radius = Math.max(4.8, baseRadius + this.orbitDistanceOffset);
    const basePitch = Math.atan2(baseHeight, backDist);
    const maxPitch = THREE.MathUtils.lerp(1.25, 0.42, duck);
    const pitch = Math.max(0.08, Math.min(maxPitch, basePitch + this.orbitPitch));

    const horizDist = radius * Math.cos(pitch);
    const vertOffset = radius * Math.sin(pitch);

    let camX = this.carState.x + Math.sin(yaw) * horizDist;
    let camZ = this.carState.z + Math.cos(yaw) * horizDist;

    const camInHillTunnelBore =
      Math.abs(camX) < TUNNEL_PORTAL_HALF_X + 1.5 &&
      (inHillTunnel || Math.abs(camZ - TUNNEL_Z) < 6.5);
    const camInSnowTunnelBore =
      camZ >= SNOW_TUNNEL_START_Z - 1.5 &&
      camZ <= SNOW_TUNNEL_END_Z + 1.5 &&
      (inSnowTunnel || Math.abs(camX - SNOW_TUNNEL_X) < 6.5);
    const camInCoveredBridgeBore =
      camX >= COVERED_BRIDGE_MIN_X - 1.0 &&
      camX <= COVERED_BRIDGE_MAX_X + 1.0 &&
      (inCoveredBridge || Math.abs(camZ - COVERED_BRIDGE_Z) < 5.2);

    let camY: number;
    if (camInHillTunnelBore) {
      camZ = THREE.MathUtils.clamp(camZ, TUNNEL_Z - 3.6, TUNNEL_Z + 3.6);
      camY = Math.min(
        TUNNEL_FLOOR_Y + 3.4,
        Math.max(TUNNEL_FLOOR_Y + 1.2, this.carState.y + vertOffset),
      );
    } else if (camInSnowTunnelBore) {
      camX = THREE.MathUtils.clamp(camX, SNOW_TUNNEL_X - 3.6, SNOW_TUNNEL_X + 3.6);
      camY = Math.min(
        SNOW_TUNNEL_FLOOR_Y + 3.4,
        Math.max(SNOW_TUNNEL_FLOOR_Y + 1.2, this.carState.y + vertOffset),
      );
    } else if (camInCoveredBridgeBore) {
      camZ = THREE.MathUtils.clamp(camZ, COVERED_BRIDGE_Z - 3.1, COVERED_BRIDGE_Z + 3.1);
      camY = Math.min(1.75 + 2.8, Math.max(1.75 + 1.2, this.carState.y + vertOffset));
    } else {
      const floorY = Math.max(getTerrainHeight(camX, camZ), WATER_LEVEL) + 1.2;
      camY = Math.max(floorY, this.carState.y + vertOffset);
      if (this.overheadCeilingY < Number.POSITIVE_INFINITY) {
        const ceilCap = Math.max(this.carState.y + 1.35, this.overheadCeilingY - 0.9);
        camY = Math.min(camY, ceilCap);
      }
    }

    // Final line-of-sight check from car to camera so no board, arch, bridge, or wall blocks the view
    if (!camInHillTunnelBore && !camInSnowTunnelBore && this.nearbyOccluders.length > 0) {
      const eyeY = this.carState.y + 1.25;
      this.probeOrigin.set(this.carState.x, eyeY, this.carState.z);
      this.losDir.set(camX - this.carState.x, camY - eyeY, camZ - this.carState.z);
      const camDist = this.losDir.length();
      if (camDist > 1.8) {
        this.losDir.divideScalar(camDist);
        this.camRaycaster.near = 0.8;
        this.camRaycaster.far = camDist - 0.15;
        this.camRaycaster.set(this.probeOrigin, this.losDir);
        const losHits = this.camRaycaster.intersectObjects(this.nearbyOccluders, false);
        const firstHit = losHits[0];
        if (firstHit && firstHit.distance > 1.6) {
          const safeDist = Math.max(1.6, firstHit.distance - 0.4);
          camX = this.carState.x + this.losDir.x * safeDist;
          camY = Math.max(this.carState.y + 1.15, eyeY + this.losDir.y * safeDist);
          camZ = this.carState.z + this.losDir.z * safeDist;
        }
      }
    }

    this.desiredCamPos.set(camX, camY, camZ);

    const aheadWeight = Math.max(0, Math.cos(this.orbitYaw));
    this.desiredLookAt.set(
      this.carState.x + carFx * preset.aheadDist * aheadWeight,
      this.carState.y + 1.3,
      this.carState.z + carFz * preset.aheadDist * aheadWeight,
    );
  }

  private snapCamera(): void {
    this.overheadDuckBlend = 0;
    this.overheadCeilingY = Number.POSITIVE_INFINITY;
    this.computeDesiredCamera(0, true);
    this.camPos.copy(this.desiredCamPos);
    this.camLookAt.copy(this.desiredLookAt);
    this.camera.position.copy(this.camPos);
    if (this.cameraMode === 'cockpit') {
      this.camera.up.copy(this.cockpitUp);
    } else {
      this.camera.up.set(0, 1, 0);
    }
    this.camera.lookAt(this.camLookAt);
    // Apply a short, non-oscillating jolt after camera follow so it cannot
    // accumulate in the orbit or pull the camera through a tunnel wall.
    if (this.impactPulse > 0.001 && this.cameraMode !== 'overhead') {
      const joltScale = this.cameraMode === 'cockpit' ? 0.22 : 1;
      this.camera.rotateX(-0.021 * this.impactPulse * joltScale);
      this.camera.rotateZ(this.carState.bodyRoll * this.impactPulse * 0.2 * joltScale);
    }
  }

  private readonly tick = (now: number): void => {
    if (this.disposed || this.paused) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    // Adaptive quality: sustained sub-48 FPS after startup warmup steps down pixel ratio (and shadows on Tier 2)
    if (dt > 0 && dt < 0.4) {
      this.instantaneousFps = 1 / dt;
      if (this.elapsed > 3.5) {
        this.fpsAccum += dt;
        this.fpsTotalFrames += 1;
        if (dt > 1 / 48) this.fpsSlowFrames += 1;
        if (this.fpsAccum >= 1.5) {
          const slowFrac = this.fpsSlowFrames / Math.max(1, this.fpsTotalFrames);
          if (slowFrac > 0.32 && this.instantaneousFps < 48) {
            this.maybeDegradeRenderScale();
          }
          this.fpsAccum = 0;
          this.fpsTotalFrames = 0;
          this.fpsSlowFrames = 0;
        }
      }
    }

    const reducedMotion = this.motionQuery.matches;

    const impact = stepCarPhysics(
      this.carState,
      this.driveInput,
      this.colliders,
      this.wallColliders,
      dt,
      this.carProfile,
    );
    if (impact > 0.12) {
      this.sound.playImpact(this.elapsed, impact);
    }
    this.impactPulse = reducedMotion
      ? 0
      : Math.max(
          this.impactPulse * Math.exp(-12 * dt),
          THREE.MathUtils.smoothstep(impact, 0.19, 1),
        );
    const targetShadowOpacity = this.carState.grounded ? 1 : 0;
    const shadowRate = this.carState.grounded ? 22 : 12;
    this.contactShadowOpacity +=
      (targetShadowOpacity - this.contactShadowOpacity) * (1 - Math.exp(-shadowRate * dt));
    this.syncCarTransform();

    const region = getRegionAtExtended(this.carState.x, this.carState.z);
    const race = this.circuitTimer.step(
      this.elapsed * 1000,
      dt,
      this.carState.x,
      this.carState.y,
      this.carState.z,
      this.carState.surface,
      (lapMs) => {
        useGamePreferencesStore.getState().setBestLapTime(this.carModel, lapMs);
      },
    );
    if (
      this.onRaceTelemetry &&
      (race.active !== this.lastRaceActive ||
        race.lap !== this.lastRaceLap ||
        race.currentSector !== this.lastRaceSector ||
        race.offTrack !== this.lastRaceOffTrack ||
        (race.active && now - this.lastRaceHudUpdate >= 80))
    ) {
      this.lastRaceActive = race.active;
      this.lastRaceLap = race.lap;
      this.lastRaceSector = race.currentSector;
      this.lastRaceOffTrack = race.offTrack;
      this.lastRaceHudUpdate = now;
      this.onRaceTelemetry(race);
    }

    this.conditions.update(
      dt,
      reducedMotion,
      this.carState.x,
      this.carState.y,
      this.carState.z,
      this.carState.surface,
    );
    this.environment.update(this.elapsed, this.carState, reducedMotion, this.conditions);
    this.terrainWater.update(this.elapsed, reducedMotion);
    const nightStrength = THREE.MathUtils.smoothstep(this.conditions.light, 0.78, 1.85);
    this.regions.update(
      this.elapsed,
      this.carState.x,
      this.carState.z,
      reducedMotion,
      nightStrength,
    );
    this.ambientLife.update(this.elapsed, this.carState.x, this.carState.z, reducedMotion);
    this.driftEffects.update(
      this.carState,
      this.car,
      now / 1000,
      reducedMotion,
      this.conditions.light,
    );
    this.sound.update(
      this.carState.speed,
      this.carState.throttleLevel,
      this.carState.isBraking,
      this.carState.surface,
      dt,
      this.carState.grounded,
      this.carState.driftIntensity,
      this.carProfile.engine,
      ambientLevels(
        region,
        this.carState.x,
        this.carState.z,
        this.conditions.shelter,
        this.conditions.light,
        this.conditions.rain,
      ),
      this.carProfile.maxSpeedKmh,
      this.carState.rpmRatio,
      this.carState.isShifting,
      this.carState.brakePressure,
      this.carState.isDownshifting,
    );

    // Gently recenter mouse-look behind the car after driving without dragging
    if (
      !this.isDraggingCamera &&
      Math.abs(this.carState.speed) > 1.5 &&
      this.elapsed - this.lastOrbitInputTime > 2.0
    ) {
      const recenter = 1 - Math.exp(-2.2 * dt);
      this.orbitYaw += (0 - this.orbitYaw) * recenter;
      this.orbitPitch += (0 - this.orbitPitch) * recenter;
    }

    this.computeDesiredCamera(dt, reducedMotion);
    const followRate = this.isDraggingCamera ? 24 : 10.5;
    const camFollow =
      reducedMotion || this.cameraMode === 'hood' || this.cameraMode === 'cockpit'
        ? 1
        : 1 - Math.exp(-followRate * dt);
    this.camPos.lerp(this.desiredCamPos, camFollow);
    this.camLookAt.lerp(this.desiredLookAt, camFollow);
    this.camera.position.copy(this.camPos);
    if (this.cameraMode === 'cockpit') {
      this.camera.up.copy(this.cockpitUp);
    } else {
      this.camera.up.set(0, 1, 0);
    }
    this.camera.lookAt(this.camLookAt);
    // Apply a short, non-oscillating jolt after camera follow so it cannot
    // accumulate in the orbit or pull the camera through a tunnel wall.
    if (this.impactPulse > 0.001 && this.cameraMode !== 'overhead') {
      const joltScale = this.cameraMode === 'cockpit' ? 0.22 : 1;
      this.camera.rotateX(-0.021 * this.impactPulse * joltScale);
      this.camera.rotateZ(this.carState.bodyRoll * this.impactPulse * 0.2 * joltScale);
    }

    // Subtle dynamic FOV boost at high speed (chase-family, hood & cockpit cameras)
    const speedRatio = Math.min(
      1,
      Math.abs(this.carState.speed) / (this.carProfile.maxSpeedKmh / 3.6),
    );
    const baseFov = this.cameraMode === 'cockpit' ? 72 : 54;
    const fovBoost =
      this.cameraMode === 'overhead'
        ? 0
        : this.cameraMode === 'hood'
          ? 1.9
          : this.cameraMode === 'cockpit'
            ? 2.2
            : this.getChasePreset().fovBoost;
    const driftPulse =
      !reducedMotion && this.carState.driftIntensity > 0.6
        ? Math.min(0.6, (this.carState.driftIntensity - 0.6) * 1.5)
        : 0;
    const targetFov = !reducedMotion ? baseFov + speedRatio * fovBoost + driftPulse : baseFov;
    if (Math.abs(targetFov - this.camera.fov) > 0.02) {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-6 * dt));
      this.camera.updateProjectionMatrix();
    }

    this.renderer.render(this.scene, this.camera);

    // Throttle HUD telemetry updates to keep React re-renders minimal
    if (now - this.lastHudUpdate >= 80) {
      const speedKmh = Math.round(Math.abs(this.carState.speed) * 3.6);
      const qx = Math.round(this.carState.x);
      const qz = Math.round(this.carState.z);
      const qh = Math.round(this.carState.heading * 20) / 20;
      if (
        speedKmh !== this.lastReportedSpeed ||
        this.carState.gear !== this.lastReportedGear ||
        this.carState.surface !== this.lastReportedSurface ||
        region !== this.lastReportedRegion ||
        qx !== this.lastReportedX ||
        qz !== this.lastReportedZ ||
        qh !== this.lastReportedHeading
      ) {
        this.lastReportedSpeed = speedKmh;
        this.lastReportedGear = this.carState.gear;
        this.lastReportedSurface = this.carState.surface;
        this.lastReportedRegion = region;
        this.lastReportedX = qx;
        this.lastReportedZ = qz;
        this.lastReportedHeading = qh;
        this.onTelemetry({
          speedKmh,
          gear: this.carState.gear,
          surface: this.carState.surface,
          region,
          x: this.carState.x,
          z: this.carState.z,
          heading: this.carState.heading,
        });
      }
      this.lastHudUpdate = now;
    }

    if (now - this.lastPreferenceSave >= 2000) {
      this.flushPreferences();
      this.lastPreferenceSave = now;
    }

    this.rafId = requestAnimationFrame(this.tick);
  };

  public dispose(): void {
    if (this.disposed) return;
    this.flushPreferences();
    this.disposed = true;

    this.resetInputs();
    this.sound.dispose();
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('pointermove', this.handlePointerMove);
    canvas.removeEventListener('pointerup', this.handlePointerUp);
    canvas.removeEventListener('pointercancel', this.handlePointerUp);
    canvas.removeEventListener('wheel', this.handleWheel);
    canvas.removeEventListener('dblclick', this.handleDoubleClick);

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.resetInputs);
    window.removeEventListener('pagehide', this.flushPreferences);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    disposeObjectTree(this.scene);
    this.envRenderTarget.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
