// The green's slope for the top-down putting view: on a grid over the green, which way is
// downhill and how steep. No browser in here.
import { CONFIG } from '../config';
import type { Course } from './types';

const P = CONFIG.putting;

export interface SlopeArrow {
  x: number;
  z: number;
  /** Downhill direction on the ground (unit length). */
  dx: number;
  dz: number;
  /** Steepness: rise over run (0.01 is a 1 % slope). */
  slope: number;
  /** The arrow's drawn length in metres, longer for steeper ground. */
  length: number;
}

/** Downhill direction and steepness at (x, z), from central differences of the height. */
export function slopeAt(course: Pick<Course, 'heightAt'>, x: number, z: number, e = 0.25): { dx: number; dz: number; slope: number } {
  const h = course.heightAt,
    gx = (h(x + e, z) - h(x - e, z)) / (2 * e),
    gz = (h(x, z + e) - h(x, z - e)) / (2 * e),
    slope = Math.hypot(gx, gz);
  return slope > 1e-12 ? { dx: -gx / slope, dz: -gz / slope, slope } : { dx: 0, dz: 0, slope: 0 };
}

/** The drawn length for a slope: putting.arrowMinLength plus arrowLengthPerSlope per unit slope, capped. */
export function arrowLength(slope: number): number {
  return Math.min(P.arrowMaxLength, P.arrowMinLength + slope * P.arrowLengthPerSlope);
}

/** Arrows every putting.arrowSpacing metres over the green (none where it is flat). */
export function slopeArrows(course: Course): SlopeArrow[] {
  const g = course.hole.green,
    reach = Math.max(g.rx, g.rz),
    step = P.arrowSpacing,
    out: SlopeArrow[] = [];
  for (let z = g.z - reach; z <= g.z + reach; z += step)
    for (let x = g.x - reach; x <= g.x + reach; x += step) {
      if (course.surfaceAt(x, z) !== `green`) continue;
      const s = slopeAt(course, x, z);
      if (s.slope < P.arrowMinSlope) continue;
      out.push({ x, z, ...s, length: arrowLength(s.slope) });
    }
  return out;
}
