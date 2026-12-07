// The surface bake: the height function, the surface mask (blurred) and the soft tree
// shadows, sampled once onto a grid and uploaded as textures the shaders read (terrain
// colour, grass placement, water depth). The full-precision heights and the surfaces are
// kept on the grid too, so the terrain mesh and the minimap reuse them.
import * as THREE from 'three';
import { ellipseDist } from '../game/math';
import type { Course, Surface, Tree } from '../game/types';

export interface Bake {
  heightTex: THREE.DataTexture;
  maskTex: THREE.DataTexture;
  lightTex: THREE.DataTexture;
  min: THREE.Vector2;
  size: THREE.Vector2;
  uvScale: THREE.Vector2;
  uvOffset: THREE.Vector2;
  /** The height samples (full precision) and surfaces (SURFACE_CODES) on the bake grid, so the
   * terrain mesh and minimap read them instead of sampling the course again. */
  grid: BakeGrid;
}

/** The bake's sample grid: column i, row j is (x0 + i res, z0 + j res). */
export interface BakeGrid {
  x0: number;
  z0: number;
  res: number;
  w: number;
  h: number;
  heights: Float64Array;
  surfaces: Uint8Array;
}

/** Surface codes in BakeGrid.surfaces. */
export const SURFACE_CODES: Surface[] = ['tee', 'fairway', 'rough', 'bunker', 'green', 'water', 'ob'];
const CODE_OF = Object.fromEntries(SURFACE_CODES.map((s, i) => [s, i])) as Record<Surface, number>;

/** The grid index of (x, z) when it lies exactly on a sample, else -1. */
export function gridIndex(g: BakeGrid, x: number, z: number): number {
  const fi = (x - g.x0) / g.res,
    fj = (z - g.z0) / g.res,
    i = Math.round(fi),
    j = Math.round(fj);
  if (i !== fi || j !== fj || i < 0 || j < 0 || i >= g.w || j >= g.h) return -1;
  return j * g.w + i;
}

/** The course's height at (x, z): the stored sample when it is one, else the height function. */
export function gridHeight(g: BakeGrid, course: Course, x: number, z: number): number {
  const k = gridIndex(g, x, z);
  return k < 0 ? course.heightAt(x, z) : g.heights[k];
}

/** The surface at (x, z): the stored sample when it is one, else the surface lookup. */
export function gridSurface(g: BakeGrid, course: Course, x: number, z: number): Surface {
  const k = gridIndex(g, x, z);
  return k < 0 ? course.surfaceAt(x, z) : SURFACE_CODES[g.surfaces[k]];
}

export interface BakeOptions {
  res?: number;
  sunDir?: THREE.Vector3 | null;
}

