# Golf Roguelite: Scope v1

A third mode, **Arcade**, beside Casual and Real. It shares the engine (physics, course format,
state machine, input, audio, save) and adds a run structure on top.

## 1. Pitch

Play nine holes on a course that fights back. Draft upgrades for your clubs, keep them from
breaking, scavenge the rough for gear, and swat away angry wildlife, all with the same swing.
If you run out of strokes, the run ends.

## 2. Pillars

| Pillar | Meaning |
|---|---|
| The swing is the skill | One input does everything: power, accuracy, putting and fighting. Getting better at the meter is getting better at the game |
| The club is the resource | Wear is shared by golf shots, bad lies and fights, so every swing costs something |
| Short runs | 15–25 minutes a run. Losing feels like "one more go", not lost progress |
| Readable chaos | However silly a hole gets, the ball, the hazards and the threat are always clear on screen |

## 3. The run

| Part | Decision |
|---|---|
| Length | 9 holes in 3 acts of 3: Meadow, Links, Badlands. The third hole of each act is a boss hole |
| Fail state | **Stroke bank.** Start with 15 strokes in the bank. Each hole takes its strokes over par from the bank and gives back 1 for each stroke under par. At 0, the run is over. A broken putter with no spare also ends the run |
| Win | Finish hole 9 with strokes left. Score = strokes left + coins + style bonuses |
| Currency | **Coins**: birdies (+3), eagles (+8), chip-ins, pickups, defeated enemies |
| Between holes | **Draft: pick 1 of 3.** An upgrade, a new club, a special ball, a repair or bank strokes |
| Between acts | **Pro shop**: spend coins on repairs, clubs, balls and rerolls |
| Seeds | Every run is seeded, so it can be shared. A **daily seed** with a local best score |

## 4. Systems

### 4.1 The bag and club wear
- The bag holds up to 5 clubs. The starting bag is a driver, 7 iron, wedge and putter.
- Each club has **durability** (0–100). A clean swing costs 2, a mishit 5, a bunker shot 8, a
  tree hit 6, an enemy hit 4 and an explosion 10.
- **Worn** (below 30): carry −10% and the accuracy zone shrinks. **Cracked** (below 10): a
  visible crack, and a mishit can snap the club. **Broken**: the club is gone.
- Repair kits restore 40. The putter can break (a spare putter is a valuable draft).

### 4.2 Upgrades (draft pool, about 24 at launch)
Three rarities: common, rare and cursed. A cursed upgrade is strong with a catch.

| Type | Examples |
|---|---|
| Distance | Graphite shaft (+8% carry), Hot face (+12% carry, +1 wear a swing) |
| Control | Soft grip (wider accuracy zone), Laser sight (longer aim line), Wind cheater (−40% drift) |
| Spin | Grooves (+backspin, the ball checks on the green) |
| Wear | Titanium head (−30% wear), Duct tape (a broken club survives once) |
| Putting | Magnet putter (the cup pulls within 0.5 m), Spirit level (slope arrows on all greens) |
| Combat | Weighted head (enemies knocked further), Spiked grip (+50% hit damage, +1 wear) |
| Cursed | Lucky charm (+1 bank stroke per birdie, but hazards double), Glass driver (+25% carry, 3× wear) |

### 4.3 Special balls (one-use; the normal ball is unlimited)
| Ball | Effect |
|---|---|
| Sticky | No bounce and no roll; it stops where it lands |
| Bouncy | Double restitution, and it bounces off water |
| Heavy | Ignores wind and pushes through tree canopies |
| Homing | Curves towards the cup within 5 m |
| Boom | Explodes on landing, clearing hazards and enemies nearby |
| Ghost | Passes through trees and the flagstick |
| Split | Splits into 3 at the peak; you play the best one |

### 4.4 Silly greens (one modifier per hole, shown on the tee)
| Modifier | Behaviour |
|---|---|
| Waves | The green rolls in slow waves while you putt |
| Molehills | Bumps rise and fall in a pattern you can read |
| Tilt | The whole green tilts after each putt |
| Turntable | The green slowly rotates around the cup |
| Ice | Very low friction; aim short |

