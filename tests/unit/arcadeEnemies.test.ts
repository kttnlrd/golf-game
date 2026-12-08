// Arcade enemies (src/game/enemies/, docs/enemies.md): each enemy's state machine by seed, the
// combat timing → damage and wear, the gopher never moving a ball into a hazard, the mower's
// route and the surface it leaves, and (a property test over many seeds) that no enemy ever
// acts while the golfer addresses the ball or a shot is under way.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { BallSim, SURFACES } from '../../src/game/ball';
import { createRun, runHoles } from '../../src/game/arcade/run';
import { BASE_STATS } from '../../src/game/arcade/modifiers';
import { createGolferBody, startKnock, stepKnock } from '../../src/game/golferBody';
import { pressureAt } from '../../src/game/roam';
import { applyHit, gradeHit, hitEffect, MowGrid, stripePhysics, type EnemyBody, type EnemyEvent, type EnemyHost } from '../../src/game/enemies';
import { makeBody } from '../../src/game/enemies/body';
import { updateGoose } from '../../src/game/enemies/goose';
import { gopherTarget, updateGopher } from '../../src/game/enemies/gopher';
import { mowerRoute, updateKeeper } from '../../src/game/enemies/groundskeeper';
import { updatePlover } from '../../src/game/enemies/plover';
import { ARCADE_TEST_HOLES } from '../../src/game/holes/arcadeTest';
import { seededStreams } from '../../src/game/rng';
import { Session } from '../../src/game/session';
import type { Hole, Surface, XZ } from '../../src/game/types';

const E = CONFIG['arcade.enemies'];
const DT = 1 / 240;

/** A host on open rough: records what the enemies do. */
function hostOf(over: Partial<EnemyHost> = {}) {
  const events: EnemyEvent[] = [],
    knocks: { dir: number; strength: number }[] = [],
    wears: { cause: string; scale?: number }[] = [],
    moves: XZ[] = [];
  const host: EnemyHost = {
    aggressive: true,
    moving: true,
    golfer: createGolferBody(0, 0),
    ballRest: null,
    pin: { x: 0, z: -150 },
    seed: 7,
    surfaceAt: () => 'rough',
    restOk: () => true,
    knockGolfer: (dir, strength) => knocks.push({ dir, strength }),
    moveBall: (x, z) => {
      moves.push({ x, z });
      host.ballRest = { x, z };
    },
    wear: (cause, scale) => wears.push({ cause, scale }),
    line: [
      { x: 0, z: 0 },
      { x: 0, z: -100 },
      { x: 0, z: -200 },
    ],
    halfWidth: 15,
    bounds: { minX: -60, maxX: 60, minZ: -230, maxZ: 20 },
    mow: new MowGrid(() => 'fairway'),
    event: e => events.push(e),
    ...over,
  };
  return { host, events, knocks, wears, moves };
}

/** Steps one body for `seconds`. */
function run(b: EnemyBody, host: EnemyHost, seconds: number, step: (b: EnemyBody, dt: number) => void, until?: () => boolean): number {
  let t = 0;
  for (; t < seconds; t += DT) {
    step(b, DT);
    if (until?.()) break;
  }
  return t;
}

describe('the golfer body and pressure', () => {
  it('a knock pushes him along its heading and dies away; the pressure rises after the grace', () => {
    const g = createGolferBody(0, 0),
      k = startKnock(Math.PI / 2, 4, 0.6);
    let t = 0;
    while (stepKnock(g, k, DT, E.knock.friction)) t += DT;
    expect(g.x).toBeGreaterThan(0.4); // toward +x (heading pi/2)
    expect(Math.abs(g.z)).toBeLessThan(1e-9);
    expect(t).toBeCloseTo(0.6, 1);
    expect(g.state).toBe('knocked');
    // one pressure for the sun bar and the spawns: roam.ts pressureAt, par-scaled
    const P = CONFIG['arcade.walk'].pace;
    expect(pressureAt(P.gracePerPar * 4 - 1, 4)).toBe(0);
    expect(pressureAt(P.fullPerPar * 4, 4)).toBe(1);
    expect(pressureAt(P.fullPerPar * 4 + 500, 4)).toBe(1);
  });
});

