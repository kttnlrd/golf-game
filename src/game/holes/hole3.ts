// Hole 3 as data: par 5, about 475 m, a gentle S. A long drive between fairway bunkers, a
// second shot laid up short of the pond that crosses the fairway about 380 to 400 m out (or
// a long carry over it), and a pitch to a green bunkered left and back right.
import type { Hole } from '../types';

export const HOLE_3: Hole = {
  number: 3,
  par: 5,
  seed: 3709,
  tee: { x: 0, z: 0 },
  teeBox: { x: 0, z: 1.5, w: 9, d: 7 },
  pin: { x: 12, z: -472 },
  fairway: {
    points: [
      { x: 0, z: -30 },
      { x: -8, z: -120 },
      { x: -22, z: -215 },
      { x: -18, z: -300 },
      { x: -5, z: -360 },
      { x: 5, z: -410 },
      { x: 10, z: -440 },
    ],
    halfWidth: 15,
  },
  green: { x: 12, z: -472, rx: 12, rz: 13, rot: 0.1 },
  greenSlope: { back: 0.016, side: -0.003 },
  bunkers: [
    { x: 3, z: -222, rx: 6, rz: 3.5, rot: 0.2 },
    { x: -37, z: -298, rx: 5, rz: 3.2, rot: -0.2 },
    { x: -2, z: -466, rx: 4, rz: 3, rot: 0.3 },
    { x: 25, z: -482, rx: 4.2, rz: 3, rot: -0.5 },
  ],
  water: { x: -2, z: -388, rx: 26, rz: 9, rot: 0.1 },
  bounds: { minX: -75, maxX: 65, minZ: -505, maxZ: 20 },
  forest: { count: 290, thinRight: false },
};
