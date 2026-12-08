// Arcade hazards (src/game/entities/): each hazard's pure behaviour, the registry's handling of
// unknown types, and the same seed giving the same entities.
import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { BallSim } from '../../src/game/ball';
import { barrel, barrelSpec, blastImpulse } from '../../src/game/entities/barrel';
import { carPose, carRoad, roadAt, roadLength, roadPoints, type CarRoadState } from '../../src/game/entities/carRoad';
import { HazardField } from '../../src/game/entities/field';
import { gustLevel, gustSpec, gustZone, gustWarn, type GustState } from '../../src/game/entities/gustZone';
import { EntityWorld } from '../../src/game/entities/index';
import { jetPush, sprinkler, sprinklerOn, sprinklerSpec, type SprinklerState } from '../../src/game/entities/sprinkler';
import { trampoline, trampolineLaunch, trampolineSpec } from '../../src/game/entities/trampoline';
import type { BallBody, EntityCtx, EntityEvent, HoleEntity, WearCause } from '../../src/game/entities/types';
import { mulberry32, seededStreams } from '../../src/game/rng';
import { buildCourse } from '../../src/game/course';
import { HOLES } from '../../src/game/holes';
import type { Hole } from '../../src/game/types';

const R = CONFIG.ball.radius;
const flat = () => 0;

/** A bare ctx on flat ground. */
function ctxOf(over: Partial<EntityCtx> = {}, events: EntityEvent[] = []): EntityCtx & { golfer: EntityCtx['golfer']; ball: EntityCtx['ball'] } {
  return { time: 0, rng: mulberry32(7), heightAt: flat, golfer: null, restingBall: null, ball: null, emit: e => events.push(e), others: () => [], ...over };
}

const ballAt = (x: number, y: number, z: number, vx = 0, vy = 0, vz = 0, phase = 'flight'): BallBody => ({
  position: { x, y, z },
  velocity: { x: vx, y: vy, z: vz },
  spin: { x: 0, y: 0, z: 0 },
  phase,
});

