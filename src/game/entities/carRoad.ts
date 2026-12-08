// The car road: `cars` cars drive along a polyline (params.path, flat [x0, z0, x1, z1, ...])
// at `speed`, each starting again at the road's start when it reaches the end. A car is a
// box: the ball bounces off its sides (its speed taken relative to the car's), and a ball
// that drops onto the roof gently enough rides there, carried along, until the car has
// carried it carryMax seconds or reaches the road's end, when it is tipped off. Cars stop for
// the golfer and for a ball at rest anywhere in their way, so they never hit him at address.
// Values: arcade.hazards.car_road (params override). Pure.
import { CONFIG } from '../../config';
import type { XYZ, XZ } from '../types';
import { listParam, numParam } from './registry';
import type { BallBody, EntityBehaviour, EntityCtx, HoleEntity } from './types';

const C = CONFIG.arcade.hazards.car_road;
const R_BALL = CONFIG.ball.radius;

export interface Car {
  /** Distance along the road (m) and speed (m/s). */
  s: number;
  v: number;
  /** Stopped for something in its way. */
  waiting: boolean;
}

export interface CarRoadState {
  cars: Car[];
  /** The road's total length (0: no road). */
  length: number;
  /** The ball on a roof: which car, where on it (car frame), for how long. */
  carry: { car: number; lx: number; lz: number; t: number } | null;
  /** Bounces off a car so far. */
  hits: number;
}

export function carSpec(e: HoleEntity) {
  return {
    speed: numParam(e, 'speed', C.speed),
    cars: Math.max(0, Math.round(numParam(e, 'cars', C.cars))),
    halfLength: numParam(e, 'halfLength', C.halfLength),
    halfWidth: numParam(e, 'halfWidth', C.halfWidth),
    height: numParam(e, 'height', C.height),
    carryMax: numParam(e, 'carryMax', C.carryMax),
  };
}

const ROADS = new WeakMap<HoleEntity, XZ[]>();

/** The road as points (read from params.path once per entity). */
export function roadPoints(e: HoleEntity): XZ[] {
  let out = ROADS.get(e);
  if (out) return out;
  const flat = listParam(e, 'path');
  out = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push({ x: flat[i], z: flat[i + 1] });
  ROADS.set(e, out);
  return out;
}

/** The road's length (m). */
export function roadLength(points: XZ[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) len += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  return len;
}

/** Where a car `s` metres along the road is, and its heading (unit vector along the road). */
export function roadAt(points: XZ[], s: number): { x: number; z: number; ux: number; uz: number } {
  if (points.length < 2) return { x: points[0]?.x ?? 0, z: points[0]?.z ?? 0, ux: 1, uz: 0 };
  let left = Math.max(0, s);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1e-9) continue;
    if (left <= len || i === points.length - 1) {
      const f = Math.min(left, len) / len;
      return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len };
    }
    left -= len;
  }
  return { x: points[0].x, z: points[0].z, ux: 1, uz: 0 };
}

/** A car's place in the world: centre on the ground, heading, velocity. */
export function carPose(e: HoleEntity, car: Car, ctx: { heightAt(x: number, z: number): number }) {
  const at = roadAt(roadPoints(e), car.s);
  return { ...at, y: ctx.heightAt(at.x, at.z), vx: at.ux * car.v, vz: at.uz * car.v };
}

/** Whether something at `o` is in a car's way: within the road's next stopDistance metres
 * (and its own length), closer to the road than its half width plus the clearance. */
function inTheWay(points: XZ[], s: number, o: XZ, spec: ReturnType<typeof carSpec>): boolean {
  const ahead = C.stopDistance + spec.halfLength,
    near = spec.halfWidth + C.clearance;
  for (let ds = -spec.halfLength; ds <= ahead; ds += 0.5) {
    const p = roadAt(points, s + ds);
    if (Math.hypot(o.x - p.x, o.z - p.z) < near) return true;
  }
  return false;
}

/** The ball in a car's frame: along its heading, up from its ground, across. */
function toCar(p: XYZ, pose: ReturnType<typeof carPose>): XYZ {
  const dx = p.x - pose.x,
    dz = p.z - pose.z;
  return { x: dx * pose.ux + dz * pose.uz, y: p.y - pose.y, z: -dx * pose.uz + dz * pose.ux };
}

function release(st: CarRoadState, ball: BallBody, e: HoleEntity, ctx: EntityCtx): void {
  const c = st.cars[st.carry!.car],
    pose = carPose(e, c, ctx);
  ball.velocity.x = pose.vx;
  ball.velocity.y = C.releaseUp;
  ball.velocity.z = pose.vz;
  ball.phase = 'flight';
  st.carry = null;
  ctx.emit({ type: 'carry', id: e.id, on: false });
}

