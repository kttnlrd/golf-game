// The settings menu: a gear button (44 px) in the corner of the title card and the scorecard
// opens a sheet with the graphics quality (Auto, Low, Medium, High; Auto says which tier it
// is on) and the player's stats from the save data. Built in code, so index.html is unchanged.
import type { QualityChoice, Tier } from '../render/quality';
import './robust.css';

export interface SettingsView {
  /** The choice and, for Auto, the tier it is on. */
  setQuality(choice: QualityChoice, tier: Tier): void;
  /** The stats lines (empty: none yet). */
  setStats(lines: string[]): void;
  open(on: boolean): void;
  readonly isOpen: boolean;
}

const LABEL: Record<QualityChoice, string> = { auto: `Auto`, low: `Low`, medium: `Medium`, high: `High` };

function gearButton(onClick: () => void): HTMLButtonElement {
  const b = document.createElement(`button`);
  b.className = `gear ghost`;
  b.type = `button`;
  b.setAttribute(`aria-label`, `Settings`);
  b.title = `Settings`;
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/></svg>`;
  b.addEventListener(`click`, e => {
    e.stopPropagation();
    onClick();
    b.blur();
  });
  // Enter or Space on the gear opens it, not Tee off (input.ts listens on window)
  b.addEventListener(`keydown`, e => e.stopPropagation());
  return b;
}

/** Adds the gear buttons and the (hidden) settings sheet. */
export function createSettings(onChoose: (c: QualityChoice) => void): SettingsView {
  const sheet = document.createElement(`div`);
  sheet.id = `settings`;
  sheet.className = `overlay hidden`;
  sheet.setAttribute(`role`, `dialog`);
  sheet.setAttribute(`aria-label`, `Settings`);
  sheet.innerHTML = `
    <div class="paper sheet">
      <div class="cap">Settings</div>
      <h2>Graphics</h2>
      <div id="quality" class="seg-row" role="group" aria-label="Graphics quality"></div>
      <p id="quality-note" class="unit"></p>
      <div id="stats" class="unit"></div>
      <button id="settings-done" class="primary" type="button">Done</button>
    </div>`;
  document.body.appendChild(sheet);
  const row = sheet.querySelector(`#quality`)!,
    note = sheet.querySelector(`#quality-note`)!,
    stats = sheet.querySelector(`#stats`)!,
    buttons = new Map<QualityChoice, HTMLButtonElement>();
  for (const c of [`auto`, `low`, `medium`, `high`] as QualityChoice[]) {
    const b = document.createElement(`button`);
    b.className = `seg`;
    b.type = `button`;
    b.id = `quality-${c}`;
    b.textContent = LABEL[c];
    b.addEventListener(`click`, () => onChoose(c));
    row.appendChild(b);
    buttons.set(c, b);
  }
  // keys inside the sheet stay in the sheet (Enter and Space press its buttons, Escape closes)
  sheet.addEventListener(`keydown`, e => {
    e.stopPropagation();
    if (e.key === `Escape`) view.open(false);
  });
  sheet.addEventListener(`keyup`, e => e.stopPropagation());
  sheet.addEventListener(`click`, e => {
    if (e.target === sheet) view.open(false);
  });
  sheet.querySelector(`#settings-done`)!.addEventListener(`click`, () => view.open(false));
  for (const id of [`title`, `scorecard`]) document.querySelector(`#${id} .sheet`)?.appendChild(gearButton(() => view.open(true)));

  const view: SettingsView = {
    isOpen: false,
    setQuality(choice, tier) {
      for (const [c, b] of buttons) b.setAttribute(`aria-pressed`, String(c === choice));
      note.textContent = choice === `auto` ? `Auto: ${LABEL[tier]} on this device` : `${LABEL[tier]}, kept on this device`;
    },
    setStats(lines) {
      stats.textContent = ``;
      for (const l of lines) {
        const p = document.createElement(`div`);
        p.textContent = l;
        stats.appendChild(p);
      }
    },
    open(on) {
      (view as { isOpen: boolean }).isOpen = on;
      sheet.classList.toggle(`hidden`, !on);
      if (on) (sheet.querySelector(`[aria-pressed="true"]`) as HTMLElement | null)?.focus();
    },
  };
  return view;
}
