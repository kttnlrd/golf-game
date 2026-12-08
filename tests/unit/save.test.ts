// Save data (robust item 4): the schema round-trips, v1 migrates, corrupt or foreign data
// never throws and falls back field by field, stats and best rounds update.
import { describe, expect, it } from 'vitest';
import {
  SAVE_VERSION,
  SaveStore,
  averagePutts,
  emptySave,
  localSaveStorage,
  memorySaveStorage,
  migrate,
  parseSave,
  recordHole,
  recordRound,
  restartHole,
  serializeSave,
  withRound,
  type RoundSave,
} from '../../src/game/save';

const round = (over: Partial<RoundSave> = {}): RoundSave => ({
  difficulty: 'casual',
  hole: 1,
  stroke: 3,
  scores: [4, null, null],
  putts: [2, 0, null],
  ball: { x: 12.5, z: -80.25 },
  lie: 'fairway',
  wind: { x: 1, z: -2 },
  history: [
    { x: 0, z: 0 },
    { x: 10, z: -60 },
  ],
  savedAt: 1700000000000,
  ...over,
});

describe('save data: schema', () => {
  it('round-trips the current version', () => {
    const s = withRound(emptySave(), round());
    expect(parseSave(serializeSave(s), 3)).toEqual(s);
    expect(s.version).toBe(SAVE_VERSION);
  });

  it('migrates a v1 save: ball pair to x/z, stats kept, new fields defaulted', () => {
    const v1 = {
      version: 1,
      round: { hole: 2, stroke: 2, scores: [3, 5, null], difficulty: 'real', ball: [4, -150], lie: 'rough' },
      roundsPlayed: 7,
      best: { casual: 11, real: 14 },
    };
    const s = parseSave(JSON.stringify(v1), 3);
    expect(s.version).toBe(2);
    expect(s.round).toMatchObject({ hole: 2, stroke: 2, scores: [3, 5, null], difficulty: 'real', ball: { x: 4, z: -150 }, lie: 'rough', putts: [null, null, null], wind: { x: 0, z: 0 }, history: [] });
    expect(s.stats).toEqual({ roundsPlayed: 7, holesPlayed: 0, holesInOne: 0, putts: 0, bestByDifficulty: { casual: 11, real: 14 } });
  });

  it('a v1 save with a broken ball keeps its stats and drops the round', () => {
    const s = parseSave(JSON.stringify({ version: 1, round: { hole: 0, stroke: 1, scores: [null, null, null], difficulty: 'casual', ball: 'tee', lie: 'tee' }, roundsPlayed: 2 }), 3);
    expect(s.round).toBeNull();
    expect(s.stats.roundsPlayed).toBe(2);
  });

  it('a save from a newer build, or with no version, is not read', () => {
    expect(migrate({ version: 99, round: null })).toBeNull();
    expect(parseSave(JSON.stringify({ version: 99, stats: { roundsPlayed: 5 } }))).toEqual(emptySave());
    expect(parseSave(JSON.stringify({ round: round() }))).toEqual(emptySave());
  });
});

