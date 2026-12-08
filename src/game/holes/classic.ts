// The ORIGINAL three holes (data/holes/classic/), unchanged: the physics and rules tests' fixed
// ground (their numbers and spots were worked out on these). The game plays HOLES (index.ts).
import type { Hole } from '../types';
import { HOLE_1 } from './hole1';
import { HOLE_2 } from './hole2';
import { HOLE_3 } from './hole3';

export const CLASSIC_HOLES: readonly Hole[] = [HOLE_1, HOLE_2, HOLE_3];
