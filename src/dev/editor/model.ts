// The course editor's model: the handles a hole offers (tee, pin, the green's, bunkers' and
// pond's centres and radii, fairway points, clumps, trees placed by hand, the OB corners) and
// the edits, each returning a new hole (the old one stays for undo). No browser in here, so
// tests/unit/editorModel.test.ts checks it. Dev server only, like the rest of src/dev/editor/.
import { buildCourse } from '../../game/course';
import { holeLength, parForLength, shotsToGreen, validateHole, type HoleIssue } from '../../game/holes/validate';
import { polylineDist } from '../../game/math';
import type { Course, Ellipse, Hole, XZ } from '../../game/types';

/** What a handle moves. */
export type HandleKind =
  | 'tee'
  | 'pin'
  | 'green'
  | 'green-rx'
  | 'green-rz'
  | 'bunker'
  | 'bunker-rx'
  | 'bunker-rz'
  | 'water'
  | 'water-rx'
  | 'water-rz'
  | 'fairway'
  | 'cluster'
  | 'tree'
  | 'bounds-min'
  | 'bounds-max';

/** A draggable point on the hole. `index` picks the bunker, fairway point, clump or tree. */
export interface Handle {
  kind: HandleKind;
  index: number;
  at: XZ;
}

/** A deep copy, so an edit never touches the hole it started from. */
export const cloneHole = (h: Hole): Hole => JSON.parse(JSON.stringify(h));

/** The ellipse's own axes in world terms: u along rx, v along rz (as ellipseDist reads them). */
function axes(e: Ellipse): { u: XZ; v: XZ } {
  const r = e.rot || 0;
  return { u: { x: Math.cos(r), z: Math.sin(r) }, v: { x: -Math.sin(r), z: Math.cos(r) } };
}

function ellipseHandles(e: Ellipse, kind: 'green' | 'bunker' | 'water', index: number): Handle[] {
  const { u, v } = axes(e);
  return [
    { kind, index, at: { x: e.x, z: e.z } },
    { kind: `${kind}-rx`, index, at: { x: e.x + u.x * e.rx, z: e.z + u.z * e.rx } },
    { kind: `${kind}-rz`, index, at: { x: e.x + v.x * e.rz, z: e.z + v.z * e.rz } },
  ];
}

/** Every handle of a hole, in drawing order (the last drawn is picked first). */
export function handles(hole: Hole): Handle[] {
  const b = hole.bounds,
    out: Handle[] = [
      { kind: 'bounds-min', index: 0, at: { x: b.minX, z: b.minZ } },
      { kind: 'bounds-max', index: 0, at: { x: b.maxX, z: b.maxZ } },
    ];
  if (hole.water) out.push(...ellipseHandles(hole.water, 'water', 0));
  hole.fairway.points.forEach((p, i) => out.push({ kind: 'fairway', index: i, at: { ...p } }));
  hole.bunkers.forEach((e, i) => out.push(...ellipseHandles(e, 'bunker', i)));
  out.push(...ellipseHandles(hole.green, 'green', 0));
  (hole.forest?.clusters ?? []).forEach((c, i) => out.push({ kind: 'cluster', index: i, at: { x: c.x, z: c.z } }));
  (hole.forest?.trees ?? []).forEach((t, i) => out.push({ kind: 'tree', index: i, at: { ...t } }));
  out.push({ kind: 'tee', index: 0, at: { ...hole.tee } }, { kind: 'pin', index: 0, at: { ...hole.pin } });
  return out;
}

/** The handle nearest `at` within `reach` metres (the top one when they overlap), or null. */
export function pickHandle(hole: Hole, at: XZ, reach: number): Handle | null {
  let best: Handle | null = null,
    bestD = reach;
  for (const h of handles(hole).reverse()) {
    const d = Math.hypot(h.at.x - at.x, h.at.z - at.z);
    if (d < bestD - 1e-9) (best = h), (bestD = d);
  }
  return best;
}

/** Drags an ellipse's radius handle to `to`: rx also turns the ellipse; both stay at least 1 m. */
function dragRadius(e: Ellipse, axis: 'rx' | 'rz', to: XZ): void {
  const dx = to.x - e.x,
    dz = to.z - e.z,
    len = Math.max(1, Math.hypot(dx, dz));
  if (axis === 'rx') {
    e.rx = len;
    e.rot = Math.atan2(dz, dx);
  } else e.rz = len;
}

