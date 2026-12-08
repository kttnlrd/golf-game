// The gamepad (Gamepad API, standard mapping), polled each frame. Buttons go through the
// bindings to actions (A swing, B skip, Y putt view, Start tee off / next, Back sound, the
// D-pad aim and club). The left stick is fixed: across it aims, as fast as it is pushed (past
// the dead zone); up or down it changes club once per push. While the controls panel waits
// for a button, the next press goes to it instead.
import { PAD_BUTTONS, type Action, type BindingStore, type PadButton } from './bindings';

/** The little of a Gamepad the reader needs (a mock in tests). */
export interface PadLike {
  readonly connected?: boolean;
  readonly mapping?: string;
  readonly buttons: ReadonlyArray<{ readonly pressed: boolean; readonly value?: number }>;
  readonly axes: ReadonlyArray<number>;
}

export interface PadConfig {
  deadZone: number;
  stickClubAt: number;
  stickClubRelease: number;
  padAimCurve: number;
}

/** A stick axis past the dead zone, rescaled so the rest of the travel is 0 to 1 (signed). */
export function applyDeadZone(v: number, dz: number): number {
  const a = Math.abs(v);
  if (!Number.isFinite(v) || a <= dz) return 0;
  return Math.sign(v) * Math.min(1, (a - dz) / (1 - dz));
}

/** The aim from the stick's x: -1 to 1, curved so a small push aims finely. */
export function stickAim(x: number, cfg: PadConfig): number {
  const v = applyDeadZone(x, cfg.deadZone);
  return Math.sign(v) * Math.abs(v) ** cfg.padAimCurve;
}

/** The buttons held on a pad, by name. */
export function heldButtons(pad: PadLike): Set<PadButton> {
  const held = new Set<PadButton>();
  pad.buttons.forEach((b, i) => {
    if (i < PAD_BUTTONS.length && (b.pressed || (b.value ?? 0) > 0.5)) held.add(PAD_BUTTONS[i]);
  });
  return held;
}

export interface PadHandlers {
  down(action: Action): void;
  up(action: Action): void;
  /** Any button pressed (a gesture for the sound). */
  any?(): void;
}

export interface PadReader {
  /** Reads the pads once (each frame): fires the actions whose buttons changed. */
  poll(): void;
  /** Whether a pad is connected (the hints show pad buttons then). */
  readonly connected: boolean;
  /** The stick's aim now, -1 to 1. */
  readonly aim: number;
  /** Arcade's walk: the left stick past the dead zone (x right, y forward: pushed up), each
   * -1 to 1. */
  readonly stick: { x: number; y: number };
  /** The next button press goes to fn instead of the actions (the controls panel); null stops. */
  capture(fn: ((b: PadButton) => void) | null): void;
  /** Lets go of everything held (the window lost focus). */
  releaseAll(): void;
  /** Called when a pad connects or disconnects. */
  onConnection(fn: (connected: boolean) => void): () => void;
}

export function createPadReader(opts: {
  getPads: () => ReadonlyArray<PadLike | null>;
  bindings: BindingStore;
  config: PadConfig;
  handlers: PadHandlers;
}): PadReader {
  const { getPads, bindings, config, handlers } = opts;
  let held = new Set<PadButton>(),
    stickClub: Action | null = null,
    aim = 0,
    stick = { x: 0, y: 0 },
    connected = false,
    capturing: ((b: PadButton) => void) | null = null;
  /** Actions held down, so a button released after a rebind still lets go of what it pressed. */
  const active = new Map<PadButton, Action[]>();
  const connListeners = new Set<(c: boolean) => void>();

  function pads(): PadLike[] {
    try {
      return (getPads() ?? []).filter((p): p is PadLike => !!p && p.connected !== false);
    } catch {
      return []; // no Gamepad API, or blocked by a permissions policy
    }
  }

  function releaseAll(): void {
    for (const actions of active.values()) for (const a of actions) handlers.up(a);
    active.clear();
    if (stickClub) handlers.up(stickClub);
    stickClub = null;
    aim = 0;
    stick = { x: 0, y: 0 };
  }

  return {
    get connected() {
      return connected;
    },
    get aim() {
      return aim;
    },
    get stick() {
      return stick;
    },
    capture(fn) {
      capturing = fn;
    },
    releaseAll() {
      releaseAll();
      held = new Set();
    },
    onConnection(fn) {
      connListeners.add(fn);
      return () => connListeners.delete(fn);
    },
    poll() {
      const list = pads();
      const now = list.length > 0;
      if (now !== connected) {
        connected = now;
        if (!now) {
          releaseAll();
          held = new Set();
        }
        for (const fn of connListeners) fn(now);
      }
      if (!now) return;
      // every pad counts: a button held on any of them is held
      const next = new Set<PadButton>();
      let x = 0,
        y = 0;
      for (const p of list) {
        for (const b of heldButtons(p)) next.add(b);
        if (Math.abs(p.axes[0] ?? 0) > Math.abs(x)) x = p.axes[0] ?? 0;
        if (Math.abs(p.axes[1] ?? 0) > Math.abs(y)) y = p.axes[1] ?? 0;
      }
      for (const b of next) {
        if (held.has(b)) continue;
        handlers.any?.();
        if (capturing) {
          const fn = capturing;
          capturing = null;
          fn(b);
          continue;
        }
        const actions = bindings.actionsFor(`pad`, b);
        active.set(b, actions);
        for (const a of actions) handlers.down(a);
      }
      for (const b of held) {
        if (next.has(b)) continue;
        for (const a of active.get(b) ?? []) handlers.up(a);
        active.delete(b);
      }
      held = next;
      aim = capturing ? 0 : stickAim(x, config);
      stick = capturing ? { x: 0, y: 0 } : { x: applyDeadZone(x, config.deadZone), y: -applyDeadZone(y, config.deadZone) };
      // the stick up or down: one club a push (stick up is negative y, a longer club)
      const want: Action | null = y <= -config.stickClubAt ? `clubUp` : y >= config.stickClubAt ? `clubDown` : null;
      if (stickClub && Math.abs(y) < config.stickClubRelease) {
        handlers.up(stickClub);
        stickClub = null;
      }
      if (!stickClub && want && !capturing) {
        stickClub = want;
        handlers.down(want);
      }
    },
  };
}
