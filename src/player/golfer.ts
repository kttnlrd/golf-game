// The golfer, built in code (no model files): a proportioned figure of cylinders and spheres
// (pelvis, chest, neck, head with a cap, upper arms and forearms with elbows, thighs and shins
// with knees, shoes, a gloved lead hand) posed each frame from a few targets with two-bone
// IK, so both hands stay on the grip and elbows and knees bend the right way.
// Two poses: at the ball (a swing angle the meter drives: address, backswing with the wrists
// cocking, impact, follow-through to a turned finish) and walking (a phase: legs and arms
// swing, the body bobs, the club carried in the trail hand). It can be faded when the camera
// is close (the putting view from behind). Sizes and colours: data/config.json `golfer`.
// Frame: the root sits at the ball (or, walking, between the feet), the golfer faces +x and
// the target is -z, as in the original build.
import * as THREE from 'three';
import { CONFIG } from '../config';
import type { XZ } from '../game/types';

const G = CONFIG.golfer;

const COLORS = {
  shirt: G.shirt,
  trousers: G.trousers,
  skin: `#e0b48a`,
  cap: G.cap,
  glove: `#f4f4f0`,
  shoe: `#f2f2ee`,
  sole: `#3a3a3a`,
  belt: `#2a2420`,
  steel: `#cfd6de`,
  grip: `#222222`,
  clubHead: `#8a9097`,
};

export interface Golfer {
  root: THREE.Group;
  shaft: THREE.Mesh;
  head: THREE.Mesh;
  /** Swing angle about the shoulders: positive back, negative through. */
  setSwing(angle: number): void;
  readonly swing: number;
  /** At the ball: the root at the ball, facing across the aim line. */
  placeAt(ball: XZ, yaw: number, groundY: number): void;
  setPutting(on: boolean): void;
  /** Walking: between the feet at `at`, heading `yaw` (0 = toward -z), the stride's phase
   * in radians (one full cycle = two steps). */
  walk(at: XZ, yaw: number, groundY: number, phase: number): void;
  /** Arcade's attack (a horizontal swing at an enemy): standing at `at`, facing `heading`
   * (0 = toward -z), the swing's phase k: 1 wound back, 0 the club through in front, -1 the
   * finish. One small function (poseAttack) a model-based golfer can replace. */
  attack(at: XZ, heading: number, groundY: number, k: number): void;
  /** 1 opaque; less fades the figure (the camera close behind it). */
  setOpacity(opacity: number): void;
  /** A point on the golfer's chest, in world space (for the camera's fade). */
  chest(out: THREE.Vector3): THREE.Vector3;
  /** The point between the feet, in world space (where a walk starts and ends). */
  feet(out: THREE.Vector3): THREE.Vector3;
  /** Where the hands are drawn and where the grip is, in the root's frame (for checks). */
  grip(): { lead: THREE.Vector3; trail: THREE.Vector3; grip: THREE.Vector3; clubDir: THREE.Vector3; head: THREE.Vector3 };
}

const Y = new THREE.Vector3(0, 1, 0);
const v = () => new THREE.Vector3();

/** A cylinder of unit height from a to b. */
function placeLimb(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, scratch: THREE.Vector3): void {
  scratch.subVectors(b, a);
  const len = scratch.length();
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  if (len > 1e-6) mesh.quaternion.setFromUnitVectors(Y, scratch.divideScalar(len));
  mesh.scale.set(1, Math.max(len, 1e-4), 1);
}

/**
 * Two-bone IK: the joint (elbow, knee) between root and target for bones l1, l2, bent toward
 * pole. A target out of reach straightens the limb along the line; `end` is where it ends.
 */
