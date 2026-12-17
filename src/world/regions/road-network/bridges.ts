import * as THREE from 'three';
import type { CircleCollider, RoadSample, WallCollider } from '../../../types/world';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import type { BridgeFeatureSpec, TunnelFeatureSpec } from './splines';

function sampleAtU(samples: readonly RoadSample[], u: number): RoadSample {
  const clamped = Math.max(0, Math.min(1, u));
  const idxFloat = clamped * (samples.length - 1);
  const i0 = Math.floor(idxFloat);
  const i1 = Math.min(samples.length - 1, i0 + 1);
  const t = idxFloat - i0;
  const a = samples[i0] ?? samples[0];
  const b = samples[i1] ?? a;
  if (!a || !b) {
    return { x: 0, z: 0, y: 0, tx: 0, tz: 1, isBridge: true };
  }
  const tx = a.tx + (b.tx - a.tx) * t;
  const tz = a.tz + (b.tz - a.tz) * t;
  const len = Math.hypot(tx, tz) || 1;
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    y: a.y + (b.y - a.y) * t,
    tx: tx / len,
    tz: tz / len,
    isBridge: a.isBridge && b.isBridge,
  };
}

function pushCylinderBetween(
  bucket: THREE.BufferGeometry[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  radius: number,
  radialSegments = 6,
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.05) return;
  const geo = new THREE.CylinderGeometry(radius, radius, len, radialSegments);
  const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5),
    quat,
    new THREE.Vector3(1, 1, 1),
  );
  geo.applyMatrix4(mat);
  bucket.push(geo);
}

function pushBox(
  bucket: THREE.BufferGeometry[],
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  yaw: number,
  pitch = 0,
): void {
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  const euler = new THREE.Euler(pitch, yaw, 0, 'YXZ');
  const quat = new THREE.Quaternion().setFromEuler(euler);
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(cx, cy, cz),
    quat,
    new THREE.Vector3(1, 1, 1),
  );
  geo.applyMatrix4(mat);
  bucket.push(geo);
}

