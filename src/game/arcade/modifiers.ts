// Club stats as multipliers over the engine's club (config `clubs`), and how modifiers stack:
// every `add` is summed, every `mul` multiplied, then any `set` wins (the last one). The same
// list in any order gives the same stats. A club's stats are its item's modifiers, its own
// upgrades and the run-wide upgrades, then its wear (worn: shorter and narrower). The session
// reads them into the shot model (carry, accuracy zone, spin, wind drift) and the wear.
// No browser in here.
import { CONFIG } from '../../config';
import { clubItem, item, type UpgradeItem } from './items';
import type { OwnedClub, RunState } from './run';

/** A club's stats in play. Every value is a factor (1 none) or an amount (0 none). */
export interface ClubStats {
  /** Carry factor (the launch speed is scaled to give it). */
  carry: number;
  /** Accuracy zone width factor (over 1 forgives a missed tap). */
  accuracy: number;
  /** Backspin factor. */
  spin: number;
  /** Wind drift factor (the wind the ball feels). */
  drift: number;
  /** Wear factor, and wear added to every swing. */
  wear: number;
  wearAdd: number;
  /** Aim line length factor (the view's). */
  aimLine: number;
  /** The cup pulls a ball at rest within this many metres (putting). */
  cupPull: number;
  /** Slope arrows on every green (1) or not (0). */
  slopeArrows: number;
  /** Coins for each par or better, and the coins factor. */
  parCoins: number;
  coins: number;
  /** Bank strokes for each birdie or better. */
  bankPerBirdie: number;
  /** Hazard factor (the hazards branch reads it). */
  hazards: number;
  /** Combat (reserved for the enemies branch): knockback and damage factors. */
  knockback: number;
  damage: number;
}

export type Stat = keyof ClubStats;
export interface Modifier {
  stat: Stat;
  op: 'add' | 'mul' | 'set';
  value: number;
}

/** No modifiers: the engine club as it is. */
export const BASE_STATS: Readonly<ClubStats> = {
  carry: 1,
  accuracy: 1,
  spin: 1,
  drift: 1,
  wear: 1,
  wearAdd: 0,
  aimLine: 1,
  cupPull: 0,
  slopeArrows: 0,
  parCoins: 0,
  coins: 1,
  bankPerBirdie: 0,
  hazards: 1,
  knockback: 1,
  damage: 1,
};

/** Stacks modifiers on base stats: adds summed, then factors multiplied, then sets. */
export function applyModifiers(base: ClubStats, mods: readonly Modifier[]): ClubStats {
  const out = { ...base };
  for (const m of mods) if (m.op === `add`) out[m.stat] += m.value;
  for (const m of mods) if (m.op === `mul`) out[m.stat] *= m.value;
  for (const m of mods) if (m.op === `set`) out[m.stat] = m.value;
  return out;
}

const IT = CONFIG[`arcade.items`];

/** The wear band a durability is in. */
export type WearState = 'fine' | 'worn' | 'cracked' | 'broken';
export function wearState(durability: number): WearState {
  return durability <= 0 ? `broken` : durability < IT.cracked ? `cracked` : durability < IT.worn ? `worn` : `fine`;
}

/** The run-wide upgrades' modifiers. */
export function runMods(run: Pick<RunState, 'upgrades'>): Modifier[] {
  return run.upgrades.flatMap(id => (item(id) as UpgradeItem).mods);
}

/** The stats of a club in the bag: its item, its upgrades, the run's, then its wear. */
export function clubStats(run: Pick<RunState, 'upgrades'>, club: OwnedClub): ClubStats {
  const it = clubItem(club.itemId),
    own = club.upgrades.flatMap(id => (item(id) as UpgradeItem).mods),
    s = applyModifiers(BASE_STATS, [...it.mods, ...own, ...runMods(run)]);
  // worn and cracked: shorter and the accuracy zone narrower
  if (club.durability < IT.worn) {
    s.carry *= IT.wornCarry;
    s.accuracy *= IT.wornAccuracy;
  }
  return s;
}

/** The run's own stats (run-wide upgrades only): coins, bank, hazards, slope arrows. */
export function runStats(run: Pick<RunState, 'upgrades'>): ClubStats {
  return applyModifiers(BASE_STATS, runMods(run));
}

/** The launch speed factor that gives a carry factor (carry grows about as speed^(1/k)). */
export function speedForCarry(carry: number): number {
  return carry === 1 ? 1 : carry ** IT.carrySpeedExponent;
}

/** A launch as a club's stats change it: the speed for its carry and its spin (a putt keeps
 * its speed: the putt meter is fitted to the hole). Unchanged stats give the same launch. */
export function adjustLaunch<L extends { speed: number; backspinRpm?: number; sidespinRpm?: number }>(launch: L, stats: ClubStats, putter: boolean): L {
  if (putter) return launch;
  const out = { ...launch, speed: launch.speed * speedForCarry(stats.carry) };
  if (stats.spin !== 1) {
    if (out.backspinRpm !== undefined) out.backspinRpm *= stats.spin;
    if (out.sidespinRpm !== undefined) out.sidespinRpm *= stats.spin;
  }
  return out;
}

/** The marker as the accuracy zone's width changes it (wider: a miss reads nearer centre). */
export const scaleMarker = (marker: number, stats: ClubStats): number => marker / Math.max(0.05, stats.accuracy);
