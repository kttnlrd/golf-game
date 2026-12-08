// Quality tiers: Low, Medium, High, and Auto (the default). A tier sets the pixel ratio cap,
// the grass layers, the sun's shadow (on/off, map size), how near a tree must be to be drawn
// as a mesh rather than a billboard, and the terrain and water shaders' detail. The values are
// in data/config.json under `quality.tiers`.
//
// Auto starts from device hints (the WebGL renderer string, deviceMemory, hardwareConcurrency,
// a touch screen), then a short benchmark (frame times over the title's orbit once the world is
// loaded) moves it a tier down or up, and in play it steps down when frames stay slow even at
// the lowest resolution scale. Within any tier the resolution adapts (the old adaptive pixel
// ratio, folded in here): the scale drops when frames are slow, rises when they are fast.
//
// A choice made in the settings menu is kept in localStorage; ?quality=low|medium|high|auto
// overrides it for one visit (checks and the perf check) without keeping it.
//
// The world's builders read currentQuality() when they build (grass, trees, terrain, water).
// Pixel ratio, shadows, tree distance and shader detail change live; the grass is rebuilt.
import * as THREE from 'three';
import { CONFIG } from '../config';

export type Tier = 'low' | 'medium' | 'high';
export type QualityChoice = Tier | 'auto';
export const TIERS: readonly Tier[] = [`low`, `medium`, `high`];
export const CHOICES: readonly QualityChoice[] = [`auto`, ...TIERS];

const Q = CONFIG.quality;
const R = CONFIG.render;

/** What a tier sets. */
export interface TierSettings {
  maxPixelRatio: number;
  /** Grass layers: `min`, `low` or `high` (data/config.json grass.*), or `off`. */
  grass: string;
  shadows: boolean;
  shadowMapSize: number;
  /** Trees nearer the camera than this (m) are meshes; further ones billboards. */
  treeNearDistance: number;
  /** 0 to 2: the terrain shader's noise layers (2 is the full look). */
  terrainDetail: number;
  /** 0 or 1: the water's wave normals and foam noise (1 is the full look). */
  waterDetail: number;
  /** The realistic golfer's mesh: 0 the full one (LOD0), 1 the light one (LOD1). */
  golferLod: number;
}

export function tierSettings(tier: Tier): TierSettings {
  return { ...(Q.tiers as Record<Tier, TierSettings>)[tier] };
}

export function parseChoice(v: unknown): QualityChoice | null {
  return CHOICES.includes(v as QualityChoice) ? (v as QualityChoice) : null;
}

const step = (t: Tier, by: number): Tier => TIERS[Math.max(0, Math.min(TIERS.length - 1, TIERS.indexOf(t) + by))];

// ---- The settings the world reads -----------------------------------------------------------
let current: TierSettings = tierSettings(`high`);

/** The settings in force (High, today's look, until a controller sets otherwise). */
export function currentQuality(): TierSettings {
  return current;
}

// ---- Auto: device hints and the benchmark -----------------------------------------------------
export interface DeviceHints {
  /** The WebGL renderer string (unmasked where the browser gives it). */
  renderer?: string;
  /** navigator.deviceMemory, GB (Chromium only). */
  deviceMemory?: number;
  /** navigator.hardwareConcurrency. */
  cores?: number;
  /** A coarse pointer (a phone or tablet). */
  touch?: boolean;
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|microsoft basic render/i;
// older or low-power mobile GPUs and integrated chips that struggle with the full look
const WEAK_GPU = /mali-[g]?[1-5]\d\b|mali-4|adreno[^\d]*[2-5]\d\d\b|powervr|sgx|intel.*(hd graphics [2-5]\d{2,3}\b|gma)/i;

/** The tier the hints suggest, and the highest Auto may reach on this device. */
export function hintTier(h: DeviceHints): { start: Tier; ceiling: Tier } {
  let start: Tier = `high`,
    ceiling: Tier = `high`;
  const cap = (t: Tier) => {
    if (TIERS.indexOf(t) < TIERS.indexOf(start)) start = t;
  };
  if (h.renderer && SOFTWARE.test(h.renderer)) {
    // no GPU at all: everything is drawn on the CPU
    return { start: `low`, ceiling: `low` };
  }
  if (h.renderer && WEAK_GPU.test(h.renderer)) cap(`medium`);
  if (h.deviceMemory !== undefined) {
    if (h.deviceMemory <= Q.lowMemoryGb) cap(`low`);
    else if (h.deviceMemory <= Q.midMemoryGb) cap(`medium`);
  }
  if (h.cores !== undefined) {
    if (h.cores <= Q.lowCores) cap(`low`);
    else if (h.cores <= Q.midCores) cap(`medium`);
  }
  if (h.touch) {
    cap(`medium`);
    ceiling = `medium`;
  }
  return { start, ceiling };
}

/** After the benchmark: a tier down when the median frame is slow, up (to the ceiling) when
 * it is fast. */
export function benchTier(start: Tier, ceiling: Tier, medianMs: number): Tier {
  if (medianMs > Q.benchSlowMs) return step(start, medianMs > Q.benchSlowMs * 2 ? -2 : -1);
  if (medianMs < Q.benchFastMs && TIERS.indexOf(start) < TIERS.indexOf(ceiling)) return step(start, 1);
  return start;
}

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b),
    m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ---- The controller ---------------------------------------------------------------------------
