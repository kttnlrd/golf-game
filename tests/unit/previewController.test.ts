// The preview cache (fix 1): a value already simulated is never simulated again, the work in
// a frame is capped, and the dispersion markers wait for the aim to settle. Fewer dots: no
// full-power ghost, and the dispersion is two end markers, not an arc of dots.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { accuracySpread } from '../../src/game/clubs';
import { buildCourse } from '../../src/game/course';
import { HOLE_1 } from '../../src/game/holes/hole1';
import { SwingMeter } from '../../src/game/meter';
import { createPreview, type ShotPreview } from '../../src/game/preview';
import { PreviewController, type PreviewInput } from '../../src/game/previewController';

const PV = CONFIG.preview;
const DT = 1 / 60;

/** A stand-in preview: a straight shot whose carry is 100 m x power, counting its runs. */
function fake() {
  const calls: { power: number; accuracy: number; yaw: number }[] = [];
  const preview: ShotPreview = {
    run(from, _club, power, accuracy, _lie, yaw) {
      calls.push({ power, accuracy, yaw });
      const d = 100 * power,
        y = yaw + accuracy * 0.1,
        land = { x: from.x + Math.sin(y) * d, z: from.z - Math.cos(y) * d };
      return { path: [{ x: from.x, y: 0, z: from.z }, { ...land, y: 0 }], land, rest: land };
    },
  };
  return { preview, calls };
}

const base = (over: Partial<PreviewInput> = {}): PreviewInput => ({
  from: { x: 0, z: 0 },
  clubId: '7i',
  lie: 'fairway',
  yaw: 0,
  meterState: 'idle',
  power: 1,
  time: 0,
  ...over,
});

