import * as THREE from 'three';
import type { CarModelId } from '../../types/world';

interface Materials {
  trim: THREE.MeshStandardMaterial;
  headlight: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
}

type Surface = THREE.MeshStandardMaterial | string;
type Outline = readonly (readonly [number, number])[];
type Course = [depth: number, width: number, height: number, material: Surface];
const SIDES = [-1, 1] as const;
const SHADOW = '#080c12';
const SMOKE = '#435062';
const GUNMETAL = '#343b45';

function across(half: Outline): Outline {
  return [
    ...half,
    ...half
      .slice()
      .reverse()
      .map(([x, y]) => [-x, y] as const),
  ];
}

function oval(x: number, y: number, r: number, n = 12): Outline {
  return Array.from({ length: n }, (_, i) => {
    const angle = (i * Math.PI * 2) / n;
    return [x + r * Math.cos(angle), y + r * Math.sin(angle)] as const;
  });
}

/** Profiles are drawn on the front loft cap. Positive depth projects towards -Z. */
class Fascia {
  private readonly tints = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    metalness: 0.16,
    roughness: 0.48,
  });
  private readonly batches = new Map<THREE.Material, { positions: number[]; colors: number[] }>();
  private readonly color = new THREE.Color();

  constructor(
    readonly nose: number,
    readonly mats: Materials,
    readonly paint: THREE.MeshPhysicalMaterial,
  ) {}

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, surface: Surface) {
    const material = typeof surface === 'string' ? this.tints : surface;
    let batch = this.batches.get(material);
    if (!batch) {
      batch = { positions: [], colors: [] };
      this.batches.set(material, batch);
    }
    batch.positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    if (typeof surface === 'string') {
      const { r, g, b: blue } = this.color.set(surface);
      batch.colors.push(r, g, blue, r, g, blue, r, g, blue);
    }
  }

  /** Connect successive contour scales, allowing a raised lip and a recessed inner surface. */
  profile(path: Outline, back: number, layers: Course[], face: Surface, side = 1) {
    const ring = path.map(([x, y]) => new THREE.Vector3(side * x, y, this.nose - back));
    const center = new THREE.Vector3();
    let area = 0;
    for (const [i, p] of ring.entries()) {
      const q = ring[(i + 1) % ring.length];
      if (q) area += p.x * q.y - q.x * p.y;
      center.add(p);
    }
    center.divideScalar(ring.length);
    if (area > 0) ring.reverse();
    let outer = ring;
    for (const [depth, sx, sy, material] of layers) {
      const inner = ring.map(
        (p) =>
          new THREE.Vector3(
            center.x + (p.x - center.x) * sx,
            center.y + (p.y - center.y) * sy,
            this.nose - depth,
          ),
      );
      for (const [i, a] of outer.entries()) {
        const j = (i + 1) % outer.length;
        const b = outer[j],
          c = inner[j],
          d = inner[i];
        if (b && c && d) {
          this.tri(a, b, c, material);
          this.tri(a, c, d, material);
        }
      }
      outer = inner;
    }
    const cap = (points: THREE.Vector3[], material: Surface) => {
      const first = points[0];
      for (let i = 2; i < points.length; i++) {
        const b = points[i - 1],
          c = points[i];
        if (first && b && c) this.tri(first, b, c, material);
      }
    };
    cap(outer, face);
    // Bumpers and chin splitters extend beyond the tapered corners of the hull.
    if (back < -0.05 && layers[0]) cap(ring.reverse(), layers[0][3]);
  }

  /** The two arms meet on the short diagonal of the concave chrome strip. */
  accent(path: [Outline[number], Outline[number], Outline[number], Outline[number]], side: number) {
    const [a, b, c, d] = path;
    this.profile([a, b, d], 0.037, [], this.mats.chrome, side);
    this.profile([b, c, d], 0.037, [], this.mats.chrome, side);
  }

  /** Wrap the Spider's lens around the sloping hood, from the bezel back to the fender. */
  sweptLens(side: number) {
    const point = (x: number, y: number, z: number) =>
      new THREE.Vector3(x * side, y, this.nose + z);
    const a = point(0.589, 0.644, -0.029);
    const b = point(0.71, 0.616, -0.029);
    const c = point(0.781, 0.703, 0.207);
    const d = point(0.726, 0.722, 0.207);
    const e = point(0.653, 0.692, 0.11);
    const panel = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3, color: Surface) => {
      if (side > 0) this.tri(p, r, q, color);
      else this.tri(p, q, r, color);
    };
    panel(a, b, e, SMOKE);
    panel(b, c, e, '#566577');
    panel(c, d, e, GUNMETAL);
    panel(b, point(0.791, 0.692, 0.207), c, this.mats.chrome);
  }

  inlet(path: Outline, side = 1) {
    this.profile(
      path,
      -0.006,
      [
        [0.052, 0.96, 0.91, this.paint],
        [0.012, 0.875, 0.73, this.mats.trim],
      ],
      SHADOW,
      side,
    );
  }

  housing(path: Outline, side: number) {
    this.profile(
      path,
      -0.005,
      [
        [0.034, 0.97, 0.92, this.mats.trim],
        [0.025, 0.9, 0.79, '#778390'],
      ],
      SMOKE,
      side,
    );
  }

  projector(x: number, y: number, r: number) {
    this.profile(
      oval(x, y, r),
      0.024,
      [
        [0.039, 0.92, 0.92, this.mats.trim],
        [0.046, 0.68, 0.68, this.mats.chrome],
        [0.052, 0.5, 0.5, SMOKE],
      ],
      this.mats.headlight,
    );
  }

  strip(x: number, y: number, width: number, height: number, depth: number, color: Surface) {
    const u = width / 2,
      v = height / 2;
    this.profile(
      [
        [x - u, y + v],
        [x + u, y + v],
        [x + u, y - v],
        [x - u, y - v],
      ],
      depth,
      [],
      color,
    );
  }

  splitter(width: number, y: number, depth: number) {
    this.profile(
      across([
        [width, y],
        [width - 0.013, y - 0.047],
        [width - 0.12, y - 0.058],
      ]),
      -0.18,
      [
        [0.025, 1, 1, this.mats.trim],
        [depth, 0.949, 0.89, GUNMETAL],
      ],
      this.mats.trim,
    );
  }

  finish(body: THREE.Group) {
    for (const [material, { positions, colors }] of this.batches) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      if (colors.length)
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = material !== this.mats.headlight;
      mesh.castShadow = material === this.paint || material === this.mats.trim;
      body.add(mesh);
    }
  }
}

