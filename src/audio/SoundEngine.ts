import { Howl, Howler } from 'howler';
import type { SurfaceType } from '../types/world';
import { MAX_SPEED_KMH } from '../world/carPhysics';
import { type Ambience, fieldCalls, swell } from './ambience';

const SAMPLE_RATE = 22050;

const HARD_SKID_SURFACES: ReadonlySet<SurfaceType> = new Set([
  'road',
  'highway',
  'track',
  'bridge',
  'tunnel',
  'cobblestone',
]);

function encodeWavBlobUrl(samples: Float32Array, sampleRate = SAMPLE_RATE): string {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string): void => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

function makeSeededRand(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Generates a seamless periodic filtered noise buffer by crossfading buffer ends. */
function makeSeamlessNoiseBuffer(
  durationSec: number,
  seed: number,
  lowpassAlpha: number,
  highpassAlpha = 0,
): Float32Array {
  const len = Math.floor(SAMPLE_RATE * durationSec);
  const fadeLen = Math.floor(len * 0.15);
  const raw = new Float32Array(len + fadeLen);
  const rand = makeSeededRand(seed);

  let lp = 0;
  let prevIn = 0;
  let hp = 0;
  for (let i = 0; i < raw.length; i++) {
    const white = rand() * 2 - 1;
    lp += lowpassAlpha * (white - lp);
    let sample = lp;
    if (highpassAlpha > 0) {
      hp = highpassAlpha * (hp + sample - prevIn);
      prevIn = sample;
      sample = hp;
    }
    raw[i] = sample;
  }

  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    if (i < fadeLen) {
      const w = i / fadeLen;
      out[i] = (raw[i] ?? 0) * w + (raw[len + i] ?? 0) * (1 - w);
    } else {
      out[i] = raw[i] ?? 0;
    }
  }

  // Normalize peak cleanly
  let peak = 0.001;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i] ?? 0));
  const norm = 0.7 / peak;
  for (let i = 0; i < len; i++) out[i] = (out[i] ?? 0) * norm;
  return out;
}

export type EngineSoundKind = 'peaky' | 'gravel' | 'cruise' | 'throb';

const ENGINE_KINDS: readonly EngineSoundKind[] = ['peaky', 'gravel', 'cruise', 'throb'];

interface EngineAudioSpec {
  baseHz: number;
  lopeHz: number;
  lopeDepth: number;
  drive: number;
  harmonics: readonly [number, number][];
  loadHarmonics: readonly [number, number][];
  whistleHz?: number;
  lowpassAlpha: number;
  idleRate: number;
  rateSpan: number;
  baseVol: number;
  loadVol: number;
}

const ENGINE_SPECS: Record<EngineSoundKind, EngineAudioSpec> = {
  // Apex GT: crisp twin-cam V6 scream with wide rev range
  peaky: {
    baseHz: 66,
    lopeHz: 33,
    lopeDepth: 0.08,
    drive: 1.45,
    harmonics: [
      [1, 0.7],
      [1.5, 0.22],
      [2, 0.56],
      [3, 0.36],
      [4, 0.2],
    ],
    loadHarmonics: [
      [2, 0.45],
      [3, 0.55],
      [4, 0.42],
      [5, 0.28],
      [6, 0.16],
    ],
    lowpassAlpha: 0.72,
    idleRate: 0.78,
    rateSpan: 1.38,
    baseVol: 0.16,
    loadVol: 0.22,
  },
  // Alpine RS: uneven boxer/flat-4 rally burble + subtle turbo whistle under load
  gravel: {
    baseHz: 48,
    lopeHz: 24,
    lopeDepth: 0.22,
    drive: 1.65,
    harmonics: [
      [0.5, 0.36],
      [1, 0.74],
      [2, 0.54],
      [3, 0.3],
      [4, 0.14],
    ],
    loadHarmonics: [
      [1.5, 0.38],
      [2, 0.52],
      [3, 0.46],
      [5, 0.22],
    ],
    whistleHz: 1180,
    lowpassAlpha: 0.65,
    idleRate: 0.76,
    rateSpan: 1.12,
    baseVol: 0.17,
    loadVol: 0.21,
  },
  // Coastline Spider: warm smooth straight-6 touring exhaust
  cruise: {
    baseHz: 52,
    lopeHz: 13,
    lopeDepth: 0.1,
    drive: 1.18,
    harmonics: [
      [1, 0.78],
      [2, 0.48],
      [3, 0.32],
      [4, 0.14],
    ],
    loadHarmonics: [
      [2, 0.52],
      [3, 0.44],
      [4, 0.28],
      [5, 0.14],
    ],
    lowpassAlpha: 0.6,
    idleRate: 0.74,
    rateSpan: 1.16,
    baseVol: 0.16,
    loadVol: 0.19,
  },
  // Meadows Bronco: deep low-frequency big-block / diesel 4x4 throb
  throb: {
    baseHz: 38,
    lopeHz: 19,
    lopeDepth: 0.28,
    drive: 1.85,
    harmonics: [
      [1, 0.86],
      [1.5, 0.42],
      [2, 0.62],
      [3, 0.32],
    ],
    loadHarmonics: [
      [1.5, 0.48],
      [2, 0.58],
      [3, 0.4],
      [4, 0.2],
    ],
    lowpassAlpha: 0.42,
    idleRate: 0.72,
    rateSpan: 0.92,
    baseVol: 0.2,
    loadVol: 0.22,
  },
};

