// Robustness (eng/robust): WebGL context loss and restore mid-hole (WEBGL_lose_context), a
// restore that never comes (Restart hole: a reload, the only way to a new context; scores kept
// through the save), Continue round from
// the save, and the error screen with an injected fault (?fault=frame): its Restart hole
// rebuilds the hole in place, no reload.
// Grass off (?grass=off): software WebGL draws faster without it.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = (query: string) => pathToFileURL(resolve('dist-single/index.html')).href + `?grass=off&${query}`;

function collect(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

async function ready(page: Page): Promise<void> {
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 90_000 });
}

/** Tee off with Enter, skip the flyover with Space: at address. */
async function toAddress(page: Page): Promise<void> {
  await page.keyboard.press('Enter');
  await expect(page.locator('#title')).toBeHidden({ timeout: 30_000 });
  await page.keyboard.press('Space');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'address', { timeout: 30_000 });
}

const snapshot = (page: Page) => page.evaluate(() => window.__robust!.snapshot());
const frames = (page: Page) => page.evaluate(() => (document.getElementById('game') as HTMLCanvasElement).getContext('webgl2') !== null);

/** The game's WEBGL_lose_context (the canvas's existing context). */
const loseContext = (page: Page) =>
  page.evaluate(() => {
    const gl = (document.getElementById('game') as HTMLCanvasElement).getContext('webgl2')!;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    (window as unknown as { __lose: WEBGL_lose_context }).__lose = ext;
    ext.loseContext();
  });
const restoreContext = (page: Page) => page.evaluate(() => (window as unknown as { __lose: WEBGL_lose_context }).__lose.restoreContext());

test('context lost and restored mid-hole: paused, then resumes where it was, no errors', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collect(page);
  await page.goto(build('putt=4'));
  await ready(page);
  await toAddress(page);
  expect(await frames(page)).toBe(true);
  // let the autosave and a few frames happen
  await page.waitForTimeout(500);
  const before = await snapshot(page);
  expect(before).not.toBeNull();

  await loseContext(page);
  await expect(page.locator('#gfx-restore')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#gfx-title')).toHaveText('Restoring graphics…');
  expect(await page.evaluate(() => window.__robust!.paused())).toBe(true);
  // paused: a Space press while lost does nothing
  await page.keyboard.press('Space');
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => window.__robust!.context().state)).toBe('lost');

  await restoreContext(page);
  await expect(page.locator('#gfx-restore')).toBeHidden({ timeout: 60_000 });
  expect(await page.evaluate(() => window.__robust!.context())).toEqual({ state: 'ok', restored: 1 });
  expect(await page.evaluate(() => window.__robust!.paused())).toBe(false);
  await expect(page.locator('body')).toHaveAttribute('data-state', 'address');
  const after = await snapshot(page);
  expect(after).toEqual(before);

  // and play goes on: a putt from where the ball lay
  await page.keyboard.down('Space');
  await expect(page.locator('#swing-label')).toHaveText('Release', { timeout: 30_000 });
  await expect.poll(async () => parseFloat((await page.locator('#p-value').textContent()) ?? '0'), { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  await page.keyboard.up('Space');
  await expect.poll(async () => (await snapshot(page))!.ball, { timeout: 60_000 }).not.toEqual(before!.ball);
  await page.screenshot({ path: 'test-results/robust-after-restore.png' });
  expect(errors).toEqual([]);
});