function coupe(f: Fascia) {
  const { trim, chrome, headlight } = f.mats;
  f.inlet(
    across([
      [0.39, 0.666],
      [0.516, 0.536],
      [0.473, 0.469],
    ]),
  );
  for (let i = 0; i < 5; i++) f.strip(0, 0.511 + i * 0.026, 0.79 - i * 0.035, 0.009, 0.017, trim);
  f.inlet(
    across([
      [0.484, 0.376],
      [0.641, 0.278],
    ]),
  );
  f.strip(0, 0.422, 0.36, 0.105, 0.004, trim);
  f.strip(0, 0.672, 0.36, 0.017, 0.004, trim);
  f.splitter(0.835, 0.281, 0.112);
  for (const s of SIDES) {
    f.profile(
      [
        [0.547, 0.407],
        [0.79, 0.46],
        [0.8, 0.279],
        [0.633, 0.272],
      ],
      -0.135,
      [[0.003, 0.95, 0.95, f.paint]],
      f.paint,
      s,
    );
    f.profile(
      [
        [0.327, 0.637],
        [0.354, 0.637],
        [0.319, 0.49],
        [0.299, 0.49],
      ],
      0.026,
      [],
      GUNMETAL,
      s,
    );
    f.housing(
      [
        [0.43, 0.621],
        [0.684, 0.646],
        [0.767, 0.61],
        [0.749, 0.538],
        [0.526, 0.527],
      ],
      s,
    );
    f.projector(s * 0.654, 0.586, 0.049);
    for (let i = 0; i < 3; i++) {
      const x = 0.49 + i * 0.036;
      f.profile(
        [
          [x, 0.6],
          [x + 0.016, 0.601],
          [x + 0.054, 0.552],
          [x + 0.038, 0.552],
        ],
        0.036,
        [],
        headlight,
        s,
      );
    }
    f.inlet(
      [
        [0.531, 0.443],
        [0.758, 0.474],
        [0.735, 0.299],
        [0.55, 0.388],
      ],
      s,
    );
    f.profile(
      [
        [0.556, 0.435],
        [0.749, 0.457],
        [0.747, 0.43],
        [0.568, 0.411],
      ],
      0.01,
      [[0.057, 1, 1, trim]],
      chrome,
      s,
    );
  }
}

