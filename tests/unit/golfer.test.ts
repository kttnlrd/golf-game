// The golfer (course/golf-1 item 5): two-bone IK keeps the bones their lengths and the hands
// on the grip through the whole swing; the club head returns to the ball at impact.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createGolfer, solveTwoBone } from '../../src/player/golfer';
import { CONFIG } from '../../src/config';

const G = CONFIG.golfer;

describe('two-bone IK', () => {
  it('keeps both bones their lengths and reaches a target in range, bending toward the pole', () => {
    const root = new THREE.Vector3(0, 1, 0),
      target = new THREE.Vector3(0.3, 0.5, 0.1),
      pole = new THREE.Vector3(1, 1, 0),
      joint = new THREE.Vector3(),
      end = new THREE.Vector3();
    solveTwoBone(root, target, 0.4, 0.4, pole, joint, end);
    expect(joint.distanceTo(root)).toBeCloseTo(0.4, 6);
    expect(joint.distanceTo(end)).toBeCloseTo(0.4, 6);
    expect(end.distanceTo(target)).toBeLessThan(1e-9);
    // bent toward the pole: the joint is on the pole's side of the line
    expect(joint.x).toBeGreaterThan(0.15);
  });
  it('straightens toward a target out of reach', () => {
    const joint = new THREE.Vector3(),
      end = new THREE.Vector3();
    solveTwoBone(new THREE.Vector3(), new THREE.Vector3(0, -2, 0), 0.4, 0.4, new THREE.Vector3(1, 0, 0), joint, end);
    expect(end.y).toBeCloseTo(-0.8, 3);
    expect(Math.abs(joint.x)).toBeLessThan(0.01);
  });
});

describe('the golfer', () => {
  for (const putting of [false, true])
    it(`${putting ? 'putting' : 'full swing'}: both hands on the grip from address to the finish`, () => {
      const g = createGolfer();
      g.setPutting(putting);
      const back = putting ? 0.8 : 2.3,
        finish = putting ? -0.7 : -2.2;
      for (let a = finish; a <= back + 1e-9; a += 0.1) {
        g.setSwing(a);
        const { lead, trail, grip, clubDir } = g.grip();
        // each hand within 3 cm of its place on the grip (the arms reach it)
        expect(lead.distanceTo(grip.clone().addScaledVector(clubDir, 0.03)), `lead at ${a.toFixed(1)}`).toBeLessThan(0.03);
        expect(trail.distanceTo(grip.clone().addScaledVector(clubDir, 0.12)), `trail at ${a.toFixed(1)}`).toBeLessThan(0.03);
      }
    });

  it('at impact (swing 0) the club head is back at the ball', () => {
    for (const putting of [false, true]) {
      const g = createGolfer();
      g.setPutting(putting);
      g.setSwing(1.5);
      g.setSwing(0);
      const { head } = g.grip();
      expect(Math.hypot(head.x, head.y - G.clubHeadY, head.z)).toBeLessThan(0.06);
    }
  });

  it('the backswing takes the club away from the target (+z) and up; the finish is past the target side', () => {
    const g = createGolfer();
    g.setSwing(2.3);
    const top = g.grip().head;
    expect(top.y).toBeGreaterThan(1.3);
    g.setSwing(-2.2);
    expect(g.grip().grip.z).toBeLessThan(-0.2);
  });
});
