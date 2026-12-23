import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { getTerrainHeight, LIGHTHOUSE_HEADLAND } from '../../terrainMath';

interface CoastLandmarksRig {
  colliders: CircleCollider[];
  update: (elapsed: number, reducedMotion: boolean) => void;
}

/** Builds the coastal Lighthouse with a rotating volumetric light beam and keeper's cottage on the headland. */
export function createCoastLandmarks(scene: THREE.Scene): CoastLandmarksRig {
  const group = new THREE.Group();
  group.name = 'CoastLandmarks';
  const colliders: CircleCollider[] = [];

  const lx = LIGHTHOUSE_HEADLAND.x;
  const lz = LIGHTHOUSE_HEADLAND.z;
  const baseY = getTerrainHeight(lx, lz);

  const lighthouse = new THREE.Group();
  lighthouse.position.set(lx, baseY - 0.3, lz);

  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#888a8f',
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: '#f4f5f7',
    roughness: 0.78,
    metalness: 0.02,
    flatShading: true,
  });
  const redMat = new THREE.MeshStandardMaterial({
    color: '#d9483b',
    roughness: 0.75,
    metalness: 0.05,
    flatShading: true,
  });
  const darkIronMat = new THREE.MeshStandardMaterial({
    color: '#2c3540',
    roughness: 0.55,
    metalness: 0.45,
    flatShading: true,
  });
  const lanternGlassMat = new THREE.MeshStandardMaterial({
    color: '#fff4b8',
    emissive: '#ffdc64',
    emissiveIntensity: 1.6,
    roughness: 0.2,
    metalness: 0.1,
    flatShading: true,
  });

  // Stone foundation plinth
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(4.0, 4.7, 1.8, 8), stoneMat);
  plinth.position.y = 0.9;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  lighthouse.add(plinth);

  // Tapered alternating red & white tower segments
  const tiers: { h: number; rBot: number; rTop: number; mat: THREE.Material }[] = [
    { h: 3.4, rBot: 3.1, rTop: 2.7, mat: whiteMat },
    { h: 3.0, rBot: 2.7, rTop: 2.35, mat: redMat },
    { h: 3.0, rBot: 2.35, rTop: 2.02, mat: whiteMat },
    { h: 2.6, rBot: 2.02, rTop: 1.75, mat: redMat },
    { h: 2.2, rBot: 1.75, rTop: 1.56, mat: whiteMat },
  ];

  let yCursor = 1.8;
  for (const tier of tiers) {
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(tier.rTop, tier.rBot, tier.h, 8),
      tier.mat,
    );
    seg.position.y = yCursor + tier.h * 0.5;
    seg.castShadow = true;
    seg.receiveShadow = true;
    lighthouse.add(seg);
    yCursor += tier.h;
  }

  // Observation gallery deck + railing
  const gallery = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.05, 0.45, 8), darkIronMat);
  gallery.position.y = yCursor + 0.22;
  gallery.castShadow = true;
  lighthouse.add(gallery);

  const railRing = new THREE.Mesh(
    new THREE.CylinderGeometry(2.28, 2.28, 0.12, 8, 1, true),
    darkIronMat,
  );
  railRing.position.y = yCursor + 0.95;
  lighthouse.add(railRing);

  const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.65, 5);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const post = new THREE.Mesh(postGeo, darkIronMat);
    post.position.set(Math.cos(a) * 2.22, yCursor + 0.65, Math.sin(a) * 2.22);
    lighthouse.add(post);
  }

  // Lantern room & roof cap
  const lanternY = yCursor + 1.35;
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.22, 1.8, 8), lanternGlassMat);
  lantern.position.y = lanternY;
  lighthouse.add(lantern);

  const roofCap = new THREE.Mesh(new THREE.ConeGeometry(1.65, 1.55, 8), redMat);
  roofCap.position.y = lanternY + 1.65;
  roofCap.castShadow = true;
  lighthouse.add(roofCap);

  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.12, 0.9, 6), darkIronMat);
  spire.position.y = lanternY + 2.7;
  lighthouse.add(spire);

  // Rotating volumetric beacon beams
  const beaconPivot = new THREE.Group();
  beaconPivot.position.y = lanternY;
  const beamGeo = new THREE.ConeGeometry(4.2, 34, 12, 1, true);
  beamGeo.translate(0, -17, 0);
  beamGeo.rotateX(-Math.PI / 2);

  const beamMat = new THREE.MeshBasicMaterial({
    color: '#fff2a6',
    transparent: true,
    opacity: 0.15,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: true,
  });

  const beamA = new THREE.Mesh(beamGeo, beamMat);
  beamA.rotation.x = 0.09;
  beaconPivot.add(beamA);

  const beamB = new THREE.Mesh(beamGeo, beamMat);
  beamB.rotation.y = Math.PI;
  beamB.rotation.x = -0.09;
  beaconPivot.add(beamB);

  lighthouse.add(beaconPivot);
  group.add(lighthouse);
  colliders.push({ x: lx, z: lz, radius: 4.5 });

  // Small keeper's cottage beside the lighthouse
  const cx = lx - 7.5;
  const cz = lz - 6.0;
  const cottageY = getTerrainHeight(cx, cz);
  const cottage = new THREE.Group();
  cottage.position.set(cx, cottageY - 0.15, cz);
  cottage.rotation.y = 0.55;

  const walls = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.2, 3.4), whiteMat);
  walls.position.y = 1.1;
  walls.castShadow = true;
  walls.receiveShadow = true;
  cottage.add(walls);

  const cottageRoof = new THREE.Mesh(new THREE.ConeGeometry(3.3, 1.7, 4), redMat);
  cottageRoof.position.y = 3.05;
  cottageRoof.rotation.y = Math.PI / 4;
  cottageRoof.castShadow = true;
  cottage.add(cottageRoof);

  const door = new THREE.Mesh(new THREE.BoxGeometry(0.82, 1.4, 0.1), darkIronMat);
  door.position.set(0, 0.72, 1.73);
  cottage.add(door);

  for (const wx of [-1.25, 1.25]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.65, 0.08), lanternGlassMat);
    win.position.set(wx, 1.25, 1.72);
    cottage.add(win);
  }
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.2, 0.45), stoneMat);
  chimney.position.set(1.1, 3.0, -0.7);
  chimney.castShadow = true;
  cottage.add(chimney);

  group.add(cottage);
  colliders.push({ x: cx, z: cz, radius: 2.75 });

  scene.add(group);

  return {
    colliders,
    update(elapsed, reducedMotion) {
      if (!reducedMotion) {
        beaconPivot.rotation.y = elapsed * 0.65;
      }
    },
  };
}