/** The bake, all at once. */
export function bakeSurfaces(course: Course, opts: BakeOptions = {}): Bake {
  const steps = bakeSteps(course, opts);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/**
 * The bake as a generator: it yields (with the fraction done) between blocks of rows, so a
 * caller can spread it over frames and show progress. The result is the same as bakeSurfaces.
 */
export function* bakeSteps(course: Course, { res = 0.5, sunDir = null }: BakeOptions = {}, rowsPerStep = 48): Generator<number, Bake> {
  const b = course.hole.bounds,
    x0 = b.minX - 95,
    x1 = b.maxX + 95,
    z0 = b.minZ - 95,
    z1 = b.maxZ + 65,
    w = Math.ceil((x1 - x0) / res) + 1,
    h = Math.ceil((z1 - z0) / res) + 1,
    heights = new Uint16Array(w * h),
    fullHeights = new Float64Array(w * h),
    surfaces = new Uint8Array(w * h),
    mask = new Uint8Array(w * h * 4),
    green = course.hole.green;
  for (let j = 0; j < h; j++) {
    const z = z0 + j * res;
    for (let i = 0; i < w; i++) {
      const x = x0 + i * res,
        k = j * w + i,
        y = course.heightAt(x, z);
      fullHeights[k] = y;
      heights[k] = THREE.DataUtils.toHalfFloat(y);
      const s = course.surfaceAt(x, z),
        m = k * 4;
      surfaces[k] = CODE_OF[s];
      // r fairway/tee, g green, b bunker, a fringe (a ring round the green)
      mask[m] = s === 'fairway' || s === 'tee' ? 255 : 0;
      mask[m + 1] = s === 'green' ? 255 : 0;
      mask[m + 2] = s === 'bunker' ? 255 : 0;
      const g = ellipseDist(green, x, z);
      mask[m + 3] = s !== 'green' && s !== 'bunker' && s !== 'water' && g < 1.22 ? 255 : 0;
    }
    if (j % rowsPerStep === rowsPerStep - 1) yield (0.85 * (j + 1)) / h;
  }
  // 3x3 box blur, so surface edges blend: done as a row pass then a column pass, which sums
  // the same nine values and divides by the same count as the direct 3x3 loop
  const rowSum = new Uint16Array(mask.length),
    rowN = new Uint8Array(w);
  for (let i = 0; i < w; i++) rowN[i] = (i > 0 ? 1 : 0) + 1 + (i < w - 1 ? 1 : 0);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++)
      for (let c = 0; c < 4; c++) {
        const k = (j * w + i) * 4 + c;
        rowSum[k] = mask[k] + (i > 0 ? mask[k - 4] : 0) + (i < w - 1 ? mask[k + 4] : 0);
      }
  yield 0.9;
  const blurred = new Uint8Array(mask.length),
    stride = w * 4;
  for (let j = 0; j < h; j++) {
    const nj = (j > 0 ? 1 : 0) + 1 + (j < h - 1 ? 1 : 0);
    for (let i = 0; i < w; i++) {
      const n = nj * rowN[i];
      for (let c = 0; c < 4; c++) {
        const k = (j * w + i) * 4 + c;
        blurred[k] = (rowSum[k] + (j > 0 ? rowSum[k - stride] : 0) + (j < h - 1 ? rowSum[k + stride] : 0)) / n;
      }
    }
  }
  yield 0.95;
  const light = new Float32Array(w * h).fill(1);
  if (sunDir) {
    const sun = sunDir.clone().normalize(),
      flat = Math.hypot(sun.x, sun.z) || 1,
      sx = sun.x / flat,
      sz = sun.z / flat,
      stretch = 1 / Math.max(0.2, sun.y),
      shade = (cx: number, cz: number, r: number, f: (dx: number, dz: number) => number): void => {
        const i0 = Math.max(0, Math.floor((cx - r - x0) / res)),
          i1 = Math.min(w - 1, Math.ceil((cx + r - x0) / res)),
          j0 = Math.max(0, Math.floor((cz - r - z0) / res)),
          j1 = Math.min(h - 1, Math.ceil((cz + r - z0) / res));
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++) {
            const k = j * w + i;
            light[k] *= f(x0 + i * res - cx, z0 + j * res - cz);
          }
      };
    for (const t of course.trees as Tree[]) {
      // canopy shadow: an ellipse stretched away from the sun
      const lift = ((t.canopy.y - t.y) * flat) / Math.max(0.2, sun.y),
        cx = t.x - sx * lift,
        cz = t.z - sz * lift,
        r = t.canopy.radius;
      shade(cx, cz, r * stretch + 1, (dx, dz) => {
        const u = (dx * sx + dz * sz) / stretch,
          v = -dx * sz + dz * sx,
          d = Math.hypot(u, v) / r;
        return 1 - 0.45 * (1 - THREE.MathUtils.smoothstep(d, 0.65, 1.1));
      });
      // trunk shadow: a strip from the foot away from the sun
      const len = (t.trunkHeight * flat) / Math.max(0.2, sun.y);
      shade(t.x - sx * len * 0.5, t.z - sz * len * 0.5, len * 0.5 + 1, (dx, dz) => {
        const along = -(dx * sx + dz * sz) + len * 0.5,
          across = Math.abs(-dx * sz + dz * sx);
        return along < 0 || along > len
          ? 1
          : 1 - 0.35 * (1 - THREE.MathUtils.smoothstep(across, t.trunkRadius * 0.6, t.trunkRadius * 1.6));
      });
      // contact shade under the tree
      shade(t.x, t.z, r * 1.3, (dx, dz) => 1 - 0.22 * (1 - THREE.MathUtils.smoothstep(Math.hypot(dx, dz) / r, 0.2, 1.25)));
    }
  }
  const lightBytes = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) lightBytes[k] = Math.round(light[k] * 255);
  const heightTex = new THREE.DataTexture(heights, w, h, THREE.RedFormat, THREE.HalfFloatType),
    maskTex = new THREE.DataTexture(blurred, w, h, THREE.RGBAFormat, THREE.UnsignedByteType),
    lightTex = new THREE.DataTexture(lightBytes, w, h, THREE.RedFormat, THREE.UnsignedByteType);
  for (const t of [heightTex, maskTex, lightTex]) {
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false;
    t.needsUpdate = true;
  }
  const uvScale = new THREE.Vector2(1 / (w * res), 1 / (h * res)),
    uvOffset = new THREE.Vector2(0.5 / w, 0.5 / h);
  return {
    heightTex,
    maskTex,
    lightTex,
    min: new THREE.Vector2(x0, z0),
    size: new THREE.Vector2(x1 - x0, z1 - z0),
    uvScale,
    uvOffset,
    grid: { x0, z0, res, w, h, heights: fullHeights, surfaces },
  };
}

/** GLSL: sample the bake by world xz. */
export const BAKE_GLSL = `
uniform sampler2D uHeightTex;
uniform sampler2D uMaskTex;
uniform sampler2D uLightTex;
uniform vec2 uBakeMin;
uniform vec2 uBakeUvScale;
uniform vec2 uBakeUvOffset;
vec2 bakeUv(vec2 xz) { return (xz - uBakeMin) * uBakeUvScale + uBakeUvOffset; }
float bakeHeight(vec2 xz) { return texture2D(uHeightTex, bakeUv(xz)).r; }
vec4 bakeMask(vec2 xz) { return texture2D(uMaskTex, bakeUv(xz)); }
float bakeLight(vec2 xz) { return texture2D(uLightTex, bakeUv(xz)).r; }
`;

/** The uniforms BAKE_GLSL reads. */
export function bakeUniforms(bake: Bake) {
  return {
    uHeightTex: { value: bake.heightTex },
    uMaskTex: { value: bake.maskTex },
    uLightTex: { value: bake.lightTex },
    uBakeMin: { value: bake.min },
    uBakeUvScale: { value: bake.uvScale },
    uBakeUvOffset: { value: bake.uvOffset },
  };
}
