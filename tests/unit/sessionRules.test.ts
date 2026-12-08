// The physics branch's rules inside the session (engine 2): the flagstick and bunker lips on
// the round's ball and its preview, a lost ball as stroke and distance, the unplayable relief
// at address, and the double-par pick-up as a flow path (settle -> holed -> card, no replay).
import { describe, expect, it } from 'vitest';
import { Session, type SessionEvent } from '../../src/game/session';
import { seededStreams } from '../../src/game/rng';
import { buildCourse } from '../../src/game/course';
import { bunkerLips } from '../../src/game/bunkerLip';
import { createPreview } from '../../src/game/preview';
import { HOLES } from '../../src/game/holes';
import { isLostBall, maxStrokes } from '../../src/game/rules';
import type { FlowState } from '../../src/game/flow';
import type { XZ } from '../../src/game/types';

const STEP = 1 / 60;

function atAddress(seed = 7): { s: Session; events: SessionEvent[]; flow: FlowState[] } {
  const streams = seededStreams(seed),
    wind = streams('wind');
  const s = new Session({ difficulty: 'casual', random: { wind: () => wind, ball: streams('ball') } });
  s.worldReady();
  s.start();
  const events: SessionEvent[] = [],
    flow: FlowState[] = [];
  s.on(e => events.push(e));
  s.flow.on(to => flow.push(to));
  for (let i = 0; i < 2000 && s.state !== 'address'; i++) s.update(STEP);
  return { s, events, flow };
}

/** One swing at `power` (accuracy tapped at the centre), then steps until the next address or the card. */
function swing(s: Session, power: number): void {
  s.pressSwing();
  for (let i = 0; i < 600 && s.meter.state === 'power' && s.meter.power < power; i++) s.update(STEP);
  s.releaseSwing();
  for (let i = 0; i < 600 && s.meter.state === 'accuracy' && s.meter.marker < -0.01; i++) s.update(STEP);
  if (s.meter.state === 'accuracy') s.pressSwing();
  for (let i = 0; i < 20000 && !s.flow.is('address', 'card', 'finished'); i++) {
    if (s.state === 'walk') s.pressSwing();
    s.update(STEP);
  }
}

describe('the round ball', () => {
  it('has the flagstick in and the bunkers lipped', () => {
    const { s } = atAddress();
    const ball = s.ball as unknown as { flagstick: unknown; bunkerLips?: unknown[]; lips?: unknown[] };
    expect(ball.flagstick).toBeTruthy();
    expect(s.course.bunkerLips!.length).toBe(s.hole.bunkers.length);
  });
});

describe('the shot preview counts the flagstick and the lips', () => {
  const course = buildCourse(HOLES[0]),
    pin = HOLES[0].pin,
    from = { x: pin.x, z: pin.z + 3 },
    yaw = Math.atan2(pin.x - from.x, -(pin.z - from.z));
  it('a firm putt straight at the stick rests elsewhere with the stick in', () => {
    const none = createPreview(course, { x: 0, z: 0 }, { puttRange: () => 20 }).run(from, 'putter', 0.6, 0, 'green', yaw),
      stick = createPreview(course, { x: 0, z: 0 }, { puttRange: () => 20, flagstick: true }).run(from, 'putter', 0.6, 0, 'green', yaw);
    expect(Math.hypot(none.rest.x - stick.rest.x, none.rest.z - stick.rest.z)).toBeGreaterThan(0.05);
  });
  it('a 7 iron from a bunker with a tall lip lands back in the sand; without the lip it flies out', () => {
    // a round bunker 4 m across the middle on flat ground (as tests/unit/bunkerLip.test.ts), lip 0.9 m
    const flat = { ...course, heightAt: () => 0, surfaceAt: (x: number, z: number) => (Math.hypot(x, z) < 4 ? ('bunker' as const) : ('fairway' as const)) },
      start = { x: 0, z: -2 },
      without = createPreview(flat, { x: 0, z: 0 }).run(start, '7i', 1, 0, 'bunker', 0),
      lipped = createPreview(flat, { x: 0, z: 0 }, { bunkerLips: bunkerLips([{ x: 0, z: 0, rx: 4, rz: 4, lip: 0.9 }]) }).run(start, '7i', 1, 0, 'bunker', 0);
    expect(Math.hypot(without.land.x, without.land.z)).toBeGreaterThan(50);
    expect(Math.hypot(lipped.land.x, lipped.land.z)).toBeLessThan(4);
  });
});

