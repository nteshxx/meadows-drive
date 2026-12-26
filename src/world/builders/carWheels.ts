import * as THREE from 'three';
import type { CarModelId } from '../../types/world';

const TAU = Math.PI * 2;
const SEGMENTS = 24;
const STEP = TAU / SEGMENTS;
type Point = readonly [number, number, number];

// X is the axle. The detailed face points toward +X before fitting the wheel to the car.
function radial(x: number, radius: number, angle: number): Point {
  return [x, radius * Math.cos(angle), radius * Math.sin(angle)];
}

function between(a: Point, b: Point, t: number): Point {
  return [a[0], a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
}

/** Small, flat facets with baked colors keep all rubber in one draw and all metal in another. */
class WheelSurface {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];
  private readonly color = new THREE.Color();

  face(tint: number, ...vertices: Point[]) {
    this.color.setHex(tint);
    const start = this.positions.length / 3;
    for (const v of vertices) {
      this.positions.push(...v);
      this.colors.push(this.color.r, this.color.g, this.color.b);
    }
    for (let i = 2; i < vertices.length; i++) this.indices.push(start, start + i - 1, start + i);
  }

  band(tint: number, x0: number, r0: number, x1: number, r1: number, n = SEGMENTS) {
    for (let i = 0; i < n; i++) {
      const a = (TAU * i) / n;
      const b = (TAU * (i + 1)) / n;
      this.face(tint, radial(x0, r0, a), radial(x0, r0, b), radial(x1, r1, b), radial(x1, r1, a));
    }
  }

  disc(tint: number, x: number, r: number, n: number, y = 0, z = 0, back = false) {
    const ring: Point[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i * TAU) / n;
      ring.push([x, y + r * Math.cos(a), z + r * Math.sin(a)]);
    }
    this.face(tint, ...(back ? ring.reverse() : ring));
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

function tireGeometry(r: number, bead: number, offroad: boolean) {
  const rubber = new WheelSurface();
  const crown = offroad ? r - 0.018 : r;
  const bulge = (bead + crown) / 2;
  const lip = crown - 0.024;
  rubber.band(0x222329, -0.123, bead, -0.139, bulge);
  rubber.band(0x323338, -0.139, bulge, -0.13, lip);
  rubber.band(0x25272c, -0.13, lip, -0.104, crown);
  rubber.band(0x25272c, 0.104, crown, 0.13, lip);
  rubber.band(0x323338, 0.13, lip, 0.139, bulge);
  rubber.band(0x222329, 0.139, bulge, 0.123, bead);

  if (offroad) {
    // Raised alternating shoulder blocks show in profile as well as on the tailgate spare.
    rubber.band(0x13161a, -0.104, crown, 0.104, crown);
    for (let i = 0; i < SEGMENTS; i++) {
      const a = i * STEP;
      const b = a + STEP * 0.79;
      const split = i % 2 ? 0.017 : -0.017;
      for (const side of [-1, 1]) {
        const [u, v] = side > 0 ? [a, b] : [b, a];
        const outer = 0.111 * side;
        const inner = split + side * 0.006;
        const p = radial(outer, r, u);
        const q = radial(outer, r, v);
        const s = radial(inner, r, u);
        const t = radial(inner, r, v);
        rubber.face(0x25272b, s, t, q, p);
        rubber.face(
          0x313237,
          p,
          q,
          radial(0.131 * side, lip - 0.017, v),
          radial(0.131 * side, lip - 0.017, u),
        );
        rubber.face(
          0x171a1d,
          s,
          p,
          radial(outer, crown - 0.013, u),
          radial(inner, crown - 0.013, u),
        );
        rubber.face(
          0x171a1d,
          q,
          t,
          radial(inner, crown - 0.013, v),
          radial(outer, crown - 0.013, v),
        );
      }
    }
  } else {
    // Cut the channels on each flat tread facet so there are no seams at the shoulders.
    rubber.band(0x101216, -0.006, r, 0.006, r);
    for (let i = 0; i < SEGMENTS; i++) {
      const a = i * STEP;
      const b = a + STEP;
      for (const side of [-1, 1]) {
        const outer = side * 0.104;
        const inner = side * 0.006;
        const [u, v] = side > 0 ? [a, b] : [b, a];
        const p = radial(inner, r, u);
        const q = radial(inner, r, v);
        const s = radial(outer, r, u);
        const t = radial(outer, r, v);
        if (i % 2) {
          rubber.face(0x202328, p, q, t, s);
          continue;
        }
        const cut = side > 0 ? 0.21 : 0.67;
        const p0 = between(p, q, cut);
        const p1 = between(p, q, cut + 0.12);
        const s0 = between(s, t, 0.88 - cut);
        const s1 = between(s, t, 1 - cut);
        rubber.face(0x202328, p, p0, s0, s);
        rubber.face(0x101216, p0, p1, s1, s0);
        rubber.face(0x202328, p1, q, t, s1);
      }
    }
  }
  return rubber.geometry();
}

/** A tapered spoke stands proud of the recessed barrel and sweeps up into the rim. */
function spoke(
  metal: WheelSurface,
  tint: number,
  angle: number,
  r0: number,
  r1: number,
  startWidth: number,
  endWidth: number,
  fork = 0,
) {
  const step = fork * 0.103;
  const tip = fork * 0.258;
  const a = angle + step - startWidth / r0;
  const b = angle + step + startWidth / r0;
  const c = angle + tip - endWidth / r1;
  const d = angle + tip + endWidth / r1;
  const inner = fork ? 0.109 : 0.097;
  const outer = r1 < 0.15 ? 0.11 : 0.124;
  const p = radial(inner, r0, a);
  const q = radial(outer, r1, c);
  const s = radial(outer, r1, d);
  const t = radial(inner, r0, b);
  metal.face(tint, p, q, s, t);
  metal.face(0x838f9b, q, p, radial(inner - 0.024, r0, a), radial(outer - 0.025, r1, c));
  metal.face(0x687482, t, s, radial(outer - 0.025, r1, d), radial(inner - 0.024, r0, b));
}

function alloyGeometry(model: CarModelId, bead: number) {
  const metal = new WheelSurface();
  const rally = model === 'rally-hatch';
  const suv = model === 'offroad-4x4';
  const roadster = model === 'roadster';
  const tint = rally ? 0xf7f8f9 : suv ? 0xbac1c6 : roadster ? 0xdce1e5 : 0xc4cdd6;
  const hub = rally ? 0.124 : suv ? 0.099 : 0.084;
  const well = bead - 0.025;
  metal.disc(0x23282d, -0.123, bead, SEGMENTS, 0, 0, true);
  metal.band(0x69727e, 0.123, bead, 0.137, bead - 0.01);
  metal.band(tint, 0.137, bead - 0.01, 0.132, well);
  metal.band(0x414851, 0.132, well, 0.048, well);
  metal.disc(0x171c23, 0.048, well, SEGMENTS);
  metal.disc(0x454d57, 0.052, well * 0.81, 16);

  const count = rally ? 12 : roadster ? 5 : 6;
  for (let i = 0; i < count; i++) {
    const a = (i * TAU) / count;
    if (model === 'sport-coupe') {
      spoke(metal, tint, a, 0.064, 0.132, 0.028, 0.028);
      for (const side of [-1, 1]) spoke(metal, tint, a, 0.127, well + 0.008, 0.013, 0.0098, side);
    } else {
      spoke(
        metal,
        tint,
        a,
        hub * 0.81,
        well + 0.008,
        rally ? 0.014 : 0.042,
        rally ? 0.012 : suv ? 0.032 : 0.028,
      );
    }
  }

  metal.band(tint, 0.077, hub, 0.112, hub, 12);
  metal.disc(tint, 0.112, hub, 12);
  metal.band(0x8e969d, 0.112, 0.048, 0.124, 0.041, 12);
  metal.disc(rally ? 0x343b44 : 0xcbd1d6, 0.124, 0.041, 12);
  const bolts = suv ? 6 : 5;
  for (let i = 0; i < bolts; i++) {
    const a = ((i + 0.5) * TAU) / bolts;
    metal.disc(0x424c59, 0.113, 0.012, 6, hub * 0.72 * Math.cos(a), hub * 0.72 * Math.sin(a));
  }
  return metal.geometry();
}

export function createWheelFactory(modelId: CarModelId) {
  const offroad = modelId === 'offroad-4x4';
  const radius = offroad ? 0.39 : 0.35;
  const bead = offroad ? 0.217 : modelId === 'sport-coupe' ? 0.263 : 0.25;
  const tire = tireGeometry(radius, bead, offroad);
  const rim = alloyGeometry(modelId, bead);
  const rubber = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.88,
    envMapIntensity: 0.36,
  });
  const alloy = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.29,
    metalness: modelId === 'rally-hatch' ? 0.24 : 0.66,
    envMapIntensity: 1.18,
  });
  return {
    createWheel(side: -1 | 1): THREE.Mesh {
      const wheel = new THREE.Mesh(tire, rubber);
      wheel.castShadow = false;
      const face = new THREE.Mesh(rim, alloy);
      if (side < 0) face.rotation.y = Math.PI;
      wheel.add(face);
      return wheel;
    },
  };
}
