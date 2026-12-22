import * as THREE from 'three';
import type { CarModelId } from '../../types/world';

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
  wheels: THREE.Mesh[];
  brakeMaterial: THREE.MeshStandardMaterial;
  reverseMaterial: THREE.MeshStandardMaterial;
}

interface SharedCarMaterials {
  trim: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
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

function createPaintMaterial(color: string, roughness = 0.24, metalness = 0.22): THREE.MeshPhysicalMaterial {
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
    glass: new THREE.MeshPhysicalMaterial({
      color: '#182630',
      roughness: 0.08,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      flatShading: true,
      envMapIntensity: 1.5,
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
function createLoftedMesh(stations: readonly LoftStation[], material: THREE.Material): THREE.Mesh {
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
  mesh.castShadow = true;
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
          q0[0], q0[1], q0[2], q3[0], q3[1], q3[2], q2[0], q2[1], q2[2],
          q0[0], q0[1], q0[2], q2[0], q2[1], q2[2], q1[0], q1[1], q1[2],
        ]
      : [
          q0[0], q0[1], q0[2], q1[0], q1[1], q1[2], q2[0], q2[1], q2[2],
          q0[0], q0[1], q0[2], q2[0], q2[1], q2[2], q3[0], q3[1], q3[2],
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

function lerpQuad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, u: number, v: number): Vec3 {
  const iu = 1 - u;
  const iv = 1 - v;
  return [
    iu * iv * a[0] + u * iv * b[0] + u * v * c[0] + iu * v * d[0],
    iu * iv * a[1] + u * iv * b[1] + u * v * c[1] + iu * v * d[1],
    iu * iv * a[2] + u * iv * b[2] + u * v * c[2] + iu * v * d[2],
  ];
}

/** Places a dark trim frame and reflective flush glass panel inset cleanly inside a cabin face quad. */
function addFramedWindow(
  parent: THREE.Object3D,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  d: Vec3,
  outwardHint: Vec3,
  trimMat: THREE.Material,
  glassMat: THREE.Material,
  mirrorX = false,
  uInset = 0.045,
  vInset = 0.065,
): void {
  addOrientedQuad(
    parent,
    lerpQuad(a, b, c, d, uInset, vInset),
    lerpQuad(a, b, c, d, 1 - uInset, vInset),
    lerpQuad(a, b, c, d, 1 - uInset, 1 - vInset),
    lerpQuad(a, b, c, d, uInset, 1 - vInset),
    outwardHint,
    trimMat,
    0.006,
    mirrorX,
  );
  addOrientedQuad(
    parent,
    lerpQuad(a, b, c, d, uInset + 0.03, vInset + 0.045),
    lerpQuad(a, b, c, d, 1 - (uInset + 0.03), vInset + 0.045),
    lerpQuad(a, b, c, d, 1 - (uInset + 0.03), 1 - (vInset + 0.045)),
    lerpQuad(a, b, c, d, uInset + 0.03, 1 - (vInset + 0.045)),
    outwardHint,
    glassMat,
    0.011,
    mirrorX,
  );
}

/** Places a dark trim frame and reflective flush glass panel across a crowned (center-peaked) windshield/rear window. */
function addCrownedFramedWindow(
  parent: THREE.Object3D,
  botCenter: Vec3,
  botSide: Vec3,
  topSide: Vec3,
  topCenter: Vec3,
  outwardHint: Vec3,
  trimMat: THREE.Material,
  glassMat: THREE.Material,
  uOuterInset = 0.08,
  vInset = 0.07,
): void {
  const insetHalf = (uOut: number, vIn: number, mat: THREE.Material, offset: number): void => {
    addOrientedQuad(
      parent,
      lerpQuad(botCenter, botSide, topSide, topCenter, 0, vIn),
      lerpQuad(botCenter, botSide, topSide, topCenter, 1 - uOut, vIn),
      lerpQuad(botCenter, botSide, topSide, topCenter, 1 - uOut, 1 - vIn),
      lerpQuad(botCenter, botSide, topSide, topCenter, 0, 1 - vIn),
      outwardHint,
      mat,
      offset,
      true,
    );
  };
  insetHalf(uOuterInset, vInset, trimMat, 0.006);
  insetHalf(uOuterInset + 0.045, vInset + 0.045, glassMat, 0.011);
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
  castShadow = true,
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
  const startAng = 0.05;
  const endAng = Math.PI - 0.05;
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

  const archGeo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  archGeo.translate(0, 0, -depth * 0.5);
  archGeo.rotateY(Math.PI / 2);
  archGeo.computeVertexNormals();

  const linerGeo = new THREE.CylinderGeometry(innerR, innerR, 0.28, 10);
  linerGeo.rotateZ(Math.PI / 2);

  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const arch = new THREE.Mesh(archGeo, archMat);
      arch.position.set(sx * archX, centerY, sz * wheelZ);
      arch.castShadow = true;
      arch.receiveShadow = true;
      bodyGroup.add(arch);

      const liner = new THREE.Mesh(linerGeo, linerMat);
      liner.position.set(sx * (archX - 0.14), centerY, sz * wheelZ);
      bodyGroup.add(liner);
    }
  }
}

interface WheelFactory {
  createWheel: (side: -1 | 1) => THREE.Mesh;
}

function createWheelFactory(
  rimColor: string,
  spokeColor: string,
  spokeCount: number,
  tireRadius: number,
): WheelFactory {
  const tireMat = new THREE.MeshStandardMaterial({
    color: '#1b1f24',
    roughness: 0.88,
    flatShading: true,
    envMapIntensity: 0.35,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: rimColor,
    roughness: 0.24,
    metalness: 0.65,
    flatShading: true,
    envMapIntensity: 1.15,
  });
  const barrelMat = new THREE.MeshStandardMaterial({
    color: '#121519',
    roughness: 0.72,
    metalness: 0.2,
    flatShading: true,
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: spokeColor,
    roughness: 0.32,
    metalness: 0.6,
    flatShading: true,
  });

  const rimR = tireRadius * 0.64;
  const spokeMidR = rimR * 0.52;
  const spokeLen = rimR * 0.82;

  const tireShape = new THREE.Shape();
  tireShape.absarc(0, 0, tireRadius, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, rimR, 0, Math.PI * 2, true);
  tireShape.holes.push(hole);

  const tireGeo = new THREE.ExtrudeGeometry(tireShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.015,
    bevelSegments: 1,
    curveSegments: 12,
  });
  tireGeo.translate(0, 0, -0.12);
  tireGeo.rotateY(Math.PI / 2);
  tireGeo.computeVertexNormals();

  const barrelGeo = new THREE.CylinderGeometry(rimR, rimR, 0.22, 12);
  barrelGeo.rotateZ(Math.PI / 2);

  const rimLipGeo = new THREE.TorusGeometry(rimR * 0.98, 0.02, 5, 12);
  rimLipGeo.rotateY(Math.PI / 2);

  const hubGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.28, 8);
  hubGeo.rotateZ(Math.PI / 2);

