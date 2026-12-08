// The hole format's checks, in two layers. parseHole() is the schema: it takes the parsed
// JSON of data/holes/hole<n>.json and returns a Hole, or throws naming every bad field. It is
// cheap, and the game runs it on every hole it imports. validateHole() is the course rules
// (pin on the green, a safe tee, the fairway in bounds, hazards that do not overlap, trees off
// the play line, rocks clear of the tee, green and line, slopes a ball can be played from, a
// dogleg's corridor clear, par against length, and a search that the hole can be played,
// uphill playing longer): Vitest, `npm
// run validate:holes` and the build (vite.config.ts) run it, and the dev editor shows its
// results as you drag. Every rule is described in docs/course-format.md. No browser in here.
import { CONFIG } from '../../config';
import { buildCourse } from '../course';
import { ellipseDist, polylineDist } from '../math';
import { createGreenField } from '../sillyGreens';
import { ENTITY_TYPES, GREEN_MODIFIERS, HOLE_STYLES, type Course, type Ellipse, type Hole, type XZ } from '../types';

/** The rules, by id (an issue names the one it broke). */
export type HoleRule =
  | 'schema'
  | 'pin-on-green'
  | 'tee-safe'
  | 'fairway-in-bounds'
  | 'hazard-overlap'
  | 'trees-clear'
  | 'par-length'
  | 'completable'
  | 'rocks'
  | 'slopes'
  | 'corridor'
  | 'entities'
  | 'course';

/** One broken rule: which, what is wrong in words, the field (a JSON path) and where on the hole. */
export interface HoleIssue {
  rule: HoleRule;
  message: string;
  path?: string;
  at?: XZ;
}

/** Thrown by parseHole: the file's schema issues, one per line in the message. */
export class HoleFormatError extends Error {
  constructor(
    readonly source: string,
    readonly issues: HoleIssue[],
  ) {
    super(`${source}: ${issues.length} problem${issues.length === 1 ? '' : 's'}\n` + issues.map(i => `  ${i.path ?? ''}: ${i.message}`).join('\n'));
    this.name = 'HoleFormatError';
  }
}

// ---- Schema -------------------------------------------------------------------------------

type Obj = Record<string, unknown>;

