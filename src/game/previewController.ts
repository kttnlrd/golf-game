// What the shot preview shows each frame (carry dots, the two dispersion end markers, landing
// point, carry), worked out cheaply: preview runs are cached under a numeric key of quantised
// power, accuracy and aim, so a value already simulated is never simulated again; at most
// preview.maxSimsPerFrame runs happen in a frame; and while the aim is moving the dispersion
// markers are the last ones turned round the ball, simulated again only once the aim settles.
// No browser in here.
import { CONFIG } from '../config';
import type { MeterState } from './meter';
import { resamplePath, type PreviewResult, type ShotPreview } from './preview';
import type { HeightFn, Surface, XYZ, XZ } from './types';

export interface PreviewInput {
  from: XZ;
  clubId: string;
  lie: Surface;
  yaw: number;
  meterState: MeterState;
  /** The meter's power (1 while the meter is idle). */
  power: number;
  /** Seconds, for when the aim settled. */
  time: number;
}

export interface PreviewView {
  path: XYZ[];
  /** Two markers: where a missed tap lands, hooked and sliced (none while powering or putting). */
  spread: XYZ[];
  land: XZ | null;
  carry: number | null;
  /** Arcade's split ball: its two side lines (dots), none otherwise. */
  sides?: XYZ[][];
}

type PreviewTuning = typeof CONFIG.preview;

/** One empty list, so "nothing to show" compares equal from frame to frame. */
const NONE: XYZ[] = [];

/** The accuracies of a good and a missed tap; the markers are drawn at the missed ones. */
type Spread = { good: number; miss: number };

export class PreviewController {
  /** What to draw. Replaced (not mutated) when it changes; `version` counts the changes to
   * what is drawn (dots, ring), not to the carry readout. */
  view: PreviewView = { path: NONE, spread: NONE, land: null, carry: null };
  version = 0;
  /** Preview runs done so far (a work counter for tests and measurements). */
  sims = 0;

  private cache = new Map<number, PreviewResult>();
  private ctx = { x: NaN, z: NaN, clubId: ``, lie: `` as Surface | `` };
  private shownMain: PreviewResult | null = null;
  private shownPutt = false;
  /** The aim quantum and when it last changed (the dispersion waits for it to settle). */
  private aimQ = NaN;
  private aimSince = 0;
  /** The last complete dispersion: its key, its landing points and the aim it was made at. */
  private spreadKey = NaN;
  private spreadLands: XZ[] | null = null;
  private spreadYaw = 0;
  private shownSpreadYaw = NaN;
  private shownSpreadLands: XZ[] | null = null;

  constructor(
    private preview: ShotPreview,
    private heightAt: HeightFn,
    private spreadOf: (clubId: string, lie: Surface) => Spread,
    private tune: PreviewTuning = CONFIG.preview,
  ) {}

  /** Forget every run (a moving green: the runs went stale) and what was shown. */
  refresh(): void {
    this.cache.clear();
    this.spreadKey = NaN;
    this.invalidate();
  }

  /** Forget what was shown, so the next update draws afresh (the cache is kept). */
  invalidate(): void {
    this.shownMain = null;
    this.shownSpreadLands = null;
    this.shownSpreadYaw = NaN;
  }

  private q(v: number, step: number): number {
    return Math.round(v / step);
  }

  /** A numeric key from quantised power, accuracy and aim (no strings built per frame). */
  private key(pq: number, aq: number, yq: number): number {
    return (yq * 4096 + pq) * 4096 + (aq + 2048);
  }

  /** The cached run for these quanta; runs it if missing and the frame's budget allows. */
  private get(pq: number, aq: number, yq: number, budget: { left: number }): PreviewResult | undefined {
    const k = this.key(pq, aq, yq);
    let r = this.cache.get(k);
    if (r || budget.left <= 0) return r;
    budget.left--;
    this.sims++;
    const t = this.tune,
      c = this.ctx;
    r = this.preview.run({ x: c.x, z: c.z }, c.clubId, pq * t.powerStep, aq * t.accuracyStep, c.lie as Surface, yq * t.aimStep);
    if (this.cache.size >= t.cacheSize) this.cache.clear();
    this.cache.set(k, r);
    return r;
  }

