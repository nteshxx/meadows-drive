import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { CarModelId } from '../../types/world';

type Point = [number, number, number];
const skin = '#ffc1a7';
const dark = '#181e29';
const hair = '#3e2721';
const shirt = '#166377';
const up = new THREE.Vector3(0, 1, 0);

// Each rigid assembly is drawn once, including the small colored inlays.
class Parts {
  private readonly vertices: number[] = [];
  private readonly colors: number[] = [];

  shape(geo: THREE.BufferGeometry, color: string, [x, y, z]: Point, rx = 0, ry = 0, rz = 0) {
    const c = new THREE.Color(color);
    geo.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
    const v = geo.getAttribute('position');
    const index = geo.getIndex();
    for (let i = 0; i < (index?.count ?? v.count); i++) {
      const k = index?.getX(i) ?? i;
      this.vertices.push(v.getX(k), v.getY(k), v.getZ(k));
      this.colors.push(c.r, c.g, c.b);
    }
    geo.dispose();
  }

  block(color: string, position: Point, size: Point, rx = 0, ry = 0, rz = 0) {
    this.shape(new THREE.BoxGeometry(...size), color, position, rx, ry, rz);
  }

  oval(color: string, position: Point, radii: Point, rx = 0, ry = 0, rz = 0) {
    this.shape(new THREE.SphereGeometry(1, 10, 7).scale(...radii), color, position, rx, ry, rz);
  }

  rod(color: string, a: Point, b: Point, radius: number, topRadius = radius) {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const axis = end.clone().sub(start);
    const g = new THREE.CylinderGeometry(topRadius, radius, axis.length(), 8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()));
    this.shape(g, color, start.lerp(end, 0.5).toArray());
  }

  finish(parent: THREE.Object3D, material: THREE.Material, name: string) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.vertices, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
}

function makeHead(parent: THREE.Group, mat: THREE.Material) {
  const p = new Parts();
  const shades = '#050506';
  p.rod(skin, [0, -0.155, 0.018], [0, -0.027, 0], 0.067);
  p.shape(new THREE.SphereGeometry(1, 12, 10).scale(0.112, 0.145, 0.124), skin, [0, 0, -0.008]);
  p.oval(hair, [0, 0.048, 0.036], [0.12, 0.111, 0.105]);
  p.oval(hair, [0, 0.102, -0.022], [0.124, 0.064, 0.116], 0.1, 0, 0.13);
  p.oval('#563429', [0.035, 0.132, -0.044], [0.089, 0.043, 0.091], 0.12, 0, 0.24);
  p.oval(skin, [0, -0.021, -0.13], [0.019, 0.029, 0.023]);
  p.block(shades, [0, 0.018, -0.136], [0.04, 0.012, 0.011]);
  for (const side of [-1, 1]) {
    p.rod('#b06056', [0, -0.065, -0.119], [side * 0.025, -0.06, -0.114], 0.003);
    p.oval(skin, [side * 0.109, -0.014, 0], [0.016, 0.031, 0.021]);
    p.oval(hair, [side * 0.097, 0.066, 0.01], [0.02, 0.052, 0.056]);
    p.shape(
      new RoundedBoxGeometry(0.095, 0.062, 0.022, 1, 0.011),
      shades,
      [side * 0.052, 0.01, -0.12],
      0,
      -side * 0.34,
      side * 0.06,
    );
    p.rod('#56575b', [side * 0.038, 0.027, -0.138], [side * 0.076, 0.03, -0.124], 0.002);
    p.rod(shades, [side * 0.092, 0.025, -0.106], [side * 0.114, 0.01, 0.008], 0.008);
  }
  return p.finish(parent, mat, 'Driver head');
}

