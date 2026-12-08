// Silly greens (src/game/sillyGreens.ts): the time-dependent height the ball, the putt preview
// and the green's mesh share; the putt preview simulating the moving green; the Arcade-only
// switch; the test holes and the validator's entity rules.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { BallSim } from '../../src/game/ball';
import { shotParams } from '../../src/game/clubs';
import { buildCourse } from '../../src/game/course';
import { HazardField } from '../../src/game/entities/field';
import { CLASSIC_HOLES as HOLES } from '../../src/game/holes/classic';
import { ARCADE_TEST_HOLES, arcadeTestCourse } from '../../src/game/holes/arcadeTest';
import { formatHoleJson } from '../../src/game/holes/format';
import { describeIssues, schemaIssues, validateHole } from '../../src/game/holes/validate';
import { createPreview } from '../../src/game/preview';
import { seededStreams } from '../../src/game/rng';
import { Session } from '../../src/game/session';
import { GREEN_MODIFIERS, GreenGrid, createGreenField, timedHeight, type GreenModifierKind } from '../../src/game/sillyGreens';
import type { Hole } from '../../src/game/types';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const TIMED = GREEN_MODIFIERS.filter(k => k !== 'ice');
const withGreen = (kind: GreenModifierKind | undefined, base: Hole = HOLES[0]): Hole => ({ ...base, greenModifier: kind });

describe('the height the physics and the mesh share', () => {
  for (const kind of TIMED)
    it(`${kind}: the mesh's vertices are the physics' heights exactly, at any time; between them the moving part within 3 mm`, () => {
      const course = buildCourse(withGreen(kind)),
        field = createGreenField(kind, course),
        h = timedHeight(course, field),
        grid = new GreenGrid(course, field),
        out = new Float64Array(grid.xs.length);
      let moving = 0;
      for (const t of [0, 0.37, 1.9, 12.25]) {
        if (kind === 'tilt' && t === 1.9) field.afterPutt(1.5);
        grid.heights(t, out);
        for (let k = 0; k < out.length; k += 7) {
          expect(out[k]).toBe(h(grid.xs[k], grid.zs[k], t));
          if (grid.mask[k] > 0.5 && Math.abs(out[k] - course.heightAt(grid.xs[k], grid.zs[k])) > 0.005) moving++;
        }
        // between vertices: the mesh's triangles against the true surface, over the green
        let worst = 0;
        const step = grid.step,
          x0 = grid.xs[0],
          z0 = grid.zs[0];
        for (let n = 0; n < 4000; n++) {
          const i = 2 + ((n * 37) % (grid.cols - 4)),
            j = 2 + ((n * 53) % (grid.rows - 4)),
            fx = ((n * 0.6180339) % 1) * 0.999,
            fz = ((n * 0.4142135) % 1) * 0.999,
            k = j * grid.cols + i;
          if (grid.mask[k] <= 0) continue;
          // the quad's two triangles (PlaneGeometry's split: a-b-d, b-c-d)
          // the modifier's part (what moves): the static ground between vertices is drawn as
          // the course always draws it
          const m = (q: number) => out[q] - grid.base[q],
            a = m(k),
            b = m(k + 1),
            c = m(k + grid.cols + 1),
            d = m(k + grid.cols),
            mesh = fx + fz <= 1 ? a + (b - a) * fx + (d - a) * fz : c + (d - c) * (1 - fx) + (b - c) * (1 - fz),
            x = x0 + (i + fx) * step,
            z = z0 + (j + fz) * step;
          worst = Math.max(worst, Math.abs(mesh - (h(x, z, t) - course.heightAt(x, z))));
        }
        expect(worst).toBeLessThan(0.003);
      }
      expect(moving).toBeGreaterThan(50);
    });

  it('the cup, the flagstick and everything off the green never move', () => {
    for (const kind of TIMED) {
      const course = buildCourse(withGreen(kind)),
        field = createGreenField(kind, course),
        h = timedHeight(course, field),
        { pin } = course.hole;
      for (const t of [0, 1.1, 2.7]) {
        expect(h(pin.x, pin.z, t)).toBe(course.heightAt(pin.x, pin.z));
        expect(h(pin.x + 0.4, pin.z, t)).toBe(course.heightAt(pin.x + 0.4, pin.z));
        expect(h(0, -60, t)).toBe(course.heightAt(0, -60));
      }
    }
  });

  it('the green moves with time (waves) and tilts again after each putt (tilt)', () => {
    const course = buildCourse(withGreen('waves')),
      waves = timedHeight(course, createGreenField('waves', course)),
      p = { x: 4, z: -144 };
    expect(waves(p.x, p.z, 0)).not.toBe(waves(p.x, p.z, 1));
    const tilt = createGreenField('tilt', course),
      before = tilt.offset(p.x, p.z, 5);
    expect(tilt.offset(p.x, p.z, 9)).toBe(before); // still between putts
    tilt.afterPutt(10);
    expect(tilt.offset(p.x, p.z, 10)).toBe(before); // eases from where it was
    expect(tilt.offset(p.x, p.z, 10 + CONFIG.arcade.greens.tilt.seconds)).not.toBeCloseTo(before, 4);
  });

  it('ice: no height change, a slick green the ball rolls much further on', () => {
    const course = buildCourse(withGreen('ice')),
      field = createGreenField('ice', course);
    expect(field.timed).toBe(false);
    expect(timedHeight(course, field)(4, -144, 3)).toBe(course.heightAt(4, -144));
    const roll = (surfaces = {}) => {
      const b = new BallSim({ heightAt: course.heightAt, surfaceAt: course.surfaceAt, surfaces });
      b.place(10, -142);
      b.launch(shotParams({ clubId: 'putter', power: 0.3, lie: 'green', aimYaw: -0.6435 }));
      for (let i = 0; i < 2000 && b.phase === 'roll'; i++) b.step(1 / 60);
      return Math.hypot(b.position.x - 10, b.position.z + 142);
    };
    expect(roll(field.surfaces({}))).toBeGreaterThan(2 * roll());
  });
});

