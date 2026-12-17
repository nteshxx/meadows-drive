import * as THREE from 'three';
import type { CircleCollider } from '../../../types/world';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import { bpToWorld, getRoadProximity, getTerrainHeight } from '../../terrainMath';
import { applyBakedVertexAO } from '../downtown-region/skyscrapers';

/** Builds traditional rural windmills with rotating timber-and-canvas lattice sails. */
export function buildWindmills(parent: THREE.Group, colliders: CircleCollider[]): THREE.Group[] {
  const rotors: THREE.Group[] = [];
  const positions: [number, number, number][] = [
    [588, 392, -0.4],
    [648, 412, 0.25],
  ];

  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#e6dfd1',
    roughness: 0.88,
    flatShading: true,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#875734',
    roughness: 0.86,
    flatShading: true,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: '#b5563c',
    roughness: 0.82,
    flatShading: true,
  });
  const sailMat = new THREE.MeshStandardMaterial({
    color: '#f5efe2',
    roughness: 0.85,
    flatShading: true,
  });

  for (const [bpX, bpY, yaw] of positions) {
    const [wx, wz] = bpToWorld(bpX, bpY);
    if (getRoadProximity(wx, wz).distance < 13) continue;
    const baseY = getTerrainHeight(wx, wz);

    const mill = new THREE.Group();
    mill.name = 'CountryWindmill';
    mill.position.set(wx, baseY - 0.2, wz);
    mill.rotation.y = yaw;

    const base = new THREE.Mesh(new THREE.CylinderGeometry(5.0, 5.8, 3.2, 8), stoneMat);
    base.position.y = 1.6;
    base.castShadow = true;
    base.receiveShadow = true;
    mill.add(base);

    const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.9, 13.5, 8), stoneMat);
    tower.position.y = 9.8;
    tower.castShadow = true;
    tower.receiveShadow = true;
    mill.add(tower);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(4.0, 3.6, 8), roofMat);
    cap.position.y = 18.2;
    cap.castShadow = true;
    mill.add(cap);

    // Upper wooden walkway gallery
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 0.5, 8), woodMat);
    gallery.position.y = 11.4;
    mill.add(gallery);

    // Rotating 4-blade sail hub
    const rotorPivot = new THREE.Group();
    rotorPivot.position.set(0, 15.2, 3.6);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 1.8, 8), woodMat);
    hub.rotation.x = Math.PI * 0.5;
    rotorPivot.add(hub);

    for (let b = 0; b < 4; b++) {
      const armPivot = new THREE.Group();
      armPivot.rotation.z = (b * Math.PI) / 2;

      const spar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 10.5, 0.35), woodMat);
      spar.position.y = 5.2;
      spar.castShadow = true;
      armPivot.add(spar);

      const canvas = new THREE.Mesh(new THREE.BoxGeometry(2.1, 8.2, 0.12), sailMat);
      canvas.position.set(1.15, 6.0, 0.08);
      canvas.rotation.y = 0.14;
      canvas.castShadow = true;
      armPivot.add(canvas);

      rotorPivot.add(armPivot);
    }

    mill.add(rotorPivot);
    rotors.push(rotorPivot);
    parent.add(mill);
    colliders.push({ x: wx, z: wz, radius: 6.2 });
  }

  return rotors;
}

