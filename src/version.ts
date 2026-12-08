// The version and build: package.json's version and the commit's short hash with the build
// date, put in by Vite (`define` in vite.config.ts). Shown small on the title card, logged
// once at boot, and added to the note an uncaught error shows, so a report says which build.
import './ui/panels.css';

declare const __APP_VERSION__: string;
declare const __BUILD__: string;

/** package.json's version ("0.9.0"). */
export const APP_VERSION: string = typeof __APP_VERSION__ === `string` ? __APP_VERSION__ : `0.0.0`;
/** The short commit hash and the build date ("1a2b3c4 2026-12-08"). */
export const BUILD: string = typeof __BUILD__ === `string` ? __BUILD__ : `dev`;

/** "v0.9.0 · 1a2b3c4 2026-12-08". */
export function versionText(): string {
  return `v${APP_VERSION} · ${BUILD}`;
}

/** An error's text with the version and build after it. */
export function errorText(message: string): string {
  return `${message} (Golf v${APP_VERSION}, build ${BUILD})`;
}

/** Shows an error's note at the foot of the page (one at a time, the latest). */
export function showError(message: string): void {
  let note = document.getElementById(`error-note`);
  if (!note) {
    note = document.createElement(`div`);
    note.id = `error-note`;
    note.className = `paper`;
    note.setAttribute(`role`, `alert`);
    document.body.append(note);
  }
  note.textContent = `Something went wrong: ${errorText(message)}`;
}

/** At boot: the console line, the title card's version, and the error note for uncaught errors. */
export function announceBuild(): void {
  console.info(`Golf v${APP_VERSION} (build ${BUILD})`);
  const sheet = document.querySelector(`#title .sheet`);
  if (sheet && !document.getElementById(`version`)) {
    const p = document.createElement(`p`);
    p.id = `version`;
    p.className = `unit`;
    p.textContent = versionText();
    sheet.append(p);
  }
  document.body.dataset.version = APP_VERSION;
  window.addEventListener(`error`, e => showError(e.message || String(e.error)));
  window.addEventListener(`unhandledrejection`, e => showError(e.reason instanceof Error ? e.reason.message : String(e.reason)));
}
