// Walking between shots (tag course/golf-1): after the ball stops the golfer walks to it
// (body data-state "walk"), the camera behind him; it ends at the ball by itself within
// flow.walkMaxTime, or at once on Space, Enter or a tap. A manual run (src/hook.ts): the
// checks step the game 1/60 s a step, so the walk's length is counted, not timed, and every
// key goes through window.game (no browser input pipeline), so the same under any load.
import { expect, test, type Page } from '@playwright/test';
import { hold, openManual, press, state, step, stepUntil, teeOff } from './helpers/hook';

/** Tee off, skip the flyover, hit a full shot (hold to 60 %, release, tap): until the walk. */
async function hitFromTee(page: Page): Promise<void> {
  await teeOff(page);
  await hold(page, 'Space', true);
  await step(page, 1);
  // the meter is running (idle it reads 100 %)
  await expect(page.locator('#swing-label')).toHaveText('Release');
  await page.evaluate(() => {
    const g = window.game!;
    for (let i = 0; i < 300 && (g.state() as { meter: { power: number } }).meter.power < 0.6; i++) g.step(1, false);
    g.step(0);
  });
  expect(Number(await page.locator('#p-value').textContent())).toBeGreaterThanOrEqual(60);
  await hold(page, 'Space', false);
  await step(page, 1);
  await expect(page.locator('#swing-label')).toHaveText('Tap');
  await press(page, 'Space');
  await stepUntil(page, ['walk']);
}

test('after the ball stops the golfer walks to it, and arrives by himself @hook', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openManual(page, 'seed=4');
  await hitFromTee(page);
  await expect(page.locator('body')).toHaveAttribute('data-state', 'walk');
  // the swing panel says he is walking (it used to read "Hold to build power"); its button skips
  await expect(page.locator('#prompt')).toHaveText('Walking to the ball');
  await expect(page.locator('#swing-label')).toHaveText('Skip');
  const a = await page.locator('#game').screenshot();
  await step(page, 42);
  const b = await page.locator('#game').screenshot();
  expect(a.equals(b)).toBe(false); // the view moves with him
  // capped at flow.walkMaxTime (4 s): at most 240 steps more
  const steps = await stepUntil(page, ['address'], 600);
  expect(42 + steps).toBeLessThanOrEqual(241);
  await expect(page.locator('#h-stroke')).toHaveText('2');
  expect((await state(page)).stroke).toBe(2);
  expect(errors).toEqual([]);
});

for (const key of ['Space', 'Enter'])
  test(`${key} skips the walk @hook`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors = await openManual(page, 'seed=4');
    await hitFromTee(page);
    expect((await state(page)).state).toBe('walk');
    await press(page, key);
    await expect(page.locator('body')).toHaveAttribute('data-state', 'address');
    await step(page, 1);
    // the skip did not start a swing
    await expect(page.locator('#swing-label')).toHaveText('Hold');
    expect((await state(page)).meter.phase).toBe('idle');
    expect(errors).toEqual([]);
  });
