// A whole round through the hook (engine 2): a fresh page, ?manual=1&seed=N, Casual, the test
// golfer (helpers/play.ts) plays holes 1, 2 and 3 to the final card, recording state() after
// every step. The same seed twice, each in its own browser context (no save data, bindings or
// difficulty carried over), must give identical state() sequences over the whole round, with
// the merged branches' code in play: the flagstick and bunker lips, the rules, the action
// layer (every key through it), the mixer's seeded variety, the autosave on the flow and the
// quality tiers (not adapted in a manual run).
import { createHash } from 'node:crypto';
import { expect, test, type Browser } from '@playwright/test';
import { buildUrl } from './helpers/hook';
import { playHole, type Played } from './helpers/play';

interface Round {
  trace: unknown[];
  flow: string[];
  scores: (number | null)[];
  save: unknown;
  steps: number;
}

async function playRound(browser: Browser, seed: number): Promise<Round> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } }),
    page = await context.newPage(),
    errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(buildUrl(`manual=1&seed=${seed}`));
  await page.waitForFunction(() => typeof window.game?.step === 'function', null, { timeout: 60_000 });
  await page.evaluate(() => {
    window.game!.click('diff-casual');
    window.game!.click('text=Tee off');
  });
  const trace: unknown[] = [],
    flow: string[] = [];
  let steps = 0;
  for (let hole = 1; hole <= 3; hole++) {
    const run: Played = await page.evaluate(playHole, { trace: true });
    trace.push(...run.trace);
    flow.push(...run.flow);
    steps += run.steps;
    const end = run.end as { state: string };
    expect(end.state, `hole ${hole}`).toBe(hole < 3 ? 'card' : 'finished');
    if (hole < 3) {
      // Next hole (Enter through the action layer), then on to the next tee (a manual run
      // builds the hole within the step, so loading is never seen between steps)
      const next = await page.evaluate(() => {
        const g = window.game!,
          out: unknown[] = [];
        g.press('Enter');
        out.push(g.state());
        for (let i = 0; i < 600 && (g.state() as { state: string }).state !== 'flyover'; i++) {
          g.step(1, false);
          out.push(g.state());
        }
        return out;
      });
      trace.push(...next);
      steps += next.length;
      for (const st of next as { state: string }[]) if (flow[flow.length - 1] !== st.state) flow.push(st.state);
    }
  }
  const last = trace[trace.length - 1] as { scores: (number | null)[] },
    save = await page.evaluate(() => {
      const d = window.__robust!.save();
      return { stats: d.stats, best: d.best.map(b => ({ ...b, date: 0 })), round: d.round && { ...d.round, savedAt: 0 } };
    });
  expect(errors).toEqual([]);
  await context.close();
  return { trace, flow, scores: last.scores, save, steps };
}

test('a full 3-hole Casual round, the same seed twice: identical state() at every step @hook', async ({ browser }) => {
  test.setTimeout(300_000);
  const seed = 5,
    t0 = Date.now(),
    a = await playRound(browser, seed),
    ms = Date.now() - t0,
    b = await playRound(browser, seed);
  expect(a.scores.every(s => typeof s === 'number')).toBe(true);
  for (const s of ['flyover', 'address', 'swing', 'downswing', 'flight', 'settle', 'holed', 'replay', 'card', 'finished']) expect(a.flow).toContain(s);
  expect(a.trace.length).toBeGreaterThan(3000);
  expect(b.trace.length).toBe(a.trace.length);
  expect(b.trace).toEqual(a.trace);
  expect(b.save).toEqual(a.save);
  // the autosave heard the round: three holes and the round recorded, the round in progress cleared
  expect(a.save).toMatchObject({ round: null, stats: { roundsPlayed: 1, holesPlayed: 3 } });
  const hash = (r: Round) => createHash('sha256').update(JSON.stringify(r.trace)).digest('hex').slice(0, 16);
  expect(hash(b)).toBe(hash(a));
  console.log(`round seed ${seed}: scores ${JSON.stringify(a.scores)}, ${a.steps} steps (${(a.steps / 60).toFixed(0)} s of play), ${a.trace.length} states, sha256 ${hash(a)} both runs, first run ${ms} ms`);
});
