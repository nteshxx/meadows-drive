import * as THREE from 'three';
import type { CarModelId } from '../../types/world';
import { batchCarParts } from './batchCarParts';
import { addCabin } from './carCabin';
import { addFrontFascia } from './carFascia';
import { addInterior } from './carInterior';
import { addRearDetails } from './carTail';
import { createWheelFactory } from './carWheels';

export interface CarModelInfo {
  id: CarModelId;
  name: string;
  tagline: string;
  swatch: string;
}

export const CAR_MODELS: readonly CarModelInfo[] = [
  {
    id: 'sport-coupe',
    name: 'Apex GT',
    tagline: 'Sport Coupe · Aero downforce above 90 km/h',
    swatch: '#e5563c',
  },
  {
    id: 'rally-hatch',
    name: 'Alpine RS',
    tagline: 'Rally Hatch · Anti-lag keeps drift momentum',
    swatch: '#2969d1',
  },
  {
    id: 'roadster',
    name: 'Coastline Spider',
    tagline: 'Roadster · Feather-light open-top agility',
    swatch: '#2ca89b',
  },
  {
    id: 'offroad-4x4',
    name: 'Meadows Bronco',
    tagline: 'Off-Road 4x4 · Low-range crawl on any surface',
    swatch: '#e8a838',
  },
];

export interface CarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontLeftPivot: THREE.Group;
  frontRightPivot: THREE.Group;
  /** Front left, front right, rear left, rear right. Rear mounts are in car space. */
  wheels: [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh];
  steerDriver: (angle: number) => void;
  setCockpitView: (enabled: boolean) => void;
  setDashboardSpeed: (speedRatio: number, nightStrength: number) => void;
  setHeadlights: (strength: number, steerAngle: number) => void;
  setContactShadow: (opacity: number) => void;
  cockpitEyeY: number;
  contactShadow: THREE.Mesh;
  brakeMaterial: THREE.MeshStandardMaterial;
  reverseMaterial: THREE.MeshStandardMaterial;
}

const HEADLAMP_SPECS: Record<CarModelId, { x: number; y: number; z: number }> = {
  'sport-coupe': { x: 0.654, y: 0.586, z: -2.12 },
  'rally-hatch': { x: 0.659, y: 0.668, z: -2.01 },
  roadster: { x: 0.607, y: 0.589, z: -2.06 },
  'offroad-4x4': { x: 0.674, y: 0.768, z: -2.05 },
};

interface SharedCarMaterials {
  trim: THREE.MeshStandardMaterial;
  headlight: THREE.MeshStandardMaterial;
  brake: THREE.MeshStandardMaterial;
  reverse: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
}

type Vec3 = readonly [number, number, number];

interface LoftStation {
  z: number;
  /** Half cross-section from bottom-center (x=0) up around the right side (+x) to top-center (x=0). */
  half: readonly [number, number][];
}

function createPaintMaterial(
  color: string,
  roughness = 0.24,
  metalness = 0.22,
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness,
    clearcoat: 0.9,
    clearcoatRoughness: 0.14,
    flatShading: true,
    envMapIntensity: 0.95,
  });
}

function createSharedMaterials(): SharedCarMaterials {
  return {
    trim: new THREE.MeshStandardMaterial({
      color: '#20242b',
      roughness: 0.72,
      metalness: 0.12,
      flatShading: true,
      envMapIntensity: 0.45,
    }),
    headlight: new THREE.MeshStandardMaterial({
      color: '#fff7d6',
      emissive: '#ffe999',
      emissiveIntensity: 0.85,
      roughness: 0.15,
    }),
    brake: new THREE.MeshStandardMaterial({
      color: '#b82525',
      emissive: '#ff2b2b',
      emissiveIntensity: 0.35,
      roughness: 0.25,
    }),
    reverse: new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      emissive: '#ffffff',
      emissiveIntensity: 0.1,
      roughness: 0.2,
    }),
    chrome: new THREE.MeshStandardMaterial({
      color: '#d4dce4',
      roughness: 0.22,
      metalness: 0.82,
      flatShading: true,
      envMapIntensity: 1.25,
    }),
  };
}

