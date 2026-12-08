// The robustness layer's host (app/robust.ts) for this game: the stage's renderer, scene and
// sun, the session's state and round (game/session.ts roundState and resume: the save data's
// round is the session's), the loop's pause, the world's trees and grass. A change of state
// is heard from the flow, so the autosave runs in step with the game (a manual run's too).
import type { Session } from '../game/session';
import type { Stage } from '../view/scene';
import type { World } from '../view/world';
import type { Loop } from './loop';
import type { RobustHost } from './robust';

/** Arcade's side of the host (app/arcadeHost.ts): its save, Restart hole and Continue run. */
export type ArcadeRobust = Pick<RobustHost, 'saveStore' | 'restartRunHole' | 'continueRun'>;

export function robustHost(stage: Stage, session: Session, world: World, loop: Loop, manual: boolean, arcade: ArcadeRobust = {}): RobustHost {
  return {
    renderer: stage.renderer,
    scene: stage.scene,
    camera: stage.camera,
    sun: stage.sun,
    canvas: stage.canvas,
    holes: session.holes.map(h => ({ par: h.par, tee: h.tee })),
    manual,
    state: () => session.state,
    ready: () => session.ready,
    // an Arcade run saves itself (app/arcadeHost.ts): not as a round
    snapshot: () => (session.run ? null : session.roundState()),
    ...arcade,
    setPaused: on => loop.setPaused(on),
    onState: fn => session.flow.on((to, from) => fn(to, from)),
    trees: () => world.trees ?? null,
    rebuildGrass: () => world.rebuildGrass(),
    resumeRound: r => {
      const ok = session.resume(r);
      // the title card's facts follow the saved round's difficulty
      if (ok) document.getElementById(`diff-${r.difficulty}`)?.click();
      return ok;
    },
  };
}
