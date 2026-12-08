# Arcade mode: shared contracts

Agents build Arcade in parallel branches. These are the shapes they share. Change a contract only
by editing this file on `studio` first. The full design is in `design/roguelite-scope.md`.

## Mode

- `difficulty` gains a third value, `'arcade'`, beside `'casual'` and `'real'`. Arcade uses Casual's
  putting aids (big cup, gimme, one-press putts, scaled meter) unless an item changes them.
- Arcade adds a **run** on top of the session: `session.run: RunState | null` (null outside Arcade).

## Config

Each area has its own top-level section in `data/config.json`, with a notes line each:
`arcade.run`, `arcade.items`, `arcade.hazards`, `arcade.greens`, `arcade.generator`,
`arcade.walk`, `arcade.enemies`. Do not edit another area's section.

## Hole entities (course format)

Hole JSON gains an optional `entities` array. Each entry is:

```ts
interface HoleEntity {
  id: string;                 // unique within the hole
  type: EntityType;
  x: number; z: number;       // metres, hole coordinates
  rot?: number;               // radians, optional
  params?: Record<string, number | string | boolean | number[]>;
}
type EntityType =
  | 'barrel' | 'trampoline' | 'sprinkler' | 'car_road' | 'gust_zone'   // hazards (hazards branch)
  | 'pickup'                                                            // pickups (walk branch); params.kind
  | 'enemy_spawn';                                                      // enemies (enemies branch); params.kind
```

- `car_road`: `params.path` is a flat `[x0,z0,x1,z1,…]` polyline, with `params.speed` and `params.cars`.
- `gust_zone`: `params.radius`, `params.strength`, `params.period`.
- `pickup`: `params.kind` ∈ `coins | ball | repair | club_part | lost_ball`; `params.item` is an optional item id.
- `enemy_spawn`: `params.kind` ∈ `plover | gopher | goose | groundskeeper`.
- The validator (`src/game/holes/validate.ts`) checks that each entity is inside OB and not on the tee
  box or within 3 m of the pin. Hand-made holes may have no entities.

### Runtime

`src/game/entities/` holds the pure registry. Each type registers
`{ create(e, ctx), update(state, dt, ctx), onBallContact?, onGolferContact? }`. The view
side lives in `src/view/entities/`. The session steps entities on the fixed game step. All of
their randomness comes from the session RNG, so seeded hook runs stay identical.

## Items (run branch owns these)

- `data/arcade/items.json` holds clubs, upgrades and special balls, each with an `id`.
- Item ids are kebab-case. Special balls are `ball-sticky`, `ball-bouncy`, `ball-heavy`,
  `ball-homing`, `ball-boom`, `ball-ghost` and `ball-split`. The walk branch implements what the balls
  do; the run branch implements owning and choosing them.
- Modifiers stack through `applyModifiers(base: ClubStats, mods: Modifier[]): ClubStats` in
  `src/game/arcade/modifiers.ts`.

```ts
interface RunState {
  seed: number; act: 0|1|2; holeInAct: 0|1|2; holeNumber: number;   // 1..9
  bank: number; coins: number;
  bag: OwnedClub[];            // { itemId, durability, upgrades: string[] }
  balls: Record<string, number>;   // special ball id → count
  activeBall: string | null;
  upgrades: string[];          // run-wide upgrades
  history: HoleResult[];
  unlocksEarned: string[];
}
```

- **Wear:** `wear(club, cause: 'swing'|'mishit'|'bunker'|'tree'|'enemy'|'explosion')`. This is the only
  way durability goes down. Hazard and enemy branches call it; they never write durability directly.

## Flow states

Each branch adds its own states and transitions to `src/game/flow.ts`, and only its own:
- run: `draft`, `shop`, `runOver`, `runWon`
- walk: `roam` (free walk, replacing `walk` in Arcade)
- enemies: `combat`

## Hook

`state()` gains `run` (a RunState snapshot), `entities` (`id`, `type`, position and state for each) and,
in roam, `golfer` (position). Same seed, same inputs: identical `state()`.
