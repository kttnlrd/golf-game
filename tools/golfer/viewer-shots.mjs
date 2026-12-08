// Contact sheets of the golfer GLB's clips (check-only): a Vite server on the repo serves
// tools/golfer/viewer/, Chrome (software WebGL) draws each sheet.
//   node tools/golfer/viewer-shots.mjs <out dir> <glb path> [label] [clip:t1,t2,..] ...
// With no clip arguments, every clip at its key times (golfer.json markers) from front, side,
// back and three-quarter views.
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [outDir, glbArg, label = '', ...specs] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const glb = resolve(glbArg);
const metaPath = process.env.GOLFER_JSON ?? resolve('assets/golfer/golfer.json');
const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
const views = (process.env.VIEWS ?? 'front,side,back,q').split(',');
const server = await createServer({ root: resolve('.'), server: { port: 5199, strictPort: false, fs: { strict: false } }, logLevel: 'error', optimizeDeps: { entries: [] } });
await server.listen();
const port = server.config.server.port;
const exe = (() => {
  try {
    return execFileSync('bash', ['.claude/scripts/page-shot.sh', '--which'], { encoding: 'utf8' }).trim() || undefined;
  } catch {
    return undefined;
  }
})();
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 });
page.on('pageerror', e => console.error('pageerror', e.message));
await page.goto(`http://localhost:${server.config.server.port ?? port}/tools/golfer/viewer/index.html`);
await page.waitForFunction(() => window.ready === true, null, { timeout: 120000 });
const url = '/@fs/' + glb.replace(/\\/g, '/');
function keyTimes(name) {
  const c = meta.clips[name] ?? { duration: 0 };
  const m = c.markers ?? {};
  const ts = new Set([0]);
  for (const v of Object.values(m)) ts.add(v);
  if (!c.markers) for (const k of [0.25, 0.5, 0.75]) ts.add(+(c.duration * k).toFixed(3));
  ts.add(c.duration);
  if (name === "rest") return [0];
  return [...ts].sort((a, b) => a - b).slice(0, 6);
}
const jobs = specs.length
  ? specs.map(s => {
      const [clip, t] = s.split(':');
      return { clip, times: t ? t.split(',').map(Number) : keyTimes(clip) };
    })
  : Object.keys(meta.clips).map(clip => ({ clip, times: keyTimes(clip) }));
for (const j of jobs) {
  const r = await page.evaluate(o => window.sheet(o), { glb: url, clip: j.clip, times: j.times, views, skeleton: !!process.env.SKEL, lod: +(process.env.LOD ?? 0), label, focus: process.env.FOCUS, radius: +(process.env.RAD ?? 0.3), tile: (process.env.TILE ?? '240,320').split(',').map(Number) });
  await page.setViewportSize({ width: r.W, height: r.H });
  const file = `${outDir}/${label ? label + '-' : ''}${j.clip}${process.env.FOCUS ? '-' + process.env.FOCUS : ''}${process.env.LOD ? '-lod' + process.env.LOD : ''}.png`;
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: r.W, height: r.H } });
  console.log(file);
}
await browser.close();
await server.close();
