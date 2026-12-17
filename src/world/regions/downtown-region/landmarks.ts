import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import {
  buildDeciduousTrees,
  buildPineTrees,
  type PropPlacement,
} from '../../shared/foliageFactory';
import {
  bpToWorld,
  createSeededRandom,
  getRoadProximity,
  getTerrainHeight,
  HIGHWAY_HALF_WIDTH,
  ISLAND_POS,
} from '../../terrainMath';
import { applyBakedVertexAO } from './skyscrapers';

/** Builds the oval open-air sports stadium matching stadium_and_observatory_sheet.png. */
function buildSportsStadium(parent: THREE.Group, colliders: CircleCollider[]): void {
  const [sx, sz] = bpToWorld(552, 566);
  const baseY = getTerrainHeight(sx, sz);

  const stadium = new THREE.Group();
  stadium.name = 'SportsStadium';
  stadium.position.set(sx, baseY, sz);
  stadium.rotation.y = -0.35;

  const rx = 54;
  const rz = 38;
  const segs = 28;

  const concreteMat = new THREE.MeshStandardMaterial({
    color: '#d4d9df',
    roughness: 0.88,
    metalness: 0.04,
    flatShading: true,
  });
  const tierMat = new THREE.MeshStandardMaterial({
    color: '#8e98a3',
    roughness: 0.9,
    metalness: 0.05,
    flatShading: true,
  });

  // Outer perimeter ring, buttress ribs & tiered seating bowl
  const ribGeo = new THREE.BoxGeometry(2.2, 13.5, 4.2);
  const wallGeo = new THREE.BoxGeometry(12.8, 12.2, 2.2);
  const tierGeo = new THREE.BoxGeometry(11.6, 2.4, 3.8);

  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const nextA = ((i + 1) / segs) * Math.PI * 2;
    const midA = (a + nextA) * 0.5;

    const px = Math.cos(a) * rx;
    const pz = Math.sin(a) * rz;
    const yaw = Math.atan2(px / (rx * rx), pz / (rz * rz));

    const rib = new THREE.Mesh(ribGeo, concreteMat);
    rib.position.set(px, 6.5, pz);
    rib.rotation.y = yaw;
    rib.castShadow = true;
    rib.receiveShadow = true;
    stadium.add(rib);

    const mx = Math.cos(midA) * (rx - 1.2);
    const mz = Math.sin(midA) * (rz - 1.2);
    const wallYaw = Math.atan2(mx / (rx * rx), mz / (rz * rz));

    const wall = new THREE.Mesh(wallGeo, concreteMat);
    wall.position.set(mx, 6.0, mz);
    wall.rotation.y = wallYaw;
    wall.castShadow = true;
    wall.receiveShadow = true;
    stadium.add(wall);

    // 3 stepped seating tiers sloping inward
    for (let t = 0; t < 3; t++) {
      const shrink = 0.72 + t * 0.08;
      const tier = new THREE.Mesh(tierGeo, tierMat);
      tier.position.set(
        Math.cos(midA) * (rx * shrink),
        2.2 + t * 2.4,
        Math.sin(midA) * (rz * shrink),
      );
      tier.rotation.y = wallYaw;
      tier.receiveShadow = true;
      stadium.add(tier);
    }

    // World-space perimeter collider
    const cosR = Math.cos(-0.35);
    const sinR = Math.sin(-0.35);
    const wx = sx + px * cosR + pz * sinR;
    const wz = sz - px * sinR + pz * cosR;
    colliders.push({ x: wx, z: wz, radius: 5.5 });
  }

  // Green faceted turf field with white soccer pitch markings
  const turfGeo = new THREE.CylinderGeometry(1, 1, 0.5, 28);
  turfGeo.scale(rx * 0.66, 1, rz * 0.66);
  const turf = new THREE.Mesh(
    turfGeo,
    new THREE.MeshStandardMaterial({ color: '#5fb349', roughness: 0.9, flatShading: true }),
  );
  turf.position.y = 0.3;
  turf.receiveShadow = true;
  stadium.add(turf);

  const lineMat = new THREE.MeshBasicMaterial({ color: '#f4f8f4' });
  const fieldW = rx * 1.04;
  const fieldD = rz * 1.02;
  const addLine = (lx: number, lz: number, sw: number, sd: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sw, sd), lineMat);
    m.rotation.x = -Math.PI * 0.5;
    m.position.set(lx, 0.58, lz);
    stadium.add(m);
  };
  addLine(0, 0, 0.7, fieldD); // Halfway line
  addLine(0, fieldD * 0.5, fieldW, 0.7);
  addLine(0, -fieldD * 0.5, fieldW, 0.7);
  addLine(fieldW * 0.5, 0, 0.7, fieldD);
  addLine(-fieldW * 0.5, 0, 0.7, fieldD);

  const centerRing = new THREE.Mesh(new THREE.RingGeometry(5.6, 6.3, 20), lineMat);
  centerRing.rotation.x = -Math.PI * 0.5;
  centerRing.position.y = 0.59;
  stadium.add(centerRing);

  // 4 corner floodlight towers
  const poleGeo = new THREE.CylinderGeometry(0.5, 0.75, 24, 6);
  const headGeo = new THREE.BoxGeometry(6.8, 3.2, 1.0);
  const glowMat = new THREE.MeshStandardMaterial({
    color: '#fff9e6',
    emissive: '#ffe9a8',
    emissiveIntensity: 1.5,
    flatShading: true,
  });

  for (const fx of [-1, 1] as const) {
    for (const fz of [-1, 1] as const) {
      const tx = fx * rx * 0.88;
      const tz = fz * rz * 0.88;
      const pole = new THREE.Mesh(poleGeo, tierMat);
      pole.position.set(tx, 12, tz);
      pole.castShadow = true;
      stadium.add(pole);

      const head = new THREE.Mesh(headGeo, glowMat);
      head.position.set(tx, 24.5, tz);
      head.lookAt(0, 2, 0);
      stadium.add(head);
    }
  }

  parent.add(stadium);
}

