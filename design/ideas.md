# Golf: ideas backlog

Raw ideas, logged 8 Dec 2026. None of these are scheduled yet. The owner's words are kept as
written; notes underneath are first thoughts on fit, not decisions.

## The owner's ideas

1. **Actual hyper-realistic walking, fetching the ball, driving a cart, diving under water to get your ball.**
   - Walking exists (procedural, capped at 4 s, skippable). "Hyper-realistic" means a rigged
     character with animation clips (glTF), foot placement on slopes, and picking the ball up.
   - Cart: drivable vehicle on the terrain height function; a cart path per hole in the course
     format.
   - Diving: an underwater scene under the pond (fog, caustics, swim controls), and the ball
     recovered from the bed instead of a penalty drop.
2. **Upgrades to a club: pick from 3 after each hole.**
   - Roguelite draft on the scorecard screen. Upgrade types: carry +x%, tighter accuracy zone,
     more backspin, less wind drift, softer landing.
3. **Clubs wear out.**
   - A durability value per club, lost per swing (more on mishits and in bunkers). A worn club
     loses carry and accuracy; a broken club is gone.
4. **Enemies to fight off with your golf club (it uses up your wear too).**
   - Melee swings with the equipped club; each hit costs durability, so fighting competes with
     golf for the same resource.
   - Needs a combat state, enemy AI and hit detection.
5. **Silly greens, like they have moving hills every time you putt.**
   - The green's height function becomes animated (rolling waves, rising bumps, a tilting
     plane). Physics already samples a single height function, so it can sample one with time
     in it.
6. **Hazards like explosive barrels, trampolines, cars and angry plovers.**
   - Barrels: blast impulse on the ball and the golfer.
   - Trampolines: high-restitution surfaces.
   - Cars: moving obstacles on a road crossing the hole.
   - Plovers: a bird that swoops at the golfer or steals or knocks the ball.
7. **Scrounge around to find new clubs or balls (ordinary or with special powers).**
   - Pickups hidden around the course, found by walking off the fairway.
   - Special balls could be sticky (no roll), bouncy, heavy (ignores wind), homing near the cup,
     or explosive.

## How they fit together

Ideas 2, 3, 4, 6 and 7 add up to a different game: a **golf roguelite**. A run is a set of
holes; you draft upgrades, manage club wear, scavenge gear and fight things off. That sits
uneasily with the current realistic play, so the likely shape is a separate **Arcade mode**
beside Casual and Real. Both modes would share the engine: the physics, course format, state
machine and input actions.

Idea 1 (realism) pulls the other way and costs the most in art and animation. It suits the
sim side.

## Engine work each idea needs

| Idea | Needs |
|---|---|
| Upgrades, wear, special balls | Club and ball stats as data that modifiers can change; a run-state save |
| Enemies | Combat state in the state machine; enemy entities, AI and hit detection |
| Moving greens | A time-dependent height function, used by physics and mesh alike |
| Hazards | An entity system on the course format (position, trigger, behaviour) |
| Scrounging | Pickups in the course format; an inventory |
| Cart, diving | Vehicle controller; underwater render pass; character rig |
