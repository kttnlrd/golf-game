// The ball simulator: flight (drag, Magnus lift, wind), Penner-style bounce, rolling, trees
// and a 108 mm cup with capture speed and lip-outs. Fixed 1/240 s substeps, trapezoid
// position update. Pure: no browser, no three.js, so Vitest runs it in Node.
import { CONFIG, DEG } from '../config';
import { canRollUp, lipCrossing, type BunkerLip } from './bunkerLip';
import type { SpecialBall } from './specialBalls';
import type { HeightFn, Rock, Surface, SurfaceFn, Tree, XYZ, XZ } from './types';

const SIM = CONFIG.sim;
const AERO = CONFIG.aero;
const BOUNCE = CONFIG.bounce;

export const BALL_RADIUS = CONFIG.ball.radius;
const BALL_DIAMETER = 2 * BALL_RADIUS;
const BALL_MASS = CONFIG.ball.mass;
const BALL_AREA = Math.PI * BALL_RADIUS * BALL_RADIUS;
export const GRAVITY = CONFIG.ball.gravity;
export const CUP_RADIUS = CONFIG.cup.radius;
const SUBSTEP = 1 / SIM.substepsPerSecond;
const RPM = (2 * Math.PI) / 60;
/** Arcade's special balls' numbers (specialBalls.ts; the effects are in the simulator). */
const SPECIAL = CONFIG[`arcade.walk`].balls;
const NO_WIND: XZ = { x: 0, z: 0 };

// ---- Air --------------------------------------------------------------------------------

/** Dynamic viscosity of air (Sutherland), Pa s. */
function airViscosity(tempC: number): number {
  const t = tempC + 273.15;
  return (1458e-9 * t ** 1.5) / (t + 110.4);
}

/** Density of moist air, kg/m^3. */
function airDensity(pressureHpa: number, tempC: number, humidity: number): number {
  const t = tempC + 273.15,
    vapour = humidity * (6.112 * Math.exp((17.67 * tempC) / (tempC + 243.5))),
    dry = (pressureHpa - vapour) * 100,
    wet = vapour * 100;
  return dry / (287.058 * t) + wet / (461.495 * t);
}

export const AIR_DENSITY = airDensity(CONFIG.air.pressureHpa, CONFIG.air.temperatureC, CONFIG.air.humidity);
const KINEMATIC_VISCOSITY = airViscosity(CONFIG.air.temperatureC) / AIR_DENSITY;

/** Lift coefficient from spin ratio S = r w / v. */
export function liftCoefficient(s: number): number {
  const knee = AERO.clKnee;
  return s <= knee ? AERO.clLinear * s - AERO.clQuadratic * s * s : AERO.clAtKnee + AERO.clSlope * (s - knee);
}

/** Drag coefficient from Reynolds number and spin ratio (drag crisis plus spin drag). */
export function dragCoefficient(re: number, s: number): number {
  return (
    AERO.cdBase +
    AERO.cdDragCrisis / (1 + Math.exp(AERO.cdCrisisSharpness * (re - AERO.cdCrisisReynolds))) +
    AERO.cdSpin * (1 - Math.exp(-AERO.cdSpinShape * s * s))
  );
}

/** One flight substep: forces at the start, velocity Euler, position trapezoid. */
function flightStep(pos: XYZ, vel: XYZ, spin: XYZ, wind: XZ, dt: number): void {
  const ax0 = vel.x - wind.x,
    ay0 = vel.y,
    az0 = vel.z - wind.z,
    speed = Math.hypot(ax0, ay0, az0);
  let ax = 0,
    ay = -GRAVITY,
    az = 0;
  if (speed > 1e-6) {
    const ux = ax0 / speed,
      uy = ay0 / speed,
      uz = az0 / speed,
      w = Math.hypot(spin.x, spin.y, spin.z),
      re = (speed * BALL_DIAMETER) / KINEMATIC_VISCOSITY,
      s = (w * BALL_RADIUS) / speed,
      q = (0.5 * AIR_DENSITY * BALL_AREA * speed * speed) / BALL_MASS,
      cd = dragCoefficient(re, s);
    ax -= q * cd * ux;
    ay -= q * cd * uy;
    az -= q * cd * uz;
    if (w > 1e-6) {
      const cx = spin.y * uz - spin.z * uy,
        cy = spin.z * ux - spin.x * uz,
        cz = spin.x * uy - spin.y * ux,
        c = Math.hypot(cx, cy, cz);
      if (c > 1e-9) {
        const k = (q * liftCoefficient(s)) / c;
        ax += k * cx;
        ay += k * cy;
        az += k * cz;
      }
      const decay = Math.exp(-SIM.spinDecay * speed * dt);
      spin.x *= decay;
      spin.y *= decay;
      spin.z *= decay;
    }
  }
  const vx = vel.x + ax * dt,
    vy = vel.y + ay * dt,
    vz = vel.z + az * dt;
  pos.x += 0.5 * (vel.x + vx) * dt;
  pos.y += 0.5 * (vel.y + vy) * dt;
  pos.z += 0.5 * (vel.z + vz) * dt;
  vel.x = vx;
  vel.y = vy;
  vel.z = vz;
}

// ---- Surfaces ---------------------------------------------------------------------------

export interface SurfacePhysics {
  firmness: number;
  eScale: number;
  tiltScale: number;
  mu: number;
  rollDecel: number;
  rollBounceHeight?: number;
  tangentKeep?: number;
}

const STIMP = CONFIG.stimpmeter;
/** Rolling deceleration of a green from its Stimpmeter reading (feet). */
const stimpDecel = (stimp: number): number => (STIMP.releaseSpeed * STIMP.releaseSpeed) / (2 * stimp * STIMP.footMetres);

const S = CONFIG.surfaces;
export const SURFACES: Record<'green' | 'fairway' | 'tee' | 'rough' | 'bunker', SurfacePhysics> = {
  green: { ...pick(S.green), rollDecel: stimpDecel(S.green.stimp) },
  fairway: { ...pick(S.fairway), rollDecel: S.fairway.rollDecel },
  tee: { ...pick(S.tee), rollDecel: S.tee.rollDecel },
  rough: { ...pick(S.rough), rollDecel: S.rough.rollDecel, tangentKeep: S.rough.tangentKeep },
  bunker: { ...pick(S.bunker), rollDecel: S.bunker.rollDecel, tangentKeep: S.bunker.tangentKeep },
};
function pick(s: { firmness: number; eScale: number; tiltScale: number; mu: number; rollBounceHeight: number }) {
  return { firmness: s.firmness, eScale: s.eScale, tiltScale: s.tiltScale, mu: s.mu, rollBounceHeight: s.rollBounceHeight };
}

/** The physics of a surface; anything without its own (water, ob) behaves as fairway. */
export const surfacePhysics = (s: string): SurfacePhysics =>
  (SURFACES as Record<string, SurfacePhysics | undefined>)[s] || SURFACES.fairway;

/** Normal coefficient of restitution by impact speed (Penner). */
function restitution(vn: number): number {
  const v = Math.abs(vn);
  return v >= BOUNCE.restitutionMaxSpeed
    ? BOUNCE.restitutionFloor
    : BOUNCE.restitutionC0 - BOUNCE.restitutionC1 * v + BOUNCE.restitutionC2 * v * v;
}

/** The normal speed below which a bounce becomes a roll. */
const rollThreshold = (s: SurfacePhysics): number =>
  Math.sqrt(2 * GRAVITY * (s.rollBounceHeight ?? BOUNCE.defaultRollBounceHeight));

/**
 * A bounce off the ground: the contact normal tilted by the crater the ball digs (Penner),
 * restitution, then friction that either slides or grips (rolls) the ball. Changes vel and
 * spin; returns the normal speed out, and whether the ball gripped.
 */
