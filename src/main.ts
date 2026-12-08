// Wiring only: the game (game/session.ts, its flow in game/flow.ts), the views that show it
// (view/), the input that drives it (app/controls.ts), the loop that steps it (app/loop.ts)
// and the hook checks drive it by (app/gameHook.ts, src/hook.ts). The rules are in game/,
// the world's parts in world/, the camera in camera/, the golfer and input in player/, the
// HUD and minimap in ui/.
import './ui/styles.css';
import { aimTurn, bindControls, storedDifficulty } from './app/controls';
import { installGameHook } from './app/gameHook';
import { installRobust } from './app/robust';
import { robustHost } from './app/robustHost';
import { createLoop } from './app/loop';
import { createArcadeHost } from './app/arcadeHost';
import { createSound } from './audio/sound';
import { CONFIG } from './config';
import { HOLES } from './game/holes';
import { dailySeed } from './game/arcade/runCourse';
import { runHoles } from './game/arcade/run';
import { seededStreams } from './game/rng';
import { Session, clockRandom } from './game/session';
import { manual, params, seeded, seedFrom } from './hook';
import { createHud } from './ui/hud';
import { announceBuild } from './version';
import { bindHud, bindSounds } from './view/hud';
import { createPlayView } from './view/play';
import { createStage } from './view/scene';
import { createWorld } from './view/world';

// ---- The game ---------------------------------------------------------------------------
// Seeded (?seed= or ?manual=1): every random draw comes from the seed, a stream per use;
// otherwise the wind comes from the time of day and the canopy from Math.random, as always.
const streams = seeded ? seededStreams(seedFrom(1)) : null,
  windRng = streams?.(`wind`);
// ?mode=arcade&gen=<seed> (or gen=daily): Arcade on the title with run <seed> (or today's
// daily run), its first hole built behind the title; with &hole=<1-9> the run starts at that
// hole (checks and screenshots). ?day=YYYY-MM-DD: the daily run's day (checks).
const dayParam = params.get(`day`),
  today = () => (dayParam && !Number.isNaN(Date.parse(dayParam)) ? new Date(`${dayParam}T12:00:00Z`) : new Date());
const gen = params.get(`mode`) === `arcade` ? params.get(`gen`) : null,
  genSeed = gen === null ? null : gen === `daily` ? dailySeed(today()) : Number(gen) >>> 0,
  holes = genSeed === null ? HOLES : runHoles({ seed: genSeed }),
  firstHole = Math.min(holes.length, Math.max(1, Math.round(Number(params.get(`hole`)) || 1))) - 1;
const session = new Session({
  difficulty: gen === null ? storedDifficulty() : `arcade`,
  holes,
  /** ?hole=<n> (checks and screenshots): the round starts at hole n. */
  firstHole,
  /** ?putt=<metres>: each hole starts on the green that far from the pin, short and left. */
  testPutt: Number(params.get(`putt`)) || 0,
  random: streams && windRng ? { wind: () => windRng, ball: streams(`ball`) } : clockRandom,
  // an illegal flow transition stops the dev server; the built game reports it and goes on
  strict: import.meta.env.DEV,
});

// ---- The views and the sound ------------------------------------------------------------
const stage = createStage(),
  hud = createHud(),
  // the sounds' variety (which recording, its pitch) from the seed too, when seeded
  sound = createSound({ seed: streams ? Math.floor(streams(`sound`)() * 2 ** 32) : undefined }),
  soundStep = bindSounds(session, sound),
  hudView = bindHud(hud, session),
  // Arcade: the run's views and save; its seed from ?seed= (or the hook's), else a new one
  arcade = createArcadeHost(session, hud, {
    seed: genSeed !== null && gen !== `daily` ? genSeed : seeded ? seedFrom(1) : 1 + Math.floor(Math.random() * CONFIG[`arcade.run`].seedMax),
    today,
    daily: gen === `daily`,
  });
// ?gen=&hole=n: the run starts at hole n (the hole built behind the title)
if (genSeed !== null) session.setArcade({ firstHole: firstHole + 1 });

// ---- The loop ---------------------------------------------------------------------------
const loop = createLoop({
  manual,
  maxDt: CONFIG.flow.maxFrameDt,
  ready: () => session.ready,
  update(dt) {
    // between holes the world is being rebuilt: nothing moves, nothing is drawn
    input.poll(dt);
    if (session.state === `loading`) {
      session.update(dt);
      return;
    }
    session.update(dt, aimTurn(input));
    play.update(dt);
    hudView.update();
    arcade.update();
    world.update(session.time, session.wind, stage.camera);
    soundStep();
  },
  render() {
    if (session.state !== `loading`) stage.render();
  },
});
const world = createWorld(stage, session, hud, { nextFrame: loop.nextFrame, allAtOnce: manual, booted: () => loop.start() }),
  play = createPlayView(stage, session, world),
  input = bindControls(stage.canvas, hud, hudView, session, sound, world);

// ---- The tweak panel (dev server only; no build carries it) ------------------------------
if (import.meta.env.DEV) void import('./dev/tune').then(m => m.openTune());
// a value changed in the panel: the camera's field of view and the shot preview follow
addEventListener(`tune`, () => {
  stage.camera.fov = CONFIG.camera.fov;
  stage.camera.updateProjectionMatrix();
  session.preview?.invalidate(); // none before the first round
});

// window.courseEngine (resource counts, hole jumps) and, on the dev server, the course editor
void import('./courseEngine').then(m =>
  m.wireCourseEngine({
    renderer: stage.renderer,
    scene: stage.scene,
    audioBuffers: () => sound.bufferCount(),
    holes: () => session.holes,
    holeIndex: () => session.holeIndex,
    loading: () => session.state === `loading` || !session.ready,
    goToHole: i => session.goToHole(i),
  }),
);

// errors, save data and Continue round, quality tiers, context loss (app/robust.ts)
installRobust(
  robustHost(stage, session, world, loop, manual, {
    saveStore: store => arcade.setStore(store),
    restartRunHole: inPlace => arcade.restartHole(inPlace),
    continueRun: () => arcade.continueRun(),
  }),
);
announceBuild();
world.boot();
installGameHook(session, loop);