/** Builds Central Park with green lawns, stone fountain, walkways, and instanced park trees. */
function buildCentralPark(
  parent: THREE.Group,
  colliders: CircleCollider[],
  rand: () => number,
): void {
  const [px, pz] = bpToWorld(470, 578);
  const baseY = getTerrainHeight(px, pz);

  const park = new THREE.Group();
  park.name = 'CentralPark';
  park.position.set(px, baseY, pz);
  park.rotation.y = Math.PI * 0.25;

  const lawnGeo = applyBakedVertexAO(
    new THREE.BoxGeometry(108, 0.45, 76),
    '#64b54a',
    -0.2,
    0.5,
    0.9,
  );
  const lawn = new THREE.Mesh(
    lawnGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true }),
  );
  lawn.position.y = 0.12;
  lawn.receiveShadow = true;
  park.add(lawn);

  // Cross walkways & central stone fountain
  const walkMat = new THREE.MeshStandardMaterial({
    color: '#d4cfc4',
    roughness: 0.88,
    flatShading: true,
  });
  const walkA = new THREE.Mesh(new THREE.BoxGeometry(110, 0.5, 6.5), walkMat);
  walkA.position.y = 0.14;
  walkA.receiveShadow = true;
  park.add(walkA);
  const walkB = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.5, 78), walkMat);
  walkB.position.y = 0.14;
  walkB.receiveShadow = true;
  park.add(walkB);

  const basin = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.8, 1.1, 14), walkMat);
  basin.position.y = 0.65;
  basin.castShadow = true;
  basin.receiveShadow = true;
  park.add(basin);

  const water = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 7.2, 0.3, 14),
    new THREE.MeshStandardMaterial({
      color: '#45c2de',
      roughness: 0.2,
      metalness: 0.1,
      flatShading: true,
    }),
  );
  water.position.y = 1.08;
  park.add(water);

  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.5, 3.6, 8), walkMat);
  spire.position.y = 2.1;
  spire.castShadow = true;
  park.add(spire);
  colliders.push({ x: px, z: pz, radius: 9.0 });

  // Park trees avoiding walkways and nearby roads
  const treePlacements: PropPlacement[] = [];
  for (let i = 0; i < 34; i++) {
    const lx = (rand() - 0.5) * 94;
    const lz = (rand() - 0.5) * 64;
    if (Math.abs(lx) < 8 || Math.abs(lz) < 8) continue;
    const cosR = Math.cos(Math.PI * 0.25);
    const sinR = Math.sin(Math.PI * 0.25);
    const wx = px + lx * cosR + lz * sinR;
    const wz = pz - lx * sinR + lz * cosR;
    if (getRoadProximity(wx, wz).distance < 10) continue;
    treePlacements.push({
      x: wx,
      y: getTerrainHeight(wx, wz),
      z: wz,
      scale: 1.05 + rand() * 0.45,
      yaw: rand() * Math.PI * 2,
    });
  }
  colliders.push(
    ...buildDeciduousTrees(
      parent,
      treePlacements,
      [new THREE.Color('#4ca647'), new THREE.Color('#5dbd52'), new THREE.Color('#78c456')],
      rand,
    ),
  );

  parent.add(park);
}

