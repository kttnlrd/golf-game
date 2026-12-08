// Instanced grass: a patch of blades round the camera's look point, placed on the GPU from
// the bake (height by surface, none on green, sand or water), bending in gusts and pressed
// flat round the ball and the golfer's feet.
import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Course, XZ } from '../game/types';
import { BAKE_GLSL, bakeUniforms, type Bake } from '../render/bake';
import { CLOUD_LIGHT_GLSL, NOISE_GLSL } from '../render/glsl';
import { GrassCoverage, visibleTiles, type TileLayer } from './grassTiles';
import { currentQuality } from '../render/quality';
import { groundFor } from '../game/style';
import { waterBox } from '../game/course';

/** The grass quality: ?grass=off|min|low|high, else the quality tier's (render/quality.ts). */
export function grassQuality(): string {
  return new URLSearchParams(location.search).get(`grass`) || currentQuality().grass;
}

/** The blade layers for a grass quality (none for `off`). */
function grassLayers(quality: string): GrassLayer[] {
  if (quality === `off`) return [];
  return quality === `min` ? CONFIG.grass.min : quality === `low` ? CONFIG.grass.low : CONFIG.grass.high;
}

/** How many press points (ball, feet) the shader takes. */
const PRESS_SLOTS = CONFIG.grass.pressSlots;

