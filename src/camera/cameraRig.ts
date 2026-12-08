// The camera's states: flyover from tee to pin, address (behind the golfer down the aim
// line), putt (lower and closer, or top-down over the ball and the hole), flight (chasing the
// ball) and hold (watching it settle).
// Damped moves, never below the ground, never with a hill between the camera and what it
// looks at, and never with the ball out of frame.
import * as THREE from 'three';
import { CONFIG } from '../config';
import { flyoverTime, pathLength, pointAlong } from '../game/aim';
import type { Course, XYZ, XZ } from '../game/types';

const C = CONFIG.camera;

export type CameraMode = 'address' | 'putt' | 'flyover' | 'flight' | 'hold' | 'walk' | 'replay';

export class CameraRig {
  camera: THREE.PerspectiveCamera;
  course: Course;
  mode: CameraMode = 'address';
  pos = new THREE.Vector3();
  look = new THREE.Vector3();
  /** The flyover's time: the game's clock (Session.fly.t), set before each update. */
  t = 0;
  duration = 0;
  fly!: { path: XZ[]; length: number };
  ball: XYZ | undefined;
  yaw = 0;
  /** Putting: look down on the ball and the hole instead of from behind the ball (V). */
  topDown = false;
  tPos = new THREE.Vector3();
  tLook = new THREE.Vector3();
  /** Scratch for the chase and hold targets: no allocation a frame. */
  private _target = new THREE.Vector3();
  private _f = new THREE.Vector3();
  private _b = new THREE.Vector3();
  private _q = new THREE.Quaternion();
  private _q2 = new THREE.Quaternion();
  /** Walking: the golfer's spot (on the ground) and heading. */
  walker: XYZ | undefined;
  walkYaw = 0;
  /** Last ground direction of flight, kept while the ball is too slow to give one. */
  fdx: number | undefined;
  fdz: number | undefined;
  /** The replay: the shot's ground direction and the camera's distance off its line. */
  rdx = 0;
  rdz = -1;
  replaySide = 0;

  constructor(camera: THREE.PerspectiveCamera, course: Course) {
    this.camera = camera;
    this.course = course;
  }

  /**
   * The flyover: along the hole's centre line (tee, fairway, pin) from high behind the tee to
   * lower behind the pin, looking ahead down the line, so a dogleg is flown round its corner.
   * Longer holes take longer (flyoverPerMetre past flyoverBaseLength).
   */
  startFlyover(path: XZ[], duration?: number): void {
    this.mode = 'flyover';
    this.t = 0;
    this.duration = duration ?? flyoverTime(path);
    this.fly = { path, length: pathLength(path) };
  }

  /** The flyover's camera and look point at s (0 to 1, eased). */
  flyoverAt(s: number, pos: THREE.Vector3, look: THREE.Vector3): void {
    const { path, length } = this.fly,
      h = this.course.heightAt,
      d = s * length,
      at = pointAlong(path, d),
      ahead = pointAlong(path, Math.min(length, d + C.flyoverLookAhead)),
      // the way along the line here, smoothed over a stretch either side (round a corner)
      a = pointAlong(path, Math.max(0, Math.min(d, length - C.flyoverTurn) - C.flyoverTurn)),
      b = pointAlong(path, Math.min(length, Math.max(d, C.flyoverTurn) + C.flyoverTurn)),
      dl = Math.hypot(b.x - a.x, b.z - a.z) || 1,
      dx = (b.x - a.x) / dl,
      dz = (b.z - a.z) / dl,
      px = at.x - dx * C.flyoverBack,
      pz = at.z - dz * C.flyoverBack;
    pos.set(px, Math.max(h(px, pz), h(at.x, at.z)) + C.flyoverStartUp + (C.flyoverEndUp - C.flyoverStartUp) * s, pz);
    look.set(ahead.x, h(ahead.x, ahead.z), ahead.z);
  }

  /** Behind the ball down the aim line; snap jumps there at once. */
  setAddress(ball: XYZ, yaw: number, putting: boolean, snap = false): void {
    this.mode = putting ? 'putt' : 'address';
    this.ball = ball;
    this.yaw = yaw;
    if (snap) {
      this._addressTargets();
      this.pos.copy(this.tPos);
      this.look.copy(this.tLook);
    }
  }

  setFlight(ball: XYZ): void {
    this.mode = 'flight';
    this.ball = ball;
  }

  setHold(): void {
    this.mode = 'hold';
  }

  /** Walking to the ball: behind the golfer at `at` (on the ground), heading `yaw`. */
  setWalk(at: XYZ, yaw: number): void {
    this.mode = 'walk';
    this.walker = at;
    this.walkYaw = yaw;
  }

