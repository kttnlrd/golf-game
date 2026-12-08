// The sprinkler: a head on the ground whose jet turns round it while it is on (onTime seconds
// of every period). A ball rolling (or skimming below maxHeight) through the jet is pushed
// along it, harder near the head: sideways to its line. Values: arcade.hazards.sprinkler
// (params override); the turn starts at the entity's rot, the timer at a seeded phase. Pure.
import { CONFIG } from '../../config';
import { numParam } from './registry';
import type { EntityBehaviour, HoleEntity } from './types';

const S = CONFIG.arcade.hazards.sprinkler;

export interface SprinklerState {
  /** The jet's direction (radians from +x toward +z). */
  angle: number;
  on: boolean;
  /** Where in its period the timer started (seconds). */
  phase: number;
  y: number;
}

export function sprinklerSpec(e: HoleEntity) {
  return {
    radius: numParam(e, 'radius', S.radius),
    strength: numParam(e, 'strength', S.strength),
    period: Math.max(0.1, numParam(e, 'period', S.period)),
    onTime: numParam(e, 'onTime', S.onTime),
    spin: numParam(e, 'spin', S.spin),
    spread: numParam(e, 'spread', S.spread),
  };
}

/** Whether a sprinkler is on at time t (its timer started `phase` seconds into its period). */
export function sprinklerOn(t: number, phase: number, spec: { period: number; onTime: number }): boolean {
  const k = (((t + phase) % spec.period) + spec.period) % spec.period;
  return k < spec.onTime;
}

/** The push (m/s²) a jet pointing at `angle` from (sx, sz) gives a ball at (x, z); null outside it. */
export function jetPush(sx: number, sz: number, angle: number, x: number, z: number, spec: ReturnType<typeof sprinklerSpec>): { x: number; z: number } | null {
  const dx = x - sx,
    dz = z - sz,
    d = Math.hypot(dx, dz);
  if (d >= spec.radius || d < 1e-6) return null;
  let off = Math.atan2(dz, dx) - angle;
  off = Math.atan2(Math.sin(off), Math.cos(off));
  if (Math.abs(off) > spec.spread) return null;
  const a = spec.strength * (1 - d / spec.radius);
  return { x: Math.cos(angle) * a, z: Math.sin(angle) * a };
}

export const sprinkler: EntityBehaviour<SprinklerState> = {
  create(e, ctx) {
    const spec = sprinklerSpec(e);
    return { angle: e.rot ?? 0, on: false, phase: ctx.rng() * spec.period, y: ctx.heightAt(e.x, e.z) };
  },
  update(s, dt, ctx, e) {
    const spec = sprinklerSpec(e),
      on = sprinklerOn(ctx.time, s.phase, spec);
    if (on !== s.on) {
      s.on = on;
      ctx.emit({ type: 'sprinkler', id: e.id, on });
    }
    if (on) s.angle = (s.angle + spec.spin * dt) % (Math.PI * 2);
  },
  onBallContact(s, ball, ctx, e) {
    if (!s.on) return false;
    const p = ball.position;
    if (ball.phase !== 'roll' && p.y - ctx.heightAt(p.x, p.z) > S.maxHeight) return false;
    const push = jetPush(e.x, e.z, s.angle, p.x, p.z, sprinklerSpec(e));
    if (!push) return false;
    const dt = 1 / CONFIG.sim.substepsPerSecond;
    ball.velocity.x += push.x * dt;
    ball.velocity.z += push.z * dt;
    return true;
  },
  snapshot: s => ({ on: s.on, angle: s.angle }),
};
