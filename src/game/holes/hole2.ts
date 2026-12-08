// Hole 2 as data: par 4, about 335 m, a dogleg right. The drive goes straight for about
// 220 m to the corner, where a bunker waits through the fairway and a clump of trees guards
// the inside, so the corner cannot be cut; the second shot turns right to a green guarded
// front-left and back-right. No water.
import type { Hole } from '../types';

export const HOLE_2: Hole = {
  number: 2,
  par: 4,
  seed: 2417,
  tee: { x: 0, z: 0 },
  teeBox: { x: 0, z: 1.5, w: 9, d: 7 },
  pin: { x: 100, z: -292 },
  fairway: {
    points: [
      { x: 0, z: -30 },
      { x: -2, z: -110 },
      { x: 2, z: -185 },
      { x: 18, z: -228 },
      { x: 55, z: -262 },
      { x: 82, z: -280 },
    ],
    halfWidth: 15,
  },
  green: { x: 100, z: -292, rx: 14, rz: 11, rot: 0.55 },
  greenSlope: { back: 0.017, side: 0.004 },
  bunkers: [
    // fairway bunkers: through the corner (outside) and on its inside edge
    { x: 7, z: -248, rx: 7.5, rz: 3.6, rot: 0.7 },
    { x: 34, z: -229, rx: 5, rz: 3, rot: 0.75 },
    // greenside: front left and back right
    { x: 88, z: -296, rx: 5, rz: 3.2, rot: -0.9 },
    { x: 115, z: -292, rx: 4.5, rz: 3, rot: -0.9 },
  ],
  water: null,
  bounds: { minX: -45, maxX: 140, minZ: -325, maxZ: 20 },
  forest: {
    count: 250,
    thinRight: false,
    // the corner: trees on the inside of the dogleg
    clusters: [
      { x: 34, z: -196, r: 13, n: 16 },
      { x: 50, z: -172, r: 16, n: 22 },
      { x: 66, z: -218, r: 11, n: 12 },
      { x: 38, z: -140, r: 12, n: 10 },
    ],
  },
};