  const spokeGeo = new THREE.BoxGeometry(0.028, spokeLen, 0.042);

  const createWheel = (side: -1 | 1): THREE.Mesh => {
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;

    tire.add(new THREE.Mesh(barrelGeo, barrelMat));

    const lip = new THREE.Mesh(rimLipGeo, rimMat);
    lip.position.x = side * 0.12;
    tire.add(lip);

    tire.add(new THREE.Mesh(hubGeo, hubMat));

    for (let i = 0; i < spokeCount; i++) {
      const ang = (i / spokeCount) * Math.PI * 2;
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.position.set(side * 0.122, Math.cos(ang) * spokeMidR, Math.sin(ang) * spokeMidR);
      spoke.rotation.x = ang;
      tire.add(spoke);
    }
    return tire;
  };

  return { createWheel };
}

/** Builds open multi-spoke alloy wheels with beveled tires, inner barrels, and radial spokes. */
function addWheelSet(
  root: THREE.Group,
  factory: WheelFactory,
  wheelY: number,
): {
  frontLeftPivot: THREE.Group;
  frontRightPivot: THREE.Group;
  wheels: THREE.Mesh[];
} {
  const frontLeftPivot = new THREE.Group();
  frontLeftPivot.position.set(-0.96, wheelY, -1.26);
  const flWheel = factory.createWheel(-1);
  frontLeftPivot.add(flWheel);
  root.add(frontLeftPivot);

  const frontRightPivot = new THREE.Group();
  frontRightPivot.position.set(0.96, wheelY, -1.26);
  const frWheel = factory.createWheel(1);
  frontRightPivot.add(frWheel);
  root.add(frontRightPivot);

  const rlWheel = factory.createWheel(-1);
  rlWheel.position.set(-0.96, wheelY, 1.26);
  root.add(rlWheel);

  const rrWheel = factory.createWheel(1);
  rrWheel.position.set(0.96, wheelY, 1.26);
  root.add(rrWheel);

  return {
    frontLeftPivot,
    frontRightPivot,
    wheels: [flWheel, frWheel, rlWheel, rrWheel],
  };
}

