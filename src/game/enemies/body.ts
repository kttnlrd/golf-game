// What every enemy shares: a body made at a point, its own seeded random stream kept in its
// state (so a snapshot is the whole of it), steering over the ground, a hit's push dying away,
// stun and the flash. Pure: no browser.
import { hashSeed } from '../arcade/generator';
import type { EnemyBody, EnemyKind } from './types';

/** The next random number in [0, 1) from a body's own stream (mulberry32 on b.rs). */
export function rand(b: { rs: number }): number {
  b.rs = (b.rs + 0x6d2b79f5) >>> 0;
  let t = b.rs;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** A value between a and b from the stream. */
export const between = (b: { rs: number }, lo: number, hi: number): number => lo + rand(b) * (hi - lo);

/** A new body of a kind at a point, its stream seeded from the hole's seed and its id. */
export function makeBody(kind: EnemyKind, x: number, z: number, hp: number, seed: number, id: string): EnemyBody {
  return {
    kind,
    x,
    z,
    y: 0,
    heading: 0,
    vx: 0,
    vz: 0,
    mode: 'idle',
    t: 0,
    hp,
    stun: 0,
    cool: 0,
    homeX: x,
    homeZ: z,
    rs: hashSeed(seed, 'enemy', id) >>> 0,
    flash: 0,
    defeated: false,
    gone: false,
    tx: NaN,
    tz: NaN,
    aux: 0,
    phase: 0,
  };
}

/** Changes a body's mode (its clock restarts). */
export function setMode(b: EnemyBody, mode: string): void {
  b.mode = mode;
  b.t = 0;
}

/** Heading from one point to another (radians, yawDir's: 0 toward -z). */
export const headingTo = (fx: number, fz: number, tx: number, tz: number): number => Math.atan2(tx - fx, -(tz - fz));

/** Moves a body toward a point at a speed for dt; returns the distance left. */
export function moveToward(b: EnemyBody, tx: number, tz: number, speed: number, dt: number): number {
  const dx = tx - b.x,
    dz = tz - b.z,
    d = Math.hypot(dx, dz);
  if (d < 1e-9) return 0;
  const s = Math.min(d, speed * dt);
  b.x += (dx / d) * s;
  b.z += (dz / d) * s;
  b.heading = Math.atan2(dx, -dz);
  return d - s;
}

/** The timers every body runs: its mode's clock, cooldown, stun, flash and the push of a hit
 * (sliding it along, dying away). True while stunned. */
export function tickBody(b: EnemyBody, dt: number): boolean {
  b.t += dt;
  b.cool = Math.max(0, b.cool - dt);
  b.flash = Math.max(0, b.flash - dt);
  if (b.vx || b.vz) {
    b.x += b.vx * dt;
    b.z += b.vz * dt;
    const f = Math.exp(-6 * dt);
    b.vx *= f;
    b.vz *= f;
    if (Math.hypot(b.vx, b.vz) < 0.05) b.vx = b.vz = 0;
  }
  if (b.stun > 0) {
    b.stun = Math.max(0, b.stun - dt);
    return true;
  }
  return false;
}

/** A body as the hook shows it (rounded by the caller). */
export function bodySnapshot(b: EnemyBody): Record<string, unknown> {
  return { kind: b.kind, x: b.x, z: b.z, y: b.y, heading: b.heading, mode: b.mode, hp: b.hp, stun: b.stun, defeated: b.defeated, gone: b.gone };
}
