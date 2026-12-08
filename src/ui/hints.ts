// The keyboard hints along the top of the view and on the title card, by what the player can
// do now. A Casual putt is one press (hold, release), so it has no accuracy tap; the putting
// view (V) is offered only on the green. Touch screens never see these (styles.css hides
// them under pointer: coarse); they use the on-screen buttons.
import type { FlowState } from '../game/flow';

export type HintState = 'flyover' | 'walk' | 'address' | 'other';

/** The hint line's context for a flow state: at the ball (aiming or swinging), the flyover,
 * the walk, or nothing to press. */
export function hintState(flow: FlowState): HintState {
  if (flow === `address` || flow === `swing`) return `address`;
  return flow === `flyover` || flow === `walk` ? flow : `other`;
}

const SEP = `  ·  `;

export function keyHints(state: HintState, putting: boolean, oneStep: boolean): string {
  if (state === `flyover`) return [`Space to skip the flyover`, `M sound`].join(SEP);
  if (state === `walk`) return [`Space or Enter to skip the walk`, `M sound`].join(SEP);
  if (state !== `address`) return ``;
  const swing = !putting
    ? `Hold Space to power, release, tap Space for accuracy`
    : oneStep
      ? `Hold Space and release to putt`
      : `Hold Space for strength, release, tap Space for accuracy`;
  return [swing, `← → or drag to aim`, `↑ ↓ club`, ...(putting ? [`V putt view`] : []), `M sound`].join(SEP);
}

/** The title card's line: the putts' part follows the chosen difficulty. */
export function titleHints(casual: boolean): string {
  return [
    `Enter tee off`,
    `hold Space power, release, tap Space accuracy`,
    casual ? `putts: hold and release` : `putts: tap for accuracy too`,
    `← → aim`,
    `↑ ↓ club`,
    `V putt view`,
    `M sound`,
  ].join(` · `);
}