function addTwinExhausts(
  bodyGroup: THREE.Group,
  chromeMat: THREE.Material,
  xs: readonly number[],
  y: number,
  z: number,
): void {
  const pipeGeo = new THREE.CylinderGeometry(0.058, 0.064, 0.16, 8);
  pipeGeo.rotateX(Math.PI / 2);
  for (const x of xs) {
    const pipe = new THREE.Mesh(pipeGeo, chromeMat);
    pipe.position.set(x, y, z);
    bodyGroup.add(pipe);
  }
}

function buildSportCoupe(bodyGroup: THREE.Group, mats: SharedCarMaterials): void {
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
    ),
  );

  // Tapered fastback cabin loft
  bodyGroup.add(
    createLoftedMesh(
      [
        {
          z: -0.88,
          half: [
            [0, 0.87],
            [0.74, 0.87],
            [0.72, 0.89],
            [0, 0.9],
          ],
        },
        {
          z: -0.32,
          half: [
            [0, 0.87],
            [0.74, 0.87],
            [0.56, 1.31],
            [0, 1.34],
          ],
        },
        {
          z: 0.44,
          half: [
            [0, 0.87],
            [0.75, 0.87],
            [0.56, 1.31],
            [0, 1.34],
          ],
        },
        {
          z: 1.48,
          half: [
            [0, 0.87],
            [0.74, 0.87],
            [0.7, 0.9],
            [0, 0.9],
          ],
        },
      ],
      paintMat,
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

  // Flush framed windshield, fastback rear glass, side door & quarter triangle windows
  addCrownedFramedWindow(
    bodyGroup,
    [0, 0.9, -0.88],
    [0.72, 0.89, -0.88],
    [0.56, 1.31, -0.32],
    [0, 1.34, -0.32],
    [0.12, 1, -0.8],
    mats.trim,
    mats.glass,
    0.09,
    0.075,
  );
  addCrownedFramedWindow(
    bodyGroup,
    [0, 1.34, 0.44],
    [0.56, 1.31, 0.44],
    [0.7, 0.9, 1.48],
    [0, 0.9, 1.48],
    [0.12, 1, 0.85],
    mats.trim,
    mats.glass,
    0.11,
    0.08,
  );
  addFramedWindow(
    bodyGroup,
    [0.74, 0.88, -0.78],
    [0.745, 0.88, 0.4],
    [0.565, 1.3, 0.4],
    [0.565, 1.3, -0.28],
    [1, 0.42, 0],
    mats.trim,
    mats.glass,
    true,
    0.05,
    0.08,
  );
  addFramedWindow(
    bodyGroup,
    [0.745, 0.88, 0.49],
    [0.72, 0.89, 1.24],
    [0.61, 1.18, 0.74],
    [0.565, 1.3, 0.49],
    [1, 0.42, 0.25],
    mats.trim,
    mats.glass,
    true,
    0.05,
    0.08,
  );

  // Side mirrors, fender vents, door handles & lower rocker skirts
  for (const sx of [-1, 1] as const) {
    addBox(bodyGroup, 0.16, 0.085, 0.12, sx * 0.91, 0.93, -0.56, paintMat);
    addBox(bodyGroup, 0.035, 0.18, 0.16, sx * 0.92, 0.62, -0.84, mats.trim, false);
    addBox(bodyGroup, 0.035, 0.045, 0.18, sx * 0.95, 0.77, 0.04, paintMat, false);
    addBox(bodyGroup, 0.09, 0.075, 1.62, sx * 0.92, 0.31, -0.05, mats.trim);
  }

  // Tapered front chin splitter, grilles, rear diffuser fins & full-width blacked-out taillight fascia
  // v2: deeper carbon splitter blades flanking the chin
  addBox(bodyGroup, 1.62, 0.055, 0.16, 0, 0.28, -2.01, mats.trim);
  for (const sx of [-1, 1] as const) {
    addBox(bodyGroup, 0.34, 0.04, 0.3, sx * 0.62, 0.21, -1.98, mats.trim, false);
  }
  addBox(bodyGroup, 1.16, 0.16, 0.05, 0, 0.49, -2.05, mats.trim, false);
  addBox(bodyGroup, 1.56, 0.13, 0.1, 0, 0.36, 2.02, mats.trim);
  addBox(bodyGroup, 1.54, 0.21, 0.05, 0, 0.68, 2.03, mats.trim, false);
  for (const fx of [-0.42, -0.14, 0.14, 0.42]) {
    addBox(bodyGroup, 0.035, 0.1, 0.1, fx, 0.33, 2.06, mats.trim, false);
  }

  // Wheel wells & low-profile arches sized strictly below fender crown
  addWheelWellsAndArches(bodyGroup, paintMat, mats.trim, 0.91, 1.26, 0.39, 0.44, 0.14, 0.35);

  // Sculpted decklid wing spoiler with angled side endplates & pylons
  // v2 aero accents: taller wing plane + swan-neck pylons for the downforce signature
  addBox(bodyGroup, 1.64, 0.05, 0.24, 0, 1.01, 1.9, paintMat);
  addBox(bodyGroup, 1.7, 0.05, 0.34, 0, 1.24, 1.84, paintMat);
  for (const sx of [-1, 1] as const) {
    addBox(bodyGroup, 0.05, 0.16, 0.28, sx * 0.82, 0.96, 1.88, paintMat);
    addBox(bodyGroup, 0.06, 0.14, 0.14, sx * 0.46, 0.92, 1.88, mats.trim);
    addBox(bodyGroup, 0.07, 0.28, 0.16, sx * 0.62, 1.12, 1.88, mats.trim);
    addBox(bodyGroup, 0.36, 0.05, 0.3, sx * 0.78, 1.13, 1.82, paintMat, false);
  }

  // Headlights, triple angled Mustang-style LED taillight bars, reverse lights & twin exhausts
  for (const sx of [-1, 1] as const) {
    addBox(bodyGroup, 0.28, 0.09, 0.06, sx * 0.6, 0.58, -2.04, mats.headlight, false);
    for (const bar of [-0.12, 0, 0.12]) {
      addBox(
        bodyGroup,
        0.058,
        0.17,
        0.05,
        sx * 0.58 + bar,
        0.68,
        2.05,
        mats.brake,
        false,
        0,
        0,
        sx * -0.14,
      );
    }
    addBox(bodyGroup, 0.12, 0.06, 0.05, sx * 0.28, 0.66, 2.05, mats.reverse, false);
  }
  addTwinExhausts(bodyGroup, mats.chrome, [-0.56, 0.56], 0.34, 2.04);
}

function buildRallyHatch(bodyGroup: THREE.Group, mats: SharedCarMaterials): void {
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
    ),
  );

  // Tapered rally hatch cabin
  bodyGroup.add(
    createLoftedMesh(
      [
        {
          z: -0.9,
          half: [
            [0, 0.88],
            [0.76, 0.88],
            [0.74, 0.91],
            [0, 0.92],
          ],
        },
        {
          z: -0.34,
          half: [
            [0, 0.88],
            [0.76, 0.88],
            [0.62, 1.38],
            [0, 1.4],
          ],
        },
        {
          z: 1.18,
          half: [
            [0, 0.88],
            [0.76, 0.88],
            [0.62, 1.38],
            [0, 1.4],
          ],
        },
        {
          z: 1.68,
          half: [
            [0, 0.86],
            [0.74, 0.86],
            [0.68, 0.9],
            [0, 0.9],
          ],
        },
      ],
      paintMat,
    ),
  );

  // Flush swept white & gold rally livery graphics along door and rear quarter
  addOrientedQuad(
    bodyGroup,
    [0.92, 0.47, -0.78],
    [0.935, 0.47, 0.62],
    [0.945, 0.66, 0.62],
    [0.935, 0.64, -0.78],
    [1, 0.1, 0],
    whiteLiveryMat,
    0.008,
    true,
  );
  addOrientedQuad(
    bodyGroup,
    [0.935, 0.47, 0.62],
    [0.92, 0.56, 1.48],
    [0.93, 0.82, 1.5],
    [0.945, 0.66, 0.62],
    [1, 0.15, 0],
    whiteLiveryMat,
    0.008,
    true,
  );
  addOrientedQuad(
    bodyGroup,
    [0.93, 0.52, -0.54],
    [0.942, 0.56, 0.72],
    [0.945, 0.62, 0.72],
    [0.935, 0.58, -0.54],
    [1, 0.1, 0],
    goldLiveryMat,
    0.012,
    true,
  );
  addOrientedQuad(
    bodyGroup,
    [0.942, 0.56, 0.72],
    [0.93, 0.7, 1.42],
    [0.935, 0.76, 1.42],
    [0.945, 0.62, 0.72],
    [1, 0.15, 0],
    goldLiveryMat,
    0.012,
    true,
  );

  // Flush windshield, rear hatch glass, door window & rear quarter glass
  addCrownedFramedWindow(
    bodyGroup,
    [0, 0.92, -0.9],
    [0.74, 0.91, -0.9],
    [0.62, 1.38, -0.34],
    [0, 1.4, -0.34],
    [0.12, 1, -0.85],
    mats.trim,
    mats.glass,
    0.08,
    0.07,
  );
  addCrownedFramedWindow(
    bodyGroup,
    [0, 1.4, 1.18],
    [0.62, 1.38, 1.18],
    [0.68, 0.9, 1.68],
    [0, 0.9, 1.68],
    [0.12, 1, 0.9],
    mats.trim,
    mats.glass,
    0.09,
    0.07,
  );
  addFramedWindow(
    bodyGroup,
    [0.755, 0.89, -0.8],
    [0.755, 0.89, 0.34],
    [0.625, 1.37, 0.34],
    [0.625, 1.37, -0.3],
    [1, 0.3, 0],
    mats.trim,
    mats.glass,
    true,
    0.05,
    0.07,
  );
  addFramedWindow(
    bodyGroup,
    [0.755, 0.89, 0.44],
    [0.75, 0.89, 1.3],
    [0.625, 1.37, 1.1],
    [0.625, 1.37, 0.44],
    [1, 0.3, 0.15],
    mats.trim,
    mats.glass,
    true,
    0.055,
    0.07,
  );

  // Roof air scoop
  addBox(bodyGroup, 0.42, 0.085, 0.44, 0, 1.43, 0.1, paintMat);
  addBox(bodyGroup, 0.32, 0.055, 0.05, 0, 1.43, -0.1, mats.trim, false);

  // Side mirrors & rear fender brake exit vents
  for (const sx of [-1, 1] as const) {
    addBox(bodyGroup, 0.16, 0.09, 0.12, sx * 0.9, 0.95, -0.52, paintMat);
    addBox(bodyGroup, 0.045, 0.22, 0.12, sx * 0.94, 0.62, 1.0, mats.trim, false);
    addBox(bodyGroup, 0.045, 0.22, 0.12, sx * 0.94, 0.62, -0.96, mats.trim, false);
  }

  // Wheel arches, front splitter fitted to nose width, rear diffuser & rally mudflaps
  addWheelWellsAndArches(bodyGroup, paintMat, mats.trim, 0.91, 1.26, 0.4, 0.46, 0.18, 0.35);
  addBox(bodyGroup, 1.66, 0.065, 0.18, 0, 0.3, -1.89, mats.trim);
  addBox(bodyGroup, 1.18, 0.17, 0.06, 0, 0.48, -1.94, mats.trim, false);
  addBox(bodyGroup, 1.64, 0.15, 0.14, 0, 0.36, 1.88, mats.trim);
  for (const sx of [-0.96, 0.96]) {
    addBox(bodyGroup, 0.26, 0.25, 0.045, sx, 0.25, 1.66, mats.trim);
    addBox(bodyGroup, 0.26, 0.21, 0.045, sx, 0.23, -0.84, mats.trim);
  }

  // v2 rally accents: roof scoop + quad lamp pod on the nose
  addBox(bodyGroup, 0.5, 0.14, 0.42, 0, 1.02, 0.18, mats.trim, false);
  addBox(bodyGroup, 0.42, 0.1, 0.34, 0, 1.1, 0.18, mats.headlight, false);
  for (const lx of [-0.66, -0.4, 0.4, 0.66]) {
    addBox(bodyGroup, 0.2, 0.2, 0.08, lx, 0.62, -1.97, mats.headlight, false);
  }
  // Tall bi-plane rally roof wing with angled blue side endplates
  addBox(bodyGroup, 1.48, 0.06, 0.32, 0, 1.47, 1.44, paintMat);
  addBox(bodyGroup, 1.42, 0.045, 0.18, 0, 1.38, 1.5, paintMat);
  for (const sx of [-0.73, 0.73]) {
    addBox(bodyGroup, 0.055, 0.22, 0.36, sx, 1.41, 1.4, paintMat);
  }

  // Rally headlights, fog lamps, taillights & twin left exhausts
  for (const sx of [-1, 1] as const) {
    addBox(bodyGroup, 0.28, 0.13, 0.06, sx * 0.6, 0.64, -1.93, mats.headlight, false);
    addBox(bodyGroup, 0.18, 0.11, 0.06, sx * 0.44, 0.45, -1.93, mats.headlight, false);
    addBox(bodyGroup, 0.3, 0.19, 0.06, sx * 0.6, 0.7, 1.91, mats.brake, false);
    addBox(bodyGroup, 0.14, 0.09, 0.07, sx * 0.36, 0.68, 1.91, mats.reverse, false);
  }
  addTwinExhausts(bodyGroup, mats.chrome, [-0.54, -0.36], 0.34, 1.94);
}

