// The player's input (player/input.ts: keys, pads, the on-screen buttons and the view, all
// through the action layer in input/) turned into the session's actions, with the choices kept
// on this device: the difficulty (localStorage; a first visit opens on Arcade), the sound (audio/: the mixer
// keeps its own) and the bindings (input/hub.ts). The settings panels (sound, controls) are
// mounted here too.
import { mountSoundPanel } from '../audio/soundPanel';
import type { Sound } from '../audio/sound';
import { CONFIG } from '../config';
import { firstDifficulty, type Difficulty } from '../game/difficulty';
import type { Session } from '../game/session';
import { addTitleControlsButton, mountControlsPanel } from '../input/controlsPanel';
import { bindInput, type Input } from '../player/input';
import type { Hud } from '../ui/hud';
import type { HudView } from '../view/hud';
import type { World } from '../view/world';

/** An automated browser (a test): first visits keep the original default (Casual) and the
 * first-run tip stays away, unless the page asks for a first visit (?firstrun=1). */
export function automated(): boolean {
  try {
    return !!navigator.webdriver && new URLSearchParams(location.search).get(`firstrun`) !== `1`;
  } catch {
    return false;
  }
}

/** The difficulty kept from the last visit; a first visit opens on Arcade
 * (difficulty.firstVisit). */
export function storedDifficulty(): Difficulty {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(CONFIG.difficulty.storageKey);
  } catch {
    // storage refused (a private window, a file page in some browsers): a first visit
  }
  return firstDifficulty(stored, automated());
}

function storeDifficulty(d: Difficulty): void {
  try {
    localStorage.setItem(CONFIG.difficulty.storageKey, d);
  } catch {
    // not kept; the choice still holds for this visit
  }
}

/** The aim held: -1 (left) to 1 (right), from whichever key, pad or button holds it. */
export const aimTurn = (input: Input): number => input.aimHold;

export function bindControls(canvas: HTMLCanvasElement, hud: Hud, hudView: HudView, session: Session, sound: Sound, world: World): Input {
  const input = bindInput(canvas, hud, {
    press: () => session.pressSwing(),
    release: () => session.releaseSwing(),
    changeClub: step => session.changeClub(step),
    start: () => {
      session.start();
      if (session.startWanted && !session.ready) world.showWaiting();
    },
    canStart: () => session.canStart(),
    canDragAim: () => session.canDragAim(),
    aimBy: r => session.aimBy(r),
    toggleView: () => session.toggleView(),
    setDifficulty: d => {
      session.setDifficulty(d);
      hud.setDifficulty(d);
      storeDifficulty(d);
    },
    toggleMute: () => {
      sound.start();
      sound.setMuted(!sound.muted);
      hud.setMuted(sound.muted);
    },
    gesture: () => sound.start(),
    skip: () => session.skip(),
    replay: () => session.watchReplay(),
    unplayable: () => hudView.unplayable.toggle(),
    ball: () => session.cycleBall(),
    toBall: () => session.toBall(),
    inventory: () => window.dispatchEvent(new Event(`golf:inventory`)),
    menu: (a, once) => session.menuOpen && (once ? session.menuAction(a) : true),
  });
  hud.setMuted(sound.muted);
  // the settings panels: sound (mixer volumes; hold or double-click the sound button) and
  // controls (rebinding; from the sound panel or the title card)
  const controlsPanel = mountControlsPanel({ click: () => sound.click() });
  mountSoundPanel(sound, { onMute: m => hud.setMuted(m), openControls: () => controlsPanel.open() });
  addTitleControlsButton(() => controlsPanel.open());
  return input;
}