function bucket(p: Parts, x: number, leather: string, inset: string) {
  p.block(leather, [x, 0.442, 0.145], [0.51, 0.127, 0.492]);
  p.shape(new RoundedBoxGeometry(0.474, 0.47, 0.122, 1, 0.06), leather, [x, 0.71, 0.398], 0.17);
  p.block(inset, [x, 0.723, 0.335], [0.31, 0.39, 0.047], 0.17);
  p.shape(new RoundedBoxGeometry(0.257, 0.202, 0.118, 1, 0.053), leather, [x, 1.019, 0.463], 0.15);
  p.shape(new RoundedBoxGeometry(0.205, 0.159, 0.044, 1, 0.021), inset, [x, 1.025, 0.415], 0.15);
  for (const s of [-1, 1]) {
    p.block(leather, [x + s * 0.198, 0.684, 0.312], [0.099, 0.459, 0.134], 0.2, s * 0.32);
    p.block(leather, [x + s * 0.206, 0.498, 0.118], [0.09, 0.126, 0.416], 0, 0, s * 0.24);
    p.rod('#80868a', [x + s * 0.066, 0.91, 0.439], [x + s * 0.066, 1.025, 0.45], 0.012);
  }
}

function makeWheel(parent: THREE.Group, mat: THREE.Material) {
  const p = new Parts();
  p.shape(new THREE.TorusGeometry(0.151, 0.016, 7, 24), dark, [0, 0, 0]);
  p.rod(dark, [0, 0, -0.028], [0, 0, 0.023], 0.054);
  p.rod('#b1bec3', [0, 0, 0.023], [0, 0, 0.026], 0.021);
  for (const s of [-1, 1]) {
    p.block(dark, [s * 0.092, 0, 0], [0.11, 0.036, 0.025]);
    p.block('#adb3b9', [s * 0.081, 0.012, 0.014], [0.077, 0.008, 0.007]);
    p.block('#818993', [s * 0.026, -0.095, 0], [0.018, 0.11, 0.017], 0, 0, -s * 0.22);
  }
  p.block('#e39546', [0, 0.151, 0], [0.02, 0.034, 0.032]);
  const wheel = p.finish(parent, mat, 'Steering wheel');
  wheel.position.set(-0.367, 0.843, -0.205);
  wheel.rotation.x = -0.32;
  return wheel;
}

/** The hands ride the tilted rim. Solve each elbow in a plane pointing down and out. */
function arm(parent: THREE.Group, mat: THREE.Material, wheel: THREE.Mesh, side: number) {
  const shoulder = new THREE.Vector3(-0.367 + side * 0.16, 0.905, 0.188);
  const grip = new THREE.Vector3(side * 0.146, 0.039, 0);
  const hand = new THREE.Vector3(),
    elbow = new THREE.Vector3(),
    axis = new THREE.Vector3();
  const bend = new THREE.Vector3();
  const sleeve = new Parts();
  sleeve.rod(shirt, [0, 0, 0], [0, 1, 0], 0.072, 0.053);
  sleeve.rod('#ecddbf', [0, 0.67, 0], [0, 0.73, 0], 0.062);
  sleeve.oval(shirt, [0, 1, 0], [0.053, 0.18, 0.053]);
  const upper = sleeve.finish(parent, mat, 'Driver sleeve');
  const cuff = new Parts();
  cuff.rod(shirt, [0, 0, 0], [0, 0.84, 0], 0.052, 0.034);
  cuff.rod('#103947', [0, 0.77, 0], [0, 0.87, 0], 0.039);
  cuff.rod(skin, [0, 0.86, 0], [0, 1, 0], 0.031);
  cuff.oval(skin, [0, 1, 0], [0.04, 0.165, 0.044]);
  cuff.oval(skin, [-side * 0.026, 1.025, 0], [0.022, 0.096, 0.021]);
  const lower = cuff.finish(parent, mat, 'Driver forearm');
  const length = 0.282;
  function aim(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
    mesh.position.copy(a);
    axis.subVectors(b, a);
    mesh.scale.y = axis.length();
    mesh.quaternion.setFromUnitVectors(up, axis.normalize());
  }
  return () => {
    hand.copy(grip).applyQuaternion(wheel.quaternion).add(wheel.position);
    axis.subVectors(hand, shoulder);
    const reach = axis.length() * 0.5;
    axis.normalize();
    bend.set(side * 0.38, -1, 0.11);
    bend.addScaledVector(axis, -axis.dot(bend)).normalize();
    elbow
      .lerpVectors(shoulder, hand, 0.5)
      .addScaledVector(bend, Math.sqrt(Math.max(0, length ** 2 - reach ** 2)));
    aim(upper, shoulder, elbow);
    aim(lower, elbow, hand);
  };
}

export interface InteriorRig {
  rise: number;
  steer: (angle: number) => void;
  setSpeedRatio: (ratio: number, nightStrength: number) => void;
  setCockpitView: (enabled: boolean) => void;
}