function bounce(vel: XYZ, spin: XYZ, n: XYZ, surf: SurfacePhysics, eScale = 1, eMax: number = BOUNCE.maxRestitution): { vn: number; checked: boolean } {
  const r = BALL_RADIUS,
    firm = Math.min(1, Math.max(0, surf.firmness ?? 0)),
    speed = Math.hypot(vel.x, vel.y, vel.z);
  let vn = vel.x * n.x + vel.y * n.y + vel.z * n.z,
    tx = vel.x - vn * n.x,
    ty = vel.y - vn * n.y,
    tz = vel.z - vn * n.z;
  const tl = Math.hypot(tx, ty, tz);
  let nx = n.x,
    ny = n.y,
    nz = n.z;
  if (tl > 1e-6) {
    const angle = Math.atan2(tl, -vn);
    let tilt =
      BOUNCE.tiltDeg * DEG * (speed / BOUNCE.tiltRefSpeed) * (angle / (BOUNCE.tiltRefAngleDeg * DEG)) * surf.tiltScale * (1 - firm);
    const maxTilt = BOUNCE.maxTiltDeg * DEG;
    if (tilt > maxTilt) tilt = maxTilt;
    if (BOUNCE.craterSpeed > 0) tilt *= Math.min(1, -vn / BOUNCE.craterSpeed);
    const c = Math.cos(tilt),
      s = Math.sin(tilt);
    nx = n.x * c - (tx / tl) * s;
    ny = n.y * c - (ty / tl) * s;
    nz = n.z * c - (tz / tl) * s;
    vn = vel.x * nx + vel.y * ny + vel.z * nz;
    tx = vel.x - vn * nx;
    ty = vel.y - vn * ny;
    tz = vel.z - vn * nz;
  }
  if (vn > 0) vn = 0;
  const vin = -vn,
    // (Arcade's bouncy ball: eScale times, up to its own eMax)
    e = Math.min(eMax, (restitution(vin) * (1 - firm) + BOUNCE.firmRestitution * firm) * surf.eScale * eScale),
    // slip velocity of the contact point
    sx = tx - r * (spin.y * nz - spin.z * ny),
    sy = ty - r * (spin.z * nx - spin.x * nz),
    sz = tz - r * (spin.x * ny - spin.y * nx),
    slip = Math.hypot(sx, sy, sz),
    muCrit = vin > 1e-9 ? (2 * slip) / (7 * (1 + e) * vin) : Infinity;
  let jx: number, jy: number, jz: number, checked: boolean;
  if (slip < 1e-9) {
    jx = jy = jz = 0;
    checked = true;
  } else if (surf.mu < muCrit) {
    const k = (surf.mu * (1 + e) * vin) / slip;
    jx = -k * sx;
    jy = -k * sy;
    jz = -k * sz;
    checked = false;
  } else {
    jx = (-2 / 7) * sx;
    jy = (-2 / 7) * sy;
    jz = (-2 / 7) * sz;
    checked = true;
  }
  const w = -5 / (2 * r);
  spin.x += w * (ny * jz - nz * jy);
  spin.y += w * (nz * jx - nx * jz);
  spin.z += w * (nx * jy - ny * jx);
  vel.x = tx + jx + e * vin * nx;
  vel.y = ty + jy + e * vin * ny;
  vel.z = tz + jz + e * vin * nz;
  const keep = surf.tangentKeep ?? 1;
  if (keep < 1) {
    const d = vel.x * nx + vel.y * ny + vel.z * nz;
    vel.x = d * nx + (vel.x - d * nx) * keep;
    vel.y = d * ny + (vel.y - d * ny) * keep;
    vel.z = d * nz + (vel.z - d * nz) * keep;
  }
  let out = vel.x * n.x + vel.y * n.y + vel.z * n.z;
  if (out < 0) {
    vel.x -= out * n.x;
    vel.y -= out * n.y;
    vel.z -= out * n.z;
    out = 0;
  }
  return { vn: out, checked };
}

/** Bounce turned roll: the normal speed dropped, the ball set rolling without slipping. */
function startRoll(vel: XYZ, spin: XYZ, n: XYZ): void {
  const r = BALL_RADIUS,
    vn = vel.x * n.x + vel.y * n.y + vel.z * n.z,
    tx = vel.x - vn * n.x,
    ty = vel.y - vn * n.y,
    tz = vel.z - vn * n.z,
    sx = tx - r * (spin.y * n.z - spin.z * n.y),
    sy = ty - r * (spin.z * n.x - spin.x * n.z),
    sz = tz - r * (spin.x * n.y - spin.y * n.x);
  vel.x = tx - (2 / 7) * sx;
  vel.y = ty - (2 / 7) * sy;
  vel.z = tz - (2 / 7) * sz;
  spin.x = spin.y = spin.z = 0;
}

/**
 * One rolling substep: gravity along the slope (5/7 for a rolling sphere) and rolling
 * resistance. Returns true when the ball stops and the slope cannot restart it.
 */
function rollStep(vel: XYZ, n: XYZ, surf: SurfacePhysics, dt: number): boolean {
  const gn = -GRAVITY * n.y,
    k = 5 / 7,
    ax = k * (0 - gn * n.x),
    ay = k * (-GRAVITY - gn * n.y),
    az = k * (0 - gn * n.z),
    decel = surf.rollDecel * n.y,
    vx = vel.x + ax * dt,
    vy = vel.y + ay * dt,
    vz = vel.z + az * dt,
    v = Math.hypot(vx, vy, vz),
    loss = decel * dt;
  if (v <= loss) {
    vel.x = vel.y = vel.z = 0;
    return Math.hypot(ax, ay, az) <= decel;
  }
  const f = 1 - loss / v;
  vel.x = vx * f;
  vel.y = vy * f;
  vel.z = vz * f;
  return false;
}

/**
 * The ground speed below which a ball crossing the cup at offset d from its centre drops.
 * Without `centre`, the real cup's cup.captureSpeed scaled by the radius (the original rule);
 * with it, `centre` m/s over the middle of a cup of this radius (the casual cup's own value).
 */
export function captureSpeed(d: number, radius = CUP_RADIUS, centre?: number): number {
  const f = d / radius;
  if (f >= 1) return 0;
  return centre === undefined ? CONFIG.cup.captureSpeed * Math.sqrt(1 - f * f) * (radius / CUP_RADIUS) : centre * Math.sqrt(1 - f * f);
}

// ---- Trees ------------------------------------------------------------------------------

const TREE = CONFIG.trees;
const CELL = TREE.gridCell;
const MARGIN = TREE.gridMargin;

/** A coarse grid of the trees, so each substep tests only the few nearby. */
class TreeGrid {
  cells = new Map<number, Tree[]>();
  count: number;
  constructor(trees: Tree[] = []) {
    this.count = trees.length;
    for (const t of trees) {
      const reach = Math.max(t.trunkRadius ?? 0, t.canopy?.radius ?? 0) + BALL_RADIUS + MARGIN,
        x0 = Math.floor((t.x - reach) / CELL),
        x1 = Math.floor((t.x + reach) / CELL),
        z0 = Math.floor((t.z - reach) / CELL),
        z1 = Math.floor((t.z + reach) / CELL);
      for (let i = x0; i <= x1; i++)
        for (let j = z0; j <= z1; j++) {
          const key = i * 100003 + j;
          let list = this.cells.get(key);
          if (!list) this.cells.set(key, (list = []));
          list.push(t);
        }
    }
  }
  near(x: number, z: number): Tree[] | undefined {
    if (this.count !== 0) return this.cells.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
  }
}

