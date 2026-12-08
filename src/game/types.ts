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

/** A hole's look (Arcade's acts): the ground palette, trees, sky and terrain undulation. A hole
 * without one is `meadow`, the hand-made course's look. */
export type HoleStyle = 'meadow' | 'links' | 'badlands';
export const HOLE_STYLES: readonly HoleStyle[] = ['meadow', 'links', 'badlands'];

/** Arcade's silly green on a hole (design/roguelite-scope.md 4.4); the greens branch runs it. */
export type GreenModifier = 'waves' | 'molehills' | 'tilt' | 'turntable' | 'ice';
export const GREEN_MODIFIERS: readonly GreenModifier[] = ['waves', 'molehills', 'tilt', 'turntable', 'ice'];

/** The kinds of thing a hole may place (design/arcade-contracts.md, Hole entities). */
export type EntityType = 'barrel' | 'trampoline' | 'sprinkler' | 'car_road' | 'gust_zone' | 'pickup' | 'enemy_spawn';
export const ENTITY_TYPES: readonly EntityType[] = ['barrel', 'trampoline', 'sprinkler', 'car_road', 'gust_zone', 'pickup', 'enemy_spawn'];

/** One placed thing on a hole: a hazard, a pickup or an enemy's spawn (the contract's shape). */
export interface HoleEntity {
  /** Unique within the hole. */
  id: string;
  type: EntityType;
  /** Metres, hole coordinates. */
  x: number;
  z: number;
  /** Radians, optional. */
  rot?: number;
  params?: Record<string, number | string | boolean | number[]>;
}

/** A hill (h > 0) or a hollow (h < 0) laid over the terrain: an ellipse of ground raised by h
 * metres at its centre, easing to nothing at its outline. `flat` (0 to 0.9) keeps that share of
 * the radius level at the full height: a plateau (a raised green, a tee on a ridge). A long thin
 * one is a ridge across the fairway. */
export interface Mound extends Ellipse {
  h: number;
  flat?: number;
}

/** A hole's shape in height (docs/course-format.md): the tee's and the green's ground raised (or
 * lowered) by `tee` and `green` metres, eased between them along the hole, and mounds. */
export interface Elevation {
  tee?: number;
  green?: number;
  mounds?: Mound[];
}

/** A boulder placed on a hole: centre and radius in metres. */
export interface HoleRock extends XZ {
  r: number;
}

/** A hole as data (data/holes/hole<n>.json; every field in docs/course-format.md). */
export interface Hole {
  number: number;
  par: number;
  /** A line about the hole for people reading the file; the game does not read it. */
  notes?: string;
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
  /** Hills, hollows, ridges and the tee's and green's heights; none: the gentle noise alone. */
  elevation?: Elevation;
  /** Boulders the ball ricochets off (and the golfer walks round). */
  rocks?: HoleRock[];
  /** The woods, when not forest.* from the config: how many trees are scattered, whether
   * the hole-1 thinning right of and behind the green applies, and clumps placed on purpose
   * (a dogleg's corner): n trees within r metres of (x, z), kept off the fairway. `trees` are
   * single trees placed by hand (planted after the rest); `remove` takes out every scattered
   * or clumped tree within r metres of a point (the editor's "remove tree"). A clump's `s`
   * scales its trees and `kind` makes them all pines or round trees (tall pines lining a
   * dogleg); `big` are specimen trees. */
  forest?: {
    count?: number;
    thinRight?: boolean;
    clusters?: (XZ & { r: number; n: number; s?: number; kind?: 'pine' | 'round' })[];
    trees?: XZ[];
    remove?: (XZ & { r: number })[];
    /** Specimen trees: `s` is the scale (a normal tree is 0.75 to 1.45; a big one 2 to 3). */
    big?: (XZ & { s: number; kind?: 'pine' | 'round' })[];
  };
  /** The look (Arcade's acts); none is `meadow`, exactly the hand-made look. */
  style?: HoleStyle;
  /** Arcade's silly green, shown on the tee; none for a plain green. */
  greenModifier?: GreenModifier;
  /** Hazards, pickups and enemy spawns placed on the hole (Arcade); none on a hand-made hole. */
  entities?: HoleEntity[];
  /** Free-form markers for the game (`boss`, the generator's `act`, `template`, `retries`). */
  params?: Record<string, number | string | boolean>;
}

/** A rock on the built course: where it stands (y the ground), its radius, and its collision
 * sphere's centre height (the sphere's radius is r; it sits partly buried). */
export interface Rock extends XYZ {
  r: number;
  cy: number;
  /** Placed on the hole (true) or scattered by the style (false). */
  placed: boolean;
  rot: number;
}

/** `dead`: a bare, branching tree (Badlands); its canopy is thin. */
export type TreeKind = 'pine' | 'round' | 'dead';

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
  /** Boulders and outcrops (the hole's and the style's scatter): the ball ricochets off them (none when absent). */
  rocks?: Rock[];
  seed: number;
  /** The bunkers' lips, for the ball (BallSim.setBunkerLips). */
  bunkerLips?: BunkerLip[];
  /** How much of the green's putting plane a point takes, 0 to 1 (all of it on the green,
   * easing out over the fringe; none by a bunker or the pond): a silly green's mask. */
  greenWeight?: (x: number, z: number) => number;
}
