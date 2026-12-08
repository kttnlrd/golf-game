// Screenshots of the realistic golfer (docs/golfer-art.md): placing the tee, address with the
// driver, the top, impact, the finish, a far view, a close-up, walking, a putt's stroke and
// picking the ball out of the cup. A manual, seeded run stepped through window.game, the
// camera put on the golfer through <body data-golfercam> (src/view/play.ts).
// node tests/shots/golfer-shots.mjs <out dir> [swing|putt|lod|all] (IMPACT_VIEW=dtl: impact from behind)
// Opens dist-single/index.html (npm run build:single first) in Chrome via page-shot.sh --which,
// software WebGL.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [outDir = 'production/qa/evidence/golfer-art', which = 'all'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const exe = (() => {
  try {
    return execFileSync('bash', ['.claude/scripts/page-shot.sh', '--which'], { encoding: 'utf8' }).trim() || undefined;
  } catch {
    return undefined;
  }
})();
const browser = await chromium.launch({
  executablePath: exe,
  args: ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader'],
});
const log = [];
async function open(query) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.text()));
  await page.goto(pathToFileURL(resolve('dist-single/index.html')).href + `?manual=1&seed=1&grass=off&${query}`);
  await page.waitForFunction(() => typeof window.game?.step === 'function' && document.body.dataset.ready === '1', null, { timeout: 120000 });
  await page.waitForFunction(() => document.body.dataset.golfer && document.body.dataset.golfer !== 'loading', null, { timeout: 120000 });
  const kind = await page.evaluate(() => document.body.dataset.golfer);
  if (kind !== 'realistic') throw new Error(`golfer: ${kind} ${errors.join(' | ')}`);
  await page.evaluate(() => {
    window.game.click('diff-casual');
    window.game.click('text=Tee off');
  });
  return { page, errors };
}
const st = page => page.evaluate(() => window.game.state());
const step = (page, n = 1) => page.evaluate(k => window.game.step(k, true), n);
const cam = (page, v) => page.evaluate(x => (document.body.dataset.golfercam = x), v);
/** A screenshot; with a view, the camera moves there first (one step: the view sets it). */
async function shot(page, name, view) {
  if (view) {
    await cam(page, view);
    await step(page, 1);
  } else await step(page, 0);
  await page.screenshot({ path: `${outDir}/${name}.png` });
  log.push(name);
}
/** Steps until the state is `s` (at most n steps); returns the steps taken. */
async function until(page, pred, n = 3000) {
  return page.evaluate(
    ([src, max]) => {
      const f = new Function('s', `return ${src}`);
      for (let i = 0; i < max; i++) {
        if (f(window.game.state())) return i;
        window.game.step(1, false);
      }
      return -1;
    },
    [pred, n],
  );
}
/** Holds the swing until the power reaches p, releases, taps accuracy in the middle; stops at
 * the downswing's start. */
async function swingTo(page, p, onTop) {
  await page.evaluate(() => window.game.hold('Space', true));
  await until(page, `s.meter.phase === 'power' && s.meter.power >= ${p}`, 900);
  if (onTop) await onTop();
  await page.evaluate(() => window.game.hold('Space', false));
  await step(page, 1);
  const s = await st(page);
  if (s.meter.phase === 'accuracy') {
    await until(page, `s.meter.marker >= -0.01 || s.meter.phase !== 'accuracy'`, 900);
    await page.evaluate(() => window.game.press('Space'));
  }
}

if (which === 'all' || which === 'swing') {
  const { page, errors } = await open('');
  await until(page, `s.state === 'flyover'`, 600);
  await page.evaluate(() => window.game.press('Space')); // skip the flyover
  await until(page, `s.state === 'address'`, 600);
  await step(page, 72);
  await shot(page, 'placing-tee', 'face');
  await step(page, 200);
  await shot(page, 'address-driver-dtl', 'dtl');
  await shot(page, 'address-driver-face', 'face');
  await shot(page, 'distance', 'far');
  await swingTo(page, 0.99, () => shot(page, 'top-dtl', 'dtl').then(() => shot(page, 'top-face', 'face')));
  // impact: the step the ball is struck (the camera already set)
  await cam(page, process.env.IMPACT_VIEW || 'face');
  await until(page, `s.state === 'downswing'`, 600);
  await until(page, `s.state !== 'downswing'`, 600);
  log.push(`impact clip: ${await page.evaluate(() => document.body.dataset.golferClip)}`);
  await shot(page, `impact-${process.env.IMPACT_VIEW || 'face'}`);
  await step(page, 30);
  await shot(page, 'finish-dtl', 'dtl');
  await shot(page, 'finish-face', 'face');
  // standing, watching the ball: the close-up of the face and clothes
  await step(page, 150);
  await shot(page, 'watching-ball', 'face');
  await shot(page, 'close-up', 'close');
  await until(page, `s.state === 'walk'`, 3000);
  await step(page, 50);
  await shot(page, 'walking', 'side');
  await step(page, 8);
  await shot(page, 'walking-2', 'side');
  log.push(`swing errors: ${JSON.stringify(errors)}`);
  await page.close();
}
if (which === 'all' || which === 'putt') {
  const { page, errors } = await open('putt=1.2');
  await until(page, `s.state === 'flyover'`, 600);
  await page.evaluate(() => window.game.press('Space'));
  await until(page, `s.state === 'address'`, 600);
  await step(page, 240);
  await shot(page, 'putt-address', 'dtl');
  const s0 = await st(page);
  const pin = s0.putt ? Math.max(0.035, s0.putt.pin) : 0.3;
  await swingTo(page, pin);
  await cam(page, 'face');
  await until(page, `s.state === 'downswing'`, 600);
  await until(page, `s.state !== 'downswing'`, 600);
  log.push(`putt impact clip: ${await page.evaluate(() => document.body.dataset.golferClip)}`);
  await shot(page, 'putt-stroke-face');
  await shot(page, 'putt-follow-through-dtl', 'dtl');
  const holed = await until(page, `s.state === 'holed' || s.state === 'walk' || s.state === 'address'`, 3000);
  const s1 = await st(page);
  log.push(`putt: ${s1.state} after ${holed}`);
  if (s1.state === 'holed') {
    await step(page, 75);
    await shot(page, 'picking-up-ball', 'face');
    await step(page, 25);
    await shot(page, 'picking-up-ball-2', 'face');
  }
  log.push(`putt errors: ${JSON.stringify(errors)}`);
  await page.close();
}
if (which === 'all' || which === 'lod') {
  // Low quality: the light mesh (LOD1)
  const { page, errors } = await open('quality=low');
  await until(page, `s.state === 'flyover'`, 600);
  await page.evaluate(() => window.game.press('Space'));
  await until(page, `s.state === 'address'`, 600);
  await step(page, 272);
  await shot(page, 'lod1-address-face', 'face');
  log.push(`lod errors: ${JSON.stringify(errors)}`);
  await page.close();
}
await browser.close();
writeFileSync(`${outDir}/shots.log`, log.join('\n') + '\n');
console.log(log.join('\n'));
