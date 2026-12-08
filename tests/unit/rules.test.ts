// The rules the fixes added or changed: out of bounds decided at rest, the water splash at the
// surface, the drop near where the ball crossed into the water, and the auto club (putter just
// off the green, putter only on it).
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { BallSim, BALL_RADIUS } from '../../src/game/ball';
import { CLUBS, allowedClubs, autoClubIndex, shotParams, stepClub } from '../../src/game/clubs';
import { buildCourse } from '../../src/game/course';
import { HOLE_1 } from '../../src/game/holes/hole1';
import { ellipseEdgeDistance } from '../../src/game/math';
import { mulberry32 } from '../../src/game/rng';
import { dropAllowed, waterDrop } from '../../src/game/rules';
import type { Surface } from '../../src/game/types';

const FRAME = 1 / 60;
function play(sim: BallSim, launch: ReturnType<typeof shotParams>, from = { x: 0, z: 0 }) {
  const events: string[] = [];
  sim.onEvent = type => events.push(type);
  sim.place(from.x, from.z);
  sim.launch(launch);
  for (let i = 0; i < 60 * 120 && ['flight', 'bounce', 'roll'].includes(sim.phase); i++) sim.step(FRAME);
  return events;
}
const PUTTER = CLUBS.findIndex(c => c.id === 'putter');
const idOf = (i: number) => CLUBS[i].id;

describe('out of bounds is decided where the ball comes to rest', () => {
  it('a ball that lands out of bounds and bounces back in is in play', () => {
    // flat fairway with an out-of-bounds band where the 7 iron lands (it carries about 140 m)
    const band = (_x: number, z: number): Surface => (z < -130 && z > -143 ? 'ob' : 'fairway');
    const sim = new BallSim({ heightAt: () => 0, surfaceAt: band });
    const events = play(sim, shotParams({ clubId: '7i', power: 1, lie: 'fairway' }));
    expect(events[1]).toBe('land');
    expect(sim.phase).toBe('rest');
    expect(sim.position.z).toBeLessThan(-143);
    expect(events).not.toContain('ob');
  });

  it('a ball that comes to rest out of bounds is out of bounds, from where it was struck', () => {
    const past = (_x: number, z: number): Surface => (z < -145 ? 'ob' : 'fairway');
    const sim = new BallSim({ heightAt: () => 0, surfaceAt: past });
    const events = play(sim, shotParams({ clubId: '7i', power: 1, lie: 'fairway' }), { x: 3, z: 2 });
    expect(sim.phase).toBe('ob');
    expect(events.at(-1)).toBe('ob');
    expect(events).toContain('land');
    // stroke and distance: the spot the shot was played from
    expect(sim.lastSafe).toEqual({ x: 3, z: 2 });
  });
});

describe('water', () => {
  // a round pond 10 m across round (0, -140): surface at -0.5, bed at -1.7, ground 0 elsewhere
  const inPond = (x: number, z: number) => Math.hypot(x, z + 140) < 10;
  const ground = (x: number, z: number) => (inPond(x, z) ? -1.7 : 0);
  const surf = (x: number, z: number): Surface => (inPond(x, z) ? 'water' : 'fairway');

  it('splashes where the ball meets the water surface, not the pond bed', () => {
    const shot = shotParams({ clubId: '7i', power: 1, lie: 'fairway' });
    const old = new BallSim({ heightAt: ground, surfaceAt: surf });
    play(old, shot);
    const sim = new BallSim({ heightAt: ground, surfaceAt: surf, waterY: -0.5, waterAt: inPond });
    play(sim, shot);
    expect(sim.phase).toBe('water');
    expect(sim.position.y).toBeCloseTo(-0.5, 9);
    // without the surface it went on down to the bed, further on
    expect(old.phase).toBe('water');
    expect(old.position.y).toBeCloseTo(-1.7 + BALL_RADIUS, 9);
    expect(sim.waterEntry!.z).toBeGreaterThan(old.waterEntry!.z);
  });

  it('finds where the ball crossed into the water on its ground track', () => {
    const sim = new BallSim({ heightAt: ground, surfaceAt: surf, waterY: -0.5, waterAt: inPond });
    play(sim, shotParams({ clubId: '7i', power: 1, lie: 'fairway', aimYaw: 0.02 }));
    const c = sim.waterCrossing()!;
    expect(sim.phase).toBe('water');
    // on the pond's edge, on the near side (the ball came from the tee at z = 0)
    expect(Math.hypot(c.x, c.z + 140)).toBeCloseTo(10, 1);
    expect(c.z).toBeGreaterThan(-140);
    // on the line of the shot
    expect(Math.abs(c.x - Math.tan(0.02) * -c.z)).toBeLessThan(0.5);
  });

  it('a ball that is not in the water has no crossing', () => {
    const sim = new BallSim({ heightAt: () => 0, surfaceAt: () => 'fairway' });
    play(sim, shotParams({ clubId: 'sw', power: 1, lie: 'fairway' }));
    expect(sim.waterCrossing()).toBeNull();
  });
});

