// The HUD: the HTML overlay over the canvas (yardage card, wind dial, club card, swing
// panel, banner, scorecard, title). Markup and styles are in index.html and styles.css.
import { CONFIG } from '../config';
import type { SwingMeter } from '../game/meter';
import type { Club } from '../game/clubs';
import type { Surface } from '../game/types';

const $ = (id: string) => document.getElementById(id)!;

/** Writes an element's text only when it changed (no layout work for the same text). */
function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

const LIE_NAMES: Record<Surface, string> = {
  tee: `Tee`,
  fairway: `Fairway`,
  rough: `Rough`,
  bunker: `Bunker`,
  green: `Green`,
  water: `Water`,
  ob: `Out of bounds`,
};

// Read once at load in the original build; nothing uses the answer.
matchMedia(`(pointer: coarse)`).matches;

const DOTS = CONFIG.meter.dots;
const ACC = CONFIG.accuracy;

export interface Hud {
  show(on: boolean): void;
  setInfo(info: { hole: number; par: number; stroke: number; dist: number; lie: Surface }): void;
  setWind(angle: number, kmh: number): void;
  setClub(club: Club): void;
  /** The sound button shows sound on or off. */
  setMuted(muted: boolean): void;
  setSwing(
    meter: SwingMeter,
    opts: { carry: number | null; feel: { word: string; cls: string } | null; putting: boolean; holding: boolean },
  ): void;
  banner(text: string, seconds?: number): void;
  scorecard(on: boolean, card?: { par?: number; score?: number; result?: string }): void;
  title(on: boolean): void;
  /** The title's loading bar: progress 0 to 1 (hidden at 1); waiting: Tee off was pressed. */
  loading(progress: number, waiting: boolean): void;
  on(id: string, fn: (e: PointerEvent) => void): void;
}