/** Follow the two hood slopes and split the white graphic along the fender crease. */
function rallyHood(f: Fascia, side: number) {
  const white = '#f1f5f9';
  type Row = [THREE.Vector3, THREE.Vector3];
  function row(z: number, inner: number, outer: number, lift = 0.005): Row {
    const front = z <= -1.58;
    const t = front ? (z + 1.94) / 0.36 : (z + 1.58) / 0.68;
    const crease = front ? 0.62 + 0.1 * t : 0.72 + 0.04 * t;
    const ridge = front ? 0.78 + 0.09 * t : 0.87 + 0.04 * t;
    const edge = front ? 0.8 + 0.14 * t : 0.94;
    const edgeY = front ? 0.72 + 0.1 * t : 0.82 + 0.06 * t;
    const point = (x: number) => {
      const drop =
        x < crease
          ? (x / crease - 1) * (front ? t : 1) * 0.01
          : ((x - crease) / (edge - crease)) * (ridge - edgeY);
      return new THREE.Vector3(side * x, ridge - drop + lift, z);
    };
    return [point(inner), point(outer)];
  }
  function band(material: Surface, ...rows: Row[]) {
    const skirt = (a: THREE.Vector3, b: THREE.Vector3) => {
      const p = a.clone().setY(a.y - 0.03),
        q = b.clone().setY(b.y - 0.03);
      f.tri(a, b, p, material);
      f.tri(b, q, p, material);
    };
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1],
        b = rows[i];
      if (!a || !b) continue;
      const left = side > 0 ? 0 : 1,
        right = side > 0 ? 1 : 0;
      const p = a[left],
        q = a[right],
        r = b[right],
        s = b[left];
      f.tri(p, s, q, material);
      f.tri(q, s, r, material);
      if (material === f.mats.trim) {
        skirt(s, p);
        skirt(q, r);
        if (i === 1) skirt(p, q);
        if (i === rows.length - 1) skirt(r, s);
      }
    }
  }
  f.profile(
    [
      [0.448, 0.71],
      [0.708, 0.744],
      [0.702, 0.754],
      [0.62, 0.782],
      [0.462, 0.782],
    ],
    0.002,
    [],
    white,
    side,
  );
  band(
    white,
    row(-1.94, 0.462, 0.62),
    row(-1.82, 0.5023, 0.6533, 0.009),
    row(-1.58, 0.583, 0.72),
    row(-0.94, 0.749, 0.758),
  );
  band(
    white,
    row(-1.94, 0.62, 0.702),
    row(-1.82, 0.6533, 0.7323, 0.009),
    row(-1.58, 0.72, 0.793),
    row(-0.94, 0.758, 0.768),
  );
  // The outboard air slot sits on the livery. A second, wider extractor sits inboard.
  band(
    f.mats.trim,
    row(-1.79, 0.547, 0.652, 0.013),
    row(-1.58, 0.616, 0.709, 0.016),
    row(-1.44, 0.664, 0.725, 0.021),
  );
  band(
    SHADOW,
    row(-1.76, 0.57, 0.647, 0.016),
    row(-1.58, 0.631, 0.697, 0.019),
    row(-1.46, 0.67, 0.709, 0.024),
  );
  band(
    f.mats.trim,
    row(-1.695, 0.386, 0.51, 0.008),
    row(-1.58, 0.41, 0.539, 0.015),
    row(-1.5, 0.43, 0.562, 0.019),
  );
  for (let i = 0; i < 3; i++) {
    const x = 0.412 + i * 0.013,
      z = -1.66 + i * 0.054,
      lift = 0.014 + i * 0.004;
    band(GUNMETAL, row(z, x, x + 0.098, lift), row(z + 0.016, x + 0.004, x + 0.102, lift));
  }
  band(
    f.mats.chrome,
    row(-1.862, 0.385, 0.41, 0.009),
    row(-1.84, 0.372, 0.423, 0.018),
    row(-1.82, 0.385, 0.41, 0.009),
  );
}

