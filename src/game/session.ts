// The game itself: the round (holes, strokes, scores, difficulty), the ball and the swing,
// moved on by update(dt) and changed only by its actions (press, release, changeClub, ...).
// Its flow (game/flow.ts) says what state it is in; what a view needs to show or play is
// read from here or heard as events (sounds, banners, the grass pressed flat). No browser and
// no three.js in here: Vitest plays it in Node.
import { CONFIG } from '../config';
import { aimPoint, flyoverTime, holeLine, playsAsBetween } from './aim';
import { BallSim, type BallEvent, type BallEventData } from './ball';
import { CLUBS, CLUB_BY_ID, accuracyFromMarker, accuracySpread, autoClubIndex, shotParams, stepClub, type Club } from './clubs';
import { buildCourse } from './course';
import { playRules, type Difficulty, type PlayRules } from './difficulty';
import { windRangeFor } from './style';
import { HazardField } from './entities/field';
import type { EntityEvent, GolferBody as EntityGolfer } from './entities/types';
import { createGolferBody, knockHeading, startKnock, stepKnock, type GolferBody, type Knock } from './golferBody';
import { NO_MOVE, createRoam, knockRoam, pressureAt, roamSpeed, startAuto, stepRoam, type RoamInput, type RoamState, type RoamWorld } from './roam';
import { ballEffect, bestOf, splitBalls } from './specialBalls';
import { chooseBall, collectPickup, repairClub, wornSlots } from './arcade/pickups';
import { Flow, type FlowState } from './flow';
import { HOLES } from './holes';
import { bearing, ellipseEdgeDistance, yawDir } from './math';
import { SwingMeter, type SwingResult } from './meter';
import { createPreview } from './preview';
import { PreviewController } from './previewController';
import { pinPower, puttRange } from './putting';
import { mulberry32, seededStreams, type Rng } from './rng';
import { isGimme, isLostBall, maxStrokes, mustPickUp, staysAtRest, unplayableEligible, unplayableOptions, waterDrop, type UnplayableRelief } from './rules';
import { resultName, strikeFeel } from './scoring';
import type { Action } from '../input/bindings';
import type { RunSave } from './arcade/meta';
import { stanceFeet } from './stance';
import type { Course, Hole, Surface, XYZ, XZ } from './types';
import { clubItem } from './arcade/items';
import { adjustLaunch, clubStats, runStats, scaleMarker } from './arcade/modifiers';
import { buy, canBuy, openDraft, openShop, pickDraft, reroll, leaveShop, skipDraft } from './arcade/offers';
import {
  actEnds,
  autoSlot,
  baseOf,
  cloneRun,
  createRun,
  cycleBall,
  finishHole,
  hasPutter,
  isPutter,
  isBossHole,
  nextHole,
  runHoles,
  stepSlot,
  useBall,
  type RunState,
} from './arcade/run';
import { wearInRun, type WearCause, type WearOutcome } from './arcade/wear';
import { SURFACES, type SurfaceOverrides } from './ball';
import {
  applyHit,
  createDirector,
  directorStep,
  engaged,
  foes,
  gradeHit,
  hitEffect,
  MowGrid,
  nearestFoe,
  stripePhysics,
  type Director,
  type EnemyEvent,
  type EnemyHost,
  type HitGrade,
} from './enemies';

const FLOW = CONFIG.flow;
const EN = CONFIG[`arcade.enemies`];
const POSE = CONFIG.swingPose;
const SHOT_OVER = new Set([`rest`, `holed`, `water`, `ob`]);
/** Arcade's walk, pickups and special balls (config arcade.walk). */
const WALK = CONFIG[`arcade.walk`];

/** What a view hears: a sound to play, a banner to show, the grass to press. */
export type SessionEvent =
  | { type: 'strike'; power: number; putter: boolean }
  | { type: 'cup' }
  | { type: 'splash' }
  | { type: 'tree'; part: string | undefined; speed: number }
  | { type: 'land'; surface: Surface; speed: number }
  | { type: 'lipout'; speed: number }
  /** The ball struck the flagstick or a bunker's lip. */
  | { type: 'hit'; what: 'flagstick' | 'lip'; speed: number }
  | { type: 'footstep'; surface: Surface }
  | { type: 'banner'; text: string; seconds: number }
  /** Grass pressed flat at a point (radius, strength, seconds; Infinity stays). */
  | { type: 'press'; x: number; z: number; radius: number; strength: number; life: number }
  /** The pressed grass that stays (the stance, the ball at rest) springs back. */
  | { type: 'unpress' }
  /** A club change at the ball. */
  | { type: 'club' }
  /** A new hole's course: its world has to be built, then worldReady(). */
  | { type: 'course' }
  /** Arcade: the run changed (bank, coins, bag, offers, the menu's selection). */
  | { type: 'run' }
  /** Arcade: a club wore (the HUD's bar; a crack, a snap, a break). */
  | { type: 'wear'; itemId: string; outcome: WearOutcome }
  /** Arcade: a hazard's moment (a blast, a bounce, a gust): its sound and particles. */
  | { type: 'hazard'; event: EntityEvent }
  /** Arcade: a pickup collected on the walk (its kind and the toast's words). */
  | { type: 'pickup'; kind: string; text: string }
  /** Arcade: a boom ball went off at (x, z): the entities within radius were hit (ids). */
  | { type: 'boom'; x: number; z: number; radius: number; hit: string[] }
  /** Arcade: an enemy's moment (a swoop, a honk, a hit, a whiff): its sound and flash. */
  | { type: 'enemy'; event: EnemyEvent };

/** Arcade: an attack in combat, from the meter's tap to the end of the swing. */
export interface Attack {
  /** Seconds since the tap. */
  t: number;
  grade: HitGrade;
  power: number;
  /** The club has come through (the hit was landed or whiffed). */
  struck: boolean;
  /** Whom it hit (null: a whiff), once struck. */
  target: string | null;
}

/** A recorded ball position, for the replay. */
export interface Sample extends XYZ {
  t: number;
  air: boolean;
}

/** The walk to the ball: along the line from where he played to his stance at it. */
export interface Walk {
  from: XZ;
  to: XZ;
  yaw: number;
  dist: number;
  t: number;
  dur: number;
  /** The stride's phase (a footstep each half turn). */
  phase: number;
  /** Where he is now, on the ground. */
  at: XYZ;
}

/** The replay of the holing shot. */
export interface Replay {
  t: number;
  end: number;
  rate: number;
  /** The ball where the recording has it now, and whether it was in the air there. */
  pos: XYZ;
  air: boolean;
}

/** Where the random numbers come from: the wind's generator for each new hole, and the
 * canopy's deflections. */
export interface RandomSource {
  wind(): Rng;
  ball?: () => number;
  /** Arcade: the hazards' stream (default: one seeded from each hole's seed). */
  entities?: () => Rng;
}

export interface SessionOptions {
  difficulty: Difficulty;
  /** The first hole's index (?hole=). */
  firstHole?: number;
  /** Start each hole on the green this far from the pin (?putt=), else 0: the tee. */
  testPutt?: number;
  /** Default: the wind from the time of day, the canopy from Math.random. */
  random?: RandomSource;
  /** Throw on an illegal flow transition (dev and tests). */
  strict?: boolean;
  /** The holes; default the course's three. */
  holes?: readonly Hole[];
}

/** The round as it stands, to save and to resume (game/save.ts keeps it with the putts and a
 * time). A hole's shot is saved at address: the ball, its lie, the stroke about to be played. */
export interface RoundState {
  difficulty: Difficulty;
  /** The hole's index (0-based). */
  hole: number;
  /** The stroke about to be played (1 on the tee). */
  stroke: number;
  scores: (number | null)[];
  ball: XZ;
  lie: Surface;
  wind: XZ;
  /** Where each shot this hole was played from. */
  history: XZ[];
}

/** The enemies' names on a banner. */
const ENEMY_NAMES = { plover: `Plover`, gopher: `Gopher`, goose: `Goose`, groundskeeper: `Groundskeeper` } as const;

/** The surfaces with the mower's stripes added (their physics from the fairway's as play has
 * it): a hole the groundskeeper mows. */
function withStripes(s: SurfaceOverrides): SurfaceOverrides {
  return { ...s, ...(stripePhysics({ ...SURFACES.fairway, ...(s.fairway ?? {}) }) as unknown as SurfaceOverrides) };
}

/** The time-of-day wind, as the game has always had it. */
export const clockRandom: RandomSource = { wind: () => mulberry32(Date.now() & 65535) };

export class Session {
  readonly flow: Flow;
  /** The round's holes: the course's, or an Arcade run's nine (game/arcade/run.ts runHoles). */
  holes: readonly Hole[];
  holeIndex: number;
  course: Course;
  /** Strokes on each hole this round (null: not played yet). */
  scores: (number | null)[];
  /** The difficulty chosen on the title card; used from the next round on. */
  difficulty: Difficulty;
  /** The round's rules: the difficulty's, fixed when the round starts. */
  rules: PlayRules;
  /** The hole's world is built (the views say so: worldReady()). */
  ready = false;
  /** Tee off was pressed before the world was ready. */
  startWanted = false;

  stroke = 1;
  /** The aim (radians, 0 down -z). */
  yaw = 0;
  clubIndex = 0;
  lie: Surface = `tee`;
  wind: XZ = { x: 0, z: 0 };
  /** The downswing's, the settle's and the holed wait's clock. */
  timer = 0;
  pending: { power: number; accuracy: number } | null = null;
  feel: { word: string; cls: string } | null = null;
  /** The swing input is held. */
  holding = false;
  /** The putt meter's scale for this shot (null for a full swing). */
  putt: { range: number; pin: number; dist: number; oneStep: boolean } | null = null;
  readonly meter = new SwingMeter();
  ball: BallSim | null = null;
  preview: PreviewController | null = null;
  /** The golfer's swing angle: back positive, the follow-through negative. */
  swing = 0;
  /** The swing angle at the top, when the downswing started. */
  top = 0;
  /** Where the golfer stands at the ball and which way he faces. */
  stance = { x: 0, z: 0, yaw: 0 };
  /** The putting view looks down on the green (V). */
  topDown = false;
  /** The flyover's clock and length. */
  fly = { t: 0, duration: 0 };
  walk: Walk | null = null;
  replay: Replay | null = null;
  /** Every shot's ball positions, by the simulation's time. */
  readonly record: Sample[] = [];
  recordT = 0;
  /** Where each shot of the hole was played from, and the flight's trail (the minimap). */
  shotHistory: XZ[] = [];
  flightDots: XZ[] = [];
  /** Seconds since the start. */
  time = 0;
  /** The hole was given up at the maximum score (double par): the card follows, no replay. */
  pickedUp = false;
  /** Arcade: the hole's hazards and silly green (null in Casual and Real). */
  hazards: HazardField | null = null;
  /** Arcade: the player walks to the ball himself (flow `roam`); null otherwise. */
  roam: RoamState | null = null;
  /** Arcade: seconds of play on this hole (the pace clock: the pace bar and Session.pressure;
   * it runs at the ball, on the walk and in a fight, not in the flyover, cards or menus). */
  paceT = 0;
  /** Arcade: the split ball's two side balls while they fly (the middle one is `ball`). */
  splits: BallSim[] = [];
  /** Arcade: the split balls not kept, fading where they stopped (t: seconds since). */
  splitFade: (XYZ & { t: number })[] = [];
  /** Arcade: repair kits picked up that wait for the player to choose a club. */
  repairWaiting = 0;
  /** Arcade: club wear from a hazard: by default the run's wear() on the club in hand
   * (wearClub, design/arcade-contracts.md); set to listen in instead (tests). */
  wear: ((cause: WearCause) => void) | null = null;

