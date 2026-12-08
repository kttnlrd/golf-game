// The shot preview's cost per frame, the original logic (main.ts before the fix: a string key
// with power in it, so two full runs every powering frame and five more every 0.15 s while
// aiming) against PreviewController. The same frames are played through both: 2 s at
// address, 2 s turning the aim, 2 s powering, 1 s of the accuracy sweep, from the tee (7
// iron) and from 60 m (sand wedge).
import { performance } from 'node:perf_hooks';
import { it } from 'vitest';
import { CONFIG } from '../../src/config';
import { accuracySpread } from '../../src/game/clubs';
import { buildCourse } from '../../src/game/course';
import { HOLE_1 } from '../../src/game/holes/hole1';
import { SwingMeter } from '../../src/game/meter';
import { createPreview, resamplePath, type ShotPreview } from '../../src/game/preview';
import { PreviewController } from '../../src/game/previewController';
import type { Surface, XZ } from '../../src/game/types';

const PV = CONFIG.preview,
  DT = 1 / 60,
  course = buildCourse(HOLE_1),
  wind = { x: 1.2, z: -0.8 };

interface Frame {
  yaw: number;
  meter: SwingMeter;
  time: number;
  phase: string;
}

/** The frames: address, aim turning, powering, accuracy. */
function* frames(from: XZ): Generator<Frame> {
  const meter = new SwingMeter();
  let yaw = Math.atan2(HOLE_1.pin.x - from.x, -(HOLE_1.pin.z - from.z)),
    time = 0;
  for (let i = 0; i < 120; i++) yield { yaw, meter, time: (time += DT), phase: 'address' };
  for (let i = 0; i < 120; i++) yield { yaw: (yaw += CONFIG.flow.aimRate * DT), meter, time: (time += DT), phase: 'aiming' };
  meter.press();
  for (let i = 0; i < 120; i++) {
    meter.update(DT);
    yield { yaw, meter, time: (time += DT), phase: 'powering' };
  }
  meter.release();
  for (let i = 0; i < 60; i++) {
    meter.update(DT);
    yield { yaw, meter, time: (time += DT), phase: 'accuracy' };
  }
}

/** The original updatePreview, as it was in main.ts. */
function oldPreview(preview: ShotPreview, from: XZ, clubId: string, lie: Surface) {
  const pv = { key: '', spreadKey: '', spreadAt: 0, path: [] as unknown[], ghost: [] as unknown[], spread: [] as unknown[], land: null as unknown, carry: 0 };
  let lastState = 'idle';
  return (f: Frame) => {
    const meter = f.meter;
    if (meter.state === 'accuracy' && lastState !== 'accuracy') {
      pv.key = '';
      pv.spreadAt = 0;
    }
    lastState = meter.state;
    const putt = clubId === 'putter',
      power = meter.state === 'idle' ? 1 : meter.power,
      key = `${from.x.toFixed(2)},${from.z.toFixed(2)},${f.yaw.toFixed(4)},${clubId},${power.toFixed(3)},${wind.x.toFixed(2)},${wind.z.toFixed(2)}`;
    if (key !== pv.key) {
      pv.key = key;
      const run = preview.run(from, clubId, power, 0, lie, f.yaw);
      pv.path = resamplePath(run.path, PV.dotSpacing, course.heightAt);
      pv.land = run.land;
      pv.carry = Math.hypot(run.land.x - from.x, run.land.z - from.z);
      pv.ghost = meter.state === 'power' && !putt ? resamplePath(preview.run(from, clubId, 1, 0, lie, f.yaw).path, PV.dotSpacing, course.heightAt).slice(pv.path.length) : [];
    }
    const spreadKey = `${pv.key}|${meter.state === 'power' ? 'p' : 's'}`;
    if (!putt && meter.state !== 'power' && spreadKey !== pv.spreadKey && f.time - pv.spreadAt > PV.spreadRefresh) {
      pv.spreadKey = spreadKey;
      pv.spreadAt = f.time;
      const acc = accuracySpread(clubId, lie);
      pv.spread = [-acc.miss, -acc.good, 0, acc.good, acc.miss].map(a => preview.run(from, clubId, power, a, lie, f.yaw).land);
    } else if (putt || meter.state === 'power') pv.spread = [];
  };
}

/** A preview that counts its runs by phase. */
function counted(): { preview: ShotPreview; runs: Record<string, number>; phase: { now: string } } {
  const inner = createPreview(course, wind),
    runs: Record<string, number> = {},
    phase = { now: '' };
  return {
    preview: { run: (...a) => ((runs[phase.now] = (runs[phase.now] ?? 0) + 1), inner.run(...a)) },
    runs,
    phase,
  };
}

function measure(label: string, from: XZ, clubId: string, lie: Surface) {
  const rows: Record<string, { old: number[]; now: number[] }> = {},
    a = counted(),
    b = counted(),
    oldStep = oldPreview(a.preview, from, clubId, lie);
  for (const f of frames(from)) {
    a.phase.now = f.phase;
    const t0 = performance.now();
    oldStep(f);
    (rows[f.phase] ??= { old: [], now: [] }).old.push(performance.now() - t0);
  }
  const ctl = new PreviewController(b.preview, course.heightAt, accuracySpread);
  for (const f of frames(from)) {
    b.phase.now = f.phase;
    const t0 = performance.now();
    ctl.update({ from, clubId, lie, yaw: f.yaw, meterState: f.meter.state, power: f.meter.state === 'idle' ? 1 : f.meter.power, time: f.time });
    rows[f.phase].now.push(performance.now() - t0);
  }
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length,
    pct = (v: number[], p: number) => [...v].sort((x, y) => x - y)[Math.min(v.length - 1, Math.floor(v.length * p))],
    stats = (v: number[]) => [mean(v), pct(v, 0.5), pct(v, 0.95), pct(v, 1)].map(x => x.toFixed(2)).join(' / '),
    lines = [`${label}: ms per frame, mean / median / p95 / max (preview runs in the phase); before -> after`];
  for (const [phase, r] of Object.entries(rows))
    lines.push(`  ${phase.padEnd(9)} ${stats(r.old)} (${a.runs[phase] ?? 0})  ->  ${stats(r.now)} (${b.runs[phase] ?? 0})`);
  return lines.join('\n');
}

it('preview cost per frame, before and after', () => {
  // warm the JIT once
  measure('warm', HOLE_1.tee, '7i', 'tee');
  const out = [measure('tee, 7 iron', HOLE_1.tee, '7i', 'tee'), measure('60 m, sand wedge', { x: 2, z: -90 }, 'sw', 'fairway')].join('\n');
  process.stdout.write(`\n${out}\n`);
});
