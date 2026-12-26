import { useEffect, useRef } from 'react';
import {
  ALL_ROAD_SPECS,
  CIRCUIT_GRAVEL_TRAPS,
  CIRCUIT_START_LINE,
  PLAYABLE_RADIUS,
} from '../world/terrainMath';

interface MinimapCanvasProps {
  carX: number;
  carZ: number;
  carHeading: number;
  size?: number;
  followCar?: boolean;
}

const MAP_EXTENT = PLAYABLE_RADIUS + 38;

function toMapCoord(worldVal: number, canvasSize: number): number {
  return ((worldVal + MAP_EXTENT) / (MAP_EXTENT * 2)) * canvasSize;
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

  // Base meadow ground
  ctx.fillStyle = '#25422d';
  ctx.fillRect(0, 0, canvasSize, canvasSize);

  // Subtle biome tint zones
  const fillBlob = (wx: number, wz: number, rx: number, rz: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(
      toMapCoord(wx, canvasSize),
      toMapCoord(wz, canvasSize),
      (rx / (MAP_EXTENT * 2)) * canvasSize,
      (rz / (MAP_EXTENT * 2)) * canvasSize,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  };

  fillBlob(0, 355, 195, 120, '#1e4e6e'); // Southern Sea
  fillBlob(173, -27, 30, 30, '#1e4e6e'); // Redesigned 1.5x Lake west lobe
  fillBlob(222, -28, 19, 22, '#1e4e6e'); // Redesigned Lake east lobe
  fillBlob(198, -14, 34, 20, '#1e4e6e'); // Redesigned Lake south basin
  fillBlob(204, 127, 39, 14, '#1e4e6e'); // Southern Waterfront Cove
  ctx.strokeStyle = '#1e4e6e';
  ctx.lineWidth = Math.max(3, (15 / (MAP_EXTENT * 2)) * canvasSize);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(toMapCoord(192, canvasSize), toMapCoord(-2, canvasSize));
  ctx.lineTo(toMapCoord(178, canvasSize), toMapCoord(26, canvasSize));
  ctx.lineTo(toMapCoord(167, canvasSize), toMapCoord(52, canvasSize));
  ctx.lineTo(toMapCoord(167, canvasSize), toMapCoord(94, canvasSize));
  ctx.lineTo(toMapCoord(178, canvasSize), toMapCoord(122, canvasSize));
  ctx.stroke();
  fillBlob(-235, 0, 95, 125, '#466173'); // Frost Peak
  fillBlob(260, 240, 145, 125, '#7c6438'); // Dune Desert
  fillBlob(-280, -270, 140, 130, '#6a4733'); // Canyon Mesa
  fillBlob(-210, 285, 115, 120, '#2a533c'); // Delta Village
  fillBlob(35, -245, 105, 85, '#3b4852'); // Alpine Mountains
  fillBlob(-99, 122, 58, 44, '#363f4a'); // Skyline City
  for (const trap of CIRCUIT_GRAVEL_TRAPS) {
    fillBlob(trap.x, trap.z, trap.radius, trap.radius, '#9e885a');
  }

  // Road network splines
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const spec of ALL_ROAD_SPECS) {
    if (spec.samples.length < 2) continue;
    ctx.beginPath();
    for (let i = 0; i < spec.samples.length; i++) {
      const s = spec.samples[i];
      if (!s) continue;
      const px = toMapCoord(s.x, canvasSize);
      const py = toMapCoord(s.z, canvasSize);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    if (spec.closed) ctx.closePath();

    if (spec.id === 'highway-4l' || spec.id === 'colossal-hill-road') {
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(2.6, canvasSize * 0.015);
    } else if (spec.surface === 'track') {
      ctx.strokeStyle = spec.id === 'circuit-pit' ? '#94a3b8' : '#e2e8f0';
      ctx.lineWidth =
        spec.id === 'circuit-pit'
          ? Math.max(1.4, canvasSize * 0.008)
          : Math.max(2.3, canvasSize * 0.013);
    } else if (spec.surface === 'dirt') {
      ctx.strokeStyle = '#e0b878';
      ctx.lineWidth = Math.max(1.4, canvasSize * 0.009);
    } else if (spec.surface === 'snow') {
      ctx.strokeStyle = '#dbeafe';
      ctx.lineWidth = Math.max(1.5, canvasSize * 0.009);
    } else if (spec.surface === 'cobblestone') {
      ctx.strokeStyle = '#d6d3d1';
      ctx.lineWidth = Math.max(1.5, canvasSize * 0.009);
    } else {
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(1.5, canvasSize * 0.009);
    }
    ctx.stroke();
  }

  // Skyline Circuit Start/Finish line marker
  const sfX = toMapCoord(CIRCUIT_START_LINE.x, canvasSize);
  const sfZ = toMapCoord(CIRCUIT_START_LINE.z, canvasSize);
  ctx.strokeStyle = '#f5b942';
  ctx.lineWidth = Math.max(2.0, canvasSize * 0.008);
  ctx.beginPath();
  ctx.moveTo(sfX, sfZ - canvasSize * 0.014);
  ctx.lineTo(sfX, sfZ + canvasSize * 0.014);
  ctx.stroke();

  ctx.restore();

  // Playable perimeter ring
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = Math.max(2, canvasSize * 0.007);
  ctx.beginPath();
  ctx.arc(cx, cy, playRadiusPx - 1, 0, Math.PI * 2);
  ctx.stroke();

  return offscreen;
}

/** Lightweight HiDPI 2D canvas minimap showing roads, biomes, and live player heading. */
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
      Math.abs(carX - prev.x) < 0.35 &&
      Math.abs(carZ - prev.z) < 0.35 &&
      Math.abs(carHeading - prev.h) < 0.01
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
      ctx.fillStyle = '#18384e';
      ctx.fillRect(0, 0, backingSize, backingSize);
      ctx.drawImage(bg, cx - carOffX, cy - carOffZ);
      ctx.restore();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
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

    // Car heading arrow: 0 = facing -Z (up on map), positive yaw turns left (-X)
    const arrowScale = followCar ? 2.5 : 1;
    ctx.fillStyle = '#ffe066';
    ctx.strokeStyle = '#121c22';
    ctx.lineWidth = followCar ? 3.0 : 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -10 * arrowScale);
    ctx.lineTo(7 * arrowScale, 8 * arrowScale);
    ctx.lineTo(0, 4.5 * arrowScale);
    ctx.lineTo(-7 * arrowScale, 8 * arrowScale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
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
