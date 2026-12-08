// The HUD: the HTML overlay over the canvas (yardage card, wind dial, club card, swing
// panel, banner, scorecard, title). Markup and styles are in index.html and styles.css.
import { skipHints, titleHints } from './hints';
import { onLabelsChange } from '../input/hub';
import { CONFIG } from '../config';
import type { SwingMeter } from '../game/meter';
import type { Club } from '../game/clubs';
import type { Surface } from '../game/types';
import type { Difficulty } from '../game/difficulty';
import { toParText, type Card } from '../game/scoring';
import type { FlowState } from '../game/flow';
import { swingText } from './swingText';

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
const MAX_POWER = CONFIG.meter.maxPower;
const ACC = CONFIG.accuracy;

/** The title's one line for Arcade (under the chooser while it is picked). */
export const ARCADE_PITCH = `9 wild holes: walk the course, grab pickups, fight geese and gophers, build your bag`;

export interface Hud {
  show(on: boolean): void;
  /** `plays`: the distance as it plays (elevation counted), shown when it differs from `dist`. */
  setInfo(info: { hole: number; holes: number; par: number; stroke: number; dist: number; lie: Surface; plays?: number }): void;
  setWind(angle: number, kmh: number): void;
  setClub(club: Club): void;
  /** The sound button shows sound on or off. */
  setMuted(muted: boolean): void;
  /** The putting view button: shown on the green at address; says which view it goes to. */
  setView(shown: boolean, topDown: boolean): void;
  setSwing(
    meter: SwingMeter,
    opts: {
      /** The flow's state: the panel's words follow it (swingText). */
      flow: FlowState;
      carry: number | null;
      feel: { word: string; cls: string } | null;
      putting: boolean;
      holding: boolean;
      /** A putt's meter: the roll at 100 % (m), the pin mark's power, the distance to the hole,
       * and whether it is one press (no accuracy step shown). */
      putt: { range: number; pin: number; dist: number; oneStep: boolean } | null;
      /** Arcade's free walk: within reach of the ball (the button addresses it). */
      nearBall?: boolean;
    },
  ): void;
  /** The keyboard hints along the top (empty hides them). */
  setKeys(text: string): void;
  banner(text: string, seconds?: number): void;
  /** The scorecard after a hole: every hole's par, strokes and result, the running total
   * against par, and the button (Next hole, or Play again on the final card). */
  scorecard(on: boolean, card?: Card, current?: number): void;
  /** The card shown while the next hole is built: its number, par and the progress (0 to 1);
   * null hides it. */
  holeLoading(info: { number: number; par: number; progress: number } | null): void;
  /** The replay's tag (the rest of the HUD is hidden while it plays). */
  replaying(on: boolean): void;
  title(on: boolean): void;
  /** The title card's facts: holes, total par, total metres. */
  courseFacts(holes: number, par: number, metres: number): void;
  /** The title card's difficulty chooser shows the choice. */
  setDifficulty(d: Difficulty): void;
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
    lastPower = ``,
    lastFill = NaN,
    lastPin = NaN,
    lastPutt: boolean | null = null,
    lastOne: boolean | null = null,
    lastCarry = NaN,
    lastMarker = NaN,
    lastAngle = NaN,
    lastKmh = -1,
    lastDist = NaN,
    lastHolding: boolean | null = null,
    lastViewShown: boolean | null = null,
    lastTopDown: boolean | null = null,
    lastCasual = true;
  // the key names in the title, replay and scorecard lines follow the bindings (and a pad)
  const keyLines = () => {
    setText($(`title-keys`), titleHints(lastCasual));
    const s = skipHints();
    const replay = document.querySelector<HTMLElement>(`#replay-skip .kbd-only`);
    if (replay) setText(replay, s.replay);
    setText($(`sc-keys`), s.card);
  };
  onLabelsChange(keyLines);
  keyLines();
  const steps = [...document.querySelectorAll(`#steps li`)],
    card = $(`swing-card`),
    button = $(`swing-btn`),
    el = {
      hole: $(`h-hole`),
      holes: $(`h-of`),
      par: $(`h-par`),
      stroke: $(`h-stroke`),
      dist: $(`h-dist`),
      plays: $(`h-plays`),
      playsM: $(`h-plays-m`),
      playsDir: $(`h-plays-dir`),
      lie: $(`h-lie`),
      needle: $(`wind-needle`),
      speed: $(`wind-speed`),
      clubName: $(`club-name`),
      clubCarry: $(`club-carry`),
      power: $(`p-value`),
      unit: $(`p-unit`),
      carry: $(`p-dist`),
      fill: $(`pbar-fill`),
      over: $(`pbar-over`),
      pin: $(`pin-mark`),
      step1: $(`step1-text`),
      marker: $(`strip-marker`),
      label: $(`swing-label`),
      prompt: $(`prompt`),
    };
  // Every setter runs each frame; each writes to the page only what changed since the last.
  return {
    show(on) {
      $(`hud`).classList.toggle(`hidden`, !on);
    },
    setInfo({ hole, holes, par, stroke, dist, lie, plays }) {
      setText(el.hole, String(hole));
      setText(el.holes, `of ${holes}`);
      setText(el.par, String(par));
      setText(el.stroke, String(stroke));
      // the shown distance: tenths under 10 m, whole metres beyond
      const shown = dist < 10 ? Math.round(dist * 10) / 10 : Math.round(dist);
      if (shown !== lastDist) {
        lastDist = shown;
        el.dist.textContent = String(dist < 10 ? dist.toFixed(1) : Math.round(dist));
      }
      // "plays 136 ↓" (downhill; ↑ uphill) beside the par: shown off the green when the slope
      // changes the distance by 3 m or more
      const showPlays = plays !== undefined && lie !== `green` && Math.abs(plays - dist) >= 3;
      el.plays.classList.toggle(`hidden`, !showPlays);
      if (showPlays) {
        setText(el.playsM, String(Math.round(plays)));
        setText(el.playsDir, plays > dist ? `↑` : `↓`);
        el.plays.title = `Plays ${Math.round(plays)} m: ${plays > dist ? `uphill` : `downhill`}`;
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
    setView(shown, topDown) {
      if (shown === lastViewShown && topDown === lastTopDown) return;
      lastViewShown = shown;
      lastTopDown = topDown;
      const b = $(`view-btn`);
      b.classList.toggle(`hidden`, !shown);
      b.setAttribute(`aria-pressed`, String(topDown));
      setText($(`view-text`), topDown ? `Behind` : `Top view`);
    },
    setClub(club) {
      setText(el.clubName, club.name);
      setText(el.clubCarry, club.carry ? `${club.carry} m` : `Putter`);
    },
    setSwing(meter, { flow, carry, feel, putting, holding, putt, nearBall }) {
      const state = meter.state,
        // a putt's meter starts empty (its fill is the strength); a full swing reads 100 % idle
        power = state === `idle` ? (putt ? 0 : 1) : meter.power;
      const one = !!putt?.oneStep;
      if (one !== lastOne) {
        lastOne = one;
        card.classList.toggle(`one`, one);
        setText(el.step1, one ? `Hold · release to putt` : `Hold · power`);
        lastStep = -1;
      }
      if (!!putt !== lastPutt) {
        lastPutt = !!putt;
        card.classList.toggle(`putt`, lastPutt);
        el.unit.textContent = putt ? `m putt` : `% power`;
        lastCarry = NaN;
      }
      // the readout: a putt's roll in metres (tenths), else the power in per cent
      const pw = putt ? (power * putt.range).toFixed(1) : String(Math.round(power * 100));
      if (pw !== lastPower) {
        lastPower = pw;
        el.power.textContent = pw;
      }
      if (putt) {
        // the putt's power bar: the fill, the overswing zone, the pin mark (flat-green strength)
        const fill = Math.round((power / MAX_POWER) * 1000) / 10;
        if (fill !== lastFill) {
          lastFill = fill;
          el.fill.style.width = `${fill}%`;
        }
        const pin = Math.round((putt.pin / MAX_POWER) * 1000) / 10;
        if (pin !== lastPin) {
          lastPin = pin;
          el.pin.style.left = `${pin}%`;
          el.pin.classList.toggle(`flip`, pin > 70);
          el.over.style.left = `${(100 / MAX_POWER).toFixed(1)}%`;
        }
      }
      // the carry as shown: tenths under 10 m, whole metres beyond; NaN for none. A putt
      // shows the distance to the hole there instead.
      const shownCarry = putt ? putt.dist : carry;
      const c = shownCarry == null ? NaN : shownCarry < 10 ? Math.round(shownCarry * 10) : Math.round(shownCarry) * 10;
      if (!(c === lastCarry || (c !== c && lastCarry !== lastCarry))) {
        lastCarry = c;
        el.carry.textContent = shownCarry == null ? `` : `${putt ? `hole ` : ``}${shownCarry.toFixed(+(shownCarry < 10))} m`;
      }
      if (meter.marker !== lastMarker) {
        lastMarker = meter.marker;
        el.marker.style.left = `${((meter.marker + 1) / 2) * 100}%`;
      }
      if (!!holding !== lastHolding) {
        lastHolding = !!holding;
        button.classList.toggle(`holding`, lastHolding);
      }
      const { step, label, prompt, cls } = swingText({ flow, meter: state, power, putting, putt: !!putt, feel, nearBall });
      // the flyover: no power reading (the meter has not started), the panel says what it is
      card.classList.toggle(`fly`, flow === `flyover` || flow === `roam`);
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
    setKeys(text) {
      const k = $(`keys`);
      setText(k, text);
      k.classList.toggle(`hidden`, !text);
    },
    banner(text, seconds = 2) {
      const b = $(`banner`);
      b.textContent = text;
      // an empty banner clears the one showing (a new hole: the last hole's word is done)
      b.classList.toggle(`hidden`, !text);
      clearTimeout(bannerTimer);
      bannerTimer = setTimeout(() => b.classList.add(`hidden`), seconds * 1e3);
    },
    scorecard(on, card, current = 0) {
      $(`scorecard`).classList.toggle(`hidden`, !on);
      if (!on || !card) return;
      const row = (id: string, head: string, cells: { text: string; cls?: string }[]) => {
        const tr = $(id);
        tr.replaceChildren();
        const th = document.createElement(`th`);
        th.textContent = head;
        tr.appendChild(th);
        for (const c of cells) {
          const td = document.createElement(id === `sc-holes` ? `th` : `td`);
          td.textContent = c.text;
          if (c.cls) td.className = c.cls;
          tr.appendChild(td);
        }
      };
      const now = (i: number) => (i === current ? `now` : ``);
      row(`sc-holes`, `Hole`, [...card.holes.map((h, i) => ({ text: String(h.number), cls: now(i) })), { text: `Total`, cls: `total` }]);
      row(`sc-pars`, `Par`, [...card.holes.map((h, i) => ({ text: String(h.par), cls: now(i) })), { text: String(card.par), cls: `total` }]);
      row(`sc-scores`, `Score`, [
        ...card.holes.map((h, i) => ({
          text: h.strokes === null ? `–` : String(h.strokes),
          // under par ringed, over par boxed, as on a paper card
          cls: `${now(i)} ${h.toPar === null ? `` : h.toPar < 0 ? `under` : h.toPar > 0 ? `over` : ``}`.trim(),
        })),
        { text: card.played ? String(card.strokes) : `–`, cls: `total` },
      ]);
      row(`sc-names`, ``, [
        ...card.holes.map((h, i) => ({ text: h.result ? h.result.replace(`!`, ``) : ``, cls: now(i) })),
        { text: card.played ? toParText(card.toPar) : ``, cls: `total` },
      ]);
      const done = card.holes[current],
        // after the last hole the round is over (even one started further in with ?hole=)
        final = current === card.holes.length - 1;
      setText($(`sc-title`), final ? `Final card` : `Scorecard · hole ${done.number} of ${card.holes.length}`);
      setText($(`sc-result`), done.result ?? ``);
      setText(
        $(`sc-total`),
        final && card.finished
          ? `Round: ${card.strokes} strokes, ${toParText(card.toPar)} against par ${card.par}`
          : `Total ${card.strokes} after ${card.played} ${card.played === 1 ? `hole` : `holes`}, ${toParText(card.toPar)}`,
      );
      setText($(`replay`), final ? `Play again` : `Next hole`);
    },
    replaying(on) {
      $(`replay-tag`).classList.toggle(`hidden`, !on);
    },
    holeLoading(info) {
      $(`hole-load`).classList.toggle(`hidden`, !info);
      if (!info) return;
      setText($(`hl-hole`), `Hole ${info.number}`);
      setText($(`hl-par`), `Par ${info.par}`);
      $(`hl-bar`).style.width = `${Math.round(info.progress * 100)}%`;
    },
    setDifficulty(d) {
      $(`diff-casual`).setAttribute(`aria-pressed`, String(d === `casual`));
      $(`diff-real`).setAttribute(`aria-pressed`, String(d === `real`));
      document.getElementById(`diff-arcade`)?.setAttribute(`aria-pressed`, String(d === `arcade`));
      setText(
        $(`diff-note`),
        d === `casual` ? `Big cup, gimmes, one-press putts` : d === `real` ? `Real cup, no gimmes, accuracy tap on putts` : ARCADE_PITCH,
      );
      document.body.dataset.difficulty = d;
      // the card's line over the name: the course, or Arcade's generated run
      const cap = document.getElementById(`title-cap`);
      if (cap) setText(cap, d === `arcade` ? `Arcade · nine new holes` : `The Three Holes`);
      lastCasual = d !== `real`;
      keyLines();
    },
    courseFacts(holes, par, metres) {
      setText($(`t-holes`), String(holes));
      setText($(`t-par`), String(par));
      setText($(`t-metres`), String(Math.round(metres / 10) * 10));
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