/** A vertical cylinder the ball can hit: a trunk or the flagstick. */
interface Pole {
  x: number;
  y: number;
  z: number;
  trunkRadius: number;
  trunkHeight: number;
}

/** How a pole sends the ball back: restitution of the normal speed, share of the tangential
 * speed (and of the vertical) kept, share of the spin kept. */
interface PoleBounce {
  restitution: number;
  tangentKeep: number;
  spinKeep: number;
}

const TRUNK_BOUNCE: PoleBounce = { restitution: TREE.trunkRestitution, tangentKeep: TREE.trunkTangentKeep, spinKeep: TREE.trunkSpinKeep };

/** Swept ball against a trunk cylinder; on a hit, bounces vel and spin and moves pos out. */
function hitTrunk(tree: Pole, x0: number, y0: number, z0: number, pos: XYZ, vel: XYZ, spin: XYZ, how: PoleBounce = TRUNK_BOUNCE): boolean {
  const reach = (tree.trunkRadius ?? 0) + BALL_RADIUS;
  if (!(reach > BALL_RADIUS)) return false;
  const ox = x0 - tree.x,
    oz = z0 - tree.z,
    dx = pos.x - x0,
    dz = pos.z - z0,
    c = ox * ox + oz * oz - reach * reach;
  let t = 0;
  if (c > 0) {
    const a = dx * dx + dz * dz,
      b = ox * dx + oz * dz;
    if (a < 1e-12 || b >= 0) return false;
    const disc = b * b - a * c;
    if (disc < 0 || ((t = (-b - Math.sqrt(disc)) / a), t > 1)) return false;
  }
  const y = y0 + (pos.y - y0) * t,
    top = tree.y + (tree.trunkHeight ?? 0) + BALL_RADIUS;
  // above the top where it meets the cylinder, but down onto it by the end of the move: a ball
  // dropping onto the trunk from above (inside a canopy) hits it too
  if ((y > top && pos.y > top) || y < tree.y - BALL_RADIUS) return false;
  let nx = ox + dx * t,
    nz = oz + dz * t;
  const nl = Math.hypot(nx, nz);
  if (nl < 1e-9) {
    const h = Math.hypot(vel.x, vel.z) || 1;
    nx = -vel.x / h;
    nz = -vel.z / h;
  } else {
    nx /= nl;
    nz /= nl;
  }
  const vn = vel.x * nx + vel.z * nz;
  if (vn >= 0) {
    // inside the cylinder already, having dropped onto it from above its top (a big tree's
    // trunk inside its canopy): out to its skin, its way unchanged
    if (c > 0 || y0 <= top) return false;
    pos.x = tree.x + nx * (reach + 1e-4);
    pos.z = tree.z + nz * (reach + 1e-4);
    return true;
  }
  const keep = how.tangentKeep,
    out = -how.restitution * vn;
  vel.x = (vel.x - vn * nx) * keep + out * nx;
  vel.z = (vel.z - vn * nz) * keep + out * nz;
  vel.y *= keep;
  spin.x *= how.spinKeep;
  spin.y *= how.spinKeep;
  spin.z *= how.spinKeep;
  pos.x = tree.x + nx * (reach + 1e-4);
  pos.z = tree.z + nz * (reach + 1e-4);
  pos.y = y;
  return true;
}

/**
 * Whether the move from (x0, y0, z0) to pos passed through the canopy sphere anywhere along
 * it (not only at its end): at the top speed a substep moves about 0.3 m, more than the
 * chord through a canopy's edge, so testing the end point alone let balls slip through.
 */
function sweptCanopy(tree: Tree, x0: number, y0: number, z0: number, pos: XYZ): boolean {
  const c = tree.canopy;
  if (!c || !(c.radius > 0)) return false;
  const dx = pos.x - x0,
    dy = pos.y - y0,
    dz = pos.z - z0,
    l2 = dx * dx + dy * dy + dz * dz,
    ox = tree.x - x0,
    oy = c.y - y0,
    oz = tree.z - z0,
    t = l2 > 0 ? Math.max(0, Math.min(1, (ox * dx + oy * dy + oz * dz) / l2)) : 0,
    ex = ox - dx * t,
    ey = oy - dy * t,
    ez = oz - dz * t;
  return ex * ex + ey * ey + ez * ez < c.radius * c.radius;
}

function inCanopy(tree: Tree, pos: XYZ): boolean {
  const c = tree.canopy;
  if (!c || !(c.radius > 0)) return false;
  const dx = pos.x - tree.x,
    dy = pos.y - c.y,
    dz = pos.z - tree.z;
  return dx * dx + dy * dy + dz * dz < c.radius * c.radius;
}

/** Through a canopy: loses speed (more through the middle), deflects at random, loses spin. */
function throughCanopy(tree: Tree, pos: XYZ, vel: XYZ, spin: XYZ, random: () => number): void {
  const c = tree.canopy,
    speed = Math.hypot(vel.x, vel.y, vel.z);
  if (speed < 1e-6) return;
  const dx = tree.x - pos.x,
    dy = c.y - pos.y,
    dz = tree.z - pos.z,
    along = (dx * vel.x + dy * vel.y + dz * vel.z) / speed,
    miss = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along)),
    depth = Math.max(0, 1 - miss / c.radius);
  let loss = TREE.canopyMinLoss + (TREE.canopyMaxLoss - TREE.canopyMinLoss) * depth;
  loss += (random() - 0.5) * TREE.canopyLossJitter;
  loss = Math.min(TREE.canopyMaxLoss, Math.max(TREE.canopyMinLoss, loss));
  const keep = 1 - loss,
    maxDeflect = TREE.canopyDeflectDeg * DEG * (0.4 + 0.6 * depth),
    yaw = (random() * 2 - 1) * maxDeflect,
    pitch = (random() * 2 - 1) * maxDeflect * 0.5,
    cy = Math.cos(yaw),
    sy = Math.sin(yaw),
    vx = (vel.x * cy - vel.z * sy) * keep,
    vz = (vel.x * sy + vel.z * cy) * keep;
  let vy = vel.y * keep;
  vy += Math.hypot(vx, vz) * Math.tan(pitch) * 0.5;
  if (vy > 0) vy *= TREE.canopyLiftKeep;
  const v = Math.hypot(vx, vy, vz),
    cap = speed * keep,
    f = v > cap && v > 1e-9 ? cap / v : 1;
  vel.x = vx * f;
  vel.y = vy * f;
  vel.z = vz * f;
  spin.x *= TREE.canopySpinKeep;
  spin.y *= TREE.canopySpinKeep;
  spin.z *= TREE.canopySpinKeep;
}

// ---- Rocks ------------------------------------------------------------------------------

const ROCK = CONFIG.rocks;

/**
 * The ball against a rock's sphere over the move from (x0, y0, z0) to pos: on a hit it is put
 * back on the sphere's skin where the path met it and its velocity sent back off the surface
 * (rock.restitution of the normal speed, rock.tangentKeep of the rest), a hard ricochet. A
 * rolling ball meets it side on (the normal kept level). A slow hit is given a little sideways
 * speed off the rock (rock.minEscape), so a ball cannot settle balanced on top. True on a hit.
 */
