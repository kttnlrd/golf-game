// Arcade's free walk to the ball (design/roguelite-scope.md 4.7): the golfer moved by the
// player (a direction in the camera's frame, and run), turning toward where he goes, slowed by
// rough, sand and climbing; tree trunks push him round, and he cannot step into a pond or over
// the out-of-bounds fence. The camera's heading follows him lazily (only while he walks away
// from it), so a sideways push walks across the screen rather than round in a circle. "To
// ball" walks him straight there. The pace bar's pressure is here too. Values: config
// `arcade.walk`. Pure: no browser, no three.js; the session steps it on the game's step.
import { CONFIG } from '../config';
import type { Surface, XZ } from './types';

const W = CONFIG[`arcade.walk`];
/** The camera trails the golfer only while the push is within this of straight ahead (25°). */
const FOLLOW_COS = Math.cos((25 * Math.PI) / 180);

/** What the player asks for this step: a direction in the camera's frame (x right, y away from
 * the camera; length up to 1, as far as a stick is pushed) and whether to run (the run key, or
 * a stick pushed past runStick: the input layer decides). */
export interface RoamInput {
  x: number;
  y: number;
  run: boolean;
  /** The keys' turn (A/D, the arrows): -1 left to 1 right. The camera turns at keyTurnRate
   * and he turns with it, so with keys alone W walks where the camera looks (the pad's stick
   * and the touch stick use x, y and leave this 0). */
  turn?: number;
}

export const NO_MOVE: RoamInput = { x: 0, y: 0, run: false };

/** The ground the golfer walks on. */
export interface RoamWorld {
  heightAt(x: number, z: number): number;
  surfaceAt(x: number, z: number): Surface;
  /** The tree trunks (circles on the ground). */
  trees: readonly (XZ & { trunkRadius: number })[];
}

/** The walk as it stands. */
export interface RoamState {
  x: number;
  z: number;
  /** Which way he faces (the game's yaw: 0 down -z). */
  heading: number;
  /** His velocity on the ground (m/s). */
  vx: number;
  vz: number;
  /** The camera's heading (it trails his). */
  camYaw: number;
  /** The stride's phase (a footstep each half turn). */
  phase: number;
  running: boolean;
  /** Knocked: seconds left of the stagger and the push (m/s) that dies away. */
  knock: { t: number; vx: number; vz: number } | null;
  /** "To ball": straight to `to`, `t` of `dur` seconds. */
  auto: { from: XZ; to: XZ; t: number; dur: number } | null;
}

/** A walk starting at `at`, facing (and the camera looking) along `heading`. */
export function createRoam(at: XZ, heading: number): RoamState {
  return { x: at.x, z: at.z, heading, vx: 0, vz: 0, camYaw: heading, phase: 0, running: false, knock: null, auto: null };
}

/** His ground speed (m/s). */
export const roamSpeed = (s: Pick<RoamState, 'vx' | 'vz'>): number => Math.hypot(s.vx, s.vz);

/** Where he may not stand: in the water or out of bounds (over the fence). */
export function blocked(world: RoamWorld, x: number, z: number): boolean {
  const s = world.surfaceAt(x, z);
  return s === `water` || s === `ob`;
}