describe('barrel', () => {
  const e: HoleEntity = { id: 'b', type: 'barrel', x: 0, z: 0 };
  const spec = barrelSpec(e);
  it('the blast is radial, falls off with distance, and is nothing beyond its radius', () => {
    const c = { x: 0, y: 0.5, z: 0 },
      near = blastImpulse(c, { x: 1, y: 0.5, z: 0 }, spec),
      far = blastImpulse(c, { x: 3, y: 0.5, z: 0 }, spec),
      out = blastImpulse(c, { x: spec.blastRadius + 0.1, y: 0.5, z: 0 }, spec);
    expect(near.x).toBeGreaterThan(0);
    expect(near.z).toBeCloseTo(0, 12);
    expect(near.y).toBeGreaterThan(0); // tipped up
    expect(Math.hypot(near.x, near.y, near.z)).toBeCloseTo(spec.strength * Math.pow(1 - 1 / spec.blastRadius, spec.falloffPower), 9);
    expect(Math.hypot(far.x, far.y, far.z)).toBeLessThan(Math.hypot(near.x, near.y, near.z));
    expect(out).toEqual({ x: 0, y: 0, z: 0 });
    // the same inputs, the same numbers
    expect(blastImpulse(c, { x: 1, y: 0.5, z: 0 }, spec, 0.1)).toEqual(blastImpulse(c, { x: 1, y: 0.5, z: 0 }, spec, 0.1));
  });

  it('a ball running into it sets it off: thrown, the barrel gone; the golfer inside is knocked and his club worn', () => {
    const events: EntityEvent[] = [],
      wear: WearCause[] = [],
      ball = ballAt(-0.3, R + 0.1, 0, 20, 0, 0, 'roll'),
      ctx = ctxOf({ golfer: { x: 2, z: 0, reach: 0.35 }, wear: c => wear.push(c) }, events);
    ctx.ball = ball;
    const s = barrel.create(e, ctx);
    expect(barrel.onBallContact!(s, ball, ctx, e, { x: -0.6, y: R + 0.1, z: 0 })).toBe(true);
    expect(s.gone).toBe(true);
    expect(ball.phase).toBe('flight');
    expect(ball.velocity.y).toBeGreaterThan(5);
    expect(events.map(x => x.type)).toEqual(['explosion', 'knock']);
    expect(wear).toEqual(['explosion']);
    // gone: no second blast
    expect(barrel.onBallContact!(s, ball, ctx, e, { x: -0.6, y: R + 0.1, z: 0 })).toBe(false);
  });

  it('the blast is the same for the same seed', () => {
    const run = () => {
      const ball = ballAt(-0.3, R + 0.1, 0, 20, 0, 0, 'roll'),
        ctx = ctxOf({ rng: mulberry32(42) });
      ctx.ball = ball;
      const s = barrel.create(e, ctx);
      barrel.onBallContact!(s, ball, ctx, e, { x: -0.6, y: R + 0.1, z: 0 });
      return ball.velocity;
    };
    expect(run()).toEqual(run());
  });

  it('a ball passing well clear, or high over it, does nothing', () => {
    const ctx = ctxOf(),
      s = barrel.create(e, ctx),
      over = ballAt(0, 3, 0, 20, 0, 0);
    expect(barrel.onBallContact!(s, ballAt(0, R, 2, 20, 0, 0), ctx, e, { x: -0.3, y: R, z: 2 })).toBe(false);
    expect(barrel.onBallContact!(s, over, ctx, e, { x: -0.3, y: 3, z: 0 })).toBe(false);
    expect(s.gone).toBe(false);
  });

  it('the golfer walking into it, or his club coming through within reach, sets it off; others nearby follow', () => {
    const events: EntityEvent[] = [],
      world = new EntityWorld(
        [
          { id: 'a', type: 'barrel', x: 0, z: 0 },
          { id: 'b', type: 'barrel', x: 2, z: 0 },
        ],
        { rng: mulberry32(1), heightAt: flat, emit: ev => events.push(ev) },
      );
    world.golferContact({ x: 0.5, z: 0, reach: 0.35 });
    expect(world.live[0].state.gone).toBe(true);
    expect(world.live[1].state.gone).toBe(false);
    for (let i = 0; i < 60; i++) world.update(1 / 240);
    expect(world.live[1].state.gone).toBe(true);
    expect(events.filter(x => x.type === 'explosion').length).toBe(2);
    // the club's reach is longer than a step's
    const w2 = new EntityWorld([{ id: 'a', type: 'barrel', x: 0, z: 0 }], { rng: mulberry32(1), heightAt: flat, emit: () => {} });
    w2.golferContact({ x: 1.4, z: 0, reach: 0.35 });
    expect(w2.live[0].state.gone).toBe(false);
    w2.golferContact({ x: 1.4, z: 0, reach: 0, club: true });
    expect(w2.live[0].state.gone).toBe(true);
  });
});