  // ---- Arcade's enemies (game/enemies/, docs/enemies.md) -----------------------------------
  /** The golfer on the hole (game/golferBody.ts): where he is, which way he faces, his speed
   * and what he is doing; updated every step in every state (updateBody). One object for the
   * whole session: the enemies' host holds it. */
  readonly golfer: GolferBody = createGolferBody();
  /** Arcade: the attack under way in combat, else null. */
  attack: Attack | null = null;
  /** Arcade: the golfer knocked (pushed and staggering), else null. */
  golferKnock: Knock | null = null;
  /** Arcade: the groundskeeper's cuts on this hole (null outside Arcade). */
  mow: MowGrid | null = null;
  private enemyHost: (EnemyHost & { aggressive: boolean; moving: boolean; ballRest: XZ | null }) | null = null;
  private director: Director | null = null;
  /** An enemy moved the ball at rest this step (the lie and the walk follow it). */
  private enemyMovedBall = false;

  // ---- Arcade (game/arcade/): all of it null or idle outside an Arcade run -----------------
  /** The run (design/arcade-contracts.md RunState), or null outside Arcade. */
  run: RunState | null = null;
  /** The bag slot in hand (Arcade; clubIndex follows its engine club). */
  slot = 0;
  /** The highlighted offer in the draft or the shop, or button on the run's end screen. */
  menuIndex = 0;
  /** The special ball the shot in play was struck with (null: the normal ball). The walk
   * branch reads it for the ball's effect. */
  shotBall: string | null = null;
  /** The next run's seed, starting bag and unlocks (the title card's and the meta's); daily:
   * the UTC day of a daily run (its seed that day's), null for a random run; firstHole: the
   * hole the next run starts at (1; ?gen=&hole=n for checks, used once); noRun: Arcade's
   * rules (hazards, silly greens) on the holes as they are, no run (the hazard test holes). */
  arcade = { seed: 1, bag: `standard`, unlocks: [] as string[], daily: null as string | null, firstHole: 1, noRun: false };
  /** This hole: missed taps, and whether the last stroke was a gimme. */
  private holeMishits = 0;
  private holeGimme = false;
  /** The shot in play: its bag slot, lie, where it was struck from, whether it hit a tree. */
  private shotSlot = -1;
  private shotLie: Surface = `tee`;
  private shotFrom: XZ = { x: 0, z: 0 };
  private shotTree = false;
  private shotMishit = false;
  private shotPutter = false;
  private readonly baseHoles: readonly Hole[];

  private readonly listeners: ((e: SessionEvent) => void)[] = [];
  private readonly random: RandomSource;
  private readonly testPutt: number;
  private lastPress: XZ | null = null;
  /** A saved round to take up when the next hole is built (resume). */
  private resumeWith: RoundState | null = null;
  /** The unplayable options worked out for the ball where it lies (key: where, and the stroke). */
  private relief: { key: string; options: UnplayableRelief[] } | null = null;
  /** Arcade: the hazards were stepped this update; when the putt preview was last run afresh. */
  private arcadeStepped = false;
  /** Arcade: the ball in play was knocked from rest by a hazard: no stroke when it stops. */
  private knocked = false;
  private previewAt = -Infinity;
  /** The walking input this step (setMove). */
  private move: RoamInput = NO_MOVE;
  /** Seconds left of a knock's stagger (knockGolfer). */
  private knockT = 0;
  /** The split ball's side balls' recordings (the kept one's becomes the replay's). */
  private splitRecords: Sample[][] = [];
  private roamWorldCache: { course: Course; world: RoamWorld } | null = null;
  /** The shot's default aim (set at address): the pin, or a point down the fairway. */
  aimAt: XZ = { x: 0, z: 0 };

  constructor(opts: SessionOptions) {
    this.holes = this.baseHoles = opts.holes ?? HOLES;
    this.holeIndex = Math.min(this.holes.length - 1, Math.max(0, opts.firstHole ?? 0));
    this.course = buildCourse(this.holes[this.holeIndex]);
    this.scores = this.holes.map(() => null);
    this.difficulty = opts.difficulty;
    this.rules = playRules(opts.difficulty);
    this.random = opts.random ?? clockRandom;
    this.testPutt = Math.max(0, opts.testPutt ?? 0);
    this.flow = new Flow(`title`, { strict: opts.strict });
  }

  // ---- Reads ------------------------------------------------------------------------------
  get state(): FlowState {
    return this.flow.state;
  }
  get hole(): Hole {
    return this.course.hole;
  }
  get club(): Club {
    const c = this.run?.bag[this.slot];
    if (!c) return CLUBS[this.clubIndex];
    // Arcade: the bag's club, its name and its carry in play (its stats and wear)
    const base = CLUB_BY_ID[baseOf(c)];
    return { ...base, name: clubItem(c.itemId).name, carry: Math.round(base.carry * clubStats(this.run!, c).carry) };
  }
  get putting(): boolean {
    return this.club.id === `putter`;
  }
  get ballPos(): XYZ {
    return this.ball!.position;
  }
  /** The ball where it is shown: the recording's during the replay. */
  get shownBall(): XYZ {
    return this.flow.state === `replay` && this.replay ? this.replay.pos : this.ballPos;
  }
  /** The ground's height where the golfer and the ball are drawn (a silly green's now). */
  groundAt(x: number, z: number): number {
    return this.hazards ? this.hazards.heightAt(x, z) : this.course.heightAt(x, z);
  }
  /** Arcade: the hole's one pressure, 0 to 1 (roam.ts pressureAt, config arcade.walk.pace:
   * par-scaled): the pace bar's sun and the enemies' extra spawns (enemies/director.ts) both
   * read it. 0 outside Arcade. */
  get pressure(): number {
    return this.rules.difficulty === `arcade` ? pressureAt(this.paceT, this.hole.par) : 0;
  }
  /** Arcade: seconds of play on this hole (the pace clock, paceT). */
  get holeTime(): number {
    return this.paceT;
  }

  /** Arcade: in roam, the golfer is near enough the ball to address it. */
  get nearBall(): boolean {
    const r = this.roam;
    if (!r || !this.ball) return false;
    const p = this.ball.position;
    return Math.hypot(p.x - r.x, p.z - r.z) <= WALK.reachBall;
  }

  /** The surface play sees at a point (the lie, the rules): the course's, with the
   * groundskeeper's cuts in Arcade (rough mown to fairway, a bunker mown shut). */
  surfaceAt(x: number, z: number): Surface {
    return this.mow ? this.mow.surfaceAt(x, z) : this.course.surfaceAt(x, z);
  }
  distToPin(): number {
    const p = this.ballPos;
    return Math.hypot(this.hole.pin.x - p.x, this.hole.pin.z - p.z);
  }
  /** The distance to the pin as it plays: the rise to it (or the drop) added (aim.ts playsAs). */
  playsAsToPin(): number {
    return playsAsBetween((x, z) => this.course.heightAt(x, z), this.ballPos, this.hole.pin);
  }
  /** The plays-as distance to the shot's default aim (the pin, or round a dogleg its corner). */
  playsAsToAim(): number {
    return playsAsBetween((x, z) => this.course.heightAt(x, z), this.ballPos, this.aimAt);
  }
  /** At the ball, aiming or swinging. */
  get aiming(): boolean {
    return this.flow.is(`address`, `swing`);
  }
  /** The last hole of the round is being played. */
  get lastHole(): boolean {
    return this.holeIndex >= this.holes.length - 1;
  }

  /** The unplayable-ball options (Rules 19.2/19.3) open now: at address with the meter idle,
   * the ball at rest where the lie allows it (a bunker, among the trees); else null. Worked
   * out once per spot and stroke. */
  get unplayable(): UnplayableRelief[] | null {
    const ball = this.ball;
    if (this.flow.state !== `address` || this.meter.state !== `idle` || !ball || ball.phase !== `rest`) return null;
    const p = ball.position,
      key = `${p.x},${p.z},${this.stroke}`;
    if (this.relief?.key !== key) {
      const eligible = unplayableEligible(this.course, p),
        // stroke and distance: from where the last stroke was played
        previous = this.shotHistory[this.shotHistory.length - 1] ?? ball.lastSafe;
      this.relief = { key, options: eligible ? unplayableOptions(this.course, p, previous, this.rules.surfaces) : [] };
    }
    return this.relief.options.length ? this.relief.options : null;
  }

  /** The round as it stands (null before the first hole has a ball). */
  roundState(): (RoundState & { putting: boolean }) | null {
    const b = this.ball;
    if (!b) return null;
    return {
      difficulty: this.rules.difficulty,
      hole: this.holeIndex,
      stroke: this.stroke,
      scores: [...this.scores],
      ball: { x: b.position.x, z: b.position.z },
      lie: this.lie,
      wind: { ...this.wind },
      history: this.shotHistory.map(p => ({ x: p.x, z: p.z })),
      putting: this.putting,
    };
  }

  /** Listens to the session's events; returns the way to stop. */
  on(fn: (e: SessionEvent) => void): () => void {
    this.listeners.push(fn);
    return () => this.listeners.splice(this.listeners.indexOf(fn), 1);
  }
  private emit(e: SessionEvent): void {
    for (const l of this.listeners) l(e);
  }
  private press(x: number, z: number, radius: number, strength: number, life: number): void {
    this.emit({ type: `press`, x, z, radius, strength, life });
  }

  // ---- Actions ----------------------------------------------------------------------------
  /** Tee off (or Next hole / Play again on a card). Before the world is built, it waits. */
  start(): void {
    if (this.flow.is(`card`, `finished`)) this.cardNext();
    else if (this.ready) this.startRound();
    else this.startWanted = true;
  }

  /** The views built the hole's world: at boot the title can tee off; between holes, tee off. */
  worldReady(): void {
    if (this.flow.state === `loading`) {
      this.startHole();
      return;
    }
    this.ready = true;
    if (this.startWanted) this.startRound();
  }

  /** Whether Tee off / Play again is on screen (Enter or Space starts). */
  canStart(): boolean {
    return this.flow.is(`title`, `card`, `finished`);
  }

  /** The green's slope arrows show: on the green at address, in the top-down view; with
   * Arcade's Spirit Level in the behind view too (on every green, without the view button). */
  get slopeArrows(): boolean {
    return this.aiming && this.putting && (this.topDown || (!!this.run && runStats(this.run).slopeArrows > 0));
  }

  /** Arcade's menus (the draft, the shop, the run's end screen) are open. */
  get menuOpen(): boolean {
    return this.flow.is(`draft`, `shop`, `runOver`, `runWon`);
  }

  /** Whether a drag on the view may aim (at address, the meter idle). */
  canDragAim(): boolean {
    return this.flow.state === `address` && this.meter.state === `idle`;
  }

  /** The title card's choice: used from the next round on. */
  setDifficulty(d: Difficulty): void {
    this.difficulty = d;
  }

  /** Space, the button or the view went down: skips the flyover, the walk or the replay,
   * starts the meter, or taps accuracy. */
  pressSwing(): void {
    const f = this.flow;
    if (f.state === `flyover`) {
      this.fly.t = this.fly.duration;
      return;
    }
    if (f.state === `walk`) {
      this.endWalk();
      return;
    }
    if (f.state === `roam`) {
      this.roamConfirm();
      return;
    }
    // Arcade: in a fight the swing is an attack
    if (f.state === `combat`) {
      this.combatPress();
      return;
    }
    if (f.state === `replay`) {
      this.endReplay();
      return;
    }
    if (!f.is(`address`, `swing`)) return;
    this.holding = this.meter.state === `idle`;
    const result = this.meter.press();
    if (f.state === `address` && this.meter.state !== `idle`) f.go(`swing`);
    if (result) this.swingDone(result);
  }

  /** ...and came up. One-step (a casual putt): the release is the stroke; too little power
   * cancels the swing. */
  releaseSwing(): void {
    this.holding = false;
    if (this.flow.state === `combat`) {
      const result = this.meter.release();
      if (result) this.startAttack(result);
      return;
    }
    if (this.flow.state === `swing`) {
      const result = this.meter.release();
      if (result) this.swingDone(result);
      else if (this.meter.state === `idle`) this.flow.go(`address`);
    }
  }

