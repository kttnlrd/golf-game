// The golfer as the rest of the game sees him (Arcade: the enemies read it each step): where he
// is on the ground, which way he faces (the game's yaw: 0 down -z, sin yaw along +x), how fast
// he moves and what he is doing. The session keeps one up to date on every step, in every state
// (Session.golfer); at the ball it is the ball's spot. Pure data: no browser, no three.js.

/** The golfer's body: position (m), heading (rad, the game's yaw), speed (m/s) and state. */
export interface GolferBody {
  x: number;
  z: number;
  heading: number;
  speed: number;
  state: 'idle' | 'walking' | 'running' | 'knocked' | 'address';
}

/** A body standing still at a spot. */
export function golferAt(x: number, z: number, heading = 0, state: GolferBody['state'] = 'idle'): GolferBody {
  return { x, z, heading, speed: 0, state };
}
