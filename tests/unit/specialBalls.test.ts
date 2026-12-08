// Arcade's special balls in the simulator (ball.ts BallSim.effect; specialBalls.ts): each one's
// effect on a plain test ground, and that each is deterministic (the same launch twice gives
// the same numbers).
import { describe, expect, it } from 'vitest';
import { BallSim, type BallEvent, type BallLaunch } from '../../src/game/ball';
import { CONFIG, DEG } from '../../src/config';
import { ballEffect, bestOf, splitBalls, type SpecialBall } from '../../src/game/specialBalls';
import type { Surface, Tree } from '../../src/game/types';

const SB = CONFIG['arcade.walk'].balls;

/** A flat fairway; a pond for x > pondX (its bed 1 m down, the surface 0.3 m down). */
function sim(opts: { pondX?: number; trees?: Tree[]; cup?: { x: number; z: number }; wind?: { x: number; z: number }; green?: boolean } = {}) {
  const pondX = opts.pondX ?? Infinity;
  const b = new BallSim({
    heightAt: x => (x > pondX ? -1 : 0),
    surfaceAt: (x): Surface => (x > pondX ? 'water' : opts.green ? 'green' : 'fairway'),
    waterY: -0.3,
    waterAt: x => x > pondX,
    obstacles: opts.trees ?? [],
    cup: opts.cup ? { ...opts.cup, radius: 0.054 } : undefined,
    wind: opts.wind,
    random: () => 0.5,
    flagstick: !!opts.cup,
  });
  const events: { type: BallEvent; x: number; y: number; z: number }[] = [];
  b.onEvent = (type, d) => events.push({ type, x: d.x, y: d.y, z: d.z });
  b.place(0, 0);
  return { b, events };
}

/** A 7-iron-like shot along +x (yaw 90°). */
const IRON: BallLaunch = { speed: 45, launchAngle: 17 * DEG, yaw: 90 * DEG, backspinRpm: 6500, sidespinRpm: 0 };

function fly(b: BallSim, max = 30): void {
  for (let t = 0; t < max && ['flight', 'bounce', 'roll'].includes(b.phase); t += 1 / 60) b.step(1 / 60);
}

function shot(effect: SpecialBall | null, launch: BallLaunch = IRON, o: Parameters<typeof sim>[0] = {}) {
  const s = sim(o);
  s.b.launch({ ...launch, effect });
  fly(s.b);
  return s;
}

function tree(x: number, z: number): Tree {
  return { x, y: 0, z, s: 1, kind: 'round', rot: 0, trunkRadius: 0.3, trunkHeight: 3, canopy: { y: 6, radius: 3 } };
}

