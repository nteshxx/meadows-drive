import { Howl, Howler } from 'howler';
import type { SurfaceType } from '../types/world';
import { MAX_SPEED_KMH } from '../world/carPhysics';
import { type Ambience, fieldCalls, swell } from './ambience';

const SAMPLE_RATE = 22050;

const HARD_SKID_SURFACES: ReadonlySet<SurfaceType> = new Set([
  'road',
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

  let peak = 0.001;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i] ?? 0));
  const norm = 0.7 / peak;
  for (let i = 0; i < len; i++) out[i] = (out[i] ?? 0) * norm;
  return out;
}

/** Generates a warm mechanical brake pad / rotor friction loop with subtle grain. */
function makeBrakePadBuffer(): Float32Array {
  const durationSec = 1.1;
  const len = Math.floor(SAMPLE_RATE * durationSec);
  const fadeLen = Math.floor(len * 0.15);
  const raw = new Float32Array(len + fadeLen);
  const rand = makeSeededRand(4417);

  let lp1 = 0;
  let lp2 = 0;
  let hp = 0;
  let prevIn = 0;
  for (let i = 0; i < raw.length; i++) {
    const t = i / SAMPLE_RATE;
    const white = rand() * 2 - 1;
    lp1 += 0.18 * (white - lp1);
    hp = 0.94 * (hp + lp1 - prevIn);
    prevIn = lp1;
    // Subtle disc-rotor harmonic modulation + friction grain
    const rotorHum = Math.sin(Math.PI * 2 * 145 * t) * 0.18 + Math.sin(Math.PI * 2 * 290 * t) * 0.1;
    const grit = Math.tanh((hp * 1.45 + rotorHum) * 1.6);
    lp2 += 0.28 * (grit - lp2);
    raw[i] = lp2;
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

  let peak = 0.001;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i] ?? 0));
  const norm = 0.65 / peak;
  for (let i = 0; i < len; i++) out[i] = (out[i] ?? 0) * norm;
  return out;
}

/** Generates a granular loose-surface (gravel, dirt, sand, snow) tire scrub loop. */
function makeLooseScrubBuffer(): Float32Array {
  const durationSec = 1.4;
  const len = Math.floor(SAMPLE_RATE * durationSec);
  const fadeLen = Math.floor(len * 0.15);
  const raw = new Float32Array(len + fadeLen);
  const rand = makeSeededRand(7721);

  let lp = 0;
  let hp = 0;
  let prev = 0;
  let pebble = 0;
  for (let i = 0; i < raw.length; i++) {
    const white = rand() * 2 - 1;
    // Occasional pebble ticks mixed with filtered grit
    if (rand() < 0.018) {
      pebble = (rand() * 2 - 1) * 1.25;
    }
    pebble *= 0.86;
    lp += 0.36 * (white + pebble - lp);
    hp = 0.91 * (hp + lp - prev);
    prev = lp;
    raw[i] = hp;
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

  let peak = 0.001;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i] ?? 0));
  const norm = 0.68 / peak;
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
  filterMinHz: number;
  filterMaxHz: number;
  synthGain: number;
  overrunVol: number;
  crackleChance: number;
}

const ENGINE_SPECS: Record<EngineSoundKind, EngineAudioSpec> = {
  // Apex GT: crisp twin-cam V6 scream with wide rev range & sharp overrun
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
    idleRate: 0.76,
    rateSpan: 1.44,
    baseVol: 0.15,
    loadVol: 0.21,
    filterMinHz: 420,
    filterMaxHz: 3200,
    synthGain: 0.055,
    overrunVol: 0.11,
    crackleChance: 0.16,
  },
  // Alpine RS: uneven boxer/flat-4 rally burble + turbo whistle under load + anti-lag pop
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
    idleRate: 0.75,
    rateSpan: 1.18,
    baseVol: 0.16,
    loadVol: 0.21,
    filterMinHz: 360,
    filterMaxHz: 2450,
    synthGain: 0.05,
    overrunVol: 0.12,
    crackleChance: 0.22,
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
    rateSpan: 1.2,
    baseVol: 0.15,
    loadVol: 0.19,
    filterMinHz: 340,
    filterMaxHz: 2250,
    synthGain: 0.045,
    overrunVol: 0.09,
    crackleChance: 0.05,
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
    rateSpan: 0.96,
    baseVol: 0.18,
    loadVol: 0.21,
    filterMinHz: 260,
    filterMaxHz: 1550,
    synthGain: 0.06,
    overrunVol: 0.1,
    crackleChance: 0.03,
  },
};

