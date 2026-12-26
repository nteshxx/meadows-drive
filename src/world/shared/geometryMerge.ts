import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyWorldPlanarUvs } from './detailTextures';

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
    } else if (!out.attributes.uv && out.attributes.position) {
      out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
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

/** Merges geometries, attaches a shadow-configured Mesh to `parent`, and returns it if non-empty. */
export function addMergedMesh(
  parent: THREE.Object3D,
  geometries: THREE.BufferGeometry[],
  material: THREE.Material,
  castShadow = false,
  receiveShadow = true,
  keepUvs = false,
  worldUvScale?: number,
): THREE.Mesh | null {
  const merged = mergeAndDisposeGeometries(geometries, keepUvs && worldUvScale === undefined);
  if (!merged) return null;
  if (worldUvScale !== undefined) {
    applyWorldPlanarUvs(merged, worldUvScale);
  }
  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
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
