// Arcade on the title for a new player: the first visit opens on Arcade, a kept choice wins,
// a test browser keeps Casual; the first-run tip is due once, only in an Arcade run when the
// player can act, and names the player's bindings.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { firstDifficulty } from '../../src/game/difficulty';
import { currentHintLabels } from '../../src/input/hub';
import { tipDue, tipLines } from '../../src/ui/firstTip';

describe('the difficulty the title opens on', () => {
  it('a first visit (nothing kept) opens on Arcade', () => {
    expect(CONFIG.difficulty.firstVisit).toBe('arcade');
    expect(firstDifficulty(null, false)).toBe('arcade');
    expect(firstDifficulty(undefined, false)).toBe('arcade');
    expect(firstDifficulty('nonsense', false)).toBe('arcade');
  });
  it('the last choice is kept, whatever it was', () => {
    for (const d of ['casual', 'real', 'arcade'] as const) {
      expect(firstDifficulty(d, false)).toBe(d);
      expect(firstDifficulty(d, true)).toBe(d);
    }
  });
  it('an automated browser with nothing kept keeps the original default', () => {
    expect(firstDifficulty(null, true)).toBe(CONFIG.difficulty.default);
    expect(CONFIG.difficulty.default).toBe('casual');
  });
});

describe('the first-run tip', () => {
  const base = { seen: false, automated: false, difficulty: 'arcade', inRun: true, state: 'address' };
  it('is due at the ball or on the walk in an Arcade run, never seen', () => {
    expect(tipDue(base)).toBe(true);
    expect(tipDue({ ...base, state: 'roam' })).toBe(true);
  });
  it('is not due once seen, in a test browser, outside Arcade or a run, or before the player can act', () => {
    expect(tipDue({ ...base, seen: true })).toBe(false);
    expect(tipDue({ ...base, automated: true })).toBe(false);
    expect(tipDue({ ...base, difficulty: 'casual' })).toBe(false);
    expect(tipDue({ ...base, inRun: false })).toBe(false);
    for (const state of ['title', 'loading', 'flyover', 'flight', 'combat', 'draft']) expect(tipDue({ ...base, state })).toBe(false);
  });
  it('names the walk, pickups, enemies and the bag with the bindings', () => {
    const L = currentHintLabels(),
      lines = tipLines(L);
    expect(lines.map(l => l.head)).toEqual(['Walk', 'Pickups', 'Enemies', 'Your bag']);
    expect(lines[0].text).toContain(L.move);
    expect(lines[2].text).toContain(L.swing);
    expect(lines[3].text).toContain(L.inventory);
    expect(tipLines({ ...L, pad: true })[0].text).toMatch(/stick/);
  });
});
