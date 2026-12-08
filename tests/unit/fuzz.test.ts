// Physics robustness (eng/physics item 5): 10,000 seeded random shots across every club, lie,
// wind (up to twice the game's maximum), slope and obstacle, on made-up ground and on the three
// real holes, with the flagstick and the bunker lips in. After every substep the ball's state
// is finite and it is not below the ground; every shot ends within sim.maxShotTime. Plus the
// guards: bad input (NaN, Infinity) never gets into the simulation.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { BALL_RADIUS, BallSim } from '../../src/game/ball';
import { bunkerLips } from '../../src/game/bunkerLip';
import { CLUBS, shotParams } from '../../src/game/clubs';
import { buildCourse } from '../../src/game/course';
import { HOLES } from '../../src/game/holes';
import { mulberry32 } from '../../src/game/rng';
import type { Course, Surface, Tree } from '../../src/game/types';

const SUBSTEP = 1 / CONFIG.sim.substepsPerSecond;
const CAP = CONFIG.sim.maxShotTime;
const LIES: Surface[] = ['tee', 'fairway', 'rough', 'bunker', 'green'];
const SURFS: Surface[] = ['fairway', 'rough', 'bunker', 'green', 'tee'];
const MOVING = new Set(['flight', 'bounce', 'roll']);
const F = CONFIG.forest;

/** Made-up ground: a tilted plane (up to 45 %) with bumps, patches of every surface, a few
 * trees, a bunker with a lip, a cup with the flagstick. */
function madeUp(rand: () => number) {
  const gx = (rand() * 2 - 1) * 0.45,
    gz = (rand() * 2 - 1) * 0.45,
    amp = rand() * 2,
    freq = 0.02 + rand() * 0.2,
    heightAt = (x: number, z: number) => gx * x + gz * z + amp * Math.sin(x * freq) * Math.cos(z * freq * 1.3),
    patch = 5 + rand() * 30,
    surfaceAt = (x: number, z: number): Surface => SURFS[(Math.floor(x / patch) + 7 * Math.floor(z / patch)) & 3],
    trees: Tree[] = [];
  for (let k = 0; k < 12; k++) {
    const x = (rand() * 2 - 1) * 80,
      z = -rand() * 250,
      s = F.minScale + rand() * F.scaleRange,
      y = heightAt(x, z);
    trees.push({
      x, z, y, s, kind: 'round', rot: 0,
      trunkRadius: F.trunkRadius * s,
      trunkHeight: F.trunkHeight * s,
      canopy: { y: y + F.roundCanopyY * s, radius: F.roundCanopyRadius * s },
    });
  }
  const cup = { x: (rand() * 2 - 1) * 20, z: -rand() * 200, radius: rand() < 0.5 ? 0.054 : 0.16 };
  return {
    heightAt,
    surfaceAt,
    obstacles: trees,
    cup,
    flagstick: true,
    bunkerLips: bunkerLips([{ x: cup.x + 6, z: cup.z, rx: 4, rz: 3, lip: rand() * 0.8 }]),
  };
}

/** Plays one shot with frames of random length; returns a problem or null. */
function playOne(sim: BallSim, rand: () => number, heightAt: (x: number, z: number) => number): string | null {
  let t = 0;
  for (let frame = 0; MOVING.has(sim.phase); frame++) {
    const dt = rand() < 0.1 ? rand() * 0.3 : 1 / 60;
    sim.step(dt);
    t += Math.min(dt, CONFIG.sim.maxStepDt);
    const p = sim.position,
      v = sim.velocity,
      w = sim.spin;
    if (![p.x, p.y, p.z, v.x, v.y, v.z, w.x, w.y, w.z].every(Number.isFinite)) return `non-finite at ${t.toFixed(2)} s`;
    if (sim.phase !== 'water' && p.y < heightAt(p.x, p.z) + BALL_RADIUS - 1e-9) return `below ground at ${t.toFixed(2)} s (${p.y - heightAt(p.x, p.z)})`;
    if (t > CAP + 1) return `still moving at ${t.toFixed(1)} s`;
  }
  return null;
}

function randomLaunch(rand: () => number, lie: Surface) {
  const club = CLUBS[Math.floor(rand() * CLUBS.length)].id;
  return shotParams({
    clubId: club,
    power: rand() * CONFIG.shot.maxPower,
    accuracy: (rand() * 2 - 1) * 1.2,
    lie: club === 'putter' ? 'green' : lie,
    aimYaw: rand() * Math.PI * 2,
    putterRange: 3 + rand() * 30,
  });
}

function wind(rand: () => number) {
  const kmh = rand() * CONFIG.wind.maxKmh * 2,
    dir = rand() * Math.PI * 2;
  return { x: (Math.sin(dir) * kmh) / 3.6, z: (-Math.cos(dir) * kmh) / 3.6 };
}