describe('a lost ball', () => {
  it('at rest deep in the woods: Lost ball! +1, played again from where the stroke was made', () => {
    const { s, events } = atAddress();
    const b = s.hole.bounds,
      tee = { ...s.ballPos };
    let deep: XZ | null = null;
    for (let x = b.minX; x <= b.maxX && !deep; x += 2)
      for (let z = b.minZ; z <= b.maxZ && !deep; z += 2) if (isLostBall(s.course, { x, z })) deep = { x, z };
    // the drive comes to rest in the woods (set there mid-flight: no shot needs to find them)
    s.pressSwing();
    for (let i = 0; i < 600 && s.state !== 'flight'; i++) {
      if (s.meter.state === 'power' && s.meter.power > 0.5) s.releaseSwing();
      if (s.meter.state === 'accuracy' && s.meter.marker > -0.01) s.pressSwing();
      s.update(STEP);
    }
    expect(s.state).toBe('flight');
    const ball = s.ball!;
    Object.assign(ball.position, { x: deep!.x, z: deep!.z, y: s.course.heightAt(deep!.x, deep!.z) });
    ball.phase = 'rest';
    for (let i = 0; i < 2000 && s.state !== 'address'; i++) {
      if (s.state === 'walk') s.pressSwing();
      s.update(STEP);
    }
    expect(events.some(e => e.type === 'banner' && e.text === 'Lost ball! +1')).toBe(true);
    expect(s.stroke).toBe(3);
    expect(s.ballPos.x).toBeCloseTo(tee.x, 6);
    expect(s.ballPos.z).toBeCloseTo(tee.z, 6);
  });
});

describe('unplayable relief at address', () => {
  it('offered in a bunker; taking an option adds its penalty and places the ball', () => {
    const { s, events } = atAddress();
    expect(s.unplayable).toBeNull(); // on the tee
    const bunker = s.hole.bunkers[0];
    s.ball!.place(bunker.x, bunker.z);
    s.lie = 'bunker';
    const options = s.unplayable!;
    expect(options.length).toBeGreaterThan(1);
    const pick = options.findIndex(o => o.option === 'lateral'),
      r = options[pick];
    expect(s.takeRelief(pick)).toBe(true);
    expect(s.stroke).toBe(1 + r.penalty);
    expect(s.ballPos.x).toBeCloseTo(r.spot.x, 6);
    expect(events.some(e => e.type === 'banner' && e.text === `Unplayable +${r.penalty}`)).toBe(true);
    s.pressSwing();
    expect(s.unplayable).toBeNull(); // not while swinging
    expect(s.takeRelief(0)).toBe(false);
  });
});

describe('double par', () => {
  it('not holed with the maximum strokes taken: picked up, the card shows the max, no replay', () => {
    const { s, events, flow } = atAddress();
    const max = maxStrokes(s.hole.par);
    s.stroke = max; // the last stroke allowed
    swing(s, 0.3);
    expect(s.pickedUp).toBe(true);
    expect(s.scores[0]).toBe(max);
    expect(events.some(e => e.type === 'banner' && e.text === `Picked up: max ${max}`)).toBe(true);
    expect(flow.slice(-3)).toEqual(['settle', 'holed', 'card']);
    expect(flow).not.toContain('replay');
    s.watchReplay();
    expect(s.state).toBe('card');
  });
});