export function createHud(): Hud {
  // the accuracy strip: a row of dots, perfect and good zones coloured
  const strip = $(`strip-dots`);
  for (let i = 0; i < DOTS; i++) {
    const at = -1 + (2 * i) / (DOTS - 1),
      dot = document.createElement(`i`);
    dot.className = Math.abs(at) <= ACC.perfect + 1e-6 ? `perfect` : Math.abs(at) <= ACC.good + 1e-6 ? `good` : ``;
    strip.appendChild(dot);
  }
  let bannerTimer = 0,
    lastStep = -1,
    lastPrompt = ``,
    lastLabel = ``,
    lastPower = -1,
    lastCarry = NaN,
    lastMarker = NaN,
    lastAngle = NaN,
    lastKmh = -1,
    lastDist = NaN,
    lastHolding: boolean | null = null;
  const steps = [...document.querySelectorAll(`#steps li`)],
    card = $(`swing-card`),
    button = $(`swing-btn`),
    el = {
      hole: $(`h-hole`),
      par: $(`h-par`),
      stroke: $(`h-stroke`),
      dist: $(`h-dist`),
      lie: $(`h-lie`),
      needle: $(`wind-needle`),
      speed: $(`wind-speed`),
      clubName: $(`club-name`),
      clubCarry: $(`club-carry`),
      power: $(`p-value`),
      carry: $(`p-dist`),
      marker: $(`strip-marker`),
      label: $(`swing-label`),
      prompt: $(`prompt`),
    };
  // Every setter runs each frame; each writes to the page only what changed since the last.
  return {
    show(on) {
      $(`hud`).classList.toggle(`hidden`, !on);
    },
    setInfo({ hole, par, stroke, dist, lie }) {
      setText(el.hole, String(hole));
      setText(el.par, String(par));
      setText(el.stroke, String(stroke));
      // the shown distance: tenths under 10 m, whole metres beyond
      const shown = dist < 10 ? Math.round(dist * 10) / 10 : Math.round(dist);
      if (shown !== lastDist) {
        lastDist = shown;
        el.dist.textContent = String(dist < 10 ? dist.toFixed(1) : Math.round(dist));
      }
      setText(el.lie, LIE_NAMES[lie] || lie);
      if (!el.lie.classList.contains(lie)) el.lie.className = `chip ${lie}`;
    },
    setWind(angle, kmh) {
      if (angle !== lastAngle) {
        lastAngle = angle;
        el.needle.style.transform = `rotate(${angle}rad)`;
      }
      const k = Math.round(kmh);
      if (k !== lastKmh) {
        lastKmh = k;
        el.speed.textContent = String(k);
      }
    },
    setMuted(muted) {
      const b = $(`mute`);
      b.classList.toggle(`off`, muted);
      b.setAttribute(`aria-pressed`, String(!muted));
      b.setAttribute(`aria-label`, muted ? `Sound off` : `Sound on`);
    },
    setClub(club) {
      setText(el.clubName, club.name);
      setText(el.clubCarry, club.carry ? `${club.carry} m` : `Putter`);
    },
    setSwing(meter, { carry, feel, putting, holding }) {
      const state = meter.state,
        power = state === `idle` ? 1 : meter.power;
      const pw = Math.round(power * 100);
      if (pw !== lastPower) {
        lastPower = pw;
        el.power.textContent = String(pw);
      }
      // the carry as shown: tenths under 10 m, whole metres beyond; NaN for none
      const c = carry == null ? NaN : carry < 10 ? Math.round(carry * 10) : Math.round(carry) * 10;
      if (!(c === lastCarry || (c !== c && lastCarry !== lastCarry))) {
        lastCarry = c;
        el.carry.textContent = carry == null ? `` : `${carry.toFixed(+(carry < 10))} m`;
      }
      if (meter.marker !== lastMarker) {
        lastMarker = meter.marker;
        el.marker.style.left = `${((meter.marker + 1) / 2) * 100}%`;
      }
      if (!!holding !== lastHolding) {
        lastHolding = !!holding;
        button.classList.toggle(`holding`, lastHolding);
      }
      let step: number,
        prompt: string,
        cls = ``,
        label: string;
      if (state === `idle`) {
        step = 0;
        label = `Hold`;
        prompt = putting ? `Hold to set putt strength` : `Hold to build power`;
      } else if (state === `power`) {
        step = 0;
        label = `Release`;
        prompt = power > 1 ? `Overswing! Release sooner` : `Release on the landing ring`;
      } else if (state === `accuracy`) {
        step = 1;
        label = `Tap`;
        prompt = `Tap as the ring crosses the green dot`;
      } else {
        step = 2;
        label = `·`;
        prompt = feel ? feel.word : ``;
        cls = feel ? feel.cls : ``;
      }
      if (step === lastStep && prompt === lastPrompt && label === lastLabel) return;
      lastStep = step;
      lastPrompt = prompt;
      lastLabel = label;
      steps.forEach((li, i) => {
        li.classList.toggle(`now`, i === step);
        li.classList.toggle(`done`, i < step);
      });
      card.classList.toggle(`acc`, state === `accuracy`);
      card.classList.toggle(`done`, state === `done`);
      button.classList.toggle(`acc`, state === `accuracy`);
      el.label.textContent = label;
      el.prompt.textContent = prompt;
      el.prompt.className = cls;
    },
    banner(text, seconds = 2) {
      const b = $(`banner`);
      b.textContent = text;
      b.classList.remove(`hidden`);
      clearTimeout(bannerTimer);
      bannerTimer = setTimeout(() => b.classList.add(`hidden`), seconds * 1e3);
    },
    scorecard(on, { par, score, result } = {}) {
      $(`scorecard`).classList.toggle(`hidden`, !on);
      if (on) {
        $(`sc-par`).textContent = $(`sc-par-t`).textContent = String(par);
        $(`sc-score`).textContent = $(`sc-score-t`).textContent = String(score);
        $(`sc-result`).textContent = String(result);
      }
    },
    title(on) {
      $(`title`).classList.toggle(`hidden`, !on);
    },
    loading(progress, waiting) {
      const done = progress >= 1;
      $(`loading`).classList.toggle(`hidden`, done);
      $(`load-bar`).style.width = `${Math.round(progress * 100)}%`;
      setText($(`load-text`), waiting ? `Teeing off when the course is ready` : `Loading the course`);
      setText($(`play`), waiting && !done ? `Loading…` : `Tee off`);
    },
    on(id, fn) {
      $(id).addEventListener(`pointerdown`, e => {
        e.preventDefault();
        e.stopPropagation();
        fn(e);
      });
    },
  };
}