describe('special balls', () => {
  it('maps item ids to effects', () => {
    expect(ballEffect('ball-sticky')).toBe('sticky');
    expect(ballEffect('ball-split')).toBe('split');
    expect(ballEffect(null)).toBeNull();
    expect(ballEffect('ball-nope')).toBeNull();
    expect(ballEffect('driver')).toBeNull();
  });

  it('sticky: stops where it first lands (no bounce, no roll)', () => {
    const plain = shot(null),
      sticky = shot('sticky');
    const land = sticky.events.find(e => e.type === 'land')!;
    expect(sticky.b.phase).toBe('rest');
    expect(sticky.b.position.x).toBeCloseTo(land.x, 6);
    expect(sticky.events.filter(e => e.type === 'bounce')).toHaveLength(0);
    // the plain ball rolls on past its landing
    const plainLand = plain.events.find(e => e.type === 'land')!;
    expect(plainLand.x).toBeCloseTo(land.x, 6);
    expect(plain.b.position.x).toBeGreaterThan(land.x + 3);
  });

  it('bouncy: bounces higher than the plain ball', () => {
    const apexAfterLanding = (effect: SpecialBall | null) => {
      const s = sim({ green: true });
      s.b.launch({ ...IRON, effect });
      let landed = false,
        top = 0;
      s.b.onEvent = t => {
        if (t === 'land') landed = true;
      };
      for (let t = 0; t < 20 && s.b.phase !== 'rest'; t += 1 / 240) {
        s.b.step(1 / 240);
        if (landed) top = Math.max(top, s.b.position.y);
      }
      return top;
    };
    const plain = apexAfterLanding(null),
      bouncy = apexAfterLanding('bouncy');
    expect(bouncy).toBeGreaterThan(plain * 2.5);
  });

  it('bouncy: skips off water at a shallow angle (at most maxSkips), the plain ball splashes', () => {
    const low: BallLaunch = { speed: 50, launchAngle: 7 * DEG, yaw: 90 * DEG, backspinRpm: 1500, sidespinRpm: 0 };
    const plain = shot(null, low, { pondX: 40 });
    expect(plain.b.phase).toBe('water');
    const bouncy = shot('bouncy', low, { pondX: 40 });
    const skips = bouncy.events.filter(e => e.type === 'skip');
    expect(skips.length).toBeGreaterThanOrEqual(1);
    expect(skips.length).toBeLessThanOrEqual(SB.bouncy.maxSkips);
    expect(bouncy.b.skips).toBe(skips.length);
  });

  it('bouncy: a steep drop into water still splashes', () => {
    const lob: BallLaunch = { speed: 30, launchAngle: 50 * DEG, yaw: 90 * DEG, backspinRpm: 8000, sidespinRpm: 0 };
    const s = shot('bouncy', lob, { pondX: 20 });
    expect(s.events.some(e => e.type === 'skip')).toBe(false);
    expect(s.b.phase).toBe('water');
  });

  it('heavy: ignores the wind and carries about 5% shorter', () => {
    const carry = (effect: SpecialBall | null, wind?: { x: number; z: number }) => {
      const s = shot(effect, IRON, { wind });
      const l = s.events.find(e => e.type === 'land')!;
      return l;
    };
    const plain = carry(null),
      heavy = carry('heavy');
    const short = 1 - heavy.x / plain.x;
    expect(short).toBeGreaterThan(0.03);
    expect(short).toBeLessThan(0.07);
    // a 10 m/s cross wind: the plain ball drifts metres, the heavy one not at all
    const cross = { x: 0, z: 10 };
    expect(Math.abs(carry(null, cross).z)).toBeGreaterThan(3);
    expect(carry('heavy', cross).z).toBeCloseTo(0, 6);
    expect(carry('heavy', cross).x).toBeCloseTo(heavy.x, 6);
  });

  it('heavy: pushes through canopies, but a trunk still stops it', () => {
    // a canopy across the flight's path at its height (the trunk well below the ball)
    const high = (effect: SpecialBall | null) => shot(effect, IRON, { trees: [{ ...tree(60, 0), trunkHeight: 2, canopy: { y: 16, radius: 4 } }] });
    const plain = high(null),
      heavy = high('heavy');
    expect(plain.events.some(e => e.type === 'tree')).toBe(true);
    expect(heavy.events.some(e => e.type === 'tree')).toBe(false);
    // a trunk in the way of a low shot
    const lowShot: BallLaunch = { speed: 25, launchAngle: 4 * DEG, yaw: 90 * DEG, backspinRpm: 1000, sidespinRpm: 0 };
    const trunk = shot('heavy', lowShot, { trees: [{ ...tree(12, 0), canopy: { y: 30, radius: 1 } }] });
    expect(trunk.events.some(e => e.type === 'tree')).toBe(true);
    expect(trunk.b.position.x).toBeLessThan(12);
  });

  it('ghost: passes through trunks, canopies and the flagstick', () => {
    const lowShot: BallLaunch = { speed: 25, launchAngle: 4 * DEG, yaw: 90 * DEG, backspinRpm: 1000, sidespinRpm: 0 };
    const trees = [{ ...tree(12, 0), canopy: { y: 30, radius: 1 } }];
    const plain = shot(null, lowShot, { trees }),
      ghost = shot('ghost', lowShot, { trees });
    expect(plain.b.position.x).toBeLessThan(12);
    expect(ghost.events.some(e => e.type === 'tree')).toBe(false);
    expect(ghost.b.position.x).toBeGreaterThan(20);
    // a hard putt straight at the stick: the plain ball hits it, the ghost goes through
    const putt: BallLaunch = { speed: 6, launchAngle: 0, yaw: 90 * DEG, backspinRpm: 0, sidespinRpm: 0 };
    const p0 = shot(null, putt, { cup: { x: 3, z: 0 }, green: true }),
      p1 = shot('ghost', putt, { cup: { x: 3, z: 0 }, green: true });
    expect(p0.events.some(e => e.type === 'flagstick')).toBe(true);
    expect(p1.events.some(e => e.type === 'flagstick')).toBe(false);
    expect(p1.b.position.x).toBeGreaterThan(3.5);
  });

  it('homing: curves a putt that would miss into the cup; bounded turn rate', () => {
    // 4 m putt aimed 0.35 m left of the cup
    const off = Math.atan2(0.35, 4);
    const putt: BallLaunch = { speed: 2.2, launchAngle: 0, yaw: 90 * DEG - off, backspinRpm: 0, sidespinRpm: 0 };
    const plain = shot(null, putt, { cup: { x: 4, z: 0 }, green: true });
    expect(plain.b.phase).not.toBe('holed');
    const s = sim({ cup: { x: 4, z: 0 }, green: true });
    s.b.launch({ ...putt, effect: 'homing' });
    let worst = 0,
      prev = Math.atan2(s.b.velocity.z, s.b.velocity.x);
    for (let t = 0; t < 10 && ['roll', 'flight', 'bounce'].includes(s.b.phase); t += 1 / 240) {
      const sp = Math.hypot(s.b.velocity.x, s.b.velocity.z);
      s.b.step(1 / 240);
      const h = Math.atan2(s.b.velocity.z, s.b.velocity.x);
      // the turn rate (rad/s) times the speed is the sideways acceleration
      if (sp > 0.05 && s.b.phase === 'roll') worst = Math.max(worst, Math.abs(h - prev) * 240 * sp);
      prev = h;
    }
    expect(s.b.phase).toBe('holed');
    expect(worst).toBeLessThanOrEqual(SB.homing.maxAccel * 1.05);
  });

  it('homing: does nothing beyond its radius', () => {
    const far = shot('homing', IRON, { cup: { x: 400, z: 30 } }),
      plain = shot(null, IRON, { cup: { x: 400, z: 30 } });
    expect(far.b.position).toEqual(plain.b.position);
  });

  it('boom: goes off once on its first landing, with a hop', () => {
    const s = shot('boom');
    const booms = s.events.filter(e => e.type === 'boom'),
      land = s.events.find(e => e.type === 'land')!;
    expect(booms).toHaveLength(1);
    expect(booms[0].x).toBeCloseTo(land.x, 6);
    // a hop after the blast: the next event is a bounce further on
    const after = s.events.slice(s.events.indexOf(booms[0]) + 1).find(e => e.type === 'bounce');
    expect(after).toBeTruthy();
    expect(after!.x).toBeGreaterThan(land.x + 0.5);
  });

  it('split: an apex event once; the side balls turned by -8 and +8 degrees, deterministically', () => {
    const run = () => {
      const s = sim();
      s.b.launch({ ...IRON, effect: 'split' });
      let sides: BallSim[] = [];
      s.b.onEvent = t => {
        if (t === 'apex') sides = splitBalls(s.b);
      };
      fly(s.b);
      for (const c of sides) fly(c);
      return [s.b, ...sides].map(b => ({ x: b.position.x, z: b.position.z, phase: b.phase }));
    };
    const a = run(),
      b = run();
    expect(a).toEqual(b);
    expect(a).toHaveLength(3);
    const angle = (p: { x: number; z: number }) => Math.atan2(p.z, p.x) / DEG;
    // the side balls end left and right of the middle one, about 8 degrees off (a little
    // less: they were split at the apex, not at the tee)
    expect(angle(a[1])).toBeLessThan(-3);
    expect(angle(a[2])).toBeGreaterThan(3);
    expect(Math.abs(angle(a[1]) + angle(a[2]))).toBeLessThan(0.01);
    // the one kept: the nearest to the pin
    expect(bestOf([{ phase: 'rest', position: a[0] }, { phase: 'rest', position: a[1] }, { phase: 'rest', position: a[2] }], a[2])).toBe(2);
    expect(bestOf([{ phase: 'water', position: a[0] }, { phase: 'holed', position: a[1] }], a[0])).toBe(1);
  });

  it('every effect is deterministic', () => {
    for (const e of ['sticky', 'bouncy', 'heavy', 'homing', 'boom', 'ghost', 'split'] as SpecialBall[]) {
      const a = shot(e, IRON, { trees: [tree(80, 2)], cup: { x: 140, z: 1 }, wind: { x: 2, z: 3 } }),
        b = shot(e, IRON, { trees: [tree(80, 2)], cup: { x: 140, z: 1 }, wind: { x: 2, z: 3 } });
      expect(a.b.position, e).toEqual(b.b.position);
      expect(a.events, e).toEqual(b.events);
    }
  });
});
