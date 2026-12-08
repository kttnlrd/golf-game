// Arcade's hole generator (src/game/arcade/generator.ts, runCourse.ts): the same seed gives the
// same hole; every hole of 100 runs (1,000 with ARCADE_FULL=1, CI's generator job) passes the
// course validator and can be played within par + 2; each run's pars make a sensible card; the
// acts look and play as their styles say; the entities sit where the contract allows; the daily
// seed is stable over a UTC day.
import { beforeAll, describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { generateHole, generateHoleDetailed, hashSeed } from '../../src/game/arcade/generator';
import { courseForRun, dailySeed, generatedHoleForRun, holePlace, parPlan } from '../../src/game/arcade/runCourse';
import { buildCourse } from '../../src/game/course';
import { HOLES } from '../../src/game/holes';
import { formatHoleJson } from '../../src/game/holes/format';
import { entityIssues, holeLength, parForLength, parseHole, schemaIssues, shotsToGreen, validateCourse, validateHole } from '../../src/game/holes/validate';
import { ellipseDist, polylineDist } from '../../src/game/math';
import type { Hole } from '../../src/game/types';

const G = CONFIG.arcade.generator;
/** Runs in the property test: 100 in a normal `vitest run`, 1,000 with ARCADE_FULL=1 (CI's
 * separate generator job); ARCADE_SEEDS overrides both. */
const SEEDS = Number(process.env.ARCADE_SEEDS) || (process.env.ARCADE_FULL === '1' ? 1000 : 100);
const STYLES = ['meadow', 'links', 'badlands'];
const HAZARDS = ['barrel', 'trampoline', 'sprinkler', 'car_road', 'gust_zone'];

interface Made {
  seed: number;
  holes: Hole[];
  retries: number[];
  ms: number[];
}
const runs: Made[] = [];

beforeAll(() => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const pars = parPlan(seed),
      made: Made = { seed, holes: [], retries: [], ms: [] };
    for (let n = 1; n <= 9; n++) {
      const { act, holeInAct } = holePlace(n),
        t0 = performance.now(),
        r = generateHoleDetailed({ seed: hashSeed(seed, 'hole', n), act, holeInAct, par: pars[n - 1] });
      made.ms.push(performance.now() - t0);
      made.holes.push(r.hole);
      made.retries.push(r.retries);
    }
    runs.push(made);
  }
}, 900_000);

