// The replay (course item 7): after the ball drops the holing shot plays again from the side
// (data-state "replay", the HUD hidden, the Replay tag shown), then the scorecard. Space,
// Enter or a tap skips it; the card's Replay button plays it again.
// ?putt=0.4 starts on the green 0.4 m from the pin, so a short putt holes out. A manual run
// (src/hook.ts): the checks step the game, no waiting on the clock, and press keys and click
// through window.game, so the same under any load.
import { expect, test } from '@playwright/test';
import { click, holeOut, openManual, press, step, stepUntil, teeOff } from './helpers/hook';

test('after holing out the shot replays by itself, then the card; Replay plays it again and Space skips @hook', async ({ page }) => {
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
  await click(page, '#sc-watch');
  await expect(body).toHaveAttribute('data-state', 'replay');
  await expect(card).toBeHidden();
  await step(page, 10);
  await expect(body).toHaveAttribute('data-state', 'replay');
  await press(page, 'Space');
  await expect(body).toHaveAttribute('data-state', 'card');
  await expect(card).toBeVisible();
  await expect(page.locator('#sc-title')).toHaveText(/hole 1 of 3/);
  expect(errors).toEqual([]);
});

test('Enter skips the replay @hook', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openManual(page, 'putt=0.4');
  await teeOff(page);
  await holeOut(page);
  await stepUntil(page, ['replay']);
  await press(page, 'Enter');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'card');
  // the Enter that skipped did not also press Next hole
  await step(page, 5);
  await expect(page.locator('#scorecard')).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-hole', '1');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'card');
  expect(errors).toEqual([]);
});
