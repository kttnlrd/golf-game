// The shot preview flies the active special ball: the split's two side lines, sticky's rest at
// its landing, heavy's shorter carry; none of it without a ball.
import { describe, expect, it } from 'vitest';
import { buildCourse } from '../../src/game/course';
import { HOLE_1 } from '../../src/game/holes/hole1';
import { createPreview } from '../../src/game/preview';
import type { SpecialBall } from '../../src/game/specialBalls';

const course = buildCourse(HOLE_1);
const tee = course.hole.tee;
// aimLine 3: the line drawn on past the landing to rest (Laser Sight), so sticky's stop shows
const run = (effect: SpecialBall | null) => createPreview(course, { x: 0, z: 0 }, { effect: () => effect, aimLine: () => 3 }).run(tee, '7i', 0.8, 0, 'tee', 0);
const dist = (a: { x: number; z: number }) => Math.hypot(a.x - tee.x, a.z - tee.z);

describe('the preview with a special ball', () => {
  it('the normal ball: one line, no sides', () => {
    expect(run(null).sides ?? []).toHaveLength(0);
  });
  it('split: two side lines beside the main one', () => {
    const r = run('split');
    expect(r.sides).toHaveLength(2);
    for (const s of r.sides!) expect(s.length).toBeGreaterThan(2);
    const ends = r.sides!.map(s => s[s.length - 1]!);
    expect(Math.hypot(ends[0]!.x - ends[1]!.x, ends[0]!.z - ends[1]!.z)).toBeGreaterThan(2);
  });
  it('sticky rests where it lands; the normal ball moves on', () => {
    const s = run('sticky'),
      n = run(null);
    const gap = (r: typeof s) => Math.hypot(r.rest!.x - r.land!.x, r.rest!.z - r.land!.z);
    expect(gap(s)).toBeLessThan(0.05);
    expect(gap(n)).toBeGreaterThan(0.5);
  });
  it('heavy carries a little shorter', () => {
    expect(dist(run('heavy').land!)).toBeLessThan(dist(run(null).land!));
  });
  it('the same ball gives the same line', () => {
    expect(run('split')).toEqual(run('split'));
  });
});