describe('determinism', () => {
  it('the same input gives the same hole, to the byte', () => {
    for (const input of [
      { seed: 1, act: 0, holeInAct: 0 },
      { seed: 987654321, act: 1, holeInAct: 2 },
      { seed: 42, act: 2, holeInAct: 1, par: 5 },
    ] as const) {
      const a = generateHole(input),
        b = generateHole(input);
      expect(formatHoleJson(a)).toBe(formatHoleJson(b));
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
  });

  it('a run is the same every time, and generatedHoleForRun is its hole n', () => {
    const a = courseForRun(2024),
      b = courseForRun(2024);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    for (const n of [1, 5, 9]) expect(JSON.stringify(generatedHoleForRun(2024, n))).toBe(JSON.stringify(a[n - 1]));
    expect(JSON.stringify(courseForRun(2025))).not.toBe(JSON.stringify(a));
  });

  it('the property sweep made the same holes courseForRun makes', () => {
    expect(JSON.stringify(courseForRun(7))).toBe(JSON.stringify(runs[6].holes));
  });
});

describe(`validity: ${SEEDS} runs of 9 holes`, () => {
  it('every hole has the format schema, passes every course rule and is reachable within par + 2', () => {
    const bad: string[] = [];
    for (const r of runs)
      r.holes.forEach((h, i) => {
        // the hole as its file would hold it, read back through the schema
        const back = parseHole(JSON.parse(formatHoleJson(h))),
          course = buildCourse(back),
          issues = validateHole(back, course),
          shots = shotsToGreen(back, course);
        if (issues.length) bad.push(`run ${r.seed} hole ${i + 1}: ${issues.map(x => `[${x.rule}] ${x.message}`).join('; ')}`);
        if (shots === null || shots > back.par + 2) bad.push(`run ${r.seed} hole ${i + 1}: green in ${shots} shots`);
        if (parForLength(holeLength(back)) !== back.par) bad.push(`run ${r.seed} hole ${i + 1}: par ${back.par} at ${holeLength(back).toFixed(0)} m`);
      });
    expect(bad.slice(0, 10)).toEqual([]);
  }, 900_000);

  it('every run is numbered 1 to 9 in order', () => {
    for (const r of runs) expect(validateCourse(r.holes)).toEqual([]);
  });

  it('records retries, and few holes need one; generation is far inside the loading budget', () => {
    const retries = runs.flatMap(r => r.retries),
      ms = runs.flatMap(r => r.ms).sort((a, b) => a - b),
      retried = retries.filter(k => k > 0).length;
    runs.forEach(r => r.holes.forEach((h, i) => expect(h.params?.retries).toBe(r.retries[i])));
    expect(Math.max(...retries)).toBeLessThan(G.maxAttempts);
    expect(retried / retries.length).toBeLessThan(0.1);
    const mean = ms.reduce((s, v) => s + v, 0) / ms.length,
      p99 = ms[Math.floor(ms.length * 0.99)];
    // the world's own load is about 200 ms a hole (view/world.ts); a hole's generation is a
    // small share of it
    expect(mean).toBeLessThan(40);
    expect(p99).toBeLessThan(150);
    console.info(`arcade generator: ${retries.length} holes, ${retried} retried (${((100 * retried) / retries.length).toFixed(2)} %), mean ${mean.toFixed(1)} ms, p99 ${p99.toFixed(1)} ms, max ${ms[ms.length - 1].toFixed(1)} ms`);
  });
});

describe('par mix', () => {
  it('each run has 2-3 par 3s, 4-5 par 4s, 2-3 par 5s, a total of 33-37, and no par 3 boss', () => {
    for (const r of runs) {
      const pars = r.holes.map(h => h.par),
        n = (p: number) => pars.filter(x => x === p).length,
        total = pars.reduce((s, p) => s + p, 0);
      expect(n(3), `run ${r.seed}`).toBeGreaterThanOrEqual(2);
      expect(n(3)).toBeLessThanOrEqual(3);
      expect(n(4)).toBeGreaterThanOrEqual(4);
      expect(n(4)).toBeLessThanOrEqual(5);
      expect(n(5)).toBeGreaterThanOrEqual(2);
      expect(n(5)).toBeLessThanOrEqual(3);
      expect(total).toBeGreaterThanOrEqual(33);
      expect(total).toBeLessThanOrEqual(37);
      for (const b of [2, 5, 8]) expect(pars[b]).not.toBe(3);
      for (const a of [0, 3, 6]) expect(new Set(pars.slice(a, a + 3)).size).toBeGreaterThan(1);
    }
  });

  it('every template turns up', () => {
    const seen = new Set(runs.flatMap(r => r.holes.map(h => h.params?.template)));
    expect([...seen].sort()).toEqual(['doglegL', 'doglegR', 'double', 'hockeyL', 'hockeyR', 'sbend', 'straight']);
  });
});

describe('act styles', () => {
  const byAct = (act: number) => runs.flatMap(r => r.holes.slice(act * 3, act * 3 + 3));
  const mean = (hs: Hole[], f: (h: Hole) => number) => hs.reduce((s, h) => s + f(h), 0) / hs.length;
  const hazards = (h: Hole) => (h.entities ?? []).filter(e => HAZARDS.includes(e.type)).length;

  it('acts are Meadow, Links, Badlands, and the third hole of each is a boss hole', () => {
    for (const r of runs)
      r.holes.forEach((h, i) => {
        expect(h.style).toBe(STYLES[Math.floor(i / 3)]);
        expect(h.params?.boss).toBe(i % 3 === 2);
        expect(h.params?.act).toBe(Math.floor(i / 3));
      });
  });

  it('Meadow has few hazards and calm greens, Links more sand and gusts, Badlands the most hazards and wild greens', () => {
    const [m, l, b] = [0, 1, 2].map(byAct);
    expect(mean(m, hazards)).toBeLessThan(mean(l, hazards));
    expect(mean(l, hazards)).toBeLessThan(mean(b, hazards));
    expect(mean(m, h => h.bunkers.length)).toBeLessThan(mean(l, h => h.bunkers.length));
    expect(mean(l, h => (h.entities ?? []).filter(e => e.type === 'gust_zone').length)).toBeGreaterThanOrEqual(1);
    expect(mean(m, h => (h.entities ?? []).filter(e => e.type === 'gust_zone').length)).toBe(0);
    for (const h of m) if (h.greenModifier) expect(['waves', 'molehills']).toContain(h.greenModifier);
    for (const h of b) expect(h.greenModifier).toBeDefined();
    expect(b.some(h => h.greenModifier === 'turntable')).toBe(true);
    expect(m.some(h => !h.greenModifier)).toBe(true);
    // the Links are sparse of trees, the Meadow wooded
    expect(mean(l, h => h.forest?.count ?? 0)).toBeLessThan(mean(m, h => h.forest?.count ?? 0) / 2);
  });

  it('boss holes always have a silly green, and the Badlands boss a groundskeeper', () => {
    for (const r of runs) {
      for (const i of [2, 5, 8]) expect(r.holes[i].greenModifier).toBeDefined();
      const keeper = (r.holes[8].entities ?? []).filter(e => e.type === 'enemy_spawn' && e.params?.kind === 'groundskeeper');
      expect(keeper.length).toBe(1);
      for (const i of [0, 1, 3, 4, 6, 7]) expect((r.holes[i].entities ?? []).some(e => e.params?.kind === 'groundskeeper')).toBe(false);
    }
  });

  it('greens stay gentle (at most 2 %) before any modifier', () => {
    for (const r of runs) for (const h of r.holes) expect(Math.hypot(h.greenSlope.back, h.greenSlope.side)).toBeLessThanOrEqual(0.02);
  });

  it('the Links have the stronger wind range; a hand-made hole keeps the original wind', () => {
    const S = G.styles as Record<string, { windKmh?: number[] }>;
    expect(S.meadow.windKmh).toBeUndefined();
    expect(S.links.windKmh![0]).toBeGreaterThan(0);
    expect(S.links.windKmh![1]).toBeGreaterThan(CONFIG.wind.maxKmh);
  });
});

describe('entities', () => {
  it('each sits inside the OB line, off the tee box, clear of the pin, with a unique id', () => {
    for (const r of runs) for (const h of r.holes) expect(entityIssues(h)).toEqual([]);
    // (a silly green builds the hole to find its moving part: 9,000 holes in the full run)
  }, 120_000);

  it('hazards stay off the green, the water and the sand; pickups and enemies are in the rough or on the fairway', () => {
    const bad: string[] = [];
    for (const r of runs.slice(0, 100))
      for (const h of r.holes) {
        const course = buildCourse(h);
        for (const e of h.entities ?? []) {
          const s = course.surfaceAt(e.x, e.z),
            where = `run ${r.seed} hole ${h.number} ${e.id} on ${s}`;
          if (['barrel', 'trampoline', 'sprinkler'].includes(e.type) && !['fairway', 'rough'].includes(s)) bad.push(where);
          if (e.type === 'pickup' && !['rough', 'fairway'].includes(s)) bad.push(where);
          if (e.type === 'enemy_spawn' && !['rough', 'fairway'].includes(s)) bad.push(where);
          if (['barrel', 'trampoline', 'sprinkler', 'pickup'].includes(e.type) && ellipseDist(h.green, e.x, e.z) < 1) bad.push(`${where} (green)`);
        }
      }
    expect(bad).toEqual([]);
  }, 120_000);

  it('the first look: every hole has a bird by where the tee shot lands, a pickup near the line and a hazard', () => {
    const bad: string[] = [];
    for (const r of runs)
      r.holes.forEach((h, i) => {
        const where = `run ${r.seed} hole ${h.number}`,
          es = h.entities ?? [],
          bird = es.find(e => e.type === 'enemy_spawn' && !e.params?.boss && ['plover', 'goose'].includes(String(e.params?.kind)));
        if (!bird) bad.push(`${where}: no plover or goose`);
        else if (h.par > 3 && Math.hypot(bird.x, bird.z) < 90) bad.push(`${where}: the bird is short of the landing zone`);
        if (i === 0 && bird?.params?.kind !== 'plover') bad.push(`${where}: hole 1 opens with a plover`);
        if (i === 1 && bird?.params?.kind !== 'goose') bad.push(`${where}: hole 2 opens with geese`);
        if (!es.some(e => e.type === 'pickup' && polylineDist([{ x: 0, z: 0 }, ...h.fairway.points, h.pin], e.x, e.z) < h.fairway.halfWidth + 6)) bad.push(`${where}: no pickup by the line`);
        if (!es.some(e => HAZARDS.includes(e.type))) bad.push(`${where}: no hazard`);
      });
    expect(bad.slice(0, 20)).toEqual([]);
  });

  it('params follow the contract', () => {
    const kinds = { pickup: ['coins', 'ball', 'repair', 'club_part', 'lost_ball'], enemy_spawn: ['plover', 'gopher', 'goose', 'groundskeeper'] };
    let roads = 0;
    for (const r of runs)
      for (const h of r.holes)
        for (const e of h.entities ?? []) {
          if (e.type === 'pickup' || e.type === 'enemy_spawn') expect(kinds[e.type]).toContain(e.params?.kind);
          if (e.type === 'pickup' && e.params?.kind === 'ball') expect(G.entity.specialBalls).toContain(e.params.item);
          if (e.type === 'gust_zone') for (const k of ['radius', 'strength', 'period']) expect(typeof e.params?.[k]).toBe('number');
          if (e.type === 'car_road') {
            roads++;
            const path = e.params?.path as number[];
            expect(path.length).toBeGreaterThanOrEqual(4);
            expect(path.length % 2).toBe(0);
            expect(typeof e.params?.speed).toBe('number');
            expect(Number.isInteger(e.params?.cars)).toBe(true);
            expect(h.style).toBe('badlands');
          }
        }
    expect(roads).toBeGreaterThan(0);
  });
});

describe('daily seed', () => {
  it('is the same all through a UTC day and changes the next day', () => {
    const a = dailySeed(new Date('2026-12-08T00:00:00Z'));
    expect(dailySeed(new Date('2026-12-08T23:59:59.999Z'))).toBe(a);
    expect(dailySeed(new Date('2026-12-09T00:00:00Z'))).not.toBe(a);
    expect(dailySeed(new Date('2025-12-08T12:00:00Z'))).not.toBe(a);
  });

  it('is pinned: the same day gives the same seed in every build', () => {
    expect(dailySeed(new Date('2026-12-08T12:00:00Z'))).toBe(PINNED_DAILY);
    expect(Number.isInteger(PINNED_DAILY) && PINNED_DAILY >= 0 && PINNED_DAILY < 2 ** 32).toBe(true);
  });
});

describe('hand-made holes', () => {
  it('have no style, modifier or entities and still pass every rule', () => {
    for (const h of HOLES) {
      expect(h.style).toBeUndefined();
      expect(h.entities).toBeUndefined();
      expect(validateHole(h)).toEqual([]);
    }
  });

  it('the schema rejects a wrong style, modifier or entity', () => {
    const base = JSON.parse(formatHoleJson(HOLES[0]));
    const paths = (extra: object) => schemaIssues({ ...base, ...extra }).map(i => i.path);
    expect(paths({ style: 'desert' })).toEqual(['$.style']);
    expect(paths({ greenModifier: 'lava' })).toEqual(['$.greenModifier']);
    expect(paths({ entities: [{ id: 'a', type: 'ufo', x: 0, z: -50 }] })).toEqual(['$.entities[0].type']);
    expect(paths({ entities: [{ id: 'a', type: 'barrel', x: 0, z: -50, params: { a: { b: 1 } } }] })).toEqual(['$.entities[0].params.a']);
    expect(paths({ params: { boss: true, act: 2 } })).toEqual([]);
  });

  it('the entity rule catches an entity on the tee, by the pin, out of bounds or a repeated id', () => {
    const h = HOLES[0],
      issues = entityIssues({
        ...h,
        entities: [
          { id: 'a', type: 'barrel', x: 0, z: 0 },
          { id: 'b', type: 'barrel', x: h.pin.x + 1, z: h.pin.z },
          { id: 'c', type: 'barrel', x: 500, z: -50 },
          { id: 'c', type: 'car_road', x: 0, z: -80, params: { path: [-40, -80, 900, -80] } },
        ],
      });
    expect(issues.map(i => i.message)).toEqual([
      'barrel a is on the tee box',
      'barrel b is within 3 m of the pin',
      'barrel c is out of bounds',
      'the id c is used twice',
      'car_road c: its path leaves the OB line',
    ]);
  });
});

/** dailySeed for 2026-12-08 (UTC): changing it changes every player's daily run. */
const PINNED_DAILY = 3997346210;