describe('save data: corruption never crashes', () => {
  const junk = ['', 'not json', '{', 'null', '42', '"text"', '[]', '{"version":"2"}', '{"version":2}', '{"version":2,"round":7,"best":"x","stats":[1]}', '\u0000\u0001'];
  for (const raw of junk)
    it(`falls back on ${JSON.stringify(raw).slice(0, 40)}`, () => {
      expect(() => parseSave(raw, 3)).not.toThrow();
      const s = parseSave(raw, 3);
      expect(s.round).toBeNull();
      expect(s.version).toBe(SAVE_VERSION);
    });

  it('drops a round with any bad field, keeps the stats and best rounds', () => {
    const good = withRound(recordRound(emptySave(), 'casual', 11, 12, 1), null);
    const bad: Partial<Record<keyof RoundSave, unknown>>[] = [
      { hole: 3 }, // past the last hole
      { hole: -1 },
      { stroke: 0 },
      { stroke: 1.5 },
      { difficulty: 'nightmare' },
      { lie: 'lava' },
      { ball: { x: NaN, z: 0 } },
      { ball: { x: 1e9, z: 0 } },
      { ball: null },
      { scores: [4, 5, null] }, // the hole being played already has a score
      { scores: [null, null, null] }, // a hole before it has none
      { scores: [4, null] }, // another course's length
      { scores: [4, null, -2] },
    ];
    for (const b of bad) {
      const raw = JSON.stringify({ ...good, round: { ...round(), ...b } });
      const s = parseSave(raw, 3);
      expect(s.round, JSON.stringify(b)).toBeNull();
      expect(s.stats.roundsPlayed).toBe(1);
      expect(s.best).toHaveLength(1);
    }
  });

  it('repairs what it can: bad putts, wind and history become defaults', () => {
    const raw = JSON.stringify({ ...emptySave(), round: { ...round(), putts: 'x', wind: 'east', history: [{ x: 1, z: 2 }, 'junk', { x: 'a' }] } });
    const r = parseSave(raw, 3).round!;
    expect(r.putts).toEqual([null, null, null]);
    expect(r.wind).toEqual({ x: 0, z: 0 });
    expect(r.history).toEqual([{ x: 1, z: 2 }]);
  });

  it('bad stats fields become zero; bad best rounds are dropped', () => {
    const raw = JSON.stringify({ version: 2, round: null, best: [{ difficulty: 'real', strokes: 13, toPar: 1, date: 5 }, { difficulty: 'x', strokes: 1 }, null], stats: { roundsPlayed: -3, holesPlayed: 'many', holesInOne: 2, putts: 1.5, bestByDifficulty: { casual: 0, real: 13, other: 3 } } });
    const s = parseSave(raw, 3);
    expect(s.best).toEqual([{ difficulty: 'real', strokes: 13, toPar: 1, date: 5 }]);
    expect(s.stats).toEqual({ roundsPlayed: 0, holesPlayed: 0, holesInOne: 2, putts: 0, bestByDifficulty: { real: 13 } });
  });

  it('a storage that throws reads nothing and drops writes', () => {
    const angry = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const st = localSaveStorage('k', angry);
    expect(st.read()).toBeNull();
    expect(() => st.write('x')).not.toThrow();
    const store = new SaveStore(st, 3);
    expect(() => store.update(s => withRound(s, round()))).not.toThrow();
  });
});

describe('save data: updates', () => {
  it('restarting a hole puts the ball on the tee at stroke 1 and keeps the scores', () => {
    const r = restartHole(round(), { x: 0, z: 0 });
    expect(r).toMatchObject({ hole: 1, stroke: 1, ball: { x: 0, z: 0 }, lie: 'tee', history: [], scores: [4, null, null], putts: [2, null, null] });
  });

  it('holes and rounds: holes in one, average putts, best per difficulty, best list', () => {
    let s = emptySave();
    s = recordHole(s, 1, 0);
    s = recordHole(s, 4, 2);
    s = recordHole(s, 5, 3);
    expect(s.stats).toMatchObject({ holesPlayed: 3, holesInOne: 1, putts: 5 });
    expect(averagePutts(s)).toBeCloseTo(5 / 3);
    s = withRound(s, round());
    s = recordRound(s, 'casual', 10, 12, 100);
    expect(s.round).toBeNull();
    s = recordRound(s, 'casual', 13, 12, 200);
    s = recordRound(s, 'real', 15, 12, 300);
    expect(s.stats.roundsPlayed).toBe(3);
    expect(s.stats.bestByDifficulty).toEqual({ casual: 10, real: 15 });
    expect(s.best.map(b => b.strokes)).toEqual([10, 13, 15]);
    for (let i = 0; i < 6; i++) s = recordRound(s, 'real', 20 + i, 12, 400 + i);
    expect(s.best).toHaveLength(5);
    expect(averagePutts(emptySave())).toBeNull();
  });

  it('the store writes through and reads back', () => {
    const mem = memorySaveStorage();
    new SaveStore(mem, 3).update(s => withRound(s, round()));
    expect(new SaveStore(mem, 3).data.round).toEqual(round());
  });
});