  /** The shot's replay: from the side of the line `from` to `to` (and a little behind),
   * further off the longer the shot, tracking the ball (set `ball` each frame). */
  setReplay(from: XYZ, to: XYZ): void {
    this.mode = 'replay';
    const len = Math.hypot(to.x - from.x, to.z - from.z) || 1;
    this.rdx = (to.x - from.x) / len;
    this.rdz = (to.z - from.z) / len;
    this.replaySide = Math.min(C.replaySideMax, Math.max(C.replaySideMin, len * C.replaySidePerMetre));
    this._replayTarget(from, this.pos);
    this.look.set(from.x, from.y, from.z);
  }

  /** Where the replay camera wants to be for the ball at `b`: off to the right of the line,
   * back by replayBack of the side distance, up by replayUp of it. */
  _replayTarget(b: XYZ, out: THREE.Vector3): THREE.Vector3 {
    const side = this.replaySide,
      back = side * C.replayBack;
    return out.set(b.x - this.rdz * side - this.rdx * back, b.y + Math.max(C.replayUpMin, side * C.replayUp), b.z + this.rdx * side - this.rdz * back);
  }

  _addressTargets(): void {
    const dx = Math.sin(this.yaw),
      dz = -Math.cos(this.yaw), // yawDir, without the object
      b = this.ball!,
      putt = this.mode === 'putt',
      back = putt ? C.puttBack : C.addressBack,
      up = putt ? C.puttUp : C.addressUp,
      ahead = putt ? C.puttLookAhead : C.addressLookAhead;
    if (putt && this.topDown) {
      this.topDownTargets(b, dx, dz);
      return;
    }
    // the putting view stands off to the right of the line, away from the golfer
    const side = putt ? C.puttSide : 0;
    this.tPos.set(b.x - dx * back - dz * side, b.y + up, b.z - dz * back + dx * side);
    this.tLook.set(b.x + dx * ahead, b.y + (putt ? 0 : C.addressLookUp + this.addressTilt(b, dx, dz) * ahead), b.z + dz * ahead);
  }

  /** At address on a slope: how far the view tips toward the ground the shot is going to (the
   * rise or fall per metre to camera.tiltReach ahead, or the pin if nearer; nothing under
   * tiltDeadband, at most tiltMax), so a tee high above the green looks down on it. */
  addressTilt(b: XYZ, dx: number, dz: number): number {
    const pin = this.course.hole.pin,
      far = Math.max(20, Math.min(C.tiltReach, Math.hypot(pin.x - b.x, pin.z - b.z))),
      t = (this.course.heightAt(b.x + dx * far, b.z + dz * far) - b.y) / far,
      k = Math.max(0, Math.abs(t) - C.tiltDeadband);
    return Math.sign(t) * Math.min(C.tiltMax, k) * C.tiltShare;
  }

