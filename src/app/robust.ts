// The robustness layer, installed from main.ts with the session's host (app/robustHost.ts): the error
// screen (ui/errorScreen.ts), save data and Continue round (game/save.ts), quality tiers and
// the settings menu (render/quality.ts, ui/settings.ts), WebGL context loss (render/
// contextLoss.ts) and, on the dev server only, the perf overlay (dev/perf.ts). The game is
// reached only through RobustHost, so the loop and the session can move without this file
// changing: whatever owns the game state implements the host.
import type * as THREE from 'three';
import { CONFIG } from '../config';
import type { Difficulty } from '../game/difficulty';
import {
  SaveStore,
  averagePutts,
  localSaveStorage,
  recordHole,
  recordRound,
  restartHole as fromTheTee,
  withRound,
  type RoundSave,
  type SaveData,
} from '../game/save';
import type { Surface, XZ } from '../game/types';
import { ContextLossGuard, blockInput, createRestoreCard } from '../render/contextLoss';
import { QualityController, parseChoice, readHints, storeChoice, storedChoice, threeQualityTarget } from '../render/quality';
import { injectFault, installErrorScreen, parseFault } from '../ui/errorScreen';
import { createSettings } from '../ui/settings';

const RB = CONFIG.robust;

/** The round as the game has it now (null before the first hole starts). */
export interface RoundSnapshot {
  difficulty: Difficulty;
  hole: number;
  stroke: number;
  scores: (number | null)[];
  ball: XZ;
  lie: Surface;
  wind: XZ;
  history: XZ[];
  /** The club in hand is the putter. */
  putting: boolean;
}

/** What the robustness layer needs from the game. */
export interface RobustHost {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  sun: THREE.DirectionalLight;
  canvas: HTMLCanvasElement;
  /** Holes in play order: par and tee. */
  holes: { par: number; tee: XZ }[];
  /** The game's state name (title, loading, flyover, walk, address, downswing, flight, ...). */
  state(): string;
  /** The world is built and the title can tee off. */
  ready(): boolean;
  snapshot(): RoundSnapshot | null;
  /** Stops the game's time (the loop keeps drawing) or lets it run again. */
  setPaused(on: boolean): void;
  /** Calls fn on every change of the game's state (else the state is polled each frame). */
  onState?(fn: (to: string, from: string) => void): void;
  /** A manual run (?manual=1): the quality tier is not adapted to frame times. */
  manual?: boolean;
  /** The trees (their billboards are drawn again after a context restore). */
  trees(): { rebake(): void } | null;
  /** Builds the grass again at the quality tier's level. */
  rebuildGrass(): void;
  /** The saved round, at its hole, stroke, ball and lie: from the title (Continue round) or,
   * the hole built again in place, from anywhere (Restart hole). False when it cannot be
   * done now. */
  resumeRound(r: RoundSave): boolean;
  /** The save store, once made (Arcade keeps its run and meta in the same save). */
  saveStore?(store: SaveStore): void;
  /** Restart hole in an Arcade run (its saved run, the hole from the tee): 'done' in place,
   * 'reload' (the page again, then continueRun), null outside a run. */
  restartRunHole?(inPlace: boolean): 'done' | 'reload' | null;
  /** Continue the saved Arcade run (after a Restart hole reload). */
  continueRun?(): void;
}

/** The test and dev hook (window.__robust). */
export interface RobustHook {
  snapshot(): RoundSnapshot | null;
  state(): string;
  save(): SaveData;
  quality(): { choice: string; tier: string; scale: number; phase: string; pixelRatio: number };
  context(): { state: string; restored: number };
  paused(): boolean;
}

declare global {
  interface Window {
    __robust?: RobustHook;
  }
}

