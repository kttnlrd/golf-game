// One input path (engine 2): window.game's press/hold send real key events, which go through
// the action layer (src/input/) like the player's keys, a pad's buttons and the on-screen
// buttons. With swing rebound to J (kept bindings), the hook's J swings and Space does nothing;
// the on-screen aim button (a tap held through the hook's pointer) turns the aim. Seeded and
// stepped, so the same every run.
import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = pathToFileURL(resolve('dist-single/index.html')).href + '?grass=off&manual=1&seed=3';

test('the hook drives the action layer: a rebound swing key swings, the old one does not @hook', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('golf.bindings', JSON.stringify({ swing: { key: ['KeyJ'] } })));
  await page.goto(build);
  await page.waitForFunction(() => typeof window.game?.step === 'function', null, { timeout: 60_000 });
  const seen = await page.evaluate(() => {
    const g = window.game!,
      st = () => g.state() as { state: string; meter: { phase: string }; aim: number };
    const out: Record<string, unknown> = {};
    g.press('Enter'); // confirm: tee off
    g.step(1, false);
    g.press('Escape'); // skip is not the flyover's: Space/J skip it
    g.press('KeyJ');
    g.step(1, false);
    out.address = st().state;
    g.hold('Space', 30);
    out.afterSpace = st().meter.phase;
    const aim0 = st().aim;
    g.hold('ArrowLeft', 30);
    out.aimedLeft = st().aim < aim0;
    g.hold('KeyJ', true);
    g.step(40, false);
    out.afterJ = st().meter.phase;
    g.hold('KeyJ', false);
    g.step(5, false);
    g.press('KeyJ');
    g.step(30, false);
    out.flying = st().state;
    return out;
  });
  expect(seen).toEqual({ address: 'address', afterSpace: 'idle', aimedLeft: true, afterJ: 'power', flying: 'flight' });
  expect(errors).toEqual([]);
});