function hitRock(r: Rock, x0: number, y0: number, z0: number, pos: XYZ, vel: XYZ, spin: XYZ, rolling: boolean): boolean {
  const reach = r.r + BALL_RADIUS,
    dx = pos.x - x0,
    dy = pos.y - y0,
    dz = pos.z - z0,
    ox = x0 - r.x,
    oy = y0 - r.cy,
    oz = z0 - r.z;
  // the first point of the move inside the sphere (or its end, already inside)
  const a = dx * dx + dy * dy + dz * dz,
    b = ox * dx + oy * dy + oz * dz,
    c = ox * ox + oy * oy + oz * oz - reach * reach;
  let t = 0;
  if (c > 0) {
    if (a < 1e-12 || b >= 0) return false;
    const disc = b * b - a * c;
    if (disc < 0 || ((t = (-b - Math.sqrt(disc)) / a), t > 1)) return false;
  }
  let nx = ox + dx * t,
    ny = rolling ? 0 : oy + dy * t,
    nz = oz + dz * t;
  let nl = Math.hypot(nx, ny, nz);
  if (nl < 1e-9) {
    const h = Math.hypot(vel.x, vel.z) || 1;
    nx = -vel.x / h;
    nz = -vel.z / h;
    ny = 0;
    nl = 1;
  }
  nx /= nl;
  ny /= nl;
  nz /= nl;
  const vn = vel.x * nx + vel.y * ny + vel.z * nz;
  if (vn >= 0 && c > 0) return false;
  const keep = ROCK.tangentKeep,
    out = Math.max(0, -vn) * ROCK.restitution;
  vel.x = (vel.x - vn * nx) * keep + out * nx;
  vel.y = (vel.y - vn * ny) * keep + out * ny;
  vel.z = (vel.z - vn * nz) * keep + out * nz;
  // off the top: never left balanced there
  const level = Math.hypot(nx, nz);
  if (Math.hypot(vel.x, vel.z) < ROCK.minEscape) {
    const ex = level > 1e-3 ? nx / level : 1,
      ez = level > 1e-3 ? nz / level : 0;
    vel.x += ex * ROCK.minEscape;
    vel.z += ez * ROCK.minEscape;
  }
  spin.x *= ROCK.spinKeep;
  spin.y *= ROCK.spinKeep;
  spin.z *= ROCK.spinKeep;
  // on the skin, a hair outside
  const k = reach + 1e-3;
  if (rolling) {
    const hx = x0 + dx * t - r.x,
      hz = z0 + dz * t - r.z,
      hl = Math.hypot(hx, hz) || 1,
      // the sphere's level radius at the ball's height
      lr = Math.sqrt(Math.max(1e-6, k * k - (pos.y - r.cy) ** 2));
    pos.x = r.x + (hx / hl) * lr;
    pos.z = r.z + (hz / hl) * lr;
  } else {
    pos.x = r.x + nx * k;
    pos.y = r.cy + ny * k;
    pos.z = r.z + nz * k;
  }
  return true;
}

/**
 * Rules of Golf 13.2c: a ball at rest against the flagstick in the hole is holed if any part
 * of it is below the surface, i.e. it touches the stick (centre within a hair of stick radius
 * plus ball radius) and part of its footprint lies over the hole.
 */
export function flagstickHoled(distance: number, stickRadius: number, cupRadius: number): boolean {
  const touching = distance <= stickRadius + BALL_RADIUS + 1e-3;
  return touching && distance - BALL_RADIUS < cupRadius;
}

// ---- The simulator ----------------------------------------------------------------------

export type BallPhase = 'rest' | 'flight' | 'bounce' | 'roll' | 'holed' | 'water' | 'ob';
/** Arcade's special balls add `skip` (a bouncy ball off the water), `apex` (a split ball at the
 * top of its flight) and `boom` (a boom ball's first landing). */
export type BallEvent = 'launch' | 'land' | 'bounce' | 'tree' | 'lipout' | 'stop' | 'holed' | 'water' | 'ob' | 'flagstick' | 'lip' | 'skip' | 'apex' | 'boom';
/** An event's payload: where it happened, plus what the event adds (speed, surface...). */
export type BallEventData = XYZ & { surface?: Surface; speed?: number; part?: string; obstacle?: Tree; [k: string]: unknown };

export interface Launch {
  speed: number;
  launchAngle?: number;
  yaw?: number;
  backspinRpm?: number;
  sidespinRpm?: number;
}

/** A launch with Arcade's special ball struck (specialBalls.ts); none for the normal ball. */
export type BallLaunch = Launch & { effect?: SpecialBall | null };

export interface BallSimOptions {
  heightAt?: HeightFn;
  surfaceAt?: SurfaceFn;
  /** The cup; captureSpeed (m/s over its centre) overrides the real cup's scaled rule. */
  cup?: XZ & { radius?: number; captureSpeed?: number };
  wind?: Partial<XZ>;
  obstacles?: Tree[];
  random?: () => number;
  /** The water surface's height; with waterAt, a ball splashes where it meets the surface. */
  waterY?: number;
  /** Whether (x, z) is over the pond (the ground there is under the water surface). */
  waterAt?: (x: number, z: number) => boolean;
  /** Per-surface physics overrides (a difficulty's feel), merged over SURFACES. */
  surfaces?: SurfaceOverrides;
  /** The flagstick in the cup (true: flagstick.* from the config). Off by default, so the
   * original build's numbers hold; the game turns it on (setFlagstick). */
  flagstick?: boolean | Partial<FlagstickSpec>;
  /** The bunkers' lips (course.bunkerLips). None by default, so the original build's numbers
   * hold; the game sets them (setBunkerLips). */
  bunkerLips?: BunkerLip[];
  /** Rocks the ball ricochets off (course.rocks); none by default. */
  rocks?: Rock[];
}

/** The flagstick: a thin vertical cylinder standing in the middle of the cup. */
export interface FlagstickSpec {
  radius: number;
  height: number;
}

const STICK = CONFIG.flagstick;
/** The fastest launch the simulator takes (m/s): far above any club, a guard against bad input. */
const SIM_GUARD = { maxSpeed: 150 };
const LIP = CONFIG.bunkerLip;
const STICK_BOUNCE: PoleBounce = { restitution: STICK.restitution, tangentKeep: STICK.tangentKeep, spinKeep: STICK.spinKeep };

/** Overrides for some surfaces' physics, e.g. { fairway: { rollDecel: 1 } }. */
export type SurfaceOverrides = Partial<Record<keyof typeof SURFACES, Partial<SurfacePhysics>>>;

/** How many substeps of the ball's ground track are kept, to find where it crossed into water. */
const TRACK = 4096;
/** Substeps between samples when walking the track back to the water's edge. */
const TRACK_STRIDE = 4;

const MOVING: BallPhase[] = ['flight', 'bounce', 'roll'];

export class BallSim {
  heightAt: HeightFn;
  surfaceAt: SurfaceFn;
  cup: (XZ & { radius: number; captureSpeed?: number }) | null;
  wind: XZ;
  position: XYZ = { x: 0, y: 0, z: 0 };
  velocity: XYZ = { x: 0, y: 0, z: 0 };
  spin: XYZ = { x: 0, y: 0, z: 0 };
  phase: BallPhase = 'rest';
  lastSafe: XZ = { x: 0, z: 0 };
  /** Where the ball went into the water (the splash), or null. */
  waterEntry: XZ | null = null;
  waterY = -Infinity;
  waterAt: ((x: number, z: number) => boolean) | null = null;
  onEvent: ((type: BallEvent, data: BallEventData) => void) | undefined = undefined;
  obstacles: Tree[] = [];
  random: () => number;
  /** Arcade: the special ball in play this shot (set by launch, cleared when the shot ends). */
  effect: SpecialBall | null = null;
  /** A bouncy ball's skips off the water this shot. */
  skips = 0;
  /** A split ball reached its apex (it splits once); a boom ball went off (once). */
  private _apex = false;
  private _boomed = false;
  private _acc = 0;
  private _shotTime = 0;
  private _landed = false;
  private _overCup = false;
  private _n: XYZ = { x: 0, y: 1, z: 0 };
  private _canopyHit = new Set<Tree>();
  private _trees!: TreeGrid;
  /** Ring buffer of the ground track (x, z per substep) since the launch. */
  private _track = new Float64Array(TRACK * 2);
  private _trackN = 0;
  private _crossing: XZ | null = null;
  /** The surfaces' physics this simulator uses: SURFACES with any overrides merged. */
  private _surfaces: Record<string, SurfacePhysics> = SURFACES;
  /** The flagstick as a pole (base on the ground at the cup), or null for none. */
  private _stick: Pole | null = null;
  private _lips: BunkerLip[] = [];
  private _rocks: Rock[] = [];

