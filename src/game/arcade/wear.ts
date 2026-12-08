// Club wear (design/roguelite-scope.md 4.1, design/arcade-contracts.md): wear() is the only way
// durability goes down. A clean swing, a mishit, a bunker shot, a tree, an enemy and an
// explosion each cost config `arcade.items.wear`, scaled by the club's wear stat (a swing's
// cost also takes wearAdd). Below `worn` the club carries shorter and its accuracy zone
// narrows (modifiers.ts); below `cracked` a mishit can snap it (a seeded draw). At 0 it is
// broken, unless Duct Tape is on it: the tape is used up and the club lives on at
// `ductTapeDurability`. Pure. No browser in here.
import { CONFIG } from '../../config';
import type { Rng } from '../rng';
import { BASE_STATS, clubStats, wearState, type ClubStats, type WearState } from './modifiers';
import { checkPutter, cloneRun, runRng, type OwnedClub, type RunState } from './run';

const IT = CONFIG[`arcade.items`];

export type WearCause = 'swing' | 'mishit' | 'bunker' | 'tree' | 'enemy' | 'explosion';
export const WEAR_CAUSES: readonly WearCause[] = [`swing`, `mishit`, `bunker`, `tree`, `enemy`, `explosion`];
/** The causes that are a swing of the club (wearAdd applies). */
const SWINGS: ReadonlySet<WearCause> = new Set([`swing`, `mishit`, `bunker`]);

export interface WearContext {
  /** The club's stats (default: none). */
  stats?: ClubStats;
  /** A mishit (the snap's draw), when the cause is not `mishit` itself (a bunker mishit). */
  mishit?: boolean;
  /** The snap's random draw (default: never snaps). */
  rng?: Rng;
  /** A factor on the cost (default 1): a perfect hit on an enemy costs half. */
  scale?: number;
}

export interface WearOutcome {
  club: OwnedClub;
  /** Durability lost. */
  lost: number;
  state: WearState;
  /** It broke (0, no tape): the club leaves the bag. */
  broke: boolean;
  /** A cracked club snapped on a mishit. */
  snapped: boolean;
  /** Duct tape saved it. */
  taped: boolean;
}

/** Wears a club for a cause: the new club (the old one is not changed) and what happened. */
export function wear(club: OwnedClub, cause: WearCause, ctx: WearContext = {}): WearOutcome {
  const st = ctx.stats ?? BASE_STATS,
    cost = Math.max(0, (IT.wear[cause] + (SWINGS.has(cause) ? st.wearAdd : 0)) * st.wear * (ctx.scale ?? 1)),
    before = club.durability,
    mishit = cause === `mishit` || !!ctx.mishit;
  let durability = Math.max(0, Math.round((before - cost) * 10) / 10),
    snapped = false,
    taped = false;
  // a cracked club and a mishit: it may snap
  if (mishit && durability > 0 && before < IT.cracked && ctx.rng && ctx.rng() < IT.snapChance) {
    durability = 0;
    snapped = true;
  }
  let upgrades = club.upgrades;
  if (durability <= 0 && upgrades.includes(`duct-tape`)) {
    upgrades = upgrades.filter(u => u !== `duct-tape`);
    durability = IT.ductTapeDurability;
    taped = true;
  }
  const out = { ...club, durability, upgrades: [...upgrades] };
  return { club: out, lost: Math.round((before - durability) * 10) / 10, state: wearState(durability), broke: durability <= 0, snapped, taped };
}

/** Wears the club in a bag slot within a run: its stats, the run's snap draw; a broken club
 * leaves the bag, and a run with no putter left is over. */
export function wearInRun(r0: RunState, slot: number, cause: WearCause, opts: { mishit?: boolean; scale?: number } = {}): { run: RunState; outcome: WearOutcome | null } {
  const owned = r0.bag[slot];
  if (!owned) return { run: r0, outcome: null };
  const r = cloneRun(r0),
    outcome = wear(owned, cause, { stats: clubStats(r, owned), mishit: opts.mishit, rng: runRng(r, `snap`), scale: opts.scale });
  if (outcome.broke) r.bag.splice(slot, 1);
  else r.bag[slot] = outcome.club;
  return { run: checkPutter(r), outcome };
}

/** Repairs a club by `amount` (to the most it holds). */
export function repair(club: OwnedClub, amount = IT.repair): OwnedClub {
  return { ...club, durability: Math.min(IT.durability, club.durability + amount) };
}
