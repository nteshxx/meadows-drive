import type { GantryFaceColumns, HighwayGantrySpec } from '../../shared/signageBuilder';
import { HIGHWAY_RING_SAMPLES } from '../../terrainMath';

const GANTRY_DISTANCE_FROM_TURN = 62;

function createApproachGantry(
  turnX: number,
  turnZ: number,
  travelDirZ: -1 | 1,
  columns: GantryFaceColumns,
  backColumns: GantryFaceColumns,
): HighwayGantrySpec {
  const n = HIGHWAY_RING_SAMPLES.length;
  let turnIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < n; i++) {
    const s = HIGHWAY_RING_SAMPLES[i];
    if (!s) continue;
    const dSq = (s.x - turnX) ** 2 + (s.z - turnZ) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      turnIdx = i;
    }
  }

  const turnSample = HIGHWAY_RING_SAMPLES[turnIdx];
  if (!turnSample) {
    return {
      x: turnX,
      z: turnZ - travelDirZ * GANTRY_DISTANCE_FROM_TURN,
      yaw: travelDirZ < 0 ? 0 : Math.PI,
      columns,
      backColumns,
    };
  }

  // Walk backwards from the turn along the incoming approach (-travelDirZ) by GANTRY_DISTANCE_FROM_TURN
  const approachStep = turnSample.tz * travelDirZ >= 0 ? -1 : 1;
  let walked = 0;
  let idx = turnIdx;
  let x = turnSample.x;
  let z = turnSample.z;
  let tx = turnSample.tx;
  let tz = turnSample.tz;

  for (let iter = 0; iter < n; iter++) {
    const curr = HIGHWAY_RING_SAMPLES[idx];
    const nextIdx = (idx + approachStep + n) % n;
    const next = HIGHWAY_RING_SAMPLES[nextIdx];
    if (!curr || !next) break;
    const segLen = Math.hypot(next.x - curr.x, next.z - curr.z);
    if (walked + segLen >= GANTRY_DISTANCE_FROM_TURN) {
      const t = segLen > 0 ? (GANTRY_DISTANCE_FROM_TURN - walked) / segLen : 0;
      x = curr.x + (next.x - curr.x) * t;
      z = curr.z + (next.z - curr.z) * t;
      tx = curr.tx + (next.tx - curr.tx) * t;
      tz = curr.tz + (next.tz - curr.tz) * t;
      break;
    }
    walked += segLen;
    idx = nextIdx;
  }

  // Orient tangent along the incoming driver's travel direction, then face the board opposite to it
  const alignSign = tz * travelDirZ >= 0 ? 1 : -1;
  const dirX = tx * alignSign;
  const dirZ = tz * alignSign;

  return {
    x,
    z,
    yaw: Math.atan2(-dirX, -dirZ),
    columns,
    backColumns,
  };
}

/** Double-sided advance 2-post overhead highway gantries placed 62m before the East and West interchange turns. */
export const HIGHWAY_GANTRY_SPECS: readonly HighwayGantrySpec[] = [
  // East Interchange — South side (front faces northbound into interchange; back faces southbound toward Coast, Desert & Delta)
  createApproachGantry(
    142,
    0,
    -1,
    {
      left: 'Sunny Meadows',
      center: 'Pine Forest & Alps',
      right: 'Lakeside Village',
    },
    {
      left: 'Dune Desert',
      center: 'Coastal Loop',
      right: 'Delta Village',
    },
  ),
  // East Interchange — North side (front faces southbound into interchange; back faces northbound toward Alps, Canyon & Pine Forest)
  createApproachGantry(
    142,
    0,
    1,
    {
      left: 'Lakeside Village',
      center: 'Dune Desert & Coast',
      right: 'Sunny Meadows',
    },
    {
      center: 'Frost Peak',
      right: 'Alps & Canyon Mesa',
    },
  ),
  // West Interchange — South side (front faces northbound into interchange; back faces southbound toward Delta, Coast & Desert)
  createApproachGantry(
    -142,
    0,
    -1,
    {
      left: 'Frost Peak',
      center: 'Pine & Canyon Mesa',
      right: 'Sunny Meadows',
    },
    {
      left: 'Delta Village',
      center: 'Coastal Loop',
      right: 'Dune Desert',
    },
  ),
  // West Interchange — North side (front faces southbound into interchange; back faces northbound toward Pine, Canyon & Alps)
  createApproachGantry(
    -142,
    0,
    1,
    {
      left: 'Sunny Meadows',
      center: 'Delta & Coastal Loop',
      right: 'Frost Peak',
    },
    {
      left: 'Canyon Mesa & Pine',
      center: 'Lakeside Village',
    },
  ),
];
