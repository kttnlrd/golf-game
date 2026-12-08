// Putting (tag putting/golf-1): on the green (?putt=<m> starts the round there) a Casual putt
// is one press: hold for strength, release and the ball is away, no accuracy tap; the meter
// shows one step, a power bar with the hole mark and the strength in metres.
// Grass off (?grass=off): software WebGL draws faster without it.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openManual, step, teeOff } from './helpers/hook';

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

/** Tee off with Enter, skip the flyover with Space: at address on the green. */
async function toAddress(page: Page): Promise<void> {
  await page.keyboard.press('Enter');
  await expect(page.locator('#title')).toBeHidden({ timeout: 30_000 });
  await page.keyboard.press('Space');
  // the flyover is over (a press before then only skips it)
  await expect(page.locator('body')).toHaveAttribute('data-state', 'address', { timeout: 30_000 });
  await expect(page.locator('#p-dist')).toHaveText(/hole \d+\.\d m/, { timeout: 30_000 });
}

test('one-press putt: hold, release, the ball is away with no accuracy tap', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await open(page, 'putt=4');
  await toAddress(page);
  await expect(page.locator('#club-name')).toHaveText('Putter');
  const card = page.locator('#swing-card');
  await expect(card).toHaveClass(/\bputt\b/);
  await expect(card).toHaveClass(/\bone\b/);
  // one step shown, the power bar with the hole mark, no accuracy strip
  await expect(page.locator('#steps li').nth(1)).toBeHidden();
  await expect(page.locator('#pbar')).toBeVisible();
  await expect(page.locator('#pin-mark')).toBeVisible();
  await expect(page.locator('#strip')).toBeHidden();
  await expect(page.locator('#p-unit')).toHaveText('m putt');
  await page.keyboard.down('Space');
  await expect(page.locator('#swing-label')).toHaveText('Release', { timeout: 30_000 });
  await expect.poll(async () => parseFloat((await page.locator('#p-value').textContent()) ?? '0'), { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  await page.keyboard.up('Space');
  // straight to the stroke: never the Tap step
  await expect
    .poll(
      async () =>
        /done/.test((await card.getAttribute('class')) ?? '') ||
        (await page.locator('#h-stroke').textContent()) === '2' ||
        !(await page.locator('#scorecard').isHidden()),
      { timeout: 30_000 },
    )
    .toBe(true);
  expect(await page.locator('#swing-label').textContent()).not.toBe('Tap');
  expect(errors).toEqual([]);
});

test('V and the view button toggle the top-down putting view', async ({ page }) => {
  test.setTimeout(120_000);
  // a manual run (src/hook.ts): the camera is stepped 1.5 s into each view, not waited for
  const errors = await openManual(page, 'putt=6');
  await teeOff(page);
  await expect(page.locator('#p-dist')).toHaveText(/hole \d+\.\d m/);
  const btn = page.locator('#view-btn');
  await expect(btn).toBeVisible();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  const box = await btn.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await step(page, 90);
  const behind = await page.locator('#game').screenshot();
  await page.keyboard.press('KeyV');
  await step(page, 1);
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#view-text')).toHaveText('Behind');
  await step(page, 90);
  const top = await page.locator('#game').screenshot();
  expect(top.equals(behind)).toBe(false);
  // the button goes back to behind the ball
  await btn.click();
  await step(page, 1);
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#view-text')).toHaveText('Top view');
  // off the green there is no view button
  expect(errors).toEqual([]);
});

test('no view button on the tee', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await open(page, '');
  await page.keyboard.press('Enter');
  await expect(page.locator('#title')).toBeHidden({ timeout: 30_000 });
  await page.keyboard.press('Space');
  await expect(page.locator('#p-dist')).toHaveText(/\d+ m/, { timeout: 30_000 });
  await expect(page.locator('#view-btn')).toBeHidden();
  await page.keyboard.press('KeyV');
  await expect(page.locator('#view-btn')).toBeHidden();
  expect(errors).toEqual([]);
});

test('difficulty: Real is chosen on the title, kept on reload, and its putts have the accuracy tap', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await open(page, 'putt=4');
  await expect(page.locator('#diff-casual')).toHaveAttribute('aria-pressed', 'true');
  for (const id of ['#diff-casual', '#diff-real']) {
    const b = await page.locator(id).boundingBox();
    expect(b!.width).toBeGreaterThanOrEqual(44);
    expect(b!.height).toBeGreaterThanOrEqual(44);
  }
  await page.locator('#diff-real').click();
  await expect(page.locator('#diff-real')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('golf.difficulty'))).toBe('real');
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 60_000 });
  await expect(page.locator('#diff-real')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#diff-note')).toHaveText(/no gimmes/);
  await toAddress(page);
  // Real: the 20 m putter (pin mark at 4 / 20 of 100 %), two steps, the accuracy tap
  await expect(page.locator('#swing-card')).not.toHaveClass(/\bone\b/);
  await expect(page.locator('#steps li').nth(1)).toBeVisible();
  await page.keyboard.down('Space');
  await expect.poll(async () => parseFloat((await page.locator('#p-value').textContent()) ?? '0'), { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  await page.keyboard.up('Space');
  await expect(page.locator('#swing-label')).toHaveText('Tap', { timeout: 30_000 });
  await expect(page.locator('#strip')).toBeVisible();
  await page.keyboard.press('Space');
  expect(errors).toEqual([]);
});