/** Builds a symmetric, flat-shaded 3D lofted body shell across Z cross-section stations. */
function createLoftedMesh(
  stations: readonly LoftStation[],
  material: THREE.Material,
  cockpit?: readonly [number, number],
): THREE.Mesh {
  const rings: Vec3[][] = stations.map((st) => {
    const pts: Vec3[] = [];
    for (const [x, y] of st.half) {
      pts.push([x, y, st.z]);
    }
    for (let i = st.half.length - 2; i >= 1; i--) {
      const p = st.half[i];
      if (p) pts.push([-p[0], p[1], st.z]);
    }
    return pts;
  });

  const ringLen = rings[0]?.length ?? 0;
  const positions: number[] = [];
  const pushTri = (a: Vec3, b: Vec3, c: Vec3): void => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  for (let s = 0; s < rings.length - 1; s++) {
    const r0 = rings[s];
    const r1 = rings[s + 1];
    if (!r0 || !r1) continue;
    for (let i = 0; i < ringLen; i++) {
      const next = (i + 1) % ringLen;
      const a0 = r0[i];
      const a1 = r0[next];
      const b0 = r1[i];
      const b1 = r1[next];
      if (!a0 || !a1 || !b0 || !b1) continue;
      // Leave the center of the beltline open for the cockpit. Cut the last
      // span exactly at the lower edge of the rear window, preserving the deck.
      if (
        cockpit &&
        a0[2] >= cockpit[0] &&
        a0[2] < cockpit[1] &&
        (i === ringLen / 2 - 1 || i === ringLen / 2)
      ) {
        if (b0[2] <= cockpit[1]) continue;
        const t = (cockpit[1] - a0[2]) / (b0[2] - a0[2]);
        const edge = (a: Vec3, b: Vec3): Vec3 => [
          a[0] + (b[0] - a[0]) * t,
          a[1] + (b[1] - a[1]) * t,
          cockpit[1],
        ];
        const e0 = edge(a0, b0),
          e1 = edge(a1, b1);
        pushTri(e0, e1, b0);
        pushTri(e1, b1, b0);
        continue;
      }
      pushTri(a0, a1, b0);
      pushTri(a1, b1, b0);
    }
  }

  const capRing = (ring: Vec3[], reverse: boolean): void => {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const p of ring) {
      cx += p[0];
      cy += p[1];
      cz += p[2];
    }
    const center: Vec3 = [cx / ring.length, cy / ring.length, cz / ring.length];
    for (let i = 0; i < ring.length; i++) {
      const p0 = ring[i];
      const p1 = ring[(i + 1) % ring.length];
      if (!p0 || !p1) continue;
      if (reverse) pushTri(center, p0, p1);
      else pushTri(center, p1, p0);
    }
  };

  const firstRing = rings[0];
  const lastRing = rings[rings.length - 1];
  if (firstRing) capRing(firstRing, false);
  if (lastRing) capRing(lastRing, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'Body shell';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/** Builds a flush surface quad strictly oriented along outwardHint and offset outward to prevent clipping. */
function addOrientedQuad(
  parent: THREE.Object3D,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  d: Vec3,
  outwardHint: Vec3,
  mat: THREE.Material,
  offset = 0.008,
  mirrorX = false,
): void {
  const emit = (p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, hint: Vec3): void => {
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vy = p2[1] - p0[1];
    const vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;

    const flip = nx * hint[0] + ny * hint[1] + nz * hint[2] < 0;
    if (flip) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const len = Math.hypot(nx, ny, nz) || 1;
    const ox = (nx / len) * offset;
    const oy = (ny / len) * offset;
    const oz = (nz / len) * offset;

    const applyOffset = (p: Vec3): Vec3 => [
      p[0] === 0 && mirrorX ? 0 : p[0] + ox,
      p[1] + oy,
      p[2] + oz,
    ];
    const q0 = applyOffset(p0);
    const q1 = applyOffset(p1);
    const q2 = applyOffset(p2);
    const q3 = applyOffset(p3);

    const positions = flip
      ? [
          q0[0],
          q0[1],
          q0[2],
          q3[0],
          q3[1],
          q3[2],
          q2[0],
          q2[1],
          q2[2],
          q0[0],
          q0[1],
          q0[2],
          q2[0],
          q2[1],
          q2[2],
          q1[0],
          q1[1],
          q1[2],
        ]
      : [
          q0[0],
          q0[1],
          q0[2],
          q1[0],
          q1[1],
          q1[2],
          q2[0],
          q2[1],
          q2[2],
          q0[0],
          q0[1],
          q0[2],
          q2[0],
          q2[1],
          q2[2],
          q3[0],
          q3[1],
          q3[2],
        ];

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    parent.add(mesh);
  };

  emit(a, b, c, d, outwardHint);
  if (mirrorX) {
    emit(
      [-a[0], a[1], a[2]],
      [-b[0], b[1], b[2]],
      [-c[0], c[1], c[2]],
      [-d[0], d[1], d[2]],
      [-outwardHint[0], outwardHint[1], outwardHint[2]],
    );
  }
}

/** Adds a symmetric center stripe ribbon flush across crowned stations. */
function addCenterStripe(
  parent: THREE.Object3D,
  halfWidth: number,
  segments: readonly { z: number; yCenter: number; ySide: number }[],
  outwardHint: Vec3,
  mat: THREE.Material,
  offset = 0.006,
): void {
  for (let i = 0; i < segments.length - 1; i++) {
    const s0 = segments[i];
    const s1 = segments[i + 1];
    if (!s0 || !s1) continue;
    addOrientedQuad(
      parent,
      [0, s0.yCenter, s0.z],
      [halfWidth, s0.ySide, s0.z],
      [halfWidth, s1.ySide, s1.z],
      [0, s1.yCenter, s1.z],
      outwardHint,
      mat,
      offset,
      true,
    );
  }
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  castShadow = false,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** Project the panel gaps, handle pockets and scoops onto the actual tapered doors. */
function addDoors(
  body: THREE.Group,
  model: CarModelId,
  mats: SharedCarMaterials,
  paint: THREE.MeshPhysicalMaterial,
) {
  const suv = model === 'offroad-4x4',
    open = model === 'roadster',
    coupe = model === 'sport-coupe',
    rally = model === 'rally-hatch';
  const skin = body.children.filter((part) => part.name === 'Body shell');
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(-1, 0, 0));
  const point = (z: number, y: number, offset = 0.004): Vec3 => {
    ray.ray.origin.set(2, y, z);
    const surface = ray.intersectObjects(skin, false)[0];
    return [(surface?.point.x ?? 0.94) + offset, y, z];
  };
  const edge = mats.trim.clone();
  edge.color.copy(paint.color).multiplyScalar(0.18);
  const f = open ? -0.548 : suv ? -0.682 : -0.668;
  const b = open ? 0.48 : suv ? 0.432 : rally ? 0.416 : 0.397;
  const top = suv ? 0.953 : open ? 0.802 : coupe ? 0.845 : 0.878;
  const bottom = suv ? 0.604 : open ? 0.446 : 0.462;
  const hem = bottom - 0.062;
  const path = [
    [f, top],
    [f + 0.012, bottom],
    [f + 0.044, hem],
    [b - 0.091, hem],
    [b - 0.045, bottom],
    [b, top],
  ] as const;
  for (let i = 1; i < path.length; i++) {
    const start = path[i - 1],
      end = path[i];
    if (!start || !end) continue;
    const dz = end[0] - start[0],
      dy = end[1] - start[1],
      s = 0.0045 / Math.hypot(dz, dy);
    const band = (p: readonly [number, number], side: number) =>
      point(p[0] + side * s * dy, p[1] - side * s * dz, rally ? 0.017 : 0.005);
    addOrientedQuad(
      body,
      band(start, -1),
      band(start, 1),
      band(end, 1),
      band(end, -1),
      [1, 0, 0],
      edge,
      0,
      true,
    );
  }
  const hy = top - 0.086,
    hz = b - 0.192;
  const hx = point(hz, hy)[0];
  for (const side of [-1, 1]) {
    const cup = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), edge);
    cup.scale.set(0.012, 0.038, 0.082);
    cup.position.set(side * hx, hy, hz);
    body.add(cup);
    addBox(
      body,
      0.034,
      0.029,
      0.187,
      side * (hx + 0.018),
      hy + 0.009,
      hz,
      open ? mats.chrome : suv ? mats.trim : paint,
      false,
    );
  }
  if (!suv) {
    const z = open ? 0.673 : -0.787;
    const slope = open ? 0.076 : -0.067;
    const width = open ? 0.071 : 0.039;
    const p = (h: number, l: number, offset = 0.009) =>
      point(z + h * slope + l * width, 0.5 + h * 0.233, offset);
    addOrientedQuad(
      body,
      p(0, -0.72),
      p(0, 0.72),
      p(1, 1),
      p(1, -1),
      [1, 0, 0],
      mats.trim,
      0,
      true,
    );
    for (const h of [0.22, 0.48, 0.74]) {
      addOrientedQuad(
        body,
        p(h, -0.77, 0.012),
        p(h, 0.77, 0.012),
        p(h + 0.053, 0.77, 0.023),
        p(h + 0.053, -0.77, 0.023),
        [1, 0, 0],
        edge,
        0,
        true,
      );
    }
  }
}

