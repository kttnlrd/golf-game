// Boot, renderer, scene and the game loop: title, flyover, address, downswing, flight,
// settle, holed, card. The rules are in game/; the world's parts in world/, the camera in
// camera/, the golfer and input in player/, the HUD and minimap in ui/.
import { createTracer } from './world/tracer';
import { createSound } from './audio/sound';
import './ui/styles.css';
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { CameraRig } from './camera/cameraRig';
import { Flow, type FlowState } from './game/flow';
import { CONFIG } from './config';
import { BallSim, BALL_RADIUS, type BallEvent, type BallEventData } from './game/ball';
import { parseDifficulty, playRules, type Difficulty, type PlayRules } from './game/difficulty';
import { pinPower, puttRange } from './game/putting';
import { CLUBS, accuracyFromMarker, accuracySpread, autoClubIndex, shotParams, stepClub } from './game/clubs';
import { buildCourse } from './game/course';
import { HOLES, holeLength } from './game/holes';
import { aimPoint, holeLine } from './game/aim';
import { bearing, ellipseEdgeDistance, yawDir } from './game/math';
import { SwingMeter, type SwingResult } from './game/meter';
import { createPreview } from './game/preview';
import { PreviewController } from './game/previewController';
import { mulberry32, seededStreams, type Rng } from './game/rng';
import { install, manual, params, seeded, seedFrom, sendKey, sendPointer } from './hook';
import { isGimme, waterDrop } from './game/rules';
import { resultName, scoreCard, strikeFeel } from './game/scoring';
import type { Surface, XYZ, XZ } from './game/types';
import { createGolfer } from './player/golfer';
import { bindInput } from './player/input';
import { bakeSteps, type Bake } from './render/bake';
import { hintState, keyHints } from './ui/hints';
import { createHud } from './ui/hud';
import { createMinimap, type Minimap } from './ui/minimap';
import { createFlag, type Flag } from './world/flag';
import { createGrass, type Grass } from './world/grass';
import { createBallSprite, createDots, createLandingRing } from './world/markers';
import { createSlopeArrows } from './world/slopeArrows';
import { createTerrain } from './world/terrain';
import { createTrees, type Trees } from './world/trees';
import { createWater, type Water } from './world/water';
import { disposeObject } from './render/dispose';

const R = CONFIG.render;
const CAM = CONFIG.camera;
const FLOW = CONFIG.flow;
const POSE = CONFIG.swingPose;

// ---- Renderer, scene, sky and light -----------------------------------------------------
const canvas = document.getElementById(`game`) as HTMLCanvasElement,
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true }),
  maxPixelRatio = Math.min(window.devicePixelRatio, R.maxPixelRatio);
renderer.setPixelRatio(maxPixelRatio);
renderer.shadowMap.enabled = true;
// PCF: three 0.187 dropped PCFSoftShadowMap and drew PCF in its place with a warning
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = 4; // ACESFilmicToneMapping
renderer.toneMappingExposure = R.exposure;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(R.fogColor, R.fogNear, R.fogFar);
const camera = new THREE.PerspectiveCamera(CAM.fov, 1, CAM.near, CAM.far),
  sky = new Sky();
sky.scale.setScalar(R.skyScale);
const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(R.sunElevationDeg), THREE.MathUtils.degToRad(R.sunAzimuthDeg));
sky.material.uniforms.sunPosition.value.copy(sunDir);
sky.material.uniforms.turbidity.value = R.turbidity;
sky.material.uniforms.rayleigh.value = R.rayleigh;
scene.add(sky);
scene.add(new THREE.HemisphereLight(`#dff2ff`, `#4b6b3a`, R.hemiIntensity));
const sun = new THREE.DirectionalLight(`#fff4e0`, R.sunIntensity);
sun.castShadow = true;
sun.shadow.mapSize.set(R.shadowMapSize, R.shadowMapSize);
Object.assign(sun.shadow.camera, {
  left: -R.shadowBox,
  right: R.shadowBox,
  top: R.shadowBox,
  bottom: -R.shadowBox,
  near: 1,
  far: R.shadowFar,
});
sun.shadow.bias = R.shadowBias;
scene.add(sun, sun.target);

// ---- The course and its world -----------------------------------------------------------
// Three holes (game/holes/), played in order; one is built at a time. The course itself is
// quick to build; the bake, terrain, trees and the rest are built by load() (at the end of
// this file) over several frames, behind the title's loading bar, and again between holes
// behind the hole card's, the last hole's GPU resources freed first.
/** ?hole=<n> (checks and screenshots): the round starts at hole n. */
const firstHole = Math.min(HOLES.length, Math.max(1, Math.round(Number(params.get(`hole`)) || 1))) - 1;
let holeIndex = firstHole,
  course = buildCourse(HOLES[holeIndex]),
  hole = course.hole;
let terrain!: THREE.Group,
  trees!: Trees,
  water: Water | null = null,
  grass!: Grass,
  flag!: Flag,
  minimap!: Minimap,
  slopeMesh!: THREE.Mesh,
  bake: Bake | null = null;
/** Strokes on each hole this round (null: not played yet). */
let scores: (number | null)[] = HOLES.map(() => null);
const ballSprite = createBallSprite(sunDir);
scene.add(ballSprite);

// the tracer behind the ball in flight, fading with age
const tracer = createTracer();
scene.add(tracer.object);

// the preview: carry dots, the two dispersion end markers, landing ring
const carryDots = createDots(120, { size: CONFIG.preview.dotSize, opacity: 0.95 }),
  spreadDots = createDots(2, { color: `#ffd6be`, size: 0.5, opacity: 0.9 }),
  ring = createLandingRing();
