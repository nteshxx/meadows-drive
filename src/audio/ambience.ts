import type { RegionId } from '../types/world';

const TAU = 2 * Math.PI;

function smooth(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Short, separated phrases with silent loop boundaries. All notes start and end at zero.
export function fieldCalls(rate: number, night: boolean) {
  const pcm = new Float32Array(rate * (night ? 7 : 13));
  function chirp(at: number, duration: number, pitch: number, sweep: number, gain: number) {
    const start = Math.floor(rate * at);
    for (let i = 0; i < duration * rate; i++) {
      const t = i / rate;
      const phase = TAU * t * (pitch + (0.5 * sweep * t) / duration);
      pcm[start + i] =
        (pcm[start + i] ?? 0) + Math.sin(phase) * Math.sin((Math.PI * t) / duration) ** 2 * gain;
    }
  }
  if (night) {
    for (const start of [0.2, 0.71, 1.27, 2.04, 2.65, 4.15, 4.82, 5.54, 6.07]) {
      const pitch = 3290 + 50 * Math.cos(start * 7);
      for (let j = 0; j < 4; j++) chirp(start + j * 0.067, 0.054, pitch, 94, 0.12);
    }
  } else {
    for (const [t, f] of [
      [0.45, 1710],
      [2.48, 2120],
      [6.72, 1460],
      [10.42, 1860],
    ] as const) {
      chirp(t, 0.17, f, 540, 0.23);
      chirp(t + 0.19, 0.116, f + 510, -718, 0.24);
      chirp(t + 0.39, 0.205, f * 0.87, 275, 0.17);
    }
  }
  return pcm;
}

// Use periodic envelopes so a wave and gust need not repeat in lockstep.
export function swell(samples: Float32Array) {
  for (let i = 0; i < samples.length; i++) {
    const theta = (TAU * i) / samples.length;
    samples[i] =
      (samples[i] ?? 0) * (0.34 + 0.66 * (0.5 + 0.5 * Math.sin(2 * theta + Math.sin(theta))) ** 2);
  }
  return samples;
}

export type Ambience = 'wind' | 'water' | 'rain' | 'birds' | 'insects';

export function ambientLevels(
  region: RegionId,
  x: number,
  z: number,
  shelter = false,
  light = 0,
  rain = 0,
): Record<Ambience, number> {
  const mountain = region === 'snow' || region === 'mountains';
  const fields =
    region === 'meadows' || region === 'delta' || region === 'lake' || region === 'pine-forest';
  const night = smooth(0.91, 1.76, light);
  const outdoors = shelter ? 0.08 : 1;
  const riverDist = z >= -160 && z <= 250 ? Math.abs(x - (-1.5 + 4.5 * Math.sin(z * 0.038))) : 999;
  const river = smooth(44, 8, riverDist) * 0.061;
  const oasis = smooth(38, 8, Math.hypot(x - 205, z - 248)) * 0.052;
  const surf = region === 'coast' ? smooth(205, 275, z) * 0.108 : 0;
  const wind = mountain ? 0.087 : region === 'desert' || region === 'canyon' ? 0.059 : 0.022;
  const calls = fields ? 1 - 0.48 * rain : 0;
  return {
    wind: outdoors * wind,
    water:
      outdoors * Math.max(surf, river, oasis, region === 'lake' || region === 'delta' ? 0.038 : 0),
    rain: rain * 0.058,
    birds: outdoors * calls * (1 - night) * 0.079,
    insects: outdoors * calls * night * 0.082,
  };
}
