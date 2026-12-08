// npm run perf:check: the fixed perf scenario (src/dev/perf.ts, ?perf=check) at each quality
// tier, in a headless browser against the dev server (the overlay and the scenario are
// dev-only; no build carries them). Writes production/qa/perf/perf-check.json: per tier, the
// title orbit's and the tee shot's address view's frame times (mean, p50, p95, max), fps, draw
// calls, triangles, geometries, textures and programs.
//
// HEADLESS NUMBERS ARE SWIFTSHADER (software WebGL on the CPU): they are NOT representative
// of a real GPU. Use them to compare tiers and commits on the same machine (draw calls and
// triangles are exact; frame times are relative), never as player frame rates.
//
// Seeded: Math.random and Date.now are fixed in the page, so the wind (seeded from Date.now)
// and anything random are the same every run. Usage: npm run perf:check [-- low high]
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const tiers = process.argv.slice(2).filter(t => ['low', 'medium', 'high'].includes(t));
if (!tiers.length) tiers.push('low', 'medium', 'high');

const exe = (() => {
  try {
    return execFileSync('bash', ['.claude/scripts/page-shot.sh', '--which'], { encoding: 'utf8' }).trim() || undefined;
  } catch {
    return process.env.PAGE_SHOT_BROWSER || undefined;
  }
})();

const server = await createServer({ server: { port: 5199, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  executablePath: exe,
  args: ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader'],
});

const report = {
  note: 'Headless Chromium with SwiftShader (software WebGL on the CPU). Frame times are NOT representative of real GPUs: compare tiers and commits on the same machine only. Draw calls and triangles are exact.',
  date: new Date().toISOString(),
  viewport: { width: 1280, height: 720 },
  scenario: 'hole 1: title orbit 3 s, Tee off, flyover skipped, address on the tee 4 s; Math.random and Date.now seeded; resolution adaptation off',
  tiers: {},
};

try {
  for (const tier of tiers) {
    const page = await browser.newPage({ viewport: report.viewport });
    await page.addInitScript(() => {
      let s = 12345;
      Math.random = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
      const t0 = 1765000000000;
      Date.now = () => t0;
    });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${base}?perf=check&quality=${tier}&hole=1`);
    await page.waitForFunction(() => window.__perfReport, null, { timeout: 300_000, polling: 500 });
    const r = await page.evaluate(() => window.__perfReport);
    report.renderer ??= r.renderer;
    report.tiers[tier] = { ...r.phases, ...(r.error ? { error: r.error } : {}), ...(errors.length ? { pageErrors: errors } : {}) };
    const a = r.phases.address;
    console.log(
      `${tier.padEnd(6)} address: ${a ? `${a.frameMs.mean} ms mean, ${a.frameMs.p95} ms p95, ${a.fps} fps, ${a.drawCalls.mean} draws, ${a.triangles.mean.toLocaleString()} tris, ratio ${a.pixelRatio}` : r.error}`,
    );
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}

const dir = resolve('production/qa/perf');
mkdirSync(dir, { recursive: true });
writeFileSync(resolve(dir, 'perf-check.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`wrote production/qa/perf/perf-check.json (SwiftShader: not representative of real GPUs)`);
