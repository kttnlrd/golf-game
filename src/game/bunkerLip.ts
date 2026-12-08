// Bunker lips (eng/physics item 2): a short wall standing on a bunker's outline. A ball must
// clear its top to leave the bunker in the air, must have the speed to roll up it (and cannot
// roll up one at least as tall as its radius), and a ball rolling in over a lip may be stopped
// short or kicked into the air. The geometry is here; ball.ts applies it. No browser in here.
import { CONFIG } from '../config';
import { ellipseDistFn } from './math';
import type { Ellipse, XZ } from './types';

const L = CONFIG.bunkerLip;

/** One bunker's lip: its outline and the wall's height above the ground at the outline. */
export interface BunkerLip {
  outline: Ellipse;
  /** Metres above the ground at the outline. */
  height: number;
  /** ellipseDist for the outline (1 on it, under 1 inside). */
  dist: (x: number, z: number) => number;
}

/** A bunker with an optional lip height (metres), as hole data gives it. */
export type BunkerData = Ellipse & { lip?: number };

/** The lips of a hole's bunkers: each bunker's own `lip`, or bunkerLip.height. */
export function bunkerLips(bunkers: readonly BunkerData[]): BunkerLip[] {
  return bunkers.map(b => ({ outline: b, height: b.lip ?? L.height, dist: ellipseDistFn(b) }));
}

/** Where a ground move crosses a lip's outline. */
export interface LipCrossing extends XZ {
  /** Fraction of the move at the crossing (0 start, 1 end). */
  t: number;
  /** The outline's outward normal on the ground (unit length). */
  nx: number;
  nz: number;
  /** True when the move goes from inside the bunker to outside it. */
  outward: boolean;
}

/**
 * Whether the ground move (x0, z0) -> (x1, z1) crosses the lip's outline, and where (found by
 * halving the move). Null when both ends are on the same side.
 */
export function lipCrossing(lip: BunkerLip, x0: number, z0: number, x1: number, z1: number): LipCrossing | null {
  const in0 = lip.dist(x0, z0) < 1,
    in1 = lip.dist(x1, z1) < 1;
  if (in0 === in1) return null;
  let lo = 0,
    hi = 1;
  for (let k = 0; k < 20; k++) {
    const m = (lo + hi) / 2;
    if (lip.dist(x0 + (x1 - x0) * m, z0 + (z1 - z0) * m) < 1 === in0) lo = m;
    else hi = m;
  }
  const t = (lo + hi) / 2,
    x = x0 + (x1 - x0) * t,
    z = z0 + (z1 - z0) * t,
    h = 1e-3,
    gx = lip.dist(x + h, z) - lip.dist(x - h, z),
    gz = lip.dist(x, z + h) - lip.dist(x, z - h),
    g = Math.hypot(gx, gz) || 1;
  return { x, z, t, nx: gx / g, nz: gz / g, outward: in0 };
}

/**
 * Whether a ball rolling at `speed` (m/s, toward the wall) can roll up a step of `height` m:
 * a rolling ball's energy (7/10 v^2 per unit mass) must cover g h, and a step at least as tall
 * as the ball's radius cannot be rolled up at all.
 */
export function canRollUp(speed: number, height: number, ballRadius: number, gravity: number): boolean {
  return height < ballRadius && 0.7 * speed * speed > gravity * height;
}
