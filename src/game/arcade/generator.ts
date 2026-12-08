// Arcade's hole generator (design/roguelite-scope.md 4.8): a whole hole in the course format
// (docs/course-format.md) from a seed, an act and a place in the act. Pure: the only randomness
// is a mulberry32 stream seeded from the input, so the same input always gives the same JSON.
//
// A hole is laid out from a template (straight, dogleg left or right, S-bend) as a centre line
// with a heading that changes along it; the tee sits at (0, 0) and the hole plays toward -z as
// every hand-made hole does. Then the green, its gentle slope, bunkers, water (a crossing pond
// on a par 5 or an island-ish carry on a par 3, else a side pond), the OB line and the woods.
// The course is built and checked by the course validator (validate.ts); only then are the
// entities (hazards, pickups, enemy spawns) placed on the built surfaces, and the whole hole is
// checked again. A hole that fails is generated again from a seed derived from the first, up
// to arcade.generator.maxAttempts times; the hole records how many retries it took.
//
// Every tuning value is in data/config.json under arcade.generator (notes in
// data/config-notes.md); docs/generator.md describes the templates. No browser in here.
import { CONFIG } from '../../config';
import { buildCourse } from '../course';
import { ellipseDist, polylineDist } from '../math';
import { mulberry32, type Rng } from '../rng';
import { describeIssues, overlapShare, validateHole, type HoleIssue } from '../holes/validate';
import type { Course, Ellipse, GreenModifier, Hole, HoleEntity, HoleStyle, Mound, XZ } from '../types';

const G = CONFIG.arcade.generator;

/** An act of the run: 0 Meadow, 1 Links, 2 Badlands. */
export type Act = 0 | 1 | 2;
/** A hole's place in its act; the third (2) is the boss hole. */
export type HoleInAct = 0 | 1 | 2;
export type Par = 3 | 4 | 5;
/** The fairway's shape: straight, a dogleg (a turn at the drive), a hockey stick (a long
 * straight then a sharp turn near the green), an S-bend, a double dogleg (one way, then back). */
export type Template = 'straight' | 'doglegL' | 'doglegR' | 'hockeyL' | 'hockeyR' | 'sbend' | 'double';

export interface GenerateInput {
  seed: number;
  act: Act;
  holeInAct: HoleInAct;
  /** The par to build; without one it is drawn from arcade.generator.parWeights. */
  par?: Par;
}

/** What generateHoleDetailed reports besides the hole. */
export interface GenerateResult {
  hole: Hole;
  /** Holes thrown away before this one (0: the first was good). */
  retries: number;
  /** Why each thrown-away attempt failed, one line each. */
  failures: string[];
}

type Range = number[];
type ActConfig = (typeof G.acts)[number];

// ---- Seeds and random draws ---------------------------------------------------------------

/** A 32-bit seed mixed from a seed and labels (FNV-1a over the parts, then a mulberry32 draw). */
export function hashSeed(seed: number, ...parts: (string | number)[]): number {
  let h = (seed >>> 0) ^ 0x811c9dc5;
  for (const p of parts) {
    const s = `|${p}`;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  }
  return Math.floor(mulberry32(h)() * 2 ** 32) >>> 0;
}

const between = (rng: Rng, r: Range): number => r[0] + rng() * (r[1] - r[0]);
/** A whole number from r[0] to r[1], both included. */
const count = (rng: Rng, r: Range): number => r[0] + Math.floor(rng() * (r[1] - r[0] + 1));
/** A key of a table of weights, drawn by weight. */
function weighted<K extends string>(rng: Rng, table: Partial<Record<K, number>>): K {
  const entries = Object.entries(table) as [K, number][],
    total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [k, w] of entries) if ((r -= w) < 0) return k;
  return entries[entries.length - 1][0];
}
/** Two places: the file's numbers stay short and the hole checked is the hole written. */
const r2 = (v: number): number => Math.round(v * 100) / 100;

// ---- The centre line --------------------------------------------------------------------

/** A point on the centre line: where, its distance from the tee and its heading (0 = toward
 * -z, positive turning right toward +x). */
interface Sample extends XZ {
  s: number;
  h: number;
}

const SAMPLE_STEP = 5;
const fwd = (h: number): XZ => ({ x: Math.sin(h), z: -Math.cos(h) });
const right = (h: number): XZ => ({ x: Math.cos(h), z: Math.sin(h) });
const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** A turn of the line: where along it (m), by how much (radians, + right). */
interface Turn {
  at: number;
  by: number;
}

/** The heading along the line for a template, and where its doglegs turn (its corners: the
 * first is `corner`/`turn`, all of them `turns`). Dogleg angles scale with the act
 * (`act.doglegScale`). */
