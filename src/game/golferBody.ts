// The golfer's body on the hole: where he stands, which way he faces, how fast he moves and
// what he is doing. One module for the whole game: the session keeps one body in
// `session.golfer` (the same object for the whole session), updated every step in every state
// (the free roam, the walk, a fight, at the ball, where it is his stance), and knocks it with
// `session.knockGolfer(dir, strength)`. The enemies chase and knock it; the hazards' blasts and
// the views read it. The pace's pressure that brings out more enemies is roam.ts pressureAt.
// Pure: no browser, no three.js.
import { yawDir } from './math';

/** What the golfer is doing, as the things on the hole see it. */
export type GolferBodyState = 'idle' | 'walking' | 'running' | 'knocked' | 'address';

/** The golfer on the hole. heading: radians, the game's yaw (0 toward -z, sin yaw along +x;
 * math.ts yawDir); speed: m/s over the ground. */
export interface GolferBody {
  x: number;
  z: number;
  heading: number;
  speed: number;
  state: GolferBodyState;
}

/** A golfer standing at a point, facing a heading. */
export function createGolferBody(x = 0, z = 0, heading = 0, state: GolferBodyState = 'idle'): GolferBody {
  return { x, z, heading, speed: 0, state };
}

/** A body standing still at a spot (the roam branch's name for createGolferBody). */
export const golferAt = createGolferBody;

/** A knock's direction as a heading: a yaw already, or a direction on the ground (x, z). */
export function knockHeading(dir: number | { x: number; z: number }): number {
  return typeof dir === 'number' ? dir : Math.atan2(dir.x, -dir.z);
}

/** A knock in progress off the free roam (the walk, a fight): the push's velocity (m/s), the
 * time left and its length (s). In the roam the roam's own knock moves him (roam.ts knockRoam). */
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
