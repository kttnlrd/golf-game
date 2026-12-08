// Shared types for the game's rules. No browser in here.
import type { BunkerLip } from './bunkerLip';

/** What the ground is at a point. */
export type Surface = 'tee' | 'fairway' | 'rough' | 'bunker' | 'green' | 'water' | 'ob';

export interface XZ {
  x: number;
  z: number;
}

export interface XYZ {
  x: number;
  y: number;
  z: number;
}

/** A rotated ellipse on the ground (green, bunker, pond). */
export interface Ellipse extends XZ {
  rx: number;
  rz: number;
  rot?: number;
}

/** A hole as data. */
export interface Hole {
  number: number;
  par: number;
  seed: number;
  tee: XZ;
  teeBox: XZ & { w: number; d: number };
  pin: XZ;
  fairway: { points: XZ[]; halfWidth: number };
  green: Ellipse;
  /** The green's tilt: rise per metre toward its back (along the approach) and toward the
   * right of the approach. 0.018 is a 1.8 % back-to-front slope. */
  greenSlope: { back: number; side: number };
  /** The bunkers; `lip` is the wall on the outline in metres (default bunkerLip.height). */
  bunkers: (Ellipse & { lip?: number })[];
  /** The pond, or null for a hole with no water. */
  water: Ellipse | null;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** The woods, when not forest.* from the config: how many trees are scattered, whether
   * the hole-1 thinning right of and behind the green applies, and clumps placed on purpose
   * (a dogleg's corner): n trees within r metres of (x, z), kept off the fairway. */
  forest?: { count?: number; thinRight?: boolean; clusters?: (XZ & { r: number; n: number })[] };
}

export type TreeKind = 'pine' | 'round';

/** A placed tree: also an obstacle for the ball (trunk cylinder, canopy sphere). */
export interface Tree extends XYZ {
  s: number;
  kind: TreeKind;
  rot: number;
  trunkRadius: number;
  trunkHeight: number;
  canopy: { y: number; radius: number };
}

export type HeightFn = (x: number, z: number) => number;
export type SurfaceFn = (x: number, z: number) => Surface;

/** The built course: one height function and one surface lookup for look and physics. */
export interface Course {
  hole: Hole;
  heightAt: HeightFn;
  surfaceAt: SurfaceFn;
  /** Whether (x, z) is over the pond: the ground there is under the water surface. */
  waterAt: (x: number, z: number) => boolean;
  /** The water surface's height (far below the ground on a hole with no water). */
  waterY: number;
  corridorDist: (x: number, z: number) => number;
  trees: Tree[];
  seed: number;
  /** The bunkers' lips, for the ball (BallSim.setBunkerLips). */
  bunkerLips?: BunkerLip[];
}
