// Where a shot is aimed by default, and the hole's centre line. On a short hole (or within
// reach of the green) the pin; on a long one, or round a dogleg, the point on the hole's centre
// line about one club's carry away, so the first aim follows the fairway instead of pointing
// across the corner. No browser in here.
import { CONFIG } from '../config';
import type { Hole, XZ } from './types';

/** The hole's centre line: the tee, the fairway's points, the pin. */
export function holeLine(hole: Hole): XZ[] {
  return [hole.tee, ...hole.fairway.points, hole.pin];
}

/** A point `dist` metres along a polyline (clamped to its ends), and the cumulative lengths. */
export function pointAlong(path: XZ[], dist: number): XZ {
  if (dist <= 0) return { x: path[0].x, z: path[0].z };
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      len = Math.hypot(b.x - a.x, b.z - a.z);
    if (dist <= len && len > 0) return { x: a.x + ((b.x - a.x) * dist) / len, z: a.z + ((b.z - a.z) * dist) / len };
    dist -= len;
  }
  const end = path[path.length - 1];
  return { x: end.x, z: end.z };
}

/** A polyline's length. */
export function pathLength(path: XZ[]): number {
  let len = 0;
  for (let i = 1; i < path.length; i++) len += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  return len;
}

/** The flyover's length in seconds: longer holes take longer (camera.flyoverPerMetre past
 * camera.flyoverBaseLength). */
export function flyoverTime(path: XZ[]): number {
  const C = CONFIG.camera;
  return C.flyoverTime + Math.max(0, pathLength(path) - C.flyoverBaseLength) * C.flyoverPerMetre;
}

/** How far along a polyline its nearest point to (x, z) lies. */
export function distanceAlong(path: XZ[], x: number, z: number): number {
  let best = Infinity,
    at = 0,
    walked = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      dx = b.x - a.x,
      dz = b.z - a.z,
      len2 = dx * dx + dz * dz,
      t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2)) : 0,
      d = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
    if (d < best) {
      best = d;
      at = walked + t * Math.sqrt(len2);
    }
    walked += Math.sqrt(len2);
  }
  return at;
}

/**
 * The default aim from `from` for a club that carries `carry` metres: the pin when it is
 * within reach (carry x aim.pinReach), else the first point further along the centre line
 * that lies `carry` metres from the ball.
 */
export function aimPoint(hole: Hole, from: XZ, carry: number): XZ {
  const pin = hole.pin;
  if (carry <= 0 || Math.hypot(pin.x - from.x, pin.z - from.z) <= carry * CONFIG.aim.pinReach) return pin;
  const line = holeLine(hole),
    total = pathLength(line),
    step = CONFIG.aim.step;
  for (let d = distanceAlong(line, from.x, from.z); d <= total; d += step) {
    const p = pointAlong(line, d);
    if (Math.hypot(p.x - from.x, p.z - from.z) >= carry) return p;
  }
  return pin;
}
