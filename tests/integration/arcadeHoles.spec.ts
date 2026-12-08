// Arcade's generated holes in the game (?mode=arcade&gen=<seed>&hole=<n>): a hole of each act
// loads, tees off and draws without errors; tee shots (and the flyover's opening view) go to
// production/qa/evidence/arcade-holes/ for a look. A manual, seeded run through the hook;
// grass on, so the act's colours show as a player sees them.
import { expect, test } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { press, state, step, stepUntil } from './helpers/hook';

const SEED = Number(process.env.ARCADE_GEN) || 20261208;
const OUT = 'production/qa/evidence/arcade-holes';
const HOLES: [number, string][] = [
  [1, 'meadow'],
  [3, 'meadow-boss'],
  [5, 'links'],
  [8, 'badlands'],
  [9, 'badlands-boss'],
];

for (const [hole, name] of HOLES)
  test(`@arcade generated hole ${hole} (${name}) loads and tees off`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(pathToFileURL(resolve('dist-single/index.html')).href + `?manual=1&seed=1&mode=arcade&gen=${SEED}&hole=${hole}`);
    await page.waitForFunction(() => typeof window.game?.step === 'function', null, { timeout: 60_000 });
    await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
    await press(page, 'Enter');
    await stepUntil(page, ['flyover']);
    await step(page, 20);
    await page.screenshot({ path: `${OUT}/${SEED}-hole${hole}-${name}-flyover.png` });
    await press(page, 'Space');
    await stepUntil(page, ['address']);
    await step(page, 30);
    const s = await state(page);
    expect(s.hole).toBe(hole);
    await expect(page.locator('#h-hole')).toHaveText(String(hole));
    await expect(page.locator('#h-of')).toHaveText('of 9');
    await page.screenshot({ path: `${OUT}/${SEED}-hole${hole}-${name}-tee.png` });
    expect(errors).toEqual([]);
  });
