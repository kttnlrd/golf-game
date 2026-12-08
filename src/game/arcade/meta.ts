// Arcade's save data (the save v2 file's `run` and `meta`, game/save.ts): the run in progress
// (so Continue run picks it up at the ball, in the draft or in the shop) and the light meta
// progression: unlocks earned by finishing acts (starting bags, more upgrades and balls in the
// pools; never a stat boost), runs, wins, best score and the best daily-run score of each day
// (the last DAILY_DAYS days kept). Validation drops anything that does not hold up. Pure.
import { CONFIG } from '../../config';
import type { Surface, XZ } from '../types';
import { BAGS, isItem } from './items';
import { runScore, type HoleResult, type Offer, type OwnedClub, type RunState } from './run';

const RUN = CONFIG[`arcade.run`];
const IT = CONFIG[`arcade.items`];

/** Every unlock there is (finishing act 1, 2, 3). */
export const UNLOCKS: readonly string[] = [`act1`, `act2`, `act3`];

/** Where the run stands when saved. */
export type RunPhase = 'play' | 'draft' | 'shop';

export interface RunSave {
  run: RunState;
  phase: RunPhase;
  /** Strokes per hole of the run so far (the card). */
  scores: (number | null)[];
  /** At the ball mid-hole; null: at the tee of run.holeNumber (or between holes). */
  at: { stroke: number; ball: XZ; lie: Surface; wind: XZ; history: XZ[] } | null;
  savedAt: number;
}

export interface MetaSave {
  runs: number;
  wins: number;
  bestScore: number | null;
  /** The best daily-run score of each UTC day played (YYYY-MM-DD → its seed and the score),
   * the last DAILY_DAYS days. A daily run counts when it ends, won or over. */
  daily: Record<string, { seed: number; score: number }>;
  holesInOne: number;
  unlocks: string[];
  /** The starting bag chosen last. */
  bag: string;
}

export function emptyMeta(): MetaSave {
  return { runs: 0, wins: 0, bestScore: null, daily: {}, holesInOne: 0, unlocks: [], bag: `standard` };
}

/** Days of daily-run bests kept in the meta. */
export const DAILY_DAYS = 60;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The days kept: the latest DAILY_DAYS. */
function keepDays(d: Record<string, { seed: number; score: number }>): Record<string, { seed: number; score: number }> {
  const days = Object.keys(d).sort().reverse().slice(0, DAILY_DAYS).sort();
  return Object.fromEntries(days.map(k => [k, d[k]]));
}

/** The day's best daily-run score, or null (none finished that day). */
export function dailyBest(m: Pick<MetaSave, 'daily'>, day: string): number | null {
  return m.daily[day]?.score ?? null;
}

/** A run finished (over or won): counted, the best score kept, its unlocks merged. */
export function recordRunEnd(m: MetaSave, r: RunState): MetaSave {
  const score = runScore(r);
  return {
    ...mergeUnlocks(m, r.unlocksEarned),
    runs: m.runs + 1,
    wins: m.wins + (r.status === `won` ? 1 : 0),
    bestScore: r.status === `won` ? Math.max(m.bestScore ?? -Infinity, score) : m.bestScore,
    holesInOne: m.holesInOne + r.history.filter(h => h.strokes === 1 && !h.pickedUp).length,
    daily: r.daily && (m.daily[r.daily]?.score ?? -Infinity) < score ? keepDays({ ...m.daily, [r.daily]: { seed: r.seed, score } }) : m.daily,
  };
}

/** Unlocks earned (an act finished): kept at once, so a run lost later still keeps them. */
export function mergeUnlocks(m: MetaSave, earned: readonly string[]): MetaSave {
  const unlocks = [...m.unlocks];
  for (const u of earned) if (UNLOCKS.includes(u) && !unlocks.includes(u)) unlocks.push(u);
  return { ...m, unlocks };
}

