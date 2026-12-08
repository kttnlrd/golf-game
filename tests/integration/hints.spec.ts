// Hints by context (course item 8): the keyboard line on a Casual putt has no accuracy tap
// (a Real putt keeps it), the flyover line says how to skip, and a touch screen
// (pointer: coarse) sees no keyboard hints at all.
// ?putt=0.4 starts on the green; grass off (?grass=off): software WebGL draws faster.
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

for (const [difficulty, accuracy] of [
  ['casual', false],
  ['real', true],
] as const) {
  test(`a ${difficulty} putt's key line ${accuracy ? 'keeps' : 'has no'} accuracy tap`, async ({ page }) => {
    test.setTimeout(180_000);
    const errors = await open(page, 'putt=0.4');
    await page.locator(`#diff-${difficulty}`).click();
    await expect(page.locator('#title-keys')).toContainText(accuracy ? 'putts: tap for accuracy' : 'putts: hold and release');
    await page.locator('#play').click();
    const keys = page.locator('#keys');
    await expect(page.locator('body')).toHaveAttribute('data-state', /flyover|address/, { timeout: 60_000 });
    if ((await page.locator('body').getAttribute('data-state')) === 'flyover') {
      await expect(keys).toContainText('Space to skip the flyover');
      await page.keyboard.press('Space');
    }
    await expect(page.locator('body')).toHaveAttribute('data-state', 'address', { timeout: 60_000 });
    await expect(keys).toContainText('V putt view');
    if (accuracy) await expect(keys).toContainText('tap Space for accuracy');
    else {
      await expect(keys).toContainText('Hold Space and release to putt');
      await expect(keys).not.toContainText('accuracy');
    }
    expect(errors).toEqual([]);
  });
}

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1280, height: 720 } });
  test('no keyboard hints: title, top line, scorecard and replay tag', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = await open(page, '');
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    const display = (sel: string) => page.evaluate(s => getComputedStyle(document.querySelector(s)!).display, sel);
    expect(await display('#title-keys')).toBe('none');
    expect(await display('#keys')).toBe('none');
    expect(await display('#sc-keys')).toBe('none');
    expect(await display('#replay-tag .kbd-only')).toBe('none');
    expect(await display('#replay-tag .touch-only')).not.toBe('none');
    expect(errors).toEqual([]);
  });
});

test('with a mouse and keyboard the keyboard hints show and the touch text does not', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await open(page, '');
  const display = (sel: string) => page.evaluate(s => getComputedStyle(document.querySelector(s)!).display, sel);
  await expect(page.locator('#title-keys')).toBeVisible();
  expect(await display('#sc-keys')).not.toBe('none');
  expect(await display('#replay-tag .touch-only')).toBe('none');
  expect(errors).toEqual([]);
});
