// The course engine (course-engine item 3): changing holes frees what the last hole made.
// window.courseEngine jumps between holes in the page (the same path as the scorecard's Next
// hole: free the world, build the next behind the loading card, tee off) and reads the GPU and
// scene counts. Holes 1, 2, 3, 1, 2, 3: each hole's counts on the second visit equal the first.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = (query: string) => pathToFileURL(resolve('dist-single/index.html')).href + `?${query}`;

type Counts = Record<string, number>;

/** Jumps to hole n (1-based), waits for its tee and a few drawn frames, and reads the counts. */
async function visit(page: Page, n: number): Promise<Counts> {
  await expect.poll(() => page.evaluate(k => window.courseEngine!.goToHole(k), n), { timeout: 60_000 }).toBe(true);
  await expect(page.locator('body')).toHaveAttribute('data-hole', String(n), { timeout: 120_000 });
  await expect(page.locator('body')).toHaveAttribute('data-state', /flyover|address/, { timeout: 120_000 });
  return page.evaluate(
    () =>
      new Promise<Counts>(done => {
        let frames = 0;
        const tick = () => (++frames < 5 ? requestAnimationFrame(tick) : done({ ...window.courseEngine!.resourceCounts() }));
        requestAnimationFrame(tick);
      }),
  );
}

test('holes 1-2-3-1-2-3: the resource counts come back to the same numbers each cycle', async ({ page }) => {
  test.setTimeout(600_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(build('hole=1&grass=low'));
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1', { timeout: 120_000 });
  await page.waitForFunction(() => !!window.courseEngine, null, { timeout: 30_000 });

  const seen: Counts[] = [];
  for (const n of [1, 2, 3, 1, 2, 3]) seen.push(await visit(page, n));
  console.log('resource counts per visit (holes 1 2 3 1 2 3):\n' + seen.map((c, i) => `  hole ${(i % 3) + 1}: ${JSON.stringify(c)}`).join('\n'));

  for (let i = 0; i < 3; i++) expect(seen[i + 3], `hole ${i + 1}, second visit`).toEqual(seen[i]);
  // something was counted, and each hole frees its two billboard targets before the next makes two
  expect(seen[0].geometries).toBeGreaterThan(10);
  expect(seen[0].textures).toBeGreaterThan(3);
  for (const c of seen) expect(c.renderTargets).toBe(2);
  expect(errors).toEqual([]);
});