for (const o of [carryDots.object, spreadDots.object, ring.mesh]) scene.add(o);
const golfer = createGolfer();
scene.add(golfer.root);

const rig = new CameraRig(camera, course),
  meter = new SwingMeter(),
  hud = createHud();
let shotHistory: XZ[] = [],
  flightDots: XZ[] = [];

// ---- Game state -------------------------------------------------------------------------
// The flow (game/flow.ts): which state the round is in, changed only by flow.go(); the views
// follow its changes (onFlow, below). Illegal transitions throw on the dev server.
const flow = new Flow(`title`, { strict: import.meta.env.DEV });
const game: {
  stroke: number;
  yaw: number;
  clubIndex: number;
  lie: Surface;
  wind: XZ;
  timer: number;
  pending: { power: number; accuracy: number } | null;
  feel: { word: string; cls: string } | null;
  holding: boolean;
  top?: number;
  /** The putt meter's scale for this shot (null for a full swing). */
  putt: { range: number; pin: number; dist: number; oneStep: boolean } | null;
} = {
  stroke: 1,
  yaw: 0,
  clubIndex: 0,
  lie: `tee`,
  wind: { x: 0, z: 0 },
  timer: 0,
  pending: null,
  feel: null,
  holding: false,
  putt: null,
};
let ball!: BallSim, previewCtl!: PreviewController;
/** The difficulty chosen on the title card, kept in localStorage (default Casual). */
let difficulty: Difficulty = parseDifficulty(readStored());
/** The round's rules: the difficulty's, fixed when the round starts. */
let rules: PlayRules = playRules(difficulty);

function readStored(): string | null {
  try {
    return localStorage.getItem(CONFIG.difficulty.storageKey);
  } catch {
    return null; // storage refused (a private window, a file page in some browsers)
  }
}

/** The title card's choice: kept, and used from the next round on. */
function setDifficulty(d: Difficulty): void {
  difficulty = d;
  hud.setDifficulty(d);
  try {
    localStorage.setItem(CONFIG.difficulty.storageKey, d);
  } catch {
    // not kept; the choice still holds for this visit
  }
}

/** Seeded (?seed= or ?manual=1): every random draw comes from the seed, a stream per use;
 * otherwise the wind comes from the time of day and the canopy from Math.random, as always. */
const streams = seeded ? seededStreams(seedFrom(1)) : null,
  windRng: Rng | null = streams ? streams(`wind`) : null,
  ballRng: Rng | undefined = streams ? streams(`ball`) : undefined;

/** A new wind each round: 0 to max km/h, any direction, stored in m/s. */
function rollWind(): void {
  const rand = windRng ?? mulberry32(Date.now() & 65535),
    kmh = rand() * CONFIG.wind.maxKmh,
    dir = rand() * Math.PI * 2;
  game.wind = { x: (Math.sin(dir) * kmh) / 3.6, z: (-Math.cos(dir) * kmh) / 3.6 };
}

/** ?putt=<metres> (checks and screenshots): the round starts on the green that far from the
 * pin, short and left of it, instead of on the tee. */
const testPutt = Math.max(0, Number(params.get(`putt`)) || 0);

/** Tee off: a fresh card and the first hole (already built behind the title). */
function startRound(): void {
  if (flow.state !== `title`) return;
  scores = HOLES.map(() => null);
  rules = playRules(difficulty);
  startHole();
}

/** The scorecard's button (Enter or Space too): the next hole, or after the last, Play
 * again from hole 1. */
function cardNext(): void {
  if (!flow.is(`card`, `finished`)) return;
  const last = holeIndex >= HOLES.length - 1;
  if (last) {
    scores = HOLES.map(() => null);
    rules = playRules(difficulty);
  }
  loadHole(last ? 0 : holeIndex + 1, startHole);
}

/** A hole: a fresh ball and wind, then the flyover. */
function startHole(): void {
  rig.topDown = false;
  rollWind();
  ball = new BallSim({
    heightAt: course.heightAt,
    surfaceAt: course.surfaceAt,
    cup: { x: hole.pin.x, z: hole.pin.z, radius: rules.cup.radius, captureSpeed: rules.cup.captureSpeed },
    wind: game.wind,
    obstacles: course.trees,
    waterY: course.waterY,
    waterAt: course.waterAt,
    surfaces: rules.surfaces,
    random: ballRng,
  });
  ball.wind = game.wind;
  ball.onEvent = onBallEvent;
  ball.place(hole.tee.x, hole.tee.z);
  if (testPutt) {
    // short of the pin along the approach and a little left of it
    const from = hole.fairway.points[hole.fairway.points.length - 1],
      len = Math.hypot(hole.pin.x - from.x, hole.pin.z - from.z),
      ux = (hole.pin.x - from.x) / len,
      uz = (hole.pin.z - from.z) / len;
    ball.place(hole.pin.x - (ux * 0.8 + uz * 0.6) * testPutt, hole.pin.z - (uz * 0.8 - ux * 0.6) * testPutt);
  }
  previewCtl = new PreviewController(
    createPreview(course, game.wind, { cup: rules.cup, lies: rules.lies, surfaces: rules.surfaces, puttRange: from => puttRange(rules, Math.hypot(hole.pin.x - from.x, hole.pin.z - from.z)) }),
    course.heightAt,
    accuracySpread,
  );
  flag.setCupRadius(rules.cup.radius);
  drawnPreview = -1;
  game.stroke = 1;
  game.lie = testPutt ? course.surfaceAt(ballPos().x, ballPos().z) : `tee`;
  shotHistory = [];
  flightDots = [];
  flow.go(`flyover`);
  prepareShot();
}

