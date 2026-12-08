// The running scorecard (course/golf-1 item 3): result names per hole, totals over the holes
// played, the score against par.
import { describe, expect, it } from 'vitest';
import { resultName, scoreCard, toParText } from '../../src/game/scoring';
import { HOLES } from '../../src/game/holes';

describe('the scorecard', () => {
  it('before any hole: nothing played, the course par', () => {
    const c = scoreCard(HOLES, [null, null, null]);
    expect(c.played).toBe(0);
    expect(c.par).toBe(12);
    expect(c.strokes).toBe(0);
    expect(c.toPar).toBe(0);
    expect(c.finished).toBe(false);
    expect(c.holes.map(h => h.result)).toEqual([null, null, null]);
  });

  it('after two holes: names, running total and score against par over the holes played', () => {
    const c = scoreCard(HOLES, [2, 5, null]);
    expect(c.holes.map(h => h.result)).toEqual(['Birdie!', 'Bogey', null]);
    expect(c.holes.map(h => h.toPar)).toEqual([-1, 1, null]);
    expect(c.played).toBe(2);
    expect(c.parPlayed).toBe(7);
    expect(c.strokes).toBe(7);
    expect(c.toPar).toBe(0);
    expect(c.finished).toBe(false);
  });

  it('the final card', () => {
    const c = scoreCard(HOLES, [3, 6, 4]);
    expect(c.holes.map(h => h.result)).toEqual(['Par', 'Double bogey', 'Birdie!']);
    expect(c.finished).toBe(true);
    expect(c.strokes).toBe(13);
    expect(c.toPar).toBe(1);
  });

  it('a hole in one, an eagle on the par 5, an albatross', () => {
    expect(resultName(1, 3)).toBe('Hole in one!');
    expect(resultName(3, 5)).toBe('Eagle!');
    expect(resultName(2, 5)).toBe('Albatross!');
    expect(resultName(9, 4)).toBe('+5');
  });

  it('score against par as text: E, +n, minus n', () => {
    expect(toParText(0)).toBe('E');
    expect(toParText(3)).toBe('+3');
    expect(toParText(-2)).toBe('−2');
  });
});
