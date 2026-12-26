import type { DriveConditions, SurfaceType, TimeMode } from '../types/world';
import {
  COVERED_BRIDGE_MAX_X,
  COVERED_BRIDGE_MIN_X,
  COVERED_BRIDGE_Z,
  SNOW_TUNNEL_END_Z,
  SNOW_TUNNEL_FLOOR_Y,
  SNOW_TUNNEL_START_Z,
  SNOW_TUNNEL_X,
  TUNNEL_CEILING_CLEARANCE,
  TUNNEL_FLOOR_Y,
  TUNNEL_PORTAL_HALF_X,
  TUNNEL_Z,
} from './terrainMath';

export const CYCLE_SECONDS = 360;

const urlParams = new URLSearchParams(globalThis.location?.search);
const urlTime = urlParams.get('time');
export const INITIAL_CONDITIONS: DriveConditions = {
  time: urlTime === 'day' || urlTime === 'sunset' || urlTime === 'night' ? urlTime : 'cycle',
  weather: urlParams.get('weather') === 'on',
};

function smooth(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function lightAt(time: TimeMode, seconds: number): number {
  if (time === 'cycle') return 1 - Math.cos((seconds / CYCLE_SECONDS) * 2 * Math.PI);
  return time === 'night' ? 2 : time === 'sunset' ? 1 : 0;
}

/** 0 is midday, 1 is sunset, 2 is moonlight. A cycle starts at the current light level. */
export class Conditions {
  private seconds = 0;
  light: number;
  rain = 0;
  snow = 0;
  dust = 0;
  shelter = false;

  constructor(
    public settings: DriveConditions,
    initialCycleSeconds = 0,
  ) {
    this.seconds = ((initialCycleSeconds % CYCLE_SECONDS) + CYCLE_SECONDS) % CYCLE_SECONDS;
    this.light = lightAt(settings.time, this.seconds);
  }

  public getCycleSeconds(): number {
    return this.seconds;
  }

  select(settings: DriveConditions): void {
    if (settings.time === 'cycle' && this.settings.time !== 'cycle') {
      this.seconds = (Math.acos(1 - this.light) * CYCLE_SECONDS) / (2 * Math.PI);
    }
    this.settings = settings;
  }

  update(dt: number, reduced: boolean, x: number, y: number, z: number, surface: SurfaceType): void {
    if (this.settings.time === 'cycle') this.seconds = (this.seconds + dt) % CYCLE_SECONDS;
    const target = lightAt(this.settings.time, this.seconds);
    const step = reduced ? 2 : dt / 0.85;
    this.light += Math.max(-step, Math.min(step, target - this.light));
    const inHillTunnel =
      y < TUNNEL_FLOOR_Y + TUNNEL_CEILING_CLEARANCE &&
      Math.abs(z - TUNNEL_Z) < 6 &&
      Math.abs(x) < TUNNEL_PORTAL_HALF_X;
    const inSnowTunnel =
      y < SNOW_TUNNEL_FLOOR_Y + TUNNEL_CEILING_CLEARANCE &&
      Math.abs(x - SNOW_TUNNEL_X) < 6 &&
      z >= SNOW_TUNNEL_START_Z &&
      z <= SNOW_TUNNEL_END_Z;
    const inCoveredBridge =
      y < 5.5 &&
      Math.abs(z - COVERED_BRIDGE_Z) < 5 &&
      x >= COVERED_BRIDGE_MIN_X &&
      x <= COVERED_BRIDGE_MAX_X;
    this.shelter = surface === 'tunnel' || inHillTunnel || inSnowTunnel || inCoveredBridge;
    this.rain = 0;
    this.snow = 0;
    this.dust = 0;
    if (!this.settings.weather || this.shelter) return;

    // Spatial falloffs keep weather transitions smooth across biome borders:
    // - Snow across the western Frost Peak highland and northern alpine peak
    const frostPeak = smooth(-135, -205, x) * smooth(160, 95, Math.abs(z));
    const alpineSummit = smooth(-175, -265, z) * smooth(-25, 25, x) * smooth(135, 75, x);
    this.snow = Math.max(frostPeak, alpineSummit * 0.85);

    // - Rain over the Pine Forest, Lakeside Village, and Delta Village wetlands
    const pineRain = smooth(115, 45, Math.hypot(x + 100, z + 210));
    const lakeRain = smooth(115, 45, Math.hypot(x - 205, z));
    const deltaRain = smooth(130, 50, Math.hypot(x + 210, z - 275));
    this.rain = Math.max(lakeRain, pineRain * 0.65, deltaRain * 0.82) * (1 - this.snow * 0.9);

    // - Windblown desert dust/sand in Dune Desert and Canyon Mesa
    const desertDust = smooth(145, 55, Math.hypot(x - 245, z - 225));
    const canyonDust = smooth(135, 50, Math.hypot(x + 265, z + 245)) * 0.72;
    this.dust = Math.max(desertDust, canyonDust);
  }
}
