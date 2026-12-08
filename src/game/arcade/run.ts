// An Arcade run (design/roguelite-scope.md section 3; design/arcade-contracts.md RunState):
// 9 holes in 3 acts, a stroke bank that pays for strokes over par and is refunded for strokes
// under it, coins, the bag and its wear, special balls, run-wide upgrades. Pure: every function
// takes a run and returns a new one; the run's random draws come from its seed and a counter
// on the run, so the same seed and the same inputs give the same run. No browser in here.
import { CONFIG } from '../../config';
import { CLUB_BY_ID } from '../clubs';
import { seededStreams, type Rng } from '../rng';
import type { Hole, Surface } from '../types';
import { bagById, clubItem } from './items';
import { courseForRun } from './runCourse';
import { clubStats, runStats } from './modifiers';

const RUN = CONFIG[`arcade.run`];
const IT = CONFIG[`arcade.items`];

/** A club in the bag. */
export interface OwnedClub {
  itemId: string;
  /** 0 to 100; 0 is broken (a broken club leaves the bag). */
  durability: number;
  /** Club-scope upgrades on it. */
  upgrades: string[];
}

/** One hole of the run, as it was scored. */
export interface HoleResult {
  hole: number;
  par: number;
  strokes: number;
  /** Strokes into (+) or out of (-) the bank. */
  bank: number;
  coins: number;
  style: number;
  chipIn: boolean;
  pickedUp: boolean;
}

/** A pick in the draft or a stall in the pro shop. */
export type Offer = (
  | { kind: 'upgrade'; itemId: string; /** the bag slot a club upgrade goes on */ slot?: number }
  | { kind: 'club'; itemId: string }
  | { kind: 'ball'; itemId: string }
  | { kind: 'repair'; slot: number; amount: number }
  | { kind: 'bank'; strokes: number }
) & { price: number; sold?: boolean };

export interface RunState {
  seed: number;
  act: 0 | 1 | 2;
  holeInAct: 0 | 1 | 2;
  /** 1..9. */
  holeNumber: number;
  bank: number;
  coins: number;
  bag: OwnedClub[];
  /** Special ball id → count. */
  balls: Record<string, number>;
  /** The special ball the next shot is played with (null: the normal ball). */
  activeBall: string | null;
  /** Run-wide upgrades. */
  upgrades: string[];
  history: HoleResult[];
  /** Unlocks earned this run (finishing an act). */
  unlocksEarned: string[];
  // ---- the run branch's own fields ----
  /** Style points (chip-ins, holes in one, long putts, clean holes). */
  style: number;
  status: 'playing' | 'over' | 'won';
  overReason: 'bank' | 'putter' | null;
  /** The starting bag's id. */
  bagId: string;
  /** Unlocks the pools draw from (the meta's at the start, plus those earned). */
  unlocks: string[];
  /** The draft's picks or the shop's stalls on offer now (null: none open). */
  offers: Offer[] | null;
  offerKind: 'draft' | 'shop' | null;
  /** Rerolls of the offers open now (each costs more). */
  rerolls: number;
  /** Random draws taken so far (the run's stream counter). */
  rolls: number;
  /** A daily run: its UTC day (YYYY-MM-DD, runCourse.ts dailyKey), its seed that day's
   * dailySeed; null for a random run. The meta keeps the best daily score per day. */
  daily: string | null;
}

/** A fresh run: the bank, the starting bag at full durability, no coins (daily: the UTC day
 * of a daily run, whose seed is that day's). */
export function createRun(seed: number, bagId = `standard`, unlocks: readonly string[] = [], daily: string | null = null): RunState {
  const bag = bagById(bagId);
  return {
    seed: seed >>> 0,
    act: 0,
    holeInAct: 0,
    holeNumber: 1,
    bank: RUN.bank,
    coins: 0,
    bag: bag.clubs.map(itemId => ({ itemId, durability: IT.durability, upgrades: [] })),
    balls: {},
    activeBall: null,
    upgrades: [],
    history: [],
    unlocksEarned: [],
    style: 0,
    status: `playing`,
    overReason: null,
    bagId: bag.id,
    unlocks: [...unlocks],
    offers: null,
    offerKind: null,
    rerolls: 0,
    rolls: 0,
    daily,
  };
}

/** A deep copy (runs are plain data). */
export function cloneRun(r: RunState): RunState {
  return JSON.parse(JSON.stringify(r)) as RunState;
}

/** The run's next random stream: from its seed, a label and its draw counter (bumped). */
export function runRng(r: RunState, label: string): Rng {
  const rng = seededStreams(r.seed)(`${label}:${r.rolls}`);
  r.rolls++;
  return rng;
}

