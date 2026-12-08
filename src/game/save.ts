// Save data: the round in progress (so a closed tab, a crash or a lost GPU can carry on where
// the ball lay), the best rounds and lifetime stats. Pure: parse, validate, migrate and update
// functions over plain objects, and a small storage adapter so the browser's localStorage and
// a test's memory look the same. Corrupt, foreign or old data never throws: whatever cannot be
// read is dropped and replaced by a fresh default, field by field where it can be.
//
// Schema history (docs/robustness.md):
//   v1  { version: 1, round: { hole, stroke, scores, difficulty, ball: [x, z], lie } | null,
//         roundsPlayed, best: { casual?: number, real?: number } }
//       The first schema, written on this branch before stats and putts were added; it never
//       shipped, and the migration from it exists so the path is exercised from day one.
//   v2  the current SaveData below. Arcade added `run` (the run in progress) and `meta` (unlocks
//       and run stats) to v2 without a version step: both are optional on read, so a v2 save
//       from before Arcade reads as no run and a fresh meta (game/arcade/meta.ts).
import { emptyMeta, validMeta, validRunSave, type MetaSave, type RunSave } from './arcade/meta';
import type { Difficulty } from './difficulty';
import type { Surface, XZ } from './types';

/** The schema version this build writes. */
export const SAVE_VERSION = 2;

const DIFFICULTIES: readonly Difficulty[] = [`casual`, `real`];
const LIES: readonly Surface[] = [`tee`, `fairway`, `rough`, `bunker`, `green`, `water`, `ob`];
/** How many best rounds are kept, across difficulties. */
export const BEST_ROUNDS_KEPT = 5;

/** The round being played, saved whenever the ball is at rest and the golfer at address. */
export interface RoundSave {
  difficulty: Difficulty;
  /** Index of the hole being played (0-based). */
  hole: number;
  /** The stroke about to be played (1 on the tee). */
  stroke: number;
  /** Strokes per hole so far (null: not finished). */
  scores: (number | null)[];
  /** Strokes played with the putter per hole (null: not started). */
  putts: (number | null)[];
  ball: XZ;
  lie: Surface;
  wind: XZ;
  /** Where each shot this hole was played from (the minimap's history). */
  history: XZ[];
  /** When it was saved (ms since 1970). */
  savedAt: number;
}

/** A finished round, for the best-rounds list. */
export interface BestRound {
  difficulty: Difficulty;
  strokes: number;
  toPar: number;
  date: number;
}

export interface SaveStats {
  roundsPlayed: number;
  holesPlayed: number;
  holesInOne: number;
  /** Putter strokes over all finished holes (average = putts / holesPlayed). */
  putts: number;
  /** Fewest strokes for a full round, per difficulty. */
  bestByDifficulty: Partial<Record<Difficulty, number>>;
}

export interface SaveData {
  version: typeof SAVE_VERSION;
  round: RoundSave | null;
  best: BestRound[];
  stats: SaveStats;
  /** The Arcade run in progress (Continue run), or null. */
  run: RunSave | null;
  /** Arcade's unlocks and run stats. */
  meta: MetaSave;
}

/** A fresh save: no round, no history. */
export function emptySave(): SaveData {
  return {
    version: SAVE_VERSION,
    round: null,
    best: [],
    stats: { roundsPlayed: 0, holesPlayed: 0, holesInOne: 0, putts: 0, bestByDifficulty: {} },
    run: null,
    meta: emptyMeta(),
  };
}

// ---- Validation ---------------------------------------------------------------------------
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === `object` && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === `number` && Number.isFinite(v);
const isCount = (v: unknown): v is number => isNum(v) && v >= 0 && Number.isInteger(v);
const isXZ = (v: unknown): v is XZ => isObj(v) && isNum(v.x) && isNum(v.z) && Math.abs(v.x) < 1e5 && Math.abs(v.z) < 1e5;
const isDifficulty = (v: unknown): v is Difficulty => DIFFICULTIES.includes(v as Difficulty);
const count = (v: unknown, fallback = 0) => (isCount(v) ? v : fallback);

