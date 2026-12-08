// Arcade's run (the run branch), driven by window.game in a manual, seeded run: Arcade on the
// title, hole 1 played by the hook, the draft's pick through the action layer, the bag and
// state(); and a run whose bank is forced to 1 (a saved run, continued) running dry: run over.
// Kept short: other branches run browsers at the same time.
import { expect, test } from '@playwright/test';
import { openManual, press, state, stepUntil } from './helpers/hook';
import CONFIG_JSON from '../../data/config.json' with { type: 'json' };

/** The run's starting bank (arcade.run.bank). */
const BANK = CONFIG_JSON['arcade.run'].bank;
import { playHole } from './helpers/play';

interface Run {
  seed: number;
  holeNumber: number;
  bank: number;
  coins: number;
  bag: { itemId: string; durability: number; upgrades: string[] }[];
  balls: Record<string, number>;
  upgrades: string[];
  history: { hole: number; strokes: number; bank: number; par: number }[];
  offers: { kind: string }[] | null;
  status: string;
  menuIndex: number;
}
const run = async (page: import('@playwright/test').Page) => (await state(page)).run as Run | null;

test('Arcade: a seeded run, hole 1 by the hook, a draft pick, the bag and state() @arcade', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await openManual(page, 'seed=5');
  await page.evaluate(() => window.game!.click('diff-arcade'));
  await expect(page.locator('#arcade-seed')).toHaveText('Seed 5');
  expect(await run(page)).toBeNull();
  await press(page, 'Enter');
  await stepUntil(page, ['flyover']);
  const r0 = (await run(page))!;
  expect(r0).toMatchObject({ seed: 5, holeNumber: 1, bank: BANK, coins: 0, status: 'playing' });
  expect(r0.bag.map(c => c.itemId)).toEqual(['driver', 'seven-iron', 'wedge', 'putter']);
  await expect(page.locator('#run-strip')).toBeVisible();

  const played = await page.evaluate(playHole, {});
  expect(played.end.state).toBe('card');
  const r1 = (await run(page))!;
  const strokes = (await state(page)).scores[0]!;
  // the run's hole 1 is generated: its par comes from the generator's plan
  const par = r1.history[0]!.par;
  expect(r1.history).toEqual([expect.objectContaining({ hole: 1, strokes, bank: par - strokes })]);
  expect(r1.bank).toBe(BANK + par - strokes);
  expect(r1.bag.some(c => c.durability < 100)).toBe(true);

  // the card's Next hole: the draft, 3 offers, chosen by the action layer (→ then Space)
  await press(page, 'Enter');
  await stepUntil(page, ['draft']);
  await expect(page.locator('#arcade-menu')).toBeVisible();
  const d = (await run(page))!;
  expect(d.offers).toHaveLength(3);
  await press(page, 'ArrowRight');
  expect((await run(page))!.menuIndex).toBe(1);
  await expect(page.locator('#am-offer-1')).toHaveAttribute('aria-selected', 'true');
  await press(page, 'Space');
  await stepUntil(page, ['flyover']);
  const r2 = (await run(page))!;
  expect(r2).toMatchObject({ holeNumber: 2, offers: null });
  const owned = (r: Run) => JSON.stringify([r.bag.map(c => [c.itemId, c.upgrades]), r.balls, r.upgrades, r.bank]);
  // the pick changed the bag, the balls, the upgrades, a durability or the bank
  expect(owned(r2) !== owned(r1) || JSON.stringify(r2.bag) !== JSON.stringify(r1.bag)).toBe(true);
  expect((await state(page)).hole).toBe(2);
  await expect(page.locator('#arcade-menu')).toBeHidden();
  // the save holds the run (Continue run)
  const saved = await page.evaluate(() => (window as unknown as { __robust: { save(): { run: { run: { holeNumber: number } } | null } } }).__robust.save().run);
  expect(saved?.run.holeNumber).toBe(2);
  expect(errors).toEqual([]);
});

test('Arcade: the bank forced to 1, the hole blown: run over, a new run @arcade', async ({ page }) => {
  test.setTimeout(180_000);
  // a saved run at the tee of hole 1 with 1 stroke in the bank
  await page.addInitScript(() => {
    if (localStorage.getItem('arcade.spec.seeded')) return;
    localStorage.setItem('arcade.spec.seeded', '1');
    const run = {
      seed: 9, act: 0, holeInAct: 0, holeNumber: 1, bank: 1, coins: 0, style: 0, status: 'playing', overReason: null, bagId: 'standard',
      bag: ['driver', 'seven-iron', 'wedge', 'putter'].map(itemId => ({ itemId, durability: 100, upgrades: [] })),
      balls: {}, activeBall: null, upgrades: [], history: [], unlocksEarned: [], unlocks: [], offers: null, offerKind: null, rerolls: 0, rolls: 0,
    };
    localStorage.setItem('golf.save', JSON.stringify({ version: 2, round: null, best: [], stats: {}, run: { run, phase: 'play', scores: Array(9).fill(null), at: null, savedAt: 1 }, meta: { runs: 0 } }));
  });
  const errors = await openManual(page, 'seed=9');
  await expect(page.locator('#continue-run')).toHaveText('Continue run · hole 1');
  await page.evaluate(() => window.game!.click('continue-run'));
  await stepUntil(page, ['flyover', 'address']);
  expect(await run(page)).toMatchObject({ seed: 9, bank: 1, holeNumber: 1 });
  // feeble swings until the hole is picked up at double par (6 on the par 3): bank 1 - 3
  const end = await page.evaluate(() => {
    const g = window.game!,
      st = () => g.state() as { state: string; meter: { phase: string } };
    for (let i = 0; i < 20000 && !['card', 'runOver'].includes(st().state); i++) {
      const s = st();
      if (s.state === 'flyover' || s.state === 'walk' || s.state === 'roam' || s.state === 'replay') g.press('Space');
      else if (s.state === 'address' && s.meter.phase === 'idle') {
        g.hold('Space', 8);
        for (let k = 0; k < 300 && st().meter.phase === 'accuracy'; k++) g.step(1, false);
      }
      g.step(1, false);
    }
    return st().state;
  });
  expect(end).toBe('card');
  expect(await run(page)).toMatchObject({ bank: 0, status: 'over', overReason: 'bank' });
  await press(page, 'Enter');
  await stepUntil(page, ['runOver']);
  await expect(page.locator('#arcade-end')).toBeVisible();
  await expect(page.locator('#ae-title')).toHaveText('Run over · seed 9');
  if (!process.env.CI) await page.screenshot({ path: 'production/qa/evidence/arcade-1/20261208-run-over.png' });
  // the run is counted and no longer continued
  const save = await page.evaluate(() => (window as unknown as { __robust: { save(): { run: unknown; meta: { runs: number } } } }).__robust.save());
  expect(save.run).toBeNull();
  expect(save.meta.runs).toBe(1);
  // New run: a fresh bank on hole 1
  await press(page, 'Enter');
  await stepUntil(page, ['flyover']);
  expect(await run(page)).toMatchObject({ holeNumber: 1, bank: BANK, status: 'playing' });
  expect(errors).toEqual([]);
});