describe('plover', () => {
  it('circles, then swoops at a walking golfer in range and pecks him (a knock, no wear); the same seed the same swoop', () => {
    const go = () => {
      const { host, events, knocks, wears } = hostOf();
      host.golfer.x = 0;
      host.golfer.z = 12;
      const b = makeBody('plover', 0, 0, 1, host.seed, 'p');
      const t = run(b, host, 15, (x, dt) => updatePlover(x, dt, host, 'p'), () => knocks.length > 0);
      return { t, events: events.map(e => e.type), knocks, wears, b: { x: b.x, z: b.z, y: b.y } };
    };
    const a = go();
    expect(a.events).toEqual(['swoop', 'peck']);
    expect(a.knocks).toHaveLength(1);
    expect(a.knocks[0].strength).toBe(E.plover.knock);
    expect(a.wears).toEqual([]);
    expect(a.b.y).toBeLessThan(E.plover.hitHeight); // low: a club can reach it
    expect(go()).toEqual(a);
  });

  it('lands by a ball at rest with the golfer far off and pecks it up to peckMax, where a ball can rest', () => {
    const { host, events, moves } = hostOf();
    host.golfer.x = 60; // far away: the ball, not the golfer
    host.ballRest = { x: 5, z: 5 };
    const b = makeBody('plover', 0, 0, 1, 3, 'p');
    run(b, host, 12, (x, dt) => updatePlover(x, dt, host, 'p'), () => moves.length > 0);
    expect(moves).toHaveLength(1);
    expect(Math.hypot(moves[0].x - 5, moves[0].z - 5)).toBeLessThanOrEqual(E.plover.peckMax + 1e-9);
    expect(events.some(e => e.type === 'peck' && e.ball)).toBe(true);
    // nowhere a ball can rest: it pecks and nothing moves
    const h2 = hostOf({ restOk: () => false });
    h2.host.golfer.x = 60;
    h2.host.ballRest = { x: 5, z: 5 };
    const b2 = makeBody('plover', 0, 0, 1, 3, 'p');
    run(b2, h2.host, 12, (x, dt) => updatePlover(x, dt, h2.host, 'p'));
    expect(h2.moves).toEqual([]);
  });

  it('a hit sends it flapping off, then it is gone', () => {
    const b = makeBody('plover', 0, 0, 1, 3, 'p'),
      { host } = hostOf();
    b.y = 1;
    expect(applyHit(b, host.golfer, hitEffect('good', 0.6))).toBe(true);
    expect(b.mode).toBe('flee');
    run(b, host, E.plover.fleeSeconds + 0.1, (x, dt) => updatePlover(x, dt, host, 'p'));
    expect(b.gone).toBe(true);
    expect(b.y).toBeGreaterThan(3);
  });
});

