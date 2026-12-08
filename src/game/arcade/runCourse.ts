// An Arcade run's course: nine generated holes in three acts (Meadow, Links, Badlands), the
// third of each act a boss hole, all from the run's seed; and the daily seed, the same for
// everyone on a UTC day (design/roguelite-scope.md 3 and 4.8). Pure. No browser in here.
import { CONFIG } from '../../config';
import { mulberry32 } from '../rng';
import type { Hole } from '../types';
import { generateHole, hashSeed, type Act, type HoleInAct, type Par } from './generator';

const G = CONFIG.arcade.generator;

/** Holes in a run. */
export const RUN_HOLES = 9;

/** Where a hole of the run sits: its act and place in the act (2: the boss hole). */
export function holePlace(holeNumber: number): { act: Act; holeInAct: HoleInAct } {
  const i = Math.max(0, Math.min(RUN_HOLES - 1, Math.round(holeNumber) - 1));
  return { act: Math.floor(i / 3) as Act, holeInAct: (i % 3) as HoleInAct };
}

/**
 * The run's pars, hole 1 to 9: one of arcade.generator.coursePars (how many par 3s, 4s and 5s;
 * each sums to 9 holes and a par of 35 to 37), shuffled so no act has three holes of one par
 * and no boss hole is a par 3.
 */
export function parPlan(seed: number): Par[] {
  const rng = mulberry32(hashSeed(seed, 'pars')),
    mix = G.coursePars[Math.floor(rng() * G.coursePars.length)],
    pars: Par[] = [...Array(mix[0]).fill(3), ...Array(mix[1]).fill(4), ...Array(mix[2]).fill(5)];
  const good = (p: Par[]): boolean =>
    [0, 1, 2].every(a => !(p[a * 3] === p[a * 3 + 1] && p[a * 3 + 1] === p[a * 3 + 2]) && p[a * 3 + 2] !== 3);
  for (let tries = 0; tries < 200; tries++) {
    for (let i = pars.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pars[i], pars[j]] = [pars[j], pars[i]];
    }
    if (good(pars)) return pars;
  }
  // a fixed order that meets both rules, for a mix the shuffles never placed (none in practice)
  return [3, 4, 5, 4, 3, 5, 4, 3, 4].slice(0, RUN_HOLES) as Par[];
}

/** The seed of one hole of a run. */
export const holeSeed = (runSeed: number, holeNumber: number): number => hashSeed(runSeed, 'hole', holeNumber);

/** One hole of a run (1 to 9), generated on its own: the run branch's holeForRun(run) plugs
 * in here. The same as courseForRun(seed)[holeNumber - 1]. */
export function generatedHoleForRun(seed: number, holeNumber: number): Hole {
  const { act, holeInAct } = holePlace(holeNumber);
  return generateHole({ seed: holeSeed(seed, holeNumber), act, holeInAct, par: parPlan(seed)[act * 3 + holeInAct] });
}

/** The run's nine holes, numbered 1 to 9: three acts of three, the third of each a boss hole. */
export function courseForRun(seed: number): Hole[] {
  return Array.from({ length: RUN_HOLES }, (_, i) => generatedHoleForRun(seed, i + 1));
}

/** The daily run's day: the UTC calendar date as YYYY-MM-DD (the day dailySeed uses). */
export function dailyKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The daily seed: the same for every player on a UTC calendar day (from the date's year,
 * month and day only, not the time). */
export function dailySeed(date: Date): number {
  const day = date.getUTCFullYear() * 10000 + (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
  return hashSeed(day, 'daily');
}
