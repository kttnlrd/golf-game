// More of the Rules of Golf (eng/physics item 4), in src/game/rules.ts: unplayable-ball relief,
// a lost ball, the maximum score (double par, then pick up; the card shows it), a ball rolling
// off the green into water, and the re-drop and place rule for a ball that would not stay.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { BallSim } from '../../src/game/ball';
import { buildCourse } from '../../src/game/course';
import { HOLES } from '../../src/game/holes';
import { HOLE_1 } from '../../src/game/holes/hole1';
import { bearing, ellipseDist } from '../../src/game/math';
import {
  cappedScore,
  isLostBall,
  maxStrokes,
  mustPickUp,
  settleDrop,
  staysAtRest,
  treeClearance,
  unplayableEligible,
  unplayableOptions,
  unplayableRelief,
  waterDrop,
} from '../../src/game/rules';
import { scoreCard } from '../../src/game/scoring';
import type { Course, Surface, XZ } from '../../src/game/types';

const HR = CONFIG.holeRules;
const course1 = buildCourse(HOLE_1);
const dist = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);

/** A made-up course: flat fairway, but a 40 % ramp for x in [10, 20]. Pin far up the z axis. */
function ramp(): Course {
  const base = buildCourse(HOLE_1);
  return {
    ...base,
    hole: { ...base.hole, pin: { x: 0, z: -500 }, water: null },
    heightAt: (x: number) => (x < 10 ? 0 : x > 20 ? 4 : 0.4 * (x - 10)),
    surfaceAt: (): Surface => 'fairway',
    waterY: -1000,
    trees: [],
  };
}

describe('a ball that would not stay where it is dropped (re-drop, then place: Rules 14.3e, 14.2e)', () => {
  it('stays on flat ground and gentle greens; rolls on a 40 % ramp and on an 8 % green', () => {
    const c = ramp();
    expect(staysAtRest(c, 0, 0)).toBe(true);
    expect(staysAtRest(c, 15, 0)).toBe(false);
    const tilted = (g: number): Course => ({ ...c, heightAt: (x: number) => g * x, surfaceAt: () => 'green' });
    expect(staysAtRest(tilted(0.03), 0, 0)).toBe(true);
    expect(staysAtRest(tilted(0.08), 0, 0)).toBe(false);
  });
  it('the difficulty\'s feel counts (Casual fairway rolls further, so it holds less of a slope)', () => {
    const c: Course = { ...ramp(), heightAt: (x: number) => 0.18 * x };
    expect(staysAtRest(c, 0, 0)).toBe(true);
    expect(staysAtRest(c, 0, 0, { fairway: { rollDecel: 1 } })).toBe(false);
  });
  it('a drop where it stays is left alone', () => {
    expect(settleDrop(ramp(), { x: 3, z: 0 })).toEqual({ x: 3, z: 0, placed: false });
  });
  it('a drop on the ramp is placed on the nearest spot where it stays, not nearer the hole', () => {
    const c = ramp(),
      s = settleDrop(c, { x: 11, z: 0 });
    expect(s.placed).toBe(true);
    expect(staysAtRest(c, s.x, s.z)).toBe(true);
    expect(dist(s, { x: 11, z: 0 })).toBeLessThanOrEqual(1.2);
    expect(dist(s, c.hole.pin)).toBeGreaterThanOrEqual(dist({ x: 11, z: 0 }, c.hole.pin) - 1e-9);
  });
  it('every water drop on the real holes stays at rest', () => {
    for (const h of HOLES) {
      if (!h.water) continue;
      const c = buildCourse(h);
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2,
          crossing = { x: h.water.x + Math.sin(a) * (h.water.rx + 0.5), z: h.water.z - Math.cos(a) * (h.water.rz + 0.5) },
          d = waterDrop(c, crossing, h.tee);
        expect(staysAtRest(c, d.x, d.z), `hole ${h.number} ${k}`).toBe(true);
      }
    }
  });
});

