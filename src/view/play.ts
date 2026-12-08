// The 3D view of play: the ball, its tracer, the shot preview (carry dots, dispersion
// markers, landing ring), the golfer and the camera. It reads the session each step and
// follows its flow's changes; it never changes the game.
import * as THREE from 'three';
import { CameraRig } from '../camera/cameraRig';
import { CONFIG } from '../config';
import { holeLine } from '../game/aim';
import { BALL_RADIUS } from '../game/ball';
import type { FlowState } from '../game/flow';
import type { Session } from '../game/session';
import { createGolfer, type Golfer } from '../player/golfer';
import { poseCombat } from './enemies/attackPose';
import { createBallSprite, createDots, createLandingRing } from '../world/markers';
import { createTracer } from '../world/tracer';
import type { Stage } from './scene';
import type { World } from './world';

const R = CONFIG.render;
const CAM = CONFIG.camera;

export interface PlayView {
  rig: CameraRig;
  /** The golfer (Arcade's hazard view staggers him after a blast). */
  golfer: Golfer;
  /** This step's view of the session (dt: the step's seconds). */
  update(dt: number): void;
}

export function createPlayView(stage: Stage, session: Session, world: World): PlayView {
  const { scene, camera } = stage;
  const ballSprite = createBallSprite(stage.sunDir);
  scene.add(ballSprite);
  // the tracer behind the ball in flight, fading with age
  const tracer = createTracer();
  scene.add(tracer.object);
  // the preview: carry dots, the two dispersion end markers, landing ring
  const carryDots = createDots(120, { size: CONFIG.preview.dotSize, opacity: 0.95 }),
    spreadDots = createDots(2, { color: `#ffd6be`, size: 0.5, opacity: 0.9 }),
    ring = createLandingRing(),
    // Arcade's split ball: its two side lines
    sideDots = [0, 1].map(() => createDots(120, { color: `#ffe066`, size: CONFIG.preview.dotSize, opacity: 0.85 }));
  for (const o of [carryDots.object, spreadDots.object, ring.mesh, ...sideDots.map(d => d.object)]) scene.add(o);
  stage.onResize(h => {
    for (const d of [carryDots, spreadDots, ...sideDots]) d.setViewport(h);
  });
  const golfer = createGolfer();
  scene.add(golfer.root);
  const rig = new CameraRig(camera, session.course);

  const ballVec = new THREE.Vector3(),
    chestVec = new THREE.Vector3(),
    walkAt = new THREE.Vector3();
  /** The preview version drawn (-1: none yet this hole). */
  let drawnPreview = -1;
  /** The stance the golfer was last placed at (x NaN: place him again). */
  const placed = { x: NaN, z: NaN, yaw: NaN };

  // ---- The camera and the tracer follow the flow ------------------------------------------
  session.flow.on((to: FlowState, from: FlowState) => {
    // a shot's or the replay's trail ends with it
    if (from === `settle` || from === `replay`) tracer.clear();
    if (from === `walk` || from === `roam` || from === `combat`) placed.x = NaN;
    switch (to) {
      case `flyover`:
        world.flag.setCupRadius(session.rules.cup.radius);
        drawnPreview = -1;
        rig.topDown = false;
        rig.startFlyover(holeLine(session.hole));
        break;
      case `address`:
        // after the flyover the camera jumps behind the ball; otherwise it moves there
        if (from !== `swing`) rig.setAddress(session.ballPos, session.yaw, session.putting, from === `flyover`);
        break;
      case `flight`:
      case `rolling`:
        if (from === `downswing`) {
          tracer.clear();
          rig.setFlight(session.ballPos);
        }
        break;
      case `settle`:
        rig.setHold();
        break;
      case `replay`: {
        const rec = session.record;
        tracer.clear();
        rig.ball = session.replay!.pos;
        rig.setReplay(rec[0], rec[rec.length - 1]);
        break;
      }
    }
  });
  session.on(e => {
    if (e.type === `club`) rig.setAddress(session.ballPos, session.yaw, session.putting);
    if (e.type === `course`) rig.course = session.course;
  });

  /** The stride shown while roaming: it settles to the feet together when he stops. */
  let roamPhase = 0;

  /** The golfer: walking, or at his stance with the swing the session has. */
  function golferStep(dt: number): void {
    const r = session.roam;
    if (session.state === `roam` && r) {
      // Arcade's free walk: he walks (or stands) where the player has him; the camera behind,
      // along its own trailing heading
      const y = session.groundAt(r.x, r.z),
        moving = Math.hypot(r.vx, r.vz) > 0.05;
      roamPhase = moving ? r.phase : roamPhase + (Math.round(roamPhase / Math.PI) * Math.PI - roamPhase) * Math.min(1, dt * 10);
      golfer.walk({ x: r.x, z: r.z }, r.heading, y, roamPhase);
      rig.setWalk(walkAt.set(r.x, y, r.z), r.camYaw);
      return;
    }
    const w = session.walk;
    if (session.state === `walk` && w) {
      golfer.walk(w.at, w.yaw, w.at.y, w.phase);
      rig.setWalk(walkAt.set(w.at.x, w.at.y, w.at.z), w.yaw);
      return;
    }
    // Arcade: a fight on the walk: he stands and swings at the enemy (the camera stays behind)
    if (session.state === `combat`) {
      const g = session.golfer;
      poseCombat(golfer, session);
      // (a fight off the roam keeps the roam's camera heading, so the view does not swing round)
      rig.setWalk(walkAt.set(g.x, session.groundAt(g.x, g.z), g.z), session.roam ? session.roam.camYaw : g.heading);
      return;
    }
    const st = session.stance;
    // on a moving (Arcade) green he stands on its surface now, so he is placed every step
    if (st.x !== placed.x || st.z !== placed.z || st.yaw !== placed.yaw || session.hazards?.timedGreen) {
      Object.assign(placed, st);
      golfer.placeAt(st, st.yaw, session.groundAt(st.x, st.z));
    }
    golfer.setPutting(session.putting);
    if (golfer.swing !== session.swing) golfer.setSwing(session.swing);
  }

  /** The carry dots, dispersion markers and landing ring, uploaded only when they changed. */
  function drawPreview(time: number): void {
    const show = session.aiming,
      ctl = session.preview!,
      pv = ctl.view,
      putting = session.putting;
    carryDots.object.visible = spreadDots.object.visible = show;
    ring.mesh.visible = show && !!pv.land;
    for (let i = 0; i < sideDots.length; i++) sideDots[i].object.visible = show && !!pv.sides?.[i];
    if (!show) return;
    if (drawnPreview !== ctl.version) {
      drawnPreview = ctl.version;
      // a putt's line runs to rest and fades toward its end
      carryDots.set(pv.path, undefined, putting ? CONFIG.preview.puttFadeTo : 1);
      // a putt's dots are smaller: they are close to the camera and 0.6 m apart
      carryDots.material.uniforms.uSize.value = putting ? CONFIG.preview.puttDotSize : CONFIG.preview.dotSize;
      spreadDots.set(pv.spread);
      pv.sides?.forEach((p, i) => sideDots[i]?.set(p));
      if (pv.land) {
        const b = session.ballPos,
          s = Math.max(1.2, Math.hypot(pv.land.x - b.x, pv.land.z - b.z) / 45);
        ring.mesh.position.set(pv.land.x, session.course.heightAt(pv.land.x, pv.land.z) + 0.1, pv.land.z);
        ring.mesh.scale.setScalar(s);
      }
    }
    ring.update(time);
  }

  function update(dt: number): void {
    const time = session.time,
      ball = session.ball;
    if (!ball) {
      // the title: a slow orbit of the hole, round the middle of its tee and pin
      const hole = session.hole,
        a = time * CAM.titleOrbitSpeed,
        cx = (hole.tee.x + hole.pin.x) / 2,
        cz = (hole.tee.z + hole.pin.z) / 2;
      camera.position.set(cx + Math.sin(a) * CAM.titleOrbitRadius, CAM.titleOrbitHeight, cz + Math.cos(a) * CAM.titleOrbitRadius);
      camera.lookAt(cx, 0, cz);
      tracer.update(time);
      return;
    }
    golferStep(dt);
    const state = session.state,
      replay = session.replay,
      replaying = state === `replay` && !!replay,
      p = session.shownBall;
    // the tracer: the ball in the air, or the replay's ball where it was in the air
    if (session.flow.is(`flight`, `rolling`, `settle`) && ball.phase === `flight`) tracer.add(p.x, p.y, p.z, time);
    if (replaying && replay.air) tracer.add(p.x, p.y, p.z, time);
    // the ball drawn render.ballVisualScale times its size (the physics radius is unchanged),
    // grown further with distance so it reads from afar; raised so it sits on the ground
    const camDist = camera.position.distanceTo(ballVec.set(p.x, p.y, p.z)),
      shown = BALL_RADIUS * R.ballVisualScale * Math.max(R.ballMinScale, camDist / R.ballScaleDistance);
    ballSprite.position.set(p.x, p.y + Math.max(0, shown - BALL_RADIUS), p.z);
    ballSprite.visible = replaying ? replay.t < replay.end : ball.phase !== `holed` && ball.phase !== `water`;
    // the sprite's quad is the ball (inner 40%) and its halo, so the halo scales with it
    ballSprite.scale.setScalar(shown / 0.4);
    drawPreview(time);
    // the slope arrows: on the green, at address, in the top-down view (Spirit Level: always)
    world.slopeMesh.visible = session.slopeArrows;
    const aiming = session.aiming,
      ctl = session.preview!,
      pv = ctl.view;
    world.minimap.draw({
      ball: p,
      history: session.shotHistory,
      flight: session.flow.is(`flight`, `rolling`, `settle`) ? session.flightDots : null,
      path: aiming ? pv.path : null,
      spread: aiming ? pv.spread : null,
      land: aiming ? pv.land : null,
      version: aiming ? ctl.version : -1,
    });
    // the camera: the flyover on the game's clock, the aim at address, the putting view
    if (state === `flyover`) rig.t = session.fly.t;
    if (aiming) rig.yaw = session.yaw;
    rig.topDown = session.topDown;
    rig.ball = p;
    rig.update(dt, ball.velocity);
    // the golfer fades when the camera is close behind him (the putting view), so the line
    // and the hole show through
    const near = camera.position.distanceTo(golfer.chest(chestVec));
    golfer.setOpacity(CAM.golferFadeMin + (1 - CAM.golferFadeMin) * THREE.MathUtils.smoothstep(near, CAM.golferFadeNear, CAM.golferFadeFar));
    stage.followSun(p);
    tracer.update(time);
  }

  return { rig, update, golfer };
}