  constructor({ heightAt, surfaceAt, cup, wind, obstacles, random, waterY, waterAt, surfaces, flagstick, bunkerLips, rocks }: BallSimOptions = {}) {
    if (surfaces && Object.keys(surfaces).length) {
      const merged: Record<string, SurfacePhysics> = { ...SURFACES };
      for (const [k, o] of Object.entries(surfaces)) merged[k] = { ...merged[k], ...o };
      this._surfaces = merged;
    }
    this.heightAt = heightAt || (() => 0);
    this.surfaceAt = surfaceAt || (() => 'fairway');
    this.cup = cup ? { x: cup.x, z: cup.z, radius: cup.radius ?? CUP_RADIUS, captureSpeed: cup.captureSpeed } : null;
    this.wind = { x: wind?.x ?? 0, z: wind?.z ?? 0 };
    this.random = random || Math.random;
    if (waterY !== undefined && waterAt) {
      this.waterY = waterY;
      this.waterAt = waterAt;
    }
    this.setObstacles(obstacles || []);
    this.setFlagstick(flagstick ?? false);
    this.setBunkerLips(bunkerLips ?? []);
    this._rocks = rocks ?? [];
    this.place(0, 0);
  }

  /** The rocks the ball ricochets off (course.rocks); [] for none. */
  setRocks(rocks: readonly Rock[]): void {
    this._rocks = [...rocks];
  }

  /** The ball against the rocks this substep (an event per hit, as a trunk's). */
  _rockCollide(x0: number, y0: number, z0: number, rolling: boolean): boolean {
    const rocks = this._rocks;
    if (!rocks.length) return false;
    const p = this.position;
    let hit = false;
    for (let i = 0; i < rocks.length; i++) {
      const r = rocks[i],
        reach = r.r + BALL_RADIUS + 1;
      if (Math.abs(p.x - r.x) > reach || Math.abs(p.z - r.z) > reach || p.y > r.cy + reach) continue;
      const speed = Math.hypot(this.velocity.x, this.velocity.y, this.velocity.z);
      if (hitRock(r, x0, y0, z0, p, this.velocity, this.spin, rolling)) {
        hit = true;
        this._emit('tree', { x: p.x, y: p.y, z: p.z, part: 'rock', speed });
      }
    }
    return hit;
  }

  /** The bunkers' lips the ball must clear (course.bunkerLips); [] for none. */
  setBunkerLips(lips: readonly BunkerLip[]): void {
    this._lips = lips.filter(l => l.height > 0);
  }

  /**
   * Puts the flagstick in the cup (true: flagstick.* from the config, or a given size) or
   * takes it out (false). It deflects a ball in flight or rolling; a slow ball that hits it
   * low over the cup drops; a ball at rest against it is holed (Rules of Golf 13.2c).
   */
  setFlagstick(stick: boolean | Partial<FlagstickSpec>): void {
    if (!stick || !this.cup) {
      this._stick = null;
      return;
    }
    const spec = stick === true ? {} : stick;
    this._stick = {
      x: this.cup.x,
      z: this.cup.z,
      y: this.heightAt(this.cup.x, this.cup.z),
      trunkRadius: spec.radius ?? STICK.radius,
      trunkHeight: spec.height ?? STICK.height,
    };
  }

  /** The flagstick, when in: centre, base height, radius and height. */
  get flagstick(): Readonly<Pole> | null {
    return this._stick;
  }

  /** Puts the ball at rest on the ground at (x, z) (a non-finite coordinate keeps the old one). */
  place(x: number, z: number): void {
    if (!Number.isFinite(x)) x = Number.isFinite(this.position.x) ? this.position.x : 0;
    if (!Number.isFinite(z)) z = Number.isFinite(this.position.z) ? this.position.z : 0;
    this.position.x = x;
    this.position.z = z;
    this.position.y = this._groundY(x, z);
    this._zero(this.velocity);
    this._zero(this.spin);
    this.phase = 'rest';
    this.lastSafe = { x, z };
    this.lost = false;
    this._acc = 0;
  }

  setObstacles(trees: Tree[]): void {
    this.obstacles = trees;
    this._trees = new TreeGrid(trees);
  }

  launch(shot: BallLaunch): void {
    // a launch with a missing or non-finite value takes 0 for it (no NaN gets into the sim)
    const fin = (v: number | undefined): number => (v !== undefined && Number.isFinite(v) ? v : 0),
      // the heavy ball: a little shorter (config arcade.walk.balls.heavy.speedScale)
      speed = Math.min(SIM_GUARD.maxSpeed, Math.max(0, fin(shot.speed))) * (shot.effect === `heavy` ? SPECIAL.heavy.speedScale : 1),
      launchAngle = fin(shot.launchAngle),
      yaw = fin(shot.yaw),
      backspinRpm = fin(shot.backspinRpm),
      sidespinRpm = fin(shot.sidespinRpm),
      p = this.position;
    this.effect = shot.effect ?? null;
    this.skips = 0;
    this._apex = this._boomed = false;
    p.y = Math.max(p.y, this._groundY(p.x, p.z));
    this.lastSafe = { x: p.x, z: p.z };
    this.lost = false;
    this.waterEntry = null;
    this._crossing = null;
    this._trackN = 0;
    this._record();
    this._acc = 0;
    this._shotTime = 0;
    this._landed = false;
    this._overCup = this._cupDistance() < (this.cup?.radius ?? 0);
    this._canopyHit.clear();
    const near = this._trees.near(p.x, p.z);
    if (near) for (const t of near) if (inCanopy(t, p)) this._canopyHit.add(t);
    const dx = Math.sin(yaw),
      dz = -Math.cos(yaw),
      v = this.velocity,
      w = this.spin;
    if (launchAngle < SIM.minLaunchAngle) {
      // a putt: along the ground's slope, no spin
      const n = this._normal(p.x, p.z),
        d = dx * n.x + dz * n.z,
        gx = dx - d * n.x,
        gy = -d * n.y,
        gz = dz - d * n.z,
        g = Math.hypot(gx, gy, gz) || 1;
      v.x = (speed * gx) / g;
      v.y = (speed * gy) / g;
      v.z = (speed * gz) / g;
      this._zero(w);
      this.phase = 'roll';
    } else {
      const c = Math.cos(launchAngle);
      v.x = speed * c * dx;
      v.y = speed * Math.sin(launchAngle);
      v.z = speed * c * dz;
      const back = backspinRpm * RPM,
        side = sidespinRpm * RPM;
      w.x = back * -dz;
      w.y = -side;
      w.z = back * dx;
      this.phase = 'flight';
    }
    this._emit('launch', { ...shot, x: p.x, y: p.y, z: p.z });
  }

