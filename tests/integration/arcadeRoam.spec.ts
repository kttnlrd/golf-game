// Arcade's walk (branch arc/roam), driven by window.game in a manual, seeded run: after a shot
// the golfer roams free (state "roam"); walked by the keys to a pickup he collects it; a sticky
// ball chosen with B stops where it lands; a split ball is three balls after its apex. The run
// is a saved one (balls in the bag) continued from the title. Screenshots of the roam, a glint,
// the bag panel and each special ball go to production/qa/evidence/arcade-roam/. Kept short:
// other branches run browsers at the same time.
import { expect, test, type Page } from '@playwright/test';
import { openManual, press, state, step, stepUntil } from './helpers/hook';

const EVIDENCE = 'production/qa/evidence/arcade-roam';
const BALLS = ['sticky', 'bouncy', 'heavy', 'homing', 'boom', 'ghost', 'split'];

interface Ent {
  id: string;
  type: string;
  x: number;
  z: number;
  taken?: boolean;
  kind?: string;
  bodies?: { x: number; z: number }[];
}
interface Walk {
  state: string;
  golfer: { x: number; z: number; state: string };
  roam: { x: number; z: number; camYaw: number; near: boolean } | null;
  inventory: { balls: Record<string, number>; activeBall: string | null };
  splits: unknown[];
  entities?: Ent[];
  run: { coins: number; balls: Record<string, number> };
  ball: { phase: string; x: number; z: number } | null;
  meter: { phase: string; power: number };
}
const walk = async (page: Page) => (await state(page)) as unknown as Walk;

/** A saved run (seed 3, hole 1) with one of each special ball, continued from the title. */
async function savedRun(page: Page): Promise<string[]> {
  await page.addInitScript(balls => {
    if (sessionStorage.getItem('roam.spec')) return;
    sessionStorage.setItem('roam.spec', '1');
    const run = {
      seed: 3, act: 0, holeInAct: 0, holeNumber: 1, bank: 15, coins: 0, style: 0, status: 'playing', overReason: null, bagId: 'standard',
      bag: ['driver', 'seven-iron', 'wedge', 'putter'].map(itemId => ({ itemId, durability: 100, upgrades: [] })),
      balls: Object.fromEntries(balls.map(b => [`ball-${b}`, 1])), activeBall: null, upgrades: [], history: [], unlocksEarned: [], unlocks: [], offers: null, offerKind: null, rerolls: 0, rolls: 0,
    };
    localStorage.setItem('golf.save', JSON.stringify({ version: 2, round: null, best: [], stats: {}, run: { run, phase: 'play', scores: Array(9).fill(null), at: null, savedAt: 1 }, meta: { runs: 0 } }));
  }, BALLS);
  const errors = await openManual(page, 'seed=3');
  await page.evaluate(() => window.game!.click('continue-run'));
  await stepUntil(page, ['flyover', 'address']);
  if ((await state(page)).state === 'flyover') await press(page, 'Space');
  await stepUntil(page, ['address']);
  return errors;
}

/** A swing at this power (held to it, released, the accuracy tapped at once). */
async function swing(page: Page, power: number): Promise<void> {
  await page.evaluate(p => {
    const g = window.game!,
      st = () => g.state() as { meter: { phase: string; power: number } };
    g.hold('Space', true);
    for (let i = 0; i < 400 && st().meter.power < p && (i < 2 || st().meter.phase === 'power'); i++) g.step(1, false);
    g.hold('Space', false);
    g.step(1, false);
    g.press('Space');
  }, power);
}

/** A fight (a bird picked it): swings at about 0.75 until it is over. */
async function fight(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = window.game!,
      st = () => g.state() as { state: string; meter: { phase: string; power: number; marker: number } };
    for (let n = 0; n < 1800 && st().state === 'combat'; n++) {
      if (st().meter.phase === 'idle') {
        g.hold('Space', true);
        for (let k = 0; k < 200 && st().meter.power < 0.75 && st().meter.phase === 'power'; k++) g.step(1, false);
        g.hold('Space', false);
        g.step(1, false);
        for (let k = 0; k < 200 && st().meter.phase === 'accuracy' && st().meter.marker < -0.02; k++) g.step(1, false);
        if (st().meter.phase === 'accuracy') g.press('Space');
      }
      g.step(1, false);
    }
    g.step(1);
  });
}