/** The schema issues of a parsed hole file (none: it has the shape of a Hole). */
export function schemaIssues(data: unknown): HoleIssue[] {
  const out: HoleIssue[] = [],
    bad = (path: string, message: string) => out.push({ rule: 'schema', path, message });
  const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
  const num = (o: Obj, k: string, path: string, opt: { int?: boolean; min?: number; optional?: boolean } = {}): void => {
    const v = o[k];
    if (v === undefined && opt.optional) return;
    if (typeof v !== 'number' || !Number.isFinite(v)) return void bad(`${path}.${k}`, `must be a number`);
    if (opt.int && !Number.isInteger(v)) bad(`${path}.${k}`, `must be a whole number`);
    if (opt.min !== undefined && v < opt.min) bad(`${path}.${k}`, `must be at least ${opt.min}`);
  };
  const known = (o: Obj, path: string, keys: string[]): void => {
    for (const k of Object.keys(o)) if (!keys.includes(k)) bad(`${path}.${k}`, `is not a field of the hole format`);
  };
  const point = (v: unknown, path: string, extra: string[] = []): v is Obj => {
    if (!isObj(v)) return void bad(path, `must be an object { x, z }`), false;
    num(v, 'x', path);
    num(v, 'z', path);
    known(v, path, ['x', 'z', ...extra]);
    return true;
  };
  const ellipse = (v: unknown, path: string): void => {
    if (!point(v, path, ['rx', 'rz', 'rot'])) return;
    num(v, 'rx', path, { min: 0.5 });
    num(v, 'rz', path, { min: 0.5 });
    num(v, 'rot', path, { optional: true });
  };
  if (!isObj(data)) return [{ rule: 'schema', path: '$', message: 'a hole file must hold one JSON object' }];
  const h = data,
    $ = '$';
  known(h, $, ['$schema', 'number', 'par', 'notes', 'seed', 'tee', 'teeBox', 'pin', 'green', 'greenSlope', 'fairway', 'bunkers', 'water', 'bounds', 'elevation', 'rocks', 'forest', 'style', 'greenModifier', 'entities', 'params']);
  num(h, 'number', $, { int: true, min: 1 });
  num(h, 'par', $, { int: true });
  if (typeof h.par === 'number' && ![3, 4, 5].includes(h.par)) bad('$.par', 'must be 3, 4 or 5');
  num(h, 'seed', $, { int: true });
  if (h.notes !== undefined && typeof h.notes !== 'string') bad('$.notes', 'must be text');
  point(h.tee, '$.tee');
  if (point(h.teeBox, '$.teeBox', ['w', 'd'])) {
    num(h.teeBox as Obj, 'w', '$.teeBox', { min: 1 });
    num(h.teeBox as Obj, 'd', '$.teeBox', { min: 1 });
  }
  point(h.pin, '$.pin');
  ellipse(h.green, '$.green');
  if (isObj(h.greenSlope)) {
    num(h.greenSlope, 'back', '$.greenSlope');
    num(h.greenSlope, 'side', '$.greenSlope');
    known(h.greenSlope, '$.greenSlope', ['back', 'side']);
  } else bad('$.greenSlope', 'must be an object { back, side }');
  if (isObj(h.fairway)) {
    const pts = h.fairway.points;
    if (!Array.isArray(pts) || pts.length < 2) bad('$.fairway.points', 'must be a list of at least 2 points');
    else pts.forEach((p, i) => point(p, `$.fairway.points[${i}]`));
    num(h.fairway, 'halfWidth', '$.fairway', { min: 3 });
    known(h.fairway, '$.fairway', ['points', 'halfWidth']);
  } else bad('$.fairway', 'must be an object { points, halfWidth }');
  if (!Array.isArray(h.bunkers)) bad('$.bunkers', 'must be a list (empty for none)');
  else h.bunkers.forEach((b, i) => ellipse(b, `$.bunkers[${i}]`));
  if (h.water !== null) ellipse(h.water, '$.water');
  if (isObj(h.bounds)) {
    for (const k of ['minX', 'maxX', 'minZ', 'maxZ']) num(h.bounds, k, '$.bounds');
    known(h.bounds, '$.bounds', ['minX', 'maxX', 'minZ', 'maxZ']);
    const b = h.bounds as Record<string, number>;
    if (b.minX >= b.maxX || b.minZ >= b.maxZ) bad('$.bounds', 'min must be less than max on both axes');
  } else bad('$.bounds', 'must be an object { minX, maxX, minZ, maxZ }');
  if (h.forest !== undefined) {
    if (!isObj(h.forest)) bad('$.forest', 'must be an object');
    else {
      const f = h.forest;
      known(f, '$.forest', ['count', 'thinRight', 'clusters', 'trees', 'remove', 'big']);
      num(f, 'count', '$.forest', { int: true, min: 0, optional: true });
      if (f.thinRight !== undefined && typeof f.thinRight !== 'boolean') bad('$.forest.thinRight', 'must be true or false');
      const list = (k: string, extra: string[], check: (o: Obj, path: string) => void) => {
        const v = f[k];
        if (v === undefined) return;
        if (!Array.isArray(v)) return void bad(`$.forest.${k}`, 'must be a list');
        v.forEach((p, i) => {
          const path = `$.forest.${k}[${i}]`;
          if (point(p, path, extra)) check(p as Obj, path);
        });
      };
      const kind = (o: Obj, p: string) => {
        if (o.kind !== undefined && o.kind !== 'pine' && o.kind !== 'round') bad(`${p}.kind`, 'must be pine or round');
      };
      list('clusters', ['r', 'n', 's', 'kind'], (o, p) => (num(o, 'r', p, { min: 1 }), num(o, 'n', p, { int: true, min: 1 }), num(o, 's', p, { min: 0.3, optional: true }), kind(o, p)));
      list('trees', [], () => {});
      list('remove', ['r'], (o, p) => num(o, 'r', p, { min: 0.1 }));
      list('big', ['s', 'kind'], (o, p) => (num(o, 's', p, { min: 0.3 }), kind(o, p)));
    }
  }
  // the hole's shape in height: the tee's and green's heights and mounds (hills, hollows, ridges)
  if (h.elevation !== undefined) {
    if (!isObj(h.elevation)) bad('$.elevation', 'must be an object { tee?, green?, mounds? }');
    else {
      const e = h.elevation;
      known(e, '$.elevation', ['tee', 'green', 'mounds']);
      num(e, 'tee', '$.elevation', { optional: true });
      num(e, 'green', '$.elevation', { optional: true });
      if (e.mounds !== undefined) {
        if (!Array.isArray(e.mounds)) bad('$.elevation.mounds', 'must be a list');
        else
          e.mounds.forEach((m, i) => {
            const path = `$.elevation.mounds[${i}]`;
            if (!point(m, path, ['rx', 'rz', 'rot', 'h', 'flat'])) return;
            const o = m as Obj;
            num(o, 'rx', path, { min: 0.5 });
            num(o, 'rz', path, { min: 0.5 });
            num(o, 'rot', path, { optional: true });
            num(o, 'h', path);
            num(o, 'flat', path, { min: 0, optional: true });
            if (typeof o.flat === 'number' && o.flat > 0.9) bad(`${path}.flat`, 'must be at most 0.9');
          });
      }
    }
  }
  if (h.rocks !== undefined) {
    if (!Array.isArray(h.rocks)) bad('$.rocks', 'must be a list');
    else h.rocks.forEach((r, i) => point(r, `$.rocks[${i}]`, ['r']) && num(r as Obj, 'r', `$.rocks[${i}]`, { min: 0.3 }));
  }
  // Arcade: the look, the silly green, placed entities and free-form markers (all optional)
  if (h.style !== undefined && !(HOLE_STYLES as readonly unknown[]).includes(h.style)) bad('$.style', `must be one of ${HOLE_STYLES.join(', ')}`);
  if (h.greenModifier !== undefined && !(GREEN_MODIFIERS as readonly unknown[]).includes(h.greenModifier))
    bad('$.greenModifier', `must be one of ${GREEN_MODIFIERS.join(', ')}`);
  const plain = (v: unknown): boolean => ['number', 'string', 'boolean'].includes(typeof v) && (typeof v !== 'number' || Number.isFinite(v));
  if (h.params !== undefined) {
    if (!isObj(h.params)) bad('$.params', 'must be an object');
    else for (const [k, v] of Object.entries(h.params)) if (!plain(v)) bad(`$.params.${k}`, 'must be a number, text or true/false');
  }
  if (h.entities !== undefined) {
    if (!Array.isArray(h.entities)) bad('$.entities', 'must be a list');
    else {
      const ids = new Set<unknown>();
      h.entities.forEach((e, i) => {
        const path = `$.entities[${i}]`;
        if (!point(e, path, ['id', 'type', 'rot', 'params'])) return;
        const o = e as Obj;
        if (typeof o.id !== 'string' || !o.id) bad(`${path}.id`, 'must be text');
        else if (ids.has(o.id)) bad(`${path}.id`, `"${o.id}" is used by another entity on this hole`);
        ids.add(o.id);
        if (!(ENTITY_TYPES as readonly unknown[]).includes(o.type)) bad(`${path}.type`, `must be one of ${ENTITY_TYPES.join(', ')}`);
        num(o, 'rot', path, { optional: true });
        if (o.params === undefined) return;
        if (!isObj(o.params)) return void bad(`${path}.params`, 'must be an object');
        const p = o.params;
        for (const [k, v] of Object.entries(p)) {
          if (!plain(v) && !(Array.isArray(v) && v.every(n => typeof n === 'number' && Number.isFinite(n)))) bad(`${path}.params.${k}`, 'must be a number, text, true/false or a list of numbers');
        }
        const positive = (k: string) => {
          if (p[k] !== undefined && !(typeof p[k] === 'number' && (p[k] as number) > 0)) bad(`${path}.params.${k}`, 'must be a number above 0');
        };
        if (o.type === 'car_road') {
          const road = p.path;
          if (!Array.isArray(road) || road.length < 4 || road.length % 2) bad(`${path}.params.path`, 'must be a flat list [x0, z0, x1, z1, …] of at least 2 points');
          ['speed', 'cars'].forEach(positive);
        }
        if (o.type === 'gust_zone') ['radius', 'strength', 'period'].forEach(positive);
        if (o.type === 'pickup' && !['coins', 'ball', 'repair', 'club_part', 'lost_ball'].includes(p.kind as string))
          bad(`${path}.params.kind`, 'must be one of coins, ball, repair, club_part, lost_ball');
        if (o.type === 'enemy_spawn' && !['plover', 'gopher', 'goose', 'groundskeeper'].includes(p.kind as string))
          bad(`${path}.params.kind`, 'must be one of plover, gopher, goose, groundskeeper');
      });
    }
  }
  return out;
}