/** One blade: a tapering strip of three quads and a tip, instanced. */
function bladeGeometry(): THREE.InstancedBufferGeometry {
  const rows = [0, 0.35, 0.7],
    pos: number[] = [];
  for (const y of rows) {
    const w = 0.5 * (1 - y * 0.75);
    pos.push(-w, y, 0, w, y, 0);
  }
  pos.push(0, 1, 0);
  const index = [0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6],
    geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute(`position`, new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  return geo;
}

const BLADE_GLSL = `
// the blade's cell: its tile (from the list of visible tiles) and its place in the tile
float id = float(gl_InstanceID);
float perTile = uTileK * uTileK;
float ti = floor(id / perTile);
float local = id - ti * perTile;
vec4 pair = uTiles[int(ti * 0.5)];
vec2 tileAt = mod(ti, 2.0) < 0.5 ? pair.xy : pair.zw;
float ix = tileAt.x + mod(local, uTileK), iz = tileAt.y + floor(local / uTileK);
vec2 cell = floor(uCenter / uSpacing) - floor(uGridN * 0.5) + vec2(ix, iz);
float h1 = hash12(cell), h2 = hash12(cell + 19.19), h3 = hash12(cell + 47.3), h4 = hash12(cell + 71.7);
vec2 xz = (cell + vec2(h1, h2)) * uSpacing;
vec4 m = bakeMask(xz);
float ground = bakeHeight(xz);

// blade height by surface (rough tall, fringe medium, fairway short, none on green/sand/water)
float hs = 1.0;
hs = mix(hs, 0.28, smoothstep(0.2, 0.8, m.a));
hs = mix(hs, 0.075, smoothstep(0.25, 0.75, m.r));
hs *= 1.0 - smoothstep(0.15, 0.5, m.g);
hs *= 1.0 - smoothstep(0.1, 0.45, m.b);
hs *= max(step(uWaterY + 0.03, ground), 1.0 - step(uWaterBox.x, xz.x) * step(xz.x, uWaterBox.z) * step(uWaterBox.y, xz.y) * step(xz.y, uWaterBox.w));
float clump = vnoise(xz * 0.45);
hs *= (0.7 + 0.45 * h3) * mix(0.8 + 0.4 * clump, 1.0, smoothstep(0.25, 0.75, m.r));
// fade with distance from the patch centre (and fade-in for the outer layer)
float d = length(xz - uCenter);
hs *= 1.0 - smoothstep(uFade.x, uFade.y, d);
hs *= smoothstep(uFade.z, uFade.w, d);
float H = uBladeH * hs;
// no blade here (green, sand, water, faded out, or past the edge of a part tile): put it
// outside the view and skip the rest
if (H < 1e-4 || ix >= uGridN || iz >= uGridN) {
  gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  return;
}
float W = uBladeW * (0.7 + 0.6 * h4);

// wind: gust waves travelling downwind + per-blade flutter
vec2 wdir = uWindDir;
float along = dot(xz, wdir), across = dot(xz, vec2(-wdir.y, wdir.x));
float gust = 0.5 + 0.5 * sin(along * 0.16 - uTime * (1.0 + uWindStr * 1.6) + sin(across * 0.045) * 2.2);
gust *= 0.55 + 0.45 * vnoise(vec2(along * 0.03 - uTime * 0.5, across * 0.03));
float flutter = sin(uTime * (4.5 + h1 * 4.0) + h2 * 6.2831) * 0.1 * (0.35 + uWindStr);
vec2 bend = wdir * (uWindStr * (0.12 + 0.95 * gust) + flutter);
float leanA = h4 * 6.2831;
bend += vec2(cos(leanA), sin(leanA)) * (0.15 + 0.25 * h1);
// ball / golfer press points: push blades outward and flatten
for (int k = 0; k < ${PRESS_SLOTS}; k++) {
  if (k >= uPressN) break;
  vec4 pr = uPress[k];
  if (pr.w <= 0.0) continue;
  vec2 dv = xz - pr.xy;
  float dd = length(dv);
  if (dd < pr.z) bend += (dv / max(dd, 1e-3)) * pr.w * pow(1.0 - dd / pr.z, 1.2) * 1.8;
}
float amt = min(length(bend), 1.45);
vec2 bdir = length(bend) > 1e-4 ? normalize(bend) : vec2(1.0, 0.0);

float yaw = h3 * 6.2831;
vec2 side = vec2(cos(yaw), sin(yaw));
float t = position.y;
vec3 p = vec3(xz.x, ground - 0.015, xz.y);
p.xz += side * position.x * W;
p.y += H * t * mix(1.0, cos(amt), t * 0.85);
p.xz += bdir * H * t * t * sin(amt);
transformed = p;

// colour: dark root -> light tip, tinted per blade and by surface
vec3 tipRough = mix(uTip0, uTip1, smoothstep(0.65, 0.85, vnoise(xz * 0.12 + 5.0)) * 0.7);
vec3 tipFair = uTipFair;
vec3 tip = mix(tipRough, tipFair, smoothstep(0.25, 0.75, max(m.r, m.a)));
tip *= 0.93 + 0.14 * h2;
vec3 root = tip * 0.7;
vGrassCol = mix(root, tip, smoothstep(0.0, 1.0, t)) * bakeLight(xz) * cloudLight(xz);
`;

interface GrassLayer {
  n: number;
  spacing: number;
  bladeH: number;
  bladeW: number;
}

interface Press extends XZ {
  r: number;
  s: number;
  born: number;
  life: number;
}

export interface GrassStats {
  /** Blades in the full squares (every layer). */
  blades: number;
  /** Blades drawn last frame, and their triangles (5 a blade). */
  drawn: number;
  triangles: number;
  tiles: number;
  tilesDrawn: number;
}

/** Triangles in one blade. */
const BLADE_TRIS = 5;

export interface Grass {
  group: THREE.Group;
  blades: number;
  /** What the last update drew. */
  stats: GrassStats;
  press(x: number, z: number, radius: number, strength: number, life?: number): void;
  clearPermanent(): void;
  update(t: number, wind: XZ, camera: THREE.Camera): void;
}

export function createGrass(
  course: Course,
  bake: Bake,
  _renderer: THREE.WebGLRenderer | null,
  quality = grassQuality(),
  /** Tile culling on (off draws every tile: ?grasscull=off, to compare the look). */
  culling = typeof location === `undefined` || new URLSearchParams(location.search).get(`grasscull`) !== `off`,
): Grass {
  const coverage = new GrassCoverage(bake.grid, bake.maskTex.image.data as Uint8Array, course.waterY, CONFIG.grass.coverageCell, waterBox(course.hole)),
    layers: GrassLayer[] = grassLayers(quality),
    shared = {
      ...bakeUniforms(bake),
      uTime: { value: 0 },
      uWindDir: { value: new THREE.Vector2(0, -1) },
      uWindStr: { value: 0.3 },
      uWaterY: { value: course.waterY },
      uWaterBox: { value: new THREE.Vector4(...waterBox(course.hole)) },
      uCenter: { value: new THREE.Vector2() },
      uPress: { value: Array.from({ length: PRESS_SLOTS }, () => new THREE.Vector4()) },
      uPressN: { value: 0 },
      // the blades' colours by the hole's style (the meadow's: the numbers they always had)
      uTip0: { value: new THREE.Vector3(...groundFor(course.hole.style).grassTip0) },
      uTip1: { value: new THREE.Vector3(...groundFor(course.hole.style).grassTip1) },
      uTipFair: { value: new THREE.Vector3(...groundFor(course.hole.style).grassFair) },
    },
    group = new THREE.Group(),
    drawn: { layer: TileLayer; geo: THREE.InstancedBufferGeometry; tiles: Float32Array; uTiles: THREE.Vector4[] }[] = [];
  layers.map((layer, i) => {
    const reach = (layer.n * layer.spacing) / 2,
      innerReach = (layers[0].n * layers[0].spacing) / 2;
    if (!layer) return null;
    // the inner layer fades out at its edge; the outer one fades in where the inner ends
    const fade =
        i === 0
          ? new THREE.Vector4(reach * 0.6, reach * 0.95, -1, 0)
          : new THREE.Vector4(reach * 0.6, reach * 0.95, innerReach * 0.5, innerReach * 0.85),
      tileK = Math.ceil(layer.n / CONFIG.grass.tilesPerSide),
      tilesPerSide = Math.ceil(layer.n / tileK),
      maxTiles = tilesPerSide * tilesPerSide,
      uTiles = Array.from({ length: Math.ceil(maxTiles / 2) }, () => new THREE.Vector4()),
      uniforms = {
        ...shared,
        uTiles: { value: uTiles },
        uTileK: { value: tileK },
        uGridN: { value: layer.n },
        uSpacing: { value: layer.spacing },
        uBladeH: { value: layer.bladeH },
        uBladeW: { value: layer.bladeW },
        uFade: { value: fade },
      },
      material = new THREE.MeshLambertMaterial({ side: 2 });
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      const head = `
        uniform vec4 uWaterBox;
        uniform float uTime, uWindStr, uWaterY, uGridN, uSpacing, uBladeH, uBladeW, uTileK;
        uniform vec2 uWindDir, uCenter;
        uniform vec3 uTip0, uTip1, uTipFair;
        uniform vec4 uFade;
        uniform vec4 uTiles[${Math.ceil(maxTiles / 2)}];
        uniform vec4 uPress[${PRESS_SLOTS}];
        uniform int uPressN;
        varying vec3 vGrassCol;
        ${BAKE_GLSL}
        ${NOISE_GLSL}
        ${CLOUD_LIGHT_GLSL}`;
      shader.vertexShader = shader.vertexShader
        .replace(`#include <common>`, `#include <common>\n${head}`)
        .replace(`#include <beginnormal_vertex>`, `vec3 objectNormal = vec3(0.0, 1.0, 0.0);`)
        .replace(`#include <begin_vertex>`, `vec3 transformed;\n${BLADE_GLSL}`);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          `#include <common>`,
          `#include <common>
varying vec3 vGrassCol;`,
        )
        .replace(`#include <color_fragment>`, `diffuseColor.rgb = vGrassCol;`);
    };
    material.customProgramCacheKey = () => `grass${i}`;
    const geo = bladeGeometry();
    geo.instanceCount = 0;
    drawn.push({ layer: { n: layer.n, spacing: layer.spacing, tile: tileK, fade, bladeH: layer.bladeH }, geo, tiles: new Float32Array(maxTiles * 2), uTiles });
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = false;
    group.add(mesh);
    return mesh;
  });
  let presses: Press[] = [];
  const look = new THREE.Vector3(),
    frustum = new THREE.Frustum(),
    viewProj = new THREE.Matrix4(),
    blades = layers.reduce((sum, l) => sum + l.n * l.n, 0),
    stats: GrassStats = { blades, drawn: 0, triangles: 0, tiles: 0, tilesDrawn: 0 };
  return {
    group,
    blades,
    stats,
    /** A press point; life Infinity stays until cleared (feet, ball at rest). */
    press(x, z, r, s, life = 1.2) {
      presses.push({ x, z, r, s, born: shared.uTime.value, life });
      if (presses.length > PRESS_SLOTS) presses.splice(presses.findIndex(p => p.life !== Infinity) >>> 0, 1);
    },
    clearPermanent() {
      presses = presses.filter(p => p.life !== Infinity);
    },
    update(t, wind, camera) {
      shared.uTime.value = t;
      const speed = Math.hypot(wind.x, wind.z);
      if (speed > 0.01) shared.uWindDir.value.set(wind.x / speed, wind.z / speed);
      shared.uWindStr.value = Math.min(1.3, 0.12 + speed / 7);
      camera.getWorldDirection(look);
      const flat = Math.hypot(look.x, look.z) || 1;
      shared.uCenter.value.set(
        camera.position.x + (look.x / flat) * CONFIG.grass.centreAhead,
        camera.position.z + (look.z / flat) * CONFIG.grass.centreAhead,
      );
      // the tiles in view, over grass, inside the fade circle
      camera.updateMatrixWorld();
      viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(viewProj);
      stats.drawn = stats.tilesDrawn = stats.tiles = 0;
      for (const d of drawn) {
        const n = culling ? visibleTiles(d.layer, shared.uCenter.value, frustum, coverage, d.tiles) : visibleTiles(d.layer, shared.uCenter.value, null, null, d.tiles, undefined, false);
        for (let k = 0; k < n; k += 2) d.uTiles[k >> 1].set(d.tiles[k * 2], d.tiles[k * 2 + 1], d.tiles[k * 2 + 2] || 0, d.tiles[k * 2 + 3] || 0);
        d.geo.instanceCount = n * d.layer.tile * d.layer.tile;
        stats.drawn += d.geo.instanceCount;
        stats.tilesDrawn += n;
        stats.tiles += d.tiles.length / 2;
      }
      stats.triangles = stats.drawn * BLADE_TRIS;
      presses = presses.filter(p => t - p.born < p.life * 4);
      const slots = shared.uPress.value;
      shared.uPressN.value = Math.min(PRESS_SLOTS, presses.length);
      for (let k = 0; k < PRESS_SLOTS; k++) {
        const p = presses[k];
        if (!p) {
          slots[k].set(0, 0, 0, 0);
          continue;
        }
        const age = t - p.born,
          s = p.life === Infinity ? p.s : p.s * Math.exp(-age / p.life) * (1 + 0.25 * Math.cos(age * 9) * Math.exp(-age * 2));
        slots[k].set(p.x, p.z, p.r, s);
      }
    },
  };
}