// ---- Holes ----------------------------------------------------------------------------------
/** The run's nine generated holes (game/arcade/runCourse.ts), kept for the last few seeds:
 * a run asks for them at its start, on Continue run and on the title's facts, and generating
 * nine takes tens of milliseconds. Generation is pure, so a kept hole is the same hole. */
const courses = new Map<number, readonly Hole[]>();
function course(seed: number): readonly Hole[] {
  let c = courses.get(seed);
  if (!c) {
    c = courseForRun(seed);
    courses.set(seed, c);
    if (courses.size > 4) courses.delete(courses.keys().next().value!);
  }
  return c;
}

/** The hole a run plays at its hole number: the generator's hole for the run's seed
 * (generatedHoleForRun(seed, n)); its act's style (meadow, links, badlands) and, on the third
 * hole of each act, the boss marker (params.boss) come with it. */
export function holeForRun(r: Pick<RunState, 'seed' | 'holeNumber'>): Hole {
  return course(r.seed >>> 0)[Math.max(1, Math.min(RUN.holes, r.holeNumber)) - 1];
}

/** Every hole of a run, in order (a fresh array: the editor may swap one in place). */
export function runHoles(r: Pick<RunState, 'seed'>): Hole[] {
  return [...course(r.seed >>> 0)];
}

/** The run's hole at its hole number is a boss hole (the third of an act). */
export const isBossHole = (h: Pick<Hole, 'params'>): boolean => h.params?.boss === true;

/** The act's name (Meadow, Links, Badlands). */
export const actName = (act: number): string => RUN.actNames[act] ?? `Act ${act + 1}`;

/** The last hole of an act (the pro shop follows its draft). */
export const actEnds = (r: Pick<RunState, 'holeInAct' | 'holeNumber'>): boolean => r.holeInAct === RUN.holesPerAct - 1 && r.holeNumber < RUN.holes;

// ---- The bag --------------------------------------------------------------------------------
export const baseOf = (c: OwnedClub): string => clubItem(c.itemId).base;
export const isPutter = (c: OwnedClub): boolean => baseOf(c) === `putter`;
export const hasPutter = (r: Pick<RunState, 'bag'>): boolean => r.bag.some(isPutter);
export const bagFull = (r: Pick<RunState, 'bag'>): boolean => r.bag.length >= RUN.bagSize;

/** A club's carry in play (the engine club's, by its stats). */
export function carryOf(r: Pick<RunState, 'upgrades'>, c: OwnedClub): number {
  return CLUB_BY_ID[baseOf(c)].carry * clubStats(r, c).carry;
}

/** The bag slots that may be played from a lie: on the green the putters only. */
export function allowedSlots(r: Pick<RunState, 'bag'>, lie: Surface): number[] {
  const all = r.bag.map((_, i) => i).filter(i => r.bag[i].durability > 0),
    putters = all.filter(i => isPutter(r.bag[i]));
  if (lie === `green` && putters.length) return putters;
  return all;
}

/** The next or previous slot among those the lie allows (longest first, as the engine's clubs). */
export function stepSlot(r: RunState, slot: number, step: number, lie: Surface): number {
  const allowed = sortedSlots(r, allowedSlots(r, lie)),
    at = allowed.indexOf(slot);
  if (!allowed.length) return slot;
  if (at < 0) return allowed[0];
  return allowed[(at + step + allowed.length) % allowed.length];
}

/** Slots longest club first, putters last; the better-kept of two the same first. */
function sortedSlots(r: RunState, slots: number[]): number[] {
  return [...slots].sort((a, b) => carryOf(r, r.bag[b]) - carryOf(r, r.bag[a]) || r.bag[b].durability - r.bag[a].durability || a - b);
}

/** The club the game picks, as the engine's autoClubIndex over the bag: a putter on (or just
 * off) the green, else the shortest club that reaches, else the longest; -1 with an empty bag. */
export function autoSlot(r: RunState, lie: Surface, distance: number, offGreen = Infinity): number {
  const slots = sortedSlots(r, allowedSlots(r, lie));
  if (!slots.length) return -1;
  const putters = slots.filter(i => isPutter(r.bag[i])),
    full = slots.filter(i => !isPutter(r.bag[i]));
  if (putters.length && (lie === `green` || (([`fairway`, `tee`, `rough`] as Surface[]).includes(lie) && offGreen <= CONFIG.flow.autoPutterFringe))) return putters[0];
  if (!full.length) return putters[0];
  let pick = full[0];
  for (const i of full) if (carryOf(r, r.bag[i]) >= distance * CONFIG.flow.autoClubCarryFactor) pick = i;
  return pick;
}