describe('gopher', () => {
  it('tunnels to a ball at rest, waits for the golfer, pops up (the telegraph) and carries the ball within moveMin-moveMax', () => {
    const { host, events, moves } = hostOf();
    host.ballRest = { x: 10, z: -10 };
    host.golfer.x = 80;
    const b = makeBody('gopher', 0, 0, 1, 5, 'g');
    run(b, host, 6, (x, dt) => updateGopher(x, dt, host, 'g'));
    expect(b.mode).toBe('lurk'); // under the ball: the golfer is far
    expect(moves).toEqual([]);
    host.golfer.x = 10 + E.gopher.triggerRange - 1;
    host.golfer.z = -10;
    const popAt = run(b, host, 1, (x, dt) => updateGopher(x, dt, host, 'g'), () => b.mode === 'up');
    expect(popAt).toBeLessThan(0.1);
    expect(events.map(e => e.type)).toEqual(['pop']);
    const t = run(b, host, 5, (x, dt) => updateGopher(x, dt, host, 'g'), () => moves.length > 0);
    expect(t).toBeCloseTo(E.gopher.popTime, 1);
    const d = Math.hypot(moves[0].x - 10, moves[0].z + 10);
    expect(d).toBeGreaterThanOrEqual(E.gopher.moveMin - 1e-9);
    expect(d).toBeLessThanOrEqual(E.gopher.moveMax + 1e-9);
  });

  it('can be bonked while up (beaten, then gone); hidden it cannot be', async () => {
    const { hittable } = await import('../../src/game/enemies');
    const b = makeBody('gopher', 0, 0, 1, 5, 'g'),
      { host } = hostOf();
    b.mode = 'hidden';
    expect(hittable(b)).toBe(false);
    b.mode = 'up';
    expect(hittable(b)).toBe(true);
    expect(applyHit(b, host.golfer, hitEffect('good', 0.5))).toBe(true);
    expect(b.mode).toBe('bonked');
    run(b, host, E.gopher.bonkSeconds + 0.1, (x, dt) => updateGopher(x, dt, host, 'g'));
    expect(b.gone).toBe(true);
  });

  it('never carries a ball into water, out of bounds, onto a slope it rolls off or near the cup (500 seeds)', () => {
    // water east of x = 1, out of bounds south of z = 2, a slope nobody can rest on in a ring
    const surfaceAt = (x: number, z: number): Surface => (z > 2 ? 'ob' : x > 1 ? 'water' : x < -3 ? 'bunker' : 'rough'),
      restOk = (x: number, z: number) => surfaceAt(x, z) !== 'water' && surfaceAt(x, z) !== 'ob' && !(Math.hypot(x, z) > 4.2 && Math.hypot(x, z) < 4.6),
      pin = { x: -2, z: -2 };
    let found = 0;
    for (let seed = 1; seed <= 500; seed++) {
      const to = gopherTarget(makeBody('gopher', 0, 0, 1, seed, 'g'), { x: 0, z: 0 }, { surfaceAt, restOk, pin });
      if (!to) continue;
      found++;
      expect(surfaceAt(to.x, to.z)).not.toBe('water');
      expect(surfaceAt(to.x, to.z)).not.toBe('ob');
      expect(restOk(to.x, to.z)).toBe(true);
      expect(Math.hypot(to.x - pin.x, to.z - pin.z)).toBeGreaterThanOrEqual(E.gopher.pinClear);
    }
    expect(found).toBeGreaterThan(400);
  });
});

describe('geese', () => {
  it('a gaggle chases the golfer; a goose in reach winds up, knocks him and costs the club in hand its enemy wear', () => {
    const { host, knocks, wears, events } = hostOf();
    host.golfer.x = 10;
    const flock = [0, 1, 2].map(i => makeBody('goose', i, 0, E.goose.hp, 9, `q#${i}`));
    const step = (dt: number) => flock.forEach((b, i) => updateGoose(b, dt, host, `q#${i}`, flock));
    let t = 0;
    for (; t < 10 && !knocks.length; t += DT) step(DT);
    expect(events[0].type).toBe('honk');
    expect(knocks.length).toBeGreaterThan(0);
    expect(knocks[0].strength).toBe(E.goose.knock);
    expect(wears[0]).toEqual({ cause: 'enemy', scale: undefined });
    // after the chase and the windup
    expect(t).toBeGreaterThan(E.goose.windup);
  });

  it('a perfect hit stuns (it does nothing while stunned); hp good hits beat it', () => {
    const { host, knocks } = hostOf();
    host.golfer.x = 0.5;
    const b = makeBody('goose', 0, 0, E.goose.hp, 9, 'q');
    b.mode = 'chase';
    applyHit(b, host.golfer, hitEffect('perfect', 1));
    expect(b.stun).toBe(E.combat.stunSeconds);
    run(b, host, E.combat.stunSeconds - 0.1, (x, dt) => updateGoose(x, dt, host, 'q', [x]));
    expect(knocks).toEqual([]);
    expect(b.mode).toBe('stun');
    const c = makeBody('goose', 0, 0, E.goose.hp, 9, 'q');
    for (let i = 0; i < E.goose.hp - 1; i++) expect(applyHit(c, host.golfer, hitEffect('good', 1))).toBe(false);
    expect(applyHit(c, host.golfer, hitEffect('good', 1))).toBe(true);
    expect(c.mode).toBe('flee');
  });
});