/** Generates a seamless 1.0s phase-locked engine layer tailored to vehicle character. */
function makeEngineLayerBuffer(kind: EngineSoundKind, layer: 'base' | 'load'): Float32Array {
  const spec = ENGINE_SPECS[kind];
  const duration = 1.0;
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  const partials = layer === 'base' ? spec.harmonics : spec.loadHarmonics;
  const rand = makeSeededRand(kind.charCodeAt(0) * 131 + (layer === 'load' ? 97 : 13));

  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    let sum = 0;
    for (const [mult, amp] of partials) {
      sum += Math.sin(Math.PI * 2 * spec.baseHz * mult * t) * amp;
    }
    if (layer === 'load' && spec.whistleHz) {
      sum += Math.sin(Math.PI * 2 * spec.whistleHz * t) * 0.085;
    }
    const lope =
      1 - spec.lopeDepth * 0.5 + spec.lopeDepth * 0.5 * Math.sin(Math.PI * 2 * spec.lopeHz * t);
    const grit = layer === 'load' ? (rand() * 2 - 1) * 0.045 : (rand() * 2 - 1) * 0.015;
    const shaped = Math.tanh((sum * lope + grit) * spec.drive);
    lp += spec.lowpassAlpha * (shaped - lp);
    out[i] = lp;
  }

  let peak = 0.001;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i] ?? 0));
  const norm = 0.68 / peak;
  for (let i = 0; i < len; i++) out[i] = (out[i] ?? 0) * norm;
  return out;
}

/** Generates a brief characterful gear-shift exhaust/turbo cue one-shot. */
function makeShiftBuffer(kind: EngineSoundKind): Float32Array {
  const len = Math.floor(SAMPLE_RATE * 0.14);
  const out = new Float32Array(len);
  const rand = makeSeededRand(kind.charCodeAt(1) * 313);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.exp(-t * (kind === 'peaky' ? 28 : 20));
    if (kind === 'gravel') {
      // Subtle turbo blow-off flutter
      const flutter = 0.6 + 0.4 * Math.sin(Math.PI * 2 * 48 * t);
      const whistle = Math.sin(Math.PI * 2 * (1450 - t * 3200) * t) * 0.45;
      const air = (rand() * 2 - 1) * 0.4;
      out[i] = (whistle + air) * flutter * env;
    } else {
      const startFreq = kind === 'peaky' ? 140 : kind === 'throb' ? 74 : 102;
      phase += (Math.PI * 2 * (startFreq * Math.exp(-t * 10) + 32)) / SAMPLE_RATE;
      const pop = Math.sin(phase) * 0.65 + (rand() * 2 - 1) * 0.25 * Math.exp(-t * 32);
      out[i] = pop * env;
    }
  }
  return out;
}

/** Generates a punchy low-end collision thud one-shot. */
function makeImpactBuffer(): Float32Array {
  const len = Math.floor(SAMPLE_RATE * 0.28);
  const out = new Float32Array(len);
  const rand = makeSeededRand(9901);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const freq = 115 * Math.exp(-t * 14) + 38;
    phase += (Math.PI * 2 * freq) / SAMPLE_RATE;
    const env = Math.exp(-t * 15);
    const crunch = (rand() * 2 - 1) * 0.25 * Math.exp(-t * 24);
    out[i] = (Math.sin(phase) * 0.7 + crunch) * env;
  }
  return out;
}

