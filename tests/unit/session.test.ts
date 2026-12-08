// The game without a browser (engine 1 item 3): game/session.ts plays a hole in Node through
// its actions alone, the same seed gives the same game, and the stance the walk starts and
// ends at is where player/golfer.ts puts the golfer's feet.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Session, type SessionEvent } from '../../src/game/session';
import { seededStreams } from '../../src/game/rng';
import { stanceFeet } from '../../src/game/stance';
import { createGolfer } from '../../src/player/golfer';
import type { FlowState } from '../../src/game/flow';

const STEP = 1 / 60;

/** A seeded session with its world ready (no views in Node). */
function seededSession(seed: number, opts: { testPutt?: number; difficulty?: 'casual' | 'real' } = {}): Session {
  const streams = seededStreams(seed),
    wind = streams('wind');
  const s = new Session({ difficulty: opts.difficulty ?? 'casual', testPutt: opts.testPutt, random: { wind: () => wind, ball: streams('ball') } });
  s.worldReady();
  return s;
}

/** Plays to the card: skips what can be skipped, swings with the power the distance asks for. */
function playHole(s: Session, maxSteps = 30000): { flow: FlowState[]; steps: number } {
  const flow: FlowState[] = [s.state];
  s.flow.on(to => flow.push(to));
  let steps = 0;
  const step = () => (s.update(STEP), steps++);
  s.start();
  while (steps < maxSteps && !s.flow.is('card', 'finished')) {
    if (s.flow.is('flyover', 'walk', 'replay')) s.pressSwing();
    if (s.state === 'address' && s.meter.state === 'idle') {
      const target = Math.max(0.035, s.putt ? s.putt.pin : Math.min(1, (s.distToPin() / s.club.carry) * 0.97));
      s.pressSwing();
      while (s.meter.state === 'power' && s.meter.power < target) step();
      s.releaseSwing();
      while (s.meter.state === 'accuracy' && s.meter.marker < -0.01) step();
      if (s.meter.state === 'accuracy') s.pressSwing();
    }
    step();
  }
  return { flow, steps };
}

describe('a session in Node', () => {
  it('plays hole 1 to the cup by its actions: strokes, score, the card', () => {
    const s = seededSession(3);
    expect(s.state).toBe('title');
    const { flow } = playHole(s);
    expect(s.state).toBe('card');
    expect(s.scores[0]).toBe(s.stroke);
    expect(s.stroke).toBeGreaterThanOrEqual(1);
    expect(s.stroke).toBeLessThan(8);
    expect(flow.slice(0, 4)).toEqual(['title', 'flyover', 'address', 'swing']);
    expect(flow).toContain('holed');
  });

  it('the same seed plays the same hole; another seed blows another wind', () => {
    const a = seededSession(11),
      b = seededSession(11),
      c = seededSession(12);
    const ra = playHole(a),
      rb = playHole(b);
    expect(rb).toEqual(ra);
    expect(b.ballPos).toEqual(a.ballPos);
    expect(b.stroke).toBe(a.stroke);
    c.start();
    expect(c.wind).not.toEqual(a.wind);
  }, 30_000);

  it('Real and Casual: the round keeps the rules it started with', () => {
    const s = seededSession(5, { difficulty: 'real', testPutt: 3 });
    s.start();
    s.setDifficulty('casual');
    expect(s.rules.difficulty).toBe('real');
    expect(s.putt?.oneStep).toBe(false);
  });

  it('tells the views what to play and show: the strike, the grass, the banner', () => {
    const s = seededSession(3),
      seen = new Set<SessionEvent['type']>();
    s.on(e => seen.add(e.type));
    playHole(s);
    for (const t of ['strike', 'press', 'unpress', 'banner', 'cup', 'land'] as const) expect(seen).toContain(t);
  });

  it('Tee off before the world is ready waits for it', () => {
    const s = new Session({ difficulty: 'casual' });
    s.start();
    expect(s.state).toBe('title');
    expect(s.startWanted).toBe(true);
    s.worldReady();
    expect(s.state).toBe('flyover');
  });
});