// ---- A hole's result ------------------------------------------------------------------------
/** What the session knows about a finished hole. */
export interface HoleInput {
  strokes: number;
  par: number;
  /** Holed from off the green with a full club. */
  chipIn: boolean;
  /** The holing putt's length (m), 0 if not a putt. */
  puttLength: number;
  /** Missed taps on this hole. */
  mishits: number;
  pickedUp: boolean;
}

/** Bank, coins and style for a hole (not yet applied). */
export function holeReward(r: Pick<RunState, 'upgrades'>, h: HoleInput): { bank: number; coins: number; style: number } {
  const st = runStats(r),
    C = RUN.coins,
    S = RUN.style,
    diff = h.strokes - h.par,
    hio = h.strokes === 1 && !h.pickedUp;
  let bank = -diff,
    coins = 0,
    style = 0;
  if (diff < 0) bank += st.bankPerBirdie;
  if (!h.pickedUp) {
    if (hio) coins += C.holeInOne;
    else if (diff <= -3) coins += C.albatross;
    else if (diff === -2) coins += C.eagle;
    else if (diff === -1) coins += C.birdie;
    else if (diff === 0) coins += C.par;
    if (h.chipIn && !hio) coins += C.chipIn;
    if (diff <= 0) coins += st.parCoins;
    if (h.chipIn) style += S.chipIn;
    if (hio) style += S.holeInOne;
    if (h.puttLength >= S.longPuttMetres) style += S.longPutt;
    if (h.mishits === 0 && diff <= 0) style += S.cleanHole;
  }
  coins = Math.round(coins * st.coins);
  return { bank, coins, style };
}

/** A hole finished: the bank pays or is refunded, coins and style are added, an act's end
 * earns its unlock; the run is over at bank 0, won after the last hole. */
export function finishHole(r0: RunState, h: HoleInput): RunState {
  const r = cloneRun(r0),
    rw = holeReward(r, h);
  r.bank = Math.max(0, r.bank + rw.bank);
  r.coins += rw.coins;
  r.style += rw.style;
  r.history.push({ hole: r.holeNumber, par: h.par, strokes: h.strokes, bank: rw.bank, coins: rw.coins, style: rw.style, chipIn: h.chipIn, pickedUp: h.pickedUp });
  if (r.bank <= 0) {
    r.status = `over`;
    r.overReason = `bank`;
    return r;
  }
  if (r.holeInAct === RUN.holesPerAct - 1) {
    const u = `act${r.act + 1}`;
    if (!r.unlocksEarned.includes(u)) r.unlocksEarned.push(u);
    if (!r.unlocks.includes(u)) r.unlocks.push(u);
  }
  if (r.holeNumber >= RUN.holes) r.status = `won`;
  return r;
}

/** On to the next hole (after the draft and any shop). */
export function nextHole(r0: RunState): RunState {
  const r = cloneRun(r0);
  r.holeNumber = Math.min(RUN.holes, r.holeNumber + 1);
  r.act = Math.floor((r.holeNumber - 1) / RUN.holesPerAct) as 0 | 1 | 2;
  r.holeInAct = ((r.holeNumber - 1) % RUN.holesPerAct) as 0 | 1 | 2;
  r.offers = null;
  r.offerKind = null;
  r.rerolls = 0;
  return r;
}

/** The run's score: strokes left in the bank, coins and style. */
export const runScore = (r: Pick<RunState, 'bank' | 'coins' | 'style'>): number => r.bank + r.coins + r.style;

/** A putter broke with no spare: the run is over. */
export function checkPutter(r0: RunState): RunState {
  if (hasPutter(r0) || r0.status !== `playing`) return r0;
  const r = cloneRun(r0);
  r.status = `over`;
  r.overReason = `putter`;
  return r;
}

// ---- Special balls --------------------------------------------------------------------------
/** The next special ball to play (in the order owned, then none). */
export function cycleBall(r0: RunState): RunState {
  const r = cloneRun(r0),
    owned = Object.keys(r.balls)
      .filter(id => r.balls[id] > 0)
      .sort(),
    order: (string | null)[] = [null, ...owned],
    at = order.indexOf(r.activeBall);
  r.activeBall = order[(at + 1) % order.length];
  return r;
}

/** The active special ball is played: one fewer; none left, the normal ball again. */
export function useBall(r0: RunState): RunState {
  if (!r0.activeBall) return r0;
  const r = cloneRun(r0),
    id = r.activeBall!;
  r.balls[id] = Math.max(0, (r.balls[id] ?? 0) - 1);
  if (r.balls[id] === 0) {
    delete r.balls[id];
    r.activeBall = null;
  }
  return r;
}
