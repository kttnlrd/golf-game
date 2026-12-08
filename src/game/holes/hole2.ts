// The ORIGINAL hole 2 (data/holes/classic/hole2.json), kept unchanged as the fixed ground the
// physics tests stand on: the golden numbers were recorded on it (tests/unit/golden.test.ts).
// The course the game plays is data/holes/hole<n>.json (src/game/holes/index.ts).
import raw from '../../../data/holes/classic/hole2.json';
import type { Hole } from '../types';
import { parseHole } from './validate';

export const HOLE_2: Hole = parseHole(raw, 'data/holes/classic/hole2.json');
