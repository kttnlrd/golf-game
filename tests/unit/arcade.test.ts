// Arcade's run branch (design/arcade-contracts.md, design/roguelite-scope.md 3, 4.1-4.3, 4.9):
// the run's math, items and modifiers stacking, wear and breakage, the draft's and the shop's
// offers (seeded: the same run gives the same offers), the save's run and meta, unlocks, and a
// run played in Node through the session's actions.
import { describe, expect, it } from 'vitest';
import { BallSim } from '../../src/game/ball';
import { shotParams } from '../../src/game/clubs';
import { CONFIG } from '../../src/config';
import { BAGS, BALLS, CLUB_ITEMS, ITEMS, UPGRADES, bagsFor, price } from '../../src/game/arcade/items';
import { emptyMeta, mergeUnlocks, recordRunEnd, validRunSave, type RunSave } from '../../src/game/arcade/meta';
import { BASE_STATS, adjustLaunch, applyModifiers, clubStats, scaleMarker, wearState, type Modifier } from '../../src/game/arcade/modifiers';
import { applyOffer, buy, canBuy, openDraft, openShop, pickDraft, reroll, rerollCost } from '../../src/game/arcade/offers';
import { actEnds, allowedSlots, autoSlot, createRun, cycleBall, finishHole, holeForRun, isBossHole, nextHole, runHoles, runScore, useBall, type HoleInput, type RunState } from '../../src/game/arcade/run';
import { courseForRun, generatedHoleForRun, holePlace } from '../../src/game/arcade/runCourse';
import { wear, wearInRun } from '../../src/game/arcade/wear';
import { emptySave, parseSave, serializeSave, withMeta, withRun } from '../../src/game/save';
import { seededStreams } from '../../src/game/rng';
import { Session } from '../../src/game/session';
import { HOLES } from '../../src/game/holes';

const RUN = CONFIG['arcade.run'];
const IT = CONFIG['arcade.items'];
const hole = (strokes: number, par = 4, extra: Partial<HoleInput> = {}): HoleInput => ({ strokes, par, chipIn: false, puttLength: 0, mishits: 1, pickedUp: false, ...extra });

