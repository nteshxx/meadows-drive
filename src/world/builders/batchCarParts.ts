import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pushTransformedGeometry } from '../shared/geometryMerge';

/** Merge only sibling parts that move as one. The tire, steering and suspension pivots stay live. */
export function batchCarParts(...parents: THREE.Object3D[]): void {
  const replaced = new Set<THREE.BufferGeometry>();
  for (const parent of parents) {
    const batches = new Map<string, THREE.Mesh[]>();
    for (const part of parent.children) {
      if (!(part instanceof THREE.Mesh) || part.children.length || !part.visible) continue;
      const { material, geometry } = part;
      // Preserve the renderer's per-object ordering for transparent or transmissive surfaces.
      if (Array.isArray(material) || material.transparent || material.transmission > 0) continue;

      // Keep indexed parts indexed, and leave UV-less lofts separate from textured primitives.
      const key = [
        material.id,
        part.castShadow,
        part.receiveShadow,
        part.renderOrder,
        part.layers.mask,
        geometry.index !== null,
        ...Object.keys(geometry.attributes),
      ].join(',');
      const batch = batches.get(key);
      if (batch) batch.push(part);
      else batches.set(key, [part]);
    }

    for (const parts of batches.values()) {
      const first = parts[0];
      if (!first || parts.length < 2) continue;
      const copies: THREE.BufferGeometry[] = [];
      for (const part of parts) {
        part.updateMatrix();
        pushTransformedGeometry(copies, part.geometry, part.matrix);
      }
      const merged = mergeGeometries(copies);
      for (const copy of copies) copy.dispose();
      if (!merged) continue;

      // Keep the original material so brake and reverse intensity updates reach every lamp.
      for (const part of parts) replaced.add(part.geometry);
      first.geometry = merged;
      first.position.setScalar(0);
      first.rotation.set(0, 0, 0);
      first.scale.setScalar(1);
      first.updateMatrix();
      parent.remove(...parts.slice(1));
    }
  }

  // Both wheel sides share source geometry. Release it once all copies are baked.
  for (const parent of parents) {
    parent.traverse((part) => {
      if (part instanceof THREE.Mesh) replaced.delete(part.geometry);
    });
  }
  for (const geometry of replaced) geometry.dispose();
}
