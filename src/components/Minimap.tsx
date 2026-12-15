import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { ALL_ROAD_SPECS, PLAYABLE_RADIUS } from '../world/terrainMath';

export interface MinimapHandle {
  drawPose: (x: number, z: number, heading: number) => void;
}

const MAP_EXTENT = PLAYABLE_RADIUS + 14;
const CANVAS_PX = 320;

function worldToCanvas(coord: number): number {
  return ((coord + MAP_EXTENT) / (MAP_EXTENT * 2)) * CANVAS_PX;
}

function buildStaticMapCanvas(): HTMLCanvasElement {
  const offscreen = document.createElement('canvas');
  offscreen.width = CANVAS_PX;
  offscreen.height = CANVAS_PX;
  const ctx = offscreen.getContext('2d');
  if (!ctx) return offscreen;

  // Soft biome backdrop
  ctx.fillStyle = '#243c2e';
  ctx.fillRect(0, 0, CANVAS_PX, CANVAS_PX);

  // Subtle biome tints (Snow West, Pine NW, Mountain N, Coast S)
  const snowGrad = ctx.createRadialGradient(
    worldToCanvas(-230),
    worldToCanvas(0),
    8,
    worldToCanvas(-230),
    worldToCanvas(0),
    worldToCanvas(-140) - worldToCanvas(-230) + 45,
  );
  snowGrad.addColorStop(0, 'rgba(224, 240, 255, 0.36)');
  snowGrad.addColorStop(1, 'rgba(224, 240, 255, 0)');
  ctx.fillStyle = snowGrad;
  ctx.fillRect(0, 0, CANVAS_PX, CANVAS_PX);

  const mtnGrad = ctx.createRadialGradient(
    worldToCanvas(45),
    worldToCanvas(-240),
    10,
    worldToCanvas(45),
    worldToCanvas(-240),
    110,
  );
  mtnGrad.addColorStop(0, 'rgba(135, 146, 156, 0.42)');
  mtnGrad.addColorStop(1, 'rgba(135, 146, 156, 0)');
  ctx.fillStyle = mtnGrad;
  ctx.fillRect(0, 0, CANVAS_PX, CANVAS_PX);

  // Water: meandering river, central lake, eastern lake, southern sea
  ctx.fillStyle = '#2980b9';
  ctx.beginPath();
  ctx.ellipse(worldToCanvas(-1.5), worldToCanvas(40), 9, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(worldToCanvas(242), worldToCanvas(0), 22, 30, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillRect(0, worldToCanvas(246), CANVAS_PX, CANVAS_PX - worldToCanvas(246));

  ctx.strokeStyle = '#2980b9';
  ctx.lineCap = 'round';
  ctx.lineWidth = 8.5;
  ctx.beginPath();
  for (let z = -160; z <= 255; z += 8) {
    const rx = -1.5 + 4.5 * Math.sin(z * 0.038);
    if (z === -160) ctx.moveTo(worldToCanvas(rx), worldToCanvas(z));
    else ctx.lineTo(worldToCanvas(rx), worldToCanvas(z));
  }
  ctx.stroke();

  // Roads
  const scale = CANVAS_PX / (MAP_EXTENT * 2);
  const drawRoadSpec = (spec: (typeof ALL_ROAD_SPECS)[number]): void => {
    const pts = spec.samples;
    if (pts.length < 2) return;
    ctx.beginPath();
    const first = pts[0];
    if (!first) return;
    ctx.moveTo(worldToCanvas(first.x), worldToCanvas(first.z));
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      if (p) ctx.lineTo(worldToCanvas(p.x), worldToCanvas(p.z));
    }
    if (spec.closed) ctx.closePath();

    if (spec.surface === 'highway') {
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(4, spec.halfWidth * 2 * scale * 0.9);
    } else if (spec.surface === 'bridge') {
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = Math.max(2.6, spec.halfWidth * 2 * scale * 0.95);
    } else if (spec.surface === 'snow') {
      ctx.strokeStyle = '#e2f1ff';
      ctx.lineWidth = Math.max(2.2, spec.halfWidth * 2 * scale);
    } else if (spec.surface === 'cobblestone') {
      ctx.strokeStyle = '#d6cfc2';
      ctx.lineWidth = Math.max(2.2, spec.halfWidth * 2 * scale);
    } else if (spec.isTunnel) {
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = Math.max(2.4, spec.halfWidth * 2 * scale);
    } else {
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(2.2, spec.halfWidth * 2 * scale);
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  };

  for (const spec of ALL_ROAD_SPECS) {
    if (spec.surface !== 'highway') drawRoadSpec(spec);
  }
  for (const spec of ALL_ROAD_SPECS) {
    if (spec.surface === 'highway') drawRoadSpec(spec);
  }

  // Highlight bridges on top
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 3;
  for (const spec of ALL_ROAD_SPECS) {
    let drawing = false;
    ctx.beginPath();
    for (let i = 0; i < spec.samples.length; i++) {
      const p = spec.samples[i];
      if (!p) continue;
      if (p.isBridge) {
        if (!drawing) {
          ctx.moveTo(worldToCanvas(p.x), worldToCanvas(p.z));
          drawing = true;
        } else {
          ctx.lineTo(worldToCanvas(p.x), worldToCanvas(p.z));
        }
      } else if (drawing) {
        ctx.stroke();
        ctx.beginPath();
        drawing = false;
      }
    }
    if (drawing) ctx.stroke();
  }

  // Subtle compass N indicator
  ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', CANVAS_PX * 0.5, 22);

  return offscreen;
}

/** Read-only corner minimap displaying the full road network and live car position/heading. */
export const Minimap = forwardRef<MinimapHandle>(function Minimap(_props, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticMapRef = useRef<HTMLCanvasElement | null>(null);
  const poseRef = useRef({ x: 0, z: 0, heading: 0 });

  const renderCanvas = useCallback((): void => {
    const canvas = canvasRef.current;
    const staticMap = staticMapRef.current;
    if (!canvas || !staticMap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, CANVAS_PX, CANVAS_PX);
    ctx.drawImage(staticMap, 0, 0);

    const { x, z, heading } = poseRef.current;
    const px = Math.max(12, Math.min(CANVAS_PX - 12, worldToCanvas(x)));
    const pz = Math.max(12, Math.min(CANVAS_PX - 12, worldToCanvas(z)));

    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(-heading);

    // Outer white halo
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(8, 8);
    ctx.lineTo(0, 4.5);
    ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.fill();

    // Inner car accent arrow
    ctx.fillStyle = '#e85d44';
    ctx.beginPath();
    ctx.moveTo(0, -8.5);
    ctx.lineTo(5.8, 6.2);
    ctx.lineTo(0, 3.2);
    ctx.lineTo(-5.8, 6.2);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }, []);

  useEffect(() => {
    staticMapRef.current = buildStaticMapCanvas();
    renderCanvas();
  }, [renderCanvas]);

  useImperativeHandle(
    ref,
    () => ({
      drawPose(x: number, z: number, heading: number) {
        poseRef.current.x = x;
        poseRef.current.z = z;
        poseRef.current.heading = heading;
        renderCanvas();
      },
    }),
    [renderCanvas],
  );

  return (
    <section className="hud-card hud-minimap" aria-label="World minimap">
      <canvas ref={canvasRef} className="minimap-canvas" width={CANVAS_PX} height={CANVAS_PX} />
    </section>
  );
});
