// Arcade test holes (data/arcade-test/arcade-test-<n>.json): hole 1 copied with hazards and
// silly greens placed for checks and screenshots, played with ?mode=arcade&hole=test<n>. They
// are not the course: the build does not list them, and the unit tests validate them.
import raw1 from '../../../data/arcade-test/arcade-test-1.json';
import raw2 from '../../../data/arcade-test/arcade-test-2.json';
import raw3 from '../../../data/arcade-test/arcade-test-3.json';
import raw4 from '../../../data/arcade-test/arcade-test-4.json';
import type { GreenModifierKind } from '../sillyGreens';
import type { Hole } from '../types';
import { parseHole } from './validate';

export const ARCADE_TEST_HOLES: readonly Hole[] = [
  parseHole(raw1, 'data/arcade-test/arcade-test-1.json'),
  parseHole(raw2, 'data/arcade-test/arcade-test-2.json'),
  parseHole(raw3, 'data/arcade-test/arcade-test-3.json'),
  // the enemies' test hole (the enemies branch): one of each kind
  parseHole(raw4, 'data/arcade-test/arcade-test-4.json'),
];

/** The test course for ?hole=test<n>, its first hole's index, each green swapped for `green`
 * when given (?green=waves|molehills|tilt|turntable|ice|none); null for any other ?hole=. */
export function arcadeTestCourse(hole: string | null, green?: string | null): { holes: Hole[]; first: number } | null {
  const m = /^test(\d+)$/.exec(hole ?? '');
  if (!m) return null;
  const first = Math.min(ARCADE_TEST_HOLES.length, Math.max(1, Number(m[1]))) - 1,
    holes = ARCADE_TEST_HOLES.map(h => {
      if (!green) return h;
      const { greenModifier: _, ...rest } = h;
      return green === 'none' ? rest : { ...rest, greenModifier: green as GreenModifierKind };
    });
  return { holes, first };
}
