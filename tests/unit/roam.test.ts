// Arcade's free walk (game/roam.ts): moving, running, the ground slowing him, the collisions
// (tree trunks, the water's edge, the out-of-bounds fence), "To ball", a knock, the pace bar's
// pressure, and that a walk is the same for the same inputs.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { blocked, collide, createRoam, dayFraction, knockRoam, pressureAt, roamSpeed, startAuto, stepRoam, type RoamInput, type RoamWorld } from '../../src/game/roam';
import type { Surface } from '../../src/game/types';

const W = CONFIG['arcade.walk'];
const DT = 1 / 60;

function world(o: { water?: (x: number, z: number) => boolean; ob?: (x: number, z: number) => boolean; height?: (x: number, z: number) => number; surface?: Surface; trees?: { x: number; z: number; trunkRadius: number }[] } = {}): RoamWorld {
  return {
    heightAt: o.height ?? (() => 0),
    surfaceAt: (x, z) => (o.water?.(x, z) ? 'water' : o.ob?.(x, z) ? 'ob' : (o.surface ?? 'fairway')),
    trees: o.trees ?? [],
  };
}

/** Walks `seconds` with one input; heading 90° (+x) so forward is +x. */
function walk(w: RoamWorld, input: RoamInput, seconds: number, start = { x: 0, z: 0 }) {
  const s = createRoam(start, Math.PI / 2);
  for (let t = 0; t < seconds; t += DT) stepRoam(s, input, w, DT);
  return s;
}

const FORWARD: RoamInput = { x: 0, y: 1, run: false };