export function solveTwoBone(
  root: THREE.Vector3,
  target: THREE.Vector3,
  l1: number,
  l2: number,
  pole: THREE.Vector3,
  joint: THREE.Vector3,
  end: THREE.Vector3,
): void {
  const d = end.subVectors(target, root),
    raw = d.length() || 1e-6,
    dist = THREE.MathUtils.clamp(raw, Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4),
    dx = d.x / raw,
    dy = d.y / raw,
    dz = d.z / raw,
    cosA = THREE.MathUtils.clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1),
    sinA = Math.sqrt(1 - cosA * cosA);
  // the pole's direction, square to the line
  let px = pole.x - root.x,
    py = pole.y - root.y,
    pz = pole.z - root.z;
  const along = px * dx + py * dy + pz * dz;
  px -= dx * along;
  py -= dy * along;
  pz -= dz * along;
  const pl = Math.hypot(px, py, pz) || 1;
  joint.set(root.x + dx * l1 * cosA + (px / pl) * l1 * sinA, root.y + dy * l1 * cosA + (py / pl) * l1 * sinA, root.z + dz * l1 * cosA + (pz / pl) * l1 * sinA);
  // the limb's end: the target when in reach, else as far as the straight limb goes
  if (raw <= l1 + l2) end.copy(target);
  else end.set(root.x + dx * dist, root.y + dy * dist, root.z + dz * dist);
}