  /** The next or previous club the lie allows, at address with the meter idle. */
  changeClub(step: number): void {
    if (this.flow.state !== `address` || this.meter.state !== `idle`) return;
    if (this.run) {
      const next = stepSlot(this.run, this.slot, step, this.lie);
      if (next === this.slot) return;
      this.setSlot(next);
    } else {
      const next = stepClub(this.clubIndex, step, this.lie);
      if (next === this.clubIndex) return;
      this.clubIndex = next;
    }
    this.setMeterRate();
    this.preview!.invalidate();
    this.emit({ type: `club` });
  }

  /** Takes unplayable option i (U, then 1 to 4): the penalty, the ball dropped or placed
   * there, and the next shot from it. Only at address with the meter idle. */
  takeRelief(i: number): boolean {
    const r = this.unplayable?.[i];
    if (!r) return false;
    this.stroke += r.penalty;
    this.ball!.place(r.spot.x, r.spot.z);
    this.lie = this.course.surfaceAt(r.spot.x, r.spot.z);
    this.emit({ type: `banner`, text: `Unplayable +${r.penalty}`, seconds: 1.6 });
    this.relief = null;
    this.prepareShot();
    return true;
  }

  /** Turns the aim by radians (a drag). */
  aimBy(radians: number): void {
    this.yaw += radians;
  }

  /** V or the view button: on the green, top-down or behind the ball. */
  toggleView(): void {
    if (this.aiming && this.putting) this.topDown = !this.topDown;
  }

  /** Enter: skips the walk or the replay. */
  skip(): void {
    if (this.flow.state === `walk`) this.endWalk();
    else if (this.flow.state === `roam`) this.roamConfirm();
    if (this.flow.state === `replay`) this.endReplay();
  }

  /** The card's Replay button: the holing shot again. */
  watchReplay(): void {
    if (this.flow.is(`card`, `finished`) && this.record.length >= 2 && !this.pickedUp) this.startReplay();
  }

  // ---- The round and its holes ------------------------------------------------------------
  /** Tee off: a fresh card and the first hole (already built behind the title). */
  private startRound(): void {
    if (this.flow.state !== `title`) return;
    if (this.difficulty === `arcade` && !this.arcade.noRun) {
      this.beginRun();
      return;
    }
    this.scores = this.holes.map(() => null);
    this.rules = playRules(this.difficulty);
    this.startHole();
  }

  /** The card's button: the next hole, or after the last, Play again from hole 1. */
  private cardNext(): void {
    if (this.run) {
      this.runAfterCard();
      return;
    }
    const last = this.lastHole;
    if (last) {
      this.scores = this.holes.map(() => null);
      this.rules = playRules(this.difficulty);
    }
    // the next hole's world is built behind the hole card, then worldReady() tees off
    this.flow.go(`loading`);
    this.holeIndex = last ? 0 : this.holeIndex + 1;
    this.course = buildCourse(this.holes[this.holeIndex]);
    this.emit({ type: `course` });
  }

  /** Builds hole `index` behind the loading card and tees off there, from any state but
   * loading (window.courseEngine's hole jump; Restart hole with the same index). The card's
   * scores and the round's rules stay. False while a hole is loading or before the first is
   * built. */
  goToHole(index: number): boolean {
    if (this.flow.state === `loading` || !this.ready || index < 0 || index >= this.holes.length) return false;
    this.walk = null;
    this.roam = null;
    this.attack = null;
    this.golferKnock = null;
    this.replay = null;
    this.holding = false;
    this.pending = null;
    this.meter.reset();
    this.flow.go(`loading`);
    this.holeIndex = index;
    this.course = buildCourse(this.holes[index]);
    this.emit({ type: `course` });
    return true;
  }

  /** Takes up a saved round (Continue round on the title, Restart hole anywhere): its
   * difficulty and card, then its hole with the ball where it was saved, at address (no
   * flyover). On the title with that hole already built it starts at once; otherwise the hole
   * is built again in place first (loading). False when it cannot be done now (loading, or
   * the first hole not built yet). */
  resume(r: RoundState): boolean {
    if (this.flow.state === `loading` || !this.ready || r.hole < 0 || r.hole >= this.holes.length) return false;
    this.difficulty = r.difficulty;
    this.rules = playRules(r.difficulty);
    this.scores = this.holes.map((_, i) => r.scores[i] ?? null);
    this.resumeWith = { ...r, scores: [...this.scores], ball: { ...r.ball }, wind: { ...r.wind }, history: r.history.map(p => ({ ...p })) };
    // the hole behind the title is the one to resume (an Arcade run's generated hole is not)
    if (this.flow.state === `title` && r.hole === this.holeIndex && this.course.hole === this.holes[r.hole]) {
      this.startHole();
      return true;
    }
    return this.goToHole(r.hole);
  }

  /** The pressed grass again (the grass was built again: a quality change). */
  pressAgain(): void {
    if (this.ball && this.aiming) this.pressFeet();
  }

  /** A new wind each hole: 0 to max km/h (a styled hole: its style's range, the Links
   * windier), any direction, stored in m/s. */
  private rollWind(): void {
    const rand = this.random.wind(),
      range = windRangeFor(this.course.hole.style),
      kmh = range ? range[0] + rand() * (range[1] - range[0]) : rand() * CONFIG.wind.maxKmh,
      dir = rand() * Math.PI * 2;
    this.wind = { x: (Math.sin(dir) * kmh) / 3.6, z: (-Math.cos(dir) * kmh) / 3.6 };
  }

  /** A hole: a fresh ball and wind, then the flyover. */
  private startHole(): void {
    const { course, hole, rules } = this;
    this.topDown = false;
    this.rollWind();
    const resume = this.resumeWith;
    this.resumeWith = null;
    // a saved round: its wind (the roll above still drawn, so the seed's streams stay in step)
    if (resume) this.wind = { ...resume.wind };
    // Arcade: the hole's hazards and silly green, on the session's seeded stream
    const hazards = (this.hazards =
      rules.difficulty === `arcade`
        ? new HazardField(course, { rng: this.random.entities?.(), emit: event => this.onEntityEvent(event), wear: cause => (this.wear ? this.wear(cause) : void this.wearClub(cause)),
            // a cursed upgrade's hazard factor (runStats hazards, e.g. Lucky Charm x2): stronger hazards
            strength: this.run ? runStats(this.run).hazards : 1,
          })
        : null);
    const surfaces = hazards ? hazards.surfaces(rules.surfaces) : rules.surfaces;
    // Arcade: the groundskeeper's cuts (on a hole he mows the ball rolls on his stripes); the
    // enemies' view of the hole
    const mow = (this.mow = hazards ? new MowGrid(course.surfaceAt) : null),
      mowing = !!mow && (hole.entities ?? []).some(e => e.type === `enemy_spawn` && e.params?.kind === `groundskeeper`),
      ballSurfaces = mowing ? withStripes(surfaces) : surfaces,
      playCourse: Course = mowing ? { ...course, surfaceAt: ((x: number, z: number) => mow!.ballSurfaceAt(x, z)) as Course[`surfaceAt`] } : course;
    this.setupEnemies();
    const ball = new BallSim({
      heightAt: hazards ? hazards.heightAt : course.heightAt,
      surfaceAt: playCourse.surfaceAt,
      cup: { x: hole.pin.x, z: hole.pin.z, radius: rules.cup.radius, captureSpeed: rules.cup.captureSpeed },
      wind: this.wind,
      obstacles: course.trees,
      waterY: course.waterY,
      waterAt: course.waterAt,
      surfaces: ballSurfaces,
      random: this.random.ball,
      // the flagstick stays in (R 13.2) and the bunkers have lips
      flagstick: true,
      bunkerLips: course.bunkerLips ?? [],
      rocks: course.rocks ?? [],
    });
    this.ball = ball;
    ball.wind = this.wind;
    ball.onEvent = (type, data) => this.onBallEvent(type, data);
    ball.place(hole.tee.x, hole.tee.z);
    if (this.testPutt) {
      // short of the pin along the approach and a little left of it
      const from = hole.fairway.points[hole.fairway.points.length - 1],
        len = Math.hypot(hole.pin.x - from.x, hole.pin.z - from.z),
        ux = (hole.pin.x - from.x) / len,
        uz = (hole.pin.z - from.z) / len;
      ball.place(hole.pin.x - (ux * 0.8 + uz * 0.6) * this.testPutt, hole.pin.z - (uz * 0.8 - ux * 0.6) * this.testPutt);
    }
    this.preview = new PreviewController(
      createPreview(playCourse, this.wind, {
        cup: rules.cup,
        lies: rules.lies,
        surfaces: ballSurfaces,
        flagstick: true,
        bunkerLips: course.bunkerLips ?? [],
        puttRange: from => puttRange(rules, Math.hypot(hole.pin.x - from.x, hole.pin.z - from.z)),
        // a moving green: simulated from the strike (a downswing from now) on the moving height
        timed: hazards?.timedGreen ? { heightAtTime: hazards.heightAtTime, start: () => hazards.t + FLOW.downswingTime } : undefined,
        // Arcade: the club in hand's stats; Laser Sight's longer line
        adjust: this.run ? l => this.previewLaunch(l) : undefined,
        aimLine: this.run ? () => (this.run ? runStats(this.run).aimLine : 1) : undefined,
        // the special ball chosen for the shot (specialBalls.ts)
        effect: this.run ? () => ballEffect(this.run?.activeBall) : undefined,
      }),
      // the dots ride the top of a moving green, so none sinks into it
      hazards?.timedGreen ? (x, z) => course.heightAt(x, z) + hazards.green!.maxAmp * hazards.green!.mask(x, z) : course.heightAt,
      accuracySpread,
    );
    this.stroke = 1;
    this.pickedUp = false;
    this.relief = null;
    this.roam = null;
    this.paceT = 0;
    this.knockT = 0;
    this.splits = [];
    this.splitRecords = [];
    this.splitFade = [];
    this.holeMishits = 0;
    this.holeGimme = false;
    this.shotSlot = -1;
    this.record.length = 0;
    this.lie = this.testPutt ? course.surfaceAt(this.ballPos.x, this.ballPos.z) : `tee`;
    this.shotHistory = [];
    this.flightDots = [];
    const line = holeLine(hole);
    this.fly = { t: 0, duration: flyoverTime(line) };
    if (resume) {
      // where it was saved: the ball, its lie, the stroke and the shots so far; no flyover
      ball.place(resume.ball.x, resume.ball.z);
      this.stroke = resume.stroke;
      this.lie = resume.lie;
      this.shotHistory = resume.history;
      this.flow.go(`flyover`);
      this.fly.t = this.fly.duration;
      this.flow.go(`address`);
    } else {
      this.flow.go(`flyover`);
      // Arcade: the third hole of an act is its boss hole, said on the tee
      if (this.run && isBossHole(hole)) this.emit({ type: `banner`, text: `Boss hole`, seconds: CONFIG[`arcade.run`].bossBannerSeconds });
    }
    this.prepareShot();
  }