function headingFn(rng: Rng, template: Template, length: number, act: ActConfig): { at(s: number): number; corner?: number; turn?: number; turns: Turn[] } {
  const drift = G.straightDrift;
  if (template === 'straight') {
    const h0 = between(rng, drift),
      d = between(rng, drift);
    return { at: s => h0 + (d * s) / length, turns: [] };
  }
  if (template === 'sbend') {
    // the heading swings as a cosine: right of the tee line, back across it and home, so the
    // fairway weaves one way then the other and the pin ends near the tee's line
    const a = between(rng, G.sbendAmp) * (rng() < 0.5 ? -1 : 1);
    return { at: s => a * Math.cos((2 * Math.PI * s) / length), turns: [] };
  }
  const scale = act.doglegScale,
    h0 = between(rng, drift) * 0.4;
  if (template === 'double') {
    // one way at the drive, back the other way at the lay-up: a double dogleg par 5
    const dir = rng() < 0.5 ? -1 : 1,
      t1 = { at: Math.min(between(rng, G.doglegCorner), length * 0.45), by: between(rng, G.doubleAngle) * scale * dir },
      t2 = { at: length - between(rng, G.doubleSecondFromPin), by: -between(rng, G.doubleAngle) * scale * dir * between(rng, [0.85, 1.25]) };
    return {
      at: s => h0 + t1.by * smooth((s - t1.at + 22) / 44) + t2.by * smooth((s - t2.at + 22) / 44),
      corner: t1.at,
      turn: t1.by,
      turns: [t1, t2],
    };
  }
  if (template === 'hockeyL' || template === 'hockeyR') {
    // a long straight, then a sharp turn (60 to 85 degrees) near the green
    const dir = template === 'hockeyR' ? 1 : -1,
      turn = Math.min(G.hockeyAngle[1], between(rng, G.hockeyAngle) * Math.sqrt(scale)) * dir,
      corner = length - between(rng, G.hockeyFromPin);
    return { at: s => h0 + turn * smooth((s - corner + 15) / 30), corner, turn, turns: [{ at: corner, by: turn }] };
  }
  const dir = template === 'doglegR' ? 1 : -1,
    turn = between(rng, G.doglegAngle) * scale * dir,
    corner = Math.min(between(rng, G.doglegCorner), length * 0.62);
  return { at: s => h0 + turn * smooth((s - corner + 25) / 50), corner, turn, turns: [{ at: corner, by: turn }] };
}

/** The centre line every SAMPLE_STEP metres from the tee at (0, 0). */
function centreLine(heading: (s: number) => number, length: number): Sample[] {
  const out: Sample[] = [{ x: 0, z: 0, s: 0, h: heading(0) }];
  for (let s = SAMPLE_STEP; s <= length + 1e-6; s += SAMPLE_STEP) {
    const p = out[out.length - 1],
      h = heading(s - SAMPLE_STEP / 2),
      f = fwd(h);
    out.push({ x: p.x + f.x * SAMPLE_STEP, z: p.z + f.z * SAMPLE_STEP, s, h: heading(s) });
  }
  return out;
}

/** The sample nearest a distance along the line. */
const at = (line: Sample[], s: number): Sample => line[Math.max(0, Math.min(line.length - 1, Math.round(s / SAMPLE_STEP)))];
/** A point beside the line: `lateral` metres to the right (negative: left) of distance s. */
function beside(line: Sample[], s: number, lateral: number): XZ {
  const p = at(line, s),
    r = right(p.h);
  return { x: p.x + r.x * lateral, z: p.z + r.z * lateral };
}

// ---- Shapes -----------------------------------------------------------------------------

/** How far an ellipse's outline lies from its centre in a direction (a unit vector). */
function edgeRadius(e: Ellipse, dir: XZ): number {
  const a = Math.atan2(dir.z, dir.x) - (e.rot ?? 0);
  return 1 / Math.hypot(Math.cos(a) / e.rx, Math.sin(a) / e.rz);
}
const rotate = (v: XZ, a: number): XZ => ({ x: v.x * Math.cos(a) - v.z * Math.sin(a), z: v.x * Math.sin(a) + v.z * Math.cos(a) });
const maxR = (e: Ellipse): number => Math.max(e.rx, e.rz);
const grow = (e: Ellipse, by: number): Ellipse => ({ ...e, rx: e.rx + by, rz: e.rz + by });
const tidyEllipse = (e: Ellipse): Ellipse => ({ x: r2(e.x), z: r2(e.z), rx: r2(e.rx), rz: r2(e.rz), rot: r2(e.rot ?? 0) });

// ---- One attempt ------------------------------------------------------------------------

interface Layout {
  hole: Hole;
  line: Sample[];
  length: number;
  halfWidth: number;
  /** Where a crossing hazard goes (a par 5's pond or, on the Badlands, a road), if any. */
  crossingAt: number | null;
  crossingIsRoad: boolean;
}

