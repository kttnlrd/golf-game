// The startup fix (2): the terrain mesh reads its heights and normals from the bake's samples
// instead of calling the height function again. It must be the same terrain.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildCourse } from '../../src/game/course';
import { HOLE_1 } from '../../src/game/holes/hole1';
import { ellipseDist } from '../../src/game/math';
import { SURFACE_CODES, bakeSteps, bakeSurfaces, gridHeight } from '../../src/render/bake';
import { createTerrain } from '../../src/world/terrain';

const course = buildCourse(HOLE_1),
  sunDir = new THREE.Vector3(0.3, 0.8, -0.5).normalize(),
  bake = bakeSurfaces(course, { sunDir });

describe('the bake grid', () => {
  it('holds the height function and the surface lookup exactly at its samples', () => {
    const g = bake.grid;
    for (let j = 0; j < g.h; j += 37)
      for (let i = 0; i < g.w; i += 29) {
        const x = g.x0 + i * g.res,
          z = g.z0 + j * g.res;
        expect(g.heights[j * g.w + i]).toBe(course.heightAt(x, z));
        expect(SURFACE_CODES[g.surfaces[j * g.w + i]]).toBe(course.surfaceAt(x, z));
      }
    // off the grid it falls back to the height function
    expect(gridHeight(g, course, 3.25, -40.1)).toBe(course.heightAt(3.25, -40.1));
  });

  it('the sliced bake gives the same textures as the bake in one go', () => {
    const steps = bakeSteps(course, { sunDir });
    let r = steps.next(),
      yields = 0;
    while (!r.done) {
      yields++;
      expect(r.value).toBeGreaterThanOrEqual(0);
      expect(r.value).toBeLessThanOrEqual(1);
      r = steps.next();
    }
    expect(yields).toBeGreaterThan(5);
    const bytes = (t: THREE.DataTexture) => {
      const d = t.image.data as Uint8Array;
      return Buffer.from(d.buffer, d.byteOffset, d.byteLength);
    };
    for (const k of ['heightTex', 'maskTex', 'lightTex'] as const) expect(Buffer.compare(bytes(r.value[k]), bytes(bake[k])), k).toBe(0);
  });

  it('the blurred mask is the plain 3x3 box blur of the surface mask', () => {
    const g = bake.grid,
      { w, h } = g,
      raw = new Uint8Array(w * h * 4);
    for (let k = 0; k < w * h; k++) {
      const s = SURFACE_CODES[g.surfaces[k]],
        x = g.x0 + (k % w) * g.res,
        z = g.z0 + Math.floor(k / w) * g.res;
      raw[k * 4] = s === 'fairway' || s === 'tee' ? 255 : 0;
      raw[k * 4 + 1] = s === 'green' ? 255 : 0;
      raw[k * 4 + 2] = s === 'bunker' ? 255 : 0;
      raw[k * 4 + 3] = s !== 'green' && s !== 'bunker' && s !== 'water' && ellipseDist(HOLE_1.green, x, z) < 1.22 ? 255 : 0;
    }
    const blurred = bake.maskTex.image.data as Uint8Array;
    // rows round the green, the bunkers, the pond and the edges of the grid
    for (const j of [0, 1, 200, 291, 300, 310, 320, h - 2, h - 1])
      for (let i = 0; i < w; i++)
        for (let c = 0; c < 4; c++) {
          let sum = 0,
            n = 0;
          for (let dj = -1; dj <= 1; dj++)
            for (let di = -1; di <= 1; di++) {
              const jj = j + dj,
                ii = i + di;
              if (jj < 0 || jj >= h || ii < 0 || ii >= w) continue;
              sum += raw[(jj * w + ii) * 4 + c];
              n++;
            }
          expect(blurred[(j * w + i) * 4 + c]).toBe(Math.trunc(sum / n));
        }
  });
});

describe('the terrain mesh', () => {
  it('has the height function at every vertex and its central-difference normals', () => {
    const mesh = createTerrain(course, bake).children[0] as THREE.Mesh,
      pos = mesh.geometry.attributes.position,
      nor = mesh.geometry.attributes.normal,
      n = new THREE.Vector3(),
      e = 0.5,
      f32 = (v: number) => Math.fround(v);
    expect(pos.count).toBeGreaterThan(100000);
    for (let i = 0; i < pos.count; i += 97) {
      const x = pos.getX(i),
        z = pos.getZ(i);
      expect(pos.getY(i)).toBe(f32(course.heightAt(x, z)));
      n.set(-(course.heightAt(x + e, z) - course.heightAt(x - e, z)), 2 * e, -(course.heightAt(x, z + e) - course.heightAt(x, z - e))).normalize();
      expect([nor.getX(i), nor.getY(i), nor.getZ(i)]).toEqual([f32(n.x), f32(n.y), f32(n.z)]);
    }
  });
});
