// The shot preview: a second simulator (no trees) runs the shot ahead to find where it lands
// and rests, and the path is resampled into evenly spaced dots. No browser in here.
import { CONFIG } from '../config';
import { BallSim, CUP_RADIUS, type Launch, type SurfaceOverrides } from './ball';
import { shotParams, type LieOverrides } from './clubs';
import type { BunkerLip } from './bunkerLip';
import { splitBalls, type SpecialBall } from './specialBalls';
import type { Course, HeightFn, Surface, XYZ, XZ } from './types';

const P = CONFIG.preview;

export interface PreviewResult {
  path: XYZ[];
  land: XZ & { y?: number };
  rest: XZ;
  /** A putt's roll at 100 % (m), the meter's scale; absent for full swings. */
  range?: number;
  /** Arcade's split ball: the two side balls' paths from the apex (to their landing). */
  sides?: XYZ[][];
}

/** The round's options for the preview: its cup and its putt meter's scale. */
export interface PreviewOptions {
  cup?: { radius: number; captureSpeed?: number };
  /** A putt's roll at 100 % from a spot; default shot.putterMaxDistance. */
  puttRange?: (from: XZ) => number;
  /** The round's feel: lie and surface overrides (see game/difficulty.ts). */
  lies?: LieOverrides;
  surfaces?: SurfaceOverrides;
  /** The flagstick in the cup and the bunkers' lips, as the round's ball has them (a putt can
   * bounce off the stick; a low shot from a bunker can catch its lip). Default none. */
  flagstick?: boolean;
  bunkerLips?: BunkerLip[];
  /** Arcade: the launch as the club in hand changes it (game/arcade/modifiers.ts). */
  adjust?: (launch: Required<Launch>, clubId: string) => Required<Launch>;
  /** Arcade's Laser Sight: the full shot's line drawn this many times its carry, on past the
   * landing through the bounces and roll (to rest at most). 1 (default): to the landing. */
  aimLine?: () => number;
  /** A green whose height moves (Arcade's silly greens): the run simulates ahead from start()
   * seconds, a substep at a time, on the height at each moment. */
  timed?: { heightAtTime(x: number, z: number, t: number): number; start(): number };
  /** Arcade: the special ball the shot will be struck with (its effect flown in the preview:
   * sticky, bouncy, heavy, ghost and homing alike; the split's three lines). Default none. */
  effect?: () => SpecialBall | null;
}

export interface ShotPreview {
  run(from: XZ, clubId: string, power: number, accuracy: number, lie: Surface, aimYaw: number): PreviewResult;
}

/** The preview simulator for a course and wind; the options default to the original rules. */
export function createPreview(course: Course, wind: XZ, opts: PreviewOptions = {}): ShotPreview {
  const { pin } = course.hole,
    cup = opts.cup ?? { radius: CUP_RADIUS },
    sim = new BallSim({
      heightAt: course.heightAt,
      surfaceAt: course.surfaceAt,
      cup: { x: pin.x, z: pin.z, radius: cup.radius, captureSpeed: cup.captureSpeed },
      wind,
      waterY: course.waterY,
      waterAt: course.waterAt,
      surfaces: opts.surfaces,
      flagstick: opts.flagstick,
      bunkerLips: opts.bunkerLips,
    });
  sim.wind = wind;
  const timed = opts.timed;
  let at = 0;
  if (timed) sim.heightAt = (x, z) => timed.heightAtTime(x, z, at);
  let landed: XYZ | null = null,
    sides: BallSim[] = [];
  sim.onEvent = (type, data) => {
    if (type === 'land' && !landed) landed = { x: data.x, y: data.y, z: data.z };
    // the split ball: its side balls from the apex
    if (type === 'apex') sides = splitBalls(sim);
  };
  /** A side ball's path from the apex: to its landing (or to rest for Laser Sight's line). */
  function sidePath(b: BallSim, dt: number, toRest: boolean): XYZ[] {
    let down = false;
    b.onEvent = type => {
      if (type === 'land') down = true;
    };
    const path: XYZ[] = [{ ...b.position }];
    for (let t = 0; t < P.maxTime; t += dt) {
      b.step(dt);
      path.push({ x: b.position.x, y: b.position.y, z: b.position.z });
      if (['rest', 'holed', 'water', 'ob'].includes(b.phase) || (down && !toRest)) break;
    }
    return path;
  }
  function run(from: XZ, clubId: string, power: number, accuracy: number, lie: Surface, aimYaw: number): PreviewResult {
    if (timed) at = timed.start();
    sim.place(from.x, from.z);
    landed = null;
    sides = [];
    const putt = clubId === 'putter',
      range = putt ? (opts.puttRange?.(from) ?? CONFIG.shot.putterMaxDistance) : undefined;
    const launch = shotParams({ clubId, power: Math.max(P.minPower, power), accuracy, lie, aimYaw, putterRange: range, lies: opts.lies });
    sim.launch({ ...(opts.adjust ? opts.adjust(launch, clubId) : launch), effect: opts.effect?.() ?? null });
    const path: XYZ[] = [{ x: from.x, y: sim.position.y, z: from.z }],
      dt = putt ? P.puttStepDt : P.stepDt,
      longer = putt ? 1 : (opts.aimLine?.() ?? 1);
    // past the landing (Laser Sight): the ground walked since, against the carry
    let reach = Infinity,
      walked = 0;
    for (let t = 0; t < P.maxTime; t += dt) {
      if (timed)
        // the green's time moves with each substep, as in play
        for (let k = Math.round(dt * CONFIG.sim.substepsPerSecond); k > 0; k--) {
          at += 1 / CONFIG.sim.substepsPerSecond;
          sim.step(1 / CONFIG.sim.substepsPerSecond);
        }
      else sim.step(dt);
      const p = sim.position,
        q = path[path.length - 1];
      path.push({ x: p.x, y: p.y, z: p.z });
      if (['rest', 'holed', 'water', 'ob'].includes(sim.phase)) break;
      if (!putt && landed) {
        if (longer <= 1) break;
        const l: XYZ = landed;
        if (reach === Infinity) reach = Math.hypot(l.x - from.x, l.z - from.z) * (longer - 1);
        else walked += Math.hypot(p.x - q.x, p.z - q.z);
        if (walked >= reach) break;
      }
    }
    const last = path[path.length - 1];
    const result: PreviewResult = { path, land: landed || { x: last.x, z: last.z }, rest: { x: last.x, z: last.z } };
    if (range !== undefined) result.range = range;
    if (sides.length) result.sides = sides.map(b => sidePath(b, dt, longer > 1));
    return result;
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