/** Where the settings go (three.js in the game, a fake in tests). */
export interface QualityTarget {
  setPixelRatio(ratio: number): void;
  setShadows(on: boolean, mapSize: number): void;
  setTreeDistance(m: number): void;
  setDetail(terrain: number, water: number): void;
  setGrass(level: string): void;
}

export interface QualityOptions {
  target: QualityTarget;
  /** The device's pixel ratio. */
  devicePixelRatio: number;
  hints: DeviceHints;
  /** The kept choice (null: none kept) and how to keep a new one. */
  stored: QualityChoice | null;
  store?(c: QualityChoice): void;
  /** A one-visit override (?quality=), not kept. */
  override?: QualityChoice | null;
  /** The grass level forced by ?grass= (checks), kept whatever the tier. */
  grassOverride?: string | null;
}

/** Chooses the tier, applies it, adapts the resolution and (on Auto) the tier to frame times. */
export class QualityController {
  choice: QualityChoice;
  tier: Tier;
  /** The resolution scale within the tier (render.minPixelRatioScale to 1). */
  scale = 1;
  /** Auto's state: benchmarking, then adapting. */
  phase: 'bench' | 'play' = `bench`;
  readonly hint: { start: Tier; ceiling: Tier };
  private benchSamples: number[] = [];
  private benchSkipped = 0;
  private win = { ms: 0, n: 0 };
  private slowWindows = 0;
  private listeners: (() => void)[] = [];
  private applied: TierSettings | null = null;
  private ratio = 0;

  constructor(private o: QualityOptions) {
    this.hint = hintTier(o.hints);
    this.choice = o.override ?? o.stored ?? (parseChoice(Q.default) as QualityChoice);
    this.tier = this.choice === `auto` ? this.hint.start : this.choice;
    if (this.choice !== `auto`) this.phase = `play`;
    this.apply();
  }

  /** The settings in force. */
  get settings(): TierSettings {
    const s = tierSettings(this.tier);
    if (this.o.grassOverride) s.grass = this.o.grassOverride;
    return s;
  }

  onChange(f: () => void): void {
    this.listeners.push(f);
  }

  /** The settings menu: a tier, or Auto (which benchmarks again). Kept. */
  setChoice(c: QualityChoice): void {
    this.choice = c;
    this.o.store?.(c);
    this.scale = 1;
    this.slowWindows = 0;
    if (c === `auto`) {
      this.tier = this.hint.start;
      this.phase = `bench`;
      this.benchSamples = [];
      this.benchSkipped = 0;
    } else {
      this.tier = c;
      this.phase = `play`;
    }
    this.apply();
  }

  /** One drawn frame's time (ms). Call only for frames that drew the world (not while loading,
   * paused or hidden). */
  frame(ms: number): void {
    if (!(ms > 0) || ms > 1000) return; // a hidden tab or a breakpoint: not a frame time
    if (this.phase === `bench`) {
      if (this.benchSkipped++ < Q.benchSkipFrames) return; // shader compiles, first uploads
      this.benchSamples.push(ms);
      if (this.benchSamples.length >= Q.benchFrames) {
        const tier = benchTier(this.tier, this.hint.ceiling, median(this.benchSamples));
        this.phase = `play`;
        if (tier !== this.tier) {
          this.tier = tier;
          this.scale = 1;
          this.apply();
        }
      }
      return;
    }
    this.win.ms += ms;
    this.win.n++;
    if (this.win.ms < Q.adaptWindowS * 1000) return;
    const mean = this.win.ms / this.win.n;
    this.win = { ms: 0, n: 0 };
    const minScale = R.minPixelRatioScale;
    let scale = this.scale;
    if (mean > 1000 / R.slowFps) scale = Math.max(minScale, scale - R.pixelRatioDown);
    else if (mean < 1000 / R.fastFps) scale = Math.min(1, scale + R.pixelRatioUp);
    // Auto: slow even at the lowest scale for a while, a tier down
    if (this.choice === `auto` && this.scale <= minScale + 1e-6 && mean > Q.downgradeMs) {
      if (++this.slowWindows * Q.adaptWindowS >= Q.downgradeAfterS && this.tier !== `low`) {
        this.tier = step(this.tier, -1);
        this.slowWindows = 0;
        this.scale = 1;
        this.apply();
        return;
      }
    } else this.slowWindows = 0;
    if (Math.abs(scale - this.scale) > 1e-6) {
      this.scale = scale;
      this.applyRatio();
    }
  }