  /** Advances the ball by dt seconds of real time, in fixed substeps. */
  step(dt: number): void {
    if (this._moving() && dt > 0) {
      if (!Number.isFinite(this.wind.x) || !Number.isFinite(this.wind.z)) this.wind = { x: 0, z: 0 };
      for (this._acc += Math.min(dt, SIM.maxStepDt); this._acc >= SUBSTEP && this._moving(); ) {
        this._acc -= SUBSTEP;
        this._shotTime += SUBSTEP;
        const p = this.position,
          gx = p.x,
          gy = p.y,
          gz = p.z;
        if (this.phase === 'roll') this._rollSubstep(SUBSTEP);
        else this._airSubstep(SUBSTEP);
        this._guard(gx, gy, gz);
        this._record();
        if (this._moving() && this._shotTime > SIM.maxShotTime) this._finish('rest', 'stop');
      }
      if (!this._moving()) this._acc = 0;
    }
  }

  /** The ball's centre resting on the ground at (x, z); a non-finite height counts as 0. */
  _groundY(x: number, z: number): number {
    const h = this.heightAt(x, z);
    return (Number.isFinite(h) ? h : 0) + BALL_RADIUS;
  }

  /**
   * After each substep: nothing non-finite survives (the ball goes back to where the substep
   * started and comes to rest there), and the ball is never below the ground.
   */
  _guard(x0: number, y0: number, z0: number): void {
    const p = this.position,
      v = this.velocity,
      w = this.spin;
    if (!(Number.isFinite(p.x + p.y + p.z) && Number.isFinite(v.x + v.y + v.z) && Number.isFinite(w.x + w.y + w.z))) {
      p.x = x0;
      p.z = z0;
      p.y = Number.isFinite(y0) ? y0 : this._groundY(x0, z0);
      this._zero(v);
      this._zero(w);
      if (this._moving()) this._finish('rest', 'stop');
    }
    if (this.phase === 'water') return; // at the water surface, over the pond bed
    const ground = this._groundY(p.x, p.z);
    if (p.y < ground) p.y = ground;
  }

  /** Adds the ball's ground position to the track. */
  _record(): void {
    const i = (this._trackN % TRACK) * 2;
    this._track[i] = this.position.x;
    this._track[i + 1] = this.position.z;
    this._trackN++;
  }

  /** The water shot ends here: the splash point, then the sim stops. */
  _enterWater(): void {
    const p = this.position;
    this.waterEntry = { x: p.x, z: p.z };
    this._crossing = null;
    this._record();
    this._finish('water', 'water');
  }

  /**
   * Where the ball last crossed into the water hazard on its ground track (the reference point
   * for the drop): the track is walked back from the splash to the last point not over water,
   * then the edge is found between the two by halving. Null when the ball is not in water.
   */
  waterCrossing(): XZ | null {
    if (this.phase !== 'water' || !this.waterEntry) return null;
    if (this._crossing) return this._crossing;
    const n = Math.min(this._trackN, TRACK),
      t = this._track,
      at = (back: number): XZ => {
        const i = ((this._trackN - 1 - back) % TRACK) * 2;
        return { x: t[i], z: t[i + 1] };
      },
      wet = (q: XZ) => this.surfaceAt(q.x, q.z) === 'water';
    let inside = at(0),
      outside: XZ | null = null;
    for (let back = TRACK_STRIDE; back < n + TRACK_STRIDE; back += TRACK_STRIDE) {
      const q = at(Math.min(back, n - 1));
      if (!wet(q)) {
        outside = q;
        break;
      }
      inside = q;
      if (back >= n - 1) break;
    }
    if (!outside) return (this._crossing = { x: this.lastSafe.x, z: this.lastSafe.z });
    let dry: XZ = outside;
    for (let k = 0; k < 12; k++) {
      const mid: XZ = { x: (inside.x + dry.x) / 2, z: (inside.z + dry.z) / 2 };
      if (wet(mid)) inside = mid;
      else dry = mid;
    }
    return (this._crossing = dry);
  }

  _moving(): boolean {
    return MOVING.includes(this.phase);
  }

  _zero(v: XYZ): void {
    v.x = 0;
    v.y = 0;
    v.z = 0;
  }

  _emit(type: BallEvent, data: BallEventData): void {
    if (typeof this.onEvent == 'function') this.onEvent(type, data);
  }

  /** The ground normal at (x, z), from the height function by central differences. */
  _normal(x: number, z: number): XYZ {
    const h = SIM.normalSampleStep,
      gx = (this.heightAt(x + h, z) - this.heightAt(x - h, z)) / (2 * h),
      gz = (this.heightAt(x, z + h) - this.heightAt(x, z - h)) / (2 * h),
      l = Math.hypot(gx, 1, gz),
      n = this._n;
    n.x = -gx / l;
    n.y = 1 / l;
    n.z = -gz / l;
    return n;
  }

  /** The physics of a surface for this simulator (anything without its own is fairway). */
  _surf(s: string): SurfacePhysics {
    return this._surfaces[s] || this._surfaces.fairway;
  }

  _cupDistance(): number {
    return this.cup ? Math.hypot(this.position.x - this.cup.x, this.position.z - this.cup.z) : Infinity;
  }

  _finish(phase: BallPhase, event: BallEvent): void {
    const p = this.position;
    this._zero(this.velocity);
    this._zero(this.spin);
    const data: BallEventData = { x: p.x, y: p.y, z: p.z };
    if (phase === 'rest') {
      data.surface = this.surfaceAt(p.x, p.z);
      // out of bounds is decided where the ball comes to rest, not where it first lands
      if (data.surface === 'ob') {
        phase = 'ob';
        event = 'ob';
      }
    }
    this.phase = phase;
    // a special ball's effect lasts the shot
    this.effect = null;
    this._emit(event, data);
  }

  _treeCollide(x0: number, y0: number, z0: number, canopies: boolean): boolean {
    const near = this._trees.near(this.position.x, this.position.z);
    if (!near) return false;
    const p = this.position,
      v = this.velocity;
    let hit = false;
    for (let i = 0; i < near.length; i++) {
      const t = near[i];
      if (hitTrunk(t, x0, y0, z0, p, v, this.spin)) {
        hit = true;
        this._emit('tree', { x: p.x, y: p.y, z: p.z, part: 'trunk', obstacle: t });
      } else if (canopies && !this._canopyHit.has(t) && (inCanopy(t, p) || sweptCanopy(t, x0, y0, z0, p))) {
        this._canopyHit.add(t);
        throughCanopy(t, p, v, this.spin, this.random);
        hit = true;
        this._emit('tree', { x: p.x, y: p.y, z: p.z, part: 'canopy', obstacle: t });
      }
    }
    return hit;
  }

  /** Water ends the shot where the ball goes in. Out of bounds does not: see _finish. */
  _hazard(surface: Surface): boolean {
    if (surface !== 'water') return false;
    this._enterWater();
    return true;
  }

