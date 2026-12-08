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
import { createSound } from './audio/sound';
import { CONFIG } from './config';
import { HOLES } from './game/holes';
import { arcadeTestCourse } from './game/holes/arcadeTest';
import { seededStreams } from './game/rng';
import { Session, clockRandom } from './game/session';
import { manual, params, seeded, seedFrom } from './hook';
import { createHud } from './ui/hud';
import { announceBuild } from './version';
import { bindHud, bindSounds } from './view/hud';
import { createPlayView } from './view/play';
import { createStage } from './view/scene';
import { createWorld } from './view/world';
import { createEntityView } from './view/entities';

// ---- The game ---------------------------------------------------------------------------
// Seeded (?seed= or ?manual=1): every random draw comes from the seed, a stream per use;
// otherwise the wind comes from the time of day and the canopy from Math.random, as always.
const streams = seeded ? seededStreams(seedFrom(1)) : null,
  windRng = streams?.(`wind`),
  entityRng = streams?.(`entities`),
  // ?mode=arcade: Arcade (the hazards and silly greens); ?hole=test<n> its test holes
  arcade = params.get(`mode`) === `arcade`,
  testCourse = arcade ? arcadeTestCourse(params.get(`hole`), params.get(`green`)) : null;
const session = new Session({
  difficulty: arcade ? `arcade` : storedDifficulty(),
  holes: testCourse?.holes,
  /** ?hole=<n> (checks and screenshots): the round starts at hole n. */
  firstHole: testCourse ? testCourse.first : Math.min(HOLES.length, Math.max(1, Math.round(Number(params.get(`hole`)) || 1))) - 1,
  /** ?putt=<metres>: each hole starts on the green that far from the pin, short and left. */
  testPutt: Number(params.get(`putt`)) || 0,
  random: streams && windRng ? { wind: () => windRng, ball: streams(`ball`), entities: () => entityRng! } : clockRandom,
  // an illegal flow transition stops the dev server; the built game reports it and goes on
  strict: import.meta.env.DEV,
});

// ---- The views and the sound ------------------------------------------------------------
const stage = createStage(),
  hud = createHud(),
  // the sounds' variety (which recording, its pitch) from the seed too, when seeded
  sound = createSound({ seed: streams ? Math.floor(streams(`sound`)() * 2 ** 32) : undefined }),
  soundStep = bindSounds(session, sound),
  hudView = bindHud(hud, session);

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
    hazards.update(dt);
    hudView.update();
    world.update(session.time, session.wind, stage.camera);
    soundStep();
  },
  render() {
    if (session.state !== `loading`) stage.render();
  },
});
const world = createWorld(stage, session, hud, { nextFrame: loop.nextFrame, allAtOnce: manual, booted: () => loop.start() }),
  play = createPlayView(stage, session, world),
  // Arcade: the hole's hazards and silly green
  hazards = createEntityView(stage, session, world, sound, play.golfer),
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
    holeIndex: () => session.holeIndex,
    loading: () => session.state === `loading` || !session.ready,
    goToHole: i => session.goToHole(i),
  }),
);

// errors, save data and Continue round, quality tiers, context loss (app/robust.ts)
installRobust(robustHost(stage, session, world, loop, manual));
announceBuild();
world.boot();
installGameHook(session, loop);
