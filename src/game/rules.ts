// The rules of play that are not ball physics: where a ball is dropped after water, the gimme,
// unplayable-ball relief, a lost ball, the re-drop and place rule and the maximum score.
// No browser in here.
import { CONFIG } from '../config';
import { GRAVITY, surfacePhysics, type SurfaceOverrides } from './ball';
import { nearWater } from './course';
import { ellipseDist } from './math';
import type { Course, Surface, XZ } from './types';

const D = CONFIG.drop;

/** Where a dropped ball may lie: the general area (tee, fairway, rough), clear of the water. */
const DROP_OK: ReadonlySet<Surface> = new Set<Surface>(['tee', 'fairway', 'rough']);

/**
 * The drop after the ball went into the water (scope 3.2: "drop at the point of entry"): the
 * nearest point to where the ball last crossed into the hazard that is on dry land in the
 * general area and not nearer the hole than that crossing. Candidates are tried on rings of
 * growing radius round the crossing; on each ring the one pointing most away from the pond
 * wins. With none in reach, the fallback (the spot the shot was played from).
 */
export function waterDrop(course: Course, crossing: XZ, fallback: XZ): XZ {
  const { pin } = course.hole,
    // no pond (not reached: a ball goes in only where there is one): out from the crossing
    water = course.hole.water ?? { x: crossing.x, z: crossing.z + 1, rx: 1, rz: 1 },
    limit = Math.hypot(crossing.x - pin.x, crossing.z - pin.z),
    // the direction from the pond's centre out through the crossing
    ox = crossing.x - water.x,
    oz = crossing.z - water.z,
    ol = Math.hypot(ox, oz) || 1;
  for (let r = D.minRadius; r <= D.maxRadius + 1e-9; r += D.radiusStep) {
    let best: XZ | null = null,
      bestOut = -Infinity;
    for (let k = 0; k < D.angleSteps; k++) {
      const a = (k / D.angleSteps) * Math.PI * 2,
        dx = Math.sin(a),
        dz = -Math.cos(a),
        x = crossing.x + dx * r,
        z = crossing.z + dz * r;
      if (!dropAllowed(course, x, z, limit)) continue;
      const out = (dx * ox + dz * oz) / ol;
      if (out > bestOut) {
        bestOut = out;
        best = { x, z };
      }
    }
    // a spot where the ball would roll away: re-drop, then place (settleDrop)
    if (best) {
      const s = settleDrop(course, best, (x, z) => dropAllowed(course, x, z, limit));
      return { x: s.x, z: s.z };
    }
  }
  return { x: fallback.x, z: fallback.z };
}

/** A legal drop spot: general area, on dry land above the water, not nearer the hole than limit. */
export function dropAllowed(course: Course, x: number, z: number, limit: number): boolean {
  const { pin, water } = course.hole;
  if (Math.hypot(x - pin.x, z - pin.z) < limit - 1e-9) return false;
  if (!DROP_OK.has(course.surfaceAt(x, z))) return false;
  if ((water && ellipseDist(water, x, z) < 1) || (nearWater(course.hole, x, z) && course.heightAt(x, z) < course.waterY + D.minAboveWater)) return false;
  return true;
}

/**
 * A gimme: a ball at rest within `radius` metres of the cup's centre is holed without being
 * played (the tap-in still counts as a stroke). A radius of 0 gives none.
 */
export function isGimme(rest: XZ, cup: XZ, radius: number): boolean {
  return radius > 0 && Math.hypot(rest.x - cup.x, rest.z - cup.z) <= radius;
}

// ---- eng/physics item 4: more of the Rules of Golf --------------------------------------

const HR = CONFIG.holeRules;
const NORMAL_STEP = CONFIG.sim.normalSampleStep;

/**
 * Whether a ball set down at rest at (x, z) stays there: the same test the simulator uses to
 * stop a rolling ball (gravity along the slope for a rolling sphere, 5/7 g sin(theta), no more
 * than the surface's rolling resistance, rollDecel cos(theta)). `surfaces` are the round's
 * overrides (a difficulty's feel).
 */
export function staysAtRest(course: Pick<Course, 'heightAt' | 'surfaceAt'>, x: number, z: number, surfaces?: SurfaceOverrides): boolean {
  const h = NORMAL_STEP,
    gx = (course.heightAt(x + h, z) - course.heightAt(x - h, z)) / (2 * h),
    gz = (course.heightAt(x, z + h) - course.heightAt(x, z - h)) / (2 * h),
    ny = 1 / Math.hypot(gx, 1, gz),
    surface = course.surfaceAt(x, z),
    decel = (surfaces?.[surface as keyof SurfaceOverrides]?.rollDecel ?? surfacePhysics(surface).rollDecel) * ny;
  if (!Number.isFinite(ny)) return false;
  return (5 / 7) * GRAVITY * Math.sqrt(Math.max(0, 1 - ny * ny)) <= decel;
}