describe('combat timing', () => {
  it('the tap grades through the accuracy zones (the club widens them); perfect half wear, good full, a miss nothing', () => {
    expect(gradeHit(0)).toBe('perfect');
    expect(gradeHit(CONFIG.accuracy.perfect * 0.99)).toBe('perfect');
    expect(gradeHit(CONFIG.accuracy.perfect * 1.2)).toBe('good');
    expect(gradeHit(-CONFIG.accuracy.good * 0.99)).toBe('good');
    expect(gradeHit(CONFIG.accuracy.good * 1.05)).toBe('miss');
    expect(gradeHit(CONFIG.accuracy.good * 1.05, { ...BASE_STATS, accuracy: 1.3 })).toBe('good');
    const perfect = hitEffect('perfect', 1),
      good = hitEffect('good', 1),
      miss = hitEffect('miss', 1);
    expect(perfect.wear).toBe(0.5);
    expect(perfect.stun).toBe(E.combat.stunSeconds);
    expect(good.wear).toBe(1);
    expect(good.stun).toBe(0);
    expect(miss).toEqual({ damage: 0, knock: 0, stun: 0, wear: 0 });
  });

  it('damage and knockback come from the club combat stats (Spiked Grip, Weighted Head) and the wind-up', () => {
    const spiked = { ...BASE_STATS, damage: 1.5 },
      weighted = { ...BASE_STATS, knockback: 1.5 };
    expect(hitEffect('good', 1, spiked).damage).toBeCloseTo(1.5 * E.combat.damage.good, 9);
    expect(hitEffect('good', 1, weighted).knock).toBeCloseTo(1.5 * E.combat.knockback, 9);
    expect(hitEffect('good', 0.2).knock).toBeLessThan(hitEffect('good', 1).knock);
    // the groundskeeper: three good hits, two with Spiked Grip
    const k = makeBody('groundskeeper', 0, 0, E.groundskeeper.hp, 1, 'k'),
      g = createGolferBody(2, 0);
    expect(applyHit(k, g, hitEffect('good', 1))).toBe(false);
    expect(applyHit(k, g, hitEffect('good', 1))).toBe(false);
    expect(applyHit(k, g, hitEffect('good', 1))).toBe(true);
    expect(k.mode).toBe('stopped');
    const k2 = makeBody('groundskeeper', 0, 0, E.groundskeeper.hp, 1, 'k');
    applyHit(k2, g, hitEffect('good', 1, spiked));
    expect(applyHit(k2, g, hitEffect('good', 1, spiked))).toBe(true);
  });
});

