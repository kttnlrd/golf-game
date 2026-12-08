// Arcade's HTML (styles in arcade.css): on the title, the run's kind (a random run or today's
// daily run), its line (seed, starting bag, run stats) and Continue run; in play, the run strip (act, hole, bank, coins, the special ball)
// and the club card's durability bar; the draft and the pro shop; the run's end. Built here,
// so index.html only gains the Arcade button. Writes only; view/arcade.ts says what to show.
import './arcade.css';
import { item } from '../game/arcade/items';
import type { MetaSave } from '../game/arcade/meta';
import type { WearState } from '../game/arcade/modifiers';
import { describeOffer, rerollCost } from '../game/arcade/offers';
import { actName, runScore, type RunState } from '../game/arcade/run';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, html = ``): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (html) e.innerHTML = html;
  return e;
};
const setText = (e: HTMLElement, text: string) => {
  if (e.textContent !== text) e.textContent = text;
};
/** A clicked menu button lets go of the focus, so the keys after it are the action layer's
 * (Space on a focused button would click it again). */
const blur = () => (document.activeElement as HTMLElement | null)?.blur?.();
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': `&amp;`, '<': `&lt;`, '>': `&gt;`, '"': `&quot;` })[c]!);

export interface ArcadeUiActions {
  /** Offer i in the draft or the shop (the shop's last button is Leave). */
  choose(i: number): void;
  reroll(): void;
  leave(): void;
  /** New run (false) or Retry seed (true) on the end card. */
  newRun(sameSeed: boolean): void;
  /** The title's starting bag button. */
  cycleBag(): void;
  /** The title's run kind: a random run (false) or today's daily run (true). */
  setDaily(daily: boolean): void;
  continueRun(): void;
  /** The strip's ball button. */
  cycleBall(): void;
}

export interface ArcadeUi {
  /** The title's run line: the run's kind (daily: today's day, else null), the seed, the bag,
   * the meta (today's daily best); Continue run (null: none). */
  title(info: { seed: number; daily: string | null; dailyBest: number | null; bag: string; bags: number; meta: MetaSave; cont: number | null }): void;
  /** The run strip in play (null hides it); boss: the hole is its act's boss hole. */
  strip(run: RunState | null, boss?: boolean): void;
  /** The club card's durability (null hides the bar). */
  wear(info: { durability: number; state: WearState } | null): void;
  /** The draft or the shop over the view (null hides it). */
  menu(kind: 'draft' | 'shop' | null, run?: RunState, selected?: number): void;
  /** The run's end (null hides it). */
  end(kind: 'over' | 'won' | null, run?: RunState, selected?: number, unlocks?: string[]): void;
}