/** The angle from a to b, wrapped to -pi..pi. */
export function angleTo(a: number, b: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/** How fast he goes on this ground (the surface's factor) and up this slope (along `dir`). */
export function groundFactor(world: RoamWorld, x: number, z: number, dx: number, dz: number): number {
  const surf = (W.surfaceSpeed as Record<string, number>)[world.surfaceAt(x, z)] ?? 1,
    look = 0.5,
    rise = (world.heightAt(x + dx * look, z + dz * look) - world.heightAt(x, z)) / look,
    slope = Math.max(W.slope.minFactor, Math.min(1, 1 - W.slope.uphillSlow * Math.max(0, rise)));
  return surf * slope;
}

/**
 * Moves from `from` toward `to` as far as the ground allows: out of every trunk (a circle of
 * its radius plus his), and never into water or over the fence (a blocked move slides along
 * one axis, else stays). A spot already blocked (a drop by the water's edge) may be left in any
 * direction. Returns where he ends up.
 */
export function collide(world: RoamWorld, from: XZ, to: XZ, radius: number = W.radius): XZ {
  let x = to.x,
    z = to.z;
  for (const t of world.trees) {
    const dx = x - t.x,
      dz = z - t.z,
      r = t.trunkRadius + radius;
    if (Math.abs(dx) > r || Math.abs(dz) > r) continue;
    const d = Math.hypot(dx, dz);
    if (d >= r) continue;
    if (d < 1e-9) {
      // right on its centre: back out the way he came
      const bx = from.x - t.x,
        bz = from.z - t.z,
        bl = Math.hypot(bx, bz) || 1;
      x = t.x + (bx / bl) * r;
      z = t.z + (bz / bl) * r;
    } else {
      x = t.x + (dx / d) * r;
      z = t.z + (dz / d) * r;
    }
  }
  if (!blocked(world, x, z) || blocked(world, from.x, from.z)) return { x, z };
  // slide along whichever axis stays on dry ground in bounds
  if (!blocked(world, x, from.z)) return { x, z: from.z };
  if (!blocked(world, from.x, z)) return { x: from.x, z };
  return { x: from.x, z: from.z };
}

/** Sets off "To ball": straight to `to`, at auto.speed or faster so it takes at most
 * auto.maxTime. */
export function startAuto(s: RoamState, to: XZ): void {
  const dist = Math.hypot(to.x - s.x, to.z - s.z),
    speed = Math.max(W.auto.speed, dist / W.auto.maxTime);
  s.auto = { from: { x: s.x, z: s.z }, to: { x: to.x, z: to.z }, t: 0, dur: Math.max(1e-3, dist / speed) };
  s.knock = null;
}

/** Knocked (an enemy, a blast): pushed `speed` m/s along `dir` (radians, the game's yaw),
 * the push dying away; he cannot walk until the stagger is over. Cancels "To ball". */
export function knockRoam(s: RoamState, dir: number, speed: number, seconds: number = W.knock.seconds): void {
  s.knock = { t: seconds, vx: Math.sin(dir) * speed, vz: -Math.cos(dir) * speed };
  s.auto = null;
}

/**
 * One step of the walk (dt s): "To ball" along its line; knocked, the push; else toward the
 * player's direction at walk or run speed (times the ground's factor), easing at accel, the
 * heading turning to the way he goes and the camera trailing it. Then the collisions. Returns
 * whether a foot came down this step (a footstep's sound).
 */
export function stepRoam(s: RoamState, input: RoamInput, world: RoamWorld, dt: number): boolean {
  const x0 = s.x,
    z0 = s.z;
  if (s.auto) {
    const a = s.auto;
    a.t = Math.min(a.dur, a.t + dt);
    const f = a.t / a.dur,
      dx = a.to.x - a.from.x,
      dz = a.to.z - a.from.z,
      len = Math.hypot(dx, dz);
    s.x = a.from.x + dx * f;
    s.z = a.from.z + dz * f;
    if (len > 1e-6) {
      s.heading = Math.atan2(dx, -dz);
      s.vx = (dx / a.dur) * (f < 1 ? 1 : 0);
      s.vz = (dz / a.dur) * (f < 1 ? 1 : 0);
    }
    s.camYaw += angleTo(s.camYaw, s.heading) * Math.min(1, dt * W.camFollowRate);
    s.running = len / a.dur > W.walkSpeed * 1.2;
  } else if (s.knock) {
    const k = s.knock;
    k.t -= dt;
    const decay = Math.exp(-W.knock.decay * dt);
    k.vx *= decay;
    k.vz *= decay;
    s.vx = k.vx;
    s.vz = k.vz;
    const to = collide(world, { x: s.x, z: s.z }, { x: s.x + s.vx * dt, z: s.z + s.vz * dt });
    s.x = to.x;
    s.z = to.z;
    s.running = false;
    if (k.t <= 0) {
      s.knock = null;
      s.vx = s.vz = 0;
    }
  } else {
    // the direction asked for, in the world: right of the camera and away from it
    const mag = Math.min(1, Math.hypot(input.x, input.y)),
      fx = Math.sin(s.camYaw),
      fz = -Math.cos(s.camYaw),
      rx = -fz,
      rz = fx;
    let tx = 0,
      tz = 0;
    // the keys' turn: the camera turns, and standing he turns round to face where it looks
    const turn = Math.max(-1, Math.min(1, input.turn ?? 0));
    if (turn !== 0) {
      s.camYaw += turn * W.keyTurnRate * dt;
      if (mag <= 1e-3) s.heading += angleTo(s.heading, s.camYaw) * Math.min(1, dt * W.turnRate);
    }
    s.running = mag > 0 && input.run;
    if (mag > 1e-3) {
      const l = Math.hypot(input.x, input.y),
        dx = (rx * input.x + fx * input.y) / l,
        dz = (rz * input.x + fz * input.y) / l,
        speed = mag * (s.running ? W.runSpeed : W.walkSpeed) * groundFactor(world, s.x, s.z, dx, dz);
      tx = dx * speed;
      tz = dz * speed;
      // he turns to face the way he goes
      const want = Math.atan2(dx, -dz);
      s.heading += angleTo(s.heading, want) * Math.min(1, dt * W.turnRate);
      // the camera trails him while he walks (nearly) straight away from it: a push to the side
      // or a diagonal walks across the view instead of round in circles
      if (input.y / l > FOLLOW_COS) s.camYaw += angleTo(s.camYaw, s.heading) * Math.min(1, dt * W.camFollowRate * mag);
    }
    // ease toward the wanted velocity at accel
    const ddx = tx - s.vx,
      ddz = tz - s.vz,
      dl = Math.hypot(ddx, ddz),
      most = W.accel * dt;
    if (dl <= most) {
      s.vx = tx;
      s.vz = tz;
    } else {
      s.vx += (ddx / dl) * most;
      s.vz += (ddz / dl) * most;
    }
    if (roamSpeed(s) < 1e-3) s.vx = s.vz = 0;
    const to = collide(world, { x: s.x, z: s.z }, { x: s.x + s.vx * dt, z: s.z + s.vz * dt });
    // stopped by a trunk, the water or the fence: the velocity is what he really moved
    if (dt > 0) {
      s.vx = (to.x - s.x) / dt;
      s.vz = (to.z - s.z) / dt;
    }
    s.x = to.x;
    s.z = to.z;
  }
  // the stride: its phase from the distance covered (the cadence capped)
  const moved = Math.hypot(s.x - x0, s.z - z0),
    before = Math.floor(s.phase / Math.PI);
  s.phase += Math.min((moved * Math.PI) / (2 * W.stride), dt * CONFIG.flow.walkMaxCadence * 1.6);
  return Math.floor(s.phase / Math.PI) > before;
}

/**
 * The pace bar's pressure (0 to 1) after `t` seconds of walking on a hole of par `par`: none
 * for pace.gracePerPar seconds a par stroke, rising to 1 at pace.fullPerPar seconds a par
 * stroke (eased by pace.curve). The enemies branch reads it (Session.pressure).
 */
export function pressureAt(t: number, par: number): number {
  const P = W.pace,
    grace = P.gracePerPar * par,
    full = P.fullPerPar * par,
    f = Math.max(0, Math.min(1, (t - grace) / Math.max(1e-6, full - grace)));
  return Math.pow(f, P.curve);
}

/** How far through the hole's "day" the pace bar is (0 dawn to 1 dusk): t against the time
 * pressure is full. */
export function dayFraction(t: number, par: number): number {
  return Math.max(0, Math.min(1, t / (W.pace.fullPerPar * par)));
}
