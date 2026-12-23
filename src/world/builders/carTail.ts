import * as THREE from 'three';
import type { CarModelId } from '../../types/world';
import { addMergedMesh } from '../shared/geometryMerge';

interface RearMaterials {
  trim: THREE.MeshStandardMaterial;
  brake: THREE.MeshStandardMaterial;
  reverse: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
}

type Profile = readonly (readonly [number, number])[];
const sides = [-1, 1];

/** The car faces -Z. Fascia profiles are drawn in the XY plane as seen from behind. */
export function addRearDetails(
  body: THREE.Group,
  model: CarModelId,
  mats: RearMaterials,
  paint: THREE.MeshPhysicalMaterial,
): void {
  const { trim, chrome, brake, reverse } = mats;
  const ruby = new THREE.MeshStandardMaterial({
    color: '#771526',
    roughness: 0.22,
    flatShading: true,
  });
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  function add(material: THREE.Material, part: THREE.BufferGeometry) {
    const parts = batches.get(material);
    if (parts) parts.push(part);
    else batches.set(material, [part]);
  }

  function extrusion(points: Profile, depth: number, side = 1) {
    const outline = new THREE.Shape(points.map(([u, v]) => new THREE.Vector2(u * side, v)));
    return new THREE.ExtrudeGeometry(outline, { depth, bevelEnabled: false });
  }

  function panel(mat: THREE.Material, z: number, depth: number, xy: Profile, side = 1) {
    add(mat, extrusion(xy, depth, side).translate(0, 0, z));
  }

  // Extrude the side profile of a blade or pylon across the car.
  function blade(mat: THREE.Material, x: number, width: number, zy: Profile) {
    const shape = extrusion(zy, width).rotateY(-Math.PI / 2);
    add(mat, shape.translate(x + width / 2, 0, 0));
  }

  function box(
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    pitch = 0,
  ) {
    add(mat, new THREE.BoxGeometry(w, h, d).rotateX(pitch).translate(x, y, z));
  }

  function round(mat: THREE.Material, x: number, y: number, z: number, profile: Profile) {
    const points = profile.map(([radius, depth]) => new THREE.Vector2(radius, depth));
    add(mat, new THREE.LatheGeometry(points, 14).rotateX(Math.PI / 2).translate(x, y, z));
  }

  function pipe(x: number, y: number, z: number, r: number) {
    // The lip curls back into a recessed, dark bore, visible in the chase camera.
    round(chrome, x, y, z, [
      [r * 0.91, -0.2],
      [r, -0.009],
      [r * 0.94, 0],
      [r * 0.78, 0],
    ]);
    round(trim, x, y, z, [
      [r * 0.78, 0],
      [r * 0.75, -0.04],
      [0, -0.04],
    ]);
  }

  function coupe() {
    // Low single deck spoiler with a stripe aligned to the roof and trunk lid.
    const lip: Profile = [
      [1.8, 0.931],
      [1.86, 0.961],
      [2.045, 0.99],
      [2.047, 0.951],
      [1.93, 0.932],
    ];
    blade(trim, 0, 0.35, lip);
    for (const s of sides) {
      blade(paint, s * 0.444, 0.538, lip);
      blade(paint, s * 0.645, 0.137, [
        [1.71, 0.85],
        [1.81, 0.945],
        [1.98, 0.971],
        [1.92, 0.842],
      ]);
      blade(paint, s * 0.17, 0.043, [
        [1.81, 0.852],
        [1.87, 0.952],
        [1.92, 0.95],
        [1.86, 0.848],
      ]);
    }
    panel(trim, 2.032, 0.036, [
      [-0.78, 0.58],
      [-0.809, 0.618],
      [-0.812, 0.747],
      [-0.766, 0.805],
      [-0.67, 0.823],
      [0.67, 0.823],
      [0.766, 0.805],
      [0.812, 0.747],
      [0.809, 0.618],
      [0.78, 0.58],
      [0.685, 0.569],
      [-0.685, 0.569],
    ]);
    for (const s of sides) {
      // Three bowed lenses in smoked bezels on each side.
      for (const x of [0.491, 0.6, 0.709]) {
        for (const lit of [false, true]) {
          const w = lit ? 0.025 : 0.047;
          const h = (lit ? 0.077 : 0.096) - (x - 0.49) * 0.061;
          panel(
            lit ? brake : ruby,
            lit ? 2.076 : 2.065,
            0.016,
            [
              [x - w, 0.694 - h],
              [x + w, 0.694 - h],
              [x + w + 0.016, 0.69],
              [x + w + 0.008, 0.694 + h],
              [x - w + 0.008, 0.694 + h],
              [x - w + 0.016, 0.69],
            ],
            s,
          );
        }
      }
      pipe(0.605 * s, 0.342, 2.136, 0.067);
      box(ruby, s * 0.608, 0.465, 2.046, 0.253, 0.018, 0.022);
      for (const dx of [0.263, 0.437]) box(trim, s * dx, 0.327, 2.025, 0.028, 0.13, 0.177);
    }
    panel(trim, 1.92, 0.163, [
      [-0.819, 0.301],
      [-0.73, 0.442],
      [0.73, 0.442],
      [0.819, 0.301],
      [0.736, 0.264],
      [0.489, 0.264],
      [0.411, 0.313],
      [-0.411, 0.313],
      [-0.489, 0.264],
      [-0.736, 0.264],
    ]);
    panel(reverse, 2.081, 0.012, [
      [-0.139, 0.389],
      [0.139, 0.389],
      [0.108, 0.349],
      [-0.108, 0.349],
    ]);
  }

  function hatch() {
    // Both planes join the swept supports, whose feet enter the painted roof shoulders.
    blade(paint, 0, 1.234, [
      [1.354, 1.49],
      [1.405, 1.531],
      [1.71, 1.544],
      [1.7, 1.493],
    ]);
    blade(paint, 0, 1.234, [
      [1.323, 1.346],
      [1.36, 1.38],
      [1.675, 1.394],
      [1.66, 1.352],
    ]);
    for (const s of sides) {
      blade(paint, s * 0.602, 0.084, [
        [1.076, 1.354],
        [1.368, 1.533],
        [1.708, 1.545],
        [1.683, 1.344],
        [1.285, 1.233],
      ]);
      blade(paint, s * 0.25, 0.022, [
        [1.426, 1.369],
        [1.489, 1.512],
        [1.591, 1.513],
        [1.537, 1.373],
      ]);
      panel(
        trim,
        1.907,
        0.038,
        [
          [0.527, 0.645],
          [0.561, 0.81],
          [0.604, 0.838],
          [0.778, 0.837],
          [0.825, 0.794],
          [0.817, 0.6],
          [0.571, 0.6],
        ],
        s,
      );
      panel(
        ruby,
        1.941,
        0.018,
        [
          [0.542, 0.65],
          [0.581, 0.803],
          [0.61, 0.821],
          [0.771, 0.818],
          [0.809, 0.781],
          [0.8, 0.616],
          [0.577, 0.616],
        ],
        s,
      );
      panel(
        brake,
        1.957,
        0.012,
        [
          [0.564, 0.67],
          [0.736, 0.67],
          [0.75, 0.685],
          [0.753, 0.789],
          [0.787, 0.766],
          [0.778, 0.657],
          [0.756, 0.636],
          [0.586, 0.636],
        ],
        s,
      );
      box(brake, s * 0.662, 0.749, 1.961, 0.099, 0.048, 0.016);
      box(reverse, s * 0.688, 0.609, 1.955, 0.155, 0.019, 0.021);
      box(trim, s * 0.247, 0.347, 1.946, 0.022, 0.151, 0.086);
    }
    panel(trim, 1.786, 0.177, [
      [-0.72, 0.278],
      [-0.598, 0.426],
      [0.598, 0.426],
      [0.72, 0.278],
      [0.635, 0.264],
      [-0.635, 0.264],
    ]);
    for (const x of [-0.529, -0.412]) pipe(x, 0.333, 2.01, 0.052);
  }

  function roadster() {
    panel(trim, 1.91, 0.139, [
      [-0.597, 0.291],
      [-0.473, 0.463],
      [0.473, 0.463],
      [0.597, 0.291],
      [0.307, 0.291],
      [0.27, 0.321],
      [-0.27, 0.321],
      [-0.307, 0.291],
    ]);
    blade(paint, 0, 1.408, [
      [1.862, 0.825],
      [2.027, 0.841],
      [2.065, 0.795],
      [1.991, 0.765],
    ]);
    for (const s of sides) {
      for (const z of [1.263, 1.319, 1.375, 1.431]) {
        box(trim, s * 0.394, 0.873 - 0.05 * (z - 1.26), z, 0.163, 0.012, 0.024, 0.095);
      }
      for (const offset of [0.515, 0.691]) {
        const x = s * offset;
        round(trim, x, 0.687, 2.02, [
          [0.083, -0.016],
          [0.079, 0.023],
          [0.064, 0.027],
        ]);
        round(brake, x, 0.687, 2.02, [
          [0.073, 0.02],
          [0.068, 0.039],
          [0.041, 0.041],
        ]);
        round(ruby, x, 0.687, 2.02, [
          [0.042, 0.041],
          [0, 0.047],
        ]);
      }
      panel(
        chrome,
        2.01,
        0.035,
        [
          [0.47, 0.533],
          [0.793, 0.54],
          [0.791, 0.51],
          [0.508, 0.497],
        ],
        s,
      );
      box(reverse, s * 0.56, 0.519, 2.044, 0.099, 0.021, 0.012);
      pipe(s * 0.413, 0.353, 2.104, 0.059);
    }
  }

  function offroad() {
    panel(trim, 1.763, 0.253, [
      [-0.969, 0.534],
      [0.969, 0.534],
      [0.97, 0.442],
      [0.856, 0.333],
      [0.389, 0.333],
      [0.306, 0.368],
      [-0.306, 0.368],
      [-0.389, 0.333],
      [-0.856, 0.333],
      [-0.97, 0.442],
    ]);
    panel(chrome, 1.993, 0.034, [
      [-0.313, 0.37],
      [0.313, 0.37],
      [0.273, 0.319],
      [-0.273, 0.319],
    ]);
    pipe(0.497, 0.314, 2.042, 0.048);
    // Split tailgate, vertical release handle and two exposed hinges beside the spare.
    box(trim, 0, 0.761, 1.881, 1.328, 0.448, 0.012);
    box(paint, 0, 0.762, 1.89, 1.301, 0.431, 0.023);
    box(trim, -0.535, 0.757, 1.923, 0.045, 0.256, 0.067);
    for (const y of [0.62, 0.925]) {
      box(paint, 0.54, y, 1.921, 0.234, 0.058, 0.059);
      box(paint, 0.642, y, 1.94, 0.034, 0.074, 0.053);
    }
    box(trim, 0, 1.29, 1.942, 0.067, 0.175, 0.055);
    box(trim, 0, 1.38, 1.943, 0.205, 0.064, 0.068);
    box(brake, 0, 1.38, 1.98, 0.18, 0.043, 0.02);
    for (const s of sides) {
      const x = s * 0.782;
      for (const [material, z, w, h] of [
        [trim, 1.862, 0.083, 0.181],
        [brake, 1.902, 0.067, 0.166],
        [ruby, 1.923, 0.041, 0.141],
      ] as const) {
        const bevel = 0.021;
        panel(material, z, material === trim ? 0.05 : 0.026, [
          [x - w, 0.766 - h + bevel],
          [x - w + bevel, 0.766 - h],
          [x + w - bevel, 0.766 - h],
          [x + w, 0.766 - h + bevel],
          [x + w, 0.766 + h - bevel],
          [x + w - bevel, 0.766 + h],
          [x - w + bevel, 0.766 + h],
          [x - w, 0.766 + h - bevel],
        ]);
      }
      box(reverse, x, 0.745, 1.949, 0.041, 0.104, 0.012);
    }
  }

  if (model === 'sport-coupe') coupe();
  else if (model === 'rally-hatch') hatch();
  else if (model === 'roadster') roadster();
  else offroad();
  for (const [material, geometry] of batches) {
    addMergedMesh(body, geometry, material, material === paint || material === trim);
  }
}