describe('the groundskeeper', () => {
  it('his route runs lanes up and down the fairway, inside the bounds, starting where he spawns', () => {
    const { host } = hostOf(),
      route = mowerRoute({ x: 4, z: -190 }, host);
    expect(route.slice(0, 2)).toEqual([4, -190]);
    const pts: XZ[] = [];
    for (let i = 0; i < route.length; i += 2) pts.push({ x: route[i], z: route[i + 1] });
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(host.bounds.minX + E.groundskeeper.inset - 1e-9);
      expect(p.x).toBeLessThanOrEqual(host.bounds.maxX - E.groundskeeper.inset + 1e-9);
    }
    // every lane's offset is there (the line is x = 0)
    const xs = new Set(pts.slice(1).map(p => Math.round(p.x * 100) / 100));
    expect([...xs].sort((a, b) => a - b)).toEqual(E.groundskeeper.lanes.map(l => Math.round(l * host.halfWidth * 100) / 100).sort((a, b) => a - b));
    // the first lane starts at the green end
    expect(pts[1].z).toBeCloseTo(-E.groundskeeper.to * 200, 6);
  });

  it('where the deck passes, rough plays as fairway, a bunker is mown shut, the fairway gets stripes; never the green or water', () => {
    const base = (x: number, z: number): Surface => (z < -150 ? 'green' : x < -10 ? 'rough' : x > 10 ? 'water' : x > 5 ? 'bunker' : 'fairway');
    const { host } = hostOf({ mow: new MowGrid(base), surfaceAt: base, halfWidth: 16 });
    const b = makeBody('groundskeeper', 0, -100, E.groundskeeper.hp, 1, 'k'),
      route = { route: [0, -100, -14, -100, 14, -100, 14, -160, 0, -160] };
    run(b, host, 30, (x, dt) => updateKeeper(x, dt, host, 'k', route));
    const mow = host.mow;
    expect(mow.cuts.length).toBeGreaterThan(20);
    expect(mow.surfaceAt(-13, -100)).toBe('fairway'); // was rough
    expect(base(-13, -100)).toBe('rough');
    expect(mow.surfaceAt(7, -100)).toBe('fairway'); // the bunker, mown shut
    expect(mow.ballSurfaceAt(0, -100)).toMatch(/^stripe_/);
    expect(mow.surfaceAt(12, -100)).toBe('water');
    expect(mow.surfaceAt(14, -155)).toBe('green');
    expect(mow.cuts.every(c => c.from !== 'green' && c.from !== 'water')).toBe(true);
    // the same route twice: the same cuts
    const h2 = hostOf({ mow: new MowGrid(base), surfaceAt: base, halfWidth: 16 }).host,
      b2 = makeBody('groundskeeper', 0, -100, E.groundskeeper.hp, 1, 'k');
    run(b2, h2, 30, (x, dt) => updateKeeper(x, dt, h2, 'k', route));
    expect(h2.mow.cuts).toEqual(mow.cuts);
  });

  it('never mows while he may not move (address); a stun stalls him; stopped he stays', () => {
    const { host } = hostOf({ moving: false, aggressive: false });
    const b = makeBody('groundskeeper', 0, -100, E.groundskeeper.hp, 1, 'k'),
      route = { route: [0, -100, 0, -150] };
    run(b, host, 5, (x, dt) => updateKeeper(x, dt, host, 'k', route));
    expect(b.z).toBe(-100);
    expect(host.mow.cuts).toEqual([]);
    host.moving = true;
    b.stun = 1;
    run(b, host, 0.9, (x, dt) => updateKeeper(x, dt, host, 'k', route));
    expect(b.z).toBeCloseTo(-100, 6);
    run(b, host, 1, (x, dt) => updateKeeper(x, dt, host, 'k', route));
    expect(b.z).toBeLessThan(-100);
  });

  it('the stripes roll: light faster than the fairway, dark slower', () => {
    const st = stripePhysics(SURFACES.fairway),
      roll = (surface: string) => {
        const ball = new BallSim({ heightAt: () => 0, surfaceAt: () => surface as Surface, surfaces: { ...(st as object) } as never });
        ball.place(0, 0);
        ball.launch({ speed: 6, launchAngle: 0, yaw: 0, backspinRpm: 0, sidespinRpm: 0 } as never);
        for (let i = 0; i < 240 * 20 && ball.phase !== 'rest'; i++) ball.step(DT);
        return Math.hypot(ball.position.x, ball.position.z);
      };
    const light = roll('stripe_light'),
      plain = roll('fairway'),
      dark = roll('stripe_dark');
    expect(light).toBeGreaterThan(plain * 1.1);
    expect(dark).toBeLessThan(plain * 0.9);
  });
});

