// The putting changes (tag putting/golf-1): the big casual cup and its capture speed, the
// difficulty presets, and (as they land) putt range scaling, the pin mark and gimmes.
import { describe, expect, it } from 'vitest';
import { BallSim, SURFACES, captureSpeed } from '../../src/game/ball';
import { shotParams } from '../../src/game/clubs';
import { playRules, parseDifficulty } from '../../src/game/difficulty';
import { SwingMeter } from '../../src/game/meter';
import { pinPower, puttRange } from '../../src/game/putting';
import { CONFIG } from '../../src/config';
import { accuracySpread } from '../../src/game/clubs';
import { buildCourse } from '../../src/game/course';
import { HOLE_1 } from '../../src/game/hole1';
import { createPreview } from '../../src/game/preview';
import { PreviewController } from '../../src/game/previewController';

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