describe('items data', () => {
  it('has the starting bag, extra clubs, ~24 upgrades over common/rare/cursed, the 7 special balls', () => {
    expect(BAGS[0].clubs).toEqual(['driver', 'seven-iron', 'wedge', 'putter']);
    for (const id of ['three-wood', 'five-iron', 'nine-iron', 'pitching-wedge', 'spare-putter']) expect(ITEMS[id]?.kind).toBe('club');
    expect(UPGRADES.length).toBeGreaterThanOrEqual(22);
    for (const r of ['common', 'rare', 'cursed']) expect(UPGRADES.some(u => u.rarity === r)).toBe(true);
    for (const t of ['distance', 'control', 'spin', 'wear', 'putting', 'combat', 'cursed']) expect(UPGRADES.some(u => u.type === t)).toBe(true);
    expect(BALLS.map(b => b.id).sort()).toEqual(['ball-boom', 'ball-bouncy', 'ball-ghost', 'ball-heavy', 'ball-homing', 'ball-split', 'ball-sticky']);
    const ids = [...CLUB_ITEMS, ...UPGRADES, ...BALLS].map(i => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    for (const b of BAGS) for (const c of b.clubs) expect(ITEMS[c]?.kind).toBe('club');
    for (const i of [...CLUB_ITEMS, ...UPGRADES, ...BALLS]) expect(price(i)).toBeGreaterThan(0);
    expect(price(ITEMS['ball-boom'])).toBe(7);
  });
});

describe('run math', () => {
  it('starts with the bank, the starting bag at full durability, no coins', () => {
    const r = createRun(42);
    expect(r).toMatchObject({ seed: 42, act: 0, holeInAct: 0, holeNumber: 1, bank: RUN.bank, coins: 0, status: 'playing', balls: {}, activeBall: null });
    expect(r.bank).toBe(CONFIG['arcade.run'].bank);
    expect(r.bag.map(c => [c.itemId, c.durability])).toEqual([['driver', 100], ['seven-iron', 100], ['wedge', 100], ['putter', 100]]);
  });

  it('over par draws from the bank, under par refunds one a stroke; coins for birdie, eagle, chip-in', () => {
    const r = createRun(1);
    expect(finishHole(r, hole(6)).bank).toBe(RUN.bank - 2);
    expect(finishHole(r, hole(4))).toMatchObject({ bank: RUN.bank, coins: RUN.coins.par });
    expect(finishHole(r, hole(3))).toMatchObject({ bank: RUN.bank + 1, coins: 3 });
    expect(finishHole(r, hole(2))).toMatchObject({ bank: RUN.bank + 2, coins: 8 });
    expect(finishHole(r, hole(3, 4, { chipIn: true }))).toMatchObject({ coins: 3 + 2, style: RUN.style.chipIn });
    const ace = finishHole(r, hole(1, 3, { mishits: 0 }));
    expect(ace).toMatchObject({ bank: RUN.bank + 2, coins: RUN.coins.holeInOne, style: RUN.style.holeInOne + RUN.style.cleanHole });
    expect(finishHole(r, hole(4, 4, { puttLength: 7 })).style).toBe(RUN.style.longPutt);
    expect(ace.history[0]).toMatchObject({ hole: 1, par: 3, strokes: 1, bank: 2 });
  });

  it('bank 0 ends the run; hole 9 with strokes left wins; score = bank + coins + style', () => {
    let r = createRun(1);
    r = finishHole({ ...r, bank: 3 }, hole(8));
    expect(r).toMatchObject({ bank: 0, status: 'over', overReason: 'bank' });
    let w = createRun(2);
    for (let n = 1; n <= 9; n++) {
      w = finishHole(w, hole(3));
      if (n < 9) w = nextHole(w);
    }
    expect(w).toMatchObject({ status: 'won', holeNumber: 9, act: 2, holeInAct: 2, bank: RUN.bank + 9, coins: 27 });
    expect(runScore(w)).toBe(RUN.bank + 9 + 27 + w.style);
    expect(w.unlocksEarned).toEqual(['act1', 'act2', 'act3']);
  });

  it('nine generated holes in three acts: the act drives the style, the third of each a boss hole', () => {
    const holes = runHoles(createRun(5));
    expect(holes.map(h => h.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(holes).toEqual(courseForRun(5));
    for (let n = 1; n <= 9; n++) expect(holeForRun({ seed: 5, holeNumber: n })).toEqual(generatedHoleForRun(5, n));
    let r = createRun(5);
    const seen: [number, number, string, boolean][] = [];
    for (let i = 0; i < 9; i++) {
      const h = holeForRun(r);
      seen.push([r.act, r.holeInAct, h.style!, isBossHole(h)]);
      // the run's act and place in it are the generator's
      expect(holePlace(r.holeNumber)).toEqual({ act: r.act, holeInAct: r.holeInAct });
      // the shop opens after the boss hole of acts 1 and 2 only
      expect(actEnds(r)).toBe(r.holeInAct === 2 && r.holeNumber < 9);
      r = nextHole(r);
    }
    expect(seen).toEqual([
      [0, 0, 'meadow', false], [0, 1, 'meadow', false], [0, 2, 'meadow', true],
      [1, 0, 'links', false], [1, 1, 'links', false], [1, 2, 'links', true],
      [2, 0, 'badlands', false], [2, 1, 'badlands', false], [2, 2, 'badlands', true],
    ]);
    // another seed, other holes
    expect(holeForRun({ seed: 6, holeNumber: 1 })).not.toEqual(holeForRun({ seed: 5, holeNumber: 1 }));
  }, 30_000);

  it('the special balls: chosen in turn, used up', () => {
    let r = { ...createRun(1), balls: { 'ball-sticky': 1, 'ball-heavy': 2 } };
    r = cycleBall(r);
    expect(r.activeBall).toBe('ball-heavy');
    r = useBall(r);
    expect(r.balls['ball-heavy']).toBe(1);
    r = cycleBall(cycleBall(r));
    expect(r.activeBall).toBe(null);
    r = useBall(cycleBall(cycleBall(r)));
    expect(r.balls['ball-sticky']).toBeUndefined();
    expect(r.activeBall).toBe(null);
  });
});

describe('modifiers', () => {
  const mods: Modifier[] = [
    { stat: 'carry', op: 'mul', value: 1.08 },
    { stat: 'carry', op: 'mul', value: 1.12 },
    { stat: 'wearAdd', op: 'add', value: 1 },
    { stat: 'wearAdd', op: 'add', value: 1 },
    { stat: 'slopeArrows', op: 'set', value: 1 },
    { stat: 'accuracy', op: 'mul', value: 0.7 },
  ];
  it('stack: adds sum, factors multiply, sets win; any order the same', () => {
    const s = applyModifiers(BASE_STATS, mods);
    expect(s.carry).toBeCloseTo(1.08 * 1.12, 12);
    expect(s.wearAdd).toBe(2);
    expect(s.slopeArrows).toBe(1);
    expect(s.accuracy).toBeCloseTo(0.7, 12);
    expect(applyModifiers(BASE_STATS, [...mods].reverse())).toEqual(s);
    expect(applyModifiers(BASE_STATS, [])).toEqual(BASE_STATS);
  });

  it("a club's stats: its item, its upgrades, the run's, then worn", () => {
    const r: RunState = { ...createRun(1), upgrades: ['caddie'] };
    r.bag[0] = { itemId: 'banana-driver', durability: 100, upgrades: ['graphite-shaft'] };
    const s = clubStats(r, r.bag[0]);
    expect(s.carry).toBeCloseTo(1.05 * 1.08, 12);
    expect(s.accuracy).toBeCloseTo(0.75 * 1.1, 12);
    const worn = clubStats(r, { ...r.bag[0], durability: IT.worn - 1 });
    expect(worn.carry).toBeCloseTo(s.carry * IT.wornCarry, 12);
    expect(worn.accuracy).toBeCloseTo(s.accuracy * IT.wornAccuracy, 12);
  });

  it('carry feeds the launch: +8% carry carries about 8% further; no mods change nothing', () => {
    const carry = (k: number, clubId = '7i') => {
      const sim = new BallSim({ heightAt: () => 0, surfaceAt: () => 'fairway' });
      let land: { x: number; z: number } | null = null;
      sim.onEvent = (t, d) => {
        if (t === 'land' && !land) land = { x: d.x, z: d.z };
      };
      sim.place(0, 0);
      sim.launch(adjustLaunch(shotParams({ clubId, power: 1 }), { ...BASE_STATS, carry: k }, false));
      for (let i = 0; i < 7200 && ['flight', 'bounce', 'roll'].includes(sim.phase); i++) sim.step(1 / 60);
      const l = land as unknown as { x: number; z: number };
      return Math.hypot(l.x, l.z);
    };
    for (const club of ['driver', '7i']) {
      expect(carry(1.08, club) / carry(1, club)).toBeGreaterThan(1.055);
      expect(carry(1.08, club) / carry(1, club)).toBeLessThan(1.105);
      expect(carry(IT.wornCarry, club) / carry(1, club)).toBeCloseTo(IT.wornCarry, 1);
    }
    const l = shotParams({ clubId: 'driver', power: 0.8, accuracy: 0.2 });
    expect(adjustLaunch(l, BASE_STATS, false)).toEqual(l);
    expect(adjustLaunch(l, { ...BASE_STATS, spin: 1.3 }, false).backspinRpm).toBeCloseTo(l.backspinRpm * 1.3, 9);
    expect(adjustLaunch(l, { ...BASE_STATS, carry: 2 }, true)).toBe(l);
  });

  it('the accuracy zone: wider reads a miss nearer the centre', () => {
    expect(scaleMarker(0.5, { ...BASE_STATS, accuracy: 1.25 })).toBeCloseTo(0.4, 12);
    expect(scaleMarker(0.3, { ...BASE_STATS, accuracy: 0.75 })).toBeCloseTo(0.4, 12);
  });
});

describe('wear', () => {
  const fresh = { itemId: 'seven-iron', durability: 100, upgrades: [] as string[] };
  it('costs by cause, the club stats scale it, only wear() lowers durability', () => {
    for (const [cause, cost] of Object.entries(IT.wear)) expect(wear(fresh, cause as 'swing').club.durability).toBe(100 - cost);
    expect(fresh.durability).toBe(100);
    expect(wear(fresh, 'bunker', { stats: { ...BASE_STATS, wear: 0.7 } }).lost).toBeCloseTo(8 * 0.7, 6);
    expect(wear(fresh, 'swing', { stats: { ...BASE_STATS, wearAdd: 1 } }).lost).toBe(3);
    expect(wear(fresh, 'tree', { stats: { ...BASE_STATS, wearAdd: 1 } }).lost).toBe(6);
  });

  it('worn below 30, cracked below 10 and may snap on a mishit (seeded), broken at 0', () => {
    expect(wearState(31)).toBe('fine');
    expect(wearState(29)).toBe('worn');
    expect(wearState(9)).toBe('cracked');
    expect(wearState(0)).toBe('broken');
    const cracked = { ...fresh, durability: 9 };
    const always = () => 0,
      never = () => 0.99;
    expect(wear(cracked, 'mishit', { rng: always })).toMatchObject({ snapped: true, broke: true });
    expect(wear(cracked, 'mishit', { rng: never })).toMatchObject({ snapped: false, broke: false, state: 'cracked' });
    expect(wear(cracked, 'swing', { rng: always }).snapped).toBe(false);
    expect(wear({ ...fresh, durability: 20 }, 'mishit', { rng: always }).snapped).toBe(false);
    expect(wear({ ...fresh, durability: 4 }, 'mishit')).toMatchObject({ broke: true, snapped: false });
  });

  it('duct tape: a broken club survives once', () => {
    const o = wear({ ...fresh, durability: 1, upgrades: ['duct-tape'] }, 'explosion');
    expect(o).toMatchObject({ broke: false, taped: true });
    expect(o.club).toEqual({ itemId: 'seven-iron', durability: IT.ductTapeDurability, upgrades: [] });
  });

  it('in a run: a broken club leaves the bag, auto-select skips it; no putter left ends the run', () => {
    let r = createRun(3);
    r.bag[1].durability = 2;
    const out = wearInRun(r, 1, 'mishit');
    expect(out.outcome?.broke).toBe(true);
    expect(out.run.bag.map(c => c.itemId)).toEqual(['driver', 'wedge', 'putter']);
    expect(out.run.status).toBe('playing');
    expect(autoSlot(out.run, 'fairway', 130)).toBe(0); // the 7 iron is gone: the wedge is short, so the driver
    r = createRun(3);
    r.bag[3].durability = 1;
    const p = wearInRun(r, 3, 'swing');
    expect(p.run).toMatchObject({ status: 'over', overReason: 'putter' });
    const spare: RunState = { ...createRun(3), bag: [...createRun(3).bag, { itemId: 'spare-putter', durability: 100, upgrades: [] }] };
    spare.bag[3].durability = 1;
    expect(wearInRun(spare, 3, 'swing').run.status).toBe('playing');
  });

  it('the same seed snaps the same way', () => {
    const run = () => {
      let r = createRun(77);
      r.bag[0].durability = 9.5;
      const out: boolean[] = [];
      for (let i = 0; i < 6 && r.bag[0]?.itemId === 'driver'; i++) {
        const w = wearInRun(r, 0, 'swing', { mishit: true });
        out.push(!!w.outcome?.snapped);
        r = w.run;
        if (r.bag[0]?.itemId === 'driver') r.bag[0].durability = 9.5;
      }
      return out;
    };
    expect(run()).toEqual(run());
  });

  it('auto-select: putter on the green, the shortest club that reaches', () => {
    const r = createRun(1);
    expect(autoSlot(r, 'green', 5)).toBe(3);
    expect(allowedSlots(r, 'green')).toEqual([3]);
    expect(autoSlot(r, 'fairway', 60)).toBe(2);
    expect(autoSlot(r, 'fairway', 125)).toBe(1);
    expect(autoSlot(r, 'tee', 300)).toBe(0);
  });
});

describe('the draft and the shop', () => {
  const afterHole = (seed: number, unlocks: string[] = []) => {
    const r = finishHole(createRun(seed, 'standard', unlocks), hole(3));
    r.bag[0].durability = 60;
    return r;
  };

  it('3 offers, the same for the same run; another seed draws others', () => {
    const a = openDraft(afterHole(9)),
      b = openDraft(afterHole(9));
    expect(a.offers).toHaveLength(RUN.draft.offers);
    expect(a.offers).toEqual(b.offers);
    expect(a.offerKind).toBe('draft');
    const many = [1, 2, 3, 4, 5, 6, 7, 8].map(s => JSON.stringify(openDraft(afterHole(s)).offers));
    expect(new Set(many).size).toBeGreaterThan(4);
    for (const o of a.offers!) expect(o.price).toBe(0);
  });

  it('rarity-weighted, kinds weighted; locked items stay out until unlocked', () => {
    const counts: Record<string, number> = {},
      seen = new Set<string>();
    for (let s = 1; s <= 400; s++)
      for (const o of openDraft(afterHole(s)).offers!) {
        const key = o.kind === 'upgrade' ? `upgrade:${ITEMS[o.itemId].rarity}` : o.kind;
        counts[key] = (counts[key] ?? 0) + 1;
        if ('itemId' in o) seen.add(o.itemId);
      }
    expect(counts['upgrade:common']).toBeGreaterThan(counts['upgrade:rare']);
    expect(counts['upgrade:rare']).toBeGreaterThan(counts['upgrade:cursed'] ?? 0);
    for (const k of ['club', 'ball', 'repair', 'bank']) expect(counts[k] ?? 0, k).toBeGreaterThan(0);
    const locked = [...CLUB_ITEMS, ...UPGRADES, ...BALLS].filter(i => i.unlock).map(i => i.id);
    for (const id of locked) expect(seen.has(id), id).toBe(false);
    const open = new Set<string>();
    for (let s = 1; s <= 400; s++) for (const o of openDraft(afterHole(s, ['act1', 'act2'])).offers!) if ('itemId' in o) open.add(o.itemId);
    expect(locked.filter(id => open.has(id)).length).toBeGreaterThan(3);
  });

  it('a pick is applied: upgrade on its club, club into the bag, ball, repair, bank strokes', () => {
    let r = afterHole(1);
    r = applyOffer(r, { kind: 'upgrade', itemId: 'graphite-shaft', slot: 1, price: 0 });
    expect(r.bag[1].upgrades).toEqual(['graphite-shaft']);
    r = applyOffer(r, { kind: 'upgrade', itemId: 'laser-sight', price: 0 });
    expect(r.upgrades).toEqual(['laser-sight']);
    r = applyOffer(r, { kind: 'club', itemId: 'three-wood', price: 0 });
    expect(r.bag).toHaveLength(5);
    r = applyOffer(r, { kind: 'club', itemId: 'nine-iron', price: 0 });
    expect(r.bag).toHaveLength(5); // the bag holds 5
    r = applyOffer(r, { kind: 'ball', itemId: 'ball-sticky', price: 0 });
    r = applyOffer(r, { kind: 'ball', itemId: 'ball-sticky', price: 0 });
    expect(r.balls).toEqual({ 'ball-sticky': 2 });
    r.bag[0].durability = 70;
    r = applyOffer(r, { kind: 'repair', slot: 0, amount: 40, price: 0 });
    expect(r.bag[0].durability).toBe(100);
    expect(applyOffer(r, { kind: 'bank', strokes: 2, price: 0 }).bank).toBe(r.bank + 2);
    const d = openDraft(afterHole(4)),
      picked = pickDraft(d, 0);
    expect(picked.offers).toBeNull();
    expect(picked.offerKind).toBeNull();
  });

  it('reroll costs coins, more each time, and draws new offers; without the coins nothing changes', () => {
    const d = openDraft({ ...afterHole(6), coins: 10 });
    expect(rerollCost(d)).toBe(RUN.draft.rerollCost);
    const once = reroll(d);
    expect(once.coins).toBe(10 - RUN.draft.rerollCost);
    expect(once.rerolls).toBe(1);
    expect(rerollCost(once)).toBe(RUN.draft.rerollCost + RUN.draft.rerollStep);
    expect(JSON.stringify(once.offers)).not.toBe(JSON.stringify(d.offers));
    expect(reroll(d)).toEqual(once);
    const broke = { ...d, coins: 1 };
    expect(reroll(broke)).toBe(broke);
  });

  it('the shop: repairs and stalls priced in coins; buying pays and marks it sold', () => {
    let r = finishHole(nextHole(nextHole(finishHole(createRun(12), hole(3)))), hole(2));
    r.bag[1].durability = 40;
    const r0 = { ...r, coins: 30 };
    r = openShop(r0);
    expect(r.offerKind).toBe('shop');
    expect(r.offers![0]).toMatchObject({ kind: 'repair', slot: 1, price: IT.prices.repair });
    for (const o of r.offers!) expect(o.price).toBeGreaterThan(0);
    expect(openShop(r0).offers).toEqual(r.offers);
    const bought = buy(r, 0);
    expect(bought.coins).toBe(30 - IT.prices.repair);
    expect(bought.bag[1].durability).toBe(80);
    expect(bought.offers![0].sold).toBe(true);
    expect(canBuy(bought, 0)).toBe(false);
    expect(buy({ ...r, coins: 0 }, 0).coins).toBe(0);
  });
});

describe('save and meta', () => {
  const runSave = (): RunSave => ({ run: openDraft(finishHole(createRun(31), hole(3))), phase: 'draft', scores: [3, null, null, null, null, null, null, null, null], at: null, savedAt: 5 });

  it('the run and the meta round-trip in save v2', () => {
    const s = withMeta(withRun(emptySave(), runSave()), m => mergeUnlocks(m, ['act1']));
    const back = parseSave(serializeSave(s), 3);
    expect(back.run).toEqual(s.run);
    expect(back.meta).toEqual({ ...emptyMeta(), unlocks: ['act1'] });
  });

  it('a v2 save from before Arcade, and a v1 save, read as no run and a fresh meta', () => {
    const old = { version: 2, round: null, best: [], stats: { roundsPlayed: 3 } };
    expect(parseSave(JSON.stringify(old))).toMatchObject({ run: null, meta: emptyMeta() });
    expect(parseSave(JSON.stringify({ version: 1, round: null, roundsPlayed: 2, best: {} }))).toMatchObject({ run: null, meta: emptyMeta(), stats: { roundsPlayed: 2 } });
  });

  it('a damaged run is dropped, the rest kept; a finished run is not continued', () => {
    const good = runSave();
    const bad = (f: (r: Record<string, unknown>) => void) => {
      const s = JSON.parse(JSON.stringify(withMeta(withRun(emptySave(), good), m => ({ ...m, runs: 4 })))) as { run: { run: Record<string, unknown> } };
      f(s.run.run);
      const p = parseSave(JSON.stringify(s));
      expect(p.meta.runs).toBe(4);
      return p.run;
    };
    expect(bad(() => {})).not.toBeNull();
    expect(bad(r => (r.bag = [{ itemId: 'laser-pointer', durability: 50, upgrades: [] }]))).toBeNull();
    expect(bad(r => (r.holeNumber = 12))).toBeNull();
    expect(bad(r => (r.bank = -1))).toBeNull();
    expect(bad(r => (r.status = 'over'))).toBeNull();
    expect(bad(r => (r.offers = [{ kind: 'nope' }]))).toBeNull();
    expect(validRunSave({ ...good, scores: [1] })).toBeNull();
    expect(parseSave(JSON.stringify({ ...emptySave(), meta: { runs: 'x', unlocks: ['act1', 'act9'], bag: 'gold' } })).meta).toEqual({ ...emptyMeta(), unlocks: [] });
    expect(parseSave(JSON.stringify({ ...emptySave(), meta: { runs: 'x', unlocks: ['act1'], bag: 'long' } })).meta).toEqual({ ...emptyMeta(), unlocks: ['act1'], bag: 'long' });
  });

  it('unlocks: finishing an act earns it; the meta keeps it, opens bags; no stat boosts', () => {
    let r = createRun(8);
    for (let n = 1; n <= 3; n++) {
      r = finishHole(r, hole(5));
      if (n < 3) r = nextHole(r);
    }
    expect(r.unlocksEarned).toEqual(['act1']);
    let m = mergeUnlocks(emptyMeta(), r.unlocksEarned);
    expect(bagsFor(m.unlocks).map(b => b.id)).toEqual(['standard', 'long']);
    expect(bagsFor([]).map(b => b.id)).toEqual(['standard']);
    m = recordRunEnd(m, { ...r, status: 'over' });
    expect(m).toMatchObject({ runs: 1, wins: 0, bestScore: null, unlocks: ['act1'] });
    m = recordRunEnd(m, { ...r, status: 'won', bank: 10, coins: 5, style: 2, unlocksEarned: ['act1', 'act2', 'act3'] });
    expect(m).toMatchObject({ runs: 2, wins: 1, bestScore: 17, unlocks: ['act1', 'act2', 'act3'] });
    // a run from an unlocked bag starts with the same bank and durability: nothing permanent
    const long = createRun(8, 'long', m.unlocks);
    expect(long.bank).toBe(RUN.bank);
    expect(long.bag.every(c => c.durability === 100)).toBe(true);
  });
});

// ---- the run in Node, through the session --------------------------------------------------
const STEP = 1 / 60;
function arcadeSession(seed: number): Session {
  const streams = seededStreams(seed),
    wind = streams('wind');
  const s = new Session({ difficulty: 'arcade', random: { wind: () => wind, ball: streams('ball') } });
  s.setArcade({ seed });
  s.worldReady();
  return s;
}
/** Plays to the card as tests/unit/session.test.ts does. */
function playHole(s: Session, maxSteps = 30000): void {
  let steps = 0;
  const step = () => (s.update(STEP), steps++);
  while (steps < maxSteps && !s.flow.is('card', 'finished', 'runOver')) {
    if (s.flow.is('flyover', 'walk', 'roam', 'replay')) s.pressSwing();
    if (s.state === 'address' && s.meter.state === 'idle') {
      const target = Math.max(0.035, s.putt ? s.putt.pin : Math.min(1, (s.distToPin() / s.club.carry) * 0.97));
      s.pressSwing();
      while (s.meter.state === 'power' && s.meter.power < target) step();
      s.releaseSwing();
      while (s.meter.state === 'accuracy' && s.meter.marker < -0.01) step();
      if (s.meter.state === 'accuracy') s.pressSwing();
    }
    step();
  }
}
/** After the loading card the world is "built" (no views in Node). */
function load(s: Session): void {
  if (s.state === 'loading') s.worldReady();
}

describe('a run in the session', () => {
  it('tee off starts a run; hole 1 scored into the bank; the draft after the card; a pick and on to hole 2', () => {
    const s = arcadeSession(4);
    s.start();
    expect(s.run).toMatchObject({ seed: 4, holeNumber: 1, bank: RUN.bank });
    expect(s.holes).toHaveLength(9);
    // the run's hole 1 is generated: built behind the loading card (the title showed the course's)
    expect(s.state).toBe('loading');
    expect(s.hole).toEqual(generatedHoleForRun(4, 1));
    load(s);
    expect(s.state).toBe('flyover');
    expect(s.runSnapshot()).toMatchObject({ stats: { carry: 1 } });
    const par = s.hole.par;
    playHole(s);
    expect(s.state).toBe('card');
    const strokes = s.scores[0]!;
    expect(s.run!.history[0]).toMatchObject({ hole: 1, par, strokes });
    expect(s.run!.bank).toBe(Math.max(0, RUN.bank - (strokes - par)));
    // every swing wore its club
    expect(s.run!.bag.some(c => c.durability < 100)).toBe(true);
    s.start();
    expect(s.state).toBe('draft');
    expect(s.run!.offers).toHaveLength(3);
    s.menuAction('aimRight');
    expect(s.menuIndex).toBe(1);
    s.menuAction('confirm');
    expect(s.state).toBe('loading');
    expect(s.run!.holeNumber).toBe(2);
    load(s);
    expect(s.state).toBe('flyover');
    expect(s.hole.number).toBe(2);
  }, 30_000);

  it('the same seed and inputs give the same run; the snapshot is plain data', () => {
    const play = () => {
      const s = arcadeSession(21);
      s.start();
      load(s);
      playHole(s);
      s.start();
      s.menuAction('swing');
      load(s);
      return JSON.stringify(s.runSnapshot());
    };
    const a = play();
    expect(play()).toBe(a);
    expect(JSON.parse(a)).toMatchObject({ seed: 21, holeNumber: 2 });
  }, 30_000);

  it('the bank at 0 ends the run at the card: run over, then a new run', () => {
    const s = arcadeSession(6);
    s.start();
    load(s);
    s.run!.bank = 1;
    playHole(s);
    if (s.run!.status === 'playing') s.run!.status = 'over'; // a par or better on hole 1 still pays out
    s.start();
    expect(s.state).toBe('runOver');
    s.menuAction('confirm');
    expect(s.state).toBe('loading');
    expect(s.run).toMatchObject({ holeNumber: 1, bank: RUN.bank, history: [] });
    expect(s.run!.seed).not.toBe(6);
  }, 30_000);

  it('hole 3 done: the draft, then the pro shop, then hole 4', () => {
    const s = arcadeSession(10);
    s.start();
    load(s);
    for (let h = 1; h <= 3; h++) {
      s.run!.bank = 30;
      playHole(s);
      s.start();
      expect(s.state).toBe('draft');
      s.menuChoose(0);
      if (h < 3) load(s);
    }
    expect(s.state).toBe('shop');
    expect(s.run!.unlocksEarned).toEqual(['act1']);
    s.menuAction('skip');
    expect(s.state).toBe('loading');
    expect(s.run).toMatchObject({ holeNumber: 4, act: 1, holeInAct: 0 });
  }, 30_000);

  it('Casual and Real are untouched: no run, the engine clubs', () => {
    const s = new Session({ difficulty: 'casual' });
    s.worldReady();
    s.start();
    expect(s.run).toBeNull();
    expect(s.runSnapshot()).toBeNull();
    expect(s.holes).toHaveLength(3);
    // hole 1 plays about 151 m (167 m, 16 m downhill): the engine's 5 iron
    expect(s.club.name).toBe('5 Iron');
    expect(s.club.carry).toBe(160);
  });
});

// ---- the run's holes through the hazard runtime ------------------------------------------------
describe('a run hole plays its generated hazards and silly green', () => {
  it('a Badlands boss hole: its barrels, roads and trampolines live in the session, its green moving; Lucky Charm doubles their strength', () => {
    // a seed whose hole 9 has a road, barrels and a moving green
    let seed = 1;
    const wanted = (h: ReturnType<typeof generatedHoleForRun>) =>
      ['barrel', 'car_road'].every(t => h.entities?.some(e => e.type === t)) && !!h.greenModifier && h.greenModifier !== 'ice';
    while (!wanted(generatedHoleForRun(seed, 9))) seed++;
    const s = arcadeSession(seed);
    s.setArcade({ firstHole: 9 });
    s.start();
    load(s);
    expect(s.hole.style).toBe('badlands');
    expect(s.runSnapshot()).toMatchObject({ holeNumber: 9, boss: true, holeStyle: 'badlands' });
    const live = s.hazards!.entities.live.map(l => l.def.type);
    for (const t of ['barrel', 'car_road']) expect(live).toContain(t);
    // pickups and enemy spawns are placed but inert until their branches
    expect(s.hazards!.entities.ignored.every(t => t === 'pickup' || t === 'enemy_spawn')).toBe(true);
    expect(s.hazards!.timedGreen).toBe(true);
    const snap = () => JSON.stringify(s.hazards!.snapshot().entities.filter(e => e.type === 'car_road'));
    const before = snap(),
      t0 = s.hazards!.t;
    for (let i = 0; i < 60; i++) s.update(1 / 60);
    expect(s.hazards!.t).toBeGreaterThan(t0);
    expect(snap()).not.toBe(before);
    // a blast's wear (ctx.wear) is the run's wear(club, 'explosion') on the club in hand
    while (s.state !== 'address') s.update(1 / 60), s.flow.is('flyover') && s.pressSwing();
    const slot = s.slot,
      d0 = s.run!.bag[slot].durability;
    s.hazards!.entities.ctx.wear!('explosion');
    expect(s.run!.bag[slot].durability).toBe(d0 - CONFIG['arcade.items'].wear.explosion);
    // the cursed factor: the same hole with Lucky Charm, each barrel's strength x2
    const strength = (x: Session) => x.hazards!.entities.live.filter(l => l.def.type === 'barrel').map(l => l.def.params?.strength as number);
    const c = arcadeSession(seed);
    c.setArcade({ firstHole: 9 });
    c.start();
    c.run!.upgrades.push('lucky-charm');
    load(c);
    expect(strength(s).every(v => v === undefined)).toBe(true);
    expect(strength(c)).toEqual(strength(s).map(() => CONFIG.arcade.hazards.barrel.strength * 2));
  });
});
