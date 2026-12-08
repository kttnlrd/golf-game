// The controls panel: every action with its key and its pad button. Click a binding (or press
// Enter on it) and press the new key or button; Escape cancels. A key or button used by two
// actions is marked on both rows (both still fire until one is changed). Reset puts the
// defaults back. Opened from the title card and from the sound panel.
import { button, createPanel, type Panel } from '../ui/panel';
import { ACTIONS, bindingText, type Action, type Device } from './bindings';
import { bindings, isPadConnected, onLabelsChange, padReader } from './hub';

export function mountControlsPanel(opts: { click?(): void } = {}): Panel {
  const panel = createPanel(`controls-panel`, `Controls`);
  const table = document.createElement(`table`);
  table.className = `controls-table`;
  table.innerHTML = `<thead><tr><th class="unit">Action</th><th class="unit">Key</th><th class="unit" id="pad-head">Gamepad</th></tr></thead>`;
  const tbody = document.createElement(`tbody`);
  table.append(tbody);
  const status = document.createElement(`p`);
  status.className = `unit settings-note`;
  status.setAttribute(`role`, `status`);
  status.setAttribute(`aria-live`, `polite`);

  let waiting: { action: Action; device: Device; el: HTMLButtonElement } | null = null;
  const cells = new Map<string, HTMLButtonElement>(),
    rows = new Map<Action, { tr: HTMLTableRowElement; note: HTMLElement }>();
  const name = (a: Action) => ACTIONS.find(x => x.id === a)!.name;

  function stopWaiting(): void {
    if (!waiting) return;
    waiting.el.classList.remove(`waiting`);
    waiting = null;
    panel.holdEscape(false);
    padReader()?.capture(null);
    window.removeEventListener(`keydown`, onKey, true);
  }

  function render(): void {
    const b = bindings.get();
    const conflicts = bindings.conflicts();
    for (const { id } of ACTIONS) {
      const mine = conflicts.filter(c => c.actions.includes(id));
      for (const d of [`key`, `pad`] as const) {
        const el = cells.get(`${id}:${d}`)!;
        if (waiting?.el !== el) el.textContent = bindingText(b, id, d);
        el.classList.toggle(`conflict`, mine.some(c => c.device === d));
      }
      const r = rows.get(id)!;
      r.tr.classList.toggle(`conflict`, mine.length > 0);
      const others = [...new Set(mine.flatMap(c => c.actions.filter(a => a !== id)))].map(name);
      r.note.textContent = others.length ? `Same as ${others.join(`, `)}` : (ACTIONS.find(x => x.id === id)!.note ?? ``);
      r.note.classList.toggle(`conflict-text`, others.length > 0);
    }
    document.getElementById(`pad-head`)!.textContent = isPadConnected() ? `Gamepad (connected)` : `Gamepad`;
    if (!waiting) status.textContent = conflicts.length ? `Marked rows share a key or button: both actions fire from it.` : `Click a binding, then press the new key or button.`;
  }

  function finish(action: Action, device: Device, code: string): void {
    stopWaiting();
    const made = bindings.rebind(action, device, code);
    opts.click?.();
    render();
    if (made.length) status.textContent = `${name(action)} now shares ${cells.get(`${action}:${device}`)!.textContent} with ${made[0].actions.filter(a => a !== action).map(name).join(`, `)}.`;
    cells.get(`${action}:${device}`)?.focus();
  }

  /** While a key binding waits: the next key (capture phase, before the game and the panel). */
  function onKey(e: KeyboardEvent): void {
    if (!waiting || waiting.device !== `key`) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === `Escape`) {
      const el = waiting.el;
      stopWaiting();
      render();
      el.focus();
      return;
    }
    finish(waiting.action, `key`, e.code);
  }

  function wait(action: Action, device: Device, el: HTMLButtonElement): void {
    stopWaiting();
    waiting = { action, device, el };
    el.classList.add(`waiting`);
    panel.holdEscape(true);
    el.textContent = device === `key` ? `Press a key…` : `Press a button…`;
    status.textContent = `${name(action)}: press the new ${device === `key` ? `key` : `pad button`}; Escape cancels.`;
    if (device === `key`) window.addEventListener(`keydown`, onKey, true);
    else {
      // Escape cancels a pad binding too
      window.addEventListener(`keydown`, onKey, true);
      padReader()?.capture(btn => finish(action, `pad`, btn));
    }
  }

  for (const a of ACTIONS) {
    const tr = document.createElement(`tr`);
    const th = document.createElement(`td`);
    th.textContent = a.name;
    const note = document.createElement(`span`);
    note.className = `unit`;
    th.append(note);
    tr.append(th);
    for (const d of [`key`, `pad`] as const) {
      const td = document.createElement(`td`);
      const el = button(``, `bind`, () => {
        if (waiting?.el === el) return;
        wait(a.id, d, el);
      });
      el.dataset.action = a.id;
      el.dataset.device = d;
      el.setAttribute(`aria-label`, `${a.name}, ${d === `key` ? `key` : `gamepad button`}`);
      cells.set(`${a.id}:${d}`, el);
      td.append(el);
      tr.append(td);
    }
    rows.set(a.id, { tr, note });
    tbody.append(tr);
  }
  // the key the press that opened waiting would be Enter or Space on the button: those arrive
  // as keydown before the click, so they never bind themselves
  const buttons = document.createElement(`div`);
  buttons.className = `settings-buttons`;
  buttons.append(
    button(`Reset to defaults`, `secondary`, () => {
      stopWaiting();
      bindings.reset();
      opts.click?.();
      render();
      status.textContent = `Back to the default controls.`;
    }),
    button(`Done`, `primary`, () => panel.close()),
  );
  panel.body.append(table, status, buttons);

  onLabelsChange(() => {
    if (panel.isOpen) render();
  });
  panel.onOpen(render);
  // closing stops a binding that waits
  const close = panel.close;
  panel.close = () => {
    stopWaiting();
    close();
  };
  render();
  return panel;
}

/** The Controls button on the title card, under the key line. */
export function addTitleControlsButton(open: () => void): void {
  const keys = document.getElementById(`title-keys`);
  if (!keys || document.getElementById(`title-controls`)) return;
  const b = button(`Controls`, `secondary`, open);
  b.id = `title-controls`;
  keys.after(b);
}
