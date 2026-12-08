# config.json notes

Every value was lifted unchanged from the original minified build (`prototypes/golf/index.html`, tag `baseline/golf`). Units are SI (metres, seconds, kg, m/s) unless stated otherwise. Changing a value here changes the game; `tests/unit/golden.test.ts` will catch any change to the rules.

## ball
- `ball.radius`: ball radius in metres (42.67 mm diameter).
- `ball.mass`: ball mass in kg.
- `ball.gravity`: gravity in m/s².

## cup
- `cup.radius`: hole radius in metres (108 mm cup).
- `cup.captureSpeed`: the highest speed (m/s) at which a ball over the centre of the cup drops. It falls linearly to 0 at the rim.

## difficulty
Chosen on the title card, kept in localStorage. Real is the original build's rules (the golden tests check it); Casual is the forgiving game.
- `difficulty.default`: the difficulty before the player picks one (`casual`).
- `difficulty.firstVisit`: the difficulty the title opens on for a first visit, nothing kept (`arcade`, so new players see the run first; an automated browser, `navigator.webdriver`, keeps `default` unless the page has `?firstrun=1`).
- `difficulty.storageKey`: the localStorage key the choice is kept under (the last choice is kept and the title opens on it next time).
- `difficulty.tipKey`: the localStorage key that records the Arcade first-run tip was seen (`src/ui/firstTip.ts`), so it shows once.
- `difficulty.casual.cupRadius`: the casual cup's radius (0.16 m, about 3x the real 0.054 m); physics and the drawn cup both use it.
- `difficulty.casual.captureSpeed`: the highest speed (m/s) at which a ball over the middle of the casual cup drops (2.4; it falls off to 0 at the rim as sqrt(1 - (offset/radius)^2)). A firm putt still drops (a ball at 2.4 m/s would have rolled about 5 m past); a ram lips out. Not scaled by the radius (the real rule would give 4.8 m/s, so nothing would ever lip out).
- `difficulty.casual.scaledPutt`: true: the putt meter's 100 % is fitted to the putt (see `putting`), not the fixed 20 m.
- `difficulty.casual.puttPowerRate`: the meter's fill per second on a putt (0.45; full swings keep `meter.powerRate`), so the right strength is easier to catch.
- `difficulty.casual.puttAccuracy`: false: a putt is one press (hold for strength, release to putt, dead on the aim line); no accuracy tap.
- `difficulty.casual.gimme`: true: a ball at rest within `putting.gimmeRadius` of the cup is holed (the tap-in counted).
- `difficulty.real.gimme`: false: every putt is holed out.
- `difficulty.casual.lies`: launch factors by lie over `lies`: rough x0.92 speed, x0.7 spin (the original x0.85, x0.45 took too much off a shot from the rough).
- `difficulty.casual.surfaces`: surface physics over `surfaces`: the fairway's roll deceleration 1.0 m/s² (was 1.5), so a ball runs on further after landing. Carries are unchanged.
- `difficulty.real.lies`, `difficulty.real.surfaces`: empty: the original lies and surfaces.
- `difficulty.real.puttAccuracy`: true: a putt has the accuracy tap, as in the original.
- `difficulty.real.scaledPutt`: false: 100 % is `shot.putterMaxDistance` (20 m) as in the original.
- `difficulty.real.puttPowerRate`: 0.75, the original fill rate (the same as `meter.powerRate`).
- `difficulty.real.cupRadius`: the real cup (0.054 m, as `cup.radius`).
- `difficulty.real.captureSpeed`: null: the real cup keeps the original rule (`cup.captureSpeed` scaled by the radius).

## sim
- `sim.substepsPerSecond`: fixed physics rate (1/240 s substep).
- `sim.maxStepDt`: the largest frame delta handed to the sim in one call.
- `sim.maxShotTime`: a shot is ended after this many seconds.
- `sim.normalSampleStep`: the finite-difference step (m) for terrain normals.
- `sim.minLaunchAngle`: a launch angle (rad) below this is played as a putt along the ground's slope, with no spin.
- `sim.spinDecay`: spin decay rate in flight; spin is multiplied by exp(-spinDecay · speed · dt).

## air
- `air.pressureHpa`: air pressure for the density formula.
- `air.temperatureC`: air temperature for density and viscosity.
- `air.humidity`: relative humidity (0-1) for density.

## aero
- `aero.cdBase`: drag coefficient above the drag crisis.
- `aero.cdDragCrisis`: extra drag below the crisis Reynolds number.
- `aero.cdCrisisSharpness`: how sharply drag drops through the crisis.
- `aero.cdCrisisReynolds`: the Reynolds number of the drag crisis.
- `aero.cdSpin`: drag added by spin ratio.
- `aero.cdSpinShape`: the exponent shaping the spin drag curve.
- `aero.clKnee`: the spin ratio where lift switches from quadratic to linear.
- `aero.clLinear`: lift curve linear term below the knee.
- `aero.clQuadratic`: lift curve quadratic term below the knee.
- `aero.clAtKnee`: lift coefficient at the knee.
- `aero.clSlope`: lift slope above the knee.

## bounce
- `bounce.restitutionMaxSpeed`: impact speed (m/s) at which the restitution curve is clamped.
- `bounce.restitutionFloor`: the lowest restitution.
- `bounce.restitutionC0`: restitution curve constant term.
- `bounce.restitutionC1`: restitution curve linear term (per m/s).
- `bounce.restitutionC2`: restitution curve quadratic term.
- `bounce.tiltDeg`: base crater tilt of the bounce plane, in degrees.
- `bounce.tiltRefSpeed`: the impact speed the tilt is scaled against.
- `bounce.tiltRefAngleDeg`: the impact angle the tilt is scaled against.
- `bounce.firmRestitution`: restitution of a fully firm surface.
- `bounce.maxRestitution`: restitution cap.
- `bounce.maxTiltDeg`: crater tilt cap, in degrees.
- `bounce.craterSpeed`: impacts below this speed get no crater tilt.
- `bounce.defaultRollBounceHeight`: the bounce height below which the ball rolls, when the surface sets none.

## stimpmeter
- `stimpmeter.releaseSpeed`: stimpmeter ball release speed (m/s); with `surfaces.green.stimp` it sets the green's roll deceleration (1.83² / (2 · stimp · 0.3048)).
- `stimpmeter.footMetres`: metres per foot.

## surfaces
Each of `green`, `fairway`, `tee`, `rough`, `bunker` has:
- `firmness`: how firm the ground is for bounces (0 soft, 1 firm).
- `eScale`: scale on restitution.
- `tiltScale`: scale on crater tilt.
- `mu`: friction on bounce.
- `rollDecel`: rolling deceleration (m/s²). The green sets `stimp` (feet) instead.
- `rollBounceHeight`: the bounce height below which the ball starts rolling.
- `tangentKeep` (rough, bunker): the share of tangential speed kept on landing.