/** Split the body at the fender polygon. A solid panel behind the arch would
 * hide half of the front rim whenever the driver turns the wheel. */
function openWheelWells(
  body: THREE.Group,
  wheelZ: number,
  centerY: number,
  radius: number,
  segments: number,
) {
  const cutouts: THREE.Plane[][] = [];
  for (const side of [-1, 1]) {
    for (const z of [-wheelZ, wheelZ]) {
      const planes = [
        new THREE.Plane(new THREE.Vector3(-side, 0, 0), 0.55),
        new THREE.Plane(new THREE.Vector3(0, 0, 1), -z - radius),
        new THREE.Plane(new THREE.Vector3(0, 0, -1), z - radius),
      ];
      for (let i = 0; i < segments; i++) {
        const a = (Math.PI * (i + 0.5)) / segments;
        const n = new THREE.Vector3(0, Math.sin(a), Math.cos(a));
        planes.push(
          new THREE.Plane(
            n,
            -n.z * z - n.y * centerY - radius * Math.cos(Math.PI / (segments * 2)),
          ),
        );
      }
      cutouts.push(planes);
    }
  }
  for (const part of body.children) {
    if (!(part instanceof THREE.Mesh) || part.name !== 'Body shell') continue;
    const attr = part.geometry.getAttribute('position');
    let polygons: THREE.Vector3[][] = [];
    for (let i = 0; i < attr.count; i += 3) {
      polygons.push([i, i + 1, i + 2].map((k) => new THREE.Vector3().fromBufferAttribute(attr, k)));
    }
    for (const planes of cutouts) {
      const kept: THREE.Vector3[][] = [];
      for (let polygon of polygons) {
        if (planes.some((plane) => polygon.every((v) => plane.distanceToPoint(v) >= 0))) {
          kept.push(polygon);
          continue;
        }
        // The part outside each plane is finished. Only the part inside
        // all the remaining half-spaces can still be cut away.
        for (const plane of planes) {
          const inside: THREE.Vector3[] = [],
            outside: THREE.Vector3[] = [];
          let prev = polygon.at(-1);
          if (!prev) break;
          for (const v of polygon) {
            const a = plane.distanceToPoint(prev),
              b = plane.distanceToPoint(v);
            if (a * b < 0) {
              const cross = prev.clone().lerp(v, a / (a - b));
              outside.push(cross);
              inside.push(cross);
            }
            if (b >= 0) outside.push(v);
            if (b <= 0) inside.push(v);
            prev = v;
          }
          if (outside.length >= 3) kept.push(outside);
          polygon = inside;
          if (polygon.length < 3) break;
        }
      }
      polygons = kept;
    }
    const points: THREE.Vector3[] = [];
    for (const [first, ...rest] of polygons) {
      if (!first) continue;
      for (let i = 1; i < rest.length; i++) {
        const a = rest[i - 1],
          b = rest[i];
        if (a && b) points.push(first, a, b);
      }
    }
    part.geometry.dispose();
    part.geometry = new THREE.BufferGeometry().setFromPoints(points);
    part.geometry.computeVertexNormals();
  }
}

