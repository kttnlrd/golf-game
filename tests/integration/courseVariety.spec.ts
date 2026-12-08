// Course variety (course/variety): the three redesigned holes and generated holes of each act
// with hills, doglegs, rocks and big trees, in the game. Each loads, tees off and draws without
// errors; the tee view and the flyover go to production/qa/evidence/course-variety/ for a look.
// A manual, seeded run through the hook; grass on, as a player sees it.
import { expect, test, type Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { press, state, step, stepUntil } from './helpers/hook';

const OUT = 'production/qa/evidence/course-variety';

async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(pathToFileURL(resolve('dist-single/index.html')).href + `?manual=1&seed=1&${query}`);
  await page.waitForFunction(() => typeof window.game?.step === 'function', null, { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  return errors;
}

/** Tees off, shooting the flyover's start and middle and the view from the tee. */
async function shoot(page: Page, name: string, flyAt = [20, 160]): Promise<void> {
  await press(page, 'Enter');
  await stepUntil(page, ['flyover']);
  let at = 0;
  for (const k of flyAt) {
    await step(page, k - at);
    at = k;
    await page.screenshot({ path: `${OUT}/${name}-flyover-${k}.png` });
  }
  await press(page, 'Space');
  await stepUntil(page, ['address']);
  await step(page, 30);
  await page.screenshot({ path: `${OUT}/${name}-tee.png` });
}

for (const hole of [1, 2, 3])
  test(`@shots fixed hole ${hole} loads, tees off and shows its shape`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = await open(page, `hole=${hole}`);
    await shoot(page, `fixed-hole${hole}`);
    const s = await state(page);
    expect(s.hole).toBe(hole);
    expect(errors).toEqual([]);
  });

const SEED = Number(process.env.ARCADE_GEN) || 20261209;
for (const [hole, name] of [
  [1, 'meadow'],
  [2, 'meadow'],
  [5, 'links'],
  [6, 'links-boss'],
  [7, 'badlands'],
  [8, 'badlands'],
] as [number, string][])
  test(`@shots generated hole ${hole} (${name}) loads and shows hills, doglegs, rocks and big trees`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = await open(page, `mode=arcade&gen=${SEED}&hole=${hole}`);
    await shoot(page, `gen-${SEED}-hole${hole}-${name}`, [20, 140]);
    expect((await state(page)).hole).toBe(hole);
    expect(errors).toEqual([]);
  });

// Arcade's first look: on the run's hole 1 a plover circles by where the drive lands. The tee
// view (its marker), then the bot's drive and the walk to the ball, shot where the ball or the
// golfer passes closest to the plover (found on a first pass; the run is seeded, so a second pass stops there).
function walkPast(stopAt: number): { n: number; nearest: number; at: number } {
  type B = { kind: string; x: number; z: number; defeated: boolean };
  type S = { state: string; meter: { phase: string; power: number; marker: number }; ball: { toPin: number; x: number; y: number; z: number } | null; golfer: { x: number; z: number }; roam: { auto: boolean; knocked: boolean } | null; entities: { type: string; bodies?: B[] }[] };
  const g = window.game!,
    st = () => g.state() as S,
    one = () => g.step(1, false);
  let shots = 0,
    nearest = Infinity,
    at = 0,
    n = 0;
  for (; n < 6000 && n !== stopAt; n++) {
    const s = st(),
      p = s.entities.flatMap(e => e.bodies ?? []).find(b => b.kind === 'plover' && !b.defeated);
    // (the ball high in flight, the chase camera behind it; then the golfer on the walk)
    const by = s.state === 'roam' ? s.golfer : s.ball && s.state === 'flight' && s.ball.y > 8 ? s.ball : null;
    if (shots && p && by) {
      const d = Math.hypot(p.x - by.x, p.z - by.z);
      if (d < nearest) ((nearest = d), (at = n));
    }
    if (s.state === 'address' && s.meter.phase === 'idle' && s.ball) {
      if (shots) break;
      shots++;
      g.hold('Space', true);
      while (st().meter.power < 0.85 && st().meter.phase === 'power') one();
      g.hold('Space', false);
      one();
      while (st().meter.phase === 'accuracy' && st().meter.marker < -0.02) one();
      if (st().meter.phase === 'accuracy') g.press('Space');
    } else if (s.state === 'roam' && s.roam && !s.roam.auto && !s.roam.knocked) g.press('KeyT');
    one();
  }
  g.step(0);
  return { n, nearest, at };
}

test('@shots Arcade hole 1: the plover by the landing zone is seen from the tee and on the walk', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await open(page, `mode=arcade&gen=${SEED}&hole=1`);
  await press(page, 'Enter');
  await stepUntil(page, ['address']);
  await step(page, 30);
  await page.screenshot({ path: `${OUT}/arcade-hole1-tee-plover.png` });
  const first = await page.evaluate(walkPast, -1);
  expect(first.nearest, JSON.stringify(first)).toBeLessThan(80);
  errors.push(...(await open(page, `mode=arcade&gen=${SEED}&hole=1`)));
  await press(page, 'Enter');
  await stepUntil(page, ['address']);
  await step(page, 30);
  const again = await page.evaluate(walkPast, first.at);
  expect(again.n).toBe(first.at);
  await page.screenshot({ path: `${OUT}/arcade-hole1-plover-close.png` });
  expect(errors).toEqual([]);
});
