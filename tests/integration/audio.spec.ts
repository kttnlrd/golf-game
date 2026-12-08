// Sound (fix 12): no AudioContext before a gesture; a shot makes sounds (counted through an
// injected context, window.GAME_AUDIO); M and the sound button mute, and mute is kept
// across a reload. The recorded impacts (Kenney, assets/sounds/) are inlined in the single
// file and decode from disk. Grass off (?grass=off): software WebGL draws faster without it.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = pathToFileURL(resolve('dist-single/index.html')).href + '?grass=off';

declare global {
  interface Window {
    __audio: { made: number; sources: number; decoded: number; failed: number };
  }
}

/** Before the page runs: a lazily made context that counts the sounds started on it. */
async function spyAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__audio = { made: 0, sources: 0, decoded: 0, failed: 0 };
    let ctx: AudioContext | null = null;
    Object.defineProperty(window, 'GAME_AUDIO', {
      configurable: true,
      get() {
        if (!ctx) {
          ctx = new AudioContext();
          window.__audio.made++;
          const osc = ctx.createOscillator.bind(ctx),
            buf = ctx.createBufferSource.bind(ctx);
          ctx.createOscillator = () => (window.__audio.sources++, osc());
          ctx.createBufferSource = () => (window.__audio.sources++, buf());
          const decode = ctx.decodeAudioData.bind(ctx);
          ctx.decodeAudioData = (data: ArrayBuffer) =>
            decode(data).then(
              b => (window.__audio.decoded++, b),
              e => {
                window.__audio.failed++;
                throw e;
              },
            );
        }
        return ctx;
      },
    });
  });
}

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

test('sound starts on the first gesture and a shot makes sounds', async ({ page }) => {
  test.setTimeout(180_000);
  await spyAudio(page);
  const errors = await open(page);
  expect(await page.evaluate(() => window.__audio.made)).toBe(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('#title')).toBeHidden({ timeout: 30_000 });
  expect(await page.evaluate(() => window.__audio.made)).toBe(1);
  // all 40 recordings (8 sounds, 5 variants each) decode from the inlined file
  await expect.poll(() => page.evaluate(() => window.__audio.decoded), { timeout: 30_000 }).toBe(40);
  expect(await page.evaluate(() => window.__audio.failed)).toBe(0);
  await page.keyboard.press('Space'); // skip the flyover
  await expect(page.locator('#p-dist')).toHaveText(/\d+ m/, { timeout: 30_000 });
  const before = await page.evaluate(() => window.__audio.sources);
  await page.keyboard.down('Space');
  // powering first: idle reads 100 %, so the poll alone could pass before the meter starts
  await expect(page.locator('#swing-label')).toHaveText('Release', { timeout: 30_000 });
  await expect.poll(async () => Number(await page.locator('#p-value').textContent()), { timeout: 30_000 }).toBeGreaterThanOrEqual(30);
  await page.keyboard.up('Space');
  await expect(page.locator('#swing-label')).toHaveText('Tap', { timeout: 30_000 });
  await page.keyboard.press('Space');
  // the strike (and later the landing) start new sources
  await expect.poll(() => page.evaluate(() => window.__audio.sources), { timeout: 30_000 }).toBeGreaterThan(before + 2);
  expect(errors).toEqual([]);
});

test('M and the sound button mute, and mute is kept across a reload', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await open(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('#hud')).toBeVisible({ timeout: 30_000 });
  const mute = page.locator('#mute');
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('KeyM');
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await expect(mute).toHaveClass(/off/);
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 60_000 });
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  await expect(page.locator('#hud')).toBeVisible({ timeout: 30_000 });
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('golf.muted'))).toBe('0');
  expect(errors).toEqual([]);
});
