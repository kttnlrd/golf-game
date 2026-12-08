// The player's input (player/input.ts) turned into the session's actions, with the two
// choices kept on this device: the difficulty (localStorage, default Casual) and the sound
// (audio/sound.ts keeps its own).
import type { Sound } from '../audio/sound';
import { CONFIG } from '../config';
import { parseDifficulty, type Difficulty } from '../game/difficulty';
import type { Session } from '../game/session';
import { bindInput, type Input } from '../player/input';
import type { Hud } from '../ui/hud';
import type { World } from '../view/world';

/** The difficulty kept from the last visit (default Casual). */
export function storedDifficulty(): Difficulty {
  try {
    return parseDifficulty(localStorage.getItem(CONFIG.difficulty.storageKey));
  } catch {
    return parseDifficulty(null); // storage refused (a private window, a file page in some browsers)
  }
}

function storeDifficulty(d: Difficulty): void {
  try {
    localStorage.setItem(CONFIG.difficulty.storageKey, d);
  } catch {
    // not kept; the choice still holds for this visit
  }
}

/** The aim keys and buttons held: -1 (left) to 1 (right). */
export const aimTurn = (input: Input): number => (input.keys.ArrowLeft ? -1 : 0) + +!!input.keys.ArrowRight + input.aimHold;

export function bindControls(canvas: HTMLCanvasElement, hud: Hud, session: Session, sound: Sound, world: World): Input {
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
  });
  hud.setMuted(sound.muted);
  return input;
}
