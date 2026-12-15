import * as THREE from 'three';
import type { CircleCollider } from '../../types/world';
import { getTerrainHeight, HIGHWAY_HALF_WIDTH, ROAD_BASE_Y } from '../terrainMath';

export interface GantryFaceColumns {
  left?: string;
  center?: string;
  right?: string;
}

export interface HighwayGantrySpec {
  x: number;
  z: number;
  /** Facing angle in radians (0 faces +Z toward northbound traffic, Math.PI faces -Z toward southbound). */
  yaw: number;
  columns: GantryFaceColumns;
  backColumns?: GantryFaceColumns;
}

function drawBoldArrow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  dir: 'left' | 'up' | 'right',
  size: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  if (dir === 'left') ctx.rotate(-Math.PI / 2);
  else if (dir === 'right') ctx.rotate(Math.PI / 2);

  const s = size * 0.5;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.lineTo(s * 0.74, -s * 0.14);
  ctx.lineTo(s * 0.3, -s * 0.14);
  ctx.lineTo(s * 0.3, s);
  ctx.lineTo(-s * 0.3, s);
  ctx.lineTo(-s * 0.3, -s * 0.14);
  ctx.lineTo(-s * 0.74, -s * 0.14);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function measureAndWrapLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): { lines: string[]; font: string; width: number } {
  const upper = text.toUpperCase();
  const words = upper.split(' ');
  if (words.length >= 2) {
    const twoLineFont = 'bold 42px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.font = twoLineFont;
    if (ctx.measureText(upper).width > maxWidth) {
      const mid = Math.ceil(words.length / 2);
      const line1 = words.slice(0, mid).join(' ');
      const line2 = words.slice(mid).join(' ');
      const w = Math.min(
        maxWidth,
        Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width),
      );
      return { lines: [line1, line2], font: twoLineFont, width: w };
    }
  }

  const singleLineFont = 'bold 44px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.font = singleLineFont;
  return {
    lines: [upper],
    font: singleLineFont,
    width: Math.min(maxWidth, ctx.measureText(upper).width),
  };
}

function drawColumnContent(
  ctx: CanvasRenderingContext2D,
  colLeft: number,
  colWidth: number,
  midY: number,
  dir: 'left' | 'up' | 'right',
  label: string,
): void {
  const arrowSize = 80;
  const arrowHalf = 36;
  const gap = 22;
  const maxLabelWidth = Math.min(280, colWidth - 136);
  const wrapped = measureAndWrapLabel(ctx, label, maxLabelWidth);
  const blockWidth = arrowHalf * 2 + gap + wrapped.width;
  const blockLeft = colLeft + (colWidth - blockWidth) * 0.5;

  let arrowCx: number;
  let textX: number;
  let align: CanvasTextAlign;

  if (dir === 'right') {
    textX = blockLeft + wrapped.width;
    align = 'right';
    arrowCx = blockLeft + wrapped.width + gap + arrowHalf;
  } else {
    arrowCx = blockLeft + arrowHalf;
    textX = blockLeft + arrowHalf * 2 + gap;
    align = 'left';
  }

  drawBoldArrow(ctx, arrowCx, midY, dir, arrowSize);

  ctx.fillStyle = '#ffffff';
  ctx.font = wrapped.font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';

  if (wrapped.lines.length === 2) {
    ctx.fillText(wrapped.lines[0] ?? '', textX, midY - 25, maxLabelWidth);
    ctx.fillText(wrapped.lines[1] ?? '', textX, midY + 25, maxLabelWidth);
  } else {
    ctx.fillText(wrapped.lines[0] ?? '', textX, midY, maxLabelWidth);
  }
}

interface ActiveColumn {
  dir: 'left' | 'up' | 'right';
  label: string;
}

