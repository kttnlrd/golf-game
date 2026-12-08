// Which parts of the grass to draw. Each grass layer is a square grid of blades round the
// camera's look point; it is cut into tiles, and a tile is drawn only when it is in view
// (frustum), inside the layer's fade circle (the square's corners are faded out to nothing),
// outside the hole the outer layer leaves for the inner one, and over ground that grows grass
// (not green, sand or water). The visible tiles go to the shader as a list, one draw per layer.
// Uses three.js maths only, so it runs in Node too.
import * as THREE from 'three';
import type { BakeGrid } from '../render/bake';

/** Where grass grows, on a coarse grid, with a summed-area table for any-in-rectangle queries. */
export class GrassCoverage {
  readonly x0: number;
  readonly z0: number;
  readonly cell: number;
  readonly w: number;
  readonly h: number;
  /** Summed-area table of grass cells, (w + 1) x (h + 1). */
  private sat: Uint32Array;
  readonly minY: number;
  readonly maxY: number;

  /**
   * grid: the bake's samples; mask: the blurred surface mask (RGBA bytes, the grass shader's
   * input); waterY: no blade grows under it. A coarse cell has grass when any
   * sample in it or next to it could grow a blade (green under half, sand under 0.45).
   */
  constructor(grid: BakeGrid, mask: Uint8Array, waterY: number, cell = 2, box: readonly number[] = [-Infinity, -Infinity, Infinity, Infinity]) {
    const per = Math.max(1, Math.round(cell / grid.res));
    this.cell = per * grid.res;
    this.x0 = grid.x0;
    this.z0 = grid.z0;
    this.w = Math.ceil(grid.w / per);
    this.h = Math.ceil(grid.h / per);
    const has = new Uint8Array(this.w * this.h);
    let minY = Infinity,
      maxY = -Infinity;
    for (let j = 0; j < grid.h; j++)
      for (let i = 0; i < grid.w; i++) {
        const k = j * grid.w + i,
          y = grid.heights[k];
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        const x = grid.x0 + i * grid.res,
          z = grid.z0 + j * grid.res,
          wet = y < waterY && x >= box[0] && x <= box[2] && z >= box[1] && z <= box[3];
        if (mask[k * 4 + 1] >= 128 || mask[k * 4 + 2] >= 115 || wet) continue;
        // this sample can grow a blade: mark its cell and the neighbours (texture filtering
        // and the blade's own jitter reach a little past the sample)
        const ci = Math.floor(i / per),
          cj = Math.floor(j / per);
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const ii = ci + di,
              jj = cj + dj;
            if (ii >= 0 && jj >= 0 && ii < this.w && jj < this.h) has[jj * this.w + ii] = 1;
          }
      }
    this.minY = minY;
    this.maxY = maxY;
    const W = this.w + 1;
    this.sat = new Uint32Array(W * (this.h + 1));
    for (let j = 0; j < this.h; j++)
      for (let i = 0; i < this.w; i++)
        this.sat[(j + 1) * W + i + 1] = has[j * this.w + i] + this.sat[j * W + i + 1] + this.sat[(j + 1) * W + i] - this.sat[j * W + i];
  }

  /** Whether any grass may grow in the world rectangle [x0, x1] x [z0, z1]. */
  any(x0: number, z0: number, x1: number, z1: number): boolean {
    const W = this.w + 1,
      i0 = Math.max(0, Math.floor((x0 - this.x0) / this.cell)),
      j0 = Math.max(0, Math.floor((z0 - this.z0) / this.cell)),
      i1 = Math.min(this.w - 1, Math.floor((x1 - this.x0) / this.cell)),
      j1 = Math.min(this.h - 1, Math.floor((z1 - this.z0) / this.cell));
    // outside the bake: the shader reads the bake's clamped edge, which is rough: grass
    if (x0 < this.x0 || z0 < this.z0 || x1 > this.x0 + this.w * this.cell || z1 > this.z0 + this.h * this.cell) return true;
    if (i1 < i0 || j1 < j0) return false;
    const s = this.sat;
    return s[(j1 + 1) * W + i1 + 1] - s[j0 * W + i1 + 1] - s[(j1 + 1) * W + i0] + s[j0 * W + i0] > 0;
  }
}

export interface TileLayer {
  /** Blades per side of the layer's square. */
  n: number;
  spacing: number;
  /** Blades per side of a tile. */
  tile: number;
  /** Fade: blades shrink to nothing from x to y metres from the centre; the outer layer
   * grows in from z to w (z < 0: no fade-in). */
  fade: THREE.Vector4;
  /** The tallest blade, for the tiles' boxes. */
  bladeH: number;
}

export interface TileCounts {
  tiles: number;
  culledFrustum: number;
  culledDistance: number;
  culledBare: number;
}

const box = new THREE.Box3();

/**
 * Fills `out` with the visible tiles' cell offsets (x, z pairs, in blades from the square's
 * corner) and returns how many. centre: the layer's centre (the shader's uCenter).
 */
export function visibleTiles(
  layer: TileLayer,
  centre: { x: number; y: number },
  frustum: THREE.Frustum | null,
  coverage: GrassCoverage | null,
  out: Float32Array,
  counts?: TileCounts,
  /** Cull tiles outside the fade circle (false: keep every tile). */
  byDistance = true,
): number {
  const { n, spacing, tile, fade } = layer,
    per = Math.ceil(n / tile),
    // the square's first cell, as the shader works it out (floor(centre / spacing) - floor(n / 2))
    bx = Math.floor(centre.x / spacing) - Math.floor(n * 0.5),
    bz = Math.floor(centre.y / spacing) - Math.floor(n * 0.5),
    outer = fade.y + spacing,
    inner = fade.z > 0 ? fade.z - spacing : -1,
    lift = layer.bladeH * 1.5;
  let count = 0;
  for (let tz = 0; tz < per; tz++)
    for (let tx = 0; tx < per; tx++) {
      if (counts) counts.tiles++;
      const x0 = (bx + tx * tile) * spacing,
        z0 = (bz + tz * tile) * spacing,
        x1 = x0 + (Math.min(tile, n - tx * tile) + 1) * spacing,
        z1 = z0 + (Math.min(tile, n - tz * tile) + 1) * spacing,
        // nearest and farthest points of the tile from the centre
        nx = Math.max(x0 - centre.x, 0, centre.x - x1),
        nz = Math.max(z0 - centre.y, 0, centre.y - z1),
        fx = Math.max(Math.abs(x0 - centre.x), Math.abs(x1 - centre.x)),
        fz = Math.max(Math.abs(z0 - centre.y), Math.abs(z1 - centre.y));
      if (byDistance && (Math.hypot(nx, nz) > outer || Math.hypot(fx, fz) < inner)) {
        if (counts) counts.culledDistance++;
        continue;
      }
      if (coverage && !coverage.any(x0, z0, x1, z1)) {
        if (counts) counts.culledBare++;
        continue;
      }
      if (frustum) {
        box.min.set(x0 - 0.5, (coverage ? coverage.minY : -100) - 0.1, z0 - 0.5);
        box.max.set(x1 + 0.5, (coverage ? coverage.maxY : 100) + lift, z1 + 0.5);
        if (!frustum.intersectsBox(box)) {
          if (counts) counts.culledFrustum++;
          continue;
        }
      }
      out[count * 2] = tx * tile;
      out[count * 2 + 1] = tz * tile;
      count++;
    }
  return count;
}
