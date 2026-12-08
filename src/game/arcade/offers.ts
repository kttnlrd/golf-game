// The draft (pick 1 of 3 after each hole: an upgrade, a club, a special ball, a repair or bank
// strokes) and the pro shop between acts (repairs, clubs, balls and upgrades for coins).
// Offers are drawn from the run's stream (seed, label, counter), rarity-weighted by act
// (config `arcade.run.rarityWeights`), from the pools the run's unlocks open; rerolls cost
// coins, more each time. Pure: each function returns a new run. No browser in here.
import { CONFIG } from '../../config';
import type { Rng } from '../rng';
import { BALLS, CLUB_ITEMS, RARITIES, UPGRADES, item, price, unlocked, type Item, type Rarity, type UpgradeItem } from './items';
import { bagFull, baseOf, cloneRun, runRng, type Offer, type RunState } from './run';
import { repair } from './wear';

const RUN = CONFIG[`arcade.run`];
const IT = CONFIG[`arcade.items`];

type Kind = Offer['kind'];

/** A weighted pick: keys with weight > 0. */
function weighted<K extends string>(rng: Rng, weights: Partial<Record<K, number>>): K | null {
  const entries = (Object.entries(weights) as [K, number][]).filter(([, w]) => w > 0),
    total = entries.reduce((s, [, w]) => s + w, 0);
  if (!total) return null;
  let x = rng() * total;
  for (const [k, w] of entries) if ((x -= w) < 0) return k;
  return entries[entries.length - 1][0];
}
const pickOne = <T>(rng: Rng, list: readonly T[]): T | null => (list.length ? list[Math.floor(rng() * list.length)] : null);

/** The bag slots a club upgrade may go on. */
function slotsFor(r: RunState, u: UpgradeItem): number[] {
  return r.bag.map((_, i) => i).filter(i => !r.bag[i].upgrades.includes(u.id) && (!u.clubs || u.clubs.includes(baseOf(r.bag[i]))));
}

/** The upgrades that could be offered now (unlocked; a run upgrade not already owned; a club
 * upgrade with a club to go on). */
function upgradePool(r: RunState): UpgradeItem[] {
  return UPGRADES.filter(u => unlocked(u, r.unlocks) && (u.scope === `run` ? !r.upgrades.includes(u.id) : slotsFor(r, u).length > 0));
}

/** The most worn club that is not at full durability (-1: none). */
function mostWorn(r: RunState, skip: readonly number[] = []): number {
  let best = -1;
  r.bag.forEach((c, i) => {
    if (c.durability < IT.durability && !skip.includes(i) && (best < 0 || c.durability < r.bag[best].durability)) best = i;
  });
  return best;
}

/** One offer of a kind, or null when none can be made (nothing left in its pool). */
function makeOffer(r: RunState, rng: Rng, kind: Kind, taken: Set<string>, paid: boolean): Offer | null {
  const rarityWeights = RUN.rarityWeights[r.act] as Record<Rarity, number>;
  const byRarity = <T extends Item>(pool: T[]): T | null => {
    const fresh = pool.filter(i => !taken.has(i.id));
    if (!fresh.length) return null;
    const w: Partial<Record<Rarity, number>> = {};
    for (const rar of RARITIES) if (fresh.some(i => i.rarity === rar)) w[rar] = rarityWeights[rar];
    const rar = weighted(rng, w);
    return pickOne(
      rng,
      fresh.filter(i => i.rarity === rar),
    );
  };
  switch (kind) {
    case `upgrade`: {
      const u = byRarity(upgradePool(r));
      if (!u) return null;
      taken.add(u.id);
      const slot = u.scope === `club` ? pickOne(rng, slotsFor(r, u)) : null;
      return { kind, itemId: u.id, ...(slot !== null ? { slot } : {}), price: paid ? price(u) : 0 };
    }
    case `club`: {
      if (bagFull(r)) return null;
      const c = byRarity(CLUB_ITEMS.filter(c => unlocked(c, r.unlocks) && !r.bag.some(b => b.itemId === c.id)));
      if (!c) return null;
      taken.add(c.id);
      return { kind, itemId: c.id, price: paid ? price(c) : 0 };
    }
    case `ball`: {
      const b = byRarity(BALLS.filter(b => unlocked(b, r.unlocks)));
      if (!b) return null;
      taken.add(b.id);
      return { kind, itemId: b.id, price: paid ? price(b) : 0 };
    }
    case `repair`: {
      const slot = mostWorn(
        r,
        [...taken].filter(t => t.startsWith(`repair:`)).map(t => Number(t.slice(7))),
      );
      if (slot < 0) return null;
      taken.add(`repair:${slot}`);
      return { kind, slot, amount: IT.repair, price: paid ? IT.prices.repair : 0 };
    }
    case `bank`:
      if (taken.has(`bank`)) return null;
      taken.add(`bank`);
      return { kind, strokes: RUN.draft.bankStrokes, price: 0 };
  }
}

/** n offers drawn by kind weights; a kind with nothing to offer is skipped. */
function drawOffers(r: RunState, rng: Rng, n: number, kinds: Partial<Record<Kind, number>>, paid: boolean, taken = new Set<string>()): Offer[] {
  const out: Offer[] = [],
    w = { ...kinds };
  for (let tries = 0; out.length < n && tries < 40; tries++) {
    const kind = weighted(rng, w);
    if (!kind) break;
    const o = makeOffer(r, rng, kind, taken, paid);
    if (o) out.push(o);
    else w[kind] = 0;
  }
  return out;
}