describe('the stance', () => {
  it('is where the golfer model puts his feet, at address and in the follow-through', () => {
    const g = createGolfer(),
      out = new THREE.Vector3();
    for (const putting of [false, true])
      for (const swing of [0, 1.2, -0.5, -1.6, -2.4])
        for (const [x, z, yaw] of [
          [0, 0, 0],
          [12.5, -80, 0.4],
          [-3, 40, -2.2],
        ]) {
          g.setPutting(putting);
          g.setSwing(swing);
          g.placeAt({ x, y: 0, z }, yaw, 1.3);
          const want = g.feet(out),
            got = stanceFeet({ x, z }, yaw, swing, putting);
          expect(got.x).toBeCloseTo(want.x, 9);
          expect(got.z).toBeCloseTo(want.z, 9);
        }
  });
});

describe('a hole jump (window.courseEngine, Restart hole)', () => {
  it('from any point of a hole: loading, the new hole built, then its tee; the card kept', () => {
    const s = seededSession(5);
    s.start();
    for (let i = 0; i < 400 && s.state !== 'address'; i++) s.update(STEP);
    s.pressSwing();
    s.update(STEP);
    expect(s.state).toBe('swing');
    const events: string[] = [];
    s.on(e => events.push(e.type));
    expect(s.goToHole(2)).toBe(true);
    expect(s.state).toBe('loading');
    expect(s.goToHole(1)).toBe(false); // already loading
    expect(events).toContain('course');
    expect(s.hole.number).toBe(3);
    s.worldReady();
    expect(s.state).toBe('flyover');
    expect(s.stroke).toBe(1);
    expect(s.meter.state).toBe('idle');
    expect(s.ballPos.x).toBeCloseTo(s.hole.tee.x, 6);
  });
});

describe('save data: the round state and resume (eng/robust, engine 2)', () => {
  it('roundState is what resume takes: the same hole, ball, lie, stroke, card and wind, at address', () => {
    const a = seededSession(9);
    a.start();
    for (let i = 0; i < 400 && a.state !== 'address'; i++) a.update(STEP);
    a.pressSwing();
    for (let i = 0; i < 200 && a.meter.power < 0.6; i++) a.update(STEP);
    a.releaseSwing();
    for (let i = 0; i < 200 && a.meter.state === 'accuracy' && a.meter.marker < -0.01; i++) a.update(STEP);
    a.pressSwing();
    for (let i = 0; i < 20000 && a.state !== 'address'; i++) (a.state === 'walk' ? a.pressSwing() : 0, a.update(STEP));
    const saved = a.roundState()!;
    expect(saved).toMatchObject({ hole: 0, stroke: 2, difficulty: 'casual' });
    expect(saved.history).toHaveLength(1);

    // a new page: the title, its first hole built; Continue round
    const b = seededSession(1234);
    const flow: FlowState[] = [];
    b.flow.on(to => flow.push(to));
    expect(b.resume(saved)).toBe(true);
    expect(b.state).toBe('address');
    expect(flow).toEqual(['flyover', 'address']);
    const back = b.roundState()!;
    expect(back).toEqual({ ...saved, putting: back.putting });
    expect(b.club.id).toBe(a.club.id);
  });

  it('from the middle of another hole: rebuilt in place (loading), then at the saved ball', () => {
    const s = seededSession(4);
    s.start();
    for (let i = 0; i < 400 && s.state !== 'address'; i++) s.update(STEP);
    const r = { difficulty: 'real' as const, hole: 1, stroke: 3, scores: [4, null, null], ball: { x: 1, z: -100 }, lie: 'fairway' as const, wind: { x: 2, z: -1 }, history: [{ x: 0, z: 0 }] };
    expect(s.resume(r)).toBe(true);
    expect(s.state).toBe('loading');
    expect(s.resume(r)).toBe(false); // not while loading
    s.worldReady();
    expect(s.state).toBe('address');
    expect(s.roundState()).toMatchObject({ ...r, ball: { x: 1, z: -100 } });
    expect(s.rules.difficulty).toBe('real');
  });
});

describe('the score is on the card when the flow goes to holed', () => {
  it('a listener on holed reads the hole\'s strokes (the autosave records the hole)', () => {
    const s = seededSession(3);
    let seen: number | null | undefined;
    s.flow.on(to => {
      if (to === 'holed') seen = s.scores[s.holeIndex];
    });
    playHole(s);
    expect(seen).toBe(s.scores[0]);
    expect(typeof seen).toBe('number');
  });
});
