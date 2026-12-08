// The three holes (course/variety): each as data, playable, seeded, distinct: a downhill par 3
// over water, an uphill hockey-stick par 4, a double-dogleg par 5.
import { describe, expect, it } from 'vitest';
import { buildCourse } from '../../src/game/course';
import { HOLES, holeLength } from '../../src/game/holes';
import { CONFIG } from '../../src/config';
import { aimPoint, distanceAlong, holeLine, lineClear, pathLength, playsAsBetween, pointAlong } from '../../src/game/aim';
import { ellipseDist, polylineDist } from '../../src/game/math';
import { slopeAt } from '../../src/game/slope';

describe('the course', () => {
  it('has exactly three holes: par 3 ~165 m, par 4 ~355 m, par 5 ~515 m', () => {
    expect(HOLES.map(h => h.number)).toEqual([1, 2, 3]);
    expect(HOLES.map(h => h.par)).toEqual([3, 4, 5]);
    const len = HOLES.map(holeLength);
    expect(len[0]).toBeGreaterThan(155);
    expect(len[0]).toBeLessThan(180);
    expect(len[1]).toBeGreaterThan(340);
    expect(len[1]).toBeLessThan(380);
    expect(len[2]).toBeGreaterThan(495);
    expect(len[2]).toBeLessThan(540);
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
      it('the fairway runs along the centre line from its first point, in bounds and mostly dry', () => {
        const line = holeLine(hole),
          len = pathLength(line);
        let fair = 0,
          n = 0;
        for (let d = distanceAlong(line, hole.fairway.points[0].x, hole.fairway.points[0].z) + 5; d < len - 25; d += 5) {
          const p = pointAlong(line, d),
            s = course.surfaceAt(p.x, p.z);
          n++;
          if (s === 'fairway') fair++;
          expect(s).not.toBe('ob');
        }
        // (hole 1's pond crosses the line)
        expect(fair / n).toBeGreaterThan(hole.number === 1 ? 0.45 : 0.75);
      });
      it('no tree stands on the fairway (bar a specimen tree in play), the green or in the water', () => {
        const big = hole.forest?.big ?? [];
        for (const t of course.trees) {
          if (!big.some(b => b.x === t.x && b.z === t.z)) expect(polylineDist(hole.fairway.points, t.x, t.z)).toBeGreaterThan(hole.fairway.halfWidth);
          else expect(polylineDist(hole.fairway.points, t.x, t.z)).toBeGreaterThan(CONFIG.validate.corridorClear + t.trunkRadius);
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

  it('hole 1 is a downhill par 3 off a ridge, all carry over a pond in the valley', () => {
    const hole = HOLES[0],
      c = buildCourse(hole),
      tee = c.heightAt(hole.tee.x, hole.tee.z),
      pin = c.heightAt(hole.pin.x, hole.pin.z);
    expect(tee - pin).toBeGreaterThan(12);
    // it plays at least 12 m shorter than its length
    expect(playsAsBetween(c.heightAt, hole.tee, hole.pin)).toBeLessThan(Math.hypot(hole.pin.x, hole.pin.z) - 12);
    // the pond sits in the valley: lower than the tee and the green, and on the line
    expect(c.waterY).toBeLessThan(pin);
    const line = holeLine(hole);
    let wet = 0;
    for (let d = 0; d < pathLength(line); d += 2) {
      const p = pointAlong(line, d);
      if (c.surfaceAt(p.x, p.z) === 'water') wet++;
    }
    expect(wet).toBeGreaterThan(10);
    expect(c.rocks!.filter(r => r.placed).length).toBeGreaterThanOrEqual(3);
  });

  it('hole 2 is an uphill hockey stick to a raised green, rocks and tall pines at the corner', () => {
    const hole = HOLES[1],
      c = buildCourse(hole),
      pts = hole.fairway.points,
      heading = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.atan2(b.x - a.x, -(b.z - a.z));
    // a long straight leg, then a turn of 60 degrees or more within the last 120 m
    const first = heading(hole.tee, pts[3]),
      last = heading(pts[pts.length - 2], hole.pin);
    expect(last - first).toBeGreaterThan((60 * Math.PI) / 180);
    expect(Math.hypot(pts[3].x, pts[3].z)).toBeGreaterThan(200);
    // uphill: the green 10 m or more above the tee, on a plateau above the approach
    expect(c.heightAt(hole.pin.x, hole.pin.z) - c.heightAt(hole.tee.x, hole.tee.z)).toBeGreaterThan(10);
    const short = pts[pts.length - 2];
    expect(c.heightAt(hole.pin.x, hole.pin.z) - c.heightAt(short.x, short.z)).toBeGreaterThan(2);
    // rocks at the corner, tall pines inside it: the straight line from the tee to the pin is blocked
    expect(c.rocks!.filter(r => r.placed && Math.hypot(r.x - pts[3].x, r.z - pts[3].z) < 45).length).toBeGreaterThanOrEqual(2);
    let blocked = 0;
    for (let s = 0.3; s < 0.9; s += 0.01) {
      const x = hole.pin.x * s,
        z = hole.pin.z * s;
      if (c.trees.some(t => t.s > 1.3 && t.kind === 'pine' && Math.hypot(t.x - x, t.z - z) < t.canopy.radius)) blocked++;
    }
    expect(blocked).toBeGreaterThan(3);
    expect(lineClear(hole, hole.tee, hole.pin)).toBe(false);
  });

  it('hole 3 is a double dogleg with a great tree in play at the second corner', () => {
    const hole = HOLES[2],
      c = buildCourse(hole),
      line = holeLine(hole),
      heading = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.atan2(b.x - a.x, -(b.z - a.z)),
      turns: number[] = [];
    for (let i = 1; i < line.length - 1; i++) turns.push(heading(line[i], line[i + 1]) - heading(line[i - 1], line[i]));
    const right = turns.filter(t => t > 0).reduce((a, b) => a + b, 0),
      left = turns.filter(t => t < 0).reduce((a, b) => a + b, 0);
    expect(right).toBeGreaterThan((30 * Math.PI) / 180);
    expect(left).toBeLessThan((-30 * Math.PI) / 180);
    const oak = c.trees.find(t => t.s >= 2.5)!;
    expect(oak).toBeDefined();
    expect(polylineDist(line, oak.x, oak.z)).toBeLessThan(hole.fairway.halfWidth);
    expect(hole.water).not.toBeNull();
  });
});

describe('the first aim', () => {
  it('is the pin within reach as it plays: hole 1 plays downhill, in reach of a 7 iron', () => {
    const hole = HOLES[0],
      c = buildCourse(hole);
    expect(aimPoint(hole, hole.tee, 140, c.heightAt)).toEqual(hole.pin);
    // without the slope it is out of reach of a 7 iron
    expect(aimPoint(hole, hole.tee, 140)).not.toEqual(hole.pin);
  });
  it('follows the fairway round a dogleg, one carry away, and never across the corner', () => {
    const hole = HOLES[1],
      c = buildCourse(hole),
      p = aimPoint(hole, hole.tee, 210, c.heightAt);
    expect(Math.hypot(p.x - hole.tee.x, p.z - hole.tee.z)).toBeGreaterThan(180);
    expect(polylineDist(hole.fairway.points, p.x, p.z)).toBeLessThan(2);
    expect(lineClear(hole, hole.tee, p)).toBe(true);
    // 230 m out on the straight leg, with the pin in reach, the aim is the corner, not the pin
    const out = pointAlong(holeLine(hole), 230),
      q = aimPoint(hole, out, 160, c.heightAt);
    expect(q).not.toEqual(hole.pin);
    expect(lineClear(hole, out, q)).toBe(true);
    // from round the corner the pin is in reach of a mid iron
    const corner = hole.fairway.points[5];
    expect(aimPoint(hole, corner, 115, c.heightAt)).toEqual(hole.pin);
  });
  it('the putter (no carry) aims at the pin', () => {
    expect(aimPoint(HOLES[2], { x: 0, z: -100 }, 0)).toEqual(HOLES[2].pin);
  });
});
