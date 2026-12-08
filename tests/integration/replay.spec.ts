// The replay (course item 7): after the ball drops the holing shot plays again from the side
// (data-state "replay", the HUD hidden, the Replay tag shown), then the scorecard. Space,
// Enter or a tap skips it; the card's Replay button plays it again.
// ?putt=0.4 starts on the green 0.4 m from the pin, so a short putt holes out.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = pathToFileURL(resolve('dist-single/index.html')).href + '?grass=off&putt=0.4';

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(build);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 60_000 });
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-state', /flyover|address/, { timeout: 60_000 });
  if ((await page.locator('body').getAttribute('data-state')) === 'flyover') await page.keyboard.press('Space');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'address', { timeout: 60_000 });
  return errors;
}

/** Short putts until the ball drops and the replay starts. */
async function holeOut(page: Page): Promise<void> {
  for (let i = 0; i < 6 && (await page.locator('body').getAttribute('data-state')) === 'address'; i++) {
    await page.keyboard.down('Space');
    await page.waitForTimeout(300);
    await page.keyboard.up('Space');
    await expect(page.locator('body')).toHaveAttribute('data-state', /^(address|holed|replay|card)$/, { timeout: 60_000 });
    await expect(page.locator('body')).not.toHaveAttribute('data-state', /^(flight|settle)$/, { timeout: 60_000 });
  }
  await expect(page.locator('body')).toHaveAttribute('data-state', /^(holed|replay)$/);
}

test('after holing out the shot replays by itself, then the card; Replay plays it again and Space skips', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await open(page);
  await holeOut(page);
  const body = page.locator('body'),
    tag = page.locator('#replay-tag'),
    card = page.locator('#scorecard');
  await expect(body).toHaveAttribute('data-state', 'replay', { timeout: 30_000 });
  await expect(tag).toBeVisible();
  await expect(page.locator('#hud')).toBeHidden();
  await expect(card).toBeHidden();
  // it ends by itself
  await expect(body).toHaveAttribute('data-state', 'card', { timeout: 60_000 });
  await expect(tag).toBeHidden();
  await expect(card).toBeVisible();
  // the card's Replay button: again, and Space skips straight back to the card
  await page.locator('#sc-watch').click();
  await expect(body).toHaveAttribute('data-state', 'replay');
  await expect(card).toBeHidden();
  await page.keyboard.press('Space');
  await expect(body).toHaveAttribute('data-state', 'card');
  await expect(card).toBeVisible();
  await expect(page.locator('#sc-title')).toHaveText(/hole 1 of 3/);
  expect(errors).toEqual([]);
});

test('Enter skips the replay', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await open(page);
  await holeOut(page);
  await expect(page.locator('body')).toHaveAttribute('data-state', 'replay', { timeout: 30_000 });
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'card');
  // the Enter that skipped did not also press Next hole
  await expect(page.locator('#scorecard')).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-hole', '1');
  expect(errors).toEqual([]);
});
