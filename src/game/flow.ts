// The game's flow as an explicit state machine: every state the round passes through, the
// transitions allowed out of each, and enter/update/exit handlers. Views subscribe to the
// changes (on) instead of being told from many places. No browser in here.
//
//   title ──Tee off──▶ flyover ──done/skip──▶ address ⇄ swing ──▶ downswing ──▶ flight ⇄ rolling
//   flight|rolling ──at rest, out of bounds, in the water or in the cup──▶ settle
//   settle ──▶ walk ──▶ address          (the next shot; straight to address when already there)
//   settle ──▶ holed ──▶ replay ──▶ card | finished
//   card ──Next hole──▶ loading ──▶ flyover;  finished ──Play again──▶ loading
//   card | finished ──Replay──▶ replay
//   any state but loading ──a hole jump (window.courseEngine) or Restart hole──▶ loading
//   Arcade (the run branch): card ──▶ draft ──▶ loading | shop (an act's end) ──▶ loading;
//   card | settle (a putter broke, no spare) ──▶ runOver;  finished ──▶ runWon | runOver;
//   runOver | runWon ──New run──▶ loading;  title ──Continue run──▶ draft | shop
//   Arcade (hazards): flyover | address | swing | walk | roam | settle ──a blast knocks the
//   ball at rest──▶ flight (played on with no stroke; from settle the shot simply goes on)
//   Arcade (the walk branch): settle ──▶ roam ──▶ address (the player walks the golfer to the
//   ball himself, instead of the walk)
//   Arcade (enemies): walk | roam ──an enemy in reach──▶ combat ──none left in reach──▶ walk | roam |
//   address;  combat ──a blast knocks the ball──▶ flight;  walk | roam | combat ──a club broke
//   (no putter)──▶ runOver

/** Every state of the round. */
export type FlowState =
  /** The title card; the first hole is built behind it. */
  | 'title'
  /** The camera flies the hole from tee to pin. */
  | 'flyover'
  /** At the ball: aim, club, the meter idle. */
  | 'address'
  /** The meter is running: power, then the accuracy tap. */
  | 'swing'
  /** The club comes down; the ball is struck at the end. */
  | 'downswing'
  /** The ball is in the air (or bouncing). */
  | 'flight'
  /** The ball rolls along the ground. */
  | 'rolling'
  /** The shot is over (at rest, out of bounds, in the water or in the cup); a moment to see it. */
  | 'settle'
  /** In the cup: the result's banner, then the replay. */
  | 'holed'
  /** The golfer walks to the ball. */
  | 'walk'
  /** Arcade: the player walks the golfer to the ball (free roam), picking things up. */
  | 'roam'
  /** The holing shot again, from the side. */
  | 'replay'
  /** The scorecard after a hole, with Next hole. */
  | 'card'
  /** The final card after the last hole, with Play again. */
  | 'finished'
  /** The next hole is built behind the hole card. */
  | 'loading'
  /** Arcade: pick 1 of 3 after a hole's card. */
  | 'draft'
  /** Arcade: the pro shop between acts. */
  | 'shop'
  /** Arcade: the run is over (the bank empty, or no putter). */
  | 'runOver'
  /** Arcade: the run won (hole 9 finished with strokes left). */
  | 'runWon'
  /** Arcade: an enemy is in reach on the walk; the swing is an attack. */
  | 'combat';

export const FLOW_STATES: readonly FlowState[] = [
  'title',
  'flyover',
  'address',
  'swing',
  'downswing',
  'flight',
  'rolling',
  'settle',
  'holed',
  'walk',
  'roam',
  'replay',
  'card',
  'finished',
  'loading',
  'draft',
  'shop',
  'runOver',
  'runWon',
  'combat',
];

/** The transitions the round makes, before the hole jumps are added. */
const ROUND: Readonly<Record<FlowState, readonly FlowState[]>> = {
  title: ['flyover', 'draft', 'shop'],
  flyover: ['address', 'flight'],
  // the meter starts
  address: ['swing', 'flight'],
  // a release with too little power cancels; the meter finishing starts the downswing
  swing: ['address', 'downswing', 'flight'],
  // the strike: a putt rolls from the start
  downswing: ['flight', 'rolling'],
  flight: ['rolling', 'settle'],
  rolling: ['flight', 'settle'],
  // the next shot (walking there unless already there), or the cup
  settle: ['walk', 'roam', 'address', 'holed', 'runOver', 'flight'],
  walk: ['address', 'flight', 'combat', 'runOver'],
  roam: ['address', 'flight', 'combat', 'runOver'],
  // a shot too short to replay goes straight to the card
  holed: ['replay', 'card', 'finished'],
  replay: ['card', 'finished'],
  card: ['replay', 'loading', 'draft', 'runOver'],
  finished: ['replay', 'loading', 'runWon', 'runOver'],
  loading: ['flyover'],
  draft: ['shop', 'loading'],
  shop: ['loading'],
  runOver: ['loading'],
  runWon: ['loading'],
  combat: ['walk', 'roam', 'address', 'flight', 'runOver'],
};

