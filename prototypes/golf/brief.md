# Game Brief: Golf (The Practice Hole)

> Reverse-documented from `prototypes/golf/index.html` (baseline: commit 87131a0 "feat: bring in golf as it is", v5 build "dot-line swing, minimap, cheap visual upgrades"). Read from a minified Vite build (three.js r187 inlined); no source exists. Locations are `index.html@<byte offset>`. The design it was built against is the owner's "Golf Game Scope v1" (named, not pasted).

## In your words
<!-- Nothing typed for this brief yet. Source: "Golf Game Scope v1.md" (owner's build scope), named here, not pasted. -->

**Pitch:** One realistic par-3 hole in the browser: hold for power, tap for accuracy, and read the wind, slope and hazards to get it in the cup. *(inferred (strong))*

**Genre:** 3D golf sim, single hole *(inferred (strong))*

**Controls:** Hold Space (or the Swing button, or hold on the 3D view) to build power, release, then tap as the ring crosses the green dot for accuracy; Left/Right arrows, on-screen rotate buttons or horizontal drag to aim; Up/Down or the club card arrows to change club; tap to skip the flyover. *(inferred (strong))*

**Question:**

**Hooks:** Real ball flight (drag, spin lift, wind, Penner-style bounce, Stimp-10 green) with a dotted landing preview and a dispersion arc that show where good and missed strikes land. *(guessed)*

**Intent:**

## Look and references
- Look: stylised low-poly parkland at golden hour; shader-striped fairway and checker-mown green, instanced grass blades that bend in the wind and part around the ball, code-built pine and round trees with baked soft shadows, translucent pond with foam edge, red flag; paper-and-ink "yardage card" HUD in serif type. *(inferred (strong))*
- References: none named. *(guessed: arcade-sim golf in the Golf Clash / Mario Golf line, with the classic three-click meter reworked to hold-and-tap)*
- View: 3D · Camera: third person behind the golfer; flyover at hole start, chase camera in flight, hold on landing, lower closer putting view. *(inferred (strong))*

## First minute
Title card ("The Practice Hole · Golf · 1 hole, par 3, 150 metres", Tee off) over a slow orbit of the hole. Tee off runs a 4.5 s flyover from tee to pin (tap skips). At address the player sees a dotted carry line to a pulsing landing ring, holds to build power (the line grows), releases, taps on the moving ring, and the ball flies with a tracer while the camera chases it. *(inferred (strong))*

## Challenge
From stroke 1: a front-left bunker, a pond right of the green, out of bounds stakes, 170 trees, wind 0-20 km/h from any direction each round, a sloped green and a 108 mm cup with lip-outs. Water costs a stroke and a drop back on the line to the tee; OB is stroke and distance. Nothing gets harder later: one hole. *(inferred (strong))*

## Core loop
- Read lie, distance, wind; pick club and aim.
- Hold for power, release, tap for accuracy; watch flight, bounce and roll.
- Ball settles; camera and golfer snap to it; repeat until holed.

## Goal & fail state
- Hole out in as few strokes as possible; result named (Hole in one! / Eagle! / Birdie! / Par / Bogey ...), then scorecard and Play again.
- No fail state: penalties (water +1, OB +1 stroke and distance) only add strokes.

## Features
- [x] Hole 1 as data: par 3, 150 m, raised tee, fairway spline, green, 2 bunkers, pond, OB box, seeded noise terrain (`index.html@562735`, `@565912`)
- [x] Surface lookup driving both look and physics: tee/fairway/rough/bunker/green/water/OB (`@565912`, mask bake `@567588`)
- [x] Custom ball physics: drag, Magnus lift, wind, terrain bounce, rolling, trees (trunk and canopy), 108 mm cup with capture speed and lip-out (`@605461`-`@616298`)
- [x] Clubs Driver to Sand Wedge plus Putter, auto-selected by distance (`@616298`, `@620690`)
- [x] Hold-for-power, tap-for-accuracy swing with hook/slice and overswing (`@597866`, `@598805`); dotted carry preview, landing ring, dispersion dots (`@622218`)
- [x] Camera states: flyover, address, putt, flight chase, hold (`@599031`)
- [x] Placeholder primitive golfer with swing synced to the meter (`@596681`)
- [x] Sky, fog, wind-blown grass and trees, translucent water, fluttering flag, ball tracer (`@584727`, `@590012`, `@592435`, `@618407`)
- [x] HUD: hole, par, stroke, distance, lie, club, wind dial, minimap, banner, scorecard, title, replay (`@601164`, `@603713`); landscape prompt on phones (`@626106`)
- [ ] Audio: strike, landing, cup, splash, birds (Scope 3.9; none in build) *(inferred (strong))*
- [ ] Debug tuning panel and automated physics/smoke tests (Scope 2; not in build, source missing) *(inferred (strong))*

## Your systems
-

## Keep
-

## Avoid
-

## Out of scope
- Per Scope v1 section 6: walking between shots, multiple holes, multiplayer, saved progress, custom art, shot shaping beyond hook/slice, replays, course editor.

## Build order
1. The game as it came in (all `[x]` above).
2. Recover editable source (de-minified modules + Vite project) before any further change.
3. Audio.
4. Debug panel and tests.

---
**Kill condition:**

**Who it's for / what they feel:**

**Games you love / don't:**

---

## Read from the game

*(This record belongs in `evidence/door.md`; kept here because this pass could write only this file.)*

**Read:** `game-read.sh` rows: title `Golf`; one inline module script (minified, 628,709 bytes); loops `requestAnimationFrame` and `setTimeout`; counts `Math.random` 21, `Date.now` 1, `performance.now` 2 (all in three.js or the seeded wind roll). Game code read in full, pretty-printed, bytes 552,860-628,928 (Sky addon from ~552,860, game from 562,735); HTML/CSS 628,928-641,067 read in full. Screenshots `first.png`, `start.png`, `play-10s.png` viewed; `play-30s.png` absent (only its .tsv exists).

**Not read:** three.js r187 internals (bytes ~219-552,860), skipped by instruction. `minified`: yes, but the game code was readable once pretty-printed, so Features are from code, not guessed. No network calls, no saves, no workers. Why any value is what it is: INTENT UNKNOWN. How it feels: not read from code.

**Tuning values found** (byte offset):
- Ball r 0.021335 m, m 0.04593 kg, g 9.81, cup r 0.054 m, substep 1/240 s, frame dt cap 0.1 s, shot cap 90 s (`@605461`, `@611067`)
- Air 15 C, 1013.25 hPa, 50% RH (rho 1.221); Cd = 0.225 + 0.275/(1+e^(2e-4(Re-8e4))) + 0.18(1-e^(-3S^2)); Cl = 1.99S - 3.255S^2 (S<=0.25), else 0.2941 + 0.3625(S-0.25); spin decay e^(-0.001 v dt) (`@605954`)
- Clubs (speed m/s, launch deg, backspin rpm, carry m): Driver 64.68/12.4/2500/210; 3W 59.14/10.7/3340/190; 5i 52.63/13.6/5060/160; 7i 49.31/17.8/6800/140; 9i 43.85/21.9/8200/115; PW 40.33/25.7/8750/100; SW 33.91/31.5/9460/75; putter 0-20 m by power (`@616298`)
- Surfaces (firmness/eScale/mu/rollDecel m/s^2): green 0.2/0.7/0.4/0.549 (Stimp 10); fairway and tee 0.25/1/0.4/1.5; rough 0.1/0.5/0.5/3.5 keep 0.7; bunker 0/0/0.8/30 keep 0.25 (`@606453`)
- Lie: rough speed 0.85, spin 0.45; bunker speed 0.6, spin 0.6 (`@616986`)
- Cup capture 1.63 m/s at centre, 0 at the rim (`@608778`)
- Meter: power rate 0.75/s, max 1.1; accuracy sweep 1.4 s; perfect |m|<=0.10, good <=0.35; side angle 14 deg per unit; overswing miss x(1+10(p-1)) (`@597866`)
- Wind 0-20 km/h, any direction, per round (`@620079`); flyover 4.5 s; downswing 0.22 s
- Grass blades: high 420^2+300^2 = 266,400, low 230^2+170^2 = 81,800 (`?grass=off|low|high`, low on coarse pointer) (`@590012`)
- Shadow map 1024, PCF soft, +/-8 m box following the ball; DPR cap 2, adaptive down to 0.55x (`@618407`, `@626451`)
