// window.game for this game (src/hook.ts's contract): the scene is the flow's state, state()
// the session as plain JSON (numbers to 0.1 mm), and the inputs are real key and pointer
// events, so the game's own input handlers play them.
import type { Session } from '../game/session';
import { install, sendKey, sendPointer } from '../hook';
import type { Loop } from './loop';

/** The session as plain data: what a check reads and compares between runs. */
export function snapshot(s: Session): Record<string, unknown> {
  const r = (v: number) => Math.round(v * 1e4) / 1e4,
    b = s.ball,
    p = b?.position,
    putt = s.putt;
  return {
    scene: s.state,
    state: s.state,
    hole: s.hole.number,
    holes: s.holes.length,
    par: s.hole.par,
    stroke: s.stroke,
    ball: b && p ? { x: r(p.x), y: r(p.y), z: r(p.z), lie: s.lie, phase: b.phase, atRest: b.phase === `rest`, toPin: r(s.distToPin()), toAim: r(s.playsAsToAim()) } : null,
    club: s.club.id,
    carry: s.club.carry,
    aim: r(s.yaw),
    putt: putt ? { range: r(putt.range), pin: r(putt.pin), oneStep: putt.oneStep } : null,
    meter: { phase: s.meter.state, power: r(s.meter.power), marker: r(s.meter.marker) },
    wind: { x: r(s.wind.x), z: r(s.wind.z), kmh: r(Math.hypot(s.wind.x, s.wind.z) * 3.6) },
    scores: [...s.scores],
    difficulty: s.difficulty,
    rules: s.rules.difficulty,
    ready: s.ready,
    time: r(s.time),
    // Arcade: the run (design/arcade-contracts.md RunState), null outside a run
    run: s.runSnapshot(),
    // Arcade: the hole's entities (the enemies' bodies among them) and its silly green
    // (entities, greenModifier, arcadeTime); the fight and the mower's cuts
    ...(s.hazards ? { ...s.hazards.snapshot(), ...s.enemySnapshot() } : {}),
    // Arcade (the walk branch): the golfer, the free walk, the pace, the bag; the split balls
    ...(s.rules.difficulty === `arcade` ? walkSnapshot(s, r) : {}),
  };
}

/** Arcade's walk for the hook: the golfer's body (every state), the roam (position, heading,
 * the camera's heading, "To ball", near the ball), the pace clock and pressure, the inventory
 * and the split balls in play. */
function walkSnapshot(s: Session, r: (v: number) => number): Record<string, unknown> {
  const g = s.golfer,
    m = s.roam,
    run = s.run;
  return {
    golfer: { x: r(g.x), z: r(g.z), heading: r(g.heading), speed: r(g.speed), state: g.state },
    roam: m ? { x: r(m.x), z: r(m.z), heading: r(m.heading), camYaw: r(m.camYaw), running: m.running, auto: !!m.auto, knocked: !!m.knock, near: s.nearBall } : null,
    pace: { t: r(s.paceT), pressure: r(s.pressure) },
    // (the enemies' names for the same: one clock, one pressure)
    pressure: r(s.pressure),
    holeTime: r(s.paceT),
    inventory: run
      ? { balls: { ...run.balls }, activeBall: run.activeBall, bag: run.bag.map(c => ({ itemId: c.itemId, durability: r(c.durability), upgrades: [...c.upgrades] })), upgrades: [...run.upgrades], repairWaiting: s.repairWaiting }
      : null,
    splits: s.splits.map(b => ({ x: r(b.position.x), y: r(b.position.y), z: r(b.position.z), phase: b.phase })),
    splitFade: s.splitFade.length,
  };
}

/** Puts window.game on the page for this session and loop. */
export function installGameHook(session: Session, loop: Loop): void {
  const held = new Set<string>();
  const holdKey = (code: string, on: boolean) => {
    if (on === held.has(code)) return;
    if (on) held.add(code);
    else held.delete(code);
    sendKey(on ? `keydown` : `keyup`, code);
  };
  install({
    get scene() {
      return session.state;
    },
    state: Object.assign(() => snapshot(session), { toJSON: () => snapshot(session) }),
    press(code) {
      holdKey(code, true);
      loop.step(1, false);
      holdKey(code, false);
    },
    hold(code, on) {
      if (typeof on === `number`) {
        holdKey(code, true);
        loop.step(on, false);
        holdKey(code, false);
      } else holdKey(code, on);
    },
    release: code => holdKey(code, false),
    step: (n, draw) => loop.step(n, draw),
    click: target => sendPointer(target, `mouse`),
    tap: target => sendPointer(target, `touch`),
  });
}