/** Builds the multi-lane Highway Toll Plaza straddling the South Downtown Expressway. */
function buildHighwayTollPlaza(parent: THREE.Group, colliders: CircleCollider[]): void {
  const [tx, tz] = bpToWorld(520, 398);
  const prox = getRoadProximity(tx, tz);
  if (prox.distance > HIGHWAY_HALF_WIDTH + 6) return;

  const baseY = prox.y;
  const yaw = -0.52; // Aligned perpendicular to the SE highway leg

  const plaza = new THREE.Group();
  plaza.name = 'HighwayTollPlaza';
  plaza.position.set(prox.closestX, baseY, prox.closestZ);
  plaza.rotation.y = yaw;

  const canopyMat = new THREE.MeshStandardMaterial({
    color: '#eef2f5',
    roughness: 0.72,
    flatShading: true,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: '#2b6cb0',
    roughness: 0.65,
    flatShading: true,
  });
  const boothMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.75,
    flatShading: true,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#3c7a9c',
    roughness: 0.15,
    metalness: 0.7,
    flatShading: true,
  });

  // Overhead canopy spanning all 4 lanes
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(22.5, 1.3, 6.4), canopyMat);
  canopy.position.y = 5.4;
  canopy.castShadow = true;
  plaza.add(canopy);

  const trim = new THREE.Mesh(new THREE.BoxGeometry(23.0, 0.5, 6.8), trimMat);
  trim.position.y = 6.1;
  plaza.add(trim);

  // 3 toll booth islands leaving wide driveable lanes between them
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  for (const bx of [-7.8, 0, 7.8]) {
    const island = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.45, 7.2), boothMat);
    island.position.set(bx, 0.2, 0);
    plaza.add(island);

    const booth = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.7, 2.8), boothMat);
    booth.position.set(bx, 1.55, 0);
    booth.castShadow = true;
    plaza.add(booth);

    const win = new THREE.Mesh(new THREE.BoxGeometry(1.32, 1.1, 1.8), glassMat);
    win.position.set(bx, 2.0, 0);
    plaza.add(win);

    const col = new THREE.Mesh(new THREE.BoxGeometry(0.65, 5.2, 0.65), boothMat);
    col.position.set(bx, 2.6, 1.8);
    col.castShadow = true;
    plaza.add(col);

    colliders.push({
      x: prox.closestX + bx * cosY,
      z: prox.closestZ - bx * sinY,
      radius: 1.4,
    });
  }

  parent.add(plaza);
}