## trees
- `trees.trunkRestitution`: bounce off a trunk.
- `trees.trunkTangentKeep`: tangential speed kept off a trunk.
- `trees.trunkSpinKeep`: spin kept off a trunk.
- `trees.canopyMinLoss`: lowest speed loss through a canopy.
- `trees.canopyMaxLoss`: highest speed loss through a canopy.
- `trees.canopyLossJitter`: random spread on canopy loss (uses Math.random).
- `trees.canopyDeflectDeg`: largest random deflection through a canopy.
- `trees.canopyLiftKeep`: share of upward speed kept through a canopy.
- `trees.canopySpinKeep`: spin kept through a canopy.
- `trees.gridCell`: tree lookup grid cell size (m).
- `trees.gridMargin`: cells searched round the ball.

## rocks
A hole's rocks (`hole.rocks` and the style's scatter, listed by `buildCourse`) are hard spheres the ball ricochets off (`hitRock` in `src/game/ball.ts`; the sound is the stone clack).
- `rocks.restitution`: the share of the speed into the rock kept on the rebound.
- `rocks.tangentKeep`, `rocks.spinKeep`: the share of the speed along the rock's face and of the spin kept.
- `rocks.minEscape`: the least rebound speed (m/s) off the face, so a ball rolling into a rock cannot stick to it.
- `rocks.hopSpeed`, `rocks.hopLift`: a rolling ball hitting a rock faster than `hopSpeed` hops up off it at `hopLift` m/s (back into the bounce phase).

## clubs
One entry per club, in bag order:
- `id`, `name`: club id and label.
- `carry`: nominal carry (m), used to pick a club and shown in the HUD.
- `ballSpeed`: full-power ball speed (m/s).
- `launchDeg`: launch angle (degrees).
- `backspinRpm`: backspin (rpm).
- `tour`: the PGA Tour reference `[ball speed mph, launch deg, spin rpm]` the club was tuned from (not read by the game).

## mphToMs
- `mphToMs`: miles per hour to m/s.

## shot
- `shot.maxPower`: the power ceiling (110 %).
- `shot.overswingMiss`: miss added per unit of power over 100 %.
- `shot.powerExponent`: exponent on power for ball speed.
- `shot.sideSpinDegPerMiss`: spin axis tilt per unit of miss (degrees).
- `shot.maxSideSpinDeg`: spin axis tilt cap.
- `shot.yawDegPerMiss`: start-line push/pull per unit of miss.
- `shot.putterYawDegPerMiss`: putter start-line error per unit of miss.
- `shot.putterMaxDistance`: putt distance (m) at 100 % power.

## lies
For each surface, `speed` and `spin` multiply the ball speed and spin of a shot played from it.

## accuracy
- `accuracy.perfect`: marker distance graded Perfect.
- `accuracy.good`: marker distance graded Good.
- `accuracy.goodMaxMiss`: the most miss a Good strike gives.
- `accuracy.missRange`: miss growth past Good.
- `accuracy.maxMiss`: miss cap.
- `accuracy.clubFactor`: per-club scale on the miss.
- `accuracy.lieFactor`: per-lie scale on the miss.

## putting
- `putting.rangeMin`: with a scaled putt meter, 100 % never rolls less than this (3 m), so a tap-in still has a usable meter.
- `putting.arrowSpacing`: the top-down view's slope arrows are on a grid this many metres apart over the green.
- `putting.arrowMinSlope`: no arrow where the green is flatter than this (rise over run).
- `putting.arrowMinLength`, `putting.arrowLengthPerSlope`, `putting.arrowMaxLength`: an arrow's length in metres is min(max, min length + slope x per-slope); a 1 % slope gives 0.75 m. Arrows point downhill and warm from white to orange toward a 4 % slope.
- `putting.gimmeRadius`: with gimmes on, a ball that comes to rest within this many metres of the cup's centre (0.5) is holed automatically; the tap-in is counted as a stroke and the banner says Gimme.
- `putting.rangeFactor`: with a scaled putt meter, 100 % rolls this many times the distance to the hole (1.5) on flat green, so the hole sits at two thirds of the meter (the pin mark) with room for uphill putts.

## meter
- `meter.maxPower`: the meter's top (110 %).
- `meter.powerRate`: power fill per second.
- `meter.accuracySweep`: accuracy marker sweep per second.
- `meter.minPower`: a swing below this is cancelled.
- `meter.dots`: number of dots on the accuracy strip (11; was 21).

## wind
- `wind.maxKmh`: the strongest random wind.

