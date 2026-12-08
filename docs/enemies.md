# Arcade enemies and combat

Arcade only (design/roguelite-scope.md 4.6). Plovers, gophers, geese and the groundskeeper
boss live on the hole as `enemy_spawn` entities (`params.kind`), placed by the generator on run
holes (each act's `enemyKinds`, `docs/generator.md`) or by hand on the test hole
`?mode=arcade&hole=test4` (`data/arcade-test/arcade-test-4.json`). Values: config
`arcade.enemies` (`data/config-notes.md`).

## How it fits together

- **Behaviour** (`src/game/enemies/`, pure, no three.js): `spawn.ts` registers the
  `enemy_spawn` entity; its state is the bodies it made (a gaggle is 2-3 geese). Each kind is a
  small state machine stepped on the hole's fixed substep (`plover.ts`, `gopher.ts`, `goose.ts`,
  `groundskeeper.ts`, shared steering and stun in `body.ts`). Each body has its own random
  stream from the hole's seed and its id, so the hazards' stream is not drawn from and a seed
  replays exactly.
- **What they see** (`EnemyHost`, `types.ts`): the session sets it on the entity world each step:
  the golfer (`session.golfer`, `src/game/golferBody.ts`), the ball at rest, the pin, the surface
  as play has it (the mower's cuts included), and what they may do: `knockGolfer`, `moveBall`,
  `wear(cause)`, `event`.
- **When they act**: `aggressive` (attack the golfer, peck or move the ball, new spawns) only in
  the free roam (`roam`), the old walk (`walk`) and a fight (`combat`). They keep moving
  (circling, chasing, mowing) while a shot flies, rolls or settles. Nothing acts at address or in
  the swing, so a golf shot is never interrupted.
- **The golfer** (`golferBody.ts`): one body for the whole game (`session.golfer`), updated
  every step in every state. `session.knockGolfer(dir, strength)` takes a heading (radians, the
  game's yaw) or a direction on the ground: in the roam (or a fight off the roam) he is pushed
  through the roam (trees and water stop him, `roam.ts knockRoam`), on the walk by the walk's
  knock; either way he staggers for `arcade.walk.knock.seconds` (`session.stagger` for the views).
- **Pressure** (one value, `session.pressure`): `roam.ts pressureAt` on the hole's pace clock
  (`session.paceT`: seconds of play on the hole, not the flyover, cards or menus):
  `clamp((t - gracePerPar*par) / ((fullPerPar - gracePerPar)*par))^curve` (config
  `arcade.walk.pace`: 12, 40, 1.5). The sun bar shows it, and the director (`director.ts`) brings
  one extra enemy of the act's kinds each time it passes a value in
  `arcade.enemies.pressure.spawnAt` (0.12, 0.36, 0.68), 16-26 m from the golfer on rough or
  fairway. Par-scaled, so a long par 5 gets more time than a par 3.

## The enemies

| Kind | Does | Beaten |
|---|---|---|
| Plover | Circles its patch; swoops at the golfer on the walk (a small knock, no wear); lands by a ball at rest and pecks it up to `peckMax` m (never into water, out of bounds or the cup) | Any hit while low (a swoop, on the ground): flaps off |
| Gopher | Waits under its mound until a ball rests within `range`, tunnels to it, pops up (the telegraph, bonkable) and carries it to the meanest lie within `moveMin`-`moveMax` m | One bonk |
| Geese | A gaggle grazes by its spawn; within `aggro` m they chase (leashed); a goose winds up (`windup` s, neck out, a honk) and knocks the golfer back, costing the club in hand wear(`enemy`) | `hp` hits each; runs off |
| Groundskeeper | The Badlands boss: mows lanes up and down the hole along a telegraphed route; cut rough plays as fairway, a bunker is mown shut, stripes roll fast and slow; runs the golfer over if he is in the way | `hp` good hits; a perfect one stalls the mower |

## Combat

An enemy a club could hit within `combat.engageRange` of the golfer in the roam (or the walk)
starts a fight (flow `combat`); with none left within `leaveRange` the fight ends and he is back
in the roam where he stands (or on the walk), the camera's heading kept. The swing is the
attack: hold winds up (the meter's power at `powerRate`), release, then tap as the marker
sweeps. The tap's timing, through the club's accuracy zone, grades it: perfect (stuns for
`stunSeconds`, half the wear), good (a hit, full wear) or a miss (a whiff: nothing hit, no
wear). The hit lands `impactAt` s into the `swingTime` s swing on the nearest enemy in reach:
damage and knockback from the club's combat stats (Spiked Grip, Weighted Head), knockback
growing with the wind-up. A beaten enemy pays `coins[kind]` (times the run's coins factor).

## Special balls and enemies

- **Boom ball**: its blast (`arcade.walk.balls.boom.radius`) hits every enemy body inside it,
  wherever its spawn is (`blastParts`, `spawn.ts`): `arcade.enemies.boom.damage` hp, thrown
  away from the blast (harder nearer it) and stunned; one beaten this way pays its coins.
- **Ghost ball**: enemies never touch a ball in flight; a ghost ball at rest is not theirs to
  peck or move either.
- Any other special ball at rest can be pecked or moved like the normal ball.

## Views

`src/view/enemies/`: each enemy's low-poly mesh by mode (`meshes.ts`), the mower's stripes and
its route ahead, feathers and dirt on a hit, the sounds (`sounds.ts`, through the sfx bus). The
golfer's attack is posed by `attackPose.ts` on the simple golfer; the realistic golfer
(`src/player/golferModel.ts`) plays the same phases on its swing clip: the wind-up along the
backswing while the power builds, then the downswing to impact and part of the follow-through
(`attackTime`). The knock's stagger is one wobble on either golfer (`play.ts`, from
`session.stagger`).

## Hook

`state()` in Arcade has `entities` (each enemy spawn with its `bodies`), `golfer` (position,
heading, speed, state), `pressure` and `holeTime` (the same as `pace.pressure` and `pace.t`),
`combat` (the attack under way and the feel word) and `mowed` (the mower's cut cells).