function buildRoadster(bodyGroup: THREE.Group, mats: SharedCarMaterials): void {
  // v2 open-top accents: visible interior (seats + dash) and chrome windshield frame
  const leatherMat = new THREE.MeshStandardMaterial({
    color: '#7a4f38',
    roughness: 0.85,
    flatShading: true,
  });
  for (const sx of [-0.42, 0.42]) {
    addBox(bodyGroup, 0.44, 0.5, 0.5, sx, 0.52, 0.35, leatherMat, false);
    addBox(bodyGroup, 0.44, 0.55, 0.12, sx, 0.85, 0.62, leatherMat, false, 0, 0, sx * 0.12);
  }
  addBox(bodyGroup, 1.5, 0.16, 0.34, 0, 0.72, -0.52, mats.trim, false);
  addBox(bodyGroup, 1.3, 0.3, 0.06, 0, 1.06, -0.4, mats.chrome, false, 0, 0, -0.22);
  for (const sx of [-0.74, 0.74]) {
    addBox(bodyGroup, 0.06, 0.5, 0.06, sx, 0.86, -0.36, mats.chrome, false);
  }
  const paintMat = createPaintMaterial('#2ca89b', 0.23, 0.24);
  const seatMat = new THREE.MeshStandardMaterial({
    color: '#c69260',
    roughness: 0.76,
    metalness: 0.04,
    flatShading: true,
    envMapIntensity: 0.35,
  });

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
  for (const sx of [-1, 1] as const) {
    addBox(bodyGroup, 0.04, 0.18, 0.18, sx * 0.95, 0.6, 0.82, mats.trim, false);
    addBox(bodyGroup, 0.04, 0.045, 0.16, sx * 0.95, 0.73, 0.22, mats.chrome, false);
    addBox(bodyGroup, 0.15, 0.085, 0.11, sx * 0.92, 0.88, -0.42, paintMat);
  }

  // Open cockpit: dashboard, gauge hood, steering wheel, center console, tan bucket seats & roll hoops
  addBox(bodyGroup, 1.54, 0.24, 0.3, 0, 0.72, -0.44, mats.trim, false);
  addBox(bodyGroup, 0.38, 0.09, 0.22, -0.36, 0.86, -0.42, mats.trim, false);
  addBox(bodyGroup, 0.2, 0.16, 1.06, 0, 0.5, 0.18, mats.trim, false);
  const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.026, 6, 12), mats.trim);
  steerWheel.position.set(-0.36, 0.86, -0.24);
  steerWheel.rotation.x = -0.35;
  bodyGroup.add(steerWheel);

  for (const sx of [-0.38, 0.38]) {
    addBox(bodyGroup, 0.48, 0.14, 0.5, sx, 0.5, 0.18, seatMat, false);
    addBox(bodyGroup, 0.44, 0.5, 0.13, sx, 0.76, 0.42, seatMat, false, -0.2);
    addBox(bodyGroup, 0.26, 0.2, 0.11, sx, 1.06, 0.5, seatMat, false, -0.1);

    const hoop = new THREE.Mesh(
      new THREE.TorusGeometry(0.165, 0.034, 6, 10, Math.PI),
      mats.chrome,
    );
    hoop.position.set(sx, 1.01, 0.64);
    hoop.castShadow = true;
    bodyGroup.add(hoop);
  }

  // Properly BACKWARD-raked wraparound windshield + silver perimeter frame
  addOrientedQuad(
    bodyGroup,
    [-0.76, 0.84, -0.56],
    [0.76, 0.84, -0.56],
    [0.66, 1.13, -0.26],
    [-0.66, 1.13, -0.26],
    [0, 1, -0.9],
    mats.glass,
    0.005,
  );
  // Reverse face so glass renders crisply from inside chase view too
  addOrientedQuad(
    bodyGroup,
    [-0.66, 1.13, -0.26],
    [0.66, 1.13, -0.26],
    [0.76, 0.84, -0.56],
    [-0.76, 0.84, -0.56],
    [0, -0.3, 1],
    mats.glass,
    0.004,
  );
  // Silver windshield header rail and slanted A-pillars (positive X rotation tilts +Y back toward +Z)
  addBox(bodyGroup, 1.38, 0.045, 0.055, 0, 1.14, -0.25, mats.chrome, false);
  for (const sx of [-1, 1] as const) {
    addBox(bodyGroup, 0.045, 0.42, 0.05, sx * 0.71, 0.99, -0.41, mats.chrome, false, 0.78, 0, sx * -0.22);
  }

  // Flush rear deck heat louvers, silver rear bumper accents & wheel arches
  addOrientedQuad(
    bodyGroup,
    [0.24, 0.87, 0.98],
    [0.52, 0.863, 0.98],
    [0.52, 0.862, 1.34],
    [0.24, 0.868, 1.34],
    [0, 1, 0.05],
    mats.trim,
    0.015,
    true,
  );
  for (const sx of [-1, 1] as const) {
    addBox(bodyGroup, 0.36, 0.06, 0.08, sx * 0.62, 0.44, 1.99, mats.chrome);
  }
  addWheelWellsAndArches(bodyGroup, paintMat, mats.trim, 0.91, 1.26, 0.39, 0.44, 0.14, 0.35);

  // Dual round taillights, reverse lights, headlights & twin exhausts
  const roundLightGeo = new THREE.CylinderGeometry(0.082, 0.082, 0.05, 10);
  roundLightGeo.rotateX(Math.PI / 2);
  for (const sx of [-1, 1] as const) {
    addBox(bodyGroup, 0.28, 0.12, 0.06, sx * 0.6, 0.59, -2.01, mats.headlight, false);
    for (const off of [-0.1, 0.1]) {
      const lamp = new THREE.Mesh(roundLightGeo, mats.brake);
      lamp.position.set(sx * 0.6 + off, 0.66, 2.01);
      bodyGroup.add(lamp);
    }
    addBox(bodyGroup, 0.1, 0.06, 0.05, sx * 0.32, 0.66, 2.01, mats.reverse, false);
  }
  addTwinExhausts(bodyGroup, mats.chrome, [-0.46, 0.46], 0.34, 2.01);
}

