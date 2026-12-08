// Arcade's pickups (game/arcade/pickups.ts; the `pickup` entity) and the walk in the session:
// what each kind gives the run, that it is drawn from the run's own stream (same seed, same
// gains), the entity collected once when the golfer walks within reach, and in a played hole:
// the roam after a shot, collecting on the way, the golfer's body, a knock, "To ball", the
// special ball chosen and used up when struck.
import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { BALLS, UPGRADES, item } from '../../src/game/arcade/items';
import { chooseBall, collectPickup, repairClub, wornSlots } from '../../src/game/arcade/pickups';
import { createRun, type RunState } from '../../src/game/arcade/run';
import { EntityWorld } from '../../src/game/entities';
import type { EntityEvent } from '../../src/game/entities/types';
import { pickup } from '../../src/game/entities/pickup';
import { mulberry32, seededStreams } from '../../src/game/rng';
import { Session } from '../../src/game/session';

const P = CONFIG['arcade.walk'].pickups;
const STEP = 1 / 60;

const atAct = (act: 0 | 1 | 2): RunState => ({ ...createRun(7), act, holeNumber: act * 3 + 1 });

describe('pickups give the run', () => {
  it('coins: the act\'s range', () => {
    for (const act of [0, 1, 2] as const) {
      for (let k = 0; k < 20; k++) {
        const r = { ...atAct(act), rolls: k },
          g = collectPickup(r, 'coins'),
          n = g.run.coins - r.coins;
        expect(n).toBeGreaterThanOrEqual(P.coins[act][0]);
        expect(n).toBeLessThanOrEqual(P.coins[act][1]);
        expect(g.text).toBe(`+${n} coins`);
      }
    }
  });

  it('a special ball: the hole\'s own, else a roll among the unlocked balls', () => {
    const r = atAct(0);
    expect(collectPickup(r, 'ball', 'ball-ghost').run.balls).toEqual({ 'ball-ghost': 1 });
    const seen = new Set<string>();
    for (let k = 0; k < 60; k++) {
      const got = Object.keys(collectPickup({ ...r, rolls: k }, 'ball').run.balls);
      expect(got).toHaveLength(1);
      seen.add(got[0]);
    }
    // only the balls without an unlock on a fresh run
    for (const id of seen) expect(BALLS.find(b => b.id === id)!.unlock).toBeUndefined();
    expect(seen.size).toBeGreaterThan(2);
  });

  it('a repair kit: on the one worn club; the player\'s choice with several; coins with none', () => {
    const fresh = atAct(0);
    const none = collectPickup(fresh, 'repair');
    expect(none.run.coins).toBe(P.fullBagCoins);
    expect(none.repairWaiting).toBe(false);
    const one = { ...fresh, bag: fresh.bag.map((c, i) => (i === 1 ? { ...c, durability: 30 } : c)) };
    const g1 = collectPickup(one, 'repair');
    expect(g1.run.bag[1].durability).toBe(30 + P.repair);
    const two = { ...fresh, bag: fresh.bag.map((c, i) => (i === 1 ? { ...c, durability: 30 } : i === 2 ? { ...c, durability: 80 } : c)) };
    const g2 = collectPickup(two, 'repair');
    expect(g2.repairWaiting).toBe(true);
    expect(g2.run.bag.map(c => c.durability)).toEqual(two.bag.map(c => c.durability));
    expect(wornSlots(two)).toEqual([1, 2]);
    expect(repairClub(two, 2).bag[2].durability).toBe(100);
  });

  it('a club part: a small upgrade on a club that can take it', () => {
    const r = atAct(1),
      g = collectPickup(r, 'club_part'),
      added = g.run.bag.flatMap(c => c.upgrades);
    expect(added).toHaveLength(1);
    const u = UPGRADES.find(x => x.id === added[0])!;
    expect(u.scope).toBe('club');
    expect(u.type).not.toBe('cursed');
    expect(g.text).toContain(u.name);
  });

  it('a lost ball: coins or a common special ball', () => {
    const kinds = new Set<string>();
    for (let k = 0; k < 40; k++) {
      const r = { ...atAct(2), rolls: k },
        g = collectPickup(r, 'lost_ball');
      const balls = Object.keys(g.run.balls);
      if (balls.length) {
        kinds.add('ball');
        expect(item(balls[0]).rarity).toBe('common');
      } else {
        kinds.add('coins');
        expect(g.run.coins - r.coins).toBeGreaterThanOrEqual(P.lostBallCoins[2][0]);
      }
    }
    expect(kinds).toEqual(new Set(['ball', 'coins']));
  });

  it('draws from the run\'s stream: the same run gives the same, and the counter moves on', () => {
    const r = atAct(1);
    expect(collectPickup(r, 'lost_ball')).toEqual(collectPickup(r, 'lost_ball'));
    expect(collectPickup(r, 'coins').run.rolls).toBe(r.rolls + 1);
    // the run passed in is not changed
    expect(r.coins).toBe(0);
  });

  it('chooses an owned special ball (or the normal one); not one not owned', () => {
    const r = { ...atAct(0), balls: { 'ball-sticky': 2 } };
    expect(chooseBall(r, 'ball-sticky').activeBall).toBe('ball-sticky');
    expect(chooseBall(r, 'ball-ghost')).toBe(r);
    expect(chooseBall({ ...r, activeBall: 'ball-sticky' }, null).activeBall).toBeNull();
  });
});

