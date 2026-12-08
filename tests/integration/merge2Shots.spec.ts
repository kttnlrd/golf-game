// Screenshots of the merged Arcade (merge-2: roam + enemies + the realistic golfer), driven by
// window.game in manual, seeded runs: the title card, roaming with the realistic golfer, a
// fight with a goose, a pickup collected, a boom ball's blast and the groundskeeper. Evidence
// only (SHOTS=1 npx playwright test merge2Shots): skipped otherwise, so CI and the full run
// do not spend the time. Out: production/qa/evidence/merge-2/.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { openManual, press, state, step, stepUntil } from './helpers/hook';

const OUT = process.env.SHOTS_OUT ?? 'production/qa/evidence/merge-2';
test.skip(!process.env.SHOTS, 'evidence screenshots: SHOTS=1');
mkdirSync(OUT, { recursive: true });
/** Draws `frames` frames one step apart first: the view's blends and banners run on drawn
 * frames, and the checks step undrawn to get there. */
const shot = async (page: Page, name: string, frames = 60) => {
  await page.evaluate(n => {
    for (let i = 0; i < n; i++) window.game!.step(1);
  }, frames);
  await page.screenshot({ path: `${OUT}/${name}.png` });
};

/** The realistic golfer is in (not loading, not the fallback). */
async function realistic(page: Page): Promise<void> {
  await page.waitForFunction(() => document.body.dataset.golfer && document.body.dataset.golfer !== 'loading', null, { timeout: 120_000 });
  expect(await page.evaluate(() => document.body.dataset.golfer)).toBe('realistic');
}

/** In the page: plays on (shots at `short` of the way; "To ball" in the roam unless `walkKeys`;
 * fights tapped dead on) until `until` holds; draws then. */
function drive(o: { until: string; short: number; max: number; fight: boolean }): { s: Record<string, unknown>; n: number } {
  const g = window.game!,
    st = () => g.state() as any,
    until = new Function('s', `return ${o.until}`) as (s: unknown) => boolean;
  let n = 0;
  const one = () => (g.step(1, false), n++);
  for (let s = st(); n < o.max; s = st()) {
    if (until(s)) break;
    if (s.state === 'flyover') g.press('Space');
    else if (s.state === 'roam' && s.roam && !s.roam.auto && !s.roam.knocked) g.press('KeyT');
    else if (s.state === 'address' && s.meter.phase === 'idle' && s.ball) {
      const target = s.putt ? s.putt.pin : Math.min(1, (s.ball.toPin / s.carry) * o.short);
      g.hold('Space', true);
      while (st().meter.power < Math.max(0.04, target) && st().meter.phase === 'power') one();
      g.hold('Space', false);
      one();
      while (st().meter.phase === 'accuracy' && st().meter.marker < -0.02) one();
      if (st().meter.phase === 'accuracy') g.press('Space');
    } else if (o.fight && s.state === 'combat' && s.meter.phase === 'idle' && !s.combat?.attack) {
      g.hold('Space', true);
      while (st().meter.power < 0.8 && st().meter.phase === 'power') one();
      g.hold('Space', false);
      one();
      while (st().meter.phase === 'accuracy' && st().meter.marker < -0.02) one();
      if (st().meter.phase === 'accuracy') g.press('Space');
    }
    one();
  }
  g.step(0);
  return { s: st(), n };
}
const run = (page: Page, until: string, o: Partial<{ short: number; max: number; fight: boolean }> = {}) =>
  page.evaluate(drive, { until, short: o.short ?? 0.6, max: o.max ?? 6000, fight: o.fight ?? true });

/** A saved run (seed 3, hole 1) with special balls, continued from the title. */
async function savedRun(page: Page, balls: string[]): Promise<string[]> {
  await page.addInitScript(b => {
    if (sessionStorage.getItem('merge2.spec')) return;
    sessionStorage.setItem('merge2.spec', '1');
    const run = {
      seed: 3, act: 0, holeInAct: 0, holeNumber: 1, bank: 15, coins: 0, style: 0, status: 'playing', overReason: null, bagId: 'standard',
      bag: ['driver', 'seven-iron', 'wedge', 'putter'].map(itemId => ({ itemId, durability: 100, upgrades: [] })),
      balls: Object.fromEntries(b.map(x => [`ball-${x}`, 1])), activeBall: null, upgrades: [], history: [], unlocksEarned: [], unlocks: [], offers: null, offerKind: null, rerolls: 0, rolls: 0,
    };
    localStorage.setItem('golf.save', JSON.stringify({ version: 2, round: null, best: [], stats: {}, run: { run, phase: 'play', scores: Array(9).fill(null), at: null, savedAt: 1 }, meta: { runs: 0 } }));
  }, balls);
  const errors = await openManual(page, 'seed=3');
  await realistic(page);
  await page.evaluate(() => window.game!.click('continue-run'));
  await stepUntil(page, ['flyover', 'address']);
  if ((await state(page)).state === 'flyover') await press(page, 'Space');
  await stepUntil(page, ['address']);
  return errors;
}

test('merge-2: the title card', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await openManual(page, 'mode=arcade&seed=3');
  await realistic(page);
  await step(page, 30);
  await shot(page, 'title-card', 1);
  expect(errors).toEqual([]);
});

