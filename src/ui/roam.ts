// Arcade's walk on the page (the walk branch's HUD; styles in roam.css): the hole's pace bar (a
// day from dawn to dusk: the sun moves as the player dawdles, red once the pressure is on), the
// To ball and Bag buttons, the touch stick (drag on the left to walk; pushed to its edge, run),
// the pickup toasts, and the bag (inventory) panel: the clubs with their durability and
// upgrades, the special balls to choose from, a repair kit's choice of club. Reads the session
// and calls its actions; never changes the game itself.
import './roam.css';
import { CONFIG } from '../config';
import { item } from '../game/arcade/items';
import { wearState } from '../game/arcade/modifiers';
import { dayFraction } from '../game/roam';
import type { Session } from '../game/session';
import { currentHintLabels } from '../input/hub';

const P = CONFIG[`arcade.walk`].pickups;

/** The special balls' colours (the bag's dots, the balls lying in the rough, the split's). */
export const BALL_COLOURS: Record<string, string> = {
  'ball-sticky': `#6bd66b`,
  'ball-bouncy': `#ff6fb5`,
  'ball-heavy': `#7d8790`,
  'ball-homing': `#47d7ff`,
  'ball-boom': `#ff5a36`,
  'ball-ghost': `#d9e6ff`,
  'ball-split': `#ffd84a`,
};

