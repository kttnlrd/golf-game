// Input (fixes 4 and 9): keyboard-only play from Tee off to a shot, one club per Up/Down press
// however long it is held, and touch aim that holds per finger and lets go on pointercancel.
// Grass off (?grass=off): these check input, and software WebGL draws faster without it.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = pathToFileURL(resolve('dist-single/index.html')).href + '?grass=off';

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(build);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 60_000 });
  return errors;
}

/** Tee off with Enter, then skip the flyover with Space: the player is at address. */
async function teeOffByKeyboard(page: Page): Promise<void> {
  await page.keyboard.press('Enter');
  await expect(page.locator('#title')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#hud')).toBeVisible();
  await page.keyboard.press('Space');
  // at address the carry of the previewed shot is shown (never during the flyover)
  await expect(page.locator('#p-dist')).toHaveText(/\d+ m/, { timeout: 30_000 });
}

const needle = (page: Page) => page.locator('#wind-needle').evaluate(el => (el as HTMLElement).style.transform);

test('keyboard only: Enter tees off, Space swings a shot', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await open(page);
  await teeOffByKeyboard(page);
  // hold Space for power, release, then tap Space for accuracy
  await page.keyboard.down('Space');
  await expect(page.locator('#swing-label')).toHaveText('Release', { timeout: 30_000 });
  // hold until the meter reads some power (game time, not wall time: a loaded machine draws
  // few frames, and a release with almost no power puts the meter back to Hold)
  await expect.poll(async () => Number(await page.locator('#p-value').textContent()), { timeout: 30_000 }).toBeGreaterThanOrEqual(30);
  await page.keyboard.up('Space');
  await expect(page.locator('#swing-label')).toHaveText('Tap', { timeout: 30_000 });
  await page.keyboard.press('Space');
  // the swing is done and the ball is away (on a slow machine the shot may already be over
  // by the next look, so a stroke count of 2 says the same)
  await expect
    .poll(
      async () =>
        /done/.test((await page.locator('#swing-card').getAttribute('class')) ?? '') ||
        (await page.locator('#h-stroke').textContent()) === '2',
      { timeout: 30_000 },
    )
    .toBe(true);
  expect(errors).toEqual([]);
});

test('Up and Down change one club a press, however long the key is held', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await open(page);
  await teeOffByKeyboard(page);
  const first = await page.locator('#club-name').textContent();
  await page.keyboard.down('ArrowDown');
  // held: the browser repeats keydown with repeat = true
  for (let i = 0; i < 5; i++) await page.keyboard.down('ArrowDown');
  await page.keyboard.up('ArrowDown');
  const second = await page.locator('#club-name').textContent();
  expect(second).not.toBe(first);
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#club-name')).toHaveText(first!, { timeout: 30_000 });
  expect(errors).toEqual([]);
});

test('touch aim: another finger lifting does not stop it; pointercancel does', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await open(page);
  await teeOffByKeyboard(page);
  const pointer = (target: string, type: string, pointerId: number) =>
    page.locator(target).evaluate(
      (el, [type, pointerId]) => el.dispatchEvent(new PointerEvent(type as string, { pointerId: pointerId as number, bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: pointerId === 1 })),
      [type, pointerId],
    );
  // finger 1 holds Aim left (the button is in the HUD on any screen, shown for touch)
  await page.locator('#touch').evaluate(el => ((el as HTMLElement).style.display = 'flex'));
  await pointer('#aim-left', 'pointerdown', 1);
  // finger 2 taps the club card and lifts
  await pointer('#club-name', 'pointerdown', 2);
  await pointer('#club-name', 'pointerup', 2);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, bubbles: true })));
  const a = await needle(page);
  await page.waitForTimeout(800);
  const b = await needle(page);
  expect(b).not.toBe(a); // still turning
  // the system cancels finger 1: the aim stops
  await pointer('#aim-left', 'pointercancel', 1);
  await page.waitForTimeout(500);
  const c = await needle(page);
  await page.waitForTimeout(800);
  expect(await needle(page)).toBe(c);
  expect(errors).toEqual([]);
});
