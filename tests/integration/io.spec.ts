// The input action layer, remapping, gamepad and version (io 1-3): swing rebound to J in the
// controls panel, the hints say J, and J swings a shot; a mocked gamepad (navigator.getGamepads
// injected before the page runs) tees off with Start, skips with A, aims with the stick and
// swings with A; the version is on the title card; the sound panel opens from the sound
// button; no console errors. Grass off (?grass=off): software WebGL draws faster without it.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = pathToFileURL(resolve('dist-single/index.html')).href + '?grass=off';

declare global {
  interface Window {
    __pad: { connected: boolean; mapping: string; id: string; index: number; timestamp: number; buttons: { pressed: boolean; value: number; touched: boolean }[]; axes: number[] };
  }
}

async function open(page: Page): Promise<{ errors: string[]; info: string[] }> {
  const errors: string[] = [],
    info: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
    else info.push(m.text());
  });
  await page.goto(build);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 60_000 });
  return { errors, info };
}

/** Hold the swing until the meter reads some power, release, then tap for accuracy. */
async function swing(page: Page, down: () => Promise<void>, up: () => Promise<void>): Promise<void> {
  await down();
  await expect(page.locator('#swing-label')).toHaveText('Release', { timeout: 30_000 });
  await expect.poll(async () => Number(await page.locator('#p-value').textContent()), { timeout: 30_000 }).toBeGreaterThanOrEqual(30);
  await up();
  await expect(page.locator('#swing-label')).toHaveText('Tap', { timeout: 30_000 });
  await down();
  await page.waitForTimeout(60);
  await up();
  await expect
    .poll(
      async () =>
        /done/.test((await page.locator('#swing-card').getAttribute('class')) ?? '') ||
        (await page.locator('#h-stroke').textContent()) === '2',
      { timeout: 30_000 },
    )
    .toBe(true);
}

test('rebind swing to J: the hints say J and J swings', async ({ page }) => {
  test.setTimeout(240_000);
  const { errors, info } = await open(page);
  // the version: on the title card and in the boot's console line
  await expect(page.locator('#version')).toHaveText(/^v0\.9\.\d+ · \S+ \d{4}-\d{2}-\d{2}$/);
  expect(info.some(t => /^Golf v0\.9\.\d+ \(build /.test(t))).toBe(true);

  await page.locator('#title-controls').click();
  await expect(page.locator('#controls-panel')).toBeVisible();
  const swingKey = page.locator('#controls-panel button.bind[data-action="swing"][data-device="key"]');
  await expect(swingKey).toHaveText('Space');
  await swingKey.click();
  await expect(swingKey).toHaveText('Press a key…');
  await page.keyboard.press('KeyJ');
  await expect(swingKey).toHaveText('J');
  // a conflict is marked on both rows, then cleared by binding it back
  const muteKey = page.locator('#controls-panel button.bind[data-action="mute"][data-device="key"]');
  await muteKey.click();
  await page.keyboard.press('KeyJ');
  await expect(page.locator('#controls-panel tr.conflict')).toHaveCount(2);
  await muteKey.click();
  await page.keyboard.press('KeyM');
  await expect(page.locator('#controls-panel tr.conflict')).toHaveCount(0);
  await page.locator('#controls-panel button.primary').click();
  await expect(page.locator('#controls-panel')).toBeHidden();
  await expect(page.locator('#title-keys')).toContainText('hold J power');
  // kept across a reload
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('golf.bindings') ?? '{}').swing.key)).toEqual(['KeyJ']);

  // Enter tees off, J skips the flyover and swings
  await page.keyboard.press('Enter');
  await expect(page.locator('#title')).toBeHidden({ timeout: 30_000 });
  await page.keyboard.press('KeyJ');
  await expect(page.locator('#p-dist')).toHaveText(/\d+ m/, { timeout: 30_000 });
  await expect(page.locator('#keys')).toContainText('Hold J to power');
  // Space no longer swings
  await page.keyboard.down('Space');
  await page.waitForTimeout(400);
  await expect(page.locator('#swing-label')).not.toHaveText('Release');
  await page.keyboard.up('Space');

  // the sound panel: a double click on the sound button opens it, mute unchanged
  const muted = await page.locator('#mute').getAttribute('class');
  await page.locator('#mute').dblclick();
  await expect(page.locator('#sound-panel')).toBeVisible();
  expect(await page.locator('#mute').getAttribute('class')).toBe(muted);
  await page.locator('#vol-ambient').fill('40');
  await page.locator('#sound-panel button.primary').click();
  await expect(page.locator('#sound-panel')).toBeHidden();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('golf.mix') ?? '{}').ambient.volume)).toBeCloseTo(0.4);

  await swing(
    page,
    () => page.keyboard.down('KeyJ'),
    () => page.keyboard.up('KeyJ'),
  );
  expect(errors).toEqual([]);
});

test('gamepad: Start tees off, A skips and swings, the stick aims; hints name pad buttons', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => {
    window.__pad = {
      connected: true,
      mapping: 'standard',
      id: 'Mock pad (STANDARD GAMEPAD)',
      index: 0,
      timestamp: 0,
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false })),
      axes: [0, 0, 0, 0],
    };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [window.__pad, null, null, null] });
  });
  const { errors } = await open(page);
  const button = (i: number, on: boolean) =>
    page.evaluate(([i, on]) => {
      window.__pad.buttons[i as number] = { pressed: on as boolean, value: on ? 1 : 0, touched: on as boolean };
      window.__pad.timestamp++;
    }, [i, on] as const);
  /** A press long enough for a frame's poll to see it (a slow machine draws few frames). */
  const tap = async (i: number) => {
    await button(i, true);
    await page.waitForTimeout(300);
    await button(i, false);
    await page.waitForTimeout(300);
  };
  await expect(page.locator('body')).toHaveAttribute('data-pad', '1', { timeout: 10_000 });
  await expect(page.locator('#title-keys')).toContainText('Start tee off');
  await tap(9); // Start
  await expect(page.locator('#title')).toBeHidden({ timeout: 30_000 });
  await tap(0); // A skips the flyover
  await expect(page.locator('#p-dist')).toHaveText(/\d+ m/, { timeout: 30_000 });
  await expect(page.locator('#keys')).toContainText('Hold A to power');
  await expect(page.locator('#keys')).toContainText('left stick');

  // the stick aims (the wind needle turns with the aim)
  const needle = () => page.locator('#wind-needle').evaluate(el => (el as HTMLElement).style.transform);
  const before = await needle();
  await page.evaluate(() => (window.__pad.axes[0] = 1));
  await expect.poll(needle, { timeout: 15_000 }).not.toBe(before);
  await page.evaluate(() => (window.__pad.axes[0] = 0.1)); // inside the dead zone: stops
  await page.waitForTimeout(400);
  const still = await needle();
  await page.waitForTimeout(600);
  expect(await needle()).toBe(still);

  await swing(
    page,
    () => button(0, true),
    () => button(0, false),
  );
  expect(errors).toEqual([]);
});