/** Where a dropped ball ends up, and whether it had to be placed. */
export interface Settled extends XZ {
  /** True when the ball would not stay where it was dropped and was placed nearby instead. */
  placed: boolean;
}

/**
 * The re-drop and place rule (Rules of Golf 14.3e and 14.2e): a ball dropped where it would roll
 * away is dropped again, then placed on the spot; if it still will not stay, it is placed on
 * the nearest spot (within holeRules.settleReach) where it stays, in an allowed area and not
 * nearer the hole. The simulation is deterministic, so the re-drop rolls exactly like the
 * first drop: the result is the first spot, or the nearest one where the ball stays.
 */
export function settleDrop(
  course: Course,
  spot: XZ,
  allowed: (x: number, z: number) => boolean = () => true,
  surfaces?: SurfaceOverrides,
): Settled {
  if (staysAtRest(course, spot.x, spot.z, surfaces)) return { x: spot.x, z: spot.z, placed: false };
  const { pin } = course.hole,
    limit = Math.hypot(spot.x - pin.x, spot.z - pin.z);
  for (let r = HR.settleStep; r <= HR.settleReach + 1e-9; r += HR.settleStep)
    for (let k = 0; k < HR.settleAngleSteps; k++) {
      const a = (k / HR.settleAngleSteps) * Math.PI * 2,
        x = spot.x + Math.sin(a) * r,
        z = spot.z - Math.cos(a) * r;
      if (Math.hypot(x - pin.x, z - pin.z) < limit - 1e-9) continue;
      if (allowed(x, z) && staysAtRest(course, x, z, surfaces)) return { x, z, placed: true };
    }
  return { x: spot.x, z: spot.z, placed: true };
}

/** The penalty strokes for each unplayable option. */
export type UnplayableOption = 'stroke-and-distance' | 'back-on-line' | 'lateral' | 'back-on-line-outside-bunker';

/** One way to take unplayable-ball relief: where the ball goes and the penalty. */
export interface UnplayableRelief {
  option: UnplayableOption;
  spot: XZ;
  /** Penalty strokes (1; 2 for back on the line outside a bunker). */
  penalty: number;
  /** The option as the player sees it. */
  label: string;
}

const UNPLAYABLE_LABEL: Record<UnplayableOption, string> = {
  'stroke-and-distance': 'Replay from the last spot (+1)',
  'back-on-line': 'Drop back on the line (+1)',
  lateral: 'Drop within two club-lengths (+1)',
  'back-on-line-outside-bunker': 'Drop back on the line outside the bunker (+2)',
};

/** Distance from (x, z) to the nearest tree trunk's surface (Infinity with no trees). */
export function treeClearance(course: Pick<Course, 'trees'>, x: number, z: number): number {
  let best = Infinity;
  for (const t of course.trees) best = Math.min(best, Math.hypot(x - t.x, z - t.z) - t.trunkRadius);
  return best;
}

/**
 * Whether the player may be offered unplayable-ball relief here: in a bunker, or off the
 * green and tee among the trees (a trunk within holeRules.unplayableTreeReach, or under a
 * canopy). The Rules allow it anywhere but a penalty area; the game offers it where a ball
 * is likely stuck.
 */
export function unplayableEligible(course: Course, ball: XZ): boolean {
  const lie = course.surfaceAt(ball.x, ball.z);
  if (lie === 'bunker') return true;
  if (lie !== 'rough' && lie !== 'fairway') return false;
  if (treeClearance(course, ball.x, ball.z) <= HR.unplayableTreeReach) return true;
  return course.trees.some(t => Math.hypot(ball.x - t.x, ball.z - t.z) < t.canopy.radius);
}

/** Where relief may be dropped from a lie: in the bunker from a bunker (19.3a), else the general area. */
function reliefArea(course: Course, inBunker: boolean): (x: number, z: number) => boolean {
  return (x, z) => {
    const s = course.surfaceAt(x, z);
    if (inBunker ? s !== 'bunker' : !DROP_OK.has(s)) return false;
    const { water } = course.hole;
    return !(water && ellipseDist(water, x, z) < 1) && !(nearWater(course.hole, x, z) && course.heightAt(x, z) < course.waterY + D.minAboveWater);
  };
}

/**
 * Unplayable-ball relief (Rules of Golf 19.2 and 19.3), each for one penalty stroke:
 * - stroke and distance: play again from where the last stroke was made (`previous`);
 * - back on the line: drop behind the ball on the line from the hole through it, as close as
 *   possible but clear of the trees (holeRules.treeClearance);
 * - lateral: drop within two club-lengths (holeRules.clubLength each), not nearer the hole,
 *   the spot clearest of the trees (then the nearest);
 * - from a bunker the two drops stay in the bunker, and for two penalty strokes the ball may
 *   be dropped back on the line outside it.
 * Every drop follows the re-drop and place rule (settleDrop). Null when the option finds no spot.
 */
