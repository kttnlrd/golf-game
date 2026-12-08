// Playwright: the single-file build opened from disk, played as a person would (clicks and
// keys, real time); hook.spec.ts drives it through window.game instead.
// npm run smoke runs only the @boot test.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = pathToFileURL(resolve('dist-single/index.html')).href;

/** Opens the build and collects every page error and console error. */
async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(build);
  return errors;
}

test('boots to the title screen and tees off with no errors @boot', async ({ page }) => {
  // WebGL runs in software here, and the first frames compile every shader.
  test.setTimeout(120_000);
  const errors = await open(page);

  await expect(page.locator('#title')).toBeVisible();
  await expect(page.locator('#hud')).toBeHidden();
  const size = await page.locator('#game').boundingBox();
  expect(size && size.width > 0 && size.height > 0).toBe(true);

  await page.getByRole('button', { name: 'Tee off' }).click();
  await expect(page.locator('#title')).toBeHidden({ timeout: 60_000 });
  await expect(page.locator('#hud')).toBeVisible({ timeout: 60_000 });

  // a few more frames of play before checking for errors
  await page.waitForTimeout(2000);
  expect(errors).toEqual([]);
});
