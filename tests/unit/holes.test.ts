// The three holes (course/golf-1 item 2): each as data, playable, seeded, distinct.
import { describe, expect, it } from 'vitest';
import { buildCourse } from '../../src/game/course';
import { HOLES, holeLength } from '../../src/game/holes';
import { aimPoint, distanceAlong, holeLine, pathLength, pointAlong } from '../../src/game/aim';
import { ellipseDist, polylineDist } from '../../src/game/math';
import { slopeAt } from '../../src/game/slope';

describe('the course', () => {
  it('has exactly three holes: par 3 ~150 m, par 4 ~330 m, par 5 ~470 m', () => {
    expect(HOLES.map(h => h.number)).toEqual([1, 2, 3]);
    expect(HOLES.map(h => h.par)).toEqual([3, 4, 5]);
    const len = HOLES.map(holeLength);
    expect(len[0]).toBeGreaterThan(140);
    expect(len[0]).toBeLessThan(160);
    expect(len[1]).toBeGreaterThan(315);
    expect(len[1]).toBeLessThan(345);
    expect(len[2]).toBeGreaterThan(450);
    expect(len[2]).toBeLessThan(490);
  });

  for (const hole of HOLES)
    describe(`hole ${hole.number}`, () => {
      const course = buildCourse(hole);
      it('tee on the tee, pin on the green, the green gentle (at most 2 %)', () => {
        expect(course.surfaceAt(hole.tee.x, hole.tee.z)).toBe('tee');
        expect(course.surfaceAt(hole.pin.x, hole.pin.z)).toBe('green');
        const g = hole.green,
          r = Math.max(g.rx, g.rz);
        let n = 0;
        for (let z = g.z - r; z <= g.z + r; z += 0.5)
          for (let x = g.x - r; x <= g.x + r; x += 0.5)
            if (course.surfaceAt(x, z) === 'green') {
              n++;
              expect(slopeAt(course, x, z, 0.1).slope).toBeLessThanOrEqual(0.0201);
            }
        expect(n).toBeGreaterThan(400); // at least ~100 m² of putting surface
        expect(slopeAt(course, hole.pin.x, hole.pin.z).slope).toBeGreaterThan(0.01);
      });
      it('the fairway runs along the centre line, in bounds and mostly dry', () => {
        const line = holeLine(hole),
          len = pathLength(line);
        let fair = 0,
          n = 0;
        for (let d = 30; d < len - 25; d += 5) {
          const p = pointAlong(line, d),
            s = course.surfaceAt(p.x, p.z);
          n++;
          if (s === 'fairway') fair++;
          expect(s).not.toBe('ob');
        }
        expect(fair / n).toBeGreaterThan(0.75);
      });
      it('no tree stands on the fairway, the green or in the water', () => {
        for (const t of course.trees) {
          expect(polylineDist(hole.fairway.points, t.x, t.z)).toBeGreaterThan(hole.fairway.halfWidth);
          expect(ellipseDist(hole.green, t.x, t.z)).toBeGreaterThan(1);
          expect(course.surfaceAt(t.x, t.z)).not.toBe('water');
        }
      });
      it('is seeded: built twice it is the same', () => {
        const again = buildCourse(hole);
        expect(again.trees).toEqual(course.trees);
        for (const [x, z] of [
          [0, -50],
          [hole.pin.x + 7, hole.pin.z - 3],
          [hole.bounds.minX, hole.bounds.minZ],
        ])
          expect(again.heightAt(x, z)).toBe(course.heightAt(x, z));
      });
    });

  it('hole 2 is a dogleg: trees guard the corner and bunkers sit on the fairway', () => {
    const hole = HOLES[1],
      course = buildCourse(hole),
      line = holeLine(hole);
    // the line turns by more than 40 degrees
    const a = Math.atan2(line[3].x - line[0].x, -(line[3].z - line[0].z)),
      b = Math.atan2(hole.pin.x - line[4].x, -(hole.pin.z - line[4].z));
    expect(Math.abs(b - a)).toBeGreaterThan((40 * Math.PI) / 180);
    // a straight line from the tee to the pin crosses trees at the corner
    let blocked = 0;
    for (let s = 0.3; s < 0.8; s += 0.01) {
      const x = hole.pin.x * s,
        z = hole.pin.z * s;
      if (course.trees.some(t => Math.hypot(t.x - x, t.z - z) < t.canopy.radius)) blocked++;
    }
    expect(blocked).toBeGreaterThan(3);
    expect(hole.water).toBeNull();
    const fairwayBunkers = hole.bunkers.filter(e => ellipseDist(hole.green, e.x, e.z) > 2.5);
    expect(fairwayBunkers.length).toBeGreaterThanOrEqual(2);
  });

  it('hole 3 is a par 5 with a pond across the fairway short of the green', () => {
    const hole = HOLES[2],
      course = buildCourse(hole),
      line = holeLine(hole),
      len = pathLength(line);
    let wet = 0;
    for (let d = 0; d < len; d += 2) {
      const p = pointAlong(line, d);
      if (course.surfaceAt(p.x, p.z) === 'water') wet++;
    }
    expect(wet).toBeGreaterThan(3); // the line crosses it
    expect(distanceAlong(line, hole.water!.x, hole.water!.z)).toBeGreaterThan(len - 110);
  });
});

describe('the first aim', () => {
  it('is the pin within reach', () => {
    const hole = HOLES[0];
    expect(aimPoint(hole, hole.tee, 140)).toEqual(hole.pin);
  });
  it('follows the fairway round a dogleg, one carry away', () => {
    const hole = HOLES[1],
      p = aimPoint(hole, hole.tee, 210);
    expect(Math.hypot(p.x - hole.tee.x, p.z - hole.tee.z)).toBeCloseTo(210, -1);
    expect(polylineDist(hole.fairway.points, p.x, p.z)).toBeLessThan(2);
    // from the corner the pin is in reach of a mid iron
    const corner = hole.fairway.points[3];
    expect(aimPoint(hole, corner, 115)).toEqual(hole.pin);
  });
  it('the putter (no carry) aims at the pin', () => {
    expect(aimPoint(HOLES[2], { x: 0, z: -100 }, 0)).toEqual(HOLES[2].pin);
  });
});
