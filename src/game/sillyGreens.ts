// Silly greens (Arcade, design/roguelite-scope.md 4.4): one modifier per hole makes the
// putting surface's height a function of time, heightAt(x, z, t) = the course's height plus
// mask(x, z) x offset(x, z, t). The mask is the green's own putting-plane weight (none off the
// green, by a bunker or the pond) faded to nothing round the cup, so the cup and flagstick
// never move. The ball's simulator, the putt preview and the green's mesh all read the same
// function (GreenGrid samples it for the mesh with the same arithmetic), so the ball never
// floats or sinks. Ice changes no height: it makes the green slick. Values: arcade.greens in
// data/config.json. Pure: no browser, no three.js.
import { CONFIG } from '../config';
import { SURFACES, type SurfaceOverrides } from './ball';
import { smoothstep } from './math';
import type { Course, GreenModifier } from './types';

const G = CONFIG.arcade.greens;

// the modifiers are the course format's (game/types.ts GreenModifier)
export { GREEN_MODIFIERS } from './types';
export type GreenModifierKind = GreenModifier;

/** The banner's words for each modifier. */
export const GREEN_LABELS: Record<GreenModifierKind, string> = {
  waves: 'Wavy green',
  molehills: 'Molehills',
  tilt: 'Tilting green',
  turntable: 'Turntable green',
  ice: 'Ice green',
};

export interface GreenField {
  kind: GreenModifierKind;
  label: string;
  /** Whether the height changes with time (all but ice). */
  timed: boolean;
  /** No point of the surface moves further than this from the course's height (m). */
  maxAmp: number;
  /** A turntable's carry: where a ball at rest at (x, z) is dt seconds on (turned round the
   * cup with the ridges, by the same radial weight and mask). Absent for the others. */
  carry?(x: number, z: number, dt: number): { x: number; z: number };
  /** 0 to 1: how much of the modifier a point takes. */
  mask(x: number, z: number): number;
  /** The modifier's shape at a point and time, before the mask (m). */
  offset(x: number, z: number, t: number): number;
  /** After each putt (tilt: the next tilt starts easing in at t). */
  afterPutt(t: number): void;
  /** The surfaces' physics with the modifier's (ice) over the round's. */
  surfaces(base: SurfaceOverrides): SurfaceOverrides;
}

/** The one composition both the physics and the mesh use: base + mask x offset. */
export function composeHeight(base: number, mask: number, offset: number): number {
  return mask === 0 ? base : base + mask * offset;
}