describe('the putt preview on a moving green', () => {
  for (const kind of ['waves', 'molehills', 'turntable'] as const)
    it(`${kind}: the preview simulated from the strike's moment is where the putt goes`, () => {
      const course = buildCourse(withGreen(kind)),
        field = new HazardField(course, { emit: () => {} }),
        from = { x: 11, z: -141 },
        yaw = Math.atan2(4 - from.x, -(-150 - from.z)),
        power = 0.5,
        wind = { x: 0, z: 0 };
      // some time in, then the stroke
      field.advance(1.3, null, false, null, wind);
      const strikeAt = field.t,
        timed = createPreview(course, wind, { timed: { heightAtTime: field.heightAtTime, start: () => strikeAt } }).run(from, 'putter', power, 0, 'green', yaw),
        frozen = createPreview(course, wind).run(from, 'putter', power, 0, 'green', yaw);
      const ball = new BallSim({ heightAt: field.heightAt, surfaceAt: course.surfaceAt, cup: { x: 4, z: -150, radius: CONFIG.cup.radius }, waterY: course.waterY, waterAt: course.waterAt });
      ball.place(from.x, from.z);
      ball.launch(shotParams({ clubId: 'putter', power, accuracy: 0, lie: 'green', aimYaw: yaw }));
      // a substep at a time, so the ball is read the moment it stops (a turntable then carries it)
      for (let i = 0; i < 8000 && ['roll', 'flight', 'bounce'].includes(ball.phase); i++) field.advance(1 / 240, ball, true, null, wind);
      expect(timed.rest.x).toBeCloseTo(ball.position.x, 9);
      expect(timed.rest.z).toBeCloseTo(ball.position.z, 9);
      // a preview that ignored the moving green would be off
      expect(Math.hypot(frozen.rest.x - ball.position.x, frozen.rest.z - ball.position.z)).toBeGreaterThan(0.01);
    });
});