/** Builds all hero bridge superstructures and mountain tunnel portals/bores. */
export function buildBridgesAndTunnels(
  scene: THREE.Scene,
  bridges: readonly BridgeFeatureSpec[],
  tunnels: readonly TunnelFeatureSpec[],
): { colliders: CircleCollider[]; wallColliders: WallCollider[] } {
  const group = new THREE.Group();
  group.name = 'BridgesAndTunnels';

  const colliders: CircleCollider[] = [];
  const wallColliders: WallCollider[] = [];

  const redSteelGeos: THREE.BufferGeometry[] = [];
  const lightSteelGeos: THREE.BufferGeometry[] = [];
  const stoneConcreteGeos: THREE.BufferGeometry[] = [];
  const woodWallGeos: THREE.BufferGeometry[] = [];
  const woodRoofGeos: THREE.BufferGeometry[] = [];
  const tunnelLinerGeos: THREE.BufferGeometry[] = [];
  const tunnelLightGeos: THREE.BufferGeometry[] = [];

  for (const bridge of bridges) {
    const { samples, halfWidth, style } = bridge;
    if (samples.length < 2) continue;

    if (style === 'suspension') {
      const towerUs = [0.28, 0.72] as const;
      const towerHeight = 28;
      const lateral = halfWidth + 1.1;

      // Twin red steel towers + concrete river piers
      for (const u of towerUs) {
        const s = sampleAtU(samples, u);
        const yaw = Math.atan2(s.tx, s.tz);
        const nx = -s.tz;
        const nz = s.tx;

        for (const side of [-1, 1] as const) {
          const px = s.x + nx * lateral * side;
          const pz = s.z + nz * lateral * side;
          // Concrete footing down into riverbed
          pushBox(stoneConcreteGeos, px, (s.y - 4) * 0.5, pz, 3.2, s.y + 4.8, 3.6, yaw);
          // Red tapered steel leg
          pushBox(
            redSteelGeos,
            px,
            s.y + towerHeight * 0.5 - 2,
            pz,
            1.5,
            towerHeight + 2,
            1.7,
            yaw,
          );
          colliders.push({ x: px, z: pz, radius: 1.5 });
        }

        // Crossbeams between legs
        for (const hOff of [towerHeight * 0.36, towerHeight * 0.68, towerHeight - 2.6]) {
          pushBox(redSteelGeos, s.x, s.y + hOff, s.z, lateral * 2 + 1.2, 1.4, 1.2, yaw);
        }
      }

      // Main catenary cables & vertical suspenders along both sides
      const cableSteps = 26;
      const getCableY = (u: number, baseDeckY: number): number => {
        const t1 = towerUs[0];
        const t2 = towerUs[1];
        const top1 = sampleAtU(samples, t1).y + towerHeight - 2.2;
        const top2 = sampleAtU(samples, t2).y + towerHeight - 2.2;
        if (u <= t1) {
          const p = u / t1;
          return baseDeckY + (top1 - baseDeckY) * p ** 1.35;
        }
        if (u >= t2) {
          const p = (1 - u) / (1 - t2);
          return baseDeckY + (top2 - baseDeckY) * p ** 1.35;
        }
        const midU = (u - t1) / (t2 - t1);
        const topInterp = top1 + (top2 - top1) * midU;
        const sag = Math.sin(midU * Math.PI) * 14.5;
        return topInterp - sag;
      };

      for (const side of [-1, 1] as const) {
        for (let i = 0; i < cableSteps; i++) {
          const u0 = i / cableSteps;
          const u1 = (i + 1) / cableSteps;
          const s0 = sampleAtU(samples, u0);
          const s1 = sampleAtU(samples, u1);
          const x0 = s0.x + -s0.tz * lateral * side;
          const z0 = s0.z + s0.tx * lateral * side;
          const y0 = getCableY(u0, s0.y + 0.8);
          const x1 = s1.x + -s1.tz * lateral * side;
          const z1 = s1.z + s1.tx * lateral * side;
          const y1 = getCableY(u1, s1.y + 0.8);
          pushCylinderBetween(redSteelGeos, x0, y0, z0, x1, y1, z1, 0.28, 6);

          if (i > 0 && i % 2 === 0) {
            pushCylinderBetween(redSteelGeos, x0, s0.y + 0.4, z0, x0, y0, z0, 0.1, 5);
          }
        }
      }

      // Red truss deck girders & side railings
      for (let i = 0; i < samples.length - 1; i++) {
        const a = samples[i];
        const b = samples[i + 1];
        if (!a || !b) continue;
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const pitch = -Math.atan2(b.y - a.y, len);
        const yaw = Math.atan2(b.x - a.x, b.z - a.z);
        for (const side of [-1, 1] as const) {
          const mx = (a.x + b.x) * 0.5 + -(a.tz + b.tz) * 0.5 * (halfWidth + 0.45) * side;
          const mz = (a.z + b.z) * 0.5 + (a.tx + b.tx) * 0.5 * (halfWidth + 0.45) * side;
          pushBox(redSteelGeos, mx, (a.y + b.y) * 0.5 - 0.65, mz, 0.45, 1.4, len + 0.2, yaw, pitch);
        }
      }
    } else if (style === 'canyon-truss') {
      // Steel truss arch bridge spanning desert canyon
      const archLat = halfWidth + 0.75;
      const steps = 20;
      for (const side of [-1, 1] as const) {
        for (let i = 0; i < steps; i++) {
          const u0 = i / steps;
          const u1 = (i + 1) / steps;
          const s0 = sampleAtU(samples, u0);
          const s1 = sampleAtU(samples, u1);
          const arch0 = Math.sin(u0 * Math.PI) * 16.5;
          const arch1 = Math.sin(u1 * Math.PI) * 16.5;
          const x0 = s0.x + -s0.tz * archLat * side;
          const z0 = s0.z + s0.tx * archLat * side;
          const x1 = s1.x + -s1.tz * archLat * side;
          const z1 = s1.z + s1.tx * archLat * side;
          pushCylinderBetween(lightSteelGeos, x0, s0.y + arch0, z0, x1, s1.y + arch1, z1, 0.42, 6);
          if (i > 1 && i < steps - 1 && i % 2 === 0) {
            pushCylinderBetween(lightSteelGeos, x0, s0.y + 0.3, z0, x0, s0.y + arch0, z0, 0.18, 5);
          }
        }
      }
      // Overhead cross-braces between the two arch ribs
      for (const u of [0.25, 0.38, 0.5, 0.62, 0.75]) {
        const s = sampleAtU(samples, u);
        const archY = s.y + Math.sin(u * Math.PI) * 16.5;
        const yaw = Math.atan2(s.tx, s.tz);
        pushBox(lightSteelGeos, s.x, archY, s.z, archLat * 2 + 0.6, 0.55, 0.65, yaw);
      }
      // Canyon concrete abutments at ends
      for (const u of [0.02, 0.98]) {
        const s = sampleAtU(samples, u);
        const yaw = Math.atan2(s.tx, s.tz);
        pushBox(stoneConcreteGeos, s.x, s.y - 5.5, s.z, halfWidth * 2 + 3.2, 11.5, 7.5, yaw);
      }
    } else if (style === 'covered-wood') {
      // Traditional timber covered bridge with stone abutments and red pitched roof
      for (let i = 0; i < samples.length - 1; i++) {
        const a = samples[i];
        const b = samples[i + 1];
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const yaw = Math.atan2(dx, dz);
        const pitch = -Math.atan2(dy, len);
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        const mz = (a.z + b.z) * 0.5;

        const wallOffset = halfWidth + 0.35;
        for (const side of [-1, 1] as const) {
          const wx = mx + -(a.tz + b.tz) * 0.5 * wallOffset * side;
          const wz = mz + (a.tx + b.tx) * 0.5 * wallOffset * side;
          // Lower & upper timber wall leaving open scenic window band on even segments
          if (i % 3 === 1) {
            pushBox(woodWallGeos, wx, my + 0.95, wz, 0.38, 1.9, len + 0.1, yaw, pitch);
            pushBox(woodWallGeos, wx, my + 3.9, wz, 0.38, 0.85, len + 0.1, yaw, pitch);
          } else {
            pushBox(woodWallGeos, wx, my + 2.2, wz, 0.38, 4.3, len + 0.1, yaw, pitch);
          }
        }

        // Pitched red shingle roof (left & right slopes)
        const roofGeo = new THREE.ConeGeometry(halfWidth + 1.5, len + 0.4, 3);
        roofGeo.rotateX(Math.PI * 0.5);
        roofGeo.rotateZ(Math.PI / 6);
        const roofMat = new THREE.Matrix4().compose(
          new THREE.Vector3(mx, my + 5.15, mz),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')),
          new THREE.Vector3(1.25, 0.72, 1),
        );
        roofGeo.applyMatrix4(roofMat);
        woodRoofGeos.push(roofGeo);
      }

      // Stone abutments at both ends
      for (const u of [0.02, 0.98]) {
        const s = sampleAtU(samples, u);
        const yaw = Math.atan2(s.tx, s.tz);
        pushBox(stoneConcreteGeos, s.x, s.y - 2.4, s.z, halfWidth * 2 + 2.4, 5.2, 5.5, yaw);
      }
    } else if (style === 'city-arch') {
      // Concrete stone balustrade parapets + sculpted arch piers
      for (let i = 0; i < samples.length - 1; i++) {
        const a = samples[i];
        const b = samples[i + 1];
        if (!a || !b) continue;
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const yaw = Math.atan2(b.x - a.x, b.z - a.z);
        const pitch = -Math.atan2(b.y - a.y, len);
        for (const side of [-1, 1] as const) {
          const px = (a.x + b.x) * 0.5 + -(a.tz + b.tz) * 0.5 * (halfWidth + 0.45) * side;
          const pz = (a.z + b.z) * 0.5 + (a.tx + b.tx) * 0.5 * (halfWidth + 0.45) * side;
          pushBox(
            stoneConcreteGeos,
            px,
            (a.y + b.y) * 0.5 + 0.55,
            pz,
            0.48,
            1.15,
            len + 0.15,
            yaw,
            pitch,
          );
        }
      }
      for (const u of [0.22, 0.5, 0.78]) {
        const s = sampleAtU(samples, u);
        const yaw = Math.atan2(s.tx, s.tz);
        pushBox(
          stoneConcreteGeos,
          s.x,
          (s.y - 4) * 0.5,
          s.z,
          halfWidth * 2 + 1.6,
          s.y + 4.4,
          3.2,
          yaw,
        );
      }
    }
  }

  // --- MOUNTAIN TUNNEL PORTALS, BORE LINERS, INTERIOR LIGHTS & WALL COLLIDERS ---
  for (const tunnel of tunnels) {
    const { samples, halfWidth } = tunnel;
    if (samples.length < 2) continue;
    const wallOffset = halfWidth + 0.65;
    const boreHeight = 5.4;

    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const yaw = Math.atan2(dx, dz);
      const pitch = -Math.atan2(dy, len);
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const mz = (a.z + b.z) * 0.5;

      // Side walls + ceiling slab + wall colliders
      for (const side of [-1, 1] as const) {
        const ax = a.x + -a.tz * wallOffset * side;
        const az = a.z + a.tx * wallOffset * side;
        const bx = b.x + -b.tz * wallOffset * side;
        const bz = b.z + b.tx * wallOffset * side;
        wallColliders.push({
          ax,
          ay: a.y,
          az,
          bx,
          by: b.y,
          bz,
          halfThickness: 0.6,
          minYOffset: -1.5,
          maxYOffset: boreHeight,
        });

        const wx = (ax + bx) * 0.5;
        const wz = (az + bz) * 0.5;
        pushBox(
          tunnelLinerGeos,
          wx,
          my + boreHeight * 0.5,
          wz,
          0.9,
          boreHeight,
          len + 0.25,
          yaw,
          pitch,
        );
      }

      // Tunnel ceiling roof slab
      pushBox(
        tunnelLinerGeos,
        mx,
        my + boreHeight + 0.35,
        mz,
        wallOffset * 2 + 1.2,
        0.9,
        len + 0.25,
        yaw,
        pitch,
      );

      // Warm amber ceiling light strip every 3 segments
      if (i % 3 === 1) {
        pushBox(tunnelLightGeos, mx, my + boreHeight - 0.12, mz, 1.4, 0.18, 1.8, yaw, pitch);
      }
    }

    // Concrete stone portals at entry (index 0) and exit (last)
    const first = samples[0];
    const last = samples[samples.length - 1];
    const portals = [
      { s: first, outDir: -1 },
      { s: last, outDir: 1 },
    ];
    for (const { s, outDir } of portals) {
      if (!s) continue;
      const yaw = Math.atan2(s.tx, s.tz);
      const nx = -s.tz;
      const nz = s.tx;
      // Protrude portal apron 4m forward so hillside terrain never occludes the tunnel mouth
      const px = s.x + s.tx * outDir * 2.5;
      const pz = s.z + s.tz * outDir * 2.5;
      // Lintel header beam + flanking stone wing walls
      pushBox(
        stoneConcreteGeos,
        px,
        s.y + boreHeight + 1.2,
        pz,
        wallOffset * 2 + 5.4,
        2.4,
        3.2,
        yaw,
      );
      for (const side of [-1, 1] as const) {
        const wx = px + nx * (wallOffset + 1.35) * side;
        const wz = pz + nz * (wallOffset + 1.35) * side;
        pushBox(
          stoneConcreteGeos,
          wx,
          s.y + boreHeight * 0.55,
          wz,
          2.2,
          boreHeight + 2.4,
          5.2,
          yaw,
        );
        colliders.push({ x: wx, z: wz, radius: 1.6 });
      }
    }
  }

  const addMerged = (
    geos: THREE.BufferGeometry[],
    color: string,
    roughness: number,
    metalness: number,
    emissive?: string,
  ): void => {
    const merged = mergeAndDisposeGeometries(geos);
    if (!merged) return;
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      flatShading: true,
      ...(emissive ? { emissive, emissiveIntensity: 1.4 } : {}),
    });
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  addMerged(redSteelGeos, '#c74236', 0.55, 0.35);
  addMerged(lightSteelGeos, '#a5b0ba', 0.48, 0.45);
  addMerged(stoneConcreteGeos, '#b4afa5', 0.88, 0.04);
  addMerged(woodWallGeos, '#9a6338', 0.86, 0.04);
  addMerged(woodRoofGeos, '#b84d3e', 0.82, 0.05);
  addMerged(tunnelLinerGeos, '#353b42', 0.92, 0.04);
  addMerged(tunnelLightGeos, '#ffe0a3', 0.4, 0.0, '#ffb85c');

  scene.add(group);
  return { colliders, wallColliders };
}
