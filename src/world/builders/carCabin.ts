import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { CarModelId } from '../../types/world';

type V = THREE.Vector3;
const point = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
type Quad = [V, V, V, V];
const profiles = {
  'sport-coupe': {
    front: -0.88,
    rear: 1.48,
    sill: 0.88,
    half: 0.74,
    roof: 0.59,
    top: 1.34,
    a: -0.32,
    b: 0.397,
    c: 0.44,
  },
  'rally-hatch': {
    front: -0.9,
    rear: 1.68,
    sill: 0.91,
    half: 0.76,
    roof: 0.63,
    top: 1.4,
    a: -0.34,
    b: 0.414,
    c: 1.18,
  },
  'offroad-4x4': {
    front: -0.84,
    rear: 1.86,
    sill: 1.019,
    half: 0.839,
    roof: 0.76,
    top: 1.62,
    a: -0.54,
    b: 0.431,
    c: 1.72,
  },
  roadster: {
    front: -0.56,
    rear: 0.72,
    sill: 0.84,
    half: 0.754,
    roof: 0.666,
    top: 1.305,
    a: -0.29,
    b: 0,
    c: 0,
  },
};

// A pane fills an actual opening. Each outside ring shares its inner edge with
// the next ring so there is no solid bodywork or coplanar trim behind the glass.
class Panels {
  private readonly vertices = new Map<THREE.Material, number[]>();
  constructor(
    readonly trim: THREE.Material,
    readonly glass: THREE.Material,
  ) {}

  quad(mat: THREE.Material, a: V, b: V, c: V, d: V) {
    let v = this.vertices.get(mat);
    if (!v) {
      v = [];
      this.vertices.set(mat, v);
    }
    if (!a.equals(b)) for (const p of [a, b, c]) v.push(p.x, p.y, p.z);
    for (const p of [a, c, d]) v.push(p.x, p.y, p.z);
  }

  window([a, b, c, d]: Quad, frame: THREE.Material, side = false, rearInset = 0.05, crown = 0) {
    const at = (u: number, v: number) => {
      const p = a.clone().lerp(b, u).lerp(d.clone().lerp(c, u), v);
      p.y += crown * (1 - Math.abs(u * 2 - 1)) * (0.5 + 0.5 * v);
      return p;
    };
    function contour(f: number) {
      const l = (side ? 0.043 : rearInset) * f,
        r = 1 - rearInset * f;
      const lo = (side ? 0.02 : 0.041) * f,
        hi = 1 - (side ? 0.072 : 0.059) * f;
      const k = 0.037 * f,
        h = 0.064 * f;
      return [
        at(l + k, lo),
        at(0.5, lo),
        at(r - k, lo),
        at(r, lo + h),
        at(r, hi - h),
        at(r - k, hi),
        at(0.5, hi),
        at(l + k, hi),
        at(l, hi - h),
        at(l, lo + h),
      ];
    }
    const outer = contour(0),
      lip = contour(1),
      inner = contour(1.54);
    for (let i = 0; i < outer.length; i++) {
      const j = (i + 1) % outer.length;
      const a0 = outer[i],
        a1 = outer[j],
        b0 = lip[i],
        b1 = lip[j],
        c0 = inner[i],
        c1 = inner[j];
      if (!a0 || !a1 || !b0 || !b1 || !c0 || !c1) continue;
      this.quad(frame, a0, a1, b1, b0);
      this.quad(this.trim, b0, b1, c1, c0);
    }
    // Pair the chamfered corners without a center seam.
    for (let i = 0; i < 4; i++) {
      const j = (9 + i) % 10;
      const p = inner[j],
        q = inner[(j + 1) % 10],
        r = inner[6 - i],
        s = inner[7 - i];
      if (p && q && r && s) this.quad(this.glass, p, q, r, s);
    }
  }

  finish(parent: THREE.Group) {
    for (const [mat, positions] of this.vertices) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = mat !== this.glass;
      m.receiveShadow = mat !== this.glass;
      m.name = mat === this.glass ? 'Window glass' : 'Cabin frame';
      parent.add(m);
    }
  }
}