/** A parsed hole file as a Hole; throws HoleFormatError (naming `source`) if its shape is wrong. */
export function parseHole(data: unknown, source = 'hole'): Hole {
  const issues = schemaIssues(data);
  if (issues.length) throw new HoleFormatError(source, issues);
  const { $schema: _, ...hole } = data as Obj;
  return hole as unknown as Hole;
}

// ---- Course rules ---------------------------------------------------------------------------

const V = CONFIG.validate;

/** A hole's length in metres, as on a card: along the tee, the fairway's centre line and the pin. */
export function holeLength(hole: Hole): number {
  const path = [hole.tee, ...hole.fairway.points, hole.pin];
  let len = 0;
  for (let i = 1; i < path.length; i++) len += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  return len;
}

/** The par a length calls for: 3 up to validate.par3MaxM, 4 up to validate.par4MaxM, else 5. */
export function parForLength(metres: number): 3 | 4 | 5 {
  return metres <= V.par3MaxM ? 3 : metres <= V.par4MaxM ? 4 : 5;
}

/** The share of ellipse a's area inside ellipse b (0 to 1), sampled on a grid. */
export function overlapShare(a: Ellipse, b: Ellipse, n = 24): number {
  const r = Math.max(a.rx, a.rz);
  let inA = 0,
    inBoth = 0;
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= n; j++) {
      const x = a.x - r + (2 * r * i) / n,
        z = a.z - r + (2 * r * j) / n;
      if (ellipseDist(a, x, z) >= 1) continue;
      inA++;
      if (ellipseDist(b, x, z) < 1) inBoth++;
    }
  return inA ? inBoth / inA : 0;
}