// ---- Validation -----------------------------------------------------------------------------
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === `object` && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === `number` && Number.isFinite(v);
const isCount = (v: unknown): v is number => isNum(v) && v >= 0 && Number.isInteger(v);
const isXZ = (v: unknown): v is XZ => isObj(v) && isNum(v.x) && isNum(v.z) && Math.abs(v.x) < 1e5 && Math.abs(v.z) < 1e5;
const strings = (v: unknown, ok: (s: string) => boolean = () => true): string[] | null => (Array.isArray(v) && v.every(s => typeof s === `string` && ok(s)) ? [...(v as string[])] : null);
const LIES: readonly string[] = [`tee`, `fairway`, `rough`, `bunker`, `green`, `water`, `ob`];

function validClub(v: unknown): OwnedClub | null {
  if (!isObj(v) || !isItem(v.itemId) || !isNum(v.durability) || v.durability <= 0 || v.durability > IT.durability) return null;
  const upgrades = strings(v.upgrades, isItem);
  return upgrades ? { itemId: v.itemId, durability: v.durability, upgrades } : null;
}

function validOffer(v: unknown): Offer | null {
  if (!isObj(v) || !isCount(v.price)) return null;
  const sold = v.sold === true ? { sold: true } : {};
  if ((v.kind === `club` || v.kind === `ball`) && isItem(v.itemId)) return { kind: v.kind, itemId: v.itemId, price: v.price, ...sold };
  if (v.kind === `upgrade` && isItem(v.itemId)) return { kind: v.kind, itemId: v.itemId, ...(isCount(v.slot) ? { slot: v.slot } : {}), price: v.price, ...sold };
  if (v.kind === `repair` && isCount(v.slot) && isCount(v.amount)) return { kind: v.kind, slot: v.slot, amount: v.amount, price: v.price, ...sold };
  if (v.kind === `bank` && isCount(v.strokes)) return { kind: v.kind, strokes: v.strokes, price: v.price, ...sold };
  return null;
}

function validHistory(v: unknown): HoleResult[] | null {
  if (!Array.isArray(v) || v.length > RUN.holes) return null;
  const out: HoleResult[] = [];
  for (const h of v) {
    if (!isObj(h) || !isCount(h.hole) || !isCount(h.par) || !isCount(h.strokes) || !isNum(h.bank) || !isCount(h.coins) || !isCount(h.style)) return null;
    out.push({ hole: h.hole, par: h.par, strokes: h.strokes, bank: h.bank, coins: h.coins, style: h.style, chipIn: h.chipIn === true, pickedUp: h.pickedUp === true });
  }
  return out;
}