/** Chooses this ball with B (it cycles the balls in the bag). */
async function chooseBall(page: Page, id: string | null): Promise<void> {
  for (let i = 0; i < 10 && (await walk(page)).inventory.activeBall !== id; i++) await press(page, 'KeyB');
  expect((await walk(page)).inventory.activeBall).toBe(id);
}

/** Walks the golfer toward (x, z) by the move keys (A/D turn toward the bearing, W walks) until
 * within `reach` m or `max` steps: whether he got there. */
async function walkTo(page: Page, x: number, z: number, reach: number, max = 1800): Promise<boolean> {
  return page.evaluate(
    ([tx, tz, near, limit]) => {
      const g = window.game!,
        keys = ['KeyW', 'KeyD', 'KeyS', 'KeyA'],
        down = new Set<string>(),
        set = (want: string[]) => {
          for (const k of keys) {
            const on = want.includes(k);
            if (on !== down.has(k)) {
              g.hold(k, on);
              if (on) down.add(k);
              else down.delete(k);
            }
          }
        };
      let ok = false;
      for (let i = 0; i < limit; i++) {
        const s = g.state() as { state: string; roam: { x: number; z: number; camYaw: number } | null; meter: { phase: string; power: number; marker: number } };
        // a bird picks a fight on the way (hole 1's plover): swing at it until it is beaten
        if (s.state === 'combat') {
          set([]);
          if (s.meter.phase === 'idle') {
            g.hold('Space', true);
            for (let k = 0; k < 200 && (g.state() as typeof s).meter.power < 0.75 && (g.state() as typeof s).meter.phase === 'power'; k++) g.step(1, false);
            g.hold('Space', false);
            g.step(1, false);
            for (let k = 0; k < 200 && (g.state() as typeof s).meter.phase === 'accuracy' && (g.state() as typeof s).meter.marker < -0.02; k++) g.step(1, false);
            if ((g.state() as typeof s).meter.phase === 'accuracy') g.press('Space');
          }
          g.step(1, false);
          continue;
        }
        if (s.state !== 'roam' || !s.roam) break;
        const dx = tx - s.roam.x,
          dz = tz - s.roam.z;
        if (Math.hypot(dx, dz) < near) {
          ok = true;
          break;
        }
        // the bearing against the camera's heading: A/D turn the camera (and him) toward it,
        // W walks once it is roughly ahead
        let rel = Math.atan2(dx, -dz) - s.roam.camYaw;
        rel = Math.atan2(Math.sin(rel), Math.cos(rel));
        const want: string[] = [];
        if (rel > 0.12) want.push('KeyD');
        else if (rel < -0.12) want.push('KeyA');
        if (Math.abs(rel) < 0.6) want.push('KeyW');
        set(want);
        g.step(1, false);
      }
      set([]);
      g.step(1);
      return ok;
    },
    [x, z, reach, max] as const,
  );
}

