// What a check can read and drive: the framework scaffold's game-state hook
// (.claude/engines/web/scaffold/src/hook.ts), so the one-shot tooling (one-shot-run.sh,
// one-shot-grow.sh replay) and Playwright drive the game the same way. A canvas shows
// nothing to page snapshots, so checks drive the game through here.
//
//   window.game         scene, state, press(code), hold(code, on | steps), release(code),
//                       step(n, draw), click(target), tap(target); state() is also a plain
//                       JSON snapshot (JSON.stringify(window.game.state) gives the same)
//   window.GAME_CLOCK   a clock a check may inject before the game starts
//   window.GAME_AUDIO   an AudioContext a check may inject
//   ?manual=1           the loop does not run; only step() moves the game, 1/60 s a step
//   ?seed=<n>           the seed: every random draw (wind, the canopy's deflections) comes
//                       from it, instead of the time of day and Math.random
//
// Players never see any of it: without ?manual=1 and ?seed= the game runs as it always has.
// window.game is set at load (before the page's load event) and works in either mode; in
// real time step() still steps, but the loop keeps running too.

/** The hook the checks call, as window.game. */
export interface GameHook {
  /** The scene: the game's flow state (title, flyover, address, ..., card). */
  readonly scene: string;
  /** state() is the game's snapshot as plain JSON data; the function's toJSON gives the same,
   * so a reader that treats state as data (the one-shot driver) gets the snapshot too. */
  readonly state: (() => unknown) & { toJSON(): unknown };
  /** The key (a KeyboardEvent.code) goes down for one step, then up. */
  press(code: string): void;
  /** hold(code, true|false): the key goes down or up. hold(code, n): down for n steps, then up. */
  hold(code: string, on: boolean | number): void;
  /** The key comes up. */
  release(code: string): void;
  /** Runs n steps of the game (1/60 s each), then draws unless draw is false. step(0) draws. */
  step(n?: number, draw?: boolean): void;
  /** A mouse click on an element: an id, a CSS selector, or text=<the button's words>. */
  click(target: string): void;
  /** A touch tap on an element, as click. */
  tap(target: string): void;
  /** The core loop's log (unused here: the driver reports none). */
  readonly events?: unknown[];
}

/** A clock in seconds. */
export interface Clock {
  now(): number;
}

declare global {
  interface Window {
    game?: GameHook;
    GAME_CLOCK?: Clock;
    GAME_AUDIO?: AudioContext;
  }
}

/** The address options. */
export const params = new URLSearchParams(location.search);

/** True when ?manual=1 is in the address: the loop does not run. */
export const manual = params.get('manual') === '1';

/** True when the run is seeded (?seed= or ?manual=1): randomness comes from the seed only. */
export const seeded = manual || params.has('seed');

/** The clock a check injected, else the page's own. */
export const clock: Clock = window.GAME_CLOCK ?? { now: () => performance.now() / 1000 };

/** The seed from ?seed=, else the fallback. */
export function seedFrom(fallback: number): number {
  return Number(params.get('seed')) || fallback;
}

/** An AudioContext a check injected, else a new one. */
export function audioContext(): AudioContext {
  return window.GAME_AUDIO ?? new AudioContext();
}

/** Puts the hook on window.game. */
export function install(hook: GameHook): void {
  window.game = hook;
}

// ---- Input as a person gives it: real DOM events, so the game's own handlers run ----------

const KEYS: Record<string, string> = { Space: ' ', Enter: 'Enter', NumpadEnter: 'Enter', Escape: 'Escape' };

/** The key event for a code, sent where a person's key would go (the focused element). */
export function sendKey(type: 'keydown' | 'keyup', code: string, repeat = false): void {
  const key = KEYS[code] ?? (/^Key[A-Z]$/.test(code) ? code.slice(3).toLowerCase() : /^Digit\d$/.test(code) ? code.slice(5) : code);
  const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : document;
  target.dispatchEvent(new KeyboardEvent(type, { code, key, repeat, bubbles: true, cancelable: true }));
}

/** The element a target names: an id, a CSS selector, or text=<words> (a button's text). */
export function findElement(target: string): HTMLElement {
  let el: Element | null = null;
  if (target.startsWith('text=')) {
    const words = target.slice(5).replace(/_/g, ' ').trim().toLowerCase();
    el = [...document.querySelectorAll('button, a, [role="button"]')].find(b => (b.textContent ?? '').trim().toLowerCase() === words) ?? null;
  } else el = document.getElementById(target.replace(/^#/, '')) ?? document.querySelector(target);
  if (!el) throw new Error(`window.game: no element for "${target}"`);
  return el as HTMLElement;
}

/** A pointer press and release on an element's middle, then a click: mouse or touch. */
export function sendPointer(target: string, pointerType: 'mouse' | 'touch'): void {
  const el = findElement(target),
    r = el.getBoundingClientRect(),
    o = { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: pointerType === 'touch' ? 2 : 1, pointerType, isPrimary: true, button: 0 };
  el.dispatchEvent(new PointerEvent('pointerdown', { ...o, buttons: 1 }));
  el.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 }));
  el.dispatchEvent(new MouseEvent('click', o));
}