test('Continue round from the save; graphics never restored: Restart hole keeps the scores', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collect(page);
  // a round saved on hole 2, stroke 3 (hole 1 scored 3), once per browser context (the reload
  // must not seed it again)
  await page.addInitScript(() => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    localStorage.setItem(
      'golf.save',
      JSON.stringify({
        version: 2,
        round: { difficulty: 'casual', hole: 1, stroke: 3, scores: [3, null, null], putts: [1, 0, null], ball: { x: 0, z: -120 }, lie: 'fairway', wind: { x: 1, z: 0 }, history: [], savedAt: 1 },
        best: [],
        stats: { roundsPlayed: 0, holesPlayed: 1, holesInOne: 0, putts: 1, bestByDifficulty: {} },
      }),
    );
  });
  await page.goto(build(''));
  await ready(page);
  const cont = page.locator('#continue');
  await expect(cont).toBeVisible();
  await expect(cont).toHaveText('Continue round · hole 2, stroke 3');
  await cont.click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'address', { timeout: 120_000 });
  let s = await snapshot(page);
  expect(s).toMatchObject({ hole: 1, stroke: 3, scores: [3, null, null], ball: { x: 0, z: -120 }, difficulty: 'casual' });
  await expect(page.locator('#h-hole')).toHaveText('2');
  await expect(page.locator('#h-stroke')).toHaveText('3');

  // lost for good: after robust.restoreTimeoutS the card offers Restart hole
  await loseContext(page);
  await expect(page.locator('#gfx-title')).toHaveText('Graphics could not be restored', { timeout: 30_000 });
  await page.locator('#gfx-restart').click();
  // the page reloads straight into the round: hole 2 from the tee, hole 1's score kept
  await expect(page.locator('body')).toHaveAttribute('data-state', 'address', { timeout: 180_000 });
  s = await snapshot(page);
  expect(s).toMatchObject({ hole: 1, stroke: 1, scores: [3, null, null], lie: 'tee' });
  expect(errors).toEqual([]);
});

test('an injected frame fault: the error card once, Copy details, Restart hole', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collect(page);
  await page.goto(build('fault=frame'));
  await ready(page);
  await toAddress(page);
  await expect(page.locator('#error-screen')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#error-title')).toHaveText('Something went wrong');
  const details = await page.locator('#error-details').inputValue();
  expect(details).toContain('Injected fault (?fault=frame)');
  expect(details).toContain('State: address, hole 1, stroke 1');
  expect(details).toContain('User agent:');
  await page.locator('#error-copy').click();
  await expect(page.locator('#error-copy')).not.toHaveText('Copy details');
  // logged once, however many frames follow
  await page.waitForTimeout(1500);
  expect(errors.filter(e => e.includes('[golf]'))).toHaveLength(1);
  expect(errors).toHaveLength(1);
  // Restart hole rebuilds the hole in place: no reload (the page's own marker survives)
  await page.evaluate(() => ((window as unknown as { samePage: boolean }).samePage = true));
  const states: string[] = [];
  await page.exposeFunction('seenState', (st: string) => states.push(st));
  await page.evaluate(() => new MutationObserver(() => (window as unknown as { seenState(s: string): void }).seenState(document.body.dataset.state!)).observe(document.body, { attributes: true, attributeFilter: ['data-state'] }));
  await page.locator('#error-restart').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'address', { timeout: 180_000 });
  expect(states).toContain('loading');
  expect(await page.evaluate(() => (window as unknown as { samePage?: boolean }).samePage)).toBe(true);
  expect(await snapshot(page)).toMatchObject({ hole: 0, stroke: 1 });
  expect(await page.evaluate(() => window.__robust!.paused())).toBe(false);
  // the fault fires once a tab: no card after the restart
  await page.waitForTimeout(2000);
  await expect(page.locator('#error-screen')).toBeHidden();
});

test('settings: the gear opens Graphics, a manual tier applies at once and is kept', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collect(page);
  await page.goto(build(''));
  await ready(page);
  const gear = page.locator('#title button.gear');
  await expect(gear).toBeVisible();
  const box = (await gear.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await gear.click();
  await expect(page.locator('#settings')).toBeVisible();
  // software WebGL: Auto is on Low here
  await expect(page.locator('#quality-auto')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#quality-note')).toHaveText('Auto: Low on this device');
  await page.locator('#quality-medium').click();
  await expect(page.locator('#quality-medium')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.__robust!.quality())).toMatchObject({ choice: 'medium', tier: 'medium' });
  await page.screenshot({ path: 'test-results/robust-settings.png' });
  await page.locator('#settings-done').click();
  await expect(page.locator('#settings')).toBeHidden();
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => window.__robust!.quality())).toMatchObject({ choice: 'medium', tier: 'medium', phase: 'play' });
  expect(errors).toEqual([]);
});
