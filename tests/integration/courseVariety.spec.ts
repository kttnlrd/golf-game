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
