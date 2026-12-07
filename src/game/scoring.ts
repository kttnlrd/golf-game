// Scoring words. No browser in here.
import type { Grade } from './meter';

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
