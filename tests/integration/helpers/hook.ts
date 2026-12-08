// Opening the build for a manual, seeded run and stepping it through window.game (src/hook.ts):
// no wall-clock waits, so a check takes the same steps however slow software WebGL is.
import { expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The single-file build with grass off (software WebGL draws faster without it). */
export const buildUrl = (query: string): string => pathToFileURL(resolve('dist-single/index.html')).href + `?grass=off&${query}`;

/** Opens the build for a manual run (?manual=1&seed=1 unless the query names a seed) and waits
 * for window.game; returns the page and console errors as they come. */
export async function openManual(page: Page, query = ''): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(buildUrl(`manual=1&${/(^|&)seed=/.test(query) ? '' : 'seed=1&'}${query}`));
  await page.waitForFunction(() => typeof window.game?.step === 'function', null, { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  return errors;
}

/** The game's state(), typed loosely for checks. */
export interface GameState {
  state: string;
  hole: number;
  stroke: number;
  par: number;
  scores: (number | null)[];
  ball: { x: number; z: number; phase: string; toPin: number; atRest: boolean } | null;
  meter: { phase: string; power: number; marker: number };
  putt: { pin: number; oneStep: boolean } | null;
  [k: string]: unknown;
}

export const state = (page: Page): Promise<GameState> => page.evaluate(() => window.game!.state() as GameState);

/** Steps n times (1/60 s each), drawing once at the end unless draw is false. */
export const step = (page: Page, n = 1, draw = true): Promise<void> => page.evaluate(([k, d]) => window.game!.step(k, d), [n, draw] as const);

/** Steps until the game is in one of these states (drawing once there); the steps it took.
 * Fails the check if it is not there within max steps. */
export async function stepUntil(page: Page, states: string[], max = 3600): Promise<number> {
  const r = await page.evaluate(
    ([want, limit]) => {
      const g = window.game!,
        at = () => (g.state() as { state: string }).state;
      let n = 0;
      while (!want.includes(at()) && n < limit) {
        g.step(1, false);
        n++;
      }
      g.step(0);
      return { n, now: at() };
    },
    [states, max] as const,
  );
  expect(states, `still ${r.now} after ${r.n} steps`).toContain(r.now);
  return r.n;
}

/** A key pressed through the hook: down, one step, up (no browser input pipeline, so the
 * same under any load). */
export const press = (page: Page, code: string): Promise<void> => page.evaluate(c => window.game!.press(c), code);

/** A key held down (true) or let go (false) through the hook, no step. */
export const hold = (page: Page, code: string, on: boolean): Promise<void> => page.evaluate(([c, o]) => window.game!.hold(c, o), [code, on] as const);

/** A click on an element through the hook (by id, selector or text=): no actionability wait. */
export const click = (page: Page, target: string): Promise<void> => page.evaluate(t => window.game!.click(t), target);

/** Tee off with Enter and skip the flyover with Space: at address. */
export async function teeOff(page: Page): Promise<void> {
  await press(page, 'Enter');
  await stepUntil(page, ['flyover']);
  await press(page, 'Space');
  await stepUntil(page, ['address']);
}

/** A short putt (Space held 0.3 s), then on until the ball stops or drops: the state then. */
export async function shortPutt(page: Page): Promise<string> {
  await page.evaluate(() => window.game!.hold('Space', 18));
  await stepUntil(page, ['address', 'walk', 'roam', 'holed', 'replay', 'card', 'finished']);
  return (await state(page)).state;
}

/** Short putts until the ball drops (from ?putt=0.4 one is enough): then holed. */
export async function holeOut(page: Page): Promise<void> {
  for (let i = 0; i < 6 && (await shortPutt(page)) !== 'holed'; i++) {
    const st = (await state(page)).state;
    if (st === 'roam') await press(page, 'Space'); // Arcade: walk to the ball
    if (st === 'walk' || st === 'roam') await stepUntil(page, ['address']);
  }
  expect((await state(page)).state).toBe('holed');
}
