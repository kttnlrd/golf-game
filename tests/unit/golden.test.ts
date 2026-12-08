// The physics golden test. The numbers in golden/physics.json were recorded from the ORIGINAL
// minified build (tests/unit/bundle.ts runs its own functions): carries and roll-outs for
// every club, the 7 iron in a 20 km/h head, tail and cross wind, putts, cup capture and
// lip-outs, rough and bunker lies, accuracy, the meter, and shots on the real hole through
// the trees. The rebuilt modules must give exactly the same numbers, except the entries
// tests/unit/changed.ts lists (changed on purpose by a fix; changed.test.ts checks those).
//
// Re-record (only if the original build itself changes): RECORD_GOLDEN=1 npx vitest run golden
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBundle } from './bundle';
import { loadRebuild } from './rebuild';
import { CHANGED, GREEN_ZONE, inGreenZone } from './changed';
import { runScenarios, sampleCourse } from './scenarios';

const FILE = resolve(__dirname, 'golden/physics.json');
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

describe('golden numbers from the original build', () => {
  it('the bundle gives the recorded numbers', () => {
    const got = plain(runScenarios(loadBundle()));
    if (process.env.RECORD_GOLDEN === '1' || !existsSync(FILE)) writeFileSync(FILE, JSON.stringify(got, null, 1) + '\n');
    expect(got).toEqual(JSON.parse(readFileSync(FILE, 'utf8')));
  });

  it('the rebuilt rules give exactly the same numbers (bar the changes in changed.ts)', () => {
    const golden = JSON.parse(readFileSync(FILE, 'utf8'));
    const got = plain(runScenarios(loadRebuild()));
    for (const key of Object.keys(golden)) {
      const skip = CHANGED[key];
      if (!skip) expect(got[key], key).toEqual(golden[key]);
      else {
        expect(Object.keys(got[key]), key).toEqual(Object.keys(golden[key]));
        for (const k of Object.keys(golden[key])) {
          const i = Array.isArray(golden[key]) ? Number(k) : k;
          if (!skip.includes(i)) expect(got[key][k], `${key}[${k}]`).toEqual(golden[key][k]);
        }
      }
    }
    expect(Object.keys(got)).toEqual(Object.keys(golden));
  });
});

describe('the height function', () => {
  it('matches the bundle exactly on a 5 m grid and a 0.7 m grid round the green (bar the green zone)', () => {
    const a = sampleCourse(loadBundle()),
      b = sampleCourse(loadRebuild());
    expect(b.heights.length).toBe(a.heights.length);
    let worst = 0,
      zone = 0;
    for (let i = 0; i < a.heights.length; i++) {
      // the green and its fringe were flattened on purpose (changed.ts, GREEN_ZONE)
      if (inGreenZone(b.points[i])) {
        zone++;
        continue;
      }
      worst = Math.max(worst, Math.abs(a.heights[i] - b.heights[i]));
      expect(b.surfaceList[i], `surface at ${b.points[i].x}, ${b.points[i].z}`).toBe(a.surfaceList[i]);
    }
    expect(worst).toBe(0);
    expect(zone).toBe(GREEN_ZONE.samples);
  });
});