function buildOffroad4x4(bodyGroup: THREE.Group, mats: SharedCarMaterials, wheelFactory: WheelFactory): void {
  const paintMat = createPaintMaterial('#e8a838', 0.28, 0.16);
  const roofMat = createPaintMaterial('#f2f5f8', 0.38, 0.05);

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
    ),
  );

  // Crisp white 2-door tapered removable hardtop loft
  bodyGroup.add(
    createLoftedMesh(
      [
        {
          z: -0.84,
          half: [
            [0, 0.99],
            [0.84, 0.99],
            [0.84, 1.01],
            [0, 1.01],
          ],
        },
        {
          z: -0.54,
          half: [
            [0, 0.99],
            [0.84, 0.99],
            [0.76, 1.6],
            [0, 1.62],
          ],
        },
        {
          z: 1.72,
          half: [
            [0, 0.99],
            [0.84, 0.99],
            [0.76, 1.6],
            [0, 1.62],
          ],
        },
        {
          z: 1.86,
          half: [
            [0, 0.99],
            [0.83, 0.99],
            [0.81, 1.01],
            [0, 1.01],
          ],
        },
      ],
      roofMat,
    ),
  );

  // Flush framed windshield, rear tailgate glass & 2-pane side windows on white hardtop
  addCrownedFramedWindow(
    bodyGroup,
    [0, 1.01, -0.84],
    [0.84, 1.01, -0.84],
    [0.76, 1.6, -0.54],
    [0, 1.62, -0.54],
    [0.08, 0.6, -1],
    mats.trim,
    mats.glass,
    0.08,
    0.075,
  );
  addCrownedFramedWindow(
    bodyGroup,
    [0, 1.62, 1.72],
    [0.76, 1.6, 1.72],
    [0.81, 1.01, 1.86],
    [0, 1.01, 1.86],
    [0.08, 0.25, 1],
    mats.trim,
    mats.glass,
    0.09,
    0.075,
  );
  addFramedWindow(
    bodyGroup,
    [0.84, 1.01, -0.74],
    [0.84, 1.01, 0.34],
    [0.765, 1.58, 0.34],
    [0.765, 1.58, -0.46],
    [1, 0.14, 0],
    mats.trim,
    mats.glass,
    true,
    0.05,
    0.07,
  );
  addFramedWindow(
    bodyGroup,
    [0.84, 1.01, 0.46],
    [0.84, 1.01, 1.62],
    [0.765, 1.58, 1.52],
    [0.765, 1.58, 0.46],
    [1, 0.14, 0],
    mats.trim,
    mats.glass,
    true,
    0.05,
    0.07,
  );

  // Dark roof rack (side rails + crossbars)
  for (const sx of [-0.7, 0.7]) {
    addBox(bodyGroup, 0.075, 0.075, 2.02, sx, 1.65, 0.56, mats.trim);
  }
  for (const rz of [-0.32, 0.5, 1.38]) {
    addBox(bodyGroup, 1.48, 0.05, 0.08, 0, 1.66, rz, mats.trim);
  }

  // Front trail sights, chunky fender flares below beltline, off-road bumpers, rock rails, mirrors & handles
  addWheelWellsAndArches(bodyGroup, mats.trim, mats.trim, 0.94, 1.26, 0.44, 0.51, 0.2, 0.39);
  addBox(bodyGroup, 1.96, 0.19, 0.26, 0, 0.45, -1.94, mats.trim);
  addBox(bodyGroup, 1.96, 0.21, 0.28, 0, 0.45, 1.9, mats.trim);
  for (const sx of [-1, 1] as const) {
    addBox(bodyGroup, 0.055, 0.065, 0.12, sx * 0.78, 1.01, -1.78, mats.trim, false);
    addBox(bodyGroup, 0.16, 0.06, 1.48, sx * 0.98, 0.39, 0, mats.trim);
    addBox(bodyGroup, 0.16, 0.12, 0.13, sx * 0.94, 1.08, -0.58, mats.trim);
    addBox(bodyGroup, 0.045, 0.05, 0.2, sx * 0.94, 0.9, -0.06, mats.trim, false);
  }

  // Full-size 6-spoke alloy spare tire mounted on rear tailgate
  const spareWheel = wheelFactory.createWheel(1);
  spareWheel.rotation.y = Math.PI / 2;
  spareWheel.scale.setScalar(0.95);
  spareWheel.position.set(0, 0.92, 2.0);
  bodyGroup.add(spareWheel);

  // Front grille, headlights, vertical Bronco LED taillights, reverse lights & single exhaust
  addBox(bodyGroup, 1.22, 0.28, 0.06, 0, 0.78, -1.93, mats.trim, false);
  for (const sx of [-1, 1] as const) {
    addBox(bodyGroup, 0.25, 0.21, 0.07, sx * 0.68, 0.78, -1.93, mats.headlight, false);
    addBox(bodyGroup, 0.16, 0.3, 0.06, sx * 0.73, 0.78, 1.89, mats.brake, false);
    addBox(bodyGroup, 0.08, 0.11, 0.07, sx * 0.73, 0.78, 1.89, mats.reverse, false);
  }
  addTwinExhausts(bodyGroup, mats.chrome, [-0.52], 0.36, 1.98);
}