  /**
   * Top-down putting: over the middle of the ball and the hole, high enough that both are in
   * frame with topDownMargin to spare, a little behind so the putt runs up the screen.
   */
  topDownTargets(b: XYZ, dx: number, dz: number): void {
    const pin = this.course.hole.pin,
      mx = (b.x + pin.x) / 2,
      mz = (b.z + pin.z) / 2,
      reach = Math.hypot(pin.x - b.x, pin.z - b.z) / 2 + C.topDownMargin,
      tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2),
      tan = Math.min(tanV, tanV * this.camera.aspect),
      h = Math.max(C.topDownMinHeight, reach / tan),
      gy = this.course.heightAt(mx, mz);
    this.tPos.set(mx - dx * h * C.topDownBack, gy + h, mz - dz * h * C.topDownBack);
    this.tLook.set(mx, gy, mz);
  }

  update(dt: number, ballVel: XYZ): void {
    const k = 1 - Math.exp(-dt * C.damping);
    if (this.mode === 'flyover') {
      const f = Math.min(1, this.t / this.duration),
        s = f * f * (3 - 2 * f);
      this.flyoverAt(s, this.pos, this.look);
    } else if (this.mode === 'address' || this.mode === 'putt') {
      this._addressTargets();
      this.pos.lerp(this.tPos, k);
      this.look.lerp(this.tLook, k);
    } else if (this.mode === 'flight') {
      const b = this.ball!,
        speed = Math.hypot(ballVel.x, ballVel.z);
      if (speed > C.chaseMinSpeed) {
        this.fdx = ballVel.x / speed;
        this.fdz = ballVel.z / speed;
      }
      const back = C.chaseBack + Math.min(speed * C.chaseBackPerSpeed, C.chaseBackExtraMax),
        // long shots: higher with the ball's ground speed, so the landing area stays in view
        rise = Math.min(C.riseMax, speed * C.risePerSpeed),
        target = this._target.set(b.x - (this.fdx || 0) * back, b.y + C.chaseUp + rise, b.z - (this.fdz || 0) * back);
      this.pos.lerp(target, 1 - Math.exp(-dt * C.chaseDamping));
      this.look.set(b.x, b.y, b.z);
    } else if (this.mode === 'walk' && this.walker) {
      const w = this.walker,
        dx = Math.sin(this.walkYaw),
        dz = -Math.cos(this.walkYaw),
        kw = 1 - Math.exp(-dt * C.walkDamping);
      this.pos.lerp(this._target.set(w.x - dx * C.walkBack, w.y + C.walkUp, w.z - dz * C.walkBack), kw);
      this.look.lerp(this._b.set(w.x + dx * C.walkLookAhead, w.y + C.walkLookUp, w.z + dz * C.walkLookAhead), kw);
    } else if (this.mode === 'replay' && this.ball) {
      const kr = 1 - Math.exp(-dt * C.replayDamping);
      this.pos.lerp(this._replayTarget(this.ball, this._target), kr);
      this.look.set(this.ball.x, this.ball.y, this.ball.z);
    } else if (this.mode === 'hold' && this.ball) this.look.lerp(this._target.set(this.ball.x, this.ball.y, this.ball.z), k);
    const floor = this.course.heightAt(this.pos.x, this.pos.z) + C.groundClearance;
    if (this.pos.y < floor) this.pos.y = floor;
    // chase and hold: no hill between the camera and the ball, and the ball in frame (the
    // address and putt views keep their framing behind the golfer)
    if (this.ball && (this.mode === 'flight' || this.mode === 'hold' || this.mode === 'replay')) {
      this.pos.y = Math.max(this.pos.y, this.clearLine(this.ball, this.pos), this.overTrees(this.ball, this.pos));
      this.keepInFrame(this.ball);
    }
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  /**
   * The least camera height at which the line from the ball to the camera clears the terrain
   * at every sample, by lineClearance at the camera's end, tapering to none at the ball (which
   * sits on the ground). The camera's own spot is groundClearance's.
   */
  clearLine(look: XYZ, cam: XYZ): number {
    const h = this.course.heightAt,
      n = C.lineSamples;
    let need = -Infinity;
    for (let i = 1; i < n; i++) {
      const s = i / n,
        ground = h(look.x + (cam.x - look.x) * s, look.z + (cam.z - look.z) * s) + C.lineClearance * s;
      // the line's height at s is look.y + s (cam.y - look.y); it must be >= ground
      if (ground > look.y) need = Math.max(need, look.y + (ground - look.y) / s);
    }
    return need;
  }

  /** The least camera height clear of every tree's canopy (a big tree's too, grown by a margin
   * for the drawn leaves): over the top of a canopy the camera is under, and over one that
   * stands between it and the ball (not one by the ball: that one the ball is in). */
  overTrees(look: XYZ, cam: XYZ): number {
    let need = -Infinity;
    const ex = cam.x - look.x,
      ez = cam.z - look.z,
      len2 = ex * ex + ez * ez;
    // (a test's stand-in course may have no trees)
    for (const t of this.course.trees ?? []) {
      const R = t.canopy.radius * 1.3 + 1,
        top = t.canopy.y + R;
      if (cam.y > top) continue;
      const d = Math.hypot(cam.x - t.x, cam.z - t.z);
      if (d < R) need = Math.max(need, t.canopy.y + Math.sqrt(R * R - d * d));
      if (len2 < 1) continue;
      // where the tree sits along the line from the ball (0) to the camera (1), and how far off it
      const s = ((t.x - look.x) * ex + (t.z - look.z) * ez) / len2;
      if (s < 0.3 || s > 1) continue;
      const off = Math.hypot(look.x + ex * s - t.x, look.z + ez * s - t.z);
      if (off < R) need = Math.max(need, look.y + (top - look.y) / s);
    }
    return need;
  }

  /** Turns the look toward the ball when it is further off centre than frameMargin allows. */
  keepInFrame(ball: XYZ): void {
    const cam = this.camera,
      half = THREE.MathUtils.degToRad(cam.fov) / 2,
      limit = C.frameMargin * Math.min(half, Math.atan(Math.tan(half) * cam.aspect)),
      f = this._f.subVectors(this.look, this.pos),
      dist = f.length(),
      b = this._b.set(ball.x - this.pos.x, ball.y - this.pos.y, ball.z - this.pos.z);
    if (dist < 1e-6 || b.lengthSq() < 1e-6) return;
    f.divideScalar(dist);
    b.normalize();
    const angle = Math.acos(THREE.MathUtils.clamp(f.dot(b), -1, 1));
    if (angle <= limit) return;
    // rotate f toward b by (angle - limit), in the plane they share
    const q = this._q.setFromUnitVectors(f, b),
      part = this._q2.identity().slerp(q, (angle - limit) / angle);
    f.applyQuaternion(part);
    this.look.copy(this.pos).addScaledVector(f, dist);
  }

  /** The angle (rad) between the camera's view direction and the ball. */
  offCentre(ball: XYZ): number {
    const f = this._f.subVectors(this.look, this.pos).normalize(),
      b = this._b.set(ball.x - this.pos.x, ball.y - this.pos.y, ball.z - this.pos.z).normalize();
    return Math.acos(THREE.MathUtils.clamp(f.dot(b), -1, 1));
  }
}