  /** Ready for the next shot: aim at the pin, pick the club, reset meter and golfer. */
  private prepareShot(): void {
    const p = this.ballPos,
      h = (x: number, z: number) => this.course.heightAt(x, z),
      edge = ellipseEdgeDistance(this.hole.green, p.x, p.z),
      pick = (d: number) => (this.run ? this.setSlot(autoSlot(this.run, this.lie, d, edge)) : void (this.clubIndex = autoClubIndex(this.lie, d, edge)));
    // the club for the distance as it plays (uphill longer, downhill shorter)
    pick(this.playsAsToPin());
    // at the pin when it is in reach; on a long hole down the fairway; round a dogleg no further
    // than its corner (and a club for that, when the one picked would fly through it)
    let aim = aimPoint(this.hole, p, this.club.carry, h);
    if (aim !== this.hole.pin && this.club.carry > 0) {
      const d = playsAsBetween(h, p, aim);
      if (d * CONFIG.flow.autoClubCarryFactor < this.club.carry * 0.9) {
        pick(d);
        aim = aimPoint(this.hole, p, this.club.carry, h);
      }
    }
    this.aimAt = aim;
    this.yaw = bearing(p, aim);
    this.meter.reset();
    this.setMeterRate();
    this.feel = null;
    this.swing = 0;
    this.takeStance();
    this.pressFeet();
    this.preview!.invalidate();
  }

  /** The meter for the club: with the putter, the putting fill rate and the putt's scale. */
  private setMeterRate(): void {
    const putting = this.putting;
    this.meter.rate = putting ? this.rules.puttPowerRate : CONFIG.meter.powerRate;
    this.meter.oneStep = putting && !this.rules.puttAccuracy;
    if (putting) {
      const dist = this.distToPin(),
        range = puttRange(this.rules, dist);
      this.putt = { range, pin: pinPower(range, dist), dist, oneStep: this.meter.oneStep };
    } else this.putt = null;
  }

  /** The golfer stands at the ball, facing the aim. */
  private takeStance(): void {
    const p = this.ballPos;
    this.stance = { x: p.x, z: p.z, yaw: this.yaw };
  }

  /** The golfer's feet and the ball press the grass flat while addressing. */
  private pressFeet(): void {
    this.emit({ type: `unpress` });
    const p = this.ballPos,
      d = yawDir(this.yaw),
      sx = -d.z,
      sz = d.x;
    for (const along of [-0.17, 0.17]) this.press(p.x - sx * 0.72 + d.x * along, p.z - sz * 0.72 + d.z * along, 0.22, 0.8, Infinity);
    this.press(p.x, p.z, 0.4, 1, Infinity);
  }

  // ---- The shot ---------------------------------------------------------------------------
  /** The meter finished: the downswing starts. */
  private swingDone(result: SwingResult): void {
    const c = this.run?.bag[this.slot],
      // Arcade: the club's accuracy zone (wider or narrower) reads the tap
      marker = c ? scaleMarker(result.marker, clubStats(this.run!, c)) : result.marker,
      grade = c && !this.meter.oneStep ? (Math.abs(marker) <= CONFIG.accuracy.perfect ? `perfect` : Math.abs(marker) <= CONFIG.accuracy.good ? `good` : `miss`) : result.grade,
      accuracy = this.meter.oneStep ? 0 : accuracyFromMarker(marker, this.club.id, this.lie);
    this.pending = { power: result.power, accuracy };
    this.shotMishit = grade === `miss` && !this.meter.oneStep;
    // a one-press putt has no strike to grade: the word is the strength it was hit at
    this.feel = this.meter.oneStep && this.putt ? { word: `${(result.power * this.putt.range).toFixed(1)} m putt`, cls: `` } : strikeFeel(grade, accuracy);
    this.flow.go(`downswing`);
    this.timer = 0;
    this.top = this.swing;
  }

  /** After impact the club eases out to the finish. */
  private followThrough(dt: number): void {
    const finish = POSE.followThrough * (this.putting ? POSE.puttFollowThroughScale : 1);
    if (this.swing > finish + 1e-3) this.swing = this.swing + (finish - this.swing) * (1 - Math.exp(-dt * POSE.followThroughRate));
  }

  /** Impact: the ball is launched. */
  private strike(): void {
    const ball = this.ball!,
      { power, accuracy } = this.pending!,
      launch = shotParams({ clubId: this.club.id, power, accuracy, lie: this.lie, aimYaw: this.yaw, putterRange: puttRange(this.rules, this.distToPin()), lies: this.rules.lies }),
      shot = this.run ? this.arcadeStrike(launch) : launch;
    this.shotHistory.push({ x: this.ballPos.x, z: this.ballPos.z });
    this.splits = [];
    this.splitRecords = [];
    // Arcade: the special ball struck flies its effect (specialBalls.ts)
    ball.launch({ ...shot, effect: this.run ? ballEffect(this.shotBall) : null });
    this.emit({ type: `strike`, power, putter: this.putting });
    // Arcade: the club coming through sets off a barrel within its reach
    this.hazards?.strike(this.stance, ball);
    this.emit({ type: `unpress` });
    this.press(this.ballPos.x, this.ballPos.z, 0.5, 1.2, 0.6);
    this.lastPress = null;
    this.flightDots = [];
    this.record.length = 0;
    this.recordT = 0;
    this.recordSample();
    // a putt rolls from the start
    this.flow.go(ball.phase === `roll` ? `rolling` : `flight`);
  }

  private onBallEvent(type: BallEvent, data: BallEventData): void {
    const v = this.ball!.velocity;
    // Arcade's special balls: the split at the apex, the boom on landing, a skip off the water
    if (type === `apex`) this.splitBall();
    if (type === `boom` && data) this.boomAt(data);
    if (type === `skip`) {
      this.emit({ type: `splash` });
      this.emit({ type: `banner`, text: `Skip!`, seconds: 0.8 });
    }
    if (type === `holed`) {
      this.emit({ type: `banner`, text: `In the hole!`, seconds: 1.5 });
      this.emit({ type: `cup` });
    }
    if (type === `water`) this.emit({ type: `splash` });
    if ((type === `flagstick` || type === `lip`) && data) this.emit({ type: `hit`, what: type, speed: data.speed ?? 0 });
    if (type === `tree`) {
      this.emit({ type: `tree`, part: data?.part, speed: Math.hypot(v.x, v.y, v.z) });
      // Arcade: a tree hit wears the club that played the shot (once a shot)
      if (this.run && this.shotSlot >= 0 && !this.shotTree) {
        this.shotTree = true;
        this.wearClub(`tree`, this.shotSlot);
      }
    }
    // (the mower's stripes are fairway to the ear)
    if ((type === `land` || type === `bounce`) && data) this.emit({ type: `land`, surface: data.surface!.startsWith(`stripe`) ? `fairway` : data.surface!, speed: data.speed ?? 0 });
    if (type === `lipout`) {
      this.emit({ type: `banner`, text: `Lip out!`, seconds: 1.2 });
      this.emit({ type: `lipout`, speed: Math.hypot(v.x, v.z) });
    }
    if (data) {
      if (type === `land` || type === `bounce`) {
        this.press(data.x, data.z, 0.7, 1, 1);
        this.lastPress = { x: data.x, z: data.z };
      }
      if (type === `stop`) this.press(data.x, data.z, 0.4, 1, Infinity);
    }
  }

  /** The ball settled: holed (result, then the replay), or penalties and the next shot. */
  private endShot(): void {
    const ball = this.ball!,
      phase = ball.phase,
      // knocked from rest by a hazard: no stroke was played (penalties still count)
      knocked = this.knocked;
    this.knocked = false;
    // Arcade: a tilting green tilts again after each putt
    if (this.putting) this.hazards?.afterPutt();
    if (phase === `holed`) {
      // the score first: whoever hears the flow go to holed reads it on the card (the autosave)
      this.scores[this.holeIndex] = knocked ? Math.max(1, this.stroke - 1) : this.stroke;
      if (this.run) this.runHoleDone();
      this.flow.go(`holed`);
      this.emit({ type: `banner`, text: resultName(this.stroke, this.hole.par), seconds: 2.5 });
      // the replay starts flow.scorecardDelayMs later
      this.timer = 0;
      return;
    }
    if (phase === `water`) {
      this.emit({ type: `banner`, text: `Water! +1 penalty`, seconds: 2 });
      this.stroke += knocked ? 1 : 2;
      const drop = waterDrop(this.course, ball.waterCrossing() || ball.lastSafe, ball.lastSafe);
      ball.place(drop.x, drop.z);
    } else if (phase === `ob`) {
      // out of bounds, or lost (ballStep): stroke and distance
      this.emit({ type: `banner`, text: ball.lost ? `Lost ball! +1` : `Out of bounds! +1`, seconds: 2 });
      this.stroke += knocked ? 1 : 2;
      ball.place(ball.lastSafe.x, ball.lastSafe.z);
    } else if (!knocked) this.stroke += 1;
    this.lie = this.surfaceAt(this.ballPos.x, this.ballPos.z);
    // Arcade: the putter broke with no spare: the run is over
    if (this.run && this.run.status === `over`) {
      this.flow.go(`runOver`);
      return;
    }
    // the maximum score (double par, penalties included) reached without holing: pick up
    if (mustPickUp(this.stroke - 1, this.hole.par, false)) {
      this.pickUp();
      return;
    }
    // the golfer walks from where he played to his stance at the ball
    const from = stanceFeet(this.stance, this.stance.yaw, this.swing, this.putting);
    this.prepareShot();
    // Arcade: the player walks there himself (roam); else the walk
    if (this.rules.difficulty === `arcade`) this.flow.go(this.startRoam(from) ? `roam` : `address`);
    else this.flow.go(this.startWalk(from) ? `walk` : `address`);
  }

  /** Picks up at the maximum score: the hole is scored at double par, then the card (no
   * replay: the last shot did not hole). */
  private pickUp(): void {
    const max = maxStrokes(this.hole.par);
    this.pickedUp = true;
    this.scores[this.holeIndex] = max;
    this.record.length = 0;
    if (this.run) this.runHoleDone();
    this.emit({ type: `banner`, text: `Picked up: max ${max}`, seconds: 2.5 });
    this.flow.go(`holed`);
    this.timer = 0;
  }

  // ---- The walk to the ball ---------------------------------------------------------------
  /** Sets out from `from` to the stance at the ball; false when already there (no walk). A
   * long walk speeds up so none takes more than flow.walkMaxTime. */
  private startWalk(from: XZ): boolean {
    const to = stanceFeet(this.stance, this.stance.yaw, this.swing, this.putting),
      dist = Math.hypot(to.x - from.x, to.z - from.z);
    if (dist < FLOW.walkMinDistance) return false; // already there: straight to address
    const speed = Math.max(FLOW.walkSpeed, dist / FLOW.walkMaxTime);
    this.walk = { from: { x: from.x, z: from.z }, to: { x: to.x, z: to.z }, yaw: bearing(from, to), dist, t: 0, dur: dist / speed, phase: 0, at: { x: from.x, y: 0, z: from.z } };
    this.walkStep(0);
    return true;
  }

  /** One step of the walk: along the line, the stride's phase from the distance covered (its
   * rate capped, so a hurried walk is quick steps, not a blur), a footstep each step. */
  private walkStep(dt: number): void {
    const w = this.walk!;
    w.t = Math.min(w.dur, w.t + dt);
    const f = w.t / w.dur,
      x = w.from.x + (w.to.x - w.from.x) * f,
      z = w.from.z + (w.to.z - w.from.z) * f,
      speed = w.dist / w.dur,
      stride = CONFIG.golfer.walk.stride,
      before = Math.floor(w.phase / Math.PI);
    w.phase += dt * Math.min((speed * Math.PI) / (2 * stride), FLOW.walkMaxCadence);
    if (Math.floor(w.phase / Math.PI) > before) this.emit({ type: `footstep`, surface: this.course.surfaceAt(x, z) });
    w.at = { x, y: this.groundAt(x, z), z };
    if (w.t >= w.dur) this.endWalk();
  }

  /** At the ball (or skipped): the golfer takes his stance. */
  private endWalk(): void {
    if (this.flow.state !== `walk`) return;
    this.walk = null;
    this.swing = 0;
    this.takeStance();
    this.flow.go(`address`);
  }

  // ---- Arcade: the free walk to the ball (roam.ts) ------------------------------------------
  /** The player's walking input for the next steps: a direction in the camera's frame (x right,
   * y away; up to 1) and run (input/: WASD or the arrows, the left stick, the touch stick). */
  setMove(input: RoamInput): void {
    this.move = input;
  }

