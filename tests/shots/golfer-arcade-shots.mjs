// Screenshots of the realistic golfer in Arcade (docs/golfer-art.md): roaming, a fight's
// wind-up and strike, a knock's stagger, a pickup's stoop, each with the camera put on the
// golfer (<body data-golfercam>, src/view/play.ts) and once from the game's own camera.
// node tests/shots/golfer-arcade-shots.mjs <out dir>  (npm run build:single first)
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [outDir = 'production/qa/evidence/golfer-fix/after'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const exe = (() => {
  try {
    return execFileSync('bash', ['.claude/scripts/page-shot.sh', '--which'], { encoding: 'utf8' }).trim() || undefined;
  } catch {
    return undefined;
  }
})();
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [],
  log = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => m.type() === 'error' && errors.push(m.text()));
await page.goto(pathToFileURL(resolve('dist-single/index.html')).href + `?manual=1&seed=5&grass=off&mode=arcade&hole=test4`);
await page.waitForFunction(() => typeof window.game?.step === 'function' && document.body.dataset.ready === '1', null, { timeout: 120000 });
await page.waitForFunction(() => document.body.dataset.golfer && document.body.dataset.golfer !== 'loading', null, { timeout: 120000 });
if ((await page.evaluate(() => document.body.dataset.golfer)) !== 'realistic') throw new Error('golfer not realistic');
await page.evaluate(() => window.game.press('Enter'));
const cam = v => page.evaluate(x => (x ? (document.body.dataset.golfercam = x) : delete document.body.dataset.golfercam), v);
async function shot(name, view, frames = 2) {
  await cam(view);
  await page.evaluate(n => {
    for (let i = 0; i < n; i++) window.game.step(1);
  }, frames);
  await page.screenshot({ path: `${outDir}/${name}.png` });
  log.push(`${name}: ${await page.evaluate(() => document.body.dataset.golferClip ?? '')}`);
}
/** Plays on (the drive at 0.6, "To ball" in the roam; fights tapped when `fight`) until `until`. */
const run = (until, fight, max = 6000) =>
  page.evaluate(
    ([u, fight, max]) => {
      const g = window.game,
        st = () => g.state(),
        done = new Function('s', `return ${u}`);
      let n = 0;
      const one = () => (g.step(1, false), n++);
      for (let s = st(); n < max; s = st()) {
        if (done(s)) break;
        if (s.state === 'flyover') g.press('Space');
        else if (s.state === 'roam' && s.roam && !s.roam.auto && !s.roam.knocked) g.press('KeyT');
        else if (s.state === 'address' && s.meter.phase === 'idle' && s.ball) {
          const target = s.putt ? s.putt.pin : Math.min(1, (s.ball.toPin / s.carry) * 0.6);
          g.hold('Space', true);
          while (st().meter.power < Math.max(0.04, target) && st().meter.phase === 'power') one();
          g.hold('Space', false);
          one();
          while (st().meter.phase === 'accuracy' && st().meter.marker < -0.02) one();
          if (st().meter.phase === 'accuracy') g.press('Space');
        } else if (fight && s.state === 'combat' && s.meter.phase === 'idle' && !s.combat?.attack) {
          g.hold('Space', true);
        }
        one();
      }
      g.step(0);
      return { state: st().state, n };
    },
    [until, fight, max],
  );
await run(`s.state === 'roam'`, false);
await page.evaluate(() => {
  const g = window.game;
  g.hold('KeyW', true);
  g.step(40, false);
});
await shot('roam-walk-side', 'side');
await shot('roam-walk-game', null);
await page.evaluate(() => window.game.hold('KeyW', false));
// a fight: wind up (Space held), then the strike coming through
log.push(JSON.stringify(await run(`s.state === 'combat' && s.meter.phase === 'power' && s.meter.power > 0.7`, true)));
await shot('combat-windup-face', 'face');
await shot('combat-windup-dtl', 'dtl');
await page.evaluate(() => {
  const g = window.game,
    st = () => g.state();
  g.hold('Space', false);
  g.step(1, false);
  for (let i = 0; i < 200 && st().meter.phase === 'accuracy' && st().meter.marker < -0.02; i++) g.step(1, false);
  if (st().meter.phase === 'accuracy') g.press('Space');
  for (let i = 0; i < 200 && !(st().combat?.attack && st().combat.attack.t > 0.1); i++) g.step(1, false);
});
await shot('combat-strike-face', 'face', 1);
await shot('combat-strike-dtl', 'dtl', 0);
await shot('combat-strike-game', null, 0);
// a knock: stop fighting, wait for an enemy to knock him
const k = await page.evaluate(() => {
  const g = window.game,
    st = () => g.state();
  g.hold('Space', false);
  for (let i = 0; i < 3000; i++) {
    const s = st();
    if (s.roam?.knocked) return { i, state: s.state };
    g.step(1, false);
  }
  return { i: -1, state: st().state };
});
log.push(`knock: ${JSON.stringify(k)}`);
if (k.i >= 0) {
  await shot('stagger-face', 'face', 3);
  await shot('stagger-side', 'side', 3);
  await shot('stagger-game', null, 2);
}
log.push(`errors: ${JSON.stringify(errors)}`);
writeFileSync(`${outDir}/arcade-shots.log`, log.join('\n') + '\n');
console.log(log.join('\n'));
await browser.close();
