// Measures every sound's peak and loudness (tests/audio/level.ts) in a headless browser, no
// WebGL: node tests/audio/measure.mjs [--json]. Prints a table, grouped by role.
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

function browserPath() {
  const script = '.claude/scripts/page-shot.sh';
  if (!existsSync(script)) return process.env.PAGE_SHOT_BROWSER || undefined;
  const bash =
    process.platform === 'win32'
      ? [process.env.CLAUDE_CODE_GIT_BASH_PATH, join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe')].find(p => p && existsSync(p)) ?? 'bash'
      : 'bash';
  const r = spawnSync(bash, [script, '--which'], { encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : undefined;
}

const server = await createServer({ logLevel: 'error', server: { port: 0, host: '127.0.0.1' }, optimizeDeps: { noDiscovery: true, include: [] } });
await server.listen();
const { port } = server.httpServer.address();
const browser = await chromium.launch({ executablePath: browserPath(), args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', e => console.error('page error:', e.message));
  await page.goto(`http://127.0.0.1:${port}/tests/audio/level.html`);
  await page.waitForFunction(() => document.getElementById('out')?.textContent === 'ready', null, { timeout: 60_000 });
  const rows = await page.evaluate(() => window.measureAll());
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 1));
  else {
    console.log('| sound | role | kind | peak dBFS | loudness LUFS |\n|---|---|---|---|---|');
    for (const r of rows) console.log(`| ${r.name} | ${r.role} | ${r.kind} | ${r.peakDb} | ${r.lufs} |`);
  }
} finally {
  await browser.close();
  await server.close();
}