export function createArcadeUi(act: ArcadeUiActions): ArcadeUi {
  // ---- the title ----
  const titleBox = el(
    `div`,
    { id: `arcade-title` },
    `<div id="arcade-kind" role="group" aria-label="Run"><button id="arcade-random" class="seg" type="button" aria-pressed="true">Random run</button><button id="arcade-daily" class="seg" type="button" aria-pressed="false">Daily run</button></div>` +
      `<p id="arcade-seed" class="unit"></p><button id="arcade-bag" class="secondary" type="button"></button><p id="arcade-meta" class="unit"></p>`,
  );
  document.getElementById(`diff-note`)?.insertAdjacentElement(`afterend`, titleBox);
  const cont = el(`button`, { id: `continue-run`, class: `secondary hidden`, type: `button` });
  document.getElementById(`play`)?.insertAdjacentElement(`afterend`, cont);
  const stop = (e: Event) => {
    e.stopPropagation();
  };
  titleBox.querySelector(`#arcade-bag`)!.addEventListener(`click`, e => {
    stop(e);
    act.cycleBag();
  });
  cont.addEventListener(`click`, e => {
    stop(e);
    act.continueRun();
  });
  for (const [id, daily] of [[`#arcade-random`, false], [`#arcade-daily`, true]] as const)
    titleBox.querySelector(id)!.addEventListener(`click`, e => {
      stop(e);
      act.setDaily(daily);
    });
  // Enter or Space on a focused title button is its own click, not Tee off
  for (const b of [cont, titleBox.querySelector(`#arcade-bag`)!, titleBox.querySelector(`#arcade-random`)!, titleBox.querySelector(`#arcade-daily`)!])
    b.addEventListener(`keydown`, e => {
      const k = (e as KeyboardEvent).code;
      if (k === `Enter` || k === `NumpadEnter` || k === `Space`) {
        e.stopPropagation();
        e.preventDefault();
        if (!(e as KeyboardEvent).repeat) (b as HTMLElement).click();
      }
    });

  // ---- the run strip and the durability bar ----
  const strip = el(`div`, { id: `run-strip`, class: `paper hidden` });
  document.getElementById(`hud`)?.appendChild(strip);
  strip.addEventListener(`pointerdown`, e => e.stopPropagation());
  strip.addEventListener(`click`, e => {
    if ((e.target as HTMLElement).closest(`#ball-btn`)) {
      act.cycleBall();
      (e.target as HTMLElement).blur();
    }
  });
  const wearBar = el(`div`, { id: `club-wear`, role: `meter`, 'aria-label': `Durability` }, `<i></i>`),
    wearText = el(`div`, { id: `club-wear-text` });
  const clubMid = document.getElementById(`club-name`)?.parentElement;
  clubMid?.append(wearBar, wearText);

  // ---- the draft and the shop ----
  const menu = el(
    `div`,
    { id: `arcade-menu`, class: `overlay hidden` },
    `<div class="paper sheet"><div id="am-title" class="cap"></div><p id="am-sub" class="unit"></p><div id="am-offers"></div>
     <div class="am-buttons"><button id="am-reroll" class="secondary" type="button"></button><button id="am-leave" class="secondary" type="button"></button></div>
     <p id="am-keys" class="unit kbd-only">← → choose · Space or Enter take · U reroll</p></div>`,
  );
  document.body.appendChild(menu);
  const offers = menu.querySelector<HTMLElement>(`#am-offers`)!;
  offers.addEventListener(`click`, e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>(`.am-offer`);
    blur();
    if (b && !b.hasAttribute(`disabled`)) act.choose(Number(b.dataset.i));
  });
  menu.querySelector(`#am-reroll`)!.addEventListener(`click`, () => (blur(), act.reroll()));
  menu.querySelector(`#am-leave`)!.addEventListener(`click`, () => (blur(), act.leave()));

  // ---- the run's end ----
  const end = el(
    `div`,
    { id: `arcade-end`, class: `overlay hidden` },
    `<div class="paper sheet"><div id="ae-title" class="cap"></div><h2 id="ae-score"></h2><p id="ae-sub" class="unit"></p>
     <table id="ae-holes"></table><p id="ae-unlocks" class="unit"></p>
     <div class="ae-buttons"><button id="ae-new" class="primary" type="button">New run</button><button id="ae-retry" class="secondary" type="button">Retry seed</button></div></div>`,
  );
  document.body.appendChild(end);
  end.querySelector(`#ae-new`)!.addEventListener(`click`, () => (blur(), act.newRun(false)));
  end.querySelector(`#ae-retry`)!.addEventListener(`click`, () => (blur(), act.newRun(true)));

  let lastMenu = ``,
    lastStrip = ``;
  return {
    title({ seed, daily, dailyBest, bag, bags, meta, cont: hole }) {
      titleBox.querySelector(`#arcade-random`)!.setAttribute(`aria-pressed`, String(!daily));
      titleBox.querySelector(`#arcade-daily`)!.setAttribute(`aria-pressed`, String(!!daily));
      setText(titleBox.querySelector<HTMLElement>(`#arcade-seed`)!, daily ? `Daily ${daily} · seed ${seed} · today's best ${dailyBest ?? `–`}` : `Seed ${seed}`);
      const b = titleBox.querySelector<HTMLElement>(`#arcade-bag`)!;
      setText(b, bags > 1 ? `Bag: ${bag} ›` : `Bag: ${bag}`);
      b.toggleAttribute(`disabled`, bags <= 1);
      setText(
        titleBox.querySelector<HTMLElement>(`#arcade-meta`)!,
        `Runs ${meta.runs} · Wins ${meta.wins} · Best ${meta.bestScore ?? `–`} · Dailies ${Object.keys(meta.daily).length}`,
      );
      cont.classList.toggle(`hidden`, hole === null);
      if (hole !== null) setText(cont, `Continue run · hole ${hole}`);
    },
    strip(run, boss = false) {
      strip.classList.toggle(`hidden`, !run);
      if (!run) return;
      const ball = run.activeBall ? `${item(run.activeBall).name.replace(/ Ball$/, ``)} ×${run.balls[run.activeBall]}` : `Normal`,
        owned = Object.values(run.balls).reduce((a, b) => a + b, 0),
        html =
          `<span>${run.daily ? `Daily · ` : ``}${esc(actName(run.act))} · Hole<b>${run.holeNumber}/9</b></span>` +
          (boss ? `<span id="rs-boss" class="boss">Boss hole</span>` : ``) +
          `<span class="${run.bank <= 3 ? `low` : ``}">Bank<b id="rs-bank">${run.bank}</b></span>` +
          `<span>Coins<b id="rs-coins">${run.coins}</b></span>` +
          `<button id="ball-btn" type="button" title="Special ball (B)">Ball: ${esc(ball)}${owned ? `` : ``}</button>`;
      if (html !== lastStrip) {
        strip.innerHTML = html;
        lastStrip = html;
      }
    },
    wear(info) {
      wearBar.classList.toggle(`hidden`, !info);
      wearText.classList.toggle(`hidden`, !info);
      if (!info) return;
      wearBar.dataset.state = info.state;
      wearBar.setAttribute(`aria-valuenow`, String(Math.round(info.durability)));
      wearBar.querySelector<HTMLElement>(`i`)!.style.width = `${Math.max(0, Math.min(100, info.durability))}%`;
      setText(wearText, info.state === `cracked` ? `Cracked` : info.state === `worn` ? `Worn` : ``);
    },
    menu(kind, run, selected = 0) {
      menu.classList.toggle(`hidden`, !kind || !run);
      if (!kind || !run) {
        lastMenu = ``;
        return;
      }
      const list = run.offers ?? [],
        key = JSON.stringify([kind, list, selected, run.coins, run.rerolls, run.bag.length]);
      if (key === lastMenu) return;
      lastMenu = key;
      setText(menu.querySelector<HTMLElement>(`#am-title`)!, kind === `draft` ? `Draft · pick 1 of ${list.length}` : `Pro shop · end of ${actName(run.act)}`);
      setText(menu.querySelector<HTMLElement>(`#am-sub`)!, `Bank ${run.bank} · Coins ${run.coins} · Hole ${run.holeNumber} of 9 done`);
      offers.innerHTML = list
        .map((o, i) => {
          const d = describeOffer(run, o),
            tag = d.rarity ?? (o.kind === `repair` ? `repair` : `bank`),
            price = kind === `shop` ? (o.sold ? `Sold` : `${o.price} coins`) : ``,
            off = kind === `shop` && (o.sold || run.coins < o.price || (o.kind === `club` && run.bag.length >= 5));
          return `<button id="am-offer-${i}" class="am-offer ${d.rarity ?? ``}" data-i="${i}" type="button" aria-selected="${i === selected}"${off ? ` disabled` : ``}>
            <span class="tag">${esc(o.kind)} · ${esc(tag)}</span><b>${esc(d.title)}</b><span class="unit">${esc(d.text)}</span><span class="unit">${esc(price)}</span></button>`;
        })
        .join(``);
      const reroll = menu.querySelector<HTMLElement>(`#am-reroll`)!,
        leave = menu.querySelector<HTMLElement>(`#am-leave`)!,
        cost = rerollCost(run);
      setText(reroll, `Reroll · ${cost} coins`);
      reroll.toggleAttribute(`disabled`, run.coins < cost);
      setText(leave, kind === `shop` ? `Leave shop` : `Skip`);
      leave.setAttribute(`aria-selected`, String(kind === `shop` && selected === list.length));
      setText(menu.querySelector<HTMLElement>(`#am-keys`)!, kind === `shop` ? `← → choose · Space or Enter buy · U reroll · Esc leave` : `← → choose · Space or Enter take · U reroll`);
    },
    end(kind, run, selected = 0, unlocks = []) {
      end.classList.toggle(`hidden`, !kind || !run);
      if (!kind || !run) return;
      setText(end.querySelector<HTMLElement>(`#ae-title`)!, kind === `won` ? `Run won · seed ${run.seed}` : `Run over · seed ${run.seed}`);
      setText(end.querySelector<HTMLElement>(`#ae-score`)!, `Score ${runScore(run)}`);
      setText(
        end.querySelector<HTMLElement>(`#ae-sub`)!,
        `${kind === `won` ? `All nine holes` : run.overReason === `putter` ? `The putter broke with no spare` : `The bank ran dry on hole ${run.holeNumber}`} · bank ${run.bank} + coins ${run.coins} + style ${run.style}`,
      );
      const h = run.history;
      end.querySelector<HTMLElement>(`#ae-holes`)!.innerHTML = h.length
        ? `<tr><th>Hole</th>${h.map(x => `<td>${x.hole}</td>`).join(``)}</tr><tr><th>Par</th>${h.map(x => `<td>${x.par}</td>`).join(``)}</tr>` +
          `<tr><th>Score</th>${h.map(x => `<td>${x.strokes}</td>`).join(``)}</tr><tr><th>Bank</th>${h.map(x => `<td>${x.bank > 0 ? `+` : ``}${x.bank}</td>`).join(``)}</tr>`
        : ``;
      setText(end.querySelector<HTMLElement>(`#ae-unlocks`)!, unlocks.length ? `Unlocked: ${unlocks.join(`, `)}` : ``);
      end.querySelector(`#ae-new`)!.setAttribute(`aria-selected`, String(selected === 0));
      end.querySelector(`#ae-retry`)!.setAttribute(`aria-selected`, String(selected === 1));
    },
  };
}
