// Geese (design/roguelite-scope.md 4.6): a gaggle of `count` grazing by its spawn. When the
// golfer walks within `aggro` metres they honk and chase him (never beyond `leash` from home);
// a goose in `reach` winds up for `windup` seconds (the telegraph: neck out, a honk) and, if he
// is still within `strikeReach`, knocks him back (knockGolfer) and costs the club in hand
// wear(club, 'enemy'). `hp` hits beat one; it runs off. Modes: graze → chase → windup → chase;
// return (home); stun (a perfect hit); flee (beaten). Pure: no browser.
import { CONFIG } from '../../config';
import { between, headingTo, moveToward, setMode, tickBody } from './body';
import type { EnemyBody, EnemyHost } from './types';

const Q = CONFIG['arcade.enemies'].goose;

/** Whether a club can reach it: any goose not beaten. */
export const gooseHittable = (b: EnemyBody): boolean => !b.defeated && !b.gone;

/** One step of a goose; `flock`: its gaggle (it keeps its spacing from the others). */
export function updateGoose(b: EnemyBody, dt: number, host: EnemyHost, id: string, flock: readonly EnemyBody[]): void {
  if (b.gone) return;
  const stunned = tickBody(b, dt),
    g = host.golfer;
  if (b.defeated) {
    const away = headingTo(g.x, g.z, b.x, b.z);
    b.x += Math.sin(away) * Q.fleeSpeed * dt;
    b.z -= Math.cos(away) * Q.fleeSpeed * dt;
    b.heading = away;
    if (b.t > Q.fleeSeconds) b.gone = true;
    return;
  }
  if (stunned) {
    if (b.mode !== 'stun') setMode(b, 'stun');
    return;
  }
  if (b.mode === 'stun') setMode(b, 'chase');
  const dg = Math.hypot(g.x - b.x, g.z - b.z),
    dh = Math.hypot(g.x - b.homeX, g.z - b.homeZ),
    hunting = host.aggressive && dh < Q.leash;
  switch (b.mode) {
    case 'idle':
    case 'graze':
      if (b.mode === 'idle' || b.t > 2.5) {
        // a slow wander round home
        b.tx = b.homeX + between(b, -2, 2);
        b.tz = b.homeZ + between(b, -2, 2);
        setMode(b, 'graze');
      }
      if (host.moving) moveToward(b, b.tx, b.tz, 0.6, dt);
      if (hunting && dg < Q.aggro) {
        setMode(b, 'chase');
        host.event({ type: 'honk', id, x: b.x, z: b.z });
      }
      break;
    case 'chase':
      if (!hunting) {
        setMode(b, 'return');
        break;
      }
      if (dg > Q.reach * 0.9) moveToward(b, g.x, g.z, Q.speed, dt);
      else b.heading = headingTo(b.x, b.z, g.x, g.z);
      if (dg <= Q.reach && b.cool <= 0) {
        setMode(b, 'windup');
        host.event({ type: 'honk', id, x: b.x, z: b.z });
      }
      break;
    case 'windup':
      if (!host.aggressive) {
        setMode(b, 'return');
        break;
      }
      b.heading = headingTo(b.x, b.z, g.x, g.z);
      if (b.t < Q.windup) break;
      if (dg <= Q.strikeReach) {
        host.knockGolfer(b.heading, Q.knock);
        host.wear('enemy');
        host.event({ type: 'goose', id, x: g.x, z: g.z });
      }
      b.cool = Q.cooldown;
      setMode(b, 'chase');
      break;
    case 'return':
      if (hunting && dg < Q.aggro) {
        setMode(b, 'chase');
        break;
      }
      if (!host.moving || moveToward(b, b.homeX, b.homeZ, Q.speed * 0.6, dt) < 0.3) setMode(b, 'graze');
      break;
  }
  // the gaggle keeps apart, and off the golfer's feet
  if (host.moving && !b.defeated) {
    const dx = b.x - g.x,
      dz = b.z - g.z,
      d = Math.hypot(dx, dz),
      clear = Q.reach * 0.75;
    if (d > 1e-6 && d < clear) {
      b.x += (dx / d) * (clear - d);
      b.z += (dz / d) * (clear - d);
    }
  }
  if (host.moving)
    for (const o of flock) {
    if (o === b || o.gone || o.defeated) continue;
    const dx = b.x - o.x,
      dz = b.z - o.z,
      d = Math.hypot(dx, dz);
    if (d > 1e-6 && d < Q.spacing) {
      const push = ((Q.spacing - d) / d) * 0.5;
      b.x += dx * push;
      b.z += dz * push;
    }
  }
}