const ballPos = (): XYZ => ball.position,
  distToPin = () => Math.hypot(hole.pin.x - ballPos().x, hole.pin.z - ballPos().z),
  club = () => CLUBS[game.clubIndex],
  putting = () => club().id === `putter`;

/** Ready for the next shot: aim at the pin, pick the club, reset meter and golfer. */
function prepareShot(): void {
  game.clubIndex = autoClubIndex(game.lie, distToPin(), ellipseEdgeDistance(hole.green, ballPos().x, ballPos().z));
  // at the pin when it is in reach; on a long hole or round a dogleg, down the fairway
  game.yaw = bearing(ballPos(), aimPoint(hole, ballPos(), club().carry));
  meter.reset();
  setMeterRate();
  game.feel = null;
  golfer.setSwing(0);
  placeGolfer();
  pressFeet();
  hud.setClub(club());
  updateInfo();
  invalidatePreview();
}

/** The meter for the club: with the putter, the putting fill rate and the putt's scale. */
function setMeterRate(): void {
  meter.rate = putting() ? rules.puttPowerRate : CONFIG.meter.powerRate;
  meter.oneStep = putting() && !rules.puttAccuracy;
  game.putt = putting() ? { ...puttMeter(), oneStep: meter.oneStep } : null;
}

/** A putt's meter: the roll at 100 % and the power that rolls it to the hole (flat green). */
function puttMeter(): { range: number; pin: number; dist: number } {
  const dist = distToPin(),
    range = puttRange(rules, dist);
  return { range, pin: pinPower(range, dist), dist };
}

function placeGolfer(): void {
  const p = ballPos();
  golfer.placeAt(p, game.yaw, course.heightAt(p.x, p.z));
  golfer.setPutting(putting());
}

function updateInfo(): void {
  hud.setInfo({ hole: hole.number, holes: HOLES.length, par: hole.par, stroke: game.stroke, dist: distToPin(), lie: game.lie });
}

function changeClub(step: number): void {
  if (flow.state === `address` && meter.state === `idle`) {
    const next = stepClub(game.clubIndex, step, game.lie);
    if (next === game.clubIndex) return;
    game.clubIndex = next;
    setMeterRate();
    hud.setClub(club());
    golfer.setPutting(putting());
    rig.setAddress(ballPos(), game.yaw, putting());
    invalidatePreview();
  }
}

/** Space/button/view down: skips the flyover, starts the meter, or taps accuracy. */
function press(): void {
  if (flow.state === `flyover`) {
    rig.t = rig.duration;
    return;
  }
  if (flow.state === `walk`) {
    endWalk();
    return;
  }
  if (flow.state === `replay`) {
    endReplay();
    return;
  }
  if (!flow.is(`address`, `swing`)) return;
  game.holding = meter.state === `idle`;
  const result = meter.press();
  if (flow.state === `address` && meter.state !== `idle`) flow.go(`swing`);
  if (result) swing(result);
}

/** V or the view button: on the green, top-down (with the slope arrows) or behind the ball. */
function toggleView(): void {
  if (!flow.is(`address`, `swing`) || !putting()) return;
  rig.topDown = !rig.topDown;
}

function release(): void {
  game.holding = false;
  if (flow.state === `swing`) {
    // one-step (a casual putt): the release is the stroke; too little power cancels
    const result = meter.release();
    if (result) swing(result);
    else if (meter.state === `idle`) flow.go(`address`);
  }
}

/** The meter finished: the downswing starts. */
function swing(result: SwingResult): void {
  const accuracy = meter.oneStep ? 0 : accuracyFromMarker(result.marker, club().id, game.lie);
  game.pending = { power: result.power, accuracy };
  // a one-press putt has no strike to grade: the word is the strength it was hit at
  game.feel = meter.oneStep && game.putt ? { word: `${(result.power * game.putt.range).toFixed(1)} m putt`, cls: `` } : strikeFeel(result.grade, accuracy);
  flow.go(`downswing`);
  game.timer = 0;
  game.top = golfer.swing;
}

/** After impact the club eases out to the finish. */
function followThrough(dt: number): void {
  const finish = POSE.followThrough * (putting() ? POSE.puttFollowThroughScale : 1);
  if (golfer.swing > finish + 1e-3) golfer.setSwing(golfer.swing + (finish - golfer.swing) * (1 - Math.exp(-dt * POSE.followThroughRate)));
}

/** Impact: the ball is launched. */
function strike(): void {
  const { power, accuracy } = game.pending!,
    shot = shotParams({ clubId: club().id, power, accuracy, lie: game.lie, aimYaw: game.yaw, putterRange: puttRange(rules, distToPin()), lies: rules.lies });
  shotHistory.push({ x: ballPos().x, z: ballPos().z });
  ball.launch(shot);
  sound.strike(power, putting());
  grass.clearPermanent();
  grass.press(ballPos().x, ballPos().z, 0.5, 1.2, 0.6);
  lastPress = null;
  tracer.clear();
  flightDots = [];
  record.length = 0;
  recordT = 0;
  recordSample();
  // a putt rolls from the start
  flow.go(ball.phase === `roll` ? `rolling` : `flight`);
}

// ---- The shot preview (carry dots, dispersion markers, landing ring) --------------------
// PreviewController caches the runs and caps the work per frame; the dots and the ring are
// uploaded only when what it shows changed.
let drawnPreview = -1;

function invalidatePreview(): void {
  previewCtl.invalidate();
}

function updatePreview(time: number): void {
  if (!flow.is(`address`, `swing`)) return;
  previewCtl.update({
    from: ballPos(),
    clubId: club().id,
    lie: game.lie,
    yaw: game.yaw,
    meterState: meter.state,
    // idle: a full swing previews full power; a putt the strength that reaches the hole on flat
    power: meter.state === `idle` ? (game.putt ? game.putt.pin : 1) : meter.power,
    time,
  });
}

