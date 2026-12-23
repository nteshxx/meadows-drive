import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import {
  getTerrainHeight,
  MOUNTAIN_OVERLOOK,
  ROAD_BASE_Y,
  TUNNEL_CEILING_CLEARANCE,
  TUNNEL_FLOOR_Y,
  TUNNEL_PORTAL_HALF_X,
  TUNNEL_Z,
} from '../../terrainMath';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Builds the arched stone Hill Tunnel, mountain ridge cap, and Mountain Overlook monument. */
export function createMountainLandmarks(scene: THREE.Scene): {
  colliders: CircleCollider[];
  update: (carX: number, carZ: number) => void;
} {
  const group = new THREE.Group();
  group.name = 'MountainLandmarks';
  const colliders: CircleCollider[] = [];

  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#767c83',
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  });

  const darkStoneMat = new THREE.MeshStandardMaterial({
    color: '#464c54',
    roughness: 0.95,
    metalness: 0.05,
    flatShading: true,
    side: THREE.DoubleSide,
  });

  const portalAccentMat = new THREE.MeshStandardMaterial({
    color: '#9ba1a8',
    roughness: 0.88,
    metalness: 0.05,
    flatShading: true,
  });

  const lanternGlowMat = new THREE.MeshStandardMaterial({
    color: '#fff1b5',
    emissive: '#ffbf54',
    emissiveIntensity: 1.5,
    roughness: 0.25,
    metalness: 0.05,
    flatShading: true,
  });

  // Interior arched tunnel barrel vault spanning [-TUNNEL_PORTAL_HALF_X, +TUNNEL_PORTAL_HALF_X]
  const tunnelLen = TUNNEL_PORTAL_HALF_X * 2 + 1.2;
  const vaultRadius = 4.75;
  const vaultBaseOffset = 0.75;
  const vaultGeo = new THREE.CylinderGeometry(
    vaultRadius,
    vaultRadius,
    tunnelLen,
    14,
    1,
    true,
    0,
    Math.PI,
  );
  // Rotate +90deg around Z so cylinder axis runs along X and half-circle arch opens downward (-Y)
  vaultGeo.rotateZ(Math.PI * 0.5);

  const vaultMesh = new THREE.Mesh(vaultGeo, darkStoneMat);
  vaultMesh.position.set(0, TUNNEL_FLOOR_Y + vaultBaseOffset, TUNNEL_Z);
  vaultMesh.receiveShadow = true;
  group.add(vaultMesh);

  // Side base curb walls connecting floor to arch springline inside the tunnel bore
  const wallGeo = new THREE.BoxGeometry(tunnelLen, 1.15, 0.75);
  for (const side of [-1, 1] as const) {
    const wall = new THREE.Mesh(wallGeo, darkStoneMat);
    wall.position.set(0, TUNNEL_FLOOR_Y + 0.52, TUNNEL_Z + side * (vaultRadius - 0.15));
    wall.receiveShadow = true;
    group.add(wall);
  }

  // Interior warm wall lanterns + single centered fill light (no shadow casting for FPS)
  const lanternGeo = new THREE.BoxGeometry(0.45, 0.3, 0.22);
  for (let x = -18; x <= 18; x += 9) {
    for (const side of [-1, 1] as const) {
      const lantern = new THREE.Mesh(lanternGeo, lanternGlowMat);
      lantern.position.set(x, TUNNEL_FLOOR_Y + 2.85, TUNNEL_Z + side * 4.25);
      group.add(lantern);
    }
  }

  const tunnelLight = new THREE.PointLight('#ffcf7a', 18, 42, 1.3);
  tunnelLight.position.set(0, TUNNEL_FLOOR_Y + TUNNEL_CEILING_CLEARANCE - 0.9, TUNNEL_Z);
  tunnelLight.castShadow = false;
  group.add(tunnelLight);

  // Solid arched stone portal facades at West (-24) and East (+24)
  const portalHalfSpan = 8.4;
  const portalHeight = 7.8;
  const portalDepth = 2.6;
  const portalShape = new THREE.Shape();
  portalShape.moveTo(-portalHalfSpan, -0.6);
  portalShape.lineTo(-vaultRadius, -0.6);
  portalShape.lineTo(-vaultRadius, vaultBaseOffset);
  portalShape.absarc(0, vaultBaseOffset, vaultRadius, Math.PI, 0, true);
  portalShape.lineTo(vaultRadius, -0.6);
  portalShape.lineTo(portalHalfSpan, -0.6);
  portalShape.lineTo(portalHalfSpan, portalHeight);
  portalShape.lineTo(-portalHalfSpan, portalHeight);
  portalShape.closePath();

  const portalFacadeGeo = new THREE.ExtrudeGeometry(portalShape, {
    depth: portalDepth,
    bevelEnabled: false,
    curveSegments: 14,
  });
  portalFacadeGeo.translate(0, 0, -portalDepth * 0.5);
  portalFacadeGeo.rotateY(Math.PI * 0.5);

  const archTrimEastGeo = new THREE.RingGeometry(
    vaultRadius - 0.05,
    vaultRadius + 0.55,
    14,
    1,
    0,
    Math.PI,
  );
  archTrimEastGeo.rotateY(Math.PI * 0.5);

  const archTrimWestGeo = archTrimEastGeo.clone();
  archTrimWestGeo.rotateY(Math.PI);

  for (const dir of [-1, 1] as const) {
    const px = dir * TUNNEL_PORTAL_HALF_X;
    const portalGroup = new THREE.Group();
    portalGroup.position.set(px, TUNNEL_FLOOR_Y, TUNNEL_Z);

    const facade = new THREE.Mesh(portalFacadeGeo, stoneMat);
    facade.castShadow = true;
    facade.receiveShadow = true;
    portalGroup.add(facade);

    // Top coping stone ledge & arch collar on outer face
    const coping = new THREE.Mesh(
      new THREE.BoxGeometry(portalDepth + 0.35, 0.55, portalHalfSpan * 2 + 0.4),
      portalAccentMat,
    );
    coping.position.set(0, portalHeight + 0.15, 0);
    coping.castShadow = true;
    coping.receiveShadow = true;
    portalGroup.add(coping);

    const trim = new THREE.Mesh(dir > 0 ? archTrimEastGeo : archTrimWestGeo, portalAccentMat);
    trim.position.set(dir * (portalDepth * 0.5 + 0.03), vaultBaseOffset, 0);
    portalGroup.add(trim);

    const keystone = new THREE.Mesh(
      new THREE.BoxGeometry(portalDepth + 0.3, 1.0, 1.8),
      portalAccentMat,
    );
    keystone.position.set(dir * 0.15, vaultBaseOffset + vaultRadius + 0.45, 0);
    portalGroup.add(keystone);

    // Portal mouth colliders flanking the tunnel road
    for (const side of [-1, 1] as const) {
      colliders.push({
        x: px,
        z: TUNNEL_Z + side * 5.6,
        radius: 1.55,
      });
    }

    group.add(portalGroup);
  }

  // Solid faceted mountain ridge cap tucked cleanly inside the thick stone portal facades
  const capW = TUNNEL_PORTAL_HALF_X * 2 - 0.8;
  const capD = 26;
  const capBase = new THREE.PlaneGeometry(capW, capD, 20, 14);
  capBase.rotateX(-Math.PI / 2);
  const capPos = capBase.attributes.position;
  if (capPos) {
    const portalTopY = TUNNEL_FLOOR_Y + portalHeight;
    for (let i = 0; i < capPos.count; i++) {
      const lx = capPos.getX(i);
      const lz = capPos.getZ(i);
      const xNorm = Math.min(1, Math.abs(lx) / (capW * 0.5));
      const zNorm = Math.min(1, Math.abs(lz) / (capD * 0.5));
      const terrainY = getTerrainHeight(lx, TUNNEL_Z + lz);

      const archLift = (1 - xNorm * xNorm * 0.92) * (1 - zNorm * zNorm * 0.38);
      const ridgeNoise = Math.sin(lx * 0.28 + lz * 0.21) * 0.75 + Math.cos(lx * 0.19) * 0.45;
      let ridgeY = portalTopY - 0.55 + archLift * 9.6 + ridgeNoise * (1 - xNorm * 0.85);
      // Keep ends neatly tucked below the stone coping stone & behind portal walls
      if (xNorm > 0.75) {
        const endT = smoothstep(0.75, 1.0, xNorm);
        ridgeY = Math.min(ridgeY, portalTopY - 0.35 + (1 - endT) * 2.2);
      }

      const zBlend = 1 - smoothstep(8.2, 13.0, Math.abs(lz));
      const worldY = Math.max(ridgeY, terrainY) * zBlend + (terrainY - 0.25) * (1 - zBlend);
      const minVaultClearY =
        Math.abs(lz) < 5.2 ? TUNNEL_FLOOR_Y + vaultBaseOffset + vaultRadius + 0.85 : -Infinity;
      capPos.setY(i, Math.max(minVaultClearY, worldY));
    }
  }
  const capGeo = capBase.toNonIndexed();
  capBase.dispose();
  capGeo.computeVertexNormals();

  const cPos = capGeo.attributes.position;
  if (cPos) {
    const colors = new Float32Array(cPos.count * 3);
    const hillGreen = new THREE.Color('#4aa248');
    const rockGray = new THREE.Color('#7f858b');
    const triColor = new THREE.Color();
    for (let i = 0; i < cPos.count; i += 3) {
      const avgY = (cPos.getY(i) + cPos.getY(i + 1) + cPos.getY(i + 2)) / 3;
      const t = Math.max(0, Math.min(1, (avgY - 9.5) / 6.5));
      triColor.copy(hillGreen).lerp(rockGray, t);
      for (let v = 0; v < 3; v++) {
        const idx = (i + v) * 3;
        colors[idx] = triColor.r;
        colors[idx + 1] = triColor.g;
        colors[idx + 2] = triColor.b;
      }
    }
    capGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  const capMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
    flatShading: true,
  });
  const capMesh = new THREE.Mesh(capGeo, capMat);
  capMesh.position.set(0, 0, TUNNEL_Z);
  capMesh.castShadow = true;
  capMesh.receiveShadow = true;
  group.add(capMesh);

  // Mountain Overlook alpine observation terrace + stepped cairn obelisk + beacon crystal
  const overlookGroup = new THREE.Group();
  overlookGroup.position.set(
    MOUNTAIN_OVERLOOK.x,
    MOUNTAIN_OVERLOOK.y - ROAD_BASE_Y - 0.08,
    MOUNTAIN_OVERLOOK.z,
  );

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.1, 0.55, 8), stoneMat);
  plinth.position.y = 0.28;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  overlookGroup.add(plinth);

  const upperPlinth = new THREE.Mesh(
    new THREE.CylinderGeometry(1.45, 1.85, 0.65, 8),
    portalAccentMat,
  );
  upperPlinth.position.y = 0.86;
  upperPlinth.castShadow = true;
  overlookGroup.add(upperPlinth);

  const obelisk = new THREE.Mesh(new THREE.ConeGeometry(0.75, 3.6, 4), portalAccentMat);
  obelisk.position.y = 2.95;
  obelisk.rotation.y = Math.PI / 4;
  obelisk.castShadow = true;
  overlookGroup.add(obelisk);

  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), lanternGlowMat);
  crystal.position.y = 4.95;
  overlookGroup.add(crystal);

  const bollardGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.65, 6);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const bollard = new THREE.Mesh(bollardGeo, stoneMat);
    bollard.position.set(Math.cos(a) * 2.45, 0.75, Math.sin(a) * 2.45);
    bollard.castShadow = true;
    overlookGroup.add(bollard);
  }

  group.add(overlookGroup);
  colliders.push({ x: MOUNTAIN_OVERLOOK.x, z: MOUNTAIN_OVERLOOK.z, radius: 2.95 });

  scene.add(group);
  return {
    colliders,
    update(carX, carZ) {
      const dz = carZ - TUNNEL_Z;
      tunnelLight.visible = carX * carX + dz * dz < 95 * 95;
    },
  };
}
