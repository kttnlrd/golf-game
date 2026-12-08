// Walking between shots (tag course/golf-1): after the ball stops the golfer walks to it
// (body data-state "walk"), the camera behind him; it ends at the ball by itself within
// flow.walkMaxTime, or at once on Space, Enter or a tap. Grass off: software WebGL is slow.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = (query: string) => pathToFileURL(resolve('dist-single/index.html')).href + `?grass=off&${query}`;

async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(build(query));
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 60_000 });
  return errors;
}

/** Tee off, skip the flyover, hit a full shot (hold to 60 %, release, tap). */
async function hitFromTee(page: Page): Promise<void> {
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'flyover', { timeout: 30_000 });
  await page.keyboard.press('Space');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'address', { timeout: 30_000 });
  await page.keyboard.down('Space');
  // the meter is running (idle it reads 100 %)
  await expect(page.locator('#swing-label')).toHaveText('Release', { timeout: 30_000 });
  await expect.poll(async () => Number(await page.locator('#p-value').textContent()), { timeout: 30_000 }).toBeGreaterThanOrEqual(60);
  await page.keyboard.up('Space');
  await expect(page.locator('#swing-label')).toHaveText('Tap', { timeout: 10_000 });
  await page.keyboard.press('Space');
}

test('after the ball stops the golfer walks to it, and arrives by himself', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await open(page, '');
  await hitFromTee(page);
  await expect(page.locator('body')).toHaveAttribute('data-state', 'walk', { timeout: 60_000 });
  // the swing panel says he is walking (it used to read "Hold to build power"); its button skips
  await expect(page.locator('#prompt')).toHaveText('Walking to the ball');
  await expect(page.locator('#swing-label')).toHaveText('Skip');
  const a = await page.locator('#game').screenshot();
  await page.waitForTimeout(700);
  const b = await page.locator('#game').screenshot();
  expect(a.equals(b)).toBe(false); // the view moves with him
  const started = Date.now();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'address', { timeout: 30_000 });
  // capped (flow.walkMaxTime 4 s), allowing for slow software frames
  expect(Date.now() - started).toBeLessThan(12_000);
  await expect(page.locator('#h-stroke')).toHaveText('2');
  expect(errors).toEqual([]);
});

for (const key of ['Space', 'Enter'])
  test(`${key} skips the walk`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = await open(page, '');
    await hitFromTee(page);
    await expect(page.locator('body')).toHaveAttribute('data-state', 'walk', { timeout: 60_000 });
    await page.keyboard.press(key);
    await expect(page.locator('body')).toHaveAttribute('data-state', 'address', { timeout: 2_000 });
    // the skip did not start a swing
    await expect(page.locator('#swing-label')).toHaveText('Hold');
    expect(errors).toEqual([]);
  });
