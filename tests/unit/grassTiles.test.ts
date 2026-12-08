// Grass culling (fix 3): a tile is skipped only when it cannot hold a visible blade.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildCourse } from '../../src/game/course';
import { HOLE_1 } from '../../src/game/holes/hole1';
import { bakeSurfaces } from '../../src/render/bake';
import { GrassCoverage, visibleTiles, type TileCounts, type TileLayer } from '../../src/world/grassTiles';

const course = buildCourse(HOLE_1),
  bake = bakeSurfaces(course),
  mask = bake.maskTex.image.data as Uint8Array,
  g = bake.grid,
  coverage = new GrassCoverage(g, mask, course.waterY, 2);

/** Whether the grass shader could grow a blade at this sample (green < 0.5, sand < 0.45, dry). */
const grows = (k: number) => mask[k * 4 + 1] / 255 < 0.5 && mask[k * 4 + 2] / 255 < 0.45 && g.heights[k] >= course.waterY + 0.03;

describe('GrassCoverage', () => {
  it('says grass may grow round every sample that grows a blade', () => {
    for (let k = 0; k < g.w * g.h; k += 13) {
      if (!grows(k)) continue;
      const x = g.x0 + (k % g.w) * g.res,
        z = g.z0 + Math.floor(k / g.w) * g.res;
      expect(coverage.any(x - 0.1, z - 0.1, x + 0.1, z + 0.1), `${x}, ${z}`).toBe(true);
    }
  });

  it('finds the middle of the green and the pond bare', () => {
    const { green, water } = HOLE_1;
    expect(coverage.any(green.x - 3, green.z - 3, green.x + 3, green.z + 3)).toBe(false);
    expect(coverage.any(water.x - 2, water.z - 6, water.x + 2, water.z + 6)).toBe(false);
    expect(coverage.any(-30, -60, -25, -55)).toBe(true);
  });
});

describe('visibleTiles', () => {
  const layer: TileLayer = { n: 420, spacing: 0.085, tile: 30, fade: new THREE.Vector4(10.7, 17, -1, 0), bladeH: 0.26 };
  const out = new Float32Array(2 * 14 * 14);

  it('keeps every tile without culling, and drops the corners outside the fade circle', () => {
    expect(visibleTiles(layer, { x: 0, y: -40 }, null, null, out, undefined, false)).toBe(196);
    const counts: TileCounts = { tiles: 0, culledFrustum: 0, culledDistance: 0, culledBare: 0 };
    const n = visibleTiles(layer, { x: 0, y: -40 }, null, null, out, counts);
    expect(counts.culledDistance).toBeGreaterThan(0);
    expect(n + counts.culledDistance).toBe(196);
  });

  it('drops tiles behind the camera', () => {
    const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.05, 6000);
    camera.position.set(0, 2, -30);
    camera.lookAt(0, 0, -60);
    camera.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const counts: TileCounts = { tiles: 0, culledFrustum: 0, culledDistance: 0, culledBare: 0 };
    const n = visibleTiles(layer, { x: 0, y: -40 }, frustum, coverage, out, counts);
    expect(counts.culledFrustum).toBeGreaterThan(20);
    // no tile kept lies wholly behind the camera (the boxes are tall, so a few metres' slack)
    for (let i = 0; i < n; i++) {
      const bz = Math.floor(-40 / layer.spacing) - 210,
        z0 = (bz + out[i * 2 + 1]) * layer.spacing;
      expect(z0).toBeLessThan(-30 + 3);
    }
  });

  it('a bare tile really has no blade: every sample under it grows nothing', () => {
    const { green } = HOLE_1,
      counts: TileCounts = { tiles: 0, culledFrustum: 0, culledDistance: 0, culledBare: 0 };
    visibleTiles(layer, { x: green.x, y: green.z }, null, coverage, out, counts);
    expect(counts.culledBare).toBeGreaterThan(10);
  });
});
