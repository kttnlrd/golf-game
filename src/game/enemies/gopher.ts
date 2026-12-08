// The gopher (design/roguelite-scope.md 4.6): under its mound until a ball comes to rest within
// `range`; then it tunnels to the ball, pops up beside it (a telegraph of `popTime` seconds,
// when a club can bonk it) and carries it to a nearby lie, the meanest it can find within
// `moveMin`-`moveMax` metres: never into water, out of bounds, a lost-ball spot, a slope it
// would roll off, or the cup. Then it dives (still bonkable) and lies in wait there. One bonk
// and it is beaten. Modes: hidden → tunnel → up → dive → hidden; bonked (beaten).
// Pure: no browser.
import { CONFIG } from '../../config';
import type { Surface, XZ } from '../types';
import { between, headingTo, moveToward, setMode, tickBody } from './body';
import type { EnemyBody, EnemyHost } from './types';

const G = CONFIG['arcade.enemies'].gopher;

/** How much a gopher likes a lie for someone else's ball (higher: worse for the golfer). */
const MEAN: Partial<Record<Surface, number>> = { bunker: 3, rough: 2, fairway: 1, tee: 1, green: 0 };

/** Whether a club can reach it: up, or diving. */
export const gopherHittable = (b: EnemyBody): boolean => !b.defeated && !b.gone && (b.mode === 'up' || b.mode === 'dive');

/** Where the gopher carries a ball at `ball`: tries `tries` seeded spots around it and keeps the
 * meanest one where a ball can rest, never in the water, out of bounds or near the cup; null
 * when there is none. */
export function gopherTarget(b: { rs: number }, ball: XZ, host: Pick<EnemyHost, 'restOk' | 'surfaceAt' | 'pin'>): XZ | null {
  let best: XZ | null = null,
    score = -Infinity;
  for (let k = 0; k < G.tries; k++) {
    const a = between(b, 0, Math.PI * 2),
      d = between(b, G.moveMin, G.moveMax),
      x = ball.x + Math.cos(a) * d,
      z = ball.z + Math.sin(a) * d,
      jitter = between(b, 0, 0.5);
    if (Math.hypot(x - host.pin.x, z - host.pin.z) < G.pinClear) continue;
    const s = host.surfaceAt(x, z);
    if (s === 'water' || s === 'ob' || !host.restOk(x, z)) continue;
    const v = (MEAN[s] ?? 0) + jitter;
    if (v > score) {
      score = v;
      best = { x, z };
    }
  }
  return best;
}

/** One step of a gopher. */
export function updateGopher(b: EnemyBody, dt: number, host: EnemyHost, id: string): void {
  if (b.gone) return;
  const stunned = tickBody(b, dt);
  if (b.defeated) {
    // bonked: dizzy a moment, then down its hole for good
    if (b.t > G.bonkSeconds) b.gone = true;
    return;
  }
  if (stunned) return;
  const ball = host.ballRest;
  switch (b.mode) {
    case 'idle':
      setMode(b, 'hidden');
      break;
    case 'hidden':
      b.y = -0.3;
      if (host.aggressive && ball && b.cool <= 0 && Math.hypot(ball.x - b.x, ball.z - b.z) < G.range && Math.hypot(ball.x - host.pin.x, ball.z - host.pin.z) > G.pinClear) {
        const a = between(b, 0, Math.PI * 2);
        b.tx = ball.x + Math.cos(a) * 0.6;
        b.tz = ball.z + Math.sin(a) * 0.6;
        setMode(b, 'tunnel');
      }
      break;
    case 'tunnel': {
      if (!host.moving) break;
      if (!host.aggressive || !ball) {
        // the ball is gone (struck, or the golfer is at it): it stays down where it is
        b.homeX = b.x;
        b.homeZ = b.z;
        setMode(b, 'hidden');
        break;
      }
      if (moveToward(b, b.tx, b.tz, G.tunnelSpeed, dt) < 0.02) setMode(b, 'lurk');
      break;
    }
    case 'lurk': {
      if (!host.aggressive || !ball || Math.hypot(ball.x - b.x, ball.z - b.z) > 1.5) {
        b.homeX = b.x;
        b.homeZ = b.z;
        setMode(b, 'hidden');
        break;
      }
      const g = host.golfer;
      if (Math.hypot(g.x - b.x, g.z - b.z) < G.triggerRange) {
        b.y = 0;
        b.heading = headingTo(b.x, b.z, ball.x, ball.z);
        setMode(b, 'up');
        host.event({ type: 'pop', id, x: b.x, z: b.z });
      }
      break;
    }
    case 'up':
      b.y = 0;
      if (!host.aggressive) {
        setMode(b, 'dive');
        break;
      }
      if (b.t < G.popTime) break;
      if (ball) {
        const to = gopherTarget(b, ball, host);
        if (to) {
          host.moveBall(to.x, to.z);
          host.event({ type: 'moveBall', id, x: to.x, z: to.z });
          // it ran off with the ball and stands past its new lie (its new den clear of the ball)
          b.heading = headingTo(b.x, b.z, to.x, to.z);
          b.x = to.x + Math.sin(b.heading) * 1.1;
          b.z = to.z - Math.cos(b.heading) * 1.1;
        }
      }
      setMode(b, 'dive');
      break;
    case 'dive':
      b.y = -0.3 * Math.min(1, b.t / G.diveTime);
      if (b.t >= G.diveTime) {
        b.homeX = b.x;
        b.homeZ = b.z;
        b.cool = G.cooldown;
        setMode(b, 'hidden');
      }
      break;
  }
}
