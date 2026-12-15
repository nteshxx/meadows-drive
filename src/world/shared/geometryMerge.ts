import type * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Normalizes indexed/UV attributes, merges geometries into a single draw call, and disposes sources. */
export function mergeAndDisposeGeometries(
  geometries: THREE.BufferGeometry[],
  keepUvs = false,
): THREE.BufferGeometry | null {
  if (geometries.length === 0) return null;

  const normalized: THREE.BufferGeometry[] = [];
  for (const geo of geometries) {
    const out = geo.index ? geo.toNonIndexed() : geo;
    if (out !== geo) geo.dispose();
    if (!keepUvs) {
      out.deleteAttribute('uv');
    }
    if (!out.attributes.normal) {
      out.computeVertexNormals();
    }
    normalized.push(out);
  }

  const merged = mergeGeometries(normalized, false);
  for (const geo of normalized) {
    geo.dispose();
  }
  return merged;
}

/** Appends a transformed geometry into a bucket for later merging. */
export function pushTransformedGeometry(
  bucket: THREE.BufferGeometry[],
  geometry: THREE.BufferGeometry,
  matrix: THREE.Matrix4,
): void {
  const clone = geometry.clone();
  clone.applyMatrix4(matrix);
  bucket.push(clone);
}
