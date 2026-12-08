// Arcade's wiring: the title's run line (a random run or today's daily run, the seed, the
// starting bag, the meta, Continue run),
// the views of the run (ui/arcade.ts) following the flow and the session's events, and the
// run's save: the save v2 file's `run` (at the ball, in the draft or the shop, or at a hole's
// end) and `meta` (unlocks the moment an act is finished; runs, wins and best score when a
// run ends). The save store is the robustness layer's (app/robust.ts), so one file holds both.
import { CONFIG } from '../config';
import { BAGS, CLUB_ITEMS, UPGRADES, BALLS, bagById, bagsFor } from '../game/arcade/items';
import { dailyBest, mergeUnlocks, recordRunEnd, type RunSave } from '../game/arcade/meta';
import { dailyKey, dailySeed } from '../game/arcade/runCourse';
import { wearState } from '../game/arcade/modifiers';
import { isBossHole, runHoles, type RunState } from '../game/arcade/run';
import { holeLength } from '../game/holes';
import type { FlowState } from '../game/flow';
import { withMeta, withRun, type SaveStore } from '../game/save';
import type { Session } from '../game/session';
import { createArcadeUi } from '../ui/arcade';
import { createFirstTip } from '../ui/firstTip';
import { automated } from './controls';
import type { Hud } from '../ui/hud';

export interface ArcadeHost {
  /** The robustness layer made the save store. */
  setStore(store: SaveStore): void;
  /** This step's readings (the club's durability bar). */
  update(): void;
  /** Restart hole (the error card) in a run: 'done' in place, 'reload' (the page again, then
   * Continue run), or null outside a run (the round's own restart). */
  restartHole(inPlace: boolean): 'done' | 'reload' | null;
  /** Continue run, as the title's button (after a Restart hole reload). */
  continueRun(): void;
}

/** What finishing an act opened, in words. */
function unlockWords(earned: readonly string[], had: readonly string[]): string[] {
  return earned
    .filter(u => !had.includes(u))
    .map(u => {
      const bags = BAGS.filter(b => b.unlock === u).map(b => (/ bag$/i.test(b.name) ? b.name : `${b.name} bag`)),
        items = [...CLUB_ITEMS, ...UPGRADES, ...BALLS].filter(i => i.unlock === u).length;
      return [...bags, ...(items ? [`${items} new items`] : [])].join(` and `);
    })
    .filter(Boolean);
}

export interface ArcadeHostOptions {
  /** A random run's seed (?seed= or new). */
  seed: number;
  /** Today (the daily run's day and seed); ?day=YYYY-MM-DD sets it for checks. */
  today: () => Date;
  /** Start as today's daily run (?gen=daily). */
  daily?: boolean;
}

