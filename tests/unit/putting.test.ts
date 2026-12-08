// The putting changes (tag putting/golf-1): the big casual cup and its capture speed, the
// difficulty presets, and (as they land) putt range scaling, the pin mark and gimmes.
import { describe, expect, it } from 'vitest';
import { BallSim, SURFACES, captureSpeed } from '../../src/game/ball';
import { shotParams } from '../../src/game/clubs';
import { playRules, parseDifficulty } from '../../src/game/difficulty';
import { SwingMeter } from '../../src/game/meter';
import { isGimme } from '../../src/game/rules';
import { pinPower, puttRange } from '../../src/game/putting';
import { CONFIG } from '../../src/config';
import { accuracySpread } from '../../src/game/clubs';
import { buildCourse } from '../../src/game/course';
import { HOLE_1 } from '../../src/game/holes/hole1';
import { createPreview } from '../../src/game/preview';
import { PreviewController } from '../../src/game/previewController';
import { arrowLength, slopeArrows, slopeAt } from '../../src/game/slope';
import { CameraRig } from '../../src/camera/cameraRig';
import * as THREE from 'three';
import type { Course } from '../../src/game/types';

const GREEN = SURFACES.green.rollDecel;
const flatGreen = () => ({ heightAt: () => 0, surfaceAt: () => 'green' as const });

/** A straight putt along -z on a flat green at a cup `dist` m away, `offset` m to the side,
 * arriving at the cup's line at `arrive` m/s. Returns how it ended. */
function puttAt(cup: { radius: number; captureSpeed?: number }, dist: number, offset: number, arrive: number) {
  const sim = new BallSim({ ...flatGreen(), cup: { x: offset, z: -dist, ...cup } }),
    events: string[] = [];
  sim.onEvent = t => events.push(t);
  sim.place(0, 0);
  sim.launch({ speed: Math.sqrt(arrive * arrive + 2 * GREEN * dist) });
  for (let i = 0; i < 60 * 60 && ['flight', 'bounce', 'roll'].includes(sim.phase); i++) sim.step(1 / 60);
  return { phase: sim.phase, lipout: events.includes('lipout'), rest: { ...sim.position } };
}

describe('the casual cup', () => {
  const casual = playRules('casual').cup,
    real = playRules('real').cup;

  it('is about three times the real cup, with its own capture speed', () => {
    expect(casual.radius).toBe(0.16);
    expect(casual.radius / real.radius).toBeGreaterThan(2.9);
    expect(casual.captureSpeed).toBe(2.4);
    expect(real.radius).toBe(0.054);
    expect(real.captureSpeed).toBeUndefined();
  });

  it('capture speed: the configured speed over the middle, falling to 0 at the rim', () => {
    expect(captureSpeed(0, casual.radius, casual.captureSpeed)).toBe(2.4);
    expect(captureSpeed(0.08, casual.radius, casual.captureSpeed)).toBeCloseTo(2.4 * Math.sqrt(0.75), 12);
    expect(captureSpeed(0.16, casual.radius, casual.captureSpeed)).toBe(0);
    // the real cup keeps the original rule
    expect(captureSpeed(0, real.radius, real.captureSpeed)).toBe(1.63);
  });

  it('a firm putt (2 m/s at the cup, would roll 3.6 m past) drops dead centre', () => {
    expect(puttAt(casual, 4, 0, 2).phase).toBe('holed');
    // the real cup: the same putt lips out or runs past
    expect(puttAt(real, 4, 0, 2).phase).toBe('rest');
  });

  it('a putt 12 cm off line drops in the casual cup and misses the real one', () => {
    expect(puttAt(casual, 4, 0.12, 0.6).phase).toBe('holed');
    expect(puttAt(real, 4, 0.12, 0.6).phase).toBe('rest');
  });

  it('a ram still lips out', () => {
    const r = puttAt(casual, 4, 0.05, 3.2);
    expect(r.lipout).toBe(true);
    expect(r.phase).toBe('rest');
  });

  it('a ball that dies on the lip of the big cup drops', () => {
    expect(puttAt(casual, 3, 0.1, 0.05).phase).toBe('holed');
  });
});

