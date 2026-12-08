// The balance bot (R6): plays whole seeded Arcade runs through the pure session (no renderer,
// no browser) with a competent but noisy policy, and counts what balance needs: wins, holes
// reached, the bank, coins in and out, wear and breaks, special balls, enemies. Used by
// tests/unit/balance.test.ts (a small band check in CI, and the full sweep with BALANCE_SEEDS).
//
// The policy, a decent player's:
// - the roam: picks up a pickup that is near (within PICKUP_DETOUR m), else "To ball"
// - a full shot: aims where the session aims (the pin, or round a dogleg its corner; a little
//   aim noise), power from the plays-as distance there (elevation counted) and the club's
//   carry (with noise), the accuracy tap near the centre (with noise); putts at the pin mark
// - special balls: one on an approach (inside 170 m, off the green) when it has any
// - a fight: winds up to about 0.75, taps with the same noise
// - the draft: a repair when a club is low, bank strokes when the bank is low, else upgrades
//   and balls before clubs; the shop: repairs for low clubs, then what it can afford
import { CONFIG } from '../../src/config';
import { mulberry32, seededStreams, type Rng } from '../../src/game/rng';
import { Session } from '../../src/game/session';
import type { Offer, RunState } from '../../src/game/arcade/run';
import { ITEMS } from '../../src/game/arcade/items';

const itemById = (id: string) => ITEMS[id] as { base?: string; rarity?: string } | undefined;

const STEP = 1 / 60;
/** A pickup this near the golfer is worth the walk (m). */
const PICKUP_DETOUR = 14;

export interface BotSkill {
  /** sd of the power's relative error on a full shot. */
  power: number;
  /** sd of a putt's relative power error. */
  putt: number;
  /** sd of the accuracy tap (meter units; perfect within 0.1, good within 0.35). */
  tap: number;
  /** sd of the aim (degrees). */
  aim: number;
}

export const COMPETENT: BotSkill = { power: 0.06, putt: 0.1, tap: 0.13, aim: 1.5 };

export interface RunStats {
  seed: number;
  won: boolean;
  overReason: string | null;
  /** The last hole played (1..9). */
  holesReached: number;
  /** The bank after each hole. */
  bankAfter: number[];
  /** The hole on which the bank ran out (null: it never did). */
  bankOutAt: number | null;
  strokes: number[];
  pars: number[];
  /** Coins: from hole results, pickups, enemies; spent in the shop and on rerolls. */
  coinsHoles: number;
  coinsPickups: number;
  coinsEnemies: number;
  coinsSpent: number;
  coinsEnd: number;
  /** Prices of every shop stall seen, and of what was bought. */
  shopSeen: number[];
  shopBought: { kind: string; price: number }[];
  drafts: Record<string, number>;
  /** Wear: clubs broken (and snapped) and on which hole; putter breaks. */
  breaks: { hole: number; itemId: string; snapped: boolean }[];
  wearByCause: Record<string, number>;
  /** Special balls struck, by id. */
  ballsUsed: Record<string, number>;
  ballsFound: number;
  /** Enemies: fights, the golfer's hits (perfect, good), whiffs, beaten, knocks on the golfer,
   * balls moved or pecked, extra spawns. */
  fights: number;
  hits: number;
  perfects: number;
  whiffs: number;
  beaten: number;
  knocks: number;
  ballMoved: number;
  spawns: number;
  /** Shots (strikes) played. */
  shots: number;
  steps: number;
  stuck: boolean;
}