describe('trampoline', () => {
  const e: HoleEntity = { id: 't', type: 'trampoline', x: 0, z: 0 };
  const spec = trampolineSpec(e);
  it('a dropping ball comes back faster than it fell, never slower than minLaunch', () => {
    expect(trampolineLaunch(-20, false, spec)).toBeCloseTo(20 * spec.restitution, 12);
    expect(trampolineLaunch(-2, false, spec)).toBe(spec.minLaunch);
    expect(trampolineLaunch(0, true, spec)).toBe(spec.rollLaunch);
    const ctx = ctxOf(),
      s = trampoline.create(e, ctx),
      top = spec.height + R,
      ball = ballAt(0.3, top - 0.01, 0.2, 3, -15, -4);
    expect(trampoline.onBallContact!(s, ball, ctx, e, { x: 0.32, y: top + 0.05, z: 0.22 })).toBe(true);
    expect(ball.velocity.y).toBeCloseTo(15 * spec.restitution, 12);
    expect(ball.velocity.x).toBeCloseTo(3 * spec.keep, 12);
    expect(ball.position.y).toBe(top);
    // one bounce, not one a substep
    expect(trampoline.onBallContact!(s, ballAt(0.3, top - 0.01, 0.2, 3, -15, -4), ctx, e, { x: 0.3, y: top + 0.05, z: 0.2 })).toBe(false);
  });
  it('a ball rolling onto it is thrown up (usable on purpose); one beside it is not', () => {
    const ctx = ctxOf(),
      s = trampoline.create(e, ctx),
      ball = ballAt(-1.3, R, 0, 3, 0, 0, 'roll');
    expect(trampoline.onBallContact!(s, ball, ctx, e, { x: -1.32, y: R, z: 0 })).toBe(true);
    expect(ball.phase).toBe('flight');
    expect(ball.velocity.y).toBe(spec.rollLaunch);
    const s2 = trampoline.create(e, ctx);
    expect(trampoline.onBallContact!(s2, ballAt(-2, R, 0, 3, 0, 0, 'roll'), ctx, e, { x: -2.1, y: R, z: 0 })).toBe(false);
  });
});

describe('car road', () => {
  const e: HoleEntity = { id: 'r', type: 'car_road', x: 0, z: 0, params: { path: [-50, 0, 0, 0, 0, -30], speed: 8, cars: 1 } };
  it('cars follow the polyline at their speed and start again at its end', () => {
    const pts = roadPoints(e);
    expect(roadLength(pts)).toBe(80);
    expect(roadAt(pts, 25)).toEqual({ x: -25, z: 0, ux: 1, uz: 0 });
    expect(roadAt(pts, 60)).toEqual({ x: 0, z: -10, ux: 0, uz: -1 });
    const ctx = ctxOf(),
      s = carRoad.create(e, ctx) as CarRoadState,
      s0 = s.cars[0].s;
    for (let i = 0; i < 240; i++) carRoad.update(s, 1 / 240, ctx, e);
    expect(s.cars[0].s).toBeCloseTo(s0 + 8, 6);
    for (let i = 0; i < 240 * 10; i++) carRoad.update(s, 1 / 240, ctx, e);
    expect(s.cars[0].s).toBeGreaterThanOrEqual(0);
    expect(s.cars[0].s).toBeLessThan(80);
    expect(s.cars[0].s).toBeCloseTo((s0 + 88) % 80, 6);
  });
  it('a car stops for the golfer in its way (never hits him at address) and goes on when he is gone', () => {
    const ctx = ctxOf(),
      s = carRoad.create(e, ctx) as CarRoadState;
    s.cars[0].s = 0;
    ctx.golfer = { x: -36, z: 0.5, reach: 0.35 };
    for (let i = 0; i < 240 * 5; i++) {
      carRoad.update(s, 1 / 240, ctx, e);
      const p = carPose(e, s.cars[0], ctx);
      expect(Math.abs(p.x - -36)).toBeGreaterThan(CONFIG.arcade.hazards.car_road.halfLength + 1);
    }
    expect(s.cars[0].v).toBe(0);
    ctx.golfer = null;
    for (let i = 0; i < 240 * 3; i++) carRoad.update(s, 1 / 240, ctx, e);
    expect(s.cars[0].v).toBe(8);
  });
  it('the ball bounces off a side (relative to the car) and rides on the roof, then is tipped off', () => {
    const events: EntityEvent[] = [],
      ctx = ctxOf({}, events),
      s = carRoad.create(e, ctx) as CarRoadState;
    s.cars[0].s = 25; // at (-25, 0), heading +x at 8 m/s
    const side = ballAt(-25, 0.5, -0.9, 0, 0, 10, 'roll');
    expect(carRoad.onBallContact!(s, side, ctx, e, { x: -25, y: 0.5, z: -1.0 })).toBe(true);
    expect(side.velocity.z).toBeLessThan(0); // sent back
    expect(side.velocity.x).toBeGreaterThan(0); // and carried along by the car's speed
    expect(side.position.z).toBeLessThan(-CONFIG.arcade.hazards.car_road.halfWidth);
    const h = CONFIG.arcade.hazards.car_road.height,
      roof = ballAt(-25, h + R - 0.01, 0, 8.3, -2, 0.2);
    expect(carRoad.onBallContact!(s, roof, ctx, e, { x: -25.02, y: h + R + 0.01, z: 0 })).toBe(true);
    expect(s.carry).not.toBeNull();
    expect(events.map(x => x.type)).toContain('carry');
    // carried: where the car is, at its speed
    for (let i = 0; i < 240; i++) {
      carRoad.update(s, 1 / 240, ctx, e);
      carRoad.carry!(s, roof, ctx, e, 1 / 240);
    }
    const pose = carPose(e, s.cars[0], ctx);
    expect(roof.position.x).toBeCloseTo(pose.x, 6);
    expect(roof.position.y).toBeCloseTo(h + R, 9);
    expect(roof.velocity.x).toBeCloseTo(8, 9);
    // carryMax seconds on, tipped off into the air
    for (let i = 0; i < 240 * CONFIG.arcade.hazards.car_road.carryMax; i++) {
      carRoad.update(s, 1 / 240, ctx, e);
      if (!carRoad.carry!(s, roof, ctx, e, 1 / 240)) break;
    }
    expect(s.carry).toBeNull();
    expect(roof.phase).toBe('flight');
    expect(roof.velocity.y).toBe(CONFIG.arcade.hazards.car_road.releaseUp);
  });
});

