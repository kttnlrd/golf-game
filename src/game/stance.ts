// Where the golfer's feet are: the middle of his two feet on the ground, for a stance at a
// ball, a heading and a swing angle. The same numbers player/golfer.ts poses him with (its
// feet()), worked out without the 3D objects, so the walk to the next shot is a rule of the
// game. No browser in here.
import { CONFIG } from '../config';
import { smoothstep } from './math';
import type { XZ } from './types';

const G = CONFIG.golfer;

/** The middle of the feet for a stance at `at` facing `yaw` (the aim), at swing angle `swing`
 * (negative: the follow-through, when the trail heel lifts and turns in). */
export function stanceFeet(at: XZ, yaw: number, swing: number, putting: boolean): XZ {
  const P = putting ? G.putt : G.full,
    thru = Math.max(0, -swing),
    lift = putting ? 0 : smoothstep(0.4, 1.8, thru),
    // the golfer's own frame: the ball along +x, the target along -z (lead foot -z)
    lx = -P.ballDistance - 0.02 * lift,
    lz = -0.04 * lift,
    // turned by -yaw about the vertical, as the golfer's root is
    c = Math.cos(-yaw),
    s = Math.sin(-yaw);
  return { x: at.x + c * lx + s * lz, z: at.z - s * lx + c * lz };
}
