// The golden scenarios a fix changed on purpose (see changed.ts for which and why), checked
// against their new values.
import { describe, expect, it } from 'vitest';
import { CHANGED, GREEN_ZONE, NEW_VALUES, inGreenZone } from './changed';
import { loadRebuild } from './rebuild';
import { runScenarios, sampleCourse } from './scenarios';
import { buildCourse } from '../../src/game/course';
import { HOLE_1 } from '../../src/game/holes/hole1';
import { slopeAt } from '../../src/game/slope';

const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

describe('golden scenarios changed by the fixes', () => {
  const got = plain(runScenarios(loadRebuild()));
  for (const [key, indices] of Object.entries(CHANGED))
    for (const i of indices)
      it(`${key}[${i}] has its new value`, () => {
        expect(got[key][i]).toEqual(NEW_VALUES[key][i]);
      });
});

describe('hole 1 green zone (gentle green, course/golf-1 item 1)', () => {
  const b = sampleCourse(loadRebuild()),
    course = buildCourse(HOLE_1);
  it('its height samples have their new values', () => {
    let n = 0,
      sum = 0,
      green = 0;
    b.points.forEach((p, i) => {
      if (!inGreenZone(p)) return;
      n++;
      sum += b.heights[i];
      if (b.surfaceList[i] === 'green') green++;
    });
    expect(n).toBe(GREEN_ZONE.samples);
    expect(sum).toBeCloseTo(GREEN_ZONE.heightSum, 9);
    expect(green).toBe(GREEN_ZONE.greenSamples);
  });
  it('the putting surface tilts 1.8 % back to front and nowhere more than 2 %', () => {
    let worst = 0;
    b.points.forEach((p, i) => {
      if (b.surfaceList[i] === 'green') worst = Math.max(worst, slopeAt(course, p.x, p.z, 0.1).slope);
    });
    expect(worst).toBeLessThanOrEqual(0.0201);
    const pin = slopeAt(course, HOLE_1.pin.x, HOLE_1.pin.z);
    expect(pin.slope).toBeCloseTo(0.018, 6);
  });
});
