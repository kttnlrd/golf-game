// Input: Space or the Swing button (hold, release, tap), the arrows (aim, club), the on-screen
// aim and club buttons, and on the 3D view a drag to aim or a hold to swing. Pointer Events,
// so mouse, touch and pen share one path.
import { CONFIG } from '../config';
import type { Hud } from '../ui/hud';

const FLOW = CONFIG.flow;

export interface InputActions {
  /** Space, the button or the view went down. */
  press(): void;
  /** ...and came up. */
  release(): void;
  changeClub(step: number): void;
  start(): void;
  /** Whether a drag on the view may aim (at address, meter idle). */
  canDragAim(): boolean;
  /** Turns the aim by radians (drag). */
  aimBy(radians: number): void;
}

export interface Input {
  /** Keys held, by event.code. */
  keys: Record<string, boolean>;
  /** The on-screen aim button held: -1, 0 or 1. */
  aimHold: number;
}

export function bindInput(canvas: HTMLCanvasElement, hud: Hud, act: InputActions): Input {
  const input: Input = { keys: {}, aimHold: 0 };

  const swingBtn = document.getElementById(`swing-btn`)!;
  swingBtn.addEventListener(`pointerdown`, e => {
    e.preventDefault();
    swingBtn.setPointerCapture(e.pointerId);
    act.press();
  });
  for (const type of [`pointerup`, `pointercancel`])
    swingBtn.addEventListener(type, e => {
      e.preventDefault();
      act.release();
    });
  hud.on(`club-prev`, () => act.changeClub(-1));
  hud.on(`club-next`, () => act.changeClub(1));

  const holdAim = (dir: number) => () => {
    input.aimHold = dir;
    const up = () => {
      input.aimHold = 0;
      window.removeEventListener(`pointerup`, up);
    };
    window.addEventListener(`pointerup`, up);
  };
  hud.on(`aim-left`, holdAim(-1));
  hud.on(`aim-right`, holdAim(1));
  document.getElementById(`play`)!.addEventListener(`click`, act.start);
  document.getElementById(`replay`)!.addEventListener(`click`, act.start);

  window.addEventListener(`keydown`, e => {
    if (e.code === `Space`) {
      e.preventDefault();
      if (!e.repeat) act.press();
    }
    if (e.code === `ArrowUp`) act.changeClub(-1);
    if (e.code === `ArrowDown`) act.changeClub(1);
    input.keys[e.code] = true;
  });
  window.addEventListener(`keyup`, e => {
    input.keys[e.code] = false;
    if (e.code === `Space`) act.release();
  });

  // on the view: a drag aims; a still hold of 180 ms starts the swing; elsewhere a tap presses
  let drag: { x: number; moved: boolean; timer: ReturnType<typeof setTimeout>; powering?: boolean } | null = null;
  canvas.addEventListener(`pointerdown`, e => {
    if (act.canDragAim()) {
      drag = {
        x: e.clientX,
        moved: false,
        timer: setTimeout(() => {
          if (drag && !drag.moved) {
            drag.powering = true;
            act.press();
          }
        }, FLOW.holdDelayMs),
      };
      canvas.setPointerCapture(e.pointerId);
    } else act.press();
  });
  canvas.addEventListener(`pointermove`, e => {
    if (!drag || drag.powering) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > FLOW.dragThresholdPx) drag.moved = true;
    if (drag.moved) {
      act.aimBy(dx * FLOW.dragAimRate);
      drag.x = e.clientX;
    }
  });
  const end = () => {
    if (drag) {
      clearTimeout(drag.timer);
      if (drag.powering) act.release();
      drag = null;
    }
  };
  canvas.addEventListener(`pointerup`, end);
  canvas.addEventListener(`pointercancel`, end);
  return input;
}