/** Builds clean fender flares and dark recessed wheel-well liners sized below the fender crown. */
function addWheelWellsAndArches(
  bodyGroup: THREE.Group,
  archMat: THREE.Material,
  linerMat: THREE.Material,
  archX: number,
  wheelZ: number,
  innerR = 0.4,
  outerR = 0.45,
  depth = 0.14,
  centerY = 0.35,
): void {
  const shape = new THREE.Shape();
  const segs = 7;
  const startAng = 0;
  const endAng = Math.PI;
  openWheelWells(bodyGroup, wheelZ, centerY, innerR + 0.014, segs);
  for (let i = 0; i <= segs; i++) {
    const a = startAng + (endAng - startAng) * (i / segs);
    const px = Math.cos(a) * outerR;
    const py = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  for (let i = segs; i >= 0; i--) {
    const a = startAng + (endAng - startAng) * (i / segs);
    shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
  }
  shape.closePath();

  const archGeo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: 1,
    bevelThickness: 0.012,
    bevelSize: 0.009,
  });
  archGeo.translate(0, 0, -depth * 0.5);
  archGeo.rotateY(Math.PI / 2);
  archGeo.computeVertexNormals();

  const lining = linerMat.clone();
  lining.side = THREE.DoubleSide;
  const innerX = 0.548;
  const linerGeo = new THREE.CylinderGeometry(
    innerR + 0.008,
    innerR + 0.008,
    archX - innerX,
    segs,
    1,
    true,
    0,
    Math.PI,
  );
  linerGeo.rotateZ(Math.PI / 2);
  const backing = new THREE.CircleGeometry(innerR + 0.024, 20);
  backing.rotateY(Math.PI / 2);
  const vertices = backing.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) vertices.setY(i, Math.max(-0.1, vertices.getY(i)));

  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const arch = new THREE.Mesh(archGeo, archMat);
      arch.position.set(sx * archX, centerY, sz * wheelZ);
      arch.castShadow = false;
      arch.receiveShadow = true;
      bodyGroup.add(arch);

      const liner = new THREE.Mesh(linerGeo, lining);
      liner.position.set((sx * (archX + innerX)) / 2, centerY, sz * wheelZ);
      const well = new THREE.Mesh(backing, lining);
      well.position.set(sx * innerX, centerY, sz * wheelZ);
      bodyGroup.add(liner, well);
    }
  }
}

type WheelFactory = ReturnType<typeof createWheelFactory>;
function addWheelSet(
  root: THREE.Group,
  factory: WheelFactory,
  wheelY: number,
): {
  frontLeftPivot: THREE.Group;
  frontRightPivot: THREE.Group;
  wheels: CarRig['wheels'];
} {
  const track = wheelY > 0.36 ? 0.929 : 0.889;
  const frontLeftPivot = new THREE.Group();
  frontLeftPivot.position.set(-track, wheelY, -1.26);
  const flWheel = factory.createWheel(-1);
  frontLeftPivot.add(flWheel);
  root.add(frontLeftPivot);

  const frontRightPivot = new THREE.Group();
  frontRightPivot.position.set(track, wheelY, -1.26);
  const frWheel = factory.createWheel(1);
  frontRightPivot.add(frWheel);
  root.add(frontRightPivot);

  const rlWheel = factory.createWheel(-1);
  rlWheel.position.set(-track, wheelY, 1.26);
  root.add(rlWheel);

  const rrWheel = factory.createWheel(1);
  rrWheel.position.set(track, wheelY, 1.26);
  root.add(rrWheel);

  return {
    frontLeftPivot,
    frontRightPivot,
    wheels: [flWheel, frWheel, rlWheel, rrWheel],
  };
}

