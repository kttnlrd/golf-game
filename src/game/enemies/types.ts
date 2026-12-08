// The enemies' shapes (design/roguelite-scope.md 4.6, design/arcade-contracts.md enemy_spawn):
// what an enemy is (a body with a mode and a clock), and what the session lets the enemies see
// and do on the hole (EnemyHost). Pure: no browser, no three.js.
import type { GolferBody } from '../golferBody';
import type { Surface, XZ } from '../types';
import type { WearCause } from '../arcade/wear';
import type { MowGrid } from './mow';

/** The four kinds an `enemy_spawn` names in params.kind. */
export type EnemyKind = 'plover' | 'gopher' | 'goose' | 'groundskeeper';
export const ENEMY_KINDS: readonly EnemyKind[] = ['plover', 'gopher', 'goose', 'groundskeeper'];

/** One enemy on the hole: plain data (the hook snapshots it). `mode` is its state machine's
 * state and `t` the seconds spent in it. */
export interface EnemyBody {
  kind: EnemyKind;
  x: number;
  z: number;
  /** Height above the ground (a plover in the air). */
  y: number;
  heading: number;
  /** A push from a hit (m/s), dying away. */
  vx: number;
  vz: number;
  mode: string;
  t: number;
  hp: number;
  /** Seconds of stun left (a perfect hit). */
  stun: number;
  /** Seconds before it may attack again. */
  cool: number;
  /** Where it lives (a plover circles it, a goose grazes there, a gopher's hole). */
  homeX: number;
  homeZ: number;
  /** Its own random stream's state (mulberry32), from the hole's seed. */
  rs: number;
  /** Seconds of the hit flash left (the views). */
  flash: number;
  /** Beaten this hole (flapping off, fleeing, parked): no longer acts or is hit. */
  defeated: boolean;
  /** Gone from the hole (off screen). */
  gone: boolean;
  /** Where it is heading for (a peck's or a gopher's target), else NaN. */
  tx: number;
  tz: number;
  /** A kind's own number: a plover's peck cooldown, a goose's place in its gaggle, the mower's
   * leg of its route. */
  aux: number;
  /** A kind's own angle or distance: a plover's place round its circle, the mower's distance
   * since its last cut. */
  phase: number;
}

/** What an enemy hears and can do: set on the entity world's ctx by the session each step. */
export interface EnemyHost {
  /** Enemies may attack, peck and move the ball: the walk (or roam) and combat, never at
   * address, in the swing or while a shot is in the air. */
  aggressive: boolean;
  /** Enemies may move at all (circling, chasing, mowing): aggressive, or the shot is under
   * way or settling. Not at address or in the swing. */
  moving: boolean;
  /** The golfer (the shared body). */
  readonly golfer: GolferBody;
  /** The ball at rest, or null (moving, or not on the hole). */
  ballRest: XZ | null;
  /** The pin. */
  readonly pin: XZ;
  /** The hole's surface at a point as play sees it (the mower's cuts included). */
  surfaceAt(x: number, z: number): Surface;
  /** Whether the ball could rest at a point (in bounds, not water, not lost, not on a slope it
   * would roll off). */
  restOk(x: number, z: number): boolean;
  /** Knocks the golfer toward `dir` (radians, yawDir's convention) at `strength` m/s. */
  knockGolfer(dir: number, strength: number): void;
  /** Moves the ball at rest to a point (a gopher's carry, a plover's peck). */
  moveBall(x: number, z: number): void;
  /** Durability loss for the club in hand (wear(club, 'enemy')). */
  wear(cause: WearCause, scale?: number): void;
  /** The hole's fairway centre line, tee to green (the mower's route is laid along it). */
  readonly line: readonly XZ[];
  /** The fairway's half width (m). */
  readonly halfWidth: number;
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** The hole's seed: each enemy's own random stream is drawn from it and the enemy's id. */
  readonly seed: number;
  /** The mower's cuts (one per hole). */
  readonly mow: MowGrid;
  /** Tells the views and the session (sounds, banners, coins). */
  event(e: EnemyEvent): void;
}

/** An enemy's moment for the views and the session. */
export type EnemyEvent =
  | { type: 'swoop'; id: string; x: number; z: number }
  | { type: 'peck'; id: string; x: number; z: number; ball: boolean }
  | { type: 'pop'; id: string; x: number; z: number }
  | { type: 'moveBall'; id: string; x: number; z: number }
  | { type: 'honk'; id: string; x: number; z: number }
  | { type: 'goose'; id: string; x: number; z: number }
  | { type: 'runOver'; id: string; x: number; z: number }
  /** The club came through and hit nothing. */
  | { type: 'whiff'; x: number; z: number }
  | { type: 'hit'; id: string; x: number; z: number; grade: 'perfect' | 'good'; defeated: boolean }
  /** Beaten (by the club; `blast`: by a boom ball, the session pays its coins then). */
  | { type: 'defeat'; id: string; kind: EnemyKind; x: number; z: number; coins: number; blast?: boolean }
  | { type: 'spawn'; id: string; kind: EnemyKind; x: number; z: number };
