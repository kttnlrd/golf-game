// A hole's style (Arcade's acts: meadow, links, badlands) as numbers the game and the views
// read: the terrain's undulation, the trees' species mix, the wind's range, the ground and
// grass colours, the sky and fog. The values are arcade.generator.styles in data/config.json.
// A hole with no style, or `meadow`, gets exactly the hand-made course's values (the same
// objects), so hand-made holes build and render as they always have. No browser in here.
import { CONFIG } from '../config';
import type { HoleStyle, TreeKind } from './types';

type Rgb = [number, number, number];

/** What a style may set (every field optional: missing ones keep the meadow's). */
interface StyleConfig {
  windKmh?: number[];
  terrain?: Partial<typeof CONFIG.terrain>;
  trees?: Partial<Record<TreeKind, number>>;
  rocks?: number;
  ground?: Partial<Record<keyof GroundPalette, number[]>>;
  sky?: Partial<SkyLook>;
  foliage?: string[];
}

const styles = (): Record<string, StyleConfig | undefined> => CONFIG.arcade.generator.styles as Record<string, StyleConfig | undefined>;
const styleConfig = (style: HoleStyle | undefined): StyleConfig => (style && style !== 'meadow' ? (styles()[style] ?? {}) : {});

/** The terrain values for a style: CONFIG.terrain itself for meadow (or none), else it with the
 * style's values over it (the Links' dunes, the Badlands' broken ground). */
export function terrainFor(style: HoleStyle | undefined): typeof CONFIG.terrain {
  const over = styleConfig(style).terrain;
  return over ? { ...CONFIG.terrain, ...over } : CONFIG.terrain;
}

/** The species mix (shares of pine, round and dead trees), or null for the hand-made mix
 * (forest.pineChance pines, the rest round). */
export function treeMixFor(style: HoleStyle | undefined): Record<TreeKind, number> | null {
  const t = styleConfig(style).trees;
  return t ? { pine: t.pine ?? 0, round: t.round ?? 0, dead: t.dead ?? 0 } : null;
}

/** The wind's range in km/h, or null for the hand-made 0 to wind.maxKmh. */
export function windRangeFor(style: HoleStyle | undefined): [number, number] | null {
  const w = styleConfig(style).windKmh;
  return w ? [w[0], w[1]] : null;
}

/** How many decorative rocks the view scatters (0 for meadow). */
export const rocksFor = (style: HoleStyle | undefined): number => styleConfig(style).rocks ?? 0;

/** The ground shader's and grass blades' colours (RGB, 0 to 1). */
export interface GroundPalette {
  rough0: Rgb;
  rough1: Rgb;
  dry: Rgb;
  fairway0: Rgb;
  fairway1: Rgb;
  fringe: Rgb;
  sand0: Rgb;
  sand1: Rgb;
  grassTip0: Rgb;
  grassTip1: Rgb;
  grassFair: Rgb;
}

/** The meadow's (the hand-made) palette: the numbers the shaders always had. */
export const MEADOW_GROUND: Readonly<GroundPalette> = {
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
};

export function groundFor(style: HoleStyle | undefined): GroundPalette {
  const g = styleConfig(style).ground ?? {},
    out = { ...MEADOW_GROUND } as GroundPalette;
  for (const k of Object.keys(g) as (keyof GroundPalette)[]) out[k] = [g[k]![0], g[k]![1], g[k]![2]];
  return out;
}

/** The sky and fog. */
export interface SkyLook {
  fogColor: string;
  fogNear: number;
  fogFar: number;
  turbidity: number;
  rayleigh: number;
  /** The hemisphere light's ground colour (the bounce off the land). */
  hemiGround: string;
}

export function skyFor(style: HoleStyle | undefined): SkyLook {
  const R = CONFIG.render;
  return { fogColor: R.fogColor, fogNear: R.fogNear, fogFar: R.fogFar, turbidity: R.turbidity, rayleigh: R.rayleigh, hemiGround: `#4b6b3a`, ...styleConfig(style).sky };
}

/** Leaf colours: [pine, round, round], or null for the hand-made trees' own. */
export const foliageFor = (style: HoleStyle | undefined): string[] | null => styleConfig(style).foliage ?? null;