function rally(f: Fascia) {
  const { trim } = f.mats;
  f.profile(
    across([
      [0.449, 0.709],
      [0.394, 0.61],
    ]),
    -0.003,
    [[0.025, 0.985, 0.9, trim]],
    SHADOW,
  );
  f.strip(0, 0.657, 0.816, 0.014, 0.031, GUNMETAL);
  for (let i = -3; i <= 3; i++) f.strip(i * 0.099, 0.66, 0.009, 0.081, 0.029, trim);
  f.inlet(
    across([
      [0.38, 0.556],
      [0.433, 0.526],
      [0.513, 0.331],
    ]),
  );
  for (let i = -1; i <= 1; i++) f.strip(i * 0.251, 0.581, 0.23, 0.021, 0.006, SHADOW);
  f.splitter(0.862, 0.333, 0.079);
  for (const s of SIDES) {
    rallyHood(f, s);
    f.profile(
      [
        [0.542, 0.395],
        [0.803, 0.476],
        [0.843, 0.326],
        [0.616, 0.32],
      ],
      -0.132,
      [[0.003, 0.97, 0.96, f.paint]],
      f.paint,
      s,
    );
    f.inlet(
      [
        [0.502, 0.503],
        [0.772, 0.51],
        [0.733, 0.359],
        [0.587, 0.357],
      ],
      s,
    );
    f.housing(
      [
        [0.393, 0.609],
        [0.449, 0.711],
        [0.714, 0.748],
        [0.755, 0.716],
        [0.736, 0.603],
        [0.507, 0.58],
      ],
      s,
    );
    f.projector(s * 0.659, 0.668, 0.062);
    f.projector(s * 0.526, 0.658, 0.048);
    f.accent(
      [
        [0.41, 0.604],
        [0.505, 0.58],
        [0.735, 0.602],
        [0.506, 0.594],
      ],
      s,
    );
  }
}

function roadster(f: Fascia) {
  const { trim, chrome } = f.mats;
  f.inlet(
    across([
      [0.411, 0.488],
      [0.326, 0.35],
    ]),
  );
  f.profile(
    across([
      [0.325, 0.327],
      [0.46, 0.277],
    ]),
    0.009,
    [],
    trim,
  );
  f.splitter(0.807, 0.285, 0.071);
  for (const s of SIDES) {
    f.profile(
      [
        [0.485, 0.381],
        [0.797, 0.437],
        [0.788, 0.277],
        [0.445, 0.274],
      ],
      -0.115,
      [[0.003, 0.96, 0.96, f.paint]],
      f.paint,
      s,
    );
    f.inlet(
      [
        [0.469, 0.488],
        [0.689, 0.516],
        [0.751, 0.348],
        [0.523, 0.323],
        [0.411, 0.365],
      ],
      s,
    );
    f.profile(
      [
        [0.468, 0.477],
        [0.683, 0.5],
        [0.694, 0.477],
        [0.465, 0.452],
      ],
      0.01,
      [[0.056, 1, 1, trim]],
      chrome,
      s,
    );
    f.housing(
      [
        [0.408, 0.529],
        [0.589, 0.649],
        [0.717, 0.617],
        [0.691, 0.546],
      ],
      s,
    );
    f.sweptLens(s);
    f.projector(s * 0.607, 0.589, 0.05);
    f.accent(
      [
        [0.435, 0.534],
        [0.679, 0.557],
        [0.697, 0.605],
        [0.69, 0.546],
      ],
      s,
    );
  }
}