// ---- in the session ------------------------------------------------------------------------

const STEP = 1 / 60;

/** An Arcade session on the enemies' test hole (test 4) or a run's generated holes, seeded. */
function sessionOn(holes: readonly Hole[], first: number, seed: number, run = false): Session {
  const st = seededStreams(seed),
    wind = st('wind'),
    ent = st('entities');
  const s = new Session({ difficulty: 'arcade', holes, firstHole: first, random: { wind: () => wind, ball: st('ball'), entities: () => ent }, strict: true });
  s.setArcade(run ? { seed, firstHole: first + 1 } : { noRun: true });
  s.worldReady();
  s.start();
  // a run's hole built behind the loading card
  if (s.state === 'loading') s.worldReady();
  return s;
}

/** The test golfer: shots at a fraction of the way, attacks tapped at `tapAt` on the marker. */
function playStep(s: Session, opts: { short?: number; tapAt?: number; skipWalk?: boolean } = {}): void {
  if (s.state === 'flyover') s.pressSwing();
  if (s.state === 'walk' && opts.skipWalk) s.pressSwing();
  // the free roam: "To ball" (again after a knock stops it)
  if (s.state === 'roam' && !s.roam?.auto && !s.roam?.knock) s.toBall();
  if (s.state === 'address' && s.meter.state === 'idle') {
    const target = s.putt ? s.putt.pin : Math.min(1, (s.distToPin() / s.club.carry) * (opts.short ?? 0.95));
    s.pressSwing();
    for (let n = 0; s.meter.power < Math.max(0.04, target) && n < 600; n++) s.update(STEP);
    s.releaseSwing();
    for (let n = 0; s.meter.state === 'accuracy' && s.meter.marker < -0.02 && n < 600; n++) s.update(STEP);
    if (s.meter.state === 'accuracy') s.pressSwing();
  }
  if (s.state === 'combat' && s.meter.state === 'idle' && !s.attack) {
    s.pressSwing();
    for (let n = 0; s.meter.power < 0.7 && n < 600; n++) s.update(STEP);
    s.releaseSwing();
    const at = opts.tapAt ?? -0.02;
    for (let n = 0; s.meter.state === 'accuracy' && s.meter.marker < at && n < 600; n++) s.update(STEP);
    if (s.meter.state === 'accuracy') s.pressSwing();
  }
  s.update(STEP);
}

