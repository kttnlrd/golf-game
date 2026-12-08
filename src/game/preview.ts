// The shot preview: a second simulator (no trees) runs the shot ahead to find where it lands
// and rests, and the path is resampled into evenly spaced dots. No browser in here.
import { CONFIG } from '../config';
import { BallSim, CUP_RADIUS } from './ball';
import { shotParams } from './clubs';
import type { Course, HeightFn, Surface, XYZ, XZ } from './types';

const P = CONFIG.preview;

export interface PreviewResult {
  path: XYZ[];
  land: XZ & { y?: number };
  rest: XZ;
}

export interface ShotPreview {
  run(from: XZ, clubId: string, power: number, accuracy: number, lie: Surface, aimYaw: number): PreviewResult;
}

/** The preview simulator for a course and wind; `cup` is the round's cup (default the real one). */
export function createPreview(course: Course, wind: XZ, cup: { radius: number; captureSpeed?: number } = { radius: CUP_RADIUS }): ShotPreview {
  const { pin } = course.hole,
    sim = new BallSim({
      heightAt: course.heightAt,
      surfaceAt: course.surfaceAt,
      cup: { x: pin.x, z: pin.z, radius: cup.radius, captureSpeed: cup.captureSpeed },
      wind,
      waterY: course.waterY,
      waterAt: course.waterAt,
    });
  sim.wind = wind;
  let landed: XYZ | null = null;
  sim.onEvent = (type, data) => {
    if (type === 'land' && !landed) landed = { x: data.x, y: data.y, z: data.z };
  };
  function run(from: XZ, clubId: string, power: number, accuracy: number, lie: Surface, aimYaw: number): PreviewResult {
    sim.place(from.x, from.z);
    landed = null;
    sim.launch(shotParams({ clubId, power: Math.max(P.minPower, power), accuracy, lie, aimYaw }));
    const path: XYZ[] = [{ x: from.x, y: sim.position.y, z: from.z }],
      putt = clubId === 'putter',
      dt = putt ? P.puttStepDt : P.stepDt;
    for (let t = 0; t < P.maxTime; t += dt) {
      sim.step(dt);
      const p = sim.position;
      path.push({ x: p.x, y: p.y, z: p.z });
      if ((!putt && landed) || ['rest', 'holed', 'water', 'ob'].includes(sim.phase)) break;
    }
    const last = path[path.length - 1];
    return { path, land: landed || { x: last.x, z: last.z }, rest: { x: last.x, z: last.z } };
  }
  return { run };
}

/** Points every `spacing` metres along a path (on the ground), up to maxLength metres. */
export function resamplePath(path: XZ[], spacing: number, heightAt: HeightFn, maxLength = Infinity): XYZ[] {
  const out: XYZ[] = [];
  let carry = 0,
    walked = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      len = Math.hypot(b.x - a.x, b.z - a.z);
    let d = spacing - carry;
    for (; d <= len; ) {
      const t = d / len,
        x = a.x + (b.x - a.x) * t,
        z = a.z + (b.z - a.z) * t;
      if (walked + d > maxLength) return out;
      out.push({ x, y: heightAt(x, z), z });
      d += spacing;
    }
    carry = (carry + len) % spacing;
    walked += len;
  }
  return out;
}