### 4.5 Hazards (entities placed on the hole)
| Hazard | Behaviour |
|---|---|
| Explosive barrel | Hit by the ball or a club: a blast throws the ball and costs nearby clubs wear |
| Trampoline | Launches the ball high; can be used deliberately |
| Cars | Cross the hole on a road. The ball can bounce off them or ride away on the roof |
| Sprinklers | Push a rolling ball sideways on a timer |
| Gusts | Wind spikes for a few seconds, shown by blowing leaves |

### 4.6 Enemies
- **Angry plover:** swoops at the golfer during the walk and pecks at the ball.
- **Gopher:** pops up and moves a ball at rest.
- **Geese:** chase the golfer, and a hit knocks a club out of your hand.
- **Groundskeeper:** the Badlands boss. Drives a mower that re-cuts the hole as you play.
- **Combat:** when an enemy is in range, the swing becomes an attack. Power is the wind-up and
  the accuracy tap is the hit timing. A perfect tap stuns and costs half the wear. Enemies never
  appear while you are addressing the ball, so golf shots are never interrupted mid-swing.

### 4.7 Walking and scrounging
- In Arcade the walk to the ball is free-roam: you move the golfer yourself.
- The rough and the trees hide **pickups**: coins, special balls, repair kits, club parts, and
  "lost balls" that glint.
- **Pace:** each hole has a time-of-day bar. Dawdling brings out more enemies.

### 4.8 Holes
- A **generator** builds holes from templates (par 3, par 4 dogleg, par 5 with a crossing
  hazard). It places the green, bunkers, water, trees, hazards, pickups and enemy spawns from
  the run seed.
- Every generated hole passes the course validator (pin on the green, completable within
  par + 2, no hazard on the tee).
- Each act has its own look: Meadow is soft and green, Links is sand and wind, Badlands is dry,
  with more hazards.

### 4.9 Meta progression (light)
- **Unlocks:** finishing an act unlocks new starting bags, new upgrades in the draft pool and
  new special balls. There are no permanent stat boosts, so skill stays the point.
- **Stats:** runs, best score, holes-in-one and best daily seed.

## 5. What the engine needs

| Need | Status |
|---|---|
| Explicit state machine (new states: draft, shop, free-walk, combat, run-over) | Being built now |
| Gamepad and remappable actions (move, attack) | Being built now |
| Hole format as validated data | Being built now |
| Save data (extend with run state: bag, wear, upgrades, bank, seed) | Being built now |
| **Club and ball stats as data with stackable modifiers** | New |
| **Entity system on the hole: hazards, enemies, pickups, with triggers and behaviours** | New |
| **Time-varying height function for the green** (physics and mesh read the same function) | New; the engine is ready for it |
| **Procedural hole generator** feeding the validator | New |
| **Character controller** for free-roam walking (terrain, slopes, collision with trees) | New |
| Combat: hit detection, knockback, enemy AI (simple state machines) | New |

## 6. Milestones

| # | Milestone | Done when |
|---|---|---|
| R0 | **Fun test** | On the existing 3 holes: club wear, the pick-1-of-3 draft, 6 upgrades, 2 silly-green modifiers. A 3-hole run with a stroke bank is playable. **Decision point: is it fun?** |
| R1 | Run loop | 9 holes in 3 acts, coins, pro shop, run over and win screens, run save, seeds |
| R2 | Hazards | Entity system; barrels, trampolines, sprinklers, gusts; all 5 green modifiers |
| R3 | Scrounging | Free-roam walk, pickups, all 7 special balls, inventory UI |
| R4 | Enemies | Combat swing, plovers, gophers, geese, the groundskeeper boss |
| R5 | Generated holes | Hole generator, act styles, daily seed |
| R6 | Balance and polish | Upgrade pool of 24, unlocks, stats, tuning from playtests |

R0 deliberately uses no new art: it tests whether drafting and club wear on top of the existing
swing are fun before anything bigger is built.

## 7. Out of scope for v1
Driving a cart, diving for balls, hyper-realistic walking animation, multiplayer, online
leaderboards (the daily seed is local only), a course editor for players.

## 8. Open questions
1. **Fail state:** a stroke bank (above) or lives (3 blow-ups a run)?
2. **Combat input:** the swing meter (above) or a separate quick-swing button?
3. **Run length:** 9 holes (about 20 minutes) or 18 with a mid-run save?
4. **Tone:** the same calm look as now with silly things in it (the current plan), or a
   cartoonier look for Arcade?
5. **Does Arcade replace Casual,** or sit beside it?