/** A hole's strokes or putts list: numbers or null, nothing else. */
function holeList(v: unknown, holes: number | null): (number | null)[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 18) return null;
  if (holes !== null && v.length !== holes) return null;
  return v.every(s => s === null || (isCount(s) && s > 0 && s < 100)) ? (v as (number | null)[]) : null;
}

/** The round, if every field holds up (a half-valid round is worse than none). */
export function validRound(v: unknown, holes: number | null = null): RoundSave | null {
  if (!isObj(v)) return null;
  const scores = holeList(v.scores, holes);
  if (!scores) return null;
  const putts = Array.isArray(v.putts) && v.putts.length === scores.length && v.putts.every(p => p === null || isCount(p)) ? (v.putts as (number | null)[]) : scores.map(() => null);
  if (!isDifficulty(v.difficulty) || !isCount(v.hole) || v.hole >= scores.length) return null;
  if (!isCount(v.stroke) || v.stroke < 1 || v.stroke > 99) return null;
  if (!isXZ(v.ball) || !LIES.includes(v.lie as Surface)) return null;
  // the hole being played has no score yet; every hole before it has one
  if (scores[v.hole] !== null || scores.slice(0, v.hole).some(s => s === null)) return null;
  const wind = isXZ(v.wind) ? { x: v.wind.x, z: v.wind.z } : { x: 0, z: 0 };
  const history = Array.isArray(v.history) ? v.history.filter(isXZ).slice(0, 100).map(p => ({ x: p.x, z: p.z })) : [];
  return {
    difficulty: v.difficulty,
    hole: v.hole,
    stroke: v.stroke,
    scores: [...scores],
    putts: [...putts],
    ball: { x: v.ball.x, z: v.ball.z },
    lie: v.lie as Surface,
    wind,
    history,
    savedAt: isNum(v.savedAt) ? v.savedAt : 0,
  };
}

function validBest(v: unknown): BestRound[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((b): b is Obj => isObj(b) && isDifficulty(b.difficulty) && isCount(b.strokes) && b.strokes > 0 && isNum(b.toPar))
    .map(b => ({ difficulty: b.difficulty as Difficulty, strokes: b.strokes as number, toPar: b.toPar as number, date: isNum(b.date) ? b.date : 0 }))
    .sort((a, b) => a.toPar - b.toPar || a.date - b.date)
    .slice(0, BEST_ROUNDS_KEPT);
}

function validStats(v: unknown): SaveStats {
  const s = isObj(v) ? v : {},
    best: Partial<Record<Difficulty, number>> = {};
  if (isObj(s.bestByDifficulty)) for (const d of DIFFICULTIES) if (isCount(s.bestByDifficulty[d]) && (s.bestByDifficulty[d] as number) > 0) best[d] = s.bestByDifficulty[d] as number;
  return { roundsPlayed: count(s.roundsPlayed), holesPlayed: count(s.holesPlayed), holesInOne: count(s.holesInOne), putts: count(s.putts), bestByDifficulty: best };
}

// ---- Migration ----------------------------------------------------------------------------
/** v1 -> v2: the ball was an [x, z] pair; no putts, wind, history, best list or hole stats. */
function migrateV1(v: Obj): Obj {
  const r = isObj(v.round) ? v.round : null,
    ball = r && Array.isArray(r.ball) && r.ball.length === 2 ? { x: r.ball[0], z: r.ball[1] } : null;
  return {
    version: 2,
    round: r && ball ? { ...r, ball, wind: { x: 0, z: 0 }, history: [] } : null,
    best: [],
    stats: { roundsPlayed: v.roundsPlayed, holesPlayed: 0, holesInOne: 0, putts: 0, bestByDifficulty: v.best },
  };
}

/** Each step takes version n to n + 1. */
const MIGRATIONS: Record<number, (v: Obj) => Obj> = { 1: migrateV1 };

/** Any stored object up to the current version; null when it cannot get there. */
export function migrate(v: unknown): Obj | null {
  if (!isObj(v) || !isCount(v.version)) return null;
  let cur: Obj = v;
  while ((cur.version as number) < SAVE_VERSION) {
    const step = MIGRATIONS[cur.version as number];
    if (!step) return null;
    try {
      cur = step(cur);
    } catch {
      return null;
    }
  }
  return cur.version === SAVE_VERSION ? cur : null; // a newer build's save: not ours to read
}

