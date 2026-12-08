# Arcade hazards and silly greens

Arcade only: they exist when the round's difficulty is `arcade`. Casual and Real ignore a hole's
`entities` and `greenModifier`, so the shipped holes and the golden tests are unchanged. In a
run, every generated hole's entities and silly green (`docs/generator.md`) play through this
runtime. Test holes: `?mode=arcade&hole=test1` (also `test2`, `test3`, in `data/arcade-test/`),
played as a plain Arcade round without a run; `&green=<modifier|none>` overrides the hole's
green.

## How it fits together

- **Data**: a hole lists `entities` (`{ id, type, x, z, rot?, params? }`) and may name a
  `greenModifier` (`docs/course-format.md`).
- **Behaviour** (`src/game/entities/`, pure, no three.js): each type registers an
  `EntityBehaviour` (`registerEntity`): `create`, `update`, and optionally `onBallContact`,
  `onGolferContact`, `carry`, `windAt`, `snapshot`. `EntityWorld` holds a hole's entities;
  `HazardField` (`field.ts`) adds the silly green and steps everything at the ball's fixed
  1/240 s substep, so a hazard's effect is the same at any frame rate. Randomness comes from the
  session's seeded `entities` stream: a replay is exact.
- **Pickups and enemies** are entities too: `pickup` (`src/game/entities/pickup.ts`, the roam's
  scrounging) and `enemy_spawn` (`src/game/enemies/`, `docs/enemies.md`). A type nothing
  registers is skipped with a dev warning (`EntityWorld.ignored` lists them).
- **The boom ball's blast** (`EntityWorld.blast`): a barrel inside it goes off (`onBlast`), an
  enemy spawn's bodies inside it are hurt and thrown (`blastParts`, by where each body is), any
  other hazard inside it is cleared; pickups and roads are left alone.
- **Wear**: hazards never touch durability. They call `ctx.wear?.(cause)` (`'explosion'` today);
  the session passes it to the run's `wear()` on the club in hand (`Session.wearClub`).
- **The run's hazard factor**: a cursed upgrade's `hazards` stat (Lucky Charm x2) multiplies each
  barrel's, sprinkler's and gust's `strength` in play (`scaleHazards`, `field.ts`). Placement is
  the generator's from the seed alone, so a seed and the daily run are the same course for all.
- **A ball at rest**: a barrel's blast reaches it too and knocks it on its way (`ctx.knock`);
  the session plays it on from the flyover, address, the roam (or the walk), a fight or the swing with no stroke
  counted (penalties still are), and in settle the shot simply goes on. A turntable carries a
  ball at rest round the cup with its ridges (`GreenField.carry`); at address the golfer's
  stance follows it.
- **View** (`src/view/entities/`): meshes, particles (each capped at
  `arcade.hazards.particles.maxScreenShare` of the view's height and not drawn within
  `nearCull` m of the camera, so a leaf by the putting camera is no blob), the green's
  moving mesh, the "Silly green" chip and the sounds (through the mixer's sfx bus).
- **The golfer in a blast**: knocked back while he roams and staggering (`session.stagger`, the
  play view's wobble on either golfer).
- **Snapshot** (`window.__game`): Arcade adds `entities` (each one's state), `greenModifier` and
  `arcadeTime`.

## Hazards

Every parameter defaults to `arcade.hazards.<type>.*` in `data/config.json`
(`data/config-notes.md`); a hole's `params` overrides it for one entity.

| Type | What it does | Params |
|---|---|---|
| `barrel` | Explodes when the ball touches it, the golfer stands within reach or swings a club near it, or a neighbour's blast reaches it (after `chainDelay`). The ball gets an outward and upward impulse falling off with distance (`strength × (1 − d/blastRadius)^falloffPower`, with seeded `jitter`); the golfer staggers and the club wears (`'explosion'`). Then it is gone. | `radius`, `height`, `blastRadius`, `strength`, `upBias`, `falloffPower`, `jitter` |
| `trampoline` | A ball landing on the mat bounces up at `restitution` × its fall speed, at least `minLaunch` m/s; a rolling ball is popped up at `rollLaunch`. Horizontal speed × `keep`. | `radius`, `height`, `restitution`, `minLaunch`, `rollLaunch`, `keep` |
| `sprinkler` | On for `onTime` of every `period` seconds, its jet sweeps round at `spin` rad/s; a ball in the jet (within `radius`, `spread` radians either side, under `maxHeight`) is pushed along it. | `radius`, `strength`, `period`, `onTime`, `spin`, `spread` |
| `car_road` | `cars` vans drive the polyline `path` (`[x0, z0, x1, z1, …]`, at least two points) at `speed`, looping. A ball hitting a side bounces off and is dragged along; one landing on the roof rides it (up to `carryMax` seconds) and is released with a hop. A van brakes for the golfer standing on the road and never hits him at address. | `path` (required), `speed`, `cars`, `halfLength`, `halfWidth`, `height`, `carryMax` |
| `gust_zone` | Every `period` seconds (offset `phase`) a gust of `strength` m/s blows for `duration` inside `radius`, after `warn` seconds of telegraph (leaves start swirling). Direction is seeded per gust, or fixed by `dir` (radians). It adds to the hole's wind for the ball only. | `radius`, `strength`, `period`, `duration`, `phase`, `dir` |

The `entities` course rule keeps every entity in bounds, off the tee box, at least
`arcade.hazards.pinClear` m from the pin, and (except `gust_zone` and `car_road`) off a moving
green.

## Silly greens

`greenModifier` names one of these; the label shows on the tee banner (`#green-mod`, during the
flyover and the first address).

| Modifier | Height or behaviour |
|---|---|
| `waves` | Travelling waves across the green (`amp`, `wavelength`, `speed`). |
| `molehills` | Bumps on a grid that rise and fall out of phase (`amp`, `spacing`, `radius`, `period`). |
| `tilt` | After each putt the whole green re-tilts to a new seeded direction (`slope`), easing over `seconds`. |
| `turntable` | Radial ridges that rotate (`amp`, `ridges`, `rpm`) between `innerRadius` and `outerRadius`. |
| `ice` | No height change: rolling deceleration × `rollDecelScale`, friction × `muScale`. |

All are faded to zero within `cupFlatStart`–`cupFlatEnd` m of the cup (the cup stays flat) and
outside the putting surface (`greenWeight`).

**Physics and mesh agree.** There is one height function, `heightAt(x, z, t)`
(`src/game/sillyGreens.ts`): `base + mask × offset(t)`. The ball, the preview and the walking
golfer call it; the green mesh (`src/view/entities/greenMesh.ts`) evaluates the same
`composeHeight` at its vertices every frame, with `base` and `mask` precomputed there
(`GreenGrid`, `arcade.greens.meshStep` = 0.2 m). At a vertex the two are equal to the bit; between
vertices the mesh's linear interpolation differs by under 3 mm (Vitest checks each modifier).

**The putt preview** simulates with time: it starts at the moment the club will meet the ball
(`arcade time + FLOW.downswingTime`), steps the green with the ball, and refreshes every
`arcade.greens.previewRefresh` s while aiming. It models the green only, not the hazards.
