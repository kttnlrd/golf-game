// The golfer in a fight (Arcade): where he stands, which way he faces, and his horizontal swing
// from the meter (the wind-up as the power builds, held for the tap, then through to the
// finish over combat.swingTime). The simple golfer is posed here; the realistic one plays the
// same phases on its swing clip (golferModel.ts, from play.ts's frame).
import { CONFIG } from '../../config';
import type { Session } from '../../game/session';
import type { Golfer } from '../../player/golfer';

const C = CONFIG[`arcade.enemies`].combat;

/** The swing's phase now: 1 wound back, 0 through, -1 the finish. */
export function attackPhase(session: Pick<Session, 'attack' | 'meter'>): number {
  const a = session.attack,
    m = session.meter;
  if (a) {
    const u = Math.min(1, a.t / C.swingTime),
      top = 0.3 + 0.7 * Math.min(1, a.power);
    // fast through the ball, easing into the finish
    return top + (-1 - top) * (1 - (1 - u) ** 2);
  }
  if (m.state === `power` || m.state === `accuracy`) return 0.3 + 0.7 * Math.min(1, m.power);
  return 0.3;
}

/** The wind-up the attack came from (or is at): 0.3 ready, to 1 a full wind-up. */
export function attackWind(session: Pick<Session, 'attack' | 'meter'>): number {
  const a = session.attack,
    m = session.meter;
  if (a) return 0.3 + 0.7 * Math.min(1, a.power);
  if (m.state === `power` || m.state === `accuracy`) return 0.3 + 0.7 * Math.min(1, m.power);
  return 0.3;
}

/** Poses the golfer for the fight this step. */
export function poseCombat(golfer: Golfer, session: Session): void {
  const g = session.golfer;
  golfer.attack(g, g.heading, session.groundAt(g.x, g.z), attackPhase(session));
}
