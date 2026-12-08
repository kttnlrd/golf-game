// The explosive barrel: a squat cylinder on the ground. The ball touching it, the golfer
// walking into it or his club coming through within reach sets it off: a radial blast throws
// a moving ball (strength falling off with distance), knocks the golfer and wears his club if
// he is inside the blast, and sets off other barrels inside it a moment later. The barrel is
// then gone. Values: arcade.hazards.barrel (params override). Pure.
import { CONFIG } from '../../config';
import type { XYZ } from '../types';
import { numParam } from './registry';
import type { BallBody, EntityBehaviour, EntityCtx, HoleEntity } from './types';

const B = CONFIG.arcade.hazards.barrel;
const R_BALL = CONFIG.ball.radius;

export interface BarrelState {
  gone: boolean;
  /** Seconds until a chained blast goes off (-1: not lit). */
  fuse: number;
  /** The ground under it. */
  y: number;
}

/** A barrel's numbers: its own params over the config's. */
export function barrelSpec(e: HoleEntity) {
  return {
    radius: numParam(e, 'radius', B.radius),
    height: numParam(e, 'height', B.height),
    blastRadius: numParam(e, 'blastRadius', B.blastRadius),
    strength: numParam(e, 'strength', B.strength),
    upBias: numParam(e, 'upBias', B.upBias),
    falloffPower: numParam(e, 'falloffPower', B.falloffPower),
    jitter: numParam(e, 'jitter', B.jitter),
  };
}

/**
 * The speed a blast centred at `c` adds to a ball at `p` (m/s): along the line from the blast
 * to the ball, tipped up by upBias and turned by `turn` radians round the vertical, of
 * strength x (1 - d / blastRadius)^falloffPower; nothing at or beyond the blast radius.
 */
export function blastImpulse(c: XYZ, p: XYZ, spec: ReturnType<typeof barrelSpec>, turn = 0): XYZ {
  const dx = p.x - c.x,
    dy = p.y - c.y,
    dz = p.z - c.z,
    d = Math.hypot(dx, dy, dz);
  if (d >= spec.blastRadius) return { x: 0, y: 0, z: 0 };
  const h = Math.hypot(dx, dz);
  // straight up when the ball is right over the blast
  let ux = h > 1e-6 ? dx / h : 0,
    uz = h > 1e-6 ? dz / h : 0;
  const cs = Math.cos(turn),
    sn = Math.sin(turn),
    rx = ux * cs - uz * sn;
  uz = ux * sn + uz * cs;
  ux = rx;
  const horiz = h / Math.max(d, 1e-6),
    vy = Math.max(0, dy / Math.max(d, 1e-6)) + spec.upBias,
    len = Math.hypot(horiz, vy) || 1,
    mag = spec.strength * Math.pow(1 - d / spec.blastRadius, spec.falloffPower);
  return { x: (ux * horiz * mag) / len, y: (vy * mag) / len, z: (uz * horiz * mag) / len };
}

/** Sets the barrel off: the blast on the ball (moving, or at rest: knocked on its way) and
 * the golfer, the chain to others. */
function explode(s: BarrelState, e: HoleEntity, ctx: EntityCtx): void {
  if (s.gone) return;
  s.gone = true;
  s.fuse = -1;
  const spec = barrelSpec(e),
    c = { x: e.x, y: s.y + spec.height / 2, z: e.z },
    turn = (ctx.rng() * 2 - 1) * spec.jitter;
  ctx.emit({ type: 'explosion', id: e.id, x: c.x, y: c.y, z: c.z, strength: spec.strength });
  const ball = ctx.ball ?? ctx.restBall;
  if (ball) {
    const dv = blastImpulse(c, ball.position, spec, turn);
    if (dv.x || dv.y || dv.z) {
      if (!ctx.ball) ctx.knock?.();
      ball.velocity.x += dv.x;
      ball.velocity.y += dv.y;
      ball.velocity.z += dv.z;
      ball.spin.x = ball.spin.y = ball.spin.z = 0;
      ball.position.y = Math.max(ball.position.y, ctx.heightAt(ball.position.x, ball.position.z) + R_BALL + 1e-3);
      ball.phase = 'flight';
    }
  }
  const g = ctx.golfer;
  if (g && Math.hypot(g.x - c.x, g.z - c.z) < spec.blastRadius) {
    ctx.wear?.('explosion');
    ctx.emit({ type: 'knock', id: e.id, x: c.x, z: c.z, seconds: B.knockSeconds });
  }
  for (const o of ctx.others('barrel')) {
    const os = o.state as unknown as BarrelState;
    if (o.def === e || os.gone || os.fuse >= 0) continue;
    if (Math.hypot(o.def.x - e.x, o.def.z - e.z) < spec.blastRadius * 0.8) os.fuse = B.chainDelay;
  }
}

export const barrel: EntityBehaviour<BarrelState> = {
  create: (e, ctx) => ({ gone: false, fuse: -1, y: ctx.heightAt(e.x, e.z) }),
  update(s, dt, ctx, e) {
    if (s.gone || s.fuse < 0) return;
    s.fuse -= dt;
    if (s.fuse <= 0) explode(s, e, ctx);
  },
  onBallContact(s, ball: BallBody, ctx, e, from) {
    if (s.gone) return false;
    const spec = barrelSpec(e),
      p = ball.position,
      reach = spec.radius + R_BALL;
    // the closest the ball's move came to the barrel's axis (a fast ball moves 0.3 m a substep)
    const mx = p.x - from.x,
      mz = p.z - from.z,
      l2 = mx * mx + mz * mz,
      t = l2 > 0 ? Math.max(0, Math.min(1, ((e.x - from.x) * mx + (e.z - from.z) * mz) / l2)) : 1,
      cx = from.x + mx * t - e.x,
      cz = from.z + mz * t - e.z,
      y = from.y + (p.y - from.y) * t;
    if (cx * cx + cz * cz >= reach * reach || y - R_BALL > s.y + spec.height || y + R_BALL < s.y) return false;
    p.x = from.x + mx * t;
    p.z = from.z + mz * t;
    p.y = Math.max(y, ctx.heightAt(p.x, p.z) + R_BALL);
    explode(s, e, ctx);
    return true;
  },
  onGolferContact(s, g, ctx, e) {
    if (s.gone) return;
    const spec = barrelSpec(e),
      reach = g.club ? B.clubReach : g.reach;
    if (Math.hypot(g.x - e.x, g.z - e.z) < spec.radius + reach) explode(s, e, ctx);
  },
  // a boom ball's blast lights it: it goes off a moment later and chains (the walk branch)
  onBlast(s) {
    if (!s.gone && s.fuse < 0) s.fuse = B.chainDelay;
  },
  snapshot: s => ({ gone: s.gone, fuse: s.fuse }),
};
