// The camera (fix 13): a hill between the ball and the camera raises the camera until the
// line clears; the chase rises with the ball's speed; the ball is never out of frame.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CameraRig } from '../../src/camera/cameraRig';
import { CONFIG } from '../../src/config';
import type { Course } from '../../src/game/types';

const C = CONFIG.camera;

function rigOn(heightAt: (x: number, z: number) => number): CameraRig {
  const camera = new THREE.PerspectiveCamera(C.fov, 16 / 9, C.near, C.far);
  return new CameraRig(camera, { heightAt } as unknown as Course);
}

describe('camera', () => {
  it('rises over a ridge between the ball and the camera', () => {
    // flat ground, with a 6 m ridge across z = 4..6 (between ball at z=0 and camera behind at +z)
    const ridge = (_x: number, z: number) => (z > 4 && z < 6 ? 6 : 0);
    const rig = rigOn(ridge);
    const need = rig.clearLine({ x: 0, y: 0.02, z: 0 }, { x: 0, y: 3, z: 9 });
    expect(need).toBeGreaterThan(6);
    // the line from the ball to a camera at that height clears the ridge top at every sample
    // on it (lineSamples points; z = 4.5 and 5.25 fall on the ridge)
    for (const z of [4.5, 5.25]) expect(0.02 + (z / 9) * (need - 0.02)).toBeGreaterThanOrEqual(6);
    // on flat ground nothing is needed above the ball and a metre
    expect(rigOn(() => 0).clearLine({ x: 0, y: 0.02, z: 0 }, { x: 0, y: 3, z: 9 })).toBeLessThan(3);
  });

  it('chases higher for faster (longer) shots', () => {
    const heights: number[] = [];
    for (const speed of [5, 60]) {
      const rig = rigOn(() => 0);
      rig.pos.set(0, 4, 10);
      rig.setFlight({ x: 0, y: 10, z: 0 });
      for (let i = 0; i < 300; i++) rig.update(1 / 60, { x: 0, y: 0, z: -speed });
      heights.push(rig.pos.y);
    }
    expect(heights[1] - heights[0]).toBeGreaterThan(5);
    expect(heights[1] - heights[0]).toBeLessThanOrEqual(C.riseMax + 1e-6);
  });

  it('keeps the ball in frame while holding on a ball that runs away', () => {
    const rig = rigOn(() => 0),
      ball = { x: 0, y: 0, z: 0 };
    rig.camera.aspect = 16 / 9;
    rig.pos.set(0, 4, 10);
    rig.look.set(0, 0, 0);
    rig.setFlight(ball);
    rig.setHold();
    const half = THREE.MathUtils.degToRad(C.fov) / 2;
    let worst = 0;
    for (let i = 0; i < 120; i++) {
      ball.x += 0.6; // 36 m/s sideways: far faster than the damped look follows
      rig.update(1 / 60, { x: 36, y: 0, z: 0 });
      worst = Math.max(worst, rig.offCentre(ball));
    }
    expect(worst).toBeLessThanOrEqual(C.frameMargin * half + 1e-6);
  });
});