/** Generates a seamless 1.0s phase-locked engine layer tailored to vehicle character. */
function makeEngineLayerBuffer(
  kind: EngineSoundKind,
  layer: 'base' | 'load' | 'overrun',
): Float32Array {
  const spec = ENGINE_SPECS[kind];
  const duration = 1.0;
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  const partials =
    layer === 'base'
      ? spec.harmonics
      : layer === 'load'
        ? spec.loadHarmonics
        : ([
            [0.5, 0.42],
            [1, 0.76],
            [1.5, 0.34],
            [2, 0.26],
          ] as const);
  const seedOffset = layer === 'load' ? 97 : layer === 'overrun' ? 211 : 13;
  const rand = makeSeededRand(kind.charCodeAt(0) * 131 + seedOffset);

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
    const lopeDepth = layer === 'overrun' ? spec.lopeDepth * 1.45 + 0.12 : spec.lopeDepth;
    const lope =
      1 - lopeDepth * 0.5 + lopeDepth * 0.5 * Math.sin(Math.PI * 2 * spec.lopeHz * t);
    const grit =
      layer === 'load'
        ? (rand() * 2 - 1) * 0.045
        : layer === 'overrun'
          ? (rand() * 2 - 1) * 0.06
          : (rand() * 2 - 1) * 0.015;
    const drive = layer === 'overrun' ? spec.drive * 0.92 : spec.drive;
    const shaped = Math.tanh((sum * lope + grit) * drive);
    const lpAlpha = layer === 'overrun' ? Math.min(0.45, spec.lowpassAlpha * 0.65) : spec.lowpassAlpha;
    lp += lpAlpha * (shaped - lp);
    out[i] = lp;
  }

  let peak = 0.001;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i] ?? 0));
  const norm = 0.68 / peak;
  for (let i = 0; i < len; i++) out[i] = (out[i] ?? 0) * norm;
  return out;
}