  update(input: PreviewInput): void {
    const t = this.tune,
      c = this.ctx,
      { from, clubId, lie, meterState, power, time } = input,
      putt = clubId === `putter`;
    if (c.x !== from.x || c.z !== from.z || c.clubId !== clubId || c.lie !== lie) {
      c.x = from.x;
      c.z = from.z;
      c.clubId = clubId;
      c.lie = lie;
      this.cache.clear();
      this.spreadLands = null;
      this.spreadKey = NaN;
      this.invalidate();
      // nothing from the last ball position or club stays on screen
      this.view = { path: NONE, spread: NONE, land: null, carry: null };
      this.version++;
    }
    const budget = { left: t.maxSimsPerFrame },
      pq = this.q(power, t.powerStep),
      yq = this.q(input.yaw, t.aimStep);
    if (yq !== this.aimQ) {
      this.aimQ = yq;
      this.aimSince = time;
    }
    let changed = false;

    // the carry dots: the run at this power and aim (or the last one shown, if over budget)
    const main = this.get(pq, 0, yq, budget) || this.shownMain;
    if (main && (main !== this.shownMain || putt !== this.shownPutt)) {
      // a putt: the whole roll to rest (or into the cup), so the break reads to the hole
      this.view = {
        ...this.view,
        path: resamplePath(main.path, putt ? t.puttDotSpacing : t.dotSpacing, this.heightAt),
        land: putt ? null : main.land,
        sides: main.sides ? main.sides.map(p => resamplePath(p, t.dotSpacing, this.heightAt)) : undefined,
      };
      this.shownMain = main;
      this.shownPutt = putt;
      changed = true;
    }
    // the carry readout (a putt's from the power and its meter's scale; not a drawing change)
    if (main) {
      const carry = putt ? power * (main.range ?? CONFIG.shot.putterMaxDistance) : Math.hypot(main.land.x - from.x, main.land.z - from.z);
      if (carry !== this.view.carry) this.view = { ...this.view, carry };
    }

    // the dispersion markers: none while powering or putting; simulated once the aim has
    // settled, else the last ones turned round the ball to the new aim
    let spread: XYZ[] = this.view.spread;
    if (putt || meterState === `power`) {
      spread = NONE;
      this.shownSpreadLands = null;
    } else {
      const want = this.key(pq, 0, yq);
      if (want !== this.spreadKey && (!this.spreadLands || time - this.aimSince >= t.spreadRefresh)) {
        const acc = this.spreadOf(clubId, lie),
          lands: XZ[] = [];
        for (const a of [-acc.miss, acc.miss]) {
          const r = this.get(pq, this.q(a, t.accuracyStep), yq, budget);
          if (!r) break;
          lands.push(r.land);
        }
        if (lands.length === 2) {
          this.spreadKey = want;
          this.spreadLands = lands;
          this.spreadYaw = yq * t.aimStep;
        }
      }
      const turn = this.spreadLands ? yq * t.aimStep - this.spreadYaw : 0;
      if (this.spreadLands && (this.spreadLands !== this.shownSpreadLands || turn !== this.shownSpreadYaw)) {
        spread = this.arc(this.spreadLands, from, turn);
        this.shownSpreadLands = this.spreadLands;
        this.shownSpreadYaw = turn;
      }
    }
    if (spread !== this.view.spread) {
      this.view = { ...this.view, spread };
      changed = true;
    }
    if (changed) this.version++;
  }

  /** The landing points turned round the ball by `turn` radians of aim, on the ground. */
  private arc(lands: XZ[], from: XZ, turn: number): XYZ[] {
    const cs = Math.cos(turn),
      sn = Math.sin(turn);
    return lands.map(p => {
      const dx = p.x - from.x,
        dz = p.z - from.z,
        x = from.x + dx * cs - dz * sn,
        z = from.z + dx * sn + dz * cs;
      return { x, y: this.heightAt(x, z), z };
    });
  }
}