/** Builds Red Barns, Grain Silos, and the Rural Village Church with Steeple. */
export function buildFarmBarnsAndChurch(parent: THREE.Group, colliders: CircleCollider[]): void {
  const group = new THREE.Group();
  group.name = 'FarmlandBarnsAndChurch';

  const redGeos: THREE.BufferGeometry[] = [];
  const whiteGeos: THREE.BufferGeometry[] = [];
  const siloGeos: THREE.BufferGeometry[] = [];
  const slateGeos: THREE.BufferGeometry[] = [];

  const barnSpots: [number, number, number][] = [
    [682, 412, -0.35],
    [622, 342, 0.4],
    [615, 258, -0.15],
  ];

  for (const [bpX, bpY, yaw] of barnSpots) {
    const [bx, bz] = bpToWorld(bpX, bpY);
    if (getRoadProximity(bx, bz).distance < 15) continue;
    const baseY = getTerrainHeight(bx, bz);

    const root = new THREE.Matrix4().compose(
      new THREE.Vector3(bx, baseY - 0.15, bz),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)),
      new THREE.Vector3(1, 1, 1),
    );

    const pushBox = (
      bucket: THREE.BufferGeometry[],
      lx: number,
      ly: number,
      lz: number,
      sx: number,
      sy: number,
      sz: number,
      hex: string,
    ): void => {
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      geo.applyMatrix4(
        new THREE.Matrix4().multiplyMatrices(root, new THREE.Matrix4().makeTranslation(lx, ly, lz)),
      );
      bucket.push(applyBakedVertexAO(geo, hex, baseY, 6, 0.72));
    };

    // Main red barn body + pitched dark roof + white barn doors
    pushBox(redGeos, 0, 3.2, 0, 11.5, 6.4, 15.0, '#bd4235');
    pushBox(whiteGeos, 0, 2.3, 7.6, 4.4, 4.2, 0.3, '#f2ede2');
    const roof = new THREE.ConeGeometry(8.8, 15.8, 3);
    roof.rotateX(Math.PI * 0.5);
    roof.rotateZ(Math.PI / 6);
    roof.applyMatrix4(
      new THREE.Matrix4().multiplyMatrices(
        root,
        new THREE.Matrix4().compose(
          new THREE.Vector3(0, 7.8, 0),
          new THREE.Quaternion(),
          new THREE.Vector3(1.15, 0.65, 1),
        ),
      ),
    );
    slateGeos.push(applyBakedVertexAO(roof, '#4e5259', baseY, 9, 0.8));

    // Adjacent cylindrical grain silo with domed cap
    const siloBody = new THREE.CylinderGeometry(2.6, 2.6, 11.5, 10);
    siloBody.translate(8.4, 5.75, -3.0);
    siloBody.applyMatrix4(root);
    siloGeos.push(applyBakedVertexAO(siloBody, '#b9c0c7', baseY, 8, 0.75));

    const siloCap = new THREE.SphereGeometry(2.6, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.52);
    siloCap.translate(8.4, 11.4, -3.0);
    siloCap.applyMatrix4(root);
    siloGeos.push(applyBakedVertexAO(siloCap, '#cfd5dc', baseY, 10, 0.88));

    colliders.push({ x: bx, z: bz, radius: 9.2 });
  }

  // Rural Village Church with Steeple at bp (652, 224)
  const [cx, cz] = bpToWorld(652, 224);
  if (getRoadProximity(cx, cz).distance >= 14) {
    const baseY = getTerrainHeight(cx, cz);
    const root = new THREE.Matrix4().compose(
      new THREE.Vector3(cx, baseY - 0.15, cz),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.45, 0)),
      new THREE.Vector3(1, 1, 1),
    );
    const pushChurchBox = (
      bucket: THREE.BufferGeometry[],
      lx: number,
      ly: number,
      lz: number,
      sx: number,
      sy: number,
      sz: number,
      hex: string,
    ): void => {
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      geo.applyMatrix4(
        new THREE.Matrix4().multiplyMatrices(root, new THREE.Matrix4().makeTranslation(lx, ly, lz)),
      );
      bucket.push(applyBakedVertexAO(geo, hex, baseY, 6, 0.75));
    };

    pushChurchBox(whiteGeos, 0, 3.6, 0, 9.5, 7.2, 16.5, '#f2eee4');
    pushChurchBox(whiteGeos, 0, 9.5, 5.2, 4.4, 7.5, 4.4, '#f2eee4');

    const naveRoof = new THREE.ConeGeometry(7.2, 17.2, 3);
    naveRoof.rotateX(Math.PI * 0.5);
    naveRoof.rotateZ(Math.PI / 6);
    naveRoof.applyMatrix4(
      new THREE.Matrix4().multiplyMatrices(
        root,
        new THREE.Matrix4().compose(
          new THREE.Vector3(0, 8.6, 0),
          new THREE.Quaternion(),
          new THREE.Vector3(1.15, 0.6, 1),
        ),
      ),
    );
    slateGeos.push(applyBakedVertexAO(naveRoof, '#434a54', baseY, 10, 0.85));

    const spire = new THREE.ConeGeometry(2.6, 8.5, 4);
    spire.rotateY(Math.PI * 0.25);
    spire.translate(0, 17.4, 5.2);
    spire.applyMatrix4(root);
    slateGeos.push(applyBakedVertexAO(spire, '#3a414a', baseY, 16, 0.9));

    colliders.push({ x: cx, z: cz, radius: 9.0 });
  }

  const addMerged = (geos: THREE.BufferGeometry[], roughness: number, metalness = 0.04): void => {
    const merged = mergeAndDisposeGeometries(geos);
    if (!merged) return;
    const mesh = new THREE.Mesh(
      merged,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness,
        metalness,
        flatShading: true,
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  addMerged(redGeos, 0.86);
  addMerged(whiteGeos, 0.88);
  addMerged(siloGeos, 0.45, 0.45);
  addMerged(slateGeos, 0.84);

  parent.add(group);
}