export function addCabin(
  body: THREE.Group,
  model: CarModelId,
  paint: THREE.MeshPhysicalMaterial,
  trim: THREE.MeshStandardMaterial,
  chrome: THREE.MeshStandardMaterial,
): { glass: THREE.MeshPhysicalMaterial } {
  const suv = model === 'offroad-4x4',
    open = model === 'roadster',
    coupe = model === 'sport-coupe';
  const { front, rear, sill, half, roof, top, a, b, c } = profiles[model];
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#33536b',
    transparent: true,
    opacity: open ? 0.2 : 0.305,
    depthWrite: false,
    side: THREE.DoubleSide,
    roughness: 0.095,
    metalness: 0.08,
    clearcoat: 0.88,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.52,
    flatShading: true,
  });
  glass.forceSinglePass = true;
  // At grazing angles the sky reflection is stronger than the cabin tint.
  glass.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      diffuseColor.a += .36 * pow(max(0.,1. - abs(dot(normal, normalize(vViewPosition)))), 3.);
      #include <opaque_fragment>
    `,
    );
  };
  const seal = trim.clone();
  seal.side = THREE.DoubleSide;
  const frame = paint.clone();
  frame.side = THREE.DoubleSide;
  if (open) frame.color.set('#c3ced1');
  const hardtop = suv ? frame.clone() : frame;
  if (suv) hardtop.color.set('#f2f5f8');
  const panels = new Panels(seal, glass);
  const edge = top - (coupe ? 0.03 : 0.02);
  const base = (side: number, z: number) => point(side * half, sill, z);
  const high = (side: number, z: number) => point(side * roof, edge, z);
  panels.window(
    [base(1, front), base(-1, front), high(-1, a), high(1, a)],
    frame,
    false,
    0.048,
    top - edge,
  );
  if (!open) {
    panels.window(
      [base(-1, rear), base(1, rear), high(1, c), high(-1, c)],
      hardtop,
      false,
      coupe ? 0.086 : 0.055,
      top - edge,
    );
    for (const s of [-1, 1]) {
      const pillar = b - (coupe ? 0.11 : 0);
      panels.window([base(s, front), base(s, b), high(s, pillar), high(s, a)], frame, true, 0.019);
      panels.window(
        [base(s, b), base(s, rear), high(s, c), high(s, pillar)],
        hardtop,
        true,
        coupe ? 0.173 : 0.067,
      );
      panels.quad(hardtop, point(0, top, a), point(0, top, c), high(s, c), high(s, a));
    }
  }
  panels.finish(body);

  const lens = new THREE.MeshPhysicalMaterial({
    color: '#bbdef0',
    metalness: 0.6,
    roughness: 0.13,
    clearcoat: 1,
    envMapIntensity: 1.85,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
  });
  function bevel(
    mat: THREE.Material,
    width: number,
    height: number,
    depth: number,
    radius: number,
    x: number,
    y: number,
    z: number,
    yaw = 0,
  ) {
    const part = new THREE.Mesh(new RoundedBoxGeometry(width, height, depth, 1, radius), mat);
    part.position.set(x, y, z);
    part.rotation.y = yaw;
    part.castShadow = mat !== lens;
    part.receiveShadow = mat !== lens;
    if (mat === lens) part.name = 'Mirror glass';
    body.add(part);
    return part;
  }
  function rod(mat: THREE.Material, start: V, end: V, r: number) {
    const axis = end.clone().sub(start);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, axis.length(), 7), mat);
    mesh.position.lerpVectors(start, end, 0.5);
    mesh.quaternion.setFromUnitVectors(point(0, 1, 0), axis.normalize());
    body.add(mesh);
  }
  for (const side of [-1, 1]) {
    const z = front + (open ? 0.114 : suv ? 0.177 : 0.309);
    const x = side * (suv ? 1.057 : 1.007);
    const y = sill + (suv ? 0.116 : 0.081);
    const angle = -side * 0.215;
    const h = suv ? 0.172 : 0.113;
    rod(
      trim,
      point(side * (half + 0.027), sill - 0.006, z - 0.058),
      point(x, y - 0.031, z),
      suv ? 0.034 : 0.022,
    );
    bevel(trim, 0.216, h, 0.127, 0.033, x, y, z, angle);
    if (!suv) bevel(paint, 0.218, h * 0.84, 0.119, 0.035, x, y + 0.012, z - 0.019, angle);
    bevel(
      lens,
      0.189,
      h - 0.021,
      0.012,
      0.005,
      x + Math.sin(angle) * 0.064,
      y,
      z + Math.cos(angle) * 0.064,
      angle,
    );
    // Black blades along the base of the windshield.
    const left = side < 0 ? -0.6 : 0.008;
    rod(
      trim,
      point(left, sill + 0.046, front + 0.013),
      point(left + 0.508, sill + 0.043, front + 0.015),
      0.009,
    );
    if (open) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.164, 0.031, 6, 12, Math.PI), chrome);
      hoop.position.set(side * 0.367, 1.02, 0.61);
      hoop.castShadow = true;
      body.add(hoop);
      for (const d of [-0.164, 0.164])
        rod(
          chrome,
          point(hoop.position.x + d, 0.831, 0.61),
          point(hoop.position.x + d, 1.024, 0.61),
          0.031,
        );
    }
  }
  rod(trim, point(0, top - 0.018, a), point(0, top - 0.093, a + 0.075), 0.012);
  bevel(trim, 0.219, 0.072, 0.036, 0.014, 0, top - 0.086, a + 0.079, -0.11);
  bevel(lens, 0.2, 0.058, 0.008, 0.004, 0, top - 0.086, a + 0.099, -0.11);
  return { glass };
}
