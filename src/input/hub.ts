// The input layer's shared state: the player's bindings (kept in localStorage), whether a
// gamepad is connected (the hints show its buttons then), the pad reader (the controls panel
// borrows its next press to rebind) and which settings panel is open (the game ignores its
// keys meanwhile). One per page; the parts themselves take what they need as arguments.
import { createBindingStore, hintLabels, type BindingStore, type HintLabels } from './bindings';
import type { PadReader } from './gamepad';

function storage(): Storage | null {
  try {
    return typeof localStorage === `undefined` ? null : localStorage;
  } catch {
    return null;
  }
}

/** The page's bindings. */
export const bindings: BindingStore = createBindingStore(storage());

let padConnected = false,
  reader: PadReader | null = null,
  panel: string | null = null;
const labelListeners = new Set<() => void>();
const notify = () => {
  for (const fn of labelListeners) fn();
};
bindings.onChange(notify);

/** The pad reader bindInput made (null before). */
export function padReader(): PadReader | null {
  return reader;
}
export function setPadReader(r: PadReader): void {
  reader = r;
  r.onConnection(c => {
    padConnected = c;
    document.body.dataset.pad = c ? `1` : `0`;
    notify();
  });
}

export function isPadConnected(): boolean {
  return padConnected;
}

/** The hint labels now: the pad's buttons while one is connected, else the keys. */
export function currentHintLabels(): HintLabels {
  return hintLabels(bindings.get(), padConnected);
}

/** Called when the labels may have changed (a rebind, a pad connecting). */
export function onLabelsChange(fn: () => void): () => void {
  labelListeners.add(fn);
  return () => labelListeners.delete(fn);
}

/** A settings panel opened (its name) or closed (null): the game's keys wait meanwhile. */
export function setPanel(name: string | null): void {
  panel = name;
  if (typeof document !== `undefined`) {
    if (name) document.body.dataset.panel = name;
    else delete document.body.dataset.panel;
  }
}
export function openPanel(): string | null {
  return panel;
}
