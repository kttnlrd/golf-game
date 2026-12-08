// The input actions and what triggers them: keys (KeyboardEvent.code) and gamepad buttons
// (the Gamepad API's standard mapping). The game reads actions, never raw keys or buttons;
// the controls panel rebinds them, and the player's bindings are kept in localStorage.
// The hints read their labels from here, so a rebound key shows in every hint.

/** Every action the game knows. */
export type Action =
  | 'swing'
  | 'aimLeft'
  | 'aimRight'
  | 'clubUp'
  | 'clubDown'
  | 'confirm'
  | 'skip'
  | 'toggleView'
  | 'mute'
  | 'unplayable'
  | 'ball'
  // Arcade's free walk (the arrows walk too): held directions, run, "To ball", the bag
  | 'moveUp'
  | 'moveDown'
  | 'moveLeft'
  | 'moveRight'
  | 'run'
  | 'toBall'
  | 'inventory';

/** The actions in the order the controls panel lists them, with their names. */
export const ACTIONS: readonly { id: Action; name: string; note?: string }[] = [
  { id: `swing`, name: `Swing`, note: `hold, release, tap` },
  { id: `aimLeft`, name: `Aim left` },
  { id: `aimRight`, name: `Aim right` },
  { id: `clubUp`, name: `Longer club` },
  { id: `clubDown`, name: `Shorter club` },
  { id: `confirm`, name: `Tee off / next` },
  { id: `skip`, name: `Skip` },
  { id: `toggleView`, name: `Putt view` },
  { id: `mute`, name: `Sound on/off` },
  { id: `unplayable`, name: `Unplayable`, note: `then 1 to 4` },
  { id: `ball`, name: `Special ball`, note: `Arcade` },
  { id: `moveUp`, name: `Walk forward`, note: `Arcade` },
  { id: `moveDown`, name: `Walk back`, note: `Arcade` },
  { id: `moveLeft`, name: `Walk left`, note: `Arcade` },
  { id: `moveRight`, name: `Walk right`, note: `Arcade` },
  { id: `run`, name: `Run`, note: `hold, Arcade` },
  { id: `toBall`, name: `To ball`, note: `Arcade` },
  { id: `inventory`, name: `Bag`, note: `Arcade` },
];

/** A gamepad button by its standard-mapping name (Xbox layout). */
export type PadButton = 'A' | 'B' | 'X' | 'Y' | 'LB' | 'RB' | 'LT' | 'RT' | 'Back' | 'Start' | 'LS' | 'RS' | 'Up' | 'Down' | 'Left' | 'Right' | 'Home';

/** The standard mapping's button order (https://w3c.github.io/gamepad/#remapping). */
export const PAD_BUTTONS: readonly PadButton[] = [`A`, `B`, `X`, `Y`, `LB`, `RB`, `LT`, `RT`, `Back`, `Start`, `LS`, `RS`, `Up`, `Down`, `Left`, `Right`, `Home`];

export type Device = 'key' | 'pad';

export interface Binding {
  /** KeyboardEvent.code values. */
  key: string[];
  pad: PadButton[];
}
export type Bindings = Record<Action, Binding>;

/** The defaults: the keys the game always had, and an Xbox-style pad. */
export function defaultBindings(): Bindings {
  return {
    swing: { key: [`Space`], pad: [`A`] },
    aimLeft: { key: [`ArrowLeft`], pad: [`Left`] },
    aimRight: { key: [`ArrowRight`], pad: [`Right`] },
    clubUp: { key: [`ArrowUp`], pad: [`Up`] },
    clubDown: { key: [`ArrowDown`], pad: [`Down`] },
    confirm: { key: [`Enter`, `NumpadEnter`], pad: [`Start`] },
    skip: { key: [`Escape`], pad: [`B`] },
    toggleView: { key: [`KeyV`], pad: [`Y`] },
    mute: { key: [`KeyM`], pad: [`Back`] },
    unplayable: { key: [`KeyU`], pad: [`X`] },
    ball: { key: [`KeyB`], pad: [`RB`] },
    moveUp: { key: [`KeyW`], pad: [] },
    moveDown: { key: [`KeyS`], pad: [] },
    moveLeft: { key: [`KeyA`], pad: [] },
    moveRight: { key: [`KeyD`], pad: [] },
    run: { key: [`ShiftLeft`, `ShiftRight`], pad: [`LS`] },
    toBall: { key: [`KeyT`], pad: [`LB`] },
    inventory: { key: [`KeyI`], pad: [`RT`] },
  };
}

/** Two or more actions sharing one key or button. */
export interface Conflict {
  device: Device;
  code: string;
  actions: Action[];
}

/** Every key or button bound to more than one action. */
export function findConflicts(b: Bindings): Conflict[] {
  const out: Conflict[] = [];
  for (const device of [`key`, `pad`] as const) {
    const by = new Map<string, Action[]>();
    for (const { id } of ACTIONS) for (const code of b[id][device]) by.set(code, [...(by.get(code) ?? []), id]);
    for (const [code, actions] of by) if (actions.length > 1) out.push({ device, code, actions });
  }
  return out;
}

/** The actions a key or button triggers (more than one where they conflict). */
export function actionsFor(b: Bindings, device: Device, code: string): Action[] {
  return ACTIONS.filter(({ id }) => (b[id][device] as string[]).includes(code)).map(a => a.id);
}