function offroad(f: Fascia) {
  const { trim, chrome, headlight } = f.mats;
  f.profile(
    across([
      [0.819, 0.935],
      [0.861, 0.89],
      [0.855, 0.638],
      [0.769, 0.589],
    ]),
    -0.009,
    [
      [0.052, 0.992, 0.96, trim],
      [0.066, 0.964, 0.9, chrome],
    ],
    GUNMETAL,
  );
  for (const y of [0.659, 0.701, 0.829, 0.871]) {
    for (let i = -3; i <= 3; i++) f.strip(i * 0.13, y, 0.114, 0.03, 0.069, SHADOW);
  }
  f.strip(0, 0.766, 1.29, 0.072, 0.071, trim);
  f.profile(
    across([
      [0.977, 0.562],
      [0.963, 0.426],
      [0.814, 0.357],
      [0.594, 0.333],
    ]),
    -0.16,
    [
      [0.076, 1, 1, trim],
      [0.145, 0.95, 0.85, GUNMETAL],
    ],
    trim,
  );
  f.strip(0, 0.448, 0.492, 0.094, 0.15, SHADOW);
  f.strip(0, 0.452, 0.178, 0.078, 0.152, GUNMETAL);
  f.profile(
    across([
      [0.604, 0.363],
      [0.555, 0.292],
      [0.416, 0.265],
    ]),
    -0.15,
    [[0.097, 0.96, 0.98, trim]],
    '#495664',
  );
  for (const s of SIDES) {
    f.profile(
      oval(s * 0.674, 0.768, 0.133, 16),
      0.065,
      [
        [0.08, 0.95, 0.95, trim],
        [0.088, 0.87, 0.87, chrome],
        [0.091, 0.78, 0.78, headlight],
        [0.083, 0.7, 0.7, trim],
      ],
      SMOKE,
    );
    f.strip(s * 0.627, 0.766, 0.323, 0.027, 0.094, headlight);
    f.strip(s * 0.395, 0.766, 0.096, 0.029, 0.086, '#f9a437');
    f.profile(
      [
        [0.582, 0.495],
        [0.885, 0.498],
        [0.868, 0.447],
        [0.589, 0.41],
      ],
      0.15,
      [],
      SHADOW,
      s,
    );
    f.strip(s * 0.399, 0.45, 0.131, 0.116, 0.15, SHADOW);
    f.strip(s * 0.399, 0.45, 0.073, 0.079, 0.153, GUNMETAL);
    f.strip(s * 0.399, 0.45, 0.025, 0.066, 0.156, chrome);
    for (const x of [0.115, 0.265, 0.415]) f.strip(s * x, 0.303, 0.041, 0.05, 0.1, GUNMETAL);
  }
}

export function addFrontFascia(
  body: THREE.Group,
  model: CarModelId,
  mats: Materials,
  paint: THREE.MeshPhysicalMaterial,
): void {
  const nose = model === 'sport-coupe' ? -2.06 : model === 'roadster' ? -2.02 : -1.94;
  const f = new Fascia(nose, mats, paint);
  if (model === 'sport-coupe') coupe(f);
  else if (model === 'rally-hatch') rally(f);
  else if (model === 'roadster') roadster(f);
  else offroad(f);
  f.finish(body);
}