function drawPreview(time: number): void {
  const show = flow.is(`address`, `swing`),
    pv = previewCtl.view;
  carryDots.object.visible = spreadDots.object.visible = show;
  ring.mesh.visible = show && !!pv.land;
  if (show) {
    if (drawnPreview !== previewCtl.version) {
      drawnPreview = previewCtl.version;
      // a putt's line runs to rest and fades toward its end
      carryDots.set(pv.path, undefined, putting() ? CONFIG.preview.puttFadeTo : 1);
      // a putt's dots are smaller: they are close to the camera and 0.6 m apart
      carryDots.material.uniforms.uSize.value = putting() ? CONFIG.preview.puttDotSize : CONFIG.preview.dotSize;
      spreadDots.set(pv.spread);
      if (pv.land) {
        const s = Math.max(1.2, Math.hypot(pv.land.x - ballPos().x, pv.land.z - ballPos().z) / 45);
        ring.mesh.position.set(pv.land.x, course.heightAt(pv.land.x, pv.land.z) + 0.1, pv.land.z);
        ring.mesh.scale.setScalar(s);
      }
    }
    ring.update(time);
  }
}

// ---- Ball events, grass presses, the end of a shot --------------------------------------
let lastPress: XZ | null = null;

function onBallEvent(type: BallEvent, data: BallEventData): void {
  if (type === `holed`) {
    hud.banner(`In the hole!`, 1.5);
    sound.cup();
  }
  if (type === `water`) sound.splash();
  if (type === `tree`) sound.tree(data?.part, Math.hypot(ball.velocity.x, ball.velocity.y, ball.velocity.z));
  if ((type === `land` || type === `bounce`) && data) sound.land(data.surface, data.speed ?? 0);
  if (type === `lipout`) {
    hud.banner(`Lip out!`, 1.2);
    sound.lipout(Math.hypot(ball.velocity.x, ball.velocity.z));
  }
  if (data) {
    if (type === `land` || type === `bounce`) {
      grass.press(data.x, data.z, 0.7, 1, 1);
      lastPress = { x: data.x, z: data.z };
    }
    if (type === `stop`) grass.press(data.x, data.z, 0.4, 1, Infinity);
  }
}

/** The golfer's feet and the ball press the grass flat while addressing. */
function pressFeet(): void {
  grass.clearPermanent();
  const p = ballPos(),
    d = yawDir(game.yaw),
    sx = -d.z,
    sz = d.x;
  for (const along of [-0.17, 0.17]) grass.press(p.x - sx * 0.72 + d.x * along, p.z - sz * 0.72 + d.z * along, 0.22, 0.8, Infinity);
  grass.press(p.x, p.z, 0.4, 1, Infinity);
}

/** The ball settled: holed (result, then the card), or penalties and the next shot. */
function endShot(): void {
  const phase = ball.phase;
  if (phase === `holed`) {
    flow.go(`holed`);
    const result = resultName(game.stroke, hole.par);
    scores[holeIndex] = game.stroke;
    hud.banner(result, 2.5);
    // the replay starts flow.scorecardDelayMs later, on the game's clock
    game.timer = 0;
  } else {
    if (phase === `water`) {
      hud.banner(`Water! +1 penalty`, 2);
      game.stroke += 2;
      const drop = waterDrop(course, ball.waterCrossing() || ball.lastSafe, ball.lastSafe);
      ball.place(drop.x, drop.z);
    } else if (phase === `ob`) {
      hud.banner(`Out of bounds! +1`, 2);
      game.stroke += 2;
      ball.place(ball.lastSafe.x, ball.lastSafe.z);
    } else game.stroke += 1;
    game.lie = course.surfaceAt(ballPos().x, ballPos().z);
    // the golfer walks from where he played to his stance at the ball
    const from = golfer.feet(new THREE.Vector3());
    prepareShot();
    flow.go(startWalk(from) ? `walk` : `address`);
  }
}

// ---- The replay of the holing shot ------------------------------------------------------
// Every shot's ball positions are recorded frame by frame (with the simulation's time); after
// the ball drops, the shot plays again at flow.replaySpeed from the side, then the scorecard.
// Space, Enter or a tap skips it; the card's Replay button plays it again.
interface Sample {
  t: number;
  x: number;
  y: number;
  z: number;
  air: boolean;
}
const record: Sample[] = [];
let recordT = 0,
  replay: { t: number; end: number; rate: number } | null = null;
const replayPos = new THREE.Vector3();

function recordSample(): void {
  const p = ball.position;
  record.push({ t: recordT, x: p.x, y: p.y, z: p.z, air: ball.phase === `flight` });
}

/** The scorecard after a hole. */
function showCard(): void {
  // after the last hole the round is over: the final card, Play again
  flow.go(holeIndex >= HOLES.length - 1 ? `finished` : `card`);
}

function startReplay(): void {
  if (!flow.is(`holed`, `card`, `finished`)) return;
  if (record.length < 2) {
    showCard();
    return;
  }
  const first = record[0],
    end = record[record.length - 1].t;
  replay = { t: 0, end, rate: Math.max(FLOW.replaySpeed, end / FLOW.replayMaxTime) };
  replayPos.set(first.x, first.y, first.z);
  golfer.setSwing(0); // the golfer strikes again, from impact
  flow.go(`replay`);
}