test('merge-2: roaming, a pickup, the goose fight (the realistic golfer)', async ({ page }) => {
  test.setTimeout(420_000);
  const errors = await openManual(page, 'mode=arcade&hole=test4&seed=5');
  await realistic(page);
  await press(page, 'Enter');
  await stepUntil(page, ['flyover']);
  // the drive, then walking by the keys: W, a turn on D
  await run(page, `s.state === 'roam'`, { fight: false });
  await page.evaluate(() => {
    const g = window.game!;
    g.hold('KeyW', true);
    g.step(40, false);
    g.hold('KeyD', true);
    g.step(20, false);
    g.hold('KeyD', false);
    g.step(18, false);
  });
  await shot(page, 'roam-realistic-golfer');
  await page.evaluate(() => window.game!.hold('KeyW', false));
  // the fight with a goose: an attack coming through
  const r = await run(page, `s.state === 'combat' && s.combat && s.combat.attack && s.combat.attack.t > 0.08 && s.entities.some(e => e.bodies && e.bodies.some(b => b.kind === 'goose' && !b.defeated && Math.hypot(b.x - s.golfer.x, b.z - s.golfer.z) < 4))`, { max: 6000 });
  expect(r.s.state).toBe('combat');
  await shot(page, 'combat-goose', 12);
  expect(errors).toEqual([]);
});

test('merge-2: a pickup collected, a boom ball blast', async ({ page }) => {
  test.setTimeout(420_000);
  const errors = await savedRun(page, ['boom']);
  // the boom ball off the tee: the frame it lands (the blast)
  for (let i = 0; i < 10 && ((await state(page)) as any).inventory.activeBall !== 'ball-boom'; i++) await press(page, 'KeyB');
  await page.evaluate(() => {
    const g = window.game!,
      st = () => g.state() as any;
    g.hold('Space', true);
    for (let i = 0; i < 400 && st().meter.power < 0.45 && (i < 2 || st().meter.phase === 'power'); i++) g.step(1, false);
    g.hold('Space', false);
    g.step(1, false);
    g.press('Space');
    let n = 0;
    for (; n < 1200 && st().ball?.phase !== 'flight'; n++) g.step(1, false);
    for (; n < 1800 && st().ball?.phase === 'flight'; n++) g.step(1, false);
  });
  await shot(page, 'boom-ball-blast', 6);
  // the roam: walk to the nearest pickup by the keys (turn with A/D, W ahead), the stoop
  await stepUntil(page, ['roam', 'address'], 3600);
  const got = await page.evaluate(() => {
    const g = window.game!,
      st = () => g.state() as any;
    let p: any = null;
    const down = new Set<string>(),
      set = (want: string[]) => {
        for (const k of ['KeyW', 'KeyA', 'KeyD']) {
          const on = want.includes(k);
          if (on !== down.has(k)) {
            g.hold(k, on);
            if (on) down.add(k);
            else down.delete(k);
          }
        }
      };
    for (let i = 0; i < 4000; i++) {
      const s = st();
      if (s.state !== 'roam') break;
      const left = (s.entities ?? []).filter((e: any) => e.type === 'pickup' && !e.taken);
      if (p && !left.some((e: any) => e.id === p.id)) {
        set([]);
        return true;
      }
      p = left.sort((a: any, b: any) => Math.hypot(a.x - s.roam.x, a.z - s.roam.z) - Math.hypot(b.x - s.roam.x, b.z - s.roam.z))[0];
      if (!p) break;
      let rel = Math.atan2(p.x - s.roam.x, -(p.z - s.roam.z)) - s.roam.camYaw;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const want: string[] = ['KeyW'];
      if (rel > 0.12) want.push('KeyD');
      else if (rel < -0.12) want.push('KeyA');
      set(Math.abs(rel) < 0.8 ? want : want.slice(1));
      g.step(1, false);
    }
    set([]);
    g.step(1);
    return false;
  });
  await shot(page, 'pickup-collected', 12);
  expect(got).toBe(true);
  expect(errors).toEqual([]);
});

test('merge-2: the groundskeeper mowing a Badlands boss hole', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = await openManual(page, 'mode=arcade&gen=11&hole=9&seed=11');
  await realistic(page);
  await press(page, 'Enter');
  await stepUntil(page, ['flyover', 'address']);
  // on along the hole until a stroke leaves the golfer within 60 m of the mower; then he turns
  // to it and walks toward it (W, steering with A/D), drawn as he goes
  const r = await run(
    page,
    `s.state === 'roam' && !s.roam.auto && s.mowed > 60 && s.entities.some(e => e.bodies && e.bodies.some(b => b.kind === 'groundskeeper' && Math.hypot(b.x - s.roam.x, b.z - s.roam.z) < 60))`,
    { short: 0.45, max: 12000 },
  );
  expect(r.s.state).toBe('roam');
  await page.evaluate(() => {
    const g = window.game!,
      st = () => g.state() as any,
      down = new Set<string>(),
      set = (want: string[]) => {
        for (const k of ['KeyW', 'KeyA', 'KeyD']) {
          const on = want.includes(k);
          if (on !== down.has(k)) {
            g.hold(k, on);
            if (on) down.add(k);
            else down.delete(k);
          }
        }
      };
    for (let i = 0; i < 240; i++) {
      const s = st(),
        m = s.entities.flatMap((e: any) => e.bodies ?? []).find((b: any) => b.kind === 'groundskeeper');
      if (s.state !== 'roam' || !m || Math.hypot(m.x - s.roam.x, m.z - s.roam.z) < 22) break;
      let rel = Math.atan2(m.x - s.roam.x, -(m.z - s.roam.z)) - s.roam.camYaw;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const turn = Math.abs(rel) < 0.05 ? [] : rel > 0 ? ['KeyD'] : ['KeyA'];
      set(Math.abs(rel) < 0.5 ? ['KeyW', ...turn] : turn);
      g.step(1);
    }
    set([]);
  });
  await shot(page, 'groundskeeper', 20);
  expect(errors).toEqual([]);
});
