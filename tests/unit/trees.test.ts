// No tunnelling through trees (eng/physics item 3): a ball at the driver's top speed, at any
// angle, cannot pass through a trunk or slip through a canopy's edge between two 1/240 s
// substeps without the tree acting on it. Property-style: many seeded random shots, each
// substep's move checked against the trees' shapes.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { BALL_RADIUS, BallSim } from '../../src/game/ball';
import { shotParams } from '../../src/game/clubs';
import { buildCourse } from '../../src/game/course';
import { HOLES } from '../../src/game/holes';
import { mulberry32 } from '../../src/game/rng';
import type { Tree, XYZ } from '../../src/game/types';

const SUBSTEP = 1 / CONFIG.sim.substepsPerSecond;
const TOP = shotParams({ clubId: 'driver', power: CONFIG.shot.maxPower, lie: 'tee' });
const F = CONFIG.forest;

/** Closest distance from point c to segment a-b (3D). */
function segPointDist(a: XYZ, b: XYZ, c: XYZ): number {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    dz = b.z - a.z,
    l2 = dx * dx + dy * dy + dz * dz,
    t = l2 > 0 ? Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy + (c.z - a.z) * dz) / l2)) : 0;
  return Math.hypot(a.x + dx * t - c.x, a.y + dy * t - c.y, a.z + dz * t - c.z);
}

/** Whether the move a-b puts the ball's centre inside the trunk itself (closest approach to
 * the axis under the trunk's radius, at a height on the trunk). */
function throughTrunk(a: XYZ, b: XYZ, t: Tree): boolean {
  const n = 16;
  for (let k = 0; k <= n; k++) {
    const f = k / n,
      x = a.x + (b.x - a.x) * f,
      y = a.y + (b.y - a.y) * f,
      z = a.z + (b.z - a.z) * f;
    if (y >= t.y && y <= t.y + t.trunkHeight && Math.hypot(x - t.x, z - t.z) < t.trunkRadius + BALL_RADIUS - 1e-3) return true;
  }
  return false;
}

/**
 * Plays a shot substep by substep and returns the moves that went through a tree unnoticed:
 * through a trunk with no trunk hit that substep, or into a canopy the tree never acted on.
 */
function tunnels(sim: BallSim, trees: Tree[], launch: Parameters<BallSim['launch']>[0], from: { x: number; z: number }): string[] {
  const bad: string[] = [];
  let trunkHit = false;
  const canopies = new Set<Tree>();
  sim.onEvent = (type, d) => {
    if (type !== 'tree') return;
    if (d.part === 'trunk') trunkHit = true;
    // the tree acted on the ball (a trunk hit inside the canopy counts)
    canopies.add(d.obstacle as Tree);
  };
  sim.place(from.x, from.z);
  // a ball launched from inside a canopy is not acted on by it (the simulator's rule)
  for (const t of trees) if (Math.hypot(sim.position.x - t.x, sim.position.y - t.canopy.y, sim.position.z - t.z) < t.canopy.radius) canopies.add(t);
  sim.launch(launch);
  for (let i = 0; i < 240 * 30 && ['flight', 'bounce', 'roll'].includes(sim.phase); i++) {
    const a = { ...sim.position };
    trunkHit = false;
    sim.step(SUBSTEP);
    const b = { ...sim.position };
    for (const t of trees) {
      if (Math.hypot(b.x - t.x, b.z - t.z) > t.canopy.radius + 2) continue;
      if (!trunkHit && throughTrunk(a, b, t)) bad.push(`trunk ${i}`);
      if (!canopies.has(t) && segPointDist(a, b, { x: t.x, y: t.canopy.y, z: t.z }) < t.canopy.radius - 1e-3) bad.push(`canopy ${i}`);
    }
  }
  return bad;
}

function tree(rand: () => number, x: number, z: number): Tree {
  const s = F.minScale + rand() * F.scaleRange,
    pine = rand() < 0.5;
  return {
    x,
    z,
    y: 0,
    s,
    kind: pine ? 'pine' : 'round',
    rot: 0,
    trunkRadius: F.trunkRadius * s,
    trunkHeight: F.trunkHeight * s,
    canopy: pine ? { y: F.pineCanopyY * s, radius: F.pineCanopyRadius * s } : { y: F.roundCanopyY * s, radius: F.roundCanopyRadius * s },
  };
}

describe('no tunnelling through trees', () => {
  it('2000 seeded shots at the driver\'s top speed at one tree, any direction, launch 0 to 40 degrees', () => {
    const rand = mulberry32(240);
    const failures: string[] = [];
    for (let k = 0; k < 2000; k++) {
      const t = tree(rand, 0, 0),
        dist = 3 + rand() * 40,
        around = rand() * Math.PI * 2,
        from = { x: Math.sin(around) * dist, z: -Math.cos(around) * dist },
        // aim within the canopy's width either side of the trunk
        miss = (rand() * 2 - 1) * (t.canopy.radius + 0.3),
        yaw = Math.atan2(-from.x, from.z) + Math.atan2(miss, dist),
        angle = rand() < 0.2 ? 0.02 : rand() * 40 * (Math.PI / 180),
        sim = new BallSim({ heightAt: () => 0, surfaceAt: () => 'fairway', obstacles: [t], random: mulberry32(k) });
      const bad = tunnels(sim, [t], { ...TOP, launchAngle: angle, yaw, sidespinRpm: (rand() * 2 - 1) * 1500 }, from);
      if (bad.length) failures.push(`shot ${k}: ${bad.slice(0, 3).join(', ')}`);
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it('a ball skimming the ground at top speed straight at a trunk always hits it', () => {
    const rand = mulberry32(5);
    for (let k = 0; k < 500; k++) {
      const t = tree(rand, 0, 0),
        off = (rand() * 2 - 1) * (t.trunkRadius + BALL_RADIUS) * 0.95,
        sim = new BallSim({ heightAt: () => 0, surfaceAt: () => 'fairway', obstacles: [t] });
      const ev: string[] = [];
      sim.onEvent = (type, d) => type === 'tree' && ev.push(d.part as string);
      sim.place(off, 10 + rand() * 5);
      sim.launch({ ...TOP, launchAngle: 0.012, yaw: 0, backspinRpm: 0 });
      for (let i = 0; i < 240 * 5 && sim.phase !== 'rest'; i++) sim.step(SUBSTEP);
      expect(ev, `shot ${k}`).toContain('trunk');
    }
  });

  it('300 seeded shots through the woods of the real holes (driver to wedge, any direction)', () => {
    const rand = mulberry32(99);
    const clubs = ['driver', '3w', '5i', '7i', 'pw'];
    const failures: string[] = [];
    for (const h of HOLES) {
      const course = buildCourse(h);
      for (let k = 0; k < 100; k++) {
        const t = course.trees[Math.floor(rand() * course.trees.length)],
          around = rand() * Math.PI * 2,
          d = 4 + rand() * 25,
          from = { x: t.x + Math.sin(around) * d, z: t.z - Math.cos(around) * d },
          yaw = Math.atan2(t.x - from.x, -(t.z - from.z)) + (rand() * 2 - 1) * 0.1,
          launch = shotParams({ clubId: clubs[k % clubs.length], power: CONFIG.shot.maxPower, lie: 'rough', aimYaw: yaw }),
          sim = new BallSim({ heightAt: course.heightAt, surfaceAt: course.surfaceAt, obstacles: course.trees, random: mulberry32(k) });
        const bad = tunnels(sim, course.trees, launch, from);
        if (bad.length) failures.push(`hole ${h.number} shot ${k}: ${bad.slice(0, 3).join(', ')}`);
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);
});
