// Arcade's enemies (design/roguelite-scope.md 4.6): plovers, gophers, geese and the
// groundskeeper, each a simple state machine on the hole's fixed substep, and combat on the
// swing meter. They live in the hole's entity world as `enemy_spawn` entities (registered
// here); the session gives them an EnemyHost (what they see and may do) each step. Described
// in docs/enemies.md. Pure: no browser, no three.js.
import { registerEntity } from '../entities/registry';
import { enemySpawn } from './spawn';

registerEntity('enemy_spawn', enemySpawn);

export { applyHit, engaged, foes, gradeHit, hitEffect, hittable, nearestFoe, reachOf, type Foe, type HitGrade } from './combat';
export { createDirector, directorStep, kindsFor, spawnsDue, type Director } from './director';
export { MowGrid, STRIPES, stripePhysics } from './mow';
export { enemySpawn, spawnKind, type SpawnState } from './spawn';
export type { EnemyBody, EnemyEvent, EnemyHost, EnemyKind } from './types';
