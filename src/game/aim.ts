// Where a shot is aimed by default, and the hole's centre line. On a short hole (or within
// reach of the green) the pin; on a long one, or round a dogleg, the point on the hole's centre
// line about one club's carry away, so the first aim follows the fairway instead of pointing
// across the corner. No browser in here.
import { CONFIG } from '../config';
import { polylineDist } from './math';
import type { HeightFn, Hole, XZ } from './types';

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
 * How far a shot "plays": the distance on the ground plus the rise to where it is going
 * (aim.elevationFactor metres a metre): uphill plays longer, downhill shorter.
 */
export function playsAs(distance: number, rise: number): number {
  return Math.max(0, distance + rise * CONFIG.aim.elevationFactor);
}

/** The plays-as distance from one point to another on a height function. */
export function playsAsBetween(heightAt: HeightFn | undefined, from: XZ, to: XZ): number {
  const d = Math.hypot(to.x - from.x, to.z - from.z);
  return heightAt ? playsAs(d, heightAt(to.x, to.z) - heightAt(from.x, from.z)) : d;
}

/**
 * Whether the straight line from `a` to `b` stays over the hole's corridor: every point on it
 * within aim.corridorShare of the fairway's half width of the centre line (or no further off
 * than `a` itself is), the green's surroundings excepted. A line across a dogleg's corner
 * (through its trees) is not clear.
 */
export function lineClear(hole: Hole, a: XZ, b: XZ, line: XZ[] = holeLine(hole)): boolean {
  const len = Math.hypot(b.x - a.x, b.z - a.z),
    n = Math.max(1, Math.ceil(len / CONFIG.aim.clearStep)),
    allow = Math.max(hole.fairway.halfWidth * CONFIG.aim.corridorShare, polylineDist(line, a.x, a.z) + 2),
    g = hole.green,
    near = Math.max(g.rx, g.rz) + CONFIG.aim.greenClear;
  for (let k = 1; k < n; k++) {
    const x = a.x + ((b.x - a.x) * k) / n,
      z = a.z + ((b.z - a.z) * k) / n;
    if (Math.hypot(x - g.x, z - g.z) < near) continue;
    if (polylineDist(line, x, z) > allow) return false;
  }
  return true;
}

/**
 * The default aim from `from` for a club that carries `carry` metres: the pin when it is
 * within reach (its plays-as distance within carry x aim.pinReach, with `heightAt`) and the
 * line to it keeps over the corridor; else the first point further along the centre line that
 * lies `carry` metres from the ball, or, round a dogleg, the furthest point before it that the
 * ball can be sent to straight without crossing the corner (the corner itself).
 */
export function aimPoint(hole: Hole, from: XZ, carry: number, heightAt?: HeightFn): XZ {
  const pin = hole.pin,
    line = holeLine(hole);
  if (carry <= 0) return pin;
  if (playsAsBetween(heightAt, from, pin) <= carry * CONFIG.aim.pinReach && lineClear(hole, from, pin, line)) return pin;
  const total = pathLength(line),
    step = CONFIG.aim.step;
  let best: XZ | null = null;
  for (let d = distanceAlong(line, from.x, from.z) + step; d <= total; d += step) {
    const p = pointAlong(line, d);
    if (!lineClear(hole, from, p, line)) {
      if (best) return best;
      continue;
    }
    best = p;
    if (playsAsBetween(heightAt, from, p) >= carry) return p;
  }
  return best ?? pin;
}