export function createGolfer(): Golfer {
  const root = new THREE.Group(),
    materials: THREE.MeshLambertMaterial[] = [],
    mat = (color: string) => {
      const m = new THREE.MeshLambertMaterial({ color });
      materials.push(m);
      return m;
    },
    M = Object.fromEntries(Object.entries(COLORS).map(([k, c]) => [k, mat(c)])) as Record<keyof typeof COLORS, THREE.MeshLambertMaterial>,
    unitCyl = (r0: number, r1 = r0, seg = 10) => new THREE.CylinderGeometry(r1, r0, 1, seg),
    mesh = (geo: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = root) => {
      const o = new THREE.Mesh(geo, m);
      o.castShadow = true;
      parent.add(o);
      return o;
    },
    ball = (r: number, m: THREE.Material) => mesh(new THREE.SphereGeometry(r, 12, 9), m);

  // ---- the parts ----------------------------------------------------------------------
  const pelvis = mesh(new THREE.CapsuleGeometry(0.135, 0.14, 4, 10), M.trousers),
    belt = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 14), M.belt),
    chest = mesh(new THREE.CapsuleGeometry(0.155, 0.3, 4, 12), M.shirt),
    shoulderBar = mesh(unitCyl(0.072), M.shirt),
    shoulderBalls = [ball(0.075, M.shirt), ball(0.075, M.shirt)],
    neck = mesh(unitCyl(0.05), M.skin),
    headGroup = new THREE.Group();
  root.add(headGroup);
  const skull = mesh(new THREE.SphereGeometry(0.1, 16, 12), M.skin, headGroup),
    capDome = mesh(new THREE.SphereGeometry(0.106, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.cap, headGroup),
    bill = mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.012, 16, 1, false, -Math.PI / 2, Math.PI), M.cap, headGroup),
    capButton = mesh(new THREE.SphereGeometry(0.014, 6, 5), M.glove, headGroup),
    nose = mesh(new THREE.SphereGeometry(0.018, 6, 5), M.skin, headGroup);
  skull.scale.set(0.95, 1.1, 1);
  capDome.position.y = 0.025;
  capDome.scale.set(1, 0.85, 1.05);
  bill.position.set(0, 0.03, 0.08);
  bill.scale.set(1, 1, 0.9);
  capButton.position.y = 0.118;
  nose.position.set(0, -0.01, 0.1);
  const limbs = () => ({
      upper: mesh(unitCyl(0.05, 0.045), M.shirt),
      fore: mesh(unitCyl(0.04, 0.034), M.skin),
      elbow: ball(0.043, M.skin),
    }),
    legs = () => ({
      thigh: mesh(unitCyl(0.085, 0.068), M.trousers),
      shin: mesh(unitCyl(0.064, 0.052), M.trousers),
      knee: ball(0.068, M.trousers),
      shoe: mesh(new THREE.SphereGeometry(1, 12, 8).scale(0.13, 0.05, 0.052), M.shoe),
      sole: mesh(new THREE.CylinderGeometry(1, 1, 1, 12).scale(0.125, 0.018, 0.05), M.sole),
    }),
    arms = { lead: limbs(), trail: limbs() },
    legPair = { lead: legs(), trail: legs() },
    hands = { lead: ball(0.045, M.glove), trail: ball(0.045, M.skin) };
  // the club: grip, shaft and head along -y from the grip end (scaled to its length)
  const club = new THREE.Group();
  root.add(club);
  const grip = mesh(new THREE.CylinderGeometry(0.014, 0.012, 0.25, 8), M.grip, club),
    shaft = mesh(new THREE.CylinderGeometry(0.007, 0.0095, 1, 6), M.steel, club),
    ironHead = mesh(new THREE.BoxGeometry(0.075, 0.045, 0.022), M.clubHead, club),
    putterHead = mesh(new THREE.BoxGeometry(0.11, 0.025, 0.035), M.clubHead, club);
  grip.position.y = -0.125;

  // ---- the pose -----------------------------------------------------------------------
  const p = {
      hip: v(),
      up: v(),
      facing: v(),
      shoulder: v(),
      shoulderLine: v(),
      hipLine: v(),
      leadShoulder: v(),
      trailShoulder: v(),
      leadHip: v(),
      trailHip: v(),
      leadHand: v(),
      trailHand: v(),
      leadFoot: v(),
      trailFoot: v(),
      leadElbowPole: v(),
      trailElbowPole: v(),
      kneePole: v(),
      look: v(),
      gripAt: v(),
      clubDir: v(),
    },
    s = { a: v(), b: v(), c: v(), d: v(), e: v(), q: new THREE.Quaternion(), m: new THREE.Matrix4(), x: v(), z: v() };
  let swing = 0,
    putting = false,
    clubLen = G.full.clubLength;

  /** Places every part from the pose targets in p. */
  function apply(): void {
    const { a, b, c, d } = s;
    // the trunk
    pelvis.position.copy(p.hip);
    pelvis.quaternion.setFromUnitVectors(Y, p.hipLine);
    belt.position.copy(p.hip).addScaledVector(p.up, 0.09);
    belt.quaternion.setFromUnitVectors(Y, p.up);
    a.copy(p.hip).addScaledVector(p.up, 0.16);
    b.copy(p.shoulder).addScaledVector(p.up, -0.1);
    chest.position.addVectors(a, b).multiplyScalar(0.5);
    chest.quaternion.setFromUnitVectors(Y, c.subVectors(b, a).normalize());
    // the shoulders reach toward a hand the arm alone cannot (at address the trail hand sits
    // low on the grip, at the top the lead arm is stretched across)
    for (const [sh, hand] of [
      [p.leadShoulder, p.leadHand],
      [p.trailShoulder, p.trailHand],
    ]) {
      const dist = sh.distanceTo(hand),
        reach = (G.upperArm + G.foreArm) * 0.995;
      if (dist > reach) sh.lerp(hand, Math.min(dist - reach, G.shoulderReach) / dist);
    }
    placeLimb(shoulderBar, p.leadShoulder, p.trailShoulder, c);
    shoulderBalls[0].position.copy(p.leadShoulder);
    shoulderBalls[1].position.copy(p.trailShoulder);
    a.copy(p.shoulder);
    b.copy(p.shoulder).addScaledVector(p.up, 0.12);
    placeLimb(neck, a, b, c);
    // the head: above the neck, looking at p.look
    headGroup.position.copy(p.shoulder).addScaledVector(p.up, 0.2);
    const f = s.z.subVectors(p.look, headGroup.position).normalize(),
      r = s.x.crossVectors(p.up, f).normalize(),
      u = d.crossVectors(f, r).normalize();
    s.m.makeBasis(r, u, f);
    headGroup.quaternion.setFromRotationMatrix(s.m);
    // arms: shoulder to hand, elbows bent toward their poles
    for (const side of [`lead`, `trail`] as const) {
      const arm = arms[side],
        sh = side === `lead` ? p.leadShoulder : p.trailShoulder,
        hand = side === `lead` ? p.leadHand : p.trailHand,
        pole = side === `lead` ? p.leadElbowPole : p.trailElbowPole;
      solveTwoBone(sh, hand, G.upperArm, G.foreArm, pole, a, b);
      placeLimb(arm.upper, sh, a, c);
      placeLimb(arm.fore, a, b, c);
      arm.elbow.position.copy(a);
      hands[side].position.copy(b);
    }
    // legs: hip to ankle, knees toward the pole; the shoe under the ankle, along the facing
    const yawShoe = Math.atan2(-p.facing.z, p.facing.x);
    for (const side of [`lead`, `trail`] as const) {
      const leg = legPair[side],
        hipJ = side === `lead` ? p.leadHip : p.trailHip,
        foot = side === `lead` ? p.leadFoot : p.trailFoot;
      solveTwoBone(hipJ, foot, G.thigh, G.shin, p.kneePole, a, b);
      placeLimb(leg.thigh, hipJ, a, c);
      placeLimb(leg.shin, a, b, c);
      leg.knee.position.copy(a);
      leg.shoe.position.set(b.x + p.facing.x * 0.05, b.y - 0.03, b.z + p.facing.z * 0.05);
      leg.shoe.rotation.set(0, yawShoe, 0);
      leg.sole.position.set(leg.shoe.position.x, leg.shoe.position.y - 0.035, leg.shoe.position.z);
      leg.sole.rotation.set(0, yawShoe, 0);
    }
    // the club: from the grip end along clubDir
    club.position.copy(p.gripAt);
    club.quaternion.setFromUnitVectors(Y, c.copy(p.clubDir).negate());
    shaft.scale.y = clubLen - 0.05;
    shaft.position.y = -(clubLen - 0.05) / 2;
    ironHead.position.set(0, -clubLen + 0.015, 0.03);
    putterHead.position.set(0, -clubLen + 0.01, 0);
    ironHead.visible = !putting;
    putterHead.visible = putting;
  }

  // ---- at the ball ----------------------------------------------------------------------
  const smooth = THREE.MathUtils.smoothstep;
  /** The pose at the ball for swing angle `angle`: the arms and club swing as one lever round
   * the shoulders in the swing plane, the wrists cock on the way back and fold through, the
   * shoulders and hips turn, the trail heel comes up at the finish. */
  function poseSwing(angle: number): void {
    const P = putting ? G.putt : G.full,
      back = Math.max(0, angle),
      thru = Math.max(0, -angle),
      { a, b, c } = s;
    // stance: feet across the line, the hips back, the spine tilted toward the ball
    const fx = -P.ballDistance;
    p.facing.set(1, 0, 0);
    p.hip.set(fx - P.hipBack, P.hipHeight, 0);
    p.up.set(Math.sin(P.spineTilt), Math.cos(P.spineTilt), 0);
    p.shoulder.copy(p.hip).addScaledVector(p.up, G.spine);
    // the swing plane: through the address shoulders, the address grip and the target line
    const d0 = b.set(Math.cos(P.lie), -Math.sin(P.lie), 0),
      g0 = c.set(0, G.clubHeadY, 0).addScaledVector(d0, -P.clubLength);
    g0.z -= P.handsForward;
    const centre = s.d.copy(p.shoulder),
      arm0 = s.e.subVectors(g0, centre),
      axis = s.x.crossVectors(arm0, s.z.set(0, 0, 1)).normalize(),
      hinge = putting ? 0 : G.wristCock * smooth(back, 0.35, 1.9) - G.wristFold * smooth(thru, 0.5, 2.1);
    // the arms turn less than the swing angle; the wrists make up the rest at the top
    const arms = angle * (putting ? 1 : G.armPerSwing);
    s.q.setFromAxisAngle(axis, arms);
    p.gripAt.copy(arm0).applyQuaternion(s.q).add(centre);
    s.q.setFromAxisAngle(axis, arms + hinge);
    p.clubDir.copy(d0).applyQuaternion(s.q);
    clubLen = P.clubLength;
    p.leadHand.copy(p.gripAt).addScaledVector(p.clubDir, 0.03);
    p.trailHand.copy(p.gripAt).addScaledVector(p.clubDir, 0.12);
    // the turn: shoulders round the spine, hips less (back: away from the target)
    const k = putting ? G.puttTurnScale : 1,
      turn = (-back * G.shoulderTurn + thru * G.shoulderTurnThrough) * k,
      hipTurn = (-back * G.hipTurn + thru * G.hipTurnThrough) * k;
    s.q.setFromAxisAngle(p.up, turn);
    p.shoulderLine.set(0, 0, 1).applyQuaternion(s.q);
    p.leadShoulder.copy(p.shoulder).addScaledVector(p.shoulderLine, -G.shoulderHalf);
    p.trailShoulder.copy(p.shoulder).addScaledVector(p.shoulderLine, G.shoulderHalf);
    // the turned shoulders tilt: lead lower going back, trail lower through
    p.leadShoulder.y -= 0.05 * smooth(back, 0, 2) * k;
    p.trailShoulder.y -= G.trailDrop + 0.06 * smooth(thru, 0, 1.5) * k;
    p.hipLine.set(Math.sin(hipTurn), 0, Math.cos(hipTurn));
    p.leadHip.copy(p.hip).addScaledVector(p.hipLine, -G.hipHalf);
    p.trailHip.copy(p.hip).addScaledVector(p.hipLine, G.hipHalf);
    // feet; at the finish the trail heel lifts and turns in
    const width = P.stanceHalf,
      lift = putting ? 0 : smooth(thru, 0.4, 1.8);
    p.leadFoot.set(fx, G.ankle, -width);
    p.trailFoot.set(fx - 0.04 * lift, G.ankle + 0.07 * lift, width - 0.08 * lift);
    // knees forward over the toes; elbows: the lead down and out, the trail tucked to the side
    p.kneePole.set(fx + 1, 0.5, 0);
    p.leadElbowPole.copy(p.leadShoulder).add(a.set(0.1, -0.4, -0.6));
    p.trailElbowPole.copy(p.trailShoulder).add(a.set(-0.1, -0.6, 0.5 + back * 0.2));
    // eyes on the ball until it is gone, then up the line
    const follow = smooth(thru, 0.6, 1.6);
    p.look.set(THREE.MathUtils.lerp(0, -0.5, follow), THREE.MathUtils.lerp(0, 1.2, follow), THREE.MathUtils.lerp(0, -6, follow));
    apply();
  }

  // ---- walking --------------------------------------------------------------------------
  /** The walking pose at phase w: steps along +x, the body bobbing, arms swinging. */
  function poseWalk(w: number): void {
    const W = G.walk,
      { a } = s;
    p.facing.set(1, 0, 0);
    const bob = W.bob * Math.cos(2 * w);
    p.hip.set(0, W.hipHeight + bob, 0);
    p.up.set(Math.sin(W.lean), Math.cos(W.lean), 0);
    p.shoulder.copy(p.hip).addScaledVector(p.up, G.spine);
    // a little counter-turn of the shoulders against the hips
    const sway = Math.sin(w);
    p.shoulderLine.set(-0.12 * sway, 0, 1).normalize();
    p.hipLine.set(0.1 * sway, 0, 1).normalize();
    p.leadShoulder.copy(p.shoulder).addScaledVector(p.shoulderLine, -G.shoulderHalf);
    p.trailShoulder.copy(p.shoulder).addScaledVector(p.shoulderLine, G.shoulderHalf);
    p.leadHip.copy(p.hip).addScaledVector(p.hipLine, -G.hipHalf);
    p.trailHip.copy(p.hip).addScaledVector(p.hipLine, G.hipHalf);
    // each foot: forward and back by the stride, lifted while it swings forward
    const foot = (out: THREE.Vector3, ph: number, z: number) =>
      out.set(W.stride * Math.sin(ph), G.ankle + W.lift * Math.max(0, Math.cos(ph)) ** 1.5, z);
    foot(p.leadFoot, w, -W.footHalf);
    foot(p.trailFoot, w + Math.PI, W.footHalf);
    p.kneePole.set(2, 0.5, 0);
    // hands swing opposite to the feet; the trail hand carries the club
    const hang = (out: THREE.Vector3, sh: THREE.Vector3, ph: number, side: number) =>
      out.set(sh.x + W.armSwing * Math.sin(ph) + 0.03, sh.y - 0.6 + 0.04 * Math.abs(Math.sin(ph)), sh.z + side * 0.06);
    hang(p.leadHand, p.leadShoulder, w + Math.PI, -1);
    hang(p.trailHand, p.trailShoulder, w, 1);
    p.leadElbowPole.copy(p.leadShoulder).add(a.set(-1, -0.3, -0.2));
    p.trailElbowPole.copy(p.trailShoulder).add(a.set(-1, -0.3, 0.2));
    p.gripAt.copy(p.trailHand).addScaledVector(Y, 0.05);
    p.clubDir.set(0.55, -0.83, 0.05).normalize();
    clubLen = putting ? G.putt.clubLength : G.full.clubLength;
    p.look.set(6, 1.2 + bob, 0);
    apply();
  }

  // ---- attacking (Arcade) ---------------------------------------------------------------
  /** A horizontal swing, as with a bat: feet wide, the club held out at chest height and swung
   * round on a level arc, the shoulders turning with it. k: 1 wound back (to the trail side),
   * 0 through in front, -1 the finish (the lead side). */
  function poseAttack(k: number): void {
    const { a } = s;
    p.facing.set(1, 0, 0);
    p.hip.set(-0.02, G.walk.hipHeight - 0.05, 0);
    p.up.set(0.1, 1, 0).normalize();
    p.shoulder.copy(p.hip).addScaledVector(p.up, G.spine);
    const turn = k * 0.7;
    s.q.setFromAxisAngle(Y, turn);
    p.shoulderLine.set(0, 0, 1).applyQuaternion(s.q);
    p.leadShoulder.copy(p.shoulder).addScaledVector(p.shoulderLine, -G.shoulderHalf);
    p.trailShoulder.copy(p.shoulder).addScaledVector(p.shoulderLine, G.shoulderHalf);
    p.hipLine.set(Math.sin(turn * 0.35), 0, Math.cos(turn * 0.35));
    p.leadHip.copy(p.hip).addScaledVector(p.hipLine, -G.hipHalf);
    p.trailHip.copy(p.hip).addScaledVector(p.hipLine, G.hipHalf);
    p.leadFoot.set(0.04, G.ankle, -0.26);
    p.trailFoot.set(-0.04, G.ankle + 0.03 * Math.max(0, -k), 0.26);
    p.kneePole.set(2, 0.5, 0);
    // the hands on a level arc round the chest; the club lags behind them on the way through
    const ang = k * 1.45,
      lag = 0.55 * k;
    p.gripAt.set(p.shoulder.x + Math.cos(ang) * 0.42, p.shoulder.y - 0.3, p.shoulder.z + Math.sin(ang) * 0.42);
    p.clubDir.set(Math.cos(ang + lag), -0.12, Math.sin(ang + lag)).normalize();
    p.leadHand.copy(p.gripAt).addScaledVector(p.clubDir, 0.03);
    p.trailHand.copy(p.gripAt).addScaledVector(p.clubDir, 0.12);
    p.leadElbowPole.copy(p.leadShoulder).add(a.set(0, -0.6, -0.4));
    p.trailElbowPole.copy(p.trailShoulder).add(a.set(0, -0.6, 0.4));
    p.look.set(4, 1.2, 0);
    clubLen = putting ? G.putt.clubLength : G.full.clubLength;
    apply();
  }

  // ---- fading ---------------------------------------------------------------------------
  let opacity = 1;
  const chestLocal = v();
  poseSwing(0);
  return {
    root,
    shaft,
    head: ironHead,
    setSwing(angle) {
      swing = angle;
      poseSwing(angle);
    },
    get swing() {
      return swing;
    },
    placeAt(at, yaw, groundY) {
      root.position.set(at.x, groundY, at.z);
      root.rotation.y = -yaw;
      poseSwing(swing);
    },
    setPutting(on) {
      if (on === putting) return;
      putting = on;
      poseSwing(swing);
    },
    walk(at, yaw, groundY, phase) {
      root.position.set(at.x, groundY, at.z);
      // local +x along the heading (sin yaw, -cos yaw)
      root.rotation.y = Math.PI / 2 - yaw;
      poseWalk(phase);
    },
    attack(at, heading, groundY, k) {
      root.position.set(at.x, groundY, at.z);
      root.rotation.y = Math.PI / 2 - heading;
      poseAttack(k);
    },
    setOpacity(o) {
      if (Math.abs(o - opacity) < 0.005) return;
      opacity = o;
      const fade = o < 0.999;
      for (const m of materials) {
        m.opacity = o;
        if (m.transparent !== fade) {
          m.transparent = fade;
          m.needsUpdate = true;
        }
      }
    },
    feet(out) {
      out.addVectors(p.leadFoot, p.trailFoot).multiplyScalar(0.5);
      out.y = 0;
      root.updateMatrixWorld();
      return root.localToWorld(out);
    },
    grip() {
      const head = p.gripAt.clone().addScaledVector(p.clubDir, clubLen);
      return { lead: hands.lead.position.clone(), trail: hands.trail.position.clone(), grip: p.gripAt.clone(), clubDir: p.clubDir.clone(), head };
    },
    chest(out) {
      chestLocal.copy(p.shoulder).addScaledVector(p.up, -0.2);
      root.updateMatrixWorld();
      return root.localToWorld(out.copy(chestLocal));
    },
  };
}
