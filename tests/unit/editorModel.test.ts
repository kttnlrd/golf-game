// The course editor's model (src/dev/editor/model.ts): handles, drags and the add/remove
// tools, each a new hole that leaves the old one alone, and the readout the panel shows.
import { describe, expect, it } from 'vitest';
import { buildCourse } from '../../src/game/course';
import { CLASSIC_HOLES as HOLES } from '../../src/game/holes/classic';
import { addBunker, addFairwayPoint, addTree, addWater, handles, moveHandle, pickHandle, removeAt, report } from '../../src/dev/editor/model';
import { ellipseDist } from '../../src/game/math';

const [h1, h2] = HOLES;
const handle = (h: typeof h1, kind: string, index = 0) => handles(h).find(x => x.kind === kind && x.index === index)!;

describe('the editor model', () => {
  it('offers a handle for the tee, pin, green, every bunker, the pond, each fairway point, clump and OB corner', () => {
    const kinds = handles(h2).map(h => h.kind);
    expect(kinds.filter(k => k === 'bunker')).toHaveLength(4);
    expect(kinds.filter(k => k === 'fairway')).toHaveLength(6);
    expect(kinds.filter(k => k === 'cluster')).toHaveLength(4);
    expect(kinds).toEqual(expect.arrayContaining(['tee', 'pin', 'green', 'green-rx', 'green-rz', 'bounds-min', 'bounds-max']));
    expect(handles(h1).some(h => h.kind === 'water-rx')).toBe(true);
  });
  it('picks the top handle in reach: the pin over the green centre beneath it', () => {
    expect(pickHandle(h1, { x: 4.5, z: -150 }, 3)?.kind).toBe('pin');
    expect(pickHandle(h1, { x: 30, z: -60 }, 3)).toBeNull();
  });
  it('drags: the tee takes its box, the green takes the pin, a radius handle turns and sizes', () => {
    const t = moveHandle(h1, handle(h1, 'tee'), { x: 5, z: 2 });
    expect(t.tee).toEqual({ x: 5, z: 2 });
    expect(t.teeBox).toMatchObject({ x: 5, z: 3.5 });
    expect(h1.tee).toEqual({ x: 0, z: 0 }); // the original untouched
    const g = moveHandle(h1, handle(h1, 'green'), { x: 0, z: -155 });
    expect(g.pin).toEqual({ x: 0, z: -155 });
    const r = moveHandle(h1, handle(h1, 'bunker-rx', 0), { x: -9.5, z: -149 });
    expect(r.bunkers[0].rx).toBeCloseTo(10);
    expect(r.bunkers[0].rot).toBeCloseTo(-Math.PI / 2);
    const f = moveHandle(h2, handle(h2, 'fairway', 2), { x: 10, z: -180 });
    expect(f.fairway.points[2]).toEqual({ x: 10, z: -180 });
  });
  it('adds a bunker, a pond (one only), a tree, and a fairway point in the right segment', () => {
    expect(addBunker(h2, { x: 1, z: 2 }).bunkers).toHaveLength(5);
    expect(addWater(h2, { x: 0, z: -100 }).water).toMatchObject({ x: 0, z: -100 });
    expect(addWater(h1, { x: 0, z: -100 })).toBe(h1);
    expect(addTree(h1, { x: -30, z: -50 }).forest?.trees).toEqual([{ x: -30, z: -50 }]);
    const p = addFairwayPoint(h1, { x: 1, z: -80 }).fairway.points;
    expect(p.map(q => q.z)).toEqual([-18, -60, -80, -100, -132]);
  });
  it('removes what is under the click, and a grown tree by listing it in forest.remove', () => {
    const c1 = buildCourse(h1);
    expect(removeAt(h1, c1, { x: -9.5, z: -139 }, 2).bunkers).toHaveLength(1);
    expect(removeAt(h1, c1, { x: 24, z: -138 }, 2).water).toBeNull();
    const c2 = buildCourse(h2),
      t = c2.trees[5],
      gone = removeAt(h2, c2, { x: t.x + 0.2, z: t.z }, 2);
    expect(gone.forest?.remove).toHaveLength(1);
    expect(buildCourse(gone).trees).toHaveLength(c2.trees.length - 1);
    expect(removeAt(h1, c1, { x: 30, z: -60 }, 0.5)).toBe(h1);
  });
  it('reports par, length and issues: a pin dragged off the green breaks pin-on-green', () => {
    expect(report(h2)).toMatchObject({ par: 4, lengthPar: 4, shotsToGreen: 2, issues: [] });
    const off = moveHandle(h1, handle(h1, 'pin'), { x: 4, z: -125 });
    expect(ellipseDist(off.green, off.pin.x, off.pin.z)).toBeGreaterThan(1);
    expect(report(off).issues.map(i => i.rule)).toContain('pin-on-green');
  });
});