describe('a ball at rest on the hazards', () => {
  it('a turntable carries a resting ball round the cup, its distance from the cup kept', () => {
    const course = buildCourse(withGreen('turntable')),
      field = new HazardField(course, { emit: () => {} }),
      pin = course.hole.pin,
      ball = new BallSim({ heightAt: field.heightAt, surfaceAt: course.surfaceAt, cup: { x: pin.x, z: pin.z, radius: CONFIG.cup.radius }, waterY: course.waterY, waterAt: course.waterAt });
    ball.place(pin.x + 3, pin.z);
    expect(ball.phase).toBe('rest');
    const r0 = Math.hypot(ball.position.x - pin.x, ball.position.z - pin.z);
    field.advance(2, ball, false, null, { x: 0, z: 0 });
    const a = Math.atan2(ball.position.z - pin.z, ball.position.x - pin.x);
    expect(Math.abs(a)).toBeGreaterThan(0.05);
    expect(Math.hypot(ball.position.x - pin.x, ball.position.z - pin.z)).toBeCloseTo(r0, 6);
    // by the cup (the flat middle) it stays put
    ball.place(pin.x + 0.5, pin.z);
    field.advance(2, ball, false, null, { x: 0, z: 0 });
    expect(ball.position.x).toBeCloseTo(pin.x + 0.5, 9);
  });

  it("a barrel's blast knocks a ball at rest within its radius (once, told to the session)", () => {
    const hole: Hole = { ...withGreen('waves'), greenModifier: undefined, entities: [{ id: 'b', type: 'barrel', x: 10, z: -100 }] },
      course = buildCourse(hole),
      field = new HazardField(course, { emit: () => {} }),
      ball = new BallSim({ heightAt: field.heightAt, surfaceAt: course.surfaceAt, cup: { x: hole.pin.x, z: hole.pin.z, radius: CONFIG.cup.radius }, waterY: course.waterY, waterAt: course.waterAt });
    ball.place(12, -100);
    // the golfer walks into the barrel: it goes off beside the resting ball
    field.advance(1 / 60, ball, false, { x: 10.2, z: -100, reach: 0.35 }, { x: 0, z: 0 });
    expect(ball.phase).toBe('flight');
    expect(ball.velocity.x).toBeGreaterThan(0);
    expect(field.takeKnock()).toBe(true);
    expect(field.takeKnock()).toBe(false);
  });
});

describe('a knock in play', () => {
  it('a blast that knocks the ball at address: it flies, then it is played from there with no stroke added', () => {
    const tee = HOLES[0].tee,
      hole: Hole = { ...HOLES[0], entities: [{ id: 'b', type: 'barrel', x: tee.x + 1.8, z: tee.z - 2 }] },
      s = new Session({ difficulty: 'arcade', holes: [hole] });
    s.setArcade({ noRun: true });
    s.worldReady();
    s.start();
    while (s.state === 'flyover') s.pressSwing(), s.update(1 / 60);
    expect(s.state).toBe('address');
    expect(s.stroke).toBe(1);
    // its fuse lit (as a chain from a neighbour would)
    (s.hazards!.entities.live[0].state as { fuse: number }).fuse = 0.01;
    s.update(1 / 60);
    expect(s.state).toBe('flight');
    for (let i = 0; i < 4000 && !s.flow.is('address', 'walk', 'roam'); i++) s.update(1 / 60);
    expect(s.flow.is('address', 'walk', 'roam')).toBe(true);
    expect(s.stroke).toBe(1);
    expect(Math.hypot(s.ballPos.x - tee.x, s.ballPos.z - tee.z)).toBeGreaterThan(0.5);
  });
});

describe('Arcade only', () => {
  const play = (difficulty: 'casual' | 'arcade', hole: Hole) => {
    const streams = seededStreams(4),
      wind = streams('wind'),
      ent = streams('entities'),
      s = new Session({ difficulty, holes: [hole], testPutt: 7.5, random: { wind: () => wind, ball: streams('ball'), entities: () => ent } });
    // the test hole as it is: Arcade's rules without a run (as ?mode=arcade&hole=test<n>)
    s.setArcade({ noRun: true });
    s.worldReady();
    s.start();
    const trace: string[] = [];
    for (let i = 0; i < 1200; i++) {
      if (s.flow.is('flyover')) s.pressSwing();
      if (s.state === 'address' && s.meter.state === 'idle' && i > 100) {
        s.pressSwing();
        while (s.meter.state === 'power' && s.meter.power < s.putt!.pin) s.update(1 / 60);
        s.releaseSwing();
      }
      s.update(1 / 60);
      trace.push(JSON.stringify([s.state, s.ballPos, s.hazards?.snapshot()]));
    }
    return { s, trace };
  };
  it('the hazards and the green act only in Arcade', () => {
    const hole = ARCADE_TEST_HOLES[1],
      casual = play('casual', hole),
      arcade = play('arcade', hole);
    expect(casual.s.hazards).toBeNull();
    expect(arcade.s.hazards).not.toBeNull();
    // in Arcade the putt at the pin rolls into the barrel; in Casual there is no barrel
    const barrel = arcade.s.hazards!.entities.live.find(l => l.def.id === 'barrel-1')!;
    expect(barrel.state.gone).toBe(true);
    expect(casual.trace).not.toEqual(arcade.trace);
  }, 30_000);
  it('the same seed plays the same Arcade hole, step for step', () => {
    const hole = ARCADE_TEST_HOLES[1];
    expect(play('arcade', hole).trace).toEqual(play('arcade', hole).trace);
  }, 30_000);
});

