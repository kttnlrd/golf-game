// Arcade enemies in the built game, driven through window.game (?manual=1): on the enemies'
// test hole (?mode=arcade&hole=test4) a plover swoops at the golfer walking "To ball" in the roam, a fight on the
// swing meter, a perfect tap that stuns a goose, the geese knocking the golfer; on a generated
// Badlands boss hole (?gen=<seed>&hole=9) the groundskeeper's mower re-cuts the hole along its
// telegraphed route. Screenshots in production/qa/evidence/arcade-enemies/. The hole change
// still frees what the enemies made. Hook-driven and short: other checks share the CPU.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { openManual, press, step, stepUntil } from './helpers/hook';

const OUT = 'production/qa/evidence/arcade-enemies';
mkdirSync(OUT, { recursive: true });

type Body = { kind: string; x: number; z: number; y: number; mode: string; hp: number; stun: number; defeated: boolean };
type Ent = { id: string; type: string; kind?: string; bodies?: Body[]; route?: number[]; cut?: number };
type S = {
  state: string;
  meter: { phase: string; power: number; marker: number };
  putt: { pin: number } | null;
  ball: { toPin: number; phase: string } | null;
  carry: number;
  entities: Ent[];
  golfer: { x: number; z: number; state: string };
  combat: { attack: { grade: string; struck: boolean; target: string | null } | null } | null;
  mowed: number;
  roam: { auto: boolean; knocked: boolean } | null;
};
const shot = (page: Page, name: string) => page.screenshot({ path: `${OUT}/${name}.png` });

/** In the page: the test golfer plays on (shots at `short` of the way, attacks tapped at
 * `tapAt` on the marker) until `until` (a predicate on state()) holds; then draws. Returns the
 * state and the steps taken. */
function drive(opts: { until: string; short: number; tapAt: number; max: number; attack: boolean }): { s: S; n: number } {
  const g = window.game!,
    st = () => g.state() as S,
    until = new Function('s', `return ${opts.until}`) as (s: S) => boolean;
  let n = 0;
  const one = () => (g.step(1, false), n++);
  for (let s = st(); n < opts.max; s = st()) {
    if (until(s)) break;
    if (s.state === 'flyover') g.press('Space');
    // the free roam: "To ball" (again after a knock stops it)
    else if (s.state === 'roam' && s.roam && !s.roam.auto && !s.roam.knocked) g.press('KeyT');
    else if (s.state === 'address' && s.meter.phase === 'idle' && s.ball) {
      const target = s.putt ? s.putt.pin : Math.min(1, (s.ball.toPin / s.carry) * opts.short);
      g.hold('Space', true);
      while (st().meter.power < Math.max(0.04, target) && st().meter.phase === 'power') one();
      g.hold('Space', false);
      one();
      while (st().meter.phase === 'accuracy' && st().meter.marker < -0.02) one();
      if (st().meter.phase === 'accuracy') g.press('Space');
    } else if (opts.attack && s.state === 'combat' && s.meter.phase === 'idle' && !s.combat?.attack) {
      g.hold('Space', true);
      while (st().meter.power < 0.75 && st().meter.phase === 'power') one();
      g.hold('Space', false);
      one();
      while (st().meter.phase === 'accuracy' && st().meter.marker < opts.tapAt) one();
      if (st().meter.phase === 'accuracy') g.press('Space');
    }
    one();
  }
  g.step(0);
  return { s: st(), n };
}

const run = (page: Page, until: string, o: Partial<{ short: number; tapAt: number; max: number; attack: boolean }> = {}) =>
  page.evaluate(drive, { until, short: o.short ?? 0.6, tapAt: o.tapAt ?? -0.02, max: o.max ?? 6000, attack: o.attack ?? true });

const bodies = (s: S, kind: string) => s.entities.filter(e => e.type === 'enemy_spawn').flatMap(e => e.bodies ?? []).filter(b => b.kind === kind);