test('Arcade roam: walk to a pickup and collect it; the bag panel @arcade', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await savedRun(page);
  await swing(page, 0.55);
  await stepUntil(page, ['roam'], 3600);
  const w = await walk(page);
  expect(w.golfer.state).toMatch(/idle|walking/);
  const pickups = (w.entities ?? []).filter(e => e.type === 'pickup' && !e.taken);
  expect(pickups.length).toBeGreaterThan(0);
  // the nearest pickup away from the birds (the plover circling the green would stop the walk
  // for a fight: arcadeEnemies.spec.ts tests those)
  const at = w.roam!,
    birds = (w.entities ?? []).flatMap(e => e.bodies ?? []),
    calm = pickups.filter(e => birds.every(b => Math.hypot(b.x - e.x, b.z - e.z) > 35)),
    p = (calm.length ? calm : pickups).sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))[0]!;
  // halfway there: the roam and the glint ahead
  await walkTo(page, (at.x + p.x) / 2, (at.z + p.z) / 2, 1.5);
  await page.screenshot({ path: `${EVIDENCE}/roaming.png` });
  await walkTo(page, p.x, p.z, 6);
  await page.screenshot({ path: `${EVIDENCE}/glint.png` });
  const before = await walk(page);
  expect(await walkTo(page, p.x, p.z, 0.4)).toBe(true);
  await step(page, 2);
  const after = await walk(page);
  expect(after.entities!.find(e => e.id === p.id)!.taken).toBe(true);
  // something was gained: coins or a ball
  expect(JSON.stringify([after.run.coins, after.run.balls]) !== JSON.stringify([before.run.coins, before.run.balls])).toBe(true);
  await expect(page.locator('#roam-toasts')).not.toBeEmpty();
  await press(page, 'KeyI');
  await step(page, 1);
  await expect(page.locator('#inventory')).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/inventory.png` });
  await press(page, 'KeyI');
  // To ball (T): the walk ends at address (beating hole 1's plover if it picks a fight)
  for (let k = 0; k < 4 && (await state(page)).state !== 'address'; k++) {
    await press(page, 'KeyT');
    await stepUntil(page, ['address', 'combat'], 900);
    await fight(page);
  }
  expect((await state(page)).state).toBe('address');
  expect(errors).toEqual([]);
});

test('Arcade balls: sticky stops where it lands, split is three balls, each one shot @arcade', async ({ page }) => {
  test.setTimeout(420_000);
  const errors = await savedRun(page);
  // split and sticky first (the checks), then the rest; short shots, so the hole lasts
  for (const id of ['split', 'sticky', 'boom', 'ghost', 'bouncy', 'heavy', 'homing']) {
    await chooseBall(page, `ball-${id}`);
    await swing(page, 0.3);
    // the shot in flight: a frame near its landing (the split after its apex)
    const seen = await page.evaluate(() => {
      const g = window.game!,
        st = () => g.state() as { state: string; ball: { phase: string } | null; splits: unknown[] };
      let splits = 0,
        landedRest = false,
        n = 0;
      for (; n < 1200 && st().ball?.phase !== 'flight'; n++) g.step(1, false);
      for (; n < 1500 && st().ball?.phase === 'flight'; n++) {
        g.step(1, false);
        splits = Math.max(splits, st().splits.length);
      }
      // the step it came down: sticky is at rest then
      landedRest = st().ball?.phase === 'rest';
      g.step(1);
      return { splits, landedRest };
    });
    await page.screenshot({ path: `${EVIDENCE}/ball-${id}.png` });
    if (id === 'sticky') expect(seen.landedRest).toBe(true);
    if (id === 'split') expect(seen.splits).toBe(2);
    // consumed when struck
    expect((await walk(page)).inventory.balls[`ball-${id}`] ?? 0).toBe(0);
    await stepUntil(page, ['roam', 'address', 'holed', 'card'], 3600);
    const s = (await state(page)).state;
    if (s === 'holed' || s === 'card') {
      // holed: on to the next hole (the card, the draft's first offer, the flyover)
      await stepUntil(page, ['card'], 1800);
      await press(page, 'Enter');
      await stepUntil(page, ['draft', 'shop'], 600);
      await press(page, 'Space');
      await stepUntil(page, ['flyover', 'address'], 600);
      if ((await state(page)).state === 'flyover') await press(page, 'Space');
      await stepUntil(page, ['address'], 600);
    }
    if (s === 'roam') {
      await press(page, 'Space');
      await press(page, 'Space');
      await stepUntil(page, ['address'], 900);
    }
  }
  expect(errors).toEqual([]);
});
