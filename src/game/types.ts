// Shared types for the game's rules. No browser in here.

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
  bunkers: Ellipse[];
  water: Ellipse;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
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
  waterY: number;
  corridorDist: (x: number, z: number) => number;
  trees: Tree[];
  seed: number;
}

/**
 * Objects the code builds field by field and passes around loosely (typing still to do;
 * the grow record lists each use).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Loose = any;
