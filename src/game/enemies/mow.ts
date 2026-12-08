// The groundskeeper's cuts: a grid of cells (arcade.enemies.groundskeeper.cell metres) the
// mower's deck has passed over. A cut cell plays as fairway (rough mown down, a bunker mown
// shut) and rolls as a stripe: light stripes (mown with the grain) run faster, dark ones
// slower (stripeFast, stripeSlow times the fairway's rolling deceleration). The green, the
// tee, water and out of bounds are never cut. Pure: no browser.
import { CONFIG } from '../../config';
import type { SurfacePhysics } from '../ball';
import type { Surface, XZ } from '../types';

const K = CONFIG['arcade.enemies'].groundskeeper;

/** A cut cell: what it was, and its stripe (0 light, 1 dark). */
export interface MowCell {
  ix: number;
  iz: number;
  from: Surface;
  stripe: 0 | 1;
}

/** The ball's surface names for the two stripes (their physics: stripePhysics). */
export const STRIPES = ['stripe_light', 'stripe_dark'] as const;
const CUTTABLE: ReadonlySet<Surface> = new Set(['fairway', 'rough', 'bunker']);

export class MowGrid {
  readonly cell: number;
  /** The cells cut, in the order they were cut (the views add each new one). */
  readonly cuts: MowCell[] = [];
  private readonly byKey = new Map<number, MowCell>();

  constructor(
    private readonly base: (x: number, z: number) => Surface,
    cell = K.cell,
  ) {
    this.cell = cell;
  }

  private key(ix: number, iz: number): number {
    return (ix + 32768) * 65536 + (iz + 32768);
  }

  /** The cut cell at a point, or undefined. */
  at(x: number, z: number): MowCell | undefined {
    return this.byKey.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell)));
  }

  /** Cuts a strip `width` wide across (x, z) facing `heading`, stripe 0 or 1: every cell whose
   * centre is within width/2 of the point and still uncut, on a surface that can be cut.
   * Returns how many were cut. */
  cut(x: number, z: number, width: number, stripe: 0 | 1): number {
    const c = this.cell,
      r = width / 2,
      x0 = Math.floor((x - r) / c),
      x1 = Math.floor((x + r) / c),
      z0 = Math.floor((z - r) / c),
      z1 = Math.floor((z + r) / c);
    let n = 0;
    for (let ix = x0; ix <= x1; ix++)
      for (let iz = z0; iz <= z1; iz++) {
        const cx = (ix + 0.5) * c,
          cz = (iz + 0.5) * c;
        if (Math.hypot(cx - x, cz - z) > r) continue;
        const k = this.key(ix, iz);
        if (this.byKey.has(k)) continue;
        const from = this.base(cx, cz);
        if (!CUTTABLE.has(from)) continue;
        const m: MowCell = { ix, iz, from, stripe };
        this.byKey.set(k, m);
        this.cuts.push(m);
        n++;
      }
    return n;
  }

  /** The surface play sees (the lie, the rules): a cut cell is fairway. */
  surfaceAt(x: number, z: number): Surface {
    const s = this.base(x, z);
    if (!this.cuts.length || !CUTTABLE.has(s)) return s;
    return this.at(x, z) ? 'fairway' : s;
  }

  /** The surface the ball rolls on: a cut cell's stripe, else the hole's own. */
  ballSurfaceAt(x: number, z: number): string {
    const s = this.base(x, z);
    if (!this.cuts.length || !CUTTABLE.has(s)) return s;
    const m = this.at(x, z);
    return m ? STRIPES[m.stripe] : s;
  }

  /** The centre of a cut cell. */
  centre(m: MowCell): XZ {
    return { x: (m.ix + 0.5) * this.cell, z: (m.iz + 0.5) * this.cell };
  }
}

/** The stripes' physics from the fairway's as play has it: rolling deceleration scaled. */
export function stripePhysics(fairway: SurfacePhysics): Record<(typeof STRIPES)[number], SurfacePhysics> {
  return {
    stripe_light: { ...fairway, rollDecel: fairway.rollDecel * K.stripeFast },
    stripe_dark: { ...fairway, rollDecel: fairway.rollDecel * K.stripeSlow },
  };
}
