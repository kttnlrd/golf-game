// The angry plover (design/roguelite-scope.md 4.6): it circles its patch of rough; on the walk
// it swoops at the golfer (a peck knocks him a little, no wear), or lands by a ball at rest and
// pecks it up to `peckMax` metres (never into water, out of bounds or the cup). It is in reach
// of a club only low down (a swoop, on the ground); any hit sends it flapping off.
// Modes: circle → swoop → climb → circle; circle → land → peck → climb; flee (beaten).
// Pure: no browser.
import { CONFIG } from '../../config';
import { between, headingTo, moveToward, rand, setMode, tickBody } from './body';
import type { EnemyBody, EnemyHost } from './types';

const P = CONFIG['arcade.enemies'].plover;

/** Where the circle puts the plover at its angle. */
function circlePoint(b: EnemyBody): { x: number; z: number } {
  return { x: b.homeX + Math.cos(b.phase) * P.circleRadius, z: b.homeZ + Math.sin(b.phase) * P.circleRadius };
}

/** Whether a club can reach it: low enough, not beaten. */
export const ploverHittable = (b: EnemyBody): boolean => !b.defeated && !b.gone && b.y < P.hitHeight;

/** One step of a plover. */
export function updatePlover(b: EnemyBody, dt: number, host: EnemyHost, id: string): void {
  if (b.gone) return;
  tickBody(b, dt);
  b.aux = Math.max(0, b.aux - dt);
  const g = host.golfer;
  if (b.defeated) {
    // flapping off: up and away from the golfer, then gone
    const away = headingTo(g.x, g.z, b.x, b.z);
    b.x += Math.sin(away) * 8 * dt;
    b.z -= Math.cos(away) * 8 * dt;
    b.y += 3 * dt;
    b.heading = away;
    if (b.t > P.fleeSeconds) b.gone = true;
    return;
  }
  const easeY = (to: number, rate = 2) => (b.y += (to - b.y) * (1 - Math.exp(-rate * dt)));
  switch (b.mode) {
    case 'idle':
      b.phase = rand(b) * Math.PI * 2;
      b.y = P.circleHeight;
      setMode(b, 'circle');
      break;
    case 'circle': {
      b.phase += (P.circleSpeed / P.circleRadius) * dt;
      const c = circlePoint(b);
      moveToward(b, c.x, c.z, P.circleSpeed * 1.6, dt);
      easeY(P.circleHeight);
      if (!host.aggressive || b.cool > 0) break;
      const ball = host.ballRest,
        dg = Math.hypot(g.x - b.x, g.z - b.z);
      if (ball && b.aux <= 0 && Math.hypot(ball.x - b.homeX, ball.z - b.homeZ) < P.peckRange && Math.hypot(g.x - ball.x, g.z - ball.z) > 8) {
        const a = rand(b) * Math.PI * 2;
        b.tx = ball.x + Math.cos(a) * 0.35;
        b.tz = ball.z + Math.sin(a) * 0.35;
        setMode(b, 'land');
      } else if (dg < P.aggro) {
        setMode(b, 'swoop');
        host.event({ type: 'swoop', id, x: b.x, z: b.z });
      }
      break;
    }
    case 'swoop': {
      if (!host.aggressive) {
        setMode(b, 'climb');
        break;
      }
      const left = moveToward(b, g.x, g.z, P.swoopSpeed, dt);
      // down from the circle to chest height as it closes in
      easeY(left < 6 ? P.swoopHeight : P.circleHeight * 0.6, left < 6 ? 6 : 2);
      if (left < P.contact && b.y < P.hitHeight) {
        host.knockGolfer(b.heading, P.knock);
        host.event({ type: 'peck', id, x: g.x, z: g.z, ball: false });
        b.cool = P.cooldown;
        setMode(b, 'climb');
      } else if (b.t > 6) setMode(b, 'climb');
      break;
    }
    case 'climb': {
      b.phase += (P.circleSpeed / P.circleRadius) * dt;
      const c = circlePoint(b),
        left = moveToward(b, c.x, c.z, P.swoopSpeed * 0.8, dt);
      easeY(P.circleHeight, 1.5);
      if (left < 1 && b.y > P.circleHeight * 0.85) setMode(b, 'circle');
      break;
    }
    case 'land': {
      const ball = host.ballRest;
      if (!host.aggressive || !ball || Math.hypot(ball.x - b.tx, ball.z - b.tz) > 1) {
        setMode(b, 'climb');
        break;
      }
      const left = moveToward(b, b.tx, b.tz, P.landSpeed, dt);
      easeY(left < 3 ? 0 : P.circleHeight * 0.5, left < 3 ? 6 : 2);
      if (left < 0.05 && b.y < 0.08) {
        b.y = 0;
        b.heading = headingTo(b.x, b.z, ball.x, ball.z);
        setMode(b, 'peck');
      }
      break;
    }
    case 'peck': {
      const ball = host.ballRest;
      if (!host.aggressive || !ball || Math.hypot(ball.x - b.x, ball.z - b.z) > 1) {
        setMode(b, 'climb');
        break;
      }
      if (b.t < P.peckTime) break;
      // a nudge up to peckMax, along the way it faces give or take, to where a ball can rest
      for (let k = 0; k < 8; k++) {
        const a = b.heading + between(b, -1, 1),
          d = between(b, 0.3, P.peckMax),
          x = ball.x + Math.sin(a) * d,
          z = ball.z - Math.cos(a) * d;
        if (Math.hypot(x - host.pin.x, z - host.pin.z) < 0.6 || !host.restOk(x, z)) continue;
        host.moveBall(x, z);
        host.event({ type: 'peck', id, x, z, ball: true });
        break;
      }
      b.aux = P.peckCooldown;
      b.cool = P.cooldown;
      setMode(b, 'climb');
      break;
    }
  }
}
