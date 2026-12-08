// An Arcade hole's hazards and silly green, as the session steps them: the hole's entities
// (registry.ts) and its green modifier (../sillyGreens.ts) on one clock that runs in fixed
// substeps of 1/240 s, the ball's own substep. While the ball moves, each substep is: the
// entities' step, then a car carries the ball or the ball takes one substep (with the gusts'
// wind added) and the entities act on it. A ball at rest on a moving green rides its height.
// Pure: no browser, no three.js.
import { CONFIG } from '../../config';
import type { BallSim, SurfaceOverrides } from '../ball';
import { mulberry32, type Rng } from '../rng';
import { createGreenField, timedHeight, type GreenField } from '../sillyGreens';
import type { Course, XYZ, XZ } from '../types';
import './index';
import { EntityWorld, numParam } from './registry';
import type { EntityEvent, GolferBody, HoleEntity, WearCause } from './types';

/** The fixed substep (the ball simulator's). */
export const SUBSTEP = 1 / CONFIG.sim.substepsPerSecond;
const MOVING = new Set(['flight', 'bounce', 'roll']);

export interface HazardFieldOptions {
  /** The session's seeded stream for entities (default: one from the hole's seed). */
  rng?: Rng;
  emit(e: EntityEvent): void;
  wear?(cause: WearCause): void;
  warn?(message: string): void;
  /** The run's hazard factor (a cursed upgrade's x2): each barrel's, sprinkler's and gust's
   * strength times this (default 1). Where they stand is the hole's, whatever the run. */
  strength?: number;
}

/** The types whose `strength` the run's hazard factor scales. */
const SCALED = ['barrel', 'sprinkler', 'gust_zone'] as const;

/** The hole's entities with their strength times k (the config's default where none is set). */
export function scaleHazards(entities: readonly HoleEntity[], k: number): HoleEntity[] {
  if (k === 1) return [...entities];
  return entities.map(e =>
    (SCALED as readonly string[]).includes(e.type)
      ? { ...e, params: { ...e.params, strength: numParam(e, 'strength', CONFIG.arcade.hazards[e.type as (typeof SCALED)[number]].strength) * k } }
      : e,
  );
}

export class HazardField {
  readonly entities: EntityWorld;
  readonly green: GreenField | null;
  /** The field's clock (s): whole substeps since the hole's ball was placed. */
  t = 0;
  /** The height the ball and the preview use: the course's, with the green's modifier now. */
  readonly heightAt: (x: number, z: number) => number;
  /** The course's height at any time (the putt preview simulates ahead). */
  readonly heightAtTime: (x: number, z: number, t: number) => number;
  private acc = 0;
  /** A hazard knocked the ball at rest on its way since the last takeKnock(). */
  private knocked = false;
  private readonly wind: XZ = { x: 0, z: 0 };
  private readonly gust: XZ = { x: 0, z: 0 };
  private readonly from = { x: 0, y: 0, z: 0 };

  constructor(
    readonly course: Course,
    opts: HazardFieldOptions,
  ) {
    const hole = course.hole;
    this.green = hole.greenModifier ? createGreenField(hole.greenModifier, course) : null;
    const timed = this.green ? timedHeight(course, this.green) : null;
    this.heightAtTime = timed ?? ((x, z) => course.heightAt(x, z));
    this.heightAt = timed ? (x, z) => timed(x, z, this.t) : course.heightAt;
    this.entities = new EntityWorld(scaleHazards(hole.entities ?? [], opts.strength ?? 1), {
      rng: opts.rng ?? mulberry32(hole.seed ^ 0x5eed),
      heightAt: course.heightAt,
      emit: opts.emit,
      wear: opts.wear,
      warn: opts.warn,
    });
    this.entities.ctx.knock = () => {
      this.knocked = true;
    };
  }

  /** Whether a hazard set the ball at rest moving (once: the flag is cleared). */
  takeKnock(): boolean {
    const k = this.knocked;
    this.knocked = false;
    return k;
  }