describe('the free walk', () => {
  it('the keys turn the camera and him (A/D), and W then walks where the camera looks', () => {
    const s = createRoam({ x: 0, z: 0 }, 0);
    for (let t = 0; t < 0.5; t += DT) stepRoam(s, { x: 0, y: 0, run: false, turn: 1 }, world(), DT);
    expect(s.camYaw).toBeCloseTo(W.keyTurnRate * 0.5, 1);
    expect(Math.abs(s.heading - s.camYaw)).toBeLessThan(0.3); // he follows a little behind
    expect(roamSpeed(s)).toBe(0);
    const yaw = s.camYaw;
    for (let t = 0; t < 1; t += DT) stepRoam(s, FORWARD, world(), DT);
    // along the turned camera's forward (the game's yaw: sin along +x, -cos along z)
    expect(Math.atan2(s.x, -s.z)).toBeCloseTo(yaw, 1);
  });

  it('walks forward (away from the camera) at walk speed, faster running', () => {
    const s = walk(world(), FORWARD, 2);
    expect(s.z).toBeCloseTo(0, 6);
    expect(roamSpeed(s)).toBeCloseTo(W.walkSpeed, 3);
    expect(s.x).toBeGreaterThan(W.walkSpeed * 2 * 0.85);
    const r = walk(world(), { ...FORWARD, run: true }, 2);
    expect(roamSpeed(r)).toBeCloseTo(W.runSpeed, 3);
    expect(r.running).toBe(true);
  });

  it('a push to the side walks across the view: the camera does not swing round', () => {
    const s = walk(world(), { x: 1, y: 0, run: false }, 3);
    // right of a camera looking +x is +z
    expect(s.z).toBeGreaterThan(5);
    expect(Math.abs(s.x)).toBeLessThan(0.01);
    expect(s.camYaw).toBeCloseTo(Math.PI / 2, 6);
    expect(s.heading).toBeCloseTo(Math.PI, 2);
  });

  it('rough and sand slow him; so does climbing', () => {
    const flat = roamSpeed(walk(world(), FORWARD, 2)),
      rough = roamSpeed(walk(world({ surface: 'rough' }), FORWARD, 2)),
      sand = roamSpeed(walk(world({ surface: 'bunker' }), FORWARD, 2)),
      hill = roamSpeed(walk(world({ height: x => x * 0.15 }), FORWARD, 2)),
      down = roamSpeed(walk(world({ height: x => -x * 0.15 }), FORWARD, 2));
    expect(rough).toBeCloseTo(flat * W.surfaceSpeed.rough, 3);
    expect(sand).toBeCloseTo(flat * W.surfaceSpeed.bunker, 3);
    expect(hill).toBeLessThan(flat * 0.7);
    expect(hill).toBeGreaterThanOrEqual(flat * W.slope.minFactor - 1e-9);
    expect(down).toBeCloseTo(flat, 3);
  });

  it('cannot walk into the water: he stops at its edge, and slides along it', () => {
    const pond = world({ water: x => x > 5 });
    const s = walk(pond, FORWARD, 6);
    expect(s.x).toBeLessThanOrEqual(5);
    expect(s.x).toBeGreaterThan(4.8);
    expect(blocked(pond, s.x, s.z)).toBe(false);
    // diagonally into it: he slides along the edge
    const d = walk(pond, { x: 1, y: 1, run: false }, 6);
    expect(d.x).toBeLessThanOrEqual(5);
    expect(d.z).toBeGreaterThan(4);
  });

  it('cannot cross the out-of-bounds fence', () => {
    const fence = world({ ob: (_, z) => z > 3 });
    const s = walk(fence, { x: 1, y: 0, run: true }, 4);
    expect(s.z).toBeLessThanOrEqual(3);
    expect(blocked(fence, s.x, s.z)).toBe(false);
  });

  it('never stands inside a tree trunk; walking at one, he is held at its side', () => {
    const t = { x: 6, z: 0.05, trunkRadius: 0.35 },
      w = world({ trees: [t] });
    const s = createRoam({ x: 0, z: 0 }, Math.PI / 2);
    let closest = Infinity;
    for (let i = 0; i < 400; i++) {
      stepRoam(s, FORWARD, w, DT);
      closest = Math.min(closest, Math.hypot(s.x - t.x, s.z - t.z));
    }
    expect(closest).toBeGreaterThanOrEqual(t.trunkRadius + W.radius - 1e-9);
    // pushed round it (just off centre): past it in the end
    expect(s.x).toBeGreaterThan(t.x);
    // collide() alone: a point inside comes out on the far side of the circle from the centre
    const out = collide(w, { x: 5, z: 0.05 }, { x: 5.9, z: 0.05 });
    expect(Math.hypot(out.x - t.x, out.z - t.z)).toBeCloseTo(t.trunkRadius + W.radius, 9);
  });

  it('a drop on a blocked spot (by the water) may walk out of it', () => {
    const pond = world({ water: x => x > 5 });
    const s = walk(pond, { x: 0, y: -1, run: false }, 1, { x: 6, z: 0 });
    expect(s.x).toBeLessThan(6);
  });

  it('"To ball" walks straight there within auto.maxTime, whatever is in the way', () => {
    const s = createRoam({ x: 0, z: 0 }, 0),
      w = world({ trees: [{ x: 20, z: 0, trunkRadius: 0.4 }] });
    startAuto(s, { x: 40, z: 0 });
    let t = 0;
    for (; t < 20 && s.auto && s.auto.t < s.auto.dur; t += DT) stepRoam(s, { x: -1, y: 0, run: false }, w, DT);
    expect(t).toBeLessThanOrEqual(W.auto.maxTime + DT);
    expect(s.x).toBeCloseTo(40, 6);
    expect(s.heading).toBeCloseTo(Math.PI / 2, 6);
  });

  it('a knock pushes him and he cannot walk until it is over', () => {
    const s = createRoam({ x: 0, z: 0 }, Math.PI / 2);
    knockRoam(s, 0, 4, 0.5);
    for (let t = 0; t < 0.3; t += DT) stepRoam(s, FORWARD, world(), DT);
    // pushed along yaw 0 (-z), not walking +x
    expect(s.z).toBeLessThan(-0.3);
    expect(Math.abs(s.x)).toBeLessThan(1e-9);
    for (let t = 0; t < 1; t += DT) stepRoam(s, FORWARD, world(), DT);
    expect(s.knock).toBeNull();
    expect(s.x).toBeGreaterThan(0.5);
  });

  it('the same inputs give the same walk', () => {
    const w = world({ trees: [{ x: 4, z: 1, trunkRadius: 0.3 }], water: x => x > 12, height: (x, z) => Math.sin(x * 0.3) + z * 0.05 });
    const run = () => {
      const s = createRoam({ x: 0, z: 0 }, 1);
      for (let i = 0; i < 600; i++) stepRoam(s, { x: Math.sin(i / 50), y: Math.cos(i / 70), run: i % 200 > 120 }, w, DT);
      return s;
    };
    expect(run()).toEqual(run());
  });
});

describe('the pace bar', () => {
  it('no pressure through the grace, rising to 1 (eased), per par stroke', () => {
    const P = W.pace;
    expect(pressureAt(0, 4)).toBe(0);
    expect(pressureAt(P.gracePerPar * 4, 4)).toBe(0);
    expect(pressureAt(P.fullPerPar * 4, 4)).toBe(1);
    expect(pressureAt(P.fullPerPar * 4 + 100, 4)).toBe(1);
    const mid = pressureAt(((P.gracePerPar + P.fullPerPar) / 2) * 4, 4);
    expect(mid).toBeCloseTo(Math.pow(0.5, P.curve), 9);
    // a par 5 gives more time than a par 3
    expect(pressureAt(P.gracePerPar * 4, 3)).toBeGreaterThan(0);
    let last = -1;
    for (let t = 0; t <= P.fullPerPar * 5; t += 3) {
      const p = pressureAt(t, 5);
      expect(p).toBeGreaterThanOrEqual(last);
      last = p;
    }
    expect(dayFraction(P.fullPerPar * 2, 4)).toBeCloseTo(0.5, 9);
  });
});
