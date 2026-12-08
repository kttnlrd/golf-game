// Arcade's first-run tip: a small card, once ever, when a new player can first act on an Arcade
// hole (at the ball or on the walk, after the flyover). It names the walk, the pickups, the
// enemies and the bag with the player's own bindings (input/hub.ts). Any key, click or tap, its
// button, the bag, starting to walk or the play moving on puts it away, and the save
// (localStorage, difficulty.tipKey) keeps it away. DOM only: it reads the session, never writes
// it or draws a random number, so seeded hook runs are unchanged; an automated browser
// (controls.ts automated()) never sees it.
import { CONFIG } from '../config';
import type { HintLabels } from '../input/bindings';
import { currentHintLabels } from '../input/hub';

/** Whether the tip is due now: Arcade, a run, the player able to act (address or the walk),
 * never seen, and not an automated browser. */
export function tipDue(o: { seen: boolean; automated: boolean; difficulty: string; inRun: boolean; state: string }): boolean {
  return !o.seen && !o.automated && o.difficulty === `arcade` && o.inRun && (o.state === `address` || o.state === `roam`);
}

/** The tip's four lines, with the player's bindings. */
export function tipLines(L: HintLabels): { head: string; text: string }[] {
  return [
    { head: `Walk`, text: L.pad ? `Left stick to walk (push it to run)` : `${L.move} or the arrows to walk, ${L.run} to run, ${L.toBall} to go to the ball` },
    { head: `Pickups`, text: `Walk over a glint for coins, special balls and club repairs` },
    { head: `Enemies`, text: `Plovers, geese and gophers come for you: get close and press ${L.swing} to swing at them` },
    { head: `Your bag`, text: `Press ${L.inventory} to open it: clubs wear out, special balls wait in it` },
  ];
}

const KEY = CONFIG.difficulty.tipKey;

export const tipSeen = (): boolean => {
  try {
    return localStorage.getItem(KEY) === `1`;
  } catch {
    return false;
  }
};

const markSeen = (): void => {
  try {
    localStorage.setItem(KEY, `1`);
  } catch {
    // not kept: it may show again next visit
  }
};

export interface FirstTip {
  /** Shows the tip if it is due (tipDue), else hides it once the play has moved on. */
  update(o: { difficulty: string; inRun: boolean; state: string; walking: boolean }): void;
  readonly shown: boolean;
}

export function createFirstTip(automated: boolean): FirstTip {
  let box: HTMLElement | null = null,
    seen = tipSeen(),
    shownIn = ``;
  const dismiss = (): void => {
    if (!box) return;
    box.remove();
    box = null;
    seen = true;
    markSeen();
    window.removeEventListener(`keydown`, dismiss, true);
    window.removeEventListener(`pointerdown`, dismiss, true);
    window.removeEventListener(`golf:inventory`, dismiss);
  };
  const show = (): void => {
    box = document.createElement(`div`);
    box.id = `first-tip`;
    box.className = `paper`;
    box.setAttribute(`role`, `dialog`);
    box.setAttribute(`aria-label`, `How Arcade plays`);
    const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': `&amp;`, '<': `&lt;`, '>': `&gt;`, '"': `&quot;` })[c]!);
    box.innerHTML =
      `<div class="cap">New in Arcade</div><ul>` +
      tipLines(currentHintLabels())
        .map(l => `<li><b>${esc(l.head)}</b> ${esc(l.text)}</li>`)
        .join(``) +
      `</ul><button id="first-tip-ok" class="secondary" type="button">Got it</button><p class="unit">Any key or tap closes this</p>`;
    document.body.appendChild(box);
    // the key, click or tap that closes it still does what it does (no preventDefault)
    window.addEventListener(`keydown`, dismiss, true);
    window.addEventListener(`pointerdown`, dismiss, true);
    window.addEventListener(`golf:inventory`, dismiss);
  };
  return {
    update(o) {
      if (box) {
        if (o.state !== shownIn || o.walking) dismiss();
        return;
      }
      if (tipDue({ seen, automated, difficulty: o.difficulty, inRun: o.inRun, state: o.state })) {
        shownIn = o.state;
        show();
      }
    },
    get shown() {
      return !!box;
    },
  };
}
