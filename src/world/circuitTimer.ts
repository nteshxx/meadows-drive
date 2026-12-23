import type { RaceTelemetry, RegionId, SurfaceType } from '../types/world';
import { CIRCUIT_HALF_WIDTH, CIRCUIT_LOOP_SAMPLES, CIRCUIT_START_LINE } from './terrainMath';

interface GateSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

const GATE_COUNT = 12;
const SECTOR_1_GATE = 4;
const SECTOR_2_GATE = 8;

function buildCircuitGates(): GateSegment[] {
  const n = CIRCUIT_LOOP_SAMPLES.length;
  let startIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < n; i++) {
    const s = CIRCUIT_LOOP_SAMPLES[i];
    if (!s) continue;
    const dSq = (s.x - CIRCUIT_START_LINE.x) ** 2 + (s.z - CIRCUIT_START_LINE.z) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      startIdx = i;
    }
  }

  const gateHalfWidth = CIRCUIT_HALF_WIDTH + 4.5;
  const gates: GateSegment[] = [];
  for (let g = 0; g < GATE_COUNT; g++) {
    const idx = (startIdx + Math.round((g / GATE_COUNT) * n)) % n;
    const s = CIRCUIT_LOOP_SAMPLES[idx];
    if (!s) continue;
    const nx = -s.tz;
    const nz = s.tx;
    gates.push({
      ax: s.x - nx * gateHalfWidth,
      az: s.z - nz * gateHalfWidth,
      bx: s.x + nx * gateHalfWidth,
      bz: s.z + nz * gateHalfWidth,
    });
  }
  return gates;
}

const CIRCUIT_GATES = buildCircuitGates();

function segmentsIntersect(
  p1x: number,
  p1z: number,
  p2x: number,
  p2z: number,
  q1x: number,
  q1z: number,
  q2x: number,
  q2z: number,
): boolean {
  const d1x = p2x - p1x;
  const d1z = p2z - p1z;
  const d2x = q2x - q1x;
  const d2z = q2z - q1z;
  const denom = d1x * d2z - d1z * d2x;
  if (Math.abs(denom) < 1e-8) return false;
  const rx = q1x - p1x;
  const rz = q1z - p1z;
  const t = (rx * d2z - rz * d2x) / denom;
  const u = (rx * d1z - rz * d1x) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

/** Auto-activating sequential gate, sector, and lap timer for Skyline Circuit. */
export class CircuitTimer {
  private active = false;
  private lap = 0;
  private nextGate = 0;
  private lapStartMs = 0;
  private sectorStartMs = 0;
  private currentLapMs = 0;
  private lastLapMs: number | null = null;
  private bestLapMs: number | null;
  private currentSectorsMs: [number | null, number | null, number | null] = [null, null, null];
  private lastSectorsMs: [number | null, number | null, number | null] = [null, null, null];
  private bestSectorsMs: [number | null, number | null, number | null] = [null, null, null];
  private currentSector: 1 | 2 | 3 = 1;
  private offCircuitSec = 0;
  private prevX = 0;
  private prevZ = 0;
  private hasPrev = false;

  constructor(initialBestLapMs: number | null) {
    this.bestLapMs = initialBestLapMs;
  }

  public setBestLapForCar(bestLapMs: number | null): void {
    this.bestLapMs = bestLapMs;
    this.bestSectorsMs = [null, null, null];
  }

  public resetSession(x: number, z: number): void {
    this.active = false;
    this.lap = 0;
    this.nextGate = 0;
    this.currentLapMs = 0;
    this.currentSectorsMs = [null, null, null];
    this.currentSector = 1;
    this.offCircuitSec = 0;
    this.prevX = x;
    this.prevZ = z;
    this.hasPrev = true;
  }

  public step(
    nowMs: number,
    dt: number,
    x: number,
    z: number,
    region: RegionId,
    surface: SurfaceType,
    onNewBestLap: (lapMs: number) => void,
  ): RaceTelemetry {
    const onTrackSurface = region === 'circuit' && (surface === 'track' || surface === 'bridge');

    if (!this.active) {
      if (onTrackSurface) {
        this.active = true;
        this.lap = 0;
        this.nextGate = 0;
        this.currentLapMs = 0;
        this.currentSectorsMs = [null, null, null];
        this.currentSector = 1;
        this.offCircuitSec = 0;
      }
      this.prevX = x;
      this.prevZ = z;
      this.hasPrev = true;
      return this.snapshot(false);
    }

    if (region !== 'circuit') {
      this.offCircuitSec += dt;
      if (this.offCircuitSec >= 2.5) {
        this.resetSession(x, z);
        return this.snapshot(false);
      }
    } else {
      this.offCircuitSec = 0;
    }

    if (this.hasPrev) {
      const gate = CIRCUIT_GATES[this.nextGate];
      if (
        gate &&
        segmentsIntersect(this.prevX, this.prevZ, x, z, gate.ax, gate.az, gate.bx, gate.bz)
      ) {
        if (this.nextGate === 0) {
          if (this.lap > 0) {
            const completedLapMs = Math.max(1000, Math.round(nowMs - this.lapStartMs));
            const s3Ms = Math.max(100, Math.round(nowMs - this.sectorStartMs));
            this.currentSectorsMs[2] = s3Ms;
            this.lastLapMs = completedLapMs;
            this.lastSectorsMs = [...this.currentSectorsMs];
            for (let i = 0; i < 3; i++) {
              const sec = this.lastSectorsMs[i] ?? null;
              const bestSec = this.bestSectorsMs[i] ?? null;
              if (sec !== null && (bestSec === null || sec < bestSec)) {
                this.bestSectorsMs[i] = sec;
              }
            }
            if (this.bestLapMs === null || completedLapMs < this.bestLapMs) {
              this.bestLapMs = completedLapMs;
              onNewBestLap(completedLapMs);
            }
          }
          this.lap += 1;
          this.lapStartMs = nowMs;
          this.sectorStartMs = nowMs;
          this.currentSectorsMs = [null, null, null];
          this.currentSector = 1;
          this.nextGate = 1;
        } else {
          if (this.nextGate === SECTOR_1_GATE) {
            this.currentSectorsMs[0] = Math.max(100, Math.round(nowMs - this.sectorStartMs));
            this.sectorStartMs = nowMs;
            this.currentSector = 2;
          } else if (this.nextGate === SECTOR_2_GATE) {
            this.currentSectorsMs[1] = Math.max(100, Math.round(nowMs - this.sectorStartMs));
            this.sectorStartMs = nowMs;
            this.currentSector = 3;
          }
          this.nextGate = (this.nextGate + 1) % GATE_COUNT;
        }
      }
    }

    if (this.lap > 0) {
      this.currentLapMs = Math.max(0, Math.round(nowMs - this.lapStartMs));
    } else {
      this.currentLapMs = 0;
    }

    this.prevX = x;
    this.prevZ = z;
    this.hasPrev = true;

    const offTrack = region === 'circuit' && surface !== 'track' && surface !== 'bridge';
    return this.snapshot(offTrack);
  }

  public snapshot(offTrack: boolean): RaceTelemetry {
    return {
      active: this.active,
      lap: this.lap,
      currentLapMs: this.currentLapMs,
      lastLapMs: this.lastLapMs,
      bestLapMs: this.bestLapMs,
      lastSectorsMs: [...this.lastSectorsMs],
      bestSectorsMs: [...this.bestSectorsMs],
      currentSector: this.currentSector,
      offTrack,
    };
  }
}
