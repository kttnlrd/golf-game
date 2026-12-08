// More enemies as the golfer dawdles (design/roguelite-scope.md 4.7 pace): each time the
// hole's pressure passes one of `pressure.spawnAt`, one more enemy comes, of a kind the hole's
// act has (the generator's act `enemyKinds`, by weight), `spawnRadius` metres from the golfer on
// ground a ball could rest on. Only while enemies may act (the walk, combat): never while he
// addresses the ball or a shot is under way. Its random numbers come from the hole's seed.
// Pure: no browser.
import { CONFIG } from '../../config';
import { hashSeed } from '../arcade/generator';
import type { EntityWorld } from '../entities/registry';
import { entityBehaviour } from '../entities/registry';
import type { HoleEntity } from '../entities/types';
import type { HoleStyle } from '../types';
import { between, rand } from './body';
import type { EnemyHost, EnemyKind } from './types';

const P = CONFIG['arcade.enemies'].pressure;

/** The kinds an act sends, by weight (the generator's), for a hole's style; Meadow's by default. */
export function kindsFor(style: HoleStyle | undefined): Record<string, number> {
  const acts = CONFIG.arcade.generator.acts as { style: string; enemyKinds: Record<string, number> }[];
  return (acts.find(a => a.style === style) ?? acts[0]).enemyKinds;
}

/** The extra spawns so far and their stream (plain data). */
export interface Director {
  spawned: number;
  rs: number;
}

export const createDirector = (seed: number): Director => ({ spawned: 0, rs: hashSeed(seed, 'pressure') >>> 0 });

/** The thresholds passed at a pressure: how many extra enemies there should be. */
export const spawnsDue = (pressure: number): number => P.spawnAt.filter(t => pressure >= t - 1e-9).length;

/** Brings in the enemies due at this pressure (one a step at most); returns the new entity or
 * null. */
export function directorStep(d: Director, world: EntityWorld, host: EnemyHost, pressure: number, style: HoleStyle | undefined): HoleEntity | null {
  if (!host.aggressive || d.spawned >= spawnsDue(pressure)) return null;
  const table = Object.entries(kindsFor(style)),
    total = table.reduce((t, [, w]) => t + w, 0);
  let pick = rand(d) * total,
    kind = table[0][0] as EnemyKind;
  for (const [k, w] of table) {
    if ((pick -= w) < 0) {
      kind = k as EnemyKind;
      break;
    }
  }
  const g = host.golfer;
  for (let k = 0; k < P.tries; k++) {
    const a = between(d, 0, Math.PI * 2),
      r = between(d, P.spawnRadius[0], P.spawnRadius[1]),
      x = Math.round((g.x + Math.cos(a) * r) * 100) / 100,
      z = Math.round((g.z + Math.sin(a) * r) * 100) / 100,
      s = host.surfaceAt(x, z);
    if ((s !== 'rough' && s !== 'fairway') || !host.restOk(x, z)) continue;
    d.spawned++;
    const def: HoleEntity = { id: `enemy-extra-${d.spawned}`, type: 'enemy_spawn', x, z, params: { kind, extra: true } },
      behaviour = entityBehaviour('enemy_spawn')!;
    world.live.push({ def, behaviour, state: behaviour.create(def, world.ctx) as Record<string, unknown> });
    host.event({ type: 'spawn', id: def.id, kind, x, z });
    return def;
  }
  // nowhere fit this time: it tries again next step (the stream has moved on)
  return null;
}