  /** The pixel ratio in force. */
  get pixelRatio(): number {
    return this.ratio;
  }

  private applyRatio(): void {
    const ratio = Math.min(this.o.devicePixelRatio, this.settings.maxPixelRatio) * this.scale;
    if (Math.abs(ratio - this.ratio) > 0.01) {
      this.ratio = ratio;
      this.o.target.setPixelRatio(ratio);
    }
  }

  /** Pushes the tier's settings to the target (only what changed). */
  private apply(): void {
    const s = this.settings,
      prev = this.applied;
    current = s;
    this.applied = s;
    this.applyRatio();
    if (!prev || prev.shadows !== s.shadows || prev.shadowMapSize !== s.shadowMapSize) this.o.target.setShadows(s.shadows, s.shadowMapSize);
    if (!prev || prev.treeNearDistance !== s.treeNearDistance) this.o.target.setTreeDistance(s.treeNearDistance);
    if (!prev || prev.terrainDetail !== s.terrainDetail || prev.waterDetail !== s.waterDetail) this.o.target.setDetail(s.terrainDetail, s.waterDetail);
    if (prev && prev.grass !== s.grass) this.o.target.setGrass(s.grass);
    for (const f of this.listeners) f();
  }
}

// ---- The browser's side -----------------------------------------------------------------------
/** Device hints from a WebGL context and navigator. */
export function readHints(gl: WebGLRenderingContext | WebGL2RenderingContext | null): DeviceHints {
  let renderer: string | undefined;
  try {
    if (gl) {
      const dbg = gl.getExtension(`WEBGL_debug_renderer_info`);
      renderer = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    }
  } catch {
    // a lost context, or a browser that refuses: no hint
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    renderer,
    deviceMemory: typeof nav.deviceMemory === `number` ? nav.deviceMemory : undefined,
    cores: navigator.hardwareConcurrency || undefined,
    touch: matchMedia(`(pointer: coarse)`).matches,
  };
}

/** The kept choice in localStorage. */
export function storedChoice(): QualityChoice | null {
  try {
    return parseChoice(localStorage.getItem(Q.storageKey));
  } catch {
    return null;
  }
}

export function storeChoice(c: QualityChoice): void {
  try {
    localStorage.setItem(Q.storageKey, c);
  } catch {
    // not kept; holds for this visit
  }
}

/** The settings applied to the game's renderer, sun and scene. `rebuildGrass` builds the
 * grass again at the new level (main.ts owns the grass). */
export function threeQualityTarget(o: {
  renderer: THREE.WebGLRenderer;
  sun: THREE.DirectionalLight;
  scene: THREE.Scene;
  rebuildGrass(): void;
}): QualityTarget {
  let detail = { terrain: -1, water: -1 };
  return {
    setPixelRatio(ratio) {
      o.renderer.setPixelRatio(ratio);
      // the game's own resize handler sizes the canvas and the camera at the new ratio
      dispatchEvent(new Event(`resize`));
    },
    setShadows(on, size) {
      // the sun stops casting rather than the renderer's shadow map going off: three.js keys
      // programs on the lights' shadow count, so the materials recompile either way
      o.sun.castShadow = on;
      if (o.sun.shadow.mapSize.x !== size) {
        o.sun.shadow.mapSize.set(size, size);
        o.sun.shadow.map?.dispose();
        o.sun.shadow.map = null;
      }
    },
    setTreeDistance() {
      // read live by the trees (currentQuality())
    },
    setDetail(terrain, water) {
      detail = { terrain, water };
      applyDetail(o.scene, detail);
    },
    setGrass() {
      o.rebuildGrass();
    },
  };
}

/** Sets the shader detail defines on the terrain and water materials in a scene. */
export function applyDetail(scene: THREE.Object3D, d: { terrain: number; water: number }): void {
  scene.traverse(obj => {
    const m = (obj as THREE.Mesh).material as THREE.Material | undefined;
    if (!m || Array.isArray(m)) return;
    const key = m.userData?.detail === `terrain` ? `TERRAIN_DETAIL` : m.userData?.detail === `water` ? `WATER_DETAIL` : null;
    if (!key) return;
    const value = key === `TERRAIN_DETAIL` ? d.terrain : d.water;
    const defs = ((m as THREE.ShaderMaterial).defines ??= {});
    if (defs[key] !== value) {
      defs[key] = value;
      m.needsUpdate = true;
    }
  });
}
