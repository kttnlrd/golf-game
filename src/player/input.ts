// Input: the game reads actions (src/input/): swing (hold, release, tap), aim, club, confirm
// (Tee off, Next hole, Play again; skips the walk and the replay), skip, the putting view,
// sound and the unplayable options, from the keyboard, a gamepad, or the on-screen buttons and
// the 3D view: every one of them goes through the one router (src/input/router.ts), the
// hook's key events too. The pads are read and the view's hold-to-swing is timed on the game's
// step (poll), so a manual run (?manual=1) plays them the same at any speed. Keys and pad buttons are the
// player's bindings (the controls panel rebinds them). On the 3D view a drag aims or a hold
// swings. Pointer Events, so mouse, touch and pen share one path; each pointer is tracked by
// its id, and a cancelled pointer lets go like a lifted one.
import { CONFIG } from '../config';
import type { Hud } from '../ui/hud';
import type { Difficulty } from '../game/difficulty';
import { bindings, openPanel, setPadReader } from '../input/hub';
import { createPadReader } from '../input/gamepad';
import { createRouter } from '../input/router';
import { openPanelObject } from '../ui/panel';

const FLOW = CONFIG.flow;

export interface InputActions {
  /** Space, the button or the view went down. */
  press(): void;
  /** ...and came up. */
  release(): void;
  changeClub(step: number): void;
  start(): void;
  /** Whether Tee off / Play again is on screen (Enter or Space starts the round). */
  canStart(): boolean;
  /** Whether a drag on the view may aim (at address, meter idle). */
  canDragAim(): boolean;
  /** Turns the aim by radians (drag). */
  aimBy(radians: number): void;
  /** M or the sound button: sound on or off. */
  toggleMute(): void;
  /** V or the view button: the putting camera, behind the ball or top-down. */
  toggleView(): void;
  /** The title card's Casual / Real buttons. */
  setDifficulty(d: Difficulty): void;
  /** Any gesture (key, click, tap): the sound may start. */
  gesture(): void;
  /** Enter when nothing else takes it: skips what can be skipped (the walk to the ball). */
  skip(): void;
  /** The scorecard's Replay button: the holing shot again. */
  replay(): void;
  /** U (pad X): the unplayable options open or close. */
  unplayable(): void;
  /** Arcade: B (pad RB): the next special ball. */
  ball?(): void;
  /** Arcade's walk: T (pad LB): "To ball". */
  toBall?(): void;
  /** Arcade: I (pad RT): the bag opens or closes. */
  inventory?(): void;
  /** Arcade's menus: an action while the draft, the shop or the run's end is open (true: taken). */
  menu?(action: import('../input/bindings').Action, once: boolean): boolean;
}

export interface Input {
  /** The aim held now, -1 (left) to 1 (right): the aim actions (keys, D-pad), the pad's stick
   *  (as far as it is pushed) and the on-screen aim buttons. */
  readonly aimHold: number;
  /** One step of the game (dt seconds): reads the pads and times the view's hold-to-swing. */
  poll(dt: number): void;
  /** Arcade's walk: the direction held now (x right, y forward, up to 1 long) from the move
   * keys and the arrows, the pad's left stick and the touch stick, and whether to run. */
  readonly move: { x: number; y: number; run: boolean };
  /** The touch stick (ui/roam.ts): its push (x right, y forward, up to 1), or 0, 0 let go. */
  setTouchMove(x: number, y: number): void;
}