## flow
- `flow.autoClubCarryFactor`: the auto club is the shortest club whose carry is at least the distance times this.
- `flow.downswingTime`: seconds from release to impact: the realistic golfer's swing clip's top-to-impact time (assets/golfer/golfer.json; a unit test keeps them equal).
- `flow.settleTime`: seconds the ball rests before the next shot.
- `flow.scorecardDelayMs`: delay after holing out (the result's banner) before the replay of the holing shot, then the scorecard.
- `flow.replaySpeed`: the replay plays the recorded shot this many times faster than it happened.
- `flow.replayHold`: seconds the replay stays on the cup after the ball drops, before the scorecard.
- `flow.replayMaxTime`: no replay runs longer than this (seconds); a longer shot plays faster to fit.
- `flow.aimRate`: aim speed with the arrow keys (rad/s).
- `flow.puttAimRate`: putting aim speed.
- `flow.dragAimRate`: aim per pixel of drag.
- `flow.dragThresholdPx`: pixels before a press becomes a drag.
- `flow.holdDelayMs`: hold time before a press starts the swing.
- `flow.maxFrameDt`: the largest frame delta.
- `flow.walkSpeed`, `flow.walkMaxTime`, `flow.walkMinDistance`, `flow.walkMaxCadence`: walking to the ball after a shot: metres a second, sped up so no walk takes more than `walkMaxTime` seconds; none under `walkMinDistance` metres; the stride's phase turns at most `walkMaxCadence` radians a second (a hurried walk is quick steps, not a blur).
- `flow.autoPutterFringe`: off the green by this many metres or less (measured out from the green's edge, on the line from its centre), on the fairway, tee or fringe, the auto club is the putter.

## aim
- `aim.pinReach`: the first aim is at the pin when it is within the club's carry times this; beyond, at the point on the hole's centre line one carry away (a dogleg's fairway, not across the corner).
- `aim.step`: metres between the points tried along the centre line.
- `aim.elevationFactor`: the "plays as" distance: the distance plus the rise (or less the fall) to the target times this. The club is chosen and the HUD's "plays N m · uphill/downhill" shown from it (`src/game/aim.ts`).
- `aim.corridorShare`, `aim.clearStep`, `aim.greenClear`: a line to an aim point is clear when every point on it (one every `clearStep` m) is within `corridorShare` of the fairway's half width of the centre line, the green's surroundings (its radius plus `greenClear` m) excepted. The pin is aimed at when it is in reach and clear; else the farthest clear point within the carry (a dogleg's corner).

## drop
After water (scope 3.2), the ball is dropped near where it last crossed into the hazard (`src/game/rules.ts`).
- `drop.minRadius`: the first ring searched round the crossing point, in metres.
- `drop.maxRadius`: the last ring; beyond it the ball goes back to where the shot was played.
- `drop.radiusStep`: metres between rings.
- `drop.angleSteps`: points tried on each ring.
- `drop.minAboveWater`: a drop spot's ground must be at least this far (m) above the water surface, and outside the pond's outline.

## flagstick
The pin in the cup (`src/game/ball.ts`, eng/physics item 1). Off in the simulator unless asked for (the golden numbers are the original build's, which had no stick); the game puts it in for both difficulties.
- `flagstick.radius`: the stick's radius in metres (6 mm).
- `flagstick.height`: the stick's height above the ground in metres.
- `flagstick.restitution`: share of the speed into the stick that comes back out.
- `flagstick.tangentKeep`: share of the speed along the stick's surface (and of the vertical speed) kept.
- `flagstick.spinKeep`: share of the spin kept.
- `flagstick.dropImpactSpeed`: a ball that hits the stick no faster than this (m/s, ground speed), low over the cup and left slower than the cup's capture speed, drops.
- `flagstick.dropHeight`: "low": the ball's bottom no more than this (m) above the ground when it hits.

## bunkerLip
A wall on each bunker's outline (`src/game/bunkerLip.ts`, eng/physics item 2). A bunker in the hole data may set its own `lip` (metres); the rest take `bunkerLip.height`. Off in the simulator unless set (the golden numbers are the original build's); the game sets them for both difficulties.
- `bunkerLip.height`: the default lip, in metres above the ground at the outline (1.5 cm: under the ball's radius, so a firm putt can roll out).
- `bunkerLip.restitution`: share of the speed into the lip that comes back out when the ball meets it.
- `bunkerLip.tangentKeep`: share of the speed along the lip (and of the vertical speed) kept.
- `bunkerLip.spinKeep`: share of the spin kept.
- `bunkerLip.kickSpeed`: a ball rolling in over a lip faster than this (m/s, toward the lip) is kicked into the air.
- `bunkerLip.kick`: the upward speed it gets, as a share of that speed.

## holeRules
More of the Rules of Golf (`src/game/rules.ts`, eng/physics item 4; see `docs/rules.md`).
- `holeRules.maxStrokesFactor`: a hole's maximum score as a multiple of par (2: double par). Not holed with that many strokes taken, the player picks up and scores the maximum; the card shows `Max n`.
- `holeRules.clubLength`: one club-length in metres (a 45-inch driver).
- `holeRules.unplayableClubLengths`: the lateral relief radius for an unplayable ball, in club-lengths.
- `holeRules.unplayableTreeReach`: the button is offered off the green and tee when a trunk is this close (m) or the ball is under a canopy; always in a bunker.
- `holeRules.treeClearance`: a back-on-the-line drop must be this far (m) from any trunk; the lateral drop prefers the spot clearest of trunks (up to twice this).
- `holeRules.lateralRings`, `holeRules.lateralAngleSteps`: the lateral search: rings out to the relief radius, points per ring.
- `holeRules.backOnLineMax`, `holeRules.backOnLineStep`: how far back on the line (m) is searched, and the step.
- `holeRules.settleReach`, `holeRules.settleStep`, `holeRules.settleAngleSteps`: the place rule for a ball that would roll away: rings (m) searched round the drop for a spot where it stays.
- `holeRules.lostBall.corridorDistance`: a ball at rest in the rough further than this (m) from the line of the hole...
- `holeRules.lostBall.treeRadius`, `holeRules.lostBall.minTrees`: ...with at least `minTrees` trees within `treeRadius` m is lost (stroke and distance).

## golfer
The golfer built in code (src/player/golfer.ts), posed with two-bone IK each frame (course/golf-1 item 5).
- `golfer.shirt`, `golfer.trousers`, `golfer.cap`: colours.
- `golfer.clubHeadY`: the club head's height at the ball (m).
- `golfer.spine`, `golfer.upperArm`, `golfer.foreArm`, `golfer.thigh`, `golfer.shin`, `golfer.ankle`, `golfer.shoulderHalf`, `golfer.hipHalf`: body sizes (m): hips to shoulders, the arm and leg bones, ankle height, half the shoulder and hip widths.
- `golfer.trailDrop`: the trail shoulder sits this much lower (m), as a golfer's does at address.
- `golfer.shoulderReach`: a shoulder moves up to this far (m) toward its hand when the arm alone cannot reach the grip.
- `golfer.armPerSwing`: the arms turn this much per radian of swing angle on a full swing (the wrists' cock and fold make up the club's angle at the top and finish).
- `golfer.wristCock`, `golfer.wristFold`: radians the club hinges at the wrists at the top of the backswing and folds through at the finish.
- `golfer.shoulderTurn`, `golfer.shoulderTurnThrough`, `golfer.hipTurn`, `golfer.hipTurnThrough`: turn (rad) per radian of swing back and through; `golfer.puttTurnScale` scales them on a putt.
- `golfer.full`, `golfer.putt`: the stance for a full swing and a putt: feet line to ball, hips back of the feet, hip height, spine tilt (rad), the club's lie (rad from flat), the club's length from the hands, hands ahead of the ball toward the target, half the stance width (m).
- `golfer.walk`: walking: hip height, bob (m), forward lean (rad), stride (each foot's reach, m), foot lift, half the feet's spacing, arm swing (m).

## swingPose
- `swingPose.backswingPerPower`: club rotation per unit of power.
- `swingPose.puttBackswingScale`: backswing scale for putts.
- `swingPose.followThrough`: follow-through rotation.
- `swingPose.puttFollowThroughScale`: follow-through scale for putts.
- `swingPose.followThroughRate`: the follow-through eases out to the finish at this rate (1/s, exponential).

## preview
- `preview.stepDt`: preview simulation step.
- `preview.puttStepDt`: preview step for putts.
- `preview.maxTime`: preview length (s).
- `preview.minPower`: lowest power previewed.
- `preview.dotSpacing`: metres between preview dots (7; was 3, cut for clutter).
- `preview.puttDotSpacing`: metres between putt preview dots (0.6; was 0.25).
- `preview.dotSize`: the size of a preview dot (0.42, world-ish units, clamped to 3-28 px on screen).
- `preview.puttDotSize`: a putt's preview dots are smaller (0.16): they are near the camera and 0.6 m apart.
- `preview.puttFadeTo`: the putt preview draws the whole roll to rest (or into the cup), so the break reads all the way to the hole; its dots fade from full to this opacity at the end. (The original showed only 40 % of the roll, at least 1.5 m.)
- `preview.spreadRefresh`: seconds the aim must stay still before the two dispersion markers (where a missed tap lands, hooked and sliced) are simulated again (until then the last ones are turned round the ball to the new aim). The full-power ghost dots and the dispersion arc's dots are gone.
- `preview.powerStep`: the preview simulates power in steps of this (1%), so a power already seen (the meter rises and falls) is never simulated again.
- `preview.aimStep`: aim (radians) is simulated in steps of this (0.06°, about 15 cm at 150 m).
- `preview.accuracyStep`: accuracy is simulated in steps of this.
- `preview.maxSimsPerFrame`: the most preview runs in one frame; over budget, the last result stays on screen for a frame.
- `preview.cacheSize`: preview runs kept per ball position and club before the cache is cleared.

## camera
- `camera.fov`, `camera.near`, `camera.far`: perspective camera.
- `camera.flyoverTime`: hole flyover length (s) for a hole up to `flyoverBaseLength` metres; each metre beyond adds `flyoverPerMetre` seconds.
- `camera.flyoverLookAhead`: the flyover looks this far ahead along the hole's centre line (tee, fairway, pin).
- `camera.flyoverTurn`: the flyover's heading is the centre line's direction over this many metres either side, so it turns smoothly round a dogleg.
- `camera.flyoverStartUp`, `camera.flyoverEndUp`, `camera.flyoverBack`: flyover heights above the ground and the distance behind the point on the centre line.
- `camera.damping`: general follow damping.
- `camera.addressBack`, `camera.addressUp`, `camera.addressLookAhead`, `camera.addressLookUp`: address view.
- `camera.puttBack`, `camera.puttUp`, `camera.puttLookAhead`: putting view, lower and closer than the original (2.1 m back, 0.8 m up, looking 5 m ahead; was 2.8, 1.3, 4).
- `camera.puttSide`: the putting view sits this many metres to the right of the aim line, away from the golfer (who stands on the left), so the golfer does not hide the line (0.45 before course/golf-1).
- `camera.walkBack`, `camera.walkUp`, `camera.walkLookAhead`, `camera.walkLookUp`, `camera.walkDamping`: walking to the ball: the camera this far behind and above the golfer, looking this far ahead of him and this high, catching up at this rate (1/s).
- `camera.golferFadeNear`, `camera.golferFadeFar`, `camera.golferFadeMin`: the golfer fades to `golferFadeMin` opacity as the camera comes within `golferFadeFar` to `golferFadeNear` metres of his chest (the putting view), so the line and the hole show through.
- `camera.topDownMargin`: the top-down putting view (V or the view button) frames the ball and the hole with this many metres to spare round them.
- `camera.topDownMinHeight`: the top-down view is never lower than this (m), so a short putt still shows the green round it.
- `camera.topDownBack`: the top-down camera sits this share of its height behind the midpoint, so the view tilts slightly along the putt rather than straight down.
- `camera.chaseBack`, `camera.chaseBackPerSpeed`, `camera.chaseBackExtraMax`, `camera.chaseUp`, `camera.chaseDamping`, `camera.chaseMinSpeed`: ball chase view.
- `camera.groundClearance`: least height above the terrain.
- `camera.riseMax`, `camera.risePerSpeed`: the chase camera rises above `chaseUp` by `risePerSpeed` metres per m/s of the ball's ground speed, up to `riseMax`, so long shots are seen from higher and the landing area stays in view.
- `camera.lineSamples`, `camera.lineClearance`: the line from the ball to the camera is sampled at this many points; where the terrain comes within `lineClearance` metres of it (tapering to none at the ball), the camera is raised until it clears (no hill between the camera and the ball).
- `camera.frameMargin`: the ball is kept within this fraction of the half field of view (the smaller of horizontal and vertical) from the centre; when the damped look lags further, it is turned toward the ball.
- `camera.replaySideMin`, `camera.replaySideMax`, `camera.replaySidePerMetre`: the replay camera's distance off to the side of the shot's line: this many metres per metre of shot, between the min (a short putt) and the max (a long approach).
- `camera.replayBack`: the replay camera also sits back behind the ball by this fraction of its side distance, so the shot runs away from it at an angle rather than straight across.
- `camera.replayUp`, `camera.replayUpMin`: its height above the ball, as a fraction of the side distance, never below the min (m).
- `camera.replayDamping`: how quickly it follows the ball (higher is tighter).
- `camera.tiltReach`, `camera.tiltDeadband`, `camera.tiltMax`, `camera.tiltShare`: at address the view tips toward the ground the shot goes to: the rise or fall per metre to `tiltReach` m ahead (or the pin if nearer), less `tiltDeadband`, at most `tiltMax`, times `tiltShare`. A tee high above the green looks down on it; level holes are unchanged.
- `camera.titleOrbitRadius`, `camera.titleOrbitHeight`, `camera.titleOrbitSpeed`: title screen orbit round the middle of the first hole's tee and pin.

## render
- `render.golferModel`: `realistic` (the MakeHuman golfer with mocap clips, assets/golfer/) or `simple` (the golfer built in code; also shown while the model loads and if it fails).
- `render.maxPixelRatio`: device pixel ratio cap.
- `render.minPixelRatioScale`: the lowest adaptive resolution scale.
- `render.slowFps`, `render.fastFps`: frame rates that step resolution down or up.
- `render.pixelRatioDown`, `render.pixelRatioUp`: step sizes for adaptive resolution.
- `render.exposure`: tone mapping exposure.
- `render.fogColor`, `render.fogNear`, `render.fogFar`: fog.
- `render.sunElevationDeg`, `render.sunAzimuthDeg`: sun position.
- `render.turbidity`, `render.rayleigh`, `render.skyScale`: sky shader.
- `render.hemiIntensity`, `render.sunIntensity`: lights.
- `render.shadowMapSize`, `render.shadowBox`, `render.shadowFar`, `render.shadowBias`, `render.sunDistance`: sun shadow.
- `render.ballVisualScale`: the ball is drawn this many times its real size (2) so it reads on screen; the physics radius (`ball.radius`) is unchanged, so carries, rolls and the cup are not affected. The sprite's halo scales with it, and the sprite is raised so the bigger ball sits on the ground.
- `render.ballMinScale`: the drawn ball's smallest growth factor (1.6, before ballVisualScale).
- `render.ballScaleDistance`: beyond 1.6 x this many metres from the camera the drawn ball grows with distance (distance / this), so it reads from afar.
- `render.tracerPoints`: ball tracer length.
- `render.tracerFadeSeconds`: a tracer point fades from `tracerOpacity` at the ball to nothing over this many seconds, so the trace fades behind the ball.
- `render.tracerOpacity`: the tracer's opacity at the ball (the original's constant 0.7).
- `render.bakeResolution`: metres per texel of the baked surface map.
- `render.terrainStep`: terrain mesh spacing (m).
- `render.loadSliceMs`: at startup the world is built in slices of about this many milliseconds, a frame between each, so the page stays responsive behind the loading bar.

## terrain
- `terrain.noiseAmp`, `terrain.noiseFreq`: broad terrain noise.
- `terrain.detailAmp`, `terrain.detailFreq`: fine terrain noise.
- `terrain.hillStart`, `terrain.hillEnd`, `terrain.hillBase`, `terrain.hillVary`, `terrain.hillFreq`, `terrain.hillOffset`: hills off the fairway.
- `terrain.teeRaise`, `terrain.teeBlend`: tee box height and blend.
- `terrain.greenRaise`, `terrain.greenSlopeZ`, `terrain.greenSlopeX`, `terrain.greenBlendStart`, `terrain.greenBlendEnd`: green height, slope and blend.
- `terrain.greenFlatStart`, `terrain.greenFlatEnd`: the green's plane (the hole's `greenSlope`, laid over the ground last) covers the green and eases back to the ground between these multiples of the green's radii (course/golf-1 item 1).
- `terrain.greenWaterStart`, `terrain.greenWaterEnd`: near a pond (in multiples of its radii) the plane gives way to the bank; the putting surface ends at `greenWaterEnd`.
- `terrain.greenBunkerEnd`: round a bunker the plane gives way from `bunkerBlendEnd` to this (multiples of the bunker's radii), and the putting surface ends there, so no bunker lip is on the green.
- `terrain.bunkerDepth`, `terrain.bunkerBlendStart`, `terrain.bunkerBlendEnd`: bunker depth and blend.
- `terrain.waterDrop`: water surface below the ground.
- `terrain.bankHeight`, `terrain.bankRise`, `terrain.bankStart`, `terrain.bankEnd`, `terrain.bankSoftness`, `terrain.bankCutoff`: water banks.
- `terrain.bedDepth`, `terrain.bedStart`, `terrain.bedEnd`: water bed.
- `terrain.waterSurfaceReach`, `terrain.waterSurfaceMargin`: where the water mesh is drawn.
- `terrain.fairwayWobble`, `terrain.fairwayWobbleFreq`, `terrain.fairwayWobbleOffset`: fairway edge wobble.

## forest
- `forest.count`, `forest.attempts`, `forest.seedOffset`: number of trees, placement tries, rng seed offset.
- `forest.spreadX`, `forest.spreadZ`, `forest.extraX`, `forest.extraZ`: placement area.
- `forest.fairwayClearance`, `forest.greenClearance`, `forest.waterClearance`, `forest.teeClearance`: keep-out distances.
- `forest.thinRightX`, `forest.thinBehindPin`, `forest.thinChance`: thinning zones.
- `forest.minScale`, `forest.scaleRange`: tree size.
- `forest.pineChance`: share of pines.
- `forest.trunkRadius`, `forest.trunkHeight`: trunk collider.
- `forest.pineCanopyY`, `forest.pineCanopyRadius`, `forest.roundCanopyY`, `forest.roundCanopyRadius`: canopy colliders.
- `forest.meshSeedOffset`: rng seed offset for the tree meshes.
- `forest.clusterFairwayClearance`, `forest.clusterBunkerClearance`, `forest.clusterSpacing`: a hole's placed clumps (`forest.clusters` in its data, e.g. a dogleg's corner): metres off the fairway's edge, multiples of a bunker's radii, and metres between trees. A hole's data can also set its own tree `count` and turn the hole-1 thinning (`thinRight`) off.
- `forest.nearDistance`: within this, trees draw as meshes rather than billboards.

## grass
- `grass.min`, `grass.low`, `grass.high`: blade layers for the quality tiers' grass levels (Low, Medium, High); each has `n` (grid size), `spacing`, `bladeH`, `bladeW`. `min` is a short, sparse patch (about 32k blades at most) for slow devices.
- `grass.pressSlots`: footprints remembered for flattening grass.
- `grass.centreAhead`: how far ahead of the camera the grass patch is centred.
- `grass.tilesPerSide`: each grass layer's square is cut into this many tiles a side; only tiles in view, inside the fade circle and over ground that grows grass are drawn.
- `grass.coverageCell`: metres per cell of the coarse map of where grass grows (green, sand and water grow none), which tiles are checked against.

## audio
The impacts (footsteps, landings on grass and green, trees, cup, lip-out, putter tap) are recordings from Kenney Impact Sounds (assets/sounds/); the club strike, splash, wind and birds are synthesised (src/audio/sound.ts). Each impact's synthesised version stays as the stand-in until its recording is decoded. Every sound goes through the mixer (src/audio/mixer.ts): the ball and club on the sfx bus, wind and birds on ambient, the settings clicks on ui; the three feed master, then a limiter. These are each sound's role volume (0 to 1); `audio.level` levels each version on top.
- `audio.strike`: a club striking the ball at full power; it falls to 30% at no power.
- `audio.putt`: the putter's tap at full strength.
- `audio.land`: the ball landing or bouncing at `landFullSpeed` or more; quieter below.
- `audio.tree`: the ball hitting a tree.
- `audio.footstep`: a footstep walking to the ball (quieter off the rough).
- `audio.cup`: the ball dropping into the cup (and a lip-out).
- `audio.splash`: the ball going into the water.
- `audio.wind`: the wind's hiss at full wind; a quarter of it in still air.
- `audio.windCutoffHz`: the wind's low-pass filter frequency.
- `audio.windFullMs`: the wind speed (m/s) at which the hiss is at full volume.
- `audio.birds`: a bird's chirps.
- `audio.birdGapMin`, `audio.birdGapMax`: seconds between birds (random in between).
- `audio.samplePitch`: each recording plays at a random pitch within this fraction either side (0.06 = ±6%), so repeats do not sound identical.
- `audio.landFullSpeed`: m/s at which a landing (and, at a quarter of it, a lip-out) is at full volume.
- `audio.treeFullSpeed`: m/s at which a tree hit is at full volume.
- `audio.treeMediumAt`: above this fraction of full volume a tree hit uses the heavier wood knock (impactWood_medium), below it the light one.
- `audio.canopyKnock`: a hit through the canopy knocks at this fraction of a trunk hit (with a synthesised leaf rustle).
- `validate.par3MaxM`, `validate.par4MaxM`: the hole validator's par lines: a par 3 is up to 250 m, a par 4 up to 470 m, a par 5 beyond (length along tee, fairway points and pin).
- `validate.pinGreenMax`: the pin must sit within this share of the green's radii from its centre (0.85: not on the outline's last 15 %), and on the putting surface.
- `validate.teeHazardClear`: the tee must be at least this many radii from every bunker's and the pond's centre (1.5: half a radius clear of the edge).
- `validate.fairwayInsetShare`: every fairway point, and the centre line between them, must stay this share of the fairway's half width inside the OB line.
- `validate.greenWaterMax`: the most of the green's outline open water may cover (hole 1's pond laps about 7 %).
- `validate.minPuttingShare`: the least of the green's outline that must stay putting surface after bunkers' lips and the pond's bank.
- `validate.bunkerWaterMax`: the most of a bunker that may lie in the pond (0: none).
- `validate.treeCentreClear`: no tree's trunk within this many metres (or its canopy radius, if larger) of the play line (tee, fairway points, pin).
- `validate.carryFractions`: the playability search's shots: each club's carry times each of these.
- `validate.searchFanDeg`, `validate.searchDirections`: the search's directions: this many, fanned this many degrees either side of the line to the pin.
- `validate.searchCell`, `validate.searchBeam`: the search merges landing spots within one cell (metres) and keeps this many nearest the pin after each shot.
- `validate.rockTeeClear`: the `rocks` rule: no rock within this many metres of the tee box (and none on the green, in the pond or a bunker, or within its radius plus `treeCentreClear` of the play line).
- `validate.teeSlopeMax`, `validate.greenSlopeMax`, `validate.fairwaySlopeMax`: the `slopes` rule: the tee box's tilt (4 %), the putting surface's steepest (3.5 %), and the fairway's centre line measured over 6 m (38 %; a pond's bank, a bunker's dip and the green's apron skipped).
- `validate.corridorClear`: the `corridor` rule: no trunk, 0.6 of a canopy or rock within this many metres of the fairway's centre line.
- `validate.elevationCarry`: the playability search plays uphill longer and downhill shorter: a shot's carry less the rise to where it lands times this.
- `validate.entityPinClear`: no placed entity (Arcade's hazards, pickups, enemy spawns) within this many metres of the pin (the contract's 3 m).
- `audio.level.recorded`, `audio.level.synth`: each sound's gain on top of its role volume, per version (recorded, synthesised), set from a measurement so the two versions of a sound sit within 3 dB, the strike loudest, the footsteps under the impacts and the ambience well under both. Measure again after changing a sound: `node tests/audio/measure.mjs` (each sound rendered offline through the mixer, five takes; peak and the loudest 400 ms, K-weighted, in LUFS). Levelled (December 2026), at full volume: strike -26 LUFS (peak -3 dBFS); landings, trees, cup, lip-out, splash, putt -31 to -34; footsteps -41 to -42; wind at full -47, a bird -47; a settings click -41. Before: tests/audio/levels-before.md; after: tests/audio/levels-after.md.
- `audio.uiClick`: the settings panels' click.
- `audio.bus`: each bus's level with its slider at 100% (master, sfx, ambient, ui): the player's volume multiplies it.
- `audio.limiter`: the compressor on master, set as a limiter (threshold dB, knee dB, ratio, attack and release in seconds), so stacked sounds cannot clip.
- `audio.panelLongPressMs`: holding the sound button this long (or a double click) opens the sound panel; a click still mutes.

## input
Gamepad (Gamepad API, standard mapping); the bindings themselves are in src/input/bindings.ts and the player's own are kept in localStorage.
- `input.deadZone`: stick deflection under this is ignored; above it, the rest of the travel maps to 0 to 1.
- `input.stickClubAt`, `input.stickClubRelease`: the left stick pushed up or down past `stickClubAt` changes club once; it must come back under `stickClubRelease` before it changes again.
- `input.padAimCurve`: the aim speed is the stick's deflection (after the dead zone) to this power, so small pushes aim finely.

## quality
The quality tiers (`src/render/quality.ts`, `docs/robustness.md`). High is the look the game shipped with.
- `quality.storageKey`: the localStorage key the settings menu's choice is kept under.
- `quality.default`: the choice before the player makes one (`auto`).
- `quality.tiers.<low|medium|high>`: `maxPixelRatio` (the cap before the adaptive scale), `grass` (`min`, `low` or `high` layers), `shadows` and `shadowMapSize` (the sun's shadow), `treeNearDistance` (trees nearer than this are meshes, further ones billboards; High is `forest.nearDistance`), `terrainDetail` (0 to 2: the ground shader's noise layers), `waterDetail` (0 or 1: wave normals and foam noise), `golferLod` (the realistic golfer's mesh: 0 the full one, 1 the light one).
- `quality.benchSkipFrames`, `quality.benchFrames`: Auto's startup benchmark skips this many frames of the title orbit (shader compiles), then takes the median of this many.
- `quality.benchSlowMs`, `quality.benchFastMs`: a median over the slow time steps a tier down (two over twice it), under the fast time a tier up (to the hints' ceiling).
- `quality.adaptWindowS`: frame times are averaged over windows this long for the adaptive resolution (`render.slowFps` and the rest) and the in-play step down.
- `quality.downgradeMs`, `quality.downgradeAfterS`: Auto steps a tier down when windows average over this many ms for this long at the lowest resolution scale.
- `quality.lowMemoryGb`, `quality.midMemoryGb`, `quality.lowCores`, `quality.midCores`: device hints: at or under the low values Auto starts at Low, at or under the mid values at Medium.

## arcade.generator
Arcade's hole generator (`src/game/arcade/generator.ts`, described in `docs/generator.md`). Ranges are `[min, max]`; tables of weights are drawn by weight. Changing a value changes every seed's holes (and the daily run).
- `arcade.generator.maxAttempts`: attempts per hole: the first from the hole's seed, each retry from a seed derived from it, until one passes the course validator (the property test finds no hole that needs more than a few).
- `arcade.generator.length`: the hole's length in metres by par, kept inside `validate.par3MaxM`/`par4MaxM` so the par always fits.
- `arcade.generator.parWeights`: the par of a hole asked for without one (`generateHole` with no par).
- `arcade.generator.coursePars`: a run's mixes of par 3s, 4s and 5s (each 9 holes, par 35 to 37); a run takes one and shuffles it so no act has three of one par and no boss hole is a par 3.
- `arcade.generator.templates`: the fairway's shape by par, by weight: straight, dogleg left or right, hockey stick left or right (par 4), S-bend and double dogleg (par 5).
- `arcade.generator.hockeyAngle`, `hockeyFromPin`: a hockey stick's late turn (radians) and how far short of the pin it turns (m).
- `arcade.generator.doubleAngle`, `doubleSecondFromPin`: a double dogleg's two turns (radians; the first at `doglegCorner`, the second this far short of the pin, the other way).
- `arcade.generator.pineScale`: the scale of the tall pines in a corner's clump (by the act's `cornerPines`).
- `arcade.generator.bigTreeScale`: a specimen tree's scale (2-3 times a normal tree; collision scales with it).
- `arcade.generator.rockSize`, `outcropSize`: a boulder's radius and an outcrop's (m).
- `arcade.generator.doglegAngle`, `doglegCorner`: a dogleg's turn (radians) and where it turns (metres from the tee, the drive's landing).
- `arcade.generator.sbendAmp`: an S-bend's swing of heading (radians); about 25 m either side of the tee line on a par 5.
- `arcade.generator.straightDrift`: a straight hole's starting angle and drift over its length (radians).
- `arcade.generator.fairwayStart`: where the fairway starts, metres from the tee, by par; `fairwayStep`: metres between its points; `greenGap`: it stops this far short of the green's edge.
- `arcade.generator.maxGreenSlope`, `greenSlopeBack`, `greenSlopeSide`: the green's tilt (rise per metre) before any silly green; at most 1.8 % in all, so putting stays fair.
- `arcade.generator.obSide`, `obBehindGreen`, `obBehindTee`: the OB line's room beside the hole, behind the green and behind the tee (metres).
- `arcade.generator.crossingFromPin`, `crossingAlong`, `crossingAcrossExtra`: a par 5's crossing pond: this far short of the pin, this deep, and this much wider than the fairway either side. `par3CrossingAt`: a par 3's carry over water, as a share of its length.
- `arcade.generator.pondAlong`, `pondAcross`: a side pond's radii along and across the hole.
- `arcade.generator.bossExtraHazards`: hazards a boss hole adds over its act's.
- `arcade.generator.maxTrees`: the most scattered trees on a hole (a big S-bend's area would otherwise grow 450).
- `arcade.generator.acts[]`: per act (Meadow, Links, Badlands): `style`; `halfWidth` and `greenRadius` (metres); bunkers round the green, in the landing zone and small pot bunkers; the chance of a side pond (`waterChance`), a par 5's crossing pond (`crossingChance`) and a par 3's (`par3CrossingChance`); `treeDensity` (scattered trees per 1000 m² of the woods' area; hole 1 has about 2.5); trees in a dogleg's corner clump and side clumps; `modifierChance` and the silly greens by weight (a boss hole always has one); hazard counts by type; `roadChance` (a car road across: on a par 5 in place of the crossing pond, half as often mid-hole); pickups and their kinds; enemy spawns and kinds; `bossEnemy` (the Badlands boss is the groundskeeper). The first look: `openers` (the bird by the landing zone on the act's holes in turn: a plover on the run's hole 1, geese on hole 2) else drawn from `landingKinds`. The shapes: `doglegScale` (the turns' angles times this), `cornerPines` (the chance a corner's clump is tall pines), `bigTrees` and `bigPine` (specimen trees and the chance each is a pine), `rocks` and `outcropChance` (boulders and the chance each is an outcrop), and `elevation`: `modes` (downhill, uphill or level by weight; the run's first hole is always downhill), `drop` and `maxGrade` (the height between tee and green, at most this share of the length), `teeMoundChance`/`teeMound` (a raised tee, m), `plateauChance`/`plateau` (a plateau green, m; more often uphill), `ridgeChance`/`ridge` (a ridge across the fairway), `sideHills`/`sideHill` (hills beside it, m), `valleyChance`/`valley` (a hollow where the drive lands, m). Every mound's bank is capped by grade in the code.
- `arcade.generator.entity`: the placed entities' parameters, in the hazard runtime's own names and units (`docs/hazards.md`): a barrel's `blastRadius` (m), a trampoline's `restitution`, a sprinkler's `radius` (m), `strength` (m/s² push) and `period` (s), a gust's `radius` (m), `strength` (m/s) and `period` (s), a car road's `speed` (m/s) and `cars`; `landing`: where a par 4's or 5's tee shot lands (m from the tee) for the first look; `specialBalls`: the items a `ball` pickup may hold.
- `arcade.generator.styles`: the acts' looks (`meadow` is the hand-made look and changes nothing): `windKmh` (the hole's wind is drawn between these, in place of 0 to `wind.maxKmh`); `terrain` (values over `terrain.*`: the Links' dunes, the Badlands' broken ground); `trees` (the species mix: pine, round, dead); `rocks` (the style's scatter of small rocks off the play corridor: physics, like a hole's own `rocks`); `ground` (the ground shader's and grass blades' colours, RGB 0 to 1); `sky` (fog colour and distances, the sky's turbidity and rayleigh, the hemisphere light's ground colour); `foliage` (tree leaf colours).

## robust
- `robust.saveKey`: the localStorage key of the save data (`src/game/save.ts`).
- `robust.restoreTimeoutS`: a lost WebGL context not restored within this many seconds: the card offers Restart hole.
- `robust.autoContinueKey`: the localStorage flag (a time) Restart hole sets when it must reload (graphics lost for good), so the reloaded page continues the saved round at once; honoured within a minute.
- `robust.faultAfterFrames`: `?fault=frame` throws after this many frames at address.

## arcade.run
The Arcade run (`src/game/arcade/run.ts`, `offers.ts`; design/roguelite-scope.md section 3). The run branch owns this section.
- `arcade.run.holes`, `acts`, `holesPerAct`, `actNames`: 9 holes in 3 acts of 3 (Meadow, Links, Badlands); the pro shop opens after the draft of each act's last hole.
- `arcade.run.bank`: strokes in the bank at the start (8: 7 after the R6 balance pass, `production/qa/evidence/balance-1/balance.md`, and 8 since the hillier, dog-legged courses of course/variety played about 2 strokes harder a run, `production/qa/evidence/course-variety/results.md`; 15 before R6). Each hole takes its strokes over par from the bank and gives back 1 for each stroke under par; at 0 the run is over.
- `arcade.run.bagSize`: the most clubs the bag holds (5); a club is not offered or sold to a full bag.
- `arcade.run.coins`: coins for a hole: `par` 1, `birdie` 3, `eagle` 8, `albatross` 12, `holeInOne` 15 (instead of the others), `chipIn` +2 (holed from off the green with a full club).
- `arcade.run.style`: style points (part of the score): `chipIn` 3, `holeInOne` 10, `longPutt` 2 for a putt holed from `longPuttMetres` (6) or more, `cleanHole` 1 for par or better with no missed tap.
- `arcade.run.draft.offers`: picks offered after each hole (3). `rerollCost` coins for the first reroll, `rerollStep` more for each after; `bankStrokes`: strokes a bank pick adds (1; 2 before R6); `kindWeights`: how often each kind (upgrade, club, ball, repair, bank) is drawn (a kind with nothing to offer is skipped).
- `arcade.run.shop.slots`: stalls in the pro shop besides `repairs` repair kits; `rerollCost`/`rerollStep` as the draft's; `kindWeights` for the stalls (upgrade, club, ball).
- `arcade.run.rarityWeights`: by act, the weights of common, rare and cursed items (rarer items get likelier each act).
- `arcade.run.seedMax`: a new run's random seed is 1 to this (shown on the title card; `?seed=` sets it). A daily run's seed is the day's `dailySeed` (`src/game/arcade/runCourse.ts`), the same for everyone on a UTC day.
- `arcade.run.bossBannerSeconds`: how long the tee's "Boss hole" banner shows on the third hole of each act (2.5 s).

## arcade.items
Clubs, upgrades, special balls and wear (`data/arcade/items.json`, `src/game/arcade/items.ts`, `modifiers.ts`, `wear.ts`; design/roguelite-scope.md 4.1-4.3). The run branch owns this section.
- `arcade.items.durability`: a club's durability when new (100).
- `arcade.items.wear`: durability a club loses: a clean `swing` 2, a `mishit` 5, a `bunker` shot 8, a `tree` hit 6, an `enemy` hit 4, an `explosion` 10 (times the club's wear stat; a swing's cost also takes its wearAdd).
- `arcade.items.worn`: below this (30) a club is worn: carry x`wornCarry` (0.9) and the accuracy zone x`wornAccuracy` (0.8).
- `arcade.items.cracked`: below this (10) a club is cracked (shown on the club card) and a mishit snaps it with chance `snapChance` (0.35, from the run's seeded stream).
- `arcade.items.ductTapeDurability`: Duct Tape saves a club that breaks once, at this durability (5).
- `arcade.items.repair`: durability a repair kit restores (40).
- `arcade.items.carrySpeedExponent`: a carry factor c launches the ball at c^0.8 of the club's speed (measured on flat ground: +8% carry is about +8% on the driver and the 7 iron).
- `arcade.items.prices`: pro shop prices in coins: upgrades by rarity (`common` 4, `rare` 8, `cursed` 6), `club` 7 (rare clubs x1.4), `ballCommon` 3, `ballRare` 5, `repair` 3; an item's own `price` in items.json wins.

## difficulty.arcade
- `difficulty.arcade`: Arcade's rules (`?mode=arcade`); a copy of Casual's. Hole entities and silly greens exist only in this mode.

## arcade.hazards
The Arcade hazards (`src/game/entities/`, `docs/hazards.md`). Each type's values are defaults a hole's `params` can override per entity.
- The `entities` course rule's distance from the pin is `validate.entityPinClear` (one rule for hand-made and generated holes).
- `arcade.hazards.barrel`: `radius`, `height` (m); `blastRadius` (m); `strength` (m/s of impulse at the barrel, falling off as `(1 - d/blastRadius)^falloffPower`); `upBias` (upward share of the throw); `jitter` (seeded spread of the direction); `golferReach`, `clubReach` (how near the golfer's body or swinging club sets it off); `chainDelay` (s before a barrel caught in a blast goes); `knockSeconds` (the golfer's stagger).
- `arcade.hazards.trampoline`: `radius`, `height` (m); `restitution` (launch speed per unit fall speed); `minLaunch` (m/s floor of a bounce); `rollLaunch` (m/s up given to a rolling ball); `keep` (horizontal speed kept); `cooldown` (s before the mat takes the ball again).
- `arcade.hazards.sprinkler`: `radius` (m); `strength` (m/s² push); `period`, `onTime` (s); `spin` (rad/s of the jet); `spread` (rad either side of the jet); `maxHeight` (m: a ball flying higher is not pushed).
- `arcade.hazards.car_road`: `speed` (m/s), `cars` per road; van size `halfLength`, `halfWidth`, `height`; `accel`, `brake` (m/s²) and `stopDistance`, `clearance` (m) for braking for the golfer; `roofRestitution`, `roofKeep` (a ball landing on the roof); `sideRestitution`, `sideKeep`, `sidePop` (a ball hitting a side); `carrySpeed`, `carryMax`, `releaseUp` (riding the roof and the hop off); `edgeFade` (m over which vans fade in and out at the road's ends).
- `arcade.hazards.gust_zone`: `radius` (m); `strength` (m/s of wind); `period`, `duration`, `warn` (s: the leaves telegraph this long before); `edge` (share of the radius over which the gust fades out).
- `arcade.hazards.particles`: `maxScreenShare` (the most of the view's height a blast, spray or leaf particle covers, 2.5 %), `nearCull` (m: none drawn nearer the camera than this), so a leaf blown past the putting view's camera never fills it.
- `arcade.hazards.sounds`: `falloffM` (m: hazards further from the camera are quieter); the gain of each sound (`explosion`, `trampoline`, `car`, `horn`, `sprinkler`, `tick`, `gust`, `knock`); `tickSeconds` (the sprinkler's tick interval).

## arcade.greens
The silly greens (`src/game/sillyGreens.ts`, `docs/hazards.md`).
- `arcade.greens.cupFlatStart`, `arcade.greens.cupFlatEnd`: the modifier is zero within the first distance of the cup and full beyond the second.
- `arcade.greens.waves`: `amp` (m), `wavelength` (m), `speed` (m/s).
- `arcade.greens.molehills`: `amp` (m), `spacing` (m grid), `radius` (m), `period` (s).
- `arcade.greens.tilt`: `slope` (rise per metre of each new tilt), `seconds` (easing to it after a putt).
- `arcade.greens.turntable`: `amp` (m), `ridges`, `rpm`, `innerRadius`, `outerRadius` (m).
- `arcade.greens.ice`: `rollDecelScale`, `muScale` (multipliers on the green's rolling deceleration and friction).
- `arcade.greens.meshStep`: the moving green mesh's vertex spacing (m); smaller is closer to the physics between vertices.
- `arcade.greens.previewRefresh`: s between putt preview re-simulations while aiming on a moving green. The "Silly green" chip shows during the flyover and the first address of the hole.

## arcade.walk
Arcade's free walk between shots, the pickups and the special balls (`src/game/roam.ts`, `src/game/arcade/pickups.ts`, `src/game/entities/pickup.ts`, `src/game/specialBalls.ts`, branch arc/roam). The flow state is `roam` (Arcade's `walk`).
- `walkSpeed`, `runSpeed` (m/s); `accel` (m/s² toward the speed asked for); `turnRate` (1/s the heading eases at); `keyTurnRate` (rad/s: A/D and the arrows turn the camera and him; W/S walk where it looks; the sticks walk across the view); `runStick` (a stick pushed this far runs, as Shift does); `radius` (m: the golfer's body against trunks); `reachBall` (m: within it Space or stopping goes to address); `stopSpeed` (m/s: slower than this near the ball counts as stopped); `camFollowRate` (1/s the camera trails the heading while walking straight on); `stride` (m a step).
- `slope`: `uphillSlow` (speed lost per unit of rise per metre walked uphill), `minFactor` (the least share of the speed kept). `surfaceSpeed`: the speed share on each surface.
- `auto` ("To ball", T or Space): `speed` (m/s), but fast enough to arrive within `maxTime` s; a second press ends it at once.
- `knock` (`session.knockGolfer`, the one knock for enemies and blasts): `seconds` of stagger, `speed` (m/s at strength 1), `decay` (1/s); `fromBlast` (m/s when a blast throws him).
- `pace`: the hole's one pressure (`session.pressure`: the sun bar and the enemies' extra spawns), 0 to 1, is `((t - gracePerPar·par) / ((fullPerPar - gracePerPar)·par))^curve`, t the seconds of play on the hole (`session.paceT`: at the ball, the roam and fights; not the flyover, cards or menus).
- `pickups`: `radius` (m to collect); `glintEvery` [min, max] s between glints, `glintSeconds` long; `coins` and `lostBallCoins` [min, max] by act; `lostBallBallChance` (a lost ball is a common ball, else coins); `repair` (durability a kit adds); `fullBagCoins` (coins for a kit with no worn club); `clubPartRarity` (the rarity rolled by act for a club part); `toastSeconds`.
- `balls` (a boom ball's blast also hurts enemies, `arcade.enemies.boom`; a ghost ball at rest is left alone by them): `whiffSpeed` (m/s: a launch slower than this is a whiff and keeps the ball). `bouncy`: bounces' restitution × `restitutionScale` up to `maxRestitution`; on water at most `maxSkips` skips when the descent is under `skipMaxAngleDeg` and the speed over `skipMinSpeed`, up by `skipRestitution`, keeping `skipKeep` of the speed. `heavy`: launch speed × `speedScale`, no wind, through canopies. `homing`: within `radius` m of the cup the ball is steered at `gain` up to `maxAccel` m/s². `boom`: first landing blasts within `radius` m (barrels go off, other hazards are cleared, the golfer knocked) and hops `hop` m/s. `split`: at the apex two side balls turned ±`angleDeg`; the best finish is kept, the others fade over `fadeSeconds`.

## arcade.enemies
Arcade's enemies and combat (`src/game/enemies/`, `docs/enemies.md`, branch arc/enemies).
- `pressure`: `spawnAt` (the pressure values, `arcade.walk.pace`, at which one more enemy comes: 0.12, 0.36, 0.68; re-tuned for the par-scaled pressure so they come at about the times the old 45 s / 90 s clock had them on a par 4), `spawnRadius` [min, max] m from the golfer, `tries` (spots tried a step).
- `knock`: `friction` (1/s: a knock's push dying away on the walk; the stagger's length is `arcade.walk.knock.seconds`).
- `boom`: a boom ball's blast on an enemy body: `damage` (hp), `knock` (m/s at the centre, 40 % at the edge), `stun` (s).
- `combat`: `engageRange`, `leaveRange`, `strikeRange` (m); `powerRate` (the wind-up meter's rate); `swingTime`, `impactAt` (s); `damage` by grade; `knockback` (m/s); `stunSeconds`; `perfectWear` (the wear's factor on a perfect); `turnRate` (rad/s to face the enemy); `flashSeconds`.
- `coins`: paid when each kind is beaten (by a club or a boom ball).
- `plover`, `gopher`, `goose`, `groundskeeper`: each kind's numbers (hp, speeds, ranges, telegraph and cooldown times); see the header of its file in `src/game/enemies/`.
- `sounds`: `falloffM` and each sound's gain.