test('Arcade enemies on test hole 4: a plover swoop, a perfect hit stuns a goose, geese knock the golfer', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = await openManual(page, 'mode=arcade&hole=test4&seed=5');
  await press(page, 'Enter');
  await stepUntil(page, ['flyover']);
  await step(page, 100);
  await shot(page, 'test4-flyover');
  // the drive, the walk: the plover leaves its circle and dives at him
  let r = await run(page, `s.entities.some(e => e.bodies && e.bodies.some(b => b.kind === 'plover' && b.mode === 'swoop' && b.y < 2.2 && b.y < 1.7 && Math.hypot(b.x - s.golfer.x, b.z - s.golfer.z) < 2.6))`, { attack: false });
  expect(r.s.state).toMatch(/roam|walk|combat/);
  await shot(page, 'plover-swoop');
  // the fight: hold to wind up, release, tap the timing; the geese come; a perfect tap stuns
  r = await run(page, `s.state === 'combat' && s.entities.some(e => e.bodies && e.bodies.some(b => b.kind === 'goose' && b.stun > 2.2))`, { tapAt: -0.02 });
  expect(r.s.state).toBe('combat');
  await step(page, 4);
  await shot(page, 'goose-perfect-stun');
  // the next attack taps late (good or a miss); then let the geese get at him: a knock
  r = await run(page, `s.golfer.state === 'knocked'`, { attack: false, max: 1200 });
  expect(r.s.golfer.state).toBe('knocked');
  await step(page, 6);
  await shot(page, 'geese-knock-golfer');
  // beat them all and walk on: the fight ends, the coins are paid
  r = await run(page, `s.state === 'address' || s.state === 'walk' || s.state === 'roam'`, { tapAt: -0.02 });
  expect(bodies(r.s, 'goose').filter(b => !b.defeated).length).toBeLessThan(bodies(r.s, 'goose').length);
  expect(errors).toEqual([]);
});

test('Arcade enemies: the groundskeeper mows a generated Badlands boss hole along his telegraphed route', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = await openManual(page, 'mode=arcade&gen=11&hole=9&seed=11');
  await press(page, 'Enter');
  await stepUntil(page, ['flyover', 'address']);
  // the drive and the walks: he mows while the golfer walks and the ball flies
  const r = await run(page, `s.mowed > 120 && s.state === 'address'`, { short: 0.45, max: 9000 });
  const keeper = r.s.entities.find(e => e.kind === 'groundskeeper')!;
  expect(keeper.route!.length).toBeGreaterThan(8);
  expect(keeper.cut).toBeGreaterThan(120);
  expect(r.s.mowed).toBe(keeper.cut);
  await step(page, 90);
  await shot(page, 'boss-mower-address');
  expect(errors).toEqual([]);
});

test('Arcade enemies: test holes 4-1-4-1, the resource counts come back the same', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = await openManual(page, 'mode=arcade&hole=test4');
  await press(page, 'Enter');
  await stepUntil(page, ['flyover']);
  const seen: Record<string, number>[] = [];
  for (const n of [4, 1, 4, 1]) {
    expect(await page.evaluate(k => window.courseEngine!.goToHole(k), n)).toBe(true);
    await step(page, 3);
    await stepUntil(page, ['flyover', 'address']);
    // on test 4, a walk with the enemies made (their meshes are built as they appear)
    if (n === 4) await run(page, `s.state === 'combat' || s.state === 'roam' || s.state === 'walk'`, { attack: false, max: 3000 });
    await step(page, 3);
    seen.push(await page.evaluate(() => ({ ...window.courseEngine!.resourceCounts() }) as unknown as Record<string, number>));
  }
  // test 4 again: the same scene objects (the GPU's geometry count follows which hidden parts,
  // stun stars, legs, smoke, were ever drawn, and the enemies move on during the flyover)
  const { geometries: g0, ...rest0 } = seen[0],
    { geometries: g2, ...rest2 } = seen[2];
  expect(rest2).toEqual(rest0);
  expect(Math.abs(g2 - g0)).toBeLessThanOrEqual(3);
  // and back on test 1 everything the enemies made is freed: exactly the same counts
  expect(seen[3]).toEqual(seen[1]);
  expect(errors).toEqual([]);
});
