// The camera's states: flyover from tee to pin, address (behind the golfer down the aim
// line), putt (lower and closer), flight (chasing the ball) and hold (watching it settle).
// Damped moves, never below the ground.
import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Course, XYZ, XZ } from '../game/types';

const C = CONFIG.camera;

export type CameraMode = 'address' | 'putt' | 'flyover' | 'flight' | 'hold';

export class CameraRig {
  camera: THREE.PerspectiveCamera;
  course: Course;
  mode: CameraMode = 'address';
  pos = new THREE.Vector3();
  look = new THREE.Vector3();
  t = 0;
  duration = 0;
  fly!: { from: THREE.Vector3; to: THREE.Vector3; lookFrom: THREE.Vector3; lookTo: THREE.Vector3 };
  ball: XYZ | undefined;
  yaw = 0;
  tPos = new THREE.Vector3();
  tLook = new THREE.Vector3();
  /** Scratch for the chase and hold targets: no allocation a frame. */
  private _target = new THREE.Vector3();
  /** Last ground direction of flight, kept while the ball is too slow to give one. */
  fdx: number | undefined;
  fdz: number | undefined;

  constructor(camera: THREE.PerspectiveCamera, course: Course) {
    this.camera = camera;
    this.course = course;
  }

  startFlyover(tee: XZ, pin: XZ, duration = C.flyoverTime): void {
    this.mode = 'flyover';
    this.t = 0;
    this.duration = duration;
    const h = this.course.heightAt;
    this.fly = {
      from: new THREE.Vector3(tee.x, h(tee.x, tee.z) + C.flyoverStartUp, tee.z + C.flyoverBack),
      to: new THREE.Vector3(pin.x, h(pin.x, pin.z) + C.flyoverEndUp, pin.z + C.flyoverBack),
      lookFrom: new THREE.Vector3(pin.x, h(pin.x, pin.z), pin.z),
      lookTo: new THREE.Vector3(pin.x, h(pin.x, pin.z), pin.z),
    };
  }

  get flyoverDone(): boolean {
    return this.mode === 'flyover' && this.t >= this.duration;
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

  _addressTargets(): void {
    const dx = Math.sin(this.yaw),
      dz = -Math.cos(this.yaw), // yawDir, without the object
      b = this.ball!,
      putt = this.mode === 'putt',
      back = putt ? C.puttBack : C.addressBack,
      up = putt ? C.puttUp : C.addressUp,
      ahead = putt ? C.puttLookAhead : C.addressLookAhead;
    this.tPos.set(b.x - dx * back, b.y + up, b.z - dz * back);
    this.tLook.set(b.x + dx * ahead, b.y + (putt ? 0 : C.addressLookUp), b.z + dz * ahead);
  }

  update(dt: number, ballVel: XYZ): void {
    this.t += dt;
    const k = 1 - Math.exp(-dt * C.damping);
    if (this.mode === 'flyover') {
      const f = Math.min(1, this.t / this.duration),
        s = f * f * (3 - 2 * f);
      this.pos.lerpVectors(this.fly.from, this.fly.to, s);
      this.look.lerpVectors(this.fly.lookFrom, this.fly.lookTo, s);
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
        target = this._target.set(b.x - (this.fdx || 0) * back, b.y + C.chaseUp, b.z - (this.fdz || 0) * back);
      this.pos.lerp(target, 1 - Math.exp(-dt * C.chaseDamping));
      this.look.set(b.x, b.y, b.z);
    } else if (this.mode === 'hold' && this.ball) this.look.lerp(this._target.set(this.ball.x, this.ball.y, this.ball.z), k);
    const floor = this.course.heightAt(this.pos.x, this.pos.z) + C.groundClearance;
    if (this.pos.y < floor) this.pos.y = floor;
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }
}