/** Creates a stylized low-poly car facing -Z with steerable front wheels and reactive brake lights. */
export function createCar(scene: THREE.Scene, modelId: CarModelId = 'sport-coupe'): CarRig {
  const root = new THREE.Group();
  root.name = 'PlayerCar';

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const mats = createSharedMaterials();

  let rimColor = '#d5dbe0';
  let spokeColor = '#6f7782';
  let spokeCount = 5;
  let tireRadius = 0.35;

  if (modelId === 'rally-hatch') {
    rimColor = '#f4f7fa';
    spokeColor = '#2969d1';
    spokeCount = 6;
  } else if (modelId === 'roadster') {
    rimColor = '#dbe2e8';
    spokeColor = '#8d96a0';
    spokeCount = 5;
  } else if (modelId === 'offroad-4x4') {
    rimColor = '#cfd6de';
    spokeColor = '#464d56';
    spokeCount = 6;
    tireRadius = 0.39;
  }

  const wheelFactory = createWheelFactory(rimColor, spokeColor, spokeCount, tireRadius);

  if (modelId === 'rally-hatch') {
    buildRallyHatch(bodyGroup, mats);
  } else if (modelId === 'roadster') {
    buildRoadster(bodyGroup, mats);
  } else if (modelId === 'offroad-4x4') {
    buildOffroad4x4(bodyGroup, mats, wheelFactory);
  } else {
    buildSportCoupe(bodyGroup, mats);
  }

  const { frontLeftPivot, frontRightPivot, wheels } = addWheelSet(root, wheelFactory, tireRadius);

  scene.add(root);

  return {
    root,
    bodyGroup,
    frontLeftPivot,
    frontRightPivot,
    wheels,
    brakeMaterial: mats.brake,
    reverseMaterial: mats.reverse,
  };
}
