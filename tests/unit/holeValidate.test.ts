// The hole format (data/holes/*.json) and its validator (src/game/holes/validate.ts): every
// hole file passes the schema and every course rule, and each rule catches a hole broken on
// purpose. `npm run validate:holes` runs this file alone.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCourse } from '../../src/game/course';
import { HOLES } from '../../src/game/holes';
import { CLASSIC_HOLES } from '../../src/game/holes/classic';
import { formatHoleJson } from '../../src/game/holes/format';
import { HoleFormatError, describeIssues, parseHole, parForLength, schemaIssues, shotsToGreen, validateCourse, validateHole, type HoleRule } from '../../src/game/holes/validate';
import type { Hole } from '../../src/game/types';

const DIR = resolve(__dirname, '../../data/holes');
const files = readdirSync(DIR).filter(f => f.endsWith('.json')).sort();
const read = (f: string) => readFileSync(resolve(DIR, f), 'utf8');
const copy = (h: Hole): Hole => JSON.parse(JSON.stringify(h));
const rules = (h: Hole): HoleRule[] => [...new Set(validateHole(h).map(i => i.rule))];

describe('every hole file', () => {
  it('there is one file per hole in the course, hole1.json …', () => {
    expect(files).toEqual(HOLES.map(h => `hole${h.number}.json`));
    expect(validateCourse(HOLES)).toEqual([]);
  });
  for (const f of files)
    describe(f, () => {
      const text = read(f),
        data = JSON.parse(text);
      it('has the schema', () => expect(schemaIssues(data)).toEqual([]));
      it('keeps every course rule', () => {
        const issues = validateHole(parseHole(data, f));
        expect(issues, describeIssues(f, issues)).toEqual([]);
      });
      it('is the hole the game plays, and is written in the house format', () => {
        const hole = parseHole(data, f);
        expect(HOLES[hole.number - 1]).toEqual(hole);
        expect(formatHoleJson(hole)).toBe(text.replace(/\r\n/g, '\n'));
      });
    });
});

describe('the schema', () => {
  it('names every bad field', () => {
    const bad = { ...JSON.parse(read('hole1.json')), par: 6, tee: { x: 'a', z: 0 }, extra: 1 };
    delete bad.bounds;
    const paths = schemaIssues(bad).map(i => i.path);
    expect(paths).toEqual(expect.arrayContaining(['$.par', '$.tee.x', '$.extra', '$.bounds']));
    expect(() => parseHole(bad, 'bad.json')).toThrow(HoleFormatError);
    expect(() => parseHole(bad, 'bad.json')).toThrow(/bad\.json: 4 problems/);
  });
  it('a fairway needs two points and bunkers a list', () => {
    const h = JSON.parse(read('hole1.json'));
    h.fairway.points = [{ x: 0, z: 0 }];
    h.bunkers = {};
    expect(schemaIssues(h).map(i => i.path)).toEqual(['$.fairway.points', '$.bunkers']);
  });
});

// the broken holes are made from the ORIGINAL three (their spots were worked out on them)
describe('each rule catches a broken hole', () => {
  const [h1, h2, h3] = CLASSIC_HOLES;
  it('pin outside the green', () => {
    const h = copy(h1);
    h.pin = { x: 4, z: -120 };
    expect(rules(h)).toContain('pin-on-green');
  });
  it('tee in a bunker, or out of bounds', () => {
    const h = copy(h1);
    h.bunkers.push({ x: 0, z: 0, rx: 4, rz: 3 });
    expect(rules(h)).toEqual(['tee-safe']);
    const o = copy(h1);
    o.bounds.maxZ = -5;
    expect(rules(o)).toContain('tee-safe');
  });
  it('fairway spline running out of bounds', () => {
    const h = copy(h2);
    h.fairway.points[4] = { x: 135, z: -262 };
    expect(rules(h)).toContain('fairway-in-bounds');
  });
  it('water over the green, a bunker in the pond, bunkers swallowing the green', () => {
    const w = copy(h1);
    w.water = { x: 8, z: -150, rx: 10, rz: 19, rot: -0.15 };
    expect(rules(w)).toContain('hazard-overlap');
    const b = copy(h1);
    b.bunkers.push({ x: 24, z: -138, rx: 4, rz: 3 });
    expect(validateHole(b).map(i => i.message)).toContain('bunker 2 runs into the pond');
    const s = copy(h3);
    s.bunkers.push({ x: 12, z: -480, rx: 9, rz: 6 }, { x: 4, z: -470, rx: 6, rz: 6 });
    expect(validateHole(s).some(i => /putting surface/.test(i.message))).toBe(true);
  });
  it('a tree on the fairway centre, the tee or the green (placed by hand)', () => {
    for (const at of [
      { x: 1, z: -60 },
      { x: 0, z: 2 },
      { x: 4, z: -155 },
    ]) {
      const h = copy(h1);
      h.forest = { trees: [at] };
      expect(rules(h)).toContain('trees-clear');
    }
  });
  it('par against length: 250 m and 470 m are the lines', () => {
    expect([parForLength(150), parForLength(250), parForLength(251), parForLength(470), parForLength(471)]).toEqual([3, 3, 4, 4, 5]);
    const h = copy(h2);
    h.par = 3;
    expect(rules(h)).toEqual(['par-length']);
    expect(validateHole(h)[0].message).toMatch(/par 3 at 335 m/);
  });
  it('a hole that cannot be finished: a lake wider than the longest carry across the line', () => {
    const h = copy(h3);
    h.water = { x: -10, z: -250, rx: 120, rz: 150 };
    h.fairway.points = h.fairway.points.map(p => ({ ...p }));
    expect(shotsToGreen(h)).toBeNull();
    expect(rules(h)).toContain('completable');
  });
  it('the shipped holes reach the green in regulation (par minus 2)', () => {
    expect(HOLES.map(h => shotsToGreen(h))).toEqual([1, 2, 3]);
  });
});

describe('trees placed and removed by hand', () => {
  it('a hole without them grows the same woods; removing takes trees out, placing adds one', () => {
    const base = buildCourse(CLASSIC_HOLES[1]).trees,
      t = base[10],
      h = copy(CLASSIC_HOLES[1]);
    h.forest = { ...h.forest, remove: [{ x: t.x, z: t.z, r: 0.5 }], trees: [{ x: -30, z: -60 }] };
    const after = buildCourse(h).trees;
    expect(after.length).toBe(base.length);
    expect(after.some(a => a.x === t.x && a.z === t.z)).toBe(false);
    expect(after.at(-1)).toMatchObject({ x: -30, z: -60 });
    expect(after.slice(0, 10)).toEqual(base.slice(0, 10));
  });
});
