// A whole Arcade run through the hook (arcade-1): a fresh page, ?manual=1&seed=N, Arcade on the
// title, the test golfer (helpers/play.ts's, in the page) plays all nine generated holes; the
// draft takes the second pick each time, the pro shop buys its first stall when it can and
// leaves. Every state() along the way (the run, the hazards, the silly greens) is folded into a
// hash in the page. The same seed twice, each in its own browser context, must give the same
// hash, steps, scores and run. The first run also saves the evidence shots (production/qa/
// evidence/arcade-1/): the title with Arcade and the daily run, a draft, the shop, the tee of a
// Links and a Badlands hole, a Badlands hole's hazards and a putt on a silly green.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { buildUrl } from './helpers/hook';

// (seed 6: one the simple test golfer wins on the hillier, dog-legged courses of course/variety;
// seed 3, the old default, now runs out of bank on hole 7)
const SEED = Number(process.env.ARCADE_RUN_SEED) || 6;
const OUT = 'production/qa/evidence/arcade-1';

interface Leg {
  /** Why it stopped: a menu, the run's end, a tee or a silly-green putt asked for. */
  stop: string;
  state: Record<string, unknown>;
}

/** In the page: plays on, hashing every state(), until a menu, the run's end, or (when asked)
 * address on a hole at a stroke, or the first putt on a moving silly green. */
function advance(opts: { at: { hole: number; stroke: number } | null; fly: number | null; sillyPutt: boolean; maxSteps: number }): Leg {
  type S = {
    state: string;
    hole: number;
    stroke: number;
    ball: { toPin: number; lie: string } | null;
    carry: number;
    meter: { phase: string; power: number; marker: number };
    putt: { range: number; pin: number } | null;
    greenModifier?: string | null;
  };
  const w = window as unknown as { __h?: { a: number; b: number; n: number } },
    g = window.game!;
  const h = (w.__h ??= { a: 0x811c9dc5, b: 0x01000193, n: 0 });
  const fold = (): S => {
    const s = g.state() as S,
      text = JSON.stringify(s);
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      h.a = Math.imul(h.a ^ c, 0x01000193) >>> 0;
      h.b = Math.imul(h.b ^ c, 0x5bd1e995) >>> 0;
    }
    h.n++;
    return s;
  };
  const step = () => (g.step(1, false), fold());
  let s = fold();
  for (let k = 0; k < opts.maxSteps; k++) {
    if ([`draft`, `shop`, `runOver`, `runWon`].includes(s.state)) return { stop: s.state, state: s as unknown as Record<string, unknown> };
    if (opts.at && s.state === `address` && s.hole === opts.at.hole && s.stroke === opts.at.stroke) return { stop: `at`, state: s as unknown as Record<string, unknown> };
    if (opts.fly !== null && s.state === `flyover` && s.hole === opts.fly) return { stop: `fly`, state: s as unknown as Record<string, unknown> };
    if (opts.sillyPutt && s.state === `address` && s.ball?.lie === `green` && s.greenModifier && s.greenModifier !== `ice`) return { stop: `silly`, state: s as unknown as Record<string, unknown> };
    if (s.state === `card` || s.state === `finished`) {
      g.press(`Enter`);
      s = fold();
      continue;
    }
    if (s.state === `flyover` || s.state === `walk` || s.state === `roam` || s.state === `replay`) {
      g.press(`Space`);
      s = step();
      continue;
    }
    if (s.state === `address` && s.meter.phase === `idle` && s.ball) {
      const target = Math.max(0.035, s.putt ? s.putt.pin : Math.min(1, (s.ball.toPin / s.carry) * 0.97));
      g.hold(`Space`, true);
      for (let i = 0; i < 600 && (g.state() as S).meter.power < target && (g.state() as S).meter.phase === `power`; i++) s = step();
      g.hold(`Space`, false);
      s = step();
      for (let i = 0; i < 600 && (g.state() as S).meter.phase === `accuracy`; i++) {
        if ((g.state() as S).meter.marker >= -0.01) {
          g.press(`Space`);
          break;
        }
        s = step();
      }
      s = step();
      continue;
    }
    s = step();
  }
  return { stop: `steps`, state: s as unknown as Record<string, unknown> };
}

interface RunResult {
  hash: string;
  steps: number;
  run: Record<string, unknown>;
  scores: unknown;
  stops: string[];
  errors: string[];
}

async function shot(page: Page, name: string, save: boolean): Promise<void> {
  // a draw of the state as it is (step(0) moves nothing); both runs do it, one keeps the file
  await page.evaluate(() => window.game!.step(0, true));
  if (save) await page.screenshot({ path: `${OUT}/${name}.png` });
}

