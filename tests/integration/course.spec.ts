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
    await expect(page.locator('body')).toHaveAttribute('data-state', /^(address|card|finished)$/, { timeout: 60_000 });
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

test('the running card after each hole, Next hole (button or Enter), the final card and Play again', async ({ page }) => {
  test.setTimeout(400_000);
  const errors = await open(page, 'putt=0.4');
  await page.keyboard.press('Enter');
  // hole 1: the card shows all three holes, hole 1 played, the running total
  await holeOut(page);
  const card = page.locator('#scorecard');
  await expect(page.locator('#sc-title')).toHaveText(/hole 1 of 3/i);
  await expect(page.locator('#sc-holes th')).toHaveText(['Hole', '1', '2', '3', 'Total']);
  await expect(page.locator('#sc-pars td')).toHaveText(['3', '4', '5', '12']);
  const s1 = await page.locator('#sc-scores td').allTextContents();
  expect(s1[0]).toMatch(/^\d$/);
  expect(s1.slice(1, 3)).toEqual(['–', '–']);
  expect(s1[3]).toBe(s1[0]);
  await expect(page.locator('#sc-names td').first()).toHaveText(/Hole in one|Birdie|Par|Bogey|Eagle/);
  await expect(page.locator('#sc-total')).toHaveText(/Total \d after 1 hole/);
  await expect(page.locator('#replay')).toHaveText('Next hole');
  // the button: hole 2 is built and teed off
  await page.locator('#replay').click();
  await expect(card).toBeHidden();
  await expect(page.locator('body')).toHaveAttribute('data-hole', '2', { timeout: 60_000 });
  await expect(page.locator('#h-hole')).toHaveText('2');
  await expect(page.locator('#h-par')).toHaveText('4');
  await holeOut(page);
  await expect(page.locator('#sc-title')).toHaveText(/hole 2 of 3/i);
  await expect(page.locator('#sc-total')).toHaveText(/after 2 holes/);
  // Enter: hole 3
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-hole', '3', { timeout: 60_000 });
  await holeOut(page);
  // the final card
  await expect(page.locator('#sc-title')).toHaveText('Final card');
  const s3 = (await page.locator('#sc-scores td').allTextContents()).map(Number);
  expect(s3[3]).toBe(s3[0] + s3[1] + s3[2]);
  await expect(page.locator('#sc-total')).toHaveText(/Round: \d+ strokes/);
  await expect(page.locator('#replay')).toHaveText('Play again');
  // Play again: hole 1, a fresh card
  await page.keyboard.press('Space');
  await expect(page.locator('body')).toHaveAttribute('data-hole', '1', { timeout: 60_000 });
  await holeOut(page);
  const again = await page.locator('#sc-scores td').allTextContents();
  expect(again.slice(1, 3)).toEqual(['–', '–']);
  expect(errors).toEqual([]);
});
