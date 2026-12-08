// The course: the holes as data (data/holes/hole<n>.json), played in order. Each file is
// imported, so every build inlines it, and checked against the format's schema on load;
// the course rules (validate.ts) run in the tests, `npm run validate:holes` and the build.
import type { Hole } from '../types';
import { HOLE_1 } from './hole1';
import { HOLE_2 } from './hole2';
import { HOLE_3 } from './hole3';

export const HOLES: readonly Hole[] = [HOLE_1, HOLE_2, HOLE_3];

export { holeLength } from './validate';