  _airSubstep(dt: number): void {
    const p = this.position,
      v = this.velocity,
      fx = this.effect,
      x0 = p.x,
      y0 = p.y,
      z0 = p.z,
      above0 = y0 - BALL_RADIUS - this.heightAt(x0, z0);
    // the split ball: at the top of its flight (rising before, not now), once; the session
    // (or the preview) makes the side balls from the ball as it is here
    if (fx === `split` && !this._apex && !this._landed && this.phase === `flight` && v.y <= 0 && this._shotTime > SUBSTEP) {
      this._apex = true;
      this._emit(`apex`, { x: p.x, y: p.y, z: p.z });
    }
    if (fx === `homing`) this._home(dt);
    // the heavy ball ignores the wind
    flightStep(p, v, this.spin, fx === `heavy` ? NO_WIND : this.wind, dt);
    // the ghost ball passes through trees and the flagstick; the heavy one through canopies
    if (fx !== `ghost`) {
      this._treeCollide(x0, y0, z0, fx !== `heavy`);
      if (this._rocks.length) this._rockCollide(x0, y0, z0, false);
      if (this._stick && this._stickCollide(x0, y0, z0)) return;
    }
    if (this._lips.length) this._lipCollide(x0, y0, z0, false);
    if (p.y - BALL_RADIUS < this.waterY && this.waterAt) {
      // below the water surface: a splash where the path met it, if that is over the pond
      const d0 = y0 - BALL_RADIUS - this.waterY,
        f = d0 > 0 ? d0 / (y0 - p.y) : 1,
        wx = x0 + (p.x - x0) * f,
        wz = z0 + (p.z - z0) * f;
      if (this.waterAt(wx, wz)) {
        p.x = wx;
        p.z = wz;
        p.y = this.waterY;
        if (fx === `bouncy` && this._skip()) return;
        this._enterWater();
        return;
      }
    }
    const above = p.y - BALL_RADIUS - this.heightAt(p.x, p.z);
    if (above >= 0) return;
    // back to where the path met the ground
    const f = above0 > 0 ? above0 / (above0 - above) : 0;
    p.x = x0 + (p.x - x0) * f;
    p.z = z0 + (p.z - z0) * f;
    p.y = this.heightAt(p.x, p.z) + BALL_RADIUS;
    const n = this._normal(p.x, p.z);
    if (v.x * n.x + v.y * n.y + v.z * n.z >= 0) return;
    const surface = this.surfaceAt(p.x, p.z);
    if (this._hazard(surface)) return;
    const speed = Math.hypot(v.x, v.y, v.z),
      first = !this._landed;
    this._landed = true;
    this._emit(first ? 'land' : 'bounce', { x: p.x, y: p.y, z: p.z, speed, surface });
    if (this.cup) {
      const d = this._cupDistance();
      if (d < this.cup.radius && Math.hypot(v.x, v.z) < captureSpeed(d, this.cup.radius, this.cup.captureSpeed)) {
        this._hole();
        return;
      }
    }
    // the sticky ball stops where it lands: no bounce, no roll
    if (fx === `sticky`) {
      this._finish('rest', 'stop');
      return;
    }
    const surf = this._surf(surface),
      bouncy = fx === `bouncy`;
    if (bounce(v, this.spin, n, surf, bouncy ? SPECIAL.bouncy.restitutionScale : 1, bouncy ? SPECIAL.bouncy.maxRestitution : BOUNCE.maxRestitution).vn < rollThreshold(surf) && !(fx === `boom` && !this._boomed)) {
      startRoll(v, this.spin, n);
      this.phase = 'roll';
      this._overCup = this._cupDistance() < (this.cup?.radius ?? 0);
    } else this.phase = 'bounce';
    // the boom ball goes off on its first landing: the blast (the session clears the hazards
    // round it) and a small hop
    if (fx === `boom` && !this._boomed) {
      this._boomed = true;
      v.y = Math.max(v.y, 0) + SPECIAL.boom.hop;
      this.phase = 'bounce';
      this._emit('boom', { x: p.x, y: p.y, z: p.z, speed });
    }
  }

  /**
   * A bouncy ball meeting the water: at a shallow enough angle and fast enough it skips off the
   * surface (up to bouncy.maxSkips a shot), its fall coming back at skipRestitution and its
   * ground speed at skipKeep; else false (it splashes). The ball is at the water's surface.
   */
  _skip(): boolean {
    const B = SPECIAL.bouncy,
      v = this.velocity,
      h = Math.hypot(v.x, v.z),
      angle = Math.atan2(-v.y, h);
    if (this.skips >= B.maxSkips || h < B.skipMinSpeed || angle > B.skipMaxAngleDeg * DEG) return false;
    this.skips++;
    const p = this.position;
    p.y = this.waterY + BALL_RADIUS + 1e-3;
    v.y = Math.abs(v.y) * B.skipRestitution;
    v.x *= B.skipKeep;
    v.z *= B.skipKeep;
    this.spin.x *= 0.5;
    this.spin.y *= 0.5;
    this.spin.z *= 0.5;
    this.phase = 'flight';
    this._emit('skip', { x: p.x, y: p.y, z: p.z, speed: h });
    return true;
  }

  /**
   * The homing ball within homing.radius of the cup (on the ground plane): its ground velocity
   * is turned toward the cup by a sideways acceleration of gain x its speed x how far off the
   * line it is, at most homing.maxAccel (m/s^2). Its speed along its way is not changed.
   */
  _home(dt: number): void {
    const cup = this.cup;
    if (!cup) return;
    const H = SPECIAL.homing,
      p = this.position,
      v = this.velocity,
      dx = cup.x - p.x,
      dz = cup.z - p.z,
      d = Math.hypot(dx, dz),
      s = Math.hypot(v.x, v.z);
    if (d >= H.radius || d < 1e-6 || s < 1e-6) return;
    // the sideways unit (left of the way, in the ground plane) and how far the cup is off it
    const nx = -v.z / s,
      nz = v.x / s,
      side = (dx * nx + dz * nz) / d,
      a = Math.max(-H.maxAccel, Math.min(H.maxAccel, H.gain * s * side));
    v.x += nx * a * dt;
    v.z += nz * a * dt;
    // the same ground speed (the turn only)
    const s2 = Math.hypot(v.x, v.z);
    if (s2 > 1e-9) {
      v.x *= s / s2;
      v.z *= s / s2;
    }
  }

  /** A copy of this ball in flight (the split ball's side balls): the same course, cup, trees,
   * water, surfaces and stick, the same state and track, its own vectors. */
  clone(): BallSim {
    const c = new BallSim({ heightAt: this.heightAt, surfaceAt: this.surfaceAt, random: this.random });
    c.cup = this.cup ? { ...this.cup } : null;
    c.wind = { ...this.wind };
    c.obstacles = this.obstacles;
    c._trees = this._trees;
    c.waterY = this.waterY;
    c.waterAt = this.waterAt;
    c._surfaces = this._surfaces;
    c._stick = this._stick ? { ...this._stick } : null;
    c._lips = this._lips;
    c._rocks = this._rocks;
    c.position = { ...this.position };
    c.velocity = { ...this.velocity };
    c.spin = { ...this.spin };
    c.phase = this.phase;
    c.lastSafe = { ...this.lastSafe };
    c.effect = this.effect;
    c.skips = this.skips;
    c._apex = this._apex;
    c._boomed = this._boomed;
    c._shotTime = this._shotTime;
    c._landed = this._landed;
    c._overCup = this._overCup;
    c._canopyHit = new Set(this._canopyHit);
    c._track = this._track.slice();
    c._trackN = this._trackN;
    return c;
  }

  _rollSubstep(dt: number): void {
    const p = this.position,
      v = this.velocity,
      surface = this.surfaceAt(p.x, p.z),
      ghost = this.effect === `ghost`;
    if (this._hazard(surface)) return;
    if (this.effect === `homing`) this._home(dt);
    const n = this._normal(p.x, p.z),
      vn = v.x * n.x + v.y * n.y + v.z * n.z;
    v.x -= vn * n.x;
    v.y -= vn * n.y;
    v.z -= vn * n.z;
    const stopped = rollStep(v, n, this._surf(surface), dt),
      x0 = p.x,
      y0 = p.y,
      z0 = p.z;
    p.x += v.x * dt;
    p.z += v.z * dt;
    p.y = this.heightAt(p.x, p.z) + BALL_RADIUS;
    if (!ghost && this._treeCollide(x0, y0, z0, false)) p.y = this.heightAt(p.x, p.z) + BALL_RADIUS;
    if (!ghost && this._rocks.length && this._rockCollide(x0, y0, z0, true)) {
      p.y = this.heightAt(p.x, p.z) + BALL_RADIUS;
      // off a rock fast enough, it leaves the ground again
      if (Math.hypot(this.velocity.x, this.velocity.z) > ROCK.hopSpeed) {
        this.velocity.y = Math.max(this.velocity.y, ROCK.hopLift);
        this.phase = 'bounce';
        return;
      }
    }
    if (!ghost && this._stick && this._stickCollide(x0, y0, z0)) return;
    if (this._lips.length && this._lipCollide(x0, y0, z0, true) && this.phase !== 'roll') return;
    if (!(this.cup && this._cupCheck()) && stopped) {
      if (this.cup && (this._cupDistance() < this.cup.radius || this._againstStick())) this._hole();
      else this._finish('rest', 'stop');
    }
  }

