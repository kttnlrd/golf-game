// A settings panel: a paper sheet over a dimmed backdrop, above the title and the HUD. While
// one is open the game ignores its keys (input/hub.ts); Escape, the Done button or a click on
// the backdrop closes it, and the focus is let go (so Enter tees off after it).
import './panels.css';
import { setPanel } from '../input/hub';

export interface Panel {
  readonly root: HTMLElement;
  /** The sheet's content, under its title. */
  readonly body: HTMLElement;
  readonly isOpen: boolean;
  open(): void;
  close(): void;
  /** Called after it opens (to refresh what it shows). */
  onOpen(fn: () => void): void;
  /** While true, Escape is the panel's own (a rebind waiting); the panel does not close on it. */
  holdEscape(on: boolean): void;
}

let current: Panel | null = null;

/** The open panel, if any (a gamepad's B or Start closes it). */
export function openPanelObject(): Panel | null {
  return current;
}

export function createPanel(id: string, title: string): Panel {
  const root = document.createElement(`div`);
  root.id = id;
  root.className = `overlay settings hidden`;
  root.setAttribute(`role`, `dialog`);
  root.setAttribute(`aria-modal`, `true`);
  root.setAttribute(`aria-label`, title);
  const sheet = document.createElement(`div`);
  sheet.className = `paper sheet settings-sheet`;
  const head = document.createElement(`div`);
  head.className = `cap`;
  head.textContent = title;
  const body = document.createElement(`div`);
  body.className = `settings-body`;
  sheet.append(head, body);
  root.append(sheet);
  document.body.append(root);

  let opened: (() => void)[] = [],
    back: HTMLElement | null = null,
    escapeHeld = false;
  // the game's canvas and window listeners never see the panel's presses
  for (const type of [`pointerdown`, `pointerup`] as const) root.addEventListener(type, e => e.stopPropagation());
  root.addEventListener(`click`, e => {
    if (e.target === root) panel.close();
  });
  root.addEventListener(`keydown`, e => {
    if (e.key === `Escape` && !escapeHeld) {
      e.preventDefault();
      panel.close();
    }
  });

  const panel: Panel = {
    root,
    body,
    get isOpen() {
      return !root.classList.contains(`hidden`);
    },
    open() {
      if (current && current !== panel) current.close();
      back = document.activeElement as HTMLElement | null;
      root.classList.remove(`hidden`);
      current = panel;
      setPanel(id);
      for (const fn of opened) fn();
      root.querySelector<HTMLElement>(`button, input`)?.focus();
    },
    close() {
      if (!panel.isOpen) return;
      root.classList.add(`hidden`);
      if (current === panel) {
        current = null;
        setPanel(null);
      }
      // back to the panel that opened it; otherwise the focus is let go, so Enter and Space go
      // to the game (tee off, swing), not to the button that opened the panel
      if (back?.closest?.(`.settings`)) back.focus();
      else (document.activeElement as HTMLElement | null)?.blur?.();
    },
    onOpen(fn) {
      opened.push(fn);
    },
    holdEscape(on) {
      escapeHeld = on;
    },
  };
  // a key the panel does not use still must not reach the game (the hub's flag does that);
  // Escape anywhere closes it when the focus has wandered out of the sheet
  window.addEventListener(`keydown`, e => {
    if (panel.isOpen && e.key === `Escape` && !escapeHeld && !root.contains(e.target as Node)) panel.close();
  });
  return panel;
}

/** A button with a class and text. */
export function button(text: string, cls: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement(`button`);
  b.type = `button`;
  b.className = cls;
  b.textContent = text;
  b.addEventListener(`click`, onClick);
  return b;
}
