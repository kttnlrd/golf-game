// The gust zone: a circle where, for `duration` seconds of every `period`, the wind spikes by
// up to `strength` m/s (rising and falling as a sine), fading out over the last `edge` share
// of the radius. Each gust blows a new way, drawn from the session's seeded RNG as it starts.
// `warn` seconds before a gust the leaves start to stir (the view's telegraph). Values:
// arcade.hazards.gust_zone (params override); params.dir fixes the direction. Pure.
import { CONFIG } from '../../config';
import { smoothstep } from '../math';
import type { XZ } from '../types';
import { numParam } from './registry';
import type { EntityBehaviour, HoleEntity } from './types';

const G = CONFIG.arcade.hazards.gust_zone;

export interface GustState {
  /** The gust's direction (radians from +x toward +z) and its strength now, 0 to 1. */
  dir: number;
  level: number;
  /** 0 to 1 over the warn seconds before a gust (0 during and after it). */
  warn: number;
  /** Which gust this is (floor of time over period); a new one draws a new direction. */
  index: number;
  /** Gusts so far. */
  gusts: number;
}

export function gustSpec(e: HoleEntity) {
  return {
    radius: numParam(e, 'radius', G.radius),
    strength: numParam(e, 'strength', G.strength),
    period: Math.max(0.5, numParam(e, 'period', G.period)),
    duration: numParam(e, 'duration', G.duration),
    phase: numParam(e, 'phase', 0),
  };
}

/** The gust's level (0 to 1) at time t: a sine over its first `duration` seconds of each period. */
export function gustLevel(t: number, spec: { period: number; duration: number; phase: number }): number {
  const k = (((t + spec.phase) % spec.period) + spec.period) % spec.period;
  return k < spec.duration ? Math.sin((Math.PI * k) / spec.duration) : 0;
}

/** 0 to 1 over the warn seconds before the next gust starts. */
export function gustWarn(t: number, spec: { period: number; duration: number; phase: number }): number {
  const k = (((t + spec.phase) % spec.period) + spec.period) % spec.period,
    left = spec.period - k;
  return k >= spec.duration && left < G.warn ? 1 - left / G.warn : 0;
}

export const gustZone: EntityBehaviour<GustState> = {
  create: () => ({ dir: 0, level: 0, warn: 0, index: -1, gusts: 0 }),
  update(s, _dt, ctx, e) {
    const spec = gustSpec(e),
      t = ctx.time,
      index = Math.floor((t + spec.phase) / spec.period),
      fixed = e.params?.dir;
    if (index !== s.index) {
      // a new period: the next gust's direction (drawn even when fixed, so streams stay in step)
      s.index = index;
      const r = ctx.rng() * Math.PI * 2;
      s.dir = typeof fixed === 'number' ? fixed : r;
    }
    const level = gustLevel(t, spec);
    if ((level > 0) !== (s.level > 0)) {
      if (level > 0) s.gusts++;
      ctx.emit({ type: 'gust', id: e.id, on: level > 0 });
    }
    s.level = level;
    s.warn = gustWarn(t, spec);
  },
  windAt(s, x, z, e): XZ | null {
    if (s.level <= 0) return null;
    const spec = gustSpec(e),
      d = Math.hypot(x - e.x, z - e.z);
    if (d >= spec.radius) return null;
    const k = spec.strength * s.level * (1 - smoothstep(spec.radius * (1 - G.edge), spec.radius, d));
    return { x: Math.cos(s.dir) * k, z: Math.sin(s.dir) * k };
  },
  snapshot: s => ({ level: s.level, dir: s.dir, warn: s.warn, gusts: s.gusts }),
};