describe('the drop after water on hole 1', () => {
  const course = buildCourse(HOLE_1),
    pin = HOLE_1.pin,
    D = CONFIG.drop;

  /** The 9 iron from the tee that finds the pond (a golden hole shot), with the water surface. */
  function waterShot() {
    const sim = new BallSim({
      heightAt: course.heightAt,
      surfaceAt: course.surfaceAt,
      cup: { x: pin.x, z: pin.z, radius: 0.054 },
      wind: { x: 1.2, z: -0.8 },
      obstacles: course.trees,
      random: mulberry32(42),
      waterY: course.waterY,
      waterAt: course.waterAt,
    });
    play(sim, shotParams({ clubId: '9i', power: 1, lie: 'tee', aimYaw: 0.1 }), HOLE_1.tee);
    return sim;
  }

  it('drops near the crossing, on dry land, not nearer the hole', () => {
    const sim = waterShot();
    expect(sim.phase).toBe('water');
    const crossing = sim.waterCrossing()!,
      drop = waterDrop(course, crossing, sim.lastSafe),
      reach = Math.hypot(drop.x - crossing.x, drop.z - crossing.z);
    expect(course.waterAt(crossing.x, crossing.z)).toBe(false);
    expect(reach).toBeGreaterThanOrEqual(D.minRadius - 1e-9);
    expect(reach).toBeLessThanOrEqual(D.maxRadius);
    expect(['tee', 'fairway', 'rough']).toContain(course.surfaceAt(drop.x, drop.z));
    expect(course.heightAt(drop.x, drop.z)).toBeGreaterThan(course.waterY + D.minAboveWater);
    expect(Math.hypot(drop.x - pin.x, drop.z - pin.z)).toBeGreaterThanOrEqual(Math.hypot(crossing.x - pin.x, crossing.z - pin.z) - 1e-9);
    // near the point of entry, not back on the tee line
    expect(reach).toBeLessThan(6);
    expect(drop).not.toEqual(sim.lastSafe);
  });

  it('every point round the pond gets a legal drop', () => {
    const w = HOLE_1.water;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      // walk out from the pond's centre to its edge
      let r = 0;
      const at = (d: number) => ({ x: w.x + Math.sin(a) * d, z: w.z - Math.cos(a) * d });
      while (course.waterAt(at(r).x, at(r).z) || course.surfaceAt(at(r).x, at(r).z) === 'water') r += 0.25;
      const crossing = at(r),
        drop = waterDrop(course, crossing, HOLE_1.tee),
        limit = Math.hypot(crossing.x - pin.x, crossing.z - pin.z);
      expect(dropAllowed(course, drop.x, drop.z, limit), `angle ${k}`).toBe(true);
    }
  });

  it('falls back to where the shot was played when nothing legal is in reach', () => {
    // a crossing far out of bounds: nothing in reach is in the general area
    expect(waterDrop(course, { x: 400, z: 400 }, { x: 1, z: 2 })).toEqual({ x: 1, z: 2 });
  });
});

describe('the auto club', () => {
  const fringe = CONFIG.flow.autoPutterFringe;

  it('picks the putter on the green, whatever the distance', () => {
    expect(autoClubIndex('green', 0.5)).toBe(PUTTER);
    expect(autoClubIndex('green', 25, 0)).toBe(PUTTER);
  });

  it('picks the putter just off the green, from the fairway or fringe', () => {
    expect(idOf(autoClubIndex('fairway', 13, 1))).toBe('putter');
    expect(idOf(autoClubIndex('rough', 14, fringe))).toBe('putter');
    expect(idOf(autoClubIndex('tee', 3, 0.5))).toBe('putter');
  });

  it('does not pick the putter from a bunker, or further off the green', () => {
    expect(idOf(autoClubIndex('bunker', 12, 1))).toBe('sw');
    expect(idOf(autoClubIndex('fairway', 16, fringe + 0.5))).toBe('sw');
    expect(idOf(autoClubIndex('rough', 30, 10))).toBe('sw');
  });

  it('picks the shortest club that reaches from further away, as before', () => {
    // the original rule: the shortest full club whose carry is at least distance x factor
    const old = (d: number) => {
      const full = CLUBS.filter(c => c.carry > 0);
      let pick = full[0];
      for (const c of full) if (c.carry >= d * CONFIG.flow.autoClubCarryFactor) pick = c;
      return pick.id;
    };
    for (let d = 20; d <= 260; d += 5) for (const lie of ['tee', 'fairway', 'rough', 'bunker'] as Surface[]) expect(idOf(autoClubIndex(lie, d, 20))).toBe(old(d));
    expect(idOf(autoClubIndex('tee', 150))).toBe('7i');
  });

  it('the fringe distance is measured from the green edge', () => {
    const g = HOLE_1.green;
    expect(ellipseEdgeDistance(g, g.x, g.z)).toBe(0);
    // straight out along the ellipse's own x axis (rotated by g.rot), 2 m past the edge
    const ax = Math.cos(g.rot!),
      az = Math.sin(g.rot!);
    expect(ellipseEdgeDistance(g, g.x + ax * (g.rx + 2), g.z + az * (g.rx + 2))).toBeCloseTo(2, 6);
  });

  it('on the green only the putter may be played', () => {
    expect(allowedClubs('green')).toEqual([PUTTER]);
    expect(stepClub(PUTTER, 1, 'green')).toBe(PUTTER);
    expect(stepClub(PUTTER, -1, 'green')).toBe(PUTTER);
    expect(stepClub(0, 1, 'green')).toBe(PUTTER);
    expect(allowedClubs('fairway').length).toBe(CLUBS.length);
    expect(stepClub(PUTTER, 1, 'fairway')).toBe(0);
  });
});