/** A run, if every field holds up. */
export function validRunState(v: unknown): RunState | null {
  if (!isObj(v) || !isCount(v.seed) || !isCount(v.holeNumber) || v.holeNumber < 1 || v.holeNumber > RUN.holes) return null;
  if (!isCount(v.bank) || !isCount(v.coins) || !isCount(v.style ?? 0) || !isCount(v.rolls ?? 0) || !isCount(v.rerolls ?? 0)) return null;
  if (!Array.isArray(v.bag) || v.bag.length > RUN.bagSize) return null;
  const bag = v.bag.map(validClub);
  if (bag.some(c => !c)) return null;
  if (!isObj(v.balls)) return null;
  const balls: Record<string, number> = {};
  for (const [id, n] of Object.entries(v.balls)) {
    if (!isItem(id) || !isCount(n)) return null;
    if (n > 0) balls[id] = n;
  }
  const upgrades = strings(v.upgrades, isItem),
    unlocksEarned = strings(v.unlocksEarned, u => UNLOCKS.includes(u)),
    unlocks = strings(v.unlocks ?? [], u => UNLOCKS.includes(u)),
    history = validHistory(v.history);
  if (!upgrades || !unlocksEarned || !unlocks || !history) return null;
  const status = v.status === `over` || v.status === `won` ? v.status : `playing`;
  const offers = Array.isArray(v.offers) ? v.offers.map(validOffer) : null;
  if (offers?.some(o => !o)) return null;
  const n = v.holeNumber;
  return {
    seed: v.seed,
    act: Math.floor((n - 1) / RUN.holesPerAct) as 0 | 1 | 2,
    holeInAct: ((n - 1) % RUN.holesPerAct) as 0 | 1 | 2,
    holeNumber: n,
    bank: v.bank,
    coins: v.coins,
    bag: bag as OwnedClub[],
    balls,
    activeBall: typeof v.activeBall === `string` && balls[v.activeBall] ? v.activeBall : null,
    upgrades,
    history,
    unlocksEarned,
    style: (v.style as number | undefined) ?? 0,
    status,
    overReason: v.overReason === `bank` || v.overReason === `putter` ? v.overReason : null,
    bagId: typeof v.bagId === `string` && BAGS.some(b => b.id === v.bagId) ? v.bagId : `standard`,
    unlocks,
    offers: offers as Offer[] | null,
    offerKind: offers && (v.offerKind === `draft` || v.offerKind === `shop`) ? v.offerKind : null,
    rerolls: (v.rerolls as number | undefined) ?? 0,
    rolls: (v.rolls as number | undefined) ?? 0,
    daily: typeof v.daily === `string` && DAY.test(v.daily) ? v.daily : null,
  };
}

/** The run in progress, if it holds up (a finished run is not continued). */
export function validRunSave(v: unknown): RunSave | null {
  if (!isObj(v)) return null;
  const run = validRunState(v.run);
  if (!run || run.status !== `playing`) return null;
  const phase: RunPhase = v.phase === `draft` || v.phase === `shop` ? v.phase : `play`;
  if (phase !== `play` && run.offerKind !== phase) return null;
  if (!Array.isArray(v.scores) || v.scores.length !== RUN.holes || !v.scores.every(s => s === null || (isCount(s) && s > 0 && s < 100))) return null;
  let at: RunSave['at'] = null;
  if (isObj(v.at)) {
    const a = v.at;
    if (!isCount(a.stroke) || a.stroke < 1 || a.stroke > 99 || !isXZ(a.ball) || !LIES.includes(a.lie as string)) return null;
    at = {
      stroke: a.stroke,
      ball: { x: a.ball.x, z: a.ball.z },
      lie: a.lie as Surface,
      wind: isXZ(a.wind) ? { x: a.wind.x, z: a.wind.z } : { x: 0, z: 0 },
      history: Array.isArray(a.history) ? a.history.filter(isXZ).slice(0, 100).map(p => ({ x: p.x, z: p.z })) : [],
    };
  }
  return { run, phase, scores: [...(v.scores as (number | null)[])], at, savedAt: isNum(v.savedAt) ? v.savedAt : 0 };
}

/** The meta, field by field (anything unreadable is the default). */
export function validMeta(v: unknown): MetaSave {
  const m = isObj(v) ? v : {},
    d = emptyMeta(),
    daily: MetaSave['daily'] = {};
  // the daily bests (a save from before the daily run had a placeholder bestDaily, never set)
  if (isObj(m.daily))
    for (const [day, b] of Object.entries(m.daily)) if (DAY.test(day) && isObj(b) && isCount(b.seed) && isNum(b.score)) daily[day] = { seed: b.seed, score: b.score };
  return {
    runs: isCount(m.runs) ? m.runs : d.runs,
    wins: isCount(m.wins) ? m.wins : d.wins,
    bestScore: isNum(m.bestScore) ? m.bestScore : null,
    daily: keepDays(daily),
    holesInOne: isCount(m.holesInOne) ? m.holesInOne : 0,
    unlocks: strings(m.unlocks, u => UNLOCKS.includes(u)) ?? [],
    bag: typeof m.bag === `string` && BAGS.some(b => b.id === m.bag) ? m.bag : d.bag,
  };
}