function buildSportCoupe(
  bodyGroup: THREE.Group,
  mats: SharedCarMaterials,
): THREE.MeshPhysicalMaterial {
  const paintMat = createPaintMaterial('#e5563c', 0.24, 0.24);
  const stripeMat = createPaintMaterial('#1e232a', 0.4, 0.14);

  // Sculpted 3D lofted coupe hull (fenders rise to cover wheel arches cleanly; muscular rear haunches)
  bodyGroup.add(
    createLoftedMesh(
      [
        {
          z: -2.06,
          half: [
            [0, 0.28],
            [0.64, 0.28],
            [0.8, 0.4],
            [0.78, 0.62],
            [0.56, 0.68],
            [0, 0.68],
          ],
        },
        {
          z: -1.68,
          half: [
            [0, 0.28],
            [0.72, 0.28],
            [0.84, 0.44],
            [0.92, 0.78],
            [0.68, 0.82],
            [0, 0.84],
          ],
        },
        {
          z: -1.26,
          half: [
            [0, 0.28],
            [0.74, 0.28],
            [0.88, 0.46],
            [0.94, 0.83],
            [0.72, 0.85],
            [0, 0.87],
          ],
        },
        {
          z: -0.88,
          half: [
            [0, 0.28],
            [0.74, 0.28],
            [0.86, 0.46],
            [0.92, 0.85],
            [0.74, 0.88],
            [0, 0.9],
          ],
        },
        {
          z: 0.56,
          half: [
            [0, 0.28],
            [0.76, 0.28],
            [0.92, 0.46],
            [0.96, 0.87],
            [0.76, 0.9],
            [0, 0.91],
          ],
        },
        {
          z: 1.26,
          half: [
            [0, 0.3],
            [0.76, 0.3],
            [0.92, 0.48],
            [0.98, 0.89],
            [0.76, 0.91],
            [0, 0.91],
          ],
        },
        {
          z: 1.66,
          half: [
            [0, 0.32],
            [0.74, 0.32],
            [0.88, 0.5],
            [0.94, 0.87],
            [0.72, 0.89],
            [0, 0.89],
          ],
        },
        {
          z: 2.04,
          half: [
            [0, 0.36],
            [0.7, 0.36],
            [0.86, 0.5],
            [0.84, 0.82],
            [0.64, 0.85],
            [0, 0.85],
          ],
        },
      ],
      paintMat,
      [-0.88, 1.48],
    ),
  );

  // Flush charcoal center racing stripe along hood, roof, deck & rear bumper
  addCenterStripe(
    bodyGroup,
    0.18,
    [
      { z: -2.05, yCenter: 0.68, ySide: 0.68 },
      { z: -1.68, yCenter: 0.84, ySide: 0.835 },
      { z: -0.92, yCenter: 0.9, ySide: 0.895 },
    ],
    [0, 1, -0.2],
    stripeMat,
  );
  addCenterStripe(
    bodyGroup,
    0.17,
    [
      { z: -0.32, yCenter: 1.34, ySide: 1.331 },
      { z: 0.44, yCenter: 1.34, ySide: 1.331 },
    ],
    [0, 1, 0],
    stripeMat,
  );
  addCenterStripe(
    bodyGroup,
    0.18,
    [
      { z: 1.48, yCenter: 0.9, ySide: 0.897 },
      { z: 2.02, yCenter: 0.85, ySide: 0.85 },
    ],
    [0, 1, 0.15],
    stripeMat,
  );
  // Rear lower bumper continuation stripe
  addOrientedQuad(
    bodyGroup,
    [-0.17, 0.46, 2.04],
    [0.17, 0.46, 2.04],
    [0.17, 0.58, 2.04],
    [-0.17, 0.58, 2.04],
    [0, 0, 1],
    stripeMat,
    0.008,
  );

  // Flush hood extractor vents following the exact hood slope
  addOrientedQuad(
    bodyGroup,
    [0.24, 0.818, -1.66],
    [0.44, 0.81, -1.66],
    [0.46, 0.855, -1.32],
    [0.24, 0.863, -1.32],
    [0, 1, -0.2],
    mats.trim,
    0.007,
    true,
  );

  for (const sx of [-1, 1]) {
    addBox(bodyGroup, 0.09, 0.075, 1.62, sx * 0.92, 0.31, -0.05, mats.trim);
  }

  // Wheel wells & low-profile arches sized strictly below fender crown
  addWheelWellsAndArches(bodyGroup, paintMat, mats.trim, 0.91, 1.26, 0.39, 0.44, 0.14, 0.35);

  return paintMat;
}