describe('PreviewController', () => {
  it('runs nothing again while nothing changes', () => {
    const f = fake(),
      ctl = new PreviewController(f.preview, () => 0, accuracySpread);
    for (let i = 0; i < 30; i++) ctl.update(base({ time: i * DT }));
    // the carry run, then the two dispersion end markers (hooked and sliced), one a frame
    expect(f.calls.length).toBe(3);
    const v = ctl.version;
    for (let i = 30; i < 90; i++) ctl.update(base({ time: i * DT }));
    expect(f.calls.length).toBe(3);
    expect(ctl.version).toBe(v);
    expect(ctl.view.spread.length).toBe(2);
    expect(ctl.view.carry).toBeCloseTo(100, 9);
  });

  it('never runs more than maxSimsPerFrame in a frame', () => {
    const f = fake(),
      ctl = new PreviewController(f.preview, () => 0, accuracySpread);
    let yaw = 0;
    for (let i = 0; i < 200; i++) {
      const before = f.calls.length;
      yaw += i % 50 < 25 ? 0.01 : 0;
      ctl.update(base({ yaw, time: i * DT }));
      expect(f.calls.length - before).toBeLessThanOrEqual(PV.maxSimsPerFrame);
    }
  });

  it('a power seen once is not simulated again as the meter rises and falls', () => {
    const f = fake(),
      ctl = new PreviewController(f.preview, () => 0, accuracySpread),
      meter = new SwingMeter();
    ctl.update(base());
    meter.press();
    const perSweep: number[] = [];
    let t = 0;
    for (let sweep = 0; sweep < 3; sweep++) {
      const before = f.calls.length;
      // one rise and fall of the meter
      for (let i = 0; i < Math.ceil((2 * CONFIG.meter.maxPower) / CONFIG.meter.powerRate / DT); i++) {
        meter.update(DT);
        ctl.update(base({ meterState: 'power', power: meter.power, time: (t += DT) }));
      }
      perSweep.push(f.calls.length - before);
    }
    // the first sweep fills the cache (at most one run per power step); the others run nothing
    expect(perSweep[0]).toBeLessThanOrEqual(Math.round(CONFIG.meter.maxPower / PV.powerStep) + 1);
    expect(perSweep[1]).toBe(0);
    expect(perSweep[2]).toBe(0);
    // every run was at a quantised power
    for (const c of f.calls) expect(Math.abs(c.power / PV.powerStep - Math.round(c.power / PV.powerStep))).toBeLessThan(1e-9);
  });

  it('while powering only the meter power is simulated: no full-power ghost, no dispersion', () => {
    const f = fake(),
      ctl = new PreviewController(f.preview, () => 0, accuracySpread);
    ctl.update(base({ power: 0.5 }));
    const before = f.calls.length;
    for (let i = 1; i <= 40; i++) ctl.update(base({ meterState: 'power', power: i * 0.02, time: i * DT }));
    const powering = f.calls.slice(before);
    expect(powering.every(c => c.accuracy === 0 && c.power <= 0.8 + 1e-9)).toBe(true);
    expect(powering.some(c => c.power === 1)).toBe(false);
    expect(ctl.view.spread).toEqual([]);
    expect('ghost' in ctl.view).toBe(false);
  });

  it('the carry dots are preview.dotSpacing apart', () => {
    const f = fake(),
      ctl = new PreviewController(f.preview, () => 0, accuracySpread);
    ctl.update(base());
    expect(ctl.view.path.length).toBe(Math.floor(100 / PV.dotSpacing));
    const [a, b] = ctl.view.path;
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(PV.dotSpacing, 6);
  });

  it('a tiny aim change (under half an aim step) reuses the run', () => {
    const f = fake(),
      ctl = new PreviewController(f.preview, () => 0, accuracySpread);
    ctl.update(base());
    ctl.update(base({ yaw: PV.aimStep * 0.4, time: DT }));
    expect(f.calls.filter(c => c.accuracy === 0).length).toBe(1);
  });

  it('while the aim turns, the dispersion markers are the last ones turned, then simulated once it settles', () => {
    const f = fake(),
      ctl = new PreviewController(f.preview, () => 0, accuracySpread);
    let t = 0;
    for (let i = 0; i < 10; i++) ctl.update(base({ time: (t += DT) }));
    const arc0 = ctl.view.spread;
    // turn 0.2 rad over 24 frames: only carry runs, no dispersion runs
    const before = f.calls.length;
    let yaw = 0;
    for (let i = 0; i < 24; i++) ctl.update(base({ yaw: (yaw += 0.2 / 24), time: (t += DT) }));
    const turning = f.calls.slice(before);
    expect(turning.every(c => c.accuracy === 0)).toBe(true);
    // the markers turned with the aim: each is the old one rotated by 0.2 rad
    const mid0 = arc0[1],
      mid1 = ctl.view.spread[1];
    expect(Math.hypot(mid1.x, mid1.z)).toBeCloseTo(Math.hypot(mid0.x, mid0.z), 6);
    expect(Math.atan2(mid1.x, -mid1.z) - Math.atan2(mid0.x, -mid0.z)).toBeCloseTo(Math.round(0.2 / PV.aimStep) * PV.aimStep, 6);
    // after it settles for spreadRefresh, the two markers are simulated at the new aim
    const settled = f.calls.length;
    for (let i = 0; i < Math.ceil(PV.spreadRefresh / DT) + 6; i++) ctl.update(base({ yaw, time: (t += DT) }));
    expect(f.calls.length - settled).toBe(2);
  });

  it('a new ball position or club starts afresh', () => {
    const f = fake(),
      ctl = new PreviewController(f.preview, () => 0, accuracySpread);
    ctl.update(base());
    const n = f.calls.length;
    ctl.update(base({ clubId: '9i', time: DT }));
    ctl.update(base({ from: { x: 1, z: -50 }, time: 2 * DT }));
    expect(f.calls.length).toBe(n + 2);
  });

  it('with the real preview on hole 1 the carry matches a direct run', () => {
    const course = buildCourse(HOLE_1),
      wind = { x: 1.2, z: -0.8 },
      ctl = new PreviewController(createPreview(course, wind), course.heightAt, accuracySpread),
      yaw = Math.round(0.026 / PV.aimStep) * PV.aimStep;
    ctl.update(base({ from: HOLE_1.tee, lie: 'tee', yaw }));
    const direct = createPreview(course, wind).run(HOLE_1.tee, '7i', 1, 0, 'tee', yaw);
    expect(ctl.view.land).toEqual(direct.land);
    expect(ctl.view.carry).toBeCloseTo(Math.hypot(direct.land.x - HOLE_1.tee.x, direct.land.z - HOLE_1.tee.z), 9);
    expect(ctl.view.path.length).toBe(Math.floor(ctl.view.carry! / PV.dotSpacing));
  });
});
