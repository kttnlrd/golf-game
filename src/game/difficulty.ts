// Difficulty: Casual (a big cup, gimmes, putts scaled to the hole, one press) or Real (the
// original rules: the 108 mm cup, no gimme, the fixed 20 m putter, an accuracy tap on putts).
// The values are in data/config.json under `difficulty`; Real is the original build's
// behaviour, so the golden tests (which use the modules' defaults) still hold for it.
// Arcade (the roguelite run, game/arcade/) plays with Casual's putting aids and feel.
// No browser in here.
import { CONFIG } from '../config';
import type { SurfaceOverrides } from './ball';
import type { LieOverrides } from './clubs';

/** `arcade`: the roguelite run (design/arcade-contracts.md), chosen on the title card beside
 * Casual and Real; Casual's putting aids (`difficulty.arcade`), plus the hole's hazards and
 * its silly green. */
export type Difficulty = 'casual' | 'real' | 'arcade';
export const DIFFICULTIES: readonly Difficulty[] = ['casual', 'real', 'arcade'];

const D = CONFIG.difficulty;

/** The rules a round is played under. */
export interface PlayRules {
  difficulty: Difficulty;
  /** The cup: radius (m), and the speed over its centre that still drops (m/s); undefined
   * keeps the real cup's rule (cup.captureSpeed scaled by the radius). */
  cup: { radius: number; captureSpeed?: number };
  /** Whether the putt meter's 100 % is fitted to the putt (game/putting.ts) or a fixed 20 m. */
  scaledPutt: boolean;
  /** The meter's fill per second on a putt. */
  puttPowerRate: number;
  /** Whether a putt has the accuracy tap (Real) or is one press: hold, release (Casual). */
  puttAccuracy: boolean;
  /** A ball at rest this close to the cup (m) is holed, the tap-in counted; 0: no gimmes. */
  gimmeRadius: number;
  /** The feel: launch factors by lie (rough) and surface physics (fairway roll) over the
   * originals; empty for Real. */
  lies: LieOverrides;
  surfaces: SurfaceOverrides;
}

/** The rules for a difficulty. */
export function playRules(difficulty: Difficulty): PlayRules {
  const p = D[difficulty];
  return {
    difficulty,
    cup: { radius: p.cupRadius, captureSpeed: p.captureSpeed ?? undefined },
    scaledPutt: p.scaledPutt,
    puttPowerRate: p.puttPowerRate,
    puttAccuracy: p.puttAccuracy,
    gimmeRadius: p.gimme ? CONFIG.putting.gimmeRadius : 0,
    lies: p.lies as LieOverrides,
    surfaces: p.surfaces as SurfaceOverrides,
  };
}

/** A stored or typed value as a difficulty; anything unknown is the default. */
export function parseDifficulty(value: string | null | undefined): Difficulty {
  return (DIFFICULTIES as readonly string[]).includes(value ?? ``) ? (value as Difficulty) : (D.default as Difficulty);
}

/**
 * The difficulty the title card opens on: the one kept from the last visit, else, for a
 * first visit, `difficulty.firstVisit` (Arcade, so a new player sees the run first). An
 * automated browser (a test: navigator.webdriver) with nothing kept keeps `difficulty.default`,
 * so checks written for the original title still open on Casual.
 */
export function firstDifficulty(stored: string | null | undefined, automated: boolean): Difficulty {
  if ((DIFFICULTIES as readonly string[]).includes(stored ?? ``)) return stored as Difficulty;
  return parseDifficulty(automated ? D.default : D.firstVisit);
}
