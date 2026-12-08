// The sound panel: master, effects and ambience sliders, each with its own mute, opened by
// holding the sound button (a long press) or double-clicking it; a single click still mutes,
// as does M. It follows the mixer, so M while it is open shows at once. The sliders play a
// sample of their bus when let go.
import { CONFIG } from '../config';
import { button, createPanel, type Panel } from '../ui/panel';
import type { BusName } from './mixer';
import type { PreviewKind, Sound } from './sound';

const ROWS: { bus: BusName; name: string; preview: PreviewKind }[] = [
  { bus: `master`, name: `Master`, preview: `sfx` },
  { bus: `sfx`, name: `Effects`, preview: `sfx` },
  { bus: `ambient`, name: `Ambience`, preview: `ambient` },
];

export interface SoundPanelOptions {
  /** The master's mute changed (the HUD's sound button follows it). */
  onMute(muted: boolean): void;
  /** The Controls button: opens the controls panel. */
  openControls?(): void;
}

export function mountSoundPanel(sound: Sound, opts: SoundPanelOptions): Panel {
  const panel = createPanel(`sound-panel`, `Sound`);
  const mixer = sound.mixer;
  const refresh: Partial<Record<BusName, () => void>> = {};

  for (const row of ROWS) {
    const line = document.createElement(`div`);
    line.className = `settings-row`;
    const id = `vol-${row.bus}`;
    const label = document.createElement(`label`);
    label.htmlFor = id;
    label.textContent = row.name;
    const slider = document.createElement(`input`);
    slider.type = `range`;
    slider.id = id;
    slider.min = `0`;
    slider.max = `100`;
    slider.step = `1`;
    const pct = document.createElement(`span`);
    pct.className = `unit pct`;
    const mute = button(``, `toggle`, () => {
      sound.start();
      mixer.setMuted(row.bus, !mixer.get(row.bus).muted);
      sound.click();
    });
    mute.setAttribute(`aria-label`, `${row.name} mute`);
    slider.addEventListener(`input`, () => mixer.setVolume(row.bus, Number(slider.value) / 100));
    slider.addEventListener(`change`, () => {
      sound.start();
      sound.preview(row.preview);
    });
    refresh[row.bus] = () => {
      const s = mixer.get(row.bus);
      slider.value = String(Math.round(s.volume * 100));
      pct.textContent = `${Math.round(s.volume * 100)}%`;
      mute.textContent = s.muted ? `Off` : `On`;
      mute.setAttribute(`aria-pressed`, String(!s.muted));
      slider.setAttribute(`aria-valuetext`, `${pct.textContent}${s.muted ? `, muted` : ``}`);
    };
    refresh[row.bus]!();
    line.append(label, slider, pct, mute);
    panel.body.append(line);
  }
  const note = document.createElement(`p`);
  note.className = `unit settings-note`;
  note.textContent = `M or a click on the sound button mutes; hold it for this panel`;
  const buttons = document.createElement(`div`);
  buttons.className = `settings-buttons`;
  if (opts.openControls) buttons.append(button(`Controls`, `secondary`, () => opts.openControls!()));
  buttons.append(button(`Done`, `primary`, () => panel.close()));
  panel.body.append(note, buttons);

  mixer.onChange(bus => {
    refresh[bus]?.();
    if (bus === `master`) opts.onMute(mixer.get(`master`).muted);
  });
  panel.onOpen(() => {
    sound.start(); // opening it is a gesture
    for (const r of ROWS) refresh[r.bus]!();
  });

  // the sound button: a long press or a double click opens the panel; a click mutes
  const btn = document.getElementById(`mute`);
  if (btn) {
    let timer: ReturnType<typeof setTimeout> | undefined,
      swallow = false;
    const cancel = () => clearTimeout(timer);
    btn.addEventListener(`pointerdown`, () => {
      cancel();
      swallow = false;
      timer = setTimeout(() => {
        swallow = true; // the click that ends this press must not mute
        panel.open();
      }, CONFIG.audio.panelLongPressMs);
    });
    for (const type of [`pointerup`, `pointercancel`, `pointerleave`] as const) btn.addEventListener(type, cancel);
    // before the mute's own listener (capture runs first at the target)
    btn.addEventListener(
      `click`,
      e => {
        if (!swallow) return;
        swallow = false;
        e.stopImmediatePropagation();
        e.preventDefault();
      },
      { capture: true },
    );
    // two clicks muted and unmuted: the sound is as it was, and the panel opens
    btn.addEventListener(`dblclick`, () => panel.open());
    btn.addEventListener(`contextmenu`, e => {
      e.preventDefault();
      panel.open();
    });
    btn.setAttribute(`title`, `Sound (M) · hold or double-click for volumes`);
  }
  return panel;
}
