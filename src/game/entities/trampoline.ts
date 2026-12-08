// The trampoline: a round pad a little above the ground. A ball dropping onto it comes back up
// faster than it fell (restitution over 1, never less than minLaunch m/s up); a ball rolling
// onto it is thrown up at rollLaunch, so a chip or a putt can use it on purpose. Values:
// arcade.hazards.trampoline (params override). Pure.
import { CONFIG } from '../../config';
import { numParam } from './registry';
import type { EntityBehaviour, HoleEntity } from './types';

const T = CONFIG.arcade.hazards.trampoline;
const R_BALL = CONFIG.ball.radius;

export interface TrampolineState {
  y: number;
  /** Seconds before it can launch again (one bounce, not one a substep). */
  cool: number;
  /** Launches so far. */
  launches: number;
  /** Seconds since the last launch (the pad's wobble in the view). */
  since: number;
}

export function trampolineSpec(e: HoleEntity) {
  return {
    radius: numParam(e, 'radius', T.radius),
    height: numParam(e, 'height', T.height),
    restitution: numParam(e, 'restitution', T.restitution),
    minLaunch: numParam(e, 'minLaunch', T.minLaunch),
    rollLaunch: numParam(e, 'rollLaunch', T.rollLaunch),
    keep: numParam(e, 'keep', T.keep),
  };
}

/** The vertical speed a pad gives a ball meeting it at vy (m/s, negative falling), rolling or not. */
export function trampolineLaunch(vy: number, rolling: boolean, spec: ReturnType<typeof trampolineSpec>): number {
  return rolling ? spec.rollLaunch : Math.max(-vy * spec.restitution, spec.minLaunch);
}

export const trampoline: EntityBehaviour<TrampolineState> = {
  create: (e, ctx) => ({ y: ctx.heightAt(e.x, e.z), cool: 0, launches: 0, since: 99 }),
  update(s, dt) {
    if (s.cool > 0) s.cool = Math.max(0, s.cool - dt);
    s.since += dt;
  },
  onBallContact(s, ball, ctx, e, from) {
    if (s.cool > 0) return false;
    const spec = trampolineSpec(e),
      p = ball.position,
      v = ball.velocity,
      top = s.y + spec.height + R_BALL,
      d = Math.hypot(p.x - e.x, p.z - e.z);
    if (d >= spec.radius) return false;
    const rolling = ball.phase === 'roll';
    // from above: it came down through the pad's top this substep; rolling: it rolled onto it
    const dropped = !rolling && v.y < 0 && p.y <= top && from.y >= top - 0.05;
    if (!dropped && !rolling) return false;
    const vy = trampolineLaunch(v.y, rolling, spec);
    v.x *= spec.keep;
    v.z *= spec.keep;
    v.y = vy;
    p.y = Math.max(p.y, top);
    ball.phase = 'flight';
    s.cool = CONFIG.arcade.hazards.trampoline.cooldown;
    s.launches++;
    s.since = 0;
    ctx.emit({ type: 'trampoline', id: e.id, x: e.x, z: e.z, speed: vy });
    return true;
  },
  snapshot: s => ({ launches: s.launches }),
};