export function bindInput(canvas: HTMLCanvasElement, hud: Hud, act: InputActions): Input {
  const router = createRouter(act);
  const pad = createPadReader({
    getPads: () => (typeof navigator !== `undefined` && navigator.getGamepads ? navigator.getGamepads() : []),
    bindings,
    config: CONFIG.input,
    handlers: {
      down: a => {
        // a settings panel open: B or Start closes it, the rest wait
        if (openPanel()) {
          if (a === `skip` || a === `confirm`) openPanelObject()?.close();
          return;
        }
        router.down(a, { source: `pad` });
      },
      up: a => router.up(a, `pad`),
      any: () => act.gesture(),
    },
  });
  setPadReader(pad);
  let touch = { x: 0, y: 0 };
  const input: Input = {
    get move() {
      if (openPanel()) return { x: 0, y: 0, run: false };
      const k = router.move(),
        p = pad.stick;
      // the keys' left and right turn (the camera with him); the sticks walk across the view
      let x = p.x + touch.x,
        y = k.y + p.y + touch.y;
      const l = Math.hypot(x, y);
      if (l > 1) {
        x /= l;
        y /= l;
      }
      // run: the key, or a stick pushed (nearly) all the way
      const stick = Math.max(Math.hypot(p.x, p.y), Math.hypot(touch.x, touch.y));
      return { x, y, run: k.run || stick >= CONFIG[`arcade.walk`].runStick, turn: k.x };
    },
    setTouchMove(x, y) {
      touch = { x, y };
    },
    get aimHold() {
      if (openPanel()) return 0;
      return Math.max(-1, Math.min(1, router.aim() + pad.aim));
    },
    poll(dt) {
      // the pads are read each step (the Gamepad API has no button events)
      pad.poll();
      // a still hold on the view: after flow.holdDelayMs of game time it swings
      if (drag && !drag.moved && !drag.powering) {
        drag.wait -= dt;
        if (drag.wait <= 0) {
          drag.powering = true;
          router.down(`swing`, { source: VIEW, noStart: true });
        }
      }
    },
  };
  const VIEW = `view`;

  // The Swing button: held by one pointer at a time; it lets go when that pointer lifts, is
  // cancelled (a system gesture) or loses its capture.
  const swingBtn = document.getElementById(`swing-btn`)!;
  let swingPointer: number | null = null;
  swingBtn.addEventListener(`pointerdown`, e => {
    e.preventDefault();
    if (swingPointer !== null) return;
    swingPointer = e.pointerId;
    swingBtn.setPointerCapture(e.pointerId);
    router.down(`swing`, { source: `pointer${e.pointerId}`, noStart: true });
  });
  const swingUp = (e: PointerEvent) => {
    if (e.pointerId !== swingPointer) return;
    e.preventDefault();
    swingPointer = null;
    router.up(`swing`, `pointer${e.pointerId}`);
  };
  for (const type of [`pointerup`, `pointercancel`, `lostpointercapture`] as const) swingBtn.addEventListener(type, swingUp);
  hud.on(`club-prev`, () => router.tap(`clubUp`, { source: `club-prev` }));
  hud.on(`club-next`, () => router.tap(`clubDown`, { source: `club-next` }));

  // The aim buttons: each finger on one holds its aim (a source of its own) until that finger
  // lifts or is cancelled, so lifting another finger never clears an aim still held.
  for (const [id, action] of [
    [`aim-left`, `aimLeft`],
    [`aim-right`, `aimRight`],
  ] as const) {
    const btn = document.getElementById(id)!,
      fingers = new Set<number>();
    btn.addEventListener(`pointerdown`, e => {
      e.preventDefault();
      e.stopPropagation();
      fingers.add(e.pointerId);
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // a synthetic pointer cannot be captured; its up still reaches the button
      }
      router.down(action, { source: `pointer${e.pointerId}` });
    });
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return;
      router.up(action, `pointer${e.pointerId}`);
    };
    for (const type of [`pointerup`, `pointercancel`, `lostpointercapture`] as const) btn.addEventListener(type, up);
  }
  // a window losing focus mid-hold (a call, a notification) lets go of everything
  window.addEventListener(`blur`, () => {
    router.releaseAll();
    pad.releaseAll();
  });
  document.getElementById(`play`)!.addEventListener(`click`, act.start);
  for (const d of [`casual`, `real`, `arcade`] as const) document.getElementById(`diff-${d}`)?.addEventListener(`click`, () => act.setDifficulty(d));
  document.getElementById(`replay`)!.addEventListener(`click`, act.start);
  document.getElementById(`sc-watch`)!.addEventListener(`click`, act.replay);

  // a gesture lets the sound start (a touch's pointerdown is not one; its pointerup is)
  window.addEventListener(`pointerup`, () => act.gesture());
  window.addEventListener(`keydown`, e => {
    act.gesture();
    // a settings panel is open (it takes its own keys), or a key typed into a field
    if (openPanel() || (e.target as HTMLElement | null)?.closest?.(`input, select, textarea`)) return;
    // on a focused difficulty button Enter and Space choose it (the button's own click)
    // (and on the title's Controls button, Enter opens the panel rather than teeing off)
    const t = e.target as HTMLElement | null;
    const onChooser = !!t?.classList?.contains(`seg`) || t?.id === `title-controls`;
    let prevent = false;
    for (const a of bindings.actionsFor(`key`, e.code)) prevent = router.down(a, { repeat: e.repeat, onChooser, source: e.code }) || prevent;
    if (prevent) e.preventDefault();
  });
  // a difficulty or run button chosen by pointer lets go of the focus, so Enter after it tees
  // off as the title says (chosen by keyboard, detail 0, it keeps the focus to move on)
  document.addEventListener(`click`, e => {
    const t = e.target as HTMLElement | null,
      seg = t?.closest?.(`.seg`) as HTMLElement | null;
    if (seg && e.detail > 0) seg.blur();
  });
  // the sound button; it lets go of the focus so Space after it swings, not clicks it again
  document.getElementById(`mute`)?.addEventListener(`click`, e => {
    router.tap(`mute`, { source: `mute-btn` });
    (e.currentTarget as HTMLElement).blur();
  });
  // the putting view button, likewise
  document.getElementById(`view-btn`)?.addEventListener(`click`, e => {
    router.tap(`toggleView`, { source: `view-btn` });
    (e.currentTarget as HTMLElement).blur();
  });
  window.addEventListener(`keyup`, e => {
    for (const a of bindings.actionsFor(`key`, e.code)) router.up(a, e.code);
  });

  // On the view: one pointer at a time drags to aim, or holds still flow.holdDelayMs (game
  // time, counted in poll) to swing; other fingers are ignored until it lifts. Elsewhere (not
  // aiming) a tap presses: skips the flyover, the walk or the replay, or taps accuracy.
  let drag: { id: number; x: number; moved: boolean; wait: number; powering?: boolean } | null = null;
  canvas.addEventListener(`pointerdown`, e => {
    if (drag) return;
    if (act.canDragAim()) {
      drag = { id: e.pointerId, x: e.clientX, moved: false, wait: FLOW.holdDelayMs / 1000 };
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // a synthetic pointer cannot be captured
      }
    } else router.tap(`swing`, { source: `${VIEW}-tap`, noStart: true });
  });
  canvas.addEventListener(`pointermove`, e => {
    if (!drag || drag.id !== e.pointerId || drag.powering) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > FLOW.dragThresholdPx) drag.moved = true;
    if (drag.moved) {
      act.aimBy(dx * FLOW.dragAimRate);
      drag.x = e.clientX;
    }
  });
  const end = (e: PointerEvent) => {
    if (drag && drag.id === e.pointerId) {
      if (drag.powering) router.up(`swing`, VIEW);
      drag = null;
    }
  };
  for (const type of [`pointerup`, `pointercancel`, `lostpointercapture`] as const) canvas.addEventListener(type, end);
  return input;
}