/** The hole without entities: the shapes, from one seed. */
function layout(rng: Rng, input: Required<GenerateInput>, act: ActConfig, terrainSeed: number): Layout {
  const { par } = input,
    lengths = G.length[String(par) as '3' | '4' | '5'],
    template = weighted(rng, G.templates[String(par) as '3' | '4' | '5'] as Partial<Record<Template, number>>),
    length = between(rng, lengths),
    halfWidth = r2(between(rng, act.halfWidth)),
    heading = headingFn(rng, template, length, act),
    line = centreLine(heading.at, length),
    end = line[line.length - 1],
    pin = { x: r2(end.x), z: r2(end.z) };

  // the green: round the pin, a little off centre, turned any way
  const greenR = between(rng, act.greenRadius),
    approachH = end.h,
    gOff = fwd(approachH),
    along = between(rng, [-2, 2.5]),
    across = between(rng, [-2, 2]),
    gr = right(approachH),
    green = tidyEllipse({
      x: pin.x + gOff.x * along + gr.x * across,
      z: pin.z + gOff.z * along + gr.z * across,
      rx: greenR,
      rz: greenR * between(rng, [0.78, 0.95]),
      rot: rng() * Math.PI,
    });
  // a gentle tilt: up toward the back, a touch across, never more than maxGreenSlope in all
  let back = between(rng, G.greenSlopeBack),
    side = between(rng, G.greenSlopeSide);
  const tilt = Math.hypot(back, side);
  if (tilt > G.maxGreenSlope) ((back *= G.maxGreenSlope / tilt), (side *= G.maxGreenSlope / tilt));

  // the fairway's centre line: from fairwayStart to short of the green, a point every fairwayStep
  const start = G.fairwayStart[String(par) as '3' | '4' | '5'],
    stop = length - greenR - G.greenGap,
    points: XZ[] = [];
  for (let s = start; s < stop - G.fairwayStep * 0.4; s += G.fairwayStep) points.push(at(line, s));
  points.push(at(line, stop));
  const fairwayPoints = points.map(p => ({ x: r2(p.x), z: r2(p.z) }));

  // water: a crossing pond (par 5: short of the green, to lay up to or carry; par 3: a carry
  // from the tee), else maybe a side pond by the green or the fairway
  let water: Ellipse | null = null,
    crossingAt: number | null = null,
    crossingIsRoad = false;
  const crossingPond = (s: number): Ellipse => {
    const p = beside(line, s, between(rng, [-4, 4]));
    return { x: p.x, z: p.z, rx: halfWidth + between(rng, G.crossingAcrossExtra), rz: between(rng, G.crossingAlong), rot: at(line, s).h };
  };
  if (par === 5 && rng() < act.crossingChance) {
    crossingAt = length - between(rng, G.crossingFromPin);
    water = crossingPond(crossingAt);
  } else if (par === 5 && rng() < act.roadChance) {
    crossingAt = length - between(rng, G.crossingFromPin);
    crossingIsRoad = true;
  } else if (par === 3 && rng() < act.par3CrossingChance) {
    crossingAt = Math.min(length * between(rng, G.par3CrossingAt), length - greenR - 22);
    water = crossingPond(crossingAt);
  } else if (rng() < act.waterChance) {
    const sideSign = rng() < 0.5 ? -1 : 1,
      acrossR = between(rng, G.pondAcross),
      alongR = between(rng, G.pondAlong);
    if (par === 3 || rng() < 0.5) {
      // by the green, lapping at most a little of it
      const dir = rotate(right(approachH), sideSign < 0 ? Math.PI : 0),
        d = edgeRadius(green, dir) + acrossR * 0.95;
      water = { x: green.x + dir.x * d, z: green.z + dir.z * d, rx: acrossR, rz: alongR, rot: approachH };
    } else {
      const s = between(rng, [Math.max(90, length * 0.35), length * 0.75]),
        p = beside(line, s, sideSign * (halfWidth + acrossR * 0.55));
      water = { x: p.x, z: p.z, rx: acrossR, rz: alongR, rot: at(line, s).h };
    }
  }
  if (water) water = tidyEllipse(water);

  // bunkers: round the green in slots (front left and right, the sides, the back corners), in
  // the drive's landing zone, and small pot bunkers (the Links)
  const bunkers: Ellipse[] = [],
    tee = { x: 0, z: 0 },
    addBunker = (b: Ellipse): void => {
      const e = tidyEllipse(b);
      if (ellipseDist(e, pin.x, pin.z) < 2.3) return; // the pin keeps putting surface round it
      if (ellipseDist(e, tee.x, tee.z) < 3 || Math.hypot(e.x, e.z) < 40) return;
      if (water && overlapShare(e, grow(water, 2.5)) > 0) return;
      if (bunkers.some(o => Math.hypot(o.x - e.x, o.z - e.z) < (maxR(o) + maxR(e)) * 0.95)) return;
      bunkers.push(e);
    };
  const slots = [-40, 40, -95, 95, -150, 150].map(d => (d * Math.PI) / 180);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  const front = rotate(fwd(approachH), Math.PI);
  for (let k = 0, n = count(rng, act.greensideBunkers); k < n; k++) {
    const dir = rotate(front, slots[k]),
      rz = between(rng, [2.4, 3.4]),
      d = edgeRadius(green, dir) + rz * 0.9,
      t = rotate(dir, Math.PI / 2);
    addBunker({ x: green.x + dir.x * d, z: green.z + dir.z * d, rx: between(rng, [3.5, 6]), rz, rot: Math.atan2(t.z, t.x) });
  }
  if (par > 3)
    for (let k = 0, n = count(rng, act.fairwayBunkers); k < n; k++) {
      // the first where the drive lands (on a dogleg, through the corner); a par 5's second
      // where the lay-up lands
      const s = k === 0 ? (heading.corner ?? between(rng, G.doglegCorner)) + between(rng, [-10, 20]) : length - between(rng, [110, 170]),
        sideSign = k === 0 && heading.turn ? -Math.sign(heading.turn) : rng() < 0.5 ? -1 : 1,
        p = beside(line, s, sideSign * halfWidth * between(rng, [0.55, 1.05])),
        h = at(line, s).h;
      addBunker({ x: p.x, z: p.z, rx: between(rng, [5, 8]), rz: between(rng, [2.8, 3.8]), rot: h - Math.PI / 2 });
    }
  for (let k = 0, n = count(rng, act.potBunkers); k < n; k++) {
    const s = between(rng, [Math.min(120, length * 0.6), length - greenR - 15]),
      p = beside(line, s, (rng() < 0.5 ? -1 : 1) * halfWidth * between(rng, [0.1, 0.9])),
      r = between(rng, [1.8, 2.5]);
    addBunker({ x: p.x, z: p.z, rx: r, rz: r * between(rng, [0.85, 1]), rot: rng() * Math.PI });
  }

  // the OB line: round the centre line, the green and the pond, with room either side
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity;
  const take = (x: number, z: number, r = 0): void => {
    minX = Math.min(minX, x - r);
    maxX = Math.max(maxX, x + r);
    minZ = Math.min(minZ, z - r);
  };
  for (const p of line) take(p.x, p.z, halfWidth);
  take(green.x, green.z, maxR(green));
  if (water) take(water.x, water.z, maxR(water));
  const bounds = {
    minX: Math.floor(minX - between(rng, G.obSide)),
    maxX: Math.ceil(maxX + between(rng, G.obSide)),
    minZ: Math.floor(Math.min(minZ, pin.z - between(rng, G.obBehindGreen))),
    maxZ: G.obBehindTee,
  };

  // the woods: scattered trees by area (the act's density per 1000 m², as hole 1's 170), a
  // clump inside a dogleg's corner so it cannot be cut, and clumps along the sides
  const F = CONFIG.forest,
    area = (bounds.maxX - bounds.minX + F.extraX) * (bounds.maxZ - bounds.minZ + F.extraZ),
    clusters: { x: number; z: number; r: number; n: number; s?: number; kind?: 'pine' | 'round' }[] = [];
  // a clump inside each corner; by the act's cornerPines chance tall pines lining it, so that
  // cutting the corner means carrying them
  for (const t of heading.turns) {
    const inside = Math.sign(t.by),
      a = at(line, t.at - 50),
      b = at(line, Math.min(t.at + 70, length - greenR - 12)),
      r = between(rng, [11, 15]),
      push = right(at(line, t.at).h),
      lateral = inside * (halfWidth * 0.5 + r * 0.6),
      pines = rng() < act.cornerPines;
    clusters.push({
      x: r2((a.x + b.x) / 2 + push.x * lateral),
      z: r2((a.z + b.z) / 2 + push.z * lateral),
      r: r2(r),
      n: count(rng, act.cornerTrees),
      ...(pines ? { s: r2(between(rng, G.pineScale)), kind: 'pine' as const } : {}),
    });
  }
  for (let k = 0, n = count(rng, act.sideClumps); k < n; k++) {
    const s = between(rng, [length * 0.2, Math.max(length * 0.25, length - greenR - 30)]),
      r = between(rng, [8, 13]),
      p = beside(line, s, (rng() < 0.5 ? -1 : 1) * (halfWidth + r + between(rng, [2, 10])));
    clusters.push({ x: r2(p.x), z: r2(p.z), r: r2(r), n: count(rng, [6, 12]) });
  }

  // ---- the shape in height (act.elevation): downhill, uphill or level from the tee to the
  // green; a raised tee, a plateau green, a ridge across the fairway, hills beside it, a hollow
  // where the drive lands, and a basin under the pond
  const EV = act.elevation,
    mounds: Mound[] = [],
    mound = (m: Mound): void => void mounds.push({ x: r2(m.x), z: r2(m.z), rx: r2(m.rx), rz: r2(m.rz), rot: r2(m.rot ?? 0), h: r2(m.h), ...(m.flat ? { flat: r2(m.flat) } : {}) }),
    // the run's first hole always plays downhill off a raised tee (the first look)
    mode = input.act === 0 && input.holeInAct === 0 ? 'down' : weighted(rng, EV.modes as Record<'down' | 'up' | 'level', number>),
    drop = Math.min(between(rng, EV.drop), length * EV.maxGrade),
    rise = mode === 'level' ? between(rng, [-2, 2]) : mode === 'down' ? -drop : drop,
    teeE = rise < 0 ? -rise : 0,
    greenE = rise > 0 ? rise : 0,
    teeH = (line[0] as Sample).h,
    // a mound's steepest bank is about 1.5 h / ((1 - flat) r): keep it under the grade given
    cap = (h: number, r: number, flat: number, grade: number): number => Math.sign(h) * Math.min(Math.abs(h), (grade * (1 - flat) * r) / 1.5);
  if (mode === 'down' || rng() < EV.teeMoundChance) {
    // a raised tee: a low, flat-topped mound round the tee box
    const r = between(rng, [14, 17]);
    mound({ x: 0, z: 1.5, rx: r, rz: r, rot: teeH, h: between(rng, EV.teeMound), flat: 0.42 });
  }
  if (rng() < (mode === 'up' ? EV.plateauChance * 1.6 : EV.plateauChance)) {
    // a plateau green: level on top, banks round it
    const r = greenR * between(rng, [2.5, 2.8]);
    mound({ x: green.x, z: green.z, rx: r, rz: r * between(rng, [0.85, 1]), rot: green.rot, h: cap(between(rng, EV.plateau), r * 0.85, 0.45, 0.15), flat: 0.45 });
  }
  if (length > 200 && rng() < EV.ridgeChance) {
    // a ridge across the fairway (clear of the pond and the green)
    for (let k = 0; k < 6; k++) {
      const s = between(rng, [length * 0.3, length - greenR - 70]),
        c = at(line, s),
        rz = between(rng, [12, 18]);
      if (water && ellipseDist(water, c.x, c.z) < 3) continue;
      mound({ x: c.x, z: c.z, rx: halfWidth * 2.2 + 12, rz, rot: c.h, h: cap(between(rng, EV.ridge), rz, 0, 0.17) });
      break;
    }
  }
  for (let k = 0, n = count(rng, EV.sideHills); k < n; k++) {
    // hills (now and then a hollow) beside the fairway: side slopes in the rough feeding to it
    const s = between(rng, [length * 0.15, length * 0.9]),
      across = between(rng, [16, 26]),
      // (its foot stops short of the centre line, so the fairway tilts but stays playable)
      c = beside(line, s, (rng() < 0.5 ? -1 : 1) * (across + between(rng, [5, 12])));
    mound({ x: c.x, z: c.z, rx: across, rz: between(rng, [30, 55]), rot: at(line, s).h, h: cap(between(rng, EV.sideHill) * (rng() < 0.2 ? -0.5 : 1), across, 0, 0.32) });
  }
  if (length > 250 && (mode === 'level' || rng() < EV.valleyChance)) {
    // a broad hollow where the drive lands
    const c = at(line, between(rng, [length * 0.35, length * 0.55])),
      r = between(rng, [55, 75]);
    mound({ x: c.x, z: c.z, rx: r, rz: r * between(rng, [0.8, 1]), rot: c.h, h: -between(rng, EV.valley) });
  }
  if (water) {
    // the pond in a basin
    const r = maxR(water) * 2.2;
    mound({ x: water.x, z: water.z, rx: r, rz: r * 0.85, rot: water.rot, h: -between(rng, [1.5, 3]), flat: 0.4 });
  }

  // ---- big trees (specimens guarding a corner or the green) and rocks (boulders by the
  // landing zones and corners, outcrops on the Badlands), each clear of the play line by the
  // validator's rules
  const big: { x: number; z: number; s: number; kind: 'pine' | 'round' }[] = [],
    rocks: { x: number; z: number; r: number }[] = [],
    clearOf = (p: XZ, r: number): boolean =>
      ellipseDist(green, p.x, p.z) > 1 + (r + 3) / Math.min(green.rx, green.rz) &&
      Math.hypot(p.x, p.z) > 40 + r &&
      !(water && ellipseDist(water, p.x, p.z) < 1 + (r + 2) / Math.min(water.rx, water.rz)) &&
      !bunkers.some(b => ellipseDist(b, p.x, p.z) < 1 + (r + 1.5) / Math.min(b.rx, b.rz)) &&
      !big.some(b => Math.hypot(b.x - p.x, b.z - p.z) < r + 8) &&
      !rocks.some(o => Math.hypot(o.x - p.x, o.z - p.z) < r + o.r + 3);
  // (the corridor is measured from the fairway's own polyline, which cuts a corner's inside, and
  // the play line from the tee through it to the pin)
  const playLine = [{ x: 0, z: 0 }, ...fairwayPoints, pin],
    clearOfPlay = (p: XZ, r: number): boolean =>
      polylineDist(fairwayPoints, p.x, p.z) >= CONFIG.validate.corridorClear + r + 0.5 && polylineDist(playLine, p.x, p.z) >= CONFIG.validate.treeCentreClear + r + 0.5;
  for (let k = 0, n = count(rng, act.bigTrees); k < n; k++) {
    const kind: 'pine' | 'round' = rng() < act.bigPine ? 'pine' : 'round',
      sc = between(rng, G.bigTreeScale),
      canopy = sc * (kind === 'pine' ? F.pineCanopyRadius : F.roundCanopyRadius),
      // in play: inside the fairway's edge, but clear of the corridor and the play line
      lateral = Math.max(canopy + 2, CONFIG.validate.corridorClear + canopy * 0.6 + 1.5) + between(rng, [0, halfWidth * 0.5]),
      turn = heading.turns[k % Math.max(1, heading.turns.length)];
    for (let tries = 0; tries < 8; tries++) {
      // a corner's inside, else beside the green or the landing zone
      const s = turn && k < heading.turns.length ? turn.at + between(rng, [-15, 15]) : rng() < 0.5 ? length - greenR - between(rng, [12, 35]) : between(rng, [length * 0.4, length * 0.7]),
        side = turn && k < heading.turns.length ? Math.sign(turn.by) : rng() < 0.5 ? -1 : 1,
        p = beside(line, s, side * lateral);
      if (!clearOf(p, canopy) || !clearOfPlay(p, canopy * 0.6)) continue;
      big.push({ x: r2(p.x), z: r2(p.z), s: r2(sc), kind });
      break;
    }
  }
  for (let k = 0, n = count(rng, act.rocks); k < n; k++) {
    const r = rng() < act.outcropChance ? between(rng, G.outcropSize) : between(rng, G.rockSize),
      turn = heading.turns[k % Math.max(1, heading.turns.length)];
    for (let tries = 0; tries < 8; tries++) {
      // the outside of a corner (where a drive through it ends), the landing zone's edges, the
      // green's front corners
      const where = rng(),
        s =
          turn && where < 0.4
            ? turn.at + between(rng, [5, 35])
            : where < 0.75
              ? between(rng, [Math.min(170, length * 0.5), Math.min(250, length * 0.8)])
              : length - greenR - between(rng, [8, 25]),
        side = turn && where < 0.4 ? -Math.sign(turn.by) : rng() < 0.5 ? -1 : 1,
        lateral = Math.max(halfWidth + between(rng, [-3, 10]), CONFIG.validate.corridorClear + r + 2),
        p = beside(line, s, side * lateral);
      if (!clearOf(p, r) || !clearOfPlay(p, r)) continue;
      rocks.push({ x: r2(p.x), z: r2(p.z), r: r2(r) });
      break;
    }
  }

  const style = act.style as HoleStyle,
    names: Record<Template, string> = {
      straight: 'straight',
      doglegL: 'dogleg left',
      doglegR: 'dogleg right',
      hockeyL: 'hockey stick left',
      hockeyR: 'hockey stick right',
      sbend: 'S-bend',
      double: 'double dogleg',
    },
    hole: Hole = {
      number: input.act * 3 + input.holeInAct + 1,
      par,
      notes: `Arcade, generated: ${style}, par ${par} ${names[template]}, about ${Math.round(length)} m${water ? (crossingAt !== null ? ', water across' : ', a pond') : ''}${crossingIsRoad ? ', a road across' : ''}.`,
      seed: terrainSeed,
      tee: { x: 0, z: 0 },
      teeBox: { x: 0, z: 1.5, w: 9, d: 7 },
      pin,
      green,
      greenSlope: { back: Math.round(back * 1e4) / 1e4, side: Math.round(side * 1e4) / 1e4 },
      fairway: { points: fairwayPoints, halfWidth },
      bunkers,
      water,
      bounds,
      forest: { count: Math.min(G.maxTrees, Math.round((act.treeDensity * area) / 1000)), thinRight: false, ...(clusters.length ? { clusters } : {}), ...(big.length ? { big } : {}) },
      elevation: { ...(teeE ? { tee: r2(teeE) } : {}), ...(greenE ? { green: r2(greenE) } : {}), mounds },
      ...(rocks.length ? { rocks } : {}),
      style,
      params: { act: input.act, holeInAct: input.holeInAct, boss: input.holeInAct === 2, template },
    };
  return { hole, line, length, halfWidth, crossingAt, crossingIsRoad };
}

