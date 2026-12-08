// Actions to the game: what each action does, whichever key or button triggered it. The
// swing is held, released and tapped (the meter decides what a press means); on the title or
// the scorecard the swing and confirm tee off or play on; aim is held, and the clubs change
// once a press. Every source goes through here: keys (the hook's included: window.game sends
// real key events), pad buttons, and the on-screen buttons and the 3D view (touch, mouse, pen).
import type { Action } from './bindings';

/** What the game does for the actions (the part of player/input.ts InputActions they use). */
export interface ActionTarget {
  press(): void;
  release(): void;
  changeClub(step: number): void;
  start(): void;
  canStart(): boolean;
  skip(): void;
  toggleMute(): void;
  toggleView(): void;
  /** U (pad X): opens or closes the unplayable ball's options, where they are offered. */
  unplayable(): void;
  /** Arcade: B (pad RB): the next special ball. */
  ball?(): void;
  /** Arcade's walk: T (pad LB): "To ball". */
  toBall?(): void;
  /** Arcade: I (pad RT): the bag (inventory) opens or closes. */
  inventory?(): void;
  /** Arcade's menus (the draft, the shop, the run's end): an action while one is open; true
   * when the menu takes it (once: a fresh press, not a held key's repeat). */
  menu?(action: Action, once: boolean): boolean;
}

export interface DownInfo {
  /** A held key's repeat (the browser's keydown with repeat set). */
  repeat?: boolean;
  /** The key went down on a focused difficulty button, whose own Enter/Space choose it. */
  onChooser?: boolean;
  /** Which key or button (each source holds separately). */
  source: string;
  /** A press on the Swing button or the 3D view: it swings (or skips), never tees off. */
  noStart?: boolean;
}

export interface Router {
  /** An action's key or button went down; true when the event's default should be stopped. */
  down(action: Action, info: DownInfo): boolean;
  up(action: Action, source: string): void;
  /** A press with no hold to it (a tap on the 3D view): down, and forgotten without an up. */
  tap(action: Action, info: DownInfo): void;
  /** The held aim: -1 left, 1 right, 0 none or both. */
  aim(): number;
  /** Arcade's walk: the held direction (x right, y forward; each -1, 0 or 1, from the move keys
   * and the arrows) and whether run is held. */
  move(): { x: number; y: number; run: boolean };
  /** Lets go of everything held (the window lost focus). */
  releaseAll(): void;
}

export function createRouter(act: ActionTarget): Router {
  const held = new Map<Action, Set<string>>();
  const hold = (a: Action, src: string) => {
    let s = held.get(a);
    if (!s) held.set(a, (s = new Set()));
    const fresh = !s.has(src);
    s.add(src);
    return fresh;
  };
  const isHeld = (a: Action) => (held.get(a)?.size ?? 0) > 0;

  const api: Router = {
    down(action, info) {
      const fresh = hold(action, info.source),
        once = !info.repeat && fresh;
      if (act.menu?.(action, once)) return true;
      switch (action) {
        case `swing`:
          // on the title or the card it tees off / plays on, like Enter
          if (act.canStart() && !info.onChooser && !info.noStart) {
            if (once) act.start();
            return true;
          }
          if (once) act.press();
          return true;
        case `confirm`:
          if (info.onChooser) return false;
          if (act.canStart()) {
            if (once) act.start();
            return true;
          }
          if (once) act.skip();
          return false;
        case `skip`:
          if (once) act.skip();
          return false;
        case `clubUp`:
          if (once) act.changeClub(-1);
          return false;
        case `clubDown`:
          if (once) act.changeClub(1);
          return false;
        case `toggleView`:
          if (once) act.toggleView();
          return false;
        case `mute`:
          if (once) act.toggleMute();
          return false;
        case `unplayable`:
          if (once) act.unplayable();
          return false;
        case `ball`:
          if (once) act.ball?.();
          return false;
        case `toBall`:
          if (once) act.toBall?.();
          return false;
        case `inventory`:
          if (once) act.inventory?.();
          return false;
        default:
          return false; // aim is read each frame
      }
    },
    up(action, source) {
      const s = held.get(action);
      if (!s?.delete(source)) {
        // a key released that was never seen going down (focus came back mid-hold): the swing
        // still lets go, as it always did
        if (action === `swing`) act.release();
        return;
      }
      if (action === `swing`) act.release();
    },
    tap(action, info) {
      api.down(action, info);
      held.get(action)?.delete(info.source);
    },
    aim: () => (isHeld(`aimRight`) ? 1 : 0) - (isHeld(`aimLeft`) ? 1 : 0),
    move: () => ({
      x: (isHeld(`moveRight`) || isHeld(`aimRight`) ? 1 : 0) - (isHeld(`moveLeft`) || isHeld(`aimLeft`) ? 1 : 0),
      y: (isHeld(`moveUp`) || isHeld(`clubUp`) ? 1 : 0) - (isHeld(`moveDown`) || isHeld(`clubDown`) ? 1 : 0),
      run: isHeld(`run`),
    }),
    releaseAll() {
      held.clear();
    },
  };
  return api;
}
