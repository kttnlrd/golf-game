// The hole entities' shapes (design/arcade-contracts.md): what a hole file places, and what a
// registered type does with it. Pure: no browser, no three.js.
import type { Rng } from '../rng';
import type { EntityType, HoleEntity, XYZ, XZ } from '../types';

// The format's entity types and the placed entity are the course format's (game/types.ts):
// one definition for the generator, the validator and the runtime. Pickups and enemy spawns
// belong to later branches (until registered, the runtime ignores them).
export { ENTITY_TYPES, type EntityType, type HoleEntity } from '../types';

/** A parameter's value in a hole file. */
export type EntityParam = number | string | boolean | number[];

/** What durability loss a hazard causes: the run's wear() causes (game/arcade/wear.ts). */
import type { WearCause } from '../arcade/wear';
import type { EnemyHost } from '../enemies/types';
export type { WearCause };

/** The ball as an entity sees it: BallSim satisfies this. A hazard may change position,
 * velocity, spin and phase (a launch is phase 'flight'). */
export interface BallBody {
  position: XYZ;
  velocity: XYZ;
  spin: XYZ;
  phase: string;
}

/** The golfer as an entity sees him: where he is, and whether he is standing at the ball
 * (address, the swing) or walking. `reach` is how far from his centre he touches things
 * (more when the club comes through). */
export interface GolferBody extends XZ {
  reach: number;
  /** Swinging the club this step (the strike): a barrel within reach is hit by the club. */
  club?: boolean;
}

/** What an entity hears and can do: the clock, the seeded random numbers, the ground, the
 * golfer, and the events and wear it can cause. */
export interface EntityCtx {
  /** Seconds since the hole's entities were made (the field's clock). */
  readonly time: number;
  /** Seeded from the session's RNG: the only randomness an entity may use. */
  readonly rng: Rng;
  /** The ground's height (the static course; entities stand off the green). */
  heightAt(x: number, z: number): number;
  /** Where the golfer is, or null (no golfer on the hole yet, or a replay). */
  readonly golfer: GolferBody | null;
  /** The ball at rest, or null when it is moving or not on the hole. */
  readonly restingBall: XZ | null;
  /** The ball while it is moving (a blast in update() reaches it), else null. */
  readonly ball: BallBody | null;
  /** The ball at rest as a body (a blast may knock it), else null. */
  readonly restBall: BallBody | null;
  /** A hazard set the ball at rest moving (the session plays it on, no stroke). */
  knock?(): void;
  /** Durability loss for the club in hand (the run branch injects it; absent: nothing). */
  wear?(cause: WearCause): void;
  /** Tells the views (sounds, particles, banners). */
  emit(e: EntityEvent): void;
  /** Every live entity of a type (a barrel's blast reaches the others). */
  others(type: EntityType): readonly LiveEntity[];
  /** Arcade's enemies: what the session lets them see and do (the enemies branch sets it each
   * step; absent: the enemy spawns stay still). */
  enemies?: EnemyHost;
}

/** An entity's moment for the views: a sound and its particles. */
export type EntityEvent =
  | { type: 'explosion'; id: string; x: number; y: number; z: number; strength: number }
  | { type: 'trampoline'; id: string; x: number; z: number; speed: number }
  | { type: 'car'; id: string; x: number; y: number; z: number; speed: number; part: 'roof' | 'side' }
  | { type: 'carry'; id: string; on: boolean }
  | { type: 'sprinkler'; id: string; on: boolean }
  | { type: 'gust'; id: string; on: boolean }
  /** The golfer is knocked by a blast from (x, z). */
  | { type: 'knock'; id: string; x: number; z: number; seconds: number }
  /** The golfer picked up a pickup (the walk branch): its kind and, for a ball, its item. */
  | { type: 'pickup'; id: string; kind: string; item?: string; x: number; z: number };

/** What a type does. `S` is its state: plain data (the hook snapshots it). */
export interface EntityBehaviour<S extends object = object> {
  /** The state for an entity placed on the hole. */
  create(e: HoleEntity, ctx: EntityCtx): S;
  /** One fixed step (1/240 s). */
  update(state: S, dt: number, ctx: EntityCtx, e: HoleEntity): void;
  /** Each substep the ball is moving, before it moves: true when this entity carries it (it
   * placed the ball itself; the ball is not simulated this substep). */
  carry?(state: S, ball: BallBody, ctx: EntityCtx, e: HoleEntity, dt: number): boolean;
  /** Each substep the ball is moving, after it moved: true when this entity changed it. */
  onBallContact?(state: S, ball: BallBody, ctx: EntityCtx, e: HoleEntity, from: XYZ): boolean;
  /** Each step the golfer is on the hole (and at the strike, with club set). */
  onGolferContact?(state: S, golfer: GolferBody, ctx: EntityCtx, e: HoleEntity): void;
  /** A boom ball's blast at `at` within `radius` (the walk branch's): what this entity does
   * (a barrel goes off). Absent: a hazard or enemy within the radius is cleared (out of play). */
  onBlast?(state: S, ctx: EntityCtx, e: HoleEntity, at: XZ, radius: number): void;
  /** A boom ball's blast for an entity whose parts move about (the enemies' bodies): checked
   * whatever the entity's own spot; returns the ids of the parts it hit. Takes precedence over
   * onBlast and the clearing. */
  blastParts?(state: S, ctx: EntityCtx, e: HoleEntity, at: XZ, radius: number): string[];
  /** The wind this entity adds at a point (m/s), or null. */
  windAt?(state: S, x: number, z: number, e: HoleEntity): XZ | null;
  /** A short state for the hook: positions and flags, numbers rounded by the caller. */
  snapshot?(state: S, e: HoleEntity): Record<string, unknown>;
}

/** An entity in play: its data, its type's behaviour and its state. */
export interface LiveEntity {
  def: HoleEntity;
  behaviour: EntityBehaviour;
  state: Record<string, unknown>;
  /** Cleared by a boom ball's blast (EntityWorld.blast): out of play, not drawn. */
  cleared?: boolean;
}