describe('difficulty presets', () => {
  it('Casual: big cup, gimmes, scaled one-press putts, slower putt meter', () => {
    const c = playRules('casual');
    expect(c).toMatchObject({ difficulty: 'casual', scaledPutt: true, puttAccuracy: false, gimmeRadius: 0.5, puttPowerRate: 0.45 });
    expect(c.cup).toEqual({ radius: 0.16, captureSpeed: 2.4 });
  });

  it('Real: the original rules (cup 0.054 m, no gimme, 20 m putter, accuracy tap)', () => {
    const r = playRules('real');
    expect(r).toMatchObject({ difficulty: 'real', scaledPutt: false, puttAccuracy: true, gimmeRadius: 0, puttPowerRate: CONFIG.meter.powerRate });
    expect(r.cup).toEqual({ radius: CONFIG.cup.radius, captureSpeed: undefined });
  });

  it('Real plays exactly as the original: putts at the cup match the default (golden) simulator', () => {
    const r = playRules('real');
    for (const power of [0.06, 0.15, 0.3, 0.5])
      for (const offset of [0, 0.02, 0.05]) {
        const run = (cup: { radius: number; captureSpeed?: number }, putterRange?: number) => {
          const sim = new BallSim({ ...flatGreen(), cup: { x: offset, z: -3, ...cup } });
          sim.place(0, 0);
          sim.launch(shotParams({ clubId: 'putter', power, lie: 'green', putterRange }));
          for (let i = 0; i < 60 * 30 && sim.phase === 'roll'; i++) sim.step(1 / 60);
          return { phase: sim.phase, ...sim.position };
        };
        expect(run(r.cup, puttRange(r, 3))).toEqual(run({ radius: 0.054 }));
      }
    // and the preview from the golden scenario
    const course = buildCourse(HOLE_1),
      wind = { x: 1.2, z: -0.8 },
      a = createPreview(course, wind).run({ x: 6, z: -142 }, 'putter', 0.4, 0, 'green', -0.3),
      b = createPreview(course, wind, { cup: r.cup, puttRange: f => puttRange(r, Math.hypot(HOLE_1.pin.x - f.x, HOLE_1.pin.z - f.z)) }).run({ x: 6, z: -142 }, 'putter', 0.4, 0, 'green', -0.3);
    expect(b).toEqual(a);
  });

  it('unknown or missing stored values fall back to Casual', () => {
    expect(parseDifficulty(null)).toBe('casual');
    expect(parseDifficulty('hard')).toBe('casual');
    expect(parseDifficulty('real')).toBe('real');
    expect(parseDifficulty('casual')).toBe('casual');
  });
});

/** A putt with the putter on a flat green, no cup: how far it rolls. */
function rollOf(power: number, range: number): number {
  const sim = new BallSim(flatGreen());
  sim.place(0, 0);
  sim.launch(shotParams({ clubId: 'putter', power, lie: 'green', putterRange: range }));
  for (let i = 0; i < 60 * 60 && sim.phase === 'roll'; i++) sim.step(1 / 60);
  return Math.hypot(sim.position.x, sim.position.z);
}

describe('the putt meter scaled to the putt', () => {
  const casual = playRules('casual'),
    real = playRules('real');

  it('Casual: 100 % rolls 1.5 x the distance to the hole, never under 3 m', () => {
    expect(puttRange(casual, 10)).toBeCloseTo(15, 12);
    expect(puttRange(casual, 4)).toBeCloseTo(6, 12);
    expect(puttRange(casual, 1)).toBe(3);
    expect(puttRange(casual, 0)).toBe(3);
  });

  it('Real: a fixed 20 m, as the original', () => {
    expect(puttRange(real, 1)).toBe(20);
    expect(puttRange(real, 15)).toBe(20);
    // and the launch speed matches the original rule (no putterRange given)
    expect(shotParams({ clubId: 'putter', power: 0.4, lie: 'green', putterRange: puttRange(real, 6) })).toEqual(
      shotParams({ clubId: 'putter', power: 0.4, lie: 'green' }),
    );
  });

  it('the pin mark: two thirds of the meter for any putt over 2 m (Casual); distance / 20 (Real)', () => {
    expect(pinPower(puttRange(casual, 8), 8)).toBeCloseTo(2 / 3, 12);
    expect(pinPower(puttRange(casual, 1.5), 1.5)).toBeCloseTo(0.5, 12);
    expect(pinPower(puttRange(real, 5), 5)).toBeCloseTo(0.25, 12);
    // a putt longer than the real putter reaches: capped at the meter's top
    expect(pinPower(puttRange(real, 30), 30)).toBe(CONFIG.meter.maxPower);
  });

  it('a putt at the pin mark power rolls to the hole on flat green', () => {
    for (const dist of [1, 2.5, 6, 12])
      for (const rules of [casual, real]) {
        const range = puttRange(rules, dist);
        expect(rollOf(pinPower(range, dist), range)).toBeCloseTo(dist, 1);
      }
  });

  it('putting fills the meter slower in Casual; Real keeps the original rate', () => {
    expect(casual.puttPowerRate).toBeLessThan(CONFIG.meter.powerRate);
    expect(real.puttPowerRate).toBe(CONFIG.meter.powerRate);
    const m = new SwingMeter();
    m.rate = casual.puttPowerRate;
    m.press();
    m.update(1);
    expect(m.power).toBeCloseTo(casual.puttPowerRate, 12);
  });
});