function buildRallyHatch(
  bodyGroup: THREE.Group,
  mats: SharedCarMaterials,
): THREE.MeshPhysicalMaterial {
  const paintMat = createPaintMaterial('#2969d1', 0.25, 0.2);
  const whiteLiveryMat = createPaintMaterial('#f1f5f9', 0.36, 0.08);
  const goldLiveryMat = createPaintMaterial('#e5b83b', 0.32, 0.24);

  // Muscular widebody rally hatch lower hull
  bodyGroup.add(
    createLoftedMesh(
      [
        {
          z: -1.94,
          half: [
            [0, 0.31],
            [0.68, 0.31],
            [0.82, 0.45],
            [0.8, 0.72],
            [0.62, 0.78],
            [0, 0.78],
          ],
        },
        {
          z: -1.58,
          half: [
            [0, 0.31],
            [0.74, 0.31],
            [0.86, 0.48],
            [0.94, 0.82],
            [0.72, 0.87],
            [0, 0.88],
          ],
        },
        {
          z: -0.9,
          half: [
            [0, 0.31],
            [0.76, 0.31],
            [0.92, 0.46],
            [0.94, 0.88],
            [0.76, 0.91],
            [0, 0.92],
          ],
        },
        {
          z: 0.78,
          half: [
            [0, 0.31],
            [0.76, 0.31],
            [0.92, 0.46],
            [0.95, 0.89],
            [0.76, 0.91],
            [0, 0.92],
          ],
        },
        {
          z: 1.56,
          half: [
            [0, 0.33],
            [0.74, 0.33],
            [0.88, 0.5],
            [0.93, 0.87],
            [0.74, 0.9],
            [0, 0.9],
          ],
        },
        {
          z: 1.92,
          half: [
            [0, 0.35],
            [0.7, 0.35],
            [0.84, 0.5],
            [0.82, 0.82],
            [0.66, 0.86],
            [0, 0.86],
          ],
        },
      ],
      paintMat,
      [-0.9, 1.68],
    ),
  );

  // Lay the white and gold rally chevrons over the door and rear haunch.
  const stripe = (material: THREE.Material, a: Vec3, b: Vec3, c: Vec3, d: Vec3) => {
    addOrientedQuad(bodyGroup, a, b, c, d, [1, 0, 0], material, 0.006, true);
  };
  stripe(
    whiteLiveryMat,
    [0.923, 0.463, -0.786],
    [0.929, 0.465, 0.506],
    [0.938, 0.59, 0.386],
    [0.927, 0.58, -0.786],
  );
  stripe(
    whiteLiveryMat,
    [0.929, 0.465, 0.506],
    [0.951, 0.82, 0.86],
    [0.948, 0.855, 0.644],
    [0.938, 0.59, 0.386],
  );
  stripe(
    whiteLiveryMat,
    [0.939, 0.58, 0.616],
    [0.92, 0.688, 1.53],
    [0.931, 0.868, 1.53],
    [0.951, 0.855, 0.644],
  );
  stripe(
    goldLiveryMat,
    [0.932, 0.58, -0.785],
    [0.939, 0.59, 0.045],
    [0.943, 0.642, 0.069],
    [0.937, 0.63, -0.785],
  );
  stripe(
    goldLiveryMat,
    [0.939, 0.59, 0.045],
    [0.944, 0.59, 0.119],
    [0.951, 0.731, 0.244],
    [0.947, 0.731, 0.171],
  );
  stripe(
    goldLiveryMat,
    [0.941, 0.59, 0.316],
    [0.944, 0.59, 0.397],
    [0.954, 0.859, 0.648],
    [0.953, 0.859, 0.57],
  );
  stripe(
    goldLiveryMat,
    [0.934, 0.459, -0.68],
    [0.936, 0.461, 0.509],
    [0.93, 0.401, 0.469],
    [0.873, 0.401, -0.589],
  );
  stripe(
    goldLiveryMat,
    [0.95, 0.721, 1.048],
    [0.932, 0.73, 1.514],
    [0.934, 0.787, 1.513],
    [0.951, 0.76, 1.141],
  );

  // Roof air scoop
  addBox(bodyGroup, 0.42, 0.085, 0.44, 0, 1.43, 0.1, paintMat);
  addBox(bodyGroup, 0.32, 0.055, 0.05, 0, 1.43, -0.1, mats.trim, false);

  // Wheel arches and mud flaps
  addWheelWellsAndArches(bodyGroup, paintMat, mats.trim, 0.91, 1.26, 0.386, 0.446, 0.18, 0.35);
  for (const sx of [-0.89, 0.89]) {
    addBox(bodyGroup, 0.26, 0.25, 0.045, sx, 0.25, 1.66, mats.trim);
    addBox(bodyGroup, 0.26, 0.21, 0.045, sx, 0.23, -0.84, mats.trim);
  }

  return paintMat;
}

