import * as THREE from 'three';
import type { CircleCollider } from '../../types/world';
import { getTerrainHeight } from '../terrainMath';

export type SignStyle = 'highway' | 'regional';
export type SignArrow = 'left' | 'right' | 'up' | 'up-left' | 'up-right';

export interface SignLine {
  text: string;
  arrow?: SignArrow;
}

export interface SignSpec {
  x: number;
  z: number;
  /** Facing angle in radians (0 faces +Z, Math.PI faces -Z). */
  yaw: number;
  style: SignStyle;
  header?: string;
  lines: SignLine[];
}

const ARROW_GLYPHS: Record<SignArrow, string> = {
  up: '↑',
  left: '←',
  right: '→',
  'up-left': '↖',
  'up-right': '↗',
};

function createSignFaceTexture(spec: SignSpec): THREE.CanvasTexture {
  const width = 512;
  const height = 288;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const isHighway = spec.style === 'highway';
    ctx.fillStyle = isHighway ? '#156235' : '#6e4728';
    ctx.fillRect(0, 0, width, height);

    // Crisp outer border
    ctx.strokeStyle = isHighway ? '#f8fafc' : '#efe3cc';
    ctx.lineWidth = 10;
    ctx.strokeRect(14, 14, width - 28, height - 28);

    let yCursor = 56;
    if (spec.header) {
      ctx.fillStyle = isHighway ? '#fde047' : '#f7d89c';
      ctx.font = 'bold 26px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(spec.header.toUpperCase(), width / 2, yCursor);

      ctx.strokeStyle = isHighway ? 'rgba(255,255,255,0.45)' : 'rgba(239,227,204,0.4)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(42, yCursor + 24);
      ctx.lineTo(width - 42, yCursor + 24);
      ctx.stroke();
      yCursor += 58;
    } else {
      yCursor = 74;
    }

    const rowHeight = spec.lines.length >= 3 ? 52 : 64;
    ctx.fillStyle = isHighway ? '#ffffff' : '#fff8eb';
    ctx.font = 'bold 31px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < spec.lines.length; i++) {
      const line = spec.lines[i];
      if (!line) continue;
      const y = yCursor + i * rowHeight;
      const arrow = line.arrow ? ARROW_GLYPHS[line.arrow] : '';
      const label = arrow ? `${line.text}  ${arrow}` : line.text;
      ctx.textAlign = 'center';
      ctx.fillText(label, width / 2, y, width - 64);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Builds directional road signboards with crisp canvas labels and post colliders. */
export function buildRoadSigns(scene: THREE.Scene, specs: readonly SignSpec[]): CircleCollider[] {
  const group = new THREE.Group();
  group.name = 'RoadSignage';
  const colliders: CircleCollider[] = [];

  const steelMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    roughness: 0.55,
    metalness: 0.45,
    flatShading: true,
  });

  const timberMat = new THREE.MeshStandardMaterial({
    color: '#6b4426',
    roughness: 0.9,
    metalness: 0.02,
    flatShading: true,
  });

  const highwayBackMat = new THREE.MeshStandardMaterial({
    color: '#1b3b2b',
    roughness: 0.75,
    metalness: 0.15,
    flatShading: true,
  });

  const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 1, 6);

  for (const spec of specs) {
    const isHighway = spec.style === 'highway';
    const boardW = isHighway ? 4.8 : 3.6;
    const boardH = isHighway ? 2.7 : 2.0;
    const boardCenterY = isHighway ? 3.55 : 2.65;
    const postHeight = boardCenterY + boardH * 0.45;
    const baseY = getTerrainHeight(spec.x, spec.z);

    const signGroup = new THREE.Group();
    signGroup.position.set(spec.x, baseY, spec.z);
    signGroup.rotation.y = spec.yaw;

    const postMat = isHighway ? steelMat : timberMat;
    const postOffsets = isHighway ? [-boardW * 0.32, boardW * 0.32] : [0];

    const cosYaw = Math.cos(spec.yaw);
    const sinYaw = Math.sin(spec.yaw);

    for (const px of postOffsets) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.scale.set(1, postHeight, 1);
      post.position.set(px, postHeight * 0.5, -0.08);
      post.castShadow = true;
      post.receiveShadow = true;
      signGroup.add(post);

      colliders.push({
        x: spec.x + px * cosYaw - 0.08 * sinYaw,
        z: spec.z - px * sinYaw - 0.08 * cosYaw,
        radius: 0.28,
      });
    }

    const backBoard = new THREE.Mesh(
      new THREE.BoxGeometry(boardW, boardH, 0.12),
      isHighway ? highwayBackMat : timberMat,
    );
    backBoard.position.set(0, boardCenterY, 0);
    backBoard.castShadow = true;
    backBoard.receiveShadow = true;
    signGroup.add(backBoard);

    const faceTex = createSignFaceTexture(spec);
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      roughness: 0.6,
      metalness: 0.05,
    });
    const faceMesh = new THREE.Mesh(new THREE.PlaneGeometry(boardW - 0.08, boardH - 0.08), faceMat);
    faceMesh.position.set(0, boardCenterY, 0.068);
    signGroup.add(faceMesh);

    group.add(signGroup);
  }

  scene.add(group);
  return colliders;
}