export function installRobust(host: RobustHost): void {
  const params = new URLSearchParams(location.search);
  let paused = false;
  const pauseFor = new Set<string>();
  /** Pause reasons (the context, the error card): time stops while any holds. */
  const setPaused = (reason: string, on: boolean) => {
    if (on) pauseFor.add(reason);
    else pauseFor.delete(reason);
    const now = pauseFor.size > 0;
    if (now === paused) return;
    paused = now;
    host.setPaused(now);
    // held keys and aim fingers let go (input.ts clears them on blur)
    dispatchEvent(new Event(`blur`));
  };

  // ---- Save data ------------------------------------------------------------------------
  const store = new SaveStore(localSaveStorage(RB.saveKey), host.holes.length);
  host.saveStore?.(store);

  /** Restart hole: the last saved round, its hole from the tee (scores kept), rebuilt in
   * place. A graphics context lost for good (or no saved round) needs the page again: then
   * the reload continues the round at once. */
  function restartHoleInPlace(): void {
    // an Arcade run restarts from its own save (app/arcadeHost.ts)
    const run = host.restartRunHole?.(context.state !== `failed`) ?? null;
    if (run === `done`) {
      errors.dismiss();
      setPaused(`error`, false);
      return;
    }
    if (run === `reload`) {
      restartHoleAndReload(`run`);
      return;
    }
    const r = store.data.round,
      restarted = r ? fromTheTee(r, host.holes[r.hole].tee) : null;
    if (restarted) store.update(s => withRound(s, restarted));
    if (restarted && context.state !== `failed` && host.resumeRound(restarted)) {
      for (const [i, p] of restarted.putts.entries()) putts[i] = p;
      lastHoleDone = ``;
      errors.dismiss();
      setPaused(`error`, false);
      return;
    }
    restartHoleAndReload();
  }

  /** Reload into the last saved round, its hole from the tee (scores kept); `run`: the saved
   * Arcade run instead. */
  function restartHoleAndReload(what: 'round' | 'run' = `round`): void {
    try {
      // localStorage, not sessionStorage: a page reloaded after its graphics context was lost
      // for good can come back without the tab's session storage (seen on Linux Chromium);
      // the flag holds for a minute, so a tab closed before the reload does not continue later
      localStorage.setItem(RB.autoContinueKey, what === `run` ? `${Date.now()}:run` : String(Date.now()));
    } catch {
      // storage refused: the reload starts at the title
    }
    location.reload();
  }

  // ---- The error screen (first: it catches what goes wrong below) -----------------------
  const errors = installErrorScreen({
    onRestartHole: restartHoleInPlace,
    state: () => {
      const s = host.snapshot();
      return s ? `${host.state()}, hole ${s.hole + 1}, stroke ${s.stroke}, ${s.difficulty}` : host.state();
    },
    pause: () => setPaused(`error`, true),
  });

  // ---- Quality and the settings menu ----------------------------------------------------
  let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
  try {
    gl = host.renderer.getContext();
  } catch {
    gl = null;
  }
  const grassParam = params.get(`grass`);
  const quality = new QualityController({
    target: threeQualityTarget({ renderer: host.renderer, sun: host.sun, scene: host.scene, rebuildGrass: host.rebuildGrass }),
    devicePixelRatio: window.devicePixelRatio || 1,
    hints: readHints(gl),
    stored: storedChoice(),
    store: storeChoice,
    override: parseChoice(params.get(`quality`)),
    grassOverride: grassParam,
  });
  const settings = createSettings(c => quality.setChoice(c));
  const showQuality = () => settings.setQuality(quality.choice, quality.tier);
  quality.onChange(showQuality);
  showQuality();
  const showStats = () => {
    const s = store.data.stats,
      lines: string[] = [];
    if (s.roundsPlayed || s.holesPlayed) {
      lines.push(`Rounds played: ${s.roundsPlayed}`);
      const best = (Object.entries(s.bestByDifficulty) as [Difficulty, number][]).map(([d, n]) => `${d === `casual` ? `Casual` : `Real`} ${n}`);
      if (best.length) lines.push(`Best round: ${best.join(` · `)}`);
      lines.push(`Holes in one: ${s.holesInOne}`);
      const ap = averagePutts(store.data);
      if (ap !== null) lines.push(`Average putts: ${ap.toFixed(1)} a hole`);
    }
    settings.setStats(lines);
  };
  showStats();

  // frame times for the benchmark and the adaptive resolution: frames that drew the world
  const perfCheck = import.meta.env.DEV && params.get(`perf`) === `check`;
  let last = 0;
  const sample = (t: number) => {
    const st = host.state(),
      drawing = host.ready() && st !== `loading` && !paused && document.visibilityState === `visible` && !settings.isOpen;
    // the perf check measures each tier as configured: no adapting
    if (drawing && last && !perfCheck && !host.manual) quality.frame(t - last);
    last = drawing ? t : 0;
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);

  // ---- WebGL context loss ---------------------------------------------------------------
  const restoreCard = createRestoreCard(restartHoleInPlace);
  const context = new ContextLossGuard({
    canvas: host.canvas,
    pause: on => setPaused(`context`, on),
    restore: () => {
      // three.js has rebuilt its state and uploads buffers and textures again on use; the
      // billboards' render targets are drawn again, then every program compiled now rather
      // than in the first frames of play
      host.trees()?.rebake();
      host.renderer.compile(host.scene, host.camera);
    },
    show: restoreCard,
    timeoutMs: RB.restoreTimeoutS * 1000,
    log: m => console.warn(`[golf] ${m}`),
  });
  blockInput(() => paused);

  // ---- Autosave, stats, Continue round --------------------------------------------------
  let prevState = ``,
    putts: (number | null)[] = host.holes.map(() => null);

  const watch = () => {
    const st = host.state();
    if (st !== prevState) {
      const snap = host.snapshot();
      if (snap) onState(st, prevState, snap);
      prevState = st;
    }
    if (!host.onState) requestAnimationFrame(watch);
  };

  function onState(st: string, prev: string, s: RoundSnapshot): void {
    // a putter stroke: counted for the hole's putts
    if (st === `downswing` && (prev === `address` || prev === `swing`) && s.putting) putts[s.hole] = (putts[s.hole] ?? 0) + 1;
    if (st === `address`) {
      // a new hole (or a new round): its putts start at 0
      if (s.stroke === 1 && s.history.length === 0) {
        if (s.scores.every(x => x === null)) putts = putts.map(() => null);
        putts[s.hole] = 0;
      }
      store.update(d => withRound(d, { ...s, putts: [...putts], savedAt: Date.now() }));
    }
    // holed: the score is on the card (the replay and the card follow)
    if (st === `holed`) holeDone(s);
  }

  /** A hole holed out: hole stats; the round goes on from the next tee, or
   * is finished and recorded. */
  let lastHoleDone = ``;
  function holeDone(s: RoundSnapshot): void {
    const strokes = s.scores[s.hole];
    const key = `${s.hole}:${s.scores.join(`,`)}`;
    if (strokes === null || key === lastHoleDone) return;
    lastHoleDone = key;
    store.update(d => recordHole(d, strokes, putts[s.hole] ?? 0));
    if (s.scores.every(x => x !== null)) {
      const total = s.scores.reduce<number>((a, b) => a + (b ?? 0), 0),
        par = host.holes.reduce((a, h) => a + h.par, 0);
      store.update(d => recordRound(d, s.difficulty, total, par, Date.now()));
    } else {
      const next = s.hole + 1,
        tee = host.holes[next].tee;
      store.update(d =>
        withRound(d, { difficulty: s.difficulty, hole: next, stroke: 1, scores: [...s.scores], putts: [...putts], ball: { ...tee }, lie: `tee`, wind: s.wind, history: [], savedAt: Date.now() }),
      );
    }
    showStats();
  }
  // on every change of state (in step with the game, a manual run's too), else each frame
  if (host.onState) host.onState(() => watch());
  else requestAnimationFrame(watch);

  // Continue round, under Tee off on the title card
  const cont = document.createElement(`button`);
  cont.id = `continue`;
  cont.className = `secondary`;
  cont.type = `button`;
  document.getElementById(`play`)?.insertAdjacentElement(`afterend`, cont);
  const showContinue = () => {
    const r = store.data.round;
    cont.classList.toggle(`hidden`, !r || host.state() !== `title`);
    if (r) cont.textContent = `Continue round · hole ${r.hole + 1}, stroke ${r.stroke}`;
  };
  showContinue();
  let continueWanted = false;
  const tryContinue = () => {
    const r = store.data.round;
    if (!r || host.state() !== `title`) return;
    if (!host.ready()) {
      // still loading: as soon as the world is built
      if (!continueWanted) {
        continueWanted = true;
        cont.textContent = `Loading…`;
        const wait = () => (host.ready() ? tryContinue() : requestAnimationFrame(wait));
        requestAnimationFrame(wait);
      }
      return;
    }
    continueWanted = false;
    for (const p of r.putts.keys()) putts[p] = r.putts[p];
    lastHoleDone = ``;
    cont.classList.add(`hidden`);
    host.resumeRound(r);
  };
  cont.addEventListener(`click`, e => {
    e.stopPropagation();
    tryContinue();
  });
  // Enter or Space on the focused button continues; it does not also tee off (input.ts)
  cont.addEventListener(`keydown`, e => {
    if (e.code === `Enter` || e.code === `NumpadEnter` || e.code === `Space`) {
      e.stopPropagation();
      e.preventDefault();
      if (!e.repeat) tryContinue();
    }
  });
  const hideOffTitle = () => {
    if (host.state() !== `title` && !cont.classList.contains(`hidden`)) cont.classList.add(`hidden`);
    requestAnimationFrame(hideOffTitle);
  };
  requestAnimationFrame(hideOffTitle);
  // after Restart hole: straight back into the saved round
  try {
    const flag = localStorage.getItem(RB.autoContinueKey) ?? ``,
      at = Number(flag.split(`:`)[0]);
    if (at) {
      localStorage.removeItem(RB.autoContinueKey);
      if (Date.now() - at < 60_000) {
        if (flag.endsWith(`:run`)) host.continueRun?.();
        else tryContinue();
      }
    }
  } catch {
    // no storage: the Continue button is there
  }

  // ---- Fault injection (?fault=frame|error|promise) -------------------------------------
  const fault = parseFault(location.search);
  if (fault) injectFault(fault, () => host.state() === `address`, RB.faultAfterFrames);

  // ---- Dev: the perf overlay (P or ?perf); no build carries it --------------------------
  if (import.meta.env.DEV) void import('../dev/perf').then(m => m.installPerf({ renderer: host.renderer, quality, state: host.state, paused: () => paused }));

  window.__robust = {
    snapshot: host.snapshot,
    state: host.state,
    save: () => store.data,
    quality: () => ({ choice: quality.choice, tier: quality.tier, scale: quality.scale, phase: quality.phase, pixelRatio: quality.pixelRatio }),
    context: () => ({ state: context.state, restored: context.restored }),
    paused: () => paused,
  };
  void errors;
}
