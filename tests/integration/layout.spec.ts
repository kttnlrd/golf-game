// Layout and smoke (fixes 8, 14 and 18): at desktop sizes, a 640x360 window and a phone held
// sideways (touch), the HUD at address (on the tee, and on the green with the putting view
// button and power bar) has no two panels overlapping, every panel inside the
// screen, every button a touch target of at least 44 px, and no console errors from boot to
// address. A screenshot of each goes to test-results/layout-<name>.png.
// Grass off (?grass=off): this checks layout, and software WebGL draws faster without it.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = pathToFileURL(resolve('dist-single/index.html')).href + '?grass=off';

const PANELS = ['#card', '#wind', '#map', '#club', '#swing-card', '#swing-btn', '#aim-left', '#aim-right', '#keys', '#mute', '#view-btn'];

type Box = { sel: string; x: number; y: number; w: number; h: number };

async function boxes(page: Page): Promise<Box[]> {
  return page.evaluate(sels => {
    const out: { sel: string; x: number; y: number; w: number; h: number }[] = [];
    for (const sel of sels) {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (!el || !el.offsetParent) continue; // not shown at this size
      const r = el.getBoundingClientRect();
      if (r.width && r.height) out.push({ sel, x: r.x, y: r.y, w: r.width, h: r.height });
    }
    return out;
  }, PANELS);
}

async function buttons(page: Page): Promise<Box[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('button')]
      .filter(b => (b as HTMLElement).offsetParent)
      .map(b => {
        const r = b.getBoundingClientRect();
        return { sel: b.id || b.textContent || '?', x: r.x, y: r.y, w: r.width, h: r.height };
      }),
  );
}

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const SIZES = [
  { name: 'desktop-1280x720', viewport: { width: 1280, height: 720 }, touch: false },
  { name: 'desktop-960x540', viewport: { width: 960, height: 540 }, touch: false },
  { name: 'window-640x360', viewport: { width: 640, height: 360 }, touch: false },
  { name: 'phone-landscape-844x390', viewport: { width: 844, height: 390 }, touch: true },
  { name: 'small-phone-landscape-568x320', viewport: { width: 568, height: 320 }, touch: true },
];

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: size.viewport, hasTouch: size.touch, isMobile: size.touch });

    test(`HUD fits with no overlaps and no console errors at ${size.name}`, async ({ page }) => {
      test.setTimeout(180_000);
      const errors: string[] = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await page.goto(build);
      await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 60_000 });
      for (const b of await buttons(page)) {
        expect(b.w, `${b.sel} width`).toBeGreaterThanOrEqual(44);
        expect(b.h, `${b.sel} height`).toBeGreaterThanOrEqual(44);
      }
      if (size.touch) await page.locator('#play').tap();
      else await page.locator('#play').click();
      await expect(page.locator('#title')).toBeHidden({ timeout: 30_000 });
      // skip the flyover: the swing button on a phone, Space on a keyboard
      if (size.touch) await page.locator('#swing-btn').tap();
      else await page.keyboard.press('Space');
      await expect(page.locator('#p-dist')).toHaveText(/\d+ m/, { timeout: 30_000 });
      await page.screenshot({ path: `test-results/layout-${size.name}.png` });

      const shown = await boxes(page);
      const { width, height } = size.viewport;
      for (const b of shown) {
        expect(b.x, `${b.sel} left`).toBeGreaterThanOrEqual(0);
        expect(b.y, `${b.sel} top`).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w, `${b.sel} right`).toBeLessThanOrEqual(width);
        expect(b.y + b.h, `${b.sel} bottom`).toBeLessThanOrEqual(height);
      }
      const clashes: string[] = [];
      for (let i = 0; i < shown.length; i++)
        for (let j = i + 1; j < shown.length; j++) {
          const a = shown[i],
            b = shown[j];
          // the swing button sits beside its card in one panel; they share no pixels
          if (overlap(a, b)) clashes.push(`${a.sel} / ${b.sel}`);
        }
      expect(clashes).toEqual([]);
      // the longest club name stays on one line inside the club card
      // (down the bag from the tee's club to the Pitching Wedge)
      for (let k = 0; k < 8 && (await page.locator('#club-name').textContent()) !== 'Pitching Wedge'; k++) await page.keyboard.press('ArrowDown');
      await expect(page.locator('#club-name')).toHaveText('Pitching Wedge');
      const fit = await page.evaluate(() => {
        const n = document.getElementById('club-name')!,
          c = document.getElementById('club')!.getBoundingClientRect(),
          r = n.getBoundingClientRect();
        return { inside: r.left >= c.left && r.right <= c.right };
      });
      expect(fit.inside).toBe(true);
      for (const b of await buttons(page)) {
        expect(b.w, `${b.sel} width`).toBeGreaterThanOrEqual(44);
        expect(b.h, `${b.sel} height`).toBeGreaterThanOrEqual(44);
      }
      expect(errors).toEqual([]);
    });

    test(`on the green the putting HUD fits (view button, power bar) at ${size.name}`, async ({ page }) => {
      test.setTimeout(180_000);
      const errors: string[] = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await page.goto(build + '&putt=5');
      await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 60_000 });
      if (size.touch) await page.locator('#play').tap();
      else await page.locator('#play').click();
      await expect(page.locator('#title')).toBeHidden({ timeout: 30_000 });
      if (size.touch) await page.locator('#swing-btn').tap();
      else await page.keyboard.press('Space');
      await expect(page.locator('#p-dist')).toHaveText(/hole \d/, { timeout: 30_000 });
      await expect(page.locator('#view-btn')).toBeVisible();
      await page.screenshot({ path: `test-results/layout-green-${size.name}.png` });
      const shown = await boxes(page);
      expect(shown.map(b => b.sel)).toContain('#view-btn');
      const { width, height } = size.viewport;
      for (const b of shown) {
        expect(b.x, `${b.sel} left`).toBeGreaterThanOrEqual(0);
        expect(b.y, `${b.sel} top`).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w, `${b.sel} right`).toBeLessThanOrEqual(width);
        expect(b.y + b.h, `${b.sel} bottom`).toBeLessThanOrEqual(height);
      }
      const clashes: string[] = [];
      for (let i = 0; i < shown.length; i++)
        for (let j = i + 1; j < shown.length; j++) if (overlap(shown[i], shown[j])) clashes.push(`${shown[i].sel} / ${shown[j].sel}`);
      expect(clashes).toEqual([]);
      // the power bar and its hole mark sit inside the swing card
      const inside = await page.evaluate(() => {
        const c = document.getElementById('swing-card')!.getBoundingClientRect();
        return ['pbar', 'pin-mark'].every(id => {
          const r = document.getElementById(id)!.getBoundingClientRect();
          return r.left >= c.left && r.right <= c.right && r.top >= c.top && r.bottom <= c.bottom;
        });
      });
      expect(inside).toBe(true);
      for (const b of await buttons(page)) {
        expect(b.w, `${b.sel} width`).toBeGreaterThanOrEqual(44);
        expect(b.h, `${b.sel} height`).toBeGreaterThanOrEqual(44);
      }
      expect(errors).toEqual([]);
    });
  });
}
