// The course engine's handle on the running game, wired in main.ts; a jump is the session's
// goToHole (game/session.ts: the flow goes to loading from any state). window.courseEngine lets a check read the resource counts and
// jump between holes without playing them; on the dev server it also opens the course editor
// (?edit in the address, or the E key). No build but the dev server carries the editor: its
// import sits behind import.meta.env.DEV, which Vite folds to false in a build.
import type * as THREE from 'three';
import type { Hole } from './game/types';
import { resourceCounts, type ResourceCounts } from './render/resources';

/** What the game hands the engine. */
export interface CourseEngineDeps {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** The sound's decoded buffers. */
  audioBuffers(): number;
  /** The holes being played (the course's, or an Arcade run's generated ones). */
  holes(): readonly Hole[];
  /** The hole being played (0-based). */
  holeIndex(): number;
  /** Whether a hole is being built (a jump then waits). */
  loading(): boolean;
  /** Frees the hole's world, builds hole `index` behind the loading card and tees off. */
  goToHole(index: number): void;
}

/** window.courseEngine. */
export interface CourseEngine {
  /** GPU and scene counts (render/resources.ts); the same numbers on every visit to a hole. */
  resourceCounts(): ResourceCounts;
  /** The hole being played, 1-based. */
  hole(): number;
  /** The holes being played (the editor lists and opens these). */
  holes(): readonly Hole[];
  /** Builds hole `n` (1-based) and tees off there; with `data`, plays that hole in its place
   * first (the editor's Play). Ignored while a hole is loading. */
  goToHole(n: number, data?: Hole): boolean;
  /** The next hole (after the last, hole 1): the scorecard's Next hole without the card. */
  nextHole(): boolean;
}

declare global {
  interface Window {
    courseEngine?: CourseEngine;
  }
}

/** Puts window.courseEngine in place (and, on the dev server, the editor's key and ?edit). */
export function wireCourseEngine(d: CourseEngineDeps): CourseEngine {
  const api: CourseEngine = {
    resourceCounts: () => resourceCounts(d.renderer, d.scene, d.audioBuffers()),
    hole: () => d.holeIndex() + 1,
    holes: () => d.holes(),
    goToHole(n, data) {
      const i = Math.round(n) - 1;
      if (d.loading() || i < 0 || i >= d.holes().length) return false;
      if (data) (d.holes() as Hole[])[i] = data;
      d.goToHole(i);
      return true;
    },
    nextHole: () => api.goToHole(((d.holeIndex() + 1) % d.holes().length) + 1),
  };
  window.courseEngine = api;
  if (import.meta.env.DEV) void import('./dev/editor/editor').then(m => m.installEditor(api));
  return api;
}
