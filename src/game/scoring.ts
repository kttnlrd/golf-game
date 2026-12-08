// Scoring words. No browser in here.
import type { Grade } from './meter';
import { maxStrokes } from './rules';

/** The result named from strokes and par: Hole in one!, Birdie!, Par, Bogey... */
export function resultName(strokes: number, par: number): string {
  if (strokes === 1) return 'Hole in one!';
  const d = strokes - par;
  return (
    ({
      '-3': 'Albatross!',
      '-2': 'Eagle!',
      '-1': 'Birdie!',
      0: 'Par',
      1: 'Bogey',
      2: 'Double bogey',
      3: 'Triple bogey',
    } as Record<string, string>)[d] ?? `+${d}`
  );
}

/** How the strike felt: the word under the meter and its style. */
export function strikeFeel(grade: Grade, accuracy: number): { word: string; cls: string } {
  if (grade === 'perfect') return { word: 'Perfect', cls: 'perfect' };
  const shape = accuracy < 0 ? (grade === 'good' ? 'slight draw' : 'hook') : grade === 'good' ? 'slight fade' : 'slice';
  return grade === 'good' ? { word: `Good · ${shape}`, cls: '' } : { word: `Miss · ${shape}`, cls: 'miss' };
}

/** A score against par as a card shows it: E (level), +2, -1. */
export function toParText(diff: number): string {
  return diff === 0 ? `E` : diff > 0 ? `+${diff}` : `−${-diff}`;
}

/** One hole's line on the scorecard. */
export interface CardHole {
  number: number;
  par: number;
  /** Strokes taken, or null when the hole is not played yet. */
  strokes: number | null;
  /** Birdie!, Par, Bogey... (null when not played). */
  result: string | null;
  /** Strokes against par (null when not played). */
  toPar: number | null;
  /** The hole's maximum score (double par: the player picks up there). */
  max: number;
  /** Whether the score is the maximum (picked up, or holed on the last stroke allowed). */
  capped: boolean;
}

/** The running scorecard: each hole, and the totals over the holes played so far. */
export interface Card {
  holes: CardHole[];
  /** Holes played. */
  played: number;
  /** Par of every hole on the card. */
  par: number;
  /** Par of the holes played. */
  parPlayed: number;
  /** Strokes over the holes played. */
  strokes: number;
  /** Strokes against par over the holes played. */
  toPar: number;
  /** Whether every hole is played. */
  finished: boolean;
}

/** The scorecard from the holes' pars and the strokes taken on each (null: not played). */
export function scoreCard(holes: readonly { number: number; par: number }[], scores: readonly (number | null)[]): Card {
  const rows: CardHole[] = holes.map((h, i) => {
    const max = maxStrokes(h.par),
      s = scores[i] === null || scores[i] === undefined ? null : Math.min(scores[i]!, max),
      capped = s !== null && s >= max;
    return {
      number: h.number,
      par: h.par,
      strokes: s,
      result: s === null ? null : capped ? `Max ${max}` : resultName(s, h.par),
      toPar: s === null ? null : s - h.par,
      max,
      capped,
    };
  });
  const played = rows.filter(r => r.strokes !== null),
    parPlayed = played.reduce((sum, r) => sum + r.par, 0),
    strokes = played.reduce((sum, r) => sum + (r.strokes ?? 0), 0);
  return {
    holes: rows,
    played: played.length,
    par: rows.reduce((sum, r) => sum + r.par, 0),
    parPlayed,
    strokes,
    toPar: strokes - parPlayed,
    finished: played.length === rows.length,
  };
}