const gauss = (rng: Rng): number => {
  let u = 0,
    v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

/** The draft's value of an offer for this run (higher is better). */
function draftValue(r: RunState, o: Offer): number {
  const putter = r.bag.find(c => itemById(c.itemId)?.base === `putter`);
  switch (o.kind) {
    case `repair`: {
      const c = r.bag[o.slot];
      if (!c) return 0;
      const isPutter = c === putter;
      return c.durability < 35 ? (isPutter ? 6 : 4) : c.durability < 60 ? 2 : 0.3;
    }
    case `bank`:
      return r.bank <= 5 ? 5 : r.bank <= 9 ? 2.6 : 1.2;
    case `upgrade`: {
      const it = itemById(o.itemId) as { rarity?: string } | undefined;
      return it?.rarity === `rare` ? 2.8 : it?.rarity === `cursed` ? 1.4 : 2.2;
    }
    case `ball`:
      return 2;
    case `club`:
      return o.itemId === `spare-putter` ? 3 : r.bag.length < CONFIG[`arcade.run`].bagSize ? 1.6 : 0;
  }
  return 0;
}

/** The special ball to play now (an approach), or null. */
function pickBall(s: Session): string | null {
  const r = s.run;
  if (!r || s.putting) return null;
  const d = s.distToPin();
  if (d > 170 || d < 15) return null;
  const order = [`ball-homing`, `ball-sticky`, `ball-split`, `ball-heavy`, `ball-ghost`, `ball-bouncy`, `ball-boom`];
  for (const id of order) if ((r.balls[id] ?? 0) > 0) return id;
  return null;
}

/** Plays one seeded Arcade run to its end. */
export function playRun(seed: number, skill: BotSkill = COMPETENT, maxSteps = 400_000): RunStats {
  const streams = seededStreams(seed),
    wind = streams(`wind`),
    rng = mulberry32((seed * 2654435761) >>> 0);
  const s = new Session({ difficulty: `arcade`, random: { wind: () => wind, ball: streams(`ball`), entities: () => streams(`entities`) } });
  s.setArcade({ seed });
  s.worldReady();
  s.start();
  const st: RunStats = {
    seed,
    won: false,
    overReason: null,
    holesReached: 1,
    bankAfter: [],
    bankOutAt: null,
    strokes: [],
    pars: [],
    coinsHoles: 0,
    coinsPickups: 0,
    coinsEnemies: 0,
    coinsSpent: 0,
    coinsEnd: 0,
    shopSeen: [],
    shopBought: [],
    drafts: {},
    breaks: [],
    wearByCause: {},
    ballsUsed: {},
    ballsFound: 0,
    fights: 0,
    hits: 0,
    perfects: 0,
    whiffs: 0,
    beaten: 0,
    knocks: 0,
    ballMoved: 0,
    spawns: 0,
    shots: 0,
    steps: 0,
    stuck: false,
  };
  // coins by source: each change of the run's coins is put down to what happened just before
  let coinSource: 'pickup' | 'enemy' | 'hole' | 'spend' | null = null;
  let ballAtAddress: { id: string; count: number } | null = null;
  let lastCoins = s.run?.coins ?? 0;
  const noteCoins = () => {
    const r = s.run;
    if (!r) return;
    const d = r.coins - lastCoins;
    if (d > 0) {
      if (coinSource === `pickup`) st.coinsPickups += d;
      else if (coinSource === `enemy`) st.coinsEnemies += d;
      else st.coinsHoles += d;
    } else if (d < 0) st.coinsSpent -= d;
    lastCoins = r.coins;
    coinSource = null;
  };
  s.on(e => {
    if (e.type === `pickup`) {
      coinSource = `pickup`;
      if (/ball/i.test(e.text)) st.ballsFound++;
    } else if (e.type === `enemy`) {
      const ev = e.event;
      if (ev.type === `defeat`) {
        st.beaten++;
        coinSource = `enemy`;
      } else if (ev.type === `hit`) {
        st.hits++;
        if (ev.grade === `perfect`) st.perfects++;
      } else if (ev.type === `whiff`) st.whiffs++;
      else if (ev.type === `moveBall` || (ev.type === `peck` && ev.ball)) st.ballMoved++;
      else if (ev.type === `spawn`) st.spawns++;
    } else if (e.type === `wear`) {
      const o = e.outcome;
      if (o.broke || o.snapped) st.breaks.push({ hole: s.run?.holeNumber ?? 0, itemId: e.itemId, snapped: o.snapped });
    } else if (e.type === `strike`) {
      st.shots++;
      // a special ball struck: the run's count went down
      if (ballAtAddress && (s.run?.balls[ballAtAddress.id] ?? 0) < ballAtAddress.count) st.ballsUsed[ballAtAddress.id] = (st.ballsUsed[ballAtAddress.id] ?? 0) + 1;
      ballAtAddress = null;
    }
    else if (e.type === `hazard` && e.event.type === `knock` && e.event.id === `golfer`) st.knocks++;
  });
  // wear by cause: listen in on the session's wear (as the hazards and enemies call it)
  const wearClub = s.wearClub.bind(s);
  s.wearClub = ((cause, slot, opts) => {
    st.wearByCause[cause] = (st.wearByCause[cause] ?? 0) + 1;
    return wearClub(cause, slot, opts);
  }) as typeof s.wearClub;

  let steps = 0,
    lastState = ``,
    histLen = 0,
    shopSeenFor = -1,
    stateSteps = 0;
  const step = () => {
    s.update(STEP);
    steps++;
    noteCoins();
  };
  const swingTo = (power: number, tap: number) => {
    s.pressSwing();
    for (let n = 0; s.meter.state === `power` && s.meter.power < power && n < 1200; n++) step();
    s.releaseSwing();
    for (let n = 0; s.meter.state === `accuracy` && s.meter.marker < tap && n < 1200; n++) step();
    if (s.meter.state === `accuracy`) s.pressSwing();
  };

  while (steps < maxSteps) {
    const f = s.state;
    if (f !== lastState) {
      if (f === `combat`) st.fights++;
      lastState = f;
      stateSteps = 0;
    } else if (++stateSteps > 60 * 240) {
      // the same state for four minutes of play: a stuck bot (or a stuck game)
      st.stuck = true;
      break;
    }
    const r = s.run;
    if (r && r.history.length > histLen) {
      for (const h of r.history.slice(histLen)) {
        st.strokes.push(h.strokes);
        st.pars.push(h.par);
        // (h.bank is the hole's change; the bank itself after it)
        st.bankAfter.push(r.bank);
      }
      histLen = r.history.length;
    }
    if (f === `runOver` || f === `runWon` || f === `finished`) break;
    if (f === `loading`) s.worldReady();
    else if (f === `flyover` || f === `replay`) s.pressSwing();
    else if (f === `card` || f === `title`) s.start();
    else if (f === `draft` && r?.offers) {
      let best = 0,
        bv = -1;
      r.offers.forEach((o, i) => {
        const v = draftValue(r, o);
        if (v > bv) (bv = v), (best = i);
      });
      const o = r.offers[best];
      st.drafts[o.kind] = (st.drafts[o.kind] ?? 0) + 1;
      coinSource = `spend`;
      s.menuChoose(best);
      noteCoins();
      continue;
    } else if (f === `shop` && r?.offers) {
      if (shopSeenFor !== r.holeNumber) {
        shopSeenFor = r.holeNumber;
        for (const o of r.offers) st.shopSeen.push(o.price);
      }
      // repairs for low clubs, then the best value it can afford; else leave
      let pick = -1,
        pv = 0;
      r.offers.forEach((o, i) => {
        if (o.sold || o.price > r.coins) return;
        const v = (draftValue(r, o) * 3) / (3 + o.price);
        if (v > pv && draftValue(r, o) >= 1.4) (pv = v), (pick = i);
      });
      if (pick >= 0) {
        st.shopBought.push({ kind: r.offers[pick].kind, price: r.offers[pick].price });
        coinSource = `spend`;
        s.menuChoose(pick);
        noteCoins();
        // a buy that did nothing (it could not): leave
        if (s.run?.offers?.[pick] && !s.run.offers[pick].sold) s.menuLeave();
      } else s.menuLeave();
      continue;
    } else if (f === `roam` && s.roam) {
      const ro = s.roam;
      if (!ro.auto && !ro.knock) {
        // a pickup near: walk there (in the camera's frame); else "To ball"
        const near = (s.hazards?.entities.live ?? [])
          .filter(l => l.def.type === `pickup` && !(l.state as { taken?: boolean }).taken && !l.cleared)
          .map(l => ({ l, d: Math.hypot(l.def.x - ro.x, l.def.z - ro.z) }))
          .filter(p => p.d < PICKUP_DETOUR)
          .sort((a, b) => a.d - b.d)[0];
        if (near && s.paceT < 90) {
          const a = Math.atan2(near.l.def.x - ro.x, -(near.l.def.z - ro.z)) - ro.camYaw;
          s.setMove({ x: Math.sin(a), y: Math.cos(a), run: true });
        } else {
          s.setMove({ x: 0, y: 0, run: false });
          const id = pickBall(s);
          if (id && r && r.activeBall !== id) s.selectBall(id);
          s.toBall();
        }
      }
    } else if (f === `address` && s.meter.state === `idle`) {
      s.setMove({ x: 0, y: 0, run: false });
      const id = pickBall(s);
      if (r && id !== r.activeBall) s.selectBall(id);
      const active = s.run?.activeBall;
      ballAtAddress = active ? { id: active, count: s.run!.balls[active] ?? 0 } : null;
      if (!s.putting) s.yaw += (gauss(rng) * skill.aim * Math.PI) / 180;
      const target = s.putt ? s.putt.pin * (1 + gauss(rng) * skill.putt) : Math.min(1, (s.playsAsToAim() / s.club.carry) * 0.97) * (1 + gauss(rng) * skill.power);
      swingTo(Math.max(0.035, Math.min(1.05, target)), gauss(rng) * skill.tap);
    } else if (f === `combat` && s.meter.state === `idle` && !s.attack) {
      swingTo(0.7 + gauss(rng) * 0.08, gauss(rng) * skill.tap);
    }
    step();
  }
  const r = s.run;
  if (r && r.history.length > histLen)
    for (const h of r.history.slice(histLen)) {
      st.strokes.push(h.strokes);
      st.pars.push(h.par);
      st.bankAfter.push(r.bank);
    }
  st.steps = steps;
  st.won = s.state === `runWon` || r?.status === `won`;
  st.overReason = r?.overReason ?? null;
  st.holesReached = r?.holeNumber ?? 1;
  st.coinsEnd = r?.coins ?? 0;
  const out = st.bankAfter.findIndex(b => b <= 0);
  st.bankOutAt = out >= 0 ? out + 1 : null;
  return st;
}

// ---- The summary of many runs ------------------------------------------------------------------
export interface Summary {
  runs: number;
  winRate: number;
  meanHoles: number;
  reachedAct2: number;
  brokeBeforeHole3: number;
  overReasons: Record<string, number>;
  bankOutHole: Record<string, number>;
  meanBankAfter: number[];
  overParPerHole: number[];
  coinsPerRun: { holes: number; pickups: number; enemies: number; spent: number; end: number };
  shopMeanPrice: number;
  shopBuys: number;
  breaksPerRun: number;
  putterBreakRuns: number;
  breakHoles: Record<string, number>;
  wearByCause: Record<string, number>;
  ballsUsedPerRun: number;
  ballsFoundPerRun: number;
  drafts: Record<string, number>;
  enemies: { fightsPerRun: number; hitsPerRun: number; perfectShare: number; whiffShare: number; beatenPerRun: number; knocksPerRun: number; ballMovedPerRun: number; spawnsPerRun: number; enemyWearPerRun: number };
  shotsPerRun: number;
  stuck: number;
}

export function summarise(all: RunStats[]): Summary {
  const n = all.length || 1,
    sum = (f: (r: RunStats) => number) => all.reduce((t, r) => t + f(r), 0),
    count = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1);
  const overReasons: Record<string, number> = {},
    bankOutHole: Record<string, number> = {},
    breakHoles: Record<string, number> = {},
    wearByCause: Record<string, number> = {},
    drafts: Record<string, number> = {};
  for (const r of all) {
    count(overReasons, r.won ? `won` : r.stuck ? `stuck` : (r.overReason ?? `?`));
    if (r.bankOutAt) count(bankOutHole, String(r.bankOutAt));
    for (const b of r.breaks) count(breakHoles, String(b.hole));
    for (const [k, v] of Object.entries(r.wearByCause)) wearByCause[k] = (wearByCause[k] ?? 0) + v / n;
    for (const [k, v] of Object.entries(r.drafts)) drafts[k] = (drafts[k] ?? 0) + v;
  }
  const meanBankAfter: number[] = [],
    overParPerHole: number[] = [];
  for (let h = 0; h < 9; h++) {
    const at = all.filter(r => r.bankAfter.length > h);
    meanBankAfter.push(at.length ? Math.round((at.reduce((t, r) => t + r.bankAfter[h], 0) / at.length) * 10) / 10 : NaN);
    overParPerHole.push(at.length ? Math.round((at.reduce((t, r) => t + r.strokes[h] - r.pars[h], 0) / at.length) * 100) / 100 : NaN);
  }
  const seen = all.flatMap(r => r.shopSeen),
    hits = sum(r => r.hits),
    swings = hits + sum(r => r.whiffs);
  const round = (v: number, k = 100) => Math.round(v * k) / k;
  return {
    runs: all.length,
    winRate: round(sum(r => (r.won ? 1 : 0)) / n, 1000),
    meanHoles: round(sum(r => r.holesReached) / n),
    reachedAct2: round(sum(r => (r.holesReached >= 4 ? 1 : 0)) / n, 1000),
    brokeBeforeHole3: round(sum(r => (!r.won && r.holesReached < 3 ? 1 : 0)) / n, 1000),
    overReasons,
    bankOutHole,
    meanBankAfter,
    overParPerHole,
    coinsPerRun: { holes: round(sum(r => r.coinsHoles) / n), pickups: round(sum(r => r.coinsPickups) / n), enemies: round(sum(r => r.coinsEnemies) / n), spent: round(sum(r => r.coinsSpent) / n), end: round(sum(r => r.coinsEnd) / n) },
    shopMeanPrice: round(seen.reduce((t, p) => t + p, 0) / (seen.length || 1)),
    shopBuys: round(sum(r => r.shopBought.length) / n),
    breaksPerRun: round(sum(r => r.breaks.length) / n),
    putterBreakRuns: round(sum(r => (r.overReason === `putter` ? 1 : 0)) / n, 1000),
    breakHoles,
    wearByCause: Object.fromEntries(Object.entries(wearByCause).map(([k, v]) => [k, round(v)])),
    ballsUsedPerRun: round(sum(r => Object.values(r.ballsUsed).reduce((t, v) => t + v, 0)) / n),
    ballsFoundPerRun: round(sum(r => r.ballsFound) / n),
    drafts,
    enemies: {
      fightsPerRun: round(sum(r => r.fights) / n),
      hitsPerRun: round(hits / n),
      perfectShare: round(sum(r => r.perfects) / (hits || 1)),
      whiffShare: round(sum(r => r.whiffs) / (swings || 1)),
      beatenPerRun: round(sum(r => r.beaten) / n),
      knocksPerRun: round(sum(r => r.knocks) / n),
      ballMovedPerRun: round(sum(r => r.ballMoved) / n),
      spawnsPerRun: round(sum(r => r.spawns) / n),
      enemyWearPerRun: round(sum(r => r.wearByCause.enemy ?? 0) / n),
    },
    shotsPerRun: round(sum(r => r.shots) / n),
    stuck: sum(r => (r.stuck ? 1 : 0)),
  };
}