  /** The ground the golfer walks on (this hole's; a moving green's height now). */
  private roamWorld(): RoamWorld {
    const c = this.course;
    if (this.roamWorldCache?.course !== c)
      this.roamWorldCache = { course: c, world: { heightAt: (x, z) => this.groundAt(x, z), surfaceAt: c.surfaceAt, trees: c.rocks?.length ? [...c.trees, ...c.rocks.map(r => ({ x: r.x, z: r.z, trunkRadius: r.r * 0.85 }))] : c.trees } };
    return this.roamWorldCache.world;
  }

  /** Sets out from `from` (where he played from) facing the ball; false when he is already
   * within reach of it (straight to address). */
  private startRoam(from: XZ): boolean {
    const p = this.ballPos;
    if (Math.hypot(p.x - from.x, p.z - from.z) <= WALK.reachBall) return false;
    this.roam = createRoam(from, bearing(from, p));
    return true;
  }

  /** Space, Enter or the button while roaming: at the ball, address it; walking there on "To
   * ball", be there now; else set off "To ball". */
  roamConfirm(): void {
    const r = this.roam;
    if (this.flow.state !== `roam` || !r) return;
    if (r.auto || this.nearBall) this.endRoam();
    else this.toBall();
  }

  /** "To ball" (T, the button): the golfer walks straight to his stance at the ball; again: be
   * there now. */
  toBall(): void {
    const r = this.roam;
    if (this.flow.state !== `roam` || !r) return;
    if (r.auto) {
      this.endRoam();
      return;
    }
    startAuto(r, stanceFeet(this.stance, this.stance.yaw, 0, this.putting));
  }

  /** One step of the roam: the walk (and its footsteps), the pace clock; at the ball after "To
   * ball", or stopped within reach of it, the stance. */
  private roamStep(dt: number): void {
    const r = this.roam!;
    if (stepRoam(r, this.move, this.roamWorld(), dt)) this.emit({ type: `footstep`, surface: this.course.surfaceAt(r.x, r.z) });
    const moving = this.move.x !== 0 || this.move.y !== 0;
    if (r.auto ? r.auto.t >= r.auto.dur : !r.knock && !moving && this.nearBall && roamSpeed(r) < WALK.stopSpeed) this.endRoam();
  }

  /** At the ball: the golfer takes his stance (any waiting repair kit goes on the most worn
   * club). */
  private endRoam(): void {
    if (this.flow.state !== `roam`) return;
    this.roam = null;
    this.settleRepairs();
    this.swing = 0;
    this.takeStance();
    this.flow.go(`address`);
  }

  /** Knocks the golfer (an enemy; a barrel's blast while he walks) toward `dir` (radians, the
   * game's yaw, 0 toward -z; or a direction on the ground) at `strength` m/s, staggering for
   * arcade.walk.knock.seconds. Roaming or in a fight off the roam he is pushed through the
   * roam (trees and water stop him); on the walk or in a fight off it the walk's knock moves
   * him (the walk waits, then goes on from where he lands); at the ball it is only the
   * stagger. Drops nothing. The one knock for the whole game (both signatures). */
  knockGolfer(dir: number | XZ, strength: number): void {
    const yaw = knockHeading(dir),
      K = WALK.knock,
      push = Math.max(0, strength),
      f = this.flow;
    if (this.roam && f.is(`roam`, `combat`)) knockRoam(this.roam, yaw, push, K.seconds);
    else this.golferKnock = startKnock(yaw, push, K.seconds);
    this.knockT = K.seconds;
    const b = this.golfer;
    // the view's stagger (the same as a blast's)
    this.emit({ type: `hazard`, event: { type: `knock`, id: `golfer`, x: b.x - Math.sin(yaw), z: b.z + Math.cos(yaw), seconds: K.seconds } });
  }

  /** How far through a knock's stagger he is: 0 none, else (0, 1] of it left (the views'
   * stagger). */
  get stagger(): number {
    return this.knockT > 0 ? this.knockT / WALK.knock.seconds : 0;
  }

  /** The golfer's body this step (Session.golfer): the roam, the walk, a fight (he stands where
   * the fight found him, turned to the enemy), or his stance at the ball (address and after). */
  private updateBody(dt: number): void {
    this.knockT = Math.max(0, this.knockT - dt);
    const b = this.golfer,
      r = this.roam,
      w = this.walk,
      f = this.flow,
      knocked = this.knockT > 0 || !!this.golferKnock || !!r?.knock;
    if (f.state === `roam` && r) {
      const speed = roamSpeed(r);
      b.x = r.x;
      b.z = r.z;
      b.heading = r.heading;
      b.speed = speed;
      b.state = knocked ? `knocked` : speed < 0.05 ? `idle` : r.running ? `running` : `walking`;
    } else if (f.state === `walk` && w) {
      b.x = w.at.x;
      b.z = w.at.z;
      b.heading = w.yaw;
      if (!this.golferKnock) {
        b.speed = w.dist / Math.max(1e-6, w.dur);
        b.state = knocked ? `knocked` : b.speed > WALK.walkSpeed * 1.2 ? `running` : `walking`;
      }
    } else if (f.state === `combat`) {
      if (r) {
        b.x = r.x;
        b.z = r.z;
        b.speed = roamSpeed(r);
      } else if (!this.golferKnock) b.speed = 0;
      b.state = knocked ? `knocked` : `idle`;
    } else if (this.ball) {
      // at the ball (address, the swing) and after it until he walks: his stance at the ball
      // (the ball's spot, as the hazards have him)
      b.x = this.stance.x;
      b.z = this.stance.z;
      b.heading = this.stance.yaw;
      b.speed = 0;
      b.state = knocked ? `knocked` : f.is(`address`, `swing`, `downswing`) ? `address` : `idle`;
    }
  }

  /** A hole entity's moment: a pickup gives the run its reward; a blast that reaches the golfer
   * while he walks knocks him back; the views hear every one. */
  private onEntityEvent(event: EntityEvent): void {
    if (event.type === `pickup`) this.collect(event);
    else if (event.type === `knock`) {
      // the stagger (the views'), and roaming the push
      this.knockT = Math.max(this.knockT, event.seconds);
      const r = this.roam;
      if (r) knockRoam(r, Math.atan2(r.x - event.x, -(r.z - event.z)), WALK.knock.fromBlast, event.seconds);
    }
    this.emit({ type: `hazard`, event });
  }

  /** A pickup collected (pickups.ts): the run's reward through its own functions, and a toast. */
  private collect(e: Extract<EntityEvent, { type: 'pickup' }>): void {
    const r = this.run;
    if (!r) {
      // Arcade without a run (the test holes): nothing to add to
      this.emit({ type: `pickup`, kind: e.kind, text: `Found: ${e.kind.replace(`_`, ` `)}` });
      return;
    }
    const gain = collectPickup(r, e.kind, e.item);
    this.setRun(gain.run);
    if (gain.repairWaiting) this.repairWaiting++;
    this.emit({ type: `pickup`, kind: e.kind, text: gain.text });
  }

  // ---- Arcade: the split and boom balls ----------------------------------------------------
  /** The split ball at its apex: two side balls (specialBalls.ts splitBalls) fly on beside it,
   * each with its own recording from here. */
  private splitBall(): void {
    const ball = this.ball!,
      sides = splitBalls(ball);
    for (const c of sides) {
      c.wind = { ...this.wind };
      c.onEvent = (type, data) => {
        if ((type === `land` || type === `bounce`) && data) this.emit({ type: `land`, surface: data.surface!, speed: data.speed ?? 0 });
        if (type === `water`) this.emit({ type: `splash` });
        if (type === `holed`) this.emit({ type: `cup` });
      };
    }
    this.splits = sides;
    this.splitRecords = sides.map(() => this.record.map(q => ({ ...q })));
    this.emit({ type: `banner`, text: `Split!`, seconds: 1 });
  }

  /** The split's balls have all stopped: the player keeps the best (holed, else nearest the
   * pin; a lost ball, water or out of bounds last); the others fade where they are. */
  private resolveSplit(): void {
    const all = [this.ball!, ...this.splits],
      pin = this.hole.pin,
      i = bestOf(
        all.map(b => ({ phase: b.phase === `rest` && isLostBall(this.course, b.position) ? `ob` : b.phase, position: b.position })),
        pin,
      );
    if (i > 0) {
      const kept = all[i],
        main = this.ball!;
      kept.onEvent = main.onEvent;
      this.ball = kept;
      const rec = this.splitRecords[i - 1];
      this.record.length = 0;
      this.record.push(...rec);
      if (kept.phase === `holed`) {
        this.emit({ type: `banner`, text: `In the hole!`, seconds: 1.5 });
        this.emit({ type: `cup` });
      }
    }
    for (const b of all) if (b !== this.ball && b.phase !== `holed` && b.phase !== `water`) this.splitFade.push({ x: b.position.x, y: b.position.y, z: b.position.z, t: 0 });
    this.splits = [];
    this.splitRecords = [];
  }

  /** The boom ball's first landing: the hazards (and enemies) round it go off or are cleared
   * (HazardField.boom); the enemies branch hears it as a `boom` event. */
  private boomAt(at: XYZ): void {
    const radius = WALK.balls.boom.radius,
      hit = this.hazards ? this.hazards.boom(at, radius) : [];
    this.emit({ type: `banner`, text: `Boom!`, seconds: 1.2 });
    this.emit({ type: `boom`, x: at.x, z: at.z, radius, hit });
  }

  // ---- The replay of the holing shot ------------------------------------------------------
  // Every shot's ball positions are recorded step by step (with the simulation's time); after
  // the ball drops, the shot plays again at flow.replaySpeed, then the scorecard.
  private recordSample(): void {
    const p = this.ballPos;
    this.record.push({ t: this.recordT, x: p.x, y: p.y, z: p.z, air: this.ball!.phase === `flight` });
  }

  private startReplay(): void {
    if (!this.flow.is(`holed`, `card`, `finished`)) return;
    const record = this.record;
    if (record.length < 2) {
      this.showCard();
      return;
    }
    const first = record[0],
      end = record[record.length - 1].t;
    this.replay = { t: 0, end, rate: Math.max(FLOW.replaySpeed, end / FLOW.replayMaxTime), pos: { x: first.x, y: first.y, z: first.z }, air: false };
    this.swing = 0; // the golfer strikes again, from impact
    this.flow.go(`replay`);
  }

  /** One step of the replay: the ball where the recording had it at the replay's time. */
  private replayStep(dt: number): void {
    const r = this.replay!,
      record = this.record;
    r.t += dt * r.rate;
    this.followThrough(dt * r.rate);
    const t = Math.min(r.t, r.end);
    let i = 1;
    while (i < record.length - 1 && record[i].t < t) i++;
    const a = record[i - 1],
      b = record[i],
      f = b.t > a.t ? Math.min(1, (t - a.t) / (b.t - a.t)) : 1;
    r.pos = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
    r.air = a.air;
    if (r.t >= r.end + FLOW.replayHold * r.rate) this.endReplay();
  }

  /** The replay is over (or skipped): the scorecard. */
  private endReplay(): void {
    if (this.flow.state !== `replay`) return;
    this.replay = null;
    this.showCard();
  }

  /** The scorecard after a hole; after the last, the final card. */
  private showCard(): void {
    this.flow.go(this.lastHole ? `finished` : `card`);
  }

  // ---- Arcade: the run (game/arcade/) -------------------------------------------------------
  /** The title card's Arcade choices: the next run's seed, starting bag and unlocks. */
  setArcade(opts: Partial<{ seed: number; bag: string; unlocks: string[]; daily: string | null; firstHole: number; noRun: boolean }>): void {
    this.arcade = { ...this.arcade, ...opts, unlocks: [...(opts.unlocks ?? this.arcade.unlocks)] };
  }