// ---- The draft ------------------------------------------------------------------------------
/** Opens the draft for the hole just finished: 3 offers. */
export function openDraft(r0: RunState): RunState {
  const r = cloneRun(r0);
  r.offerKind = `draft`;
  r.offers = drawOffers(r, runRng(r, `draft:${r.holeNumber}:${r.rerolls}`), RUN.draft.offers, RUN.draft.kindWeights, false);
  return r;
}

/** What a reroll of the open offers costs now. */
export function rerollCost(r: Pick<RunState, 'offerKind' | 'rerolls'>): number {
  const c = r.offerKind === `shop` ? RUN.shop : RUN.draft;
  return c.rerollCost + c.rerollStep * r.rerolls;
}

/** New offers for coins; the run unchanged when it cannot pay. */
export function reroll(r0: RunState): RunState {
  if (!r0.offerKind) return r0;
  const cost = rerollCost(r0);
  if (r0.coins < cost) return r0;
  const r = cloneRun(r0);
  r.coins -= cost;
  r.rerolls++;
  return r.offerKind === `shop` ? stockShop(r) : openDraft(r);
}

/** Takes draft offer i: applied, the draft closed. */
export function pickDraft(r0: RunState, i: number): RunState {
  const o = r0.offerKind === `draft` ? r0.offers?.[i] : undefined;
  if (!o) return r0;
  const r = applyOffer(r0, o);
  r.offers = null;
  r.offerKind = null;
  return r;
}

/** Skips the draft (nothing taken). */
export function skipDraft(r0: RunState): RunState {
  const r = cloneRun(r0);
  r.offers = null;
  r.offerKind = null;
  return r;
}

// ---- The pro shop ---------------------------------------------------------------------------
function stockShop(r: RunState): RunState {
  const rng = runRng(r, `shop:${r.act}:${r.rerolls}`),
    taken = new Set<string>(),
    repairs = drawOffers(r, rng, RUN.shop.repairs, { repair: 1 }, true, taken);
  r.offers = [...repairs, ...drawOffers(r, rng, RUN.shop.slots, RUN.shop.kindWeights, true, taken)];
  r.offerKind = `shop`;
  return r;
}

/** Opens the pro shop (between acts). */
export function openShop(r0: RunState): RunState {
  const r = cloneRun(r0);
  r.rerolls = 0;
  return stockShop(r);
}

/** Whether stall i can be bought now. */
export function canBuy(r: RunState, i: number): boolean {
  const o = r.offerKind === `shop` ? r.offers?.[i] : undefined;
  if (!o || o.sold || r.coins < o.price) return false;
  if (o.kind === `club` && bagFull(r)) return false;
  if (o.kind === `repair` && !r.bag[o.slot]) return false;
  if (o.kind === `upgrade` && o.slot !== undefined && !r.bag[o.slot]) return false;
  return true;
}

/** Buys stall i: paid, applied, the stall sold. */
export function buy(r0: RunState, i: number): RunState {
  if (!canBuy(r0, i)) return r0;
  const o = r0.offers![i],
    r = applyOffer(r0, o);
  r.coins -= o.price;
  r.offers![i] = { ...o, sold: true };
  return r;
}

/** Leaves the shop. */
export const leaveShop = skipDraft;

// ---- Applying an offer ----------------------------------------------------------------------
/** An offer applied to the run (no payment). */
export function applyOffer(r0: RunState, o: Offer): RunState {
  const r = cloneRun(r0);
  switch (o.kind) {
    case `upgrade`: {
      const u = item(o.itemId) as UpgradeItem;
      if (u.scope === `run`) {
        if (!r.upgrades.includes(u.id)) r.upgrades.push(u.id);
      } else if (o.slot !== undefined && r.bag[o.slot] && !r.bag[o.slot].upgrades.includes(u.id)) r.bag[o.slot].upgrades.push(u.id);
      break;
    }
    case `club`:
      if (!bagFull(r)) r.bag.push({ itemId: o.itemId, durability: IT.durability, upgrades: [] });
      break;
    case `ball`:
      r.balls[o.itemId] = (r.balls[o.itemId] ?? 0) + 1;
      break;
    case `repair`:
      if (r.bag[o.slot]) r.bag[o.slot] = repair(r.bag[o.slot], o.amount);
      break;
    case `bank`:
      r.bank += o.strokes;
      break;
  }
  return r;
}

/** An offer's words for a card: a title and a line. */
export function describeOffer(r: RunState, o: Offer): { title: string; text: string; rarity: Rarity | null } {
  switch (o.kind) {
    case `upgrade`:
    case `club`:
    case `ball`: {
      const it = item(o.itemId),
        on = o.kind === `upgrade` && o.slot !== undefined && r.bag[o.slot] ? ` · on ${item(r.bag[o.slot].itemId).name}` : ``;
      return { title: it.name, text: `${it.text}${on}`, rarity: it.rarity };
    }
    case `repair`: {
      const c = r.bag[o.slot];
      return { title: `Repair kit`, text: c ? `+${o.amount} to ${item(c.itemId).name} (${Math.round(c.durability)})` : `+${o.amount}`, rarity: null };
    }
    case `bank`:
      return { title: `+${o.strokes} strokes`, text: `Into the bank`, rarity: null };
  }
}
