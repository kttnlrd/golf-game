// Combat on the swing meter (design/roguelite-scope.md 4.6): when an enemy comes within
// `engageRange` on the walk, the swing becomes an attack. Hold winds up (the meter's power),
// release, then tap as the marker sweeps: the tap's timing is the hit (the club's accuracy
// zone reads it, as for a shot). Perfect: a hit that stuns for `stunSeconds` and costs half the
// wear; good: a hit at full wear; a miss whiffs (nothing hit, no wear). A hit lands on the
// nearest enemy in reach: damage and knockback from the club's combat stats (Spiked Grip,
// Weighted Head), knockback growing with the wind-up. Pure: no browser.
import { CONFIG } from '../../config';
import type { EntityWorld } from '../entities/registry';
import type { ClubStats } from '../arcade/modifiers';
import { BASE_STATS, scaleMarker } from '../arcade/modifiers';
import type { GolferBody } from '../golferBody';
import { headingTo, setMode } from './body';
import { gooseHittable } from './goose';
import { gopherHittable } from './gopher';
import { keeperHittable } from './groundskeeper';
import { ploverHittable } from './plover';
import { bodyId, type SpawnState } from './spawn';
import type { EnemyBody } from './types';

const E = CONFIG['arcade.enemies'],
  C = E.combat,
  ACC = CONFIG.accuracy;

export type HitGrade = 'perfect' | 'good' | 'miss';

/** An enemy as combat sees it: its body, its id, how far from the golfer. */
export interface Foe {
  id: string;
  body: EnemyBody;
  dist: number;
}

/** Whether a club can reach this enemy now (a plover low, a gopher up, any goose, the mower). */
export function hittable(b: EnemyBody): boolean {
  switch (b.kind) {
    case 'plover':
      return ploverHittable(b);
    case 'gopher':
      return gopherHittable(b);
    case 'goose':
      return gooseHittable(b);
    default:
      return keeperHittable(b);
  }
}

/** How far a swing reaches this enemy (the mower is big). */
export const reachOf = (b: EnemyBody): number => C.strikeRange + (b.kind === 'groundskeeper' ? E.groundskeeper.reachExtra : 0);

/** Every enemy on the hole, with its distance from a point. */
export function foes(world: EntityWorld, at: { x: number; z: number }): Foe[] {
  const out: Foe[] = [];
  for (const l of world.live) {
    if (l.def.type !== 'enemy_spawn') continue;
    const s = l.state as unknown as SpawnState;
    s.bodies.forEach((b, i) => out.push({ id: bodyId(l.def, s, i), body: b, dist: Math.hypot(b.x - at.x, b.z - at.z) }));
  }
  return out;
}

/** The nearest enemy a swing could hit from here (within its reach `extra` metres more), or
 * null. Ties go to the first on the hole. */
export function nearestFoe(world: EntityWorld, at: { x: number; z: number }, extra = 0): Foe | null {
  let best: Foe | null = null;
  for (const f of foes(world, at)) if (hittable(f.body) && f.dist <= reachOf(f.body) + extra && (!best || f.dist < best.dist)) best = f;
  return best;
}

/** Whether a fight starts (or goes on): an enemy a club could hit within engageRange (or
 * leaveRange while fighting). */
export function engaged(world: EntityWorld, at: { x: number; z: number }, fighting: boolean): boolean {
  const range = fighting ? C.leaveRange : C.engageRange;
  return foes(world, at).some(f => hittable(f.body) && f.dist <= range + (f.body.kind === 'groundskeeper' ? E.groundskeeper.reachExtra : 0));
}

/** The tap's grade for a marker (-1 to 1), through the club's accuracy zone. */
export function gradeHit(marker: number, stats: ClubStats = BASE_STATS): HitGrade {
  const m = Math.abs(scaleMarker(marker, stats));
  return m <= ACC.perfect ? 'perfect' : m <= ACC.good ? 'good' : 'miss';
}

/** What a hit does: damage (hp lost), the push (m/s), the stun (s), and the wear's factor. A
 * miss: nothing. */
export function hitEffect(grade: HitGrade, power: number, stats: ClubStats = BASE_STATS): { damage: number; knock: number; stun: number; wear: number } {
  if (grade === 'miss') return { damage: 0, knock: 0, stun: 0, wear: 0 };
  return {
    damage: C.damage[grade] * stats.damage,
    knock: C.knockback * (0.5 + 0.5 * Math.min(1, power)) * stats.knockback,
    stun: grade === 'perfect' ? C.stunSeconds : 0,
    wear: grade === 'perfect' ? C.perfectWear : 1,
  };
}

/** Lands a hit on an enemy from the golfer: hp down, pushed away from him, flashed, stunned on
 * a perfect; at 0 hp it is beaten (a plover flaps off at any hit). True when beaten. */
export function applyHit(b: EnemyBody, golfer: Pick<GolferBody, 'x' | 'z'>, fx: ReturnType<typeof hitEffect>): boolean {
  const away = headingTo(golfer.x, golfer.z, b.x, b.z),
    push = b.kind === 'groundskeeper' ? fx.knock * 0.15 : fx.knock;
  b.vx += Math.sin(away) * push;
  b.vz -= Math.cos(away) * push;
  b.flash = C.flashSeconds;
  b.hp = Math.max(0, b.hp - fx.damage);
  if (b.kind === 'plover' || b.hp <= 1e-9) {
    b.defeated = true;
    b.stun = 0;
    setMode(b, b.kind === 'groundskeeper' ? 'stopped' : b.kind === 'gopher' ? 'bonked' : 'flee');
    return true;
  }
  b.stun = Math.max(b.stun, fx.stun);
  return false;
}