export function createArcadeHost(session: Session, hud: Hud, opts: ArcadeHostOptions): ArcadeHost {
  let store: SaveStore | null = null,
    /** The run whose end is already recorded (seed and holes played). */
    recorded = ``,
    /** The meta's unlocks when the run began (the end card shows what is new). */
    hadUnlocks: string[] = [],
    continueWanted = false;
  /** The random run's seed, kept while the daily run is chosen (and back when it is not). */
  let randomSeed = opts.seed;
  const setDaily = (daily: boolean) => {
    if (session.state !== `title`) return;
    const today = opts.today();
    if (!daily && session.arcade.daily === null) randomSeed = session.arcade.seed;
    session.setArcade(daily ? { seed: dailySeed(today), daily: dailyKey(today) } : { seed: randomSeed, daily: null });
    showFacts();
  };
  session.setArcade({ seed: opts.seed });
  if (opts.daily) setDaily(true);

  const ui = createArcadeUi({
    choose: i => session.menuChoose(i),
    reroll: () => session.menuReroll(),
    leave: () => session.menuLeave(),
    newRun: same => session.newRun(same),
    cycleBall: () => session.cycleBall(),
    cycleBag() {
      if (!store || session.state !== `title`) return;
      const open = bagsFor(store.data.meta.unlocks),
        at = open.findIndex(b => b.id === session.arcade.bag),
        next = open[(at + 1) % open.length];
      session.setArcade({ bag: next.id });
      store.update(d => withMeta(d, m => ({ ...m, bag: next.id })));
      showTitle();
    },
    continueRun,
    setDaily,
  });

  function showTitle(): void {
    const meta = store?.data.meta,
      save = store?.data.run ?? null;
    if (!meta) return;
    const day = session.arcade.daily ?? dailyKey(opts.today());
    ui.title({
      seed: session.arcade.seed,
      daily: session.arcade.daily,
      dailyBest: dailyBest(meta, day),
      bag: bagById(session.arcade.bag).name,
      bags: bagsFor(meta.unlocks).length,
      meta,
      cont: save && session.state === `title` ? save.run.holeNumber : null,
    });
  }

  function continueRun(): void {
    const save = store?.data.run;
    if (!save || session.state !== `title`) return;
    if (!session.ready) {
      // still loading: as soon as the world is built
      if (!continueWanted) {
        continueWanted = true;
        const wait = () => (session.ready ? (continueWanted = false, continueRun()) : requestAnimationFrame(wait));
        requestAnimationFrame(wait);
      }
      return;
    }
    hadUnlocks = [...(store?.data.meta.unlocks ?? [])];
    document.getElementById(`diff-arcade`)?.click();
    session.resumeRun(save);
    showTitle();
  }

  /** The run as it stands into the save. */
  function save(phase: RunSave['phase'], atBall: boolean): void {
    const r = session.run;
    if (!store || !r) return;
    const b = session.ball,
      at =
        atBall && b
          ? { stroke: session.stroke, ball: { x: b.position.x, z: b.position.z }, lie: session.lie, wind: { ...session.wind }, history: session.shotHistory.map(p => ({ x: p.x, z: p.z })) }
          : null;
    store.update(d => withRun(d, { run: JSON.parse(JSON.stringify(r)) as RunState, phase, scores: [...session.scores], at, savedAt: Date.now() }));
  }

  /** A run over or won: counted once, the save's run cleared. */
  function recordEnd(r: RunState): void {
    const key = `${r.seed}:${r.history.length}:${r.status}`;
    if (!store || key === recorded) return;
    recorded = key;
    store.update(d => withMeta(withRun(d, null), m => recordRunEnd(m, r)));
  }

  /** The hole in play is its act's boss hole (not on the menus between holes). */
  const boss = () => !!session.run && !session.menuOpen && session.state !== `loading` && isBossHole(session.hole);

  session.flow.on((to: FlowState, from: FlowState) => {
    const r = session.run;
    ui.menu(to === `draft` || to === `shop` ? to : null, r ?? undefined, session.menuIndex);
    ui.end(to === `runOver` ? `over` : to === `runWon` ? `won` : null, r ?? undefined, session.menuIndex, r ? unlockWords(r.unlocksEarned, hadUnlocks) : []);
    if (to === `draft` || to === `shop` || to === `runOver` || to === `runWon`) {
      hud.scorecard(false);
      hud.title(false);
    }
    // the menus between holes cover the play: the hole's panels (its distance, the putt) go
    if (to === `draft` || to === `shop` || to === `runOver` || to === `runWon`) {
      hud.show(false);
      hud.banner(``);
    }
    ui.strip(r && to !== `title` ? r : null, boss());
    if (!r) return;
    if (from === `title`) hadUnlocks = [...(store?.data.meta.unlocks ?? [])];
    if (to === `address`) save(`play`, true);
    else if (to === `flyover`) save(`play`, false);
    else if (to === `draft` || to === `shop`) save(to, false);
    else if (to === `holed`) {
      // an act's end unlocks at once; a run over or won is recorded
      if (store && r.unlocksEarned.length) store.update(d => withMeta(d, m => mergeUnlocks(m, r.unlocksEarned)));
      if (r.status === `playing`) save(`play`, false);
      else recordEnd(r);
    } else if (to === `runOver` || to === `runWon`) recordEnd(r);
    if (to === `loading` && (from === `runOver` || from === `runWon`)) hadUnlocks = [...(store?.data.meta.unlocks ?? [])];
    showTitle();
  });
  session.on(e => {
    if (e.type !== `run`) return;
    const r = session.run,
      f = session.state;
    ui.strip(r && f !== `title` ? r : null, boss());
    if (f === `draft` || f === `shop`) ui.menu(f, r ?? undefined, session.menuIndex);
    if (f === `runOver` || f === `runWon`) ui.end(f === `runOver` ? `over` : `won`, r ?? undefined, session.menuIndex, r ? unlockWords(r.unlocksEarned, hadUnlocks) : []);
  });
  // the title's choice: the run line and the run's facts (9 holes) show with Arcade
  const showFacts = () => {
    if (session.state !== `title`) return;
    const holes = session.difficulty === `arcade` ? runHoles({ seed: session.arcade.seed }) : session.holes;
    hud.courseFacts(
      holes.length,
      holes.reduce((s, h) => s + h.par, 0),
      holes.reduce((s, h) => s + holeLength(h), 0),
    );
    showTitle();
  };
  document.getElementById(`difficulty`)?.addEventListener(`click`, showFacts);

  // the first-run tip (once ever, the first time a new player can act on an Arcade hole)
  const tip = createFirstTip(automated());
  let lastWear = ``;
  return {
    setStore(s) {
      store = s;
      const meta = s.data.meta;
      session.setArcade({ unlocks: meta.unlocks, bag: bagsFor(meta.unlocks).some(b => b.id === meta.bag) ? meta.bag : `standard` });
      showFacts();
    },
    continueRun,
    restartHole(inPlace) {
      const saved = store?.data.run;
      if (!session.run || !store) return null;
      if (!saved) return `reload`;
      // from the tee of its hole: the hole's strokes forgotten, the run as saved
      const fromTee: RunSave = saved.phase === `play` ? { ...saved, at: null, scores: saved.scores.map((v, i) => (i === saved.run.holeNumber - 1 ? null : v)) } : saved;
      store.update(d => withRun(d, fromTee));
      return inPlace && session.restartRunHole(fromTee) ? `done` : `reload`;
    },
    update() {
      const rm = session.roam;
      tip.update({ difficulty: session.difficulty, inRun: !!session.run, state: session.state, walking: !!rm && Math.hypot(rm.vx, rm.vz) > 0.5 });
      const r = session.run,
        c = r ? r.bag[session.slot] : undefined,
        key = c ? `${c.itemId}:${c.durability}` : ``;
      if (key === lastWear) return;
      lastWear = key;
      ui.wear(c ? { durability: (c.durability / CONFIG[`arcade.items`].durability) * 100, state: wearState(c.durability) } : null);
    },
  };
}