export function unplayableRelief(
  course: Course,
  ball: XZ,
  previous: XZ,
  option: UnplayableOption,
  surfaces?: SurfaceOverrides,
): UnplayableRelief | null {
  const { pin } = course.hole,
    inBunker = course.surfaceAt(ball.x, ball.z) === 'bunker',
    toHole = Math.hypot(ball.x - pin.x, ball.z - pin.z),
    out = (spot: XZ, penalty = 1): UnplayableRelief => ({ option, spot: { x: spot.x, z: spot.z }, penalty, label: UNPLAYABLE_LABEL[option] });
  if (option === 'stroke-and-distance') return out(previous);
  if (option === 'lateral') {
    const area = reliefArea(course, inBunker),
      reach = HR.unplayableClubLengths * HR.clubLength;
    let best: XZ | null = null,
      bestScore = -Infinity;
    for (let i = 1; i <= HR.lateralRings; i++) {
      const r = (reach * i) / HR.lateralRings;
      for (let k = 0; k < HR.lateralAngleSteps; k++) {
        const a = (k / HR.lateralAngleSteps) * Math.PI * 2,
          x = ball.x + Math.sin(a) * r,
          z = ball.z - Math.cos(a) * r;
        if (Math.hypot(x - pin.x, z - pin.z) < toHole - 1e-9 || !area(x, z) || !staysAtRest(course, x, z, surfaces)) continue;
        // clear of the trees counts most (up to twice the clearance), then the nearer spot
        const score = Math.min(treeClearance(course, x, z), 2 * HR.treeClearance) - r * 1e-3;
        if (score > bestScore) {
          bestScore = score;
          best = { x, z };
        }
      }
    }
    return best ? out(best) : null;
  }
  // back on the line: from the hole through the ball, and on behind it
  const outside = option === 'back-on-line-outside-bunker';
  if (outside && !inBunker) return null;
  const area = reliefArea(course, inBunker && !outside),
    ux = toHole > 1e-9 ? (ball.x - pin.x) / toHole : 0,
    uz = toHole > 1e-9 ? (ball.z - pin.z) / toHole : 1;
  for (let d = HR.backOnLineStep; d <= HR.backOnLineMax + 1e-9; d += HR.backOnLineStep) {
    const x = ball.x + ux * d,
      z = ball.z + uz * d;
    if (!area(x, z) || treeClearance(course, x, z) < HR.treeClearance) continue;
    const s = settleDrop(course, { x, z }, area, surfaces);
    if (Math.hypot(s.x - pin.x, s.z - pin.z) < toHole - 1e-9) continue;
    return out(s, outside ? 2 : 1);
  }
  return null;
}

/** Every unplayable option open from here (stroke and distance always is). */
export function unplayableOptions(course: Course, ball: XZ, previous: XZ, surfaces?: SurfaceOverrides): UnplayableRelief[] {
  const options: UnplayableOption[] = ['lateral', 'back-on-line', 'back-on-line-outside-bunker', 'stroke-and-distance'];
  return options.map(o => unplayableRelief(course, ball, previous, o, surfaces)).filter((r): r is UnplayableRelief => r !== null);
}

/**
 * A lost ball (Rules of Golf 18.2): one that cannot be found, played again under stroke and
 * distance. The game counts a ball lost when its position is not a number (the simulator could
 * not say where it is), or when it comes to rest deep in the woods: in the rough more than
 * holeRules.lostBall.corridorDistance from the line of the hole with at least
 * lostBall.minTrees trees within lostBall.treeRadius. A ball off the terrain is out of bounds,
 * which is also stroke and distance (the simulator's 'ob').
 */
export function isLostBall(course: Course, rest: XZ): boolean {
  if (!Number.isFinite(rest.x) || !Number.isFinite(rest.z)) return true;
  const L = HR.lostBall;
  if (course.surfaceAt(rest.x, rest.z) !== 'rough' || course.corridorDist(rest.x, rest.z) <= L.corridorDistance) return false;
  let n = 0;
  for (const t of course.trees) if (Math.hypot(rest.x - t.x, rest.z - t.z) <= L.treeRadius && ++n >= L.minTrees) return true;
  return false;
}

/** The most strokes a hole is scored at: holeRules.maxStrokesFactor x par (double par). */
export function maxStrokes(par: number): number {
  return Math.round(HR.maxStrokesFactor * par);
}

/**
 * Whether the player picks up: the ball is not holed and the strokes taken (penalties
 * included) have reached the maximum, so the hole can only score more than it. The hole is
 * then scored at the maximum.
 */
export function mustPickUp(strokesTaken: number, par: number, holed: boolean): boolean {
  return !holed && strokesTaken >= maxStrokes(par);
}

/** A hole's score with the maximum applied. */
export function cappedScore(strokes: number, par: number): number {
  return Math.min(strokes, maxStrokes(par));
}
