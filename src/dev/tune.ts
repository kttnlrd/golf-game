// The tweak panel (lil-gui), on the dev server only: main.ts imports this behind
// import.meta.env.DEV, so `npm run dev` has it and no build does (vite drops the branch and
// lil-gui with it). The backquote key (left of 1), or ?tune in the address, opens it. Each
// number in the physics (aero, bounce, shot), camera, meter, accuracy and wind sections of
// data/config.json gets a slider; the game reads those objects at use, so a change applies
// at once (the camera's field of view and the shot preview are refreshed through the `tune`
// event). Save copies the changed values as a block to paste to Claude, who writes them
// into data/config.json; Reset puts back the file's values. Values the game derives once at
// load (air density, surface roll rates, ball size) are not offered.
import GUI from 'lil-gui';
import { CONFIG } from '../config';

type Section = Record<string, unknown>;

const SECTIONS: Record<string, string[]> = {
  physics: [`aero`, `bounce`, `shot`],
  camera: [`camera`],
  meter: [`meter`, `accuracy`],
  wind: [`wind`],
};

/** A slider's range around a value: 0 to 3x for positive, mirrored for negative. */
function range(v: number): [number, number, number] {
  if (v === 0) return [0, 1, 0.01];
  const lo = v > 0 ? 0 : v * 3,
    hi = v > 0 ? v * 3 : 0,
    step = Math.pow(10, Math.floor(Math.log10(Math.abs(v))) - 2);
  return [lo, hi, step];
}

export function openTune(): void {
  const cfg = CONFIG as unknown as Record<string, Section>,
    base: Record<string, number> = {},
    gui = new GUI({ title: 'Tune · ` to close' }),
    changed = (key: string) => dispatchEvent(new CustomEvent(`tune`, { detail: { key } }));
  gui.domElement.id = `tune`;
  for (const [title, names] of Object.entries(SECTIONS)) {
    const folder = gui.addFolder(title);
    for (const name of names) {
      const section = cfg[name],
        sub = names.length > 1 ? folder.addFolder(name) : folder;
      for (const [k, v] of Object.entries(section)) {
        if (typeof v !== `number`) continue;
        base[`${name}.${k}`] = v;
        const [lo, hi, step] = range(v);
        sub.add(section, k, lo, hi, step).onChange(() => changed(`${name}.${k}`));
      }
      if (sub !== folder) sub.close();
    }
  }
  const block = () =>
    Object.entries(base)
      .filter(([key, was]) => {
        const [s, k] = key.split(`.`);
        return cfg[s][k] !== was;
      })
      .map(([key, was]) => {
        const [s, k] = key.split(`.`);
        return `${key} ${was} → ${cfg[s][k]}`;
      });
  gui.add(
    {
      save() {
        const lines = block(),
          text = lines.length ? [`Tuned in the panel: golf`, ...lines].join(`\n`) : ``;
        if (!text) return void alert(`Nothing differs from data/config.json.`);
        navigator.clipboard?.writeText(text).then(
          () => alert(`Copied: paste it to Claude and say keep.\n\n${text}`),
          () => prompt(`Copy this, then paste it to Claude:`, text),
        );
      },
    },
    `save`,
  ).name(`Save (copy changes)`);
  gui.add(
    {
      reset() {
        for (const [key, was] of Object.entries(base)) {
          const [s, k] = key.split(`.`);
          cfg[s][k] = was;
        }
        gui.controllersRecursive().forEach(c => c.updateDisplay());
        changed(`*`);
      },
    },
    `reset`,
  ).name(`Reset`);
  // keys typed in the panel stay out of the game
  gui.domElement.addEventListener(`keydown`, e => e.stopPropagation());
  let open = new URLSearchParams(location.search).has(`tune`);
  gui.show(open);
  addEventListener(
    `keydown`,
    e => {
      if (e.code === `Backquote` && !e.repeat) {
        e.preventDefault();
        open = !open;
        gui.show(open);
      }
    },
    true,
  );
}