describe('10,000 seeded random shots', () => {
  it('7,000 on made-up ground: finite, never below the ground, ended within the time cap', () => {
    const problems: string[] = [];
    for (let k = 0; k < 7000; k++) {
      const rand = mulberry32(1_000_003 * (k + 1)),
        g = madeUp(rand),
        sim = new BallSim({ ...g, wind: wind(rand), random: mulberry32(k) });
      sim.place((rand() * 2 - 1) * 30, -rand() * 50);
      sim.launch(randomLaunch(rand, LIES[Math.floor(rand() * LIES.length)]));
      const bad = playOne(sim, rand, g.heightAt);
      if (bad) problems.push(`shot ${k}: ${bad}`);
    }
    expect(problems).toEqual([]);
  }, 180_000);

  it('3,000 on the real holes (from anywhere in bounds, any club, any lie)', () => {
    const problems: string[] = [];
    let k = 0;
    for (const h of HOLES) {
      const course: Course = buildCourse(h),
        b = h.bounds;
      for (let i = 0; i < 1000; i++, k++) {
        const rand = mulberry32(7_919 * (k + 1)),
          sim = new BallSim({
            heightAt: course.heightAt,
            surfaceAt: course.surfaceAt,
            cup: { ...h.pin, radius: rand() < 0.5 ? 0.054 : 0.16 },
            wind: wind(rand),
            obstacles: course.trees,
            waterY: course.waterY,
            waterAt: course.waterAt,
            random: mulberry32(k),
            flagstick: true,
            bunkerLips: course.bunkerLips,
          }),
          x = b.minX + rand() * (b.maxX - b.minX),
          z = b.minZ + rand() * (b.maxZ - b.minZ);
        sim.place(x, z);
        sim.launch(randomLaunch(rand, course.surfaceAt(x, z)));
        const bad = playOne(sim, rand, course.heightAt);
        if (bad) problems.push(`hole ${h.number} shot ${i}: ${bad}`);
      }
    }
    expect(problems).toEqual([]);
  }, 180_000);
});

describe('guards', () => {
  const flat = () => new BallSim({ heightAt: () => 0, surfaceAt: () => 'fairway', cup: { x: 0, z: -50 }, flagstick: true });
  it('a launch with NaN or Infinity in it does not put NaN into the simulation', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      for (const key of ['speed', 'launchAngle', 'yaw', 'backspinRpm', 'sidespinRpm'] as const) {
        const sim = flat();
        sim.launch({ speed: 40, launchAngle: 0.3, [key]: bad });
        for (let i = 0; i < 6000 && MOVING.has(sim.phase); i++) sim.step(1 / 60);
        expect(MOVING.has(sim.phase), `${key} ${bad}`).toBe(false);
        expect([sim.position.x, sim.position.y, sim.position.z].every(Number.isFinite), `${key} ${bad}`).toBe(true);
      }
    }
  });
  it('a NaN wind is taken as calm; a NaN place keeps the old spot', () => {
    const sim = flat();
    sim.wind = { x: NaN, z: 3 };
    sim.place(NaN, 4);
    expect(sim.position).toEqual({ x: 0, y: BALL_RADIUS, z: 4 });
    sim.launch({ speed: 50, launchAngle: 0.25 });
    for (let i = 0; i < 6000 && MOVING.has(sim.phase); i++) sim.step(1 / 60);
    expect(sim.phase).toBe('rest');
    expect(Number.isFinite(sim.position.z)).toBe(true);
  });
  it('a height function that returns NaN somewhere: the ball still ends finite', () => {
    const sim = new BallSim({ heightAt: (x: number) => (x > 5 ? NaN : 0), surfaceAt: () => 'fairway' });
    sim.launch({ speed: 30, launchAngle: 0.3, yaw: Math.PI / 2 });
    for (let i = 0; i < 6000 && MOVING.has(sim.phase); i++) sim.step(1 / 60);
    expect(MOVING.has(sim.phase)).toBe(false);
    expect([sim.position.x, sim.position.y, sim.position.z].every(Number.isFinite)).toBe(true);
  });
  it('a ball that never settles is stopped at sim.maxShotTime (a frictionless bowl)', () => {
    const sim = new BallSim({ heightAt: (x: number, z: number) => 0.05 * (x * x + z * z), surfaceAt: () => 'green', surfaces: { green: { rollDecel: 0 } } });
    sim.place(3, 0);
    sim.launch({ speed: 0.5, launchAngle: 0, yaw: 0 });
    let t = 0;
    for (; MOVING.has(sim.phase) && t < CAP * 2; t += 1 / 60) sim.step(1 / 60);
    expect(sim.phase).toBe('rest');
    expect(t).toBeGreaterThan(CAP - 0.1); // it was still rolling at the cap
    expect(t).toBeLessThanOrEqual(CAP + 0.1);
  });
  it('a huge dt is clamped to sim.maxStepDt a call (no runaway catch-up)', () => {
    const sim = flat();
    sim.launch({ speed: 60, launchAngle: 0.2 });
    sim.step(1e9);
    expect(MOVING.has(sim.phase)).toBe(true);
  });
});