describe('enemies in the session', () => {
  it('on the test hole: a plover swoops, geese knock the golfer, a fight is won on the swing meter; same seed, same game', () => {
    const go = () => {
      const s = sessionOn(ARCADE_TEST_HOLES, 3, 5),
        seen: string[] = [],
        states = new Set<string>();
      s.on(e => {
        if (e.type === 'enemy') seen.push(e.event.type);
      });
      for (let i = 0; i < 60 * 90 && !s.flow.is('card', 'holed'); i++) {
        playStep(s, { short: 0.6 });
        states.add(s.state);
      }
      return { seen, states: [...states].sort(), snap: JSON.stringify(s.hazards?.snapshot()), golfer: { ...s.golfer }, stroke: s.stroke };
    };
    const a = go();
    expect(a.states).toContain('combat');
    expect(a.seen).toContain('swoop');
    expect(a.seen).toContain('goose');
    expect(a.seen).toContain('hit');
    expect(a.seen).toContain('defeat');
    expect(go()).toEqual(a);
  });

  it('in a run: a perfect hit costs half the enemy wear, a good one all of it, and a beaten enemy pays its coins', () => {
    const s = sessionOn(ARCADE_TEST_HOLES, 3, 5);
    // a run's bag on the test hole (the session's run fields, as a run sets them)
    const r = createRun(5);
    (s as unknown as { run: unknown }).run = r;
    s.slot = 0;
    const world = s.hazards!.entities,
      gaggle = world.live.find(l => l.def.id === 'geese-1')!;
    // make the bodies (the first step) and stand the golfer by a goose, in a fight
    s.update(STEP);
    const st = gaggle.state as unknown as { bodies: EnemyBody[] };
    expect(st.bodies.length).toBeGreaterThanOrEqual(E.goose.count[0]);
    const before = s.run!.bag[0].durability,
      coins = s.run!.coins,
      strike = (s as unknown as { strikeFoe(a: unknown): void }).strikeFoe.bind(s);
    s.golfer.x = st.bodies[0].x + 1;
    s.golfer.z = st.bodies[0].z;
    st.bodies[0].hp = E.goose.hp;
    for (const b of st.bodies.slice(1)) b.x += 50;
    strike({ t: 0, grade: 'perfect', power: 1, struck: false, target: null });
    const afterPerfect = s.run!.bag[0].durability;
    expect(before - afterPerfect).toBeCloseTo(CONFIG['arcade.items'].wear.enemy * 0.5, 6);
    s.golfer.x = st.bodies[0].x + 1;
    s.golfer.z = st.bodies[0].z;
    strike({ t: 0, grade: 'good', power: 1, struck: false, target: null });
    expect(afterPerfect - s.run!.bag[0].durability).toBeCloseTo(CONFIG['arcade.items'].wear.enemy, 6);
    expect(st.bodies[0].defeated).toBe(true);
    expect(s.run!.coins - coins).toBe(E.coins.goose);
    // a whiff: nothing worn
    const d = s.run!.bag[0].durability;
    strike({ t: 0, grade: 'miss', power: 1, struck: false, target: null });
    expect(s.run!.bag[0].durability).toBe(d);
  });

  it('the boss mower on a generated Badlands boss hole: a telegraphed route, the hole re-cut as it goes', () => {
    const holes = runHoles({ seed: 11 }),
      boss = holes.findIndex(h => h.style === 'badlands' && h.params?.boss === true);
    expect(boss).toBeGreaterThanOrEqual(6);
    const s = sessionOn(holes, boss, 11);
    for (let i = 0; i < 60 * 40 && !s.flow.is('card', 'holed'); i++) playStep(s, { short: 0.5 });
    const keeper = (s.hazards!.snapshot().entities as { kind?: string; route?: number[]; cut?: number }[]).find(e => e.kind === 'groundskeeper')!;
    expect(keeper.route!.length).toBeGreaterThan(8);
    expect(keeper.cut).toBeGreaterThan(30);
    expect(s.mow!.cuts.length).toBe(keeper.cut);
    expect(s.mow!.cuts.some(c => c.from === 'rough')).toBe(true);
  });
});

