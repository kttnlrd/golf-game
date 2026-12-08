// The unplayable-ball button (eng/physics item 4): shown at address only where the lie is
// unplayable-eligible (game/rules.ts unplayableEligible: in a bunker, among the trees). The
// unplayable action (U or pad X, through the input layer: toggle) or the button opens the
// relief options; while open, 1 to 4 or a click takes one, Escape or U closes them.
// Self-contained DOM with its own styles, so it adds nothing to hud.ts or styles.css.

/** An option as the menu shows it. */
export interface UnplayableChoice {
  label: string;
}

export interface UnplayableUi {
  /** Show the button with these options, or hide it (null). Re-showing the same list keeps the menu's state. */
  show(options: readonly UnplayableChoice[] | null): void;
  /** Whether the button is on screen. */
  readonly visible: boolean;
  /** Opens or closes the options (the unplayable action), when the button is on screen. */
  toggle(): void;
}

const STYLE = `
#unplayable { position: absolute; left: calc(max(12px, env(safe-area-inset-left))); bottom: calc(max(12px, env(safe-area-inset-bottom)) + 150px);
  display: none; flex-direction: column; align-items: flex-start; gap: 6px; z-index: 20; font: 15px/1.2 system-ui, sans-serif; }
#unplayable button { min-height: 44px; min-width: 44px; padding: 0 14px; border-radius: 10px; border: 1px solid rgba(255,255,255,.35);
  background: rgba(20,32,24,.78); color: #f4f1e8; cursor: pointer; text-align: left; font: inherit; }
#unplayable button:hover, #unplayable button:focus-visible { background: rgba(40,64,48,.9); }
#unplayable .key { opacity: .7; margin-right: 8px; font-size: 13px; }
#unplayable .menu { display: none; flex-direction: column; gap: 6px; }
#unplayable.open .menu { display: flex; }
`;

/** Builds the button and its menu; `choose(i)` is called with the option's index. */
export function createUnplayable(choose: (index: number) => void, parent: HTMLElement = document.body): UnplayableUi {
  const style = document.createElement(`style`);
  style.textContent = STYLE;
  document.head.appendChild(style);
  const root = document.createElement(`div`),
    toggle = document.createElement(`button`),
    menu = document.createElement(`div`);
  root.id = `unplayable`;
  menu.className = `menu`;
  toggle.type = `button`;
  toggle.innerHTML = `<span class="key">U</span>Unplayable`;
  toggle.setAttribute(`aria-expanded`, `false`);
  root.append(toggle, menu);
  parent.appendChild(root);

  let options: readonly UnplayableChoice[] | null = null,
    shownKey = ``;
  const setOpen = (open: boolean): void => {
    root.classList.toggle(`open`, open);
    toggle.setAttribute(`aria-expanded`, String(open));
  };
  const pick = (i: number): void => {
    if (!options || i < 0 || i >= options.length) return;
    setOpen(false);
    choose(i);
  };
  toggle.addEventListener(`click`, e => {
    setOpen(!root.classList.contains(`open`));
    (e.currentTarget as HTMLElement).blur();
  });
  // pointer events on the menu must not reach the 3D view (a tap there would swing)
  root.addEventListener(`pointerdown`, e => e.stopPropagation());
  window.addEventListener(`keydown`, e => {
    if (!options || e.repeat) return;
    if (e.code === `Escape`) setOpen(false);
    else if (root.classList.contains(`open`) && /^(Digit|Numpad)[1-9]$/.test(e.code)) pick(Number(e.code.slice(-1)) - 1);
  });

  return {
    show(next) {
      const key = next ? next.map(o => o.label).join(`|`) : ``;
      if (key === shownKey) return;
      shownKey = key;
      options = next;
      setOpen(false);
      root.style.display = next ? `flex` : `none`;
      menu.replaceChildren(
        ...(next ?? []).map((o, i) => {
          const b = document.createElement(`button`);
          b.type = `button`;
          b.innerHTML = `<span class="key">${i + 1}</span>`;
          b.append(o.label);
          b.addEventListener(`click`, () => pick(i));
          return b;
        }),
      );
    },
    get visible() {
      return options !== null;
    },
    toggle() {
      if (options) setOpen(!root.classList.contains(`open`));
    },
  };
}