describe('one-press putting', () => {
  it('one-step: the release is the stroke, dead straight, no accuracy step', () => {
    const m = new SwingMeter();
    m.oneStep = true;
    m.rate = playRules('casual').puttPowerRate;
    m.press();
    for (let i = 0; i < 60; i++) expect(m.update(1 / 60)).toBeNull();
    const r = m.release();
    expect(r).not.toBeNull();
    expect(r!.marker).toBe(0);
    expect(r!.grade).toBe('perfect');
    expect(r!.power).toBeCloseTo(0.45, 9);
    expect(m.state).toBe('done');
  });

  it('one-step: a release with almost no power still cancels', () => {
    const m = new SwingMeter();
    m.oneStep = true;
    m.press();
    m.update(0.01);
    expect(m.release()).toBeNull();
    expect(m.state).toBe('idle');
  });

  it('two-step (Real putts, full swings): the release goes to the accuracy tap', () => {
    const m = new SwingMeter();
    m.press();
    m.update(0.5);
    expect(m.release()).toBeNull();
    expect(m.state).toBe('accuracy');
    expect(playRules('real').puttAccuracy).toBe(true);
    expect(playRules('casual').puttAccuracy).toBe(false);
  });
});

describe('the putt preview: the whole break line', () => {
  it('draws the roll all the way to rest, every preview.puttDotSpacing metres', () => {
    const course = buildCourse(HOLE_1),
      rules = playRules('casual'),
      pin = HOLE_1.pin,
      from = { x: pin.x - 4.8, z: pin.z + 6.4 },
      dist = Math.hypot(pin.x - from.x, pin.z - from.z),
      opts = { cup: rules.cup, puttRange: (f: { x: number; z: number }) => puttRange(rules, Math.hypot(pin.x - f.x, pin.z - f.z)) },
      ctl = new PreviewController(createPreview(course, { x: 0, z: 0 }, opts), course.heightAt, accuracySpread),
      // a putt that stops short of the hole, aimed left of it
      power = 0.5 * pinPower(puttRange(rules, dist), dist),
      yaw = Math.round(Math.atan2(pin.x - from.x, -(pin.z - from.z)) / CONFIG.preview.aimStep) * CONFIG.preview.aimStep;
    ctl.update({ from, clubId: 'putter', lie: 'green', yaw, meterState: 'power', power, time: 0 });
    const direct = createPreview(course, { x: 0, z: 0 }, opts).run(from, 'putter', Math.round(power / CONFIG.preview.powerStep) * CONFIG.preview.powerStep, 0, 'green', yaw);
    const rolled = direct.path.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - direct.path[i].x, p.z - direct.path[i].z), 0);
    expect(ctl.view.path.length).toBe(Math.floor(rolled / CONFIG.preview.puttDotSpacing));
    const last = ctl.view.path[ctl.view.path.length - 1];
    expect(Math.hypot(last.x - direct.rest.x, last.z - direct.rest.z)).toBeLessThan(CONFIG.preview.puttDotSpacing);
    // the carry readout is the strength in metres on this putt's meter
    expect(ctl.view.carry).toBeCloseTo(power * puttRange(rules, dist), 9);
  });
});

