import * as THREE from 'three';

let plasterDetailTex: THREE.Texture | null = null;
let masonryDetailTex: THREE.Texture | null = null;
let circuitGantryTex: THREE.Texture | null = null;
let museumMuralTex: THREE.Texture | null = null;
let desertFriezeTex: THREE.Texture | null = null;
const signTexCache = new Map<string, THREE.CanvasTexture>();

function loadCachedArtworkTexture(fileName: string): THREE.Texture {
  const url = `${import.meta.env?.BASE_URL ?? '/'}textures/${fileName}`;
  const tex = new THREE.TextureLoader().load(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/** Loads the Nano Banana Skyline Circuit Grand Prix gantry artwork banner once and caches it. */
export function getCircuitGantryTexture(): THREE.Texture {
  if (!circuitGantryTex) {
    circuitGantryTex = loadCachedArtworkTexture('nano_circuit_gantry.jpg');
  }
  return circuitGantryTex;
}

/** Loads the Nano Banana Bauhaus-Mediterranean modern art museum mural once and caches it. */
export function getMuseumMuralTexture(): THREE.Texture {
  if (!museumMuralTex) {
    museumMuralTex = loadCachedArtworkTexture('nano_museum_mural.jpg');
  }
  return museumMuralTex;
}

/** Loads the Nano Banana carved limestone sun-disc & palm frieze relief once and caches it. */
export function getDesertFriezeTexture(): THREE.Texture {
  if (!desertFriezeTex) {
    desertFriezeTex = loadCachedArtworkTexture('nano_desert_frieze.jpg');
  }
  return desertFriezeTex;
}

/** Synthesizes and caches a crisp highway/landmark wayfinding artwork placard. */
export function getWayfindingSignTexture(
  title: string,
  subtitle: string,
  accentColor = '#f5b942',
  bgColor = '#182b3a',
): THREE.CanvasTexture {
  const key = `${title}|${subtitle}|${accentColor}|${bgColor}`;
  const cached = signTexCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, 512, 192);
    ctx.fillStyle = accentColor;
    ctx.fillRect(0, 0, 512, 12);
    ctx.fillRect(0, 180, 512, 12);
    ctx.fillRect(14, 22, 10, 148);
    ctx.fillRect(488, 22, 10, 148);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px system-ui, -apple-system, sans-serif';
    ctx.fillText(title, 256, 78);
    ctx.fillStyle = accentColor;
    ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
    ctx.fillText(subtitle, 256, 134);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  signTexCache.set(key, tex);
  return tex;
}

/**
 * Loads the Nano Banana seamless tileable plaster & micro-stone surface detail texture once
 * and reuses it across merged architectural materials for tactile 60 FPS surface richness.
 */
export function getNanoPlasterTexture(): THREE.Texture {
  if (plasterDetailTex) return plasterDetailTex;
  const url = `${import.meta.env?.BASE_URL ?? '/'}textures/nano_plaster_detail.jpg`;
  const tex = new THREE.TextureLoader().load(url);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.2, 1.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  plasterDetailTex = tex;
  return tex;
}

/**
 * Synthesizes a pale high-key ashlar stone & roof shingle micro-detail texture once at boot,
 * paired cleanly with the Nano Banana material palette without darkening vertex/base colors.
 */
export function getMasonryDetailTexture(): THREE.Texture {
  if (masonryDetailTex) return masonryDetailTex;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f3f3f3';
    ctx.fillRect(0, 0, size, size);
    const rows = 4;
    const cols = 4;
    const rowH = size / rows;
    const colW = size / cols;
    const tones = ['#ededed', '#f7f7f7', '#e6e6e6', '#fafafa'];
    for (let r = 0; r < rows; r++) {
      const offset = r % 2 === 1 ? colW * 0.5 : 0;
      for (let c = -1; c <= cols; c++) {
        ctx.fillStyle = tones[(r * 3 + c + 4) % tones.length] ?? '#f3f3f3';
        ctx.fillRect(c * colW + offset + 1, r * rowH + 1, colW - 2, rowH - 2);
      }
      ctx.fillStyle = '#dcdcdc';
      ctx.fillRect(0, r * rowH, size, 1.5);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.4, 1.4);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  masonryDetailTex = tex;
  return tex;
}

/**
 * Generates uniform world-space triplanar UVs on merged geometry so boxes/extrudes of any scale
 * share consistent detail density with zero stretching.
 */
export function applyWorldPlanarUvs(geometry: THREE.BufferGeometry, uvScale = 0.28): void {
  const pos = geometry.attributes.position;
  const norm = geometry.attributes.normal;
  if (!pos || !norm) return;

  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));

    let u: number;
    let v: number;
    if (ny >= nx && ny >= nz) {
      u = x * uvScale;
      v = z * uvScale;
    } else if (nx >= nz) {
      u = z * uvScale;
      v = y * uvScale;
    } else {
      u = x * uvScale;
      v = y * uvScale;
    }
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}