/** A key's name as the hints and the panel show it. */
export function keyLabel(code: string): string {
  const named: Record<string, string> = {
    Space: `Space`,
    Enter: `Enter`,
    NumpadEnter: `Num Enter`,
    Escape: `Esc`,
    Backspace: `Backspace`,
    Tab: `Tab`,
    ArrowLeft: `←`,
    ArrowRight: `→`,
    ArrowUp: `↑`,
    ArrowDown: `↓`,
    ShiftLeft: `Shift`,
    ShiftRight: `Right Shift`,
    ControlLeft: `Ctrl`,
    ControlRight: `Right Ctrl`,
    AltLeft: `Alt`,
    AltRight: `Right Alt`,
  };
  if (named[code]) return named[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  return code;
}

/** A pad button's name: the face buttons by letter, the D-pad by arrow. */
export function padLabel(b: PadButton): string {
  const dpad: Partial<Record<PadButton, string>> = { Up: `D-pad ↑`, Down: `D-pad ↓`, Left: `D-pad ←`, Right: `D-pad →` };
  return dpad[b] ?? b;
}

export const UNBOUND = `—`;

/** An action's bindings on a device as text ("Enter / Num Enter"); a dash when none. */
export function bindingText(b: Bindings, action: Action, device: Device): string {
  const list = b[action][device] as string[];
  if (!list.length) return UNBOUND;
  return list.map(c => (device === `key` ? keyLabel(c) : padLabel(c as PadButton))).join(` / `);
}

/** The labels the hints use, for the keyboard or (a pad connected) the pad. */
export interface HintLabels {
  pad: boolean;
  swing: string;
  confirm: string;
  skip: string;
  /** Both aim directions ("← →", "D-pad ← →"). */
  aim: string;
  /** Both club directions. */
  club: string;
  view: string;
  mute: string;
  /** Arcade's walk: the four move keys ("WASD"), run, To ball, the bag. */
  move: string;
  run: string;
  toBall: string;
  inventory: string;
}

/** Two labels as one ("D-pad ←" and "D-pad →" read "D-pad ← →"). */
function pairLabel(a: string, b: string): string {
  const p = `D-pad `;
  return a.startsWith(p) && b.startsWith(p) ? `${p}${a.slice(p.length)} ${b.slice(p.length)}` : `${a} ${b}`;
}

export function hintLabels(b: Bindings, pad: boolean): HintLabels {
  const device: Device = pad ? `pad` : `key`;
  const first = (a: Action) => {
    const code = (b[a][device] as string[])[0];
    if (code === undefined) return UNBOUND;
    return pad ? padLabel(code as PadButton) : keyLabel(code);
  };
  const aim = pairLabel(first(`aimLeft`), first(`aimRight`));
  return {
    pad,
    swing: first(`swing`),
    confirm: first(`confirm`),
    skip: first(`skip`),
    aim: pad ? `left stick or ${aim}` : aim,
    club: pairLabel(first(`clubUp`), first(`clubDown`)),
    view: first(`toggleView`),
    mute: first(`mute`),
    move: [`moveUp`, `moveLeft`, `moveDown`, `moveRight`].map(a => first(a as Action)).join(``),
    run: first(`run`),
    toBall: first(`toBall`),
    inventory: first(`inventory`),
  };
}

/** The little of Storage the store needs. */
export interface BindStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const BIND_KEY = `golf.bindings`;

/** Reads kept bindings over the defaults; anything unknown or damaged is the default. */
export function readBindings(store: BindStore | null): Bindings {
  const b = defaultBindings();
  if (!store) return b;
  try {
    const saved = JSON.parse(store.getItem(BIND_KEY) ?? `{}`) as Partial<Record<Action, Partial<Binding>>>;
    for (const { id } of ACTIONS) {
      const s = saved?.[id];
      if (!s) continue;
      if (Array.isArray(s.key) && s.key.every(k => typeof k === `string`)) b[id].key = [...s.key];
      if (Array.isArray(s.pad) && s.pad.every(k => PAD_BUTTONS.includes(k))) b[id].pad = [...s.pad];
    }
  } catch {
    /* damaged: defaults */
  }
  return b;
}

export interface BindingStore {
  get(): Bindings;
  /** Binds an action to one key or button (replacing its others on that device); returns the conflicts it makes. */
  rebind(action: Action, device: Device, code: string): Conflict[];
  /** Removes an action's bindings on a device. */
  clear(action: Action, device: Device): void;
  /** Back to the defaults (and forgets the kept ones). */
  reset(): void;
  conflicts(): Conflict[];
  actionsFor(device: Device, code: string): Action[];
  onChange(fn: () => void): () => void;
}

export function createBindingStore(store: BindStore | null): BindingStore {
  let b = readBindings(store);
  const listeners = new Set<() => void>();
  const changed = () => {
    if (store) {
      try {
        store.setItem(BIND_KEY, JSON.stringify(b));
      } catch {
        /* private mode: not kept */
      }
    }
    for (const fn of listeners) fn();
  };
  return {
    get: () => b,
    rebind(action, device, code) {
      if (device === `pad` && !PAD_BUTTONS.includes(code as PadButton)) return [];
      b = { ...b, [action]: { ...b[action], [device]: [code] } };
      changed();
      return findConflicts(b).filter(c => c.device === device && c.code === code);
    },
    clear(action, device) {
      b = { ...b, [action]: { ...b[action], [device]: [] } };
      changed();
    },
    reset() {
      b = defaultBindings();
      changed();
    },
    conflicts: () => findConflicts(b),
    actionsFor: (device, code) => actionsFor(b, device, code),
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
