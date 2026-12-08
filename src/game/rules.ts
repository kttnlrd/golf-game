// The rules of play that are not ball physics: where a ball is dropped after water, and the
// gimme. No browser in here.
import { CONFIG } from '../config';
import { ellipseDist } from './math';
import type { Course, Surface, XZ } from './types';

const D = CONFIG.drop;

/** Where a dropped ball may lie: the general area (tee, fairway, rough), clear of the water. */
const DROP_OK: ReadonlySet<Surface> = new Set<Surface>(['tee', 'fairway', 'rough']);

/**
 * The drop after the ball went into the water (scope 3.2: "drop at the point of entry"): the
 * nearest point to where the ball last crossed into the hazard that is on dry land in the
 * general area and not nearer the hole than that crossing. Candidates are tried on rings of
 * growing radius round the crossing; on each ring the one pointing most away from the pond
 * wins. With none in reach, the fallback (the spot the shot was played from).
 */
export function waterDrop(course: Course, crossing: XZ, fallback: XZ): XZ {
  const { pin } = course.hole,
    // no pond (not reached: a ball goes in only where there is one): out from the crossing
    water = course.hole.water ?? { x: crossing.x, z: crossing.z + 1, rx: 1, rz: 1 },
    limit = Math.hypot(crossing.x - pin.x, crossing.z - pin.z),
    // the direction from the pond's centre out through the crossing
    ox = crossing.x - water.x,
    oz = crossing.z - water.z,
    ol = Math.hypot(ox, oz) || 1;
  for (let r = D.minRadius; r <= D.maxRadius + 1e-9; r += D.radiusStep) {
    let best: XZ | null = null,
      bestOut = -Infinity;
    for (let k = 0; k < D.angleSteps; k++) {
      const a = (k / D.angleSteps) * Math.PI * 2,
        dx = Math.sin(a),
        dz = -Math.cos(a),
        x = crossing.x + dx * r,
        z = crossing.z + dz * r;
      if (!dropAllowed(course, x, z, limit)) continue;
      const out = (dx * ox + dz * oz) / ol;
      if (out > bestOut) {
        bestOut = out;
        best = { x, z };
      }
    }
    if (best) return best;
  }
  return { x: fallback.x, z: fallback.z };
}

/** A legal drop spot: general area, on dry land above the water, not nearer the hole than limit. */
export function dropAllowed(course: Course, x: number, z: number, limit: number): boolean {
  const { pin, water } = course.hole;
  if (Math.hypot(x - pin.x, z - pin.z) < limit - 1e-9) return false;
  if (!DROP_OK.has(course.surfaceAt(x, z))) return false;
  if ((water && ellipseDist(water, x, z) < 1) || course.heightAt(x, z) < course.waterY + D.minAboveWater) return false;
  return true;
}

/**
 * A gimme: a ball at rest within `radius` metres of the cup's centre is holed without being
 * played (the tap-in still counts as a stroke). A radius of 0 gives none.
 */
export function isGimme(rest: XZ, cup: XZ, radius: number): boolean {
  return radius > 0 && Math.hypot(rest.x - cup.x, rest.z - cup.z) <= radius;
}