export class SoundEngine {
  private readonly blobUrls: string[] = [];
  private readonly engineLoops: Record<EngineSoundKind, { base: Howl; load: Howl; shift: Howl }>;
  private readonly skidHowl: Howl;
  private readonly impactHowl: Howl;
  private readonly ambience: { name: Ambience; loop: Howl; gain: number }[] = [];

  private activeEngine: EngineSoundKind = 'cruise';
  private started = false;
  private muted = false;
  private hidden = false;
  private lastImpactAt = -1;
  private engineRate = 0.75;
  private lastAppliedRate = -1;
  private lastBaseVol = -1;
  private lastLoadVol = -1;
  private lastSkidVol = -1;
  private throttleBlend = 0;
  private wasShifting = false;
  private skidVolume = 0;
  private disposed = false;

  constructor() {
    const createLoop = (samples: Float32Array, initialRate = 1): Howl => {
      const url = encodeWavBlobUrl(samples);
      this.blobUrls.push(url);
      return new Howl({
        src: [url],
        format: ['wav'],
        loop: true,
        volume: 0,
        rate: initialRate,
      });
    };

    const createOneShot = (samples: Float32Array, volume = 0.16): Howl => {
      const url = encodeWavBlobUrl(samples);
      this.blobUrls.push(url);
      return new Howl({
        src: [url],
        format: ['wav'],
        loop: false,
        volume,
      });
    };

    const loops = {} as Record<EngineSoundKind, { base: Howl; load: Howl; shift: Howl }>;
    for (const kind of ENGINE_KINDS) {
      const spec = ENGINE_SPECS[kind];
      loops[kind] = {
        base: createLoop(makeEngineLayerBuffer(kind, 'base'), spec.idleRate),
        load: createLoop(makeEngineLayerBuffer(kind, 'load'), spec.idleRate),
        shift: createOneShot(makeShiftBuffer(kind), kind === 'gravel' ? 0.08 : 0.065),
      };
    }
    this.engineLoops = loops;
    this.skidHowl = createLoop(makeSeamlessNoiseBuffer(1.2, 909, 0.55, 0.92));
    this.impactHowl = createOneShot(makeImpactBuffer());
    const layer = (name: Ambience, samples: Float32Array) => {
      this.ambience.push({ name, loop: createLoop(samples), gain: 0 });
    };
    layer('water', swell(makeSeamlessNoiseBuffer(9, 420, 0.25, 0.98)));
    layer('wind', swell(makeSeamlessNoiseBuffer(7, 631, 0.041, 0.996)));
    layer('rain', makeSeamlessNoiseBuffer(4, 19, 0.64, 0.93));
    layer('birds', fieldCalls(SAMPLE_RATE, false));
    layer('insects', fieldCalls(SAMPLE_RATE, true));
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    Howler.mute(this.muted || this.hidden);
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setHidden(hidden: boolean): void {
    this.hidden = hidden;
    Howler.mute(this.muted || this.hidden);
  }

  /** Unlocks and starts active audio loops on first user gesture. */
  public unlock(): void {
    if (this.disposed || this.started) return;
    this.started = true;
    const active = this.engineLoops[this.activeEngine];
    active.base.play();
    active.load.play();
    this.skidHowl.play();
    for (const { loop } of this.ambience) loop.play();
  }

  public setEngineType(kind: EngineSoundKind): void {
    if (this.disposed || this.activeEngine === kind) return;
    const prev = this.engineLoops[this.activeEngine];
    prev.base.volume(0);
    prev.load.volume(0);
    if (this.started) {
      prev.base.stop();
      prev.load.stop();
    }
    this.activeEngine = kind;
    const spec = ENGINE_SPECS[kind];
    this.engineRate = spec.idleRate;
    this.lastAppliedRate = -1;
    this.lastBaseVol = -1;
    this.lastLoadVol = -1;
    if (this.started) {
      const next = this.engineLoops[kind];
      next.base.rate(spec.idleRate);
      next.load.rate(spec.idleRate);
      next.base.volume(0);
      next.load.volume(0);
      next.base.play();
      next.load.play();
    }
  }

  public playImpact(elapsed: number, intensity = 1): void {
    if (this.disposed || !this.started || this.muted || this.hidden) return;
    if (elapsed - this.lastImpactAt < 0.22) return;
    this.lastImpactAt = elapsed;
    const force = Math.max(0, Math.min(1, intensity));
    this.impactHowl.rate(1.2 - force * 0.42);
    this.impactHowl.volume(0.045 + force * 0.24);
    this.impactHowl.play();
  }

  public update(
    speedMps: number,
    throttleActive: boolean,
    isBraking: boolean,
    surface: SurfaceType,
    dt: number,
    grounded = true,
    driftIntensity = 0,
    engine: EngineSoundKind = 'cruise',
    levels?: Record<Ambience, number>,
    maxSpeedKmh = MAX_SPEED_KMH,
    rpmRatio?: number,
    isShifting = false,
  ): void {
    if (this.disposed || !this.started) return;
    if (engine !== this.activeEngine) {
      this.setEngineType(engine);
    }

    const absSpeed = Math.abs(speedMps);
    const maxMps = Math.max(10, maxSpeedKmh / 3.6);
    const speedNorm = Math.min(1, absSpeed / maxMps);

    // Ease changes at region boundaries and let the engine dominate at speed.
    if (levels) {
      const blend = 1 - Math.exp(-2.8 * dt);
      for (const layer of this.ambience) {
        const target = levels[layer.name] * (1 - 0.66 * speedNorm);
        if (layer.gain === target) continue;
        layer.gain =
          Math.abs(target - layer.gain) < 0.0001
            ? target
            : layer.gain + (target - layer.gain) * blend;
        layer.loop.volume(layer.gain);
      }
    }

    const spec = ENGINE_SPECS[this.activeEngine];
    const active = this.engineLoops[this.activeEngine];

    if (isShifting && !this.wasShifting && !this.muted && !this.hidden) {
      active.shift.rate(0.95 + speedNorm * 0.25);
      active.shift.play();
    }
    this.wasShifting = isShifting;

    const targetThrottle = throttleActive && !isShifting ? 1 : 0;
    this.throttleBlend += (targetThrottle - this.throttleBlend) * (1 - Math.exp(-12 * dt));

    const loadNorm = rpmRatio !== undefined ? speedNorm * 0.3 + rpmRatio * 0.7 : speedNorm;
    const curvedLoad =
      this.activeEngine === 'peaky'
        ? loadNorm ** 1.35
        : this.activeEngine === 'throb'
          ? loadNorm ** 0.8
          : loadNorm;

    const targetRate =
      spec.idleRate +
      curvedLoad * spec.rateSpan +
      this.throttleBlend * 0.06 +
      driftIntensity * 0.08;
    const pitchFollow = isShifting ? 22 : 16;
    this.engineRate += (targetRate - this.engineRate) * (1 - Math.exp(-pitchFollow * dt));

    const shiftDuck = isShifting ? 0.62 : 1;
    const baseVol = (spec.baseVol + loadNorm * 0.09 + this.throttleBlend * 0.04) * shiftDuck;
    const loadVol =
      spec.loadVol * (0.25 + 0.75 * loadNorm) * (0.35 + 0.65 * this.throttleBlend) * shiftDuck;

    if (Math.abs(this.engineRate - this.lastAppliedRate) > 0.002) {
      this.lastAppliedRate = this.engineRate;
      active.base.rate(this.engineRate);
      active.load.rate(this.engineRate);
    }
    if (Math.abs(baseVol - this.lastBaseVol) > 0.002) {
      this.lastBaseVol = baseVol;
      active.base.volume(baseVol);
    }
    if (Math.abs(loadVol - this.lastLoadVol) > 0.002) {
      this.lastLoadVol = loadVol;
      active.load.volume(loadVol);
    }

    // Subtle tire skid sound from braking and lateral drift slip (kept below engine level)
    const brakeSkid =
      grounded && isBraking && absSpeed > 6 ? Math.min(0.075, (absSpeed - 6) * 0.0045) : 0;
    const surfaceSkidScale = HARD_SKID_SURFACES.has(surface) ? 1 : 0.45;
    const driftSkid = grounded ? driftIntensity * 0.085 * surfaceSkidScale : 0;
    const targetSkid = Math.max(brakeSkid, driftSkid);
    this.skidVolume += (targetSkid - this.skidVolume) * (1 - Math.exp(-12 * dt));
    if (Math.abs(this.skidVolume - this.lastSkidVol) > 0.002) {
      this.lastSkidVol = this.skidVolume;
      this.skidHowl.volume(this.skidVolume);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const kind of ENGINE_KINDS) {
      const set = this.engineLoops[kind];
      set.base.unload();
      set.load.unload();
      set.shift.unload();
    }
    this.skidHowl.unload();
    this.impactHowl.unload();
    for (const { loop } of this.ambience) loop.unload();
    for (const url of this.blobUrls) URL.revokeObjectURL(url);
    this.blobUrls.length = 0;
  }
}