export interface RoamUi {
  /** This step's readings. */
  update(): void;
  /** The bag opens or closes (I, the button). */
  toggleInventory(open?: boolean): void;
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': `&amp;`, '<': `&lt;`, '>': `&gt;`, '"': `&quot;` })[c]!);
const setText = (e: HTMLElement, text: string) => {
  if (e.textContent !== text) e.textContent = text;
};

/** The touch stick's push: the input layer takes it (x right, y forward, up to 1). */
export type StickSink = (x: number, y: number) => void;

export function createRoamUi(session: Session, stick: StickSink): RoamUi {
  const hud = document.getElementById(`hud`) ?? document.body;
  const make = (tag: string, id: string, cls = ``, html = ``): HTMLElement => {
    const e = document.createElement(tag);
    e.id = id;
    if (cls) e.className = cls;
    e.innerHTML = html;
    return e;
  };

  // ---- the pace bar ----
  const pace = make(`div`, `roam-pace`, `paper`, `<div class="cap"><span>Pace</span><b></b></div><div class="track"><span class="sun"></span></div>`);
  pace.setAttribute(`role`, `meter`);
  pace.setAttribute(`aria-label`, `Pace`);
  const paceNote = pace.querySelector<HTMLElement>(`.cap b`)!,
    sun = pace.querySelector<HTMLElement>(`.sun`)!;
  hud.appendChild(pace);

  // ---- To ball and the bag ----
  const actions = make(`div`, `roam-actions`, ``, `<button id="to-ball" type="button">To ball<span class="key"></span></button><button id="bag-btn" type="button">Bag<span class="key"></span><span class="dot" hidden></span></button>`);
  hud.appendChild(actions);
  const toBallKey = actions.querySelector<HTMLElement>(`#to-ball .key`)!,
    bagKey = actions.querySelector<HTMLElement>(`#bag-btn .key`)!,
    bagDot = actions.querySelector<HTMLElement>(`#bag-btn .dot`)!;
  actions.addEventListener(`pointerdown`, e => e.stopPropagation());
  actions.querySelector(`#to-ball`)!.addEventListener(`click`, e => {
    (e.currentTarget as HTMLElement).blur();
    session.toBall();
  });
  actions.querySelector(`#bag-btn`)!.addEventListener(`click`, e => {
    (e.currentTarget as HTMLElement).blur();
    ui.toggleInventory();
  });

  // ---- the touch stick: drag from it to walk ----
  const pad = make(`div`, `roam-stick`, ``, `<i></i>`);
  pad.setAttribute(`aria-label`, `Walk`);
  hud.appendChild(pad);
  const knob = pad.querySelector<HTMLElement>(`i`)!;
  let finger: number | null = null;
  const moveStick = (e: PointerEvent) => {
    const r = pad.getBoundingClientRect(),
      R = r.width / 2,
      dx = (e.clientX - (r.left + R)) / R,
      dy = (e.clientY - (r.top + R)) / R,
      l = Math.hypot(dx, dy),
      k = l > 1 ? 1 / l : 1;
    knob.style.transform = `translate(${dx * k * R * 0.6}px, ${dy * k * R * 0.6}px)`;
    stick(dx * k, -dy * k);
  };
  pad.addEventListener(`pointerdown`, e => {
    e.preventDefault();
    e.stopPropagation();
    if (finger !== null) return;
    finger = e.pointerId;
    try {
      pad.setPointerCapture(e.pointerId);
    } catch {
      // a synthetic pointer cannot be captured
    }
    moveStick(e);
  });
  pad.addEventListener(`pointermove`, e => {
    if (e.pointerId === finger) moveStick(e);
  });
  const letGo = (e: PointerEvent) => {
    if (e.pointerId !== finger) return;
    finger = null;
    knob.style.transform = ``;
    stick(0, 0);
  };
  for (const t of [`pointerup`, `pointercancel`, `lostpointercapture`] as const) pad.addEventListener(t, letGo);

  // ---- toasts ----
  const toasts = make(`div`, `roam-toasts`);
  toasts.setAttribute(`role`, `status`);
  toasts.setAttribute(`aria-live`, `polite`);
  document.body.appendChild(toasts);
  function toast(text: string, kind: string): void {
    const t = document.createElement(`div`);
    t.className = `roam-toast ${kind}`;
    t.textContent = text;
    toasts.appendChild(t);
    while (toasts.children.length > 3) toasts.firstElementChild!.remove();
    setTimeout(() => t.classList.add(`out`), P.toastSeconds * 1000);
    setTimeout(() => t.remove(), P.toastSeconds * 1000 + 450);
  }

  // ---- the bag ----
  const inv = make(`div`, `inventory`, `paper`);
  inv.setAttribute(`role`, `dialog`);
  inv.setAttribute(`aria-label`, `Bag`);
  document.body.appendChild(inv);
  let open = false,
    drawn = ``;
  inv.addEventListener(`pointerdown`, e => e.stopPropagation());
  inv.addEventListener(`click`, e => {
    const t = e.target as HTMLElement,
      b = t.closest<HTMLElement>(`button`);
    if (!b) return;
    b.blur();
    if (b.dataset.close !== undefined) ui.toggleInventory(false);
    else if (b.dataset.ball !== undefined) session.selectBall(b.dataset.ball || null);
    else if (b.dataset.repair !== undefined) session.chooseRepair(Number(b.dataset.repair));
  });

  function drawInventory(): void {
    const r = session.run;
    if (!r) {
      inv.innerHTML = `<h3>Bag<button type="button" data-close aria-label="Close">×</button></h3><p class="unit">No run: nothing in the bag.</p>`;
      return;
    }
    const can = session.canChooseBall(),
      clubs = r.bag
        .map(c => {
          const st = wearState(c.durability),
            ups = c.upgrades.map(u => item(u).name).join(`, `);
          return `<div class="club"><span>${esc(item(c.itemId).name)}</span><span class="bar" data-state="${st}"><i style="width:${Math.max(0, Math.min(100, c.durability))}%"></i></span><span class="num">${Math.round(c.durability)}</span>${ups ? `<span class="ups">${esc(ups)}</span>` : ``}</div>`;
        })
        .join(``),
      owned = Object.keys(r.balls)
        .filter(id => r.balls[id] > 0)
        .sort(),
      balls =
        `<button type="button" class="ball" data-ball="" aria-pressed="${r.activeBall === null}"${can ? `` : ` disabled`}><i style="background:#fff"></i>Normal</button>` +
        owned
          .map(
            id =>
              `<button type="button" class="ball" data-ball="${id}" aria-pressed="${r.activeBall === id}"${can ? `` : ` disabled`} title="${esc(item(id).text)}"><i style="background:${BALL_COLOURS[id] ?? `#ccc`}"></i>${esc(item(id).name.replace(/ Ball$/, ``))} ×${r.balls[id]}</button>`,
          )
          .join(``),
      repair =
        session.repairWaiting > 0
          ? `<div class="repair">Repair kit${session.repairWaiting > 1 ? ` ×${session.repairWaiting}` : ``}: +${P.repair} to which club? <span class="unit">(else the most worn)</span><br>${r.bag
              .map((c, i) => (c.durability < CONFIG[`arcade.items`].durability ? `<button type="button" data-repair="${i}">${esc(item(c.itemId).name)} (${Math.round(c.durability)})</button>` : ``))
              .join(``)}</div>`
          : ``,
      runUps = r.upgrades.length ? `<div class="sec">Upgrades</div><div class="ups-run">${esc(r.upgrades.map(u => item(u).name).join(`, `))}</div>` : ``;
    inv.innerHTML =
      `<h3>Bag<button type="button" data-close aria-label="Close">×</button></h3>` +
      `<div class="unit">${r.coins} coins · bank ${r.bank}</div>` +
      repair +
      `<div class="sec">Clubs</div>${clubs}` +
      `<div class="sec">Special balls${can ? `` : ` · choose at the ball`}</div><div class="balls">${balls}</div>` +
      runUps;
  }

  session.on(e => {
    if (e.type === `pickup`) toast(e.text, e.kind);
    if (e.type === `course`) ui.toggleInventory(false);
  });
  addEventListener(`golf:inventory`, () => ui.toggleInventory());

  let lastPace = ``,
    lastKeys = ``;
  const ui: RoamUi = {
    toggleInventory(want) {
      open = want ?? !open;
      if (open && !session.run && session.rules.difficulty !== `arcade`) open = false;
      inv.classList.toggle(`open`, open);
      drawn = ``;
      document.body.dataset.inventory = open ? `1` : `0`;
    },
    update() {
      const arcade = session.rules.difficulty === `arcade`;
      if (!arcade) {
        if (open) ui.toggleInventory(false);
        return;
      }
      // the pace bar: the sun across the hole's day; late once the pressure is on
      const day = dayFraction(session.paceT, session.hole.par),
        pressure = session.pressure,
        key = `${day.toFixed(3)}|${pressure > 0}`;
      if (key !== lastPace) {
        lastPace = key;
        sun.style.left = `${(day * 100).toFixed(1)}%`;
        pace.classList.toggle(`late`, pressure > 0);
        setText(paceNote, pressure >= 0.999 ? `Dusk!` : pressure > 0 ? `Getting late` : ``);
        pace.setAttribute(`aria-valuenow`, String(Math.round(day * 100)));
      }
      const L = currentHintLabels(),
        keys = `${L.toBall}|${L.inventory}|${L.pad}`;
      if (keys !== lastKeys) {
        lastKeys = keys;
        setText(toBallKey, L.toBall);
        setText(bagKey, L.inventory);
      }
      bagDot.hidden = session.repairWaiting <= 0;
      setText(bagDot, String(session.repairWaiting));
      if (open) {
        const r = session.run,
          sig = JSON.stringify([r?.bag, r?.balls, r?.activeBall, r?.upgrades, r?.coins, session.repairWaiting, session.canChooseBall()]);
        if (sig !== drawn) {
          drawn = sig;
          drawInventory();
        }
      }
    },
  };
  return ui;
}
