// The replay (course item 7): after the ball drops the holing shot plays again from the side
// (data-state "replay", the HUD hidden, the Replay tag shown), then the scorecard. Space,
// Enter or a tap skips it; the card's Replay button plays it again.
// ?putt=0.4 starts on the green 0.4 m from the pin, so a short putt holes out. A manual run
// (src/hook.ts): the checks step the game, no waiting on the clock.
import { expect, test } from '@playwright/test';
import { holeOut, openManual, step, stepUntil, teeOff } from './helpers/hook';

test('after holing out the shot replays by itself, then the card; Replay plays it again and Space skips', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openManual(page, 'putt=0.4');
  await teeOff(page);
  await holeOut(page);
  const body = page.locator('body'),
    tag = page.locator('#replay-tag'),
    card = page.locator('#scorecard');
  // it starts by itself, flow.scorecardDelayMs after the ball drops
  const wait = await stepUntil(page, ['replay']);
  expect(wait).toBeGreaterThan(60);
  await expect(body).toHaveAttribute('data-state', 'replay');
  await expect(tag).toBeVisible();
  await expect(page.locator('#hud')).toBeHidden();
  await expect(card).toBeHidden();
  // it ends by itself
  await stepUntil(page, ['card'], 1200);
  await expect(tag).toBeHidden();
  await expect(card).toBeVisible();
  // the card's Replay button: again, and Space skips straight back to the card
  await page.locator('#sc-watch').click();
  await expect(body).toHaveAttribute('data-state', 'replay');
  await expect(card).toBeHidden();
  await step(page, 10);
  await expect(body).toHaveAttribute('data-state', 'replay');
  await page.keyboard.press('Space');
  await expect(body).toHaveAttribute('data-state', 'card');
  await expect(card).toBeVisible();
  await expect(page.locator('#sc-title')).toHaveText(/hole 1 of 3/);
  expect(errors).toEqual([]);
});

test('Enter skips the replay', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openManual(page, 'putt=0.4');
  await teeOff(page);
  await holeOut(page);
  await stepUntil(page, ['replay']);
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'card');
  // the Enter that skipped did not also press Next hole
  await step(page, 5);
  await expect(page.locator('#scorecard')).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-hole', '1');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'card');
  expect(errors).toEqual([]);
});
