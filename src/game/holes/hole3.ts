// Hole 3: its data is data/holes/hole3.json (the format: docs/course-format.md).
import raw from '../../../data/holes/hole3.json';
import type { Hole } from '../types';
import { parseHole } from './validate';

export const HOLE_3: Hole = parseHole(raw, 'data/holes/hole3.json');
