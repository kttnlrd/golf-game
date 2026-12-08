// The entity registry and the hole's live entities (design/arcade-contracts.md). Each type
// registers its behaviour once; a hole's entities are made from its data with the session's
// seeded RNG, stepped on the fixed step, and asked about the ball, the golfer and the wind.
// A type nobody registered (a pickup or an enemy spawn before their branches land) is left
// out with a warning. Pure: no browser, no three.js.
import type { Rng } from '../rng';
import type { XYZ, XZ } from '../types';
import type { BallBody, EntityBehaviour, EntityCtx, EntityEvent, EntityParam, EntityType, GolferBody, HoleEntity, LiveEntity, WearCause } from './types';

const REGISTRY = new Map<string, EntityBehaviour>();

/** Registers what a type does (a later call for the same type replaces it). */
export function registerEntity<S extends object>(type: EntityType, behaviour: EntityBehaviour<S>): void {
  REGISTRY.set(type, behaviour as unknown as EntityBehaviour);
}

/** The behaviour registered for a type, or undefined. */
export function entityBehaviour(type: string): EntityBehaviour | undefined {
  return REGISTRY.get(type);
}

/** A number parameter, else the fallback (a config value). */
export function numParam(e: HoleEntity, key: string, fallback: number): number {
  const v = e.params?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** A list-of-numbers parameter (a polyline), else []. */
export function listParam(e: HoleEntity, key: string): number[] {
  const v: EntityParam | undefined = e.params?.[key];
  return Array.isArray(v) ? v.filter(n => typeof n === 'number' && Number.isFinite(n)) : [];
}

export interface EntityWorldOptions {
  rng: Rng;
  heightAt(x: number, z: number): number;
  emit(e: EntityEvent): void;
  wear?(cause: WearCause): void;
  /** Where an unknown type is reported (default console.warn). */
  warn?(message: string): void;
}

/** A hole's entities in play. */
export class EntityWorld {
  readonly live: LiveEntity[] = [];
  /** Seconds of fixed steps so far. */
  time = 0;
  /** The types the hole named that nobody registered (left out). */
  readonly ignored: string[] = [];
  readonly ctx: EntityCtx & { golfer: GolferBody | null; restingBall: XZ | null; ball: BallBody | null; restBall: BallBody | null; time: number; knock?: () => void };

  constructor(defs: readonly HoleEntity[], opts: EntityWorldOptions) {
    const world = this;
    this.ctx = {
      time: 0,
      rng: opts.rng,
      heightAt: opts.heightAt,
      golfer: null,
      restingBall: null,
      ball: null,
      restBall: null,
      wear: opts.wear ? c => opts.wear!(c) : undefined,
      emit: opts.emit,
      others: type => world.live.filter(l => l.def.type === type),
    };
    const warn = opts.warn ?? (m => console.warn(m));
    for (const def of defs) {
      const behaviour = entityBehaviour(def.type);
      if (!behaviour) {
        this.ignored.push(def.type);
        warn(`entities: no behaviour for type "${def.type}" (entity ${def.id}); ignored`);
        continue;
      }
      this.live.push({ def, behaviour, state: behaviour.create(def, this.ctx) as Record<string, unknown> });
    }
  }

  /** One fixed step of every entity. */
  update(dt: number): void {
    this.time += dt;
    this.ctx.time = this.time;
    for (const l of this.live) if (!l.cleared) l.behaviour.update(l.state, dt, this.ctx, l.def);
  }

  /**
   * A boom ball's blast at `at` (the walk branch): every entity within `radius` of it either
   * does its own thing (onBlast: a barrel goes off and chains) or, a hazard or an enemy with
   * none, is cleared (out of play). Pickups and roads are left alone. Returns the ids hit.
   */
  blast(at: XZ, radius: number): string[] {
    const hit: string[] = [];
    for (const l of this.live) {
      if (l.cleared || l.def.type === 'pickup' || l.def.type === 'car_road') continue;
      if (l.behaviour.blastParts) {
        hit.push(...l.behaviour.blastParts(l.state, this.ctx, l.def, at, radius));
        continue;
      }
      if (Math.hypot(l.def.x - at.x, l.def.z - at.z) >= radius) continue;
      hit.push(l.def.id);
      if (l.behaviour.onBlast) l.behaviour.onBlast(l.state, this.ctx, l.def, at, radius);
      else l.cleared = true;
    }
    return hit;
  }

  /** The moving ball before a substep: true when an entity carries it (placed it itself). */
  carry(ball: BallBody, dt: number): boolean {
    for (const l of this.live) if (!l.cleared && l.behaviour.carry?.(l.state, ball, this.ctx, l.def, dt)) return true;
    return false;
  }

  /** The moving ball after a substep (from: where it was before it): every entity may act on
   * it, in the hole's order. True when one did. */
  ballContact(ball: BallBody, from: XYZ): boolean {
    let hit = false;
    for (const l of this.live) if (!l.cleared && l.behaviour.onBallContact?.(l.state, ball, this.ctx, l.def, from)) hit = true;
    return hit;
  }

  /** The golfer this step (or at the strike, club set). */
  golferContact(golfer: GolferBody): void {
    for (const l of this.live) if (!l.cleared) l.behaviour.onGolferContact?.(l.state, golfer, this.ctx, l.def);
  }

  /** The wind the entities add at a point (m/s), into out. */
  windAt(x: number, z: number, out: XZ): XZ {
    out.x = 0;
    out.z = 0;
    for (const l of this.live) {
      if (l.cleared) continue;
      const w = l.behaviour.windAt?.(l.state, x, z, l.def);
      if (w) {
        out.x += w.x;
        out.z += w.z;
      }
    }
    return out;
  }

  /** Each entity for the hook: id, type, position and its state. */
  snapshot(round: (v: number) => number): Record<string, unknown>[] {
    return this.live.map(l => ({ id: l.def.id, type: l.def.type, x: round(l.def.x), z: round(l.def.z), ...roundAll(l.behaviour.snapshot?.(l.state, l.def) ?? {}, round), ...(l.cleared ? { cleared: true } : {}) }));
  }
}

function roundAll(o: Record<string, unknown>, round: (v: number) => number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) out[k] = typeof v === 'number' ? round(v) : Array.isArray(v) ? v.map(x => (typeof x === 'number' ? round(x) : x)) : v;
  return out;
}
