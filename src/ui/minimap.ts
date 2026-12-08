// The minimap: the hole drawn once from the surface lookup (and trees) into a backing
// canvas, then each frame the flag, past shots, the flight, preview dots and the ball.
import type { Course, XZ } from '../game/types';
import { gridSurface, type BakeGrid } from '../render/bake';

const COLORS: Record<string, string> = {
  rough: `#3f6b2a`,
  fairway: `#7cb34a`,
  tee: `#7cb34a`,
  green: `#9fd36a`,
  bunker: `#e3d3a0`,
  water: `#4a8fb8`,
  ob: `#2c4a22`,
};

export interface MinimapFrame {
  ball: XZ;
  history: XZ[];
  flight: XZ[] | null;
  path: XZ[] | null;
  ghost: XZ[] | null;
  spread: XZ[] | null;
  land: XZ | null;
  /** Changes whenever path, ghost, spread or land change (the preview's version). */
  version: number;
}

export interface Minimap {
  draw(frame: MinimapFrame): void;
}

export function createMinimap(course: Course, canvas: HTMLCanvasElement, grid?: BakeGrid): Minimap {
  const b = course.hole.bounds,
    w = b.maxX - b.minX + 12,
    h = b.maxZ - b.minZ + 12,
    dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = w * 2 * dpr;
  canvas.height = h * 2 * dpr;
  const ctx = canvas.getContext(`2d`)!,
    mx = (x: number) => (x - b.minX + 6) * 2 * dpr,
    my = (z: number) => (z - b.minZ + 6) * 2 * dpr,
    cell = 2 * dpr,
    base = document.createElement(`canvas`);
  base.width = canvas.width;
  base.height = canvas.height;
  const bctx = base.getContext(`2d`)!;
  bctx.fillStyle = COLORS.ob;
  bctx.fillRect(0, 0, base.width, base.height);
  for (let z = b.minZ - 6; z < b.maxZ + 6; z += 1)
    for (let x = b.minX - 6; x < b.maxX + 6; x += 1) {
      const s = grid ? gridSurface(grid, course, x + 0.5, z + 0.5) : course.surfaceAt(x + 0.5, z + 0.5);
      if (s !== `ob`) {
        bctx.fillStyle = COLORS[s];
        bctx.fillRect(mx(x), my(z), cell + 0.5, cell + 0.5);
      }
    }
  bctx.fillStyle = `rgba(20, 45, 25, 0.75)`;
  for (const t of course.trees)
    if (!(t.x < b.minX - 6 || t.x > b.maxX + 6 || t.z < b.minZ - 6 || t.z > b.maxZ + 6)) {
      bctx.beginPath();
      bctx.arc(mx(t.x), my(t.z), t.canopy.radius * cell * 0.8, 0, Math.PI * 2);
      bctx.fill();
    }
  const pin = course.hole.pin,
    dot = (x: number, z: number, r: number, fill: string | null, stroke?: string) => {
      ctx.beginPath();
      ctx.arc(mx(x), my(z), r * dpr, 0, Math.PI * 2);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.lineWidth = 1.5 * dpr;
        ctx.strokeStyle = stroke;
        ctx.stroke();
      }
    },
    dotted = (a: XZ, c: XZ, every: number, r: number, fill: string) => {
      const d = Math.hypot(c.x - a.x, c.z - a.z),
        n = Math.max(1, Math.floor(d / every));
      for (let i = 1; i < n; i++) dot(a.x + ((c.x - a.x) * i) / n, a.z + ((c.z - a.z) * i) / n, r, fill);
    };
  // the last frame drawn: the canvas is redrawn only when one of these changes
  let lastX = NaN,
    lastZ = NaN,
    lastHistory = -1,
    lastFlight = -2,
    lastVersion = NaN;
  return {
    draw({ ball, history, flight, path, ghost, spread, land, version }) {
      const nFlight = flight ? flight.length : -1;
      if (ball.x === lastX && ball.z === lastZ && history.length === lastHistory && nFlight === lastFlight && version === lastVersion) return;
      lastX = ball.x;
      lastZ = ball.z;
      lastHistory = history.length;
      lastFlight = nFlight;
      lastVersion = version;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(base, 0, 0);
      // the flag
      ctx.strokeStyle = `#f3eedf`;
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.moveTo(mx(pin.x), my(pin.z));
      ctx.lineTo(mx(pin.x), my(pin.z) - 9 * dpr);
      ctx.stroke();
      ctx.fillStyle = `#c4452d`;
      ctx.fillRect(mx(pin.x), my(pin.z) - 9 * dpr, 6 * dpr, 4 * dpr);
      // past shots, joined by dotted lines to the next (or the ball)
      for (let i = 0; i < history.length; i++) {
        const next = history[i + 1] || (flight ? null : ball);
        if (next) dotted(history[i], next, 5, 1.3, `rgba(243, 238, 223, 0.9)`);
        dot(history[i].x, history[i].z, 2.4, `#1d3a2a`, `#f3eedf`);
      }
      if (flight) for (const p of flight) dot(p.x, p.z, 1.3, `#f3eedf`);
      if (ghost) for (const p of ghost) dot(p.x, p.z, 1.1, `rgba(255,255,255,0.35)`);
      if (path) for (const p of path) dot(p.x, p.z, 1.5, `#ffffff`);
      if (spread) for (const p of spread) dot(p.x, p.z, 1.1, `rgba(255, 214, 190, 0.85)`);
      if (land) dot(land.x, land.z, 5, null, `#ffffff`);
      dot(ball.x, ball.z, 3.2, `#ffffff`, `#1d3a2a`);
    },
  };
}