describe('a ball rolling off the green into the water', () => {
  // the green spot nearest hole 1's pond, and a firm putt straight at the pond
  let from: XZ = { x: 0, z: 0 },
    best = Infinity;
  for (let x = -10; x <= 18; x += 0.25)
    for (let z = -162; z <= -138; z += 0.25)
      if (course1.surfaceAt(x, z) === 'green') {
        const e = ellipseDist(HOLE_1.water!, x, z);
        if (e < best) [best, from] = [e, { x, z }];
      }
  const sim = new BallSim({
    heightAt: course1.heightAt,
    surfaceAt: course1.surfaceAt,
    cup: { ...HOLE_1.pin },
    waterY: course1.waterY,
    waterAt: course1.waterAt,
    obstacles: course1.trees,
    flagstick: true,
  });
  sim.place(from.x, from.z);
  sim.launch({ speed: 6, launchAngle: 0, yaw: bearing(from, HOLE_1.water!) });
  for (let i = 0; i < 6000 && ['flight', 'bounce', 'roll'].includes(sim.phase); i++) sim.step(1 / 60);

  it('goes in the water, crossing the hazard\'s edge between the green and the splash', () => {
    expect(sim.phase).toBe('water');
    const crossing = sim.waterCrossing()!;
    expect(course1.surfaceAt(crossing.x, crossing.z)).not.toBe('water');
    expect(dist(crossing, from)).toBeLessThan(dist(sim.waterEntry!, from) + 1e-9);
  });
  it('is dropped near the crossing: dry general area, not nearer the hole, a spot where it stays', () => {
    const crossing = sim.waterCrossing()!,
      d = waterDrop(course1, crossing, sim.lastSafe);
    expect(['tee', 'fairway', 'rough']).toContain(course1.surfaceAt(d.x, d.z));
    expect(dist(d, HOLE_1.pin)).toBeGreaterThanOrEqual(dist(crossing, HOLE_1.pin) - 1e-9);
    expect(dist(d, crossing)).toBeLessThanOrEqual(CONFIG.drop.maxRadius + HR.settleReach);
    expect(staysAtRest(course1, d.x, d.z)).toBe(true);
    // and not back where the putt was played from (that is the fallback)
    expect(d).not.toEqual(from);
  });
});

describe('unplayable ball (Rules 19.2, 19.3)', () => {
  // a ball half a metre from a trunk on hole 1, on the side away from the hole
  const tree = course1.trees
    .filter(t => course1.surfaceAt(t.x, t.z) === 'rough')
    .sort((a, b) => dist(a, HOLE_1.pin) - dist(b, HOLE_1.pin))[0];
  const away = dist(tree, HOLE_1.pin),
    ball = { x: tree.x + ((tree.x - HOLE_1.pin.x) / away) * (tree.trunkRadius + 0.5), z: tree.z + ((tree.z - HOLE_1.pin.z) / away) * (tree.trunkRadius + 0.5) },
    previous = { ...HOLE_1.tee };

  it('is offered among the trees and in bunkers, not in the open, on the green or on the tee', () => {
    expect(unplayableEligible(course1, ball)).toBe(true);
    expect(unplayableEligible(course1, HOLE_1.bunkers[0])).toBe(true);
    expect(unplayableEligible(course1, HOLE_1.pin)).toBe(false);
    expect(unplayableEligible(course1, HOLE_1.tee)).toBe(false);
    expect(unplayableEligible(course1, HOLE_1.fairway.points[1])).toBe(false);
  });
  it('stroke and distance: back to where the last stroke was played, one penalty', () => {
    const r = unplayableRelief(course1, ball, previous, 'stroke-and-distance')!;
    expect(r.spot).toEqual(previous);
    expect(r.penalty).toBe(1);
  });
  it('lateral: within two club-lengths, not nearer the hole, clear of the trunk, a spot where it stays', () => {
    const r = unplayableRelief(course1, ball, previous, 'lateral')!;
    expect(r.penalty).toBe(1);
    expect(dist(r.spot, ball)).toBeLessThanOrEqual(HR.unplayableClubLengths * HR.clubLength + 1e-9);
    expect(dist(r.spot, HOLE_1.pin)).toBeGreaterThanOrEqual(dist(ball, HOLE_1.pin) - 1e-9);
    expect(treeClearance(course1, r.spot.x, r.spot.z)).toBeGreaterThan(treeClearance(course1, ball.x, ball.z));
    expect(staysAtRest(course1, r.spot.x, r.spot.z)).toBe(true);
    expect(['tee', 'fairway', 'rough']).toContain(course1.surfaceAt(r.spot.x, r.spot.z));
  });
  it('back on the line: on the line from the hole through the ball, behind it, clear of the trees', () => {
    const r = unplayableRelief(course1, ball, previous, 'back-on-line')!;
    expect(r.penalty).toBe(1);
    expect(dist(r.spot, HOLE_1.pin)).toBeGreaterThan(dist(ball, HOLE_1.pin));
    // on the line (bearing from the pin the same as the ball's, unless it had to be placed)
    const off = Math.abs(bearing(HOLE_1.pin, r.spot) - bearing(HOLE_1.pin, ball)) * dist(r.spot, HOLE_1.pin);
    expect(off).toBeLessThan(HR.settleReach);
    expect(treeClearance(course1, r.spot.x, r.spot.z)).toBeGreaterThanOrEqual(HR.treeClearance);
  });
  it('from a bunker: the drops stay in the bunker for one penalty, or back on the line outside it for two', () => {
    const b = HOLE_1.bunkers[0],
      opts = unplayableOptions(course1, b, previous),
      by = Object.fromEntries(opts.map(o => [o.option, o]));
    expect(Object.keys(by).sort()).toEqual(['back-on-line', 'back-on-line-outside-bunker', 'lateral', 'stroke-and-distance']);
    expect(course1.surfaceAt(by.lateral.spot.x, by.lateral.spot.z)).toBe('bunker');
    expect(course1.surfaceAt(by['back-on-line'].spot.x, by['back-on-line'].spot.z)).toBe('bunker');
    expect(course1.surfaceAt(by['back-on-line-outside-bunker'].spot.x, by['back-on-line-outside-bunker'].spot.z)).not.toBe('bunker');
    expect(by['back-on-line-outside-bunker'].penalty).toBe(2);
    expect(by.lateral.penalty).toBe(1);
    for (const o of opts) expect(o.label.length).toBeGreaterThan(0);
  });
  it('outside a bunker there is no outside-the-bunker option', () => {
    expect(unplayableRelief(course1, ball, previous, 'back-on-line-outside-bunker')).toBeNull();
  });
});

