// The hook (window.game, src/hook.ts): with ?manual=1&seed=N the game moves only when a check
// steps it (1/60 s a step), every random draw comes from the seed, and state() is plain JSON.
// Without ?manual the loop runs on its own as it always has. Grass off: software WebGL.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { playHole, type Played } from './helpers/play';

const build = (query: string) => pathToFileURL(resolve('dist-single/index.html')).href + `?grass=off&${query}`;

/** Opens the build and waits for window.game; collects page and console errors. */
async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(build(query));
  await page.waitForFunction(() => typeof window.game?.step === 'function', null, { timeout: 60_000 });
  return errors;
}

test('manual: nothing moves until stepped; Tee off, a full swing, the ball flies @hook', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await open(page, 'manual=1&seed=7');
  const s0 = await page.evaluate(() => window.game!.state());
  expect(s0).toMatchObject({ scene: 'title', state: 'title', hole: 1, par: 3, stroke: 1, ready: true, time: 0 });
  // a second of real time: the clock is still at 0
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window.game!.state() as { time: number }).time)).toBe(0);
  const states = await page.evaluate(() => {
    const g = window.game!,
      st = () => g.state() as { state: string; meter: { phase: string; power: number } };
    const out: unknown[] = [];
    g.click('text=Tee off');
    g.step(1, false);
    out.push(st().state);
    g.press('Space'); // skips the flyover
    g.step(1, false);
    out.push(st().state);
    g.hold('Space', true);
    g.step(40, false);
    out.push(st().meter.phase);
    g.hold('Space', false);
    g.step(10, false);
    g.press('Space');
    out.push(st().meter.phase);
    g.step(30, false);
    out.push(st().state);
    // JSON.stringify(window.game.state) is the snapshot too (the one-shot driver reads it so)
    out.push(JSON.parse(JSON.stringify(g.state)).state);
    return out;
  });
  expect(states).toEqual(['flyover', 'address', 'power', 'done', 'flight', 'flight']);
  expect(errors).toEqual([]);
});

test('without ?manual the game runs by itself and window.game still reads it @hook', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await open(page, '');
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 60_000 });
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => (window.game!.state() as { state: string }).state), { timeout: 30_000 }).toMatch(/flyover|address/);
  const t0 = await page.evaluate(() => (window.game!.state() as { time: number }).time);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window.game!.state() as { time: number }).time)).toBeGreaterThan(t0);
  expect(errors).toEqual([]);
});

/** Opens a manual run, chooses the difficulty, tees off and plays hole 1 to the cup by the hook. */
async function playHoleOne(page: Page, query: string, difficulty: 'casual' | 'real', trace = false): Promise<Played> {
  await page.goto(build(`manual=1&${query}`));
  await page.waitForFunction(() => typeof window.game?.step === 'function', null, { timeout: 60_000 });
  await page.evaluate(d => {
    window.game!.click(`diff-${d}`);
    window.game!.click('text=Tee off');
  }, difficulty);
  return page.evaluate(playHole, { trace });
}

for (const [difficulty, seed] of [
  ['casual', 3],
  ['real', 3],
] as const)
  test(`${difficulty}: hole 1 played to the cup by the hook, seeded, in seconds @hook`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    const t0 = Date.now(),
      run = await playHoleOne(page, `seed=${seed}`, difficulty),
      ms = Date.now() - t0;
    const end = run.end as { state: string; stroke: number; par: number; scores: (number | null)[]; rules: string; ball: { phase: string } };
    // the cup, the card, the strokes counted on it
    expect(end.state).toBe('card');
    expect(end.rules).toBe(difficulty);
    expect(end.ball.phase).toBe('holed');
    expect(end.stroke).toBeGreaterThanOrEqual(2);
    expect(end.stroke).toBeLessThanOrEqual(end.par + 3);
    expect(end.scores).toEqual([end.stroke, null, null]);
    // the flow went through a whole hole: the flyover, swings, the walk, the cup, the replay
    for (const s of ['flyover', 'address', 'swing', 'downswing', 'settle', 'holed', 'replay', 'card']) expect(run.flow).toContain(s);
    // what the player sees agrees: the scorecard's hole 1 and total
    await page.evaluate(() => window.game!.step(0));
    await expect(page.locator('#scorecard')).toBeVisible();
    await expect(page.locator('#sc-scores td').first()).toHaveText(String(end.stroke));
    await expect(page.locator('#sc-total')).toHaveText(new RegExp(`Total ${end.stroke} after 1 hole`));
    // well over 10 s of play, in a few seconds (software WebGL, nothing drawn until the end)
    expect(run.steps).toBeGreaterThan(600);
    expect(ms).toBeLessThan(30_000);
    console.log(`${difficulty} seed ${seed}: ${end.stroke} strokes (par ${end.par}), ${run.steps} steps (${(run.steps / 60).toFixed(1)} s of play) in ${ms} ms`);
    expect(errors).toEqual([]);
  });

test('the same seed twice gives the same state() at every step; another seed does not @hook', async ({ page }) => {
  test.setTimeout(180_000);
  const a = await playHoleOne(page, 'seed=21&putt=8', 'casual', true),
    b = await playHoleOne(page, 'seed=21&putt=8', 'casual', true),
    c = await playHoleOne(page, 'seed=22&putt=8', 'casual', true);
  expect(a.trace.length).toBeGreaterThan(100);
  expect(b.trace).toEqual(a.trace);
  expect(JSON.stringify(c.trace)).not.toBe(JSON.stringify(a.trace));
});
