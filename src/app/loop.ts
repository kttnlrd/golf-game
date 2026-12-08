// The loop: in real time, one step a frame of the time since the last (capped at
// flow.maxFrameDt, as the game has always run), then a drawing; in a manual run (?manual=1)
// nothing runs until step(n): n fixed steps of 1/60 s, then one drawing. Work asked for the
// next frame (the loading's slices) runs at the next frame, or at the start of the next step.
import * as THREE from 'three';

/** A manual run's step. */
export const STEP = 1 / 60;

export interface Loop {
  /** Starts the frames (real time only; a manual run waits for step()). */
  start(): void;
  /** n fixed steps, then a drawing unless draw is false; step(0) only draws. */
  step(n?: number, draw?: boolean): void;
  /** Runs fn at the next frame, or in a manual run at the start of the next step. */
  nextFrame(fn: () => void): void;
}

export interface LoopOptions {
  manual: boolean;
  /** The longest step in real time (a hidden tab's return). */
  maxDt: number;
  /** Whether there is a game to step yet (the first hole's world is built). */
  ready(): boolean;
  /** One step of the game and its views. */
  update(dt: number): void;
  /** Draws the scene. */
  render(): void;
}

export function createLoop(o: LoopOptions): Loop {
  const later: (() => void)[] = [];
  // THREE.Timer (Clock is deprecated): update() once a frame, then getDelta(). Not connected
  // to page visibility: that stops time in a page reported hidden (as automated browsers can
  // be), and maxDt already caps the step after a hidden tab.
  const timer = new THREE.Timer();
  function frame(): void {
    timer.update();
    o.update(Math.min(timer.getDelta(), o.maxDt));
    o.render();
    requestAnimationFrame(frame);
  }
  return {
    start() {
      if (!o.manual) requestAnimationFrame(frame);
    },
    step(n = 1, draw = true) {
      for (let i = 0; i < n; i++) {
        for (const fn of later.splice(0)) fn();
        if (o.ready()) o.update(STEP);
      }
      if (draw && o.ready()) o.render();
    },
    nextFrame(fn) {
      if (o.manual) later.push(fn);
      else requestAnimationFrame(fn);
    },
  };
}
