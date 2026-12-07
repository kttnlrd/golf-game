// Small shared maths for the rules. No browser in here.
import type { Ellipse, XZ } from './types';

/** Clamp v to [lo, hi] (max of lo and min of hi, in that order). */
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Hermite smoothstep from edge0 to edge1. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Distance from an ellipse's centre in units of its radii: 1 is on the outline. */
export function ellipseDist(e: Ellipse, x: number, z: number): number {
  const dx = x - e.x,
    dz = z - e.z,
    c = Math.cos(-(e.rot || 0)),
    s = Math.sin(-(e.rot || 0)),
    u = dx * c - dz * s,
    v = dx * s + dz * c;
  return Math.hypot(u / e.rx, v / e.rz);
}

/**
 * ellipseDist for one ellipse with its rotation worked out once: the same numbers, for a
 * function called hundreds of thousands of times (the height function at startup).
 */
export function ellipseDistFn(e: Ellipse): (x: number, z: number) => number {
  const c = Math.cos(-(e.rot || 0)),
    s = Math.sin(-(e.rot || 0)),
    { x: ex, z: ez, rx, rz } = e;
  return (x, z) => {
    const dx = x - ex,
      dz = z - ez,
      u = dx * c - dz * s,
      v = dx * s + dz * c;
    return Math.hypot(u / rx, v / rz);
  };
}

/**
 * How far (x, z) lies outside an ellipse, in metres, measured out from its edge on the line
 * from its centre; 0 on or inside it.
 */
export function ellipseEdgeDistance(e: Ellipse, x: number, z: number): number {
  const d = ellipseDist(e, x, z);
  return d <= 1 ? 0 : (Math.hypot(x - e.x, z - e.z) / d) * (d - 1);
}

/** Shortest distance from (x, z) to a polyline. */
export function polylineDist(points: XZ[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i],
      b = points[i + 1],
      dx = b.x - a.x,
      dz = b.z - a.z,
      t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)));
  }
  return best;
}

/** Yaw (radians, 0 = towards -z, positive towards +x) from one point to another. */
export const bearing = (from: XZ, to: XZ): number => Math.atan2(to.x - from.x, -(to.z - from.z));

/** The unit ground direction of a yaw. */
export const yawDir = (yaw: number): XZ => ({ x: Math.sin(yaw), z: -Math.cos(yaw) });
