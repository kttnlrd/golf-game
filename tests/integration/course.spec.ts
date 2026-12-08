// The three holes (tag course/golf-1): ?hole=<n> starts the round at hole n; after a hole the
// card's button (or Enter) builds the next hole behind its loading card and tees off there.
// ?putt=<m> starts every hole on the green that far from the pin, so a short putt holes out.
// A manual run (src/hook.ts): the checks step the game, so no wait is on the clock.
import { expect, test, type Page } from '@playwright/test';
import { holeOut as dropIt, openManual, stepUntil, teeOff } from './helpers/hook';

/** At address on the green a short way from the pin: short putts, then on to the card. */
async function holeOut(page: Page): Promise<void> {
  await dropIt(page);
  await stepUntil(page, ['replay']);
  await page.keyboard.press('Space'); // skip the replay
  await expect(page.locator('#scorecard')).toBeVisible();
}

/** After Next hole or Play again: the hole is built (at the next step), then its flyover. */
async function nextTee(page: Page, hole: number): Promise<void> {
  await stepUntil(page, ['flyover']);
  await expect(page.locator('body')).toHaveAttribute('data-hole', String(hole));
  await page.keyboard.press('Space');
  await stepUntil(page, ['address']);
}

test('?hole=2 starts on hole 2 of 3', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openManual(page, 'hole=2');
  await teeOff(page);
  await expect(page.locator('#h-hole')).toHaveText('2');
  await expect(page.locator('#h-of')).toHaveText('of 3');
  await expect(page.locator('#h-par')).toHaveText('4');
  expect(errors).toEqual([]);
});

test('the running card after each hole, Next hole (button or Enter), the final card and Play again', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await openManual(page, 'putt=0.4');
  await teeOff(page);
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
  await expect(page.locator('body')).toHaveAttribute('data-state', 'loading');
  await nextTee(page, 2);
  await expect(page.locator('#h-hole')).toHaveText('2');
  await expect(page.locator('#h-par')).toHaveText('4');
  await holeOut(page);
  await expect(page.locator('#sc-title')).toHaveText(/hole 2 of 3/i);
  await expect(page.locator('#sc-total')).toHaveText(/after 2 holes/);
  // Enter: hole 3
  await page.keyboard.press('Enter');
  await nextTee(page, 3);
  await holeOut(page);
  // the final card
  await expect(page.locator('body')).toHaveAttribute('data-state', 'finished');
  await expect(page.locator('#sc-title')).toHaveText('Final card');
  const s3 = (await page.locator('#sc-scores td').allTextContents()).map(Number);
  expect(s3[3]).toBe(s3[0] + s3[1] + s3[2]);
  await expect(page.locator('#sc-total')).toHaveText(/Round: \d+ strokes/);
  await expect(page.locator('#replay')).toHaveText('Play again');
  // Play again: hole 1, a fresh card
  await page.keyboard.press('Space');
  await nextTee(page, 1);
  await holeOut(page);
  const again = await page.locator('#sc-scores td').allTextContents();
  expect(again.slice(1, 3)).toEqual(['–', '–']);
  expect(errors).toEqual([]);
});