/** One frame of the replay: the ball where the recording had it at the replay's time. */
function replayStep(dt: number): void {
  const r = replay!;
  r.t += dt * r.rate;
  followThrough(dt * r.rate);
  const t = Math.min(r.t, r.end);
  let i = 1;
  while (i < record.length - 1 && record[i].t < t) i++;
  const a = record[i - 1],
    b = record[i],
    f = b.t > a.t ? Math.min(1, (t - a.t) / (b.t - a.t)) : 1;
  replayPos.set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f);
  if (a.air) tracer.add(replayPos.x, replayPos.y, replayPos.z, time);
  if (r.t >= r.end + FLOW.replayHold * r.rate) endReplay();
}

/** The replay is over (or skipped): the scorecard. */
function endReplay(): void {
  if (flow.state !== `replay`) return;
  replay = null;
  showCard();
}

// ---- Walking to the ball ----------------------------------------------------------------
// After the ball stops the golfer walks along the ground from where he played to his stance
// at it, the camera behind him; a long walk speeds up so none takes more than
// flow.walkMaxTime. Space, Enter or a tap skips it.
const WALK = CONFIG.flow;
let walk: { from: XZ; to: XZ; yaw: number; dist: number; t: number; dur: number; phase: number } | null = null;
const walkAt = new THREE.Vector3();

/** Sets out from `from` to the stance at the ball; false when already there (no walk). */
function startWalk(from: XZ): boolean {
  const to = golfer.feet(new THREE.Vector3()),
    dist = Math.hypot(to.x - from.x, to.z - from.z);
  if (dist < WALK.walkMinDistance) return false; // already there: straight to address
  const speed = Math.max(WALK.walkSpeed, dist / WALK.walkMaxTime);
  walk = { from: { x: from.x, z: from.z }, to: { x: to.x, z: to.z }, yaw: bearing(from, to), dist, t: 0, dur: dist / speed, phase: 0 };
  return true;
}

/** One frame of the walk: along the line, the stride's phase from the distance covered (its
 * rate capped, so a hurried walk is quick steps, not a blur), a footstep each step. */
function walkStep(dt: number): void {
  const w = walk!;
  w.t = Math.min(w.dur, w.t + dt);
  const f = w.t / w.dur,
    x = w.from.x + (w.to.x - w.from.x) * f,
    z = w.from.z + (w.to.z - w.from.z) * f,
    speed = w.dist / w.dur,
    stride = CONFIG.golfer.walk.stride,
    before = Math.floor(w.phase / Math.PI);
  w.phase += dt * Math.min((speed * Math.PI) / (2 * stride), WALK.walkMaxCadence);
  if (Math.floor(w.phase / Math.PI) > before) sound.footstep(course.surfaceAt(x, z));
  const y = course.heightAt(x, z);
  golfer.walk({ x, z }, w.yaw, y, w.phase);
  rig.setWalk(walkAt.set(x, y, z), w.yaw);
  if (w.t >= w.dur) endWalk();
}

/** At the ball (or skipped): the golfer takes his stance and the camera goes behind him. */
function endWalk(): void {
  if (flow.state !== `walk`) return;
  walk = null;
  golfer.setSwing(0);
  placeGolfer();
  flow.go(`address`);
}

// ---- The tweak panel (dev server only; no build carries it) ------------------------------
if (import.meta.env.DEV) void import('./dev/tune').then(m => m.openTune());
// a value changed in the panel: the camera's field of view and the shot preview follow
addEventListener(`tune`, () => {
  camera.fov = CAM.fov;
  camera.updateProjectionMatrix();
  if (previewCtl) invalidatePreview(); // none before the first round
});

// ---- The views follow the flow -----------------------------------------------------------
// What the HUD and the camera show changes with the state, here and only here.
function onFlow(to: FlowState, from: FlowState): void {
  // the state on the page, for checks
  document.body.dataset.state = to;
  if (from === `replay`) {
    hud.replaying(false);
    tracer.clear();
  }
  switch (to) {
    case `flyover`:
      hud.scorecard(false);
      hud.title(false);
      hud.holeLoading(null);
      hud.show(true);
      rig.startFlyover(holeLine(hole));
      break;
    case `address`:
      // after the flyover the camera jumps behind the ball; otherwise it moves there
      if (from !== `swing`) rig.setAddress(ballPos(), game.yaw, putting(), from === `flyover`);
      break;
    case `flight`:
    case `rolling`:
      if (from === `downswing`) rig.setFlight(ball.position);
      break;
    case `settle`:
      rig.setHold();
      break;
    case `walk`:
      walkStep(0);
      break;
    case `replay`:
      hud.scorecard(false);
      hud.show(false);
      hud.replaying(true);
      tracer.clear();
      rig.ball = replayPos;
      rig.setReplay(record[0], record[record.length - 1]);
      break;
    case `card`:
    case `finished`:
      hud.show(true);
      hud.scorecard(true, scoreCard(HOLES, scores), holeIndex);
      break;
    case `loading`:
      hud.scorecard(false);
      hud.show(false);
      break;
  }
}
flow.on(onFlow);
document.body.dataset.state = flow.state;

// ---- Sound ------------------------------------------------------------------------------
const sound = createSound();

// ---- Input ------------------------------------------------------------------------------
const input = bindInput(canvas, hud, {
  press,
  release,
  changeClub,
  start: () => {
    if (flow.is(`card`, `finished`)) cardNext();
    else if (loading.ready) startRound();
    else {
      loading.startWanted = true;
      hud.loading(loading.progress, true);
    }
  },
  canStart: () => flow.is(`title`, `card`, `finished`),
  canDragAim: () => flow.state === `address` && meter.state === `idle`,
  aimBy: r => {
    game.yaw += r;
  },
  toggleView,
  setDifficulty,
  toggleMute: () => {
    sound.start();
    sound.setMuted(!sound.muted);
    hud.setMuted(sound.muted);
  },
  gesture: () => sound.start(),
  skip: () => {
    if (flow.state === `walk`) endWalk();
    if (flow.state === `replay`) endReplay();
  },
  replay: () => {
    if (flow.is(`card`, `finished`)) startReplay();
  },
});
hud.setMuted(sound.muted);
hud.setDifficulty(difficulty);
hud.courseFacts(
  HOLES.length,
  HOLES.reduce((sum, h) => sum + h.par, 0),
  HOLES.reduce((sum, h) => sum + holeLength(h), 0),
);

