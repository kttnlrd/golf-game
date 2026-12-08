// WebGL context loss: a GPU reset, a driver update, a backgrounded phone or too many tabs can
// take the context away. On `webglcontextlost` the default is prevented (so the browser will
// offer it back), the game pauses and a card says "Restoring graphics…". On
// `webglcontextrestored` three.js has already rebuilt its own state (it listens first, as the
// renderer is made first): its textures, buffers and instanced attributes upload again from
// their CPU copies and every program compiles again. What only existed on the GPU, the tree
// billboards' render targets, is drawn again by `restore`, then the shaders are compiled and
// play resumes exactly where it was (time was paused, so nothing moved). The shadow map and
// the baked surface mask need nothing: the shadow is drawn each frame and the bake is a
// DataTexture whose pixels are kept on the CPU.
//
// If the context does not come back within robust.restoreTimeoutS, the card offers "Restart
// hole", which reloads the page into the saved round (scores kept): a fresh page gets a fresh
// context.
import '../ui/robust.css';

export type ContextState = 'ok' | 'lost' | 'failed';

export interface ContextLossOptions {
  /** The canvas (its webglcontextlost / webglcontextrestored events). */
  canvas: EventTarget;
  /** Freeze (true) or resume (false) the game's time and input. */
  pause(on: boolean): void;
  /** Rebuild what only lived on the GPU; throw if that fails. */
  restore(): void;
  /** The card: restoring, failed (offer Restart hole), or hidden. */
  show(state: ContextState): void;
  timeoutMs: number;
  setTimer?: (f: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
  /** Reported once per failure (the error screen's log). */
  log?(message: string): void;
}

/** Watches a canvas for context loss and drives pause, restore and the card. */
export class ContextLossGuard {
  state: ContextState = `ok`;
  /** How many times the context was lost and came back. */
  restored = 0;
  private timer: unknown = null;
  private readonly setTimer: (f: () => void, ms: number) => unknown;
  private readonly clearTimer: (t: unknown) => void;

  constructor(private o: ContextLossOptions) {
    this.setTimer = o.setTimer ?? ((f, ms) => setTimeout(f, ms));
    this.clearTimer = o.clearTimer ?? (t => clearTimeout(t as ReturnType<typeof setTimeout>));
    o.canvas.addEventListener(`webglcontextlost`, this.onLost);
    o.canvas.addEventListener(`webglcontextrestored`, this.onRestored);
  }

  dispose(): void {
    this.o.canvas.removeEventListener(`webglcontextlost`, this.onLost);
    this.o.canvas.removeEventListener(`webglcontextrestored`, this.onRestored);
    if (this.timer !== null) this.clearTimer(this.timer);
  }

  private onLost = (e: Event): void => {
    // without this the browser never gives the context back
    e.preventDefault();
    if (this.state !== `ok`) return;
    this.state = `lost`;
    this.o.pause(true);
    this.o.show(`lost`);
    this.timer = this.setTimer(() => this.fail(`WebGL context not restored within ${Math.round(this.o.timeoutMs / 1000)} s`), this.o.timeoutMs);
  };

  private onRestored = (): void => {
    if (this.state === `ok`) return;
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    try {
      this.o.restore();
    } catch (err) {
      this.fail(`WebGL restore failed: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    this.state = `ok`;
    this.restored++;
    this.o.show(`ok`);
    this.o.pause(false);
  };

  private fail(message: string): void {
    this.timer = null;
    if (this.state === `failed`) return;
    this.state = `failed`;
    this.o.log?.(message);
    this.o.show(`failed`);
  }
}

/** The card over the game while graphics are lost: "Restoring graphics…", or, if that fails,
 * an explanation and Restart hole. */
export function createRestoreCard(onRestartHole: () => void): (state: ContextState) => void {
  const el = document.createElement(`div`);
  el.id = `gfx-restore`;
  el.className = `overlay hidden`;
  el.setAttribute(`role`, `status`);
  el.setAttribute(`aria-live`, `polite`);
  el.innerHTML = `
    <div class="paper sheet">
      <div class="cap">Graphics</div>
      <h2 id="gfx-title">Restoring graphics…</h2>
      <p id="gfx-text">The game is paused. It carries on where you were as soon as the graphics are back.</p>
      <div class="buttons"><button id="gfx-restart" class="primary hidden" type="button">Restart hole</button></div>
    </div>`;
  document.body.appendChild(el);
  const title = el.querySelector(`#gfx-title`)!,
    text = el.querySelector(`#gfx-text`)!,
    restart = el.querySelector(`#gfx-restart`)!;
  restart.addEventListener(`click`, onRestartHole);
  return state => {
    el.classList.toggle(`hidden`, state === `ok`);
    const failed = state === `failed`;
    title.textContent = failed ? `Graphics could not be restored` : `Restoring graphics…`;
    text.textContent = failed ? `Restart the hole to carry on. Your scores so far are kept.` : `The game is paused. It carries on where you were as soon as the graphics are back.`;
    restart.classList.toggle(`hidden`, !failed);
  };
}

/** While paused: keys and the window's pointer go nowhere (the card covers the canvas). */
export function blockInput(isBlocked: () => boolean): void {
  for (const type of [`keydown`, `keyup`, `pointerdown`, `pointerup`]) {
    addEventListener(
      type,
      e => {
        const t = e.target as HTMLElement | null;
        // the cards' own buttons still work
        if (isBlocked() && !t?.closest?.(`#gfx-restore, #error-screen`)) e.stopImmediatePropagation();
      },
      { capture: true },
    );
  }
}
