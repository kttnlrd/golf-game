// Arcade hazards and silly greens in the built game, driven through window.game on the test
// holes (?mode=arcade&hole=test<n>, data/arcade-test/): a putt into a barrel, a putt onto a
// trampoline, a putt on a wavy green; a screenshot of each hazard and each green modifier in
// production/qa/evidence/arcade-hazards/; the hole change still frees what an Arcade hole made.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { openManual, press, state, step, stepUntil, teeOff } from './helpers/hook';

const OUT = 'production/qa/evidence/arcade-hazards';
mkdirSync(OUT, { recursive: true });

type Entity = { id: string; type: string; gone?: boolean; launches?: number; level?: number; on?: boolean; carrying?: number; [k: string]: unknown };
type ArcadeState = { entities: Entity[]; greenModifier: string | null; arcadeTime: number; ball: { x: number; y: number; z: number; phase: string } };
const arcade = (page: Page) => page.evaluate(() => window.game!.state() as unknown as ArcadeState);
const entity = async (page: Page, id: string) => (await arcade(page)).entities.find(e => e.id === id)!;
const shot = (page: Page, name: string) => page.screenshot({ path: `${OUT}/${name}.png` });

/** Steps one at a time until the condition (run in the page on state()) holds; the steps it took. */
async function stepWhile(page: Page, cond: string, max = 2400): Promise<number> {
  return page.evaluate(
    ([c, limit]) => {
      const g = window.game!,
        f = new Function('s', `return ${c}`) as (s: unknown) => boolean;
      let n = 0;
      while (f(g.state()) && n < limit) {
        g.step(1, false);
        n++;
      }
      g.step(0);
      return n;
    },
    [cond, max] as const,
  );
}

/** A one-press putt at the strength that reaches the pin: hold until the meter's pin mark, release. */
async function puttAtPin(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = window.game!,
      st = () => g.state() as { meter: { power: number; phase: string }; putt: { pin: number } };
    g.hold('Space', true);
    for (let i = 0; i < 600 && st().meter.power < st().putt.pin; i++) g.step(1, false);
    g.hold('Space', false);
    g.step(1, false);
  });
}

test.describe.configure({ mode: 'serial' });

test('a putt into a barrel: the blast throws the ball and the barrel is gone', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await openManual(page, 'mode=arcade&hole=test2&putt=7.5');
  await teeOff(page);
  const s = await arcade(page);
  expect(s.greenModifier).toBeNull();
  expect(s.entities.map(e => e.type).sort()).toEqual(['barrel', 'car_road', 'gust_zone', 'pickup', 'sprinkler', 'trampoline']); // the pickup is live now (arc/roam)
  await step(page, 90); // the camera settles behind the ball
  await shot(page, 'hazards-green-address');
  await puttAtPin(page);
  await stepWhile(page, `!s.entities.find(e => e.id === 'barrel-1').gone`, 600);
  expect((await entity(page, 'barrel-1')).gone).toBe(true);
  await step(page, 4);
  await shot(page, 'barrel-explosion');
  const b = (await arcade(page)).ball;
  expect(b.phase).toBe('flight');
  await stepWhile(page, `s.ball.phase === 'flight'`, 600);
  await shot(page, 'barrel-after');
  expect(errors).toEqual([]);
});

test('a putt onto a trampoline launches the ball', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await openManual(page, 'mode=arcade&hole=test2&putt=13');
  await teeOff(page);
  const y0 = (await arcade(page)).ball.y;
  await puttAtPin(page);
  await stepWhile(page, `!s.entities.find(e => e.id === 'tramp-1').launches`, 600);
  expect((await entity(page, 'tramp-1')).launches).toBe(1);
  let top = 0;
  for (let i = 0; i < 12; i++) {
    await step(page, 3, false);
    top = Math.max(top, (await arcade(page)).ball.y);
  }
  await step(page, 0);
  await shot(page, 'trampoline-launch');
  // well up in the air off the pad
  expect(top - y0).toBeGreaterThan(1.5);
  expect(errors).toEqual([]);
});

test('a putt on a wavy green: the green moves while the ball rolls on it, to rest', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await openManual(page, 'mode=arcade&hole=test3&green=waves&putt=6');
  await teeOff(page);
  const before = await arcade(page);
  expect(before.greenModifier).toBe('waves');
  await expect(page.locator('#green-mod')).toHaveText('Silly green: Wavy green');
  await step(page, 90);
  await shot(page, 'green-waves');
  await press(page, 'KeyV');
  await step(page, 30);
  await shot(page, 'green-waves-top');
  await press(page, 'KeyV');
  await step(page, 30);
  await puttAtPin(page);
  const ys: number[] = [];
  for (let i = 0; i < 20; i++) {
    await step(page, 3, false);
    ys.push((await arcade(page)).ball.y);
  }
  await step(page, 0);
  await shot(page, 'green-waves-rolling');
  await stepUntil(page, ['address', 'walk', 'roam', 'holed', 'replay', 'card', 'finished'], 3600);
  expect(new Set(ys).size).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});

test('screenshots: each green modifier, the sprinkler, the gust, the cars, the fairway hazards', async ({ page }) => {
  test.setTimeout(600_000);
  for (const kind of ['molehills', 'tilt', 'turntable', 'ice']) {
    await openManual(page, `mode=arcade&hole=test3&green=${kind}&putt=7`);
    await teeOff(page);
    await step(page, 60);
    await shot(page, `green-${kind}`);
    await press(page, 'KeyV'); // top-down
    await step(page, 30);
    await shot(page, `green-${kind}-top`);
  }
  // the gust over test 3's green: leaves streaming
  await openManual(page, 'mode=arcade&hole=test3&green=none&putt=7');
  await teeOff(page);
  await step(page, 90);
  await stepWhile(page, `!(s.entities.find(e => e.id === 'gust-1').level > 0.6)`, 1200);
  await shot(page, 'gust-leaves');
  // test 2 from the green: the sprinkler running, the vans on the road behind
  await openManual(page, 'mode=arcade&hole=test2&putt=7.5');
  await teeOff(page);
  await step(page, 90);
  await press(page, 'KeyV');
  await stepWhile(page, `!s.entities.find(e => e.id === 'sprinkler-1').on`, 1200);
  await step(page, 40);
  await shot(page, 'sprinkler-cars-top');
  // test 1's fairway hazards from the flyover
  await openManual(page, 'mode=arcade&hole=test1');
  await press(page, 'Enter');
  await stepUntil(page, ['flyover']);
  await step(page, 150);
  await shot(page, 'fairway-hazards-flyover');
  await step(page, 120);
  await shot(page, 'fairway-hazards-flyover-2');
  expect((await state(page)).state).toMatch(/flyover|address/);
});

test('Arcade test holes 1-2-3-1-2-3: the resource counts come back the same', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = await openManual(page, 'mode=arcade&hole=test1');
  await teeOff(page);
  const seen: Record<string, number>[] = [];
  for (const n of [1, 2, 3, 1, 2, 3]) {
    expect(await page.evaluate(k => window.courseEngine!.goToHole(k), n)).toBe(true);
    await step(page, 3);
    await stepUntil(page, ['flyover', 'address']);
    await step(page, 3);
    seen.push(await page.evaluate(() => ({ ...window.courseEngine!.resourceCounts() }) as unknown as Record<string, number>));
  }
  for (let i = 0; i < 3; i++) expect(seen[i + 3], `test hole ${i + 1}, second visit`).toEqual(seen[i]);
  expect(errors).toEqual([]);
});