describe('sprinkler', () => {
  const e: HoleEntity = { id: 's', type: 'sprinkler', x: 0, z: 0, rot: 0 };
  const spec = sprinklerSpec(e);
  it('runs on a timer and turns while on', () => {
    expect(sprinklerOn(0, 0, spec)).toBe(true);
    expect(sprinklerOn(spec.onTime + 0.01, 0, spec)).toBe(false);
    expect(sprinklerOn(spec.period + 0.01, 0, spec)).toBe(true);
    const ctx = ctxOf(),
      s = sprinkler.create(e, ctx) as SprinklerState;
    s.phase = 0;
    for (let i = 0; i < 240; i++) {
      ctx.time = (i + 1) / 240;
      sprinkler.update(s, 1 / 240, ctx, e);
    }
    expect(s.on).toBe(true);
    expect(s.angle).toBeCloseTo(spec.spin, 6);
  });
  it('pushes a rolling ball in the jet along it, harder near the head; nothing outside the jet', () => {
    const near = jetPush(0, 0, 0, 2, 0, spec)!,
      far = jetPush(0, 0, 0, 5, 0, spec)!;
    expect(near.x).toBeGreaterThan(far.x);
    expect(near.z).toBeCloseTo(0, 12);
    expect(jetPush(0, 0, 0, 0, 3, spec)).toBeNull(); // beside the jet
    expect(jetPush(0, 0, 0, spec.radius + 1, 0, spec)).toBeNull();
    const ctx = ctxOf(),
      s = sprinkler.create(e, ctx) as SprinklerState;
    s.on = true;
    s.angle = Math.PI / 2; // toward +z
    const ball = ballAt(0, R, 3, -4, 0, 0, 'roll');
    expect(sprinkler.onBallContact!(s, ball, ctx, e, ball.position)).toBe(true);
    expect(ball.velocity.z).toBeGreaterThan(0); // pushed sideways to its line
    expect(ball.velocity.x).toBe(-4);
  });
});