/** Reads stored text into a save, never throwing: anything unreadable becomes the default.
 * `holes`: the course's hole count, so a round saved for another course is dropped. */
export function parseSave(raw: string | null | undefined, holes: number | null = null): SaveData {
  if (!raw) return emptySave();
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return emptySave();
  }
  const v = migrate(json);
  if (!v) return emptySave();
  return { version: SAVE_VERSION, round: validRound(v.round, holes), best: validBest(v.best), stats: validStats(v.stats), run: validRunSave(v.run), meta: validMeta(v.meta) };
}

export function serializeSave(s: SaveData): string {
  return JSON.stringify(s);
}

// ---- Updates (pure: each returns a new save) ----------------------------------------------
/** The round as it stands at address. */
export function withRound(s: SaveData, round: RoundSave | null): SaveData {
  return { ...s, round };
}

/** The Arcade run as it stands (null: none to continue). */
export function withRun(s: SaveData, run: RunSave | null): SaveData {
  return { ...s, run };
}

/** Arcade's meta updated. */
export function withMeta(s: SaveData, f: (m: MetaSave) => MetaSave): SaveData {
  return { ...s, meta: f(s.meta) };
}

/** The round restarted at the tee of its hole: stroke 1, no history; scores kept. */
export function restartHole(round: RoundSave, tee: XZ): RoundSave {
  const putts = [...round.putts];
  putts[round.hole] = null;
  return { ...round, stroke: 1, ball: { x: tee.x, z: tee.z }, lie: `tee`, history: [], putts };
}

/** A hole finished: hole stats. */
export function recordHole(s: SaveData, strokes: number, putts: number): SaveData {
  const st = s.stats;
  return {
    ...s,
    stats: { ...st, holesPlayed: st.holesPlayed + 1, holesInOne: st.holesInOne + (strokes === 1 ? 1 : 0), putts: st.putts + Math.max(0, putts) },
  };
}

/** A round finished: rounds played, best score for its difficulty, the best-rounds list; the
 * round in progress cleared. */
export function recordRound(s: SaveData, difficulty: Difficulty, strokes: number, par: number, date: number): SaveData {
  const st = s.stats,
    prev = st.bestByDifficulty[difficulty],
    best = validBest([...s.best, { difficulty, strokes, toPar: strokes - par, date }]);
  return {
    ...s,
    round: null,
    best,
    stats: { ...st, roundsPlayed: st.roundsPlayed + 1, bestByDifficulty: { ...st.bestByDifficulty, [difficulty]: prev === undefined ? strokes : Math.min(prev, strokes) } },
  };
}

/** Average putts per finished hole (null before any). */
export function averagePutts(s: SaveData): number | null {
  return s.stats.holesPlayed ? s.stats.putts / s.stats.holesPlayed : null;
}

// ---- Storage ------------------------------------------------------------------------------
/** Where the save text lives. */
export interface SaveStorage {
  read(): string | null;
  write(text: string): void;
}

/** localStorage under a key; a refused storage (private window, file page) reads nothing and
 * drops writes, so the game plays on without saving. */
export function localSaveStorage(key: string, ls: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === `undefined` ? null : localStorage): SaveStorage {
  return {
    read() {
      try {
        return ls?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    write(text) {
      try {
        ls?.setItem(key, text);
      } catch {
        // full or refused: not kept
      }
    },
  };
}

/** In memory (tests). */
export function memorySaveStorage(initial: string | null = null): SaveStorage & { text: string | null } {
  const m = {
    text: initial,
    read: () => m.text,
    write: (t: string) => {
      m.text = t;
    },
  };
  return m;
}

/** A save bound to a storage: load once, update and write through. */
export class SaveStore {
  data: SaveData;
  constructor(
    private storage: SaveStorage,
    private holes: number | null = null,
  ) {
    this.data = parseSave(storage.read(), holes);
  }
  update(f: (s: SaveData) => SaveData): SaveData {
    this.data = f(this.data);
    this.storage.write(serializeSave(this.data));
    return this.data;
  }
}
