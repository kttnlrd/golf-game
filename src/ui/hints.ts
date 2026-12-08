// The keyboard hints along the top of the view and on the title card, by what the player can
// do now. A Casual putt is one press (hold, release), so it has no accuracy tap; the putting
// view (V) is offered only on the green. Touch screens never see these (styles.css hides
// them under pointer: coarse); they use the on-screen buttons. The keys named are the
// player's bindings; with a gamepad connected, its buttons.
import type { FlowState } from '../game/flow';
import type { HintLabels } from '../input/bindings';
import { currentHintLabels } from '../input/hub';

export type HintState = 'flyover' | 'walk' | 'roam' | 'address' | 'combat' | 'other';

/** The hint line's context for a flow state: at the ball (aiming or swinging), the flyover,
 * the walk, or nothing to press. */
export function hintState(flow: FlowState): HintState {
  if (flow === `address` || flow === `swing`) return `address`;
  return flow === `flyover` || flow === `walk` || flow === `roam` || flow === `combat` ? flow : `other`;
}

const SEP = `  ·  `;

export function keyHints(state: HintState, putting: boolean, oneStep: boolean, L: HintLabels = currentHintLabels()): string {
  const s = L.swing;
  if (state === `flyover`) return [`${s} to skip the flyover`, `${L.mute} sound`].join(SEP);
  if (state === `walk`) return [`${s} or ${L.confirm} to skip the walk`, `${L.mute} sound`].join(SEP);
  // Arcade's free walk: move, run, to the ball, the bag
  if (state === `roam`)
    return [L.pad ? `Left stick to walk (push to run)` : `${L.move} or arrows: walk and turn, ${L.run} to run`, `${s} at the ball`, `${L.toBall} to ball`, `${L.inventory} bag`].join(SEP);
  // Arcade: a fight on the walk; the swing is the attack
  if (state === `combat`) return [`Hold ${s} to wind up, release, tap ${s} to hit`, `${L.mute} sound`].join(SEP);
  if (state !== `address`) return ``;
  const swing = !putting
    ? `Hold ${s} to power, release, tap ${s} for accuracy`
    : oneStep
      ? `Hold ${s} and release to putt`
      : `Hold ${s} for strength, release, tap ${s} for accuracy`;
  const aim = L.pad ? `${L.aim} to aim` : `${L.aim} or drag to aim`;
  return [swing, aim, `${L.club} club`, ...(putting ? [`${L.view} putt view`] : []), `${L.mute} sound`].join(SEP);
}

/** The title card's line: the putts' part follows the chosen difficulty. */
export function titleHints(casual: boolean, L: HintLabels = currentHintLabels()): string {
  return [
    `${L.confirm} tee off`,
    `hold ${L.swing} power, release, tap ${L.swing} accuracy`,
    casual ? `putts: hold and release` : `putts: tap for accuracy too`,
    `${L.aim} aim`,
    `${L.club} club`,
    `${L.view} putt view`,
    `${L.mute} sound`,
  ].join(` · `);
}

/** The replay's skip hint and the scorecard's key line. */
export function skipHints(L: HintLabels = currentHintLabels()): { replay: string; card: string } {
  return { replay: `${L.swing} or ${L.confirm}`, card: `${L.confirm} or ${L.swing}` };
}