/** The transitions allowed out of each state: the round's, and from any state but loading a
 * jump to loading (window.courseEngine's hole jump, Restart hole: the hole rebuilt in place). */
export const TRANSITIONS: Readonly<Record<FlowState, readonly FlowState[]>> = Object.fromEntries(
  FLOW_STATES.map(s => [s, s === 'loading' || ROUND[s].includes('loading') ? ROUND[s] : [...ROUND[s], 'loading']]),
) as Record<FlowState, readonly FlowState[]>;

/** Whether the flow may go from one state to another. */
export function canGo(from: FlowState, to: FlowState): boolean {
  return TRANSITIONS[from].includes(to);
}

/** What a state does on the way in, each step while in it, and on the way out. */
export interface StateHandlers {
  enter?(from: FlowState): void;
  update?(dt: number): void;
  exit?(to: FlowState): void;
}

/** A change of state, as listeners see it. */
export type FlowListener = (to: FlowState, from: FlowState) => void;

/** Thrown for a transition the table does not allow (in dev and tests). */
export class IllegalTransition extends Error {
  constructor(
    readonly from: FlowState,
    readonly to: FlowState,
  ) {
    super(`illegal flow transition ${from} -> ${to}`);
  }
}

export interface FlowOptions {
  /** Throw on an illegal transition (dev and tests); otherwise report it and make it anyway,
   * so a player's game never stops on one. */
  strict?: boolean;
  /** Where a non-strict illegal transition is reported (default console.error). */
  report?(e: IllegalTransition): void;
}

/** The state machine: one state at a time, changed only by go(). */
export class Flow {
  private current: FlowState;
  private readonly handlers: Partial<Record<FlowState, StateHandlers>> = {};
  private readonly listeners: FlowListener[] = [];
  private readonly strict: boolean;
  private readonly report: (e: IllegalTransition) => void;
  private readonly queue: FlowState[] = [];
  private busy = false;

  constructor(initial: FlowState = 'title', opts: FlowOptions = {}) {
    this.current = initial;
    this.strict = opts.strict ?? true;
    this.report = opts.report ?? (e => console.error(e.message));
  }

  get state(): FlowState {
    return this.current;
  }

  /** Whether the flow is in one of these states. */
  is(...states: FlowState[]): boolean {
    return states.includes(this.current);
  }

  /** Sets a state's enter/update/exit (one set per state; a later call replaces it). */
  handle(state: FlowState, handlers: StateHandlers): this {
    this.handlers[state] = handlers;
    return this;
  }

  /** Listens to every change, after the new state's enter; returns the way to stop. */
  on(listener: FlowListener): () => void {
    this.listeners.push(listener);
    return () => {
      const i = this.listeners.indexOf(listener);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  /** Changes state: the old state's exit, the new one's enter, then the listeners. An illegal
   * transition throws when strict. A go() from inside an exit, enter or listener waits until
   * this change is done, so every listener sees the changes in order. */
  go(to: FlowState): void {
    this.queue.push(to);
    if (this.busy) return;
    this.busy = true;
    try {
      for (let next = this.queue.shift(); next !== undefined; next = this.queue.shift()) this.change(next);
    } finally {
      this.busy = false;
      this.queue.length = 0;
    }
  }

  private change(to: FlowState): void {
    const from = this.current;
    if (!canGo(from, to)) {
      const e = new IllegalTransition(from, to);
      if (this.strict) throw e;
      this.report(e);
    }
    this.handlers[from]?.exit?.(to);
    this.current = to;
    this.handlers[to]?.enter?.(from);
    for (const l of [...this.listeners]) l(to, from);
  }

  /** One step of the current state's update. */
  update(dt: number): void {
    this.handlers[this.current]?.update?.(dt);
  }
}
