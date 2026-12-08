// The golfer's body on the hole: where he stands, which way he faces, how fast he moves and
// what he is doing. Shared by the roam branch (free walking) and the enemies branch (what the
// enemies chase and knock): the session keeps one in `session.golfer`, updated every step in
// every state, and knocks it with `session.knockGolfer(dir, strength)`. Pure: no browser.
import { yawDir } from './math';

/** What the golfer is doing, as the things on the hole see it. */
export type GolferBodyState = 'idle' | 'walking' | 'running' | 'knocked' | 'address';

/** The golfer on the hole. heading: radians, 0 toward -z (the aim's convention, math.ts
 * yawDir); speed: m/s over the ground. */
export interface GolferBody {
  x: number;
  z: number;
  heading: number;
  speed: number;
  state: GolferBodyState;
}

/** A golfer standing at a point, facing a heading. */
export function createGolferBody(x = 0, z = 0, heading = 0): GolferBody {
  return { x, z, heading, speed: 0, state: 'idle' };
}

/** A knock in progress: the push's velocity (m/s), the time left and its length (s). */
export interface Knock {
  vx: number;
  vz: number;
  t: number;
  seconds: number;
}

/** A knock toward heading `dir` (radians, yawDir's convention) at `strength` m/s, lasting
 * `seconds`. */
export function startKnock(dir: number, strength: number, seconds: number): Knock {
  const d = yawDir(dir);
  return { vx: d.x * strength, vz: d.z * strength, t: seconds, seconds };
}

/** One step of a knock: the body is pushed along and the push dies away (friction per
 * second); returns false once it is over. */
export function stepKnock(body: GolferBody, k: Knock, dt: number, friction: number): boolean {
  body.x += k.vx * dt;
  body.z += k.vz * dt;
  const f = Math.exp(-friction * dt);
  k.vx *= f;
  k.vz *= f;
  body.speed = Math.hypot(k.vx, k.vz);
  body.state = 'knocked';
  k.t -= dt;
  return k.t > 0;
}

/** The dawdling pressure for a time on the hole: 0 until `grace` seconds, rising to 1 over
 * `ramp` seconds. */
export function pressureFor(seconds: number, grace: number, ramp: number): number {
  return Math.min(1, Math.max(0, (seconds - grace) / Math.max(1e-6, ramp)));
}
