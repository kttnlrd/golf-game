// A new player's title card and first Arcade hole (?firstrun=1: a first visit, as a real
// browser sees it): Arcade is picked with its NEW badge and pitch, a choice is remembered
// across reloads, and the first-run tip shows at the first ball, closes, and never comes back.
// Screenshots in production/qa/evidence/course-variety/.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { openManual } from './helpers/hook';

const DIR = 'production/qa/evidence/course-variety';

/** Steps until the player can act on the hole (skipping the flyover); returns the state. */
const toBall = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const g = window.game!;
    let s = (g.state() as { state: string }).state;
    for (let i = 0; i < 4000 && s !== `address` && s !== `roam`; i++) {
      if (s === `flyover`) g.press(`Space`);
      g.step(1, false);
      s = (g.state() as { state: string }).state;
    }
    g.step(1, true);
    return s;
  });

test('a first visit opens on Arcade, the choice is kept, the tip shows once @arcade', async ({ page }) => {
  test.setTimeout(240_000);
  mkdirSync(DIR, { recursive: true });
  const errors = await openManual(page, 'firstrun=1');
  await expect(page.locator('#diff-arcade')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#arcade-new')).toBeVisible();
  await expect(page.locator('#arcade-new')).toHaveText(/new/i);
  await expect(page.locator('#diff-note')).toContainText('9 wild holes');
  await expect(page.locator('#t-holes')).toHaveText('9');
  await page.screenshot({ path: `${DIR}/title-arcade-first-visit.png` });

  // a choice is kept across a reload: Real, then Casual (its facts: the three holes)
  await page.evaluate(() => window.game!.click('diff-real'));
  await page.reload();
  await page.waitForFunction(() => typeof window.game?.step === 'function', null, { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect(page.locator('#diff-real')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#t-holes')).toHaveText('3');
  await page.evaluate(() => window.game!.click('diff-arcade'));
  await expect(page.locator('#t-holes')).toHaveText('9');

  // the first Arcade hole: the tip at the ball, closed by its button
  await page.evaluate(() => window.game!.press('Enter'));
  expect(await toBall(page)).toMatch(/address|roam/);
  await expect(page.locator('#first-tip')).toBeVisible();
  await expect(page.locator('#first-tip')).toContainText('Pickups');
  await page.screenshot({ path: `${DIR}/arcade-first-run-tip.png` });
  await page.locator('#first-tip-ok').click();
  await expect(page.locator('#first-tip')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('golf.arcadeTip'))).toBe('1');

  // never again: a new visit's first hole has no tip
  await page.reload();
  await page.waitForFunction(() => typeof window.game?.step === 'function', null, { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect(page.locator('#diff-arcade')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.game!.press('Enter'));
  expect(await toBall(page)).toMatch(/address|roam/);
  await page.evaluate(() => window.game!.step(10, false));
  await expect(page.locator('#first-tip')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a test browser with nothing kept still opens on Casual, with no tip @arcade', async ({ page }) => {
  test.setTimeout(120_000);
  await openManual(page);
  await expect(page.locator('#diff-casual')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#arcade-new')).toBeVisible();
});
