// Input: Space or the Swing button (hold, release, tap), the arrows (aim, club), V or the view
// button (putting camera), Enter or
// Space for Tee off, Next hole and Play again (and to skip the walk to the ball and the replay), the on-screen aim and club buttons, and on the 3D view a
// drag to aim or a hold to swing. Pointer Events, so mouse, touch and pen share one path;
// each pointer is tracked by its id, and a cancelled pointer lets go like a lifted one.
import { CONFIG } from '../config';
import type { Hud } from '../ui/hud';
import type { Difficulty } from '../game/difficulty';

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
}

export interface Input {
  /** Keys held, by event.code. */
  keys: Record<string, boolean>;
  /** The on-screen aim button held: -1, 0 or 1. */
  aimHold: number;
}

export function bindInput(canvas: HTMLCanvasElement, hud: Hud, act: InputActions): Input {
  const input: Input = { keys: {}, aimHold: 0 };

  // The Swing button: held by one pointer at a time; it lets go when that pointer lifts, is
  // cancelled (a system gesture) or loses its capture.
  const swingBtn = document.getElementById(`swing-btn`)!;
  let swingPointer: number | null = null;
  swingBtn.addEventListener(`pointerdown`, e => {
    e.preventDefault();
    if (swingPointer !== null) return;
    swingPointer = e.pointerId;
    swingBtn.setPointerCapture(e.pointerId);
    act.press();
  });
  const swingUp = (e: PointerEvent) => {
    if (e.pointerId !== swingPointer) return;
    e.preventDefault();
    swingPointer = null;
    act.release();
  };
  for (const type of [`pointerup`, `pointercancel`, `lostpointercapture`] as const) swingBtn.addEventListener(type, swingUp);
  hud.on(`club-prev`, () => act.changeClub(-1));
  hud.on(`club-next`, () => act.changeClub(1));

  // The aim buttons: each finger on one counts until that finger lifts or is cancelled, so
  // lifting another finger never clears an aim still held.
  const aimFingers = new Map<number, number>();
  const aimNow = () => {
    let sum = 0;
    for (const d of aimFingers.values()) sum += d;
    input.aimHold = Math.max(-1, Math.min(1, sum));
  };
  for (const [id, dir] of [
    [`aim-left`, -1],
    [`aim-right`, 1],
  ] as const) {
    const btn = document.getElementById(id)!;
    btn.addEventListener(`pointerdown`, e => {
      e.preventDefault();
      e.stopPropagation();
      aimFingers.set(e.pointerId, dir);
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // a synthetic pointer cannot be captured; its up still reaches the button
      }
      aimNow();
    });
    const up = (e: PointerEvent) => {
      if (aimFingers.get(e.pointerId) !== dir) return;
      aimFingers.delete(e.pointerId);
      aimNow();
    };
    for (const type of [`pointerup`, `pointercancel`, `lostpointercapture`] as const) btn.addEventListener(type, up);
  }
  // a window losing focus mid-hold (a call, a notification) lets go of everything
  window.addEventListener(`blur`, () => {
    aimFingers.clear();
    aimNow();
    for (const k of Object.keys(input.keys)) input.keys[k] = false;
  });
  document.getElementById(`play`)!.addEventListener(`click`, act.start);
  for (const d of [`casual`, `real`] as const) document.getElementById(`diff-${d}`)!.addEventListener(`click`, () => act.setDifficulty(d));
  document.getElementById(`replay`)!.addEventListener(`click`, act.start);
  document.getElementById(`sc-watch`)!.addEventListener(`click`, act.replay);

  // a gesture lets the sound start (a touch's pointerdown is not one; its pointerup is)
  window.addEventListener(`pointerup`, () => act.gesture());
  window.addEventListener(`keydown`, e => {
    act.gesture();
    if (e.code === `KeyM` && !e.repeat) act.toggleMute();
    if (e.code === `KeyV` && !e.repeat) act.toggleView();
    // Enter or Space on the title or the scorecard: Tee off / Play again
    // (on a focused difficulty button Enter and Space choose it: the button's own click)
    const onChooser = (e.target as HTMLElement | null)?.classList?.contains(`seg`);
    if ((e.code === `Enter` || e.code === `NumpadEnter` || e.code === `Space`) && act.canStart() && !onChooser) {
      e.preventDefault();
      if (!e.repeat) act.start();
      return;
    }
    if ((e.code === `Enter` || e.code === `NumpadEnter`) && !e.repeat && !onChooser) act.skip();
    if (e.code === `Space`) {
      e.preventDefault();
      if (!e.repeat) act.press();
    }
    // one club a press: a held key's repeats do not run through the bag
    if (e.code === `ArrowUp` && !e.repeat) act.changeClub(-1);
    if (e.code === `ArrowDown` && !e.repeat) act.changeClub(1);
    input.keys[e.code] = true;
  });
  // the sound button; it lets go of the focus so Space after it swings, not clicks it again
  document.getElementById(`mute`)?.addEventListener(`click`, e => {
    act.toggleMute();
    (e.currentTarget as HTMLElement).blur();
  });
  // the putting view button, likewise
  document.getElementById(`view-btn`)?.addEventListener(`click`, e => {
    act.toggleView();
    (e.currentTarget as HTMLElement).blur();
  });
  window.addEventListener(`keyup`, e => {
    input.keys[e.code] = false;
    if (e.code === `Space`) act.release();
  });

  // On the view: one pointer at a time drags to aim, or holds still 180 ms to swing; other
  // fingers are ignored until it lifts. Elsewhere (not aiming) a tap presses.
  let drag: { id: number; x: number; moved: boolean; timer: ReturnType<typeof setTimeout>; powering?: boolean } | null = null;
  canvas.addEventListener(`pointerdown`, e => {
    if (drag) return;
    if (act.canDragAim()) {
      drag = {
        id: e.pointerId,
        x: e.clientX,
        moved: false,
        timer: setTimeout(() => {
          if (drag && !drag.moved) {
            drag.powering = true;
            act.press();
          }
        }, FLOW.holdDelayMs),
      };
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // a synthetic pointer cannot be captured
      }
    } else act.press();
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
      clearTimeout(drag.timer);
      if (drag.powering) act.release();
      drag = null;
    }
  };
  for (const type of [`pointerup`, `pointercancel`, `lostpointercapture`] as const) canvas.addEventListener(type, end);
  return input;
}
