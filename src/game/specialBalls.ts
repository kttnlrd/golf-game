// Arcade's special balls (design/roguelite-scope.md 4.3): which effect an item id has, and the
// split ball's helpers (the two side balls at the apex, and which of the three the player
// keeps). The effects themselves are in the ball simulator (ball.ts: BallSim.effect), so the
// game and the shot preview fly them alike. Values: config `arcade.walk.balls`. Pure.
import { CONFIG, DEG } from '../config';
import type { BallSim } from './ball';
import type { XZ } from './types';

const B = CONFIG[`arcade.walk`].balls;

/** What a special ball does in flight. */
export type SpecialBall = 'sticky' | 'bouncy' | 'heavy' | 'homing' | 'boom' | 'ghost' | 'split';
export const SPECIAL_BALLS: readonly SpecialBall[] = [`sticky`, `bouncy`, `heavy`, `homing`, `boom`, `ghost`, `split`];

/** The effect of a ball item (`ball-sticky` → `sticky`); null for the normal ball or an id
 * that is no special ball. */
export function ballEffect(itemId: string | null | undefined): SpecialBall | null {
  if (!itemId || !itemId.startsWith(`ball-`)) return null;
  const k = itemId.slice(5) as SpecialBall;
  return SPECIAL_BALLS.includes(k) ? k : null;
}

/** The split ball's two side balls: copies of `ball` at its apex with the velocity turned
 * round the vertical by -angle and +angle (config split.angleDeg), as plain balls. The main ball
 * flies on as the middle one. */
export function splitBalls(ball: BallSim, angleDeg = B.split.angleDeg): BallSim[] {
  return [-angleDeg, angleDeg].map(a => {
    const c = ball.clone();
    c.effect = null;
    turnVelocity(c, a * DEG);
    return c;
  });
}

/** Turns a ball's velocity (and spin) by `angle` radians round the vertical: positive turns
 * right, as the aim's yaw does. */
export function turnVelocity(ball: Pick<BallSim, 'velocity' | 'spin'>, angle: number): void {
  // the yaw convention: heading (sin y, -cos y); a turn by +a maps (x, z) through the rotation
  // that adds a to the heading
  const c = Math.cos(angle),
    s = Math.sin(angle);
  for (const v of [ball.velocity, ball.spin]) {
    const x = v.x * c - v.z * s,
      z = v.x * s + v.z * c;
    v.x = x;
    v.z = z;
  }
}

/** How good a ball's finish is (lower is better): holed first, then at rest by its distance to
 * the pin, then anything out of play (water, out of bounds) last. */
export function finishRank(phase: string, at: XZ, pin: XZ): number {
  if (phase === `holed`) return -1;
  if (phase === `rest`) return Math.hypot(at.x - pin.x, at.z - pin.z);
  return 1e9;
}

/** The index of the ball the player keeps of a split: the best finish (finishRank); ties to
 * the earliest (the middle ball is first). */
export function bestOf(balls: readonly { phase: string; position: XZ }[], pin: XZ): number {
  let best = 0,
    rank = Infinity;
  balls.forEach((b, i) => {
    const r = finishRank(b.phase, b.position, pin);
    if (r < rank) {
      rank = r;
      best = i;
    }
  });
  return best;
}