/** Builds the Urban Gas Station matching downtown_midrise_civic_sheet.png. */
function buildUrbanGasStation(parent: THREE.Group, colliders: CircleCollider[]): void {
  const [gx, gz] = bpToWorld(534, 482);
  if (getRoadProximity(gx, gz).distance < 18) return;
  const baseY = getTerrainHeight(gx, gz);

  const station = new THREE.Group();
  station.name = 'UrbanGasStation';
  station.position.set(gx, baseY, gz);
  station.rotation.y = 0.45;

  const padMat = new THREE.MeshStandardMaterial({
    color: '#5c646d',
    roughness: 0.9,
    flatShading: true,
  });
  const creamMat = new THREE.MeshStandardMaterial({
    color: '#eae2d3',
    roughness: 0.85,
    flatShading: true,
  });
  const redMat = new THREE.MeshStandardMaterial({
    color: '#c84a3d',
    roughness: 0.78,
    flatShading: true,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#3f7ea3',
    roughness: 0.16,
    metalness: 0.72,
    flatShading: true,
  });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(24, 0.25, 18), padMat);
  pad.position.y = 0.1;
  pad.receiveShadow = true;
  station.add(pad);

  // Cantilevered canopy + 2 pump islands
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.75, 9.5), creamMat);
  canopy.position.set(-3.5, 4.8, 1.5);
  canopy.castShadow = true;
  station.add(canopy);
  const band = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.45, 9.8), redMat);
  band.position.set(-3.5, 5.25, 1.5);
  station.add(band);

  for (const px of [-6.2, -0.8]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.65, 4.6, 0.65), creamMat);
    col.position.set(px, 2.3, 1.5);
    col.castShadow = true;
    station.add(col);

    const pump = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.7, 2.2), redMat);
    pump.position.set(px, 0.95, 1.5);
    pump.castShadow = true;
    station.add(pump);
  }

  // Convenience store behind canopy
  const shop = new THREE.Mesh(new THREE.BoxGeometry(8.5, 4.2, 7.2), creamMat);
  shop.position.set(6.5, 2.1, -3.5);
  shop.castShadow = true;
  shop.receiveShadow = true;
  station.add(shop);

  const shopTrim = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.55, 7.5), redMat);
  shopTrim.position.set(6.5, 4.35, -3.5);
  station.add(shopTrim);

  const shopWin = new THREE.Mesh(new THREE.BoxGeometry(6.2, 2.4, 7.35), glassMat);
  shopWin.position.set(6.5, 1.8, -3.5);
  station.add(shopWin);

  colliders.push({ x: gx, z: gz, radius: 9.5 });
  parent.add(station);
}

/** Builds the Central Lake Island Villa / Shrine matching downtown_midrise_civic_sheet.png. */
function buildCentralIslandVilla(
  parent: THREE.Group,
  colliders: CircleCollider[],
  rand: () => number,
): void {
  const { x: ix, z: iz } = ISLAND_POS;
  const baseY = getTerrainHeight(ix, iz);

  const villa = new THREE.Group();
  villa.name = 'CentralIslandVilla';
  villa.position.set(ix, baseY - 0.3, iz);

  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#d8ceb9',
    roughness: 0.88,
    flatShading: true,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: '#d47448',
    roughness: 0.8,
    flatShading: true,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    color: '#f0e6d2',
    roughness: 0.85,
    flatShading: true,
  });

  // Retaining terrace + descending dock steps
  const terrace = new THREE.Mesh(new THREE.BoxGeometry(24, 3.2, 20), stoneMat);
  terrace.position.y = 0.6;
  terrace.castShadow = true;
  terrace.receiveShadow = true;
  villa.add(terrace);

  const steps = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.2, 7.5), stoneMat);
  steps.position.set(0, -0.4, 12.2);
  steps.receiveShadow = true;
  villa.add(steps);

  // Pavilion body & hipped terracotta roof
  const body = new THREE.Mesh(new THREE.BoxGeometry(12.5, 5.4, 10.5), wallMat);
  body.position.y = 4.9;
  body.castShadow = true;
  body.receiveShadow = true;
  villa.add(body);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(9.8, 4.6, 4), roofMat);
  roof.rotation.y = Math.PI * 0.25;
  roof.position.y = 9.8;
  roof.castShadow = true;
  villa.add(roof);

  // Cypress / pine accents around the island terrace
  const pines: PropPlacement[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const dist = 18 + rand() * 8;
    const tx = ix + Math.cos(a) * dist;
    const tz = iz + Math.sin(a) * dist;
    const ty = getTerrainHeight(tx, tz);
    if (ty > 0.6) {
      pines.push({ x: tx, y: ty, z: tz, scale: 1.4 + rand() * 0.5, yaw: rand() * Math.PI * 2 });
    }
  }
  colliders.push(
    ...buildPineTrees(
      parent,
      pines,
      { palette: [new THREE.Color('#3b7a44'), new THREE.Color('#4a9150')] },
      rand,
    ),
  );
  colliders.push({ x: ix, z: iz, radius: 13.5 });

  parent.add(villa);
}

/** Builds all Zone 01 Downtown hero landmarks and Central Lake Island Villa. */
export function buildDowntownLandmarks(parent: THREE.Group): CircleCollider[] {
  const colliders: CircleCollider[] = [];
  const rand = createSeededRandom(2026);

  buildSportsStadium(parent, colliders);
  buildCentralPark(parent, colliders, rand);
  buildHighwayTollPlaza(parent, colliders);
  buildUrbanGasStation(parent, colliders);
  buildCentralIslandVilla(parent, colliders, rand);

  return colliders;
}
