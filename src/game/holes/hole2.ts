// Hole 2: its data is data/holes/hole2.json (the format: docs/course-format.md).
import raw from '../../../data/holes/hole2.json';
import type { Hole } from '../types';
import { parseHole } from './validate';

export const HOLE_2: Hole = parseHole(raw, 'data/holes/hole2.json');
