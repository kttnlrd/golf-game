# Credits

## Libraries

| Library | Version | Licence | Copyright | Used for |
|---|---|---|---|---|
| [three.js](https://threejs.org) | 0.187.0 | MIT | © 2010-2026 three.js authors | 3D rendering (in every build) |
| [simplex-noise](https://github.com/jwagner/simplex-noise.js) | 4.0.3 | MIT | © 2018 Jonas Wagner | terrain and tree shapes (in every build) |
| three.js addons GLTFLoader and meshopt_decoder | 0.187.0 | MIT | © 2010-2026 three.js authors; meshoptimizer © 2016-2026 Arseny Kapoulkine | loading the golfer's GLB (in every build) |
| [lil-gui](https://lil-gui.georgealways.com) | 0.21.0 | MIT | © 2019 George Michael Brower | the tweak panel on the dev server only; not in any build |

The full licence texts ship with each package in `node_modules/<name>/LICENSE`. The MIT
licence asks that the copyright notice and licence text go with copies of the software;
the built `index.html` carries three.js and simplex-noise.

Build and test tools (Vite, vite-plugin-singlefile, TypeScript, Vitest, Playwright) are
used to make and check the game and are not shipped in it.

## Sound

| Pack | Author | Licence | Files | Used for |
|---|---|---|---|---|
| [Impact Sounds 1.0](https://kenney.nl/assets/impact-sounds) | Kenney ([www.kenney.nl](https://www.kenney.nl)) | CC0 1.0 (public domain) | 40 `.ogg` files in `assets/sounds/`, unchanged | footsteps (`footstep_grass_*`), tree hits (`impactWood_light_*`, `impactWood_medium_*`), landing on grass (`impactSoft_medium_*`) and on the green (`impactGeneric_light_*`), the cup and lip-outs (`impactTin_medium_*`, `impactMetal_light_*`), the putter tap (`impactPlate_light_*`) |

CC0 asks for nothing; Kenney is credited because the pack asks for it kindly. Each file's
origin and hash is in `assets/provenance.yaml`.

The club strike, the splash, the wind and the birds are synthesised at run time with the
Web Audio API (oscillators and filtered noise, `src/audio/sound.ts`).

## The golfer (character and motion capture)

The realistic golfer (`assets/golfer/golfer.glb`; how it is built: `docs/golfer-art.md`) is
made from:

| Source | Author | Licence | Used for |
|---|---|---|---|
| [MakeHuman system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) (base mesh, skin, hair `short02`, eyebrows, eyes, `shoes05`, the `cmu_mb` rig) | Data Collection AB, Joel Palmius, Jonas Hauquier and the MakeHuman community | CC0 1.0 | the body, face, hair, shoes and skeleton |
| MakeHuman asset pack `shirts01`: `namuhekam_male_polo_shirt` | Namuhekam | CC0 1.0 | the polo (recoloured) |
| MakeHuman asset pack `pants01`: `toigo_wool_pants` | MRT | CC0 1.0 | the trousers (recoloured) |
| MakeHuman asset pack `gloves01`: `toigo_gloves_short` | MRT | CC0 1.0 | the glove (left hand only) |
| [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu), subjects 7, 64 and 77 | Carnegie Mellon University | free for research and commercial use, acknowledgement requested | the swing, putt, address, walks, idle, placing the tee and ball, picking up the ball |

The data used in this project was obtained from mocap.cs.cmu.edu. The database was created
with funding from NSF EIA-0196217.

The motion files used are Bruce Hahne's BVH conversion of the CMU database (cgspeed.com,
READMEFIRST v1.1), as mirrored at github.com/una-dinosauria/cmu-mocap.

The character was assembled with MPFB 2.0.18 (the MakeHuman plugin for Blender, GPL-3.0) in
Blender 5.2.5 (GPL); neither tool ships in the game, only the assets they exported, which
keep their CC0 status. The cap and the club are modelled by the build scripts and the game
code. Each source's hash is in `assets/provenance.yaml`.

## Fonts, art and textures

No font files: the page uses the system's serif and sans-serif fonts. The terrain, trees,
flag and sky are generated in code. The bundled files are the sounds above and the golfer
(`assets/golfer/`); the simple golfer (`render.golferModel: simple`) is built in code.
