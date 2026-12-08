// Arcade's items (data/arcade/items.json): clubs, upgrades, special balls and starting bags,
// typed and looked up by id, and the pools a draft or the pro shop draws from (an item with an
// `unlock` is in the pool only once the meta has that unlock). Prices from config
// `arcade.items.prices` unless an item names its own. No browser in here.
import raw from '../../../data/arcade/items.json';
import { CONFIG } from '../../config';
import type { Modifier } from './modifiers';

export type Rarity = 'common' | 'rare' | 'cursed';
export const RARITIES: readonly Rarity[] = [`common`, `rare`, `cursed`];
export type UpgradeType = 'distance' | 'control' | 'spin' | 'wear' | 'putting' | 'combat' | 'cursed';

interface ItemBase {
  /** Kebab-case, unique across every kind. */
  id: string;
  name: string;
  rarity: Rarity;
  /** One line for the draft card. */
  text: string;
  /** In the pool only once the meta has this unlock (act1, act2, act3). */
  unlock?: string;
  /** Coins in the pro shop; else the rarity's price. */
  price?: number;
}

/** A club the bag can hold: an engine club (config `clubs`) and its own modifiers. */
export interface ClubItem extends ItemBase {
  kind: 'club';
  /** The engine club it swings as (driver, 3w, 5i, 7i, 9i, pw, sw, putter). */
  base: string;
  mods: Modifier[];
}

/** An upgrade: on one club (scope club, optionally only some engine clubs) or the whole run. */
export interface UpgradeItem extends ItemBase {
  kind: 'upgrade';
  type: UpgradeType;
  scope: 'club' | 'run';
  /** Engine clubs it may go on (club scope); every club when absent. */
  clubs?: string[];
  mods: Modifier[];
}

/** A one-use special ball (what it does is the walk branch's). */
export interface BallItem extends ItemBase {
  kind: 'ball';
}

export type Item = ClubItem | UpgradeItem | BallItem;

/** A starting bag. */
export interface Bag {
  id: string;
  name: string;
  clubs: string[];
  text: string;
  unlock?: string;
}

type RawMods = { stat: string; op: string; value: number }[] | undefined;
const mods = (m: RawMods): Modifier[] => (m ?? []).map(x => ({ stat: x.stat, op: x.op, value: x.value }) as Modifier);

export const CLUB_ITEMS: readonly ClubItem[] = raw.clubs.map(c => ({ ...c, kind: `club`, rarity: c.rarity as Rarity, mods: mods((c as { mods?: RawMods }).mods) }));
export const UPGRADES: readonly UpgradeItem[] = raw.upgrades.map(u => ({ ...u, kind: `upgrade`, rarity: u.rarity as Rarity, type: u.type as UpgradeType, scope: u.scope as 'club' | 'run', mods: mods(u.mods) }));
export const BALLS: readonly BallItem[] = raw.balls.map(b => ({ ...b, kind: `ball`, rarity: b.rarity as Rarity }));
export const BAGS: readonly Bag[] = raw.bags;

export const ITEMS: Readonly<Record<string, Item>> = Object.fromEntries([...CLUB_ITEMS, ...UPGRADES, ...BALLS].map(i => [i.id, i]));

/** An item by id (throws on an unknown one: a typo in data or a stale save is a bug). */
export function item(id: string): Item {
  const it = ITEMS[id];
  if (!it) throw Error(`Unknown arcade item: ${id}`);
  return it;
}
export const clubItem = (id: string): ClubItem => {
  const it = item(id);
  if (it.kind !== `club`) throw Error(`Not a club: ${id}`);
  return it;
};
export const isItem = (id: unknown): id is string => typeof id === `string` && id in ITEMS;

/** Whether an item is in the pool for these unlocks. */
export const unlocked = (it: { unlock?: string }, unlocks: readonly string[]): boolean => !it.unlock || unlocks.includes(it.unlock);

/** The starting bags open with these unlocks. */
export const bagsFor = (unlocks: readonly string[]): Bag[] => BAGS.filter(b => unlocked(b, unlocks));
export const bagById = (id: string): Bag => BAGS.find(b => b.id === id) ?? BAGS[0];

const PRICES = CONFIG[`arcade.items`].prices;

/** What an item costs in the pro shop. */
export function price(it: Item): number {
  if (it.price !== undefined) return it.price;
  if (it.kind === `club`) return it.rarity === `rare` ? Math.round(PRICES.club * 1.4) : PRICES.club;
  if (it.kind === `ball`) return it.rarity === `common` ? PRICES.ballCommon : PRICES.ballRare;
  return PRICES[it.rarity];
}
