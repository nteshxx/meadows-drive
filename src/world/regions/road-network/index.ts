import * as THREE from 'three';
import type { CircleCollider, WallCollider } from '../../../types/world';
import { mergeAndDisposeGeometries } from '../../shared/geometryMerge';
import {
  addGuardrailAlongSamples,
  addSplineBridgeSupports,
  collectDashedLineMatrices,
  createCurbGeometry,
  createRibbonGeometry,
  createSolidStripeGeometry,
} from '../../shared/roadBuilder';
import { buildHighwayGantries, type HighwayGantrySpec } from '../../shared/signageBuilder';
import { bpToWorld, CURB_WIDTH } from '../../terrainMath';
import type { RegionDefinition } from '../types';
import { buildBridgesAndTunnels } from './bridges';
import { ensureWorldRoadNetwork } from './splines';

/** Builds the complete 4000m road, expressway, dirt trail, bridge, tunnel, and signage network. */
export const roadNetworkRegion: RegionDefinition = {
  id: 'highway',
  name: 'Road Network',
  build(scene) {
    const group = new THREE.Group();
    group.name = 'RoadNetwork';

    const { specs, bridges, tunnels } = ensureWorldRoadNetwork();

    const colliders: CircleCollider[] = [];
    const wallColliders: WallCollider[] = [];

    const asphaltGeos: THREE.BufferGeometry[] = [];
    const dirtGeos: THREE.BufferGeometry[] = [];
    const portGeos: THREE.BufferGeometry[] = [];
    const curbGeos: THREE.BufferGeometry[] = [];
    const yellowStripeGeos: THREE.BufferGeometry[] = [];
    const railGeos: THREE.BufferGeometry[] = [];
    const slabGeos: THREE.BufferGeometry[] = [];
    const pierGeos: THREE.BufferGeometry[] = [];

    const dashMatrices: THREE.Matrix4[] = [];
    const postMatrices: THREE.Matrix4[] = [];

    for (const spec of specs) {
      const { samples, closed, halfWidth, surface, isTunnel = false } = spec;
      if (samples.length < 2) continue;

      const ribbon = createRibbonGeometry(samples, closed, -halfWidth, halfWidth, 0.02, 2);
      if (surface === 'dirt') {
        dirtGeos.push(ribbon);
      } else if (surface === 'port') {
        portGeos.push(ribbon);
      } else {
        asphaltGeos.push(ribbon);
      }

      if (surface !== 'dirt' && !isTunnel) {
        curbGeos.push(
          createCurbGeometry(samples, closed, halfWidth, -1, 0.025, undefined, CURB_WIDTH),
        );
        curbGeos.push(
          createCurbGeometry(samples, closed, halfWidth, 1, 0.025, undefined, CURB_WIDTH),
        );
      }

      if (surface === 'highway') {
        // Double-yellow center line + 2 dashed white lane dividers
        yellowStripeGeos.push(createSolidStripeGeometry(samples, closed, -0.18, 0.09, 0.048));
        yellowStripeGeos.push(createSolidStripeGeometry(samples, closed, 0.18, 0.09, 0.048));
        collectDashedLineMatrices(dashMatrices, samples, closed, {
          lateralOffset: -halfWidth * 0.5,
          spacing: 8.5,
        });
        collectDashedLineMatrices(dashMatrices, samples, closed, {
          lateralOffset: halfWidth * 0.5,
          spacing: 8.5,
        });

        // Outer guardrails on elevated bridge spans and alpine/coastal highway curves
        const isElevatedOrBridge = (a: (typeof samples)[number], b: (typeof samples)[number]) =>
          a.isBridge && b.isBridge;
        addGuardrailAlongSamples(
          railGeos,
          postMatrices,
          samples,
          closed,
          -(halfWidth + 0.3),
          isElevatedOrBridge,
          wallColliders,
        );
        addGuardrailAlongSamples(
          railGeos,
          postMatrices,
          samples,
          closed,
          halfWidth + 0.3,
          isElevatedOrBridge,
          wallColliders,
        );
      } else if (surface === 'road' || surface === 'tunnel') {
        collectDashedLineMatrices(dashMatrices, samples, closed, {
          lateralOffset: 0,
          spacing: 7.5,
        });
      }

      // Bridge slabs & piers for all bridge spans
      if (!isTunnel) {
        addSplineBridgeSupports(
          samples,
          closed,
          halfWidth,
          slabGeos,
          pierGeos,
          undefined,
          colliders,
        );
      }
    }

    const addSurfaceLayer = (
      geos: THREE.BufferGeometry[],
      color: string,
      roughness: number,
      metalness = 0.04,
      castShadow = false,
    ): void => {
      const merged = mergeAndDisposeGeometries(geos);
      if (!merged) return;
      const mat = new THREE.MeshStandardMaterial({
        color,
        roughness,
        metalness,
        flatShading: true,
      });
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      group.add(mesh);
    };

    addSurfaceLayer(asphaltGeos, '#434a54', 0.88, 0.05);
    addSurfaceLayer(dirtGeos, '#b48758', 0.96, 0.02);
    addSurfaceLayer(portGeos, '#7b848d', 0.9, 0.05);
    addSurfaceLayer(curbGeos, '#c7ccd1', 0.85, 0.03);
    addSurfaceLayer(yellowStripeGeos, '#f0ba37', 0.65, 0.04);
    addSurfaceLayer(railGeos, '#cbd4de', 0.45, 0.55, true);
    addSurfaceLayer(slabGeos, '#878f98', 0.85, 0.05, true);
    addSurfaceLayer(pierGeos, '#9fa6ae', 0.88, 0.03, true);

    // Instanced dashed lane stripes
    if (dashMatrices.length > 0) {
      const dashGeo = new THREE.BoxGeometry(0.24, 0.03, 3.2);
      const dashMat = new THREE.MeshStandardMaterial({ color: '#f3f5f7', roughness: 0.7 });
      const dashInst = new THREE.InstancedMesh(dashGeo, dashMat, dashMatrices.length);
      dashInst.receiveShadow = true;
      for (let i = 0; i < dashMatrices.length; i++) {
        const m = dashMatrices[i];
        if (m) dashInst.setMatrixAt(i, m);
      }
      dashInst.instanceMatrix.needsUpdate = true;
      group.add(dashInst);
    }

    // Instanced guardrail posts
    if (postMatrices.length > 0) {
      const postGeo = new THREE.BoxGeometry(0.14, 0.68, 0.14);
      const postMat = new THREE.MeshStandardMaterial({
        color: '#88939e',
        roughness: 0.5,
        metalness: 0.5,
      });
      const postInst = new THREE.InstancedMesh(postGeo, postMat, postMatrices.length);
      postInst.castShadow = true;
      for (let i = 0; i < postMatrices.length; i++) {
        const m = postMatrices[i];
        if (m) postInst.setMatrixAt(i, m);
      }
      postInst.instanceMatrix.needsUpdate = true;
      group.add(postInst);
    }

    scene.add(group);

    // Hero bridges & mountain tunnel portals
    const bridgeResult = buildBridgesAndTunnels(scene, bridges, tunnels);
    colliders.push(...bridgeResult.colliders);
    wallColliders.push(...bridgeResult.wallColliders);

    // Overhead highway gantries at major expressway interchanges
    const [gNorthX, gNorthZ] = bpToWorld(580, 795);
    const [gEastX, gEastZ] = bpToWorld(648, 575);
    const [gSouthX, gSouthZ] = bpToWorld(552, 355);
    const [gWestX, gWestZ] = bpToWorld(315, 360);

    const gantrySpecs: HighwayGantrySpec[] = [
      {
        x: gNorthX,
        z: gNorthZ,
        yaw: 0.18,
        columns: { left: 'Alpine Peaks', center: 'Downtown', right: 'Castle' },
        backColumns: { left: 'Castle', center: 'North Pass', right: 'Alpine' },
      },
      {
        x: gEastX,
        z: gEastZ,
        yaw: Math.PI * 0.5,
        columns: { left: 'Desert Canyon', center: 'Cargo Port', right: 'Castle' },
        backColumns: { left: 'Coast', center: 'Downtown', right: 'Alpine' },
      },
      {
        x: gSouthX,
        z: gSouthZ,
        yaw: -0.35,
        columns: { left: 'Farmland', center: 'Coast & Desert', right: 'Downtown' },
        backColumns: { left: 'Alpine', center: 'Metropolis', right: 'Port' },
      },
      {
        x: gWestX,
        z: gWestZ,
        yaw: -0.68,
        columns: { left: 'Coastal Marina', center: 'South Bay', right: 'Alpine Pass' },
        backColumns: { left: 'Alpine', center: 'Downtown', right: 'Port' },
      },
    ];
    colliders.push(...buildHighwayGantries(scene, gantrySpecs));

    return { colliders, wallColliders };
  },
};
