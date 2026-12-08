// Bunker lips (eng/physics item 2): a wall on each bunker's outline (per bunker in the hole
// data, default bunkerLip.height). Off in the simulator unless set, so the golden numbers hold.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { BALL_RADIUS, BallSim, type BallEvent } from '../../src/game/ball';
import { bunkerLips, canRollUp, lipCrossing } from '../../src/game/bunkerLip';
import { shotParams } from '../../src/game/clubs';
import { buildCourse } from '../../src/game/course';
import { HOLES } from '../../src/game/holes';
import { bearing, ellipseDist } from '../../src/game/math';
import type { Surface } from '../../src/game/types';

// a round bunker 4 m across the middle at the origin on flat ground
const BUNKER = { x: 0, z: 0, rx: 4, rz: 4 };
const inBunker = (x: number, z: number) => Math.hypot(x, z) < 4;
const surfaceAt = (x: number, z: number): Surface => (inBunker(x, z) ? 'bunker' : 'fairway');

// firm sand for the rolling cases (bunker rollDecel 30 m/s^2 stops any roll within a metre)
function sim(lip?: number, firm = false) {
  return new BallSim({
    heightAt: () => 0,
    surfaceAt,
    bunkerLips: lip === undefined ? [] : bunkerLips([{ ...BUNKER, lip }]),
    surfaces: firm ? { bunker: { rollDecel: 1 } } : undefined,
  });
}
function run(s: BallSim, launch: Parameters<BallSim['launch']>[0], from: { x: number; z: number }) {
  const events: BallEvent[] = [];
  const phases = new Set<string>();
  s.onEvent = t => events.push(t);
  s.place(from.x, from.z);
  s.launch(launch);
  for (let i = 0; i < 60 * 60 && ['flight', 'bounce', 'roll'].includes(s.phase); i++) {
    s.step(1 / 60);
    phases.add(s.phase);
  }
  return { events, phases };
}
const club = (clubId: string) => shotParams({ clubId, power: 1, lie: 'bunker' });

describe('the lip geometry', () => {
  it('each bunker gets its own lip height, or the default', () => {
    const l = bunkerLips([BUNKER, { ...BUNKER, lip: 0.5 }]);
    expect(l.map(b => b.height)).toEqual([CONFIG.bunkerLip.height, 0.5]);
    expect(CONFIG.bunkerLip.height).toBeLessThan(BALL_RADIUS); // small by default: a firm putt rolls out
  });
  it('finds where a move crosses the outline, with the outward normal', () => {
    const [l] = bunkerLips([BUNKER]);
    const c = lipCrossing(l, 0, -3, 0, -5)!;
    expect(c.outward).toBe(true);
    expect(c.z).toBeCloseTo(-4, 4);
    expect(c.t).toBeCloseTo(0.5, 4);
    expect(c.nz).toBeCloseTo(-1, 3);
    expect(lipCrossing(l, 0, -5, 0, -3)!.outward).toBe(false);
    expect(lipCrossing(l, 0, -1, 0, -2)).toBeNull();
  });
  it('a rolling ball can climb a step under its radius with speed, never one at its radius or more', () => {
    expect(canRollUp(1, 0.015, BALL_RADIUS, 9.81)).toBe(true);
    expect(canRollUp(0.3, 0.015, BALL_RADIUS, 9.81)).toBe(false);
    expect(canRollUp(50, BALL_RADIUS, BALL_RADIUS, 9.81)).toBe(false);
  });
  it('every hole builds its bunkers\' lips', () => {
    for (const h of HOLES) expect(buildCourse(h).bunkerLips!.length).toBe(h.bunkers.length);
  });
});