  /** The bag slot in hand, and its engine club. */
  private setSlot(slot: number): void {
    const c = this.run?.bag[slot];
    if (!c) return;
    this.slot = slot;
    this.clubIndex = CLUBS.findIndex(k => k.id === baseOf(c));
  }

  /** The run changed: kept, and the views told. */
  private setRun(r: RunState): void {
    this.run = r;
    this.emit({ type: `run` });
  }

  /** A new run from the title (or New run / Retry seed): its nine generated holes
   * (game/arcade/run.ts holeForRun), then hole 1, built behind the loading card unless it is
   * already the hole behind the title (?mode=arcade&gen=). */
  private beginRun(): void {
    this.rules = playRules(`arcade`);
    let r = createRun(this.arcade.seed, this.arcade.bag, this.arcade.unlocks, this.arcade.daily);
    // ?gen=<seed>&hole=<n> (checks): the run from hole n, once
    for (let n = 1; n < this.arcade.firstHole; n++) r = nextHole(r);
    this.arcade.firstHole = 1;
    this.setRun(r);
    this.holes = runHoles(r);
    this.scores = this.holes.map(() => null);
    this.menuIndex = 0;
    const index = r.holeNumber - 1;
    if (this.flow.state === `title` && this.holeIndex === index && this.course.hole === this.holes[index]) this.startHole();
    else this.buildHole(index);
  }

  /** The next hole's world is built behind the hole card, then worldReady() tees off. */
  private buildHole(index: number): void {
    this.walk = null;
    this.roam = null;
    this.attack = null;
    this.golferKnock = null;
    this.replay = null;
    this.holding = false;
    this.pending = null;
    this.meter.reset();
    this.flow.go(`loading`);
    this.holeIndex = index;
    this.course = buildCourse(this.holes[index]);
    this.emit({ type: `course` });
  }

  /** The club's stats feed the launch: carry (the speed), spin, the wind it feels; then the
   * swing wears it, the special ball is used up. */
  private arcadeStrike<L extends { speed: number; backspinRpm: number; sidespinRpm: number }>(launch: L): L {
    const r = this.run!,
      c = r.bag[this.slot];
    if (!c) return launch;
    const st = clubStats(r, c),
      putter = isPutter(c);
    this.ball!.wind = { x: this.wind.x * st.drift, z: this.wind.z * st.drift };
    this.shotSlot = this.slot;
    this.shotTree = false;
    this.shotLie = this.lie;
    this.shotFrom = { x: this.ballPos.x, z: this.ballPos.z };
    this.shotPutter = putter;
    // a special ball is used up when struck (not on a whiff: no speed to speak of)
    const struck = !!r.activeBall && launch.speed > WALK.balls.whiffSpeed;
    this.shotBall = struck ? r.activeBall : null;
    if (struck) this.setRun(useBall(r));
    if (this.shotMishit) this.holeMishits++;
    const cause: WearCause = this.lie === `bunker` ? `bunker` : this.shotMishit ? `mishit` : `swing`;
    this.wearClub(cause, this.slot, { mishit: this.shotMishit });
    return adjustLaunch(launch, st, putter);
  }

  /** The preview's launch as the club in hand's stats change it (Arcade). */
  private previewLaunch<L extends { speed: number; backspinRpm: number; sidespinRpm: number }>(launch: L): L {
    const r = this.run,
      c = r?.bag[this.slot];
    return c ? adjustLaunch(launch, clubStats(r!, c), isPutter(c)) : launch;
  }

  /** Wears a club in the bag (default the one in hand) for a cause (design/arcade-contracts.md
   * wear(): hazards and enemies call this, never the durability). A broken club leaves the bag;
   * the run is over with no putter left. Null outside a run. */
  wearClub(cause: WearCause, slot = this.slot, opts: { mishit?: boolean; scale?: number } = {}): WearOutcome | null {
    const r = this.run;
    if (!r || !r.bag[slot]) return null;
    const itemId = r.bag[slot].itemId,
      { run, outcome } = wearInRun(r, slot, cause, opts);
    if (!outcome) return null;
    if (outcome.broke) {
      // the slots after it move down one
      if (this.slot > slot) this.slot--;
      else if (this.slot === slot) this.slot = -1;
      if (this.shotSlot > slot) this.shotSlot--;
      else if (this.shotSlot === slot) this.shotSlot = -1;
    }
    this.setRun(run);
    this.emit({ type: `wear`, itemId, outcome });
    const name = clubItem(itemId).name;
    if (outcome.taped) this.emit({ type: `banner`, text: `Duct tape holds the ${name}!`, seconds: 1.8 });
    else if (outcome.snapped) this.emit({ type: `banner`, text: `${name} snapped!`, seconds: 2 });
    else if (outcome.broke) this.emit({ type: `banner`, text: `${name} broke!`, seconds: 2 });
    else if (outcome.state === `cracked` && outcome.club.durability + outcome.lost >= CONFIG[`arcade.items`].cracked) this.emit({ type: `banner`, text: `${name} cracked`, seconds: 1.4 });
    if (this.slot < 0 && this.flow.is(`address`) && run.bag.length) this.prepareShot();
    return outcome;
  }

  /** The gimme's reach: the rules', or a magnet putter's pull on a putt. */
  private gimmeRadius(): number {
    const r = this.run,
      c = r && this.shotPutter ? r.bag[this.shotSlot] : undefined;
    return c ? Math.max(this.rules.gimmeRadius, clubStats(r!, c).cupPull) : this.rules.gimmeRadius;
  }

  /** The hole is done (holed or picked up): the bank, coins and style. */
  private runHoleDone(): void {
    this.settleRepairs();
    const r = this.run!,
      strokes = this.scores[this.holeIndex] ?? this.stroke,
      holedShot = !this.pickedUp && !this.holeGimme,
      pin = this.hole.pin;
    this.setRun(
      finishHole(r, {
        strokes,
        par: this.hole.par,
        chipIn: holedShot && !this.shotPutter && this.shotLie !== `green` && strokes > 1,
        puttLength: holedShot && this.shotPutter ? Math.hypot(pin.x - this.shotFrom.x, pin.z - this.shotFrom.z) : 0,
        mishits: this.holeMishits,
        pickedUp: this.pickedUp,
      }),
    );
  }

  /** After a hole's card: the run is over, won, or on to the draft. */
  private runAfterCard(): void {
    const r = this.run!;
    this.menuIndex = 0;
    if (r.status === `over`) this.flow.go(`runOver`);
    else if (r.status === `won`) this.flow.go(`runWon`);
    else {
      this.setRun(openDraft(r));
      this.flow.go(`draft`);
    }
  }

  /** The run on to its next hole (after the draft, or the shop at an act's end). */
  private runOn(): void {
    const r = this.run!;
    if (this.flow.state === `draft` && actEnds(r)) {
      this.menuIndex = 0;
      this.setRun(openShop(r));
      this.flow.go(`shop`);
      return;
    }
    this.setRun(nextHole(r));
    this.buildHole(this.run!.holeNumber - 1);
  }

  /** How many choices the open menu has (offers, then Reroll and Leave in the shop). */
  private menuSize(): number {
    if (this.flow.is(`runOver`, `runWon`)) return 2;
    const n = this.run?.offers?.length ?? 0;
    return this.flow.state === `shop` ? n + 1 : n;
  }

  /** Moves the menu's highlight. */
  menuMove(step: number): void {
    const n = this.menuSize();
    if (!this.menuOpen || !n) return;
    this.menuIndex = (this.menuIndex + step + n) % n;
    this.emit({ type: `run` });
  }

  /** Chooses in the open menu: offer i (default the highlighted one); in the shop the last
   * choice is Leave; on the end screen New run or Retry seed. */
  menuChoose(i = this.menuIndex): void {
    const r = this.run;
    if (!r) return;
    const f = this.flow.state;
    if (f === `runOver` || f === `runWon`) {
      this.newRun(i === 1);
      return;
    }
    if (f === `draft`) {
      if (!r.offers?.[i]) return;
      this.setRun(pickDraft(r, i));
      this.runOn();
    } else if (f === `shop`) {
      if (i >= (r.offers?.length ?? 0)) this.menuLeave();
      else if (canBuy(r, i)) this.setRun(buy(r, i));
      else this.emit({ type: `banner`, text: `Can't buy that`, seconds: 1 });
    }
  }

  /** New offers for coins (the draft or the shop). */
  menuReroll(): void {
    const r = this.run;
    if (!r || !this.flow.is(`draft`, `shop`)) return;
    const next = reroll(r);
    if (next === r) this.emit({ type: `banner`, text: `Not enough coins`, seconds: 1 });
    else this.setRun(next);
  }

  /** Leaves the shop (or skips the draft, taking nothing). */
  menuLeave(): void {
    const r = this.run;
    if (!r) return;
    if (this.flow.state === `shop`) {
      this.setRun(leaveShop(r));
      this.runOn();
    } else if (this.flow.state === `draft`) {
      this.setRun(skipDraft(r));
      this.runOn();
    }
  }

  /** The action layer's input while a menu is open (input/router.ts): true when taken. */
  menuAction(a: Action): boolean {
    if (!this.menuOpen) return false;
    if (a === `aimLeft` || a === `clubUp`) this.menuMove(-1);
    else if (a === `aimRight` || a === `clubDown`) this.menuMove(1);
    else if (a === `swing` || a === `confirm`) this.menuChoose();
    else if (a === `unplayable`) this.menuReroll();
    else if (a === `skip`) {
      if (this.flow.state === `shop`) this.menuLeave();
    } else return false;
    return true;
  }

  /** A new run after one ends: a new seed (drawn from the last, so seeded runs stay seeded) or
   * the same seed again. */
  newRun(sameSeed = false): void {
    if (!this.run || !this.flow.is(`runOver`, `runWon`)) return;
    // a new seed is a random run; the same seed again keeps a daily run daily
    if (!sameSeed) this.arcade = { ...this.arcade, seed: 1 + Math.floor(seededStreams(this.run.seed)(`next-run`)() * CONFIG[`arcade.run`].seedMax), daily: null };
    else this.arcade = { ...this.arcade, seed: this.run.seed, daily: this.run.daily };
    this.beginRun();
  }

  /** The next special ball for the next shot (at address, the meter idle). */
  cycleBall(): void {
    if (!this.run || !this.canChooseBall()) return;
    this.setRun(cycleBall(this.run));
    this.preview?.refresh();
  }

  /** Whether the special ball may be changed now: walking to the ball, or at it with the meter
   * idle. */
  canChooseBall(): boolean {
    return this.flow.state === `roam` || (this.flow.state === `address` && this.meter.state === `idle`);
  }

  /** The inventory's choice: this special ball (owned) or the normal ball (null) for the next
   * shot. */
  selectBall(id: string | null): void {
    if (!this.run || !this.canChooseBall()) return;
    const next = chooseBall(this.run, id);
    if (next === this.run) return;
    this.setRun(next);
    this.preview?.refresh();
  }

  /** A waiting repair kit goes on bag slot `slot` (the inventory's choice). */
  chooseRepair(slot: number): void {
    const r = this.run;
    if (!r || this.repairWaiting <= 0 || !r.bag[slot]) return;
    this.repairWaiting--;
    this.setRun(repairClub(r, slot));
    this.emit({ type: `pickup`, kind: `repair`, text: `Repair kit: +${WALK.pickups.repair} to ${clubItem(r.bag[slot].itemId).name}` });
  }

  /** The repair kits still waiting go on the most worn clubs (the walk is over). */
  private settleRepairs(): void {
    for (; this.repairWaiting > 0 && this.run; this.repairWaiting--) {
      const worn = wornSlots(this.run);
      if (worn.length) this.setRun(repairClub(this.run, worn[0]));
    }
    this.repairWaiting = 0;
  }

