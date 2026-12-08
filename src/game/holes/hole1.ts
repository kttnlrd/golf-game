// Hole 1 as data: par 3, about 150 m, front-left bunker, pond right of the green.
import type { Hole } from '../types';

export const HOLE_1: Hole = {
  number: 1,
  par: 3,
  seed: 1931,
  tee: { x: 0, z: 0 },
  teeBox: { x: 0, z: 1.5, w: 9, d: 7 },
  pin: { x: 4, z: -150 },
  fairway: {
    points: [
      { x: 0, z: -18 },
      { x: 0.5, z: -60 },
      { x: 2.5, z: -100 },
      { x: 4, z: -132 },
    ],
    halfWidth: 13,
  },
  green: { x: 4, z: -150, rx: 13, rz: 11, rot: 0.15 },
  greenSlope: { back: 0.018, side: 0 },
  bunkers: [
    { x: -9.5, z: -139, rx: 6, rz: 3.8, rot: 0.5 },
    { x: 13, z: -163, rx: 4.5, rz: 3, rot: -0.3 },
  ],
  water: { x: 24, z: -138, rx: 10, rz: 19, rot: -0.15 },
  bounds: { minX: -45, maxX: 55, minZ: -200, maxZ: 20 },
};