// ---- Entities ---------------------------------------------------------------------------

/** Places the act's hazards, pickups and enemy spawns on a built hole; returns them, or null
 * when one the hole must have (the Badlands groundskeeper) found no place. */
function placeEntities(rng: Rng, L: Layout, course: Course, act: ActConfig, boss: boolean, holeInAct: number): HoleEntity[] | null {
  const { hole, line, length, halfWidth } = L,
    { pin, green, teeBox, bounds, par } = hole,
    E = G.entity,
    out: HoleEntity[] = [],
    ids: Record<string, number> = {},
    id = (type: string): string => `${type}-${(ids[type] = (ids[type] ?? 0) + 1)}`,
    inside = (x: number, z: number, inset: number): boolean => x > bounds.minX + inset && x < bounds.maxX - inset && z > bounds.minZ + inset && z < bounds.maxZ - inset;

  /** A place passes: in bounds, off the tee box and the green (and the fringe a silly green
   * moves: none of the green's weight), on an allowed surface, clear of tree trunks and of the
   * other entities. */
  const free = (p: XZ, surfaces: string[], spacing = 4): boolean =>
    inside(p.x, p.z, 3) &&
    !(Math.abs(p.x - teeBox.x) <= teeBox.w / 2 + 4 && Math.abs(p.z - teeBox.z) <= teeBox.d / 2 + 4) &&
    Math.hypot(p.x - pin.x, p.z - pin.z) > CONFIG.validate.entityPinClear + 2 &&
    surfaces.includes(course.surfaceAt(p.x, p.z)) &&
    !((course.greenWeight?.(p.x, p.z) ?? 0) > 0) &&
    !course.trees.some(t => Math.hypot(t.x - p.x, t.z - p.z) < 2.5) &&
    !(course.rocks ?? []).some(r => Math.hypot(r.x - p.x, r.z - p.z) < r.r + 2) &&
    !out.some(e => Math.hypot(e.x - p.x, e.z - p.z) < spacing);
  /** A place beside the centre line, between s[0] and s[1] along it and lat[0] to lat[1] metres
   * either side, that passes `free`; null after 40 tries. */
  const near = (s: Range, lat: Range, surfaces: string[], spacing?: number): XZ | null => {
    for (let k = 0; k < 40; k++) {
      const q = beside(line, between(rng, s), (rng() < 0.5 ? -1 : 1) * between(rng, lat)),
        p = { x: r2(q.x), z: r2(q.z) };
      if (free(p, surfaces, spacing)) return p;
    }
    return null;
  };
  /** A place just off the green's edge, `gap` metres out. */
  const byGreen = (gap: Range, surfaces: string[]): XZ | null => {
    for (let k = 0; k < 40; k++) {
      const a = rng() * Math.PI * 2,
        dir = { x: Math.cos(a), z: Math.sin(a) },
        d = edgeRadius(green, dir) + between(rng, gap),
        p = { x: r2(green.x + dir.x * d), z: r2(green.z + dir.z * d) };
      if (free(p, surfaces)) return p;
    }
    return null;
  };
  const add = (type: HoleEntity['type'], p: XZ | null, params: HoleEntity['params'], rot?: number): boolean => {
    if (!p) return false;
    out.push({ id: id(type), type, x: p.x, z: p.z, ...(rot !== undefined ? { rot: r2(rot) } : {}), params });
    return true;
  };
  const sMax = length - maxR(green) - 8,
    dry = ['fairway', 'rough'];

  // how many of each hazard: the act's ranges, and a boss hole one more of a kind the act has
  const H = act.hazards as Record<'barrel' | 'trampoline' | 'sprinkler' | 'gust_zone', Range>,
    n = { barrel: count(rng, H.barrel), trampoline: count(rng, H.trampoline), sprinkler: count(rng, H.sprinkler), gust_zone: count(rng, H.gust_zone) };
  if (boss) {
    const kinds = (Object.keys(n) as (keyof typeof n)[]).filter(k => H[k][1] > 0);
    for (let k = 0; k < G.bossExtraHazards && kinds.length; k++) n[kinds[Math.floor(rng() * kinds.length)]]++;
  }

  // a road across the hole (the Badlands): where a par 5's crossing goes, else maybe mid-hole
  const roadAt = L.crossingIsRoad ? L.crossingAt : length > 200 && rng() < act.roadChance * 0.5 ? between(rng, [length * 0.35, length * 0.65]) : null;
  if (roadAt !== null) {
    const c = at(line, roadAt),
      r = right(c.h + between(rng, [-0.25, 0.25])),
      // clip the line across to just inside the OB line (c is inside it)
      clip = (v: number, d: number, min: number, max: number): number[] =>
        Math.abs(d) < 1e-6 ? [-Infinity, Infinity] : [(min - v) / d, (max - v) / d].sort((a, b) => a - b),
      cx = clip(c.x, r.x, bounds.minX + 1, bounds.maxX - 1),
      cz = clip(c.z, r.z, bounds.minZ + 1, bounds.maxZ - 1),
      t0 = Math.max(cx[0], cz[0]),
      t1 = Math.min(cx[1], cz[1]),
      path = [r2(c.x + r.x * t0), r2(c.z + r.z * t0), r2(c.x + r.x * t1), r2(c.z + r.z * t1)],
      pts = [
        { x: path[0], z: path[1] },
        { x: path[2], z: path[3] },
      ],
      clear =
        polylineDist(pts, green.x, green.z) > maxR(green) + 10 &&
        polylineDist(pts, 0, 0) > 30 &&
        !(hole.water && polylineDist(pts, hole.water.x, hole.water.z) < maxR(hole.water) + 3);
    if (clear && t1 - t0 > 20)
      add('car_road', { x: r2(c.x), z: r2(c.z) }, { path, speed: r2(between(rng, E.car_road.speed)), cars: count(rng, E.car_road.cars) }, c.h);
  }

  for (let k = 0; k < n.gust_zone; k++) {
    const p = near([length * 0.35, length * 0.85], [0, halfWidth * 0.3], ['fairway', 'rough', 'bunker', 'water'], 25);
    add('gust_zone', p, { radius: r2(between(rng, E.gust_zone.radius)), strength: r2(between(rng, E.gust_zone.strength)), period: r2(between(rng, E.gust_zone.period)) });
  }
  for (let k = 0; k < n.barrel; k++) {
    // the odd barrel by the green; the rest along the fairway's edges
    const p = k === 1 ? byGreen([3, 7], dry) : near([70, sMax], [halfWidth * 0.5, halfWidth * 1.3], dry);
    add('barrel', p, { blastRadius: r2(between(rng, E.barrel.blastRadius)) });
  }
  for (let k = 0; k < n.trampoline; k++)
    add('trampoline', near([90, Math.max(100, sMax - 12)], [0, halfWidth * 0.9], dry, 8), { restitution: r2(between(rng, E.trampoline.restitution)) }, rng() * Math.PI * 2);
  for (let k = 0; k < n.sprinkler; k++)
    add('sprinkler', byGreen([2, 4], dry), { radius: r2(between(rng, E.sprinkler.radius)), strength: r2(between(rng, E.sprinkler.strength)), period: r2(between(rng, E.sprinkler.period)) });

  // the first look: where the tee shot lands (a par 3's green), an enemy that shows itself (a
  // plover circling, geese grazing) just off the fairway and a pickup's glint by the line
  const land: Range =
      par === 3 ? [Math.max(20, length - maxR(green) - 30), Math.max(25, length - maxR(green) - 8)] : [Math.min(E.landing[0], length * 0.45), Math.min(E.landing[1], length * 0.65)],
    opener = (act.openers as string[])[holeInAct] ?? weighted(rng, act.landingKinds as Record<string, number>),
    // (measured from the line the ball flies: the tee, the fairway's points and the pin, which
    // cuts a corner the centre line goes round)
    playLine = [{ x: teeBox.x, z: teeBox.z }, ...hole.fairway.points, pin],
    byLine = (find: () => XZ | null, within: number): XZ | null => {
      for (let k = 0; k < 6; k++) {
        const p = find();
        if (p && polylineDist(playLine, p.x, p.z) <= within) return p;
      }
      return null;
    };
  add('enemy_spawn', byLine(() => near(land, [halfWidth * 0.7, halfWidth + 5], ['rough', 'fairway'], 8), halfWidth + 6) ?? near(land, [halfWidth * 0.5, halfWidth + 16], ['rough', 'fairway'], 6), { kind: opener });
  {
    const kind = weighted(rng, act.pickupKinds as Record<string, number>),
      params: Record<string, string> = { kind };
    if (kind === 'ball') params.item = E.specialBalls[Math.floor(rng() * E.specialBalls.length)];
    add('pickup', byLine(() => near([land[0] - 25, land[1]], [halfWidth * 0.4, halfWidth + 4], dry, 6), halfWidth + 4) ?? byLine(() => near([40, sMax], [0, halfWidth + 4], dry, 4), halfWidth + 4), params);
  }

  // pickups in the rough, some tucked by the trees
  for (let k = 0, m = count(rng, act.pickups); k < m; k++) {
    const kind = weighted(rng, act.pickupKinds as Record<string, number>),
      params: Record<string, string> = { kind };
    if (kind === 'ball') params.item = E.specialBalls[Math.floor(rng() * E.specialBalls.length)];
    add('pickup', near([40, length], [halfWidth + 2, halfWidth + 18], ['rough'], 5), params);
  }

  // enemy spawns in the rough off the line; the boss hole's own enemy behind its green
  for (let k = 0, m = count(rng, act.enemies); k < m; k++)
    add('enemy_spawn', near([length * 0.25, length * 0.85], [halfWidth + 6, halfWidth + 16], ['rough'], 8), { kind: weighted(rng, act.enemyKinds as Record<string, number>) });
  if (boss) {
    const placed = add('enemy_spawn', byGreen([6, 12], ['rough', 'fairway']) ?? near([length * 0.6, length], [halfWidth + 4, halfWidth + 16], ['rough', 'fairway'], 6), {
      kind: act.bossEnemy,
      boss: true,
    });
    if (!placed && act.bossEnemy === 'groundskeeper') return null;
  }
  return out;
}