/** The hole with a handle dragged to `to`. The tee takes its box along; the green takes the pin. */
export function moveHandle(hole: Hole, h: Handle, to: XZ): Hole {
  const n = cloneHole(hole),
    dx = to.x - h.at.x,
    dz = to.z - h.at.z;
  switch (h.kind) {
    case 'tee':
      n.tee = { x: to.x, z: to.z };
      n.teeBox.x += dx;
      n.teeBox.z += dz;
      break;
    case 'pin':
      n.pin = { x: to.x, z: to.z };
      break;
    case 'green':
      n.green.x = to.x;
      n.green.z = to.z;
      n.pin = { x: n.pin.x + dx, z: n.pin.z + dz };
      break;
    case 'green-rx':
    case 'green-rz':
      dragRadius(n.green, h.kind === 'green-rx' ? 'rx' : 'rz', to);
      break;
    case 'bunker':
      Object.assign(n.bunkers[h.index], { x: to.x, z: to.z });
      break;
    case 'bunker-rx':
    case 'bunker-rz':
      dragRadius(n.bunkers[h.index], h.kind === 'bunker-rx' ? 'rx' : 'rz', to);
      break;
    case 'water':
      if (n.water) Object.assign(n.water, { x: to.x, z: to.z });
      break;
    case 'water-rx':
    case 'water-rz':
      if (n.water) dragRadius(n.water, h.kind === 'water-rx' ? 'rx' : 'rz', to);
      break;
    case 'fairway':
      n.fairway.points[h.index] = { x: to.x, z: to.z };
      break;
    case 'cluster':
      Object.assign(n.forest!.clusters![h.index], { x: to.x, z: to.z });
      break;
    case 'tree':
      n.forest!.trees![h.index] = { x: to.x, z: to.z };
      break;
    case 'bounds-min':
      n.bounds.minX = Math.min(to.x, n.bounds.maxX - 20);
      n.bounds.minZ = Math.min(to.z, n.bounds.maxZ - 20);
      break;
    case 'bounds-max':
      n.bounds.maxX = Math.max(to.x, n.bounds.minX + 20);
      n.bounds.maxZ = Math.max(to.z, n.bounds.minZ + 20);
      break;
  }
  return n;
}

/** A new bunker (10 x 7 m) centred at `at`. */
export function addBunker(hole: Hole, at: XZ): Hole {
  const n = cloneHole(hole);
  n.bunkers.push({ x: at.x, z: at.z, rx: 5, rz: 3.5, rot: 0 });
  return n;
}

/** A pond (24 x 16 m) at `at`, when the hole has none. */
export function addWater(hole: Hole, at: XZ): Hole {
  if (hole.water) return hole;
  const n = cloneHole(hole);
  n.water = { x: at.x, z: at.z, rx: 12, rz: 8, rot: 0 };
  return n;
}

/** A fairway point at `at`, put into the segment it lies nearest to. */
export function addFairwayPoint(hole: Hole, at: XZ): Hole {
  const n = cloneHole(hole),
    pts = n.fairway.points;
  let best = 0,
    bestD = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = polylineDist([pts[i], pts[i + 1]], at.x, at.z);
    if (d < bestD) (bestD = d), (best = i);
  }
  // nearer the tee than the first point, or past the last: a new end
  const first = Math.hypot(at.x - hole.tee.x, at.z - hole.tee.z) < Math.hypot(pts[0].x - hole.tee.x, pts[0].z - hole.tee.z) && best === 0,
    last = Math.hypot(at.x - hole.pin.x, at.z - hole.pin.z) < Math.hypot(pts[pts.length - 1].x - hole.pin.x, pts[pts.length - 1].z - hole.pin.z) && best === pts.length - 2;
  pts.splice(first ? 0 : last ? pts.length : best + 1, 0, { x: at.x, z: at.z });
  return n;
}

/** A tree placed by hand at `at`. */
export function addTree(hole: Hole, at: XZ): Hole {
  const n = cloneHole(hole);
  n.forest = { ...n.forest, trees: [...(n.forest?.trees ?? []), { x: at.x, z: at.z }] };
  return n;
}

/**
 * Removes what is under `at` (within `reach` metres): a hand-placed tree, a bunker, a fairway
 * point (two always stay), a clump, the pond, or a grown tree (listed in forest.remove). The
 * hole unchanged when nothing is there.
 */
export function removeAt(hole: Hole, course: Course, at: XZ, reach: number): Hole {
  const h = pickHandle(hole, at, reach),
    n = cloneHole(hole);
  if (h?.kind === 'tree') {
    n.forest!.trees!.splice(h.index, 1);
    return n;
  }
  if (h?.kind === 'bunker') {
    n.bunkers.splice(h.index, 1);
    return n;
  }
  if (h?.kind === 'fairway' && n.fairway.points.length > 2) {
    n.fairway.points.splice(h.index, 1);
    return n;
  }
  if (h?.kind === 'cluster') {
    n.forest!.clusters!.splice(h.index, 1);
    return n;
  }
  if (h?.kind === 'water') {
    n.water = null;
    return n;
  }
  let tree: XZ | null = null,
    bestD = reach;
  for (const t of course.trees) {
    const d = Math.hypot(t.x - at.x, t.z - at.z);
    if (d < bestD && !(hole.forest?.trees ?? []).some(p => p.x === t.x && p.z === t.z)) (bestD = d), (tree = t);
  }
  if (!tree) return hole;
  n.forest = { ...n.forest, remove: [...(n.forest?.remove ?? []), { x: Math.round(tree.x * 100) / 100, z: Math.round(tree.z * 100) / 100, r: 0.5 }] };
  return n;
}

/** The editor's readout for a hole: its length, par, the par its length calls for, the
 * fewest shots to the green and every broken rule. */
export interface HoleReport {
  length: number;
  par: number;
  lengthPar: number;
  shotsToGreen: number | null;
  issues: HoleIssue[];
}

export function report(hole: Hole, course: Course = buildCourse(hole)): HoleReport {
  const length = holeLength(hole);
  return {
    length,
    par: hole.par,
    lengthPar: parForLength(length),
    shotsToGreen: shotsToGreen(hole, course, 8),
    issues: validateHole(hole, course),
  };
}