describe('enemies never act at address, in the swing or while a shot is under way (property over seeds)', () => {
  it('no knock, no ball moved, no wear, no attack, no spawn then', () => {
    let fights = 0,
      acted = 0;
    const SEEDS = Number(process.env.ENEMY_SEEDS) || 10;
    for (let seed = 1; seed <= SEEDS; seed++) {
      // odd seeds: a run's Badlands hole; even: the enemies' test hole (a fight on every walk)
      const s = seed % 2 ? sessionOn(runHoles({ seed }), 6 + (seed % 3), seed, true) : sessionOn(ARCADE_TEST_HOLES, 3, seed);
      // a long stay at address now and then: the pressure rises past its spawns
      let state = s.state,
        bad: string | null = null;
      s.on(e => {
        if (e.type === 'enemy' && s.flow.is('address', 'swing', 'downswing', 'flight', 'rolling')) bad = `${e.event.type} in ${s.state}`;
        if (e.type === 'enemy') acted++;
      });
      const wearBefore = () => JSON.stringify(s.run?.bag.map(c => c.durability));
      for (let i = 0; i < 60 * 70 && !s.flow.is('card', 'holed', 'runOver'); i++) {
        if (s.state === 'address' && s.meter.state === 'idle' && s.stroke <= 2 && s.holeTime < 120) {
          // dawdle at address for a while: nothing may happen
          const ball = { ...s.ballPos },
            g = { x: s.golfer.x, z: s.golfer.z },
            w = wearBefore(),
            knock = s.golferKnock;
          for (let k = 0; k < 120; k++) s.update(STEP);
          expect(s.state).toBe('address');
          // (a turntable green carries a ball at rest, and the golfer with it: that is the green's)
          if (s.hazards?.green?.kind !== 'turntable') {
            expect(s.ballPos.x).toBe(ball.x);
            expect(s.ballPos.z).toBe(ball.z);
            expect(s.golfer.x).toBeCloseTo(g.x, 9);
            expect(s.golfer.z).toBeCloseTo(g.z, 9);
          }
          expect(wearBefore()).toBe(w);
          if (!knock) expect(s.golferKnock).toBeNull();
        }
        playStep(s, { short: 0.7 });
        if (s.state === 'combat' && state !== 'combat') fights++;
        state = s.state;
        expect(bad, `seed ${seed}`).toBeNull();
      }
    }
    // enemies did act on the walks
    expect(acted).toBeGreaterThan(10);
    expect(fights).toBeGreaterThan(0);
  }, 120_000);
});

describe('enemies with the roam and the special balls', () => {
  it('a fight starts from the roam and ends back in the roam', () => {
    const s = sessionOn(ARCADE_TEST_HOLES, 3, 5),
      moves: string[] = [];
    s.flow.on((to, from) => moves.push(`${from}>${to}`));
    for (let i = 0; i < 60 * 90 && !s.flow.is('card', 'holed'); i++) playStep(s, { short: 0.6 });
    expect(moves).toContain('roam>combat');
    expect(moves).toContain('combat>roam');
    expect(moves).not.toContain('combat>walk');
  });

  it("a boom ball's blast hurts, throws and stuns the enemy bodies inside it, wherever their spawn is", () => {
    const s = sessionOn(ARCADE_TEST_HOLES, 3, 5);
    s.update(STEP);
    const world = s.hazards!.entities,
      gaggle = world.live.find(l => l.def.type === 'enemy_spawn' && l.def.params?.kind === 'goose')!,
      geese = (gaggle.state as unknown as { bodies: EnemyBody[] }).bodies;
    // the gaggle walked off its spot: the blast goes where the geese are, 6 m from the spawn
    for (const b of geese) b.x += 6;
    const at = { x: geese[0].x, y: 0, z: geese[0].z },
      hp = geese.map(b => b.hp),
      seen: string[] = [];
    s.on(e => {
      if (e.type === 'enemy') seen.push(e.event.type);
    });
    (s as unknown as { boomAt(p: { x: number; y: number; z: number }): void }).boomAt(at);
    const near = geese.filter(b => Math.hypot(b.x - at.x, b.z - at.z) < CONFIG['arcade.walk'].balls.boom.radius + 3);
    expect(near.length).toBeGreaterThan(0);
    for (let i = 0; i < geese.length; i++) if (near.includes(geese[i])) expect(geese[i].hp).toBeLessThan(hp[i]);
    expect(seen).toContain('hit');
    expect(gaggle.cleared ?? false).toBe(false);
  });

  it('a ghost ball at rest is left alone; any other ball at rest is theirs', () => {
    const s = sessionOn(ARCADE_TEST_HOLES, 3, 5),
      p = s as unknown as { shotBall: string | null; enemyFlags(): void; enemyHost: { ballRest: unknown } };
    s.update(STEP);
    p.shotBall = 'ball-ghost';
    p.enemyFlags();
    expect(p.enemyHost.ballRest).toBeNull();
    p.shotBall = 'ball-sticky';
    p.enemyFlags();
    expect(p.enemyHost.ballRest).not.toBeNull();
  });
});
