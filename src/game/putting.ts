// Putting: how far a full putt rolls (the meter's 100 %) and the power that rolls the ball to
// the hole on flat ground (the pin mark on the meter). No browser in here.
import { CONFIG } from '../config';
import type { PlayRules } from './difficulty';

const P = CONFIG.putting;

/**
 * The roll (m) of a 100 % putt on flat green. Casual: max(putting.rangeMin, putting.rangeFactor
 * x the distance to the hole), so the meter fits the putt; Real: shot.putterMaxDistance (20 m)
 * whatever the distance, as in the original build.
 */
export function puttRange(rules: Pick<PlayRules, 'scaledPutt'>, distToHole: number): number {
  return rules.scaledPutt ? Math.max(P.rangeMin, P.rangeFactor * distToHole) : CONFIG.shot.putterMaxDistance;
}

/**
 * The power that rolls a putt `distToHole` metres on flat green, for a meter whose 100 % rolls
 * `range` metres (a putt's roll is power x range: the launch speed goes with the square root
 * of power and the green's deceleration is constant). Capped at the meter's top.
 */
export function pinPower(range: number, distToHole: number): number {
  return Math.min(CONFIG.meter.maxPower, distToHole / range);
}
