// The `enemy_spawn` entity (design/arcade-contracts.md): params.kind names a plover, a gopher,
// a gaggle of geese or the groundskeeper. Its state is the bodies it made (plain data). They are
// made at the first step the session's EnemyHost is there (ctx.enemies), each with its own
// random stream from the hole's seed and its id, so the hazards' shared stream is not drawn
// from, and the same seed gives the same enemies. Pure: no browser.
import { CONFIG } from '../../config';
import type { EntityBehaviour, HoleEntity } from '../entities/types';
import { bodySnapshot, makeBody, rand } from './body';
import { applyHit } from './combat';
import { updateGoose } from './goose';
import { updateGopher } from './gopher';
import { mowerRoute, updateKeeper } from './groundskeeper';
import { updatePlover } from './plover';
import { ENEMY_KINDS, type EnemyBody, type EnemyHost, type EnemyKind } from './types';

const E = CONFIG['arcade.enemies'];

/** An enemy spawn in play. */
export interface SpawnState {
  kind: EnemyKind;
  bodies: EnemyBody[];
  /** The mower's route (the groundskeeper), else null. */
  route: number[] | null;
  /** The cells the mower has cut so far (the groundskeeper). */
  cut: number;
  ready: boolean;
}

/** The kind an entity names (a plover when it names none the game knows). */
export function spawnKind(e: HoleEntity): EnemyKind {
  const k = e.params?.kind;
  return ENEMY_KINDS.includes(k as EnemyKind) ? (k as EnemyKind) : 'plover';
}

/** The spawn's bodies, made from the host's seed. */
function init(s: SpawnState, e: HoleEntity, host: EnemyHost): void {
  s.ready = true;
  const hp = E[s.kind].hp;
  if (s.kind === 'goose') {
    const seedBody = makeBody('goose', e.x, e.z, hp, host.seed, e.id),
      n = E.goose.count[0] + Math.floor(rand(seedBody) * (E.goose.count[1] - E.goose.count[0] + 1));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(seedBody),
        b = makeBody('goose', e.x + Math.cos(a) * E.goose.spread, e.z + Math.sin(a) * E.goose.spread, hp, host.seed, `${e.id}#${i}`);
      b.aux = i;
      b.homeX = e.x;
      b.homeZ = e.z;
      s.bodies.push(b);
    }
    return;
  }
  const b = makeBody(s.kind, e.x, e.z, hp, host.seed, e.id);
  s.bodies.push(b);
  if (s.kind === 'groundskeeper') s.route = mowerRoute(e, host);
}

/** The enemy_spawn behaviour the registry runs. */
export const enemySpawn: EntityBehaviour<SpawnState> = {
  create(e) {
    return { kind: spawnKind(e), bodies: [], route: null, cut: 0, ready: false };
  },
  update(s, dt, ctx, e) {
    const host = ctx.enemies;
    if (!host) return;
    if (!s.ready) init(s, e, host);
    for (let i = 0; i < s.bodies.length; i++) {
      const b = s.bodies[i],
        id = s.bodies.length > 1 ? `${e.id}#${i}` : e.id;
      if (s.kind === 'plover') updatePlover(b, dt, host, id);
      else if (s.kind === 'gopher') updateGopher(b, dt, host, id);
      else if (s.kind === 'goose') updateGoose(b, dt, host, id, s.bodies);
      else updateKeeper(b, dt, host, id, { route: s.route! });
    }
    if (s.kind === 'groundskeeper') s.cut = host.mow.cuts.length;
  },
  // a boom ball's blast (docs/enemies.md): every body within the radius takes boom.damage,
  // thrown away from the blast (harder nearer it) and stunned; one beaten pays its coins
  blastParts(s, ctx, e, at, radius) {
    const host = ctx.enemies,
      B = E.boom,
      hit: string[] = [];
    if (!host) return hit;
    s.bodies.forEach((b, i) => {
      if (b.defeated || b.gone) return;
      const d = Math.hypot(b.x - at.x, b.z - at.z);
      if (d >= radius) return;
      const id = bodyId(e, s, i),
        near = 1 - d / radius,
        beaten = applyHit(b, at, { damage: B.damage, knock: B.knock * (0.4 + 0.6 * near), stun: B.stun, wear: 0 });
      hit.push(id);
      host.event({ type: 'hit', id, x: b.x, z: b.z, grade: 'good', defeated: beaten });
      if (beaten) host.event({ type: 'defeat', id, kind: b.kind, x: b.x, z: b.z, coins: E.coins[b.kind], blast: true });
    });
    return hit;
  },
  snapshot(s) {
    const r = (v: number) => Math.round(v * 1e4) / 1e4;
    const bodies = s.bodies.map(b => {
      const o = bodySnapshot(b);
      for (const k of Object.keys(o)) if (typeof o[k] === 'number') o[k] = r(o[k] as number);
      return o;
    });
    return { kind: s.kind, bodies, ...(s.route ? { route: s.route, leg: s.bodies[0]?.aux ?? 0, cut: s.cut } : {}) };
  },
};

/** A body's id as events and the hook name it (a gaggle's geese: `<id>#<n>`). */
export const bodyId = (e: HoleEntity, s: SpawnState, i: number): string => (s.bodies.length > 1 ? `${e.id}#${i}` : e.id);