describe('the putting camera and slope arrows', () => {
  const course = buildCourse(HOLE_1);

  it('slope arrows cover the green and point downhill', () => {
    const arrows = slopeArrows(course);
    expect(arrows.length).toBeGreaterThan(50);
    for (const a of arrows) {
      expect(course.surfaceAt(a.x, a.z)).toBe('green');
      expect(Math.hypot(a.dx, a.dz)).toBeCloseTo(1, 9);
      // half a metre along the arrow is lower than half a metre against it (on the green: at
      // its edge the ground beyond can be a bunker's lip or the pond's bank)
      const ax = a.x + a.dx * 0.5,
        az = a.z + a.dz * 0.5,
        bx = a.x - a.dx * 0.5,
        bz = a.z - a.dz * 0.5;
      if (course.surfaceAt(ax, az) !== 'green' || course.surfaceAt(bx, bz) !== 'green') continue;
      expect(course.heightAt(a.x + a.dx * 0.5, a.z + a.dz * 0.5)).toBeLessThan(course.heightAt(a.x - a.dx * 0.5, a.z - a.dz * 0.5));
    }
  });

  it('reads the green: a gentle back-to-front slope (toward the tee, +z) of 1.5 to 2 % (scope 3.1)', () => {
    const pin = slopeAt(course, HOLE_1.pin.x, HOLE_1.pin.z);
    expect(pin.dz).toBeGreaterThan(0.95);
    expect(pin.slope).toBeGreaterThanOrEqual(0.015);
    expect(pin.slope).toBeLessThanOrEqual(0.02);
    // nowhere on the green steeper than 2 %
    const g = HOLE_1.green;
    for (let z = g.z - g.rz; z <= g.z + g.rz; z += 0.5)
      for (let x = g.x - g.rx; x <= g.x + g.rx; x += 0.5)
        if (course.surfaceAt(x, z) === 'green') expect(slopeAt(course, x, z, 0.1).slope).toBeLessThanOrEqual(0.0201);
    // a flat spot draws no arrow
    expect(slopeAt({ heightAt: () => 1 }, 0, 0).slope).toBe(0);
  });

  it('steeper ground draws a longer arrow, capped', () => {
    expect(arrowLength(0.02)).toBeGreaterThan(arrowLength(0.01));
    expect(arrowLength(0.01)).toBeCloseTo(CONFIG.putting.arrowMinLength + 0.01 * CONFIG.putting.arrowLengthPerSlope, 12);
    expect(arrowLength(1)).toBe(CONFIG.putting.arrowMaxLength);
  });

  it('the putting view is lower and closer than the full-swing address', () => {
    const C = CONFIG.camera;
    expect(C.puttUp).toBeLessThan(C.addressUp);
    expect(C.puttBack).toBeLessThan(C.addressBack);
    expect(C.puttUp).toBeLessThan(1.3);
    expect(C.puttBack).toBeLessThan(2.8);
  });

  it('top-down: the camera looks down on the ball and the hole, both in frame', () => {
    const camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 16 / 9, 0.05, 6000),
      rig = new CameraRig(camera, course as Course),
      pin = HOLE_1.pin;
    for (const d of [1, 6, 14]) {
      const ball = { x: pin.x - d * 0.6, y: course.heightAt(pin.x - d * 0.6, pin.z + d * 0.8) + 0.02, z: pin.z + d * 0.8 },
        yaw = Math.atan2(pin.x - ball.x, -(pin.z - ball.z));
      rig.topDown = true;
      rig.setAddress(ball, yaw, true, true);
      rig.update(0, { x: 0, y: 0, z: 0 });
      camera.updateMatrixWorld();
      // looking mostly down
      const dir = new THREE.Vector3();
      camera.getWorldDirection(dir);
      expect(dir.y).toBeLessThan(-0.95);
      expect(camera.position.y - course.heightAt(pin.x, pin.z)).toBeGreaterThanOrEqual(CONFIG.camera.topDownMinHeight - 0.5);
      // both the ball and the hole inside the screen
      for (const p of [ball, { x: pin.x, y: course.heightAt(pin.x, pin.z), z: pin.z }]) {
        const v = new THREE.Vector3(p.x, p.y, p.z).project(camera);
        expect(Math.abs(v.x)).toBeLessThan(1);
        expect(Math.abs(v.y)).toBeLessThan(1);
      }
      // the putt runs up the screen: the hole above the ball
      const vb = new THREE.Vector3(ball.x, ball.y, ball.z).project(camera),
        vp = new THREE.Vector3(pin.x, course.heightAt(pin.x, pin.z), pin.z).project(camera);
      if (d > 2) expect(vp.y).toBeGreaterThan(vb.y);
    }
    // back behind the ball when it is off
    rig.topDown = false;
    rig.setAddress({ x: 0, y: course.heightAt(0, -140), z: -140 }, 0, true, true);
    rig.update(0, { x: 0, y: 0, z: 0 });
    expect(rig.pos.y - course.heightAt(0, -140)).toBeLessThan(2);
  });
});