  /** Continue run (the title): at the ball where it was saved, in the draft or the shop, or
   * at the tee of its hole. False when it cannot be done now. */
  resumeRun(save: RunSave): boolean {
    if (this.flow.state !== `title` || !this.ready) return false;
    const r = save.run,
      index = r.holeNumber - 1;
    this.difficulty = `arcade`;
    this.rules = playRules(`arcade`);
    this.arcade = { ...this.arcade, seed: r.seed, daily: r.daily };
    this.setRun(JSON.parse(JSON.stringify(r)) as RunState);
    this.holes = runHoles(r);
    this.scores = this.holes.map((_, i) => save.scores[i] ?? null);
    this.menuIndex = 0;
    if (save.phase !== `play`) {
      this.holeIndex = index;
      this.flow.go(save.phase);
      return true;
    }
    const at = save.at;
    // saved at a hole's end (the card): on to its draft
    if (!at && r.history.some(h => h.hole === r.holeNumber)) {
      this.holeIndex = index;
      this.setRun(openDraft(this.run!));
      this.flow.go(`draft`);
      return true;
    }
    if (at)
      return this.resume({ difficulty: `arcade`, hole: index, stroke: at.stroke, scores: [...this.scores], ball: at.ball, lie: at.lie, wind: at.wind, history: at.history });
    this.buildHole(index);
    return true;
  }

  /** Restart hole (the error card) in a run: the run as last saved, its hole again from the
   * tee (the hole's strokes forgotten; the run's bank, bag and coins as saved), or its draft
   * or shop again when it was saved there and is still open. False when it cannot be done in
   * place (loading, not built, or a menu that is not open now): the page is loaded again and
   * Continue run takes it up. */
  restartRunHole(save: RunSave): boolean {
    if (this.flow.state === `loading` || !this.ready) return false;
    const r = JSON.parse(JSON.stringify(save.run)) as RunState,
      index = r.holeNumber - 1;
    if (save.phase !== `play`) {
      if (this.flow.state !== save.phase || !this.run) return false;
      this.setRun(r);
      return true;
    }
    this.difficulty = `arcade`;
    this.rules = playRules(`arcade`);
    this.arcade = { ...this.arcade, seed: r.seed, daily: r.daily };
    this.run = r;
    this.holes = runHoles(r);
    this.scores = this.holes.map((_, i) => (i === index ? null : (save.scores[i] ?? null)));
    this.menuIndex = 0;
    this.slot = 0;
    this.shotBall = null;
    this.emit({ type: `run` });
    this.buildHole(index);
    return true;
  }

  /** The run as plain data for window.game: the run, its score, the club in hand and its
   * stats, the menu's highlight. */
  runSnapshot(): Record<string, unknown> | null {
    const r = this.run;
    if (!r) return null;
    const c = r.bag[this.slot];
    return {
      ...(JSON.parse(JSON.stringify(r)) as RunState),
      score: r.bank + r.coins + r.style,
      boss: isBossHole(this.hole),
      slopeArrows: this.slopeArrows,
      holeStyle: this.hole.style ?? `meadow`,
      slot: this.slot,
      menuIndex: this.menuIndex,
      shotBall: this.shotBall,
      hasPutter: hasPutter(r),
      stats: c ? clubStats(r, c) : null,
      runStats: runStats(r),
    };
  }

  // ---- Arcade: the enemies and combat (game/enemies/, docs/enemies.md) ----------------------
  /** A new hole's enemies: the host they see the hole through (what they may do and when),
   * the pressure's clock and the director of extra spawns. Nothing outside Arcade. */
  private setupEnemies(): void {
    this.attack = null;
    this.golferKnock = null;
    this.enemyMovedBall = false;
    const hz = this.hazards,
      mow = this.mow;
    if (!hz || !mow) {
      this.enemyHost = null;
      this.director = null;
      return;
    }
    const course = this.course,
      hole = course.hole,
      restCourse = { heightAt: hz.heightAt, surfaceAt: course.surfaceAt };
    const host = {
      aggressive: false,
      moving: false,
      ballRest: null as XZ | null,
      golfer: this.golfer,
      pin: { x: hole.pin.x, z: hole.pin.z },
      seed: hole.seed,
      surfaceAt: (x: number, z: number) => this.surfaceAt(x, z),
      restOk: (x: number, z: number) => {
        const s = this.surfaceAt(x, z);
        return s !== `water` && s !== `ob` && !isLostBall(course, { x, z }) && staysAtRest(restCourse, x, z, this.rules.surfaces);
      },
      knockGolfer: (dir: number, strength: number) => this.knockGolfer(dir, strength),
      moveBall: (x: number, z: number) => this.enemyMoveBall(x, z),
      wear: (cause: WearCause, scale?: number) => (this.wear ? this.wear(cause) : void this.wearClub(cause, this.slot, { scale })),
      line: holeLine(hole),
      halfWidth: hole.fairway.halfWidth,
      bounds: hole.bounds,
      mow,
      event: (e: EnemyEvent) => this.onEnemyEvent(e),
    };
    hz.entities.ctx.enemies = host;
    this.enemyHost = host;
    this.director = createDirector(hole.seed);
  }

  /** The pace clock (Session.pressure): seconds of play on the hole (not the flyover, its
   * cards or menus). */
  private paceClock(dt: number): void {
    if (this.flow.is(`address`, `swing`, `downswing`, `flight`, `rolling`, `settle`, `walk`, `roam`, `combat`)) this.paceT += dt;
  }

  /** What the enemies may do this step, set just before they step: attack only on the walk
   * (the roam, or the old walk) and in a fight; move (circle, chase, mow) also while a shot
   * flies, rolls or settles; never anything at address or in the swing, so a golf shot is never
   * interrupted. A ball at rest after a ghost shot is not theirs to touch (they cannot see
   * it). */
  private enemyFlags(): void {
    const host = this.enemyHost;
    if (!host) return;
    const f = this.flow;
    host.aggressive = f.is(`walk`, `roam`, `combat`);
    host.moving = host.aggressive || f.is(`flight`, `rolling`, `settle`);
    const b = this.ball;
    host.ballRest = b && b.phase === `rest` && this.shotBall !== `ball-ghost` ? b.position : null;
    this.updateBody(0);
  }

  /** After the enemies' step: a ball they moved (the lie, the club and the walk follow it), a
   * run their wear ended, a fight starting, and more enemies as the pressure rises. */
  private enemyPost(): void {
    const host = this.enemyHost,
      f = this.flow;
    if (!host) return;
    const roaming = f.is(`walk`, `roam`, `combat`);
    if (this.enemyMovedBall || (roaming && this.slot < 0 && !!this.run?.bag.length)) {
      const moved = this.enemyMovedBall;
      this.enemyMovedBall = false;
      if (moved) this.lie = this.surfaceAt(this.ballPos.x, this.ballPos.z);
      if (roaming) {
        // ready for the shot from the new lie (or with another club), and the walk goes there
        this.prepareShot();
        if (f.state === `walk` && !this.golferKnock && !this.startWalk(this.golfer)) this.endWalk();
        // "To ball" heads for the new stance
        if (this.roam?.auto) startAuto(this.roam, stanceFeet(this.stance, this.stance.yaw, 0, this.putting));
      }
    }
    if (this.run?.status === `over` && roaming) {
      f.go(`runOver`);
      return;
    }
    if (f.is(`walk`, `roam`) && engaged(this.hazards!.entities, this.golfer, false)) this.enterCombat();
    if (f.is(`walk`, `roam`, `combat`)) directorStep(this.director!, this.hazards!.entities, host, this.pressure, this.hole.style);
  }

  /** One step of a knock. */
  private knockStep(dt: number): void {
    const k = this.golferKnock!,
      f = this.flow;
    if (!f.is(`walk`, `combat`)) {
      this.golfer.state = `knocked`;
      if ((k.t -= dt) <= 0) this.golferKnock = null;
      return;
    }
    const more = stepKnock(this.golfer, k, dt, EN.knock.friction);
    this.knockT = Math.max(this.knockT, k.t);
    if (this.walk) this.walk.at = { x: this.golfer.x, y: this.groundAt(this.golfer.x, this.golfer.z), z: this.golfer.z };
    if (!more) {
      this.golferKnock = null;
      if (f.state === `walk`) this.resumeWalk();
    }
  }

  /** The walk goes on from where the golfer is now (after a knock, a fight): to the ball, or
   * straight to address when he is there already. */
  private resumeWalk(): void {
    const from = { x: this.golfer.x, z: this.golfer.z };
    // a fight off the roam: back to the roam, where he stands now
    const r = this.roam;
    if (r && this.flow.state === `combat`) {
      r.vx = r.vz = 0;
      r.heading = r.camYaw = this.golfer.heading;
      this.flow.go(`roam`);
      return;
    }
    if (this.flow.state === `walk`) {
      if (!this.startWalk(from)) this.endWalk();
      return;
    }
    this.walk = null;
    if (this.startWalk(from)) this.flow.go(`walk`);
    else {
      this.swing = 0;
      this.takeStance();
      this.flow.go(`address`);
    }
  }

  /** An enemy came into reach on the walk: the fight starts, the swing is an attack. */
  private enterCombat(): void {
    this.flow.go(`combat`);
    this.meter.reset();
    this.meter.rate = EN.combat.powerRate;
    this.meter.oneStep = false;
    this.putt = null;
    this.holding = false;
    this.attack = null;
    this.feel = null;
  }

  /** No enemy left in reach: the meter back to the club's, and on to the ball. */
  private leaveCombat(): void {
    this.attack = null;
    this.holding = false;
    this.feel = null;
    this.meter.reset();
    this.setMeterRate();
    this.resumeWalk();
  }

  /** The swing pressed in a fight: wind-up, then the tap. */
  private combatPress(): void {
    if (this.attack) return;
    this.holding = this.meter.state === `idle`;
    const result = this.meter.press();
    if (result) this.startAttack(result);
  }

  /** The club in hand's stats (Arcade), or none. */
  private handStats() {
    const c = this.run?.bag[this.slot];
    return c ? clubStats(this.run!, c) : undefined;
  }

  /** The tap: the attack's grade from its timing (the club's accuracy zone reads it). */
  private startAttack(result: SwingResult): void {
    const grade = gradeHit(result.marker, this.handStats());
    this.attack = { t: 0, grade, power: result.power, struck: false, target: null };
    this.feel = grade === `perfect` ? { word: `Perfect hit!`, cls: `perfect` } : grade === `good` ? { word: `Hit!`, cls: `` } : { word: `Whiff!`, cls: `miss` };
  }

  /** A step of the fight: he turns to the nearest enemy, the meter runs, an attack comes
   * through (landing at impactAt), and with no enemy left in reach he walks on. */
  private combatStep(dt: number): void {
    const C = EN.combat,
      g = this.golfer,
      world = this.hazards!.entities,
      r = this.roam;
    if (this.golferKnock) this.knockStep(dt);
    // a fight off the roam: a knock pushes him through the roam (trees and water stop him)
    if (r?.knock) {
      stepRoam(r, NO_MOVE, this.roamWorld(), dt);
      g.x = r.x;
      g.z = r.z;
    }
    const foe = nearestFoe(world, g, C.leaveRange - C.strikeRange);
    if (foe && !this.attack) {
      const want = Math.atan2(foe.body.x - g.x, -(foe.body.z - g.z)),
        d = Math.atan2(Math.sin(want - g.heading), Math.cos(want - g.heading)),
        turn = C.turnRate * dt;
      g.heading += Math.max(-turn, Math.min(turn, d));
    }
    const result = this.meter.update(dt);
    if (result) this.startAttack(result);
    const a = this.attack;
    if (a) {
      a.t += dt;
      if (!a.struck && a.t >= C.impactAt) this.strikeFoe(a);
      if (a.t >= C.swingTime) {
        this.attack = null;
        this.meter.reset();
      }
    }
    if (this.flow.state === `combat` && !this.attack && this.meter.state === `idle` && !this.golferKnock && !r?.knock && !engaged(world, g, true)) this.leaveCombat();
  }