async function playRun(browser: Browser, save: boolean): Promise<RunResult> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } }),
    page = await context.newPage(),
    errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(buildUrl(`manual=1&seed=${SEED}&day=2026-12-08`).replace('grass=off&', ''));
  await page.waitForFunction(() => typeof window.game?.step === 'function', null, { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 60_000 });
  await page.evaluate(() => window.game!.click('diff-arcade'));
  await expect(page.locator('#arcade-daily')).toBeVisible();
  await shot(page, '20261208-title-arcade', save);
  // the daily run on offer beside the random one: chosen, then back to the random run
  await page.evaluate(() => window.game!.click('arcade-daily'));
  await expect(page.locator('#arcade-seed')).toContainText('Daily 2026-12-08');
  await shot(page, '20261208-title-daily', save);
  await page.evaluate(() => window.game!.click('arcade-random'));
  await expect(page.locator('#arcade-seed')).toHaveText(`Seed ${SEED}`);
  await page.evaluate(() => window.game!.press('Enter'));

  const stops: string[] = [],
    took = new Set<string>(),
    // the shots asked for, the same in both runs (a stop folds one more state)
    wanted = [
      { name: 'tee-links', hole: 4, stroke: 1 },
      { name: 'tee-badlands', hole: 7, stroke: 1 },
    ];
  let drafts = 0,
    shops = 0;
  for (let leg = 0; leg < 80; leg++) {
    const at = wanted.find(w => !took.has(w.name)) ?? null;
    const r: Leg = await page.evaluate(advance, {
      at: at && { hole: at.hole, stroke: at.stroke },
      // the Badlands boss hole's hazards, seen from the flyover as it passes over them
      fly: took.has('fly') ? null : 9,
      sillyPutt: !took.has('silly'),
      maxSteps: 60000,
    });
    stops.push(`${r.stop}@${r.state.hole}`);
    const run = r.state.run as { holeNumber: number; act: number } | null;
    if (r.stop === 'at') {
      took.add(at!.name);
      await shot(page, `20261208-${at!.name}-hole${r.state.hole}`, save);
      continue;
    }
    if (r.stop === 'fly') {
      took.add('fly');
      // into the flyover (both runs alike; these steps are not in the hash), the barrels, road
      // and trampolines in view
      await page.evaluate(() => window.game!.step(150, false));
      await shot(page, `20261208-badlands-boss-hazards-hole${r.state.hole}`, save);
      continue;
    }
    if (r.stop === 'silly') {
      took.add('silly');
      await shot(page, `20261208-silly-green-${r.state.greenModifier}-hole${r.state.hole}`, save);
      continue;
    }
    if (r.stop === 'draft') {
      drafts++;
      if (drafts === 1) await shot(page, '20261208-draft', save);
      await page.evaluate(() => {
        window.game!.press('ArrowRight');
        window.game!.press('Space');
      });
      continue;
    }
    if (r.stop === 'shop') {
      shops++;
      if (shops === 1) await shot(page, '20261208-shop', save);
      // the first stall when the coins run to it, then out
      await page.evaluate(() => {
        const g = window.game!,
          run = (g.state() as { run: { coins: number; offers: { price: number; sold?: boolean }[] } }).run;
        if (run.offers[0] && !run.offers[0].sold && run.coins >= run.offers[0].price) g.press('Space');
        g.click('am-leave');
      });
      continue;
    }
    if (r.stop === 'runWon' || r.stop === 'runOver') {
      await shot(page, `20261208-run-end-${r.stop}`, save);
      const h = await page.evaluate(() => (window as unknown as { __h: { a: number; b: number; n: number } }).__h);
      await context.close();
      return { hash: `${h.a.toString(16)}${h.b.toString(16)}`, steps: h.n, run: run as unknown as Record<string, unknown>, scores: r.state.scores, stops, errors };
    }
    throw new Error(`run stalled: ${r.stop} in ${r.state.state} on hole ${run?.holeNumber}`);
  }
  throw new Error('too many legs');
}

test('Arcade: a whole seeded run (9 generated holes, drafts, shops, hazards), twice the same @arcade-run', async ({ browser }) => {
  test.setTimeout(1_200_000);
  const a = await playRun(browser, true),
    b = await playRun(browser, false);
  console.log(`arcade run seed ${SEED}: ${a.steps} states, hash ${a.hash}, scores ${JSON.stringify(a.scores)}, run ${JSON.stringify({ status: a.run.status, bank: a.run.bank, coins: a.run.coins, score: a.run.score })}`);
  console.log(`stops: ${a.stops.join(' ')}`);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
  expect(a.run.status).toBe('won');
  expect((a.run.history as unknown[]).length).toBe(9);
  expect(a.stops.filter(s => s.startsWith('draft'))).toHaveLength(8);
  expect(a.stops.filter(s => s.startsWith('shop'))).toHaveLength(2);
  expect(b.hash).toBe(a.hash);
  expect(b.steps).toBe(a.steps);
  expect(b.scores).toEqual(a.scores);
  expect(b.run).toEqual(a.run);
});