/** Generates a brief characterful gear-shift exhaust/turbo cue one-shot. */
function makeShiftBuffer(kind: EngineSoundKind, isDownshift: boolean): Float32Array {
  const duration = isDownshift ? 0.17 : 0.14;
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  const rand = makeSeededRand(kind.charCodeAt(1) * 313 + (isDownshift ? 55 : 0));
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const env = isDownshift
      ? Math.min(1, t / 0.025) * Math.exp(-Math.max(0, t - 0.025) * 16)
      : Math.exp(-t * (kind === 'peaky' ? 28 : 20));
    if (isDownshift) {
      const blipStart = kind === 'peaky' ? 128 : kind === 'throb' ? 76 : 104;
      const freq = blipStart * (0.72 + 0.45 * Math.exp(-t * 14));
      phase += (Math.PI * 2 * freq) / SAMPLE_RATE;
      const bark = Math.tanh((Math.sin(phase) * 0.75 + Math.sin(phase * 2) * 0.45) * 1.5);
      const rasp = (rand() * 2 - 1) * 0.22 * Math.exp(-t * 22);
      out[i] = (bark + rasp) * env;
    } else if (kind === 'gravel') {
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

/** Generates a brief exhaust overrun pop/crackle one-shot. */
function makeExhaustPopBuffer(): Float32Array {
  const len = Math.floor(SAMPLE_RATE * 0.11);
  const out = new Float32Array(len);
  const rand = makeSeededRand(5519);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const freq = 105 * Math.exp(-t * 22) + 42;
    phase += (Math.PI * 2 * freq) / SAMPLE_RATE;
    const env = Math.exp(-t * 32);
    const snap = (rand() * 2 - 1) * 0.45 * Math.exp(-t * 48);
    out[i] = Math.tanh((Math.sin(phase) * 0.7 + snap) * 1.6) * env;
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

interface SynthInductionRig {
  oscMain: OscillatorNode;
  oscHarm: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

interface EngineLoopSet {
  base: Howl;
  load: Howl;
  overrun: Howl;
  shift: Howl;
  downshift: Howl;
}

export class SoundEngine {
  private readonly blobUrls: string[] = [];
  private readonly engineLoops: Record<EngineSoundKind, EngineLoopSet>;
  private readonly skidHowl: Howl;
  private readonly brakePadHowl: Howl;
  private readonly looseScrubHowl: Howl;
  private readonly exhaustPopHowl: Howl;
  private readonly impactHowl: Howl;
  private readonly ambience: { name: Ambience; loop: Howl; gain: number }[] = [];
  private synthRig: SynthInductionRig | null = null;

  private activeEngine: EngineSoundKind = 'cruise';
  private started = false;
  private muted = false;
  private hidden = false;
  private lastImpactAt = -1;
  private engineRate = 0.75;
  private lastAppliedRate = -1;
  private lastBaseVol = -1;
  private lastLoadVol = -1;
  private lastOverrunVol = -1;
  private lastSkidVol = -1;
  private lastBrakePadVol = -1;
  private lastLooseScrubVol = -1;
  private throttleBlend = 0;
  private prevThrottleBlend = 0;
  private popCooldown = 0;
  private absPhase = 0;
  private wasShifting = false;
  private wasDownshifting = false;
  private skidVolume = 0;
  private brakePadVolume = 0;
  private looseScrubVolume = 0;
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

    const loops = {} as Record<EngineSoundKind, EngineLoopSet>;
    for (const kind of ENGINE_KINDS) {
      const spec = ENGINE_SPECS[kind];
      loops[kind] = {
        base: createLoop(makeEngineLayerBuffer(kind, 'base'), spec.idleRate),
        load: createLoop(makeEngineLayerBuffer(kind, 'load'), spec.idleRate),
        overrun: createLoop(makeEngineLayerBuffer(kind, 'overrun'), spec.idleRate),
        shift: createOneShot(makeShiftBuffer(kind, false), kind === 'gravel' ? 0.08 : 0.065),
        downshift: createOneShot(makeShiftBuffer(kind, true), 0.085),
      };
    }
    this.engineLoops = loops;
    this.skidHowl = createLoop(makeSeamlessNoiseBuffer(1.2, 909, 0.55, 0.92));
    this.brakePadHowl = createLoop(makeBrakePadBuffer());
    this.looseScrubHowl = createLoop(makeLooseScrubBuffer());
    this.exhaustPopHowl = createOneShot(makeExhaustPopBuffer(), 0.09);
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

  private ensureSynthRig(): void {
    if (this.synthRig || !Howler.usingWebAudio || !Howler.ctx || !Howler.masterGain) return;
    try {
      const ctx = Howler.ctx;
      const oscMain = ctx.createOscillator();
      const oscHarm = ctx.createOscillator();
      const harmGain = ctx.createGain();
      const shaper = ctx.createWaveShaper();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      oscMain.type = 'sawtooth';
      oscHarm.type = 'triangle';
      harmGain.gain.value = 0.45;

      // Soft warm saturation curve for intake/exhaust body
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i * 2) / 255 - 1;
        curve[i] = Math.tanh(x * 1.8);
      }
      shaper.curve = curve;

      filter.type = 'lowpass';
      filter.frequency.value = 380;
      filter.Q.value = 1.6;
      gain.gain.value = 0;

      oscMain.connect(shaper);
      oscHarm.connect(harmGain);
      harmGain.connect(shaper);
      shaper.connect(filter);
      filter.connect(gain);
      gain.connect(Howler.masterGain);

      oscMain.start();
      oscHarm.start();

      this.synthRig = { oscMain, oscHarm, filter, gain };
    } catch {
      this.synthRig = null;
    }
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
    this.ensureSynthRig();
    const active = this.engineLoops[this.activeEngine];
    active.base.play();
    active.load.play();
    active.overrun.play();
    this.skidHowl.play();
    this.brakePadHowl.play();
    this.looseScrubHowl.play();
    for (const { loop } of this.ambience) loop.play();
  }

  public setEngineType(kind: EngineSoundKind): void {
    if (this.disposed || this.activeEngine === kind) return;
    const prev = this.engineLoops[this.activeEngine];
    prev.base.volume(0);
    prev.load.volume(0);
    prev.overrun.volume(0);
    if (this.started) {
      prev.base.stop();
      prev.load.stop();
      prev.overrun.stop();
    }
    this.activeEngine = kind;
    const spec = ENGINE_SPECS[kind];
    this.engineRate = spec.idleRate;
    this.lastAppliedRate = -1;
    this.lastBaseVol = -1;
    this.lastLoadVol = -1;
    this.lastOverrunVol = -1;
    if (this.started) {
      const next = this.engineLoops[kind];
      next.base.rate(spec.idleRate);
      next.load.rate(spec.idleRate);
      next.overrun.rate(spec.idleRate);
      next.base.volume(0);
      next.load.volume(0);
      next.overrun.volume(0);
      next.base.play();
      next.load.play();
      next.overrun.play();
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
    throttleLevel: number,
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
    brakePressure = 0,
    isDownshifting = false,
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

    if (isDownshifting && !this.wasDownshifting && !this.muted && !this.hidden) {
      active.downshift.rate(0.92 + speedNorm * 0.22);
      active.downshift.play();
    }
    this.wasDownshifting = isDownshifting;

    const targetThrottle = isShifting ? 0 : Math.max(0, Math.min(1, throttleLevel));
    this.prevThrottleBlend = this.throttleBlend;
    this.throttleBlend += (targetThrottle - this.throttleBlend) * (1 - Math.exp(-14 * dt));

    const rpm = rpmRatio ?? speedNorm;
    const loadNorm = speedNorm * 0.25 + rpm * 0.75;
    const curvedLoad =
      this.activeEngine === 'peaky'
        ? loadNorm ** 1.32
        : this.activeEngine === 'throb'
          ? loadNorm ** 0.8
          : loadNorm;

    const downshiftBoost = isDownshifting ? 0.1 : 0;
    const targetRate =
      spec.idleRate +
      curvedLoad * spec.rateSpan +
      this.throttleBlend * 0.07 +
      driftIntensity * 0.08 +
      downshiftBoost;
    const pitchFollow = isShifting ? 24 : isDownshifting ? 22 : 16;
    this.engineRate += (targetRate - this.engineRate) * (1 - Math.exp(-pitchFollow * dt));

    const shiftDuck = isShifting ? 0.58 : 1;
    const baseVol = (spec.baseVol + loadNorm * 0.08 + this.throttleBlend * 0.035) * shiftDuck;
    const loadVol =
      spec.loadVol * (0.18 + 0.82 * loadNorm) * (0.22 + 0.78 * this.throttleBlend) * shiftDuck;

    // Off-throttle engine-braking overrun when decelerating from mid/high RPM
    const coastingFactor = (1 - this.throttleBlend) * Math.max(0, Math.min(1, (rpm - 0.28) / 0.55));
    const overrunVol =
      spec.overrunVol * coastingFactor * (0.45 + 0.55 * speedNorm) * (isBraking ? 1.15 : 1);

    // Occasional exhaust pop/burble when snapping off throttle from high RPM
    this.popCooldown = Math.max(0, this.popCooldown - dt);
    const snappedOffThrottle = this.prevThrottleBlend > 0.55 && targetThrottle < 0.15;
    if (
      (snappedOffThrottle || (coastingFactor > 0.55 && isBraking)) &&
      rpm > 0.5 &&
      this.popCooldown <= 0 &&
      !this.muted &&
      !this.hidden &&
      Math.random() < spec.crackleChance * (snappedOffThrottle ? 2.5 : dt * 4.5)
    ) {
      this.popCooldown = 0.24;
      this.exhaustPopHowl.rate(0.88 + Math.random() * 0.28);
      this.exhaustPopHowl.volume(0.04 + rpm * 0.055);
      this.exhaustPopHowl.play();
    }

    if (Math.abs(this.engineRate - this.lastAppliedRate) > 0.002) {
      this.lastAppliedRate = this.engineRate;
      active.base.rate(this.engineRate);
      active.load.rate(this.engineRate);
      active.overrun.rate(Math.max(0.55, this.engineRate * 0.94));
    }
    if (Math.abs(baseVol - this.lastBaseVol) > 0.002) {
      this.lastBaseVol = baseVol;
      active.base.volume(baseVol);
    }
    if (Math.abs(loadVol - this.lastLoadVol) > 0.002) {
      this.lastLoadVol = loadVol;
      active.load.volume(loadVol);
    }
    if (Math.abs(overrunVol - this.lastOverrunVol) > 0.002) {
      this.lastOverrunVol = overrunVol;
      active.overrun.volume(overrunVol);
    }

    // Real-time filtered Web Audio induction layer for crisp throttle opening & overrun closing
    if (this.synthRig && Howler.ctx) {
      const now = Howler.ctx.currentTime;
      const fundamentalHz = spec.baseHz * this.engineRate;
      const cutoff =
        spec.filterMinHz +
        (spec.filterMaxHz - spec.filterMinHz) *
          Math.min(1, this.throttleBlend * 0.65 + curvedLoad * 0.35 + (isDownshifting ? 0.15 : 0));
      const targetSynthGain =
        spec.synthGain * (0.18 + 0.82 * this.throttleBlend) * (0.35 + 0.65 * loadNorm) * shiftDuck;

      this.synthRig.oscMain.frequency.setTargetAtTime(fundamentalHz, now, 0.025);
      this.synthRig.oscHarm.frequency.setTargetAtTime(fundamentalHz * 2, now, 0.025);
      this.synthRig.filter.frequency.setTargetAtTime(cutoff, now, 0.03);
      this.synthRig.gain.gain.setTargetAtTime(targetSynthGain, now, 0.03);
    }

    // Braking & surface traction sounds
    const isHardSurface = HARD_SKID_SURFACES.has(surface);
    const activeBrake = grounded && isBraking ? Math.max(0.15, brakePressure) : 0;

    // 1. Mechanical brake pad/rotor friction (audible across all speeds above 0.7 m/s, including low-speed stop bite)
    const speedFactor = Math.min(1, absSpeed / 22);
    const lowSpeedBite = absSpeed > 0.7 && absSpeed < 5.5 ? (1 - (absSpeed - 0.7) / 4.8) * 0.35 : 0;
    const targetBrakePad =
      grounded && isBraking && absSpeed > 0.7
        ? Math.min(0.115, activeBrake * (0.045 + 0.07 * speedFactor + lowSpeedBite * 0.045))
        : 0;
    this.brakePadVolume += (targetBrakePad - this.brakePadVolume) * (1 - Math.exp(-15 * dt));
    if (Math.abs(this.brakePadVolume - this.lastBrakePadVol) > 0.002) {
      this.lastBrakePadVol = this.brakePadVolume;
      this.brakePadHowl.volume(this.brakePadVolume);
      this.brakePadHowl.rate(0.82 + speedFactor * 0.42);
    }

    // 2. Hard-surface tire squeal (drift slip + threshold braking with subtle ABS pulse)
    this.absPhase = (this.absPhase + dt * 15) % 1;
    const absPulse = 0.75 + 0.25 * Math.sin(this.absPhase * Math.PI * 2);
    const thresholdBrakeSkid =
      grounded && isBraking && isHardSurface && absSpeed > 7.5 && activeBrake > 0.65
        ? Math.min(0.085, ((absSpeed - 7.5) / 28) * (activeBrake - 0.6) * 0.22) * absPulse
        : 0;
    const driftSkid = grounded && isHardSurface ? driftIntensity * 0.095 : 0;
    const targetSkid = Math.max(thresholdBrakeSkid, driftSkid);
    this.skidVolume += (targetSkid - this.skidVolume) * (1 - Math.exp(-12 * dt));
    if (Math.abs(this.skidVolume - this.lastSkidVol) > 0.002) {
      this.lastSkidVol = this.skidVolume;
      this.skidHowl.volume(this.skidVolume);
    }

    // 3. Loose-surface gravel/sand/snow/grass tire scrub under braking or sliding
    const targetLooseScrub =
      grounded && !isHardSurface
        ? Math.max(
            isBraking && absSpeed > 1.5 ? activeBrake * Math.min(0.11, absSpeed * 0.007) : 0,
            driftIntensity * 0.12,
          )
        : 0;
    this.looseScrubVolume += (targetLooseScrub - this.looseScrubVolume) * (1 - Math.exp(-12 * dt));
    if (Math.abs(this.looseScrubVolume - this.lastLooseScrubVol) > 0.002) {
      this.lastLooseScrubVol = this.looseScrubVolume;
      this.looseScrubHowl.volume(this.looseScrubVolume);
      this.looseScrubHowl.rate(0.85 + speedNorm * 0.38);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.synthRig) {
      try {
        this.synthRig.oscMain.stop();
        this.synthRig.oscHarm.stop();
        this.synthRig.oscMain.disconnect();
        this.synthRig.oscHarm.disconnect();
        this.synthRig.filter.disconnect();
        this.synthRig.gain.disconnect();
      } catch {
        // Ignore already-stopped oscillator errors
      }
      this.synthRig = null;
    }

    for (const kind of ENGINE_KINDS) {
      const set = this.engineLoops[kind];
      set.base.unload();
      set.load.unload();
      set.overrun.unload();
      set.shift.unload();
      set.downshift.unload();
    }
    this.skidHowl.unload();
    this.brakePadHowl.unload();
    this.looseScrubHowl.unload();
    this.exhaustPopHowl.unload();
    this.impactHowl.unload();
    for (const { loop } of this.ambience) loop.unload();
    for (const url of this.blobUrls) URL.revokeObjectURL(url);
    this.blobUrls.length = 0;
  }
}
