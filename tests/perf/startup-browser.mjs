// Startup in a browser: the page's long tasks (main-thread blocks over 50 ms) from navigation
// until the game is ready and has drawn a few frames, and when Tee off first answers a click.
// node tests/perf/startup-browser.mjs <html file>...   (Chrome via page-shot.sh --which;
// software WebGL, so shader compiles are slower than on a GPU)
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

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
for (const file of process.argv.slice(2)) {
  for (let run = 0; run < 2; run++) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.addInitScript(() => {
      window.__long = [];
      new PerformanceObserver(l => {
        for (const e of l.getEntries()) window.__long.push([Math.round(e.startTime), Math.round(e.duration)]);
      }).observe({ type: 'longtask', buffered: true });
    });
    // grass off: in software WebGL every frame with grass is itself a long task, which would
    // hide the setup's own blocks (the original build reads ?grass= too)
    await page.goto(pathToFileURL(resolve(file)).href + '?grass=off', { waitUntil: 'commit' });
    await page.waitForSelector('#play', { state: 'visible' });
    // press Tee off as soon as it is on screen; how long until the page answers?
    const t0 = Date.now();
    await page.click('#play', { noWaitAfter: true });
    await page.waitForFunction(() => document.getElementById('title').classList.contains('hidden') || /Loading/.test(document.getElementById('play').textContent), null, { timeout: 120000, polling: 5 });
    const answered = Date.now() - t0;
    await page.waitForFunction(() => document.getElementById('title').classList.contains('hidden'), null, { timeout: 120000 });
    const started = Date.now() - t0,
      startedAt = await page.evaluate(() => performance.now());
    const r = await page.evaluate(() => ({ long: window.__long, ready: document.body.dataset.loadMs ?? '-' }));
    const before = r.long.filter(x => x[0] < startedAt);
    console.log(`${file} run ${run}: Tee off answered after ${answered} ms, round started after ${started} ms; long tasks until then: ${before.map(x => x[1]).join(', ')} ms; load() ${r.ready} ms`);
    await page.close();
  }
}
await browser.close();
