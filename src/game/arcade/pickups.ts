// What a pickup found on the walk gives the run (design/roguelite-scope.md 4.7): coins (more each
// act), a special ball (the hole's own, else a rarity roll), a repair kit (+40 to a club the
// player picks, or the most worn), a club part (a small upgrade on a club) or a lost ball (coins
// or a common special ball). Every draw comes from the run's own stream (runRng), so the same
// seed and the same walk give the same run. Values: config `arcade.walk.pickups`. Pure: each
// function returns a new run.
import { CONFIG } from '../../config';
import type { Rng } from '../rng';
import { BALLS, UPGRADES, item, unlocked, type Rarity, type UpgradeItem } from './items';
import { applyOffer } from './offers';
import { baseOf, cloneRun, runRng, type RunState } from './run';
import { repair } from './wear';

const P = CONFIG[`arcade.walk`].pickups;
const RUN = CONFIG[`arcade.run`];
const IT = CONFIG[`arcade.items`];

/** The pickup kinds a hole places (design/arcade-contracts.md). */
export type PickupKind = 'coins' | 'ball' | 'repair' | 'club_part' | 'lost_ball';
export const PICKUP_KINDS: readonly PickupKind[] = [`coins`, `ball`, `repair`, `club_part`, `lost_ball`];

/** A pickup collected: the run after it, the toast's words, and whether a repair kit waits for
 * the player to choose its club (repairWaiting: the run is unchanged until repairClub). */
export interface PickupGain {
  run: RunState;
  text: string;
  repairWaiting: boolean;
}

const between = (rng: Rng, [lo, hi]: readonly number[]): number => lo + Math.floor(rng() * (hi - lo + 1));
const actOf = (r: RunState): number => Math.max(0, Math.min(2, r.act));

/** Coins added to the run. */
export function gainCoins(r0: RunState, n: number): RunState {
  const r = cloneRun(r0);
  r.coins += Math.max(0, Math.round(n));
  return r;
}

/** A special ball for the run: the act's rarity weights over the balls unlocked; `common`
 * only (lost balls). */
export function rollBall(r: RunState, rng: Rng, commonOnly = false): string {
  const pool = BALLS.filter(b => unlocked(b, r.unlocks) && (!commonOnly || b.rarity === `common`)),
    weights = RUN.rarityWeights[actOf(r)] as Record<Rarity, number>,
    total = pool.reduce((s, b) => s + weights[b.rarity], 0);
  let x = rng() * total;
  for (const b of pool) if ((x -= weights[b.rarity]) < 0) return b.id;
  return pool[pool.length - 1].id;
}

/** The bag slots that are worn (below full durability), most worn first. */
export function wornSlots(r: RunState): number[] {
  return r.bag
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.durability < IT.durability)
    .sort((a, b) => a.c.durability - b.c.durability || a.i - b.i)
    .map(({ i }) => i);
}

/** A repair kit used on a bag slot (+pickups.repair durability, to full at most). */
export function repairClub(r0: RunState, slot: number, amount: number = P.repair): RunState {
  if (!r0.bag[slot]) return r0;
  const r = cloneRun(r0);
  r.bag[slot] = repair(r.bag[slot], amount);
  return r;
}

/** The club parts that fit somewhere: club-scope upgrades (not cursed) of the act's rarity that
 * a club in the bag can take, with those clubs' slots. */
function partsFor(r: RunState, rarity: string): { u: UpgradeItem; slots: number[] }[] {
  return UPGRADES.filter(u => u.scope === `club` && u.type !== `cursed` && u.rarity === rarity && unlocked(u, r.unlocks))
    .map(u => ({ u, slots: r.bag.map((_, i) => i).filter(i => !r.bag[i].upgrades.includes(u.id) && (!u.clubs || u.clubs.includes(baseOf(r.bag[i])))) }))
    .filter(p => p.slots.length > 0);
}

/**
 * A pickup of `kind` collected (with the hole's `itemId` for a special ball): the run after it.
 * A repair kit with more than one worn club waits for the player's choice (repairWaiting; the
 * session then calls repairClub, or gives it to the most worn); with one worn club it goes on
 * that one; with none it is sold for pickups.fullBagCoins coins.
 */
export function collectPickup(r0: RunState, kind: string, itemId?: string): PickupGain {
  const r = cloneRun(r0),
    rng = runRng(r, `pickup:${r.holeNumber}`),
    act = actOf(r);
  switch (kind as PickupKind) {
    case `ball`: {
      const id = itemId && BALLS.some(b => b.id === itemId) ? itemId : rollBall(r, rng);
      return { run: applyOffer(r, { kind: `ball`, itemId: id, price: 0 }), text: item(id).name, repairWaiting: false };
    }
    case `repair`: {
      const worn = wornSlots(r);
      if (!worn.length) return { run: gainCoins(r, P.fullBagCoins), text: `Repair kit: bag like new, +${P.fullBagCoins} coins`, repairWaiting: false };
      if (worn.length === 1) return { run: repairClub(r, worn[0]), text: `Repair kit: +${P.repair} to ${item(r.bag[worn[0]].itemId).name}`, repairWaiting: false };
      return { run: r, text: `Repair kit: choose a club`, repairWaiting: true };
    }
    case `club_part`: {
      const parts = partsFor(r, P.clubPartRarity[act]).concat(P.clubPartRarity[act] === `common` ? [] : partsFor(r, `common`));
      if (!parts.length) {
        const n = between(rng, P.coins[act]);
        return { run: gainCoins(r, n), text: `Club part: sold for ${n} coins`, repairWaiting: false };
      }
      const p = parts[Math.floor(rng() * parts.length)],
        slot = p.slots[Math.floor(rng() * p.slots.length)];
      return { run: applyOffer(r, { kind: `upgrade`, itemId: p.u.id, slot, price: 0 }), text: `${p.u.name} on the ${item(r.bag[slot].itemId).name}`, repairWaiting: false };
    }
    case `lost_ball`: {
      if (rng() < P.lostBallBallChance) {
        const id = rollBall(r, rng, true);
        return { run: applyOffer(r, { kind: `ball`, itemId: id, price: 0 }), text: `Lost ball: a ${item(id).name}`, repairWaiting: false };
      }
      const n = between(rng, P.lostBallCoins[act]);
      return { run: gainCoins(r, n), text: `Lost ball: +${n} coins`, repairWaiting: false };
    }
    case `coins`:
    default: {
      const n = between(rng, P.coins[act]);
      return { run: gainCoins(r, n), text: `+${n} coins`, repairWaiting: false };
    }
  }
}

/** The special ball for the next shot: an owned one (count > 0) or the normal ball (null); the
 * run unchanged for a ball not owned. */
export function chooseBall(r0: RunState, id: string | null): RunState {
  if (id === r0.activeBall) return r0;
  if (id !== null && !((r0.balls[id] ?? 0) > 0)) return r0;
  const r = cloneRun(r0);
  r.activeBall = id;
  return r;
}
