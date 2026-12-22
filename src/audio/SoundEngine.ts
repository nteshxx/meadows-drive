import { Howl, Howler } from 'howler';
import type { SurfaceType } from '../types/world';
import { MAX_SPEED_KMH } from '../world/carPhysics';

const SAMPLE_RATE = 22050;
const MAX_SPEED_MPS = MAX_SPEED_KMH / 3.6;

const HARD_SKID_SURFACES: ReadonlySet<SurfaceType> = new Set([
  'road',
  'highway',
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

/** Generates a warm phase-locked engine hum loop (55 Hz fundamental + soft harmonics). */
function makeEngineBuffer(): Float32Array {
  const duration = 1.0;
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  const baseHz = 55;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const p1 = Math.sin(Math.PI * 2 * baseHz * t);
    const p2 = Math.sin(Math.PI * 2 * baseHz * 2 * t) * 0.45;
    const p3 = Math.sin(Math.PI * 2 * baseHz * 3 * t) * 0.22;
    const purr = Math.sin(Math.PI * 2 * 14 * t) * 0.12 + 0.88;
    out[i] = (p1 + p2 + p3) * 0.34 * purr;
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
  private readonly engineHowl: Howl;
  private readonly skidHowl: Howl;
  private readonly impactHowl: Howl;

  private started = false;
  private muted = false;
  private hidden = false;
  private lastImpactAt = -1;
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

    const createOneShot = (samples: Float32Array): Howl => {
      const url = encodeWavBlobUrl(samples);
      this.blobUrls.push(url);
      return new Howl({
        src: [url],
        format: ['wav'],
        loop: false,
        volume: 0.16,
      });
    };

    this.engineHowl = createLoop(makeEngineBuffer(), 0.75);
    this.skidHowl = createLoop(makeSeamlessNoiseBuffer(1.2, 909, 0.55, 0.92));
    this.impactHowl = createOneShot(makeImpactBuffer());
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
    this.engineHowl.play();
    this.skidHowl.play();
  }

  public playImpact(elapsed: number, intensity = 1): void {
    if (this.disposed || !this.started || this.muted || this.hidden) return;
    if (elapsed - this.lastImpactAt < 0.22) return;
    this.lastImpactAt = elapsed;
    this.impactHowl.volume(Math.min(0.18, 0.06 + intensity * 0.11));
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
    engine: 'peaky' | 'gravel' | 'cruise' | 'throb' = 'cruise',
  ): void {
    if (this.disposed || !this.started) return;

    const absSpeed = Math.abs(speedMps);
    const speedNorm = Math.min(1, absSpeed / MAX_SPEED_MPS);

    // Engine hum pitch & volume (primary foreground sound, boosted under throttle acceleration)
    // Per-car engine character: peaky holds low then surges, gravel is mid-forward,
    // cruise is the legacy curve, throb sits low with a wide beat.
    const charRate =
      engine === 'peaky'
        ? speedNorm ** 1.6 * 1.38
        : engine === 'gravel'
          ? 0.18 + speedNorm * 1.05
          : engine === 'throb'
            ? speedNorm ** 0.7 * 0.92
            : speedNorm * 1.15;
    const targetEngineRate = 0.72 + charRate + (throttleActive ? 0.08 : 0) + driftIntensity * 0.1;
    const targetEngineVol = 0.14 + speedNorm * 0.22 + (throttleActive ? 0.08 : 0);
    this.engineHowl.rate(targetEngineRate);
    this.engineHowl.volume(targetEngineVol);

    // Subtle tire skid sound from braking and lateral drift slip (kept below engine level)
    const brakeSkid =
      grounded && isBraking && absSpeed > 6 ? Math.min(0.075, (absSpeed - 6) * 0.0045) : 0;
    const surfaceSkidScale = HARD_SKID_SURFACES.has(surface) ? 1 : 0.45;
    const driftSkid = grounded ? driftIntensity * 0.085 * surfaceSkidScale : 0;
    const targetSkid = Math.max(brakeSkid, driftSkid);
    this.skidVolume += (targetSkid - this.skidVolume) * (1 - Math.exp(-12 * dt));
    this.skidHowl.volume(this.skidVolume);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.engineHowl.unload();
    this.skidHowl.unload();
    this.impactHowl.unload();
    for (const url of this.blobUrls) URL.revokeObjectURL(url);
    this.blobUrls.length = 0;
  }
}
