// Screenshots for the putting evidence: the title, address on the tee (idle and while
// powering), and a putt on the green in both cameras (behind the ball, then top-down with V).
// node tests/shots/putting-shots.mjs <out dir> [tee|title|putt|all] [prefix]
// Opens dist-single/index.html (npm run build:single first) in Chrome via page-shot.sh --which,
// software WebGL. The putt is set up with ?putt=<metres> (ball placed that far from the pin).
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [outDir = 'test-results/shots', which = 'all', prefix = ''] = process.argv.slice(2);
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
const page_ = async (query = '') => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await page.goto(pathToFileURL(resolve('dist-single/index.html')).href + query);
  await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 120000 });
  return { page, errors };
};
const shot = (page, name) => page.screenshot({ path: `${outDir}/${prefix}${name}.png` });
const teeOff = async page => {
  await page.click('#play');
  await page.waitForFunction(() => document.getElementById('title').classList.contains('hidden'), null, { timeout: 120000 });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => /\d/.test(document.getElementById('p-dist').textContent), null, { timeout: 120000 });
  await page.waitForTimeout(1500);
};

if (which === 'all' || which === 'title') {
  const { page, errors } = await page_();
  await page.waitForTimeout(1000);
  await shot(page, 'title');
  console.log('title errors', errors);
  await page.close();
}
if (which === 'all' || which === 'tee') {
  const { page, errors } = await page_();
  await teeOff(page);
  await shot(page, 'tee-address');
  await page.keyboard.down('Space');
  await page.waitForFunction(() => Number(document.getElementById('p-value').textContent) >= 60, null, { timeout: 120000 });
  await page.waitForTimeout(300);
  await shot(page, 'tee-powering');
  await page.keyboard.up('Space');
  console.log('tee errors', errors);
  await page.close();
}
if (which === 'all' || which === 'putt') {
  const { page, errors } = await page_('?putt=' + (process.env.PUTT || 7));
  await teeOff(page);
  await shot(page, 'putt-behind');
  await page.keyboard.down('Space');
  await page.waitForFunction(() => document.getElementById('swing-label').textContent === 'Release', null, { timeout: 120000 });
  await page.waitForFunction(() => parseFloat(document.getElementById('p-value').textContent) >= 4, null, { timeout: 120000 });
  await shot(page, 'putt-powering');
  await page.keyboard.up('Space');
  await page.waitForTimeout(200);
  console.log('putt errors so far', errors);
  await page.close();
  const second = await page_('?putt=' + (process.env.PUTT || 7));
  await teeOff(second.page);
  await second.page.keyboard.press('KeyV');
  await second.page.waitForTimeout(2500);
  await shot(second.page, 'putt-topdown');
  console.log('topdown errors', second.errors);
  await second.page.close();
}
await browser.close();