describe('gust zone', () => {
  const e: HoleEntity = { id: 'g', type: 'gust_zone', x: 0, z: 0, params: { radius: 10, strength: 12, period: 8, duration: 2 } };
  const spec = gustSpec(e);
  it('spikes for `duration` seconds of every period, warned beforehand', () => {
    expect(gustLevel(0, spec)).toBe(0);
    expect(gustLevel(1, spec)).toBeCloseTo(1, 12);
    expect(gustLevel(2.5, spec)).toBe(0);
    expect(gustLevel(9, spec)).toBeCloseTo(1, 12);
    expect(gustWarn(7.9, spec)).toBeGreaterThan(0.5);
    expect(gustWarn(4, spec)).toBe(0);
  });
  it('adds wind only inside its radius, in a direction drawn from the seed', () => {
    const run = (seed: number) => {
      const ctx = ctxOf({ rng: mulberry32(seed) }),
        s = gustZone.create(e, ctx) as GustState;
      for (let i = 1; i <= 240; i++) {
        ctx.time = i / 240;
        gustZone.update(s, 1 / 240, ctx, e);
      }
      return s;
    };
    const s = run(5);
    expect(s.level).toBeCloseTo(1, 6);
    const w = gustZone.windAt!(s, 1, 1, e)!;
    expect(Math.hypot(w.x, w.z)).toBeCloseTo(12, 3);
    expect(gustZone.windAt!(s, 20, 0, e)).toBeNull();
    expect(run(5).dir).toBe(s.dir);
    expect(run(6).dir).not.toBe(s.dir);
  });
});

describe('the registry and the field', () => {
  it('a type nobody registered is ignored, with a warning', () => {
    const warn = vi.fn(),
      world = new EntityWorld(
        [
          { id: 'p', type: 'enemy_spawn', x: 0, z: 0, params: { kind: 'goose' } },
          { id: 'b', type: 'barrel', x: 5, z: 0 },
        ],
        { rng: mulberry32(1), heightAt: flat, emit: () => {}, warn },
      );
    expect(world.live.map(l => l.def.id)).toEqual(['b']);
    expect(world.ignored).toEqual(['enemy_spawn']);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toMatch(/enemy_spawn/);
  });

  it('the same seed gives the same entities, step for step; another seed another', () => {
    const hole: Hole = { ...HOLES[0], entities: [
      { id: 'r', type: 'car_road', x: 0, z: -80, params: { path: [-60, -80, 60, -80], cars: 3 } },
      { id: 's', type: 'sprinkler', x: -10, z: -100 },
      { id: 'g', type: 'gust_zone', x: 0, z: -110 },
    ] };
    const course = buildCourse(hole),
      run = (seed: number) => {
        const f = new HazardField(course, { rng: seededStreams(seed)('entities'), emit: () => {}, warn: () => {} }),
          out: string[] = [];
        for (let i = 0; i < 600; i++) {
          f.advance(1 / 60, null, false, null, { x: 0, z: 0 });
          if (i % 50 === 0) out.push(JSON.stringify(f.snapshot()));
        }
        return out;
      };
    expect(run(3)).toEqual(run(3));
    expect(run(3)).not.toEqual(run(4));
  });

  it('a gust adds to the wind the ball flies in, only while it blows', () => {
    const hole: Hole = { ...HOLES[0], entities: [{ id: 'g', type: 'gust_zone', x: 0, z: -40, params: { radius: 60, strength: 15, period: 4, duration: 2, phase: 0 } }] };
    const course = buildCourse(hole),
      fly = (gusts: boolean) => {
        const f = new HazardField(gusts ? course : buildCourse(HOLES[0]), { rng: mulberry32(9), emit: () => {} }),
          b = new BallSim({ heightAt: f.heightAt, surfaceAt: course.surfaceAt });
        b.place(0, 0);
        f.advance(0.5, b, false, null, { x: 0, z: 0 }); // into the gust
        b.launch({ speed: 40, launchAngle: 0.3, yaw: 0, backspinRpm: 3000 });
        for (let i = 0; i < 240 && b.phase === 'flight'; i++) f.advance(1 / 60, b, true, null, { x: 0, z: 0 });
        return b.position;
      };
    const calm = fly(false),
      blown = fly(true);
    expect(Math.hypot(blown.x - calm.x, blown.z - calm.z)).toBeGreaterThan(1);
  });
});
