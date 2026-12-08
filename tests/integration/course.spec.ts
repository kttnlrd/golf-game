// The three holes (tag course/golf-1): ?hole=<n> starts the round at hole n; after a hole the
// card's button (or Enter) builds the next hole behind its loading card and tees off there.
// ?putt=<m> starts every hole on the green that far from the pin, so a short putt holes out.
// Grass off (?grass=off): software WebGL draws faster without it.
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

/** Skips the flyover (Space) and waits for the ball to be addressed. */
async function toAddress(page: Page): Promise<void> {
  await expect(page.locator('body')).toHaveAttribute('data-state', /flyover|address/, { timeout: 60_000 });
  if ((await page.locator('body').getAttribute('data-state')) === 'flyover') await page.keyboard.press('Space');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'address', { timeout: 60_000 });
  await expect(page.locator('#p-dist')).toHaveText(/\d/, { timeout: 30_000 });
}

/** On the green a short way from the pin: short putts until the card shows. */
async function holeOut(page: Page): Promise<void> {
  await toAddress(page);
  for (let i = 0; i < 6 && (await page.locator('#scorecard').isHidden()); i++) {
    await page.keyboard.down('Space');
    await page.waitForTimeout(300);
    await page.keyboard.up('Space');
    // the ball stops (the next putt) or drops (the card)
    await expect(page.locator('body')).toHaveAttribute('data-state', /^(address|card)$/, { timeout: 60_000 });
  }
  await expect(page.locator('#scorecard')).toBeVisible({ timeout: 30_000 });
}

test('?hole=2 starts on hole 2 of 3', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await open(page, 'hole=2');
  await page.keyboard.press('Enter');
  await toAddress(page);
  await expect(page.locator('#h-hole')).toHaveText('2');
  await expect(page.locator('#h-of')).toHaveText('of 3');
  await expect(page.locator('#h-par')).toHaveText('4');
  expect(errors).toEqual([]);
});

test('after a hole, Next hole builds and tees off on the next one', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = await open(page, 'putt=0.4');
  await page.keyboard.press('Enter');
  await holeOut(page);
  await expect(page.locator('#replay')).toHaveText('Next hole');
  await page.locator('#replay').click();
  await expect(page.locator('body')).toHaveAttribute('data-hole', '2', { timeout: 60_000 });
  await toAddress(page);
  await expect(page.locator('#h-hole')).toHaveText('2');
  await expect(page.locator('#h-par')).toHaveText('4');
  expect(errors).toEqual([]);
});
