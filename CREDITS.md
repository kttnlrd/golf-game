# Credits

## Libraries

| Library | Version | Licence | Copyright | Used for |
|---|---|---|---|---|
| [three.js](https://threejs.org) | 0.187.0 | MIT | © 2010-2026 three.js authors | 3D rendering (in every build) |
| [simplex-noise](https://github.com/jwagner/simplex-noise.js) | 4.0.3 | MIT | © 2018 Jonas Wagner | terrain and tree shapes (in every build) |
| [lil-gui](https://lil-gui.georgealways.com) | 0.21.0 | MIT | © 2019 George Michael Brower | the tweak panel on the dev server only; not in any build |

The full licence texts ship with each package in `node_modules/<name>/LICENSE`. The MIT
licence asks that the copyright notice and licence text go with copies of the software;
the built `index.html` carries three.js and simplex-noise.

Build and test tools (Vite, vite-plugin-singlefile, TypeScript, Vitest, Playwright) are
used to make and check the game and are not shipped in it.

## Sound

Every sound is synthesised at run time with the Web Audio API (oscillators and filtered
noise, `src/audio/sound.ts`). No recorded sounds or sound files are used.

## Fonts, art and textures

No font files: the page uses the system's serif and sans-serif fonts. The terrain, trees,
golfer, flag and sky are generated in code; no images or models are bundled.
