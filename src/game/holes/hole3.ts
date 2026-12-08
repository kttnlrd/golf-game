// The ORIGINAL hole 3 (data/holes/classic/hole3.json), kept unchanged as the fixed ground the
// physics tests stand on: the golden numbers were recorded on it (tests/unit/golden.test.ts).
// The course the game plays is data/holes/hole<n>.json (src/game/holes/index.ts).
import raw from '../../../data/holes/classic/hole3.json';
import type { Hole } from '../types';
import { parseHole } from './validate';

export const HOLE_3: Hole = parseHole(raw, 'data/holes/classic/hole3.json');