export const carRoad: EntityBehaviour<CarRoadState> = {
  create(e, ctx) {
    const spec = carSpec(e),
      length = roadLength(roadPoints(e)),
      gap = spec.cars ? length / spec.cars : 0,
      cars: Car[] = [];
    for (let i = 0; i < spec.cars; i++) cars.push({ s: (i + ctx.rng() * 0.3) * gap, v: spec.speed, waiting: false });
    return { cars, length, carry: null, hits: 0 };
  },
  update(st, dt, ctx, e) {
    if (st.length <= 0) return;
    const spec = carSpec(e),
      points = roadPoints(e),
      obstacles: XZ[] = [];
    if (ctx.golfer) obstacles.push(ctx.golfer);
    if (ctx.restingBall) obstacles.push(ctx.restingBall);
    const n = st.cars.length;
    st.cars.forEach((car, i) => {
      // the car ahead (the next one along, round the loop)
      let blocked = obstacles.some(o => inTheWay(points, car.s, o, spec));
      if (n > 1) {
        let gap = Infinity;
        for (let j = 0; j < n; j++) if (j !== i && st.cars[j].s > car.s) gap = Math.min(gap, st.cars[j].s - car.s);
        if (gap < 2 * spec.halfLength + 1.5) blocked = true;
      }
      car.waiting = blocked;
      const target = blocked ? 0 : spec.speed;
      car.v = car.v < target ? Math.min(target, car.v + C.accel * dt) : Math.max(target, car.v - C.brake * dt);
      car.s += car.v * dt;
      if (car.s >= st.length) {
        // the road's end: off the hole, then back at its start (a ball still riding is tipped
        // off first, by carry())
        car.s -= st.length;
      }
    });
  },
  carry(st, ball, ctx, e, dt) {
    const k = st.carry;
    if (!k) return false;
    const car = st.cars[k.car],
      spec = carSpec(e);
    k.t += dt;
    if (k.t >= spec.carryMax || car.s + spec.halfLength + C.edgeFade >= st.length) {
      release(st, ball, e, ctx);
      return false;
    }
    const pose = carPose(e, car, ctx),
      p = ball.position;
    p.x = pose.x + pose.ux * k.lx - pose.uz * k.lz;
    p.z = pose.z + pose.uz * k.lx + pose.ux * k.lz;
    p.y = pose.y + spec.height + R_BALL;
    ball.velocity.x = pose.vx;
    ball.velocity.y = 0;
    ball.velocity.z = pose.vz;
    ball.spin.x = ball.spin.y = ball.spin.z = 0;
    ball.phase = 'roll';
    return true;
  },
  onBallContact(st, ball, ctx, e, from) {
    if (st.length <= 0 || st.carry) return false;
    const spec = carSpec(e),
      a = spec.halfLength + R_BALL,
      b = spec.halfWidth + R_BALL,
      h = spec.height + R_BALL;
    for (let i = 0; i < st.cars.length; i++) {
      const car = st.cars[i],
        pose = carPose(e, car, ctx),
        l = toCar(ball.position, pose);
      if (Math.abs(l.x) >= a || Math.abs(l.z) >= b || l.y >= h || l.y <= -R_BALL) continue;
      const v = ball.velocity,
        rx = v.x - pose.vx,
        rz = v.z - pose.vz,
        lf = toCar(from, pose),
        speed = Math.hypot(rx, v.y, rz);
      st.hits++;
      if (lf.y >= h - 0.02 && v.y <= 0) {
        // onto the roof: back up off it, slowed along it; gentle enough, it rides
        ball.position.y = pose.y + h;
        const up = -v.y * C.roofRestitution,
          kx = rx * C.roofKeep,
          kz = rz * C.roofKeep;
        ctx.emit({ type: 'car', id: e.id, x: ball.position.x, y: ball.position.y, z: ball.position.z, speed, part: 'roof' });
        if (up < C.carrySpeed && Math.hypot(kx, kz) < 2 * C.carrySpeed) {
          st.carry = { car: i, lx: Math.max(-spec.halfLength * 0.8, Math.min(spec.halfLength * 0.8, l.x)), lz: Math.max(-spec.halfWidth * 0.8, Math.min(spec.halfWidth * 0.8, l.z)), t: 0 };
          ctx.emit({ type: 'carry', id: e.id, on: true });
          carRoad.carry!(st, ball, ctx, e, 0);
          return true;
        }
        v.x = kx + pose.vx;
        v.y = up;
        v.z = kz + pose.vz;
        ball.phase = 'flight';
        return true;
      }
      // a side: out along the nearest face, the speed into it sent back (relative to the car)
      const pen = [a - l.x, a + l.x, b - l.z, b + l.z],
        k = pen.indexOf(Math.min(...pen)),
        // the face's outward normal in the car's frame, then the world's
        nlx = k === 0 ? 1 : k === 1 ? -1 : 0,
        nlz = k === 2 ? 1 : k === 3 ? -1 : 0,
        nx = nlx * pose.ux - nlz * pose.uz,
        nz = nlx * pose.uz + nlz * pose.ux,
        into = rx * nx + rz * nz,
        push = pen[k] + 1e-3;
      ball.position.x += nx * push;
      ball.position.z += nz * push;
      ball.position.y = Math.max(ball.position.y, ctx.heightAt(ball.position.x, ball.position.z) + R_BALL);
      if (into < 0) {
        // the speed into the face comes back at sideRestitution; the car's paint drags the
        // rest (relative to the car) down to sideKeep
        const j = -(1 + C.sideRestitution) * into,
          tx = (rx - into * nx) * C.sideKeep,
          tz = (rz - into * nz) * C.sideKeep;
        v.x = tx + (into + j) * nx + pose.vx;
        v.z = tz + (into + j) * nz + pose.vz;
        v.y += C.sidePop * j;
        if (v.y > 0.3) ball.phase = 'flight';
      }
      ctx.emit({ type: 'car', id: e.id, x: ball.position.x, y: ball.position.y, z: ball.position.z, speed, part: 'side' });
      return true;
    }
    return false;
  },
  snapshot: st => ({ cars: st.cars.map(c => c.s), carrying: st.carry ? st.carry.car : -1, hits: st.hits }),
};
