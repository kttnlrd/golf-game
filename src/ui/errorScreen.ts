// The error screen: any uncaught error (window `error`), unhandled promise rejection, or a
// throw inside a frame callback stops the game behind a calm card, "Something went wrong",
// with Restart hole (reloads into the saved round: the hole from its tee, scores kept) and Copy
// details (message, stack, user agent, the game's state, and the build id when __BUILD__ is
// defined at build time). The first error is logged once to the console; later ones are
// counted, not logged or shown again, so an error in every frame cannot loop.
//
// The frame guard wraps requestAnimationFrame's callbacks in a try/catch, so a throw in the
// game loop is caught there (and the loop, which schedules itself at the end of a frame, stops
// rather than half-running every frame). The new loop can call guardStep() directly.
//
// Fault injection, for checks: ?fault=frame throws inside a frame callback once the game has
// been at address for robust.faultAfterFrames frames; ?fault=error throws from a timer;
// ?fault=promise rejects a promise. Each fires once per tab (sessionStorage), so Restart hole
// does not fault again.
import './robust.css';

declare const __BUILD__: string | undefined;

export interface ErrorDetails {
  message: string;
  stack?: string;
  source: string;
  userAgent: string;
  build?: string;
  state?: string;
  time: string;
  /** Errors after the first (not shown again). */
  more: number;
}

/** Errors that are not the game's: a ResizeObserver notice, an opaque cross-origin "Script
 * error." with nothing to go on (browser extensions). */
export function isBenign(message: string, error: unknown): boolean {
  if (/ResizeObserver loop/i.test(message)) return true;
  return message === `Script error.` && !error;
}

export function errorMessage(err: unknown): { message: string; stack?: string } {
  if (err instanceof Error) return { message: `${err.name}: ${err.message}`, stack: err.stack };
  if (typeof err === `string`) return { message: err };
  try {
    return { message: JSON.stringify(err) ?? String(err) };
  } catch {
    return { message: String(err) };
  }
}

/** The text Copy details puts on the clipboard. */
export function formatDetails(d: ErrorDetails): string {
  return [
    `Golf: something went wrong`,
    `Message: ${d.message}`,
    `Where: ${d.source}`,
    d.state ? `State: ${d.state}` : null,
    `Build: ${d.build ?? `(none)`}`,
    `Time: ${d.time}`,
    `User agent: ${d.userAgent}`,
    d.more ? `Later errors (not shown): ${d.more}` : null,
    d.stack ? `Stack:\n${d.stack}` : null,
  ]
    .filter(Boolean)
    .join(`\n`);
}

/** Keeps the first error; counts the rest. */
export class ErrorLatch {
  first: ErrorDetails | null = null;
  /** True the first time (show and log), false after. */
  take(err: unknown, source: string, extra: { userAgent?: string; build?: string; state?: string; now?: Date } = {}): boolean {
    if (this.first) {
      this.first.more++;
      return false;
    }
    const m = errorMessage(err);
    this.first = {
      ...m,
      source,
      userAgent: extra.userAgent ?? (typeof navigator === `undefined` ? `` : navigator.userAgent),
      build: extra.build,
      state: extra.state,
      time: (extra.now ?? new Date()).toISOString(),
      more: 0,
    };
    return true;
  }
}

export type Fault = 'frame' | 'error' | 'promise';
export function parseFault(search: string): Fault | null {
  const f = new URLSearchParams(search).get(`fault`);
  return f === `frame` || f === `error` || f === `promise` ? f : null;
}

export interface ErrorScreenOptions {
  /** Restart the hole: the saved round, the hole from its tee (in place, else a reload). */
  onRestartHole(): void;
  /** The game's state for the details (never throws: wrapped). */
  state?(): string;
  /** Pause the game while the card shows (it is stopped anyway if the loop threw). */
  pause?(): void;
}

export interface ErrorScreen {
  /** Reports an error: the card the first time. */
  report(err: unknown, source: string): void;
  /** Hides the card and forgets the error (the hole was restarted in place): a later error
   * shows the card again. */
  dismiss(): void;
  /** Runs one step, reporting a throw instead of passing it on. */
  guardStep<T>(fn: () => T, source?: string): T | undefined;
  readonly latch: ErrorLatch;
}