describe('lost ball (Rule 18.2: stroke and distance)', () => {
  it('a ball at rest deep in the woods is lost; on the fairway or in the light rough it is found', () => {
    let deep: XZ | null = null;
    const b = HOLE_1.bounds;
    for (let x = b.minX; x <= b.maxX && !deep; x += 2)
      for (let z = b.minZ; z <= b.maxZ && !deep; z += 2) if (isLostBall(course1, { x, z })) deep = { x, z };
    expect(deep).not.toBeNull();
    expect(course1.corridorDist(deep!.x, deep!.z)).toBeGreaterThan(HR.lostBall.corridorDistance);
    expect(isLostBall(course1, HOLE_1.fairway.points[1])).toBe(false);
    expect(isLostBall(course1, HOLE_1.pin)).toBe(false);
  });
  it('a ball whose position is not a number is lost', () => {
    expect(isLostBall(course1, { x: NaN, z: 0 })).toBe(true);
  });
  it('the simulator marks a lost ball out of play for stroke and distance from where it was played', () => {
    const sim = new BallSim({ heightAt: () => 0, surfaceAt: () => 'rough' });
    sim.place(2, 3);
    sim.launch({ speed: 30, launchAngle: 0.3 });
    for (let i = 0; i < 6000 && ['flight', 'bounce', 'roll'].includes(sim.phase); i++) sim.step(1 / 60);
    sim.declareLost();
    expect(sim.phase).toBe('ob');
    expect(sim.lost).toBe(true);
    expect(sim.lastSafe).toEqual({ x: 2, z: 3 });
    sim.place(2, 3);
    expect(sim.lost).toBe(false);
  });
});

describe('maximum score: double par, then pick up', () => {
  it('double par per hole, from the config', () => {
    expect(HR.maxStrokesFactor).toBe(2);
    expect(HOLES.map(h => maxStrokes(h.par))).toEqual([6, 8, 10]);
  });
  it('picks up once the strokes taken reach the maximum without holing', () => {
    expect(mustPickUp(5, 3, false)).toBe(false);
    expect(mustPickUp(6, 3, false)).toBe(true);
    expect(mustPickUp(6, 3, true)).toBe(false); // holed with the last stroke allowed: 6 stands
    // penalties count: 5 strokes then a water ball (+1 and the stroke) on a par 3
    expect(mustPickUp(5 + 2, 3, false)).toBe(true);
  });
  it('a score over the maximum is cut to it', () => {
    expect(cappedScore(9, 4)).toBe(8);
    expect(cappedScore(4, 4)).toBe(4);
  });
  it('the scorecard shows the cap: Max n, the capped strokes in the total', () => {
    const c = scoreCard(HOLES, [7, 8, 4]);
    expect(c.holes.map(h => h.strokes)).toEqual([6, 8, 4]);
    expect(c.holes.map(h => h.result)).toEqual(['Max 6', 'Max 8', 'Birdie!']);
    expect(c.holes.map(h => h.capped)).toEqual([true, true, false]);
    expect(c.holes.map(h => h.max)).toEqual([6, 8, 10]);
    expect(c.strokes).toBe(18);
  });
});
