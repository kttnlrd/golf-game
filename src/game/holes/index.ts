// The course: three holes, each as data (src/game/holes/hole<n>.ts), played in order.
import type { Hole } from '../types';
import { HOLE_1 } from './hole1';
import { HOLE_2 } from './hole2';
import { HOLE_3 } from './hole3';

export const HOLES: readonly Hole[] = [HOLE_1, HOLE_2, HOLE_3];

/** A hole's length in metres, as on a card: along the tee, the fairway's centre line and the pin. */
export function holeLength(hole: Hole): number {
  const path = [hole.tee, ...hole.fairway.points, hole.pin];
  let len = 0;
  for (let i = 1; i < path.length; i++) len += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  return len;
}