function createGantryFaceTexture(columns: GantryFaceColumns): THREE.CanvasTexture {
  const width = 1280;
  const height = 276;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#107840';
    ctx.fillRect(0, 0, width, height);

    // Crisp outer highway white border
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 12;
    ctx.strokeRect(16, 16, width - 32, height - 32);

    const active: ActiveColumn[] = [];
    if (columns.left) active.push({ dir: 'left', label: columns.left });
    if (columns.center) active.push({ dir: 'up', label: columns.center });
    if (columns.right) active.push({ dir: 'right', label: columns.right });

    const midY = height * 0.5;
    const count = active.length;
    const innerLeft = 28;
    const innerWidth = width - 56;
    const colWidth = innerWidth / Math.max(1, count);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 3;
    for (let i = 1; i < count; i++) {
      const divX = innerLeft + colWidth * i;
      ctx.beginPath();
      ctx.moveTo(divX, 38);
      ctx.lineTo(divX, height - 38);
      ctx.stroke();
    }

    for (let i = 0; i < count; i++) {
      const col = active[i];
      if (!col) continue;
      drawColumnContent(ctx, innerLeft + i * colWidth, colWidth, midY, col.dir, col.label);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Builds 2-post double-sided overhead highway gantry signboards centered over the 4-lane highway approaches. */
export function buildHighwayGantries(
  scene: THREE.Scene,
  specs: readonly HighwayGantrySpec[],
): CircleCollider[] {
  const group = new THREE.Group();
  group.name = 'HighwayGantries';
  const colliders: CircleCollider[] = [];

  const steelMat = new THREE.MeshStandardMaterial({
    color: '#a3aebc',
    roughness: 0.48,
    metalness: 0.52,
    flatShading: true,
  });

  const frameMat = new THREE.MeshStandardMaterial({
    color: '#0d4e2b',
    roughness: 0.72,
    metalness: 0.15,
    flatShading: true,
  });

  const boardW = 16.0;
  const boardH = 3.45;
  const boardDepth = 0.32;
  const boardCenterY = 7.25;
  const postXOffset = HIGHWAY_HALF_WIDTH + 1.15;
  const postTopY = boardCenterY + 0.55;

  const postGeo = new THREE.CylinderGeometry(0.18, 0.2, 1, 8);
  const crossBeamGeo = new THREE.BoxGeometry(postXOffset * 2 + 0.4, 0.28, 0.22);
  const boardGeo = new THREE.BoxGeometry(boardW, boardH, boardDepth);
  const faceGeo = new THREE.PlaneGeometry(boardW - 0.12, boardH - 0.12);

  for (const spec of specs) {
    const cosYaw = Math.cos(spec.yaw);
    const sinYaw = Math.sin(spec.yaw);
    const baseY = Math.max(getTerrainHeight(spec.x, spec.z), ROAD_BASE_Y);

    const gantry = new THREE.Group();
    gantry.position.set(spec.x, baseY, spec.z);
    gantry.rotation.y = spec.yaw;

    // Two outer steel posts aligned with the gantry centerline (z = 0)
    for (const sx of [-postXOffset, postXOffset]) {
      const worldX = spec.x + sx * cosYaw;
      const worldZ = spec.z - sx * sinYaw;
      const legBaseY = getTerrainHeight(worldX, worldZ);
      const legHeight = postTopY + (baseY - legBaseY);

      const post = new THREE.Mesh(postGeo, steelMat);
      post.scale.set(1, legHeight, 1);
      post.position.set(sx, legBaseY - baseY + legHeight * 0.5, 0);
      post.castShadow = true;
      post.receiveShadow = true;
      gantry.add(post);

      colliders.push({
        x: worldX,
        z: worldZ,
        radius: 0.36,
      });
    }

    // Crossbeam passes cleanly inside the 0.32m-deep board housing so neither front nor back face is obstructed
    const crossBeam = new THREE.Mesh(crossBeamGeo, steelMat);
    crossBeam.position.set(0, boardCenterY, 0);
    crossBeam.castShadow = true;
    gantry.add(crossBeam);

    const boardBox = new THREE.Mesh(boardGeo, frameMat);
    boardBox.position.set(0, boardCenterY, 0);
    boardBox.castShadow = true;
    boardBox.receiveShadow = true;
    gantry.add(boardBox);

    const createFaceMesh = (columns: GantryFaceColumns, zOffset: number, rotY: number): void => {
      const faceTex = createGantryFaceTexture(columns);
      const faceMat = new THREE.MeshStandardMaterial({
        map: faceTex,
        emissive: '#ffffff',
        emissiveMap: faceTex,
        emissiveIntensity: 0.28,
        roughness: 0.5,
        metalness: 0.04,
      });
      const faceMesh = new THREE.Mesh(faceGeo, faceMat);
      faceMesh.position.set(0, boardCenterY, zOffset);
      faceMesh.rotation.y = rotY;
      gantry.add(faceMesh);
    };

    createFaceMesh(spec.columns, boardDepth * 0.5 + 0.01, 0);
    if (spec.backColumns) {
      createFaceMesh(spec.backColumns, -(boardDepth * 0.5 + 0.01), Math.PI);
    }

    group.add(gantry);
  }

  scene.add(group);
  return colliders;
}
