import { useEffect, useRef } from 'react';
import type { RoadSample, RoadSplineSpec } from '../types/world';
import {
  ALL_ROAD_SPECS,
  CIRCUIT_START_LINE,
  getTerrainHeight,
  PLAYABLE_RADIUS,
  WATER_LEVEL,
} from '../world/terrainMath';

interface MinimapCanvasProps {
  carX: number;
  carZ: number;
  carHeading: number;
  size?: number;
  followCar?: boolean;
}

const MAP_EXTENT = PLAYABLE_RADIUS + 38;
const MASK_RES = 200;

let cachedLandMask: HTMLCanvasElement | null = null;

function toMapCoord(worldVal: number, canvasSize: number): number {
  return ((worldVal + MAP_EXTENT) / (MAP_EXTENT * 2)) * canvasSize;
}

/** Pre-renders an anti-aliased unified landmass vs. water silhouette directly from world terrain height. */
function getLandMaskCanvas(): HTMLCanvasElement {
  if (cachedLandMask) return cachedLandMask;

  const mask = document.createElement('canvas');
  mask.width = MASK_RES;
  mask.height = MASK_RES;
  const ctx = mask.getContext('2d');
  if (!ctx) return mask;

  const img = ctx.createImageData(MASK_RES, MASK_RES);
  const data = img.data;

  // Unified neutral dark-slate palette (water vs. uniform landmass, no per-region tinting)
  const waterR = 19;
  const waterG = 35;
  const waterB = 47;
  const landR = 35;
  const landG = 46;
  const landB = 55;

  const span = MAP_EXTENT * 2;
  for (let py = 0; py < MASK_RES; py++) {
    const wz = ((py + 0.5) / MASK_RES) * span - MAP_EXTENT;
    for (let px = 0; px < MASK_RES; px++) {
      const wx = ((px + 0.5) / MASK_RES) * span - MAP_EXTENT;
      const h = getTerrainHeight(wx, wz);
      const t = Math.max(0, Math.min(1, (h - WATER_LEVEL + 0.22) / 0.44));
      const landMix = t * t * (3 - 2 * t);

      const idx = (py * MASK_RES + px) * 4;
      data[idx] = Math.round(waterR + (landR - waterR) * landMix);
      data[idx + 1] = Math.round(waterG + (landG - waterG) * landMix);
      data[idx + 2] = Math.round(waterB + (landB - waterB) * landMix);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  cachedLandMask = mask;
  return mask;
}

function getRoadStyle(
  spec: RoadSplineSpec,
  canvasSize: number,
): { width: number; fill: string; isHighway: boolean } {
  const pxPerMeter = canvasSize / (MAP_EXTENT * 2);
  const physicalWidth = spec.halfWidth * 2 * pxPerMeter;

  if (spec.id === 'highway-4l' || spec.id === 'colossal-hill-road') {
    return {
      width: Math.max(canvasSize * 0.011, physicalWidth),
      fill: '#d5dde6',
      isHighway: true,
    };
  }
  if (spec.id === 'circuit-loop') {
    return {
      width: Math.max(canvasSize * 0.01, physicalWidth),
      fill: '#e2e8f0',
      isHighway: false,
    };
  }
  if (spec.id === 'circuit-pit') {
    return {
      width: Math.max(canvasSize * 0.0055, physicalWidth),
      fill: '#9aa6b2',
      isHighway: false,
    };
  }
  if (spec.surface === 'sand' || spec.surface === 'cobblestone' || spec.halfWidth <= 3.4) {
    return {
      width: Math.max(canvasSize * 0.005, physicalWidth * 0.85),
      fill: '#7d8a96',
      isHighway: false,
    };
  }
  return {
    width: Math.max(canvasSize * 0.007, physicalWidth),
    fill: '#a3b0bd',
    isHighway: false,
  };
}

function traceFilteredSpline(
  ctx: CanvasRenderingContext2D,
  samples: readonly RoadSample[],
  closed: boolean,
  wantBridge: boolean,
  canvasSize: number,
): boolean {
  const count = samples.length;
  const segCount = closed ? count : count - 1;
  let hasAny = false;
  let drawing = false;
  let allMatched = true;

  ctx.beginPath();
  for (let i = 0; i < segCount; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % count];
    if (!a || !b) continue;
    const isBr = a.isBridge && b.isBridge;
    if (isBr !== wantBridge) {
      allMatched = false;
      drawing = false;
      continue;
    }
    hasAny = true;
    if (!drawing) {
      ctx.moveTo(toMapCoord(a.x, canvasSize), toMapCoord(a.z, canvasSize));
      drawing = true;
    }
    ctx.lineTo(toMapCoord(b.x, canvasSize), toMapCoord(b.z, canvasSize));
  }
  if (closed && allMatched && hasAny) {
    ctx.closePath();
  }
  return hasAny;
}

function renderStaticMapLayer(canvasSize: number): HTMLCanvasElement {
  const offscreen = document.createElement('canvas');
  offscreen.width = canvasSize;
  offscreen.height = canvasSize;
  const ctx = offscreen.getContext('2d');
  if (!ctx) return offscreen;

  const cx = canvasSize * 0.5;
  const cy = canvasSize * 0.5;
  const playRadiusPx = (PLAYABLE_RADIUS / (MAP_EXTENT * 2)) * canvasSize;

  ctx.clearRect(0, 0, canvasSize, canvasSize);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, playRadiusPx, 0, Math.PI * 2);
  ctx.clip();

  // Unified land & water silhouette (no regional color blobs)
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(getLandMaskCanvas(), 0, 0, canvasSize, canvasSize);

  // Subtle coordinate grid for spatial scale
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
  ctx.lineWidth = Math.max(0.8, canvasSize * 0.0016);
  const gridStep = 150;
  for (let g = -gridStep * 2; g <= gridStep * 2; g += gridStep) {
    const pos = toMapCoord(g, canvasSize);
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, canvasSize);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(canvasSize, pos);
    ctx.stroke();
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const styledSpecs = ALL_ROAD_SPECS.filter((s) => s.samples.length >= 2).map((spec) => ({
    spec,
    style: getRoadStyle(spec, canvasSize),
  }));

  const groundCasingPad = Math.max(1.8, canvasSize * 0.0045);
  const bridgeCasingPad = Math.max(2.2, canvasSize * 0.0055);

  // Pass 1: Ground road dark casing for clean intersection separation
  ctx.strokeStyle = '#0e171e';
  for (const { spec, style } of styledSpecs) {
    if (traceFilteredSpline(ctx, spec.samples, spec.closed, false, canvasSize)) {
      ctx.lineWidth = style.width + groundCasingPad;
      ctx.stroke();
    }
  }

  // Pass 2: Ground road fill
  for (const { spec, style } of styledSpecs) {
    if (traceFilteredSpline(ctx, spec.samples, spec.closed, false, canvasSize)) {
      ctx.strokeStyle = style.fill;
      ctx.lineWidth = style.width;
      ctx.stroke();
    }
  }

  // Pass 3: Subtle highway centerline median
  ctx.strokeStyle = 'rgba(14, 23, 30, 0.42)';
  for (const { spec, style } of styledSpecs) {
    if (!style.isHighway) continue;
    if (traceFilteredSpline(ctx, spec.samples, spec.closed, false, canvasSize)) {
      ctx.lineWidth = Math.max(0.9, style.width * 0.13);
      ctx.stroke();
    }
  }

  // Pass 4: Elevated bridge casing (drawn above ground roads so overpasses read clearly)
  ctx.strokeStyle = '#0b1218';
  for (const { spec, style } of styledSpecs) {
    if (traceFilteredSpline(ctx, spec.samples, spec.closed, true, canvasSize)) {
      ctx.lineWidth = style.width + bridgeCasingPad;
      ctx.stroke();
    }
  }

  // Pass 5: Elevated bridge fill
  for (const { spec, style } of styledSpecs) {
    if (traceFilteredSpline(ctx, spec.samples, spec.closed, true, canvasSize)) {
      ctx.strokeStyle = style.fill;
      ctx.lineWidth = style.width;
      ctx.stroke();
    }
  }

  // Skyline Circuit Start/Finish line marker
  const sfX = toMapCoord(CIRCUIT_START_LINE.x, canvasSize);
  const sfZ = toMapCoord(CIRCUIT_START_LINE.z, canvasSize);
  ctx.strokeStyle = '#f5b942';
  ctx.lineWidth = Math.max(2.0, canvasSize * 0.007);
  ctx.beginPath();
  ctx.moveTo(sfX, sfZ - canvasSize * 0.013);
  ctx.lineTo(sfX, sfZ + canvasSize * 0.013);
  ctx.stroke();

  ctx.restore();

  // Playable perimeter ring & cardinal compass ticks
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = Math.max(1.5, canvasSize * 0.005);
  ctx.beginPath();
  ctx.arc(cx, cy, playRadiusPx - 1, 0, Math.PI * 2);
  ctx.stroke();

  const tickLen = Math.max(4, canvasSize * 0.015);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = Math.max(1.5, canvasSize * 0.004);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (playRadiusPx - tickLen), cy + Math.sin(a) * (playRadiusPx - tickLen));
    ctx.lineTo(cx + Math.cos(a) * (playRadiusPx - 1), cy + Math.sin(a) * (playRadiusPx - 1));
    ctx.stroke();
  }

  return offscreen;
}