  /**
   * The ball against the flagstick this substep: a swept test as for a trunk. After a hit low
   * over the cup (the ball's bottom within flagstick.dropHeight of the ground), a ball that hit
   * at no more than flagstick.dropImpactSpeed and is left slower than the cup's capture speed
   * for its offset drops. Returns true when the ball was holed.
   */
  _stickCollide(x0: number, y0: number, z0: number): boolean {
    const stick = this._stick!,
      p = this.position,
      v = this.velocity,
      impact = Math.hypot(v.x, v.z);
    if (!hitTrunk(stick, x0, y0, z0, p, v, this.spin, STICK_BOUNCE)) return false;
    const ground = this.heightAt(p.x, p.z);
    if (p.y < ground + BALL_RADIUS) p.y = ground + BALL_RADIUS;
    this._emit('flagstick', { x: p.x, y: p.y, z: p.z, speed: impact });
    const cup = this.cup!,
      d = this._cupDistance();
    if (d < cup.radius && p.y - BALL_RADIUS - ground <= STICK.dropHeight && impact <= STICK.dropImpactSpeed) {
      if (Math.hypot(v.x, v.z) < captureSpeed(d, cup.radius, cup.captureSpeed)) {
        this._hole();
        return true;
      }
    }
    return false;
  }

  /**
   * The ball against a bunker's lip this substep (at most one). In the air, or rolling out of
   * the bunker up a lip it cannot climb, the ball meets the wall: its speed into the wall comes
   * back at bunkerLip.restitution, the rest at bunkerLip.tangentKeep, and it stays on its side.
   * Rolling out up a lip it can climb, it loses the speed the climb takes. Rolling in, it must
   * have the speed to crest the lip or it is turned back; faster than bunkerLip.kickSpeed it is
   * kicked into the air. Returns true when the lip changed the ball's motion.
   */
  _lipCollide(x0: number, y0: number, z0: number, rolling: boolean): boolean {
    const p = this.position,
      v = this.velocity;
    for (const lip of this._lips) {
      const c = lipCrossing(lip, x0, z0, p.x, p.z);
      if (!c) continue;
      const ground = this.heightAt(c.x, c.z),
        yc = y0 + (p.y - y0) * c.t;
      if (!rolling && yc - BALL_RADIUS >= ground + lip.height) continue; // over the top
      const side = c.outward ? 1 : -1,
        vn = v.x * c.nx + v.z * c.nz,
        into = vn * side; // speed toward the wall
      if (into <= 0) continue;
      if (rolling) {
        const climbs = c.outward ? canRollUp(into, lip.height, BALL_RADIUS, GRAVITY) : 0.7 * into * into > GRAVITY * lip.height;
        if (climbs) {
          if (c.outward) {
            // up the step: the climb's energy comes off the speed into it
            const after = Math.sqrt(Math.max(0, into * into - (GRAVITY * lip.height) / 0.7)),
              dv = (after - into) * side;
            v.x += dv * c.nx;
            v.z += dv * c.nz;
            return true;
          }
          if (into > LIP.kickSpeed) {
            // over the crest fast: kicked up into the bunker
            v.y += into * LIP.kick;
            this.phase = 'flight';
            this._emit('lip', { x: c.x, y: p.y, z: c.z, speed: into });
            return true;
          }
          continue; // over the crest and down: no net change
        }
      }
      // the wall: back off it on this side
      const out = -LIP.restitution * vn,
        keep = LIP.tangentKeep;
      v.x = (v.x - vn * c.nx) * keep + out * c.nx;
      v.z = (v.z - vn * c.nz) * keep + out * c.nz;
      v.y *= keep;
      this.spin.x *= LIP.spinKeep;
      this.spin.y *= LIP.spinKeep;
      this.spin.z *= LIP.spinKeep;
      const back = 2e-3 * side;
      p.x = c.x - back * c.nx;
      p.z = c.z - back * c.nz;
      p.y = Math.max(yc, this.heightAt(p.x, p.z) + BALL_RADIUS);
      if (rolling) p.y = this.heightAt(p.x, p.z) + BALL_RADIUS;
      this._emit('lip', { x: p.x, y: p.y, z: p.z, speed: into });
      return true;
    }
    return false;
  }

  /**
   * Whether the ball touches the flagstick with part of it below the lip of the hole (Rules
   * of Golf 13.2c: such a ball at rest against the flagstick is holed).
   */
  _againstStick(): boolean {
    const stick = this._stick;
    if (!stick || !this.cup) return false;
    const d = Math.hypot(this.position.x - stick.x, this.position.z - stick.z);
    return flagstickHoled(d, stick.trunkRadius, this.cup.radius);
  }

  /** A rolling ball over the cup: drops when slow enough for its line, else lips out. */
  _cupCheck(): boolean {
    const cup = this.cup!,
      p = this.position,
      v = this.velocity,
      dx = cup.x - p.x,
      dz = cup.z - p.z,
      d = Math.hypot(dx, dz);
    if (d >= cup.radius) {
      this._overCup = false;
      return false;
    }
    if (this._overCup) return false;
    const speed = Math.hypot(v.x, v.z),
      side = speed > 1e-9 ? (v.x * dz - v.z * dx) / speed : 0,
      offset = speed > 1e-9 ? Math.abs(side) : d,
      capture = captureSpeed(offset, cup.radius, cup.captureSpeed);
    if (speed < capture) {
      this._hole();
      return true;
    }
    {
      this._overCup = true;
      const r = capture / speed,
        o = Math.min(1, offset / cup.radius),
        turn = Math.sign(side) * r * o * 1.2,
        keep = 1 - 0.6 * r,
        c = Math.cos(turn) * keep,
        s = Math.sin(turn) * keep,
        vx = v.x * c - v.z * s,
        vz = v.x * s + v.z * c;
      v.x = vx;
      v.z = vz;
      v.y *= keep;
      this._emit('lipout', { x: p.x, y: p.y, z: p.z, speed });
    }
    return false;
  }

  /** Set when a ball at rest was declared lost (declareLost); cleared by the next launch or place. */
  lost = false;

  /**
   * A ball at rest that cannot be found (rules.ts isLostBall): it becomes out of play like a
   * ball out of bounds ('ob', stroke and distance from lastSafe), with `lost` set.
   */
  declareLost(): void {
    if (this.phase !== 'rest') return;
    this.phase = 'ob';
    this.lost = true;
  }

  /** A ball at rest given as holed (a gimme): it goes into the cup with no event. */
  holeOut(): void {
    if (!this.cup || this.phase !== 'rest') return;
    const p = this.position;
    p.x = this.cup.x;
    p.z = this.cup.z;
    p.y = this.heightAt(p.x, p.z) + BALL_RADIUS;
    this.phase = 'holed';
  }

  _hole(): void {
    const p = this.position,
      cup = this.cup!;
    p.x = cup.x;
    p.z = cup.z;
    p.y = this.heightAt(p.x, p.z) + BALL_RADIUS;
    this._finish('holed', 'holed');
  }
}
