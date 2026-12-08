// The flagstick (eng/physics item 1): a 6 mm x 2.1 m pole in the middle of the cup. It deflects
// a ball in flight or rolling, a slow ball that hits it low over the cup drops, and a ball at
// rest against it with part of it below the lip is holed (Rules of Golf 13.2c). Off unless
// asked for, so the original build's numbers (golden.test.ts) are untouched.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { BALL_RADIUS, BallSim, flagstickHoled, type BallEvent } from '../../src/game/ball';
import { playRules } from '../../src/game/difficulty';

const flat = { heightAt: () => 0, surfaceAt: () => 'green' as const };
const CUP = { x: 0, z: -2 };

function run(sim: BallSim, launch: Parameters<BallSim['launch']>[0], from = { x: 0, z: 0 }) {
  const events: BallEvent[] = [];
  sim.onEvent = t => events.push(t);
  sim.place(from.x, from.z);
  sim.launch(launch);
  for (let i = 0; i < 240 * 60 && ['flight', 'bounce', 'roll'].includes(sim.phase); i++) sim.step(1 / 240);
  return events;
}

function sims(cup: { radius: number; captureSpeed?: number } = { radius: CONFIG.cup.radius }) {
  return {
    out: new BallSim({ ...flat, cup: { ...CUP, ...cup } }),
    in: new BallSim({ ...flat, cup: { ...CUP, ...cup }, flagstick: true }),
  };
}

describe('the flagstick', () => {
  it('is out unless asked for, and stands in the middle of the cup at the configured size', () => {
    expect(new BallSim({ ...flat, cup: { ...CUP } }).flagstick).toBeNull();
    const s = new BallSim({ ...flat, cup: { ...CUP } , flagstick: true }).flagstick!;
    expect(s).toMatchObject({ x: 0, z: -2, y: 0, trunkRadius: CONFIG.flagstick.radius, trunkHeight: CONFIG.flagstick.height });
    expect(CONFIG.flagstick.radius).toBeCloseTo(0.006, 6);
    expect(CONFIG.flagstick.height).toBeCloseTo(2.1, 6);
  });

  it('deflects a ball in flight that hits it high (it does not drop from there)', () => {
    // 8 m/s at 20 degrees from 2 m: about 0.4 m up when it reaches the stick
    const shot = { speed: 8, launchAngle: (20 * Math.PI) / 180 };
    const { out, in: withStick } = sims();
    const a = run(out, shot);
    expect(a).not.toContain('flagstick');
    expect(out.position.z).toBeLessThan(-3);
    const b = run(withStick, shot);
    expect(b).toContain('flagstick');
    expect(b.indexOf('flagstick')).toBeLessThan(b.indexOf('land'));
    // knocked back: it never gets past the stick
    expect(withStick.position.z).toBeGreaterThan(-2.1);
  });

  it('passes over a ball in flight that is higher than the stick', () => {
    const { in: withStick } = sims();
    const ev = run(withStick, { speed: 9, launchAngle: (70 * Math.PI) / 180 }, { x: 0, z: 1 });
    expect(ev).not.toContain('flagstick');
  });

  it('a firm putt straight at the stick that would lip out of the open cup hits the stick and drops', () => {
    const putt = { speed: 2.3, launchAngle: 0 };
    const { out, in: withStick } = sims();
    const a = run(out, putt, { x: 0, z: -1.6 });
    expect(out.phase).not.toBe('holed');
    expect(a).toContain('lipout');
    const b = run(withStick, putt, { x: 0, z: -1.6 });
    expect(b).toContain('flagstick');
    expect(withStick.phase).toBe('holed');
  });

  it('a ram putt (impact over flagstick.dropImpactSpeed) hits the stick and bounces back out', () => {
    const { in: withStick } = sims();
    const ev = run(withStick, { speed: 4, launchAngle: 0 }, { x: 0, z: -1.6 });
    expect(ev).toContain('flagstick');
    expect(withStick.phase).toBe('rest');
    // sent back toward where it came from
    expect(withStick.position.z).toBeGreaterThan(-2);
  });

  it('a glancing blow deflects the ball sideways', () => {
    // 1.5 cm off the stick's centre line at 4 m/s (too fast to drop)
    const { out, in: withStick } = sims();
    run(out, { speed: 4, launchAngle: 0 }, { x: 0.015, z: -1.6 });
    const ev = run(withStick, { speed: 4, launchAngle: 0 }, { x: 0.015, z: -1.6 });
    expect(ev).toContain('flagstick');
    expect(Math.abs(withStick.position.x - out.position.x)).toBeGreaterThan(0.05);
  });

  it('works with the Casual cup too (the stick in its middle; the firm putt still drops)', () => {
    const casual = playRules('casual').cup;
    const { in: withStick } = sims(casual);
    run(withStick, { speed: 3.2, launchAngle: 0 }, { x: 0, z: -1.6 });
    expect(withStick.phase).toBe('holed');
  });

  it('can be taken out and put back', () => {
    const { in: sim } = sims();
    sim.setFlagstick(false);
    expect(sim.flagstick).toBeNull();
    sim.setFlagstick({ radius: 0.01 });
    expect(sim.flagstick!.trunkRadius).toBe(0.01);
  });
});

describe('a ball at rest against the flagstick (Rules of Golf 13.2c)', () => {
  const r = CONFIG.flagstick.radius;
  it('is holed when it touches the stick with part of it over the hole, in both difficulties', () => {
    for (const d of ['real', 'casual'] as const) {
      const cup = playRules(d).cup.radius;
      expect(flagstickHoled(r + BALL_RADIUS, r, cup), d).toBe(true);
    }
  });
  it('is not holed when it is not touching the stick', () => {
    expect(flagstickHoled(r + BALL_RADIUS + 0.01, r, CONFIG.cup.radius)).toBe(false);
  });
  it('is not holed when the stick is so thick that the whole ball rests outside the hole', () => {
    expect(flagstickHoled(0.2 + BALL_RADIUS, 0.2, CONFIG.cup.radius)).toBe(false);
  });
  it('a ball that dies against the stick is holed (a slow ball rolling into a capture-free cup)', () => {
    // capture speed 0: an open cup would never take it; the stick stops it and it is holed
    const sim = new BallSim({ ...flat, cup: { ...CUP, radius: CONFIG.cup.radius, captureSpeed: 1e-9 }, flagstick: true });
    run(sim, { speed: 0.7, launchAngle: 0 }, { x: 0, z: -1.6 });
    expect(sim.phase).toBe('holed');
  });
});