describe('the test holes and the validator', () => {
  for (const [i, h] of ARCADE_TEST_HOLES.entries())
    it(`arcade-test-${i + 1}.json: schema, course rules and house format`, () => {
      const text = readFileSync(resolve(__dirname, `../../data/arcade-test/arcade-test-${i + 1}.json`), 'utf8');
      expect(schemaIssues(JSON.parse(text))).toEqual([]);
      const issues = validateHole(h);
      expect(issues, describeIssues(`test ${i + 1}`, issues)).toEqual([]);
      expect(formatHoleJson(h)).toBe(text.replace(/\r\n/g, '\n'));
    });

  it('?hole=test<n> and ?green= pick the test course and swap its greens', () => {
    expect(arcadeTestCourse('2')).toBeNull();
    const c = arcadeTestCourse('test2', 'molehills')!;
    expect(c.first).toBe(1);
    expect(c.holes.map(h => h.greenModifier)).toEqual(ARCADE_TEST_HOLES.map(() => 'molehills'));
    expect(arcadeTestCourse('test3', 'none')!.holes[2].greenModifier).toBeUndefined();
  });

  it('the schema names bad entities and modifiers', () => {
    const base = JSON.parse(JSON.stringify(HOLES[0]));
    const bad = {
      ...base,
      greenModifier: 'lava',
      entities: [
        { id: 'a', type: 'barrel', x: 0, z: -40 },
        { id: 'a', type: 'rocket', x: 0, z: -40 },
        { id: 'r', type: 'car_road', x: 0, z: -40, params: { path: [1, 2, 3] } },
        { id: 'p', type: 'pickup', x: 0, z: -40, params: { kind: 'gems' } },
        { id: 'g', type: 'gust_zone', x: 0, z: -40, params: { radius: -1, what: { no: 1 } } },
        { id: 'x', type: 'barrel', x: 0, z: -40, colour: 'red' },
      ],
    };
    expect(schemaIssues(bad).map(i => i.path)).toEqual([
      '$.greenModifier',
      '$.entities[1].id',
      '$.entities[1].type',
      '$.entities[2].params.path',
      '$.entities[3].params.kind',
      '$.entities[4].params.what',
      '$.entities[4].params.radius',
      '$.entities[5].colour',
    ]);
  });

  it('the entities rule: in bounds, off the tee box, 3 m clear of the pin, off a moving green', () => {
    const h: Hole = {
      ...HOLES[0],
      greenModifier: 'waves',
      entities: [
        { id: 'ok', type: 'barrel', x: 0, z: -40 },
        { id: 'ob', type: 'barrel', x: 80, z: -40 },
        { id: 'tee', type: 'trampoline', x: 1, z: 2 },
        { id: 'pin', type: 'sprinkler', x: 5, z: -151 },
        { id: 'green', type: 'barrel', x: 8, z: -145 },
        { id: 'gust', type: 'gust_zone', x: 4, z: -146 },
      ],
    };
    const issues = validateHole(h).filter(i => i.rule === 'entities');
    expect(issues.map(i => i.path)).toEqual(['$.entities[1]', '$.entities[2]', '$.entities[3]', '$.entities[3]', '$.entities[4]']);
    expect(validateHole({ ...h, greenModifier: 'ice' }).filter(i => i.rule === 'entities').map(i => i.path)).toEqual(['$.entities[1]', '$.entities[2]', '$.entities[3]']);
  });
});