/** What the green's outline holds, as shares of it (0 to 1): putting surface and open water. */
export function greenCover(hole: Hole, course: Course = buildCourse(hole), n = 32): { putting: number; water: number } {
  const g = hole.green,
    r = Math.max(g.rx, g.rz);
  let all = 0,
    putting = 0,
    water = 0;
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= n; j++) {
      const x = g.x - r + (2 * r * i) / n,
        z = g.z - r + (2 * r * j) / n;
      if (ellipseDist(g, x, z) >= 1) continue;
      all++;
      const s = course.surfaceAt(x, z);
      if (s === 'green') putting++;
      else if (s === 'water') water++;
    }
  return all ? { putting: putting / all, water: water / all } : { putting: 0, water: 0 };
}

const inBounds = (hole: Hole, x: number, z: number, inset = 0): boolean => {
  const b = hole.bounds;
  return x >= b.minX + inset && x <= b.maxX - inset && z >= b.minZ + inset && z <= b.maxZ - inset;
};

/** Points every `step` metres along a polyline, the ends included. */
function sampleLine(points: XZ[], step: number): XZ[] {
  const out: XZ[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      len = Math.hypot(b.x - a.x, b.z - a.z),
      n = Math.max(1, Math.ceil(len / step));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  return out;
}

/** Where a shot may come to rest in the playability search (not water, not out of bounds). */
const PLAYABLE = new Set(['tee', 'fairway', 'rough', 'bunker', 'green']);

/**
 * The fewest full or part shots that reach the green from the tee, or null if it cannot be
 * reached within `limit`. A beam search: from each spot, every club's carry (and fractions of
 * it, validate.carryFractions) in directions fanned round the line to the pin; a shot counts
 * only if it lands in bounds on dry ground (it may fly over water or sand). Trees are not
 * modelled: the ball can be played over or round them.
 */
export function shotsToGreen(hole: Hole, course: Course = buildCourse(hole), limit = hole.par + 2): number | null {
  const carries = CONFIG.clubs.map(c => c.carry).filter(c => c > 0),
    distances = [...new Set(carries.flatMap(c => V.carryFractions.map(f => c * f)))],
    fan = V.searchFanDeg * (Math.PI / 180),
    pin = hole.pin,
    toPin = (p: XZ) => Math.hypot(pin.x - p.x, pin.z - p.z);
  // the ground's height on a coarse grid (the rise to a landing need not be exact), cached
  const heights = new Map<number, number>(),
    coarse = (x: number, z: number): number => {
      const i = Math.round(x / 4),
        j = Math.round(z / 4),
        key = i * 100003 + j;
      let h = heights.get(key);
      if (h === undefined) heights.set(key, (h = course.heightAt(i * 4, j * 4)));
      return h;
    };
  let spots: XZ[] = [hole.tee];
  for (let shot = 1; shot <= limit; shot++) {
    const next = new Map<number, XZ>(),
      looked = new Set<number>();
    for (const p of spots) {
      const aim = Math.atan2(pin.x - p.x, -(pin.z - p.z)),
        from = coarse(p.x, p.z);
      for (let k = 0; k < V.searchDirections; k++) {
        const yaw = aim - fan + (2 * fan * k) / (V.searchDirections - 1),
          dx = Math.sin(yaw),
          dz = -Math.cos(yaw);
        for (const d of distances) {
          // uphill plays longer, downhill shorter: the carry less the rise to where it lands
          // (validate.elevationCarry metres a metre), looked up once
          const q0 = { x: p.x + dx * d, z: p.z + dz * d },
            rise = (coarse(q0.x, q0.z) - from) * V.elevationCarry,
            q = rise ? { x: p.x + dx * Math.max(1, d - rise), z: p.z + dz * Math.max(1, d - rise) } : q0;
          if (!inBounds(hole, q.x, q.z)) continue;
          // (one look per search cell a shot: the first landing in it stands for the cell)
          const key = Math.round(q.x / V.searchCell) * 100003 + Math.round(q.z / V.searchCell);
          if (looked.has(key)) continue;
          looked.add(key);
          const s = course.surfaceAt(q.x, q.z);
          if (s === 'green') return shot;
          if (!PLAYABLE.has(s)) continue;
          next.set(key, q);
        }
      }
    }
    // the beam: the spots nearest the pin
    spots = [...next.values()].sort((a, b) => toPin(a) - toPin(b)).slice(0, V.searchBeam);
    if (!spots.length) return null;
  }
  return null;
}

/** Every course rule a hole breaks (none: it is good to play). */
export function validateHole(hole: Hole, course: Course = buildCourse(hole)): HoleIssue[] {
  const out: HoleIssue[] = [],
    add = (rule: HoleRule, message: string, path?: string, at?: XZ) => out.push({ rule, message, path, at }),
    { tee, pin, green, teeBox } = hole,
    hazards: [string, Ellipse][] = [...hole.bunkers.map((b, i): [string, Ellipse] => [`$.bunkers[${i}]`, b]), ...(hole.water ? [['$.water', hole.water] as [string, Ellipse]] : [])];

  // the pin: inside the green's outline and on the putting surface (clear of a bunker's lip or the pond's bank)
  if (ellipseDist(green, pin.x, pin.z) >= V.pinGreenMax) add('pin-on-green', `the pin is outside the green (or too close to its edge)`, '$.pin', pin);
  else if (course.surfaceAt(pin.x, pin.z) !== 'green') add('pin-on-green', `the pin is on the green's outline but not on the putting surface (a bunker's lip or the pond's bank)`, '$.pin', pin);

  // the tee: in bounds, on its box, out of every hazard
  if (!inBounds(hole, tee.x, tee.z)) add('tee-safe', `the tee is out of bounds`, '$.tee', tee);
  if (Math.abs(tee.x - teeBox.x) > teeBox.w / 2 || Math.abs(tee.z - teeBox.z) > teeBox.d / 2) add('tee-safe', `the tee is off its tee box`, '$.tee', tee);
  for (const [path, e] of hazards)
    if (ellipseDist(e, tee.x, tee.z) < V.teeHazardClear) add('tee-safe', `the tee is in or at the edge of ${path === '$.water' ? 'the water' : 'a bunker'}`, path, tee);
  if (!out.some(i => i.rule === 'tee-safe') && course.surfaceAt(tee.x, tee.z) !== 'tee') add('tee-safe', `the tee is not on tee ground (it reads ${course.surfaceAt(tee.x, tee.z)})`, '$.tee', tee);

  // the fairway: its centre line, and the line on from the tee and to the pin, inside the OB line
  // with room for the fairway's half width
  const inset = hole.fairway.halfWidth * V.fairwayInsetShare;
  hole.fairway.points.forEach((p, i) => {
    if (!inBounds(hole, p.x, p.z, inset)) add('fairway-in-bounds', `fairway point ${i} is out of bounds or within ${inset.toFixed(1)} m of the OB line`, `$.fairway.points[${i}]`, p);
  });
  for (const p of sampleLine(hole.fairway.points, 2))
    if (!inBounds(hole, p.x, p.z, inset)) {
      add('fairway-in-bounds', `the fairway's centre line crosses within ${inset.toFixed(1)} m of the OB line`, '$.fairway.points', p);
      break;
    }

  // hazards. A bunker may bite into the green and the pond's bank may meet it (the terrain
  // carves the putting surface round both), but open water laps at most a little of the green's
  // outline (validate.greenWaterMax), most of the outline stays putting surface, and no bunker
  // runs into the pond.
  const g = greenCover(hole, course);
  if (g.water > V.greenWaterMax) add('hazard-overlap', `open water covers ${(g.water * 100).toFixed(0)} % of the green`, hole.water ? '$.water' : '$.green', green);
  if (g.putting < V.minPuttingShare)
    add('hazard-overlap', `bunkers and water leave only ${(g.putting * 100).toFixed(0)} % of the green's outline as putting surface (at least ${(V.minPuttingShare * 100).toFixed(0)} %)`, '$.green', green);
  hole.bunkers.forEach((b, i) => {
    if (hole.water && overlapShare(b, hole.water) > V.bunkerWaterMax) add('hazard-overlap', `bunker ${i} runs into the pond`, `$.bunkers[${i}]`, b);
  });

  // trees: none on the tee box, the green or the fairway's centre line
  const centre = [tee, ...hole.fairway.points, pin];
  for (const t of course.trees) {
    const at = { x: t.x, z: t.z };
    if (Math.abs(t.x - teeBox.x) <= teeBox.w / 2 + t.canopy.radius && Math.abs(t.z - teeBox.z) <= teeBox.d / 2 + t.canopy.radius) add('trees-clear', `a tree stands on the tee box`, '$.forest', at);
    else if (ellipseDist(green, t.x, t.z) < 1) add('trees-clear', `a tree stands on the green`, '$.forest', at);
    else if (polylineDist(centre, t.x, t.z) < Math.max(t.canopy.radius, V.treeCentreClear)) add('trees-clear', `a tree stands on the fairway's centre line`, '$.forest', at);
  }

  // par against length
  const len = holeLength(hole),
    want = parForLength(len);
  if (hole.par !== want)
    add('par-length', `par ${hole.par} at ${len.toFixed(0)} m: par 3 is up to ${V.par3MaxM} m, par 4 up to ${V.par4MaxM} m, par 5 beyond (this length is a par ${want})`, '$.par');

  // rocks: none on the tee box or the green, in a pond or a bunker, or on the play line
  (hole.rocks ?? []).forEach((r, i) => {
    const path = `$.rocks[${i}]`,
      at = { x: r.x, z: r.z };
    if (Math.abs(r.x - teeBox.x) <= teeBox.w / 2 + r.r + V.rockTeeClear && Math.abs(r.z - teeBox.z) <= teeBox.d / 2 + r.r + V.rockTeeClear) add('rocks', `rock ${i} stands on or by the tee box`, path, at);
    else if (ellipseDist(green, r.x, r.z) < 1 + (r.r + 0.5) / Math.min(green.rx, green.rz)) add('rocks', `rock ${i} stands on the green`, path, at);
    else if (polylineDist(centre, r.x, r.z) < r.r + V.treeCentreClear) add('rocks', `rock ${i} stands on the play line`, path, at);
    else if (['water', 'bunker'].includes(course.surfaceAt(r.x, r.z))) add('rocks', `rock ${i} stands in ${course.surfaceAt(r.x, r.z) === 'water' ? 'the pond' : 'a bunker'}`, path, at);
  });

  // slopes: a level tee box, a putting surface no steeper than validate.greenSlopeMax anywhere,
  // and a fairway no steeper than validate.fairwaySlopeMax along its centre line
  const slope = (x: number, z: number, e = 0.5) =>
    Math.hypot(course.heightAt(x + e, z) - course.heightAt(x - e, z), course.heightAt(x, z + e) - course.heightAt(x, z - e)) / (2 * e);
  {
    let worst = 0;
    for (const [fx, fz] of [[0, 0], [-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) worst = Math.max(worst, slope(teeBox.x + fx * teeBox.w, teeBox.z + fz * teeBox.d));
    if (worst > V.teeSlopeMax) add('slopes', `the tee box slopes ${(worst * 100).toFixed(0)} % (at most ${(V.teeSlopeMax * 100).toFixed(0)} %)`, '$.teeBox', teeBox);
  }
  {
    const r = Math.max(green.rx, green.rz),
      n = 12;
    let worst = 0,
      where: XZ = green;
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n; j++) {
        const x = green.x - r + (2 * r * i) / n,
          z = green.z - r + (2 * r * j) / n;
        if (course.surfaceAt(x, z) !== 'green') continue;
        const k = slope(x, z, 0.3);
        if (k > worst) ((worst = k), (where = { x, z }));
      }
    if (worst > V.greenSlopeMax) add('slopes', `the green slopes ${(worst * 100).toFixed(1)} % at its steepest (at most ${(V.greenSlopeMax * 100).toFixed(1)} %)`, '$.green', where);
  }
  for (const p of sampleLine(hole.fairway.points, 10)) {
    const k = slope(p.x, p.z, 3);
    // (a pond's bank, a bunker's dip and the green's apron are their own business)
    if (k > V.fairwaySlopeMax && course.surfaceAt(p.x, p.z) === 'fairway' && ellipseDist(green, p.x, p.z) > 1.8 && !(hole.water && ellipseDist(hole.water, p.x, p.z) < 2.6) && !hole.bunkers.some(b => ellipseDist(b, p.x, p.z) < 1.6)) {
      add('slopes', `the fairway slopes ${(k * 100).toFixed(0)} % on its centre line (at most ${(V.fairwaySlopeMax * 100).toFixed(0)} %)`, '$.fairway.points', p);
      break;
    }
  }

  // the corridor: the fairway's centre line keeps a clear channel validate.corridorClear metres
  // either side, free of trunks, canopies and rocks (a dogleg's corner is guarded, not blocked)
  for (const t of course.trees)
    if (polylineDist(hole.fairway.points, t.x, t.z) < V.corridorClear + Math.max(t.trunkRadius, t.canopy.radius * 0.6)) {
      add('corridor', `a tree stands in the fairway's corridor`, '$.forest', { x: t.x, z: t.z });
      break;
    }
  for (const r of course.rocks ?? [])
    if (polylineDist(hole.fairway.points, r.x, r.z) < V.corridorClear + r.r) {
      add('corridor', `a rock stands in the fairway's corridor`, '$.rocks', { x: r.x, z: r.z });
      break;
    }

  // playable: the green reached from the tee within par + 2 shots, never resting in water or OB
  if (shotsToGreen(hole, course) === null) add('completable', `the green cannot be reached in ${hole.par + 2} shots from the tee without landing in water or out of bounds`, '$', pin);

  out.push(...entityIssues(hole, course));
  return out;
}

/** The placed entities' rules (design/arcade-contracts.md), one rule for hand-made and
 * generated holes: ids unique; each inside the OB line, off the tee box and at least
 * validate.entityPinClear metres from the pin; a car road's path pairs of x, z inside the OB
 * line; nothing but a gust's circle or a road standing on a green that moves (a silly green). */
export function entityIssues(hole: Hole, course?: Course): HoleIssue[] {
  const out: HoleIssue[] = [],
    seen = new Set<string>(),
    { teeBox, pin } = hole,
    entities = hole.entities ?? [];
  // the moving green's mask, only when something could stand on it
  const field =
    hole.greenModifier && entities.some(e => e.type !== 'gust_zone' && e.type !== 'car_road') ? createGreenField(hole.greenModifier, course ?? buildCourse(hole)) : null;
  entities.forEach((e, i) => {
    const path = `$.entities[${i}]`,
      at = { x: e.x, z: e.z },
      add = (message: string) => out.push({ rule: 'entities', message, path, at });
    if (seen.has(e.id)) add(`the id ${e.id} is used twice`);
    seen.add(e.id);
    if (!inBounds(hole, e.x, e.z)) add(`${e.type} ${e.id} is out of bounds`);
    if (Math.abs(e.x - teeBox.x) <= teeBox.w / 2 && Math.abs(e.z - teeBox.z) <= teeBox.d / 2) add(`${e.type} ${e.id} is on the tee box`);
    if (Math.hypot(e.x - pin.x, e.z - pin.z) < V.entityPinClear) add(`${e.type} ${e.id} is within ${V.entityPinClear} m of the pin`);
    if (field?.timed && e.type !== 'gust_zone' && e.type !== 'car_road' && field.mask(e.x, e.z) > 0) add(`${e.type} ${e.id} stands on the ${hole.greenModifier} green (it moves)`);
    const line = e.params?.path;
    if (Array.isArray(line)) {
      if (line.length < 4 || line.length % 2) add(`${e.type} ${e.id}: its path must be pairs of x, z (at least two points)`);
      for (let k = 0; k + 1 < line.length; k += 2)
        if (!inBounds(hole, line[k], line[k + 1])) {
          add(`${e.type} ${e.id}: its path leaves the OB line`);
          break;
        }
    }
  });
  return out;
}

/** The course rules across holes: numbered 1, 2, 3 … in order. */
export function validateCourse(holes: readonly Hole[]): HoleIssue[] {
  const out: HoleIssue[] = [];
  holes.forEach((h, i) => {
    if (h.number !== i + 1) out.push({ rule: 'course', path: `hole ${i + 1}`, message: `hole ${i + 1} in the list is numbered ${h.number}` });
  });
  return out;
}

/** Issues as lines of text, one per issue: `hole 2 [par-length] $.par: …`. */
export function describeIssues(label: string, issues: HoleIssue[]): string {
  return issues.map(i => `${label} [${i.rule}] ${i.path ?? ''}: ${i.message}`).join('\n');
}
