// The swing panel's words by state: which step is lit, the button's label and the prompt.
// The flow state comes first: walking to the ball, the button skips the walk, so the panel
// says so (it used to read "Hold to build power"); over the flyover the same (the meter is
// not running yet, so no power reads and nothing says hold). At the ball, the meter's own state.
// No browser in here.
import type { FlowState } from '../game/flow';
import type { MeterState } from '../game/meter';

export interface SwingText {
  /** The lit step: 0 power, 1 accuracy, 2 done; -1 none. */
  step: number;
  /** The swing button's label. */
  label: string;
  prompt: string;
  /** The prompt's class (the strike's feel colours it). */
  cls: string;
}

export interface SwingTextInput {
  flow: FlowState;
  meter: MeterState;
  /** The meter's power (over 1 is an overswing). */
  power: number;
  putting: boolean;
  /** A putt's meter (its pin mark); null for a full swing. */
  putt: boolean;
  /** The strike's word once the meter is done. */
  feel: { word: string; cls: string } | null;
  /** Arcade's free walk: the golfer is within reach of the ball. */
  nearBall?: boolean;
}

/** The panel's step, label and prompt for this state. */
export function swingText({ flow, meter, power, putting, putt, feel, nearBall }: SwingTextInput): SwingText {
  if (flow === `walk`) return { step: -1, label: `Skip`, prompt: `Walking to the ball`, cls: `` };
  // Arcade's free walk: at the ball the button addresses it, else it walks there
  if (flow === `roam`) return nearBall ? { step: -1, label: `Address`, prompt: `At the ball`, cls: `` } : { step: -1, label: `To ball`, prompt: `Walk to the ball`, cls: `` };
  if (flow === `flyover`) return { step: -1, label: `Skip`, prompt: `Flyover · press to skip`, cls: `` };
  // Arcade: a fight on the walk: the meter is the attack (wind-up, then the hit's timing)
  if (flow === `combat`) {
    if (meter === `idle`) return { step: 0, label: `Attack`, prompt: `Enemy! Hold to wind up`, cls: `` };
    if (meter === `power`) return { step: 0, label: `Release`, prompt: `Release to swing`, cls: `` };
    if (meter === `accuracy`) return { step: 1, label: `Tap`, prompt: `Tap on the green dot to hit`, cls: `` };
    return { step: 2, label: `·`, prompt: feel ? feel.word : ``, cls: feel ? feel.cls : `` };
  }
  if (meter === `idle`) return { step: 0, label: `Hold`, prompt: putting ? `Hold to set putt strength` : `Hold to build power`, cls: `` };
  if (meter === `power`)
    return { step: 0, label: `Release`, prompt: power > 1 ? `Overswing! Release sooner` : putt ? `Release at the hole mark` : `Release on the landing ring`, cls: `` };
  if (meter === `accuracy`) return { step: 1, label: `Tap`, prompt: `Tap as the ring crosses the green dot`, cls: `` };
  return { step: 2, label: `·`, prompt: feel ? feel.word : ``, cls: feel ? feel.cls : `` };
}