  /** The club comes through: the nearest enemy in reach takes the hit (damage and knockback
   * from the club's combat stats, a stun on a perfect), the club wears (half on a perfect), a
   * beaten enemy pays its coins. A miss, or nobody in reach: a whiff. */
  private strikeFoe(a: Attack): void {
    a.struck = true;
    const g = this.golfer,
      foe = a.grade === `miss` ? null : nearestFoe(this.hazards!.entities, g, 0.3);
    if (!foe) {
      this.feel = { word: `Whiff!`, cls: `miss` };
      this.onEnemyEvent({ type: `whiff`, x: g.x, z: g.z });
      return;
    }
    const fx = hitEffect(a.grade, a.power, this.handStats()),
      beaten = applyHit(foe.body, g, fx);
    a.target = foe.id;
    this.onEnemyEvent({ type: `hit`, id: foe.id, x: foe.body.x, z: foe.body.z, grade: a.grade as `perfect` | `good`, defeated: beaten });
    if (this.wear) this.wear(`enemy`);
    else this.wearClub(`enemy`, this.slot, { scale: fx.wear });
    if (beaten) {
      const coins = EN.coins[foe.body.kind];
      this.addCoins(coins);
      this.onEnemyEvent({ type: `defeat`, id: foe.id, kind: foe.body.kind, x: foe.body.x, z: foe.body.z, coins });
    }
    if (this.run?.status === `over`) this.flow.go(`runOver`);
  }

  /** Coins into the run (a beaten enemy), times the run's coins factor. */
  private addCoins(n: number): void {
    if (!this.run) return;
    const r = cloneRun(this.run);
    r.coins += Math.round(n * runStats(r).coins);
    this.setRun(r);
  }

  /** An enemy moved the ball at rest (a gopher's carry, a plover's peck): no stroke. */
  private enemyMoveBall(x: number, z: number): void {
    this.ball?.place(x, z);
    this.enemyMovedBall = true;
  }

  /** An enemy's moment: to the views, and the banners it earns. */
  private onEnemyEvent(e: EnemyEvent): void {
    // beaten by a boom ball's blast: its coins (the club's hits pay in strikeFoe)
    if (e.type === `defeat` && e.blast) this.addCoins(e.coins);
    this.emit({ type: `enemy`, event: e });
    if (e.type === `moveBall`) this.emit({ type: `banner`, text: `A gopher moved your ball!`, seconds: 1.8 });
    else if (e.type === `peck` && e.ball) this.emit({ type: `banner`, text: `A plover pecked your ball!`, seconds: 1.6 });
    else if (e.type === `defeat`)
      this.emit({ type: `banner`, text: e.kind === `groundskeeper` ? `Groundskeeper stopped! +${e.coins} coins` : `${ENEMY_NAMES[e.kind]} beaten! +${e.coins}`, seconds: 1.6 });
  }

  /** Arcade's enemy side for window.game: the fight and the cuts (the golfer and the pressure
   * are the walk's, gameHook walkSnapshot). */
  enemySnapshot(): Record<string, unknown> {
    const r = (v: number) => Math.round(v * 1e4) / 1e4,
      g = this.golfer,
      a = this.attack;
    return {
      combat: this.flow.state === `combat` ? { attack: a ? { t: r(a.t), grade: a.grade, power: r(a.power), struck: a.struck, target: a.target } : null, feel: this.feel?.word ?? null } : null,
      mowed: this.mow?.cuts.length ?? 0,
    };
  }

  // ---- A step of the game -----------------------------------------------------------------
  /** Moves the game on by dt seconds. turn: the aim keys held, -1 to 1. */
  update(dt: number, turn = 0): void {
    this.time += dt;
    const f = this.flow;
    if (!this.ball || f.state === `loading`) return;
    this.arcadeStepped = false;
    if (f.state === `flyover` && this.fly.t >= this.fly.duration) f.go(`address`);
    if (f.is(`address`, `swing`)) {
      const meter = this.meter;
      if (turn && meter.state === `idle`) this.yaw += turn * dt * (this.putting ? FLOW.puttAimRate : FLOW.aimRate);
      const result = meter.update(dt);
      if (result) this.swingDone(result);
      if (meter.state === `power`) this.swing = meter.power * POSE.backswingPerPower * (this.putting ? POSE.puttBackswingScale : 1);
      this.takeStance();
      this.updatePreview();
    }
    if (this.hazards) this.paceClock(dt);
    if (f.state === `walk`) {
      // knocked: the walk waits while he staggers
      if (this.golferKnock) this.knockStep(dt);
      else this.walkStep(dt);
    }
    if (f.state === `roam` && this.roam) this.roamStep(dt);
    if (f.state === `combat`) this.combatStep(dt);
    else if (this.golferKnock && f.state !== `walk`) this.knockStep(dt);
    if (f.state === `holed`) {
      this.timer += dt;
      if (this.timer * 1000 >= FLOW.scorecardDelayMs) {
        if (this.pickedUp) this.showCard();
        else this.startReplay();
      }
    }
    if (f.state === `replay`) this.replayStep(dt);
    if (f.state === `downswing`) {
      this.timer += dt;
      const k = Math.min(1, this.timer / FLOW.downswingTime);
      this.swing = this.top * (1 - k * k);
      if (k >= 1) this.strike();
    }
    if (f.is(`flight`, `rolling`, `settle`)) this.ballStep(dt);
    // the flyover's camera runs on this clock
    if (f.state === `flyover`) this.fly.t += dt;
    // Arcade: the hazards and the green move on whatever the ball is doing
    if (this.hazards && !this.arcadeStepped) {
      this.enemyFlags();
      this.hazards.advance(dt, this.ball, false, this.golferBody(), this.wind);
    }
    if (this.hazards) {
      this.afterHazards();
      this.enemyPost();
    }
    // the split balls not kept fade away
    if (this.splitFade.length) {
      for (const q of this.splitFade) q.t += dt;
      this.splitFade = this.splitFade.filter(q => q.t < WALK.balls.split.fadeSeconds);
    }
    this.updateBody(dt);
  }

  /** Arcade, after the hazards' step: a ball at rest that a blast knocked is played on (no
   * stroke: from the flyover, address, the walk or the swing it flies; in settle the shot
   * goes on); one the turntable carried takes the golfer's stance with it at address. */
  private afterHazards(): void {
    const f = this.flow,
      ball = this.ball!;
    if (this.hazards!.takeKnock() && ball.phase !== `rest` && f.is(`flyover`, `address`, `swing`, `walk`, `roam`, `settle`, `combat`)) {
      if (!f.is(`settle`)) {
        this.knocked = true;
        this.walk = null;
        this.roam = null;
        this.attack = null;
        if (f.is(`combat`)) this.setMeterRate();
        this.holding = false;
        this.pending = null;
        this.meter.reset();
        this.shotSlot = -1;
        this.shotBall = null;
      }
      this.emit({ type: `banner`, text: `Knocked by the blast!`, seconds: 1.6 });
      f.go(`flight`);
      this.timer = 0;
      return;
    }
    const st = this.stance,
      p = this.ballPos;
    if (f.state === `address` && this.meter.state === `idle` && Math.hypot(p.x - st.x, p.z - st.z) > 0.01) {
      // turned round the cup: stand at the ball again, the aim as it was
      this.takeStance();
      this.preview!.invalidate();
    }
  }

  /** Arcade: where the golfer is for the hazards (walking, or standing at the ball). */
  private golferBody(): EntityGolfer | null {
    const reach = CONFIG.arcade.hazards.barrel.golferReach;
    if (this.flow.state === `walk` && this.walk) return { x: this.walk.at.x, z: this.walk.at.z, reach };
    if (this.flow.state === `roam` && this.roam) return { x: this.roam.x, z: this.roam.z, reach };
    if (this.flow.state === `combat`) return { x: this.golfer.x, z: this.golfer.z, reach };
    if (this.flow.is(`address`, `swing`, `downswing`, `flight`, `rolling`, `settle`)) return { x: this.stance.x, z: this.stance.z, reach };
    return null;
  }

  /** The preview at address: the idle full swing previews full power, a putt the strength
   * that reaches the hole on a flat green. */
  private updatePreview(): void {
    const meter = this.meter;
    // a moving green: the runs go stale as it moves, so they are made afresh now and then
    if (this.hazards?.timedGreen && this.time - this.previewAt >= CONFIG.arcade.greens.previewRefresh) {
      this.previewAt = this.time;
      this.preview!.refresh();
    }
    this.preview!.update({
      from: this.ballPos,
      clubId: this.club.id,
      lie: this.lie,
      yaw: this.yaw,
      meterState: meter.state,
      power: meter.state === `idle` ? (this.putt ? this.putt.pin : 1) : meter.power,
      time: this.time,
    });
  }

  /** The ball in flight, rolling or settling. */
  private ballStep(dt: number): void {
    const f = this.flow,
      ball = this.ball!;
    this.followThrough(dt);
    if (this.hazards) {
      // Arcade: the ball a substep at a time among the hazards
      this.enemyFlags();
      this.hazards.advance(dt, ball, f.is(`flight`, `rolling`), this.golferBody(), this.wind);
      this.arcadeStepped = true;
    } else ball.step(dt);
    // the split ball's side balls (plain balls; the hazards act on the middle one only)
    for (let i = 0; i < this.splits.length; i++) {
      const b = this.splits[i];
      b.step(dt);
      if (f.is(`flight`, `rolling`)) this.splitRecords[i].push({ t: this.recordT + dt, x: b.position.x, y: b.position.y, z: b.position.z, air: b.phase === `flight` });
    }
    if (f.is(`flight`, `rolling`)) {
      this.recordT += dt;
      this.recordSample();
    }
    const p = ball.position;
    if (ball.phase === `roll` && (!this.lastPress || Math.hypot(p.x - this.lastPress.x, p.z - this.lastPress.z) > 0.3)) {
      this.press(p.x, p.z, 0.3, 0.8, 0.9);
      this.lastPress = { x: p.x, z: p.z };
    }
    const last = this.flightDots[this.flightDots.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 5) this.flightDots.push({ x: p.x, z: p.z });
    const moving = f.is(`flight`, `rolling`);
    if (moving && SHOT_OVER.has(ball.phase) && this.splits.every(b => SHOT_OVER.has(b.phase))) {
      // a split: the best of the three is the ball in play now
      if (this.splits.length) this.resolveSplit();
      this.ballOver();
    } else if (moving && !SHOT_OVER.has(ball.phase)) {
      // in the air (or bouncing) or along the ground
      const along = ball.phase === `roll`;
      if (along !== (f.state === `rolling`)) f.go(along ? `rolling` : `flight`);
    }
    if (f.state === `settle`) {
      this.timer += dt;
      if (this.timer > FLOW.settleTime) this.endShot();
    }
  }

  /** The ball in play stopped (at rest, in the cup, the water or out of bounds): lost or a
   * gimme first, then the settle. */
  private ballOver(): void {
    const ball = this.ball!;
    // a ball at rest that cannot be found (deep in the woods): lost, stroke and distance
    if (ball.phase === `rest` && isLostBall(this.course, ball.position)) ball.declareLost();
    // a gimme: at rest close enough to the cup, it is holed and the tap-in counted
    else if (ball.phase === `rest` && isGimme(ball.position, this.hole.pin, this.gimmeRadius())) {
      ball.holeOut();
      this.holeGimme = true;
      this.stroke += 1;
      this.emit({ type: `banner`, text: `Gimme`, seconds: 1.4 });
      this.emit({ type: `cup` });
    }
    this.flow.go(`settle`);
    this.timer = 0;
  }
}