function buildRoadster(
  bodyGroup: THREE.Group,
  mats: SharedCarMaterials,
): THREE.MeshPhysicalMaterial {
  const paintMat = createPaintMaterial('#2ca89b', 0.23, 0.24);
  // Sculpted front nose & hood loft
  bodyGroup.add(
    createLoftedMesh(
      [
        {
          z: -2.02,
          half: [
            [0, 0.28],
            [0.64, 0.28],
            [0.8, 0.4],
            [0.78, 0.6],
            [0.56, 0.66],
            [0, 0.66],
          ],
        },
        {
          z: -1.6,
          half: [
            [0, 0.28],
            [0.72, 0.28],
            [0.84, 0.46],
            [0.92, 0.76],
            [0.68, 0.8],
            [0, 0.81],
          ],
        },
        {
          z: -1.26,
          half: [
            [0, 0.28],
            [0.74, 0.28],
            [0.88, 0.46],
            [0.94, 0.81],
            [0.72, 0.83],
            [0, 0.84],
          ],
        },
        {
          z: -0.56,
          half: [
            [0, 0.28],
            [0.74, 0.28],
            [0.88, 0.44],
            [0.94, 0.81],
            [0.74, 0.84],
            [0, 0.85],
          ],
        },
      ],
      paintMat,
    ),
  );

  // Sculpted rear deck & muscular tail loft
  bodyGroup.add(
    createLoftedMesh(
      [
        {
          z: 0.72,
          half: [
            [0, 0.28],
            [0.76, 0.28],
            [0.92, 0.44],
            [0.95, 0.83],
            [0.76, 0.86],
            [0, 0.87],
          ],
        },
        {
          z: 1.26,
          half: [
            [0, 0.3],
            [0.76, 0.3],
            [0.92, 0.48],
            [0.96, 0.85],
            [0.76, 0.87],
            [0, 0.87],
          ],
        },
        {
          z: 1.66,
          half: [
            [0, 0.32],
            [0.74, 0.32],
            [0.86, 0.48],
            [0.92, 0.83],
            [0.7, 0.85],
            [0, 0.85],
          ],
        },
        {
          z: 2.02,
          half: [
            [0, 0.35],
            [0.68, 0.35],
            [0.84, 0.5],
            [0.82, 0.78],
            [0.62, 0.82],
            [0, 0.82],
          ],
        },
      ],
      paintMat,
    ),
  );

  // Continuous sculpted open-cockpit tub + side doors blending seamlessly between nose (-0.56) and rear deck (+0.72)
  bodyGroup.add(
    createLoftedMesh(
      [
        {
          z: -0.6,
          half: [
            [0, 0.28],
            [0.74, 0.28],
            [0.88, 0.44],
            [0.94, 0.81],
            [0.74, 0.84],
            [0.72, 0.44],
            [0, 0.44],
          ],
        },
        {
          z: 0.76,
          half: [
            [0, 0.28],
            [0.76, 0.28],
            [0.92, 0.44],
            [0.95, 0.83],
            [0.76, 0.86],
            [0.74, 0.44],
            [0, 0.44],
          ],
        },
      ],
      paintMat,
    ),
  );
  addBox(bodyGroup, 1.46, 0.04, 1.32, 0, 0.44, 0.08, mats.trim, false);
  addWheelWellsAndArches(bodyGroup, paintMat, mats.trim, 0.91, 1.26, 0.39, 0.44, 0.14, 0.35);

  return paintMat;
}

function buildOffroad4x4(
  bodyGroup: THREE.Group,
  mats: SharedCarMaterials,
  wheelFactory: WheelFactory,
): THREE.MeshPhysicalMaterial {
  const paintMat = createPaintMaterial('#e8a838', 0.28, 0.16);

  // Lifted rugged 4x4 lower body
  bodyGroup.add(
    createLoftedMesh(
      [
        {
          z: -1.94,
          half: [
            [0, 0.45],
            [0.82, 0.45],
            [0.9, 0.58],
            [0.88, 0.92],
            [0.76, 0.98],
            [0, 0.98],
          ],
        },
        {
          z: -0.84,
          half: [
            [0, 0.45],
            [0.82, 0.45],
            [0.92, 0.6],
            [0.94, 0.96],
            [0.84, 1.02],
            [0, 1.02],
          ],
        },
        {
          z: 0.84,
          half: [
            [0, 0.45],
            [0.82, 0.45],
            [0.92, 0.6],
            [0.94, 0.96],
            [0.84, 1.02],
            [0, 1.02],
          ],
        },
        {
          z: 1.88,
          half: [
            [0, 0.45],
            [0.8, 0.45],
            [0.9, 0.58],
            [0.88, 0.94],
            [0.78, 1.0],
            [0, 1.0],
          ],
        },
      ],
      paintMat,
      [-0.84, 1.86],
    ),
  );

  // Dark roof rack (side rails + crossbars)
  for (const sx of [-0.7, 0.7]) {
    addBox(bodyGroup, 0.075, 0.075, 2.02, sx, 1.65, 0.56, mats.trim);
    for (const z of [-0.32, 0.5, 1.38])
      addBox(bodyGroup, 0.09, 0.055, 0.103, sx, 1.612, z, mats.trim);
  }
  for (const rz of [-0.32, 0.5, 1.38]) {
    addBox(bodyGroup, 1.48, 0.05, 0.08, 0, 1.66, rz, mats.trim);
  }

  // Trail sights, fender flares, rock rails and handles
  addWheelWellsAndArches(bodyGroup, mats.trim, mats.trim, 0.94, 1.26, 0.44, 0.51, 0.2, 0.39);
  for (const sx of [-1, 1] as const) {
    addBox(bodyGroup, 0.055, 0.065, 0.12, sx * 0.78, 1.01, -1.78, mats.trim, false);
    addBox(bodyGroup, 0.16, 0.06, 1.48, sx * 0.98, 0.39, 0, mats.trim);
  }

  // Full-size 6-spoke alloy spare tire mounted on rear tailgate
  const spareWheel = wheelFactory.createWheel(-1);
  spareWheel.rotation.y = Math.PI / 2;
  spareWheel.scale.setScalar(0.95);
  spareWheel.position.set(0, 0.92, 2.03);
  bodyGroup.add(spareWheel);

  return paintMat;
}