function resize(): void {
  const w = window.innerWidth,
    h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  for (const d of [carryDots, spreadDots]) d.setViewport(h);
  const portraitPhone = h > w && matchMedia(`(pointer: coarse)`).matches;
  document.getElementById(`rotate`)!.classList.toggle(`hidden`, !portraitPhone);
}
window.addEventListener(`resize`, resize);
resize();

/** Adaptive resolution: drops the pixel ratio when frames are slow, raises it when fast. */
const perf = { acc: 0, n: 0, ratio: maxPixelRatio };
function adaptResolution(dt: number): void {
  perf.acc += dt;
  perf.n++;
  if (perf.acc < 1) return;
  const mean = perf.acc / perf.n;
  perf.acc = 0;
  perf.n = 0;
  let ratio = perf.ratio;
  if (mean > 1 / R.slowFps) ratio = Math.max(maxPixelRatio * R.minPixelRatioScale, ratio - R.pixelRatioDown);
  else if (mean < 1 / R.fastFps) ratio = Math.min(maxPixelRatio, ratio + R.pixelRatioUp);
  if (Math.abs(ratio - perf.ratio) > 0.01) {
    perf.ratio = ratio;
    renderer.setPixelRatio(ratio);
    resize();
  }
}

// ---- The loop ---------------------------------------------------------------------------
// THREE.Timer (Clock is deprecated): update() once a frame, then getDelta(). Not connected
// to page visibility: that stops time in a page reported hidden (as automated browsers can
// be), and flow.maxFrameDt already caps the step after a hidden tab.
const timer = new THREE.Timer(),
  cameraPos = new THREE.Vector3(),
  ballVec = new THREE.Vector3(),
  chestVec = new THREE.Vector3();
let time = 0;
const SHOT_OVER = new Set([`rest`, `holed`, `water`, `ob`]);

