// Hole styles (src/game/style.ts): a hand-made hole (no style) and a `meadow` hole build and
// look exactly as before; the Links and Badlands change the terrain, trees, wind, ground and sky.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { generateHole } from '../../src/game/arcade/generator';
import { buildCourse } from '../../src/game/course';
import { HOLES } from '../../src/game/holes';
import { foliageFor, groundFor, MEADOW_GROUND, rocksFor, skyFor, terrainFor, treeMixFor, windRangeFor } from '../../src/game/style';
import type { Hole } from '../../src/game/types';
import { GROUND_COLOR_GLSL } from '../../src/render/glsl';

const sample = (h: Hole) => {
  const c = buildCourse(h),
    out: number[] = [];
  for (let x = h.bounds.minX; x <= h.bounds.maxX; x += 17) for (let z = h.bounds.minZ; z <= h.bounds.maxZ; z += 23) out.push(c.heightAt(x, z));
  return { heights: out, trees: c.trees.map(t => [t.x, t.z, t.kind, t.s]), surfaces: out.map((_, i) => c.surfaceAt(h.bounds.minX + (i % 7) * 13, h.bounds.minZ + i)) };
};

describe('hand-made and meadow holes are unchanged', () => {
  it('no style and meadow give the config itself and the original palette, sky and trees', () => {
    for (const s of [undefined, 'meadow'] as const) {
      expect(terrainFor(s)).toBe(CONFIG.terrain);
      expect(treeMixFor(s)).toBeNull();
      expect(windRangeFor(s)).toBeNull();
      expect(foliageFor(s)).toBeNull();
      expect(rocksFor(s)).toBe(0);
      expect(groundFor(s)).toEqual(MEADOW_GROUND);
      const R = CONFIG.render;
      expect(skyFor(s)).toEqual({ fogColor: R.fogColor, fogNear: R.fogNear, fogFar: R.fogFar, turbidity: R.turbidity, rayleigh: R.rayleigh, hemiGround: '#4b6b3a' });
    }
  });

  it("the meadow palette is the ground shader's original numbers", () => {
    // the shader reads them as uniforms now; these were its literals
    expect(MEADOW_GROUND).toEqual({
      rough0: [0.24, 0.39, 0.13],
      rough1: [0.31, 0.45, 0.16],
      dry: [0.36, 0.4, 0.17],
      fairway0: [0.33, 0.58, 0.18],
      fairway1: [0.38, 0.64, 0.21],
      fringe: [0.32, 0.56, 0.19],
      sand0: [0.8, 0.71, 0.5],
      sand1: [0.9, 0.82, 0.62],
      grassTip0: [0.33, 0.5, 0.17],
      grassTip1: [0.46, 0.52, 0.22],
      grassFair: [0.37, 0.62, 0.21],
    });
    expect(GROUND_COLOR_GLSL).not.toMatch(/vec3\(0\.24, 0\.39/);
  });

  it('a hand-made hole built with style meadow is the same hole', () => {
    for (const h of HOLES) expect(sample({ ...h, style: 'meadow' })).toEqual(sample(h));
  });
});

describe('Links and Badlands', () => {
  const h = HOLES[1];
  it('the Links roll more (dunes); the Badlands have dead trees', () => {
    const base = sample(h),
      links = sample({ ...h, style: 'links' }),
      bad = sample({ ...h, style: 'badlands' }),
      spread = (v: number[]) => Math.max(...v) - Math.min(...v);
    expect(spread(links.heights)).toBeGreaterThan(spread(base.heights));
    expect(bad.trees.filter(t => t[2] === 'dead').length).toBeGreaterThan(bad.trees.length / 2);
    expect(base.trees.some(t => t[2] === 'dead')).toBe(false);
  });

  it('dead trees have a thin canopy', () => {
    const c = buildCourse({ ...h, style: 'badlands' }),
      dead = c.trees.find(t => t.kind === 'dead')!;
    expect(dead.canopy.radius).toBeLessThan(CONFIG.forest.roundCanopyRadius * dead.s);
  });

  it('the Links are windier, the Badlands dry-coloured with rocks', () => {
    expect(windRangeFor('links')![1]).toBeGreaterThan(CONFIG.wind.maxKmh);
    expect(windRangeFor('links')![0]).toBeGreaterThan(0);
    const g = groundFor('badlands');
    // ochre: red over green in the rough
    expect(g.rough0[0]).toBeGreaterThan(g.rough0[1]);
    expect(rocksFor('badlands')).toBeGreaterThan(0);
    expect(skyFor('badlands').fogColor).not.toBe(CONFIG.render.fogColor);
  });

  it('generated holes carry their act style', () => {
    expect(generateHole({ seed: 5, act: 0, holeInAct: 0 }).style).toBe('meadow');
    expect(generateHole({ seed: 5, act: 1, holeInAct: 0 }).style).toBe('links');
    expect(generateHole({ seed: 5, act: 2, holeInAct: 0 }).style).toBe('badlands');
  });
});