function makeGaugeDial(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  needleMat: THREE.MeshStandardMaterial,
  tickMat: THREE.MeshStandardMaterial,
  redTickMat: THREE.MeshStandardMaterial,
): THREE.Group {
  for (let i = 0; i <= 8; i++) {
    const angle = ((120 - i * 30) * Math.PI) / 180;
    const isMajor = i % 2 === 0;
    const isRed = i >= 7;
    const tick = new THREE.Mesh(
      new THREE.BoxGeometry(isMajor ? 0.0034 : 0.0022, isMajor ? 0.01 : 0.0065, 0.002),
      isRed ? redTickMat : tickMat,
    );
    const r = 0.039;
    tick.position.set(x - Math.sin(angle) * r, y + Math.cos(angle) * r, z);
    tick.rotation.z = angle;
    parent.add(tick);
  }

  const pivot = new THREE.Group();
  pivot.position.set(x, y, z + 0.0025);
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.0042, 0.036, 0.0022), needleMat);
  needle.position.set(0, 0.015, 0);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.003, 10), tickMat);
  cap.rotation.x = Math.PI / 2;
  pivot.add(needle, cap);
  parent.add(pivot);
  return pivot;
}

export function addInterior(body: THREE.Group, model: CarModelId): InteriorRig {
  const roadster = model === 'roadster',
    suv = model === 'offroad-4x4',
    rally = model === 'rally-hatch';
  const interior = new THREE.Group();
  interior.name = 'Cockpit';
  const rise = suv ? 0.208 : rally ? 0.06 : roadster ? 0.009 : 0;
  interior.position.y = rise;
  body.add(interior);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.77,
  });
  const p = new Parts();
  const leather = roadster ? '#a26439' : suv ? '#69402c' : '#242a37';
  const inset = roadster ? '#e4ab6e' : suv ? '#915836' : '#424856';
  const w = suv ? 0.842 : 0.76;
  const sill = (suv ? 1.02 : rally ? 0.91 : roadster ? 0.84 : 0.89) - rise;
  const rear = roadster ? 0.72 : rally ? 1.68 : suv ? 1.86 : 1.48;
  const front = roadster ? -0.56 : suv ? -0.84 : rally ? -0.9 : -0.88;
  const height = sill - 0.33;
  p.block(dark, [0, 0.35, 0.06], [w * 2, 0.048, 1.3]);
  for (const s of [-1, 1]) {
    bucket(p, s * 0.367, leather, inset);
    p.block(dark, [s * (w - 0.028), 0.33 + height / 2, 0.03], [0.073, height, 1.34]);
    p.block(leather, [s * (w - 0.068), sill - 0.105, 0.06], [0.014, 0.127, 0.97]);
    p.block('#979c9d', [s * (w - 0.082), sill - 0.075, -0.135], [0.022, 0.023, 0.118]);
  }
  p.block(dark, [0, 0.55, 0.581], [w * 2, 0.35, 0.14]);
  p.block('#242b35', [0, sill - 0.068, (rear + 0.56) / 2], [w * 1.97, 0.125, rear - 0.56]);
  if (suv) {
    p.block(leather, [0, 0.756, 1.201], [1.438, 0.327, 0.13], 0.18);
    for (const x of [-0.453, 0.453]) {
      p.shape(
        new RoundedBoxGeometry(0.242, 0.165, 0.124, 1, 0.042),
        leather,
        [x, 0.953, 1.245],
        0.16,
      );
      p.block(inset, [x, 0.84, 1.145], [0.43, 0.157, 0.045], 0.18);
    }
  }
  if (rally) {
    for (const s of [-1, 1])
      p.rod('#777f8d', [s * 0.625, 0.814, 1.2], [-s * 0.516, 1.27, 1.09], 0.024);
  }
  // Dashboard, gauge cluster, center stack, shifter and steering column.
  p.block('#272d35', [0, sill - 0.13, (front - 0.317) / 2], [w * 2, 0.244, -front - 0.317]);
  p.block(dark, [0, 0.486, 0.034], [0.192, 0.239, 0.976]);
  p.block(dark, [0, 0.695, -0.292], [0.235, 0.271, 0.123], 0.2);
  p.block('#46596a', [0, 0.718, -0.219], [0.172, 0.094, 0.012], 0.2);
  p.rod('#b4bec4', [0, 0.568, -0.02], [0, 0.712, -0.036], 0.013);
  p.oval(dark, [0, 0.723, -0.036], [0.032, 0.035, 0.036]);
  p.oval(dark, [-0.367, 0.85, -0.392], [0.216, 0.094, 0.116]);
  for (const gx of [-0.442, -0.292]) {
    p.rod('#98a9b0', [gx, 0.855, -0.338], [gx, 0.855, -0.299], 0.059);
    p.rod('#132230', [gx, 0.855, -0.301], [gx, 0.855, -0.293], 0.051);
  }
  p.rod(dark, [-0.367, 0.759, -0.47], [-0.367, 0.843, -0.205], 0.04);

  // Seated driver with a shoulder belt across the jacket.
  const x = -0.367;
  for (const side of [-1, 1]) {
    const hip = x + side * 0.095;
    p.rod('#233249', [hip, 0.539, 0.197], [hip, 0.602, -0.148], 0.081, 0.065);
    p.rod('#233249', [hip, 0.602, -0.148], [hip, 0.412, -0.405], 0.068, 0.04);
    p.oval(dark, [hip, 0.404, -0.44], [0.048, 0.045, 0.098]);
  }
  p.oval(shirt, [x, 0.737, 0.167], [0.191, 0.266, 0.126], 0.16);
  p.oval(shirt, [x, 0.898, 0.192], [0.225, 0.087, 0.119]);
  p.rod('#113f50', [x, 0.943, 0.168], [x, 0.986, 0.154], 0.101, 0.084);
  p.block('#e6d8ae', [x, 0.812, 0.046], [0.02, 0.278, 0.014], 0.19);
  p.block('#242631', [x - 0.012, 0.783, 0.027], [0.047, 0.51, 0.022], 0.17, 0, 0.71);
  p.finish(interior, mat, 'Seats, dashboard and driver');

  const dialTickMat = new THREE.MeshStandardMaterial({
    color: '#dce8ef',
    emissive: '#9bd8ff',
    emissiveIntensity: 0.25,
    roughness: 0.4,
  });
  const dialRedTickMat = new THREE.MeshStandardMaterial({
    color: '#ff6b4a',
    emissive: '#ff4f33',
    emissiveIntensity: 0.35,
    roughness: 0.4,
  });
  const dialNeedleMat = new THREE.MeshStandardMaterial({
    color: '#ff7a4d',
    emissive: '#ff6230',
    emissiveIntensity: 0.45,
    roughness: 0.3,
  });
  const tachNeedle = makeGaugeDial(
    interior,
    -0.442,
    0.855,
    -0.291,
    dialNeedleMat,
    dialTickMat,
    dialRedTickMat,
  );
  const speedNeedle = makeGaugeDial(
    interior,
    -0.292,
    0.855,
    -0.291,
    dialNeedleMat,
    dialTickMat,
    dialRedTickMat,
  );

  const head = makeHead(interior, mat);
  head.position.set(x, 1.107, 0.139);
  const wheel = makeWheel(interior, mat);
  const left = arm(interior, mat, wheel, -1),
    right = arm(interior, mat, wheel, 1);
  function steer(angle: number) {
    wheel.rotation.z = angle * 1.72;
    head.rotation.y = angle * 0.54;
    left();
    right();
  }
  function setSpeedRatio(ratio: number, nightStrength: number) {
    const clamped = Math.max(0, Math.min(1, ratio));
    speedNeedle.rotation.z = ((120 - clamped * 240) * Math.PI) / 180;
    const tachRatio = Math.min(1, 0.12 + clamped * 0.82);
    tachNeedle.rotation.z = ((120 - tachRatio * 240) * Math.PI) / 180;
    dialTickMat.emissiveIntensity = 0.22 + nightStrength * 0.75;
    dialRedTickMat.emissiveIntensity = 0.32 + nightStrength * 0.85;
    dialNeedleMat.emissiveIntensity = 0.42 + nightStrength * 0.95;
  }
  function setCockpitView(enabled: boolean) {
    head.visible = !enabled;
  }
  steer(0);
  setSpeedRatio(0, 0);
  return { rise, steer, setSpeedRatio, setCockpitView };
}