describe('out of a bunker under a high lip (0.9 m, 2 m away)', () => {
  const from = { x: 0, z: -2 };
  it('the sand wedge and pitching wedge get out', () => {
    for (const c of ['sw', 'pw']) {
      const s = sim(0.9);
      const r = run(s, club(c), from);
      expect(r.events, c).not.toContain('lip');
      expect(inBunker(s.position.x, s.position.z), c).toBe(false);
    }
  });
  it('a 7 iron, 5 iron or driver hits the lip and stays in the bunker', () => {
    for (const c of ['7i', '5i', 'driver']) {
      const s = sim(0.9);
      const r = run(s, club(c), from);
      expect(r.events, c).toContain('lip');
      expect(inBunker(s.position.x, s.position.z), c).toBe(true);
    }
  });
  it('without lips (the simulator default) the 7 iron flies out', () => {
    const s = sim();
    run(s, club('7i'), from);
    expect(inBunker(s.position.x, s.position.z)).toBe(false);
  });
});

describe('rolling over a lip', () => {
  it('a firm putt rolls out over the default small lip; a weak one is stopped by it', () => {
    const firm = sim(CONFIG.bunkerLip.height, true);
    run(firm, { speed: 3, launchAngle: 0 }, { x: 0, z: -3 });
    expect(inBunker(firm.position.x, firm.position.z)).toBe(false);
    const weak = sim(CONFIG.bunkerLip.height, true);
    const r = run(weak, { speed: 0.4, launchAngle: 0 }, { x: 0, z: -3.95 });
    expect(r.events).toContain('lip');
    expect(inBunker(weak.position.x, weak.position.z)).toBe(true);
  });
  it('no putt rolls up a lip as tall as the ball\'s radius', () => {
    const s = sim(0.03, true);
    const r = run(s, { speed: 6, launchAngle: 0 }, { x: 0, z: -3 });
    expect(r.events).toContain('lip');
    expect(inBunker(s.position.x, s.position.z)).toBe(true);
  });
  it('a slow ball rolling at a 10 cm lip from outside is stopped short of the bunker', () => {
    const s = sim(0.1, true);
    const r = run(s, { speed: 1.4, launchAngle: 0 }, { x: 0, z: 4.3 });
    expect(r.events).toContain('lip');
    expect(inBunker(s.position.x, s.position.z)).toBe(false);
    expect(s.position.z).toBeGreaterThan(4);
  });
  it('a fast ball rolling in over a 10 cm lip is kicked up, then lands in the bunker', () => {
    const s = sim(0.1, true);
    const r = run(s, { speed: 5, launchAngle: 0 }, { x: 0, z: 4.6 });
    expect(r.events).toContain('lip');
    expect(r.phases.has('flight')).toBe(true);
    expect(r.events).toContain('land');
    expect(inBunker(s.position.x, s.position.z)).toBe(true);
  });
  it('a ball rolling in over the default lip just rolls in', () => {
    const s = sim(CONFIG.bunkerLip.height, true);
    const r = run(s, { speed: 2, launchAngle: 0 }, { x: 0, z: 5 });
    expect(r.events).not.toContain('lip');
    expect(inBunker(s.position.x, s.position.z)).toBe(true);
  });
});

describe('on the real holes', () => {
  it('a sand wedge from the middle of each bunker toward the pin gets out over the default lip', () => {
    for (const h of HOLES) {
      const course = buildCourse(h);
      for (const b of h.bunkers) {
        const s = new BallSim({ heightAt: course.heightAt, surfaceAt: course.surfaceAt, bunkerLips: course.bunkerLips });
        const events: BallEvent[] = [];
        s.onEvent = t => events.push(t);
        s.place(b.x, b.z);
        s.launch(shotParams({ clubId: 'sw', power: 1, lie: 'bunker', aimYaw: bearing(b, h.pin) }));
        for (let i = 0; i < 3600 && ['flight', 'bounce', 'roll'].includes(s.phase); i++) s.step(1 / 60);
        expect(events, `hole ${h.number}`).not.toContain('lip');
        // out of its own bunker (hole 1's second one flies across the green into the first)
        expect(ellipseDist(b, s.position.x, s.position.z), `hole ${h.number}`).toBeGreaterThan(1);
      }
    }
  });
});
