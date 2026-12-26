import type { RaceTelemetry, SurfaceType } from '../types/world';
import { CIRCUIT_HALF_WIDTH, CIRCUIT_LOOP_SAMPLES, CIRCUIT_START_LINE } from './terrainMath';

interface GateSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  y: number;
  tx: number;
  tz: number;
}

const GATE_COUNT = 12;
const SECTOR_1_GATE = 4;
const SECTOR_2_GATE = 8;
const GATE_Y_TOLERANCE = 2.6;
const CIRCUIT_CORRIDOR_RADIUS_SQ = (CIRCUIT_HALF_WIDTH + 22) ** 2;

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

  const gateHalfWidth = CIRCUIT_HALF_WIDTH + 3.5;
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
      y: s.y,
      tx: s.tx,
      tz: s.tz,
    });
  }
  return gates;
}

const CIRCUIT_GATES = buildCircuitGates();

function closestTrackSampleDistanceSq(
  x: number,
  y: number,
  z: number,
): { distSq: number; dy: number } {
  let bestDistSq = Infinity;
  let bestDy = Infinity;
  for (const s of CIRCUIT_LOOP_SAMPLES) {
    const dSq = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestDy = Math.abs(s.y - y);
    }
  }
  return { distSq: bestDistSq, dy: bestDy };
}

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

  public setBestLapForCar(bestLapMs: number | null, x: number, z: number): void {
    this.bestLapMs = bestLapMs;
    this.bestSectorsMs = [null, null, null];
    this.lastLapMs = null;
    this.lastSectorsMs = [null, null, null];
    this.resetSession(x, z);
  }

  public resetSession(x: number, z: number, clearLastLap = false): void {
    this.active = false;
    this.lap = 0;
    this.nextGate = 0;
    this.currentLapMs = 0;
    this.currentSectorsMs = [null, null, null];
    this.currentSector = 1;
    this.offCircuitSec = 0;
    if (clearLastLap) {
      this.lastLapMs = null;
      this.lastSectorsMs = [null, null, null];
    }
    this.prevX = x;
    this.prevZ = z;
    this.hasPrev = true;
  }

  public step(
    nowMs: number,
    dt: number,
    x: number,
    y: number,
    z: number,
    surface: SurfaceType,
    onNewBestLap: (lapMs: number) => void,
  ): RaceTelemetry {
    const trackProx = closestTrackSampleDistanceSq(x, y, z);
    const inCircuitCorridor = trackProx.distSq <= CIRCUIT_CORRIDOR_RADIUS_SQ && trackProx.dy < 5.5;
    const onCircuitSurface =
      (surface === 'track' || surface === 'bridge') &&
      trackProx.distSq <= (CIRCUIT_HALF_WIDTH + 4.5) ** 2 &&
      trackProx.dy < GATE_Y_TOLERANCE;

    if (!this.active) {
      if (onCircuitSurface) {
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

    if (!inCircuitCorridor) {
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
      const moveDot = gate ? (x - this.prevX) * gate.tx + (z - this.prevZ) * gate.tz : 0;
      if (
        gate &&
        moveDot > 0 &&
        Math.abs(y - gate.y) <= GATE_Y_TOLERANCE &&
        segmentsIntersect(this.prevX, this.prevZ, x, z, gate.ax, gate.az, gate.bx, gate.bz)
      ) {
        if (this.nextGate === 0) {
          if (this.lap > 0) {
            const completedLapMs = Math.max(1000, Math.round(nowMs - this.lapStartMs));
            const s3Ms = Math.max(100, Math.round(nowMs - this.sectorStartMs));
            this.currentSectorsMs[2] = s3Ms;
            const bestS3 = this.bestSectorsMs[2];
            if (bestS3 === null || s3Ms < bestS3) {
              this.bestSectorsMs[2] = s3Ms;
            }
            this.lastLapMs = completedLapMs;
            this.lastSectorsMs = [...this.currentSectorsMs];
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
            const s1Ms = Math.max(100, Math.round(nowMs - this.lapStartMs));
            this.currentSectorsMs[0] = s1Ms;
            const bestS1 = this.bestSectorsMs[0];
            if (bestS1 === null || s1Ms < bestS1) {
              this.bestSectorsMs[0] = s1Ms;
            }
            this.sectorStartMs = nowMs;
            this.currentSector = 2;
          } else if (this.nextGate === SECTOR_2_GATE) {
            const s2Ms = Math.max(100, Math.round(nowMs - this.sectorStartMs));
            this.currentSectorsMs[1] = s2Ms;
            const bestS2 = this.bestSectorsMs[1];
            if (bestS2 === null || s2Ms < bestS2) {
              this.bestSectorsMs[1] = s2Ms;
            }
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

    const offTrack = surface !== 'track' && !(surface === 'bridge' && onCircuitSurface);
    return this.snapshot(offTrack);
  }

  public snapshot(offTrack: boolean): RaceTelemetry {
    return {
      active: this.active,
      lap: this.lap,
      currentLapMs: this.currentLapMs,
      lastLapMs: this.lastLapMs,
      bestLapMs: this.bestLapMs,
      currentSectorsMs: [...this.currentSectorsMs],
      lastSectorsMs: [...this.lastSectorsMs],
      bestSectorsMs: [...this.bestSectorsMs],
      currentSector: this.currentSector,
      offTrack,
    };
  }
}