describe('gimmes', () => {
  const casual = playRules('casual'),
    real = playRules('real'),
    cup = { x: 0, z: -4 };

  it('Casual: at rest within putting.gimmeRadius (0.5 m) of the cup is a gimme; Real has none', () => {
    expect(casual.gimmeRadius).toBe(0.5);
    expect(real.gimmeRadius).toBe(0);
    expect(isGimme({ x: 0.3, z: -4.3 }, cup, casual.gimmeRadius)).toBe(true);
    expect(isGimme({ x: 0, z: -3.5 }, cup, casual.gimmeRadius)).toBe(true);
    expect(isGimme({ x: 0, z: -3.49 }, cup, casual.gimmeRadius)).toBe(false);
    expect(isGimme({ x: 0.3, z: -4.3 }, cup, real.gimmeRadius)).toBe(false);
  });

  it('a putt that dies 0.3 m short is holed by holeOut, with no holed event', () => {
    const sim = new BallSim({ ...flatGreen(), cup: { ...cup, ...casual.cup } }),
      events: string[] = [];
    sim.onEvent = t => events.push(t);
    sim.place(0, 0);
    sim.launch({ speed: Math.sqrt(2 * GREEN * 3.7) });
    for (let i = 0; i < 60 * 30 && sim.phase === 'roll'; i++) sim.step(1 / 60);
    expect(sim.phase).toBe('rest');
    expect(isGimme(sim.position, cup, casual.gimmeRadius)).toBe(true);
    sim.holeOut();
    expect(sim.phase).toBe('holed');
    expect(sim.position.x).toBe(0);
    expect(sim.position.z).toBe(-4);
    expect(events).not.toContain('holed');
  });

  it('holeOut does nothing to a moving ball', () => {
    const sim = new BallSim({ ...flatGreen(), cup: { ...cup, ...casual.cup } });
    sim.place(0, 0);
    sim.launch({ speed: 2 });
    sim.holeOut();
    expect(sim.phase).toBe('roll');
  });
});

describe('feel (Casual only): gentler rough, more fairway roll', () => {
  const casual = playRules('casual'),
    real = playRules('real');

  /** A full shot on flat ground of one surface, calm: where it landed and rested. */
  function play(clubId: string, rules: ReturnType<typeof playRules>, surface: 'fairway' | 'rough', lie = 'fairway') {
    const sim = new BallSim({ heightAt: () => 0, surfaceAt: () => surface, surfaces: rules.surfaces });
    let land: { x: number; z: number } | null = null;
    sim.onEvent = (t, d) => {
      if (t === 'land' && !land) land = { x: d.x, z: d.z };
    };
    sim.place(0, 0);
    sim.launch(shotParams({ clubId, power: 1, lie: lie as 'fairway', lies: rules.lies }));
    for (let i = 0; i < 60 * 120 && ['flight', 'bounce', 'roll'].includes(sim.phase); i++) sim.step(1 / 60);
    const l = land as unknown as { x: number; z: number };
    return { carry: Math.hypot(l.x, l.z), total: Math.hypot(sim.position.x, sim.position.z) };
  }

  it('fairway carries in calm are unchanged; the ball runs further after landing', () => {
    for (const club of ['driver', '7i', 'pw']) {
      const c = play(club, casual, 'fairway'),
        r = play(club, real, 'fairway');
      expect(c.carry).toBe(r.carry);
      expect(c.total).toBeGreaterThan(r.total);
    }
  });

  it('from the rough: x0.92 speed, x0.7 spin in Casual (x0.85, x0.45 in Real)', () => {
    const base = shotParams({ clubId: '7i', power: 1, lie: 'fairway' }),
      c = shotParams({ clubId: '7i', power: 1, lie: 'rough', lies: casual.lies }),
      r = shotParams({ clubId: '7i', power: 1, lie: 'rough', lies: real.lies });
    expect(c.speed / base.speed).toBeCloseTo(0.92, 12);
    expect(r.speed / base.speed).toBeCloseTo(0.85, 12);
    expect(r).toEqual(shotParams({ clubId: '7i', power: 1, lie: 'rough' }));
    // backspin = club spin x lie spin x (0.5 + 0.5 power curve); at full power the curve is 1
    expect(c.backspinRpm / base.backspinRpm).toBeCloseTo(0.7, 12);
    expect(play('7i', casual, 'fairway', 'rough').carry).toBeGreaterThan(play('7i', real, 'fairway', 'rough').carry);
  });

  it('Real: no overrides, the simulator is the original', () => {
    expect(real.lies).toEqual({});
    expect(real.surfaces).toEqual({});
    expect(play('5i', real, 'fairway')).toEqual(play('5i', { ...real, surfaces: {} }, 'fairway'));
  });
});
