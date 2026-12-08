// Hole 1: its data is data/holes/hole1.json (the format: docs/course-format.md).
import raw from '../../../data/holes/hole1.json';
import type { Hole } from '../types';
import { parseHole } from './validate';

export const HOLE_1: Hole = parseHole(raw, 'data/holes/hole1.json');