  /** Whether the green moves (the mesh and the preview follow it). */
  get timedGreen(): boolean {
    return !!this.green?.timed;
  }

  /** The surfaces' physics with the green's modifier over the round's. */
  surfaces(base: SurfaceOverrides): SurfaceOverrides {
    return this.green ? this.green.surfaces(base) : base;
  }

  /**
   * dt seconds of play, in whole substeps (the rest carried to the next call). `moving`: the
   * shot is under way (the flow is in flight or rolling), so the ball is stepped here, a
   * substep at a time; otherwise it is not touched but a ball at rest rides the green.
   * golfer: where he is (null: not on the hole). baseWind: the hole's wind.
   */
  advance(dt: number, ball: BallSim | null, moving: boolean, golfer: GolferBody | null, baseWind: XZ): void {
    const ctx = this.entities.ctx;
    this.acc += dt;
    for (; this.acc >= SUBSTEP * (1 - 1e-9); ) {
      this.acc -= SUBSTEP;
      this.t += SUBSTEP;
      const live = moving && !!ball && MOVING.has(ball.phase);
      ctx.golfer = golfer;
      ctx.ball = live ? ball : null;
      ctx.restingBall = ball && !live && ball.phase === 'rest' ? ball.position : null;
      ctx.restBall = ball && !live && ball.phase === 'rest' ? ball : null;
      // a turntable carries the ball at rest round the cup
      if (ctx.restBall && this.green?.carry) {
        const q = this.green.carry(ball!.position.x, ball!.position.z, SUBSTEP);
        ball!.position.x = q.x;
        ball!.position.z = q.z;
      }
      this.entities.update(SUBSTEP);
      if (golfer) this.entities.golferContact(golfer);
      if (!live || !ball || !MOVING.has(ball.phase)) continue;
      if (this.entities.carry(ball, SUBSTEP)) continue;
      const p = ball.position,
        g = this.entities.windAt(p.x, p.z, this.gust);
      this.wind.x = baseWind.x + g.x;
      this.wind.z = baseWind.z + g.z;
      ball.wind = this.wind;
      this.from.x = p.x;
      this.from.y = p.y;
      this.from.z = p.z;
      ball.step(SUBSTEP);
      if (ball.phase !== 'holed' && ball.phase !== 'water' && ball.phase !== 'ob') this.entities.ballContact(ball, this.from);
    }
    if (ball) {
      ball.wind = baseWind;
      // at rest on a moving green: on its surface now
      if (ball.phase === 'rest' && this.timedGreen) ball.position.y = ball._groundY(ball.position.x, ball.position.z);
    }
  }

  /** The club comes through at the stance (the ball just launched): a barrel within its
   * reach is hit, and its blast reaches the ball. */
  strike(golfer: XZ, ball: BallSim): void {
    const ctx = this.entities.ctx,
      g: GolferBody = { x: golfer.x, z: golfer.z, reach: 0, club: true };
    ctx.golfer = g;
    ctx.ball = MOVING.has(ball.phase) ? ball : null;
    ctx.restingBall = null;
    ctx.restBall = null;
    this.entities.golferContact(g);
  }

  /** A boom ball's first landing at `at` (the walk branch): its blast on the views, and the
   * entities within `radius` go off (barrels, chaining) or are cleared. Returns the ids hit. */
  boom(at: XYZ, radius: number): string[] {
    this.entities.ctx.emit({ type: 'explosion', id: 'boom-ball', x: at.x, y: at.y, z: at.z, strength: radius });
    return this.entities.blast(at, radius);
  }

  /** A putt is over: the tilting green tilts again. */
  afterPutt(): void {
    this.green?.afterPutt(this.t);
  }

  /** The entities and the green for the hook. */
  snapshot(): { entities: Record<string, unknown>[]; greenModifier: string | null; arcadeTime: number } {
    const r = (v: number) => Math.round(v * 1e4) / 1e4;
    return { entities: this.entities.snapshot(r), greenModifier: this.green?.kind ?? null, arcadeTime: r(this.t) };
  }
}
