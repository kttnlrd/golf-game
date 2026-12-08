// The course: the holes as data (data/holes/hole<n>.json), played in order. Each file is
// imported, so every build inlines it, and checked against the format's schema on load;
// the course rules (validate.ts) run in the tests, `npm run validate:holes` and the build.
// (hole1.ts … hole3.ts are the ORIGINAL three holes, kept for the physics tests.)
import raw1 from '../../../data/holes/hole1.json';
import raw2 from '../../../data/holes/hole2.json';
import raw3 from '../../../data/holes/hole3.json';
import type { Hole } from '../types';
import { parseHole } from './validate';

export const HOLES: readonly Hole[] = [parseHole(raw1, 'data/holes/hole1.json'), parseHole(raw2, 'data/holes/hole2.json'), parseHole(raw3, 'data/holes/hole3.json')];

export { holeLength } from './validate';