/** The modifier for a hole's green on its course. */
export function createGreenField(kind: GreenModifierKind, course: Course): GreenField {
  const hole = course.hole,
    pin = hole.pin,
    g = hole.green,
    reach = Math.max(g.rx, g.rz) * 1.5 + 0.5,
    weight = course.greenWeight ?? (() => 0),
    approach = hole.fairway.points[hole.fairway.points.length - 1],
    along = Math.atan2(pin.z - approach.z, pin.x - approach.x),
    // the farthest the green's mask reaches from the pin (tilt's lever)
    lever = Math.hypot(g.x - pin.x, g.z - pin.z) + reach;
  const mask = (x: number, z: number): number => {
    if (Math.hypot(x - g.x, z - g.z) > reach) return 0;
    const w = weight(x, z);
    return w <= 0 ? 0 : w * smoothstep(G.cupFlatStart, G.cupFlatEnd, Math.hypot(x - pin.x, z - pin.z));
  };
  const base = { kind, label: GREEN_LABELS[kind], timed: true, mask, afterPutt: () => {}, surfaces: (b: SurfaceOverrides) => b };
  switch (kind) {
    case 'waves': {
      const W = G.waves,
        k = (2 * Math.PI) / W.wavelength,
        w = k * W.speed,
        dx = Math.cos(along + Math.PI / 4),
        dz = Math.sin(along + Math.PI / 4);
      return { ...base, maxAmp: W.amp, offset: (x, z, t) => W.amp * Math.sin(k * (x * dx + z * dz) - w * t) };
    }
    case 'molehills': {
      const M = G.molehills,
        w = (2 * Math.PI) / M.period;
      return {
        ...base,
        maxAmp: M.amp,
        offset(x, z, t) {
          // one hill per cell of a square grid; neighbours rise and fall in turn (a checkerboard)
          const i = Math.round(x / M.spacing),
            j = Math.round(z / M.spacing),
            r = Math.hypot(x - i * M.spacing, z - j * M.spacing);
          if (r >= M.radius) return 0;
          const phase = (i + j) & 1 ? Math.PI : 0;
          return M.amp * (0.5 - 0.5 * Math.cos(w * t + phase)) * (0.5 + 0.5 * Math.cos((Math.PI * r) / M.radius));
        },
      };
    }
    case 'tilt': {
      const T = G.tilt,
        tiltOf = (n: number) => ({ x: Math.cos(along + n * 2.399963) * T.slope, z: Math.sin(along + n * 2.399963) * T.slope });
      let putts = 0,
        from = tiltOf(0),
        to = from,
        since = -Infinity;
      const now = (t: number) => {
        const f = smoothstep(0, 1, (t - since) / T.seconds);
        return { x: from.x + (to.x - from.x) * f, z: from.z + (to.z - from.z) * f };
      };
      return {
        ...base,
        maxAmp: T.slope * lever,
        offset(x, z, t) {
          const a = now(t);
          return a.x * (x - pin.x) + a.z * (z - pin.z);
        },
        afterPutt(t) {
          from = now(t);
          to = tiltOf(++putts);
          since = t;
        },
      };
    }
    case 'turntable': {
      const R = G.turntable,
        w = (2 * Math.PI * R.rpm) / 60;
      return {
        ...base,
        maxAmp: R.amp,
        carry(x, z, dt) {
          const dx = x - pin.x,
            dz = z - pin.z,
            r = Math.hypot(dx, dz);
          if (r <= R.innerRadius * 0.5) return { x, z };
          const a = w * dt * base.mask(x, z) * smoothstep(R.innerRadius * 0.5, R.outerRadius, r),
            c = Math.cos(a),
            s = Math.sin(a);
          return { x: pin.x + dx * c - dz * s, z: pin.z + dx * s + dz * c };
        },
        offset(x, z, t) {
          const dx = x - pin.x,
            dz = z - pin.z,
            r = Math.hypot(dx, dz);
          if (r <= R.innerRadius * 0.5) return 0;
          return R.amp * Math.cos(R.ridges * (Math.atan2(dz, dx) - w * t)) * smoothstep(R.innerRadius * 0.5, R.outerRadius, r);
        },
      };
    }
    case 'ice': {
      const I = G.ice;
      return {
        ...base,
        timed: false,
        maxAmp: 0,
        offset: () => 0,
        surfaces: b => ({ ...b, green: { ...b.green, rollDecel: SURFACES.green.rollDecel * I.rollDecelScale, mu: SURFACES.green.mu * I.muScale } }),
      };
    }
  }
}

/** The course's height at a time: the one function the ball and the preview read. */
export function timedHeight(course: Course, field: GreenField): (x: number, z: number, t: number) => number {
  return (x, z, t) => {
    const m = field.mask(x, z);
    return composeHeight(course.heightAt(x, z), m, m === 0 ? 0 : field.offset(x, z, t));
  };
}

/**
 * The green's surface as a grid of points (the mesh's vertices), with each point's course
 * height and mask worked out once; heights(t) gives every point's height at t with the same
 * arithmetic as timedHeight, so the mesh and the ball agree exactly at every vertex.
 */
export class GreenGrid {
  readonly xs: Float64Array;
  readonly zs: Float64Array;
  readonly base: Float64Array;
  readonly mask: Float64Array;
  readonly cols: number;
  readonly rows: number;

  constructor(
    course: Course,
    readonly field: GreenField,
    readonly step = G.meshStep,
  ) {
    const g = course.hole.green,
      reach = Math.max(g.rx, g.rz) * 1.5 + 0.5,
      x0 = Math.floor((g.x - reach) / step) * step,
      z0 = Math.floor((g.z - reach) / step) * step;
    this.cols = Math.ceil((2 * reach) / step) + 2;
    this.rows = this.cols;
    const n = this.cols * this.rows;
    this.xs = new Float64Array(n);
    this.zs = new Float64Array(n);
    this.base = new Float64Array(n);
    this.mask = new Float64Array(n);
    for (let j = 0; j < this.rows; j++)
      for (let i = 0; i < this.cols; i++) {
        const k = j * this.cols + i,
          x = x0 + i * step,
          z = z0 + j * step;
        this.xs[k] = x;
        this.zs[k] = z;
        this.base[k] = course.heightAt(x, z);
        this.mask[k] = field.mask(x, z);
      }
  }

  /** Every point's height at time t, into out. */
  heights(t: number, out: { [i: number]: number; length: number }): void {
    const { xs, zs, base, mask, field } = this;
    for (let k = 0; k < xs.length; k++) {
      const m = mask[k];
      out[k] = composeHeight(base[k], m, m === 0 ? 0 : field.offset(xs[k], zs[k], t));
    }
  }
}