// ---- The generator ----------------------------------------------------------------------

/** The par a hole is drawn with when none is asked for. */
function drawPar(rng: Rng): Par {
  return Number(weighted(rng, G.parWeights as Record<string, number>)) as Par;
}

/** One attempt from one seed: the hole and its issues (none: good). Exported for diagnosis. */
export function attempt(seed: number, input: GenerateInput): { hole: Hole; issues: HoleIssue[] } {
  const rng = mulberry32(seed),
    act = G.acts[input.act],
    par = input.par ?? drawPar(mulberry32(hashSeed(input.seed, 'par'))),
    full = { ...input, par },
    L = layout(rng, full, act, hashSeed(seed, 'terrain') & 0x7fffffff),
    course = buildCourse(L.hole),
    issues = validateHole(L.hole, course);
  if (issues.length) return { hole: L.hole, issues };
  const boss = input.holeInAct === 2;
  if (boss || rng() < act.modifierChance) L.hole.greenModifier = weighted(rng, act.modifiers as Partial<Record<GreenModifier, number>>);
  const entities = placeEntities(rng, L, course, act, boss, input.holeInAct);
  if (!entities) return { hole: L.hole, issues: [{ rule: 'entities', message: `the boss's ${act.bossEnemy} found no place` }] };
  L.hole.entities = entities;
  // the entities' own rules (the shapes were checked above and have not changed)
  return { hole: L.hole, issues: validateHole(L.hole, course).filter(i => i.rule === 'entities') };
}

/**
 * A generated hole with how it was made: the first attempt uses `seed` itself, each retry a
 * seed derived from it, up to arcade.generator.maxAttempts. Throws if none passes (the property
 * test, tests/unit/arcadeGenerator.test.ts, checks that this does not happen).
 */
export function generateHoleDetailed(input: GenerateInput): GenerateResult {
  const failures: string[] = [];
  for (let k = 0; k < G.maxAttempts; k++) {
    const seed = k === 0 ? input.seed >>> 0 : hashSeed(input.seed, 'retry', k),
      { hole, issues } = attempt(seed, input);
    if (!issues.length) {
      hole.params = { ...hole.params, retries: k };
      return { hole, retries: k, failures };
    }
    failures.push(describeIssues(`attempt ${k}`, issues));
  }
  throw new Error(`arcade generator: no valid hole for seed ${input.seed} (act ${input.act}, hole ${input.holeInAct}) in ${G.maxAttempts} attempts:\n${failures.join('\n')}`);
}

/** A generated hole in the course format: pure, the same input always gives the same hole. */
export function generateHole(input: GenerateInput): Hole {
  return generateHoleDetailed(input).hole;
}