/** Installs the global handlers, the frame guard and the card. */
export function installErrorScreen(o: ErrorScreenOptions): ErrorScreen {
  const latch = new ErrorLatch(),
    build = typeof __BUILD__ === `undefined` ? undefined : String(__BUILD__);
  let card: { show(d: ErrorDetails): void; hide(): void } | null = null;

  function report(err: unknown, source: string): void {
    let state: string | undefined;
    try {
      state = o.state?.();
    } catch {
      state = `(unreadable)`;
    }
    if (!latch.take(err, source, { build, state })) return;
    // logged once; never again for this page
    console.error(`[golf] ${source}:`, err);
    try {
      o.pause?.();
    } catch {
      // the game is broken: the card shows regardless
    }
    card ??= createCard(o.onRestartHole);
    card.show(latch.first!);
  }

  addEventListener(`error`, e => {
    if (isBenign(e.message, e.error)) return;
    // a failed resource (an <img> with no src) has no message: not a script error
    if (!e.message && !e.error) return;
    e.preventDefault(); // already logged by report()
    report(e.error ?? e.message, `window error`);
  });
  addEventListener(`unhandledrejection`, e => {
    e.preventDefault();
    report(e.reason, `unhandled promise rejection`);
  });

  const guardStep = <T>(fn: () => T, source = `frame`): T | undefined => {
    try {
      return fn();
    } catch (err) {
      report(err, source);
      return undefined;
    }
  };

  // every frame callback guarded: the game loop's throw stops here, reported once
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = cb => raf(t => guardStep(() => cb(t), `frame`));

  const dismiss = () => {
    card?.hide();
    latch.first = null;
  };
  return { report, dismiss, guardStep, latch };
}

/** Injects the fault ?fault= asks for, once per tab. `ready` says when a frame fault may fire. */
export function injectFault(fault: Fault, ready: () => boolean, afterFrames: number): void {
  const key = `golf.faultFired`;
  try {
    if (sessionStorage.getItem(key)) return;
  } catch {
    // no sessionStorage: fires every load
  }
  const fired = () => {
    try {
      sessionStorage.setItem(key, `1`);
    } catch {
      // not kept
    }
  };
  if (fault === `error`)
    setTimeout(() => {
      fired();
      throw new Error(`Injected fault (?fault=error)`);
    }, 500);
  if (fault === `promise`)
    setTimeout(() => {
      fired();
      void Promise.reject(new Error(`Injected fault (?fault=promise)`));
    }, 500);
  if (fault === `frame`) {
    let n = 0;
    const tick = () => {
      if (ready() && ++n >= afterFrames) {
        fired();
        throw new Error(`Injected fault (?fault=frame)`);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

function createCard(onRestartHole: () => void): { show(d: ErrorDetails): void; hide(): void } {
  const el = document.createElement(`div`);
  el.id = `error-screen`;
  el.className = `overlay`;
  el.setAttribute(`role`, `alertdialog`);
  el.setAttribute(`aria-labelledby`, `error-title`);
  el.innerHTML = `
    <div class="paper sheet">
      <div class="cap">Sorry</div>
      <h2 id="error-title">Something went wrong</h2>
      <p>The game stopped. Restart the hole to carry on; your scores so far are kept.</p>
      <div class="buttons">
        <button id="error-restart" class="primary" type="button">Restart hole</button>
        <button id="error-copy" class="secondary" type="button">Copy details</button>
      </div>
      <textarea id="error-details" readonly aria-label="Error details"></textarea>
    </div>`;
  document.body.appendChild(el);
  const details = el.querySelector(`#error-details`) as HTMLTextAreaElement,
    copy = el.querySelector(`#error-copy`) as HTMLButtonElement;
  // keys on the card are the card's (input.ts would take Enter as Tee off)
  el.addEventListener(`keydown`, e => e.stopPropagation());
  el.querySelector(`#error-restart`)!.addEventListener(`click`, () => onRestartHole());
  copy.addEventListener(`click`, async () => {
    const text = details.value;
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      // no clipboard permission (a file page): select the text and use the old command
      details.focus();
      details.select();
      try {
        ok = document.execCommand(`copy`);
      } catch {
        ok = false;
      }
    }
    copy.textContent = ok ? `Copied` : `Select and copy below`;
  });
  return {
    show(d) {
      details.value = formatDetails(d);
      el.classList.remove(`hidden`);
      (el.querySelector(`#error-restart`) as HTMLElement).focus();
    },
    hide() {
      el.classList.add(`hidden`);
      (document.activeElement as HTMLElement | null)?.blur?.();
    },
  };
}