/** One frame of the loop in real time: the time since the last, capped, then draw. */
function frame(): void {
  timer.update();
  const dt = Math.min(timer.getDelta(), FLOW.maxFrameDt);
  if (advance(dt)) renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

/** Moves the game on by dt; false between holes, when there is nothing to draw. */
function advance(dt: number): boolean {
  time += dt;
  // between holes the world is being rebuilt: nothing to draw under the hole card
  if (flow.state === `loading`) return false;
  // a manual run draws the same at any speed: the resolution stays put
  if (!manual) adaptResolution(dt);
  if (ball) {
    if (flow.state === `flyover` && rig.flyoverDone) flow.go(`address`);
    if (flow.is(`address`, `swing`)) {
      const turn = (input.keys.ArrowLeft ? -1 : 0) + +!!input.keys.ArrowRight + input.aimHold;
      if (turn && meter.state === `idle`) game.yaw += turn * dt * (putting() ? FLOW.puttAimRate : FLOW.aimRate);
      const result = meter.update(dt);
      if (result) swing(result);
      if (meter.state === `power`) golfer.setSwing(meter.power * POSE.backswingPerPower * (putting() ? POSE.puttBackswingScale : 1));
      placeGolfer();
      rig.yaw = game.yaw;
      updatePreview(time);
    }
    if (flow.state === `walk`) walkStep(dt);
    if (flow.state === `holed`) {
      game.timer += dt;
      if (game.timer * 1000 >= FLOW.scorecardDelayMs) startReplay();
    }
    if (flow.state === `replay`) replayStep(dt);
    if (flow.state === `downswing`) {
      game.timer += dt;
      const f = Math.min(1, game.timer / FLOW.downswingTime);
      golfer.setSwing(game.top! * (1 - f * f));
      if (f >= 1) strike();
    }
    if (flow.is(`flight`, `rolling`, `settle`)) {
      // the follow-through eases out to the finish
      followThrough(dt);
      ball.step(dt);
      if (flow.is(`flight`, `rolling`)) {
        recordT += dt;
        recordSample();
      }
      const p = ball.position;
      if (ball.phase === `roll` && (!lastPress || Math.hypot(p.x - lastPress.x, p.z - lastPress.z) > 0.3)) {
        grass.press(p.x, p.z, 0.3, 0.8, 0.9);
        lastPress = { x: p.x, z: p.z };
      }
      if (ball.phase === `flight`) tracer.add(p.x, p.y, p.z, time);
      const last = flightDots[flightDots.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 5) flightDots.push({ x: p.x, z: p.z });
      const moving = flow.is(`flight`, `rolling`);
      if (moving && SHOT_OVER.has(ball.phase)) {
        // a gimme: at rest close enough to the cup, it is holed and the tap-in counted
        if (ball.phase === `rest` && isGimme(ball.position, hole.pin, rules.gimmeRadius)) {
          ball.holeOut();
          game.stroke += 1;
          hud.banner(`Gimme`, 1.4);
          sound.cup();
        }
        flow.go(`settle`);
        game.timer = 0;
      } else if (moving) {
        // in the air (or bouncing) or along the ground
        const along = ball.phase === `roll`;
        if (along !== (flow.state === `rolling`)) flow.go(along ? `rolling` : `flight`);
      }
      if (flow.state === `settle`) {
        game.timer += dt;
        if (game.timer > FLOW.settleTime) {
          tracer.clear();
          endShot();
        }
      }
      updateInfo();
    }
    // in the replay the ball is drawn where the recording has it
    const replaying = flow.state === `replay`,
      p = replaying ? replayPos : ball.position,
      camDist = camera.position.distanceTo(ballVec.set(p.x, p.y, p.z));
    // the ball drawn render.ballVisualScale times its size (the physics radius is unchanged),
    // grown further with distance so it reads from afar; raised so it sits on the ground
    const shown = BALL_RADIUS * R.ballVisualScale * Math.max(R.ballMinScale, camDist / R.ballScaleDistance);
    ballSprite.position.set(p.x, p.y + Math.max(0, shown - BALL_RADIUS), p.z);
    ballSprite.visible = replaying ? replay!.t < replay!.end : ball.phase !== `holed` && ball.phase !== `water`;
    // the sprite's quad is the ball (inner 40%) and its halo, so the halo scales with it
    ballSprite.scale.setScalar(shown / 0.4);
    drawPreview(time);
    // the view button and the slope arrows: on the green, at address
    const puttView = flow.is(`address`, `swing`) && putting();
    slopeMesh.visible = puttView && rig.topDown;
    hud.setView(puttView, rig.topDown);
    const aiming = flow.is(`address`, `swing`),
      pv = previewCtl.view;
    minimap.draw({
      ball: p,
      history: shotHistory,
      flight: flow.is(`flight`, `rolling`, `settle`) ? flightDots : null,
      path: aiming ? pv.path : null,
      spread: aiming ? pv.spread : null,
      land: aiming ? pv.land : null,
      version: aiming ? previewCtl.version : -1,
    });
    rig.ball = p;
    rig.update(dt, ball.velocity);
    // the golfer fades when the camera is close behind him (the putting view), so the line
    // and the hole show through
    const near = camera.position.distanceTo(golfer.chest(chestVec));
    golfer.setOpacity(CAM.golferFadeMin + (1 - CAM.golferFadeMin) * THREE.MathUtils.smoothstep(near, CAM.golferFadeNear, CAM.golferFadeFar));
    hud.setKeys(keyHints(hintState(flow.state), putting(), !!game.putt?.oneStep));
    hud.setSwing(meter, {
      flow: flow.state,
      carry: aiming ? pv.carry : null,
      feel: game.feel,
      putting: putting(),
      holding: game.holding,
      putt: game.putt,
    });
    const windFrom = Math.atan2(game.wind.x, -game.wind.z);
    hud.setWind(windFrom - game.yaw, Math.hypot(game.wind.x, game.wind.z) * 3.6);
    sun.position.set(p.x + sunDir.x * R.sunDistance, p.y + sunDir.y * R.sunDistance, p.z + sunDir.z * R.sunDistance);
    sun.target.position.set(p.x, p.y, p.z);
  } else {
    // the title: a slow orbit of the hole, round the middle of its tee and pin
    const a = time * CAM.titleOrbitSpeed,
      cx = (hole.tee.x + hole.pin.x) / 2,
      cz = (hole.tee.z + hole.pin.z) / 2;
    camera.position.set(cx + Math.sin(a) * CAM.titleOrbitRadius, CAM.titleOrbitHeight, cz + Math.cos(a) * CAM.titleOrbitRadius);
    camera.lookAt(cx, 0, cz);
  }
  cameraPos.copy(camera.position);
  flag.update(time, game.wind, cameraPos);
  grass.update(time, game.wind, camera);
  trees.update(time, game.wind, camera);
  water?.update(time, game.wind);
  tracer.update(time);
  sound.update(game.wind);
  terrain.userData.update(time);
  return true;
}

// ---- Loading ----------------------------------------------------------------------------
// The world's setup (about 0.2 s of work: the bake's 440k height and surface samples, the
// terrain from those same samples, the trees' billboards, the shaders) runs as a list of
// steps, as many as fit in render.loadSliceMs a frame, so the page stays responsive and the
// title shows a loading bar. Tee off pressed before it is done starts the round as soon as it
// is. Plain frame callbacks, no promises: the replay check steps frames synchronously.
const loading = { ready: false, startWanted: false, progress: 0 };

function progress(p: number): void {
  loading.progress = p;
  if (loading.ready) hud.holeLoading({ number: hole.number, par: hole.par, progress: p });
  else hud.loading(p, loading.startWanted);
}

/** A loading step: returns `more` while it has work left, `yield` to end this frame's slice. */
type LoadStep = () => 'more' | 'yield' | void;

function loadSteps(): LoadStep[] {
  const bakeGen = bakeSteps(course, { sunDir });
  const built: THREE.Object3D[] = [];
  const steps: LoadStep[] = [
    () => {
      const r = bakeGen.next();
      if (!r.done) {
        progress(0.6 * r.value);
        return `more`;
      }
      bake = r.value;
    },
    () => {
      terrain = createTerrain(course, bake!);
      scene.add(terrain);
      minimap = createMinimap(course, document.getElementById(`minimap`) as HTMLCanvasElement, bake!.grid);
      built.push(terrain);
      progress(0.7);
      return `yield`;
    },
    () => {
      trees = createTrees(course, renderer);
      scene.add(trees.group);
      built.push(trees.group);
      progress(0.8);
      return `yield`;
    },
    () => {
      water = createWater(course, bake!, sunDir);
      if (water) scene.add(water.mesh);
      grass = createGrass(course, bake!, renderer);
      scene.add(grass.group);
      flag = createFlag(course);
      scene.add(flag.group);
      slopeMesh = createSlopeArrows(course);
      scene.add(slopeMesh);
      built.push(...(water ? [water.mesh] : []), grass.group, flag.group, slopeMesh);
      progress(0.85);
      return `yield`;
    },
  ];
  // the shaders, one object a frame, so no single frame compiles them all (between holes
  // only the new hole's objects; their programs are mostly cached already)
  const objects = () => (loading.ready ? built : [...scene.children]);
  let k = 0;
  steps.push(() => {
    const list = objects();
    if (k >= list.length) return;
    renderer.compile(list[k++], camera, scene);
    progress(0.85 + (0.15 * k) / list.length);
    return k < list.length ? `more` : undefined;
  });
  return steps;
}

/** Work for the next frame: in a manual run, done at the start of the next step(). */
const later: (() => void)[] = [];
const nextFrame = (fn: () => void): void => {
  if (manual) later.push(fn);
  else requestAnimationFrame(fn);
};

/** Runs the load steps a slice a frame, then done. A manual run does them all at once (now,
 * or at the next step), so the loading takes the same steps however fast the machine is. */
function runSteps(steps: LoadStep[], done: () => void, now = false): void {
  let at = 0;
  const tick = () => {
    const t0 = performance.now();
    while (at < steps.length) {
      const r = steps[at]();
      if (r !== `more`) at++;
      if (!manual && (r === `yield` || performance.now() - t0 > R.loadSliceMs)) break;
    }
    if (at < steps.length) nextFrame(tick);
    else done();
  };
  if (now) tick();
  else nextFrame(tick);
}

/** The world at boot: the first hole, behind the title's loading bar. */
function load(): void {
  const started = performance.now();
  progress(0);
  runSteps(loadSteps(), () => {
    loading.ready = true;
    document.body.dataset.ready = `1`;
    document.body.dataset.loadMs = String(Math.round(performance.now() - started));
    hud.loading(1, false);
    if (!manual) requestAnimationFrame(frame);
    if (loading.startWanted) startRound();
  }, manual);
}

/** Frees the hole's world: its meshes, materials, textures and render targets. */
function disposeWorld(): void {
  for (const o of [terrain, grass.group, flag.group, slopeMesh, ...(water ? [water.mesh] : [])]) {
    scene.remove(o);
    disposeObject(o);
  }
  scene.remove(trees.group);
  trees.dispose();
  if (bake) for (const t of [bake.heightTex, bake.maskTex, bake.lightTex]) t.dispose();
  bake = null;
  water = null;
}

/** Between holes: the hole card's loading bar while the next hole is built, then done. */
function loadHole(index: number, done: () => void): void {
  flow.go(`loading`);
  disposeWorld();
  holeIndex = index;
  course = buildCourse(HOLES[index]);
  hole = course.hole;
  rig.course = course;
  const started = performance.now();
  progress(0);
  runSteps(loadSteps(), () => {
    document.body.dataset.hole = String(hole.number);
    document.body.dataset.holeLoadMs = String(Math.round(performance.now() - started));
    done();
  });
}
document.body.dataset.hole = String(hole.number);
load();

// ---- The hook (window.game): what checks read and drive --------------------------------
const STEP = 1 / 60;

/** n steps of 1/60 s (the loading's work first), then a drawing unless draw is false. */
function step(n = 1, draw = true): void {
  for (let i = 0; i < n; i++) {
    for (const fn of later.splice(0)) fn();
    if (loading.ready) advance(STEP);
  }
  if (draw && loading.ready && flow.state !== `loading`) renderer.render(scene, camera);
}

/** The scene: the game's state (title, flyover, address, ... card), so the one-shot driver's
 * scene rows trace the whole flow. */
const sceneName = (): string => flow.state;

/** The game as plain data, rounded to 0.1 mm: what a check compares between runs. */
function snapshot(): Record<string, unknown> {
  const r = (v: number) => Math.round(v * 1e4) / 1e4,
    p = ball?.position;
  return {
    scene: sceneName(),
    state: flow.state,
    hole: hole.number,
    holes: HOLES.length,
    par: hole.par,
    stroke: game.stroke,
    ball: ball && p ? { x: r(p.x), y: r(p.y), z: r(p.z), lie: game.lie, phase: ball.phase, atRest: ball.phase === `rest`, toPin: r(distToPin()) } : null,
    club: club().id,
    carry: club().carry,
    aim: r(game.yaw),
    putt: game.putt ? { range: r(game.putt.range), pin: r(game.putt.pin), oneStep: game.putt.oneStep } : null,
    meter: { phase: meter.state, power: r(meter.power), marker: r(meter.marker) },
    wind: { x: r(game.wind.x), z: r(game.wind.z), kmh: r(Math.hypot(game.wind.x, game.wind.z) * 3.6) },
    scores: [...scores],
    difficulty,
    rules: rules.difficulty,
    ready: loading.ready,
    time: r(time),
  };
}

const held = new Set<string>();
function holdKey(code: string, on: boolean): void {
  if (on === held.has(code)) return;
  if (on) held.add(code);
  else held.delete(code);
  sendKey(on ? `keydown` : `keyup`, code);
}
install({
  get scene() {
    return sceneName();
  },
  state: Object.assign(() => snapshot(), { toJSON: () => snapshot() }),
  press(code) {
    holdKey(code, true);
    step(1, false);
    holdKey(code, false);
  },
  hold(code, on) {
    if (typeof on === `number`) {
      holdKey(code, true);
      step(on, false);
      holdKey(code, false);
    } else holdKey(code, on);
  },
  release: code => holdKey(code, false),
  step,
  click: target => sendPointer(target, `mouse`),
  tap: target => sendPointer(target, `touch`),
});