describe('the pickup entity', () => {
  it('collected once when the golfer walks within reach; not by a club coming through', () => {
    const events: EntityEvent[] = [];
    const w = new EntityWorld([{ id: 'p1', type: 'pickup', x: 10, z: 0, params: { kind: 'ball', item: 'ball-heavy' } }], { rng: mulberry32(1), heightAt: () => 0, emit: e => events.push(e) });
    w.golferContact({ x: 10, z: 0, reach: 0.3, club: true });
    w.golferContact({ x: 10 - P.radius - 0.01, z: 0, reach: 0.3 });
    expect(events).toHaveLength(0);
    w.golferContact({ x: 10 - P.radius + 0.05, z: 0, reach: 0.3 });
    w.golferContact({ x: 10, z: 0, reach: 0.3 });
    expect(events).toEqual([{ type: 'pickup', id: 'p1', kind: 'ball', item: 'ball-heavy', x: 10, z: 0 }]);
    expect(w.snapshot(v => v)[0]).toMatchObject({ taken: true, kind: 'ball' });
  });
});

// ---- In the session ---------------------------------------------------------------------------
function arcadeSession(seed: number): Session {
  const streams = seededStreams(seed),
    wind = streams('wind');
  const s = new Session({ difficulty: 'arcade', random: { wind: () => wind, ball: streams('ball'), entities: () => streams('entities') } });
  s.setArcade({ seed });
  s.worldReady();
  s.start();
  // the run's hole is built behind the loading card (no views in Node)
  if (s.state === 'loading') s.worldReady();
  while (s.state === 'flyover') s.pressSwing(), s.update(STEP);
  // the walk on its own: no enemies to fight on the way (arcadeEnemies.test.ts has them)
  const live = s.hazards!.entities.live;
  live.splice(0, live.length, ...live.filter(l => l.def.type !== 'enemy_spawn'));
  // (nor any the pace would bring)
  (s as unknown as { director: { spawned: number } }).director.spawned = 99;
  return s;
}

/** A full swing at `power`, tapped dead on; on to the roam (or address). */
function swing(s: Session, power = 0.6): void {
  s.pressSwing();
  while (s.meter.state === 'power' && s.meter.power < power) s.update(STEP);
  s.releaseSwing();
  while (s.meter.state === 'accuracy' && s.meter.marker < -0.01) s.update(STEP);
  if (s.meter.state === 'accuracy') s.pressSwing();
  for (let i = 0; i < 3000 && !s.flow.is('roam', 'address', 'holed'); i++) s.update(STEP);
}

/** In the camera's frame: the push that walks toward (x, z). */
function toward(s: Session, x: number, z: number): { x: number; y: number; run: boolean } {
  const r = s.roam!,
    a = Math.atan2(x - r.x, -(z - r.z)) - r.camYaw;
  return { x: Math.sin(a), y: Math.cos(a), run: false };
}

describe('the walk in a hole', () => {
  it('after a shot: roam; a pickup on the way is collected through the run; walking to the ball and stopping addresses it', () => {
    const s = arcadeSession(11);
    swing(s);
    expect(s.state).toBe('roam');
    expect(s.golfer.state).toBe('idle');
    const r = s.roam!,
      ball = s.ballPos;
    // a pickup placed on the way (the hole's own are off in the rough)
    const mid = { x: (r.x + ball.x) / 2, z: (r.z + ball.z) / 2 };
    s.hazards!.entities.live.push({ def: { id: 'test-coins', type: 'pickup', x: mid.x, z: mid.z, params: { kind: 'coins' } }, behaviour: pickup as never, state: { taken: false } });
    const coins = s.run!.coins,
      heard: string[] = [];
    s.on(e => {
      if (e.type === 'pickup') heard.push(e.text);
    });
    let walked = 0;
    for (; walked < 60 * 120 && s.state === 'roam'; walked++) {
      s.setMove(s.nearBall ? { x: 0, y: 0, run: false } : toward(s, ball.x, ball.z));
      s.update(STEP);
      if (walked === 30) expect(['walking', 'running']).toContain(s.golfer.state);
    }
    expect(s.state).toBe('address');
    expect(s.run!.coins).toBeGreaterThan(coins);
    expect(heard.some(t => /coins/.test(t))).toBe(true);
    expect(s.golfer).toMatchObject({ state: 'address', x: s.ballPos.x, z: s.ballPos.z, speed: 0 });
    expect(s.paceT).toBeGreaterThan(1);
  });

  it('"To ball" walks there; a knock staggers the golfer; the pressure rises with the time', () => {
    const s = arcadeSession(12);
    swing(s);
    expect(s.state).toBe('roam');
    s.knockGolfer(0, 4);
    s.update(STEP);
    expect(s.golfer.state).toBe('knocked');
    for (let i = 0; i < 120; i++) s.update(STEP);
    expect(s.golfer.state).toBe('idle');
    expect(s.pressure).toBe(0);
    s.paceT = CONFIG['arcade.walk'].pace.fullPerPar * s.hole.par;
    expect(s.pressure).toBe(1);
    s.toBall();
    for (let i = 0; i < 60 * 8 && s.state === 'roam'; i++) s.update(STEP);
    expect(s.state).toBe('address');
  });

  it('a special ball chosen while walking is used up when struck', () => {
    const s = arcadeSession(13);
    s.run = { ...s.run!, balls: { 'ball-sticky': 1 } };
    swing(s);
    expect(s.state).toBe('roam');
    s.selectBall('ball-sticky');
    expect(s.run!.activeBall).toBe('ball-sticky');
    s.toBall();
    s.toBall();
    expect(s.state).toBe('address');
    const land = vi.fn();
    s.on(e => {
      if (e.type === 'land') land();
    });
    swing(s, 0.5);
    expect(s.run!.balls['ball-sticky']).toBeUndefined();
    expect(s.run!.activeBall).toBeNull();
    expect(s.shotBall).toBe('ball-sticky');
    // it stopped where it landed: one landing, no bounce
    expect(land).toHaveBeenCalledTimes(1);
  });
});