/** Lightweight HiDPI 2D canvas minimap showing unified land/water, road hierarchy, and live player heading. */
export function MinimapCanvas({
  carX,
  carZ,
  carHeading,
  size = 140,
  followCar = true,
}: MinimapCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgRef = useRef<HTMLCanvasElement | null>(null);
  const lastDrawPoseRef = useRef<{ x: number; z: number; h: number } | null>(null);
  const backingSize = size * 2;
  const zoom = followCar ? 2.5 : 1;
  const offscreenSize = Math.round(backingSize * zoom);

  useEffect(() => {
    bgRef.current = renderStaticMapLayer(offscreenSize);
    lastDrawPoseRef.current = null;
  }, [offscreenSize]);

  useEffect(() => {
    const prev = lastDrawPoseRef.current;
    if (
      prev &&
      Math.abs(carX - prev.x) < 0.2 &&
      Math.abs(carZ - prev.z) < 0.2 &&
      Math.abs(carHeading - prev.h) < 0.008
    ) {
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!bgRef.current || bgRef.current.width !== offscreenSize) {
      bgRef.current = renderStaticMapLayer(offscreenSize);
    }
    lastDrawPoseRef.current = { x: carX, z: carZ, h: carHeading };
    const bg = bgRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cx = backingSize * 0.5;
    const cy = backingSize * 0.5;
    ctx.clearRect(0, 0, backingSize, backingSize);

    if (followCar) {
      const carOffX = toMapCoord(carX, offscreenSize);
      const carOffZ = toMapCoord(carZ, offscreenSize);

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, cx - 1, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#13232f';
      ctx.fillRect(0, 0, backingSize, backingSize);
      ctx.drawImage(bg, cx - carOffX, cy - carOffZ);

      // Subtle inner vignette for HUD depth
      const vignette = ctx.createRadialGradient(cx, cy, cx * 0.68, cx, cy, cx);
      vignette.addColorStop(0, 'rgba(8, 14, 19, 0)');
      vignette.addColorStop(1, 'rgba(8, 14, 19, 0.34)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, backingSize, backingSize);
      ctx.restore();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, cx - 1, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-carHeading);
    } else {
      ctx.drawImage(bg, 0, 0);
      const px = toMapCoord(carX, backingSize);
      const pz = toMapCoord(carZ, backingSize);
      ctx.save();
      ctx.translate(px, pz);
      ctx.rotate(-carHeading);
    }

    // Subtle forward heading cone
    const arrowScale = followCar ? 1.95 : 1.425;
    const coneLen = 24 * arrowScale;
    const coneHalfW = 12 * arrowScale;
    const coneGrad = ctx.createLinearGradient(0, 0, 0, -coneLen);
    coneGrad.addColorStop(0, 'rgba(255, 224, 102, 0.24)');
    coneGrad.addColorStop(1, 'rgba(255, 224, 102, 0)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(0, -2 * arrowScale);
    ctx.lineTo(-coneHalfW, -coneLen);
    ctx.lineTo(coneHalfW, -coneLen);
    ctx.closePath();
    ctx.fill();

    // Car heading arrow: 0 = facing -Z (up on map), positive yaw turns left (-X)
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 5;
    ctx.fillStyle = '#ffe066';
    ctx.strokeStyle = '#0d151b';
    ctx.lineWidth = followCar ? 2.6 : 2.0;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -10.5 * arrowScale);
    ctx.lineTo(7.2 * arrowScale, 8 * arrowScale);
    ctx.lineTo(0, 4.2 * arrowScale);
    ctx.lineTo(-7.2 * arrowScale, 8 * arrowScale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.restore();
  }, [backingSize, carHeading, carX, carZ, followCar, offscreenSize]);

  return (
    <canvas
      ref={canvasRef}
      width={backingSize}
      height={backingSize}
      className="minimap-canvas"
      style={{ width: size, height: size }}
      aria-label="World minimap"
    />
  );
}