/** Soft ambient occlusion under the chassis and tires, independent of the sun direction. */
function underbodyShadow(root: THREE.Group) {
  const ground = new THREE.PlaneGeometry(2.86, 5.05, 14, 18).rotateX(-Math.PI / 2);
  const v = ground.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(v.count * 4), 4);
  for (let i = 0; i < v.count; i++) {
    const x = Math.abs(v.getX(i)),
      z = Math.abs(v.getZ(i));
    const chassis = 1 - THREE.MathUtils.smoothstep((x / 1.43) ** 4 + (z / 2.52) ** 4, 0.04, 1);
    const tire =
      1 - THREE.MathUtils.smoothstep(((x - 0.89) / 0.34) ** 2 + ((z - 1.26) / 0.45) ** 2, 0, 1);
    colors.setXYZW(i, 0.007, 0.012, 0.024, 0.38 * chassis + 0.43 * tire);
  }
  ground.setAttribute('color', colors);
  const mesh = new THREE.Mesh(
    ground,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    }),
  );
  mesh.name = 'Contact shadow';
  mesh.position.y = 0.071;
  mesh.renderOrder = 1;
  root.add(mesh);
  return mesh;
}

/** Creates a stylized low-poly car facing -Z with steerable front wheels and reactive brake lights. */
export function createCar(scene: THREE.Scene, modelId: CarModelId = 'sport-coupe'): CarRig {
  const root = new THREE.Group();
  root.name = 'PlayerCar';

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const mats = createSharedMaterials();

  const wheelFactory = createWheelFactory(modelId);
  const tireRadius = modelId === 'offroad-4x4' ? 0.39 : 0.35;
  const builders = {
    'sport-coupe': buildSportCoupe,
    'rally-hatch': buildRallyHatch,
    roadster: buildRoadster,
    'offroad-4x4': buildOffroad4x4,
  };
  const paint = builders[modelId](bodyGroup, mats, wheelFactory);
  addDoors(bodyGroup, modelId, mats, paint);
  addFrontFascia(bodyGroup, modelId, mats, paint);
  addRearDetails(bodyGroup, modelId, mats, paint);
  const { glass } = addCabin(bodyGroup, modelId, paint, mats.trim, mats.chrome);
  const exteriorGlassOpacity = glass.opacity;
  const interior = addInterior(bodyGroup, modelId);
  const { frontLeftPivot, frontRightPivot, wheels } = addWheelSet(root, wheelFactory, tireRadius);
  batchCarParts(bodyGroup);

  const lampSpec = HEADLAMP_SPECS[modelId];
  const makeHeadlamp = (side: -1 | 1) => {
    const light = new THREE.SpotLight('#fff4d6', 0, 82, 0.33, 0.95, 1.18);
    light.castShadow = false;
    light.position.set(side * lampSpec.x, lampSpec.y, lampSpec.z);
    light.target.position.set(side * lampSpec.x * 0.68, -0.14, lampSpec.z - 28);
    bodyGroup.add(light, light.target);
    return light;
  };
  const leftBeam = makeHeadlamp(-1);
  const rightBeam = makeHeadlamp(1);
  const contactShadow = underbodyShadow(root);
  const contactShadowMat = contactShadow.material as THREE.MeshBasicMaterial;

  scene.add(root);

  return {
    root,
    bodyGroup,
    contactShadow,
    frontLeftPivot,
    frontRightPivot,
    wheels,
    steerDriver: interior.steer,
    setCockpitView(enabled: boolean) {
      interior.setCockpitView(enabled);
      glass.opacity = enabled ? 0.08 : exteriorGlassOpacity;
    },
    setDashboardSpeed(speedRatio: number, nightStrength: number) {
      interior.setSpeedRatio(speedRatio, nightStrength);
    },
    setHeadlights(strength: number, steerAngle: number) {
      const clamped = Math.max(0, Math.min(1, strength));
      const active = clamped > 0.01;
      const intensity = 128 * clamped;
      const steerOffsetX = -Math.sin(steerAngle * 0.22) * 28;
      leftBeam.intensity = intensity;
      rightBeam.intensity = intensity;
      if (active) {
        leftBeam.target.position.x = -lampSpec.x * 0.68 + steerOffsetX;
        rightBeam.target.position.x = lampSpec.x * 0.68 + steerOffsetX;
      }
      mats.headlight.emissiveIntensity = 0.85 + 1.55 * clamped;
    },
    setContactShadow(opacity: number) {
      const clamped = Math.max(0, Math.min(1, opacity));
      contactShadowMat.opacity = clamped;
    },
    cockpitEyeY: 1.095 + interior.rise,
    brakeMaterial: mats.brake,
    reverseMaterial: mats.reverse,
  };
}
